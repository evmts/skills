#!/usr/bin/env node
/**
 * Reproducible benchmark suite for the `evmts/skills` validator.
 *
 * Usage:
 *   node bench/validate-bench.mjs            # full run
 *   node bench/validate-bench.mjs --smoke    # fast CI run
 *   node bench/validate-bench.mjs --json     # machine-readable report
 *
 * Method:
 *   1. Parity gate (0 tolerance). Before any timing, every optimized scanner is compared with
 *      its pre-hardening regex implementation on the live repository corpus plus a seeded
 *      synthetic corpus. A single differing output aborts the run with exit code 1.
 *   2. Warm samples. Candidates of one benchmark group are interleaved round by round, and the
 *      order alternates every round, so drift (GC, frequency scaling) hits all candidates alike.
 *   3. Cold samples. Each sample is the first call in a fresh `node` process, again interleaved.
 *   4. Report median, p95, p99, IQR, min, max, and ops/sec per candidate.
 */

import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import {
  countLines,
  extractMarkdownLinks,
  parseFrontmatterStrict,
  stripCodeFences,
  trimTrailingUrlPunctuation,
  validateSkills,
} from "../scripts/validate-skills.mjs";
import { legacy, makeRng } from "../test/fuzz/lib.mjs";

const self = fileURLToPath(import.meta.url);
const root = resolve(dirname(self), "..");
const smoke = process.argv.includes("--smoke");
const jsonOut = process.argv.includes("--json");
const coldChildIdx = process.argv.indexOf("--cold-child");

function quantile(sorted, q) {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function summarize(samplesUs) {
  const sorted = [...samplesUs].sort((a, b) => a - b);
  const median = quantile(sorted, 0.5);
  return {
    samples: sorted.length,
    medianUs: median,
    p95Us: quantile(sorted, 0.95),
    p99Us: quantile(sorted, 0.99),
    iqrUs: quantile(sorted, 0.75) - quantile(sorted, 0.25),
    minUs: sorted[0] ?? 0,
    maxUs: sorted[sorted.length - 1] ?? 0,
    opsPerSec: median > 0 ? 1_000_000 / median : 0,
  };
}

function markdownCorpus() {
  const out = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir).sort()) {
      if (entry.startsWith(".") || entry === "node_modules") continue;
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if ([".md", ".mdc"].includes(extname(full))) out.push(readFileSync(full, "utf8"));
    }
  };
  walk(root);
  return out;
}

const live = markdownCorpus();
const liveStripped = live.map((doc) => stripCodeFences(doc));
const voltaireSkill = readFileSync(resolve(root, "voltaire/SKILL.md"), "utf8");
const effectSkill = readFileSync(resolve(root, "voltaire-effect/SKILL.md"), "utf8");
const hostileKiB = 16;
const hostileLinks = "[a](".repeat((hostileKiB * 1024) / 4);
const hostileFences = "```js\n".repeat(Math.floor((hostileKiB * 1024) / 6));
const hostileUrl = `https://x${".".repeat(hostileKiB * 1024)}x`;

const inlineOnly = (text) =>
  extractMarkdownLinks(text).filter((l) => l.kind === "inline").map(({ label, target }) => ({ label, target }));

/** group -> candidates. Candidates in one group must return the same checksum (parity). */
const groups = {
  "strip code fences (live corpus)": {
    linear: () => live.reduce((acc, doc) => acc + stripCodeFences(doc).length, 0),
    "legacy-regex": () => live.reduce((acc, doc) => acc + legacy.stripCodeFences(doc).length, 0),
  },
  "extract inline links (live corpus)": {
    linear: () => liveStripped.reduce((acc, doc) => acc + inlineOnly(doc).length, 0),
    "legacy-regex": () => liveStripped.reduce((acc, doc) => acc + legacy.inlineLinks(doc).length, 0),
  },
  [`extract links (hostile ${hostileKiB} KiB)`]: {
    linear: () => inlineOnly(hostileLinks).length,
    "legacy-regex": () => legacy.inlineLinks(hostileLinks).length,
  },
  [`strip fences (hostile ${hostileKiB} KiB)`]: {
    linear: () => stripCodeFences(hostileFences).length,
    "legacy-regex": () => legacy.stripCodeFences(hostileFences).length,
  },
  [`trim URL punctuation (hostile ${hostileKiB} KiB)`]: {
    linear: () => trimTrailingUrlPunctuation(hostileUrl).length,
    "legacy-regex": () => legacy.trimTrailingUrlPunctuation(hostileUrl).length,
  },
  "parse frontmatter (2 SKILL.md)": {
    strict: () => {
      const a = parseFrontmatterStrict(voltaireSkill);
      const b = parseFrontmatterStrict(effectSkill);
      return (a.data ? 1 : 0) + (b.data ? 1 : 0);
    },
  },
  "count lines (live corpus)": {
    indexOf: () => live.reduce((acc, doc) => acc + countLines(doc), 0),
  },
  "validateSkills (full repo scan)": {
    structural: async () => {
      const res = await validateSkills({ repoRoot: root, checkUrls: false });
      return res.fileCount * 1000 + res.errors.length;
    },
  },
};

if (coldChildIdx !== -1) {
  // Child mode: time the first call of one candidate in this fresh process.
  const [groupName, candidate] = JSON.parse(process.argv[coldChildIdx + 1]);
  const fn = groups[groupName][candidate];
  const t0 = performance.now();
  const checksum = await fn();
  const us = (performance.now() - t0) * 1000;
  process.stdout.write(JSON.stringify({ us, checksum }));
  process.exit(0);
}

/** 0-tolerance parity gate. Returns the number of comparisons made; throws on the first mismatch. */
function parityGate() {
  let comparisons = 0;
  const same = (label, a, b, input) => {
    comparisons++;
    if (JSON.stringify(a) !== JSON.stringify(b)) {
      throw new Error(`PARITY MISMATCH in ${label} on input ${JSON.stringify(input).slice(0, 200)}`);
    }
  };
  const rng = makeRng(20261206);
  const fenceAlphabet = ["```", "```", "`", "``", "\n", "\n", "\r\n", "\r", " ", " ", "\t", "a", "[x](y)", "js"];
  const linkAlphabet = ["[", "[", "]", "]", "(", ")", "](", " ", "\n", "\t", "a", "./b.md", "#", "!", " ", "http://x.y"];
  const urlAlphabet = [".", ".", ",", ";", ":", "a", "/", "x"];
  const synthetic = smoke ? 500 : 5000;
  const fenceDocs = [...live, hostileFences, ...Array.from({ length: synthetic }, () => rng.tokens(fenceAlphabet, 0, 40).join(""))];
  const linkDocs = [...liveStripped, hostileLinks, ...Array.from({ length: synthetic }, () => rng.tokens(linkAlphabet, 0, 40).join(""))];
  const urls = [hostileUrl, ...Array.from({ length: synthetic }, () => rng.tokens(urlAlphabet, 0, 24).join(""))];
  for (const doc of fenceDocs) same("stripCodeFences", stripCodeFences(doc), legacy.stripCodeFences(doc), doc);
  for (const doc of linkDocs) same("extractMarkdownLinks", inlineOnly(doc), legacy.inlineLinks(doc), doc);
  for (const url of urls) same("trimTrailingUrlPunctuation", trimTrailingUrlPunctuation(url), legacy.trimTrailingUrlPunctuation(url), url);
  for (const doc of live) same("countLines", countLines(doc), doc.length === 0 ? 0 : doc.split("\n").length - (doc.endsWith("\n") ? 1 : 0), doc);
  return comparisons;
}

async function warmGroup(candidates, { warmup, samples, batch }) {
  const names = Object.keys(candidates);
  const checksums = {};
  for (const name of names) {
    for (let i = 0; i < warmup; i++) checksums[name] = await candidates[name]();
  }
  const perCandidate = Object.fromEntries(names.map((n) => [n, []]));
  for (let round = 0; round < samples; round++) {
    const order = round % 2 === 0 ? names : [...names].reverse();
    for (const name of order) {
      const fn = candidates[name];
      const t0 = performance.now();
      let checksum;
      for (let b = 0; b < batch; b++) checksum = await fn();
      perCandidate[name].push(((performance.now() - t0) * 1000) / batch);
      if (checksum !== checksums[name]) throw new Error(`non-deterministic checksum in ${name}`);
    }
  }
  return { perCandidate, checksums };
}

function coldGroup(groupName, names, samples) {
  const perCandidate = Object.fromEntries(names.map((n) => [n, []]));
  const checksums = {};
  for (let round = 0; round < samples; round++) {
    const order = round % 2 === 0 ? names : [...names].reverse();
    for (const name of order) {
      const res = spawnSync(process.execPath, [self, "--cold-child", JSON.stringify([groupName, name])], { encoding: "utf8" });
      if (res.status !== 0) throw new Error(`cold child failed for ${groupName}/${name}: ${res.stderr}`);
      const { us, checksum } = JSON.parse(res.stdout);
      perCandidate[name].push(us);
      checksums[name] = checksum;
    }
  }
  return { perCandidate, checksums };
}

let parityComparisons;
try {
  parityComparisons = parityGate();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

const results = [];
for (const [groupName, candidates] of Object.entries(groups)) {
  const names = Object.keys(candidates);
  const heavy = groupName.includes("validateSkills") || groupName.includes("hostile");
  const warm = await warmGroup(candidates, {
    warmup: smoke ? 5 : 30,
    samples: smoke ? 30 : 200,
    batch: heavy ? 1 : smoke ? 20 : 100,
  });
  const cold = coldGroup(groupName, names, smoke ? 3 : 12);
  const distinct = new Set([...Object.values(warm.checksums), ...Object.values(cold.checksums)]);
  parityComparisons += names.length * 2;
  if (distinct.size !== 1) {
    console.error(`PARITY MISMATCH: candidates of "${groupName}" returned checksums ${JSON.stringify([...distinct])}`);
    process.exit(1);
  }
  for (const name of names) {
    results.push({
      group: groupName,
      candidate: name,
      checksum: warm.checksums[name],
      warm: summarize(warm.perCandidate[name]),
      cold: summarize(cold.perCandidate[name]),
    });
  }
}

const report = {
  mode: smoke ? "smoke" : "full",
  node: process.version,
  benchmarks: Object.keys(groups).length,
  candidates: results.length,
  parity: { comparisons: parityComparisons, mismatches: 0 },
  results,
};

if (jsonOut) {
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} else {
  const fmt = (v) => (v >= 100 ? v.toFixed(0) : v >= 1 ? v.toFixed(2) : v.toFixed(3)).padStart(10);
  const line = "=".repeat(118);
  process.stdout.write(`evmts/skills validator benchmarks (${report.mode} mode, node ${process.version})\n`);
  process.stdout.write(`parity gate: ${parityComparisons} comparisons, 0 mismatches (0-tolerance)\n${line}\n`);
  process.stdout.write(
    `${"benchmark / candidate".padEnd(52)} ${"median us".padStart(10)} ${"p95 us".padStart(10)} ${"p99 us".padStart(10)} ${"IQR us".padStart(10)} ${"cold med".padStart(10)} ${"ops/sec".padStart(10)}\n${"-".repeat(118)}\n`
  );
  for (const r of results) {
    process.stdout.write(
      `${`${r.group} / ${r.candidate}`.padEnd(52)} ${fmt(r.warm.medianUs)} ${fmt(r.warm.p95Us)} ${fmt(r.warm.p99Us)} ${fmt(r.warm.iqrUs)} ${fmt(r.cold.medianUs)} ${Math.round(r.warm.opsPerSec).toString().padStart(10)}\n`
    );
  }
  process.stdout.write(`${line}\n${report.benchmarks} benchmarks, ${report.candidates} candidates, warm + cold interleaved\n`);
}

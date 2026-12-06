#!/usr/bin/env node
/**
 * Implementation <-> Lean 4 differential fuzzer.
 *
 * Generates seeded vectors for the six decision kernels of `scripts/validate-skills.mjs`,
 * evaluates them with the production JavaScript, streams the same vectors through the Lean
 * reference executable (`lake exe skills-lean-ref`, built from `verify/lean/SkillsSpec`), and
 * requires byte-identical answers. The Lean definitions are the ones the theorems in
 * `verify/lean/SkillsVerify` are proved about.
 *
 * Usage:
 *   node verify/fuzz/lean-differential.mjs [--oracle <path>] [--iterations N] [--seed S] [--json]
 *
 * `--iterations` is the number of vectors per kernel (default 20000).
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  countLines,
  isSkillSlug,
  isWithinSkillBudget,
  resolveRelativeLink,
  urlProbeVerdict,
  utf8ByteLength,
} from "../../scripts/validate-skills.mjs";
import { genPathCase, genSlugUnits, genUnits, makeRng, unitsToString } from "../../test/fuzz/lib.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

function flag(name, fallback) {
  const idx = process.argv.indexOf(name);
  return idx !== -1 && process.argv[idx + 1] !== undefined ? process.argv[idx + 1] : fallback;
}

const oracle = resolve(flag("--oracle", resolve(root, "verify/lean/.lake/build/bin/skills-lean-ref")));
const iterations = Number.parseInt(flag("--iterations", "20000"), 10);
const seed = Number.parseInt(flag("--seed", "20261206"), 10);
if (!Number.isInteger(iterations) || iterations <= 0 || !Number.isInteger(seed)) {
  console.error("lean-differential: --iterations must be a positive integer and --seed an integer");
  process.exit(2);
}
if (!existsSync(oracle)) {
  console.error(`lean-differential: oracle not found at ${oracle}; run (cd verify/lean && lake build) first`);
  process.exit(2);
}

const bit = (b) => (b ? "1" : "0");
const SEGMENT_IDS = new Map([["..", 0], [".", 1], ["", 2]]);
const segmentId = (seg) => {
  if (!SEGMENT_IDS.has(seg)) SEGMENT_IDS.set(seg, SEGMENT_IDS.size);
  return SEGMENT_IDS.get(seg);
};

/** kernel name -> (rng) => { query, expected } */
const kernels = {
  isSkillSlug: (rng) => {
    const units = genSlugUnits(rng);
    return { query: ["1", ...units].join(" "), expected: bit(isSkillSlug(unitsToString(units))) };
  },
  countLines: (rng) => {
    const units = genUnits(rng, 40).map((u) => (rng.chance(3) ? 10 : u));
    return { query: ["2", ...units].join(" "), expected: String(countLines(unitsToString(units))) };
  },
  utf8ByteLength: (rng) => {
    const units = genUnits(rng, 40);
    return { query: ["3", ...units].join(" "), expected: String(utf8ByteLength(unitsToString(units))) };
  },
  isWithinSkillBudget: (rng) => {
    const pick = (limit) => rng.pick([0, limit - 1, limit, limit + 1, rng.int(0, 2 * limit)]);
    const [ml, mb] = rng.chance(2) ? [500, 24576] : [rng.int(0, 1000), rng.int(0, 50000)];
    const l = pick(ml + 1);
    const b = pick(mb + 1);
    return { query: `4 ${l} ${b} ${ml} ${mb}`, expected: bit(isWithinSkillBudget(l, b, ml, mb)) };
  },
  resolveRelativeLink: (rng) => {
    const { root: r, base, link } = genPathCase(rng);
    const res = resolveRelativeLink(`/${r.join("/")}`, `/${base.join("/")}`, link.join("/"));
    const resolved = res.localTarget.split("/").filter(Boolean).map(segmentId);
    return {
      query: ["5", r.length, base.length, ...r.map(segmentId), ...base.map(segmentId), ...link.map(segmentId)].join(" "),
      expected: [bit(res.escapes), ...resolved].join(" "),
    };
  },
  urlProbeVerdict: (rng) => {
    const pool = [100, 199, 200, 204, 299, 300, 301, 304, 400, 403, 404, 405, 429, 500, 503];
    const head = rng.chance(3) ? rng.int(1, 700) : rng.pick(pool);
    const get = rng.chance(3) ? 0 : rng.chance(3) ? rng.int(1, 700) : rng.pick(pool);
    return { query: `6 ${head} ${get}`, expected: bit(urlProbeVerdict(head, get === 0 ? null : get)) };
  },
};

const names = Object.keys(kernels);
const queries = [];
const expected = [];
const owner = [];
for (const [index, name] of names.entries()) {
  const rng = makeRng(seed + index * 104729);
  for (let i = 0; i < iterations; i++) {
    const vector = kernels[name](rng);
    queries.push(vector.query);
    expected.push(vector.expected);
    owner.push(name);
  }
}

const started = performance.now();
const run = spawnSync(oracle, [], { input: `${queries.join("\n")}\n`, encoding: "utf8", maxBuffer: 1 << 30 });
if (run.error || run.status !== 0) {
  console.error(`lean-differential: oracle failed (status ${run.status}): ${run.error ?? run.stderr}`);
  process.exit(1);
}
const answers = run.stdout.split("\n");
if (answers[answers.length - 1] === "") answers.pop();
if (answers.length !== queries.length) {
  console.error(`lean-differential: oracle answered ${answers.length} of ${queries.length} queries`);
  process.exit(1);
}

const perKernel = Object.fromEntries(names.map((n) => [n, { vectors: 0, distinctAnswers: new Set() }]));
for (let i = 0; i < queries.length; i++) {
  if (answers[i] !== expected[i]) {
    console.error(`DIFFERENTIAL MISMATCH kernel=${owner[i]} seed=${seed}`);
    console.error(`  query:      ${queries[i]}`);
    console.error(`  javascript: ${expected[i]}`);
    console.error(`  lean:       ${answers[i]}`);
    process.exit(1);
  }
  perKernel[owner[i]].vectors++;
  perKernel[owner[i]].distinctAnswers.add(answers[i]);
}
for (const name of names) {
  // Non-vacuity: a kernel whose every answer is identical is not being exercised.
  if (perKernel[name].distinctAnswers.size < 2) {
    console.error(`lean-differential: kernel ${name} produced a single distinct answer (vacuous corpus)`);
    process.exit(1);
  }
  perKernel[name] = { vectors: perKernel[name].vectors, distinctAnswers: perKernel[name].distinctAnswers.size };
}

const summary = { seed, kernels: names.length, vectorsPerKernel: iterations, totalVectors: queries.length, mismatches: 0,
  oracleMs: Math.round(performance.now() - started), perKernel };
if (process.argv.includes("--json")) {
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
} else {
  process.stdout.write(
    `lean differential OK: ${queries.length} vectors across ${names.length} kernels (seed ${seed}), 0 mismatches\n`
  );
}

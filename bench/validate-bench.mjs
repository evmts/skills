#!/usr/bin/env node
/**
 * Reproducible microbenchmark suite for `evmts/skills` validator & YAML frontmatter parser.
 *
 * Usage:
 *   node bench/validate-bench.mjs
 *   node bench/validate-bench.mjs --smoke
 *   node bench/validate-bench.mjs --json
 */

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { parseFrontmatterStrict, validateSkills } from "../scripts/validate-skills.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const smoke = process.argv.includes("--smoke");
const jsonOut = process.argv.includes("--json");

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

let sink = 0;

async function measure(name, fn, { warmup, samples, batchSize }) {
  for (let i = 0; i < warmup; i++) {
    sink ^= await fn();
  }
  const perOpUs = [];
  for (let s = 0; s < samples; s++) {
    const t0 = performance.now();
    let local = 0;
    for (let b = 0; b < batchSize; b++) {
      local += await fn();
    }
    const elapsedUs = (performance.now() - t0) * 1000;
    sink ^= local;
    perOpUs.push(elapsedUs / batchSize);
  }
  perOpUs.sort((a, b) => a - b);
  const meanUs = perOpUs.reduce((acc, v) => acc + v, 0) / perOpUs.length;
  const opsPerSec = meanUs > 0 ? 1_000_000 / meanUs : 0;
  return {
    name,
    samples,
    batchSize,
    opsPerSec,
    meanUs,
    minUs: perOpUs[0] ?? 0,
    p50Us: percentile(perOpUs, 50),
    p95Us: percentile(perOpUs, 95),
    p99Us: percentile(perOpUs, 99),
    maxUs: perOpUs[perOpUs.length - 1] ?? 0,
  };
}

const voltaireSkill = readFileSync(resolve(root, "voltaire/SKILL.md"), "utf8");
const effectSkill = readFileSync(resolve(root, "voltaire-effect/SKILL.md"), "utf8");

const results = [];
results.push(
  await measure(
    "parseFrontmatterStrict (2 SKILL.md files)",
    () => {
      const a = parseFrontmatterStrict(voltaireSkill);
      const b = parseFrontmatterStrict(effectSkill);
      return (a.data ? 1 : 0) + (b.data ? 1 : 0);
    },
    { warmup: smoke ? 30 : 150, samples: smoke ? 60 : 300, batchSize: smoke ? 100 : 500 }
  )
);

results.push(
  await measure(
    "validateSkills (full structural repo scan)",
    async () => {
      const res = await validateSkills({ repoRoot: root, checkUrls: false });
      return res.fileCount + res.errors.length;
    },
    { warmup: smoke ? 5 : 20, samples: smoke ? 20 : 80, batchSize: 1 }
  )
);

if (jsonOut) {
  process.stdout.write(`${JSON.stringify({ mode: smoke ? "smoke" : "full", sink, results }, null, 2)}\n`);
} else {
  process.stdout.write(`evmts/skills validator benchmarks (${smoke ? "smoke" : "full"} mode, node ${process.version})\n`);
  process.stdout.write(`${"=".repeat(96)}\n`);
  process.stdout.write(
    `${"Benchmark".padEnd(46)} ${"p50 (us)".padStart(10)} ${"p95 (us)".padStart(10)} ${"p99 (us)".padStart(10)} ${"ops/sec".padStart(14)}\n`
  );
  process.stdout.write(`${"-".repeat(96)}\n`);
  for (const r of results) {
    process.stdout.write(
      `${r.name.padEnd(46)} ${r.p50Us.toFixed(2).padStart(10)} ${r.p95Us.toFixed(2).padStart(10)} ${r.p99Us.toFixed(2).padStart(10)} ${Math.round(r.opsPerSec).toLocaleString("en-US").padStart(14)}\n`
    );
  }
  process.stdout.write(`${"=".repeat(96)} (sink=${sink})\n`);
}

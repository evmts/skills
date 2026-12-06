#!/usr/bin/env node
/**
 * Seeded fuzz campaign over every target in `test/fuzz/lib.mjs`.
 *
 * Usage:
 *   node test/fuzz/campaign.mjs [--iterations N] [--seed S] [--only <substring>] [--json]
 *
 * `--iterations` is the number of cases per target (default 20000). Exit code 1 on the first
 * property violation, with the target name, seed, and case index needed to replay it.
 */
import { makeRng, targetNames, targets } from "./lib.mjs";

function flag(name, fallback) {
  const idx = process.argv.indexOf(name);
  return idx !== -1 && process.argv[idx + 1] !== undefined ? process.argv[idx + 1] : fallback;
}

const iterations = Number.parseInt(flag("--iterations", "20000"), 10);
const seed = Number.parseInt(flag("--seed", "20261206"), 10);
const only = flag("--only", "");
if (!Number.isInteger(iterations) || iterations <= 0 || !Number.isInteger(seed)) {
  console.error("campaign: --iterations must be a positive integer and --seed an integer");
  process.exit(2);
}

const selected = targetNames.filter((name) => name.includes(only));
if (selected.length === 0) {
  console.error(`campaign: no fuzz target matches "${only}"`);
  process.exit(2);
}

const perTarget = {};
const started = performance.now();
for (const [index, name] of selected.entries()) {
  const rng = makeRng(seed + index * 7919);
  for (let i = 0; i < iterations; i++) {
    try {
      targets[name](rng);
    } catch (err) {
      console.error(`FUZZ FAILURE target=${name} seed=${seed} case=${i}`);
      console.error(err instanceof Error ? err.stack : String(err));
      process.exit(1);
    }
  }
  perTarget[name] = iterations;
}

const total = Object.values(perTarget).reduce((a, b) => a + b, 0);
const summary = { seed, targets: selected.length, iterationsPerTarget: iterations, totalCases: total, failures: 0,
  elapsedMs: Math.round(performance.now() - started), perTarget };
if (process.argv.includes("--json")) {
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
} else {
  process.stdout.write(
    `fuzz campaign OK: ${total} cases across ${selected.length} targets (seed ${seed}, ${summary.elapsedMs} ms, 0 failures)\n`
  );
}

#!/usr/bin/env node
/**
 * Uphill metric collector for `evmts/skills`.
 *
 * Usage: UPHILL_METRICS=<file> node .agents/uphill/metrics/quality.mjs <section>
 * Sections: verification, safety, skills, documentation.
 * Appends `metric value` or `metric <file> pass|fail [note "..."]` lines to $UPHILL_METRICS.
 * Zero dependencies; runs from the repository root.
 */
import { appendFileSync, existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  countLines,
  extractMarkdownLinks,
  resolveRelativeLink,
  stripCodeFences,
  utf8ByteLength,
} from "../../../scripts/validate-skills.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const out = process.env.UPHILL_METRICS;
const section = process.argv[2];
if (!out) {
  console.error("UPHILL_METRICS is not set");
  process.exit(1);
}

const lines = [];
const q = (s) => JSON.stringify(s);
const read = (rel) => readFileSync(join(root, rel), "utf8");

function walk(rel, keep, acc = []) {
  const dir = join(root, rel);
  if (!existsSync(dir)) return acc;
  for (const entry of readdirSync(dir).sort()) {
    if (entry === ".lake" || entry === "node_modules" || entry === ".git" || entry === ".jj") continue;
    const child = rel ? `${rel}/${entry}` : entry;
    if (statSync(join(root, child)).isDirectory()) walk(child, keep, acc);
    else if (keep(child)) acc.push(child);
  }
  return acc;
}

function stripLeanComments(src) {
  let res = "";
  let depth = 0;
  for (let i = 0; i < src.length; i++) {
    const two = src.slice(i, i + 2);
    if (two === "/-") { depth++; res += "  "; i++; continue; }
    if (depth > 0 && two === "-/") { depth--; res += "  "; i++; continue; }
    res += depth > 0 && src[i] !== "\n" ? " " : src[i];
  }
  return res.replace(/--.*$/gm, "");
}

function verification() {
  let theorems = 0;
  for (const file of walk("verify/lean", (f) => f.endsWith(".lean"))) {
    const code = stripLeanComments(read(file));
    theorems += (code.match(/^\s*(?:theorem|lemma)\s+/gm) ?? []).length;
    const bad = code.match(/\b(sorry|admit|native_decide)\b|^\s*axiom\s/m);
    lines.push(bad ? `lean-no-sorry ${file} fail note ${q(`forbidden ${bad[0].trim()}`)}` : `lean-no-sorry ${file} pass`);
  }
  lines.push(`lean-theorems ${theorems}`);
  const proofs = walk("verify/smt/proofs", (f) => f.endsWith(".smt2"));
  lines.push(`smt-proofs ${proofs.length}`);
  const goals = proofs.reduce((acc, f) => acc + (read(f).match(/^; expect:.*$/m)?.[0].match(/\bunsat\b/g) ?? []).length, 0);
  lines.push(`smt-goals ${goals}`);
  const pinsPath = "verify/smt/model_pins.json";
  lines.push(`smt-source-pins ${existsSync(join(root, pinsPath)) ? Object.keys(JSON.parse(read(pinsPath))).length : 0}`);
  const fuzzLib = read("test/fuzz/lib.mjs");
  const targetsBlock = fuzzLib.slice(fuzzLib.indexOf("export const targets = {"));
  lines.push(`fuzz-targets ${(targetsBlock.match(/^  "[a-z0-9-]+": \(rng\) =>/gm) ?? []).length}`);
  const tests = walk("", (f) => f.endsWith(".test.mjs"));
  lines.push(`test-blocks ${tests.reduce((acc, f) => acc + (read(f).match(/^\s*test\(/gm) ?? []).length, 0)}`);
}

function safety() {
  const prod = [
    ...walk("scripts", (f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs")),
    ...walk("bench", (f) => f.endsWith(".mjs")),
  ];
  for (const file of prod) {
    const src = read(file);
    const specifiers = [...src.matchAll(/^\s*(?:import|export)\b[^"'\n]*from\s+["']([^"']+)["']/gm)].map((m) => m[1]);
    const external = specifiers.filter((s) => !s.startsWith("node:") && !s.startsWith("."));
    lines.push(external.length ? `zero-runtime-deps ${file} fail note ${q(`external import ${external[0]}`)}` : `zero-runtime-deps ${file} pass`);
    const dynamic = src.match(/(?<![.\w])eval\(|\bnew Function\(/);
    lines.push(dynamic ? `no-dynamic-code ${file} fail note ${q(dynamic[0])}` : `no-dynamic-code ${file} pass`);
  }
  const safetyMd = existsSync(join(root, "SAFETY.md")) ? read("SAFETY.md") : "";
  const registry = safetyMd.split("<!-- SAFETY-REGISTRY:BEGIN -->")[1]?.split("<!-- SAFETY-REGISTRY:END -->")[0] ?? "";
  const rows = registry.split("\n").filter((l) => l.startsWith("| `"));
  lines.push(`safety-audit-entries ${rows.length}`);
  const backed = rows.filter((l) => /\[(FV|FUZZ|TEST)\]/.test(l)).length;
  lines.push(`safety-audit-evidence-coverage ${rows.length ? Math.round((backed * 1000) / rows.length) / 10 : 0}`);
}

function skills() {
  for (const file of walk("", (f) => /^[^/.][^/]*\/SKILL\.md$/.test(f))) {
    const content = read(file);
    lines.push(`skill-lines ${file} ${countLines(content)}`);
    lines.push(`skill-bytes ${file} ${utf8ByteLength(content)}`);
  }
}

function documentation() {
  const docs = walk("", (f) => [".md", ".mdc"].includes(extname(f)) && !f.startsWith(".uphill/"));
  for (const file of docs) {
    const abs = join(root, file);
    let broken = null;
    for (const { target } of extractMarkdownLinks(stripCodeFences(read(file)))) {
      if (!target || /^(https?:|mailto:|#)/.test(target)) continue;
      const clean = target.split("#")[0].split("?")[0];
      if (!clean) continue;
      const { localTarget, escapes } = resolveRelativeLink(root, dirname(abs), clean);
      if (escapes || !existsSync(localTarget)) {
        broken = `${target} -> ${relative(root, localTarget)}`;
        break;
      }
    }
    lines.push(broken ? `broken-links ${file} fail note ${q(broken)}` : `broken-links ${file} pass`);
  }
}

const sections = { verification, safety, skills, documentation };
if (!sections[section]) {
  console.error(`usage: quality.mjs <${Object.keys(sections).join("|")}>`);
  process.exit(1);
}
sections[section]();
appendFileSync(out, `${lines.join("\n")}\n`);

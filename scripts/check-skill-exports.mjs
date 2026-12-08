#!/usr/bin/env node
/**
 * Holds a skill to the package it documents.
 *
 *   node scripts/check-skill-exports.mjs                 # static check against verify/exports/<skill>.json
 *   node scripts/check-skill-exports.mjs --update <dir>  # rebuild the manifests from <dir>/node_modules
 *
 * The static check needs no dependency: every package import, `Name.member` reference, and subpath in a
 * pinned skill must be in the manifest, and every example that states its output (`// => `) must be the
 * exact text that was run. The manifest lists the exports of each subpath the skill imports from, and only
 * the name of a subpath the skill mentions without importing. `--update` imports each subpath from the installed package, runs each such
 * example in a child process, compares its output, and rewrites the manifest. See docs/authoring-skills.md.
 */
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Skills whose examples are held to a published package. */
export const PINNED_SKILLS = Object.freeze({ voltaire: "@tevm/voltaire" });

/** Skills that are not held to a published package yet, each with the issue that tracks it. */
export const UNVERIFIED_SKILLS = Object.freeze({
  "voltaire-effect": "https://github.com/evmts/skills/issues/1",
});

const OUTPUT_MARK = "// => ";
const isWord = (c) => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36;
const isPathChar = (c) => isWord(c) || c === 47 || c === 45;

/** Fenced code blocks that start in column 0: `{ line, text }`, `line` being the 1-based line of the fence. */
export function codeBlocks(text) {
  const blocks = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith("```")) continue;
    let end = i + 1;
    while (end < lines.length && !lines[end].startsWith("```")) end++;
    blocks.push({ line: i + 1, text: lines.slice(i + 1, end).join("\n") });
    i = end;
  }
  return blocks;
}

/** The output an example states: the text after each `// => `, in order. */
export function expectedOutput(block) {
  const out = [];
  for (const line of block.split("\n")) {
    const at = line.indexOf(OUTPUT_MARK);
    if (at !== -1) out.push(line.slice(at + OUTPUT_MARK.length).trimEnd());
  }
  return out;
}

/** SHA-256 of an example, the pin that ties stated output to the text that was run. */
export function exampleHash(block) {
  return createHash("sha256").update(block).digest("hex");
}

/**
 * One-line `import ... from '<pkg>[/subpath]'` statements: `{ line, spec, bindings }`, where a binding is
 * `{ name, local, typeOnly }` and `name` is `*` for a namespace import or `default` for a default import.
 */
export function scanImports(text, pkg) {
  const found = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith("import ")) continue;
    const from = line.lastIndexOf(" from ");
    if (from === -1) continue;
    const quote = line[from + 6];
    const close = line.indexOf(quote, from + 7);
    if ((quote !== "'" && quote !== '"') || close === -1) continue;
    const spec = line.slice(from + 7, close);
    if (spec !== pkg && !spec.startsWith(`${pkg}/`)) continue;
    let clause = line.slice(7, from).trim();
    const allTypes = clause.startsWith("type ");
    if (allTypes) clause = clause.slice(5).trim();
    const bindings = [];
    const open = clause.indexOf("{");
    const head = (open === -1 ? clause : clause.slice(0, open)).split(",")[0].trim();
    if (head.startsWith("* as ")) bindings.push({ name: "*", local: head.slice(5).trim(), typeOnly: allTypes });
    else if (head) bindings.push({ name: "default", local: head, typeOnly: allTypes });
    if (open !== -1) {
      for (const raw of clause.slice(open + 1, clause.lastIndexOf("}")).split(",")) {
        let part = raw.trim();
        if (!part) continue;
        const typeOnly = allTypes || part.startsWith("type ");
        if (part.startsWith("type ")) part = part.slice(5).trim();
        const as = part.indexOf(" as ");
        const name = as === -1 ? part : part.slice(0, as).trim();
        bindings.push({ name, local: as === -1 ? part : part.slice(as + 4).trim(), typeOnly });
      }
    }
    found.push({ line: i + 1, spec, bindings });
  }
  return found;
}

/** Every `<local>.<member>` in `text` whose `<local>` is in `locals`: `{ line, local, member }`. */
export function scanMembers(text, locals) {
  const found = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (let dot = line.indexOf("."); dot !== -1; dot = line.indexOf(".", dot + 1)) {
      let start = dot;
      while (start > 0 && isWord(line.charCodeAt(start - 1))) start--;
      let end = dot + 1;
      while (end < line.length && isWord(line.charCodeAt(end))) end++;
      const local = line.slice(start, dot);
      if (end === dot + 1 || !locals.has(local) || (start > 0 && line[start - 1] === ".")) continue;
      found.push({ line: i + 1, local, member: line.slice(dot + 1, end) });
    }
  }
  return found;
}

/** Every `<pkg>/<subpath>` named anywhere in `text`. */
export function scanSubpaths(text, pkg) {
  const found = new Set();
  const needle = `${pkg}/`;
  for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + 1)) {
    let end = at + needle.length;
    while (end < text.length && isPathChar(text.charCodeAt(end))) end++;
    while (end > at + needle.length && text[end - 1] === "/") end--;
    if (end > at + needle.length) found.add(text.slice(at, end));
  }
  return found;
}

/** Checks skill files (`Map` of path to text) against a manifest. Returns error strings. */
export function checkSkill(files, manifest, pkg) {
  const errors = [];
  const stale = `regenerate with --update, or it is not in ${pkg} ${manifest.version}`;
  for (const [file, text] of files) {
    const bound = new Map();
    for (const { line, spec, bindings } of scanImports(text, pkg)) {
      const exports = manifest.subpaths[spec];
      if (!exports) {
        errors.push(`${file}:${line}: '${spec}' is not a subpath in the manifest (${stale})`);
        continue;
      }
      for (const { name, local, typeOnly } of bindings) {
        if (typeOnly) continue;
        if (name !== "*" && !Object.hasOwn(exports, name)) {
          errors.push(`${file}:${line}: '${spec}' has no export named '${name}' (${stale})`);
          continue;
        }
        const members = name === "*" ? Object.keys(exports) : exports[name];
        if (!bound.has(local)) bound.set(local, []);
        if (!bound.get(local).some((b) => b.spec === spec && b.name === name)) bound.get(local).push({ spec, name, members });
      }
    }
    for (const { line, local, member } of scanMembers(text, bound)) {
      for (const { spec, name, members } of bound.get(local)) {
        if (!members) errors.push(`${file}:${line}: members of '${name}' from '${spec}' are not in the manifest (${stale})`);
        else if (!members.includes(member)) errors.push(`${file}:${line}: '${local}.${member}' is not on '${spec}' (${stale})`);
      }
    }
    for (const spec of scanSubpaths(text, pkg)) {
      if (!manifest.subpaths[spec]) errors.push(`${file}: '${spec}' is not a subpath in the manifest (${stale})`);
    }
    const pins = codeBlocks(text).filter((b) => expectedOutput(b.text).length > 0).map((b) => exampleHash(b.text));
    if (JSON.stringify(pins) !== JSON.stringify(manifest.examples[file] ?? [])) {
      errors.push(`${file}: an example with '${OUTPUT_MARK.trim()}' output differs from the text that was run (regenerate with --update)`);
    }
  }
  return errors;
}

/** Reads the `.md` and `.mdc` files of one skill directory as a `Map` of repo-relative path to text. Follows no symbolic link. */
export function readSkillFiles(repoRoot, skill) {
  const files = new Map();
  const walk = (rel) => {
    for (const entry of readdirSync(join(repoRoot, rel)).sort()) {
      const child = `${rel}/${entry}`;
      const stat = lstatSync(join(repoRoot, child));
      if (stat.isDirectory()) walk(child);
      else if (stat.isFile() && (child.endsWith(".md") || child.endsWith(".mdc"))) files.set(child, readFileSync(join(repoRoot, child), "utf8"));
    }
  };
  walk(skill);
  return files;
}

/** Static check of every pinned skill in `repoRoot`. Returns error strings. */
export function checkRepo(repoRoot) {
  const errors = [];
  for (const [skill, pkg] of Object.entries(PINNED_SKILLS)) {
    const path = join(repoRoot, "verify", "exports", `${skill}.json`);
    if (!existsSync(path)) {
      errors.push(`verify/exports/${skill}.json: missing manifest for pinned skill '${skill}'`);
      continue;
    }
    errors.push(...checkSkill(readSkillFiles(repoRoot, skill), JSON.parse(readFileSync(path, "utf8")), pkg));
  }
  return errors;
}

/** Runs `source` as a module in `dir` (so bare imports resolve from `dir/node_modules`) and returns its result. */
function runIn(dir, name, source) {
  const file = join(dir, name);
  writeFileSync(file, source);
  const env = { PATH: process.env.PATH ?? "", FORCE_COLOR: "0" };
  const run = spawnSync(process.execPath, [file], { cwd: dir, env, encoding: "utf8", timeout: 120_000 });
  rmSync(file, { force: true });
  return run;
}

const SURFACE_SOURCE = `const wanted = JSON.parse(process.argv[1]);
const own = new Set(["arguments", "caller", "length", "name", "prototype"]);
const out = {};
for (const [spec, names] of Object.entries(wanted)) {
  let mod;
  try { mod = await import(spec); } catch { continue; }
  out[spec] = {};
  if (names.length === 0) continue;
  for (const name of Object.keys(mod).sort()) {
    const v = mod[name];
    const open = names.includes(name) && v !== null && (typeof v === "object" || typeof v === "function");
    out[spec][name] = open ? Object.getOwnPropertyNames(v).filter((k) => !own.has(k)).sort() : null;
  }
}
process.stdout.write(JSON.stringify(out));
`;

/** Rebuilds the manifest of one pinned skill from the package installed in `dir`. Returns error strings. */
function updateSkill(dir, skill, pkg) {
  const files = readSkillFiles(root, skill);
  const wanted = {};
  const errors = [];
  const examples = {};
  for (const [file, text] of files) {
    for (const spec of scanSubpaths(text, pkg)) wanted[spec] ??= [];
    for (const { spec, bindings } of scanImports(text, pkg)) (wanted[spec] ??= []).push(...bindings.map((b) => b.name));
    for (const block of codeBlocks(text)) {
      const expected = expectedOutput(block.text);
      if (expected.length === 0) continue;
      const run = runIn(dir, ".skill-example.mts", `${block.text}\n`);
      const actual = run.stdout.split("\n").map((l) => l.trimEnd());
      if (actual.at(-1) === "") actual.pop();
      if (run.status !== 0 || JSON.stringify(actual) !== JSON.stringify(expected)) {
        errors.push(`${file}:${block.line}: example output differs ${JSON.stringify({ status: run.status, expected, actual, stderr: run.stderr.slice(0, 600) })}`);
      }
      (examples[file] ??= []).push(exampleHash(block.text));
    }
  }
  const surface = spawnSync(process.execPath, ["--input-type=module", "-e", SURFACE_SOURCE, JSON.stringify(wanted)], { cwd: dir, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (surface.status !== 0) return [`could not read ${pkg} in ${dir}: ${surface.stderr.slice(0, 600)}`];
  const { version } = JSON.parse(readFileSync(join(dir, "node_modules", pkg, "package.json"), "utf8"));
  const manifest = { package: pkg, version, subpaths: JSON.parse(surface.stdout), examples };
  errors.push(...checkSkill(files, manifest, pkg));
  if (errors.length === 0) writeFileSync(join(root, "verify", "exports", `${skill}.json`), `${JSON.stringify(manifest, null, 1)}\n`);
  return errors;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const update = process.argv.indexOf("--update");
  const dir = update === -1 ? null : resolve(process.argv[update + 1] ?? "");
  const errors = dir === null ? checkRepo(root) : Object.entries(PINNED_SKILLS).flatMap(([skill, pkg]) => updateSkill(dir, skill, pkg));
  for (const error of errors) console.error(error);
  console.log(`${Object.keys(PINNED_SKILLS).length} pinned skill(s), ${errors.length} error(s)`);
  process.exit(errors.length === 0 ? 0 : 1);
}

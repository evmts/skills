import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  PINNED_SKILLS,
  UNVERIFIED_SKILLS,
  checkRepo,
  checkSkill,
  codeBlocks,
  expectedOutput,
  readSkillFiles,
  scanImports,
  scanMembers,
  scanSubpaths,
} from "../scripts/check-skill-exports.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = PINNED_SKILLS.voltaire;
const manifest = JSON.parse(readFileSync(join(root, "verify/exports/voltaire.json"), "utf8"));
const files = readSkillFiles(root, "voltaire");
const effectPkg = PINNED_SKILLS["voltaire-effect"];
const effectManifest = JSON.parse(readFileSync(join(root, "verify/exports/voltaire-effect.json"), "utf8"));
const effectFiles = readSkillFiles(root, "voltaire-effect");

/** Errors of the real skill after `edit` rewrites one of its files. */
function errorsAfter(file, edit) {
  const before = files.get(file);
  const after = edit(before);
  assert.notEqual(after, before, `the edit must change ${file}`);
  return checkSkill(new Map([...files, [file, after]]), manifest, pkg);
}

/** Errors of the real voltaire-effect skill after `edit` rewrites one of its files. */
function effectErrorsAfter(file, edit) {
  const before = effectFiles.get(file);
  const after = edit(before);
  assert.notEqual(after, before, `the edit must change ${file}`);
  return checkSkill(new Map([...effectFiles, [file, after]]), effectManifest, effectPkg);
}

test("pinned skills match their manifests", () => {
  assert.deepEqual(checkRepo(root), []);
  for (const [skill, skillPkg] of Object.entries(PINNED_SKILLS)) {
    const skillManifest = JSON.parse(readFileSync(join(root, `verify/exports/${skill}.json`), "utf8"));
    const skillFiles = readSkillFiles(root, skill);
    assert.equal(skillManifest.package, skillPkg);
    assert.match(skillFiles.get(`${skill}/SKILL.md`), new RegExp(`\`${skillPkg}\` ${skillManifest.version.replaceAll(".", "\\.")}`));
  }
});

test("every skill directory is pinned or listed as unverified", () => {
  const skills = readdirSync(root).filter((d) => !d.startsWith(".") && statSync(join(root, d)).isDirectory())
    .filter((d) => { try { return statSync(join(root, d, "SKILL.md")).isFile(); } catch { return false; } });
  const known = [...Object.keys(PINNED_SKILLS), ...Object.keys(UNVERIFIED_SKILLS)].sort();
  assert.deepEqual(skills.sort(), known);
  for (const issue of Object.values(UNVERIFIED_SKILLS)) assert.match(issue, /^https:\/\/github\.com\/evmts\/skills\/issues\/\d+$/);
});

test("the imports the skill shipped with on 2026-12-05 are rejected", () => {
  const named = errorsAfter("voltaire/SKILL.md", (s) => s.replace("import * as Transaction from '@tevm/voltaire/Transaction';", "import { Transaction } from '@tevm/voltaire/Transaction';"));
  assert.ok(named.some((e) => e.includes("has no export named 'Transaction'")), named.join("\n"));
  for (const member of ["encodeFunction", "decodeFunction", "decodeLog", "encodePacked"]) {
    const errors = errorsAfter("voltaire/references/PRIMITIVES.md", (s) => s.replace(`\n${member}(abi,`, `\nAbi.${member}(abi,`).replace(`\n${member}(types,`, `\nAbi.${member}(types,`));
    assert.ok(errors.some((e) => e.includes(`'Abi.${member}' is not on '@tevm/voltaire/Abi'`)), `${member}: ${errors.join("\n")}`);
  }
  const type = errorsAfter("voltaire/references/PATTERNS.md", (s) => s.replace("amount: BrandedUint256", "amount: Uint.Type"));
  assert.ok(type.some((e) => e.includes("'Uint.Type' is not on '@tevm/voltaire/Uint'")), type.join("\n"));
});

test("the voltaire-effect imports and subpaths from issue #1 are rejected", () => {
  for (const missing of ["ERC20_ABI", "FallbackProvider", "SignerFromPrivateKey", "withRpcRetry"]) {
    const errors = effectErrorsAfter("voltaire-effect/SKILL.md", (s) =>
      s.replace("import { Contract, TestProvider } from 'voltaire-effect';", `import { Contract, ${missing} } from 'voltaire-effect';`),
    );
    assert.ok(errors.some((e) => e.includes(`'voltaire-effect' has no export named '${missing}'`)), `${missing}: ${errors.join("\n")}`);
  }
  for (const subpath of ["voltaire-effect/errors", "voltaire-effect/streams", "voltaire-effect/transport", "voltaire-effect/contract"]) {
    const errors = effectErrorsAfter("voltaire-effect/SKILL.md", (s) => `${s}\nSee \`${subpath}\`.\n`);
    assert.ok(errors.some((e) => e.includes(`'${subpath}' is not a subpath`)), `${subpath}: ${errors.join("\n")}`);
  }
  const mutated = effectErrorsAfter("voltaire-effect/SKILL.md", (s) => s.replace("// => 4660n\n", "// => 9999n\n"));
  assert.ok(mutated.some((e) => e.includes("differs from the text that was run")), mutated.join("\n"));
});

test("an unknown subpath is rejected in an import and in prose", () => {
  const imported = errorsAfter("voltaire/SKILL.md", (s) => s.replace("from '@tevm/voltaire/Rlp'", "from '@tevm/voltaire/Nope'"));
  assert.ok(imported.some((e) => e.includes("'@tevm/voltaire/Nope' is not a subpath")), imported.join("\n"));
  const prose = errorsAfter("voltaire/references/PRIMITIVES.md", (s) => `${s}\nSee \`@tevm/voltaire/Nope\`.\n`);
  assert.ok(prose.some((e) => e.includes("'@tevm/voltaire/Nope' is not a subpath")), prose.join("\n"));
});

test("an example cannot change without being run again", () => {
  const output = errorsAfter("voltaire/SKILL.md", (s) => s.replace("// => 0xa9059cbb\n", "// => 0xdeadbeef\n"));
  assert.ok(output.some((e) => e.includes("differs from the text that was run")), output.join("\n"));
  const added = errorsAfter("voltaire/voltaire.mdc", (s) => `${s}\n\`\`\`typescript\nconsole.log(1); // => 2\n\`\`\`\n`);
  assert.ok(added.some((e) => e.startsWith("voltaire/voltaire.mdc: an example")), added.join("\n"));
});

test("a member that is not in the manifest is rejected for every imported name", () => {
  let state = 0x2545f491;
  const next = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0), state);
  const text = files.get("voltaire/SKILL.md");
  const locals = [...new Set(scanImports(text, pkg).flatMap((i) => i.bindings.filter((b) => !b.typeOnly).map((b) => b.local)))];
  assert.ok(locals.length >= 10);
  for (let i = 0; i < 300; i++) {
    const local = locals[next() % locals.length];
    const member = `zz${next().toString(36)}`;
    const errors = checkSkill(new Map([...files, ["voltaire/SKILL.md", `${text}\n${local}.${member}(1);\n`]]), manifest, pkg);
    assert.ok(errors.some((e) => e.includes(`'${local}.${member}' is not on`)), `${local}.${member}`);
  }
});

test("scanners read imports, members, subpaths, and stated output", () => {
  assert.deepEqual(scanImports("import * as Uint from '@tevm/voltaire/Uint';\nimport { Address, type AddressType, Hex as H } from \"@tevm/voltaire\";\nimport x from 'other';", pkg), [
    { line: 1, spec: "@tevm/voltaire/Uint", bindings: [{ name: "*", local: "Uint", typeOnly: false }] },
    { line: 2, spec: "@tevm/voltaire", bindings: [
      { name: "Address", local: "Address", typeOnly: false },
      { name: "AddressType", local: "AddressType", typeOnly: true },
      { name: "Hex", local: "H", typeOnly: false },
    ] },
  ]);
  assert.deepEqual(scanMembers("Uint.plus(a, Uint.from(1n)); other.Uint.x; Uint. MyUint.y", new Set(["Uint"])), [
    { line: 1, local: "Uint", member: "plus" },
    { line: 1, local: "Uint", member: "from" },
  ]);
  assert.deepEqual([...scanSubpaths("`@tevm/voltaire/Abi`, '@tevm/voltaire/wasm'; @tevm/voltaire/* and @tevm/voltaire/a/b/.", pkg)], ["@tevm/voltaire/Abi", "@tevm/voltaire/wasm", "@tevm/voltaire/a/b"]);
  const [block] = codeBlocks("text\n```ts\nconsole.log(1); // => 1\nlog(2);\n// => two words \n```\nmore");
  assert.equal(block.line, 2);
  assert.deepEqual(expectedOutput(block.text), ["1", "two words"]);
});

test("scanners stay linear on a hostile 512 KiB line", () => {
  const hostile = `${"import ".repeat(20000)}${". ".repeat(60000)}${"@tevm/voltaire/".repeat(15000)}`;
  const started = performance.now();
  scanImports(hostile, pkg);
  scanMembers(hostile, new Set(["import"]));
  scanSubpaths(hostile, pkg);
  codeBlocks(`${"```\n".repeat(40000)}`);
  assert.ok(performance.now() - started < 2000);
});

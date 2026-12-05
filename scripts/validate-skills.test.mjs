import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { parseFrontmatter, validateSkills } from "./validate-skills.mjs";

test("parseFrontmatter parses block scalar description and nested metadata", () => {
  const md = `---
name: sample
description: >
  Line one
  line two
license: MIT
compatibility: Claude Code
metadata:
  author: TEVM
  version: "2.0"
  docs: https://voltaire.tevm.sh
  github: https://github.com/evmts/voltaire
---

# Sample
`;
  const fm = parseFrontmatter(md);
  assert.equal(fm.name, "sample");
  assert.equal(fm.description, "Line one line two");
  assert.equal(fm.metadata.version, "2.0");
  assert.equal(fm.metadata.docs, "https://voltaire.tevm.sh");
});

test("validateSkills passes on the live repository", async () => {
  const res = await validateSkills({ checkUrls: false });
  assert.deepEqual(res.errors, []);
  assert.deepEqual(res.skillDirs, ["voltaire", "voltaire-effect"]);
});

test("validateSkills catches broken relative links, mismatched skill names, and stale APIs", async () => {
  const dir = mkdtempSync(join(tmpdir(), "skills-test-"));
  try {
    mkdirSync(join(dir, "demo"));
    writeFileSync(join(dir, "README.md"), "# Skills\n");
    writeFileSync(
      join(dir, "demo", "SKILL.md"),
      `---
name: wrong-name
description: demo skill
license: MIT
compatibility: Claude Code
metadata:
  author: TEVM
  version: "1.0"
  docs: https://voltaire-effect.tevm.sh
  github: https://github.com/evmts/voltaire
---

See [missing](./missing.md) and \`import * as U from '@tevm/voltaire/Uint256'\`.
`
    );

    const res = await validateSkills({ repoRoot: dir, checkUrls: false });
    assert.ok(res.errors.some((e) => e.includes('must match directory name "demo"')));
    assert.ok(res.errors.some((e) => e.includes('missing catalog entry for skill "demo"')));
    assert.ok(res.errors.some((e) => e.includes('broken relative link "./missing.md"')));
    assert.ok(res.errors.some((e) => e.includes("nonexistent @tevm/voltaire subpath export")));
    assert.ok(res.errors.some((e) => e.includes("voltaire-effect.tevm.sh")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

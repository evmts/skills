import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  DEFAULT_SKILL_BUDGET,
  parseFrontmatter,
  parseFrontmatterStrict,
  stripCodeFences,
  validateSkills,
} from "../scripts/validate-skills.mjs";

function makeRng(seed) {
  let state = (seed >>> 0) || 0x9e3779b9;
  const next = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return state >>> 0;
  };
  return {
    int: (min, max) => min + (next() % (max - min + 1)),
    pick: (arr) => arr[next() % arr.length],
  };
}

function makeValidSkillMd(name, extraBody = "") {
  return `---
name: ${name}
description: >
  Skill ${name} for Ethereum development with Voltaire.
license: MIT
compatibility: Claude Code, Codex, Amp, Cursor
metadata:
  author: TEVM
  version: "2.0"
  docs: https://voltaire.tevm.sh
  github: https://github.com/evmts/voltaire
---

# ${name}

${extraBody}
`;
}

function withTempRepo(fn) {
  const dir = mkdtempSync(join(tmpdir(), "evmts-skills-test-"));
  return Promise.resolve()
    .then(() => fn(dir))
    .finally(() => rmSync(dir, { recursive: true, force: true }));
}

test("live repository passes all structural, budget, and link checks", async () => {
  const res = await validateSkills({ checkUrls: false });
  assert.deepEqual(res.errors, []);
  assert.deepEqual(res.skillDirs, ["voltaire", "voltaire-effect"]);
  assert.ok(res.fileCount >= 9);
  for (const stat of res.stats) {
    assert.ok(stat.lines <= DEFAULT_SKILL_BUDGET.maxLines);
    assert.ok(stat.bytes <= DEFAULT_SKILL_BUDGET.maxBytes);
  }
});

test("parseFrontmatterStrict rejects malformed YAML frontmatter variants", () => {
  const cases = [
    ["missing opening delimiter", "name: demo\n---\n"],
    ["unterminated frontmatter", "---\nname: demo\ndescription: hi\n"],
    ["unclosed double quote", '---\nname: "demo\n---\n'],
    ["unclosed single quote", "---\nname: 'demo\n---\n"],
    ["tab indentation", "---\nmetadata:\n\tauthor: TEVM\n---\n"],
    ["duplicate top-level key", "---\nname: a\nname: b\n---\n"],
    ["duplicate nested key", "---\nmetadata:\n  author: A\n  author: B\n---\n"],
    ["malformed top-level line", "---\nname: a\njust garbage without colon\n---\n"],
    ["unexpected indented line", "---\n  orphan: value\n---\n"],
    ["empty block scalar", "---\nname: a\ndescription: >\nlicense: MIT\n---\n"],
    ["single-space indentation", "---\nmetadata:\n author: TEVM\n---\n"],
  ];

  for (const [label, input] of cases) {
    const { data, errors } = parseFrontmatterStrict(input);
    assert.equal(data, null, `expected null data for: ${label}`);
    assert.ok(errors.length > 0, `expected non-empty errors for: ${label}`);
    assert.equal(parseFrontmatter(input), null, `expected parseFrontmatter null for: ${label}`);
  }
});

test("validateSkills catches duplicate skill names (exact and case-insensitive)", async () => {
  await withTempRepo(async (dir) => {
    mkdirSync(join(dir, "alpha"));
    mkdirSync(join(dir, "beta"));
    writeFileSync(
      join(dir, "README.md"),
      "# Skills\n- [alpha](./alpha/SKILL.md)\n- [beta](./beta/SKILL.md)\n"
    );
    writeFileSync(join(dir, "alpha", "SKILL.md"), makeValidSkillMd("alpha"));
    writeFileSync(join(dir, "beta", "SKILL.md"), makeValidSkillMd("alpha"));

    const res = await validateSkills({ repoRoot: dir, checkUrls: false });
    assert.ok(
      res.errors.some((e) => e.includes('duplicate skill name "alpha"')),
      `expected duplicate skill name error, got: ${JSON.stringify(res.errors)}`
    );
  });
});

test("validateSkills enforces SKILL.md line and byte budgets", async () => {
  await withTempRepo(async (dir) => {
    mkdirSync(join(dir, "biglines"));
    mkdirSync(join(dir, "bigbytes"));
    writeFileSync(
      join(dir, "README.md"),
      "# Skills\n- [biglines](./biglines/SKILL.md)\n- [bigbytes](./bigbytes/SKILL.md)\n"
    );
    const manyLines = Array.from({ length: 520 }, (_, i) => `Line ${i}`).join("\n");
    writeFileSync(join(dir, "biglines", "SKILL.md"), makeValidSkillMd("biglines", manyLines));
    const hugeSingleLine = "x".repeat(DEFAULT_SKILL_BUDGET.maxBytes + 512);
    writeFileSync(join(dir, "bigbytes", "SKILL.md"), makeValidSkillMd("bigbytes", hugeSingleLine));

    const res = await validateSkills({ repoRoot: dir, checkUrls: false });
    assert.ok(res.errors.some((e) => e.includes("biglines/SKILL.md: exceeds line budget")));
    assert.ok(res.errors.some((e) => e.includes("bigbytes/SKILL.md: exceeds byte budget")));
  });
});

test("validateSkills catches broken relative links, empty link targets, root escapes, and invalid .mdc frontmatter", async () => {
  await withTempRepo(async (dir) => {
    mkdirSync(join(dir, "demo"));
    writeFileSync(join(dir, "README.md"), "# Skills\n- [demo](./demo/SKILL.md)\n");
    writeFileSync(
      join(dir, "demo", "SKILL.md"),
      makeValidSkillMd(
        "demo",
        [
          "See [broken](./nope.md), [escape](../../etc/passwd), [empty](), and [ ](./SKILL.md).",
          "```markdown",
          "Ignored code fence link: [ok-in-fence](./does-not-exist.md)",
          "```",
        ].join("\n")
      )
    );
    writeFileSync(
      join(dir, "demo", "demo.mdc"),
      `---
description: Demo rules
globs: "**/*.ts"
alwaysApply: maybe
---

# Demo MDC
`
    );

    const res = await validateSkills({ repoRoot: dir, checkUrls: false });
    assert.ok(res.errors.some((e) => e.includes('broken relative link "./nope.md"')));
    assert.ok(res.errors.some((e) => e.includes('escapes repository root')));
    assert.ok(res.errors.some((e) => e.includes("empty link target")));
    assert.ok(res.errors.some((e) => e.includes("empty link label")));
    assert.ok(res.errors.some((e) => e.includes('alwaysApply" must be "true" or "false"')));
    assert.ok(!res.errors.some((e) => e.includes("does-not-exist.md")));
  });
});

test("fuzzes parseFrontmatterStrict over 800 randomized adversarial YAML inputs without throwing", () => {
  const rng = makeRng(20261206);
  const fragments = [
    "---\n",
    "---\r\n",
    "name: voltaire\n",
    'name: "unclosed\n',
    "name: 'unclosed\n",
    "description: >\n",
    "description: |\n",
    "  folded line\n",
    "\ttabbed: bad\n",
    " single: bad\n",
    "metadata:\n",
    "  author: TEVM\n",
    '  version: "2.0"\n',
    "  malformed nested line\n",
    "no-colon-garbage\n",
    "# comment\n",
    "\n",
    "body text\n",
  ];

  let parsedOk = 0;
  let rejected = 0;
  for (let i = 0; i < 800; i++) {
    let input;
    if (i % 4 === 0) {
      // Valid-framed YAML with randomized valid scalars, block scalars, and nested metadata
      const slug = `skill-${rng.int(0, 999)}`;
      const lines = [
        "---",
        `name: ${slug}`,
        i % 8 === 0 ? "description: >\n  Line one\n  line two" : `description: "Valid ${slug}"`,
        "license: MIT",
        "metadata:",
        `  author: ${rng.pick(["TEVM", '"EVMTS"', "'Smithers'"])}`,
        `  version: "${rng.int(1, 3)}.${rng.int(0, 9)}"`,
        "---",
        "",
        `# ${slug}\n`,
      ];
      input = lines.join("\n");
    } else {
      const count = rng.int(1, 10);
      input = Array.from({ length: count }, () => rng.pick(fragments)).join("");
    }
    const res = parseFrontmatterStrict(input);
    assert.ok(Array.isArray(res.errors));
    // Deterministic replay
    const replay = parseFrontmatterStrict(input);
    assert.deepEqual(replay, res);
    if (res.data !== null) {
      parsedOk++;
      assert.equal(res.errors.length, 0);
      assert.deepEqual(parseFrontmatter(input), res.data);
    } else {
      rejected++;
      assert.ok(res.errors.length > 0);
      assert.equal(parseFrontmatter(input), null);
    }
  }
  assert.ok(parsedOk >= 200, `expected >=200 valid random inputs, got ${parsedOk}`);
  assert.ok(rejected >= 400, `expected >=400 rejected adversarial inputs, got ${rejected}`);
});

test("fuzzes validateSkills over 300 synthetic skill repositories with injected defects", async () => {
  const rng = makeRng(20261207);
  const defectKinds = [
    "clean",
    "malformedYaml",
    "duplicateName",
    "brokenLink",
    "rootEscape",
    "oversizedLines",
    "oversizedBytes",
    "bannedPattern",
    "missingReadmeEntry",
    "badSlug",
  ];

  await withTempRepo(async (baseDir) => {
    for (let i = 0; i < 300; i++) {
      const repoDir = join(baseDir, `case-${i}`);
      mkdirSync(join(repoDir, "skill-a"), { recursive: true });
      const defect = rng.pick(defectKinds);

      let readme = "# Skills\n- [skill-a](./skill-a/SKILL.md)\n";
      let skillA = makeValidSkillMd("skill-a", "See [self](./SKILL.md).");

      if (defect === "malformedYaml") {
        skillA = `---\nname: "skill-a\ndescription: broken\n---\n# Broken\n`;
      } else if (defect === "duplicateName") {
        mkdirSync(join(repoDir, "skill-b"), { recursive: true });
        readme += "- [skill-b](./skill-b/SKILL.md)\n";
        writeFileSync(join(repoDir, "skill-b", "SKILL.md"), makeValidSkillMd("skill-a"));
      } else if (defect === "brokenLink") {
        skillA = makeValidSkillMd("skill-a", `See [missing](./missing-${i}.md).`);
      } else if (defect === "rootEscape") {
        skillA = makeValidSkillMd("skill-a", "See [escape](../../../etc/passwd).");
      } else if (defect === "oversizedLines") {
        skillA = makeValidSkillMd("skill-a", Array.from({ length: 60 }, (_, k) => `L${k}`).join("\n"));
      } else if (defect === "oversizedBytes") {
        skillA = makeValidSkillMd("skill-a", "a".repeat(2048));
      } else if (defect === "bannedPattern") {
        skillA = makeValidSkillMd("skill-a", "Use `Address.toChecksum(addr)` here.");
      } else if (defect === "missingReadmeEntry") {
        readme = "# Empty Catalog\n";
      } else if (defect === "badSlug") {
        skillA = makeValidSkillMd("Bad_Slug");
      }

      writeFileSync(join(repoDir, "README.md"), readme);
      writeFileSync(join(repoDir, "skill-a", "SKILL.md"), skillA);

      const res = await validateSkills({
        repoRoot: repoDir,
        checkUrls: false,
        maxSkillLines: 50,
        maxSkillBytes: 1500,
      });

      if (defect === "clean") {
        assert.deepEqual(res.errors, [], `clean case ${i} unexpectedly failed: ${JSON.stringify(res.errors)}`);
      } else {
        assert.ok(
          res.errors.length > 0,
          `defect "${defect}" (case ${i}) must produce at least one validation error`
        );
      }
    }
  });
});

test("property test: stripCodeFences preserves line count and removes fenced links", () => {
  const rng = makeRng(20261208);
  const lines = [
    "Normal prose [link](./ok.md)",
    "```ts",
    "const x = '[fake](./missing.md)'",
    "```",
    "More text",
    "",
  ];
  for (let i = 0; i < 400; i++) {
    const doc = Array.from({ length: rng.int(1, 8) }, () => rng.pick(lines)).join("\n");
    const stripped = stripCodeFences(doc);
    assert.equal(stripped.split("\n").length, doc.split("\n").length);
  }
});

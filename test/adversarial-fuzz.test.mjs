import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  countLines,
  extractMarkdownLinks,
  parseFrontmatterStrict,
  resolveRelativeLink,
  stripCodeFences,
  trimTrailingUrlPunctuation,
  urlProbeVerdict,
  validateSkills,
} from "../scripts/validate-skills.mjs";
import { legacy, makeRng, targetNames, targets } from "./fuzz/lib.mjs";

const CASES_PER_TARGET = 4000;

function skillMd(name, body = "") {
  return `---
name: ${name}
description: Skill ${name}.
license: MIT
compatibility: Claude Code
metadata:
  author: TEVM
  version: "2.0"
  docs: https://voltaire.tevm.sh
  github: https://github.com/evmts/voltaire
---

# ${name}

${body}
`;
}

async function withRepo(files, fn) {
  const dir = mkdtempSync(join(tmpdir(), "evmts-skills-adv-"));
  try {
    for (const [rel, content] of Object.entries(files)) {
      mkdirSync(join(dir, rel, ".."), { recursive: true });
      writeFileSync(join(dir, rel), content);
    }
    return await fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const README = "# Skills\n- [demo](./demo/SKILL.md)\n";

for (const [index, name] of targetNames.entries()) {
  test(`fuzz target ${name}: ${CASES_PER_TARGET} seeded cases`, () => {
    const rng = makeRng(20261206 + index * 7919);
    for (let i = 0; i < CASES_PER_TARGET; i++) targets[name](rng);
  });
}

test("differential fuzz targets exercise both verdicts (non-vacuity)", () => {
  const rng = makeRng(424242);
  let strippedSomething = 0;
  let foundLinks = 0;
  const fenceAlphabet = ["```", "```", "\n", "\n", "a", "[x](y)", " "];
  const linkAlphabet = ["[", "]", "(", ")", "](", "a", " "];
  for (let i = 0; i < 2000; i++) {
    const doc = rng.tokens(fenceAlphabet, 0, 30).join("");
    if (legacy.stripCodeFences(doc) !== doc) strippedSomething++;
    if (legacy.inlineLinks(rng.tokens(linkAlphabet, 0, 30).join("")).length > 0) foundLinks++;
  }
  assert.ok(strippedSomething >= 200, `only ${strippedSomething} documents contained a closed fence`);
  assert.ok(foundLinks >= 200, `only ${foundLinks} documents contained a link`);
});

test("regression: __proto__ keys cannot smuggle required fields through the prototype chain", () => {
  const top = parseFrontmatterStrict("---\n__proto__:\n  name: smuggled\n  license: MIT\n---\n");
  assert.equal(top.data, null);
  assert.ok(top.errors.some((e) => e.includes('reserved frontmatter key "__proto__"')));
  const nested = parseFrontmatterStrict("---\nmetadata:\n  __proto__: x\n---\n");
  assert.equal(nested.data, null);
  assert.ok(nested.errors.some((e) => e.includes('reserved nested key "metadata.__proto__"')));
  assert.equal({}.name, undefined, "Object.prototype stays clean");
});

test("regression: a SKILL.md with __proto__-inherited fields is rejected by validateSkills", async () => {
  const smuggled = `---
__proto__:
  name: demo
  description: inherited
  license: MIT
  compatibility: Claude Code
metadata:
  author: TEVM
  version: "2.0"
  docs: https://voltaire.tevm.sh
  github: https://github.com/evmts/voltaire
---
# demo
`;
  await withRepo({ "README.md": README, "demo/SKILL.md": smuggled }, async (dir) => {
    const res = await validateSkills({ repoRoot: dir });
    assert.ok(res.errors.some((e) => e.includes("malformed YAML frontmatter")), JSON.stringify(res.errors));
  });
});

test("regression: countLines matches wc -l semantics (no off-by-one for a trailing newline)", async () => {
  assert.equal(countLines(""), 0);
  assert.equal(countLines("a"), 1);
  assert.equal(countLines("a\n"), 1);
  assert.equal(countLines("a\nb"), 2);
  assert.equal(countLines("a\nb\n"), 2);
  assert.equal(countLines("\n\n"), 2);
  assert.equal(countLines("a\r\nb\r\n"), 2);

  const header = skillMd("demo");
  const headerLines = countLines(header);
  const exact = header + "x\n".repeat(500 - headerLines);
  const over = exact + "x\n";
  assert.equal(countLines(exact), 500);
  await withRepo({ "README.md": README, "demo/SKILL.md": exact }, async (dir) => {
    const res = await validateSkills({ repoRoot: dir });
    assert.deepEqual(res.errors, [], "a newline-terminated 500-line SKILL.md is within the 500-line budget");
    assert.equal(res.stats[0].lines, 500);
  });
  await withRepo({ "README.md": README, "demo/SKILL.md": over }, async (dir) => {
    const res = await validateSkills({ repoRoot: dir });
    assert.ok(res.errors.some((e) => e.includes("exceeds line budget (501 lines > max 500)")));
  });
});

test("regression: titled, angle-bracket, image, and reference-definition links are validated", async () => {
  const body = [
    'See [titled](./missing-titled.md "Title") and [single](./missing-single.md \'T\').',
    "See [angle](<./missing-angle.md>) and ![image](./missing-image.png).",
    "[ref]: ./missing-ref.md",
    "[escape-ref]: <../../outside.md>",
    '[ok](./SKILL.md "exists") and [^1] footnote.',
    "[^1]: ./footnotes-are-not-links.md",
  ].join("\n");
  await withRepo({ "README.md": README, "demo/SKILL.md": skillMd("demo", body) }, async (dir) => {
    const { errors } = await validateSkills({ repoRoot: dir });
    for (const missing of ["missing-titled.md", "missing-single.md", "missing-angle.md", "missing-image.png", "missing-ref.md"]) {
      assert.ok(errors.some((e) => e.includes(`broken relative link "./${missing}"`)), `${missing}: ${JSON.stringify(errors)}`);
    }
    assert.ok(errors.some((e) => e.includes('"../../outside.md" escapes repository root')));
    assert.ok(!errors.some((e) => e.includes("footnotes-are-not-links")));
    assert.equal(errors.length, 6, JSON.stringify(errors));
  });
});

test("regression: a file whose name starts with '..' inside the repo is not a root escape", async () => {
  const files = {
    "README.md": "# Skills\n- [demo](./demo/SKILL.md)\n- [notes](./..notes.md)\n",
    "..notes.md": "# Notes\n",
    "demo/SKILL.md": skillMd("demo", "See [notes](../..notes.md)."),
  };
  await withRepo(files, async (dir) => {
    const res = await validateSkills({ repoRoot: dir });
    assert.deepEqual(res.errors, []);
  });
  assert.equal(resolveRelativeLink("/r", "/r", "..notes.md").escapes, false);
  assert.equal(resolveRelativeLink("/r", "/r", "..").escapes, true);
  assert.equal(resolveRelativeLink("/r", "/r", "../x").escapes, true);
  assert.equal(resolveRelativeLink("/r", "/r/a", "../../r/b").escapes, false);
  assert.equal(resolveRelativeLink("/r", "/r", "/etc/passwd").escapes, true);
});

test("regression: symbolic links (dangling, cyclic, or escaping) are reported and never followed", async () => {
  await withRepo({ "README.md": README, "demo/SKILL.md": skillMd("demo") }, async (dir) => {
    symlinkSync(join(dir, "does-not-exist"), join(dir, "demo", "dangling.md"));
    symlinkSync(dir, join(dir, "demo", "cycle"));
    symlinkSync("/etc", join(dir, "linked-skill"));
    const res = await validateSkills({ repoRoot: dir });
    assert.deepEqual(res.skillDirs, ["demo"]);
    for (const rel of ["demo/dangling.md", "demo/cycle", "linked-skill"]) {
      assert.ok(res.errors.some((e) => e === `${rel}: symbolic links are not allowed (skills must be self-contained)`), rel);
    }
    assert.equal(res.errors.length, 3, JSON.stringify(res.errors));
  });
});

test("regression: URL probe verdict is fail-closed", () => {
  assert.equal(urlProbeVerdict(200), true);
  assert.equal(urlProbeVerdict(299), true);
  assert.equal(urlProbeVerdict(404), false);
  assert.equal(urlProbeVerdict(500), false);
  assert.equal(urlProbeVerdict(403), false, "a 403 HEAD without a GET is never accepted");
  assert.equal(urlProbeVerdict(405, 200), true);
  assert.equal(urlProbeVerdict(403, 404), false);
  assert.equal(urlProbeVerdict(200, 500), true, "GET status is ignored unless the HEAD needed a fallback");
  assert.equal(urlProbeVerdict(undefined), false);
  assert.equal(urlProbeVerdict("200"), false);
});

test("complexity guard: every scanner stays linear on 512 KiB adversarial inputs", async () => {
  const n = 512 * 1024;
  const budgetMs = 2500;
  const timed = (label, fn) => {
    const t0 = performance.now();
    fn();
    const ms = performance.now() - t0;
    assert.ok(ms < budgetMs, `${label} took ${ms.toFixed(0)} ms on ${n} code units (budget ${budgetMs} ms)`);
  };
  timed("links: unclosed brackets", () => extractMarkdownLinks("[".repeat(n)));
  timed("links: unclosed destinations", () => extractMarkdownLinks("[a](".repeat(n / 4)));
  timed("links: shared close bracket", () => extractMarkdownLinks(`${"[".repeat(n / 2)}](${"x".repeat(n / 2)}`));
  timed("links: unclosed angle destinations", () => extractMarkdownLinks("[a](<".repeat(n / 5)));
  timed("links: unclosed titles", () => extractMarkdownLinks('[a](b "'.repeat(n / 7)));
  timed("links: reference-definition lookalikes", () => extractMarkdownLinks("[".repeat(n) + "\n[a]:"));
  timed("fences: unclosed openers", () => stripCodeFences("```js\n".repeat(n / 6)));
  timed("fences: many closed blocks", () => stripCodeFences("```\nx\n```\n".repeat(n / 10)));
  timed("urls: dotted tail", () => trimTrailingUrlPunctuation(`http://x${".".repeat(n)}x${".".repeat(n)}`));
  timed("frontmatter: whitespace run before U+2028", () =>
    parseFrontmatterStrict(`---\nk:${" ".repeat(n)} x \n---\n`));
  timed("frontmatter: nested whitespace run before U+2028", () =>
    parseFrontmatterStrict(`---\nm:\n  k:${" ".repeat(n)} x \n---\n`));
  timed("frontmatter: many short lines", () => parseFrontmatterStrict(`---\n${"k: v\n".repeat(n / 5)}---\n`));

  const hostile = [
    "[".repeat(n / 4),
    "[a](".repeat(n / 16),
    "```js\n".repeat(n / 24),
    `http://x${".".repeat(n / 4)}x`,
  ].join("\n");
  await withRepo(
    { "README.md": README, "demo/SKILL.md": skillMd("demo"), "demo/references/HOSTILE.md": hostile },
    async (dir) => {
      const t0 = performance.now();
      const res = await validateSkills({ repoRoot: dir });
      const ms = performance.now() - t0;
      assert.deepEqual(res.errors, []);
      assert.ok(ms < budgetMs, `validateSkills took ${ms.toFixed(0)} ms on a hostile reference file`);
    }
  );
});

test("fuzzes validateSkills over 240 synthetic repositories with adversarial link and frontmatter defects", async () => {
  const rng = makeRng(20261209);
  const defects = {
    clean: () => ({ body: 'See [self](./SKILL.md "self") and [ref-ok].\n\n[ref-ok]: ./SKILL.md', bad: false }),
    titledBroken: (i) => ({ body: `[x](./gone-${i}.md "t")`, bad: true }),
    angleBroken: (i) => ({ body: `[x](<./gone-${i}.md>)`, bad: true }),
    referenceBroken: (i) => ({ body: `[x]: ./gone-${i}.md`, bad: true }),
    referenceEscape: () => ({ body: "[x]: ../../../etc/hosts", bad: true }),
    imageBroken: (i) => ({ body: `![x](./gone-${i}.png)`, bad: true }),
    fencedBrokenIsIgnored: (i) => ({ body: "```md\n[x](./gone-" + i + ".md)\n```", bad: false }),
    unclosedFenceStillChecked: (i) => ({ body: "```md\n[x](./gone-" + i + ".md)\n", bad: true }),
    protoSmuggle: () => ({ frontmatterPrefix: "__proto__:\n  license: MIT\n", bad: true }),
    duplicateKey: () => ({ frontmatterPrefix: "license: MIT\n", bad: true }),
  };
  const kinds = Object.keys(defects);
  const seen = new Set();
  for (let i = 0; i < 240; i++) {
    const kind = rng.pick(kinds);
    seen.add(kind);
    const { body = "", frontmatterPrefix = "", bad } = defects[kind](i);
    const skill = skillMd("demo", body).replace("---\n", `---\n${frontmatterPrefix}`);
    await withRepo({ "README.md": README, "demo/SKILL.md": skill }, async (dir) => {
      const res = await validateSkills({ repoRoot: dir });
      assert.equal(res.errors.length > 0, bad, `${kind} (case ${i}): ${JSON.stringify(res.errors)}`);
    });
  }
  assert.equal(seen.size, kinds.length, "every defect kind was exercised");
});

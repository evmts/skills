# Authoring Skills for `evmts/skills`

This guide documents how to create, structure, and validate cross-platform AI agent skills in `evmts/skills` (supporting Claude Code, OpenAI Codex, Amp, and Cursor).

## 1. Directory Layout

Every skill lives in its own lowercase kebab-case top-level directory:

```text
<skill-name>/
├── SKILL.md            # Entry-point skill prompt (<= 500 lines, <= 24 KiB)
├── <skill-name>.mdc    # Optional Cursor rule mirror
└── references/         # Progressive-disclosure deep-dive docs
    ├── API.md
    └── PATTERNS.md
```

Keep `SKILL.md` focused on high-signal decision criteria, installation, and canonical quick-start snippets. Move exhaustive module catalogs and long recipes into `references/` so agent context stays lean.

## 2. `SKILL.md` YAML Frontmatter Schema

Every `<skill-name>/SKILL.md` must begin with strict YAML frontmatter delimited by `---` lines (spaces only — no tab indentation, no unclosed quotes, no duplicate keys):

```yaml
---
name: my-skill
description: >
  One-to-three sentence summary describing when an agent should load this skill
  and when to route to a sibling skill instead.
license: MIT
compatibility: Claude Code, Codex, Amp, Cursor
metadata:
  author: TEVM
  version: "2.0"
  docs: https://voltaire.tevm.sh
  github: https://github.com/evmts/voltaire
---
```

Required invariants enforced by [`scripts/validate-skills.mjs`](../scripts/validate-skills.mjs):

- `name` must be a lowercase kebab-case slug (`^[a-z0-9][a-z0-9-]*$`), must match the directory name, and must be unique across all skills (case-insensitively).
- `description`, `license`, and `compatibility` must be non-empty strings.
- `metadata` must include `author`, `version`, `docs`, and `github`.
- `SKILL.md` must stay within the default size budget: **≤ 500 lines** and **≤ 24 KiB**. A line is counted per `\n`, plus one for an unterminated last line, so the count matches `wc -l` for newline-terminated files.
- The key `__proto__` is rejected at both nesting levels.
- Symbolic links are rejected anywhere in a skill directory. Skills must be self-contained regular files.

## 3. Cursor `.mdc` Rule Format

When providing a Cursor rule file (`<skill-name>/<skill-name>.mdc`), include strict frontmatter with:

```yaml
---
description: Concise summary of when Cursor should apply this rule
globs: "**/*.ts,**/*.tsx"
alwaysApply: false
---
```

- `alwaysApply` must be literally `true` or `false`.
- Keep `.mdc` guidance synchronized with `SKILL.md` so Cursor and Claude Code/Codex users receive identical API patterns.

## 4. Links, Code Blocks & Drift Prevention

- **Relative links**: All markdown links outside fenced code blocks must resolve to existing files inside the repository root (path traversal escaping the repo root fails validation). The validator checks inline links, images, links with a title, angle-bracket targets, and reference definitions (all five forms are shown at the end of this section). Inline code spans and indented code fences are not exempt, and an unclosed code fence does not hide its links.
- **External URLs**: All external links in `metadata.{docs,github}`, markdown links, and bare URLs are checked in CI via `node scripts/validate-skills.mjs --check-urls` (npm package links are probed against the npm registry).
- **Banned stale APIs**: Do not reference legacy v1 APIs (`Provider.http`, `Contract.fromAbi`, `Address.toChecksum`, `Keccak256.hashText`), nonexistent `@tevm/voltaire/*` subpaths, or deprecated repo/docs URLs.
- **README catalog parity**: Add a row for your new skill in the Skills table in [`README.md`](../README.md).

Link forms the validator checks (this fence starts in column 0, so its contents are skipped):

```markdown
[inline](./file.md)            ![image](./diagram.png)
[titled](./file.md "Title")    [angle](<./file.md>)
[reference]: ./file.md
```

## 5. Validation & Testing Checklist

Before committing a new or updated skill (using Jujutsu `jj`), run:

```bash
# Run unit, property, regression, and seeded fuzz tests
node --test scripts/validate-skills.test.mjs test/validate-skills.test.mjs test/adversarial-fuzz.test.mjs

# Validate frontmatter, budgets, relative links, README catalog, and banned APIs
node scripts/validate-skills.mjs

# Validate live external URLs
node scripts/validate-skills.mjs --check-urls

# Benchmark validator performance (aborts on any parity mismatch)
node bench/validate-bench.mjs --smoke
```

If you change `scripts/validate-skills.mjs` itself, also run the formal and audit gates described in [`AGENTS.md`](../AGENTS.md): `python3 verify/smt/run_smt_suite.py`, `python3 scripts/check-safety-audit.py`, and `bash scripts/verify-all.sh`.

See [`AGENTS.md`](../AGENTS.md) for maintainer conventions and CI details.

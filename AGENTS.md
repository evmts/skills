# AGENTS.md — `evmts/skills`

Guidance for contributors and autonomous coding agents working in `evmts/skills`.

## Version Control

- Use **Jujutsu (`jj`)** exclusively — never invoke `git` directly.
- Start changes from `main@origin` in an isolated workspace and run all checks before pushing to `main`.

## Repository Layout

- `voltaire/` — `@tevm/voltaire` Ethereum primitives & cryptography skill (`SKILL.md`, `voltaire.mdc`, `references/`).
- `voltaire-effect/` — `voltaire-effect` Effect 4 services, contracts, signers, and streams skill (`SKILL.md`, `voltaire-effect.mdc`, `references/`).
- `docs/authoring-skills.md` — canonical authoring guide for adding and maintaining skills.
- `scripts/validate-skills.mjs` — zero-dependency structural, frontmatter, size-budget, relative-link, drift-pattern, and live-URL validator.
- `scripts/validate-skills.test.mjs` — baseline validator unit tests (executed by CI and Smithers Cloud workflows).
- `test/validate-skills.test.mjs` — expanded unit, property, and 1,500+ case deterministic fuzz test suite covering malformed YAML, duplicate skill names, broken/escaping links, and `SKILL.md` size budgets.
- `bench/validate-bench.mjs` — zero-dependency validator microbenchmarks (warmup + p50/p95/p99 + ops/sec).
- `.github/workflows/ci.yml` — GitHub Actions CI running all tests, benchmark smoke, and live URL validation.

## Quality & Authoring Invariants

1. **Zero external runtime dependencies** — keep `scripts/validate-skills.mjs`, `test/`, and `bench/` pure Node.js ESM (`>= 22`).
2. **Strict YAML frontmatter** — every `<skill>/SKILL.md` must declare lowercase kebab-case `name` (matching directory name, globally unique), `description`, `license`, `compatibility`, and `metadata.{author,version,docs,github}`. Every `.mdc` rule must declare `description`, `globs`, and boolean `alwaysApply` (`true` or `false`).
3. **Concise `SKILL.md` budgets** — every `SKILL.md` must stay within `500` lines and `24 KiB` (`DEFAULT_SKILL_BUDGET`). Place exhaustive reference tables and recipes under `<skill>/references/`.
4. **Zero broken links & zero API drift** — every relative link must resolve inside the repository root; every external URL must be live; never introduce banned stale v1 APIs or nonexistent `@tevm/voltaire/*` subpaths.
5. **README catalog parity** — every top-level skill directory must be listed in `README.md`.

## Verification Commands

```bash
node --test scripts/validate-skills.test.mjs test/validate-skills.test.mjs  # Unit + 1,500+ fuzz/property tests
node scripts/validate-skills.mjs                                            # Fast structural, budget & link check
node scripts/validate-skills.mjs --check-urls                               # Full validation including live HTTP/npm probes
node bench/validate-bench.mjs --smoke                                       # Fast validator benchmark smoke check
node bench/validate-bench.mjs                                               # Full validator benchmark (p50/p95/p99/ops/sec)
```

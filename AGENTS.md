# AGENTS.md — `evmts/skills`

Guidance for contributors and autonomous coding agents working in `evmts/skills`.

## Version Control

- Use **Jujutsu (`jj`)** exclusively — never invoke `git` directly.
- Start changes from `main@origin` in an isolated workspace and run all checks before pushing to `main`.

## Repository Layout

- `voltaire/` — `@tevm/voltaire` Ethereum primitives & cryptography skill (`SKILL.md`, `voltaire.mdc`, `references/`).
- `voltaire-effect/` — `voltaire-effect` Effect 3 services, contracts, signers, crypto, and streams skill (`SKILL.md`, `voltaire-effect.mdc`, `references/`).
- `docs/authoring-skills.md` — canonical authoring guide for adding and maintaining skills.
- `scripts/validate-skills.mjs` — zero-dependency structural, frontmatter, size-budget, relative-link, drift-pattern, and live-URL validator. Its decision kernels (`isSkillSlug`, `countLines`, `utf8ByteLength`, `isWithinSkillBudget`, `resolveRelativeLink`, `urlProbeVerdict`) are exported, proved, and source-pinned.
- `scripts/validate-skills.test.mjs`, `test/validate-skills.test.mjs` — validator unit, property, and fuzz tests.
- `scripts/check-skill-exports.mjs`, `verify/exports/<skill>.json`, `test/skill-exports.test.mjs` — holds each pinned skill to the published package it documents: every import, `Name.member`, and subpath must be in the manifest, and every example with `// =>` output must be the text that was run.
- `test/adversarial-fuzz.test.mjs` — regression tests for every fixed validator defect, complexity guards, and fixed-seed runs of every fuzz target.
- `test/fuzz/lib.mjs`, `test/fuzz/campaign.mjs` — seeded fuzz targets (differential against the legacy regex scanners, round-trip, havoc) and the long-campaign runner.
- `verify/lean/` — Lean 4.35.0 project: `SkillsSpec` (executable specification), `SkillsVerify` (theorems and axiom audit), and the `skills-lean-ref` oracle executable.
- `verify/smt/` — SMT-LIB2 proofs, `run_smt_suite.py` (fail-closed runner), and `model_pins.json` (hashes of the modeled source declarations).
- `verify/fuzz/lean-differential.mjs` — differential fuzzer comparing the JavaScript kernels with the Lean oracle.
- `SAFETY.md`, `scripts/check-safety-audit.py` — safety-boundary audit and its zero-drift linter.
- `scripts/check-lean-hygiene.py` — Lean hygiene gate (no `sorry`/`admit`/`axiom`/`native_decide`, complete axiom audit).
- `scripts/verify-all.sh` — runs every gate in one pass.
- `bench/validate-bench.mjs` — zero-dependency benchmarks with a 0-tolerance parity gate, warm and cold interleaved samples, and median/p95/p99/IQR.
- `.agents/uphill/` — Uphill metric definitions, baseline, rules, and the metric collector.
- `.github/workflows/{ci,verify,fuzz,uphill}.yml` — CI, formal verification, continuous fuzzing, and Uphill metrics.

## Quality & Authoring Invariants

1. **Zero external runtime dependencies** — keep `scripts/`, `test/`, `bench/`, and `verify/fuzz/` pure Node.js ESM (`>= 22`); the Python gates use the standard library only.
2. **Strict YAML frontmatter** — every `<skill>/SKILL.md` must declare lowercase kebab-case `name` (matching directory name, globally unique), `description`, `license`, `compatibility`, and `metadata.{author,version,docs,github}`. Every `.mdc` rule must declare `description`, `globs`, and boolean `alwaysApply` (`true` or `false`). The key `__proto__` is rejected.
3. **Concise `SKILL.md` budgets** — every `SKILL.md` must stay within `500` lines and `24 KiB` (`DEFAULT_SKILL_BUDGET`). Place exhaustive reference tables and recipes under `<skill>/references/`.
4. **Zero broken links & zero API drift** — every relative link (inline, titled, angle-bracket, image, or reference definition) must resolve inside the repository root; every external URL must be live; never introduce banned stale v1 APIs or nonexistent `@tevm/voltaire/*` subpaths.
5. **README catalog parity** — every top-level skill directory must be listed in `README.md`.
6. **No symbolic links** — the validator reports every symbolic link and never follows one.
7. **Linear-time scanning** — never add a regular expression with nested or ambiguous repetition to the validator. Add a case to the complexity-guard test for every new scanner.
8. **Zero drift** — a change to a pinned validator declaration fails `verify/smt/run_smt_suite.py` until you re-review the SMT model and run `--update-pins`. A new filesystem, network, process, or regex boundary fails `scripts/check-safety-audit.py` until `SAFETY.md` has an audited row for it.
9. **Proof hygiene** — zero `sorry`, `admit`, `axiom`, or `native_decide` in `verify/lean/`; every theorem is listed in `SkillsVerify/Audit.lean`.
10. **Measured numbers only** — every count and timing in `README.md` and `SAFETY.md` must come from a real run of the commands below.
11. **Skills match the published package** — after any change to a pinned skill, run `node scripts/check-skill-exports.mjs`. If it reports a stale example or a name that is not in the manifest, regenerate the manifest as [`docs/authoring-skills.md`](./docs/authoring-skills.md) describes; never edit `verify/exports/*.json` by hand. A skill that is not pinned must be listed in `UNVERIFIED_SKILLS` with its tracking issue.

## Verification Commands

```bash
node --test scripts/validate-skills.test.mjs test/validate-skills.test.mjs test/adversarial-fuzz.test.mjs test/skill-exports.test.mjs  # Unit, property, regression & fuzz tests
node scripts/check-skill-exports.mjs                # Skill imports, members, subpaths & example pins vs verify/exports
node scripts/validate-skills.mjs                    # Fast structural, budget & link check
node scripts/validate-skills.mjs --check-urls       # Full validation including live HTTP/npm probes
python3 scripts/check-safety-audit.py --stats       # SAFETY.md zero-drift audit
python3 scripts/check-lean-hygiene.py --stats       # Lean hygiene (static)
python3 verify/smt/run_smt_suite.py --check         # SMT source pins and anchors (no solver)
python3 verify/smt/run_smt_suite.py                 # SMT proofs (needs z3)
python3 verify/smt/run_smt_suite.py --self-test     # Mutation tests: drift must be rejected
(cd verify/lean && lake build)                      # Lean 4.35.0 proofs and oracle
python3 scripts/check-lean-hygiene.py --axioms      # Axiom audit (after lake build)
node verify/fuzz/lean-differential.mjs              # JavaScript vs Lean differential fuzz
node test/fuzz/campaign.mjs --iterations 200000     # Seeded fuzz campaign
node bench/validate-bench.mjs --smoke               # Benchmark smoke with parity gate
node bench/validate-bench.mjs                       # Full benchmark (median/p95/p99/IQR, warm + cold)
bash scripts/verify-all.sh                          # Every gate above in one pass
```

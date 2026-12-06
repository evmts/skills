# Rules

Uphill writes these rules from each metric's `description`. Write code that meets them. `uphill` scores each metric against its target, and `uphill --compare HEAD --compact` lists what a change made worse.

## Verification & Tests

Lean 4 proofs, SMT-LIB2 proofs with source pins, fuzz targets, and tests for the skill validator.

- Never commit sorry, admit, native_decide, or axiom declarations in verify/lean/**/*.lean; close every proof.
- Add Lean 4 theorems in verify/lean/SkillsVerify/ for every new validator decision kernel.
- Add a source-pinned SMT-LIB2 proof in verify/smt/proofs/ for every new arithmetic or status-code rule.
- Give every SMT-LIB2 proof a non-vacuity query and at least one unsat goal.
- Pin every production declaration an SMT model encodes in verify/smt/model_pins.json.
- Add a seeded fuzz target in test/fuzz/lib.mjs for every new parser or scanner.
- Add a regression test for every validator bug fix.

## Safety Audit

Zero-dependency, no-dynamic-code validator tooling with a complete SAFETY.md boundary registry.

- Import only node: built-ins and relative modules in scripts/ and bench/; never add an npm dependency.
- Never use eval or new Function in scripts/ and bench/.
- Add a SAFETY.md registry row for every scope that touches the filesystem, network, processes, or regular expressions.
- Back every SAFETY.md row with [FV], [FUZZ], or [TEST] evidence in addition to its [ARG] argument.

## Skill Budgets

SKILL.md prompts stay concise; deep reference material lives under references/.

- Keep every SKILL.md at or below 500 lines; move reference tables into references/. At most 500.
- Keep every SKILL.md at or below 24 KiB; move reference tables into references/. At most 24576.

## Documentation

Relative link integrity across every Markdown and .mdc file.

- Fix broken and root-escaping relative links in every Markdown and .mdc file.

# Voltaire Skills

[![Validate Skills](https://github.com/evmts/skills/actions/workflows/ci.yml/badge.svg)](https://github.com/evmts/skills/actions/workflows/ci.yml)
[![Formal Verification](https://github.com/evmts/skills/actions/workflows/verify.yml/badge.svg)](https://github.com/evmts/skills/actions/workflows/verify.yml)
[![Continuous Fuzzing](https://github.com/evmts/skills/actions/workflows/fuzz.yml/badge.svg)](https://github.com/evmts/skills/actions/workflows/fuzz.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

Cross-platform AI agent skills for [Voltaire](https://voltaire.tevm.sh) (`@tevm/voltaire`) and [`voltaire-effect`](https://www.npmjs.com/package/voltaire-effect), supporting Claude Code, OpenAI Codex, Amp, and Cursor.

**Authoring Guide:** [`docs/authoring-skills.md`](./docs/authoring-skills.md) · **Contributor & Agent Guide:** [`AGENTS.md`](./AGENTS.md) · **Safety Audit:** [`SAFETY.md`](./SAFETY.md)

## Skills Catalog

| Skill | Version | Compatibility | Cursor Rule | References | Description | Checked against |
| --- | --- | --- | --- | --- | --- | --- |
| [`voltaire`](./voltaire/SKILL.md) | 2.0 | Claude Code, Codex, Amp, Cursor | [`voltaire.mdc`](./voltaire/voltaire.mdc) | [`PRIMITIVES.md`](./voltaire/references/PRIMITIVES.md), [`PATTERNS.md`](./voltaire/references/PATTERNS.md) | Core Ethereum primitives & cryptography (`@tevm/voltaire`: Address, Uint, Hex, Abi, Rlp, Denomination, EIP-712, WASM/Native backends) | `@tevm/voltaire` 0.6.1: every import, member, and subpath, and 13 examples that were run ([manifest](./verify/exports/voltaire.json)) |
| [`voltaire-effect`](./voltaire-effect/SKILL.md) | 1.0.1 | Claude Code, Codex, Amp, Cursor | [`voltaire-effect.mdc`](./voltaire-effect/voltaire-effect.mdc) | [`SERVICES.md`](./voltaire-effect/references/SERVICES.md), [`CONTRACT.md`](./voltaire-effect/references/CONTRACT.md) | Effect 3 integration (`voltaire-effect`: `HttpProviderFetch`, `Signer`, `Contract`, `makeContractRegistry`, typed errors, crypto, streams) | `voltaire-effect` 1.0.1: every import, member, and subpath, and 10 examples that were run ([manifest](./verify/exports/voltaire-effect.json)) |

## Installation

### Skills CLI

The [`skills`](https://www.npmjs.com/package/skills) CLI installs one skill into the agent you name:

```bash
npx skills add evmts/skills --list                            # lists voltaire and voltaire-effect, installs nothing
npx skills add evmts/skills --skill voltaire -a claude-code   # into .claude/skills/voltaire
npx skills add evmts/skills --skill voltaire -a codex         # into .agents/skills/voltaire
```

Add `-g` to install for every project and `-y` to skip the prompts. `npx skills add --help` lists the other agents.

### Claude Code, by hand

Claude Code reads `~/.claude/skills/<name>/SKILL.md` (personal) or `.claude/skills/<name>/SKILL.md` (project). A clone of this repository puts each skill one directory deeper than that, so clone it and link each skill into place:

```bash
git clone https://github.com/evmts/skills ~/.claude/skills/voltaire-skills
ln -s ~/.claude/skills/voltaire-skills/voltaire ~/.claude/skills/voltaire
ln -s ~/.claude/skills/voltaire-skills/voltaire-effect ~/.claude/skills/voltaire-effect
```

For one project, use `.claude/skills/` in place of `~/.claude/skills/` in all three lines.

### OpenAI Codex

Codex uses `AGENTS.md` files for instructions. Add to your project root or `~/.codex/`:

```bash
# Personal installation
git clone https://github.com/evmts/skills ~/.codex/skills/voltaire-skills

# Then reference in your AGENTS.md:
# See ~/.codex/skills/voltaire-skills/voltaire/SKILL.md for Voltaire usage
```

Or copy skill content directly into your `AGENTS.md`:

```bash
cat ~/.codex/skills/voltaire-skills/voltaire/SKILL.md >> AGENTS.md
```

### Amp (Sourcegraph)

```bash
# Project-level
mkdir -p .agents/skills
git clone https://github.com/evmts/skills .agents/skills/voltaire-skills
```

### Cursor

```bash
mkdir -p .cursor/rules

# Download MDC rule files
curl -fsSL -o .cursor/rules/voltaire.mdc \
  https://raw.githubusercontent.com/evmts/skills/main/voltaire/voltaire.mdc

curl -fsSL -o .cursor/rules/voltaire-effect.mdc \
  https://raw.githubusercontent.com/evmts/skills/main/voltaire-effect/voltaire-effect.mdc
```

### As Git Submodule (for library maintainers)

```bash
git submodule add https://github.com/evmts/skills skills
```

## Usage

### Claude Code

```text
/voltaire         # Load Voltaire primitives guidance
/voltaire-effect  # Load Effect 3 integration guidance
```

Skills auto-invoke when Claude detects relevant context.

### Codex

Reference the skill content in your `AGENTS.md` or include via comments:

```text
# See voltaire skill for Ethereum primitives patterns
```

### Amp

Skills auto-load based on context.

### Cursor

Rules auto-apply to relevant files.

## Verification, Testing, Safety Audit & Benchmarks

The validator ([`scripts/validate-skills.mjs`](./scripts/validate-skills.mjs)) is zero-dependency Node.js ESM (`>= 22`). Its decision kernels are proved in Lean 4 and Z3, fuzzed against the Lean specification, and audited in [`SAFETY.md`](./SAFETY.md). One command runs every gate: `bash scripts/verify-all.sh`.

Every number below was measured on 2026-12-06 in 4-vCPU Cloudflare containers (Node 26.5.0, Lean 4.35.0, Z3 4.8.12). Benchmark timings are from job `557c10f3453d57b9c1f73591` and vary by machine; every count is reproduced by `bash scripts/verify-all.sh`. The test, skill export, safety audit, structural, and live URL rows were measured again on 2026-12-07 in the same kind of container.

| Gate | Command | Measured result |
| --- | --- | --- |
| Unit, property, regression & fuzz tests | `node --test scripts/validate-skills.test.mjs test/validate-skills.test.mjs test/adversarial-fuzz.test.mjs test/skill-exports.test.mjs` | 40 tests, 40 pass. Includes a regression test for each of the 9 defects in [`SAFETY.md`](./SAFETY.md), issue [#1](https://github.com/evmts/skills/issues/1), and a 512 KiB complexity guard for every scanner |
| Skill exports and examples | `node scripts/check-skill-exports.mjs` | 2 pinned skills, 0 errors against [`verify/exports/voltaire.json`](./verify/exports/voltaire.json) (`@tevm/voltaire` 0.6.1, 66 subpaths, 13 examples) and [`verify/exports/voltaire-effect.json`](./verify/exports/voltaire-effect.json) (`voltaire-effect` 1.0.1, 4 subpaths, 10 examples) |
| Lean 4 proofs | `(cd verify/lean && lake build)` | 9 modules, 41 theorems, 24 non-vacuity examples, 0 `sorry`/`admit`/`axiom`/`native_decide`, 0 warnings |
| Lean axiom audit | `python3 scripts/check-lean-hygiene.py --axioms` | 41 of 41 theorems depend only on `propext`, `Classical.choice`, `Quot.sound` |
| SMT-LIB2 proofs | `python3 verify/smt/run_smt_suite.py` | 6 proofs, 22 `unsat` goals, 7 non-vacuity queries, 10 source pins, 16 anchors, 0 drift |
| SMT drift rejection | `python3 verify/smt/run_smt_suite.py --self-test` | 21 of 21 source, pin, header, and proof mutations rejected |
| Implementation ↔ Lean differential fuzz | `node verify/fuzz/lean-differential.mjs --iterations 50000` | 300,000 vectors across 6 kernels, 0 mismatches |
| Seeded fuzz campaign | `node test/fuzz/campaign.mjs --iterations 200000` | 2,000,000 cases across 10 targets, 0 failures |
| Safety audit | `python3 scripts/check-safety-audit.py --stats` | 53 audited scopes, 215 boundary operations, 0 drift; 22 of 22 linter self-test cases pass |
| Structural validation | `node scripts/validate-skills.mjs` | 2 skills, 13 markdown/mdc files, 0 errors |
| Live URL validation | `node scripts/validate-skills.mjs --check-urls` | 27 external URLs, all live |
| Benchmarks | `node bench/validate-bench.mjs` | 8 benchmarks, 13 candidates; parity gate: 15,065 comparisons, 0 mismatches |

**What is proved.** [`verify/lean/SkillsVerify/`](./verify/lean/SkillsVerify/Audit.lean) proves, about the executable specification in [`verify/lean/SkillsSpec/`](./verify/lean/SkillsSpec/Main.lean): a resolved link is accepted if and only if its target is under the repository root; an accepted skill name is ASCII-only, has no path character, and is a fixed point of lowercasing; the UTF-8 size is between 1× and 3× the string length, so the budget gate bounds the file; and a URL is reported live only on a final 2xx status. The specification is tied to the JavaScript by the differential fuzzer, and the SMT models are tied to it by [`verify/smt/model_pins.json`](./verify/smt/model_pins.json): editing a modeled declaration fails CI until the model is re-reviewed.

**Benchmarks** (warm median of 200 interleaved samples; cold median of 12 fresh processes; full table from `node bench/validate-bench.mjs`):

| Benchmark | Candidate | Warm median | p95 | p99 | IQR | Cold median |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Extract links, hostile 16 KiB | linear scanner | 244 µs | 423 µs | 484 µs | 47.29 µs | 1,868 µs |
| Extract links, hostile 16 KiB | legacy regex | 61,737 µs | 68,338 µs | 78,283 µs | 3,825 µs | 61,428 µs |
| Strip fences, hostile 16 KiB | linear scanner | 106 µs | 178 µs | 229 µs | 28.79 µs | 638 µs |
| Strip fences, hostile 16 KiB | legacy regex | 43,853 µs | 52,227 µs | 61,199 µs | 4,978 µs | 53,696 µs |
| Trim URL punctuation, hostile 16 KiB | linear scanner | 4.08 µs | 5.64 µs | 13.02 µs | 4.08 µs | 41.65 µs |
| Trim URL punctuation, hostile 16 KiB | legacy regex | 245,261 µs | 264,033 µs | 270,959 µs | 16,289 µs | 242,885 µs |
| Strip fences, live corpus | linear scanner | 32.29 µs | 37.85 µs | 42.89 µs | 1.65 µs | 136 µs |
| Strip fences, live corpus | legacy regex | 245 µs | 292 µs | 343 µs | 16.47 µs | 620 µs |
| Extract inline links, live corpus | linear scanner | 94.23 µs | 111 µs | 116 µs | 9.43 µs | 1,135 µs |
| Extract inline links, live corpus | legacy regex | 46.76 µs | 61.62 µs | 73.16 µs | 7.30 µs | 334 µs |
| Parse frontmatter, 2 `SKILL.md` | strict parser | 10.74 µs | 13.64 µs | 15.78 µs | 1.79 µs | 818 µs |
| `validateSkills`, full repository | structural scan | 1,111 µs | 1,365 µs | 1,550 µs | 144 µs | 5,712 µs |

The linear link scanner is about 2× slower than the old regex on the small live corpus (94 µs against 47 µs) and about 250× faster on hostile input, where the old regex was quadratic. The benchmark aborts before timing if any candidate disagrees with its legacy implementation.

Continuous checks: [`ci.yml`](./.github/workflows/ci.yml) (tests, skill exports, audits, benchmark smoke, live URLs), [`verify.yml`](./.github/workflows/verify.yml) (Z3, Lean, axiom audit, differential fuzz), [`fuzz.yml`](./.github/workflows/fuzz.yml) (nightly 500,000-case campaign with a date-derived seed), and [`uphill.yml`](./.github/workflows/uphill.yml) (metrics defined in [`.agents/uphill/`](./.agents/uphill/rules.md)).

## Other Tevm Skills and MCP Servers

Each skill below is on the default branch of its repository and was listed under this name by `npx skills add <repository> --list` (skills CLI 1.10.1) on 2026-12-07. Skills that exist only in a pull request or a local checkout are left out.

| Skill | Install | For | MCP server |
| --- | --- | --- | --- |
| [`voltaire`](./voltaire/SKILL.md) | `npx skills add evmts/skills --skill voltaire` | Ethereum primitives and cryptography | Hosted docs search over HTTP, command below |
| [`tevm`](https://github.com/evmts/tevm/blob/main/skills/tevm/SKILL.md) | `npx skills add evmts/tevm --skill tevm` | TypeScript Ethereum node | None published |
| [`tevm-effect`](https://github.com/evmts/tevm-effect/blob/main/skills/tevm-effect/SKILL.md) | `npx skills add evmts/tevm-effect` | Effect-native Tevm | None |
| [`tevm-compiler`](https://github.com/evmts/compiler/blob/main/skills/tevm-compiler/SKILL.md) | `npx skills add evmts/compiler` | Inspect compiler artifacts from a local checkout | None |
| [`tevm-chains`](https://github.com/evmts/chains/blob/main/skills/tevm-chains/SKILL.md) | `npx skills add evmts/chains` | Chain definitions | None |
| [`zevm`](https://github.com/evmts/zevm/blob/main/skills/zevm/SKILL.md) | `npx skills add evmts/zevm --skill zevm` | Zig execution node | `zevm mcp` over stdio, built from a checkout |
| [`ape-zevm`](https://github.com/evmts/ape-zevm/blob/main/skills/ape-zevm/SKILL.md) | `npx skills add evmts/ape-zevm` | Ape tests on a ZEVM node | None |
| [`guillotine-sdk-builder`](https://github.com/evmts/guillotine/blob/main/skills/guillotine-sdk-builder/SKILL.md) | `npx skills add evmts/guillotine --skill guillotine-sdk-builder` | Guillotine EVM bindings | None |
| [`chop`](https://github.com/evmts/chop/blob/main/SKILL.md) | `npx skills add evmts/chop` | Ethereum CLI and terminal UI | `chop-mcp` over stdio, built from a checkout |
| [`stax`](https://github.com/evmts/stax/blob/main/skills/stax/SKILL.md) | `npx skills add evmts/stax` | Local-first Ethereum framework | `bun --cwd <checkout> packages/mcp/src/stdio.ts` |
| [`z-ens-normalize`](https://github.com/evmts/z-ens-normalize/blob/main/skills/z-ens-normalize/SKILL.md) | `npx skills add evmts/z-ens-normalize` | ENS name normalization in Zig | None |
| [`benchmark-methodology`](https://github.com/evmts/benchmark-methodology/blob/main/SKILL.md) | `npx skills add evmts/benchmark-methodology` | EVM benchmark method | None |

The Voltaire docs server is the only hosted server in this table. It answered an MCP `initialize` and `tools/list` request on 2026-12-07:

```bash
claude mcp add --transport http voltaire https://voltaire.tevm.sh/mcp
```

The three stdio servers have no published package: each runs from a build of its repository.

## Authoring New Skills

See [`docs/authoring-skills.md`](./docs/authoring-skills.md) for the directory layout, YAML frontmatter schema, size-budget policy, `.mdc` rule format, and validation checklist, and [`AGENTS.md`](./AGENTS.md) for contributor & agent conventions.

## Links

- [Voltaire Docs](https://voltaire.tevm.sh)
- [Voltaire Live Playground](https://playground.tevm.sh)
- [GitHub - Voltaire](https://github.com/evmts/voltaire)
- [npm - `voltaire-effect`](https://www.npmjs.com/package/voltaire-effect)
- [Effect](https://effect.website)

## License

MIT

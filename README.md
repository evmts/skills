# Voltaire Skills

[![Validate Skills](https://github.com/evmts/skills/actions/workflows/ci.yml/badge.svg)](https://github.com/evmts/skills/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

Cross-platform AI agent skills for [Voltaire](https://voltaire.tevm.sh) (`@tevm/voltaire`) and [`voltaire-effect`](https://www.npmjs.com/package/voltaire-effect), supporting Claude Code, OpenAI Codex, Amp, and Cursor.

**Authoring Guide:** [`docs/authoring-skills.md`](./docs/authoring-skills.md) · **Contributor & Agent Guide:** [`AGENTS.md`](./AGENTS.md)

## Skills Catalog

| Skill | Version | Compatibility | Cursor Rule | References | Description |
| --- | --- | --- | --- | --- | --- |
| [`voltaire`](./voltaire/SKILL.md) | 2.0 | Claude Code, Codex, Amp, Cursor | [`voltaire.mdc`](./voltaire/voltaire.mdc) | [`PRIMITIVES.md`](./voltaire/references/PRIMITIVES.md), [`PATTERNS.md`](./voltaire/references/PATTERNS.md) | Core Ethereum primitives & cryptography (`@tevm/voltaire`: Address, Uint, Hex, Abi, Rlp, Denomination, EIP-712, WASM/Native backends) |
| [`voltaire-effect`](./voltaire-effect/SKILL.md) | 2.0 | Claude Code, Codex, Amp, Cursor | [`voltaire-effect.mdc`](./voltaire-effect/voltaire-effect.mdc) | [`SERVICES.md`](./voltaire-effect/references/SERVICES.md), [`CONTRACT.md`](./voltaire-effect/references/CONTRACT.md) | Effect 4 integration (`voltaire-effect`: `HttpProvider`, `SignerFromPrivateKey`, `Contract`, `makeContractRegistry`, typed errors, streams) |

## Installation

### Claude Code

Skills are stored in `~/.claude/skills/` (personal) or `.claude/skills/` (project-level).

```bash
# Personal installation (available in all projects)
git clone https://github.com/evmts/skills ~/.claude/skills/voltaire-skills
```

Or symlink individual skills:

```bash
ln -s ~/.claude/skills/voltaire-skills/voltaire ~/.claude/skills/voltaire
ln -s ~/.claude/skills/voltaire-skills/voltaire-effect ~/.claude/skills/voltaire-effect
```

For project-level (just this repo):

```bash
git clone https://github.com/evmts/skills .claude/skills/voltaire-skills
```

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
/voltaire-effect  # Load Effect 4 integration guidance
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

## Validation, Testing & Benchmarks

All checks are zero-dependency Node.js ESM (`>= 22`) and run on every push, PR, and weekly schedule in [`.github/workflows/ci.yml`](./.github/workflows/ci.yml):

| Check | Command | What it verifies |
| --- | --- | --- |
| Unit, property & fuzz tests | `node --test scripts/validate-skills.test.mjs test/validate-skills.test.mjs` | Frontmatter parser strictness, malformed YAML, duplicate skill names, broken/escaping relative links, `SKILL.md` line/byte budgets, and 1,500+ randomized adversarial fuzz cases |
| Structural validation | `node scripts/validate-skills.mjs` | Skill frontmatter, `.mdc` rules, `SKILL.md` size budgets (≤ 500 lines / ≤ 24 KiB), README catalog parity, relative links, and banned stale API patterns |
| Live URL validation | `node scripts/validate-skills.mjs --check-urls` | All structural checks plus live HTTP/npm probes for every external URL |
| Validator benchmarks | `node bench/validate-bench.mjs` (`--smoke` in CI) | Warmup + p50/p95/p99 latency and ops/sec for frontmatter parsing and full-repo validation |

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

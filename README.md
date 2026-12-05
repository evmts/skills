# Voltaire Skills

[![Validate Skills](https://github.com/evmts/skills/actions/workflows/ci.yml/badge.svg)](https://github.com/evmts/skills/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

Cross-platform AI agent skills for [Voltaire](https://voltaire.tevm.sh) (`@tevm/voltaire`) and [`voltaire-effect`](https://www.npmjs.com/package/voltaire-effect).

## Skills

| Skill | Description |
|-------|-------------|
| [`voltaire`](./voltaire/SKILL.md) | Core Ethereum primitives & cryptography (`@tevm/voltaire`: Address, Uint, Hex, Abi, Rlp, Denomination, EIP-712, WASM/Native backends) |
| [`voltaire-effect`](./voltaire-effect/SKILL.md) | Effect 4 integration (`voltaire-effect`: `HttpProvider`, `SignerFromPrivateKey`, `Contract`, `makeContractRegistry`, typed errors, streams) |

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

```
/voltaire         # Load Voltaire primitives guidance
/voltaire-effect  # Load Effect 4 integration guidance
```

Skills auto-invoke when Claude detects relevant context.

### Codex

Reference the skill content in your `AGENTS.md` or include via comments:

```
# See voltaire skill for Ethereum primitives patterns
```

### Amp

Skills auto-load based on context.

### Cursor

Rules auto-apply to relevant files.

## Validation

Run the built-in validator to verify skill frontmatter, README catalog parity, relative links, banned stale API patterns, and live external URLs:

```bash
node scripts/validate-skills.mjs
node scripts/validate-skills.mjs --check-urls
```

## Links

- [Voltaire Docs](https://voltaire.tevm.sh)
- [Voltaire Live Playground](https://playground.tevm.sh)
- [GitHub - Voltaire](https://github.com/evmts/voltaire)
- [npm - `voltaire-effect`](https://www.npmjs.com/package/voltaire-effect)
- [Effect](https://effect.website)

## License

MIT

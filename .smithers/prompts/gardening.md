# Daily Repository Gardening — `evmts/skills`

Act as the autonomous maintainer of `evmts/skills`. Work end-to-end on a clean isolated `jj` checkout rooted at `main@origin`.

## Canonical Daily Gardening Checklist

1. **Remove Dead Code & Clean Up Loose Ends**
   - Audit `scripts/`, `voltaire/`, and `voltaire-effect/` for obsolete files, duplicated guidance, or unreferenced assets.
   - Keep `scripts/validate-skills.mjs` zero-dependency and strictly tested by `scripts/validate-skills.test.mjs`.

2. **Handle Unblocked Open Issues & PRs**
   - Triage open PRs and issues (`gh pr list`, `gh issue list`).
   - Merge verified, safe skill updates; close broken or superseded PRs with crisp explanations.

3. **Strictly Verify Docs, README, Examples, Links & Frontmatter Accuracy**
   - Run `node --test scripts/validate-skills.test.mjs` and `node scripts/validate-skills.mjs --check-urls` to guarantee:
     - Valid YAML frontmatter in every `<skill>/SKILL.md` (`name`, `description`, `license`, `compatibility`, `metadata.{author,version,docs,github}`) and every `.mdc` rule (`description`, `globs`, `alwaysApply`).
     - Complete `README.md` catalog matching all skill directories and canonical `evmts/skills` clone/install URLs.
     - Zero broken relative links and zero dead external URLs (including live npm registry probes).
     - Zero regressions back to stale subpath imports or deprecated v1 APIs.

4. **Add Useful Tests & Validator Guards**
   - Expand `scripts/validate-skills.test.mjs` whenever new banned drift patterns, frontmatter rules, or skill directories are introduced.

5. **Repo-Specific Gardening Tasks (`evmts/skills`)**
   - Compare documented `@tevm/voltaire` subpath exports (`/Uint`, `/Bytes`, `/Hash`, `/EIP712`, `/Denomination`, `/HDWallet`, `/SHA256`, `/KZG`, `/BN254`, `/block`, `/wasm`, `/native`) and method names (`Address.toChecksummed`, `Uint.plus`/`minus`/`times`, `Keccak256.hashString`/`selector`, `Abi([...]).encode`/`decode`, `Bip39.generateMnemonic`/`mnemonicToSeed`, `Secp256k1.recoverPublicKey`) against the latest published `@tevm/voltaire` npm package.
   - Keep `voltaire-effect` skill docs (`SKILL.md`, `voltaire-effect.mdc`, `CONTRACT.md`, `SERVICES.md`) aligned with `voltaire-effect` v2 / Effect 4 APIs (`HttpProvider`, `FallbackProvider`, `BatchTransport`, `Contract(address, abi)`, `makeContractRegistry`, `SignerFromPrivateKey`/`SignerFromMnemonic`, `ContractRevertError`/`TransportError`/`RpcError`).

6. **Flag Major Issues & Blockers Clearly**
   - Report upstream npm release drift between `@tevm/voltaire`, `voltaire-effect` (v1 vs v2 npm publish status), dead docs URLs, or submodule pointer lag in `evmts/voltaire`.

## Graduated Deterministic Smithers Cloud Workflows

The following recurring checks have already graduated into deterministic Smithers Cloud workflows in `.smithers/workflows/` (scheduled in `.smithers/factory.json`):

- **`gardening`** (`.smithers/workflows/gardening.ts`) — Daily at `15 7 * * *` (`America/Los_Angeles`) + manual trigger. Verifies prompt/manifest hygiene, validator unit tests, and structural + live URL validation.
- **`docs-lint`** (`.smithers/workflows/docs-lint.ts`) — Daily at `40 5 * * *` (`America/Los_Angeles`) + manual trigger. Runs `scripts/validate-skills.test.mjs`, `scripts/validate-skills.mjs --check-urls`, and checks npm registry API export parity for `@tevm/voltaire` and `voltaire-effect`.

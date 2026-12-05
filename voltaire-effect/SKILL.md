---
name: voltaire-effect
description: >
  Effect 4 integration for Voltaire with typed errors, Transport/Provider/Signer services,
  Contract & makeContractRegistry patterns, Multicall3, ENS, and reorg-aware streams.
  Use for composable, dependency-injected blockchain workflows with full type safety.
license: MIT
compatibility: Claude Code, Codex, Amp, Cursor
metadata:
  author: TEVM
  version: "2.0"
  docs: https://voltaire.tevm.sh
  github: https://github.com/evmts/voltaire
---

# Voltaire-Effect

Effect 4 integration for [`@tevm/voltaire`](https://voltaire.tevm.sh) with typed errors, one-line providers, `RequestResolver` RPC batching, `Signer` + atomic `NonceManager`, type-safe `Contract` / `makeContractRegistry`, and reorg-aware streams.

## When to Use

- **Use `voltaire-effect`**: JSON-RPC providers/transports, contract reads/writes/events, signers, Multicall3, ENS, typed error handling, retries, timeouts, and reorg-aware streams with Effect 4.
- **Use `voltaire`**: Low-level primitive construction, ABI/RLP encoding, and pure crypto without Effect services.

## Installation

```bash
npm install voltaire-effect effect @tevm/voltaire
# or
pnpm add voltaire-effect effect @tevm/voltaire
```

## Core Concept: Typed Effects

Every operation returns `Effect<A, E, R>`:
- `A` — Success value type
- `E` — Typed error union (`TransportError`, `RpcError`, `ContractRevertError`, `InvalidAddressError`, etc.)
- `R` — Required services (`Transport`, `Signer`, `Ens`, `KeccakService`, etc.)

```typescript
import { Effect } from 'effect';
import { HttpProvider, getBalance } from 'voltaire-effect';

// Effect<bigint, RpcTransportError | ProviderDecodeError | InvalidAddressError | InvalidUintError, Transport>
const balanceEffect = getBalance("0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045");

const balance = await Effect.runPromise(
  balanceEffect.pipe(
    Effect.provide(HttpProvider("https://eth.llamarpc.com"))
  )
);
```

## Contract Patterns

### Contract Registry (Recommended)

Pre-configure named contracts (fixed instances with `address`, and factories without `address`):

```typescript
import { Effect } from 'effect';
import {
  ERC20_ABI,
  HttpProvider,
  makeContractRegistry,
} from 'voltaire-effect';

const Contracts = makeContractRegistry({
  USDC: {
    abi: ERC20_ABI,
    address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
  },
  ERC20: {
    abi: ERC20_ABI, // No address -> factory with .at(address)
  },
});

const getBalances = (user: `0x${string}`) =>
  Effect.gen(function* () {
    const { USDC, ERC20 } = yield* Contracts.Service;
    const weth = yield* ERC20.at("0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2");
    const [usdcBal, wethBal] = yield* Effect.all([
      USDC.read.balanceOf(user),
      weth.read.balanceOf(user),
    ], { concurrency: 2 });
    return { usdcBal, wethBal };
  }).pipe(
    Effect.provide(Contracts.layer),
    Effect.provide(HttpProvider("https://eth.llamarpc.com"))
  );
```

### Ad-hoc Contract

`Contract(address, abi)` returns an `Effect<ContractInstance<TAbi>, InvalidAddressError>`:

```typescript
import { Effect } from 'effect';
import { Contract, ERC20_ABI, HttpProvider } from 'voltaire-effect';

const program = Effect.gen(function* () {
  const usdc = yield* Contract(
    "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    ERC20_ABI
  );
  const balance = yield* usdc.read.balanceOf("0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045");
  return balance;
}).pipe(Effect.provide(HttpProvider("https://eth.llamarpc.com")));
```

## Services & Layers

### Providers & Transports

```typescript
import {
  HttpProvider,
  FallbackProvider,
  TestProvider,
  withRpcTimeout,
  withRpcRetry,
} from 'voltaire-effect';

const MainnetProvider = HttpProvider("https://eth.llamarpc.com");

// Per-effect config overrides via Effect 4 Context.Reference
const resilientCall = getBalance(address).pipe(
  withRpcTimeout("10 seconds"),
  withRpcRetry({ maxRetries: 3 })
);
```

### Signers

```typescript
import { Layer } from 'effect';
import {
  HttpProvider,
  SignerFromPrivateKey,
  SignerFromMnemonic,
} from 'voltaire-effect';

const ProviderLayer = HttpProvider("https://eth.llamarpc.com");

// SignerFromPrivateKey requires Transport, so compose with Layer.provideMerge
const SignerLayer = SignerFromPrivateKey("0x...").pipe(
  Layer.provideMerge(ProviderLayer)
);

const MnemonicSignerLayer = SignerFromMnemonic("word1 word2 ... word12", {
  path: "m/44'/60'/0'/0/0",
}).pipe(Layer.provideMerge(ProviderLayer));
```

## Typed Errors

All errors are `YieldableError` classes with `_tag` for `Effect.catchTag`:

```typescript
import { Effect } from 'effect';
import {
  ContractRevertError,
  ContractWriteError,
  TransportError,
  RpcError,
} from 'voltaire-effect/errors';

const safeCall = usdc.simulate.transfer(recipient, amount).pipe(
  Effect.catchTag("ContractRevertError", (e) =>
    Effect.fail(new Error(`Contract reverted: ${e.message}`))
  ),
  Effect.catchTag("ContractCallError", (e) =>
    Effect.fail(new Error(`Call failed: ${e.message}`))
  )
);
```

## Subpath Exports

- `voltaire-effect` — Top-level barrel
- `voltaire-effect/errors` — Typed error classes (`TransportError`, `RpcError`, `ContractRevertError`, `ContractCallError`, `ContractWriteError`, `SignerError`, `InvalidAddressError`, etc.)
- `voltaire-effect/primitives` — Effect Schemas & constructors (`Address`, `Hex`, `Hash`, `Uint`, `Unit`, `Signature`, `Abi`, `Transaction`, `Siwe`)
- `voltaire-effect/crypto` — `CryptoLive`, `KeccakService`, `Secp256k1Service`, `Eip712Service`, `Bip39`, `HdWalletService`
- `voltaire-effect/transport` — `Transport`, `HttpTransport`, `BatchTransport`, `FallbackTransport`, `RateLimitedTransport`, `CustomTransport`, `TestTransport`, `RecordedTransport`
- `voltaire-effect/provider` — Actions (`getBalance`, `getBlockNumber`, `getLogs`, `waitForTransactionReceipt`), `HttpProvider`, `FallbackProvider`, `Chain` configs, `multicall` / `aggregate3`, `Ens`
- `voltaire-effect/signer` — `Account` (`LocalAccount`, `MnemonicAccount`, `JsonRpcAccount`), `NonceManager`, `Signer`, `SignerFromPrivateKey`, `SignerFromMnemonic`
- `voltaire-effect/contract` — `Contract`, `makeContractRegistry`
- `voltaire-effect/standards` — `ERC20_ABI`, `ERC721_ABI`, `ERC1155_ABI`, `ERC165_ABI`, `INTERFACE_IDS`
- `voltaire-effect/streams` — `watchBlocks`, `backfillLogs`, `watchLogs`, `watchTransactionStatus`
- `voltaire-effect/services` — Unified services & layers barrel

## Reference Docs

- See [references/SERVICES.md](./references/SERVICES.md) for Transport, Provider, Signer, Crypto, ENS, and Stream patterns.
- See [references/CONTRACT.md](./references/CONTRACT.md) for Contract, Registry, Multicall3, Events, Simulation, and Error Handling patterns.

## Links

- [Voltaire Documentation](https://voltaire.tevm.sh)
- [GitHub - Voltaire](https://github.com/evmts/voltaire)
- [npm - `voltaire-effect`](https://www.npmjs.com/package/voltaire-effect)
- [Effect](https://effect.website)

## Related

- Use [voltaire](../voltaire/SKILL.md) for low-level primitives & cryptography without Effect

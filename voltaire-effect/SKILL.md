---
name: voltaire-effect
description: >
  Effect 3 integration for Voltaire (voltaire-effect 1.0.1) with typed errors,
  Provider/Transport/Signer services, Contract & makeContractRegistry patterns,
  Multicall3, ENS, Crypto services, and block/event streams.
  Use for composable, dependency-injected blockchain workflows with full type safety.
license: MIT
compatibility: Claude Code, Codex, Amp, Cursor
metadata:
  author: TEVM
  version: "1.0.1"
  docs: https://voltaire.tevm.sh
  github: https://github.com/evmts/voltaire
---

# Voltaire-Effect

Effect 3 integration for [`@tevm/voltaire`](https://voltaire.tevm.sh) with typed errors, convenience providers (`HttpProviderFetch`, `HttpProvider`, `TestProvider`), `RpcBatch` request batching, `Signer` + `DefaultNonceManager`, type-safe `Contract` / `makeContractRegistry`, ENS, crypto services, and block/event streams.

Checked against `voltaire-effect` 1.0.1: every import and `Name.member` below exists in that release, and each example with `// =>` comments printed exactly that output.

## When to Use

- **Use `voltaire-effect`**: JSON-RPC providers/transports, contract reads/writes/events, signers, Multicall3, ENS, typed error handling, scoped retries/timeouts, crypto services, and block/event streams with Effect 3.
- **Use `voltaire`**: Low-level primitive construction, ABI/RLP encoding, and pure crypto without Effect services.

## Installation

`voltaire-effect` 1.0.1 peers on `effect` (`^3.19.0`), `@effect/platform` (`^0.94.0`), and `@tevm/voltaire` (`0.4.0`):

```bash
npm install voltaire-effect effect @effect/platform @tevm/voltaire
# or
pnpm add voltaire-effect effect @effect/platform @tevm/voltaire
```

## Core Concept: Typed Effects

Every operation returns `Effect<A, E, R>`:
- `A` — Success value type
- `E` — Typed error union (`TransportError`, `ProviderResponseError`, `ContractCallError`, `ContractWriteError`, `SignerError`, etc.)
- `R` — Required services (`ProviderService`, `TransportService`, `SignerService`, `EnsService`, `KeccakService`, etc.)

Use `HttpProviderFetch(url)` for zero-boilerplate HTTP (bundles `FetchHttpClient.layer`), `HttpProvider(url)` when supplying your own `@effect/platform` `HttpClient`, or `TestProvider(responses)` for deterministic offline tests:

```typescript
import { Effect, Schedule } from 'effect';
import { TestProvider, getBalance, getBlockNumber, withRetrySchedule, withTimeout } from 'voltaire-effect';

const mockProvider = TestProvider({
  eth_blockNumber: "0x1234",
  eth_getBalance: "0xde0b6b3a7640000",
});

const program = Effect.gen(function* () {
  const block = yield* getBlockNumber();
  const balance = yield* getBalance("0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045").pipe(
    withTimeout("5 seconds"),
    withRetrySchedule(Schedule.recurs(1))
  );
  return { block, balance };
}).pipe(Effect.provide(mockProvider));

const result = await Effect.runPromise(program);
console.log(result.block);   // => 4660n
console.log(result.balance); // => 1000000000000000000n
```

For live HTTP endpoints, swap `TestProvider(...)` for `HttpProviderFetch(rpcUrl)`.

## Contract Patterns

### Contract Registry (Recommended)

Pre-configure named contracts (fixed instances with `address`, and factories without `address`) with `makeContractRegistry` and access them via `ContractRegistryService`:

```typescript
import { Effect } from 'effect';
import { ContractRegistryService, TestProvider, makeContractRegistry } from 'voltaire-effect';

const erc20Abi = [
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const;

const Contracts = makeContractRegistry({
  USDC: { abi: erc20Abi, address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48" },
  Token: { abi: erc20Abi }, // No address -> factory with .at(address)
});

const mockProvider = TestProvider({
  eth_call: "0x00000000000000000000000000000000000000000000000000000000000f4240",
});

const program = Effect.gen(function* () {
  const { USDC, Token } = yield* ContractRegistryService;
  const weth = yield* Token.at("0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2");
  const owner = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045";
  const [usdcBal, wethBal] = yield* Effect.all([
    USDC.read.balanceOf(owner),
    weth.read.balanceOf(owner),
  ], { concurrency: 2 });
  return { usdcBal, wethBal };
}).pipe(Effect.provide(Contracts), Effect.provide(mockProvider));

const balances = await Effect.runPromise(program);
console.log(balances.usdcBal, balances.wethBal); // => 1000000n 1000000n
```

### Ad-hoc Contract

`Contract(address, abi)` returns an `Effect<ContractInstance<TAbi>, never, ProviderService>`:

```typescript
import { Effect } from 'effect';
import { Contract, TestProvider } from 'voltaire-effect';

const erc20Abi = [
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const;

const program = Effect.gen(function* () {
  const usdc = yield* Contract("0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", erc20Abi);
  return yield* usdc.read.balanceOf("0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045");
}).pipe(
  Effect.provide(TestProvider({
    eth_call: "0x00000000000000000000000000000000000000000000000000000000000f4240",
  }))
);

console.log(await Effect.runPromise(program)); // => 1000000n
```

## Services & Layers

### Providers & Transports

```typescript
import { Schedule } from 'effect';
import { HttpProvider, HttpProviderFetch, HttpTransport, TestProvider, getBalance, makeProviderPlan, withRetrySchedule, withTimeout } from 'voltaire-effect';

// Bundled FetchHttpClient (no extra layer needed)
const MainnetLayer = HttpProviderFetch("https://eth.llamarpc.com");

// Bring-your-own @effect/platform HttpClient
const CustomClientLayer = HttpProvider("https://eth.llamarpc.com");

// Multi-provider fallback ExecutionPlan
const FallbackPlan = makeProviderPlan([
  { url: "https://rpc-primary.example", attempts: 2, schedule: Schedule.spaced("1 second") },
  { url: "https://eth.llamarpc.com" },
]);

// FiberRef-scoped per-effect overrides
const resilientCall = getBalance("0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045").pipe(
  withTimeout("10 seconds"),
  withRetrySchedule(Schedule.recurs(3))
);
```

### Signers

`Signer` exposes `Signer.Live`, `Signer.fromProvider`, and `Signer.fromPrivateKey` (all from the root barrel or `voltaire-effect/services`):

```typescript
import { Effect } from 'effect';
import { CryptoLive, HttpTransport, LocalAccount, Provider, Signer, SignerService } from 'voltaire-effect';

const sendEth = (to: `0x${string}`, value: bigint) =>
  Effect.gen(function* () {
    const signer = yield* SignerService;
    return yield* signer.sendTransaction({ to, value });
  }).pipe(
    Effect.provide(Signer.Live),
    Effect.provide(LocalAccount("0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef")),
    Effect.provide(Provider),
    Effect.provide(HttpTransport("https://eth.llamarpc.com")),
    Effect.provide(CryptoLive)
  );
```

Or use `Signer.fromPrivateKey(privateKey, Provider)` to compose `Signer.Live`, `LocalAccount`, and `Provider` into one layer (still supply a transport and `CryptoLive`).

## Primitives, Standards & Crypto

```typescript
import { Effect, Schema } from 'effect';
import { ERC20 } from 'voltaire-effect';
import { Address } from 'voltaire-effect/primitives';
import { CryptoLive, KeccakService, Secp256k1Service } from 'voltaire-effect/crypto';

const addr = Schema.decodeSync(Address.Hex)("0xd8da6bf26964af9d7eed9e03e53415d37aa96045");
console.log(Schema.encodeSync(Address.Checksummed)(addr)); // => 0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045
console.log(ERC20.SELECTORS.transfer); // => 0xa9059cbb

const verified = await Effect.runPromise(
  Effect.gen(function* () {
    const keccak = yield* KeccakService;
    const secp = yield* Secp256k1Service;
    const digest = yield* keccak.hash(new TextEncoder().encode("hello"));
    const pk = new Uint8Array(32).fill(1);
    const sig = yield* secp.sign(digest, pk);
    const pubKey = yield* secp.recover(sig, digest);
    return yield* secp.verify(sig, digest, pubKey);
  }).pipe(Effect.provide(CryptoLive))
);
console.log(verified); // => true
```

## Typed Errors

All error classes are exported from the root barrel `voltaire-effect` (and service errors also from `voltaire-effect/services`):

```typescript
import { Effect } from 'effect';
import { ContractCallError, ContractWriteError, ProviderResponseError, SignerError, TransportError } from 'voltaire-effect';

const handleCallErrors = <A, R>(eff: Effect.Effect<A, ContractCallError | TransportError, R>) =>
  eff.pipe(
    Effect.catchTag("ContractCallError", (e) => Effect.fail(new Error(`Call failed: ${e.message}`))),
    Effect.catchTag("TransportError", (e) => Effect.fail(new Error(`RPC failed: ${e.message}`)))
  );
```

## Subpath Exports

`voltaire-effect` 1.0.1 exposes four Node-importable entry points:

- `voltaire-effect` — Root barrel (primitives, standards `ERC20`/`ERC721`/`ERC1155`/`ERC165`, errors, crypto namespaces + `CryptoLive`, and all services/providers/transports/signers/contracts/streams)
- `voltaire-effect/primitives` — Effect Schemas & constructors (`Address`, `Hex`, `Hash`, `Uint`, `Unit`, `Signature`, `Abi`, `Transaction`, `Siwe`)
- `voltaire-effect/crypto` — `CryptoLive`, `CryptoTest`, `KeccakService`, `KeccakLive`, `Secp256k1Service`, `Secp256k1Live`, `EIP712Service`, `EIP712Live`, `Bip39Service`, `HDWalletService`
- `voltaire-effect/services` — Services, layers, provider actions, transports, signers, contracts, Multicall3, ENS, chains, and streams

Errors, transports, providers, signers, contracts, standards, and streams are exported from `voltaire-effect` and `voltaire-effect/services` — there are no separate subpaths for them in 1.0.1.

## Reference Docs

- See [references/SERVICES.md](./references/SERVICES.md) for Provider, Transport, Signer, NonceManager, Chain, ENS, Crypto, and Stream patterns.
- See [references/CONTRACT.md](./references/CONTRACT.md) for Contract, Registry, Multicall3, Events, Simulation, and Error Handling patterns.

## Links

- [Voltaire Documentation](https://voltaire.tevm.sh)
- [GitHub - Voltaire](https://github.com/evmts/voltaire)
- [npm - `voltaire-effect`](https://www.npmjs.com/package/voltaire-effect)
- [Effect](https://effect.website)

## Related

- Use [voltaire](../voltaire/SKILL.md) for low-level primitives & cryptography without Effect

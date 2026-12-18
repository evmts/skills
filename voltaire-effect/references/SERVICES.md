# Voltaire-Effect Services Reference

Verified reference for `Provider`, `Transport`, `Signer`, `AccountService`, `NonceManagerService`, `ChainService`, `EnsService`, `CryptoLive`, and block/event streams in `voltaire-effect` 1.0.1 (Effect 3).

## Providers & Transports

### Convenience Providers & ExecutionPlan Fallback

```typescript
import { Schedule } from 'effect';
import { BrowserProvider, HttpProvider, HttpProviderFetch, IpcProvider, TestProvider, WebSocketProviderGlobal, makeProviderPlan, makeResilientProviderPlan } from 'voltaire-effect';

// HTTP provider with FetchHttpClient bundled (no extra requirements)
const httpFetch = HttpProviderFetch("https://eth.llamarpc.com");

// HTTP provider requiring an @effect/platform HttpClient layer
const http = HttpProvider("https://eth.llamarpc.com");

// WebSocket provider using global WebSocket (scoped)
const ws = WebSocketProviderGlobal("wss://eth.llamarpc.com");

// EIP-1193 browser wallet provider (window.ethereum)
const injected = BrowserProvider;

// Local Unix socket IPC provider (requires @effect/platform FileSystem)
const ipc = IpcProvider("/tmp/geth.ipc");

// Deterministic offline test provider (values keyed by RPC method)
const mock = TestProvider({
  eth_blockNumber: "0x1234",
  eth_getBalance: "0xde0b6b3a7640000",
});

// Multi-provider fallback ExecutionPlan
const fallbackPlan = makeProviderPlan([
  { url: "https://rpc-primary.example", attempts: 2, schedule: Schedule.spaced("1 second") },
  { url: "https://eth.llamarpc.com" },
]);
```

### Transports & Request Batching

```typescript
import { BrowserTransport, CustomTransport, CustomTransportFromFn, EthBlockNumber, EthGetBalance, HttpTransport, RateLimitedTransport, RpcBatch, RpcBatchService, TestTransport, WebSocketTransport } from 'voltaire-effect/services';
```

- `HttpTransport` / `WebSocketTransport` / `BrowserTransport`: Standard transports feeding `Provider`.
- `CustomTransport` / `CustomTransportFromFn`: Wrap an EIP-1193 provider or custom async request function.
- `RateLimitedTransport`: Enforces client-side pacing with `RateLimiterService`.
- `RpcBatch` / `RpcBatchService`: Collapses concurrent `EthBlockNumber`, `EthGetBalance`, and other typed requests into batched JSON-RPC calls via Effect `RequestResolver`.

### FiberRef-Scoped Transport Overrides

```typescript
import { Effect, Schedule } from 'effect';
import { TestProvider, getBalance, withRetrySchedule, withTimeout, withTracing, withoutCache } from 'voltaire-effect';

const program = getBalance("0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045").pipe(
  withTimeout("15 seconds"),
  withRetrySchedule(Schedule.recurs(2)),
  withTracing(true),
  withoutCache,
  Effect.provide(TestProvider({ eth_getBalance: "0x1bc16d674ec80000" }))
);

console.log(await Effect.runPromise(program)); // => 2000000000000000000n
```

### Provider Free Functions

All provider actions return `Effect<A, ..., ProviderService>`:

```typescript
import { call, createAccessList, estimateGas, getBalance, getBlobBaseFee, getBlock, getBlockNumber, getBlockReceipts, getChainId, getCode, getFeeHistory, getGasPrice, getLogs, getMaxPriorityFeePerGas, getStorageAt, getTransaction, getTransactionCount, getTransactionReceipt, readContract, sendRawTransaction, simulateCalls, simulateContract, waitForTransactionReceipt } from 'voltaire-effect';
```

## Signer, Account & NonceManager

### Composing Signers

```typescript
import { Effect } from 'effect';
import { AccountService, CryptoLive, DefaultFeeEstimator, DefaultNonceManager, HttpTransport, JsonRpcAccount, LocalAccount, NonceManagerService, Provider, Signer, SignerService } from 'voltaire-effect';

const privateKey = "0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

// Quick helper composing Signer.Live + LocalAccount + Provider
const PkSignerLayer = Signer.fromPrivateKey(privateKey, Provider);

// Explicit composition with Signer.fromProvider
const CustomSignerLayer = Signer.fromProvider(Provider, LocalAccount(privateKey));

// Or provide Signer.Live directly with AccountService, Provider, Transport, and CryptoLive
const sendEth = (to: `0x${string}`, value: bigint) =>
  Effect.gen(function* () {
    const signer = yield* SignerService;
    return yield* signer.sendTransaction({ to, value });
  }).pipe(
    Effect.provide(Signer.Live),
    Effect.provide(LocalAccount(privateKey)),
    Effect.provide(Provider),
    Effect.provide(HttpTransport("https://eth.llamarpc.com")),
    Effect.provide(CryptoLive)
  );
```

`SignerService` exposes `signMessage`, `signTypedData`, `signTransaction`, `sendTransaction`, `sendRawTransaction`, and `requestAddresses`. Add `DefaultNonceManager` for `NonceManagerService` and `DefaultFeeEstimator` for `FeeEstimatorService`, or use `JsonRpcAccount(address)` for browser/unlocked-node accounts.

## Chains, ENS & Standards

```typescript
import { Effect, Schema } from 'effect';
import { Address, DefaultEns, ERC1155, ERC165, ERC20, ERC721, EnsService, arbitrum, base, getEnsAddress, getEnsName, mainnet, optimism, polygon, sepolia } from 'voltaire-effect';

const addr = Schema.decodeSync(Address.Hex)("0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045");
const calldata = await Effect.runPromise(ERC20.encodeBalanceOf(addr));
console.log(ERC20.SELECTORS.transfer); // => 0xa9059cbb
console.log(calldata); // => 0x70a08231000000000000000000000000d8da6bf26964af9d7eed9e03e53415d37aa96045
```

For ENS resolution, provide `DefaultEns` and a provider layer:

```typescript
import { Effect } from 'effect';
import { DefaultEns, HttpProviderFetch, getEnsAddress } from 'voltaire-effect';

const vitalik = getEnsAddress({ name: "vitalik.eth" }).pipe(
  Effect.provide(DefaultEns),
  Effect.provide(HttpProviderFetch("https://eth.llamarpc.com"))
);
```

## Crypto Services (`voltaire-effect/crypto`)

Provide `CryptoLive` (or individual layers such as `KeccakLive`, `Secp256k1Live`, `EIP712Live`, `Bip39Live`) for dependency-injected cryptography:

```typescript
import { Effect } from 'effect';
import { Bip39Live, CryptoLive, EIP712Live, HDWalletService, KeccakLive, KeccakService, Secp256k1Live, Secp256k1Service } from 'voltaire-effect/crypto';

const ok = await Effect.runPromise(
  Effect.gen(function* () {
    const keccak = yield* KeccakService;
    const secp = yield* Secp256k1Service;
    const digest = yield* keccak.hash(new TextEncoder().encode("voltaire-effect"));
    const pk = new Uint8Array(32).fill(7);
    const sig = yield* secp.sign(digest, pk);
    const pubKey = yield* secp.recover(sig, digest);
    return yield* secp.verify(sig, digest, pubKey);
  }).pipe(Effect.provide(CryptoLive))
);

console.log(ok); // => true
```

## Block, Event & Transaction Streams

Block and transaction streams are exported from `voltaire-effect` and `voltaire-effect/services`; `EventStream`, `EventStreamService`, and `makeEventStream` are exported from the root barrel `voltaire-effect`:

```typescript
import { Effect, Stream } from 'effect';
import { EventStream, EventStreamService, makeEventStream } from 'voltaire-effect';
import { BlockStream, BlockStreamService, HttpTransport, TransactionStream, TransactionStreamService, backfillBlocks, makeBlockStream, makeTransactionStream, watchBlocks } from 'voltaire-effect/services';

const watchNewBlocks = Effect.gen(function* () {
  const blocks = yield* makeBlockStream();
  return blocks.watch({ include: "headers" });
}).pipe(Effect.provide(HttpTransport("https://eth.llamarpc.com")));

// Free functions requiring ProviderService
const liveStream = watchBlocks({ pollingInterval: 2000 });
const historyStream = backfillBlocks({ fromBlock: 19_000_000n, toBlock: 19_000_100n });
```

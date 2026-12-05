# Voltaire-Effect Services Reference

Verified reference for `Transport`, `Provider`, `Signer`, `Account`, `NonceManager`, `Chain`, `Ens`, `Crypto`, and `Streams` in `voltaire-effect` (v2 / Effect 4).

## Providers & Transports

### One-Line Providers

```typescript
import {
  HttpProvider,
  FallbackProvider,
  CustomProvider,
  TestProvider,
  HttpTransport,
} from 'voltaire-effect';

// HTTP JSON-RPC provider
const http = HttpProvider("https://eth.llamarpc.com");

// Automatic failover across multiple transports
const fallback = FallbackProvider([
  HttpTransport("https://rpc-primary.example"),
  HttpTransport("https://rpc-backup.example"),
]);

// EIP-1193 browser wallet provider (window.ethereum)
const injected = CustomProvider(window.ethereum);

// Deterministic unit-test mock provider
const mock = TestProvider({
  eth_blockNumber: () => "0x1234",
});
```

### Batching, Rate Limiting, and Recording Transports

```typescript
import {
  BatchTransport,
  RateLimitedTransport,
  RecordingTransport,
  RecordedTransport,
} from 'voltaire-effect/transport';
```

- `BatchTransport`: Collapses concurrent RPC calls into JSON-RPC 2.0 batches via Effect 4 `RequestResolver`.
- `RateLimitedTransport`: Enforces client-side request pacing.
- `RecordingTransport` / `RecordedTransport`: Capture and replay deterministic JSON-RPC transcripts in tests.

### Per-Effect Config Overrides (`Context.Reference`)

```typescript
import {
  getBalance,
  withRpcTimeout,
  withRpcRetry,
  withRpcTracing,
  withRpcHooks,
  withoutRpcRetry,
} from 'voltaire-effect';

const balanced = getBalance(address).pipe(
  withRpcTimeout("15 seconds"),
  withRpcRetry({ maxRetries: 4 }),
  withRpcTracing(true)
);
```

### Provider Actions

All provider actions return `Effect<A, ..., Transport>`:

```typescript
import {
  getChainId,
  getBlockNumber,
  getBalance,
  getCode,
  getStorageAt,
  getTransactionCount,
  getGasPrice,
  getMaxPriorityFeePerGas,
  getBlobBaseFee,
  getFeeHistory,
  estimateFeesPerGas,
  call,
  estimateGas,
  getBlock,
  getBlockReceipts,
  getTransaction,
  getTransactionReceipt,
  waitForTransactionReceipt,
  getLogs,
  sendRawTransaction,
  simulateCalls,
} from 'voltaire-effect';
```

## Signer, Account & NonceManager

### Creating Signers

```typescript
import { Layer } from 'effect';
import {
  HttpProvider,
  Signer,
  SignerFromPrivateKey,
  SignerFromMnemonic,
  SignerLive,
  LocalAccount,
  MnemonicAccount,
  JsonRpcAccount,
  NonceManagerLive,
} from 'voltaire-effect';

const ProviderLayer = HttpProvider("https://eth.llamarpc.com");

// Private key signer layer
const PkSignerLayer = SignerFromPrivateKey("0x...").pipe(
  Layer.provideMerge(ProviderLayer)
);

// BIP-39 mnemonic signer layer
const MnemonicLayer = SignerFromMnemonic("word1 word2 ... word12", {
  path: "m/44'/60'/0'/0/0",
  passphrase: "",
}).pipe(Layer.provideMerge(ProviderLayer));
```

### Using `Signer` in Effects

```typescript
import { Effect } from 'effect';
import { Signer } from 'voltaire-effect';

const sendEth = (to: `0x${string}`, value: bigint) =>
  Effect.gen(function* () {
    const signer = yield* Signer;

    // Sign EIP-191 message
    const sig = yield* signer.signMessage("Hello from Voltaire-Effect");

    // Prepare, sign, send, and wait for receipt
    const { hash, receipt } = yield* signer.sendTransactionAndWait({
      to,
      value,
    });

    return { from: signer.address, sig, hash, receipt };
  });
```

`Signer` also exposes `signTypedData`, `prepareTransaction`, `signTransaction`, `sendTransaction`, `prepareAuthorization` (EIP-7702), and `deployContract`.

## Chains, ENS & Standards

```typescript
import {
  mainnet,
  sepolia,
  hoodi,
  optimism,
  arbitrum,
  base,
  polygon,
  EnsLive,
  getEnsAddress,
  getEnsName,
  ERC20_ABI,
  ERC721_ABI,
  ERC1155_ABI,
  ERC165_ABI,
} from 'voltaire-effect';

const vitalik = getEnsAddress("vitalik.eth").pipe(
  Effect.provide(EnsLive),
  Effect.provide(HttpProvider("https://eth.llamarpc.com"))
);
```

## Crypto Services (`voltaire-effect/crypto`)

Provide `CryptoLive` (or individual layers like `KeccakLive`, `Secp256k1Live`, `Eip712Live`, `Bip39Live`, `HdWalletLive`) for pure dependency-injected cryptography:

```typescript
import { Effect } from 'effect';
import { CryptoLive, KeccakService, Secp256k1Service } from 'voltaire-effect';

const program = Effect.gen(function* () {
  const keccak = yield* KeccakService;
  const secp = yield* Secp256k1Service;
  // Use injected crypto services
  return { keccak, secp };
}).pipe(Effect.provide(CryptoLive));
```

## Reorg-Aware Streams (`voltaire-effect/streams`)

```typescript
import { Stream } from 'effect';
import {
  watchBlocks,
  backfillLogs,
  watchLogs,
  watchTransactionStatus,
} from 'voltaire-effect/streams';

// Emits BlockStreamEvent.Added or BlockStreamEvent.Reorg
const blockStream = watchBlocks({
  pollingInterval: "2 seconds",
  maxReorgDepth: 64,
});

// Adaptive chunk-halving historical log backfill
const historicalLogs = backfillLogs({
  fromBlock: 19_000_000n,
  toBlock: 19_010_000n,
  chunkSize: 1_000n,
  address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
});
```

# Voltaire-Effect Contract Patterns

Verified reference for `Contract`, `makeContractRegistry`, `ContractRegistryService`, events, simulation, gas estimation, Multicall3, and error handling in `voltaire-effect` 1.0.1 (Effect 3).

## Contract Creation

### Ad-hoc Instance: `Contract(address, abi)`

`Contract(address, abi)` returns `Effect<ContractInstance<TAbi>, never, ProviderService>` exposing `.read`, `.write`, `.simulate`, and `.getEvents`:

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

### Contract Registry (Instances + Factories)

Entries with `address` become `ContractInstance`s; entries without `address` become `ContractFactory` instances with `.at(address)`. Access the registry via `ContractRegistryService`:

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
  Token: { abi: erc20Abi }, // factory
});

const program = Effect.gen(function* () {
  const { USDC, Token } = yield* ContractRegistryService;
  const dai = yield* Token.at("0x6B175474E89094C44Da98b954EedeAC495271d0F");
  const owner = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045";
  return yield* Effect.all({
    usdcBalance: USDC.read.balanceOf(owner),
    daiBalance: dai.read.balanceOf(owner),
  }, { concurrency: 2 });
}).pipe(
  Effect.provide(Contracts),
  Effect.provide(TestProvider({
    eth_call: "0x00000000000000000000000000000000000000000000000000000000000f4240",
  }))
);

const res = await Effect.runPromise(program);
console.log(res.usdcBalance, res.daiBalance); // => 1000000n 1000000n
```

## Read Operations

Read methods require only `ProviderService`. For standalone one-off reads without creating a `Contract`, use `readContract`:

```typescript
import { Effect } from 'effect';
import { HttpProviderFetch, readContract } from 'voltaire-effect';

const erc20Abi = [
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] },
] as const;

const balance = readContract({
  address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
  abi: erc20Abi,
  functionName: "balanceOf",
  args: ["0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045"],
}).pipe(Effect.provide(HttpProviderFetch("https://eth.llamarpc.com")));
```

## Write Operations

Write methods require `SignerService` (which composes `AccountService`, `ProviderService`, and `TransportService`):

```typescript
import { Effect } from 'effect';
import { Contract, CryptoLive, HttpTransport, LocalAccount, Provider, Signer, waitForTransactionReceipt } from 'voltaire-effect';

const erc20Abi = [
  { type: "function", name: "transfer", stateMutability: "nonpayable", inputs: [{ type: "address" }, { type: "uint256" }], outputs: [{ type: "bool" }] },
] as const;

const sendTokens = (recipient: `0x${string}`, amount: bigint, privateKey: `0x${string}`) =>
  Effect.gen(function* () {
    const usdc = yield* Contract("0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", erc20Abi);
    const txHash = yield* usdc.write.transfer(recipient, amount, {
      gas: 100_000n,
      maxFeePerGas: 30_000_000_000n,
      maxPriorityFeePerGas: 1_000_000_000n,
    });
    const receipt = yield* waitForTransactionReceipt(txHash);
    return { txHash, receipt };
  }).pipe(
    Effect.provide(Signer.Live),
    Effect.provide(LocalAccount(privateKey)),
    Effect.provide(Provider),
    Effect.provide(HttpTransport("https://eth.llamarpc.com")),
    Effect.provide(CryptoLive)
  );
```

## Simulation & Gas Estimation

Use `usdc.simulate.*` (or the standalone `simulateContract` action) to preflight calls via `eth_call`, and `Contract.estimateGas` to estimate gas:

```typescript
import { Effect } from 'effect';
import { Contract, HttpProviderFetch, simulateContract } from 'voltaire-effect';

const erc20Abi = [
  { type: "function", name: "transfer", stateMutability: "nonpayable", inputs: [{ type: "address" }, { type: "uint256" }], outputs: [{ type: "bool" }] },
] as const;

const preflight = Effect.gen(function* () {
  const usdc = yield* Contract("0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", erc20Abi);
  const ok = yield* usdc.simulate.transfer("0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045", 1_000_000n);
  const gas = yield* Contract.estimateGas({
    address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    abi: erc20Abi,
    functionName: "transfer",
    args: ["0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045", 1_000_000n],
  });
  return { ok, gas };
}).pipe(Effect.provide(HttpProviderFetch("https://eth.llamarpc.com")));
```

## Contract Events

Use `contract.getEvents(eventName, filter)` for typed historical queries, or `makeEventStream` from `voltaire-effect` for live/backfill event streams:

```typescript
import { Effect } from 'effect';
import { Contract, HttpProviderFetch, HttpTransport, makeEventStream } from 'voltaire-effect';

const erc20Abi = [
  {
    type: "event",
    name: "Transfer",
    inputs: [
      { name: "from", type: "address", indexed: true },
      { name: "to", type: "address", indexed: true },
      { name: "value", type: "uint256", indexed: false },
    ],
  },
] as const;

const queryTransfers = Effect.gen(function* () {
  const usdc = yield* Contract("0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", erc20Abi);
  return yield* usdc.getEvents("Transfer", { fromBlock: 19_000_000n, toBlock: "latest" });
}).pipe(Effect.provide(HttpProviderFetch("https://eth.llamarpc.com")));
```

## Multicall3

Batch heterogeneous contract reads into one `eth_call` against `MULTICALL3_ADDRESS` using `multicall` (typed ABI decoding) or `aggregate3` (raw calldata):

```typescript
import { Effect } from 'effect';
import { HttpProviderFetch, MULTICALL3_ADDRESS, aggregate3, multicall } from 'voltaire-effect';

const erc20Abi = [
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] },
] as const;

const owner = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045";

const results = multicall({
  contracts: [
    { address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", abi: erc20Abi, functionName: "balanceOf", args: [owner] },
    { address: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2", abi: erc20Abi, functionName: "balanceOf", args: [owner] },
  ],
}).pipe(Effect.provide(HttpProviderFetch("https://eth.llamarpc.com")));
```

## Error Handling

Contract operations fail with `ContractCallError`, `ContractWriteError`, `ContractEventError`, or base `ContractError`:

```typescript
import { Effect } from 'effect';
import { Contract, ContractCallError, ContractError, ContractEventError, ContractWriteError, TestProvider } from 'voltaire-effect';

const erc20Abi = [
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] },
] as const;

const program = Effect.gen(function* () {
  const usdc = yield* Contract("0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", erc20Abi);
  return yield* usdc.read.balanceOf("0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045");
}).pipe(
  Effect.catchTag("ContractCallError", (err) => Effect.succeed(err._tag)),
  Effect.provide(TestProvider({}))
);

console.log(await Effect.runPromise(program)); // => ContractCallError
```

## Multi-Chain Registries

Because `makeContractRegistry` separates contract definitions from `ProviderService`, provide a different `HttpProviderFetch` per chain:

```typescript
import { Effect } from 'effect';
import { ContractRegistryService, HttpProviderFetch, makeContractRegistry } from 'voltaire-effect';

const erc20Abi = [
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] },
] as const;

const MainnetContracts = makeContractRegistry({
  USDC: { abi: erc20Abi, address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48" },
});
const BaseContracts = makeContractRegistry({
  USDC: { abi: erc20Abi, address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" },
});

const readUsdc = (owner: `0x${string}`) =>
  Effect.gen(function* () {
    const { USDC } = yield* ContractRegistryService;
    return yield* USDC.read.balanceOf(owner);
  });

const mainnetRead = readUsdc("0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045").pipe(
  Effect.provide(MainnetContracts),
  Effect.provide(HttpProviderFetch("https://eth.llamarpc.com"))
);
const baseRead = readUsdc("0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045").pipe(
  Effect.provide(BaseContracts),
  Effect.provide(HttpProviderFetch("https://mainnet.base.org"))
);
```

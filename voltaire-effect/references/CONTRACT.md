# Voltaire-Effect Contract Patterns

Verified reference for `Contract`, `makeContractRegistry`, events, simulation, gas estimation, Multicall3, and revert decoding in `voltaire-effect` (v2 / Effect 4).

## Contract Creation

### Ad-hoc Instance: `Contract(address, abi)`

`Contract(address, abi)` validates the address and returns `Effect<ContractInstance<TAbi>, InvalidAddressError>`:

```typescript
import { Effect } from 'effect';
import { Contract, ERC20_ABI, HttpProvider } from 'voltaire-effect';

const program = Effect.gen(function* () {
  const usdc = yield* Contract(
    "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    ERC20_ABI
  );

  // Read methods require Transport
  const name = yield* usdc.read.name();
  const symbol = yield* usdc.read.symbol();
  const balance = yield* usdc.read.balanceOf("0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045");

  return { name, symbol, balance };
}).pipe(Effect.provide(HttpProvider("https://eth.llamarpc.com")));
```

### Contract Registry (Instances + Factories)

Entries with `address` become `ContractInstance`s; entries without `address` become `ContractFactory` instances with `.at(address)`:

```typescript
import { Effect } from 'effect';
import {
  ERC20_ABI,
  ERC721_ABI,
  HttpProvider,
  makeContractRegistry,
} from 'voltaire-effect';

const Contracts = makeContractRegistry({
  USDC: {
    abi: ERC20_ABI,
    address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
  },
  ERC20: { abi: ERC20_ABI },   // factory
  ERC721: { abi: ERC721_ABI }, // factory
});

const program = Effect.gen(function* () {
  const { USDC, ERC20, ERC721 } = yield* Contracts.Service;
  const dai = yield* ERC20.at("0x6B175474E89094C44Da98b954EedeAC495271d0F");
  const nft = yield* ERC721.at("0xBC4CA0EdA7647A8aB7C2061c2E118A18a936f13D");

  return yield* Effect.all({
    usdcBalance: USDC.read.balanceOf(owner),
    daiBalance: dai.read.balanceOf(owner),
    nftOwner: nft.read.ownerOf(1n),
  }, { concurrency: 3 });
}).pipe(
  Effect.provide(Contracts.layer),
  Effect.provide(HttpProvider("https://eth.llamarpc.com"))
);
```

## Read Operations

Read methods require only `Transport` and accept optional `{ block, from }` options as the final argument:

```typescript
// Latest block
const balance = usdc.read.balanceOf(owner);

// Historical block
const pastBalance = usdc.read.balanceOf(owner, { block: 18_000_000n });

// Parallel reads
const [name, symbol, decimals] = yield* Effect.all([
  usdc.read.name(),
  usdc.read.symbol(),
  usdc.read.decimals(),
], { concurrency: 3 });
```

## Write Operations

Write methods require `Signer` (which in turn depends on `Transport`). Compose layers with `Layer.provideMerge`:

```typescript
import { Effect, Layer } from 'effect';
import {
  Contract,
  ERC20_ABI,
  HttpProvider,
  SignerFromPrivateKey,
  waitForTransactionReceipt,
} from 'voltaire-effect';

const AppLayer = SignerFromPrivateKey(privateKeyHex).pipe(
  Layer.provideMerge(HttpProvider("https://eth.llamarpc.com"))
);

const sendTokens = (recipient: `0x${string}`, amount: bigint) =>
  Effect.gen(function* () {
    const usdc = yield* Contract("0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", ERC20_ABI);

    const txHash = yield* usdc.write.transfer(recipient, amount, {
      gasLimit: 100_000n,
      maxFeePerGas: 30_000_000_000n,
      maxPriorityFeePerGas: 1_000_000_000n,
    });

    const receipt = yield* waitForTransactionReceipt(txHash);
    return { txHash, receipt };
  }).pipe(Effect.provide(AppLayer));
```

## Simulation & Gas Estimation

Both `simulate` and `estimateGas` require only `Transport`:

```typescript
const preflightAndSend = Effect.gen(function* () {
  // 1. Simulate via eth_call without spending gas
  const ok = yield* usdc.simulate.transfer(recipient, amount);

  // 2. Estimate gas and add 20% headroom
  const estimated = yield* usdc.estimateGas.transfer(recipient, amount);
  const gasLimit = (estimated * 120n) / 100n;

  // 3. Submit transaction
  const txHash = yield* usdc.write.transfer(recipient, amount, { gasLimit });
  return { ok, txHash };
});
```

## Contract Events

Use `contract.getEvents(eventName, filter)` for typed event queries:

```typescript
const transferEvents = yield* usdc.getEvents("Transfer", {
  fromBlock: 19_000_000n,
  toBlock: "latest",
  args: { from: senderAddress },
});

for (const ev of transferEvents) {
  console.log(ev.eventName, ev.args, ev.blockNumber, ev.transactionHash);
}
```

For large historical block ranges, combine with `backfillLogs` from `voltaire-effect/streams` (adaptive chunk halving when RPC range limits are hit).

## Multicall3

Batch heterogeneous contract reads into a single `eth_call` against `MULTICALL3_ADDRESS`:

```typescript
import { Effect } from 'effect';
import { ERC20_ABI, HttpProvider, multicall } from 'voltaire-effect';

const results = yield* multicall([
  {
    address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    abi: ERC20_ABI,
    functionName: "balanceOf",
    args: [owner],
  },
  {
    address: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2",
    abi: ERC20_ABI,
    functionName: "balanceOf",
    args: [owner],
  },
]);
```

## Error Handling & Revert Decoding

`Contract` and `multicall` automatically decode `Error(string)`, `Panic(uint256)`, and custom ABI errors into `ContractRevertError`:

```typescript
import { Effect } from 'effect';

const safeTransfer = usdc.simulate.transfer(to, amount).pipe(
  Effect.catchTag("ContractRevertError", (err) =>
    Effect.fail(new Error(`Reverted: ${err.message}`))
  ),
  Effect.catchTag("ContractCallError", (err) =>
    Effect.fail(new Error(`Call error: ${err.message}`))
  )
);
```

## Multi-Chain Registries

Because `ContractRegistry` separates contract definitions from `Transport`, provide different `HttpProvider` layers per chain:

```typescript
const mainnetUsdc = mainnetContracts.USDC.read.balanceOf(owner).pipe(
  Effect.provide(mainnetContracts.layer),
  Effect.provide(HttpProvider("https://eth.llamarpc.com"))
);

const baseUsdc = baseContracts.USDC.read.balanceOf(owner).pipe(
  Effect.provide(baseContracts.layer),
  Effect.provide(HttpProvider("https://mainnet.base.org"))
);
```

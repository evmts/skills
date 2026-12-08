# Voltaire Code Patterns

Patterns for `@tevm/voltaire` 0.6.1. Every import and `Name.member` exists in that release, and each example with `// =>` comments printed exactly that output.

## Pattern 1: Always Use Branded Constructors

Never pass raw unvalidated strings where branded types are expected:

```typescript
import { Address, type AddressType } from '@tevm/voltaire/Address';
import * as Uint from '@tevm/voltaire/Uint';
import type { BrandedUint256 } from '@tevm/voltaire/Uint';

function transfer(to: AddressType, amount: BrandedUint256) {
  // Types guarantee validated values
}

transfer(
  Address("0xd8da6bf26964af9d7eed9e03e53415d37aa96045"),
  Uint.from(1_000_000_000_000_000_000n)
);
```

## Pattern 2: Early Boundary Validation

Validate user input at system boundaries:

```typescript
import { Address } from '@tevm/voltaire/Address';

function handleUserInput(addressInput: string) {
  if (!Address.isValid(addressInput)) {
    throw new Error('Invalid Ethereum address');
  }

  const addr = Address.from(addressInput);
  return Address.toChecksummed(addr);
}
```

## Pattern 3: Subpath Imports for Tree-Shaking

Import from exact module subpaths rather than pulling the full barrel when bundle size matters:

```typescript
import { Address } from '@tevm/voltaire/Address';
import { Keccak256 } from '@tevm/voltaire/Keccak256';

const addr = Address.from("0xd8da6bf26964af9d7eed9e03e53415d37aa96045");
const selector = Keccak256.selector("balanceOf(address)");
```

## Pattern 4: Switching Between Pure TS, WASM, and Native Zig Backends

```typescript
// Pure TypeScript (zero setup, runs everywhere)
import { Keccak256 } from '@tevm/voltaire/Keccak256';
import { Secp256k1 } from '@tevm/voltaire/Secp256k1';

// Zig WebAssembly backend (Browser, Node, Bun, Deno)
import { Keccak256 as WasmKeccak, Secp256k1 as WasmSecp } from '@tevm/voltaire/wasm';

// Sync Bun Native FFI backend
import { Keccak256 as NativeKeccak, Secp256k1 as NativeSecp } from '@tevm/voltaire/native';
```

## Pattern 5: ABI Encoding & Decoding Contract Calls

```typescript
import { Abi } from '@tevm/voltaire/Abi';
import { Address } from '@tevm/voltaire/Address';
import { Hex } from '@tevm/voltaire/Hex';

const erc20 = Abi([
  {
    type: 'function',
    name: 'transfer',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'to', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [{ type: 'bool' }],
  },
] as const);

const recipient = Address("0xd8da6bf26964af9d7eed9e03e53415d37aa96045");
const calldata = erc20.encode('transfer', [Address.toHex(recipient), 1_000_000n]);
console.log(Hex.fromBytes(calldata));
// => 0xa9059cbb000000000000000000000000d8da6bf26964af9d7eed9e03e53415d37aa9604500000000000000000000000000000000000000000000000000000000000f4240

const returnData = Hex.toBytes(Hex.from(`0x${"00".repeat(31)}01`));
console.log(erc20.decode('transfer', returnData)); // => [ true ]
```

`encode` returns bytes and `decode` takes bytes; convert with `Hex.fromBytes` and `Hex.toBytes`.

## Pattern 6: Event Log Decoding

```typescript
import { decodeLog } from '@tevm/voltaire/Abi';
import { Hex } from '@tevm/voltaire/Hex';

const transferAbi = [
  {
    type: 'event',
    name: 'Transfer',
    inputs: [
      { name: 'from', type: 'address', indexed: true },
      { name: 'to', type: 'address', indexed: true },
      { name: 'value', type: 'uint256', indexed: false },
    ],
  },
] as const;

const log = {
  topics: [
    Hex.from('0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'),
    Hex.from('0x000000000000000000000000d8da6bf26964af9d7eed9e03e53415d37aa96045'),
    Hex.from('0x000000000000000000000000a0b86991c6218b36c1d19d4a2e9eb0ce3606eb48'),
  ],
  data: Hex.from('0x00000000000000000000000000000000000000000000000000000000000003e8'),
};

const decoded = decodeLog(transferAbi, log);
console.log(decoded.event);        // => Transfer
console.log(decoded.params.value); // => 1000n
```

`decodeLog` is an export of `@tevm/voltaire/Abi` and takes the log as one `{ data, topics }` object.

## Pattern 7: EIP-712 Typed Data Signing & Verification

```typescript
import { EIP712 } from '@tevm/voltaire/EIP712';
import { Address } from '@tevm/voltaire/Address';
import { Hex } from '@tevm/voltaire/Hex';

const typedData = {
  domain: {
    name: 'MyApp',
    version: '1',
    chainId: 1 as never, // 0.6.1 brands this field and exports no constructor for it; 1 and 1n hash the same
    verifyingContract: Address("0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"),
  },
  types: {
    Order: [
      { name: 'maker', type: 'address' },
      { name: 'amount', type: 'uint256' },
      { name: 'nonce', type: 'uint256' },
    ],
  },
  primaryType: 'Order' as const,
  message: {
    maker: Address("0xd8da6bf26964af9d7eed9e03e53415d37aa96045"),
    amount: 1000n,
    nonce: 1n,
  },
};

console.log(Hex.fromBytes(EIP712.hashTypedData(typedData)));
// => 0xdb26262a47c3e0c6697658deebe356a49fbb25c4d4ac541e7fc0f33a49b96c3d
```

```typescript
const signature = EIP712.signTypedData(typedData, privateKeyBytes);
const isValid = EIP712.verifyTypedData(signature, typedData, expectedSigner);
```

## Pattern 8: Access Lists (EIP-2930)

```typescript
import { AccessList } from '@tevm/voltaire/AccessList';
import { Address } from '@tevm/voltaire/Address';
import { Hash } from '@tevm/voltaire/Hash';

const accessList = AccessList.from([
  {
    address: Address("0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"),
    storageKeys: [
      Hash.from("0x0000000000000000000000000000000000000000000000000000000000000000"),
      Hash.from("0x0000000000000000000000000000000000000000000000000000000000000001"),
    ],
  },
]);
```

## Pattern 9: Message Signing & Recovery (`Hash` + `Secp256k1`)

```typescript
import { Hash } from '@tevm/voltaire/Hash';
import { Secp256k1 } from '@tevm/voltaire/Secp256k1';
import { Address, type AddressType } from '@tevm/voltaire/Address';

function verifySignedMessage(
  message: string,
  signature: Parameters<typeof Secp256k1.recoverPublicKey>[0],
  expectedSigner: AddressType
): boolean {
  const prefix = `\x19Ethereum Signed Message:\n${message.length}`;
  const messageHash = Hash.keccak256String(prefix + message);
  const pubKey = Secp256k1.recoverPublicKey(signature, messageHash);
  const recovered = Address.fromPublicKey(pubKey);
  return Address.equals(recovered, expectedSigner);
}
```

## Pattern 10: Denomination Conversions (`Wei`, `Gwei`, `Ether`)

```typescript
import { Wei, Gwei, Ether } from '@tevm/voltaire/Denomination';

const valueWei = Ether.toWei(Ether("1.5"));
const gasPriceWei = Gwei.toWei(Gwei("30"));
const displayEther = Wei.toEther(valueWei);
```

## Pattern 11: Mnemonic Generation & HD Key Derivation (`Bip39` + `HDWallet`)

```typescript
import { Bip39 } from '@tevm/voltaire/Bip39';
import { HDWallet } from '@tevm/voltaire/HDWallet';
import { Address } from '@tevm/voltaire/Address';

const mnemonic = Bip39.generateMnemonic(128); // 12 words
const seed = await Bip39.mnemonicToSeed(mnemonic);
const root = HDWallet.fromSeed(seed);
const child = HDWallet.derivePath(root, "m/44'/60'/0'/0/0");
const privateKey = HDWallet.getPrivateKey(child); // Uint8Array, or null for a public-only key
if (privateKey === null) throw new Error('no private key');
const address = Address.fromPrivateKey(privateKey);
console.log(mnemonic.split(' ').length);     // => 12
console.log(Address.toHex(address).length);  // => 42
```

## Anti-Patterns to Avoid

### Don't Mix Raw Strings and Branded Types

```typescript
// WRONG
function process(addr: AddressType | string) {}

// CORRECT
function process(addr: AddressType) {}
```

### Don't Cast Instead of Validating

```typescript
// WRONG - unsafe cast skips validation
const addr = "0x123" as unknown as AddressType;

// CORRECT - validates length and hex characters
const addr = Address.from("0xd8da6bf26964af9d7eed9e03e53415d37aa96045");
```

### Don't Mutate Branded Byte Arrays In Place

```typescript
// WRONG - mutates shared value
addr[0] = 0xff;

// CORRECT - construct a new branded value
const next = Address.fromBytes(modifiedBytes);
```

# Voltaire Code Patterns

Verified patterns for using `@tevm/voltaire` primitives and cryptography effectively.

## Pattern 1: Always Use Branded Constructors

Never pass raw unvalidated strings where branded types are expected:

```typescript
import { Address, type AddressType } from '@tevm/voltaire/Address';
import * as Uint from '@tevm/voltaire/Uint';

function transfer(to: AddressType, amount: Uint.Type) {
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
const decoded = erc20.decode('transfer', returnData);
```

## Pattern 6: Event Log Decoding

```typescript
import { Abi } from '@tevm/voltaire/Abi';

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

const decoded = Abi.decodeLog(transferAbi, log.data, log.topics);
```

## Pattern 7: EIP-712 Typed Data Signing & Verification

```typescript
import { EIP712 } from '@tevm/voltaire/EIP712';
import { Address } from '@tevm/voltaire/Address';

const typedData = {
  domain: {
    name: 'MyApp',
    version: '1',
    chainId: 1n,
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

## Pattern 9: Message Signing & Recovery (`Keccak256` + `Secp256k1`)

```typescript
import { Keccak256 } from '@tevm/voltaire/Keccak256';
import { Secp256k1 } from '@tevm/voltaire/Secp256k1';
import { Address, type AddressType } from '@tevm/voltaire/Address';

function verifySignedMessage(
  message: string,
  signature: Parameters<typeof Secp256k1.recoverPublicKey>[0],
  expectedSigner: AddressType
): boolean {
  const prefix = `\x19Ethereum Signed Message:\n${message.length}`;
  const messageHash = Keccak256.hashString(prefix + message);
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
import * as PrivateKey from '@tevm/voltaire/PrivateKey';

const mnemonic = Bip39.generateMnemonic(128); // 12 words
const seed = await Bip39.mnemonicToSeed(mnemonic);
const root = HDWallet.fromSeed(seed);
const child = HDWallet.derivePath(root, "m/44'/60'/0'/0/0");
const privKey = PrivateKey.fromBytes(child.privateKey);
const address = PrivateKey.toAddress(privKey);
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

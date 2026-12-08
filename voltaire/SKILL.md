---
name: voltaire
description: >
  Voltaire (@tevm/voltaire) Ethereum primitives and cryptography library. Use for branded
  types (Address, Uint, Hex, Denomination), ABI encoding, RLP serialization, EIP-712,
  transactions, and Pure TS / WASM / Native Zig crypto backends.
  For Effect 4 typed-error services, providers, and contract registries, use voltaire-effect.
license: MIT
compatibility: Claude Code, Codex, Amp, Cursor
metadata:
  author: TEVM
  version: "2.0"
  docs: https://voltaire.tevm.sh
  github: https://github.com/evmts/voltaire
---

# Voltaire

Type-safe Ethereum primitives, cryptography, and EVM building blocks (`@tevm/voltaire`) with Pure TypeScript, Zig WebAssembly (`@tevm/voltaire/wasm`), and Bun Native FFI (`@tevm/voltaire/native`) backends.

Checked against `@tevm/voltaire` 0.6.1: every import and `Name.member` below exists in that release, and each example with `// =>` comments printed exactly that output.

## When to Use

- **Use `voltaire`**: Branded primitives, encoding/decoding (ABI, RLP), denomination safety (`Wei`/`Gwei`/`Ether`), EIP-712, SIWE, transaction serialization, and cryptography (`Keccak256`, `Secp256k1`, `Bls12381`, `KZG`, post-quantum `ML-DSA`/`ML-KEM`).
- **Use `voltaire-effect`**: Composable Effect 4 pipelines with typed errors, `HttpProvider`/`BatchTransport`, `Signer`, `Contract`, `makeContractRegistry`, and reorg-aware streams.

## Installation

```bash
npm install @tevm/voltaire
# or
pnpm add @tevm/voltaire
```

## Core Concept: Branded Types

Voltaire uses branded types validated once at construction for compile-time safety:

```typescript
// WRONG - raw strings are not type-safe
const addr = "0xd8da6bf26964af9d7eed9e03e53415d37aa96045";

// CORRECT - branded 20-byte Uint8Array validated at construction
import { Address } from '@tevm/voltaire/Address';
const addr = Address("0xd8da6bf26964af9d7eed9e03e53415d37aa96045");
```

## Tree-Shakable Subpath Imports

Import individual modules from their exact `@tevm/voltaire/*` subpaths:

```typescript
import { Address } from '@tevm/voltaire/Address';
import * as Uint from '@tevm/voltaire/Uint';
import { Hex } from '@tevm/voltaire/Hex';
import { Abi } from '@tevm/voltaire/Abi';
import { Rlp } from '@tevm/voltaire/Rlp';
import { Wei, Gwei, Ether } from '@tevm/voltaire/Denomination';
import * as Transaction from '@tevm/voltaire/Transaction';
import { Keccak256 } from '@tevm/voltaire/Keccak256';
import { Secp256k1 } from '@tevm/voltaire/Secp256k1';
import { EIP712 } from '@tevm/voltaire/EIP712';
```

`@tevm/voltaire/Uint` and `@tevm/voltaire/Transaction` export their functions directly and have no named `Uint` or `Transaction` export: import them with `import * as`. `import { Transaction } from '@tevm/voltaire/Transaction'` fails with "does not provide an export named 'Transaction'". The root barrel has both names: `import { Transaction, Uint256 } from '@tevm/voltaire'`.

Swap crypto backends with a single import change:

```typescript
import { Keccak256, Secp256k1 } from '@tevm/voltaire/wasm';   // Zig WASM backend
import { Keccak256, Secp256k1 } from '@tevm/voltaire/native'; // Sync Bun Native FFI
```

## Key Primitives

### Address

```typescript
import { Address } from '@tevm/voltaire/Address';

const addr = Address.from("0xd8da6bf26964af9d7eed9e03e53415d37aa96045");
console.log(Address.toHex(addr));          // => 0xd8da6bf26964af9d7eed9e03e53415d37aa96045
console.log(Address.toChecksummed(addr));  // => 0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045
console.log(Address.isValid("0x12"));      // => false
console.log(Address.equals(addr, Address("0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045"))); // => true
console.log(Address.isZero(addr));         // => false
```

### Uint (Uint256)

```typescript
import * as Uint from '@tevm/voltaire/Uint';

const a = Uint.from(1_000_000_000_000_000_000n); // 1 ETH in wei
const b = Uint.from(500_000_000_000_000_000n);
console.log(Uint.toHex(Uint.from(255n)));        // => 0x00000000000000000000000000000000000000000000000000000000000000ff
console.log(Uint.toBigInt(Uint.plus(a, b)));     // => 1500000000000000000n
console.log(Uint.toBigInt(Uint.minus(a, b)));    // => 500000000000000000n
console.log(Uint.toBigInt(Uint.times(a, Uint.from(2n))));     // => 2000000000000000000n
console.log(Uint.toBigInt(Uint.dividedBy(a, Uint.from(2n)))); // => 500000000000000000n
console.log(Uint.lessThan(b, a));                // => true
console.log(Uint.greaterThan(a, b));             // => true
```

### Denominations (`Wei`, `Gwei`, `Ether`)

```typescript
import { Wei, Gwei, Ether } from '@tevm/voltaire/Denomination';

const oneEth = Wei(1_000_000_000_000_000_000n);
console.log(Wei.toEther(oneEth));        // => 1
console.log(Ether.toWei(Ether("1.5")));  // => 1500000000000000000n
console.log(Gwei.toWei(Gwei("30")));     // => 30000000000n
```

### Hex

```typescript
import { Hex } from '@tevm/voltaire/Hex';

const hex = Hex.from("0xdeadbeef");
const bytes = Hex.toBytes(hex);
console.log(Hex.fromBytes(bytes));                               // => 0xdeadbeef
console.log(Hex.concat(Hex.from("0xdead"), Hex.from("0xbeef"))); // => 0xdeadbeef
console.log(Hex.slice(hex, 0, 2));                               // => 0xdead
console.log(Hex.size(hex));                                      // => 4
```

### ABI Encoding

```typescript
import { Abi, encodeFunction, decodeFunction, encodePacked } from '@tevm/voltaire/Abi';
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

const to = "0xd8da6bf26964af9d7eed9e03e53415d37aa96045";

// Methods on the Abi value take and return bytes
const calldata = erc20.encode('transfer', [to, 1n]);
console.log(Hex.fromBytes(calldata));
// => 0xa9059cbb000000000000000000000000d8da6bf26964af9d7eed9e03e53415d37aa960450000000000000000000000000000000000000000000000000000000000000001
console.log(erc20.decodeData(calldata).functionName);  // => transfer
const returnData = Hex.toBytes(Hex.from(`0x${"00".repeat(31)}01`));
console.log(erc20.decode('transfer', returnData));     // => [ true ]

// Module functions take the ABI first and return hex
console.log(encodeFunction(erc20, 'transfer', [to, 1n]) === Hex.fromBytes(calldata)); // => true
console.log(decodeFunction(erc20, calldata).name);     // => transfer
console.log(encodePacked(['uint8', 'uint16'], [1, 2])); // => 0x010002
```

`encodeFunction`, `decodeFunction`, `decodeLog`, and `encodePacked` are exports of `@tevm/voltaire/Abi`. They are not properties of the `Abi` value.

### RLP Encoding

```typescript
import { Rlp } from '@tevm/voltaire/Rlp';
import { Hex } from '@tevm/voltaire/Hex';

const encoded = Rlp.encode([new Uint8Array([1]), new Uint8Array([2, 3])]);
console.log(Hex.fromBytes(encoded));              // => 0xc401820203
console.log(Rlp.decode(encoded).data.type);       // => list
```

### Transactions

```typescript
import * as Transaction from '@tevm/voltaire/Transaction';
import { Address } from '@tevm/voltaire/Address';
import { Hex } from '@tevm/voltaire/Hex';

// Fields of an EIP-1559 transaction; yParity, r and s hold the signature
const tx = {
  type: Transaction.Type.EIP1559 as const,
  chainId: 1n,
  nonce: 0n,
  maxPriorityFeePerGas: 1_000_000_000n,
  maxFeePerGas: 30_000_000_000n,
  gasLimit: 21_000n,
  to: Address("0xd8da6bf26964af9d7eed9e03e53415d37aa96045"),
  value: 1n,
  data: new Uint8Array(),
  accessList: [],
  yParity: 0,
  r: new Uint8Array(32),
  s: new Uint8Array(32),
};

const serialized = Transaction.serialize(tx);
console.log(Transaction.detectType(serialized));                // => 2
const deserialized = Transaction.deserialize(serialized);
console.log(Hex.fromBytes(Transaction.hash(deserialized)) === Hex.fromBytes(Transaction.hash(tx))); // => true
console.log(Hex.fromBytes(Transaction.getSigningHash(tx)));
// => 0x1ec86ac08f3c704e9a05aab52b5f2a943ee634f10c45cfe41dce1c2081c1eb9c

// Transaction.getSender(signedTx) recovers the sender of a signed transaction
```

### Cryptography (`Keccak256`, `Secp256k1`, `EIP712`)

```typescript
import { Keccak256 } from '@tevm/voltaire/Keccak256';
import { Hex } from '@tevm/voltaire/Hex';

console.log(Hex.fromBytes(Keccak256.selector('transfer(address,uint256)'))); // => 0xa9059cbb
console.log(Hex.fromBytes(Keccak256.hashString('hello')));
// => 0x1c8aff950685c2ed4bc3174f3472287b56d9517b9c948127319a09a7a36deac8
```

```typescript
import { Hash } from '@tevm/voltaire/Hash';
import { Secp256k1 } from '@tevm/voltaire/Secp256k1';
import { EIP712 } from '@tevm/voltaire/EIP712';

const digest = Hash.keccak256String('hello'); // a 32-byte Hash, the type Secp256k1 takes
const sig = Secp256k1.sign(digest, privateKey);
const pubKey = Secp256k1.recoverPublicKey(sig, digest);
const valid = Secp256k1.verify(sig, digest, pubKey);

const typedSig = EIP712.signTypedData(typedData, privateKey);
const isValidTyped = EIP712.verifyTypedData(typedSig, typedData, signerAddress);
```

### Access Lists (EIP-2930) & Authorizations (EIP-7702)

```typescript
import { AccessList } from '@tevm/voltaire/AccessList';
import { Address } from '@tevm/voltaire/Address';
import { Hash } from '@tevm/voltaire/Hash';

const accessList = AccessList.from([
  {
    address: Address("0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"),
    storageKeys: [Hash.from(`0x${"00".repeat(32)}`), Hash.from(`0x${"00".repeat(31)}01`)],
  },
]);
console.log(AccessList.addressCount(accessList));    // => 1
console.log(AccessList.storageKeyCount(accessList)); // => 2
console.log(AccessList.gasCost(accessList));         // => 6200n
```

```typescript
import { Authorization } from '@tevm/voltaire/Authorization';

const signedAuth = Authorization.sign(
  { chainId: 1n, address: implementationAddr, nonce: 0n },
  privateKey
);
```

## Full Primitive List

See [references/PRIMITIVES.md](./references/PRIMITIVES.md) for the complete subpath & API catalog.

## Common Patterns

See [references/PATTERNS.md](./references/PATTERNS.md) for verified TypeScript patterns.

## Links

- [Documentation](https://voltaire.tevm.sh)
- [Getting Started](https://voltaire.tevm.sh/getting-started)
- [Primitives Reference](https://voltaire.tevm.sh/primitives)
- [Crypto Reference](https://voltaire.tevm.sh/crypto)
- [GitHub](https://github.com/evmts/voltaire)
- [Playground](https://playground.tevm.sh)

## Related

- Use [voltaire-effect](../voltaire-effect/SKILL.md) for Effect 4 providers, signers, contracts, and streams

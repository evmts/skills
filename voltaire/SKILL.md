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
import { Transaction } from '@tevm/voltaire/Transaction';
import { Keccak256 } from '@tevm/voltaire/Keccak256';
import { Secp256k1 } from '@tevm/voltaire/Secp256k1';
import { EIP712 } from '@tevm/voltaire/EIP712';
```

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
Address.toHex(addr);          // "0xd8da6bf26964af9d7eed9e03e53415d37aa96045"
Address.toChecksummed(addr);  // "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045"
Address.isValid("0x...");     // boolean
Address.equals(addr1, addr2); // boolean
Address.isZero(addr);         // boolean
```

### Uint (Uint256)

```typescript
import * as Uint from '@tevm/voltaire/Uint';

const a = Uint.from(1_000_000_000_000_000_000n); // 1 ETH in wei
const b = Uint.from(500_000_000_000_000_000n);
Uint.toHex(a);
Uint.toBigInt(a);
Uint.plus(a, b);
Uint.minus(a, b);
Uint.times(a, Uint.from(2n));
Uint.dividedBy(a, Uint.from(2n));
Uint.lessThan(b, a);
Uint.greaterThan(a, b);
```

### Denominations (`Wei`, `Gwei`, `Ether`)

```typescript
import { Wei, Gwei, Ether } from '@tevm/voltaire/Denomination';

const oneEth = Wei(1_000_000_000_000_000_000n);
Wei.toEther(oneEth);           // Ether("1")
Ether.toWei(Ether("1.5"));     // Wei(1500000000000000000n)
Gwei.toWei(Gwei("30"));        // Wei(30000000000n)
```

### Hex

```typescript
import { Hex } from '@tevm/voltaire/Hex';

const hex = Hex.from("0xdeadbeef");
const bytes = Hex.toBytes(hex);
Hex.fromBytes(bytes);
Hex.concat(hex1, hex2);
Hex.slice(hex, 0, 4);
Hex.size(hex);
```

### ABI Encoding

```typescript
import { Abi } from '@tevm/voltaire/Abi';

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

// Encode function call
const calldata = erc20.encode('transfer', [recipientHex, amount]);

// Decode function return data
const result = erc20.decode('transfer', returnData);

// Standalone helpers: Abi.encodeFunction, Abi.decodeData, Abi.decodeLog, Abi.encodePacked
```

### RLP Encoding

```typescript
import { Rlp } from '@tevm/voltaire/Rlp';

const encoded = Rlp.encode([addr, nonceBytes, gasPriceBytes]);
const decoded = Rlp.decode(encoded);
```

### Transactions

```typescript
import { Transaction } from '@tevm/voltaire/Transaction';

const serialized = Transaction.serialize(tx);
const deserialized = Transaction.deserialize(serialized);
const txHash = Transaction.hash(deserialized);
const signingHash = Transaction.getSigningHash(tx);
const sender = Transaction.getSender(deserialized);
```

### Cryptography (`Keccak256`, `Secp256k1`, `EIP712`)

```typescript
import { Keccak256 } from '@tevm/voltaire/Keccak256';
import { Secp256k1 } from '@tevm/voltaire/Secp256k1';
import { EIP712 } from '@tevm/voltaire/EIP712';

const selector = Keccak256.selector('transfer(address,uint256)');
const digest = Keccak256.hashString('hello');

const sig = Secp256k1.sign(digest, privateKey);
const pubKey = Secp256k1.recoverPublicKey(sig, digest);
const valid = Secp256k1.verify(sig, digest, pubKey);

const typedSig = EIP712.signTypedData(typedData, privateKey);
const isValidTyped = EIP712.verifyTypedData(typedSig, typedData, signerAddress);
```

### Access Lists (EIP-2930) & Authorizations (EIP-7702)

```typescript
import { AccessList } from '@tevm/voltaire/AccessList';
import { Authorization } from '@tevm/voltaire/Authorization';

const accessList = AccessList.from([
  { address: contractAddr, storageKeys: [slot0, slot1] },
]);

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

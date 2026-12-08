# Voltaire Primitives & Crypto Reference

Subpath exports and APIs of `@tevm/voltaire` 0.6.1. Every subpath, import, and `Name.member` below exists in that release.

## Backends

| Subpath | Runtime | Notes |
|---------|---------|-------|
| `@tevm/voltaire` | All JS runtimes | Top-level barrel (Pure TS) |
| `@tevm/voltaire/wasm` | Browser, Node, Bun, Deno | Zig WebAssembly crypto & primitives |
| `@tevm/voltaire/native` | Bun Native FFI | Sync native Zig bindings |
| `@tevm/voltaire/functional` | All JS runtimes | Tree-shakable standalone function exports |

## Numeric Types (`@tevm/voltaire/Uint`)

```typescript
import * as Uint from '@tevm/voltaire/Uint';

Uint.from(bigint | number | string | Uint8Array)
Uint.fromHex(hex)
Uint.fromBigInt(bigint)
Uint.fromBytes(bytes)
Uint.fromAbiEncoded(bytes)
Uint.tryFrom(input)
Uint.isValid(input)
Uint.toHex(value)
Uint.toBigInt(value)
Uint.toNumber(value)        // throws if > MAX_SAFE_INTEGER
Uint.toBytes(value)
Uint.toAbiEncoded(value)
Uint.plus(a, b)             // also plusChecked, plusWrapping
Uint.minus(a, b)            // also minusChecked, minusWrapping
Uint.times(a, b)            // also timesChecked, timesWrapping
Uint.dividedBy(a, b)
Uint.modulo(a, b)
Uint.toPower(base, exp)
Uint.equals(a, b)
Uint.notEquals(a, b)
Uint.lessThan(a, b)
Uint.lessThanOrEqual(a, b)
Uint.greaterThan(a, b)
Uint.greaterThanOrEqual(a, b)
Uint.isZero(value)
Uint.min(a, b)
Uint.max(a, b)
Uint.gcd(a, b)
Uint.lcm(a, b)
Uint.bitLength(value)
```

## Address & Key Types

| Subpath | Description | Size |
|---------|-------------|------|
| `@tevm/voltaire/Address` | Branded Ethereum address | 20 bytes |
| `@tevm/voltaire/PublicKey` | secp256k1 public key | 64 bytes (uncompressed) |
| `@tevm/voltaire/PrivateKey` | secp256k1 private key | 32 bytes |

```typescript
import { Address } from '@tevm/voltaire/Address';

Address.from(hex | Uint8Array | bigint | number)
Address.fromHex(hex)
Address.fromBytes(bytes)
Address.fromPublicKey(publicKeyBytes)   // or (x, y) as bigints
Address.fromPrivateKey(privateKeyBytes)
Address.toHex(addr)
Address.toChecksummed(addr)
Address.toLowercase(addr)
Address.toShortHex(addr)
Address.isValid(input)
Address.isValidChecksum(hex)
Address.equals(a, b)
Address.isZero(addr)
Address.zero()
Address.calculateCreateAddress(sender, nonce)
Address.calculateCreate2Address(sender, salt, initCode)
```

```typescript
import * as PrivateKey from '@tevm/voltaire/PrivateKey';

PrivateKey.from(hex)                 // 32-byte branded key
PrivateKey.fromBytes(bytes)
PrivateKey.toHex(hex)                // the four below take the key as a hex string
PrivateKey.toPublicKey(hex)
PrivateKey.toAddress(hex)
PrivateKey.sign(hex, messageHash)
```

For key bytes, use `Address.fromPrivateKey(bytes)`.

```typescript
import * as PublicKey from '@tevm/voltaire/PublicKey';

PublicKey.from(hex | Uint8Array)
PublicKey.fromPrivateKey(privateKeyBytes)
PublicKey.toHex(pubKey)
PublicKey.toAddress(pubKey)
PublicKey.compress(pubKey)
PublicKey.decompress(compressed)
PublicKey.isCompressed(bytes)
PublicKey.verify(pubKey, messageHash, signature)
```

## Hash, Hex & Bytes

| Subpath | Description |
|---------|-------------|
| `@tevm/voltaire/Hash` | 32-byte hash helpers (`Hash.from`, `Hash.toHex`, `Hash.equals`, `Hash.isZero`, `Hash.keccak256String`) |
| `@tevm/voltaire/Hex` | Branded `0x`-prefixed hex strings (`Hex.from`, `Hex.toBytes`, `Hex.fromBytes`, `Hex.concat`, `Hex.slice`, `Hex.pad`, `Hex.trim`, `Hex.equals`, `Hex.xor`, `Hex.size`) |
| `@tevm/voltaire/Bytes` | Fixed & dynamic byte array helpers (`Bytes`, `Bytes32`, etc.) |
| `@tevm/voltaire/Base64` | Base64 encoding/decoding |

## Denominations (`@tevm/voltaire/Denomination`)

| Export | Description | Base Unit |
|--------|-------------|-----------|
| `Wei` | Base unit | `1` wei |
| `Gwei` | Gas unit | `10^9` wei |
| `Ether` | Display unit | `10^18` wei |

```typescript
import { Wei, Gwei, Ether } from '@tevm/voltaire/Denomination';

const wei = Wei(1_000_000_000_000_000_000n);
Wei.toGwei(wei);
Wei.toEther(wei);
Wei.toU256(wei);
Gwei.toWei(Gwei("30"));
Ether.toWei(Ether("1.5"));
```

## Encoding (`@tevm/voltaire/Abi`, `@tevm/voltaire/Rlp`)

```typescript
import { Abi, encodeFunction, decodeFunction, decodeLog, encodePacked } from '@tevm/voltaire/Abi';

const contract = Abi(abiItems);
contract.encode(functionName, args);        // Uint8Array
contract.decode(functionName, returnData);  // unknown[], returnData is a Uint8Array
contract.decodeData(calldata);              // { functionName, args }
contract.parseLogs(logs);                   // [{ eventName, args }]

Abi.parseHumanReadable(signatures);

encodeFunction(abi, functionName, args);    // hex
decodeFunction(abi, calldata);              // { name, params }
decodeLog(abi, { data, topics });           // { event, params }
encodePacked(types, values);                // hex
```

```typescript
import { Rlp } from '@tevm/voltaire/Rlp';

Rlp.encode(value);
Rlp.decode(bytes);
```

## Transactions, Access Lists & Authorizations

| Subpath | Description |
|---------|-------------|
| `@tevm/voltaire/Transaction` | Import with `import * as Transaction`. Legacy, EIP-2930, EIP-1559, EIP-4844, EIP-7702 (`serialize`, `deserialize`, `hash`, `getSigningHash`, `getSender`, `detectType`, `fromRpc`, `toRpc`) |
| `@tevm/voltaire/AccessList` | EIP-2930 storage access lists (`AccessList.from`, `AccessList.toBytes`, `AccessList.merge`) |
| `@tevm/voltaire/Authorization` | EIP-7702 EOA delegation (`hash`, `sign`, `verify`, `validate`, `getGasCost`) |
| `@tevm/voltaire/Blob` | EIP-4844 blob primitives |
| `@tevm/voltaire/FeeMarket` | EIP-1559 / EIP-4844 fee calculations |
| `@tevm/voltaire/GasConstants` | EVM gas constants |
| `@tevm/voltaire/Hardfork` | Hardfork identifiers (Frontier through Osaka & Hegotá/`BOGOTA`) |

## Blocks, Logs, Bytecode & State

| Subpath | Description |
|---------|-------------|
| `@tevm/voltaire/block` | Block & header primitives |
| `@tevm/voltaire/EventLog` | Event log representation & matching |
| `@tevm/voltaire/BloomFilter` | Logs bloom filter |
| `@tevm/voltaire/LogFilter` | Log filter helpers |
| `@tevm/voltaire/Bytecode` | EVM bytecode inspection & disassembly |
| `@tevm/voltaire/ContractCode` | Runtime contract code |
| `@tevm/voltaire/InitCode` | Contract creation init code |
| `@tevm/voltaire/Opcode` | EVM opcode table |
| `@tevm/voltaire/State` | State / storage slot primitives |
| `@tevm/voltaire/Trie` | Merkle Patricia Trie |
| `@tevm/voltaire/BinaryTree` | Verkle / binary state tree |
| `@tevm/voltaire/Chain` | Chain metadata |
| `@tevm/voltaire/Ens` | ENS namehash & utilities |

## Signatures & Auth

| Subpath | Description |
|---------|-------------|
| `@tevm/voltaire/Signature` | ECDSA signatures (65-byte `r, s, v` & EIP-2098 compact) |
| `@tevm/voltaire/SignatureErc8010` | ERC-8010 signature helpers |
| `@tevm/voltaire/Siwe` | Sign-In with Ethereum (`create`, `parse`, `format`, `validate`, `generateNonce`) |
| `@tevm/voltaire/EIP712` | EIP-712 typed data (`hashTypedData`, `signTypedData`, `verifyTypedData`, `recoverAddress`, `hashStruct`) |

## Cryptography Subpaths

| Subpath | Description |
|---------|-------------|
| `@tevm/voltaire/Keccak256` | Keccak-256 (`hash`, `hashString`, `hashHex`, `selector`, `topic`, `contractAddress`, `create2Address`) |
| `@tevm/voltaire/SHA256` | SHA-256 |
| `@tevm/voltaire/Blake2` | Blake2b |
| `@tevm/voltaire/Ripemd160` | RIPEMD-160 |
| `@tevm/voltaire/HMAC` | HMAC |
| `@tevm/voltaire/Secp256k1` | ECDSA (`sign`, `verify`, `recoverPublicKey`, `derivePublicKey`, `createKeyPair`, `ecdh`) |
| `@tevm/voltaire/P256` | secp256r1 / WebAuthn / passkeys |
| `@tevm/voltaire/Ed25519` | EdDSA |
| `@tevm/voltaire/X25519` | X25519 Diffie-Hellman |
| `@tevm/voltaire/Bls12381` | BLS12-381 signatures & pairings |
| `@tevm/voltaire/BN254` | BN254 / alt_bn128 curve |
| `@tevm/voltaire/KZG` | EIP-4844 KZG commitments & proofs |
| `@tevm/voltaire/ModExp` | EIP-198 / EIP-2565 modular exponentiation |
| `@tevm/voltaire/AesGcm` | AES-GCM authenticated encryption |
| `@tevm/voltaire/ChaCha20Poly1305` | ChaCha20-Poly1305 encryption |
| `@tevm/voltaire/Bip39` | Mnemonics (`generateMnemonic`, `validateMnemonic`, `mnemonicToSeed`, `mnemonicToSeedSync`) |
| `@tevm/voltaire/HDWallet` | BIP-32 / BIP-44 hierarchical key derivation |
| `@tevm/voltaire/Keystore` | Web3 secret storage (Keystore V3) |
| `@tevm/voltaire/ConstantTime` | Constant-time byte comparison |

## Execution & RPC Subpaths

`@tevm/voltaire` also exports `@tevm/voltaire/evm`, `@tevm/voltaire/precompiles`, `@tevm/voltaire/jsonrpc`, `@tevm/voltaire/provider`, `@tevm/voltaire/contract`, `@tevm/voltaire/transaction`, `@tevm/voltaire/stream`, `@tevm/voltaire/signers`, and `@tevm/voltaire/errors`.

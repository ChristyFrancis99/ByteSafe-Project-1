# ByteSafe — Cryptographic Architecture & BSF1 Specification

**Document Purpose:** Deep-dive cryptographic specification verified directly against `frontend/src/services/fileCrypto.js` and its independent Node.js counterpart `backend/test-support/client.js`.

---

## Table of Contents

1. [Design Goals and Threat Model](#1-design-goals-and-threat-model)
2. [Cryptographic Primitive Inventory](#2-cryptographic-primitive-inventory)
3. [Key and Token Terminology](#3-key-and-token-terminology)
4. [Key Derivation Hierarchy](#4-key-derivation-hierarchy)
5. [BSF1 Package and Plaintext Payload Format](#5-bsf1-package-and-plaintext-payload-format)
6. [Sender-Side Encryption Walkthrough (`sealFile`)](#6-sender-side-encryption-walkthrough-sealfile)
7. [Receiver-Side Decryption Walkthrough (`openFile`)](#7-receiver-side-decryption-walkthrough-openfile)
8. [URL Fragment and Separate-Channel Passcode Design](#8-url-fragment-and-separate-channel-passcode-design)
9. [Server-Side Cryptographic Operations](#9-server-side-cryptographic-operations)
10. [Cross-Implementation Interoperability](#10-cross-implementation-interoperability)
11. [Security Properties and Limitations](#11-security-properties-and-limitations)

---

## 1. Design Goals and Threat Model

ByteSafe implements **client-side authenticated encryption with split-knowledge access**:

- **Confidentiality at Rest & in Transit:** File bytes, filename, file extension, and MIME type are encrypted in the browser before any network request occurs. The Express server and MySQL database cannot decrypt stored packages.
- **Passcode + Link Separation:** An attacker who steals only the database dump (ciphertext + salt + token hash) lacks both the sharing secret (`SS`) and the passcode. An attacker who intercepts only the share link lacks the passcode. An attacker who guesses only the passcode lacks `SS` and cannot even authorize a download from the server.
- **Tamper Detection:** AES-256-GCM authenticates both the ciphertext and the `BSF1` header via AAD, and an inner SHA-256 checksum provides secondary integrity verification on the recovered file bytes.
- **Domain Separation:** HKDF-SHA256 derives distinct, cryptographically independent keys for server authorization (`AT`) and file encryption (`KEK`/`fileKey`) using distinct UTF-8 info labels.

---

## 2. Cryptographic Primitive Inventory

| Layer / Operation | Algorithm | Exact Parameters (from source) | Library / API | Source Location |
| --- | --- | --- | --- | --- |
| CSPRNG (secrets, salt, IV) | OS-backed CSPRNG | `SS`: 32 B, `salt`: 16 B, `iv`: 12 B | `crypto.getRandomValues` (browser) / `node:crypto.randomBytes` (tests) | `fileCrypto.js:76–78` |
| Password-Based KDF | **Argon2id** | Version `19` (`0x13`), memory `65536` KiB (64 MiB), iterations `3`, parallelism `1`, output `32` bytes (256 bits) | `hash-wasm` `4.13.0` (WASM) | `fileCrypto.js:5, 50–55` |
| Key Derivation (domain separation) | **HKDF-SHA256** | Hash `SHA-256`, salt: empty (`0` bytes), output: `256` bits (`32` bytes) | Web Crypto `crypto.subtle` / `node:crypto.hkdfSync` | `fileCrypto.js:39–43` |
| Authorization Token Label | UTF-8 info string | `bytesafe-download-auth-v1` | Input: `SS` (32 B) | `fileCrypto.js:46–48` |
| File Encryption Key Label | UTF-8 info string | `bytesafe-file-encryption-v1` | Input: `PK \|\| SS` (64 B) | `fileCrypto.js:55–57` |
| Authenticated Encryption | **AES-256-GCM** | Key: 256 bits (32 B), IV/nonce: 96 bits (12 B), AAD: ASCII `BSF1` (4 B), tag: 128 bits (16 B) | Web Crypto `crypto.subtle` / `node:crypto.subtle` | `fileCrypto.js:79–81, 91–93` |
| File Integrity Checksum | **SHA-256** | Output: 64-character lowercase hex string | Web Crypto `crypto.subtle.digest` / `node:crypto.createHash` | `fileCrypto.js:33–36` |
| Server Token Hashing | **SHA-256** | Input: raw 32-byte `AT`; output: 32-byte `BINARY(32)` digest | `node:crypto.createHash('sha256')` | `authorization.js:17` |
| Constant-Time Token Check | Constant-time equality | Compares two 32-byte SHA-256 digests | `node:crypto.timingSafeEqual` | `downloads.js:14` |
| Binary Encoding | **Base64URL** | Unpadded (`=` stripped), URL-safe alphabet `[A-Za-z0-9_-]`, canonical round-trip check | Custom `encode` / `decode` (browser) / `Buffer.toString('base64url')` (Node) | `fileCrypto.js:9–21` |

---

## 3. Key and Token Terminology

| Term | Symbol | Size | Origin | Sent to Server? | Stored in DB? | Role |
| --- | --- | --- | --- | --- | --- | --- |
| **Passcode** | `P` | Variable UTF-8 string | User-chosen | **Never** | **Never** | Second factor; feeds Argon2id |
| **Sharing Secret** | `SS` | 32 bytes (43 Base64URL chars) | Browser CSPRNG | **Never** (kept in URL `#` fragment) | **Never** | Root secret for both `AT` and `fileKey` |
| **Salt** | `salt` | 16 bytes (22 Base64URL chars) | Browser CSPRNG | Yes (`X-Bytesafe-Salt` header) | Yes (`BINARY(16)`) | Unique per-file Argon2id salt |
| **Password Key** | `PK` | 32 bytes | `Argon2id(P, salt)` | **Never** | **Never** | Memory-hard password-derived key material |
| **File Encryption Key** | `K_file` | 32 bytes (AES-256) | `HKDF-SHA256(PK \|\| SS, "", "bytesafe-file-encryption-v1")` | **Never** | **Never** | Non-extractable `CryptoKey` for AES-256-GCM |
| **Access Token** | `AT` | 32 bytes (43 Base64URL chars) | `HKDF-SHA256(SS, "", "bytesafe-download-auth-v1")` | Yes (`Authorization: Bearer <AT>`) | **Never** (zeroed after hashing) | Authorizes upload, reservation, download |
| **Token Hash** | `H(AT)` | 32 bytes | `SHA-256(AT)` on server | Derived on server | Yes (`auth_token_hash BINARY(32)`) | Verifies bearer token without storing `AT` |
| **Nonce / IV** | `iv` | 12 bytes | Browser CSPRNG | Yes (bytes `4..15` of `BSF1`) | Yes (inside `LONGBLOB`) | Unique AES-256-GCM initialization vector |
| **Auth Tag** | `tag` | 16 bytes | AES-256-GCM output | Yes (last 16 bytes of `BSF1`) | Yes (inside `LONGBLOB`) | Integrity + authenticity tag |

---

## 4. Key Derivation Hierarchy

```mermaid
flowchart TD
    Pass["Passcode (UTF-8)\n[User input, never leaves browser]"]
    Salt["Random Salt (16 B)\n[Sent in X-Bytesafe-Salt, stored in DB]"]
    SS["Sharing Secret SS (32 B)\n[CSPRNG, kept in URL #fragment]"]

    Pass --> Argon["Argon2id v19\n(65536 KiB, t=3, p=1, out=32 B)\nvia hash-wasm WASM"]
    Salt --> Argon
    Argon --> PK["Password Key PK (32 B)"]

    SS --> HKDFAuth["HKDF-SHA256\nsalt = empty (0 B)\ninfo = 'bytesafe-download-auth-v1'\nout = 32 B"]
    HKDFAuth --> AT["Access Token AT (32 B / 43 Base64URL chars)\nSent as Authorization: Bearer <AT>"]
    AT -->|"Server-side only"| SHA["SHA-256(AT)\n(raw AT zeroed with token.fill(0))"]
    SHA --> DBHash[("bytesafe_files.auth_token_hash\nBINARY(32)")]

    PK --> Concat["Concatenate: PK || SS (64 B)"]
    SS --> Concat
    Concat --> HKDFEnc["HKDF-SHA256\nsalt = empty (0 B)\ninfo = 'bytesafe-file-encryption-v1'\nout = 32 B"]
    HKDFEnc --> KFile["AES-256-GCM CryptoKey\n(extractable: false)"]
```

**Why combine `PK || SS`?**
- Even if a user picks a weak passcode, an attacker without `SS` still faces 256 bits of cryptographic entropy from `SS`.
- Even if the server or network somehow saw `AT`, HKDF is one-way, so `SS` cannot be recovered from `AT`; and even if a share link (`SS`) leaks, the attacker still must defeat Argon2id (64 MiB memory, 3 iterations) to guess `P`.
- Because `AT` is derived solely from `SS` (not `P`), the server can verify download authorization before the recipient enters a passcode — though the UI collects the passcode before initiating download to minimize wasted slots.

---

## 5. BSF1 Package and Plaintext Payload Format

### Outer Binary Envelope (`BSF1`, stored in `bytesafe_files.encrypted_package`)

```text
+------------------+------------------+-----------------------------+------------------+
|  Magic Header    |   Nonce / IV     |         Ciphertext          |     GCM Tag      |
|  "BSF1" (ASCII)  |   Random bytes   |  Encrypted inner payload    |  128-bit AEAD    |
|     4 bytes      |    12 bytes      |     N bytes (N >= 1)        |    16 bytes      |
|  Offset 0 .. 3   |  Offset 4 .. 15  |   Offset 16 .. (16 + N - 1) | Last 16 bytes    |
+------------------+------------------+-----------------------------+------------------+
                                      |<------- ciphertext_size = N + 16 ------------->|
```

- **Total Overhead:** `4 + 12 + 16 = 32` bytes (`envelopeOverhead` in `backend/src/controllers/files.js:8`).
- **Maximum Size:** `50 * 1024 * 1024 = 52,428,800` bytes (50 MiB) enforced both client-side (`maxBytes` in `fileCrypto.js:6`) and server-side (`express.raw({ limit: '50mb' })` in `routes/files.js:9`).
- **AAD (Additional Authenticated Data):** The 4 ASCII bytes `BSF1` (`[0x42, 0x53, 0x46, 0x31]`). Modifying the magic header invalidates the GCM tag.
- **Note on `ciphertext_size` column:** `controllers/files.js:25` computes `envelope.length - 32`, which equals the encrypted payload byte length `N` (ciphertext without magic, IV, or 16-byte tag).

### Inner Plaintext Payload (before AES-256-GCM encryption)

```text
+-------------------------+------------------------------------+-------------------------+
|  Metadata Byte Length   |     UTF-8 JSON Metadata Object     |   Original File Bytes   |
|  Unsigned 32-bit BE     |  { name, extension, mimeType,      |     Raw binary file     |
|        4 bytes          |    sha256 (64 hex chars) }         |     variable length     |
|      Offset 0 .. 3      |       Offset 4 .. (4 + L - 1)      |    Offset (4 + L) ..    |
+-------------------------+------------------------------------+-------------------------+
```

Example inner metadata JSON:
```json
{
  "name": "Lab notes 2.✓.pdf",
  "extension": "pdf",
  "mimeType": "application/pdf",
  "sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
}
```

> **Note:** On decryption, `openFile()` enforces `length <= 65536` bytes and `length + 4 <= plain.byteLength`. Although `extension` and `mimeType` are stored inside the encrypted JSON, `openFile()` intentionally returns `new Blob([contents], { type: 'application/octet-stream' })` so the sender cannot trigger active browser content rendering (e.g., HTML/SVG execution).

---

## 6. Sender-Side Encryption Walkthrough (`sealFile`)

```mermaid
flowchart LR
    F["File object"] --> S1["1. Size check\nfile.size <= 50 MiB"]
    S1 --> S2["2. Read bytes\nfile.arrayBuffer()"]
    S2 --> S3["3. Compute SHA-256\nchecksum(bytes)"]
    S3 --> S4["4. Build JSON metadata\n{name, extension, mimeType, sha256}"]
    S4 --> S5["5. Pack [uint32BE len][JSON][bytes]\nVerify payload + 32 <= 50 MiB"]
    S5 --> S6["6. Generate CSPRNG values\nsecret (32B), salt (16B), iv (12B)"]
    S6 --> S7["7. Derive AES-256-GCM key\nArgon2id + HKDF-SHA256"]
    S7 --> S8["8. Encrypt with AES-256-GCM\nAAD='BSF1', tagLength=128"]
    S8 --> S9["9. Prepend 'BSF1' || iv\nReturn { envelope, secret, salt }"]
```

Implementation notes in `frontend/src/services/fileCrypto.js`:
- `dot = file.name.lastIndexOf('.')`; `extension` is `dot > 0 ? file.name.slice(dot + 1) : ''` (dotfiles like `.env` yield empty extension).
- Missing `file.type` defaults to `'application/octet-stream'`.
- Size is checked twice: once before reading the file (`file.size > maxBytes`) and once after packaging metadata (`payload.size + 32 > maxBytes`).

---

## 7. Receiver-Side Decryption Walkthrough (`openFile`)

```mermaid
flowchart LR
    Env["Downloaded ArrayBuffer"] --> D1["1. Check length\n32 < len <= 50 MiB"]
    D1 --> D2["2. Verify 'BSF1' prefix"]
    D2 --> D3["3. Extract iv (bytes 4..15)\nand ciphertext+tag (16..end)"]
    D3 --> D4["4. Re-derive AES-256-GCM key\nfrom passcode + SS + salt"]
    D4 --> D5["5. crypto.subtle.decrypt\nAAD='BSF1', tagLength=128"]
    D5 -- Fail --> ErrOp["Throws OperationError\n(wrong passcode/SS or tampering)"]
    D5 -- Pass --> D6["6. Read uint32BE len\nVerify len <= 65536 & bounds"]
    D6 --> D7["7. Parse UTF-8 JSON metadata\nVerify non-empty string name"]
    D7 --> D8["8. Verify SHA-256(contents)\n=== info.sha256"]
    D8 -- Mismatch --> ErrInt["Throws 'File verification failed.'"]
    D8 -- Match --> D9["9. Sanitize filename\nReturn Blob (application/octet-stream)"]
```

**Filename Sanitization (`fileCrypto.js:102`):**
```js
const name = info.name.replace(/[/\\\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, '_');
```
This neutralizes:
- Directory separators (`/` and `\`) to avoid path confusion when saving.
- ASCII control characters (`\x00–\x1f`).
- Unicode bidirectional override/isolate characters (`U+202A–U+202E`, `U+2066–U+2069`) to defend against right-to-left override (RTLO) filename spoofing (e.g., disguising `.exe` as `.pdf`).

---

## 8. URL Fragment and Separate-Channel Passcode Design

A generated share link has the structure:
```text
https://127.0.0.1:4000/download/<uuid-v4>#<43-char-base64url-SS>
```

- **Why the `#` fragment?** Per RFC 3986 / HTTP semantics, browsers **never transmit the URL fragment** in HTTP request lines or `Referer` headers. Therefore `SS` does not appear in Express route logs, proxy access logs, or HTTP requests.
- **Additional fragment hygiene:**
  - `frontend/index.html` declares `<meta name="referrer" content="no-referrer" />`.
  - `frontend/src/pages/Share.jsx` strips the fragment immediately on load via `history.replaceState(history.state, '', location.pathname)`.
  - `backend/src/routes/files.js` rejects any API URL containing `?` to discourage passing secrets in query strings.
- **Why share the passcode separately?** If the link alone unlocked the file, any chat log, email archive, or intercepted link copy would grant full access. Sending the passcode over a second channel preserves split knowledge.

---

## 9. Server-Side Cryptographic Operations

The server performs **zero encryption or decryption**. Its cryptographic operations are strictly limited to:

1. **UUID Generation (`node:crypto.randomUUID`):** Generates v4 UUIDs for `file_id` (`models/files.js:5`) and `reservation_id` (`services/downloads.js:31`).
2. **Bearer Token Hashing (`node:crypto.createHash('sha256')`):** In `middleware/authorization.js:17–18`, decodes the 43-character Base64URL access token, validates canonical encoding, computes its 32-byte SHA-256 digest, and immediately zeroes the raw token buffer (`token.fill(0)`).
3. **Constant-Time Digest Comparison (`node:crypto.timingSafeEqual`):** In `services/downloads.js:14`, compares the stored `auth_token_hash` with the computed `req.tokenHash` without timing side channels.
4. **Transport TLS (`node:https`):** Terminates HTTPS locally using `TLS_KEY_FILE` and `TLS_CERT_FILE` (or relies on an external TLS terminator when `TRUST_PROXY` is set).

---

## 10. Cross-Implementation Interoperability

ByteSafe validates browser/server compatibility directly in `backend/tests/files.js` by importing `frontend/src/services/fileCrypto.js` into Node.js and cross-checking against the independent implementation in `backend/test-support/client.js`:

- Browser `sealFile()` -> Node `test-support/client.js` `open()` (verifies header, nonce, AAD, tag, JSON metadata, UTF-8 filename `Lab notes 2.✓.pdf`, SHA-256, and original binary bytes).
- Node `test-support/client.js` `seal()` -> Browser `openFile()` (verifies wrong-passcode `OperationError`, valid recovery of `marksheet.pdf`, and rejection of downgraded Argon2id parameters via `readSalt()`).
- Both implementations derive identical `accessToken(secret)` outputs.

---

## 11. Security Properties and Limitations

| Property | Status | Notes |
| --- | --- | --- |
| Zero-knowledge ciphertext & metadata storage | **Implemented** | Server cannot decrypt `BSF1` envelopes or read filenames |
| Tamper-evident authenticated encryption | **Implemented** | AES-256-GCM (128-bit tag) + `BSF1` AAD + inner SHA-256 |
| Nonce uniqueness | **Implemented** | Fresh random 96-bit IV per upload with a fresh random key (`K_file`) |
| Algorithm downgrade protection | **Implemented** | `readSalt()` requires exact `cryptoVersion: 1`, `packageVersion: 1`, and exact Argon2id profile |
| Passcode strength enforcement | **Not implemented** | UI uses `required` only; no minimum length, entropy meter, or breach check |
| Forward secrecy after link + passcode compromise | **Not implemented** | Static per-file key; mitigated by download limits, expiry, and deletion |
| Memory zeroization in browser | **Partial** | Raw `token` is zeroed on backend (`token.fill(0)`); JavaScript/WASM browser buffers cannot be guaranteed wiped |
| Client-side metadata length validation on upload | **Minor gap** | `sealFile()` does not pre-check `metadata.byteLength <= 65536`, though `openFile()` rejects metadata > 64 KiB on decryption |
| Key/passcode verification before download consumption | **Not possible without server knowledge** | Because decryption is client-side, a wrong passcode still consumes one slot on initial download (subsequent retries in the same tab are free) |
| Server-side trust for JavaScript delivery | **Inherent web limitation** | A malicious server/CDN serving altered JS could capture passcodes or `SS` in the browser |

# ByteSafe — Testing and Security Verification

**Document Purpose:** Complete inventory and analysis of ByteSafe's current automated test suite (`backend/tests/files.js`), test-support utilities, Postman collection, and historical verification records (`docs/PHASE_1` through `docs/PHASE_4A`).

> **Verification Integrity Notice:** Tests that exist in source code are **never** marked "Passed" solely by inspection. This document strictly separates:
> 1. **Current Automated Suite** — exists in `backend/tests/files.js`, *not executed in this documentation-only session* (no cached `mysql-memory-server` binary present on disk).
> 2. **Live Connection Checks Observed During Earlier Workspace Setup** — verified directly during this conversation.
> 3. **Historical Recorded Evidence (`docs/PHASE_1`–`PHASE_4A`)** — applies to the superseded JSON-registry/EJS architecture, **not** the current MySQL + React + BSF1 implementation.

---

## Table of Contents

1. [Testing Strategy Overview](#1-testing-strategy-overview)
2. [Test Environment and Prerequisites](#2-test-environment-and-prerequisites)
3. [Test-Support Modules](#3-test-support-modules)
4. [Current Automated Test Suite (`backend/tests/files.js`)](#4-current-automated-test-suite-backendtestsfilesjs)
5. [Manual Postman Collection Tests](#5-manual-postman-collection-tests)
6. [Checks Observed in This Session](#6-checks-observed-in-this-session)
7. [Historical Verification Records (`docs/PHASE_1–4A`)](#7-historical-verification-records-docsphase_14a)
8. [Test Coverage Gaps and Recommended Tests](#8-test-coverage-gaps-and-recommended-tests)

---

## 1. Testing Strategy Overview

The current test suite uses Node.js's built-in test runner (`node --test tests/files.js`) together with `mysql-memory-server` (`1.18.0`) to spin up a real, isolated **MySQL 8.4.x** instance on loopback for every test run. This tests:

- Real InnoDB transactions, `SELECT ... FOR UPDATE` row locking, foreign key `ON DELETE CASCADE`, `CHECK` constraints, and `UTC_TIMESTAMP(3)` deadlines.
- Real HTTP routing, Helmet CSP headers, Express 5 error handling, `express-rate-limit` middleware, and static SPA serving from `frontend/dist`.
- **Two-way cryptographic interoperability** between `frontend/src/services/fileCrypto.js` (browser Web Crypto + `hash-wasm`) and an independent Node.js reference client (`backend/test-support/client.js`).
- Negative security scenarios: wrong tokens, wrong passcodes, wrong sharing secrets, tampered ciphertext/tags, downgraded Argon2id parameters, plain HTTP, query strings, invalid metadata headers, reservation replay, and concurrent race conditions.

---

## 2. Test Environment and Prerequisites

- **Runtime:** Node.js `>= 22.18.0` (workspace currently has `v24.13.0`).
- **Frontend Build Required:** Test 1 (`send and receive pages serve only the selected frontend files over HTTPS`) reads `frontend/dist/index.html` and checks the hashed `.js`/`.css` assets referenced inside it. Run `npm.cmd --prefix frontend run build` before `npm.cmd test`.
- **Database Isolation:** `before()` starts `createDB({ version: '8.4.x', xEnabled: 'OFF' })` on an ephemeral port. It completely ignores `backend/.env` and `backend/.env.local`. First run downloads the MySQL 8.4 binary if not cached in `%LOCALAPPDATA%\mysql-memory-server`.
- **HTTPS Simulation:** Tests instantiate `createApp(pool, 'loopback')` on an ephemeral HTTP port and pass `X-Forwarded-Proto: https` to satisfy the `req.secure` gate (except the explicit plain-HTTP rejection assertion, which omits the header).
- **Cleanup:** `after()` closes the HTTP server, ends the MySQL pool, and stops the temporary database.

---

## 3. Test-Support Modules

| File | Purpose | Key Exports / Behavior |
| --- | --- | --- |
| `backend/test-support/client.js` | Independent Node.js reference implementation of BSF1 v1 crypto | `accessToken(secret)`, `seal(bytes, password)`, `open(envelope, password, secret, metadata)`, `profile`. Uses `node:crypto` (`hkdfSync`, `subtle`, `createHash`, `randomBytes`) + `hash-wasm` (`argon2id`). Encrypts sample filename `marksheet.pdf` (`application/pdf`). |
| `backend/test-support/postman.js` | Launches Express with a disposable MySQL 8.4 instance for manual browser/Postman testing | Starts `mysql-memory-server`, injects `MYSQL_PUBLIC_URL` and `PORT=4000`, deletes `MYSQL_CA_FILE` and `TRUST_PROXY`, then `require('../src/server')`. |
| `backend/postman/sample.bsf` | Pre-encrypted 219-byte BSF1 fixture | Starts with ASCII `BSF1` (`42534631`). Paired with public demo token and salt in `ByteSafe.postman_collection.json`. |
| `backend/postman/ByteSafe.postman_collection.json` | 8-request ordered API regression collection | Uses Postman `pm.test()` scripts and collection variables (`fileId`, `reservationId`) to verify upload, metadata, wrong-token rejection, reservation, exact byte-for-byte download, replay rejection, and auto-deletion. |

---

## 4. Current Automated Test Suite (`backend/tests/files.js`)

All 11 test cases defined in `backend/tests/files.js`:

| Test ID | Scenario (Exact Test Name) | Key Assertions / Expected Result | Actual Result | Status | Evidence |
| --- | --- | --- | --- | --- | --- |
| `T-01` | `send and receive pages serve only the selected frontend files over HTTPS` | `/`, `/download`, `/download/:uuid` return `200`, CSP contains `'wasm-unsafe-eval'`, `Referrer-Policy: no-referrer`; hashed JS/CSS & `bytesafe.svg` return `200`; `/.env`, `/src/main.jsx`, `/assets/../.env`, `/uploads/shares.json`, `/views/index.ejs`, `/app.js` return `404`. | Not executed in this session | **Pending Execution** | `backend/tests/files.js:81–103` |
| `T-02` | `a normal browser file interoperates with the v1 test client in both directions` | Imports `frontend/src/services/fileCrypto.js`. Checks `accessToken` parity, UTF-8 filename `Lab notes 2.✓.pdf` round-trip, filename absent from ciphertext, Node `seal` -> browser `openFile` recovery of `marksheet.pdf`, wrong passcode throws `OperationError`, downgraded Argon2id `iterations: 1` rejected by `readSalt()`, and auto-deletion after 1-download limit. | Not executed in this session | **Pending Execution** | `backend/tests/files.js:105–136` |
| `T-03` | `encrypted round trip keeps the name, contents, keys and raw token off the server` | Verifies exact 6 metadata keys, `auth_token_hash === SHA-256(token)`, `ciphertext_size === envelope.length - 32`, plaintext/name/mime/passcode/secret/raw token absent from DB package & metadata, `available` flips to `false` during reservation, download returns `no-store` & no `Content-Disposition`, exact byte round-trip, and deletion. | Not executed in this session | **Pending Execution** | `backend/tests/files.js:138–170` |
| `T-04` | `the client rejects wrong secrets, passcodes, changed ciphertext and altered tags` | Two `seal()` calls produce different IVs and tokens. Wrong passcode throws `OperationError`, wrong `SS` throws `OperationError`, bit-flips in ciphertext (`offset 16`) and GCM tag (`last byte`) both throw `OperationError`. | Not executed in this session | **Pending Execution** | `backend/tests/files.js:172–184` |
| `T-05` | `unencrypted forms, query strings, invalid metadata and plain HTTP are rejected` | Plain HTTP -> `400`, query string `?token=unexpected` -> `400`, wrong `Content-Type` -> `415`, non-BSF1 body -> `400`, `X-Download-Limit: 11` -> `400`, `X-Expires-In: 0` -> `400`, `X-Bytesafe-Salt: bad` -> `400`. | Not executed in this session | **Pending Execution** | `backend/tests/files.js:186–199` |
| `T-06` | `a bad token or mismatched reservation never releases ciphertext or consumes a slot` | Wrong token on reserve -> `404 {"error":"File unavailable."}`; wrong token on download -> `404`; random reservation UUID -> `404`; original valid token + reservation still succeeds (`200`) and triggers deletion. | Not executed in this session | **Pending Execution** | `backend/tests/files.js:201–212` |
| `T-07` | `competing reservations and replays cannot exceed the final slot` | 12 concurrent `POST /reservations` for a 1-download file yield **exactly 1** `201` and **11** `404`s. Two concurrent `POST /download` with the same `reservationId` yield `[200, 404]`. File is then deleted. | Not executed in this session | **Pending Execution** | `backend/tests/files.js:214–225` |
| `T-08` | `unstarted reservations expire and release their slots even before cleanup` | Setting `bytesafe_reservations.expires_at = UTC_TIMESTAMP()` causes download with old reservation to return `404`, allows a fresh reservation *before* `sweep()`, then `sweep()` + download succeeds (`200`) and deletes file. | Not executed in this session | **Pending Execution** | `backend/tests/files.js:227–236` |
| `T-09` | `a disconnect before streaming preserves the slot and expiry blocks a late start` | `startDownload(..., () => true)` returns `null` and leaves `consumed_downloads === 0`. Advancing `bytesafe_files.expires_at` to `UTC_TIMESTAMP()` blocks download (`404`), and `sweep()` deletes the expired file. | Not executed in this session | **Pending Execution** | `backend/tests/files.js:238–249` |
| `T-10` | `exhaustion waits for all streams and interruption after start consumes the slot` | With `limit=2`, both slots start (`status='exhausted'`, `consumed_downloads=2`). Failing the second transfer (`finishDownload(..., false)`) and running `sweep()` preserves the file while the first transfer is still `streaming`, blocking new reservations (`404`). Completing the first transfer (`finishDownload(..., true)`) triggers deletion. | Not executed in this session | **Pending Execution** | `backend/tests/files.js:251–264` |
| `T-11` | `cleanup recovers from abandoned streams, expired files and pending deletions` | Creates an expired file, a file with an expired `streaming` lease, and a file stuck in `delete_pending`. Expired metadata returns `404`. Running `sweep()` twice deletes all three files and cascading reservations. | Not executed in this session | **Pending Execution** | `backend/tests/files.js:266–279` |

### How to Execute
```powershell
npm.cmd --prefix frontend run build
Set-Location backend
npm.cmd test
```

---

## 5. Manual Postman Collection Tests

File: `backend/postman/ByteSafe.postman_collection.json` (8 sequential requests).

| Test ID | Postman Request | Expected Result | Actual Result | Status |
| --- | --- | --- | --- | --- |
| `PM-01` | Health check | `200`, `{"status":"ok"}` | Not executed | **Pending Execution** |
| `PM-02` | Upload encrypted sample (`sample.bsf`) | `201`, 36-char UUID `fileId` | Not executed | **Pending Execution** |
| `PM-03` | Read public metadata | `200`, `available: true`, salt `TmuXEub7RVsmNJ3D83qNVw`, 6 exact keys | Not executed | **Pending Execution** |
| `PM-04` | Reject wrong token | `404`, `{"error":"File unavailable."}` | Not executed | **Pending Execution** |
| `PM-05` | Reserve one download | `201`, 36-char UUID `reservationId` | Not executed | **Pending Execution** |
| `PM-06` | Download and compare encrypted bytes | `200`, `application/octet-stream`, `no-store`, exact Base64 match to `sample.bsf` | Not executed | **Pending Execution** |
| `PM-07` | Reject repeated download | `404`, `{"error":"File unavailable."}` | Not executed | **Pending Execution** |
| `PM-08` | Confirm share is unavailable | `404`, `{"error":"File unavailable."}` | Not executed | **Pending Execution** |

> **Note:** Postman verifies encrypted byte fidelity only; passcode decryption is verified in `T-02` and `T-04` of `backend/tests/files.js`.

---

## 6. Checks Observed in This Session

The following environment/integration checks were directly executed during this workspace session:

| Check ID | Scenario | Expected Result | Actual Result | Status | Evidence |
| --- | --- | --- | --- | --- | --- |
| `ENV-01` | `npm.cmd --prefix frontend ci` | Install locked React/Vite deps cleanly | `added 25 packages, 0 vulnerabilities` | **Passed** | Session command output |
| `ENV-02` | `npm.cmd --prefix backend ci` | Install locked Express/mysql2 deps cleanly | `added 96 packages, 0 vulnerabilities` | **Passed** | Session command output |
| `ENV-03` | `npm.cmd --prefix frontend run build` | Produce `frontend/dist` bundle | Built cleanly in 397 ms (`index-B-elYssy.js`, `index-DDc1BSB1.css`) | **Passed** | Session command output |
| `ENV-04` | Generate `backend/localhost-key.pem` & `localhost-cert.pem` | Create 90-day SAN cert for `localhost,127.0.0.1` | Succeeded via Git OpenSSL | **Passed** | Session command output |
| `ENV-05` | Connect to Railway MySQL using `backend/.env` + `backend/mysql-ca.pem` | Verified TLS connection to Railway MySQL | `Railway OK: { v: '9.7.4', db: 'railway' }` | **Passed** | Session command output |
| `ENV-06` | Connect to local MySQL80 using `backend/.env.local` (no SSL) | Local connection without CA file | `PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED` (`caching_sha2_password`) | **Failed (Expected)** | Requires local `mysql-local-ca.pem` |
| `ENV-07` | Connect to local MySQL80 using Railway `backend/mysql-ca.pem` | TLS handshake check | `HANDSHAKE_SSL_ERROR: self-signed certificate in certificate chain` | **Failed (Expected)** | Wrong CA cert (Railway CA ≠ local MySQL80 CA) |
| `ENV-08` | Inspect `backend/postman/sample.bsf` | Verify 219-byte BSF1 header | `{ bytes: 219, magic: 'BSF1' }` | **Passed** | Session command output |

---

## 7. Historical Verification Records (`docs/PHASE_1–4A`)

The repository retains five phase reports under `docs/`:

| Document | Recorded Historical Test Totals | Applicability to Current Code |
| --- | --- | --- |
| `docs/PHASE_1_LIFECYCLE_FOUNDATION.md` | Lifecycle policy & JSON registry foundation (no counts recorded) | **Legacy only** — tested removed `utils/shareLifecycle.js` & `utils/shareStore.js` |
| `docs/PHASE_2_EXPIRY_ENFORCEMENT.md` | 35/35 Phase 1 baseline; 15/15 expiry flow; 50/50 total | **Legacy only** — tested removed EJS/JSON-registry routes |
| `docs/PHASE_3_SENDER_CONTROLLED_EXPIRY.md` | 50/50 baseline; 10/10 upload-expiry; 60/60 total; headless Chrome 7 viewports | **Legacy only** — tested removed Multer `POST /upload` flow |
| `docs/PHASE_4_SECURITY_VERIFICATION.md` | 66/66 isolated `npm test`; identified F1 (dev path disclosure) and F2 (stale attachment headers) | **Legacy only** — current backend uses generic JSON errors & never sends `Content-Disposition` |
| `docs/PHASE_4A_SECURITY_REMEDIATION.md` | 70/70 isolated `npm test`; remediated F1 & F2 | **Legacy only** — historical record; note its `git diff`/error-handler lessons are reflected in the current `app.js` generic error handler |

---

## 8. Test Coverage Gaps and Recommended Tests

The following scenarios are **not** explicitly tested in `backend/tests/files.js`:

1. **50 MiB Boundary & `413` Rejection:** No automated test currently uploads a `50 MiB + 1 byte` payload to assert HTTP `413 {"error":"Upload exceeds 50 MiB."}` or tests a valid multi-megabyte near-limit file.
2. **Rate-Limit Enforcement (`429`):** No automated test sends >10 uploads/min or >60 attempts/min to verify HTTP `429` responses.
3. **Browser E2E UI Tests (Playwright / Cypress):** Active React screens (`Home.jsx`, `UploadForm.jsx`, `Share.jsx`) have no automated end-to-end browser tests covering fragment stripping (`history.replaceState`), wrong-passcode retry without re-download, clipboard copy fallback, and responsive layouts.
4. **Magic-Header (`BSF1`) Tampering Test:** `T-04` flips bytes at offset `16` (ciphertext) and the last byte (GCM tag), but does not explicitly flip bytes `0..3` (AAD `BSF1`).
5. **Metadata Bounds & Filename Sanitization Tests:** No unit test verifies `openFile()` rejects metadata JSON `> 65536` bytes, rejects mismatched inner `sha256`, or neutralizes path separators and Unicode BiDi override characters (`\u202e`).
6. **Multi-Instance Concurrency:** Tests run against one Express process; running two Express instances against the same MySQL pool would additionally validate cross-process `FOR UPDATE` locking.
7. **Deployment TLS & Reverse Proxy Verification:** No test validates `TRUST_PROXY` with real CIDRs or verifies real HTTPS termination with `localhost-cert.pem` / `localhost-key.pem`.

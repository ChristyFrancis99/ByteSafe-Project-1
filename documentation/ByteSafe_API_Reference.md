# ByteSafe — API Reference

**Document Purpose:** Complete HTTP API reference extracted directly from `backend/src/app.js`, `backend/src/routes/files.js`, `backend/src/routes/transfer.js`, `backend/src/middleware/authorization.js`, `backend/src/controllers/files.js`, `backend/src/models/files.js`, and `backend/src/services/downloads.js`.

**Base URL (local default):** `https://127.0.0.1:4000`

> All examples use synthetic placeholder values only — never real credentials or active tokens.

---

## Table of Contents

1. [Global Request & Response Policies](#1-global-request--response-policies)
2. [Authentication and Error Conventions](#2-authentication-and-error-conventions)
3. [Rate Limiting](#3-rate-limiting)
4. [Endpoint Summary Table](#4-endpoint-summary-table)
5. [Endpoint Details](#5-endpoint-details)
   - [5.1 Health Check — `GET /health`](#51-health-check--get-health)
   - [5.2 Upload Encrypted File — `POST /api/files`](#52-upload-encrypted-file--post-apifiles)
   - [5.3 Read Public Metadata — `GET /api/files/:fileId`](#53-read-public-metadata--get-apifilesfileid)
   - [5.4 Reserve Download Slot — `POST /api/files/:fileId/reservations`](#54-reserve-download-slot--post-apifilesfileidreservations)
   - [5.5 Download Encrypted Package — `POST /api/files/:fileId/download`](#55-download-encrypted-package--post-apifilesfileiddownload)
6. [SPA & Static Routes (`routes/transfer.js`)](#6-spa--static-routes-routestransferjs)
7. [Postman Collection Mapping](#7-postman-collection-mapping)

---

## 1. Global Request & Response Policies

Applied to **every** route in `backend/src/app.js`:

- **HTTPS Enforcement:** Requests where `req.secure` is `false` are rejected with `400 {"error":"HTTPS required."}`. When `TRUST_PROXY` is set, Express respects `X-Forwarded-Proto` from trusted proxies only.
- **Caching Disabled:** Every response includes `Cache-Control: no-store`. ETags are disabled (`app.disable('etag')`).
- **Helmet Security Headers & CSP:**
  - `Content-Security-Policy` includes:
    - `base-uri 'none'`
    - `connect-src 'self'`
    - `form-action 'none'`
    - `frame-ancestors 'none'`
    - `script-src 'self' 'wasm-unsafe-eval'` *(required for Argon2id WASM execution in `hash-wasm`)*
    - `style-src 'self'`
    - Plus Helmet 9 default directives (`default-src 'self'`, `object-src 'none'`, etc.).
  - `Referrer-Policy` (Helmet default; also reinforced by `<meta name="referrer" content="no-referrer">` in `frontend/index.html`).
  - `X-Content-Type-Options: nosniff`, `Strict-Transport-Security`, etc. (Helmet 9 defaults).

Applied to **every** `/api/files*` route in `backend/src/routes/files.js`:

- **No Query Strings:** If `req.url.includes('?')` -> `400 {"error":"Unexpected request metadata."}`.
- **No `Content-Disposition` Request Header:** If present -> `400 {"error":"Unexpected request metadata."}`.
- **Strict Body Hygiene:**
  - On `POST /api/files`: `Content-Type` (case-insensitive) must equal exactly `application/octet-stream`, otherwise `415 {"error":"Use application/octet-stream."}`.
  - On all other `/api/files/*` routes: If `Transfer-Encoding` header is present OR `Number(Content-Length) > 0` -> `400 {"error":"Unexpected request body."}`.
- **UUIDv4 Path Validation:** `:fileId` must match `/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/` (lowercase hex only). Invalid IDs return `404 {"error":"File unavailable."}`.

---

## 2. Authentication and Error Conventions

- **Scheme:** Bearer Token (`Authorization: Bearer <AT>`), required on all `POST` endpoints under `/api/files`.
- **Format:** Exactly `43` characters from `[A-Za-z0-9_-]` (canonical unpadded Base64URL encoding of a 32-byte token). Verified via round-trip `Buffer.from(tokenStr, 'base64url').toString('base64url') === tokenStr`.
- **Indistinguishable 404 Responses:** Missing/malformed tokens, non-existent file IDs, wrong tokens, expired files, exhausted files, invalid/expired/reused reservations, and invalid `:fileId` formats **all** return the identical response:
  ```json
  HTTP 404
  { "error": "File unavailable." }
  ```
  This prevents attackers from enumerating valid file IDs or probing file states.
- **Global Error Handler (`app.js:38–46`):**
  - Already-sent headers or destroyed responses: calls `res.destroy()`.
  - `error.status === 413`: `413 {"error":"Upload exceeds 50 MiB."}`.
  - Any other `4xx` parser error: `<status> {"error":"Invalid request."}`.
  - Unexpected `5xx` error: `500 {"error":"Request failed."}` (no stack trace, SQL message, or internal path).

---

## 3. Rate Limiting

Implemented via `express-rate-limit` `8.7.6` in `backend/src/routes/files.js` (per IP, per Node.js process, default in-memory store):

| Limiter | Window | Max Requests | Applied Endpoints | Exceeded Status |
| --- | --- | --- | --- | --- |
| `uploads` | `60,000 ms` (1 min) | `10` | `POST /api/files` | `429` |
| `attempts` | `60,000 ms` (1 min) | `60` | Combined across `GET /api/files/:fileId`, `POST /api/files/:fileId/reservations`, `POST /api/files/:fileId/download` | `429` |

---

## 4. Endpoint Summary Table

| Method | Path | Auth | Rate Limiter | Success Status | Handler |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/health` | None | None | `200` | Inline in `src/app.js` |
| `POST` | `/api/files` | Bearer `AT` | `uploads` (10/min) | `201` | `controllers/files.js` -> `upload` |
| `GET` | `/api/files/:fileId` | None | `attempts` (60/min) | `200` | `controllers/files.js` -> `metadata` |
| `POST` | `/api/files/:fileId/reservations` | Bearer `AT` | `attempts` (60/min) | `201` | `controllers/files.js` -> `reserve` |
| `POST` | `/api/files/:fileId/download` | Bearer `AT` + `X-Reservation-Id` | `attempts` (60/min) | `200` | `controllers/files.js` -> `download` |

---

## 5. Endpoint Details

### 5.1 Health Check — `GET /health`

- **Purpose:** Verifies HTTPS server responsiveness and MySQL connectivity (`SELECT 1`).
- **Headers:** None required.
- **Request Body:** None.
- **Auth:** None (still requires HTTPS).
- **Success Response (`200 OK`):**
  ```json
  { "status": "ok" }
  ```
- **Error Responses:**
  - `400`: `{"error":"HTTPS required."}` (plain HTTP request).
  - `500`: `{"error":"Request failed."}` (database unreachable or query fails).
- **Implementation:** `backend/src/app.js:29–32`.

---

### 5.2 Upload Encrypted File — `POST /api/files`

- **Purpose:** Stores a client-encrypted `BSF1` envelope along with its Argon2id salt, SHA-256 token hash, download limit, and expiry deadline.
- **Required Headers:**
  - `Authorization: Bearer <43-char-base64url-AT>`
  - `Content-Type: application/octet-stream` (exact match, case-insensitive; no extra charset/boundary)
  - `X-Bytesafe-Salt: <22-char-base64url-16-byte-salt>`
  - `X-Download-Limit: <"1" .. "10">`
- **Optional Header:**
  - `X-Expires-In: "1h" | "24h" | "7d"` (defaults to `"24h"` when omitted; empty string is rejected with `400`)
- **Request Body:** Raw binary `BSF1` envelope (`inflate: false`, maximum `50mb` / `52,428,800` bytes).
- **Validation Rules:**
  1. No query string, no `Content-Disposition` header.
  2. `Content-Type` must be `application/octet-stream`.
  3. Valid canonical 32-byte Base64URL Bearer token.
  4. `salt.length === 16` and `salt.toString('base64url') === saltText`.
  5. `limit` matches `/^(?:[1-9]|10)$/`.
  6. `X-Expires-In` (default `'24h'`) exists in `Map([['1h', 1], ['24h', 24], ['7d', 168]])`.
  7. `Buffer.isBuffer(envelope)`, `envelope.length > 32`, and bytes `0..3` equal ASCII `'BSF1'`.
- **Example Request (placeholder values):**
  ```http
  POST /api/files HTTP/1.1
  Host: 127.0.0.1:4000
  Authorization: Bearer <43-CHAR-BASE64URL-ACCESS-TOKEN>
  Content-Type: application/octet-stream
  X-Bytesafe-Salt: <22-CHAR-BASE64URL-SALT>
  X-Download-Limit: 3
  X-Expires-In: 24h

  <binary BSF1 envelope>
  ```
- **Success Response (`201 Created`):**
  ```json
  { "fileId": "550e8400-e29b-41d4-a716-446655440000" }
  ```
- **Error Responses:**
  - `400`: `{"error":"HTTPS required."}` / `{"error":"Unexpected request metadata."}` / `{"error":"Invalid salt, download limit or expiry."}` / `{"error":"Expected a BSF1 encrypted package."}`
  - `404`: `{"error":"File unavailable."}` (missing or malformed Bearer token).
  - `413`: `{"error":"Upload exceeds 50 MiB."}`
  - `415`: `{"error":"Use application/octet-stream."}`
  - `429`: Rate limit exceeded (>10 uploads/min per IP).
  - `500`: `{"error":"Request failed."}`
- **Implementation:** `routes/files.js:32` -> `middleware/authorization.js:readToken` -> `controllers/files.js:upload` -> `models/files.js:saveFile`.

---

### 5.3 Read Public Metadata — `GET /api/files/:fileId`

- **Purpose:** Checks whether an active, non-expired file exists and returns the public cryptographic parameters needed for browser decryption. Does **not** require a Bearer token and does **not** consume a download slot or disclose download counts.
- **Headers:** None required.
- **Request Body:** None allowed.
- **Validation Rules:**
  - `:fileId` must be a valid lowercase UUIDv4.
  - Row must have `status = 'active'` and `expires_at > UTC_TIMESTAMP(3)`.
- **Success Response (`200 OK`):**
  ```json
  {
    "available": true,
    "cryptoVersion": 1,
    "packageVersion": 1,
    "salt": "<22-CHAR-BASE64URL-SALT>",
    "argon2id": {
      "version": 19,
      "memoryKiB": 65536,
      "iterations": 3,
      "parallelism": 1,
      "outputBytes": 32
    },
    "expiresAt": "2026-12-25T12:00:00.000Z"
  }
  ```
  - `available` is `true` when `max_downloads - consumed_downloads` exceeds the count of currently active (`status = 'reserved'` and unexpired) reservations; otherwise `false` (all remaining slots are temporarily held).
- **Error Responses:**
  - `400`: Plain HTTP, query string, `Content-Disposition`, or unexpected body.
  - `404`: `{"error":"File unavailable."}` (invalid UUID, missing, expired, exhausted, or pending deletion).
  - `429`: Rate limit exceeded (>60 combined attempts/min per IP).
- **Implementation:** `routes/files.js:33` -> `controllers/files.js:metadata` -> `models/files.js:getMetadata`.

---

### 5.4 Reserve Download Slot — `POST /api/files/:fileId/reservations`

- **Purpose:** Atomically holds one download slot for up to **60 seconds** (or until file expiry, whichever comes first) inside a MySQL `FOR UPDATE` transaction.
- **Required Headers:**
  - `Authorization: Bearer <43-char-base64url-AT>`
- **Request Body:** Empty (no body / `Content-Length: 0`).
- **Validation Rules:**
  1. Valid UUIDv4 `:fileId`.
  2. Valid Bearer token format.
  3. Inside transaction: row lock `SELECT ... FOR UPDATE` where `status = 'active' AND expires_at > UTC_TIMESTAMP(3)`.
  4. Constant-time SHA-256 hash comparison (`timingSafeEqual`).
  5. `consumed_downloads + active_reserved_count < max_downloads`.
- **Success Response (`201 Created`):**
  ```json
  { "reservationId": "6ba7b810-9dad-41d1-80b4-00c04fd430c8" }
  ```
- **Error Responses:**
  - `400`: Plain HTTP, query string, `Content-Disposition`, or unexpected body.
  - `404`: `{"error":"File unavailable."}` (bad ID, bad/wrong token, expired, exhausted, or all slots held).
  - `429`: Rate limit exceeded.
- **Implementation:** `routes/files.js:34` -> `middleware/authorization.js:readToken` -> `controllers/files.js:reserve` -> `services/downloads.js:reserveDownload`.

---

### 5.5 Download Encrypted Package — `POST /api/files/:fileId/download`

- **Purpose:** Consumes a valid single-use reservation atomically and returns the exact `BSF1` encrypted binary envelope.
- **Required Headers:**
  - `Authorization: Bearer <43-char-base64url-AT>`
  - `X-Reservation-Id: <lowercase-uuid-v4-reservationId>`
- **Request Body:** Empty.
- **Validation Rules:**
  1. Valid UUIDv4 `:fileId` and valid UUIDv4 `X-Reservation-Id`.
  2. Valid Bearer token matching stored `auth_token_hash` via `timingSafeEqual`.
  3. Reservation belongs to `:fileId`, has `status = 'reserved'`, and `r.expires_at > UTC_TIMESTAMP(3)`.
  4. File has `status = 'active'`, `f.expires_at > UTC_TIMESTAMP(3)`, and `consumed_downloads < max_downloads`.
  5. Client has not already disconnected (`!res.destroyed`).
- **Side Effects:**
  - Reservation transitions to `streaming` with a 10-minute crash-recovery lease (`started_at = UTC_TIMESTAMP(3)`, `expires_at = UTC_TIMESTAMP(3) + INTERVAL 10 MINUTE`).
  - `bytesafe_files.consumed_downloads` increments by `1`.
  - If `consumed_downloads === max_downloads`, file `status` becomes `'exhausted'`.
  - Transfer is aborted after 9 minutes (`AbortSignal.timeout(9 * 60_000)`).
  - In `finally`, `finishDownload()` marks the reservation `completed` (or `cancelled` on error/abort) and invokes `deleteFinishedFiles()`.
- **Success Response (`200 OK`):**
  - `Content-Type: application/octet-stream`
  - `Content-Length: <envelope-byte-length>`
  - `Cache-Control: no-store`
  - No `Content-Disposition` header is sent (filename is encrypted inside the payload).
  - Body: Exact raw `BSF1` binary envelope uploaded by the sender.
- **Error Responses:**
  - `400`: Plain HTTP, query string, `Content-Disposition`, or unexpected body.
  - `404`: `{"error":"File unavailable."}` (bad ID, bad/wrong token, expired/reused/mismatched reservation, expired/exhausted file).
  - `429`: Rate limit exceeded.
- **Implementation:** `routes/files.js:35` -> `middleware/authorization.js:readToken` -> `controllers/files.js:download` -> `services/downloads.js:{startDownload,finishDownload}`.

---

## 6. SPA & Static Routes (`routes/transfer.js`)

| Method | Path | Behavior |
| --- | --- | --- |
| `GET` | `/assets/*` | Serves static build assets from `frontend/dist/assets` (`index: false, redirect: false`) |
| `GET` | `/` | Serves `frontend/dist/index.html` (Home + Upload/Download tabs) |
| `GET` | `/download` | Serves `frontend/dist/index.html` (Manual share link entry) |
| `GET` | `/download/:fileId` | Serves `frontend/dist/index.html` (Direct share link landing page) |
| `ALL` | `*` (anything else) | `404 {"error":"Route unavailable."}` |

Note: `/api`, `/.env`, `/src/*`, `/css/*`, `/admin`, `/login`, `/signup`, `/dashboard`, and `/settings` all return `404` on the backend.

---

## 7. Postman Collection Mapping

File: `backend/postman/ByteSafe.postman_collection.json` (uses public disposable fixture `sample.bsf`, 219 bytes, magic `BSF1`, and a demo-only token belonging solely to that fixture):

| # | Request Name | Method & Path | Expected Status | Assertion Summary |
| --- | --- | --- | --- | --- |
| 1 | Health check | `GET /health` | `200` | `status === 'ok'` |
| 2 | Upload encrypted sample | `POST /api/files` | `201` | Returns 36-char `fileId`; saves variable |
| 3 | Read public metadata | `GET /api/files/{{fileId}}` | `200` | `available: true`, matching salt, exact 6 keys |
| 4 | Reject wrong token | `POST /api/files/{{fileId}}/reservations` | `404` | `{"error":"File unavailable."}` |
| 5 | Reserve one download | `POST /api/files/{{fileId}}/reservations` | `201` | Returns 36-char `reservationId`; saves variable |
| 6 | Download and compare encrypted bytes | `POST /api/files/{{fileId}}/download` | `200` | `application/octet-stream`, `no-store`, exact Base64 byte match |
| 7 | Reject repeated download | `POST /api/files/{{fileId}}/download` | `404` | `{"error":"File unavailable."}` |
| 8 | Confirm share is unavailable | `GET /api/files/{{fileId}}` | `404` | `{"error":"File unavailable."}` (auto-deleted) |

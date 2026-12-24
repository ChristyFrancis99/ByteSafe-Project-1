# ByteSafe — Complete Technical Documentation

**Project:** ByteSafe — Client-Side Encrypted, Link-and-Passcode File Sharing System  
**Repository Commit Analyzed:** `90b9d38` (`Connect the React transfer screens to the encrypted ByteSafe backend`)  
**Documentation Scope:** Complete architectural, cryptographic, database, API, security, testing, and deployment specification verified directly against repository source code.  
**Submission Context:** Software Development / Cybersecurity Internship Technical Documentation  

---

## Table of Contents

- [Chapter 1: Project Introduction](#chapter-1-project-introduction)
- [Chapter 2: Problem Statement and Proposed Solution](#chapter-2-problem-statement-and-proposed-solution)
- [Chapter 3: Functional and Non-Functional Requirements](#chapter-3-functional-and-non-functional-requirements)
- [Chapter 4: Technology Stack](#chapter-4-technology-stack)
- [Chapter 5: System Architecture](#chapter-5-system-architecture)
- [Chapter 6: Complete End-to-End Application Workflow](#chapter-6-complete-end-to-end-application-workflow)
- [Chapter 7: Cryptographic Architecture and Implementation](#chapter-7-cryptographic-architecture-and-implementation)
- [Chapter 8: Database Design and Implementation](#chapter-8-database-design-and-implementation)
- [Chapter 9: Backend Architecture and Implementation](#chapter-9-backend-architecture-and-implementation)
- [Chapter 10: Frontend Architecture and Implementation](#chapter-10-frontend-architecture-and-implementation)
- [Chapter 11: API Documentation](#chapter-11-api-documentation)
- [Chapter 12: File Lifecycle and Download Management](#chapter-12-file-lifecycle-and-download-management)
- [Chapter 13: Security Architecture and Threat Analysis](#chapter-13-security-architecture-and-threat-analysis)
- [Chapter 14: Testing and Security Verification](#chapter-14-testing-and-security-verification)
- [Chapter 15: Installation and Execution Guide](#chapter-15-installation-and-execution-guide)
- [Chapter 16: Project Structure](#chapter-16-project-structure)
- [Chapter 17: Limitations and Future Enhancements](#chapter-17-limitations-and-future-enhancements)
- [Chapter 18: Conclusion](#chapter-18-conclusion)
- [Supporting Documentation Index](#supporting-documentation-index)

---

## Chapter 1: Project Introduction

### 1.1 Project Overview
**ByteSafe** is a zero-account, client-side encrypted web application for sharing a single file securely using a generated share link and a separate passcode. Unlike conventional upload-and-share tools that accept plaintext files and enforce access only at the application layer, ByteSafe encrypts the file contents, original filename, file extension, and MIME type entirely inside the sender's browser before any bytes cross the network. The backend stores only opaque encrypted packages (`BSF1` envelopes) in MySQL and strictly enforces download limits, expiry deadlines, single-use reservations, and automated deletion.

### 1.2 Project Background
ByteSafe evolved through two major architectural phases visible in the repository history:
- **Earlier Phase (Commits `85d563e`–`9b53681`, documented in `docs/PHASE_1` through `PHASE_4A`):** An account-based Express/EJS application with Multer disk uploads, JSON registry persistence (`uploads/shares.json`), user/admin dashboards, and server-side file lifecycle checks.
- **Current Phase (Commit `90b9d38` — Source of Truth for this document):** A streamlined, privacy-first **React 19 + Express 5 + MySQL 8/9** application implementing **Option B (link + passcode client-side encryption)** as referenced in `backend/README.md`. User accounts, server-side plaintext storage, and JSON registry files were replaced with browser-side **BSF1** authenticated encryption, stateless Bearer-token authorization, and transactional InnoDB storage.

### 1.3 Purpose of Development
The primary purpose of ByteSafe is to demonstrate how modern browser cryptography (`Web Crypto API` + WebAssembly `Argon2id`) can be paired with transactional backend state management (`Express 5` + `MySQL InnoDB`) to deliver confidential, tamper-evident, self-expiring file sharing where the server is intentionally incapable of reading stored files.

### 1.4 Primary Objectives
1. Perform all file and metadata encryption/decryption exclusively inside the browser (`frontend/src/services/fileCrypto.js`).
2. Ensure neither the Express server nor the MySQL database ever receives plaintext files, filenames, passcodes, sharing secrets (`SS`), or file encryption keys.
3. Enforce sender-selected download limits (`1–10`) and expiry windows (`1 hour`, `24 hours`, `7 days`) atomically on the server using MySQL transactions and row-level locking.
4. Detect any tampering, wrong passcode, wrong sharing secret, or downgraded cryptographic parameters prior to releasing plaintext.
5. Automatically delete exhausted and expired files and their reservations once active transfers finish or expire.
6. Eliminate mandatory account creation so senders and recipients can exchange files with minimal friction.

### 1.5 Intended Users
- **Students and educators** exchanging academic records, assignments, or lab notes.
- **Developers and small teams** sharing sensitive configuration snippets, documents, or build artifacts temporarily.
- **Privacy-conscious individuals** who want encrypted, time-limited, single-use or small-group file delivery without creating cloud accounts.

### 1.6 Project Scope
- **In Scope:** Single-file upload and download (up to **50 MiB** after encryption), browser-side `BSF1` encryption/decryption, link-fragment secret handling, passcode-derived key protection, download limits (`1–10`), expiry options (`1h`, `24h`, `7d`), single-use download reservations, automatic cleanup, HTTPS enforcement, rate limiting, and automated MySQL-backed API/crypto tests.
- **Out of Scope (Current Version):** Multi-file/folder uploads, user accounts/login/admin console, server-side file previews, resumable chunked uploads >50 MiB, virus scanning (impossible on ciphertext), and sender revocation after upload.

### 1.7 Major Capabilities
- Zero-account encrypted file upload with drag-and-drop selection.
- Client-side `Argon2id` + `HKDF-SHA256` + `AES-256-GCM` encryption covering file bytes and metadata.
- Out-of-band link fragment (`#<SS>`) combined with automatic address-bar fragment stripping (`history.replaceState`).
- Same-tab retry decryption on wrong passcode without consuming a second download slot.
- Transactional, race-free download reservation (`60 s` lease) and transfer tracking (`9 min` stream abort, `10 min` crash-recovery lease).
- Filename sanitization (blocking path separators, control chars, and Unicode BiDi spoofing) and forced `application/octet-stream` download blobs.

---

## Chapter 2: Problem Statement and Proposed Solution

### 2.1 Problems in Conventional File-Sharing Systems
Conventional file-sharing tools typically require users to upload unencrypted files directly to a remote server, relying on server-side access checks to keep them private. This architecture introduces several core risks:

1. **Server-Side Plaintext Exposure:** When a server stores unencrypted files or decrypts them using server-managed keys, any compromise of the server, database dump, backup archive, or cloud storage bucket exposes every uploaded file and filename.
2. **Metadata Leakage:** Even systems that encrypt file bytes sometimes store original filenames (e.g., `medical-report.pdf`, `salary-slip.xlsx`), MIME types, or descriptions in plaintext, revealing sensitive context.
3. **Single-Factor Access Links:** Sharing a plain URL without a second secret means any unintended exposure (email forwarding, chat logs, browser history, or HTTP proxy logs) grants full access to the file.
4. **Weak Download-Limit & Concurrency Control:** Naive read-check-decrement counters allow concurrent requests (race conditions) to exceed download limits, especially when multiple clients request the final slot simultaneously.
5. **Indefinite Retention:** Without strict expiry enforcement and automated cleanup, sensitive files persist indefinitely on disk or in databases long after they are needed.

### 2.2 ByteSafe's Proposed Approach
ByteSafe addresses each issue with an explicit defense-in-depth design:

| Problem | ByteSafe Solution | Where Implemented |
| --- | --- | --- |
| Server-side plaintext exposure | Encrypt entire payload in browser with `AES-256-GCM` before upload; server stores only opaque `BSF1` `LONGBLOB`. | `frontend/src/services/fileCrypto.js` (`sealFile`) |
| Metadata leakage | Pack `name`, `extension`, `mimeType`, and `sha256` inside the encrypted inner payload; send no `Content-Disposition` header on download. | `fileCrypto.js`, `backend/src/controllers/files.js` |
| Single-factor link leakage | Split knowledge between URL fragment (`#SS`, never sent to server) and separate-channel passcode (`P`); combine via `HKDF-SHA256(Argon2id(P, salt) \|\| SS)`. | `fileCrypto.js`, `frontend/src/pages/Share.jsx` |
| Token theft from DB / logs | Send derived access token (`AT`) only in `Authorization: Bearer` header (query strings rejected); store only `SHA-256(AT)`; compare via `timingSafeEqual`. | `backend/src/middleware/authorization.js`, `backend/src/services/downloads.js` |
| Concurrent download-limit bypass | MySQL InnoDB transaction + `SELECT ... FOR UPDATE` row lock + 60-second single-use reservation leases. | `backend/src/services/downloads.js` |
| Indefinite file retention | Enforce `expires_at` (`1h`/`24h`/`7d`) on every query; run immediate cleanup after transfers and periodic 60-second sweeps with `ON DELETE CASCADE`. | `backend/src/services/cleanup.js`, `backend/database/schema.sql` |

*Note: ByteSafe does not make unsupported claims about third-party commercial services; this comparison strictly addresses the architectural trade-off between server-side plaintext storage and client-side zero-knowledge encryption.*

---

## Chapter 3: Functional and Non-Functional Requirements

### 3.1 Functional Requirements

| ID | Requirement | Status | Implementation Evidence |
| --- | --- | --- | --- |
| `FR-01` | Select a single file (drag-and-drop or file picker) up to 50 MiB post-encryption | **Implemented** | `frontend/src/pages/UploadForm.jsx`, `fileCrypto.js` |
| `FR-02` | Encrypt file contents and metadata (`name`, `extension`, `mimeType`, `sha256`) in the browser | **Implemented** | `frontend/src/services/fileCrypto.js` (`sealFile`) |
| `FR-03` | Protect encryption key with user-supplied passcode via Argon2id + sharing secret | **Implemented** | `fileCrypto.js` (`fileKey`) |
| `FR-04` | Configure download limit between `1` and `10` | **Implemented** | `UploadForm.jsx`, `backend/src/controllers/files.js`, DB `CHECK` |
| `FR-05` | Configure expiry duration (`1h`, `24h` default, `7d`) using server UTC clock | **Implemented** | `UploadForm.jsx`, `controllers/files.js`, `models/files.js` |
| `FR-06` | Generate share URL embedding `fileId` in path and `SS` in `#` fragment | **Implemented** | `frontend/src/services/transfers.js` (`createShare`) |
| `FR-07` | Check file availability & fetch crypto parameters without consuming quota | **Implemented** | `GET /api/files/:fileId`, `transfers.js` (`readShare`) |
| `FR-08` | Reserve a single-use download slot atomically (60 s lease) | **Implemented** | `POST /api/files/:fileId/reservations`, `services/downloads.js` |
| `FR-09` | Consume reservation, deliver `BSF1` envelope, and mark transfer complete/cancelled | **Implemented** | `POST /api/files/:fileId/download`, `controllers/files.js` |
| `FR-10` | Decrypt, authenticate (`AES-256-GCM`), verify `SHA-256`, sanitize filename, and trigger save | **Implemented** | `fileCrypto.js` (`openFile`), `Share.jsx` |
| `FR-11` | Allow same-tab decryption retry on wrong passcode without consuming another slot | **Implemented** | `Share.jsx` (`encrypted` state retention) |
| `FR-12` | Automatically delete exhausted/expired files & cascading reservations | **Implemented** | `backend/src/services/cleanup.js` |
| `FR-13` | Strip `#<SS>` fragment from address bar after link load | **Implemented** | `Share.jsx` (`history.replaceState`) |
| `FR-14` | Enforced minimum passcode strength / policy | **Not Implemented** | HTML `required` attribute only in `UploadForm.jsx` |
| `FR-15` | Sender-initiated revocation before expiry | **Not Implemented** | No delete endpoint exists |
| `FR-16` | User accounts, dashboard, admin panel, team settings | **Inactive / Superseded** | Legacy pages remain unrouted in `frontend/src/pages/` |

### 3.2 Non-Functional Requirements

| Category | Requirement | Status | Implementation / Notes |
| --- | --- | --- | --- |
| **Security** | HTTPS-only API, Helmet CSP, constant-time token compare, no query-string secrets, generic `404` responses, rate limiting | **Implemented** | `app.js`, `routes/files.js`, `middleware/authorization.js` |
| **Privacy** | Zero-knowledge server storage, `no-referrer`, `no-store`, fragment stripping, no download logs/analytics | **Implemented** | `index.html`, `app.js`, `Share.jsx`, `fileCrypto.js` |
| **Reliability** | Atomic InnoDB transactions, crash-recovery streaming lease (`10 min`), startup & periodic cleanup | **Implemented** | `services/downloads.js`, `services/cleanup.js`, `server.js` |
| **Performance** | Argon2id (`64 MiB`, `t=3`) runs off-server in WASM; payload buffered up to 50 MiB per request on server | **Partial** | Works smoothly for files ≤50 MiB; large concurrent uploads pressure server RAM |
| **Maintainability** | Clear MVC/service layering, decoupled `createApp` factory, independent test crypto client | **Implemented** | `backend/src/`, `backend/test-support/client.js` |
| **Scalability** | DB-backed locking supports multiple Node processes; rate limiting is currently in-memory per process | **Partial** | Shared Redis store would be needed for cluster-wide rate limits |
| **Usability** | Single-page tabbed workflow, drag-and-drop upload, progress labels, copy button with fallback, responsive layout | **Implemented** | `Home.jsx`, `UploadForm.jsx`, `Share.jsx`, `styles.css` |
| **Compatibility** | Requires Node.js `>=22.18.0` and browsers with Web Crypto API + WebAssembly over HTTPS | **Implemented** | `backend/package.json` `engines`, `transfers.js` feature check |

---

## Chapter 4: Technology Stack

All versions below were verified directly against `backend/package.json`, `backend/package-lock.json`, `frontend/package.json`, and `frontend/package-lock.json`.

| Technology | Version (Spec / Locked) | Purpose | Where Used |
| --- | --- | --- | --- |
| **Node.js** | `>=22.18.0` (verified `v24.13.0`) | Server runtime, built-in `node:crypto`, `node:test`, `--env-file` | Backend server, tests, build tooling |
| **JavaScript (ES / CommonJS)** | ES Modules (FE) / CommonJS (BE) | Application implementation language | Entire `frontend/` and `backend/` |
| **React** | `19.3.1` | Component-based UI and local state management | `frontend/src/` |
| **React DOM** | `19.3.1` | Browser DOM rendering | `frontend/src/main.jsx` |
| **React Router DOM** | `7.18.8` | Client-side routing (`/`, `/download`, `/download/:fileId`, `*`) | `frontend/src/App.jsx`, `Share.jsx` |
| **Vite** | `8.4.4` | Frontend bundler, dev server with HTTPS proxy to `:4000` | `frontend/vite.config.js` |
| **@vitejs/plugin-react** | `6.3.1` | React JSX transform and Fast Refresh | `frontend/vite.config.js` |
| **Express.js** | `^5.1.0` / `5.3.0` | HTTP/HTTPS web framework, async error handling, static asset serving | `backend/src/app.js`, `routes/` |
| **MySQL** | `8.0+` / `8.4.x` (tests) / `9.7.4` (Railway) | Relational InnoDB storage, `LONGBLOB`, row locking, `CASCADE` | `backend/database/schema.sql` |
| **mysql2** | `^3.26.6` / `3.27.0` | Promise-based MySQL driver with prepared statements & SSL | `backend/src/config/database.js` |
| **Helmet** | `^9.0.0` / `9.0.0` | Security HTTP headers and Content Security Policy | `backend/src/app.js` |
| **express-rate-limit** | `^8.7.6` / `8.7.6` | Per-IP sliding window rate limiting (`10/min`, `60/min`) | `backend/src/routes/files.js` |
| **hash-wasm** | `4.13.0` (FE) / `^4.12.0` (`4.13.0` BE) | WebAssembly **Argon2id** implementation (password-based KDF) | `frontend/src/services/fileCrypto.js`, `backend/test-support/client.js`* |
| **Web Crypto API** | Browser built-in (`crypto.subtle`) | CSPRNG, `SHA-256`, `HKDF-SHA256`, `AES-256-GCM` | `frontend/src/services/fileCrypto.js` |
| **Argon2id** | Version `19` (`0x13`) | Memory-hard password-based KDF (`64 MiB`, `t=3`, `p=1`) | `fileCrypto.js`, `test-support/client.js` |
| **HKDF-SHA256** | RFC 5869 | Domain-separated derivation of `AT` and `K_file` | `fileCrypto.js`, `test-support/client.js` |
| **AES-256-GCM** | 256-bit key, 96-bit IV, 128-bit tag | Authenticated encryption with AAD (`BSF1`) | `fileCrypto.js`, `test-support/client.js` |
| **mysql-memory-server** | `^1.18.0` / `1.18.0` *(devDependency)* | Ephemeral MySQL `8.4.x` server for isolated tests & Postman demo | `backend/tests/files.js`, `test-support/postman.js` |

*\*Note: `hash-wasm` is declared in `backend/package.json` `dependencies` but is imported only by `backend/test-support/client.js`, not by runtime code in `backend/src/`.*

**Why These Choices Fit ByteSafe:**
- **React + Vite:** Fast single-page UI with minimal bundle size (`~319 KiB` JS, `~28 KiB` CSS uncompressed) and clean HTTPS dev proxying.
- **Express 5:** Native async/await error propagation reduces boilerplate and prevents unhandled promise rejections in database routes.
- **MySQL InnoDB:** Provides ACID transactions, `SELECT ... FOR UPDATE` row-level locks, `LONGBLOB` storage up to 4 GiB, and automatic `ON DELETE CASCADE` cleanup.
- **Web Crypto + `hash-wasm`:** Native `AES-256-GCM`, `HKDF`, and `SHA-256` run fast in browser native code, while `hash-wasm` fills Web Crypto's gap by supplying memory-hard `Argon2id` via WebAssembly.

---

## Chapter 5: System Architecture

ByteSafe separates **cryptographic trust** (browser) from **state enforcement** (Express + MySQL). In production and local run modes, Express serves both the compiled SPA (`frontend/dist`) and the REST API on a single HTTPS origin (`https://127.0.0.1:4000` by default).

### 5.1 High-Level System Architecture Diagram

```mermaid
flowchart TB
    subgraph Sender["Sender Browser (Trusted for Plaintext)"]
        SUI["UploadForm.jsx"]
        SCrypto["fileCrypto.js\n(Web Crypto + hash-wasm)"]
        SAPI["transfers.js"]
        SUI --> SCrypto --> SAPI
    end

    subgraph Receiver["Receiver Browser (Trusted for Plaintext)"]
        RUI["Share.jsx / ReceiveForm"]
        RAPI["transfers.js"]
        RCrypto["fileCrypto.js\n(Web Crypto + hash-wasm)"]
        RUI --> RAPI --> RCrypto --> RUI
    end

    subgraph Backend["Express 5 Server (backend/src/)"]
        TLS["HTTPS Listener (127.0.0.1:4000)\nor HTTP behind TRUST_PROXY"]
        App["app.js\nHelmet CSP, no-store, HTTPS Gate"]
        SPA["routes/transfer.js\nServes frontend/dist"]
        API["routes/files.js\nRate Limits + Validation"]
        Auth["middleware/authorization.js\nUUIDv4 + SHA-256(Bearer AT)"]
        Ctrl["controllers/files.js"]
        Model["models/files.js"]
        DL["services/downloads.js"]
        CL["services/cleanup.js"]
        DBCfg["config/database.js"]

        TLS --> App
        App --> SPA
        App --> API
        API --> Auth --> Ctrl
        Ctrl --> Model --> DBCfg
        Ctrl --> DL --> DBCfg
        DL --> CL --> DBCfg
    end

    subgraph Database["MySQL 8 / 9 (InnoDB)"]
        Files[("bytesafe_files")]
        Res[("bytesafe_reservations")]
        Files -->|"ON DELETE CASCADE"| Res
    end

    SAPI -->|"HTTPS POST /api/files\nBSF1 + Bearer AT"| TLS
    RAPI -->|"HTTPS GET/POST /api/files/:id/*\nBearer AT + X-Reservation-Id"| TLS
    Sender -.->|"Share URL with #SS"| Receiver
    Sender -.->|"Passcode (separate channel)"| Receiver
    DBCfg -->|"mysql2/promise\n(TLS when remote or CA set)"| Database
```

### 5.2 Component Architecture Diagram

```mermaid
flowchart LR
    subgraph Frontend["frontend/src/ (Active)"]
        HTML["index.html"] --> Main["main.jsx"] --> AppJSX["App.jsx"]
        Main --> CSS["styles.css + public.css"]
        AppJSX --> Home["Home.jsx"]
        AppJSX --> Share["Share.jsx"]
        AppJSX --> NotFound["ErrorPage.jsx (NotFound)"]
        Home --> Upload["UploadForm.jsx"]
        Home --> Share
        Upload --> Transfers["services/transfers.js"]
        Share --> Transfers
        Upload --> Crypto["services/fileCrypto.js"]
        Share --> Crypto
        Transfers --> Crypto
    end

    subgraph Backend["backend/src/ (Active)"]
        Srv["server.js"] --> AppJS["app.js"]
        Srv --> DB["config/database.js"]
        Srv --> Cleanup["services/cleanup.js"]
        DB --> Schema["database/schema.sql"]
        AppJS --> RFiles["routes/files.js"]
        AppJS --> RTrans["routes/transfer.js"]
        RFiles --> AuthMW["middleware/authorization.js"]
        RFiles --> CtrlF["controllers/files.js"]
        CtrlF --> ModelF["models/files.js"]
        CtrlF --> DLSvc["services/downloads.js"]
        DLSvc --> Cleanup
        DLSvc --> DB
    end
```

### 5.3 Deployment Architecture Diagram

```mermaid
flowchart TB
    subgraph LocalMode["Local / Demo Mode (Single-Origin HTTPS)"]
        B1["Browser\nhttps://127.0.0.1:4000"] --> E1["Express 5 (TLS)\nlocalhost-cert.pem / key.pem"]
        E1 --> M1[("Temp MySQL 8.4 (postman)\nOR Local MySQL 8 (.env.local)\nOR Railway MySQL (.env)")]
    end

    subgraph DevMode["Live Frontend Dev Mode"]
        B2["Browser\nhttps://127.0.0.1:5173"] --> V2["Vite Dev Server (HTTPS)\nProxies /api -> :4000"]
        V2 --> E2["Express 5 (TLS :4000)"] --> M2[("MySQL")]
    end

    subgraph ProdMode["Reverse-Proxied Deployment (TRUST_PROXY set)"]
        B3["Sender & Receiver\nhttps://bytesafe.example"] --> P3["TLS Terminator / Reverse Proxy\nSets X-Forwarded-Proto: https"]
        P3 --> E3["Express 5 (HTTP 0.0.0.0:PORT)\nTRUST_PROXY = IP/CIDR"]
        E3 --> M3[("Managed MySQL 8/9\n(TLS + MYSQL_CA_FILE)")]
    end
```

*Detailed module dependency table: see [ByteSafe_System_Architecture.md](ByteSafe_System_Architecture.md).*

---

## Chapter 6: Complete End-to-End Application Workflow

### 6.1 Sender Workflow (15 Steps)

1. **User opens ByteSafe:** Browser loads `GET /` (`routes/transfer.js` -> `frontend/dist/index.html`) over HTTPS with Helmet CSP and `no-referrer`. `Home.jsx` displays the **Upload** tab.
2. **User selects a file:** `UploadForm.jsx` (`choose` / `drop`) validates `picked.size <= 50 MiB` (`maxBytes`).
3. **User enters a passcode:** Controlled by `<input id="passcode" type="password" required />`. The value never leaves the browser.
4. **User selects download limit and expiry:** Selects `1–10` downloads (`limit`) and `1h`, `24h` (default), or `7d` (`expiry`).
5. **Browser generates cryptographic values:** `fileCrypto.js` (`sealFile`) generates fresh CSPRNG bytes: 32-byte `secret` (`SS`), 16-byte `salt`, and 12-byte `iv`.
6. **Browser derives the necessary keys:** `fileKey()` computes `PK = Argon2id(passcode, salt)` (`64 MiB`, `t=3`, `p=1`) and `K_file = HKDF-SHA256(PK || SS, "", "bytesafe-file-encryption-v1")`.
7. **Browser encrypts file and metadata:** Computes `SHA-256(fileBytes)`, constructs UTF-8 JSON `{ name, extension, mimeType, sha256 }`, prefixes 4-byte unsigned big-endian JSON length, verifies `payload.size + 32 <= 50 MiB`, and encrypts using `AES-256-GCM` with `iv` and AAD `'BSF1'`.
8. **Browser prepares the encrypted package:** Concatenates `Blob([ 'BSF1', iv, ciphertext || tag ])`.
9. **Browser generates authentication token:** `transfers.js` (`createShare`) calls `accessToken(secret)` -> Base64URL(`HKDF-SHA256(SS, "", "bytesafe-download-auth-v1")`).
10. **Browser sends encrypted package to Express:** `fetch('/api/files', { method: 'POST', mode: 'same-origin', credentials: 'omit', redirect: 'error', cache: 'no-store' })` with headers `Content-Type: application/octet-stream`, `Authorization: Bearer <AT>`, `X-Bytesafe-Salt`, `X-Download-Limit`, `X-Expires-In`.
11. **Backend validates request:** Checks HTTPS, no query string, no `Content-Disposition`, exact `Content-Type`, rate limit (`10/min`), canonical Bearer token (hashes to `req.tokenHash` and zeroes raw buffer), raw body `<= 50 MiB`, salt (16 B canonical), limit (`1–10`), expiry (`1h`/`24h`/`7d`), and `'BSF1'` magic with `length > 32`.
12. **Backend stores encrypted package in MySQL:** `models/files.js` (`saveFile`) inserts a new UUIDv4 `file_id`, `encrypted_package`, `ciphertext_size` (`envelope.length - 32`), `auth_token_hash`, `salt`, `max_downloads`, `UTC_TIMESTAMP(3)`, and `TIMESTAMPADD(HOUR, ?, UTC_TIMESTAMP(3))`.
13. **Backend returns `fileId`:** HTTP `201 Created` with `{ "fileId": "<uuid-v4>" }`.
14. **Frontend generates complete share link:** `createShare()` validates UUIDv4 format and constructs `${location.origin}/download/${fileId}#${encode(secret)}`. Resets form and displays link with copy button.
15. **Sender shares link and passcode separately:** Copies the full URL including `#<SS>` and sends the passcode over a distinct channel.

```mermaid
sequenceDiagram
    actor Sender
    participant UI as UploadForm.jsx
    participant Crypto as fileCrypto.js
    participant API as Express (/api/files)
    participant DB as MySQL (bytesafe_files)

    Sender->>UI: 1-4. Select file, passcode, limit (1-10), expiry (1h/24h/7d)
    UI->>Crypto: 5. sealFile(file, passcode)
    Crypto->>Crypto: SHA-256(file), pack [len][JSON][bytes]
    Crypto->>Crypto: CSPRNG: SS(32B), salt(16B), iv(12B)
    Crypto->>Crypto: 6. PK = Argon2id(passcode, salt); K_file = HKDF(PK||SS)
    Crypto->>Crypto: 7-8. AES-256-GCM encrypt (AAD='BSF1') -> BSF1 envelope
    Crypto-->>UI: { envelope, secret(SS), salt }
    UI->>Crypto: 9. accessToken(SS) = HKDF(SS, "bytesafe-download-auth-v1")
    UI->>API: 10. POST /api/files (Bearer AT, X-Bytesafe-Salt, Limit, Expiry, BSF1 body)
    API->>API: 11. HTTPS, rate limit, headers, SHA-256(AT) & zero AT, BSF1 check
    API->>DB: 12. INSERT INTO bytesafe_files (UUIDv4, LONGBLOB, token_hash, salt, UTC expiry)
    DB-->>API: Row inserted
    API-->>UI: 13. 201 { fileId }
    UI->>UI: 14. Build origin/download/<fileId>#<base64url(SS)>
    UI-->>Sender: 15. Display full link (send passcode separately)
```

### 6.2 Receiver Workflow (17 Steps)

1. **Receiver opens share link:** Visits `/download/<fileId>#<SS>` (or pastes link into Download tab). Express serves `index.html`.
2. **Frontend extracts `fileId` and `SS`:** `Share.jsx` captures `window.location.href`, immediately calls `history.replaceState(history.state, '', location.pathname)` to strip `#<SS>` from the address bar, and passes link to `readShare()`.
3. **Frontend validates link:** `transfers.js` (`readShare`) verifies same origin, no query string, no embedded credentials, UUIDv4 path, and canonical 32-byte Base64URL `#<SS>`.
4. **Frontend requests public metadata:** Sends `GET /api/files/:fileId` (no Bearer token, no quota consumed).
5. **Backend checks availability and expiry:** `models/files.js` (`getMetadata`) queries `status = 'active' AND expires_at > UTC_TIMESTAMP(3)` and checks remaining quota minus unexpired `reserved` rows. Returns `{ available, cryptoVersion, packageVersion, salt, argon2id, expiresAt }` or generic `404`.
6. **Receiver enters passcode:** Enters sender's passcode in `ReceiveForm` and clicks **Decrypt & download**. Input field is cleared immediately on submit.
7. **Browser derives cryptographic keys:** `readSalt()` validates exact version `1` and Argon2id profile; `openFile()` later derives `PK` and `K_file` (after download) — while `downloadPackage()` first derives `AT`.
8. **Browser generates authorization token:** `accessToken(secret)` derives `AT` from `SS` via `HKDF-SHA256`.
9. **Backend validates authorization:** `readToken` hashes `AT` with SHA-256 and zeroes the raw token buffer; `lockAuthorizedFile` locks the `bytesafe_files` row (`FOR UPDATE`) and verifies `timingSafeEqual(auth_token_hash, tokenHash)`.
10. **Backend creates download reservation:** `reserveDownload` checks `consumed_downloads + held < max_downloads`, inserts a `reserved` row with `expires_at = LEAST(file.expires_at, UTC_TIMESTAMP(3) + 60s)`, and returns `201 { reservationId }`.
11. **Backend validates reservation & starts transfer:** `POST /api/files/:fileId/download` with `Authorization: Bearer <AT>` and `X-Reservation-Id` locks the file row again, verifies the reservation is `reserved` and unexpired, checks `!res.destroyed`, transitions reservation to `streaming` (`+10 min` lease), increments `consumed_downloads`, and sets `status = 'exhausted'` if final slot.
12. **Backend delivers encrypted package:** Sends `Content-Type: application/octet-stream`, `Content-Length`, `Cache-Control: no-store` (no `Content-Disposition`), piping `Readable.from([data])` with a `9 min` abort signal. `finally` runs `finishDownload()` -> marks `completed`/`cancelled` and invokes `deleteFinishedFiles()`.
13. **Browser decrypts package:** `openFile()` verifies length (`32 < len <= 50 MiB`) and `'BSF1'` magic, derives `K_file` from passcode + `SS` + `salt`, and calls `crypto.subtle.decrypt`.
14. **Browser authenticates contents:** `AES-256-GCM` verifies the 128-bit tag over ciphertext and AAD `'BSF1'`. Failure throws `OperationError`, keeping `encrypted` in tab state so the user can retry without spending another download slot.
15. **Browser extracts filename & metadata:** Reads 4-byte BE metadata length (`<= 65536`), parses JSON, verifies non-empty string `name`, and sanitizes dangerous path/control/BiDi characters.
16. **Browser verifies integrity with SHA-256:** Recomputes `SHA-256(contents)` and confirms equality with decrypted `info.sha256`.
17. **Browser provides decrypted file:** Creates `new Blob([contents], { type: 'application/octet-stream' })`, triggers download via temporary `<a download={sanitizedName}>`, clears `encrypted`/`share` state, and revokes the object URL on cleanup.

```mermaid
sequenceDiagram
    actor Receiver
    participant UI as Share.jsx
    participant Crypto as fileCrypto.js
    participant API as Express (/api/files)
    participant DB as MySQL

    Receiver->>UI: 1. Open /download/<fileId>#<SS>
    UI->>UI: 2-3. Strip #SS via replaceState; validate link & SS(32B)
    UI->>API: 4. GET /api/files/<fileId>
    API->>DB: 5. SELECT metadata (active & unexpired)
    DB-->>API: Row + availability
    API-->>UI: 200 { available, salt, argon2id, expiresAt }
    UI->>Crypto: readSalt() validates exact v1 & Argon2id profile
    Receiver->>UI: 6. Enter passcode & click Decrypt & download
    UI->>Crypto: 7-8. Derive AT = HKDF(SS, "bytesafe-download-auth-v1")
    UI->>API: 9. POST /api/files/<fileId>/reservations (Bearer AT)
    API->>DB: 10. TX + FOR UPDATE + timingSafeEqual + INSERT reserved (60s)
    DB-->>API: reservationId
    API-->>UI: 201 { reservationId }
    UI->>API: 11. POST /api/files/<fileId>/download (Bearer AT, X-Reservation-Id)
    API->>DB: TX + FOR UPDATE: status='streaming' (+10m), consumed_downloads+1
    DB-->>API: encrypted_package LONGBLOB
    API-->>UI: 12. 200 application/octet-stream (BSF1 envelope, no-store)
    API->>DB: finally: mark completed/cancelled -> deleteFinishedFiles()
    UI->>Crypto: 13-16. openFile(): Argon2id + HKDF + AES-256-GCM + JSON + SHA-256 + sanitize
    alt Wrong passcode / tampered
        Crypto-->>UI: Throws OperationError (keeps encrypted bytes for retry)
    else Valid
        Crypto-->>UI: 17. { sanitizedName, Blob(octet-stream) }
        UI-->>Receiver: Trigger browser download & revoke URL on exit
    end
```

---

## Chapter 7: Cryptographic Architecture and Implementation

All parameters below are verified verbatim from `frontend/src/services/fileCrypto.js` and `backend/test-support/client.js`.

### 7.1 Exact Cryptographic Parameters

| Parameter | Exact Value | Purpose |
| --- | --- | --- |
| Magic Header / AAD | `BSF1` (4 ASCII bytes: `42 53 46 31`) | Format identifier & GCM authenticated additional data |
| `cryptoVersion` / `packageVersion` | `1` / `1` | Version lock against algorithm downgrades |
| Sharing Secret (`SS`) | `32` bytes (256 bits), CSPRNG | Root link secret (never sent to server) |
| Salt | `16` bytes (128 bits), CSPRNG | Per-file Argon2id salt |
| Nonce / IV | `12` bytes (96 bits), CSPRNG | Unique per-upload AES-GCM IV |
| Argon2id Version | `19` (`0x13`) | Modern memory-hard KDF |
| Argon2id Memory Cost | `65536` KiB (64 MiB) | GPU/ASIC brute-force resistance |
| Argon2id Iterations (`t`) | `3` | Time cost |
| Argon2id Parallelism (`p`) | `1` | Lane count (reliable browser WASM compatibility) |
| Argon2id Output Length (`PK`) | `32` bytes (256 bits) | Password key material |
| HKDF Hash / Salt | `SHA-256` / empty (`0` bytes) | Domain separation PRF |
| HKDF Info (Auth Token) | `bytesafe-download-auth-v1` | Input: `SS` (32 B) -> `AT` (32 B) |
| HKDF Info (File Key) | `bytesafe-file-encryption-v1` | Input: `PK \|\| SS` (64 B) -> `K_file` (32 B) |
| Cipher | `AES-256-GCM` | Authenticated encryption (128-bit tag = 16 bytes) |
| Inner Integrity Hash | `SHA-256` (lowercase hex) | Secondary plaintext integrity verification |
| Server Token Hash | `SHA-256(AT)` -> `BINARY(32)` | Avoids storing bearer tokens in DB |
| Total Framing Overhead | `32` bytes (`4 + 12 + 16`) | Magic + IV + GCM tag |
| Max Envelope Size | `52,428,800` bytes (`50 MiB`) | Client & server limit |
| Max Inner Metadata JSON | `65,536` bytes (`64 KiB`) | Enforced during `openFile()` |

### 7.2 Key Derivation Diagram

```mermaid
flowchart TD
    P["Passcode (UTF-8)"] --> A["Argon2id v19\n(65536 KiB, t=3, p=1, out=32 B)"]
    Salt["Salt (16 B, random)"] --> A
    A --> PK["Password Key PK (32 B)"]
    SS["Sharing Secret SS (32 B, random)"] --> H1["HKDF-SHA256\nsalt='', info='bytesafe-download-auth-v1'"]
    H1 --> AT["Access Token AT (32 B)"]
    AT -->|"Server only"| SH["SHA-256(AT) -> auth_token_hash\n(raw AT zeroed)"]
    PK --> C["PK || SS (64 B)"]
    SS --> C
    C --> H2["HKDF-SHA256\nsalt='', info='bytesafe-file-encryption-v1'"]
    H2 --> KF["AES-256-GCM CryptoKey\n(non-extractable)"]
```

### 7.3 Encryption and Decryption Flow Diagram

```mermaid
flowchart TB
    subgraph Enc["Sender: sealFile()"]
        E1["File -> bytes + SHA-256"] --> E2["Pack [uint32BE len][JSON][bytes]"]
        E2 --> E3["AES-256-GCM Encrypt\n(K_file, 12B IV, AAD='BSF1', 128b tag)"]
        E3 --> E4["BSF1 Envelope:\n'BSF1' || IV || Ciphertext || Tag"]
    end

    subgraph Dec["Receiver: openFile()"]
        D1["Verify 32 < len <= 50 MiB\n& prefix == 'BSF1'"] --> D2["AES-256-GCM Decrypt\n(K_file, IV, AAD='BSF1', 128b tag)"]
        D2 --> D3["Verify meta len <= 65536\nParse JSON + check name"]
        D3 --> D4["Verify SHA-256(contents) == info.sha256\nSanitize filename -> Blob(octet-stream)"]
    end

    E4 -->|"Stored opaque in MySQL\n& returned verbatim"| D1
```

### 7.4 Encrypted Package Structure Diagram

```text
Outer BSF1 Envelope (4 + 12 + N + 16 bytes, max 50 MiB):
+----------+------------+-------------------------------+-------------+
|  "BSF1"  |  IV/Nonce  |  Encrypted Inner Payload      |   GCM Tag   |
|  4 bytes |  12 bytes  |          N bytes              |   16 bytes  |
+----------+------------+-------------------------------+-------------+

Inner Plaintext Payload (before AES-256-GCM):
+----------------+----------------------------------+-----------------+
|  Meta Len (L)  |  UTF-8 JSON Metadata (L bytes)   |   File Bytes    |
|  uint32 BE 4B  |  {name,extension,mimeType,sha256}|  Raw binary     |
+----------------+----------------------------------+-----------------+
```

*Key vs. Token Distinction & Deeper Analysis: see [ByteSafe_Cryptographic_Architecture.md](ByteSafe_Cryptographic_Architecture.md).*

---

## Chapter 8: Database Design and Implementation

Source: `backend/database/schema.sql` (InnoDB, UTC timestamps via `UTC_TIMESTAMP(3)`).

### 8.1 Entity-Relationship Diagram

```mermaid
erDiagram
    bytesafe_files ||--o{ bytesafe_reservations : "has (ON DELETE CASCADE)"

    bytesafe_files {
        CHAR_36 file_id PK "ascii_bin, UUIDv4"
        LONGBLOB encrypted_package "NOT NULL, BSF1 envelope"
        INT_UNSIGNED ciphertext_size "NOT NULL, envelope.length - 32"
        BINARY_32 auth_token_hash "NOT NULL, SHA-256(AT)"
        BINARY_16 salt "NOT NULL, Argon2id salt"
        TINYINT_UNSIGNED crypto_version "NOT NULL, DEFAULT 1"
        TINYINT_UNSIGNED package_version "NOT NULL, DEFAULT 1"
        TINYINT_UNSIGNED argon2_version "NOT NULL, DEFAULT 19"
        INT_UNSIGNED argon2_memory "NOT NULL, DEFAULT 65536"
        TINYINT_UNSIGNED argon2_iterations "NOT NULL, DEFAULT 3"
        TINYINT_UNSIGNED argon2_parallelism "NOT NULL, DEFAULT 1"
        TINYINT_UNSIGNED max_downloads "NOT NULL, CHECK 1..10"
        TINYINT_UNSIGNED consumed_downloads "NOT NULL, DEFAULT 0, <= max"
        ENUM status "active | exhausted | delete_pending"
        DATETIME_3 created_at "NOT NULL, UTC"
        DATETIME_3 expires_at "NOT NULL, UTC, INDEX"
    }

    bytesafe_reservations {
        CHAR_36 reservation_id PK "ascii_bin, UUIDv4"
        CHAR_36 file_id FK "NOT NULL, ascii_bin"
        ENUM status "reserved | streaming | completed | expired | cancelled"
        DATETIME_3 created_at "NOT NULL, UTC"
        DATETIME_3 expires_at "NOT NULL, UTC"
        DATETIME_3 started_at "NULL, UTC"
        DATETIME_3 completed_at "NULL, UTC"
    }
```

### 8.2 Constraints and Indexes
- **`bytesafe_files`:**
  - `PRIMARY KEY (file_id)` using `ascii COLLATE ascii_bin` (exact case-sensitive UUID matching).
  - `INDEX (expires_at)` accelerates expiry sweeps.
  - `CHECK (max_downloads BETWEEN 1 AND 10)`.
  - `CHECK (consumed_downloads <= max_downloads)`.
- **`bytesafe_reservations`:**
  - `PRIMARY KEY (reservation_id)`.
  - `FOREIGN KEY (file_id) REFERENCES bytesafe_files(file_id) ON DELETE CASCADE` (deleting a file automatically removes all reservation rows).
  - `INDEX (file_id, status, expires_at)` accelerates counting held reservations per file.
  - `INDEX (status, expires_at)` accelerates the global expiry sweep (`sweep()`).

### 8.3 Record Lifecycle, Transactions, and Row Locking
1. **Creation:** `saveFile()` inserts a row with `status='active'`, `consumed_downloads=0`, and server-computed `UTC_TIMESTAMP(3)` deadlines.
2. **Metadata Read:** Lock-free `SELECT` checking `status='active' AND expires_at > UTC_TIMESTAMP(3)` and counting active `reserved` rows.
3. **Reservation Creation:** `transaction()` runs `SELECT ... FROM bytesafe_files ... FOR UPDATE` inside InnoDB, serializing competing requests on the exact file row before verifying token hash and inserting `reserved` (`expires_at = LEAST(file.expires_at, now + 60s)`).
4. **Consumption:** `startDownload()` re-acquires `FOR UPDATE`, transitions reservation to `streaming` (`+10 min` lease), increments `consumed_downloads`, and sets `status='exhausted'` on the final slot. Any rollback leaves counters untouched.
5. **Completion / Cancellation / Expiration:** `finishDownload()` sets `completed` or `cancelled`, then calls `deleteFinishedFiles()`. `sweep()` runs every 60 seconds and marks overdue `reserved`/`streaming` rows as `expired`.
6. **Deletion:** `deleteFinishedFiles()` transitions eligible rows (`exhausted` or expired, with zero unexpired `streaming` rows) to `delete_pending`, then issues `DELETE FROM bytesafe_files WHERE status = 'delete_pending'`.

---

## Chapter 9: Backend Architecture and Implementation

Every file in `backend/src/` (395 lines total) is active:

| File | Responsibility & Key Functions |
| --- | --- |
| `src/server.js` | Loads `MYSQL_PUBLIC_URL \|\| MYSQL_URL`; creates HTTP (`TRUST_PROXY` set, binds `0.0.0.0`) or HTTPS (`localhost-key.pem` / `localhost-cert.pem`, binds `127.0.0.1`); runs `initializeDatabase(pool)`, `runCleanup(pool)` (every 60 s, `.unref()`), and starts listening. Logs only error code on failure. |
| `src/app.js` | `createApp(pool, trustedProxy)`: disables ETag, configures `trust proxy`, installs Helmet 9 with strict CSP (`'wasm-unsafe-eval'` for Argon2id WASM), sets `Cache-Control: no-store`, rejects `!req.secure` (`400`), serves `GET /health` (`SELECT 1`), mounts `/api/files` and SPA routes, handles 404 and generic errors (`413`, `4xx`, `500`). |
| `src/config/database.js` | `createPool(uri, caFile)` validates `mysql:` URL (no query/hash, non-empty path), sets conditional TLS (`caFile` -> `{ ca }`, remote without `caFile` -> `{ verifyIdentity: true }`, loopback without `caFile` -> `undefined`), `timezone: 'Z'`, `connectionLimit: 5`, `queueLimit: 30`. `initializeDatabase(pool)` executes `schema.sql`. `transaction(pool, work)` handles begin/commit/rollback/release. |
| `src/routes/files.js` | Installs `uploads` (`10/min`) and `attempts` (`60/min`) rate limiters; `express.raw` (`application/octet-stream`, `50mb`, `inflate: false`); rejects query strings, `Content-Disposition`, non-octet-stream uploads (`415`), and unexpected bodies (`400`); validates UUIDv4 `:fileId`. |
| `src/routes/transfer.js` | Serves `/assets` statically from `frontend/dist/assets` (`index: false, redirect: false`) and returns `index.html` exclusively for `/`, `/download`, and `/download/:fileId`. |
| `src/middleware/authorization.js` | Exports UUIDv4 regex `uuid`, generic `unavailable(res)` (`404 {"error":"File unavailable."}`), and `readToken(req, res, next)` (validates canonical 43-char Base64URL Bearer token, computes SHA-256 digest into `req.tokenHash`, zeroes raw `token` buffer). |
| `src/controllers/files.js` | `upload`, `metadata`, `reserve`, `download`. Validates `X-Bytesafe-Salt` (16 B canonical), `X-Download-Limit` (`1–10`), `X-Expires-In` (`1h`/`24h`/`7d`, default `24h`), `BSF1` header and length `> 32`, and `X-Reservation-Id` UUIDv4. Streams response with `pipeline` and `AbortSignal.timeout(9 * 60_000)` and invokes `finishDownload` in `finally`. |
| `src/models/files.js` | `saveFile` (UUIDv4 insert with UTC timestamps) and `getMetadata` (returns exact 6 public keys without download counts). |
| `src/services/downloads.js` | `lockAuthorizedFile` (`FOR UPDATE` + `timingSafeEqual`), `reserveDownload` (60 s lease), `startDownload` (disconnect check, atomic `streaming` + `+10m` lease + increment), `finishDownload` (`completed`/`cancelled` + cleanup). |
| `src/services/cleanup.js` | `deleteFinishedFiles` (marks `delete_pending` when exhausted/expired and no active `streaming` lease, then deletes) and `sweep` (expires overdue `reserved`/`streaming` leases then runs `deleteFinishedFiles`). |

```mermaid
flowchart TD
    In["HTTPS Request"] --> CSP["Helmet CSP + no-store + req.secure"]
    CSP -- "!req.secure" --> R400["400 HTTPS required"]
    CSP -- "/health" --> Ping["SELECT 1 -> 200 ok"]
    CSP -- "/api/files/*" --> Hyg["Reject ?query, Content-Disposition,\nbad Content-Type (415), extra body (400)"]
    Hyg --> RL["Rate Limit (10/min | 60/min)"]
    RL --> Auth["UUIDv4 param + Bearer AT -> SHA-256\n(bad -> generic 404)"]
    Auth --> Ctrl["Controller -> Model / Downloads Service\n(MySQL FOR UPDATE Transaction)"]
    Ctrl --> Out["200 / 201 / 400 / 404"]
    CSP -- "/assets | / | /download*" --> SPA["Serve frontend/dist"]
    CSP -- Other --> R404["404 Route unavailable"]
```

---

## Chapter 10: Frontend Architecture and Implementation

### 10.1 Active Frontend Modules
- **`frontend/index.html`:** Declares `<meta name="referrer" content="no-referrer" />`, SVG favicon (`/assets/images/bytesafe.svg`), and mounts `/src/main.jsx`.
- **`frontend/src/main.jsx`:** Renders `<React.StrictMode><BrowserRouter><App /></BrowserRouter></React.StrictMode>` and imports `styles.css`.
- **`frontend/src/App.jsx`:** Defines the **only** active routes: `/` -> `Home`, `/download` & `/download/:fileId` -> `Share`, `*` -> `NotFound` (from `ErrorPage.jsx`).
- **`frontend/src/pages/Home.jsx`:** Landing page with hero, tabbed Upload/Download section (`UploadForm` and `ReceiveForm`), About feature cards (inline SVG animations), How It Works timeline (auto-advancing with `prefers-reduced-motion` support and keyboard controls), and smooth scroll tracking (`useHomepageInteractions`).
- **`frontend/src/pages/UploadForm.jsx`:** Drag-and-drop & picker file selection (50 MiB check), passcode input, `1–10` download selector, `1h`/`24h`/`7d` expiry selector, progress states (`Encrypting…`, `Uploading…`), copy button with `linkField.current.select()` fallback, and loopback warning notice.
- **`frontend/src/pages/Share.jsx`:** Exports `ReceiveForm` (reused in `Home.jsx`) and default `Share` page. Strips `#<SS>` immediately (`history.replaceState`), deduplicates `StrictMode` metadata fetch via `lookup.current`, retains downloaded `encrypted` bytes on `OperationError` for free retries, listens to `hashchange` to reset cleanly, triggers download via `<a download>`, and revokes object URLs on cleanup.
- **`frontend/src/pages/ErrorPage.jsx`:** `NotFound` is active (`*` route). `ErrorPage` named export is **inactive**.
- **`frontend/src/services/transfers.js`:** Same-origin `fetch('/api/files' + path, { mode: 'same-origin', redirect: 'error', credentials: 'omit', cache: 'no-store' })` wrapper with HTTPS/WebCrypto check and friendly status messages (`404`, `413`, `429`, generic).
- **`frontend/src/services/fileCrypto.js`:** Full BSF1 cryptographic implementation (Chapter 7).
- **`frontend/src/styles.css` & `frontend/public/css/public.css`:** Active styles bundled into `frontend/dist/assets/index-*.css`.

### 10.2 Inactive Legacy Frontend Files (Not Routed or Imported)
The following files remain from the earlier account-based architecture and are **not** active in the current application:
- Pages: `Admin.jsx`, `AuthPage.jsx`, `Dashboard.jsx`, `Login.jsx`, `Settings.jsx`, `Signup.jsx`, `Waiting.jsx`, and the `ErrorPage` export in `ErrorPage.jsx`.
- Service: `frontend/src/services/api.js` (uses `credentials: 'include'` and `VITE_API_BASE_URL` for legacy session APIs).
- CSS / Assets: `public/css/{admin,auth,dashboard}.css`, `public/assets/icons/settings.svg`, and unreferenced PNGs (`collaborative-file-sharing-scene.png`, `friendly-file-sharing-collaboration.png`, `friendly-file-sharing-collaboration-1.png`).

---

## Chapter 11: API Documentation

| Method | Endpoint | Auth | Rate Limit | Success | Purpose |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/health` | None | None | `200 {"status":"ok"}` | DB connectivity probe (`SELECT 1`) |
| `POST` | `/api/files` | Bearer `AT` | `10/min` | `201 {"fileId":"<uuid>"}` | Store encrypted `BSF1` package (`<= 50 MiB`) |
| `GET` | `/api/files/:fileId` | None | `60/min` | `200 {available, cryptoVersion, packageVersion, salt, argon2id, expiresAt}` | Availability & public crypto metadata |
| `POST` | `/api/files/:fileId/reservations` | Bearer `AT` | `60/min` | `201 {"reservationId":"<uuid>"}` | Reserve one slot for `60 s` |
| `POST` | `/api/files/:fileId/download` | Bearer `AT` + `X-Reservation-Id` | `60/min` | `200` raw `BSF1` bytes | Consume slot & download envelope |

**Key Policies:** HTTPS required (`400`); `Cache-Control: no-store`; query strings & `Content-Disposition` request headers rejected (`400`); upload requires exact `Content-Type: application/octet-stream` (`415`); all authorization, missing, expired, exhausted, and invalid-UUID failures return identical `404 {"error":"File unavailable."}`.

*Full header specs, validation rules, HTTP examples, and Postman mapping: see [ByteSafe_API_Reference.md](ByteSafe_API_Reference.md).*

---

## Chapter 12: File Lifecycle and Download Management

### 12.1 State-Transition Diagram (Actual Database States)

```mermaid
stateDiagram-v2
    [*] --> active : POST /api/files\n(consumed=0, max=1..10)
    active --> active : startDownload()\n(consumed + 1 < max)
    active --> exhausted : startDownload()\n(consumed + 1 == max)
    active --> delete_pending : expires_at <= now\nAND no active streaming
    exhausted --> delete_pending : no active streaming
    delete_pending --> [*] : DELETE bytesafe_files\n(ON DELETE CASCADE reservations)
```

```mermaid
stateDiagram-v2
    [*] --> reserved : POST /reservations\n(lease = min(file.expires_at, now+60s))
    reserved --> expired : 60s lease passed\n(sweep)
    reserved --> streaming : POST /download\n(lease = now+10m, consumed+1)
    streaming --> completed : pipeline finished
    streaming --> cancelled : pipeline error / 9m abort
    streaming --> expired : 10m lease passed\n(crash recovery sweep)
```

### 12.2 Reserved vs. Consumed Downloads & Timeouts
- **Reserved (`reserved`):** Temporarily holds 1 slot for **`60 seconds`** (clamped to `file.expires_at`). Does **not** increment `consumed_downloads`. If unstarted at expiry, the slot is immediately ignored in availability/reservation queries even before `sweep()` runs.
- **Consumed (`streaming`):** Committed atomically immediately before bytes are sent. Increments `consumed_downloads` permanently — even if the client disconnects afterward or mistypes the passcode during browser decryption.
- **Timeout Values:**
  - Reservation hold lease: **`60 seconds`**.
  - Express response stream abort (`AbortSignal.timeout`): **`9 minutes`**.
  - Database streaming crash-recovery lease: **`10 minutes`** (gives a 1-minute buffer past the 9-minute server timeout; intentionally not clamped to `file.expires_at` so started downloads can finish).
  - Periodic background cleanup (`runCleanup`): every **`60 seconds`** (plus immediate invocation after every transfer finishes and on server startup).
- **Concurrency:** Handled via InnoDB `SELECT ... FOR UPDATE` row locking in `lockAuthorizedFile()`. Two simultaneous final-slot reservation requests serialize on the file row; exactly one succeeds (`201`) and the other receives `404`. Replaying the same `reservationId` concurrently yields one `200` and one `404`.

---

## Chapter 13: Security Architecture and Threat Analysis

### 13.1 Threat-to-Control Mapping Table

| Threat | Security Control | How It Works | Where Implemented | Limitations |
| --- | --- | --- | --- | --- |
| **Server/DB plaintext exposure** | Client-side `AES-256-GCM` | Encrypts file + name + ext + MIME before upload | `fileCrypto.js` (`sealFile`) | Compromised web server serving malicious JS could steal plaintext/keys |
| **Unauthorized retrieval** | Bearer `AT` + `SHA-256` + `timingSafeEqual` | Derived via HKDF from `#SS`; only digest stored | `authorization.js`, `downloads.js` | Anyone possessing both link (`#SS`) and passcode can retrieve & decrypt |
| **Token theft via logs / Referer** | URL fragment + `history.replaceState` + `no-referrer` + no query strings | `#SS` never leaves browser in HTTP requests | `Share.jsx`, `index.html`, `routes/files.js` | Screen-sharing or shoulder-surfing before fragment strip |
| **Offline passcode brute force** | `Argon2id` (`64 MiB`, `t=3`, `p=1`) + `PK \|\| SS` | Memory-hard KDF combined with 256-bit `SS` | `fileCrypto.js` (`fileKey`) | Weak user passcodes remain vulnerable if `#SS` leaks |
| **Ciphertext / header tampering** | `AES-256-GCM` (`128b` tag, AAD `'BSF1'`) + inner `SHA-256` | Fails closed with `OperationError` on any 1-bit change | `fileCrypto.js` (`openFile`) | Cannot prevent DoS destruction of stored ciphertext by a compromised DB |
| **Algorithm downgrade** | Exact version & Argon2id parameter lock | `readSalt()` rejects any deviation from v1 profile | `fileCrypto.js` (`readSalt`) | Requires code update to rotate crypto parameters |
| **File ID enumeration / oracle** | UUIDv4 + generic `404` responses | Bad ID, bad token, expired, exhausted all return `404 {"error":"File unavailable."}` | `authorization.js`, `controllers/files.js` | `GET /api/files/:id` does reveal `available` boolean if caller knows the UUIDv4 |
| **Download-limit race conditions** | InnoDB transaction + `FOR UPDATE` | Serializes concurrent reservations & consumption | `services/downloads.js` | Assumes MySQL transactional integrity |
| **Reservation replay** | Single-use state transition | `WHERE status='reserved' AND expires_at > now` prevents double start | `services/downloads.js` (`startDownload`) | Interrupted transfer post-commit still consumes slot |
| **Expired-link access** | Server UTC check on every query | `UTC_TIMESTAMP(3)` enforced in metadata, reserve, start | `models/files.js`, `downloads.js` | Already-started transfers may finish within 10-min lease |
| **Network interception** | HTTPS gate + Helmet + TLS MySQL | Rejects `!req.secure` (`400`); TLS for remote DB | `app.js`, `server.js`, `config/database.js` | Local self-signed cert requires user trust; proxy misconfig weakens `TRUST_PROXY` |
| **XSS / Clickjacking / Active content** | Helmet CSP + forced `octet-stream` Blob + filename sanitization | Blocks inline scripts, framing, form posts; strips `/\`, controls, BiDi chars | `app.js`, `fileCrypto.js` | CSP allows `'wasm-unsafe-eval'` for Argon2id WASM |
| **DoS / Upload abuse** | `express-rate-limit` + `50 MiB` cap + `inflate: false` + 9m abort | `10/min` uploads, `60/min` attempts per IP | `routes/files.js`, `controllers/files.js` | In-memory limiter resets on restart; 50 MiB RAM buffering per concurrent transfer |
| **Browser cache / disk residue** | `Cache-Control: no-store` + `credentials: 'omit'` + `URL.revokeObjectURL` | Discourages caching of envelopes & object URLs | `app.js`, `transfers.js`, `Share.jsx` | JS/WASM memory cannot be guaranteed zeroed |
| **Unintended secret storage** | Raw `AT` zeroed (`token.fill(0)`) + `.gitignore` | Prevents raw bearer token persisting in memory/Git | `authorization.js`, `.gitignore` | `mysql2` logs/errors mitigated by generic startup message only |

---

## Chapter 14: Testing and Security Verification

ByteSafe includes **11 automated integration/interoperability tests** (`backend/tests/files.js`) running against an isolated **MySQL 8.4.x** instance (`mysql-memory-server`) and an **8-request Postman collection** (`backend/postman/ByteSafe.postman_collection.json`).

**Current Session Verification Status (Strictly Separated):**
- **Automated suite (`npm.cmd test`):** *Pending execution* — `mysql-memory-server` binary is not cached in this environment, so tests are **not** marked passed. Covers static routing/CSP (`T-01`), bidirectional browser/Node BSF1 interop (`T-02`), zero-knowledge DB verification (`T-03`), tampering/wrong keys (`T-04`), input/HTTP rejection (`T-05`), bad token/reservation (`T-06`), 12-way concurrency & replay (`T-07`), reservation expiry (`T-08`), disconnect before start (`T-09`), exhaustion & active-stream retention (`T-10`), and cleanup recovery (`T-11`).
- **Session Checks Executed Directly:** Frontend `npm ci` (`0` vulnerabilities), backend `npm ci` (`0` vulnerabilities), `vite build` (`397 ms`), OpenSSL localhost cert generation, Railway MySQL TLS connectivity (`MySQL 9.7.4`), local MySQL CA mismatch diagnostics, and `sample.bsf` header inspection (`219 B`, `BSF1`).
- **Historical Docs (`docs/PHASE_1–4A`):** Record up to `70/70` passing tests for the **superseded** JSON-registry/EJS architecture and do **not** verify the current React/MySQL/BSF1 codebase.

*Full test-case matrix and coverage gaps: see [ByteSafe_Testing_and_Verification.md](ByteSafe_Testing_and_Verification.md).*

---

## Chapter 15: Installation and Execution Guide

Quick summary (Windows PowerShell; Node.js `>=22.18.0`):

```powershell
# 1. Install dependencies & build frontend (repo root)
npm.cmd --prefix frontend ci
npm.cmd --prefix frontend run build
Set-Location backend
npm.cmd ci

# 2. Generate self-signed local HTTPS certs (once per machine, inside backend/)
& 'C:/Program Files/Git/usr/bin/openssl.exe' req -x509 -newkey rsa:2048 -nodes `
  -keyout localhost-key.pem -out localhost-cert.pem -days 90 `
  -subj '/CN=localhost' -addext 'subjectAltName=DNS:localhost,IP:127.0.0.1'

# 3. Run in one of three database modes (inside backend/)
npm.cmd run postman   # Temporary MySQL 8.4 (zero DB setup)
npm.cmd run local     # Local MySQL 8 (requires backend/.env.local + mysql-local-ca.pem if caching_sha2_password)
npm.cmd run railway   # Shared Railway MySQL (requires backend/.env + mysql-ca.pem)
```

Open `https://127.0.0.1:4000/` and verify `https://127.0.0.1:4000/health` returns `{"status":"ok"}`.

*Complete environment reference, local MySQL CA copy instructions, Postman setup, dev proxy workflow, and troubleshooting table: see [ByteSafe_Installation_Guide.md](ByteSafe_Installation_Guide.md).*

---

## Chapter 16: Project Structure

```text
ByteSafe-Project-1/
├── .gitattributes                         # LF line-ending normalization
├── .gitignore                             # Ignores node_modules, dist, .env*, *.pem, *.key
├── README.md                              # Root quick-start guide (current architecture)
├── .env                                   # [LOCAL/GITIGNORED] Legacy root env (unused by backend)
├── backend/
│   ├── .env / .env.local                  # [LOCAL/GITIGNORED] Railway / Local MySQL config
│   ├── .env.example                       # Environment template (MYSQL_*, PORT, TLS_*, TRUST_PROXY)
│   ├── .gitignore                         # Ignores .env*, *.pem, *.key, node_modules/
│   ├── localhost-cert.pem / key.pem       # [LOCAL/GITIGNORED] Generated self-signed HTTPS certs
│   ├── mysql-ca.pem                       # [LOCAL/GITIGNORED] Railway MySQL CA cert
│   ├── package.json / package-lock.json   # Backend dependencies & npm scripts
│   ├── README.md                          # Backend guide, TLS/DB setup, v1 spec
│   ├── database/
│   │   └── schema.sql                     # Active MySQL schema (bytesafe_files, bytesafe_reservations)
│   ├── postman/
│   │   ├── ByteSafe.postman_collection.json # 8-request ordered API test collection
│   │   └── sample.bsf                     # 219-byte BSF1 disposable test fixture
│   ├── src/                               # ACTIVE BACKEND SOURCE (10 files, 395 lines)
│   │   ├── app.js                         # Express 5 app factory, Helmet, HTTPS gate, /health
│   │   ├── server.js                      # Entry point, HTTP/HTTPS listener, cleanup timer
│   │   ├── config/database.js             # mysql2 pool, conditional TLS, schema init, transaction()
│   │   ├── controllers/files.js           # upload, metadata, reserve, download handlers
│   │   ├── middleware/authorization.js    # UUIDv4 regex, unavailable(404), readToken()
│   │   ├── models/files.js                # saveFile(), getMetadata()
│   │   ├── routes/files.js                # /api/files routes, rate limits, request hygiene
│   │   ├── routes/transfer.js             # Serves /assets and SPA index.html
│   │   └── services/
│   │       ├── cleanup.js                 # deleteFinishedFiles(), sweep()
│   │       └── downloads.js               # lockAuthorizedFile(), reserve/start/finishDownload()
│   ├── test-support/
│   │   ├── client.js                      # Independent Node.js BSF1 reference crypto client
│   │   └── postman.js                     # Launches backend with disposable MySQL 8.4
│   └── tests/
│       └── files.js                       # 11 automated integration & crypto tests
├── frontend/
│   ├── index.html                         # HTML shell with no-referrer meta
│   ├── package.json / package-lock.json   # React 19, Vite 8, hash-wasm dependencies
│   ├── vite.config.js                     # Vite HTTPS dev server & /api proxy to :4000
│   ├── dist/                              # [BUILD OUTPUT/GITIGNORED] Production bundle served by Express
│   ├── public/
│   │   ├── assets/
│   │   │   ├── icons/settings.svg         # [INACTIVE/LEGACY]
│   │   │   └── images/
│   │   │       ├── bytesafe.svg                           # [ACTIVE] Favicon
│   │   │       ├── hero-paper-planes.png                  # [ACTIVE] Hero background
│   │   │       ├── collaborative-teamwork-file-sharing.png # [ACTIVE] CTA graphic
│   │   │       ├── collaborative-file-sharing-scene.png   # [INACTIVE/LEGACY]
│   │   │       ├── friendly-file-sharing-collaboration.png # [INACTIVE/LEGACY]
│   │   │       └── friendly-file-sharing-collaboration-1.png # [INACTIVE/LEGACY]
│   │   └── css/
│   │       ├── public.css                 # [ACTIVE] Imported by src/styles.css
│   │       ├── admin.css                  # [INACTIVE/LEGACY]
│   │       ├── auth.css                   # [INACTIVE/LEGACY]
│   │       └── dashboard.css              # [INACTIVE/LEGACY]
│   └── src/
│       ├── main.jsx                       # [ACTIVE] React entry point
│       ├── App.jsx                        # [ACTIVE] Router (/, /download, /download/:fileId, *)
│       ├── styles.css                     # [ACTIVE] Transfer form & layout overrides
│       ├── pages/
│       │   ├── Home.jsx                   # [ACTIVE] Landing page & transfer tabs
│       │   ├── UploadForm.jsx             # [ACTIVE] Sender encryption & upload UI
│       │   ├── Share.jsx                  # [ACTIVE] Receiver check, download & decrypt UI
│       │   ├── ErrorPage.jsx              # [MIXED] NotFound active; ErrorPage export inactive
│       │   ├── Admin.jsx                  # [INACTIVE/LEGACY]
│       │   ├── AuthPage.jsx               # [INACTIVE/LEGACY]
│       │   ├── Dashboard.jsx              # [INACTIVE/LEGACY]
│       │   ├── Login.jsx                  # [INACTIVE/LEGACY]
│       │   ├── Settings.jsx               # [INACTIVE/LEGACY]
│       │   ├── Signup.jsx                 # [INACTIVE/LEGACY]
│       │   └── Waiting.jsx                # [INACTIVE/LEGACY]
│       └── services/
│           ├── fileCrypto.js              # [ACTIVE] BSF1 Argon2id + HKDF + AES-256-GCM
│           ├── transfers.js               # [ACTIVE] Same-origin /api/files client
│           └── api.js                     # [INACTIVE/LEGACY] Session-based fetch helper
├── docs/                                  # [LEGACY] Historical Phase 1–4A reports (pre-90b9d38)
└── documentation/                         # [NEW] Complete current technical documentation suite
```

---

## Chapter 17: Limitations and Future Enhancements

### 17.1 Current Limitations
- **Implementation Limitations:**
  - Single-file transfers only (no multi-file/folder archive encryption).
  - No minimum passcode strength/length check beyond HTML `required`.
  - `sealFile()` does not pre-check the `65,536`-byte metadata JSON cap enforced by `openFile()`.
  - `bytesafe_files` is deleted via `DELETE` SQL; provider backups follow the host's retention policy.
  - Legacy inactive React pages/assets remain in `frontend/`, and Vite copies `public/assets/*` into `dist/assets/`.
  - `hash-wasm` is listed as a backend runtime dependency despite only being used in `test-support/client.js`.
- **Deployment Limitations:**
  - Default loopback links (`127.0.0.1:4000`) do not work across separate devices without shared hosting or mirrored setups with a shared MySQL DB.
  - Local MySQL 8 with `caching_sha2_password` requires an elevated copy of `ca.pem` into `backend/mysql-local-ca.pem`.
  - `database.js` uses `{ verifyIdentity: true }` (a non-standard Node TLS option) when `caFile` is unset for remote MySQL; hostname/CA verification relies on Node's defaults (`rejectUnauthorized: true`).
- **Security Limitations:**
  - Wrong-passcode attempts still consume one download slot on the initial download (subsequent retries in the same tab are free).
  - Web-app trust model: a compromised server could deliver modified JavaScript capturing passcodes or `SS`.
  - No Subresource Integrity (SRI) or sender-side revocation mechanism.
  - In-memory `express-rate-limit` counters do not share state across multiple server instances and reset on restart.
- **Performance Limitations:**
  - Both uploads and downloads buffer the full envelope (up to `50 MiB`) in Node.js heap/Buffer memory (`express.raw` and `SELECT encrypted_package`). High concurrent 50 MiB transfers could exhaust server memory.

### 17.2 Proposed Future Enhancements *(Not Implemented)*
1. **True Streaming / Chunked Encryption:** Encrypt files in fixed chunks (e.g., 1 MiB AES-GCM frames with chunk indices) and stream directly to object storage (S3/R2) to support larger files with minimal RAM.
2. **Passcode Strength Enforcement:** Add client-side minimum length guidance/validation and an offline strength estimator (e.g., `zxcvbn`).
3. **Shared Rate-Limit Store:** Back `express-rate-limit` with Redis or MySQL for horizontally scaled deployments.
4. **Sender Revocation Token:** Issue a separate HKDF-derived deletion token allowing senders to delete shares before expiry.
5. **Cleanup of Legacy Files:** Remove unrouted React pages, unused CSS/images, and unused backend `hash-wasm` dependency (or move it to `devDependencies`).
6. **Automated Browser E2E & CI Pipeline:** Run `npm.cmd test`, Playwright E2E checks, `413`/`429` boundary tests, and dependency audits in GitHub Actions.
7. **Database TLS Configuration Fix:** Replace `{ verifyIdentity: true }` in `config/database.js` with explicit standard Node TLS options (`{ rejectUnauthorized: true, minVersion: 'TLSv1.2' }`).

---

## Chapter 18: Conclusion

ByteSafe demonstrates a clean, practical, and well-engineered approach to **zero-knowledge file sharing**. By combining modern browser cryptography (**Argon2id v19**, **HKDF-SHA256**, **AES-256-GCM** with AAD, and **SHA-256** verification) with a lean, strictly hardened **Express 5 + MySQL 8/9** backend (**395 lines** of active server code), the project achieves strong confidentiality, tamper resistance, split-knowledge access control, race-free download limits, and automatic cleanup — all without requiring user accounts or trusting the server with plaintext data or filenames.

Beyond its core security design, the repository illustrates thoughtful defensive engineering across HTTP hygiene (generic `404` responses, disabled caching, query-string rejection, strict CSP), browser privacy (URL fragment stripping, `no-referrer`, filename BiDi sanitization, forced `octet-stream` blobs), and transactional integrity (`SELECT ... FOR UPDATE`, single-use reservation leases, cascading cleanup). Addressing the documented limitations — particularly streaming storage for larger files, passcode strength validation, legacy file cleanup, and automated CI test execution — provides a clear roadmap toward a production-ready deployment.

---

## Supporting Documentation Index

- [ByteSafe_System_Architecture.md](ByteSafe_System_Architecture.md) — Detailed architecture, dependency map, request pipeline, and deployment modes.
- [ByteSafe_Cryptographic_Architecture.md](ByteSafe_Cryptographic_Architecture.md) — Deep-dive BSF1 specification, key hierarchy, and line-by-line walkthrough.
- [ByteSafe_API_Reference.md](ByteSafe_API_Reference.md) — Complete HTTP endpoint contracts, headers, examples, and Postman mapping.
- [ByteSafe_Testing_and_Verification.md](ByteSafe_Testing_and_Verification.md) — Automated test suite matrix, session verification checks, historical docs, and gaps.
- [ByteSafe_Installation_Guide.md](ByteSafe_Installation_Guide.md) — Setup, TLS generation, environment configuration, execution modes, and troubleshooting.

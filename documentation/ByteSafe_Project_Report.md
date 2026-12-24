# ByteSafe — Master Project Report

---

## 1. Cover Page

| Field | Details |
| --- | --- |
| **Project Title** | **ByteSafe: Client-Side Encrypted, Link-and-Passcode File Sharing System** |
| **Document Type** | Complete Master Technical Project Report (Standalone Edition) |
| **Repository Reference** | `ChristyFrancis99/ByteSafe-Project-1` — Commit `90b9d38` (`Connect the React transfer screens to the encrypted ByteSafe backend`) |
| **Technology Domain** | Full-Stack Web Engineering · Applied Cryptography · Application Security |
| **Core Stack** | React 19 · Vite 8 · Node.js (`>=22.18.0`) · Express 5 · MySQL 8 / 9 · Web Crypto API · `hash-wasm` (Argon2id) |
| **Report Date** | December 24, 2026 |
| **Prepared For** | Software Development / Cybersecurity Internship Submission |
| **Primary Source of Truth** | Current repository source code (verified independently against all 6 files in `documentation/` and historical records in `docs/`) |

> **Editorial & Source Integrity Note:** During preparation of this report, the six existing technical documentation files in `documentation/` and the five legacy phase reports in `docs/` were reviewed alongside the complete current source code (including `mysql2` internals). A separate file named `ByteSafe_Documentation_Validation_Report.md` was **not present** in the repository at the time of writing; therefore, an independent source-code validation pass was performed directly against the codebase, and its findings (including corrections to two earlier documentation inaccuracies) are documented in Sections 16, 18, 23, and 24. No application screenshots exist in the repository (`frontend/public/assets/images/` contains decorative UI illustrations, not screenshots), so none are fabricated here.

---

## Table of Contents

- [1. Cover Page](#1-cover-page)
- [2. Abstract / Executive Summary](#2-abstract--executive-summary)
- [3. Introduction](#3-introduction)
- [4. Problem Statement](#4-problem-statement)
- [5. Project Objectives](#5-project-objectives)
- [6. Scope of the Project](#6-scope-of-the-project)
- [7. Existing System and Its Limitations](#7-existing-system-and-its-limitations)
- [8. Proposed System](#8-proposed-system)
- [9. Technology Stack and Justification](#9-technology-stack-and-justification)
- [10. System Architecture](#10-system-architecture)
- [11. Complete Application Workflow](#11-complete-application-workflow)
- [12. Frontend Architecture and Implementation](#12-frontend-architecture-and-implementation)
- [13. Backend Architecture and Implementation](#13-backend-architecture-and-implementation)
- [14. Database Design and Schema](#14-database-design-and-schema)
- [15. File Upload and Download Lifecycle](#15-file-upload-and-download-lifecycle)
- [16. Cryptographic Architecture](#16-cryptographic-architecture)
- [17. Key Management and Encryption Workflow](#17-key-management-and-encryption-workflow)
- [18. Security Mechanisms and Threat Mitigation](#18-security-mechanisms-and-threat-mitigation)
- [19. API Architecture and Important Endpoints](#19-api-architecture-and-important-endpoints)
- [20. Installation and Configuration](#20-installation-and-configuration)
- [21. Running and Using the Application](#21-running-and-using-the-application)
- [22. Testing Methodology and Actual Results](#22-testing-methodology-and-actual-results)
- [23. Challenges Faced and Solutions](#23-challenges-faced-and-solutions)
- [24. Limitations and Known Issues](#24-limitations-and-known-issues)
- [25. Future Enhancements](#25-future-enhancements)
- [26. Conclusion](#26-conclusion)
- [27. References](#27-references)

---

## 2. Abstract / Executive Summary

**ByteSafe** is a secure, zero-account web application designed to share one file at a time using a generated link and a separate sender-chosen passcode. In plain terms, it works like locking a document inside a steel box on your own desk before handing it to a courier: the courier (the ByteSafe server and database) can deliver the box only a set number of times before a deadline, and then destroys it — but the courier **never** sees what is inside, does not know the file's real name, and does not have the key.

Technically, ByteSafe combines **browser-side authenticated encryption** (`BSF1` format powered by **Argon2id v19**, **HKDF-SHA256**, **AES-256-GCM**, and **SHA-256**) with a compact, strictly hardened **Express 5 + MySQL 8/9 InnoDB backend** (`395` lines across 10 active source files). All encryption and decryption happen inside the sender's and recipient's browsers using the native **Web Crypto API** and **WebAssembly (`hash-wasm`)**. Access authorization relies on a **split-knowledge model**: a random 32-byte *sharing secret* stays inside the URL `#` fragment (never transmitted in HTTP requests), while the sender's *passcode* travels over a separate channel. Server-side concurrency, expiry (`1 hour`, `24 hours`, or `7 days`), download limits (`1–10`), single-use download reservations (`60 s`), and automated cascading deletion are enforced atomically using MySQL transactions and row-level locking (`SELECT ... FOR UPDATE`).

This report provides a complete, standalone record of ByteSafe's architecture, engineering decisions, security controls, database design, API specification, setup guide, verified checks, honest limitations, and future roadmap. It clearly distinguishes **implemented** features from **inactive legacy artifacts** and **proposed enhancements**, and corrects two subtle technical inaccuracies identified during direct source-code validation.

---

## 3. Introduction

Sharing files online is a daily requirement for students, educators, developers, and organizations. Yet standard upload-and-share workflows require senders to trust the server operator with unencrypted copies of sensitive documents such as academic transcripts, identity records, project credentials, or private drafts.

**ByteSafe** was built as a cybersecurity-focused full-stack project demonstrating how modern web standards can shift **confidentiality trust** away from the server and onto the user's own device — without forcing either party to install desktop software or register an account.

### 3.1 Evolution of the Repository
ByteSafe progressed through two distinct architectures visible in its Git history:
1. **Legacy Phase (`85d563e`–`9b53681`, documented in `docs/PHASE_1`–`PHASE_4A`):** A traditional server-rendered Express/EJS application featuring user accounts, admin management, Multer disk uploads, CSRF-protected forms, and a JSON file registry (`uploads/shares.json`).
2. **Current Phase (`90b9d38`, source of truth for this report):** A streamlined **React 19 + Express 5 + MySQL 8/9** application implementing **zero-account client-side encryption** (`BSF1`). All active security and transfer features described in this report reflect commit `90b9d38`. Legacy source files that remain unrouted in the repository are explicitly marked as inactive.

### 3.2 Intended Audience
- **Non-technical reviewers:** Can follow the executive summary, workflow walkthroughs, and plain-language explanations of encryption, links, and expiry.
- **Technical / cybersecurity reviewers:** Can audit exact cryptographic parameters, byte layouts, SQL constraints, Express middleware ordering, concurrency guarantees, and verified source-code limitations.
- **Developers:** Can install, configure, test, and run ByteSafe in any of its three supported database modes using Sections 20–21.

---

## 4. Problem Statement

When a user shares a sensitive file through a conventional server-centric web service, several security and operational problems arise:

1. **Server-Side Plaintext Exposure:** If the server receives unencrypted files or holds the encryption keys, a server breach, misconfigured backup, or insider leak exposes every stored file.
2. **Filename and Metadata Leakage:** Even when file contents are encrypted at rest, storing original filenames (e.g., `medical-report.pdf`), extensions, or MIME types in plaintext reveals sensitive context.
3. **Single-Factor Share Links:** A standard URL copied into emails, chats, or tickets can be forwarded, logged by proxies, or leaked via browser history or HTTP `Referer` headers.
4. **Race Conditions on Download Limits:** Simple read-check-decrement logic permits simultaneous requests to bypass single-use or fixed-count limits.
5. **Indefinite File Retention:** Without strict expiry checks and automated cleanup, expired files accumulate on servers long after their intended sharing window closes.
6. **Weak Error Hygiene and Tamper Risks:** Verbose server errors can leak internal paths or file states, and unauthenticated encryption cannot reliably detect silent bit modifications or malicious header changes.

---

## 5. Project Objectives

ByteSafe was engineered to meet seven concrete objectives:

1. **Zero-Knowledge Server Storage:** Encrypt file bytes, filename, extension, MIME type, and checksum **inside the browser** before upload so the server never sees plaintext.
2. **Split-Knowledge Access:** Require both the complete share link (carrying a random secret in the URL `#` fragment) and a separate-channel passcode to decrypt the file.
3. **Tamper-Evident Authenticated Encryption:** Guarantee that wrong passcodes, wrong links, modified headers, or corrupted bytes fail closed without releasing plaintext.
4. **Strict, Race-Free Access Limits:** Enforce sender-selected download limits (`1–10`) and expiry windows (`1h`, `24h`, `7d`) atomically using database transactions and row locks.
5. **Automated Deletion:** Permanently remove expired and exhausted files and their reservations once active transfers finish or time out.
6. **Frictionless Zero-Account UX:** Enable both sender and receiver to share files over a clean, responsive HTTPS web interface without creating accounts.
7. **Defensive Web Hygiene:** Enforce HTTPS, strict Content Security Policy (CSP), rate limiting, no-cache responses, generic `404` responses, and filename sanitization.

---

## 6. Scope of the Project

### 6.1 Implemented (In Scope — Current Commit `90b9d38`)
- Single-file upload and download up to **50 MiB** (`52,428,800` bytes) after encryption.
- Browser-side `BSF1` encryption/decryption using `Argon2id v19`, `HKDF-SHA256`, `AES-256-GCM`, and `SHA-256`.
- Sender-chosen download limit (`1–10`) and expiry (`1h`, `24h` default, `7d`) computed against server UTC time.
- URL fragment secret (`#<SS>`) with automatic browser address-bar stripping (`history.replaceState`).
- Same-tab retry decryption after a wrong passcode without consuming an extra download slot.
- Transactional single-use download reservations (`60 s` lease) and streaming crash-recovery leases (`10 min`).
- Automatic cleanup on startup, after each transfer, and every `60` seconds.
- HTTPS-only enforcement, Helmet security headers, rate limiting (`10/min` uploads, `60/min` attempts), and generic error responses.
- Automated Node.js + MySQL 8.4 integration/interoperability test suite (`backend/tests/files.js`) and an 8-request Postman collection.

### 6.2 Partially Implemented / Operational Trade-offs
- **In-memory payload buffering:** Works reliably for files ≤50 MiB, though both upload and download buffer the full `LONGBLOB` in Node.js memory per concurrent transfer.
- **Rate limiting:** Implemented per IP using an in-memory store, which resets on server restart and is not shared across multiple server instances.
- **Passcode input:** Required in the HTML form (`required`), but no minimum length or entropy policy is enforced.

### 6.3 Out of Scope (Not Implemented in Current Version)
- User accounts, login/signup flows, team workspaces, or admin dashboards (legacy React pages exist unrouted in the repo).
- Multi-file / folder archive uploads or resumable chunked uploads >50 MiB.
- Server-side file previews or virus scanning (infeasible when content is end-to-end encrypted).
- Sender-initiated manual revocation of an active link prior to expiry/exhaustion.

---

## 7. Existing System and Its Limitations

Before evaluating ByteSafe's current design, it is useful to understand the limitations of both (a) typical server-side file-sharing tools and (b) ByteSafe's **own earlier phase** (`docs/PHASE_1`–`PHASE_4A`):

| Aspect | Earlier ByteSafe Phase (Legacy) | Limitation |
| --- | --- | --- |
| **Storage Confidentiality** | Unencrypted files written to disk via Multer | Server compromise or disk access exposed raw files and original names |
| **Metadata Storage** | Plaintext JSON registry (`uploads/shares.json`) | Original filename, display name, and description stored unencrypted |
| **Concurrency** | Single-process synchronous file rename | No cross-process locking; unsafe for multi-instance deployment |
| **Account Requirement** | Session login + admin approval required | Higher friction; retained personal account data (`users` table) |
| **Automatic Deletion** | Expired files retained on disk indefinitely | Manual cleanup required; stale sensitive files lingered |
| **Historical Audit Findings** | Phase 4 identified F1 (dev path disclosure) and F2 (stale attachment headers); resolved in Phase 4A | Superseded entirely by the zero-knowledge rewrite in `90b9d38` |

---

## 8. Proposed System

The current ByteSafe architecture directly addresses every limitation above by adopting **client-side authenticated encryption ("Option B" in `backend/README.md`)** backed by transactional MySQL storage:

- **Zero-Account Transfer UI:** Senders and receivers interact through just two active pages: `Home` (`/`) and `Share` (`/download` or `/download/:fileId`).
- **Cryptographic Separation:** Encryption happens exclusively in the browser (`frontend/src/services/fileCrypto.js`). The server receives only an opaque `BSF1` binary envelope, a random 16-byte salt, and a `SHA-256` hash of a derived bearer access token (`AT`).
- **Transactional Reliability:** MySQL InnoDB replaces the JSON registry file, enabling ACID transactions, row-level locks (`FOR UPDATE`), `CHECK` constraints, and `ON DELETE CASCADE` deletion across one or more server instances.
- **Fail-Closed Security Posture:** Invalid IDs, wrong tokens, expired files, exhausted quotas, and invalid reservations all return the exact same generic `404 {"error":"File unavailable."}` response so attackers cannot probe file states.

### Feature Implementation Status Matrix

| Capability | Status | Evidence |
| --- | --- | --- |
| Client-side `BSF1` encryption & decryption | **Implemented** | `frontend/src/services/fileCrypto.js` |
| Passcode-based `Argon2id` + `HKDF` key derivation | **Implemented** | `fileCrypto.js`, `backend/test-support/client.js` |
| Link fragment stripping & `no-referrer` | **Implemented** | `Share.jsx`, `frontend/index.html` |
| Download limits (`1–10`) & expiry (`1h`/`24h`/`7d`) | **Implemented** | `UploadForm.jsx`, `controllers/files.js`, `schema.sql` |
| Single-use reservation & race-free locking | **Implemented** | `backend/src/services/downloads.js` |
| Same-tab wrong-passcode retry | **Implemented** | `Share.jsx` (`encrypted` state retention) |
| Automatic cleanup & cascading deletion | **Implemented** | `backend/src/services/cleanup.js` |
| Passcode strength / minimum length check | **Not Implemented** | HTML `required` only in `UploadForm.jsx` |
| Client-side `64 KiB` metadata length check on upload | **Not Implemented** | Enforced only on decryption in `openFile()` |
| Sender manual revocation endpoint | **Not Implemented** | No `DELETE` API route exists |
| Distributed (multi-instance) rate limiting | **Planned (Proposed)** | Currently in-memory `express-rate-limit` |
| Chunked streaming encryption (>50 MiB) | **Planned (Proposed)** | Currently buffers ≤50 MiB in RAM |
| User accounts, admin panel, team settings | **Inactive Legacy Code** | Unrouted pages remain in `frontend/src/pages/` |

---

## 9. Technology Stack and Justification

All versions below are verified directly from `backend/package.json`, `backend/package-lock.json`, `frontend/package.json`, and `frontend/package-lock.json`.

| Technology | Version (Spec / Locked) | Role | Why Chosen |
| --- | --- | --- | --- |
| **Node.js** | `>=22.18.0` (verified `v24.13.0`) | Server runtime | Built-in `node:crypto`, `node:test`, native `--env-file` support without extra packages |
| **React** | `19.3.1` | Frontend UI | Declarative UI state for upload, progress, link stripping, and retry-safe decryption |
| **React DOM** | `19.3.1` | Browser rendering | Standard React browser runtime |
| **React Router DOM** | `7.18.8` | Client routing | Clean SPA routes (`/`, `/download`, `/download/:fileId`, `*`) |
| **Vite** | `8.4.4` | Build tool & dev proxy | Fast builds (`397 ms` in this workspace) and HTTPS dev server proxying `/api` to `:4000` |
| **@vitejs/plugin-react** | `6.3.1` | Vite React integration | JSX compilation and Fast Refresh |
| **Express.js** | `^5.1.0` / `5.3.0` | Backend HTTP/HTTPS server | Express 5 catches rejected async route promises natively, simplifying error handling |
| **MySQL (InnoDB)** | `8.0+` / `8.4.x` (tests) / `9.7.4` (Railway) | Database | ACID transactions, `SELECT ... FOR UPDATE`, `LONGBLOB`, `CHECK`, `ON DELETE CASCADE` |
| **mysql2** | `^3.26.6` / `3.27.0` | MySQL driver | Promise API, parameterized queries (SQLi prevention), native TLS + `verifyIdentity` |
| **Helmet** | `^9.0.0` / `9.0.0` | Security headers | Hardened HTTP headers and configurable CSP out of the box |
| **express-rate-limit** | `^8.7.6` / `8.7.6` | Abuse protection | Lightweight per-IP rate limiting (`10/min` uploads, `60/min` attempts) |
| **hash-wasm** | `4.13.0` (FE) / `^4.12.0` (`4.13.0` BE)* | **Argon2id** WASM | Web Crypto lacks Argon2id; WebAssembly provides fast memory-hard KDF in browsers |
| **Web Crypto API** | Browser built-in (`crypto.subtle`) | Native cryptography | Hardware-accelerated `AES-256-GCM`, `HKDF-SHA256`, `SHA-256`, and CSPRNG |
| **mysql-memory-server** | `^1.18.0` / `1.18.0` *(dev)* | Ephemeral MySQL `8.4.x` | Isolated automated tests and zero-setup Postman demo without manual DB install |

*\*`hash-wasm` is listed under `dependencies` in `backend/package.json`, although only `backend/test-support/client.js` (not `backend/src/`) imports it.*

**Key Plain-Language Concept — What is WebAssembly (`hash-wasm`)?**  
WebAssembly (WASM) allows high-speed compiled code to run safely inside a web browser. Because standard browser JavaScript cryptography (`Web Crypto API`) does not yet include the **Argon2id** password-hashing algorithm, ByteSafe uses `hash-wasm` to run Argon2id locally inside the browser sandbox — which is also why ByteSafe's Content Security Policy explicitly permits `'wasm-unsafe-eval'`.

---

## 10. System Architecture

ByteSafe uses a **three-tier, zero-knowledge architecture**:
1. **Presentation & Cryptography Tier (Browser / React SPA):** Handles UI, file packaging, key derivation, encryption, decryption, integrity checks, and filename sanitization.
2. **Application & Enforcement Tier (Node.js / Express 5):** Serves the built SPA and REST API, enforces HTTPS, rate limits, request hygiene, Bearer-token digest verification, download leases, and scheduled cleanup.
3. **Persistence Tier (MySQL InnoDB):** Stores opaque `BSF1` envelopes (`LONGBLOB`), cryptographic parameters, token hashes, download counters, reservations, and UTC timestamps.

### 10.1 Overall System Architecture Diagram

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

    subgraph Server["Express 5 Server (backend/src/)"]
        TLS["HTTPS Listener (127.0.0.1:4000)\nor HTTP behind TRUST_PROXY"]
        App["app.js\nHelmet CSP, no-store, HTTPS Gate"]
        SPA["routes/transfer.js\nServes frontend/dist"]
        API["routes/files.js\nRate Limits & Validation"]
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

    subgraph DB["MySQL 8 / 9 (InnoDB)"]
        TFiles[("bytesafe_files\nBSF1 LONGBLOB + Metadata")]
        TRes[("bytesafe_reservations\nSingle-use Slot Leases")]
        TFiles -->|"ON DELETE CASCADE"| TRes
    end

    SAPI -->|"HTTPS POST /api/files\nBSF1 + Bearer AT"| TLS
    RAPI -->|"HTTPS GET/POST /api/files/:id/*\nBearer AT + X-Reservation-Id"| TLS
    Sender -.->|"Share URL with #SS"| Receiver
    Sender -.->|"Passcode (separate channel)"| Receiver
    DBCfg -->|"mysql2/promise (TLS)"| DB
```

### 10.2 Frontend–Backend–Database Interaction Diagram

```mermaid
flowchart LR
    FE["React SPA\n(Home / Share)"] -->|"1. Encrypt locally\n(no plaintext sent)"| FE
    FE -->|"2. Same-origin HTTPS\nfetch (credentials: omit)"| BE["Express 5 API\n(/api/files/*)"]
    BE -->|"3. Validate headers,\nrate limits & token hash"| BE
    BE -->|"4. Prepared SQL +\nFOR UPDATE Tx"| DB[("MySQL InnoDB\n(bytesafe_files &\nbytesafe_reservations)")]
    DB -->|"5. Envelope / Metadata /\nReservation state"| BE
    BE -->|"6. JSON or raw BSF1\n(Cache-Control: no-store)"| FE
    FE -->|"7. Decrypt, verify SHA-256\n& sanitize filename"| FE
```

### 10.3 Deployment Topologies

```mermaid
flowchart TB
    subgraph Mode1["Single-Origin Local / Demo (Default)"]
        U1["Browser\nhttps://127.0.0.1:4000"] --> E1["Express 5 (TLS)\nlocalhost-cert.pem / key.pem"]
        E1 --> D1[("Temp MySQL 8.4 (postman)\nOR Local MySQL 8 (.env.local)\nOR Railway MySQL (.env)")]
    end

    subgraph Mode2["Live Frontend Development"]
        U2["Browser\nhttps://127.0.0.1:5173"] --> V2["Vite Dev Server (HTTPS)\nProxies /api -> :4000"]
        V2 --> E2["Express 5 (TLS :4000)"] --> D2[("MySQL")]
    end

    subgraph Mode3["Reverse-Proxied Deployment (TRUST_PROXY set)"]
        U3["Users\nhttps://bytesafe.example"] --> P3["Trusted TLS Terminator\nSets X-Forwarded-Proto: https"]
        P3 --> E3["Express 5 (HTTP 0.0.0.0:PORT)"] --> D3[("Managed MySQL 8/9\n(TLS + CA cert)")]
    end
```

---

## 11. Complete Application Workflow

### 11.1 File Upload (Sender) Workflow Diagram

```mermaid
sequenceDiagram
    actor Sender
    participant UI as UploadForm.jsx
    participant Crypto as fileCrypto.js
    participant API as Express (/api/files)
    participant DB as MySQL (bytesafe_files)

    Sender->>UI: 1. Choose file (<=50 MiB), passcode, limit (1-10), expiry (1h/24h/7d)
    UI->>Crypto: 2. sealFile(file, passcode)
    Crypto->>Crypto: SHA-256(bytes), pack [uint32BE len][JSON][bytes]
    Crypto->>Crypto: CSPRNG: SS (32B), salt (16B), iv (12B)
    Crypto->>Crypto: Argon2id(passcode, salt) -> PK; HKDF(PK||SS) -> K_file
    Crypto->>Crypto: AES-256-GCM encrypt (AAD='BSF1', 128-bit tag)
    Crypto-->>UI: { envelope (BSF1), secret (SS), salt }
    UI->>Crypto: 3. accessToken(SS) = HKDF(SS, 'bytesafe-download-auth-v1')
    UI->>API: 4. POST /api/files (Bearer AT, Salt, Limit, Expiry, BSF1 body)
    API->>API: 5. HTTPS, rate limit, header/BSF1 validation, SHA-256(AT) & zero AT
    API->>DB: 6. INSERT UUIDv4, LONGBLOB, token_hash, salt, UTC expiry
    DB-->>API: Row inserted
    API-->>UI: 7. 201 { fileId }
    UI-->>Sender: 8. Display origin/download/<fileId>#<base64url(SS)>
    Sender-->>Sender: 9. Copy full link & send passcode over a separate channel
```

**Plain-language note:** Notice step 8 — the `#<SS>` secret after the `#` symbol stays on the sender's device and is copied into the link; the server only ever saw `AT` (a one-way derivation of `SS`), never `SS` itself and never the passcode.

### 11.2 File Download & Decryption (Receiver) Workflow Diagram

```mermaid
sequenceDiagram
    actor Receiver
    participant UI as Share.jsx
    participant Crypto as fileCrypto.js
    participant API as Express (/api/files)
    participant DB as MySQL

    Receiver->>UI: 1. Open /download/<fileId>#<SS> (or paste link)
    UI->>UI: 2. Strip #SS via history.replaceState; validate URL & SS (32B)
    UI->>API: 3. GET /api/files/<fileId> (no auth, no quota spent)
    API->>DB: 4. Check status='active' & expires_at > UTC_TIMESTAMP(3)
    DB-->>API: Public metadata + availability boolean
    API-->>UI: 5. 200 { available, cryptoVersion, packageVersion, salt, argon2id, expiresAt }
    UI->>Crypto: 6. readSalt() enforces exact v1 + Argon2id profile
    Receiver->>UI: 7. Enter passcode & click Decrypt & download
    UI->>Crypto: 8. Derive AT = HKDF(SS, 'bytesafe-download-auth-v1')
    UI->>API: 9. POST /api/files/<fileId>/reservations (Bearer AT)
    API->>DB: 10. TX + FOR UPDATE + timingSafeEqual + INSERT reserved (60s)
    DB-->>API: reservationId
    API-->>UI: 11. 201 { reservationId }
    UI->>API: 12. POST /api/files/<fileId>/download (Bearer AT, X-Reservation-Id)
    API->>DB: 13. TX + FOR UPDATE: status='streaming' (+10m), consumed_downloads+1
    DB-->>API: encrypted_package LONGBLOB
    API-->>UI: 14. 200 application/octet-stream (BSF1, no-store)
    API->>DB: 15. finally: mark completed/cancelled -> deleteFinishedFiles()
    UI->>Crypto: 16. openFile(): Argon2id -> HKDF -> AES-256-GCM -> JSON -> SHA-256 -> sanitize
    alt Wrong passcode or tampered bytes
        Crypto-->>UI: OperationError (encrypted bytes kept in tab for free retry)
    else Valid decryption & checksum
        Crypto-->>UI: 17. { sanitizedName, Blob(octet-stream) }
        UI-->>Receiver: Trigger browser save & revoke object URL on cleanup
    end
```

---

## 12. Frontend Architecture and Implementation

The frontend (`frontend/`) is a React 19 SPA compiled by Vite 8 into `frontend/dist/`.

### 12.1 Active Frontend Files

| File | Responsibility & Key Implementation Details |
| --- | --- |
| `frontend/index.html` | HTML root with `<meta name="referrer" content="no-referrer" />`, favicon `/assets/images/bytesafe.svg`, and `/src/main.jsx` mount. |
| `frontend/vite.config.js` | When running `serve` (`dev` / `preview`), loads `backend/localhost-cert.pem` & `localhost-key.pem`, binds `127.0.0.1:5173`, and proxies `/api` to `https://127.0.0.1:4000` with `new Agent({ ca: cert })`. |
| `frontend/src/main.jsx` | Mounts `<React.StrictMode><BrowserRouter><App /></BrowserRouter></React.StrictMode>` and loads `styles.css`. |
| `frontend/src/App.jsx` | Defines the **only** active routes: `/` (`Home`), `/download` (`Share`), `/download/:fileId` (`Share`), `*` (`NotFound` from `ErrorPage.jsx`). |
| `frontend/src/pages/Home.jsx` | Landing page with sticky header, scroll-aware nav highlight, hero, tabbed **File transfer** section (`UploadForm` & `ReceiveForm`), inline SVG About cards, interactive 4-step timeline (respects `prefers-reduced-motion`), and footer. |
| `frontend/src/pages/UploadForm.jsx` | File picker & drag-and-drop (`maxBytes` pre-check), passcode field (`required`, `autoComplete="new-password"`), `1–10` download selector, `1h`/`24h`/`7d` expiry selector (`defaultValue="24h"`), progress indicator (`Encrypting…` / `Uploading…`), copy button with select fallback, and local-link notice on loopback hosts. |
| `frontend/src/pages/Share.jsx` | Exports `ReceiveForm` (reused in `Home.jsx`) and `Share`. Immediately strips `#<SS>` via `history.replaceState`, guards against React `StrictMode` double fetches using `lookup.current`, caches `encrypted` bytes in React state on `OperationError` so wrong-passcode retries don't waste a slot, listens to `hashchange` to reset when opening another link, creates download `<a download>`, and calls `URL.revokeObjectURL`. |
| `frontend/src/pages/ErrorPage.jsx` | `NotFound` export is active (`*` route). `ErrorPage` named export is inactive. |
| `frontend/src/services/transfers.js` | Same-origin `fetch('/api/files' + path, { mode: 'same-origin', redirect: 'error', credentials: 'omit', cache: 'no-store' })`. Enforces `crypto.subtle` availability, strict link validation in `readShare()` (same origin, no query, no user/pass, UUIDv4, 32 B `#<SS>`), and friendly error mapping (`404`, `413`, `429`). |
| `frontend/src/services/fileCrypto.js` | Implements the entire `BSF1` client-side cryptographic layer (see Sections 16–17). |
| `frontend/src/styles.css` & `public/css/public.css` | Active stylesheet bundled by Vite into `dist/assets/index-*.css`. |

### 12.2 Inactive Legacy Frontend Files (Not Routed or Used)
Retained from the earlier account-based version and **not** part of the running application:
- Pages: `Admin.jsx`, `AuthPage.jsx`, `Dashboard.jsx`, `Login.jsx`, `Settings.jsx`, `Signup.jsx`, `Waiting.jsx`, and the `ErrorPage` export in `ErrorPage.jsx`.
- Service: `frontend/src/services/api.js` (uses `credentials: 'include'` and `VITE_API_BASE_URL`).
- CSS / Assets: `public/css/{admin,auth,dashboard}.css`, `public/assets/icons/settings.svg`, and unreferenced PNGs (`collaborative-file-sharing-scene.png`, `friendly-file-sharing-collaboration.png`, `friendly-file-sharing-collaboration-1.png`).

---

## 13. Backend Architecture and Implementation

All **10 files under `backend/src/`** (395 lines total) are active:

| File | Key Functions | Responsibility |
| --- | --- | --- |
| `src/server.js` | `start()`, `runCleanup()` | Loads `MYSQL_PUBLIC_URL \|\| MYSQL_URL`; binds HTTPS on `127.0.0.1:<PORT>` (or HTTP on `0.0.0.0:<PORT>` when `TRUST_PROXY` is set); runs `initializeDatabase()`, triggers `runCleanup()` immediately and every `60 s` (`.unref()`). Logs only generic message + error code on failure. |
| `src/app.js` | `createApp(pool, trustedProxy)` | Pure Express 5 factory (reused by tests). Disables ETag, configures `trust proxy`, applies Helmet 9 with strict CSP (`'wasm-unsafe-eval'`), forces `Cache-Control: no-store`, rejects `!req.secure` (`400`), exposes `GET /health` (`SELECT 1`), mounts routers, and installs generic error handler (`413`, `4xx`, `500`). |
| `src/config/database.js` | `createPool()`, `initializeDatabase()`, `transaction()` | Validates `mysql:` URL (non-empty DB path, no query/hash), sets `timezone: 'Z'`, `connectionLimit: 5`, `queueLimit: 30`, conditional SSL (see Section 18.2), executes `schema.sql`, and wraps InnoDB begin/commit/rollback/release. |
| `src/routes/files.js` | `uploads`, `attempts`, `encryptedBody` | Applies per-IP rate limits (`10/min` upload, `60/min` attempts), rejects query strings and `Content-Disposition` headers (`400`), enforces `application/octet-stream` on `POST /` (`415`), rejects bodies on non-upload endpoints (`400`), parses raw upload up to `50mb` (`52,428,800` B, `inflate: false`), validates UUIDv4 `:fileId`. |
| `src/routes/transfer.js` | SPA router | Serves `/assets` statically from `frontend/dist/assets` (`index: false, redirect: false`) and serves `index.html` exclusively for `/`, `/download`, `/download/:fileId`. |
| `src/middleware/authorization.js` | `uuid`, `unavailable()`, `readToken()` | Validates lowercase UUIDv4; returns generic `404 {"error":"File unavailable."}`; validates canonical 43-char Base64URL Bearer token, hashes with `SHA-256` into `req.tokenHash`, and overwrites raw token buffer with zeroes (`token.fill(0)`). |
| `src/controllers/files.js` | `upload`, `metadata`, `reserve`, `download` | Validates salt (16 B canonical), limit (`1–10`), expiry (`1h`/`24h`/`7d`, default `24h` when omitted; empty string fails), `BSF1` prefix and `length > 32`, and reservation UUIDv4. Pipes download with `AbortSignal.timeout(9 * 60_000)` and calls `finishDownload()` inside `finally`. |
| `src/models/files.js` | `saveFile()`, `getMetadata()` | Inserts UUIDv4 row with UTC expiry via `TIMESTAMPADD(HOUR, ?, UTC_TIMESTAMP(3))`; reads exact 6 public metadata fields without exposing `max_downloads` or `consumed_downloads`. |
| `src/services/downloads.js` | `lockAuthorizedFile()`, `reserveDownload()`, `startDownload()`, `finishDownload()` | Acquires `FOR UPDATE` row lock, verifies token hash via `timingSafeEqual`, creates `60 s` reservation lease, atomically transitions to `streaming` (`+10 m` lease) and increments `consumed_downloads`, and marks `completed`/`cancelled` before cleanup. |
| `src/services/cleanup.js` | `deleteFinishedFiles()`, `sweep()` | Expires overdue `reserved`/`streaming` rows, marks exhausted/expired files with no active `streaming` lease as `delete_pending`, and deletes them (cascading to reservations). |

---

## 14. Database Design and Schema

Schema source: `backend/database/schema.sql` (InnoDB, UTC timestamps via `DATETIME(3)` and `UTC_TIMESTAMP(3)`).

### 14.1 Entity-Relationship Diagram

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
        INT_UNSIGNED argon2_memory "NOT NULL, DEFAULT 65536 (KiB)"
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

### 14.2 Key Constraints & Indexes
- **`bytesafe_files`:**
  - `ascii COLLATE ascii_bin` primary key for exact, fast UUIDv4 comparison.
  - `CHECK (max_downloads BETWEEN 1 AND 10)` and `CHECK (consumed_downloads <= max_downloads)` enforce quota invariants at the database layer as well as in application code.
  - `INDEX (expires_at)` accelerates expired-file cleanup sweeps.
- **`bytesafe_reservations`:**
  - `FOREIGN KEY (file_id) REFERENCES bytesafe_files(file_id) ON DELETE CASCADE` ensures deleting a file row automatically removes every associated reservation.
  - `INDEX (file_id, status, expires_at)` accelerates counting held slots during availability checks and reservations.
  - `INDEX (status, expires_at)` accelerates `sweep()`.

### 14.3 Automatic Schema Initialization
No manual SQL import is required. Every time `backend/src/server.js` starts, `initializeDatabase(pool)` reads `backend/database/schema.sql`, splits it on `;`, and executes each `CREATE TABLE IF NOT EXISTS` statement.

---

## 15. File Upload and Download Lifecycle

### 15.1 File Record State Diagram

```mermaid
stateDiagram-v2
    [*] --> active : POST /api/files\n(consumed=0, max=1..10)
    active --> active : startDownload()\n(consumed + 1 < max)
    active --> exhausted : startDownload()\n(consumed + 1 == max)
    active --> delete_pending : expires_at <= now\nAND no active streaming
    exhausted --> delete_pending : no active streaming
    delete_pending --> [*] : DELETE bytesafe_files\n(cascades reservations)
```

### 15.2 Reservation State Diagram

```mermaid
stateDiagram-v2
    [*] --> reserved : POST /reservations\n(expires_at = LEAST(file.expires_at, now + 60s))
    reserved --> expired : 60s passed (sweep)
    reserved --> streaming : POST /download\n(expires_at = now + 10m, consumed + 1)
    streaming --> completed : pipeline finished
    streaming --> cancelled : abort / error / 9m timeout
    streaming --> expired : 10m crash-recovery lease passed (sweep)
```

### 15.3 Reserved vs. Consumed Slots & Concurrency
- **Reserved (`reserved`):** Holds 1 slot for **`60 seconds`** (clamped to `file.expires_at`) without incrementing `consumed_downloads`. Unstarted expired reservations are excluded immediately by `r.expires_at > UTC_TIMESTAMP(3)` even before `sweep()` runs.
- **Consumed (`streaming`):** Committed atomically immediately before bytes are sent. Permanently increments `consumed_downloads` — even if the client disconnects afterward or enters a wrong passcode in the browser.
- **Timeouts:** Reservation hold `60 s` · HTTP transfer abort `9 min` (`AbortSignal.timeout`) · DB crash-recovery lease `10 min` (intentionally *not* clamped to `file.expires_at`, allowing an already-started transfer to finish) · Background cleanup interval `60 s`.
- **Concurrency Safety:** `lockAuthorizedFile()` runs `SELECT ... FOR UPDATE` inside an InnoDB transaction. Concurrent attempts to claim the final slot serialize at the database row; only one receives `201`, and the rest receive `404`. Concurrent replays of the same `reservationId` produce one `200` and one `404`.

---

## 16. Cryptographic Architecture

ByteSafe implements the **BSF1 Version 1** authenticated encryption envelope entirely on the client (`frontend/src/services/fileCrypto.js`). The server **never** encrypts or decrypts file data.

### 16.1 Exact Cryptographic Parameters (Verified Against Source)

| Component | Exact Value | Notes |
| --- | --- | --- |
| Magic Header & AAD | `BSF1` (4 ASCII bytes: `42 53 46 31`) | Authenticated via AES-GCM `additionalData` |
| Versions | `cryptoVersion: 1`, `packageVersion: 1` | Locked by `readSalt()` against downgrade |
| Sharing Secret (`SS`) | `32` bytes (256 bits), CSPRNG | Kept in URL `#` fragment; never sent to server |
| Salt | `16` bytes (128 bits), CSPRNG | Sent in `X-Bytesafe-Salt`; stored in `BINARY(16)` |
| Nonce / IV | `12` bytes (96 bits), CSPRNG | Stored at bytes `4..15` of `BSF1` envelope |
| **Argon2id** | Version `19` (`0x13`), `65536` KiB (64 MiB), `3` iterations, parallelism `1`, output `32` bytes | Executed via `hash-wasm` WASM |
| **HKDF-SHA256** | Hash `SHA-256`, empty salt (`0` bytes), output `32` bytes | Domain separation via distinct UTF-8 info strings |
| HKDF Info — Auth Token | `bytesafe-download-auth-v1` | Input: `SS` (32 B) -> `AT` (32 B / 43 Base64URL chars) |
| HKDF Info — File Key | `bytesafe-file-encryption-v1` | Input: `PK \|\| SS` (64 B) -> `K_file` (32 B) |
| **AES-256-GCM** | 256-bit key, 96-bit IV, 128-bit (16 B) tag | Non-extractable `CryptoKey` (`extractable: false`) |
| Inner Checksum | `SHA-256` (64 lowercase hex chars) | Secondary plaintext integrity verification |
| Server Token Hash | `SHA-256(AT)` -> `BINARY(32)` | Constant-time compare (`timingSafeEqual`) |
| Framing Overhead | `32` bytes (`4 + 12 + 16`) | `BSF1` + IV + GCM tag |
| Max Envelope Size | `52,428,800` bytes (`50 MiB`) | Matches `express.raw({ limit: '50mb' })` |
| Max Metadata JSON | `65,536` bytes (`64 KiB`) | Enforced in `openFile()` on decryption |

### 16.2 BSF1 Binary Layout (Corrected Byte Math)

```text
Outer BSF1 Envelope (4 + 12 + N + 16 = N + 32 bytes, max 50 MiB):
+----------+------------+-------------------------------+-------------+
|  "BSF1"  |  IV/Nonce  |     Encrypted Inner Payload   |   GCM Tag   |
|  4 bytes |  12 bytes  |            N bytes            |   16 bytes  |
|  0 .. 3  |  4 .. 15   |      16 .. (16 + N - 1)       | Last 16 B   |
+----------+------------+-------------------------------+-------------+
                        |<---- ciphertext_size = N ---->|
                        (stored as envelope.length - 32 in backend/src/controllers/files.js:25)

Inner Plaintext Payload (before AES-256-GCM encryption):
+----------------+---------------------------------------+-----------------+
|  Meta Len (L)  |     UTF-8 JSON Metadata (L bytes)     |   File Bytes    |
|  uint32 BE 4B  |  { name, extension, mimeType, sha256 }|   Raw binary    |
+----------------+---------------------------------------+-----------------+
```

*Correction Note:* An earlier ASCII diagram in `documentation/ByteSafe_Cryptographic_Architecture.md` mistakenly labeled `ciphertext_size = N + 16` while the prose correctly stated `envelope.length - 32 = N`. Because AES-GCM ciphertext has the same byte length `N` as the plaintext and appends a 16-byte tag, `envelope.length - 32` strictly equals `N` (excluding magic, IV, and tag).

### 16.3 Cross-Implementation Interoperability
`backend/tests/files.js` verifies two-way compatibility by importing `frontend/src/services/fileCrypto.js` directly in Node.js alongside the independent reference implementation in `backend/test-support/client.js` (browser `sealFile` -> Node `open`, Node `seal` -> browser `openFile`, and identical `accessToken(secret)` output).

---

## 17. Key Management and Encryption Workflow

### 17.1 Key & Secret Roles (Plain-Language + Technical)

| Term | Plain-Language Analogy | Size | Leaves Browser? | Stored in DB? |
| --- | --- | --- | --- | --- |
| **Passcode (`P`)** | Secret spoken phrase shared separately | Variable UTF-8 | **Never** | **Never** |
| **Sharing Secret (`SS`)** | Secret half of the link after `#` | 32 bytes | **Never** | **Never** |
| **Salt (`salt`)** | Unique random spice preventing identical hashes | 16 bytes | Yes (`X-Bytesafe-Salt`) | Yes (`BINARY(16)`) |
| **Password Key (`PK`)** | Hardened key derived from `P` + `salt` | 32 bytes | **Never** | **Never** |
| **File Key (`K_file`)** | Actual lock/unlock key for the file box | 32 bytes | **Never** | **Never** |
| **Access Token (`AT`)** | Courier pickup pass derived from `SS` only | 32 bytes | Yes (`Bearer <AT>`) | **Never** (zeroed) |
| **Token Hash (`H(AT)`)** | Fingerprint of `AT` kept by the courier | 32 bytes | Computed on server | Yes (`BINARY(32)`) |

### 17.2 Key Derivation & Encryption Flow Diagram

```mermaid
flowchart TD
    P["Passcode (UTF-8)"] --> A["Argon2id v19\n(65536 KiB, t=3, p=1, out=32 B)"]
    Salt["Salt (16 B, random)"] --> A
    A --> PK["Password Key PK (32 B)"]

    SS["Sharing Secret SS (32 B, random)\n[Kept in URL #fragment]"] --> H1["HKDF-SHA256\nsalt='', info='bytesafe-download-auth-v1'"]
    H1 --> AT["Access Token AT (32 B)\n[Sent as Authorization: Bearer AT]"]
    AT -->|"Server only"| SH["SHA-256(AT) -> auth_token_hash\n(raw AT buffer zeroed)"]

    PK --> Cat["Concatenate: PK || SS (64 B)"]
    SS --> Cat
    Cat --> H2["HKDF-SHA256\nsalt='', info='bytesafe-file-encryption-v1'"]
    H2 --> KF["AES-256-GCM CryptoKey\n(non-extractable)"]

    Plain["File Bytes + Metadata JSON\n[uint32BE len][JSON][bytes]"] --> Enc["AES-256-GCM Encrypt\n(KF, random 12B IV, AAD='BSF1', 128b tag)"]
    KF --> Enc
    Enc --> Env["BSF1 Envelope:\n'BSF1' || IV || Ciphertext || Tag"]
```

### 17.3 Filename Sanitization & Safe Download Handling
Upon successful decryption and `SHA-256` verification, `openFile()` (`fileCrypto.js:102–103`):
- Replaces `/`, `\`, ASCII control characters (`\x00–\x1f`), and Unicode bidirectional override/isolate characters (`\u202a–\u202e`, `\u2066–\u2069`) with `_` to prevent path confusion and right-to-left override (RTLO) spoofing (e.g., disguising `.exe` as `.pdf`).
- Returns `new Blob([contents], { type: 'application/octet-stream' })`, deliberately ignoring sender-declared `mimeType` so the browser cannot execute active HTML/SVG payloads.

---

## 18. Security Mechanisms and Threat Mitigation

### 18.1 Threat-to-Control Mapping Table

| Threat | Security Control | Implementation Location | Known Limitation |
| --- | --- | --- | --- |
| **Server / DB plaintext exposure** | Client-side `AES-256-GCM` encryption of bytes + metadata | `fileCrypto.js` (`sealFile`) | Malicious JS served by a compromised host could capture plaintext/keys |
| **Unauthorized file retrieval** | Bearer `AT` + `SHA-256` digest + `timingSafeEqual` | `authorization.js`, `downloads.js` | Possessing both `#<SS>` link and passcode grants full access |
| **Token leakage in logs / Referer** | URL `#` fragment + `history.replaceState` + `no-referrer` + no `?query` | `Share.jsx`, `index.html`, `routes/files.js` | Vulnerable to shoulder-surfing prior to fragment strip |
| **Offline passcode brute force** | `Argon2id` (`64 MiB`, `t=3`, `p=1`) combined with 256-bit `SS` | `fileCrypto.js` (`fileKey`) | Weak passcodes remain guessable if `#<SS>` also leaks |
| **Tampering / bit-flipping** | `AES-256-GCM` (128-bit tag, AAD `'BSF1'`) + inner `SHA-256` | `fileCrypto.js` (`openFile`) | Compromised DB can still delete/corrupt stored blobs (DoS) |
| **Algorithm downgrade** | Strict version & Argon2id parameter match in `readSalt()` | `fileCrypto.js` (`readSalt`) | Rotating parameters requires updating client & server |
| **File ID enumeration / oracle** | Lowercase UUIDv4 + identical `404 {"error":"File unavailable."}` | `authorization.js`, `controllers/files.js` | `GET /api/files/:id` reveals `available` boolean if UUIDv4 is known |
| **Concurrent download bypass** | InnoDB transaction + `SELECT ... FOR UPDATE` | `services/downloads.js` | Requires transactional MySQL integrity |
| **Reservation replay** | Single-use `status='reserved' AND expires_at > now` guard | `services/downloads.js` | Interrupted transfer after commit still consumes a slot |
| **Expired-link access** | Server-side `UTC_TIMESTAMP(3)` check on every read/write | `models/files.js`, `downloads.js` | Already-started transfers may finish within `10 min` lease |
| **Network interception (MITM)** | HTTPS gate (`!req.secure` -> `400`), TLS MySQL, HSTS (Helmet 9) | `app.js`, `server.js`, `config/database.js` | See Section 18.2 note on `caFile` hostname verification |
| **XSS / Clickjacking / CSRF** | Helmet 9 CSP (`base-uri 'none'`, `form-action 'none'`, `frame-ancestors 'none'`, `object-src 'none'`, `script-src 'self' 'wasm-unsafe-eval'`), stateless `credentials: 'omit'` | `app.js`, `transfers.js` | CSP permits `'wasm-unsafe-eval'` for Argon2id WASM |
| **DoS / upload flooding** | `express-rate-limit` (`10/min`, `60/min`), `50 MiB` cap, `inflate: false`, `9 min` abort | `routes/files.js`, `controllers/files.js` | In-memory limiter resets on restart; 50 MiB buffered per transfer |
| **Browser cache leakage** | `Cache-Control: no-store`, `etag` disabled, `URL.revokeObjectURL` | `app.js`, `Share.jsx` | JS/WASM heap memory cannot be guaranteed wiped |

### 18.2 Verified Database TLS Nuance (`mysql2` `3.27.0`)
Direct inspection of `backend/node_modules/mysql2/lib/base/connection.js` (lines 438–461) revealed an important correction to earlier documentation:
- `mysql2` **does** natively support `ssl.verifyIdentity` (contrary to an earlier draft claim in `ByteSafe_System_Architecture.md` and `ByteSafe_Complete_Project_Documentation.md`). When `MYSQL_CA_FILE` is **unset** on a remote connection, `database.js:13` passes `{ verifyIdentity: true }`, which activates `Tls.checkServerIdentity`.
- Conversely, when `MYSQL_CA_FILE` **is** provided, `database.js:13` passes `{ ca: fs.readFileSync(caFile) }` **without** `verifyIdentity: true`. In `mysql2`, that sets `checkServerIdentity: () => undefined`, meaning CA trust is checked but hostname verification is skipped.

### 18.3 Helmet 9 Content Security Policy (Verified Effective Directives)
Merging Helmet 9 defaults with `backend/src/app.js:12–21` produces: `default-src 'self'`, `base-uri 'none'`, `connect-src 'self'`, `font-src 'self' https: data:`, `form-action 'none'`, `frame-ancestors 'none'`, `img-src 'self' data:`, `object-src 'none'`, `script-src 'self' 'wasm-unsafe-eval'`, `script-src-attr 'none'`, `style-src 'self'`, and `upgrade-insecure-requests`.

---

## 19. API Architecture and Important Endpoints

All API routes require HTTPS (`400 {"error":"HTTPS required."}`), return `Cache-Control: no-store`, disable ETags, reject query strings (`400`) and `Content-Disposition` request headers (`400`), and return identical `404 {"error":"File unavailable."}` for missing, malformed, unauthorized, expired, or exhausted resources.

| Method | Path | Auth | Rate Limit | Success | Error Codes |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/health` | None | None | `200 {"status":"ok"}` | `400`, `500` |
| `POST` | `/api/files` | `Bearer <AT>` | `10/min` | `201 {"fileId":"<uuid-v4>"}` | `400`, `404`, `413`, `415`, `429`, `500` |
| `GET` | `/api/files/:fileId` | None | `60/min` | `200` public metadata JSON | `400`, `404`, `429`, `500` |
| `POST` | `/api/files/:fileId/reservations` | `Bearer <AT>` | `60/min` | `201 {"reservationId":"<uuid-v4>"}` | `400`, `404`, `429`, `500` |
| `POST` | `/api/files/:fileId/download` | `Bearer <AT>` + `X-Reservation-Id` | `60/min` | `200` raw `BSF1` bytes | `400`, `404`, `429`, `500` |

**SPA & Static Routes (`backend/src/routes/transfer.js`):** Serves `/assets/*` from `frontend/dist/assets` and `index.html` exclusively for `/`, `/download`, and `/download/:fileId`. All other paths (including `/.env`, `/src/*`, `/css/*`, `/admin`, `/login`) return `404 {"error":"Route unavailable."}`.

### Representative Examples (Placeholders Only)

**Upload Request:**
```http
POST /api/files HTTP/1.1
Host: 127.0.0.1:4000
Authorization: Bearer <43-CHAR-BASE64URL-ACCESS-TOKEN>
Content-Type: application/octet-stream
X-Bytesafe-Salt: <22-CHAR-BASE64URL-16-BYTE-SALT>
X-Download-Limit: 3
X-Expires-In: 24h

<raw BSF1 binary envelope, 33 bytes to 50 MiB>
```
**Upload Response (`201 Created`):**
```json
{ "fileId": "550e8400-e29b-41d4-a716-446655440000" }
```

**Metadata Response (`200 OK`):**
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

**Download Request:**
```http
POST /api/files/550e8400-e29b-41d4-a716-446655440000/download HTTP/1.1
Host: 127.0.0.1:4000
Authorization: Bearer <43-CHAR-BASE64URL-ACCESS-TOKEN>
X-Reservation-Id: 6ba7b810-9dad-41d1-80b4-00c04fd430c8
```
**Download Response (`200 OK`):** `Content-Type: application/octet-stream`, `Content-Length: <len>`, `Cache-Control: no-store`, no `Content-Disposition`, raw `BSF1` bytes.

---

## 20. Installation and Configuration

### 20.1 Prerequisites
- **Node.js `>=22.18.0`** (verified `v24.13.0` on Windows).
- **npm** (use `npm.cmd` on Windows PowerShell).
- **Git for Windows** (provides `C:/Program Files/Git/usr/bin/openssl.exe` for TLS cert generation).
- **MySQL 8.0+ / 9.x** (optional — Mode 1 and `npm test` run a disposable MySQL 8.4 instance automatically).

### 20.2 Install Dependencies & Build Frontend
```powershell
npm.cmd --prefix frontend ci
npm.cmd --prefix frontend run build
Set-Location backend
npm.cmd ci
```

### 20.3 Generate Local Self-Signed HTTPS Certificates (Once per Computer)
Run inside `backend/` (both files are gitignored by `backend/.gitignore`):
```powershell
& 'C:/Program Files/Git/usr/bin/openssl.exe' req -x509 -newkey rsa:2048 -nodes `
  -keyout localhost-key.pem -out localhost-cert.pem -days 90 `
  -subj '/CN=localhost' -addext 'subjectAltName=DNS:localhost,IP:127.0.0.1'
```

### 20.4 Environment Variables (`backend/.env.example`)

| Variable | Purpose |
| --- | --- |
| `MYSQL_PUBLIC_URL` | Checked first (`MYSQL_PUBLIC_URL \|\| MYSQL_URL`); e.g., Railway public URL (`mysql://USER:PASS@HOST:PORT/DB`). |
| `MYSQL_URL` | Fallback private/local MySQL URL (no query string or `#` fragment; URL-encode special password chars). |
| `MYSQL_CA_FILE` | Path to trusted MySQL CA certificate (e.g., `mysql-ca.pem` for Railway, `mysql-local-ca.pem` for local MySQL 8). |
| `PORT` | Server port (default `4000`). |
| `TLS_KEY_FILE` / `TLS_CERT_FILE` | Local HTTPS key/cert paths (defaults: `localhost-key.pem`, `localhost-cert.pem`). |
| `TRUST_PROXY` | Set only behind a trusted TLS terminator (IP/CIDR). Switches listener to plain HTTP on `0.0.0.0:PORT`. |

> **Note:** A legacy root `.env` (using `DB_HOST`, `DB_USER`, `SESSION_SECRET`, etc.) is ignored by the current backend. Never commit `.env*` (except `.env.example`), `*.pem`, or `*.key` files.

---

## 21. Running and Using the Application

### 21.1 Choose One Database Mode (Run inside `backend/`)

| Mode | Command | Setup Notes |
| --- | --- | --- |
| **Temporary Demo MySQL** | `npm.cmd run postman` | Auto-downloads MySQL `8.4.x`; ignores `.env*` & `MYSQL_CA_FILE`; data lasts for session only. |
| **Local MySQL 8** | `npm.cmd run local` | Reads `backend/.env.local` (`MYSQL_URL` pointing to `bytesafe`). If MySQL 8 uses `caching_sha2_password`, copy `C:\ProgramData\MySQL\MySQL Server 8.0\Data\ca.pem` to `backend\mysql-local-ca.pem` from an **Administrator** PowerShell (do not overwrite Railway's `mysql-ca.pem`). |
| **Shared Railway MySQL** | `npm.cmd run railway` | Reads `backend/.env` (`MYSQL_PUBLIC_URL` + `MYSQL_CA_FILE=mysql-ca.pem`). |

### 21.2 Using ByteSafe in the Browser
1. Open `https://127.0.0.1:4000/` and accept the local certificate warning. Check `https://127.0.0.1:4000/health` for `{"status":"ok"}`.
2. **Sender (Upload tab):** Select a file (`<=50 MiB` after encryption), enter a long unique passcode, select `1–10` downloads and expiry (`1h`/`24h`/`7d`), click **Create share link**, and copy the full link including `#...`. Send the passcode separately.
3. **Receiver (Download tab or link):** Open the link in a private window, enter the passcode, and click **Decrypt & download**. If you mistype the passcode, retry in the same tab without consuming another slot.
4. **Live frontend development:** Leave the backend running on `:4000` and run `npm.cmd --prefix frontend run dev` (`https://127.0.0.1:5173`, proxying `/api` to `:4000`). Rebuild `frontend/dist` after edits for single-origin mode.
5. **Cross-device testing:** Loopback links (`127.0.0.1`) point to the local computer; test across laptops using either a shared HTTPS deployment or mirrored servers sharing the same MySQL database.

---

## 22. Testing Methodology and Actual Results

> **Integrity Statement:** Tests are **never** marked "Passed" merely because test code exists. Results below strictly separate executed checks, unexecuted automated/manual suites, and historical legacy records.

### 22.1 Automated Suite (`backend/tests/files.js`) — Pending Execution
Runs via `npm.cmd test` inside `backend/` (requires `frontend/dist` built first). Uses `node --test` and an isolated ephemeral MySQL `8.4.x` instance (`mysql-memory-server`). Because no MySQL 8.4 binary was cached locally during this session, these **11 tests were not executed** and remain **Pending Execution**:

| ID | Test Scenario | Status |
| --- | --- | --- |
| `T-01` | SPA routes serve only selected assets over HTTPS; CSP includes `'wasm-unsafe-eval'`; `/.env`, `/src/*`, legacy paths return `404` | Pending Execution |
| `T-02` | Bidirectional interop (`fileCrypto.js` <-> `test-support/client.js`), UTF-8 filename `Lab notes 2.✓.pdf`, wrong passcode `OperationError`, downgraded Argon2id rejected | Pending Execution |
| `T-03` | Zero-knowledge DB check (name, MIME, passcode, `SS`, raw `AT` absent from DB & metadata), `no-store`, no `Content-Disposition`, auto-deletion | Pending Execution |
| `T-04` | Unique IVs/tokens; wrong passcode, wrong `SS`, ciphertext bit-flip (`offset 16`), GCM tag bit-flip rejected with `OperationError` | Pending Execution |
| `T-05` | Plain HTTP (`400`), query string (`400`), non-octet-stream (`415`), non-`BSF1` (`400`), invalid limit/expiry/salt (`400`) rejected | Pending Execution |
| `T-06` | Bad token or mismatched reservation UUID returns generic `404` without releasing bytes or spending quota | Pending Execution |
| `T-07` | 12 concurrent reservations for 1-slot file -> exactly 1 `201` & 11 `404`s; 2 concurrent downloads with same reservation -> `[200, 404]` | Pending Execution |
| `T-08` | Expired unstarted reservation immediately frees its slot even before `sweep()` | Pending Execution |
| `T-09` | Pre-stream disconnect keeps `consumed_downloads === 0`; file expiry blocks late start | Pending Execution |
| `T-10` | Exhausted file stays retained until all `streaming` leases complete/cancel; post-start failure consumes slot | Pending Execution |
| `T-11` | `sweep()` recovers expired files, abandoned `streaming` leases, and `delete_pending` rows | Pending Execution |

### 22.2 Manual Postman Suite (`backend/postman/ByteSafe.postman_collection.json`)
8 ordered requests (`Health check`, `Upload encrypted sample`, `Read public metadata`, `Reject wrong token`, `Reserve one download`, `Download and compare encrypted bytes`, `Reject repeated download`, `Confirm share is unavailable`) using disposable fixture `sample.bsf` (`219` bytes, magic `BSF1`). **Status:** Pending Execution.

### 22.3 Checks Actually Executed in This Workspace Session

| ID | Check Performed | Actual Observed Result | Status |
| --- | --- | --- | --- |
| `ENV-01` | `npm.cmd --prefix frontend ci` | `added 25 packages, 0 vulnerabilities` | **Passed** |
| `ENV-02` | `npm.cmd --prefix backend ci` | `added 96 packages, 0 vulnerabilities` | **Passed** |
| `ENV-03` | `npm.cmd --prefix frontend run build` | Built `frontend/dist` cleanly in `397 ms` | **Passed** |
| `ENV-04` | OpenSSL local HTTPS cert generation | Created `backend/localhost-key.pem` & `localhost-cert.pem` (90 days, SAN `localhost,127.0.0.1`) | **Passed** |
| `ENV-05` | Railway MySQL TLS connection (`backend/.env` + `mysql-ca.pem`) | `Railway OK: { v: '9.7.4', db: 'railway' }` | **Passed** |
| `ENV-06` | Local MySQL80 connection without SSL | `PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED` (`caching_sha2_password`) | **Failed (Expected)** |
| `ENV-07` | Local MySQL80 connection with Railway `mysql-ca.pem` | `HANDSHAKE_SSL_ERROR: self-signed certificate in certificate chain` | **Failed (Expected)** |
| `ENV-08` | Inspect `backend/postman/sample.bsf` | `{ bytes: 219, magic: 'BSF1' }` | **Passed** |
| `ENV-09` | Verify `bytes.parse('50mb')`, Helmet 9 default CSP, and `mysql2` `verifyIdentity` | `52428800` B; exact CSP confirmed; `mysql2` natively supports `verifyIdentity` | **Passed** |
| `ENV-10` | Regex secret scan of `documentation/*.md` | Zero real credentials, private keys, or live DB URLs present | **Passed** |

### 22.4 Historical Legacy Verification (`docs/PHASE_1`–`PHASE_4A`)
Prior phase reports recorded `50/50` (Phase 2), `60/60` (Phase 3), `66/66` (Phase 4), and `70/70` (Phase 4A) passing isolated tests plus headless Chrome viewport checks. Those results apply **solely** to the superseded EJS/Multer/JSON-registry codebase and do **not** validate the current React/MySQL/`BSF1` implementation.

### 22.5 Testing Gaps Identified
No automated tests currently cover the `413` (`>50 MiB`) upload rejection, `429` rate-limit responses, `BSF1` header AAD bit-flip, `>64 KiB` metadata rejection, BiDi filename sanitization, multi-instance locking, or browser E2E UI flows.

---

## 23. Challenges Faced and Solutions

| Challenge | Root Cause | Solution Implemented |
| --- | --- | --- |
| **No Argon2id in Web Crypto API** | Browser `crypto.subtle` supports PBKDF2/HKDF/AES-GCM, not Argon2id | Integrated `hash-wasm` (`4.13.0`) WebAssembly Argon2id and scoped CSP with `'wasm-unsafe-eval'` |
| **Keeping link secret out of HTTP logs** | Query strings and paths reach server/proxy access logs & `Referer` headers | Placed `SS` inside `#` fragment, set `no-referrer`, rejected `?` on API routes, stripped fragment immediately via `history.replaceState` |
| **Wrong passcode wasting download slots** | Server cannot verify passcode without learning plaintext | Cached downloaded `encrypted` bytes in React tab state on `OperationError` for free same-tab retries |
| **Concurrent download-limit races** | Competing final-slot requests can bypass non-atomic counters | Serialized reservation and consumption via MySQL InnoDB `SELECT ... FOR UPDATE` and single-use `60 s` leases |
| **Crash during active download** | Server crash mid-transfer could strand a file in `streaming` state forever | Assigned a `10 min` DB lease past the `9 min` abort timeout; `sweep()` expires abandoned leases and deletes finished files |
| **Local MySQL 8 TLS & Windows ACLs** | `caching_sha2_password` requires TLS, and `C:\ProgramData\MySQL\MySQL Server 8.0\Data\ca.pem` blocks non-admin reads; user's `mysql-ca.pem` belonged to Railway 9.7.4 | Kept `mysql-ca.pem` for Railway `.env` and documented elevated copy to `mysql-local-ca.pem` for `.env.local` |
| **Discrepancies in prior documentation** | Earlier drafts mislabeled `ciphertext_size = N + 16` in an ASCII diagram and wrongly assumed `mysql2` didn't support `verifyIdentity` | Corrected both directly from `controllers/files.js:25` and `mysql2/lib/base/connection.js:438–461` |
| **Git pull blocker on `package-lock.json`** | Local npm `peer: true` flip conflicted with root `package-lock.json` moving to `backend/` in `90b9d38` | Stashed local change safely before fast-forwarding `main` to `90b9d38` |

---

## 24. Limitations and Known Issues

1. **Missing Validation Report:** `ByteSafe_Documentation_Validation_Report.md` was referenced in task instructions but does not exist in the repository; validation was performed directly against source code.
2. **No Application Screenshots:** Only decorative artwork PNGs exist under `frontend/public/assets/images/`; no runtime screenshots were included.
3. **Full In-Memory Buffering:** Both upload and download buffer up to `50 MiB` per concurrent transfer in Node.js memory.
4. **Missing Hostname Check When `MYSQL_CA_FILE` Is Set:** `backend/src/config/database.js:13` omits `verifyIdentity: true` when passing `{ ca }`, causing `mysql2` to skip `Tls.checkServerIdentity` while still verifying the CA chain.
5. **No Passcode Strength Enforcement:** `UploadForm.jsx` checks only HTML `required`, allowing weak short passcodes.
6. **Upload Metadata Size Pre-Check Missing:** `sealFile()` does not pre-validate `metadata.byteLength <= 65536` (rejected only on decryption in `openFile()`).
7. **Initial Wrong Passcode Consumes a Slot:** Inherent to zero-knowledge client-side decryption before passcode check.
8. **Web Delivery Trust Model:** A compromised server could serve altered JavaScript capturing passcodes or `SS`.
9. **Legacy Files & Unused Assets:** Inactive React pages, `services/api.js`, `public/css/{admin,auth,dashboard}.css`, 4 unreferenced assets (copied to `frontend/dist/assets/` by Vite), root `.env`, `docs/PHASE_1–4A`, and backend `hash-wasm` runtime dependency remain in the repo.
10. **In-Memory Rate Limiting:** `express-rate-limit` counters are per Node.js process and reset on restart.
11. **No Manual Revocation / Multi-File Support / Automated Execution Pending:** Senders cannot delete active shares early; only single files ≤50 MiB are supported; `npm.cmd test` awaits execution with cached MySQL 8.4 binary.

---

## 25. Future Enhancements

*(All items below are **proposed**, not implemented.)*

1. **Chunked Streaming Encryption + Object Storage:** Encrypt files in fixed authenticated chunks (e.g., 1 MiB AES-GCM frames) and stream directly to S3/R2 storage to remove the 50 MiB RAM ceiling.
2. **Hostname Verification with Custom CA:** Update `backend/src/config/database.js:13` to `{ ca: fs.readFileSync(caFile), verifyIdentity: true }`.
3. **Passcode Strength Meter & Policy:** Add minimum length guidance and an offline strength estimator (e.g., `zxcvbn`).
4. **Pre-Upload Metadata Length Validation:** Assert `metadata.byteLength <= 65536` inside `sealFile()`.
5. **Shared Rate-Limit Store:** Back `express-rate-limit` with Redis or MySQL for horizontal scaling.
6. **Sender Revocation Token:** Issue a separate HKDF-derived deletion token so senders can revoke active links early.
7. **Repository Cleanup:** Remove unrouted legacy React pages, unused CSS/assets, and move `hash-wasm` in `backend/package.json` to `devDependencies`.
8. **CI Pipeline & Expanded Tests:** Automate `npm.cmd test`, Playwright browser E2E checks, and boundary tests (`413`, `429`, AAD bit-flip, BiDi sanitization, multi-instance concurrency) in GitHub Actions.

---

## 26. Conclusion

ByteSafe demonstrates how strong, modern cryptography and disciplined backend engineering can work together in a compact, understandable web application. By encrypting files, filenames, extensions, and checksums entirely in the browser with **Argon2id v19**, **HKDF-SHA256**, **AES-256-GCM**, and **SHA-256**, and enforcing access rules with **Express 5** and **MySQL InnoDB** row locking, the project solves real-world confidentiality, metadata leakage, concurrency, and retention risks without requiring user accounts or trusting the server with plaintext.

Its clear modular separation, defensive HTTP policies, honest documentation of limitations, and well-defined roadmap make ByteSafe a solid foundation for further production hardening and a strong technical demonstration for software development and cybersecurity review.

---

## 27. References

### 27.1 Repository Source Files & Existing Documentation
- Root & Setup: `README.md`, `backend/README.md`, `backend/.env.example`, `.gitignore`, `backend/.gitignore`
- Backend Source: `backend/src/{server,app}.js`, `backend/src/config/database.js`, `backend/src/routes/{files,transfer}.js`, `backend/src/middleware/authorization.js`, `backend/src/controllers/files.js`, `backend/src/models/files.js`, `backend/src/services/{downloads,cleanup}.js`, `backend/database/schema.sql`
- Frontend Source: `frontend/index.html`, `frontend/vite.config.js`, `frontend/src/{main,App}.jsx`, `frontend/src/styles.css`, `frontend/src/pages/{Home,UploadForm,Share,ErrorPage}.jsx`, `frontend/src/services/{fileCrypto,transfers}.js`
- Testing & Fixtures: `backend/tests/files.js`, `backend/test-support/{client,postman}.js`, `backend/postman/ByteSafe.postman_collection.json`, `backend/postman/sample.bsf`
- Existing Technical Docs (`documentation/`): `ByteSafe_Complete_Project_Documentation.md`, `ByteSafe_System_Architecture.md`, `ByteSafe_Cryptographic_Architecture.md`, `ByteSafe_API_Reference.md`, `ByteSafe_Testing_and_Verification.md`, `ByteSafe_Installation_Guide.md`
- Legacy Phase History (`docs/`): `PHASE_1_LIFECYCLE_FOUNDATION.md`, `PHASE_2_EXPIRY_ENFORCEMENT.md`, `PHASE_3_SENDER_CONTROLLED_EXPIRY.md`, `PHASE_4_SECURITY_VERIFICATION.md`, `PHASE_4A_SECURITY_REMEDIATION.md`

### 27.2 Standards & Official Documentation
- NIST SP 800-38D — *Recommendation for Block Cipher Modes of Operation: Galois/Counter Mode (GCM) and GMAC*
- RFC 9106 — *Argon2 Memory-Hard Function for Password Hashing and Proof-of-Work Applications*
- RFC 5869 — *HMAC-based Extract-and-Expand Key Derivation Function (HKDF)*
- RFC 3986 — *Uniform Resource Identifier (URI): Generic Syntax* (URL fragment handling)
- W3C Web Cryptography API — https://www.w3.org/TR/WebCryptoAPI/
- Express 5 Documentation — https://expressjs.com/
- MySQL 8.0 / 8.4 Reference Manual (InnoDB Locking & Constraints) — https://dev.mysql.com/doc/
- Helmet Security Headers — https://helmetjs.github.io/
- Railway MySQL Documentation — https://docs.railway.com/databases/mysql
- Postman Certificates Guide — https://learning.postman.com/docs/use/send-requests/authorization/certificates/

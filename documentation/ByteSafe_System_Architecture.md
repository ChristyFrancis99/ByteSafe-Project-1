# ByteSafe — System Architecture Reference

**Document Purpose:** Supporting technical reference detailing ByteSafe's current system architecture, component responsibilities, internal dependency graph, runtime initialization, request-processing pipeline, deployment topologies, and architectural evolution.

**Primary Source of Truth:** Repository commit `90b9d38` (`Connect the React transfer screens to the encrypted ByteSafe backend`).

---

## Table of Contents

1. [Architectural Overview](#1-architectural-overview)
2. [High-Level System Architecture Diagram](#2-high-level-system-architecture-diagram)
3. [Component Architecture Diagram](#3-component-architecture-diagram)
4. [Internal Module Dependency Map](#4-internal-module-dependency-map)
5. [Frontend Architecture](#5-frontend-architecture)
6. [Backend Architecture](#6-backend-architecture)
7. [Backend Request-Processing Pipeline](#7-backend-request-processing-pipeline)
8. [Database Architecture](#8-database-architecture)
9. [Deployment Topologies](#9-deployment-topologies)
10. [Active vs. Inactive / Legacy Artifacts](#10-active-vs-inactive--legacy-artifacts)
11. [Notable Architectural Observations](#11-notable-architectural-observations)

---

## 1. Architectural Overview

ByteSafe is a **zero-account, client-side encrypted single-file sharing application**. The architecture separates **cryptographic trust** (entirely inside the sender's and recipient's browsers) from **availability, authorization, and quota enforcement** (Express 5 + MySQL 8 backend).

Key architectural principles implemented in the codebase:

1. **Zero-Knowledge Server Storage:** The backend (`backend/src/`) never receives plaintext files, original filenames, file extensions, MIME types, passcodes, the sharing secret (`SS`), or file encryption keys. It stores only the `BSF1` binary envelope, the 16-byte Argon2id salt, the SHA-256 digest of the derived access token (`AT`), cryptographic version parameters, download counters, and UTC timestamps.
2. **Split-Knowledge Authorization:** Possessing the share URL authorizes *retrieval* of the encrypted package via the URL fragment (`#<SS>`), while *decryption* additionally requires a sender-chosen passcode sent over a separate channel.
3. **Single-Origin Serving:** In production and local runtime modes, Express 5 serves both the built React SPA (`frontend/dist`) and the REST API (`/api/files/*`, `/health`) from the same HTTPS origin.
4. **Transactional Quota Enforcement:** Download slots are coordinated using MySQL InnoDB transactions and row-level locking (`SELECT ... FOR UPDATE`), eliminating race conditions across concurrent requests and multiple server processes sharing the same database.
5. **HTTPS-Only Boundary:** The application rejects non-secure requests (`!req.secure`) with HTTP `400`, requires `globalThis.crypto.subtle` in the browser, disables HTTP caching (`Cache-Control: no-store`), and enforces strict Content Security Policy headers via Helmet.

---

## 2. High-Level System Architecture Diagram

```mermaid
flowchart TB
    subgraph Sender["Sender Browser (Trusted Client)"]
        SUI["React Transfer UI\n(UploadForm.jsx)"]
        SCrypto["BSF1 Crypto Engine\n(fileCrypto.js + Web Crypto + hash-wasm)"]
        SAPI["Transfer Client\n(transfers.js)"]
        SUI --> SCrypto
        SCrypto --> SAPI
    end

    subgraph Receiver["Receiver Browser (Trusted Client)"]
        RUI["React Receive UI\n(Share.jsx / ReceiveForm)"]
        RCrypto["BSF1 Crypto Engine\n(fileCrypto.js + Web Crypto + hash-wasm)"]
        RAPI["Transfer Client\n(transfers.js)"]
        RUI --> RAPI
        RAPI --> RCrypto
        RCrypto --> RUI
    end

    subgraph Backend["Express 5 Server (backend/src/)"]
        TLS["HTTPS Listener (127.0.0.1:4000)\nor HTTP behind TRUST_PROXY"]
        App["Express App (app.js)\nHelmet CSP, no-store, HTTPS check"]
        Static["SPA Router (routes/transfer.js)\nServes frontend/dist"]
        APIRouter["API Router (routes/files.js)\nRate Limits, Validation, Auth"]
        Ctrl["Files Controller\n(controllers/files.js)"]
        Auth["Auth Middleware\n(middleware/authorization.js)"]
        SvcDL["Download Service\n(services/downloads.js)"]
        SvcCL["Cleanup Service\n(services/cleanup.js)"]
        Model["Files Model\n(models/files.js)"]
        DBCfg["MySQL Pool & Tx Helper\n(config/database.js)"]

        TLS --> App
        App --> Static
        App --> APIRouter
        APIRouter --> Auth
        APIRouter --> Ctrl
        Ctrl --> Model
        Ctrl --> SvcDL
        SvcDL --> SvcCL
        SvcDL --> DBCfg
        Model --> DBCfg
        SvcCL --> DBCfg
    end

    subgraph DB["MySQL 8 / 9 InnoDB Database"]
        TFiles[("bytesafe_files\nEncrypted LONGBLOB + Metadata")]
        TRes[("bytesafe_reservations\nSingle-use Slot Leases")]
        TFiles -->|"ON DELETE CASCADE"| TRes
    end

    SAPI -->|"HTTPS POST /api/files\nBSF1 + Bearer AT"| TLS
    RAPI -->|"HTTPS GET/POST /api/files/:id/*\nBearer AT + X-Reservation-Id"| TLS
    Sender -.->|"Share link with #SS\n(Out-of-band)"| Receiver
    Sender -.->|"Passcode\n(Separate channel)"| Receiver
    DBCfg -->|"mysql2/promise\n(TLS when remote or MYSQL_CA_FILE set)"| DB
```

**Trust Boundaries:**
- **Browser Boundary (Trusted for Plaintext):** Passcodes, sharing secrets (`SS`), derived keys, file contents, and original file metadata exist in plaintext only inside sender and receiver browser memory.
- **Network Boundary (Protected by TLS):** All HTTP traffic requires HTTPS (`req.secure`). Remote MySQL connections use TLS; local loopback MySQL uses TLS when `MYSQL_CA_FILE` is set.
- **Server & Database Boundary (Untrusted for Plaintext, Trusted for Enforcement):** Express and MySQL enforce expiry, download limits, reservation uniqueness, token-hash verification, and cleanup. They cannot read the encrypted payload.

---

## 3. Component Architecture Diagram

```mermaid
flowchart LR
    subgraph FE["frontend/src/ (Active Modules)"]
        index["index.html"]
        main["main.jsx"]
        appjsx["App.jsx"]
        styles["styles.css + public.css"]
        home["pages/Home.jsx"]
        upload["pages/UploadForm.jsx"]
        share["pages/Share.jsx"]
        err["pages/ErrorPage.jsx (NotFound)"]
        transfers["services/transfers.js"]
        crypto["services/fileCrypto.js"]
        wasmFE["hash-wasm (Argon2id WASM)"]
        webcrypto["Browser Web Crypto API"]
    end

    subgraph BE["backend/src/ (All Active Modules)"]
        srv["server.js"]
        appjs["app.js"]
        dbcfg["config/database.js"]
        schema["database/schema.sql"]
        rfiles["routes/files.js"]
        rtrans["routes/transfer.js"]
        authmw["middleware/authorization.js"]
        ctrl["controllers/files.js"]
        model["models/files.js"]
        dlsvc["services/downloads.js"]
        clsvc["services/cleanup.js"]
    end

    index --> main --> appjsx
    main --> styles
    appjsx --> home
    appjsx --> share
    appjsx --> err
    home --> upload
    home --> share
    upload --> transfers
    upload --> crypto
    share --> transfers
    share --> crypto
    transfers --> crypto
    crypto --> wasmFE
    crypto --> webcrypto

    srv --> appjs
    srv --> dbcfg
    srv --> clsvc
    dbcfg --> schema
    appjs --> rfiles
    appjs --> rtrans
    rfiles --> authmw
    rfiles --> ctrl
    ctrl --> model
    ctrl --> dlsvc
    ctrl --> authmw
    dlsvc --> dbcfg
    dlsvc --> clsvc
```

---

## 4. Internal Module Dependency Map

| Source File | Imports / Uses | Used By | Primary Responsibility |
| --- | --- | --- | --- |
| `frontend/index.html` | `/assets/images/bytesafe.svg`, `/src/main.jsx` | Vite build, `backend/src/routes/transfer.js` | HTML shell, `no-referrer` meta policy, root mount node |
| `frontend/src/main.jsx` | `react`, `react-dom/client`, `react-router-dom`, `App.jsx`, `styles.css` | `frontend/index.html` | Mounts React tree inside `<StrictMode>` and `<BrowserRouter>` |
| `frontend/src/App.jsx` | `react-router-dom`, `Home.jsx`, `Share.jsx`, `ErrorPage.jsx` (`NotFound`) | `main.jsx` | Defines active SPA routes (`/`, `/download`, `/download/:fileId`, `*`) |
| `frontend/src/styles.css` | `../public/css/public.css` | `main.jsx` | Active transfer UI styles bundled by Vite |
| `frontend/src/pages/Home.jsx` | `UploadForm.jsx`, `Share.jsx` (`ReceiveForm`) | `App.jsx` | Landing page, tabbed Upload/Download workspace, scroll interactions |
| `frontend/src/pages/UploadForm.jsx` | `services/transfers.js`, `services/fileCrypto.js` (`maxBytes`) | `Home.jsx` | Drag-and-drop file picker, passcode/limit/expiry form, share link output |
| `frontend/src/pages/Share.jsx` | `services/transfers.js`, `services/fileCrypto.js` (`openFile`) | `App.jsx`, `Home.jsx` (`ReceiveForm`) | Link fragment stripping, availability check, download, retry-safe decryption |
| `frontend/src/pages/ErrorPage.jsx` | `react-router-dom` | `App.jsx` (`NotFound` only) | 404 fallback page (`ErrorPage` export is inactive) |
| `frontend/src/services/transfers.js` | `services/fileCrypto.js`, `fetch`, `crypto.subtle` | `UploadForm.jsx`, `Share.jsx` | Same-origin API calls, link parsing/generation, reservation-to-download sequence |
| `frontend/src/services/fileCrypto.js` | `hash-wasm` (`argon2id`), `crypto.subtle`, `crypto.getRandomValues` | `transfers.js`, `UploadForm.jsx`, `Share.jsx`, `backend/tests/files.js` | BSF1 encryption, decryption, HKDF, Argon2id, SHA-256, Base64URL helpers |
| `backend/src/server.js` | `node:fs`, `node:http`, `node:https`, `app.js`, `config/database.js`, `services/cleanup.js` | `package.json` scripts, `test-support/postman.js` | Env validation, TLS/HTTP listener creation, DB init, cleanup scheduler |
| `backend/src/app.js` | `express`, `helmet`, `routes/files.js`, `routes/transfer.js` | `server.js`, `tests/files.js` | Express app factory, Helmet CSP, `no-store`, HTTPS gate, `/health`, error handler |
| `backend/src/config/database.js` | `node:fs`, `node:path`, `mysql2/promise`, `database/schema.sql` | `server.js`, `services/downloads.js`, `tests/files.js` | MySQL pool creation with conditional TLS, schema initialization, tx wrapper |
| `backend/src/routes/files.js` | `express`, `express-rate-limit`, `controllers/files.js`, `middleware/authorization.js` | `app.js` | API rate limits, request hygiene checks, UUID param validation, route bindings |
| `backend/src/routes/transfer.js` | `node:path`, `express` | `app.js` | Serves built `/assets` and SPA `index.html` for active client routes |
| `backend/src/middleware/authorization.js` | `node:crypto` (`createHash`) | `routes/files.js`, `controllers/files.js` | UUIDv4 regex, generic `404` helper, Bearer token validation & SHA-256 hashing |
| `backend/src/controllers/files.js` | `node:stream/promises`, `node:stream`, `models/files.js`, `services/downloads.js`, `middleware/authorization.js` | `routes/files.js` | Header/envelope validation, upload/metadata/reserve/download orchestration |
| `backend/src/models/files.js` | `node:crypto` (`randomUUID`) | `controllers/files.js` | Parameterized SQL insert (`saveFile`) and metadata projection (`getMetadata`) |
| `backend/src/services/downloads.js` | `node:crypto` (`randomUUID`, `timingSafeEqual`), `config/database.js`, `services/cleanup.js` | `controllers/files.js`, `tests/files.js` | Row-locked token check, reservation creation, atomic consumption, finalization |
| `backend/src/services/cleanup.js` | SQL queries via passed pool | `server.js`, `services/downloads.js`, `tests/files.js` | Reservation lease expiry sweep, `delete_pending` transition, cascading deletion |

---

## 5. Frontend Architecture

The frontend is a **React 19 Single-Page Application** built with **Vite 8**.

- **Routing (`frontend/src/App.jsx`):** Uses `react-router-dom` `BrowserRouter` with only three active destinations:
  - `/` renders `Home` (landing sections + tabbed Upload/Download workspace).
  - `/download` and `/download/:fileId` render `Share` (dedicated recipient page).
  - `*` renders `NotFound` (404 fallback).
- **State Management:** Local React hooks (`useState`, `useRef`, `useEffect`). No global state store (Redux/Context/Zustand) is needed because each transfer workflow is self-contained inside `UploadForm` or `ReceiveForm`.
- **Fragment Handling & Privacy (`frontend/src/pages/Share.jsx`):**
  - When a share link containing `#<secret>` opens, `ReceiveForm` immediately calls `history.replaceState(history.state, '', location.pathname)` to remove the secret fragment from the address bar while retaining it in React memory.
  - `lookup.current ??= readShare(initialLink)` prevents React 19 `StrictMode` double-invocation from making duplicate metadata requests.
  - `Share.jsx` listens to `hashchange` and increments an `entry.id` key so navigating to another fragment on the same route resets `ReceiveForm` cleanly.
- **Retry-Safe Decryption:** If `openFile()` throws `OperationError` (wrong passcode or tampered payload), the downloaded `ArrayBuffer` remains in component state (`encrypted`) so the user can retry without consuming another download slot. Reloading the page discards that in-memory copy.
- **Build Output:** Vite outputs bundled JS/CSS to `frontend/dist/assets/` and copies `frontend/public/` verbatim into `frontend/dist/`. In production, Express serves `frontend/dist/index.html` and `frontend/dist/assets/` only.

---

## 6. Backend Architecture

The backend follows a clean layered Express 5 structure under `backend/src/`:

1. **Bootstrap Layer (`src/server.js`):** Reads environment variables, selects either HTTP (proxy-terminated) or HTTPS (direct local TLS), initializes the MySQL pool and schema, starts the 60-second background cleanup timer (`.unref()` so it does not keep the event loop alive unnecessarily), and starts listening.
2. **Application Layer (`src/app.js`):** Pure factory `createApp(pool, trustedProxy)` — decoupled from network binding and process env so tests can mount it on ephemeral loopback ports (`port 0`). Configures Helmet CSP, disables ETags, enforces `Cache-Control: no-store`, enforces HTTPS (`req.secure`), exposes `/health`, mounts routers, and installs a generic error handler.
3. **Routing & Middleware Layer (`src/routes/files.js`, `src/routes/transfer.js`, `src/middleware/authorization.js`):** Enforces rate limits, rejects query strings and unexpected headers/bodies, enforces `Content-Type: application/octet-stream` on uploads, validates UUIDv4 path parameters, and parses/hashes Bearer tokens.
4. **Controller Layer (`src/controllers/files.js`):** Validates salt, download limit, expiry duration, `BSF1` framing, and reservation UUID headers; orchestrates model/service calls; manages response streaming and `finally` cleanup.
5. **Service Layer (`src/services/downloads.js`, `src/services/cleanup.js`):** Encapsulates all concurrency-sensitive state transitions, row locking, constant-time token digest verification, lease management, and cascading deletion.
6. **Data Access Layer (`src/models/files.js`, `src/config/database.js`):** Parameterized `mysql2/promise` queries, automatic schema bootstrap, and transaction rollback wrapper.

---

## 7. Backend Request-Processing Pipeline

```mermaid
flowchart TD
    Req["Incoming HTTP(S) Request"] --> Trust["Express trust proxy\n(only if TRUST_PROXY is set)"]
    Trust --> Helmet["Helmet Security Headers & CSP\n(script-src 'self' 'wasm-unsafe-eval')"]
    Helmet --> NoStore["Set Cache-Control: no-store"]
    NoStore --> HTTPS{"req.secure == true?"}
    HTTPS -- No --> E400HTTPS["400 { error: 'HTTPS required.' }"]
    HTTPS -- Yes --> Match{"Route match?"}

    Match -- "GET /health" --> DBPing["SELECT 1 on MySQL pool"]
    DBPing --> H200["200 { status: 'ok' }"]

    Match -- "/api/files/*" --> Hygiene{"Query string or\nContent-Disposition?"}
    Hygiene -- Yes --> E400Meta["400 { error: 'Unexpected request metadata.' }"]
    Hygiene -- No --> BodyCheck{"POST / ?"}
    BodyCheck -- "Yes, bad Content-Type" --> E415["415 { error: 'Use application/octet-stream.' }"]
    BodyCheck -- "No, has body / TE" --> E400Body["400 { error: 'Unexpected request body.' }"]
    BodyCheck -- OK --> ParamCheck{"Has :fileId?"}
    ParamCheck -- "Invalid UUIDv4" --> E404["404 { error: 'File unavailable.' }"]
    ParamCheck -- "Valid / None" --> RL["Rate Limiter\n(10/min upload, 60/min attempts)"]
    RL -- Exceeded --> E429["429 Rate Limit Error"]
    RL -- Allowed --> AuthCheck{"Route needs\nBearer token?"}
    AuthCheck -- "Yes, invalid/missing" --> E404
    AuthCheck -- "Yes, valid" --> HashTok["SHA-256(token) -> req.tokenHash\ntoken.fill(0)"]
    AuthCheck -- No --> Handler
    HashTok --> Handler["Raw parser (POST / only, 50 MiB)\n-> Controller -> Model / Service"]
    Handler --> Resp["200 / 201 / 400 / 404"]

    Match -- "/assets/* or SPA routes" --> StaticServe["Serve frontend/dist"]
    Match -- Other --> E404Route["404 { error: 'Route unavailable.' }"]

    Handler -.->|"Error / >50 MiB"| ErrHandler["Global Error Handler\n413 / 4xx / 500 generic JSON"]
    DBPing -.->|"DB Error"| ErrHandler
```

---

## 8. Database Architecture

ByteSafe uses two InnoDB tables defined in `backend/database/schema.sql`:
- `bytesafe_files`: Stores the encrypted `LONGBLOB` envelope, SHA-256 hash of the access token (`BINARY(32)`), Argon2id salt (`BINARY(16)`), cryptographic parameters, download limits/counts, lifecycle status (`active`, `exhausted`, `delete_pending`), and UTC timestamps (`DATETIME(3)`).
- `bytesafe_reservations`: Tracks single-use download leases (`reserved`, `streaming`, `completed`, `expired`, `cancelled`) linked via foreign key `file_id` with `ON DELETE CASCADE`.

Database schema initialization runs automatically on server startup inside `initializeDatabase(pool)` by splitting `backend/database/schema.sql` on `;` and running each `CREATE TABLE IF NOT EXISTS` statement.

---

## 9. Deployment Topologies

```mermaid
flowchart TB
    subgraph Dev["Mode A: Live Development (Two Processes)"]
        DUser["Browser\nhttps://127.0.0.1:5173"]
        Vite["Vite Dev Server\nHTTPS (localhost-*.pem)\nProxies /api -> :4000"]
        DevBE["Express Backend\nhttps://127.0.0.1:4000"]
        DevDB[("Local / Railway /\nTemp MySQL")]
        DUser --> Vite --> DevBE --> DevDB
    end

    subgraph Local["Mode B: Single-Origin Local / Demo"]
        LUser["Browser\nhttps://127.0.0.1:4000"]
        LBE["Express Backend (TLS)\nServes frontend/dist + /api"]
        LDB[("MySQL 8 Local (.env.local)\nor Temp MySQL 8.4 (postman)\nor Railway MySQL (.env)")]
        LUser --> LBE --> LDB
    end

    subgraph Prod["Mode C: Reverse-Proxied Deployment (TRUST_PROXY set)"]
        PUser["Sender & Receiver\nhttps://bytesafe.example"]
        Proxy["Trusted TLS Terminator\n(Sets X-Forwarded-Proto: https)"]
        PBE["Express Backend (HTTP 0.0.0.0:PORT)\nTRUST_PROXY = proxy IP/CIDR"]
        PDB[("Managed MySQL 8/9\n(TLS + MYSQL_CA_FILE if private CA)")]
        PUser --> Proxy --> PBE --> PDB
    end
```

| Mode | Command | Listener | Frontend Served By | Database Source |
| --- | --- | --- | --- | --- |
| Temporary demo | `npm.cmd run postman` (in `backend/`) | HTTPS `127.0.0.1:4000` | Express (`frontend/dist`) | Ephemeral `mysql-memory-server` 8.4.x |
| Local MySQL | `npm.cmd run local` (in `backend/`) | HTTPS `127.0.0.1:4000` | Express (`frontend/dist`) | `MYSQL_URL` in `backend/.env.local` |
| Shared Railway MySQL | `npm.cmd run railway` (in `backend/`) | HTTPS `127.0.0.1:4000` | Express (`frontend/dist`) | `MYSQL_PUBLIC_URL` in `backend/.env` |
| Vite Live Dev | `npm.cmd run dev` (in `frontend/`) | HTTPS `127.0.0.1:5173` | Vite (proxies `/api` to `:4000`) | Whatever backend is running on `:4000` |
| Proxied Production | `TRUST_PROXY=<cidr>` + `npm start` | HTTP `0.0.0.0:PORT` | Express (`frontend/dist`) | `MYSQL_PUBLIC_URL` or `MYSQL_URL` |

> **Cross-Device Note:** Links created on `https://127.0.0.1:4000` reference loopback and only resolve to the opening device. Testing across two laptops requires either a shared HTTPS deployment or both laptops running Express at the exact same address/port connected to the same shared MySQL database.

---

## 10. Active vs. Inactive / Legacy Artifacts

Earlier commits (`9b53681` and `fdaec13`, described in `docs/PHASE_1` through `docs/PHASE_4A`) used an account-based EJS/Multer/JSON-registry architecture. Commit `90b9d38` replaced the active application with the zero-account encrypted React + Express 5 + MySQL system, while retaining several inactive source files:

- **Active Backend:** All files under `backend/src/`, `backend/database/schema.sql`, `backend/tests/files.js`, `backend/test-support/*`, `backend/postman/*`.
- **Active Frontend:** `index.html`, `vite.config.js`, `src/main.jsx`, `src/App.jsx`, `src/styles.css`, `src/pages/Home.jsx`, `src/pages/UploadForm.jsx`, `src/pages/Share.jsx`, `src/pages/ErrorPage.jsx` (`NotFound` export only), `src/services/fileCrypto.js`, `src/services/transfers.js`, `public/css/public.css`, and three assets (`bytesafe.svg`, `hero-paper-planes.png`, `collaborative-teamwork-file-sharing.png`).
- **Inactive Frontend Source Files:** `src/pages/Admin.jsx`, `AuthPage.jsx`, `Dashboard.jsx`, `Login.jsx`, `Settings.jsx`, `Signup.jsx`, `Waiting.jsx`, `ErrorPage` export in `ErrorPage.jsx`, and `src/services/api.js`.
- **Inactive Public Assets / CSS:** `public/css/admin.css`, `auth.css`, `dashboard.css`, `public/assets/icons/settings.svg`, `collaborative-file-sharing-scene.png`, `friendly-file-sharing-collaboration.png`, `friendly-file-sharing-collaboration-1.png`.
- **Legacy Documentation:** All five files in `docs/` (`PHASE_1` through `PHASE_4A`) document the superseded JSON-registry/EJS architecture.

---

## 11. Notable Architectural Observations

1. **Full In-Memory Envelope Buffering:** Although the download controller comment mentions "Stream file", both upload (`express.raw`) and download (`SELECT f.encrypted_package` + `Readable.from([data])`) buffer up to 50 MiB in Node.js memory per concurrent transfer.
2. **Legacy Assets Copied to `frontend/dist`:** Because Vite copies `frontend/public/` verbatim to `frontend/dist/`, inactive assets under `public/assets/` are still exposed under `/assets/*` (while `public/css/{admin,auth,dashboard}.css` are blocked because `routes/transfer.js` does not mount `/css`).
3. **Unused `hash-wasm` Backend Runtime Dependency:** `hash-wasm` is listed under `dependencies` in `backend/package.json`, though only `backend/test-support/client.js` (not `backend/src/`) imports it.
4. **Database TLS Option Quirk:** In `backend/src/config/database.js`, when `caFile` is absent and the host is non-local, `ssl` is set to `{ verifyIdentity: true }`. Note that Node.js `tls.connect` uses `rejectUnauthorized` (default `true`) and `checkServerIdentity`, not `verifyIdentity`, so hostname/CA validation relies on Node's default TLS behavior rather than that custom key.
5. **Single-Process Rate Limiting:** `express-rate-limit` uses its default in-memory store, meaning rate-limit counters are scoped per Node.js process and reset on restart.

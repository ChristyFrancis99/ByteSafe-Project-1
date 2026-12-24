# ByteSafe — Installation, Configuration & Execution Guide

**Document Purpose:** Complete developer setup and troubleshooting guide grounded in `README.md`, `backend/README.md`, `backend/.env.example`, `backend/package.json`, `frontend/package.json`, and `frontend/vite.config.js`.

> **Security Notice:** Never commit `.env`, `.env.local`, `*.pem`, or `*.key` files to Git, and never place real passwords, tokens, or connection URLs in documentation. Both `.gitignore` and `backend/.gitignore` exclude these files.

---

## Table of Contents

1. [Prerequisites](#1-prerequisites)
2. [Install Dependencies and Build Frontend](#2-install-dependencies-and-build-frontend)
3. [Generate Local HTTPS Certificates](#3-generate-local-https-certificates)
4. [Environment Variable Reference](#4-environment-variable-reference)
5. [Running the Application (Three Database Modes)](#5-running-the-application-three-database-modes)
   - [5.1 Mode 1 — Temporary Disposable MySQL (`npm run postman`)](#51-mode-1--temporary-disposable-mysql-npm-run-postman)
   - [5.2 Mode 2 — Local MySQL 8 (`npm run local`)](#52-mode-2--local-mysql-8-npm-run-local)
   - [5.3 Mode 3 — Shared Railway MySQL (`npm run railway`)](#53-mode-3--shared-railway-mysql-npm-run-railway)
6. [Using the Application (Sender & Receiver)](#6-using-the-application-sender--receiver)
7. [Live Frontend Development Mode](#7-live-frontend-development-mode)
8. [Running Automated Tests](#8-running-automated-tests)
9. [Manual Testing with Postman Desktop](#9-manual-testing-with-postman-desktop)
10. [Database Initialization](#10-database-initialization)
11. [Troubleshooting Guide](#11-troubleshooting-guide)

---

## 1. Prerequisites

- **Node.js `22.18.0` or newer** (specified in `backend/package.json` `engines.node`). Check with:
  ```powershell
  node -v
  ```
- **npm** (bundled with Node.js). On Windows PowerShell, use `npm.cmd` to avoid script execution policy errors.
- **Git for Windows** (provides `openssl.exe` at `C:\Program Files\Git\usr\bin\openssl.exe` for generating local HTTPS certificates).
- **MySQL 8.0+ / 9.x** *(only required for Mode 2 Local MySQL or Mode 3 Railway; Mode 1 and `npm test` auto-manage a disposable MySQL 8.4 instance).*
- **Modern HTTPS-capable browser** supporting Web Crypto API (`crypto.subtle`) and WebAssembly (for Argon2id via `hash-wasm`).

---

## 2. Install Dependencies and Build Frontend

Run from the repository root (`ByteSafe-Project-1`):

```powershell
# 1. Install locked frontend dependencies (React 19, Vite 8, hash-wasm)
npm.cmd --prefix frontend ci

# 2. Build the production React bundle into frontend/dist/
npm.cmd --prefix frontend run build

# 3. Switch to backend/ and install locked backend dependencies
Set-Location backend
npm.cmd ci
```

Why each command matters:
- `npm ci` installs exact locked versions from `package-lock.json` reproducibly.
- `frontend run build` compiles React + CSS into `frontend/dist/`, which Express serves directly in single-origin mode.
- The old root-level `node_modules/` (if present from before commit `90b9d38`) is no longer used and may be safely deleted.

---

## 3. Generate Local HTTPS Certificates

ByteSafe rejects plain HTTP requests (`400 HTTPS required.`) and browsers disable Web Crypto (`crypto.subtle`) on insecure origins. Run this **once per computer** inside `backend/`:

```powershell
& 'C:/Program Files/Git/usr/bin/openssl.exe' req -x509 -newkey rsa:2048 -nodes `
  -keyout localhost-key.pem -out localhost-cert.pem -days 90 `
  -subj '/CN=localhost' -addext 'subjectAltName=DNS:localhost,IP:127.0.0.1'
```

*(Note: On macOS/Linux, replace `'C:/Program Files/Git/usr/bin/openssl.exe'` with `openssl`.)*

This creates two gitignored files inside `backend/`:
- `localhost-key.pem` — private TLS key (keep local and private).
- `localhost-cert.pem` — public self-signed TLS certificate valid for 90 days for `localhost` and `127.0.0.1`.

---

## 4. Environment Variable Reference

Template: `backend/.env.example`.

| Variable | Required? | Default | Purpose |
| --- | --- | --- | --- |
| `MYSQL_PUBLIC_URL` | One of `MYSQL_PUBLIC_URL` or `MYSQL_URL` | *(none)* | Checked **first** (`process.env.MYSQL_PUBLIC_URL \|\| process.env.MYSQL_URL`). Format: `mysql://<USER>:<PASSWORD>@<HOST>:<PORT>/<DATABASE>` (URL-encode special characters in password). No query strings or hash fragments allowed. |
| `MYSQL_URL` | Fallback if `MYSQL_PUBLIC_URL` is blank | *(none)* | Private/local MySQL connection URL in the same `mysql://` format. |
| `MYSQL_CA_FILE` | Conditional | *(none)* | Path to MySQL server's trusted CA certificate (e.g., `mysql-ca.pem` for Railway, `mysql-local-ca.pem` for local MySQL 8 with `caching_sha2_password`). |
| `PORT` | No | `4000` | HTTP/HTTPS listener port. |
| `TLS_KEY_FILE` | When `TRUST_PROXY` is unset | `localhost-key.pem` | Local HTTPS private key path (relative to `backend/`). |
| `TLS_CERT_FILE` | When `TRUST_PROXY` is unset | `localhost-cert.pem` | Local HTTPS certificate path (relative to `backend/`). |
| `TRUST_PROXY` | Only behind a TLS terminator | *(unset)* | Sets Express `trust proxy` (use trusted IP/CIDR list). When set, Express listens on plain HTTP `0.0.0.0:<PORT>` and trusts forwarded `X-Forwarded-Proto: https`. |

> **Important Legacy Note:** A root-level `.env` containing `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, and `SESSION_SECRET` is from the pre-`90b9d38` architecture and is **completely ignored** by `backend/src/server.js`.

---

## 5. Running the Application (Three Database Modes)

Run **only one** backend server at a time on port `4000` from inside `backend/`:

### 5.1 Mode 1 — Temporary Disposable MySQL (`npm run postman`)
Fastest option for a quick demo or Postman run; requires no MySQL installation:
```powershell
Set-Location backend
npm.cmd run postman
```
- Downloads MySQL `8.4.x` via `mysql-memory-server` on first use.
- Automatically configures a local connection URL and ignores `.env` / `MYSQL_CA_FILE` / `TRUST_PROXY`.
- **Warning:** All uploaded data is discarded when you stop the server (`Ctrl+C`).

### 5.2 Mode 2 — Local MySQL 8 (`npm run local`)
Uses `backend/.env.local`:
1. Ensure a MySQL 8 database named `bytesafe` exists:
   ```sql
   CREATE DATABASE IF NOT EXISTS bytesafe;
   ```
2. Copy the template once if needed:
   ```powershell
   Set-Location backend
   Copy-Item .env.example .env.local
   ```
3. Edit `backend/.env.local` (leave `MYSQL_PUBLIC_URL` blank):
   ```dotenv
   MYSQL_PUBLIC_URL=
   MYSQL_URL=mysql://<USER>:<URL_ENCODED_PASSWORD>@127.0.0.1:3306/bytesafe
   MYSQL_CA_FILE=mysql-local-ca.pem
   PORT=4000
   TLS_KEY_FILE=localhost-key.pem
   TLS_CERT_FILE=localhost-cert.pem
   TRUST_PROXY=
   ```
4. **If local MySQL 8 uses `caching_sha2_password` (default on Windows):** copy its `ca.pem` from an **Administrator** PowerShell (do **not** overwrite your Railway `mysql-ca.pem`):
   ```powershell
   Copy-Item "C:\ProgramData\MySQL\MySQL Server 8.0\Data\ca.pem" "D:\Aadesh\Project\Bytesafe Project-1\ByteSafe-Project-1\backend\mysql-local-ca.pem"
   icacls "D:\Aadesh\Project\Bytesafe Project-1\ByteSafe-Project-1\backend\mysql-local-ca.pem" /grant "$($env:USERNAME):(R)"
   ```
   *(If your local MySQL account uses `mysql_native_password` or does not require TLS, leave `MYSQL_CA_FILE=` blank.)*
5. Start the server:
   ```powershell
   npm.cmd run local
   ```

### 5.3 Mode 3 — Shared Railway MySQL (`npm run railway`)
Uses `backend/.env`:
1. In Railway, enable **Public Access** on your MySQL service (`Settings -> Networking`) and copy `MYSQL_PUBLIC_URL` from **Variables**.
2. Copy the template once if needed:
   ```powershell
   Set-Location backend
   Copy-Item .env.example .env
   ```
3. Populate `backend/.env`:
   ```dotenv
   MYSQL_PUBLIC_URL=mysql://<USER>:<PASSWORD>@<RAILWAY_HOST>:<PORT>/railway
   MYSQL_URL=
   MYSQL_CA_FILE=mysql-ca.pem
   PORT=4000
   TLS_KEY_FILE=localhost-key.pem
   TLS_CERT_FILE=localhost-cert.pem
   TRUST_PROXY=
   ```
   Place the Railway MySQL CA certificate in `backend/mysql-ca.pem` if the server uses a private CA.
4. Start the server (`npm.cmd run railway` or `npm.cmd start`):
   ```powershell
   npm.cmd run railway
   ```

*(You should see `ByteSafe API listening on port 4000` and `Send or receive a file at https://127.0.0.1:4000/`.)*

---

## 6. Using the Application (Sender & Receiver)

1. Open `https://127.0.0.1:4000/` and accept/trust your local self-signed certificate warning.
2. Verify database connectivity: `https://127.0.0.1:4000/health` (expected: `{"status":"ok"}`).
3. **Sender (Upload tab):** Select a file (encrypted size must fit within `50 MiB`), enter a long unique passcode, choose `1–10` downloads and expiry (`1 hour`, `24 hours`, or `7 days`), click **Create share link**, and copy the **entire** link including `#...`. Send the passcode over a separate channel.
4. **Receiver (Download tab or direct link):** Open the link in a private window or paste it into **Download**, enter the passcode, and click **Decrypt & download**. If you mistype the passcode, retry in the same tab without consuming another download slot.

> **Testing across two devices:** A `127.0.0.1` URL always points to the local computer opening it. To test across laptops, either deploy behind a shared HTTPS URL or run ByteSafe at the same local URL/port on both laptops connected to the same shared MySQL database.

---

## 7. Live Frontend Development Mode

1. Leave the backend running on `https://127.0.0.1:4000`.
2. In a second terminal from the repository root:
   ```powershell
   npm.cmd --prefix frontend run dev
   ```
   Vite (`frontend/vite.config.js`) reuses `backend/localhost-cert.pem` and `backend/localhost-key.pem`, serves `https://127.0.0.1:5173`, and proxies `/api` to `https://127.0.0.1:4000`.
3. Rebuild `frontend/dist` after editing frontend files when switching back to single-origin Express serving:
   ```powershell
   npm.cmd --prefix frontend run build
   ```

---

## 8. Running Automated Tests

From the repository root:
```powershell
npm.cmd --prefix frontend run build
Set-Location backend
npm.cmd test
```
Runs `node --test tests/files.js` against an isolated ephemeral MySQL `8.4.x` instance (downloads the binary on first run). Ignores `.env` and `.env.local`.

---

## 9. Manual Testing with Postman Desktop

1. Start the backend (`npm.cmd run postman` for disposable DB, or `npm.cmd run railway` for Railway DB).
2. In Postman Desktop: **Settings → App settings → Certificates** → enable **CA certificates** → select `backend/localhost-cert.pem` *(never select the private key!)*.
3. Import `backend/postman/ByteSafe.postman_collection.json`.
4. Open **Upload encrypted sample → Body → binary**, pick `backend/postman/sample.bsf`, and save the request.
5. Run the entire collection once **in order** (all 8 requests should pass, including the three expected `404` checks). If running manually, download within `60` seconds of reserving.

---

## 10. Database Initialization

You do **not** need to execute `backend/database/schema.sql` manually. On startup, `initializeDatabase(pool)` in `backend/src/config/database.js` automatically runs `CREATE TABLE IF NOT EXISTS` for both `bytesafe_files` and `bytesafe_reservations`. For uploads near 50 MiB, ensure MySQL's `max_allowed_packet` exceeds 50 MiB plus query overhead.

---

## 11. Troubleshooting Guide

| Symptom / Error | Likely Cause | Resolution |
| --- | --- | --- |
| `Set MYSQL_PUBLIC_URL or MYSQL_URL in backend/.env.` | Running `npm start` without populating `backend/.env`, or running `npm run local` with blank `MYSQL_URL`. | Populate `MYSQL_URL` in `backend/.env.local` or `MYSQL_PUBLIC_URL` in `backend/.env`. |
| `ByteSafe startup failed. Check TLS and MySQL settings. ENOENT` | Missing `localhost-key.pem`, `localhost-cert.pem`, or `MYSQL_CA_FILE`. | Run the OpenSSL command (Section 3) inside `backend/`, and verify `MYSQL_CA_FILE` points to an existing file. |
| `PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED` | Local MySQL 8 uses `caching_sha2_password` without TLS (`MYSQL_CA_FILE` blank). | Copy local MySQL `Data\ca.pem` to `backend/mysql-local-ca.pem` from an Administrator PowerShell and set `MYSQL_CA_FILE=mysql-local-ca.pem`. |
| `HANDSHAKE_SSL_ERROR: self-signed certificate in certificate chain` | Wrong CA certificate configured (e.g., using Railway `mysql-ca.pem` against local `MySQL80`). | Keep Railway CA in `mysql-ca.pem` (`.env`) and local MySQL CA in `mysql-local-ca.pem` (`.env.local`). |
| `Invalid MySQL URL` | URL does not start with `mysql://`, is missing database name, or has `?query`/`#hash` parameters. | Use clean `mysql://user:pass@host:port/dbname` with URL-encoded special characters. |
| `{"error":"HTTPS required."}` | Accessed `http://` instead of `https://`, or missing `X-Forwarded-Proto: https` behind a proxy. | Use `https://127.0.0.1:4000/` or configure `TRUST_PROXY` correctly. |
| Browser says `Use HTTPS to open ByteSafe in a supported browser.` | `crypto.subtle` unavailable (plain HTTP or unsupported browser). | Open over HTTPS (`https://127.0.0.1:4000/` or `https://127.0.0.1:5173/`). |
| `Cannot copy C:\ProgramData\MySQL\MySQL Server 8.0\Data\ca.pem: Access is denied` | Windows ACL protects the MySQL `Data` directory from non-admin users. | Open PowerShell **as Administrator** to copy `ca.pem` and grant read permission (`icacls`). |
| `404` on `/` after pulling updates | `frontend/dist` has not been built yet. | Run `npm.cmd --prefix frontend run build` from repo root. |
| `413 {"error":"Upload exceeds 50 MiB."}` | Encrypted package (file + metadata + 32 B overhead) exceeds `52,428,800` bytes. | Choose a smaller file. |
| `curl.exe` certificate error | `curl` doesn't trust self-signed cert by default. | Use `curl.exe --cacert backend/localhost-cert.pem https://127.0.0.1:4000/health`. |

# ByteSafe

ByteSafe is a React and Vite single-page frontend served by Node.js and Express 5, with MySQL-backed account and session storage. A signed-in user can upload a file, set an expiry and download limit, and share a link with a recipient.

> **Current storage model:** uploaded files and share records are stored on the app host. File contents are not encrypted in the current upload/download flow.

## Features

- Server checked administrator console at `/admin` with registration review and user status controls

- Account signup and login with email or username
- Homepage upload cap of 5 MiB and server-enforced 1–3 downloads; the endpoint still requires an approved signed-in account
- Registered dashboard upload cap of 1 GiB per file
- Homepage shares allow 1–3 downloads; registered shares allow 1–10
- Share names and descriptions, with server-validated download limits
- Link expiry after 1 hour, 24 hours (default) or 7 days
- Share links that recipients can open without an account
- Dashboard download by transfer ID or share key, with progress feedback
- Owner previews for supported image, audio, video, and PDF files
- Profile, team, and password settings
- MySQL-backed account and session storage

### Admin panel setup

For an existing database, apply `database/migrations/admin-migration.sql` once. The migration preserves current accounts as approved regular users. If the admin migration was already applied before the ban option was added, also apply `database/migrations/user-ban-migration.sql` once. Review the `users` table, then use the commented SQL at the bottom of the admin migration to promote a specific account to admin. Never assign roles from browser supplied email or profile data. New databases created from `database/schema.sql` include the admin fields and settings table; promote the first administrator manually after creating the account.

The admin interface uses MySQL for role, approval and account status checks on every protected request. Usage totals and download events are not stored in the current share registry, so unavailable metrics are labeled as such. The only admin setting currently persisted is the guest-upload flag; it is not enforced by the homepage upload endpoint, which continues to require an approved session. The disabled 5 GB quota fields in the legacy admin design were not implemented; current limits are 1 GiB per registered upload, 5 MiB for the homepage endpoint, and 1–3 or 1–10 downloads for homepage or registered shares. Permanent account deletion removes that user's share records and associated stored files.

The database schema has `upload_limit_bytes` and `download_limit_bytes` columns, but the current application does not enforce aggregate per-account byte quotas. The configured per-file upload caps and per-share download limits are enforced. The JSON share registry serializes reservations only inside one Node.js process; multi-process or multi-host deployments require transactional quota storage (for example, a database row update with a conditional remaining-count check) before they can guarantee the download cap. Do not treat the schema defaults as active quota policy.

## How a share works

```text
Sign in → Upload a file → Set a download limit → Copy the share link
                                                        ↓
Recipient opens the link → Reviews file details → Downloads the file
```

## Requirements

- Node.js 24 or later
- MySQL 8

## Local setup

Follow these steps in order. You need **Node.js 24 or later** and **MySQL 8** installed and running. In the commands below, run PowerShell from the ByteSafe project folder (the folder containing `package.json`).

### 1. Create the database

Open PowerShell and connect to MySQL as its administrator:

```powershell
mysql -u root -p
```

Enter your MySQL administrator password when prompted. At the `mysql>` prompt, paste these lines, replacing the sample app password with one you choose and remember:

```sql
CREATE DATABASE secure_file_transfer;
CREATE USER 'sft_app'@'localhost' IDENTIFIED BY 'choose_a_strong_password';
GRANT SELECT, INSERT, UPDATE, DELETE ON secure_file_transfer.* TO 'sft_app'@'localhost';
exit
```

Back at the normal PowerShell prompt, load ByteSafe's table definitions:

```powershell
Get-Content database/schema.sql | mysql -u root -p
```

Enter the MySQL administrator password again. This creates the tables ByteSafe needs.

### 2. Set up the app's private settings

Make your local settings file from the example, then open it in Notepad:

```powershell
Copy-Item .env.example .env
notepad .env
```

In `.env`, set `DB_PASSWORD` to the app password you chose above. Generate a private session secret by running this in a second PowerShell window:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Copy the long value it prints into `SESSION_SECRET`, replacing the example value. Save and close Notepad. Leave the other database settings as shown (`sft_app`, `secure_file_transfer`, and `localhost`). Keep `.env` private; it contains passwords and is not committed to Git.

### 3. Install and run ByteSafe

In PowerShell, from the project folder, install both package sets and build the React app that Express serves:

```powershell
npm ci
npm --prefix frontend ci
npm run build
```

Start the app:

```powershell
npm run dev
```

Leave this window open while using ByteSafe, then visit [http://localhost:3000](http://localhost:3000) in your browser. To stop the app, press `Ctrl+C` in that PowerShell window. For a normal start without the development file watcher, use `npm start` instead.

If port 3000 is already in use, start ByteSafe on port 3001 with these commands in the same PowerShell window:

```powershell
$env:PORT = '3001'
npm run dev
```

Then visit [http://localhost:3001](http://localhost:3001).

### Production configuration

Build the React client before starting Express. Run Express with `NODE_ENV=production`, a strong `SESSION_SECRET`, and a MySQL account restricted to the application database. Production startup refuses a database connection unless MySQL TLS is enabled with `DB_SSL=true` or `DB_SSL_CA` points to a PEM CA bundle. Both certificate-chain and server-name checks are enabled. Use an HTTPS reverse proxy for browser traffic; Express sets secure session cookies and HSTS in production. If TLS terminates at a proxy, set `TRUST_PROXY` to its exact IP address or CIDR so Express can safely recognize HTTPS requests.

PowerShell example (supply secrets through your deployment secret manager or protected environment):

```powershell
$env:NODE_ENV = 'production'
$env:DB_SSL = 'true'
$env:TRUST_PROXY = '10.0.0.10'
npm ci --omit=dev
npm --prefix frontend ci
npm run build
npm start
```

For a private database CA, set `DB_SSL_CA` to the PEM bundle path instead of relying on Node's default trust roots. The production database host certificate must match `DB_HOST`.

The 1 GiB registered upload limit also requires matching reverse-proxy/load-balancer body-size limits, request and upstream timeouts, and enough temporary and permanent disk capacity for concurrent uploads. Those infrastructure settings are not part of this repository and must be configured and tested in the deployment environment.

## Implementation walkthrough

This section describes the current request flow in the order it happens.

### 1. Start the server and middleware

`backend/app.js` configures Express, installs the shared security modules, registers APIs and serves the Vite production build. `backend/server.js` waits for MySQL and starts the server.

### 2. Create an account and start a session

1. React signup and login pages bootstrap a CSRF token from `GET /api/auth/csrf`.
2. `security/authentication/authRoutes.js` sends JSON form requests to `security/authentication/authController.js`.
3. The controller validates submitted data, checks unique email and username values, and hashes passwords with bcrypt.
4. On successful login, the app regenerates the session and stores the signed-in user there.

### 3. Upload and create a share

1. The signed-in user submits the React dashboard form.
2. After CSRF and session checks, Multer accepts one file up to 1 GiB under `backend/uploads/` for registered users; the homepage endpoint remains capped at 5 MiB.
3. `backend/controllers/fileController.js` rejects unexpected fields and validates the share name, description, download limit and required expiry duration.
4. The server generates a random share key and saves the upload metadata, owner ID, download allowance and UTC deadline in `backend/uploads/shares.json`.
5. The dashboard displays the saved deadline and remaining downloads alongside the copy-link control.

### 4. Open and download a share

1. A recipient opens `/?key=<share-key>`; an account is not required.
2. The app checks the share record, confirms the file exists, and shows its details and remaining download count.
3. The recipient submits the share key, or a signed-in user enters it in the dashboard Download view.
4. The download handler rechecks the key, expiry and remaining count, then reserves one download and saves the updated metadata before sending the file.

### 5. Update account settings

The settings page submits profile, team, and password changes through `/api/settings` to `backend/controllers/settingsController.js`. Changes require a valid signed-in session and CSRF token.

## Project structure

```text
.
├── frontend/                 # React, Vite, public assets, CSS and API client
├── backend/                  # Express app/server, routes, controllers, services, tests and runtime uploads
├── database/                 # MySQL connection, schema and migrations
├── security/                 # Authentication, authorization, CSRF, session, validation and security config
├── .env                      # Local secrets; ignored by Git
├── .env.example              # Safe configuration template
├── .gitignore                # Excludes dependencies, builds and private uploads
├── .gitattributes            # Repository text and line-ending rules
├── README.md                 # Setup and operational documentation
├── package.json              # Backend dependencies and root build/test/start scripts
└── package-lock.json         # Reproducible backend dependency install
```

The root keeps the backend package manifest and lockfile because they provide the documented root commands and backend dependencies. `frontend/package.json` and its lockfile are required to install and build the separate Vite client. Root `node_modules/` is a local install directory and ignored by Git. The local `.env` is kept outside source folders and ignored.

Runtime uploads and `shares.json` live under `backend/uploads/` and are ignored by Git. They were preserved during this reorganization. The registry contains bearer share keys and private file metadata. If registry data was pushed in prior Git history, treat affected links as exposed and coordinate link revocation and history cleanup before sharing the repository. The `backend/services/fileEncryption.js` helper is not connected to the active upload/download flow.
## Routes

| Path                  | Purpose                                                    | Access               |
| --------------------- | ---------------------------------------------------------- | -------------------- |
| `/`                   | React homepage, or recipient share page when `?key=` is provided | Public            |
| `/signup`             | Create an account                                          | Public               |
| `/login`              | Sign in with email or username                             | Public               |
| `/logout`             | End the current session                                    | Signed-in user, POST |
| `/dashboard`          | Upload and download workspace                              | Signed-in user data  |
| `/dashboard/settings` | Profile, team, and password settings                       | Signed-in user       |
| `/preview/:key`       | Preview an owned supported file                            | Signed-in user       |
| `/upload`             | Process an upload                                          | Signed-in user, POST |
| `/download`           | Process a share download                                   | Public, POST         |

Express serves the built React application for direct page navigation and refresh. The Vite development server proxies API, stylesheet and logout requests to Express.

### API inventory

- `GET /api/auth/csrf`, `POST /api/auth/login`, `POST /api/auth/signup`
- `GET /api/dashboard`, `POST /api/dashboard/upload`, `POST /api/dashboard/download`
- `POST /api/home/upload`, `GET /api/share?key=…`
- `GET /api/settings`, `POST /api/settings`, `POST /api/settings/team/invite`, `POST /api/settings/team/remove`
- `GET /api/admin/dashboard`, `POST /api/admin/users/:id/:action`, `POST /api/admin/settings`, `DELETE /api/admin/files/:key`

## Security and limitations

The app uses bcrypt password hashes, CSRF tokens, login and signup rate limits, HTTP-only session cookies, regenerated sessions after login, Helmet security headers, and a MySQL-backed session store. Sessions expire after 30 minutes of inactivity.

Current limitations:

- Uploaded files are stored on the app host in their original form; file contents are not encrypted.
- Share metadata is stored in `backend/uploads/shares.json`, not in MySQL.
- Homepage uploads are server-limited to 5 MiB and 3 downloads per share; registered uploads are server-limited to 1 GiB and 10 downloads per share.
- The JSON registry uses atomic replacement and serializes updates only within one Node.js process. It has no cross-process lock; run one application writer at a time. Multiple workers or replicas can lose concurrent updates or overspend a download quota.
- Expired files are denied at access time but are not automatically removed. The app has no built-in backup/recovery job. Back up the registry and upload directory together from a consistent snapshot, and protect backups with encrypted storage and access controls.
- [New shares expire automatically](backend/docs/PHASE_3_SENDER_CONTROLLED_EXPIRY.md). Expiry blocks access and leaves the files on disk. Legacy shares without expiry metadata retain their existing lifetime.
- Password-protected shares, QR codes, peer-to-peer transfers, and client-side encryption are not implemented in the active upload/download flow.

The app does not encrypt file contents itself. Protect the upload volume and backups with host or storage encryption and access controls. Browser traffic must use HTTPS at the reverse proxy. MySQL connections must use verified TLS in production as described above.

## Development commands

```sh
npm ci
npm --prefix frontend ci
npm run build       # Build the React frontend for Express
npm run dev         # Start Express on port 3000
npm start           # Start Express without the development file watcher
npm test            # Build the frontend, then run backend/tests/*.test.js
```

For live frontend editing, run `npm --prefix frontend run dev` in a second terminal and open the Vite URL it prints. Set up MySQL and `.env` before starting Express.

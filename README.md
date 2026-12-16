# ByteSafe

ByteSafe is a file sharing web app built with Node.js, Express, EJS, and MySQL. A signed-in user can upload a file, set a download limit, and share a link with a recipient.

> **Current storage model:** uploaded files and share records are stored on the app host. File contents are not encrypted in the current upload/download flow.

## Features

- Server checked administrator console at `/admin` with registration review and user status controls
- New password and Google registrations wait for approval before accessing protected dashboards

- Account signup and login with email or username
- Optional Google OAuth sign-in
- Dashboard upload for one file up to 50 MB
- Share names, descriptions, and download limits from 1 to 10
- Link expiry after 1 hour, 24 hours (default) or 7 days
- Share links that recipients can open without an account
- Dashboard download by transfer ID or share key, with progress feedback
- Owner previews for supported image, audio, video, and PDF files
- Profile, team, and password settings
- MySQL-backed account and session storage

### Admin panel setup

For an existing database, apply `database/admin-migration.sql` once. The migration preserves current accounts as approved regular users. Review the `users` table, then use the commented SQL at the bottom of that file to promote a specific account to admin. Never assign roles from browser supplied email or profile data. New databases created from `database/schema.sql` include the admin fields and settings table; promote the first administrator manually after creating the account.

The admin interface uses MySQL for role, approval and account status checks on every protected request. Usage totals and download events are not stored in this application's current share registry, so unavailable metrics are labeled as such. The settings form saves individual-file and guest restrictions; quota reset periods are undefined. Existing upload handling remains capped at 50 MB until the upload backend is updated to enforce the configurable 1 GB setting and per-user byte quotas. Permanent account deletion removes the account row, but uploaded files are not automatically purged.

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

### 1. Create the database and app user

Connect to MySQL as an administrator and create the database and a restricted account. Replace the example password with a strong local password.

```sql
CREATE DATABASE secure_file_transfer;
CREATE USER 'sft_app'@'localhost' IDENTIFIED BY 'replace_with_a_strong_password';
GRANT SELECT, INSERT, UPDATE, DELETE ON secure_file_transfer.* TO 'sft_app'@'localhost';
```

Import the tables from the project root. The schema selects the database and creates the `users` and `sessions` tables.

```powershell
Get-Content database/schema.sql | mysql -u root -p
```

On macOS or Linux:

```sh
mysql -u root -p < database/schema.sql
```

### 2. Configure environment variables

Copy the example configuration:

```powershell
Copy-Item .env.example .env
```

Set the database password and generate a private session secret:

```sh
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Put the generated value in `SESSION_SECRET` in `.env`. The local database settings should use `sft_app` and `secure_file_transfer`. Keep `.env` private and out of version control.

Google OAuth is optional. To enable it, create an OAuth 2.0 Web application client, register the callback URL `http://localhost:3000/auth/google/callback`, then set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Without those values, Google sign-in is unavailable and the app displays a setup message.

### 3. Install dependencies and start the app

```sh
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Use `npm start` to run without the development file watcher.

If another project already uses port 3000, run ByteSafe on a free port in a separate PowerShell terminal. This example leaves `.env` unchanged.

```powershell
$env:PORT = '3001'
npm run dev
```

Open [http://localhost:3001](http://localhost:3001) after ByteSafe reports that it is listening. If you use Google sign-in, its registered callback URL must match the port in use.

## Implementation walkthrough

This section describes the current request flow in the order it happens.

### 1. Start the server and middleware

`app.js` loads environment variables, configures Express and EJS, serves CSS and images, and installs Helmet, CSRF protection, sessions, and rate limits. It waits for the MySQL session store and database connection before listening on the configured port.

### 2. Create an account and start a session

1. The signup and login pages are rendered from `views/Signup.ejs` and `views/login.ejs`.
2. `routes/auth.js` sends requests to `controllers/authController.js`.
3. The controller validates submitted data, checks unique email and username values, and hashes passwords with bcrypt.
4. On successful login, the app regenerates the session and stores the signed-in user there.

### 3. Upload and create a share

1. The signed-in user submits the dashboard form in `views/index.ejs`.
2. After CSRF and session checks, Multer accepts one file up to 50 MiB under `uploads/`.
3. `controllers/fileController.js` rejects unexpected fields and validates the share name, description, download limit and required expiry duration.
4. The server generates a random share key and saves the upload metadata, owner ID, download allowance and UTC deadline in `uploads/shares.json`.
5. The dashboard displays the saved deadline and remaining downloads alongside the copy-link control.

### 4. Open and download a share

1. A recipient opens `/?key=<share-key>`; an account is not required.
2. The app checks the share record, confirms the file exists, and shows its details and remaining download count.
3. The recipient submits the share key, or a signed-in user enters it in the dashboard Download view.
4. The download handler rechecks the key, expiry and remaining count, then reserves one download and saves the updated metadata before sending the file.

### 5. Update account settings

The settings page submits profile, team, and password changes through `routes/fileRoutes.js` to `controllers/settingsController.js`. Changes require a valid signed-in session and CSRF token.

## Project structure

```text
.
├── app.js                    # Express setup, middleware, and startup
├── assets/images/            # Homepage and sharing illustrations
├── config/                   # MySQL pool and session store
├── controllers/              # Authentication, files, and settings
├── css/                      # Page stylesheets
├── database/schema.sql       # Users and sessions tables
├── routes/                   # Authentication and dashboard routes
├── test/                     # Node.js tests
├── uploads/                  # Runtime uploads and share metadata
├── utils/                    # Validation, errors, and encryption helper
├── views/                    # EJS pages and partials
├── .env.example              # Environment variable template
└── package.json              # Dependencies and scripts
```

`uploads/` is runtime data. Do not commit uploaded user files or `.env`. The `utils/fileEncryption.js` helper provides AES-256-GCM buffer encryption functions, but it is **not connected to the current upload/download flow**.

## Routes

| Path | Purpose | Access |
| --- | --- | --- |
| `/` | Homepage, or recipient share page when `?key=` is provided | Public |
| `/signup` | Create an account | Public |
| `/login` | Sign in with email or username | Public |
| `/auth/google` | Start optional Google OAuth | Public |
| `/logout` | End the current session | Signed-in user, POST |
| `/dashboard` | Upload and download workspace | Signed-in user |
| `/dashboard/settings` | Profile, team, and password settings | Signed-in user |
| `/preview/:key` | Preview an owned supported file | Signed-in user |
| `/upload` | Process an upload | Signed-in user, POST |
| `/download` | Process a share download | Public, POST |

The legacy `GET /upload` and `GET /download` paths redirect to the corresponding dashboard mode.

## Security and limitations

The app uses bcrypt password hashes, CSRF tokens, login and signup rate limits, HTTP-only session cookies, regenerated sessions after login, Helmet security headers, and a MySQL-backed session store. Sessions expire after 30 minutes of inactivity.

Current limitations:

- Uploaded files are stored on the app host in their original form; file contents are not encrypted.
- Share metadata is stored in `uploads/shares.json`, not in MySQL.
- [New shares expire automatically](docs/PHASE_3_SENDER_CONTROLLED_EXPIRY.md). Expiry blocks access and leaves the files on disk. Legacy shares without expiry metadata retain their existing lifetime.
- Password-protected shares, QR codes, peer-to-peer transfers, and client-side encryption are not implemented in the active upload/download flow.
- Google OAuth requires credentials in `.env`.

For production, use HTTPS and secure MySQL connections. If the app is behind a reverse proxy, configure `TRUST_PROXY` with explicit trusted IP addresses or CIDRs; do not use a wildcard.

## Development commands

```sh
npm run dev   # Start with the development file watcher
npm start     # Start the app
npm test      # Run the Node.js test suite
```

# ByteSafe

ByteSafe is a Node.js and Express file-sharing app. Signed-in users can upload files, set a download limit, and share a link with a recipient.

## Contents

- [What it does](#what-it-does)
- [Project layout](#project-layout)
- [Requirements](#requirements)
- [Run locally](#run-locally)
- [Use ByteSafe](#use-bytesafe)
- [Routes](#routes)
- [Security and current limitations](#security-and-current-limitations)
- [Tests](#tests)

## What it does

- Creates accounts and signs users in.
- Lets signed-in users upload files up to 50 MB and choose a limit of one to ten downloads.
- Creates a share link that a recipient can open without an account.
- Provides previews for supported image, audio, video, and PDF files to the file owner.
- Keeps account sessions in MySQL.

## Project layout

Files are grouped by what they do. Keep templates, route handlers, and styles in their current folders because the app references them by path.

```text
.
├── app.js                  # Express app, middleware, and startup
├── assets/
│   └── images/             # Homepage and other site images
├── config/                 # MySQL connection and session store
├── controllers/            # Authentication and file request logic
├── css/                    # Page stylesheets
├── database/
│   └── schema.sql          # Users and sessions tables
├── routes/                 # Authentication and file routes
├── test/                   # Node.js test suite
├── uploads/                # Runtime file uploads; keep user data out of Git
├── utils/                  # Validation, error handling, and helpers
├── views/                  # EJS pages
├── .env.example            # Environment variable template
├── package.json            # Scripts and dependencies
└── README.md
```

The homepage illustration is in `assets/images/hero-paper-planes.png` and is served from `/assets`. CSS is in `css/` and served from `/css`. `node_modules/`, `.env`, and uploaded files are local runtime files and should not be committed.

## Requirements

- Node.js 24 or newer
- MySQL 8

## Run locally

### 1. Create the database and restricted app account

Using a MySQL administrator account, create the database and app account. Replace the example password with a unique local password:

```sql
CREATE DATABASE secure_file_transfer;
CREATE USER 'sft_app'@'localhost' IDENTIFIED BY 'replace_with_a_strong_password';
GRANT SELECT, INSERT, UPDATE, DELETE ON secure_file_transfer.* TO 'sft_app'@'localhost';
```

Import the schema as an administrator. In PowerShell, run this from the project root:

```powershell
Get-Content database/schema.sql | mysql -u root -p
```

On macOS or Linux, use `mysql -u root -p < database/schema.sql` instead.

### 2. Configure the app

Copy `.env.example` to `.env`, then set the database password and a private session secret. Generate a secret with:

```sh
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

To enable Google login and signup, create an OAuth 2.0 Web application client in Google Cloud Console. Add the exact value of `GOOGLE_CALLBACK_URL` (for local development, `http://localhost:3000/auth/google/callback`) as an authorized redirect URI, then set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env`. Until configured, selecting Google sign-in displays a setup message. Verified Google email addresses sign into the matching local account or create a new account automatically.

PowerShell users can copy the template with:

```powershell
Copy-Item .env.example .env
```

Set `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `PORT`, `NODE_ENV`, and `SESSION_SECRET` in `.env`. Use `sft_app` and `secure_file_transfer` for `DB_USER` and `DB_NAME`. Do not commit `.env`.

For local development, the app permits MySQL RSA public-key retrieval only when `DB_HOST` is `localhost`, `127.0.0.1`, or `::1` and `NODE_ENV` is not `production`. This supports MySQL's `caching_sha2_password` authentication over a local TCP connection. In production, connect to MySQL over TLS or configure a trusted server public key; do not enable unverified public-key retrieval.

### 3. Install and start

```sh
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Use `npm start` to run without the development file watcher.

## Use ByteSafe

### Create an account and sign in

1. Open the ByteSafe homepage and choose **Get Started**, or open `/signup` directly.
2. Enter your name, a username, email address, and password, then submit the form.
3. After registration, ByteSafe signs you in and opens your dashboard. To return later, choose **Login** and sign in with your email address or username and password.

### Upload and share a file

1. Open the **Upload** section, enter a share name and optional description, then choose one file. Any file type is accepted, up to 50 MB.
2. Choose how many downloads the share link allows, from one to ten.
3. Submit the upload form. ByteSafe shows upload progress, stores the file on the app host, and displays the generated share link.
4. Copy the link and send it to the intended recipient. Anyone with the link can use it while its download limit remains.
5. Search your recent shares or copy a share link from the dashboard’s Recent Activity panel.

### Download a shared file

1. Open the **Download** section and enter the transfer ID, or open the share link you received. You do not need a ByteSafe account to use the share link.
2. Review the file details and start the download. Dashboard downloads show progress and save the original file to your device.
3. The link stops providing downloads once its configured download limit has been reached.

If a link is unavailable, it may be invalid or its download limit may have been used up. Links do not currently have automatic expiration. Shared files are stored on the app host without file-content encryption, so only share files you are comfortable storing in this way.

## Routes

| Path | Purpose | Access |
| --- | --- | --- |
| `/` | Public homepage | Public |
| `/signup` | Create an account | Public |
| `/login` | Sign in with email or username | Public |
| `/logout` | Sign out | Signed-in user, POST |
| `/dashboard` | File upload and dashboard | Signed-in user |
| `/dashboard/settings` | Profile, team, and password settings | Signed-in user |
| `/?key=…` | Open a share link | Public |
| `/preview/:key` | Preview an owned file | Signed-in user |

Uploads and downloads use `POST /upload` and `POST /download` respectively. The older `/upload` and `/download` GET paths redirect to the dashboard.

## Security and current limitations

Passwords are stored as bcrypt hashes. The app uses CSRF protection, rate limits for login and signup, HTTP-only session cookies, regenerated sessions, Helmet security headers, and a MySQL-backed session store. Sessions expire after 30 minutes of inactivity.

Shared files are stored on the app host in their original form. This version does not encrypt file contents, transfer files peer-to-peer, automatically expire or delete links/files, track recipient download history, or support account editing. A download limit is enforced, but it is not an expiration feature. Use HTTPS in production. If HTTPS terminates at a reverse proxy, configure `TRUST_PROXY` with only the proxy's explicit IP addresses or CIDRs.

## Tests

Run the Node.js test suite with:

```sh
npm test
```

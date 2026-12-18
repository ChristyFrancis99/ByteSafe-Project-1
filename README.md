# ByteSafe

ByteSafe is a React and Vite single-page frontend served by Node.js and Express 5, with MySQL-backed account and session storage. A signed-in user can upload a file, set an expiry and download limit, and share a link with a recipient.

> **Current storage model:** uploaded files and share records are stored on the app host. File contents are not encrypted in the current upload/download flow.

## Features

- Server checked administrator console at `/admin` with registration review and user status controls

- Account signup and login with email or username
- Homepage upload cap of 5 MB; the current endpoint still requires an approved signed-in account
- Registered dashboard upload cap of 1 GiB per file
- Share names, descriptions, and download limits from 1 to 10
- Link expiry after 1 hour, 24 hours (default) or 7 days
- Share links that recipients can open without an account
- Dashboard download by transfer ID or share key, with progress feedback
- Owner previews for supported image, audio, video, and PDF files
- Profile, team, and password settings
- MySQL-backed account and session storage

### Admin panel setup

For an existing database, apply `database/admin-migration.sql` once. The migration preserves current accounts as approved regular users. If the admin migration was already applied before the ban option was added, also apply `database/user-ban-migration.sql` once. Review the `users` table, then use the commented SQL at the bottom of the admin migration to promote a specific account to admin. Never assign roles from browser supplied email or profile data. New databases created from `database/schema.sql` include the admin fields and settings table; promote the first administrator manually after creating the account.

The admin interface uses MySQL for role, approval and account status checks on every protected request. Usage totals and download events are not stored in the current share registry, so unavailable metrics are labeled as such. The only admin setting currently persisted is the guest-upload flag; it is not enforced by the homepage upload endpoint, which continues to require an approved session. The disabled 5 GB quota fields in the legacy admin design were not implemented; current limits are 1 GiB per registered upload, 5 MB for the homepage endpoint, and 1–10 downloads per share. Permanent account deletion removes that user's share records and associated stored files.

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

In PowerShell, from the project folder, install the app packages:

```powershell
npm install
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

## Implementation walkthrough

This section describes the current request flow in the order it happens.

### 1. Start the server and middleware

`app.js` loads environment variables, installs Helmet, CSRF protection, sessions, rate limits and API routes, serves static assets and the Vite production build, and waits for MySQL before listening.

### 2. Create an account and start a session

1. React signup and login pages bootstrap a CSRF token from `GET /api/auth/csrf`.
2. `routes/auth.js` sends JSON form requests to `controllers/authController.js`.
3. The controller validates submitted data, checks unique email and username values, and hashes passwords with bcrypt.
4. On successful login, the app regenerates the session and stores the signed-in user there.

### 3. Upload and create a share

1. The signed-in user submits the React dashboard form.
2. After CSRF and session checks, Multer accepts one file up to 1 GiB under `uploads/` for registered users; the homepage endpoint remains capped at 5 MB.
3. `controllers/fileController.js` rejects unexpected fields and validates the share name, description, download limit and required expiry duration.
4. The server generates a random share key and saves the upload metadata, owner ID, download allowance and UTC deadline in `uploads/shares.json`.
5. The dashboard displays the saved deadline and remaining downloads alongside the copy-link control.

### 4. Open and download a share

1. A recipient opens `/?key=<share-key>`; an account is not required.
2. The app checks the share record, confirms the file exists, and shows its details and remaining download count.
3. The recipient submits the share key, or a signed-in user enters it in the dashboard Download view.
4. The download handler rechecks the key, expiry and remaining count, then reserves one download and saves the updated metadata before sending the file.

### 5. Update account settings

The settings page submits profile, team, and password changes through `/api/settings` to `controllers/settingsController.js`. Changes require a valid signed-in session and CSRF token.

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
├── .env.example              # Environment variable template
└── package.json              # Dependencies and scripts
```

`uploads/` is runtime data. Do not commit uploaded user files or `.env`. The `utils/fileEncryption.js` helper provides AES-256-GCM buffer encryption functions, but it is **not connected to the current upload/download flow**.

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
- Share metadata is stored in `uploads/shares.json`, not in MySQL.
- [New shares expire automatically](docs/PHASE_3_SENDER_CONTROLLED_EXPIRY.md). Expiry blocks access and leaves the files on disk. Legacy shares without expiry metadata retain their existing lifetime.
- Password-protected shares, QR codes, peer-to-peer transfers, and client-side encryption are not implemented in the active upload/download flow.

For production, use HTTPS and secure MySQL connections. If the app is behind a reverse proxy, configure `TRUST_PROXY` with explicit trusted IP addresses or CIDRs; do not use a wildcard.

## Development commands

```sh
npm install
npm --prefix frontend install
npm run build       # Build the React frontend for Express
npm run dev         # Start Express on port 3000
npm start           # Start Express without the development file watcher
npm test            # Build the frontend, then run the Node.js suite
```

For live frontend editing, run `npm --prefix frontend run dev` in a second terminal and open the Vite URL it prints. Set up MySQL and `.env` before starting Express.

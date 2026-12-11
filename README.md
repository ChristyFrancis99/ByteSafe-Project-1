# ByteSafe

ByteSafe is a file-sharing app with account-backed file lists and download-limited share links.

## Local setup

1. Install Node.js 24 and MySQL 8.
2. Have the MySQL administrator create the `secure_file_transfer` database, create the restricted `sft_app` application account, and import `database/schema.sql`. The application account should have only `SELECT`, `INSERT`, `UPDATE`, and `DELETE` privileges.
3. Copy `.env.example` to `.env` and set the `sft_app` credentials and a stable random `SESSION_SECRET` of at least 32 characters. Do not commit `.env`.
4. Run `npm install`, then `npm start` or `npm run dev`.
5. Visit `/` for the public homepage. Create an account at `/signup`; successful registration signs the user in and opens `/dashboard`.

Login accepts the account email address or username. Dashboard pages require authentication. The available navigation routes are `/dashboard`, `/dashboard/my-files`, `/dashboard/shared-files`, `/dashboard/received-files`, `/dashboard/downloads`, and `/dashboard/settings`.

Authentication uses bcrypt password hashes, CSRF tokens, rate limits, regenerated sessions, and a MySQL-backed session store. Cookies are HTTP-only, SameSite=Lax, Secure in production, and expire after 30 minutes of inactivity. The app checks the database, users table, and session table at startup.

For production, configure HTTPS. If TLS terminates at a reverse proxy, set `TRUST_PROXY` to the exact trusted proxy IP addresses or CIDRs as a comma-separated list. Do not use a wildcard or hop-count trust setting.

## Current transfer capabilities

Uploads are limited to 50 MB. Shared files can be configured for one to ten downloads. Recipients open the generated `/?key=...` link and can download without an account. Image, audio, video, and PDF previews are supported for the share owner. Older share records without owner IDs do not appear in an account's files.

This version stores original files on the app host. It does not encrypt file contents, perform peer-to-peer transfer, automatically expire or delete links/files, track received-file or download history, or support account editing. The homepage and dashboard describe these limits directly; no encryption or transfer status is simulated.
# ByteSafe---Project-1

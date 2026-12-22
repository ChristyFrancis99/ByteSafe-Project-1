# ByteSafe backend

This Express 5 server hosts the encrypted transfer page and stores encrypted packages in MySQL 8. It implements Option B on pages 10–14 of the project specification. Possessing the link authorizes retrieval. The recipient also needs the passcode to recover the original file on their device.

## Send and receive in a browser

1. Use Node.js 22.18 or newer. Follow the [installation and frontend build steps](../README.md#start-on-windows) and set up [local HTTPS](#local-https).
2. Run `npm.cmd run local` with [local MySQL](#local-mysql), `npm.cmd run railway` with [Railway](#railway-setup) or `npm.cmd run postman` for a disposable database. Restart any older copy of the server first.
3. Open [ByteSafe](https://127.0.0.1:4000/). Use a browser that trusts your local certificate. Under **Upload**, choose a normal file, enter a long unique passcode, select the download limit and expiry, then click **Create share link**. The encrypted package must fit within 50 MiB.
4. Copy the entire link, including the part after `#`. Send the passcode through a separate channel. The link is only shown after upload, so copy it before leaving the page.
5. Open the link in a second browser or paste it into **Download**. Enter the passcode and click **Decrypt & download**. Opening the link only checks availability. Starting the transfer consumes one download. A wrong passcode releases no plaintext and you can retry with the encrypted bytes in that same tab.

A link starting with `127.0.0.1` points to the recipient's own computer. For testing on two laptops, each teammate must run the app at the same local address and port with the same Railway database. A disposable database is private to one server. To send to people without a local copy, both devices must use a shared HTTPS deployment.

Express serves the built React app from `frontend/dist`. The [sender](../frontend/src/pages/UploadForm.jsx) and [recipient](../frontend/src/pages/Share.jsx) use [same-origin API requests](../frontend/src/services/transfers.js) and [browser encryption](../frontend/src/services/fileCrypto.js). Keep database credentials and TLS private keys in the backend only.

## Run the tests

From the repository root, use Node.js 22.18 or newer.

```powershell
npm.cmd --prefix frontend ci
npm.cmd --prefix frontend run build
Set-Location backend
npm.cmd ci
npm.cmd test
```

The tests start a disposable MySQL 8.4 instance on loopback and shut it down afterward. The first run can download the MySQL binary. They ignore your Railway credentials. The tests check browser compatibility with [test-support/client.js](test-support/client.js), wrong passcodes, tampering, file integrity, concurrent requests, reservation expiry and deletion.

## Test manually with Postman

1. In `backend/`, install packages once with `npm ci`. If you need local TLS files, follow [Local HTTPS](#local-https).
2. Run `npm run postman` for a temporary database. Leave the terminal open until you finish testing. Wait for `ByteSafe API listening on port 4000`. To test with Railway instead, use `npm start` after [Railway setup](#railway-setup). Run one server at a time.
3. In Postman Desktop, open **Settings → App settings → Certificates**, enable **CA certificates** and select the public `backend/localhost-cert.pem`. Keep the private key on your machine. [Postman certificate guide](https://learning.postman.com/docs/use/send-requests/authorization/certificates/)
4. Import [ByteSafe.postman_collection.json](postman/ByteSafe.postman_collection.json). Open **Upload encrypted sample → Body → binary**, choose [sample.bsf](postman/sample.bsf) from your computer and save the request. The collection includes the matching demo token and salt. Use the supplied sample for this run. [Postman binary bodies](https://learning.postman.com/docs/use/send-requests/create-requests/parameters/)
5. Run the full collection once, in order. The scripts save the returned IDs for subsequent requests. If sending manually, download within 60 seconds of reserving. To repeat, start with a new upload. Press **Ctrl+C** to stop the server.

| Request | Expected result |
| --- | --- |
| Health check | 200, database reachable |
| Upload encrypted sample | 201, new file ID with a one-download limit |
| Read public metadata | 200, salt and crypto settings |
| Reject wrong token | 404, the slot stays available |
| Reserve one download | 201, new reservation ID |
| Download and compare encrypted bytes | 200, response matches the uploaded sample byte for byte |
| Reject repeated download | 404, reservation already used |
| Confirm share is unavailable | 404, no downloads remain |

All eight assertions should pass, including the three expected 404 responses. The download is encrypted binary data. Passcode checks happen in the test client during `npm test`.

## Local HTTPS

On Windows with Git installed, run this in `backend/` once if the two PEM files are missing. Each teammate generates their own pair.

```powershell
& 'C:/Program Files/Git/usr/bin/openssl.exe' req -x509 -newkey rsa:2048 -nodes -keyout localhost-key.pem -out localhost-cert.pem -days 90 -subj '/CN=localhost' -addext 'subjectAltName=DNS:localhost,IP:127.0.0.1'
```

## Local MySQL

1. Create a MySQL 8 database named `bytesafe` if needed. The server creates both application tables at startup.
2. In `backend/`, run `Copy-Item .env.example .env.local` once if the file is missing. Leave `MYSQL_PUBLIC_URL` blank. Set `MYSQL_URL=mysql://USER:PASSWORD@127.0.0.1:3306/bytesafe` with the actual MySQL credentials. URL-encode special characters in the password.
3. Set `MYSQL_CA_FILE` to your local MySQL CA certificate if using database TLS. Leave it blank for a loopback MySQL connection without TLS. The API still requires [local HTTPS](#local-https).
4. Run `npm.cmd run local`. Stop the server with **Ctrl+C** before switching databases. Keep Railway credentials in the separate `.env` file.

## Railway setup

1. Create a MySQL service in a Railway project for team testing. For local Express servers, open the MySQL service's **Settings → Networking**, add **Public Access** and copy `MYSQL_PUBLIC_URL` from **Variables**. The URL contains database credentials. Keep it private. [Railway MySQL instructions](https://docs.railway.com/databases/mysql)
2. Each teammate runs `Copy-Item .env.example .env` once from `backend/` and sets `MYSQL_PUBLIC_URL` in their local `.env`. Only the backend needs this value. Postman connects to `https://127.0.0.1:4000`. If the backend runs inside the Railway project, use the private `MYSQL_URL` instead.
3. Set up [local HTTPS](#local-https). Remote MySQL connections also use TLS. If MySQL uses a private certificate authority, set `MYSQL_CA_FILE` to that database's trusted CA certificate path. The localhost certificate is for the API only.
4. Run `npm start`. The server creates `bytesafe_files` and `bytesafe_reservations` if missing. Check connectivity with `curl.exe --cacert localhost-cert.pem https://127.0.0.1:4000/health`. The expected response is `{"status":"ok"}`. [Table definitions](database/schema.sql)
5. To see the rows in Railway, send the Postman requests individually. Inspect `bytesafe_files` after upload, then `bytesafe_reservations` after reserving. The one-download sample and its reservation are removed after the transfer finishes.

The default listener is local HTTPS. Only set `TRUST_PROXY` behind a trusted TLS terminator that replaces forwarded headers. Supply the proxy's IP addresses or CIDRs and restrict direct access to the server. Keep credentials and PEM files outside Git.

## HTTP API

All POST requests require `Authorization: Bearer <AT>`. Encode the 32-byte token and 16-byte salt as unpadded base64url. Use HTTPS and keep tokens out of URLs.

| Method and path | Request | Success |
| --- | --- | --- |
| `POST /api/files` | Binary envelope, `Content-Type: application/octet-stream`, `X-Bytesafe-Salt`, `X-Download-Limit` (1–10), optional `X-Expires-In` (`1h`, `24h` default, `7d`) | 201 with `fileId` |
| `GET /api/files/:fileId` | File ID only | 200 with salt, Argon2id parameters, versions, availability and expiry |
| `POST /api/files/:fileId/reservations` | Bearer token, empty body | 201 with a single-use `reservationId` |
| `POST /api/files/:fileId/download` | Same bearer token plus `X-Reservation-Id`, empty body | 200 with the original encrypted envelope |

Missing files, bad tokens, unavailable slots and invalid reservations return the same 404. Per-IP limits allow 10 uploads and 60 combined metadata, reservation and download requests per minute per API process. The API accepts encrypted uploads without an account or login session.

## Version 1 format

- The sender generates a fresh 32-byte sharing secret (SS), 16-byte salt and 12-byte nonce. The link fragment carries SS. The passcode travels separately.
- The client derives AT with HKDF-SHA256 using SS alone, empty salt, label `bytesafe-download-auth-v1` and 32 output bytes. The API hashes AT with SHA-256 and compares fixed-length digests in constant time. Only the digest is persisted.
- Argon2id v19 derives a 32-byte password key (PK) from the UTF-8 passcode and salt using 65,536 KiB, 3 iterations and parallelism 1. HKDF-SHA256 with input `PK || SS`, empty salt and label `bytesafe-file-encryption-v1` derives the 32-byte AES key.
- Before encryption, the client packs a 4-byte unsigned big-endian JSON byte length, UTF-8 JSON containing `name`, `extension`, `mimeType` and lowercase hex `sha256`, then the original bytes. The client authenticates the package before unpacking and verifies the file checksum.
- The binary upload and download both use `BSF1 (4 ASCII bytes) || nonce (12 bytes) || ciphertext || GCM tag (16 bytes)`. AES-256-GCM uses `BSF1` as authenticated additional data. The API checks framing and size. Only the client can authenticate the contents.

## Download policy

A MySQL row lock serializes reservations per file. A reservation holds one slot for 60 seconds. The start transaction consumes it once, immediately before sending bytes. An interruption after that commit counts even if the client receives nothing. A wrong passcode can also consume a slot because decryption happens afterward.

The API stops a stalled transfer after 9 minutes. A 10-minute database lease covers server crashes. Exhaustion or expiry blocks new transfers. Cleanup runs after transfers, on startup and every minute. Once all started transfers finish or expire, it deletes the package and cascades deletion to reservations. Failed deletions stay pending for retry.

The API buffers each envelope up to 50 MiB. MySQL's `max_allowed_packet` must exceed the largest envelope plus query overhead. Deletion covers live application records. Backups follow the database provider's retention policy.

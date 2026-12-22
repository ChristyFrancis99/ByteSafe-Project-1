# ByteSafe

Share one file with a link and a passcode. The React client encrypts the file, its name and its extension before upload. Express stores the encrypted package in MySQL and enforces expiry and download limits. Both people can use the same site without an account.

## Start on Windows

Use Node.js 22.18 or newer. From the repository root, install both sets of dependencies and build the frontend.

```powershell
npm.cmd --prefix frontend ci
npm.cmd --prefix frontend run build
Set-Location backend
npm.cmd ci
```

Follow [Local HTTPS](backend/README.md#local-https) once per computer to create the certificate and key if needed. Run one of the following commands from `backend/`.

| Database | Setup | Start |
| --- | --- | --- |
| Temporary MySQL for a quick test | Downloads MySQL on first use. Data lasts for the demo session. | `npm.cmd run postman` |
| Local MySQL | [Configure .env.local](backend/README.md#local-mysql) | `npm.cmd run local` |
| Shared Railway MySQL | [Configure .env](backend/README.md#railway-setup) | `npm.cmd run railway` |

Open [ByteSafe](https://127.0.0.1:4000/) in a browser that trusts the certificate. Express serves the built frontend and the API together. Use [the health endpoint](https://127.0.0.1:4000/health) to check database connectivity.

## Test both roles

1. On **Upload**, select a normal file, enter a long unique passcode and choose 1–10 downloads. Pick an expiry of 1 hour, 24 hours or 7 days. The encrypted package must fit within 50 MiB.
2. Click **Create share link** and copy the full link, including the part after `#`. Share the passcode separately.
3. In a private browser window, open the link or paste it into **Download**. Enter the passcode and click **Decrypt & download**. Compare the filename and contents with the original.
4. Opening the link checks availability. Starting the transfer consumes a download. After a typo, retry decryption in the same tab. Reloading loses the encrypted copy in that tab. With a one-download limit, a fresh visit should now show that the file is unavailable.

A loopback link points to the device opening it. To test across laptops, use the same URL and port on each laptop with both servers connected to the same MySQL database, or use a shared HTTPS deployment.

## Development

- Rebuild after frontend edits with `npm.cmd --prefix frontend run build` from the repository root. For live editing, leave the backend running on port 4000 and run `npm.cmd --prefix frontend run dev` in another terminal. Vite uses the local HTTPS files and proxies `/api` to Express.
- Run `npm.cmd test` in `backend/` after building. It uses an isolated MySQL instance. See [API tests and Postman](backend/README.md#run-the-tests) for details.
- The active pages are [Home](frontend/src/pages/Home.jsx) and [Share](frontend/src/pages/Share.jsx). The other React screens are kept as inactive source files. The documents in `docs/` describe earlier project phases.
- See [browser encryption](frontend/src/services/fileCrypto.js), [API calls](frontend/src/services/transfers.js) and the [backend guide](backend/README.md) for the file format and download rules.

# Phase 4 — Lifecycle security verification

> Historical verification snapshot from before the React migration. References to EJS templates and the 50 MiB upload cap are obsolete; use `README.md` and the current application code for active behavior.

**Phase 4A update** — F1 and F2 are resolved in isolated regression tests. See the [remediation report](PHASE_4A_SECURITY_REMEDIATION.md) for the corrections, verification results and separate observations. The original Phase 4 results below describe the application before remediation.

**Original decision** — Ready for controlled, single-process local testing with disposable data. Keep the development instance private. Two error-response findings were open for approval. This audit gives no assurance about a public deployment, multiple writers or real MySQL persistence.

## Scope and evidence

The objective was to confirm that every new upload has a server-controlled lifetime, every new transfer requires current authorization, and competing requests cannot overspend the allowance. Reviewed the current source and uncommitted changes against the [foundation](PHASE_1_LIFECYCLE_FOUNDATION.md), [enforcement](PHASE_2_EXPIRY_ENFORCEMENT.md) and [upload integration](PHASE_3_SENDER_CONTROLLED_EXPIRY.md) specifications. The later phases supersede earlier statements about uploads creating legacy records.

Only tests, a test helper and this report were added. No application, configuration, database, live file or registry changes were made. All requests targeted isolated servers with synthetic storage, session fixtures and database doubles. Real MySQL, existing uploads and the live registry were excluded. No unrelated server was restarted.

| Check | Result |
| --- | --- |
| Before edits, isolated `npm test` | 60/60 passed |
| `node --test test/share-security-verification.test.js` | 6/6 passed |
| Final isolated `npm test` | 66/66 passed, zero failed, skipped or cancelled |
| `git diff --check` | Passed |
| Headless Chrome | Three successful uploads, seven viewport widths, two expired views |

For an isolated regression run, copy the backend, security, database connection, and test support into an isolated temporary tree. Point the test process's `NODE_PATH` at the installed project dependencies and run `npm test` there. Omit local environment files and storage. Node 26.13.0 ran the suite. The expected test warning about a missing session secret comes from the random fallback in the isolated application. The real configuration was never needed.

## Request and storage architecture

1. [Dashboard.jsx](../../frontend/src/pages/Dashboard.jsx) renders the dashboard's `#upload-form`. Its submit handler sends multipart `new FormData(form)` to `POST /upload` with a CSRF header and one required `expiryDuration`. The browser selects `24h` initially. [Home.jsx](../../frontend/src/pages/Home.jsx) describes the feature. It does not create shares.
2. [app.js](../app.js) installs sessions, creates the CSRF token and runs `csrfSynchronisedProtection` before the file router. The multipart token comes from the header. [routes/fileRoutes.js](../routes/fileRoutes.js) runs `requireLogin` before `upload.single('file')`. At that audit snapshot, Multer accepted up to 50 MiB; current 5 MiB homepage and 1 GiB registered limits are documented in the root README. It writes before field validation.
3. [controllers/fileController.js](../controllers/fileController.js) uses `uploadFile`, [hasOnlyFields](../../security/validation/index.js) and [validateExpiryOption](../services/shareLifecycle.js). Only the exact strings `1h`, `24h` and `7d` pass. Missing, duplicate, nested, blank, unsupported and unlimited values fail. Client timestamps, version markers, owner overrides and other extra fields fail even with a valid duration. The controller gets the owner from the session, checks the name and description and accepts limits from 1 to 10.
4. Within `updateShares`, the controller checks the random key for a collision. `createLifecycleMetadata` and `calculateExpiresAt` use one server time to produce UTC `createdAt`, `expiresAt` and version 1. The record includes the validated duration, original and stored names, display metadata, owner, initial allowance and remaining counter.
5. [utils/shareStore.js](../services/shareStore.js) runs `readShares`, the change callback and `replaceRegistry` synchronously. It writes an exclusive sibling temporary file, closes it and renames it over the registry before success. `renderHome` and `getOwnedShares` read back the record for the success panel. An upload commit failure returns 500 with no link.
6. [utils/shareLifecycle.js](../services/shareLifecycle.js) uses `expiryStatus` to check the UTC deadline and version. `getShareStatus` also validates quota. `isShareExpired` is the time-only check for owners. Every access handler re-evaluates its applicable policy. A displayed page never reserves a later download.

## Route-by-route enforcement

The controller functions below are in [fileController.js](../controllers/fileController.js). Routes are registered in [app.js](../app.js) and [fileRoutes.js](../routes/fileRoutes.js).

| Request | Enforcement and observed result |
| --- | --- |
| `GET /dashboard` | Login, `renderHome` and `getOwnedShares`. Only owned files appear. Expired or invalid records have status labels. Success and copy controls require available quota and a valid lifetime. |
| `POST /upload` | CSRF, login, Multer, then `uploadFile`. Invalid CSRF returns 403. Anonymous users with valid CSRF redirect to login. Invalid duration returns 400 for a submitted file. Redirect with key follows persistence. |
| `GET /?key=…` | `renderShare` checks status before reading file details. Active or legacy shares render [Share.jsx](../../frontend/src/pages/Share.jsx). Missing records or files return 404. Exhaustion returns a 410 limit page with metadata but no form. Expired or invalid records get a generic 410 [error page component](../../frontend/src/pages/ErrorPage.jsx) with no filename, description or form. |
| `POST /download` | CSRF and field checks precede `downloadFile`. A valid key is the recipient's authorization. Only active or legacy records with positive quota can reach `res.download`. Expired or invalid XHR returns generic 410 JSON. Exhaustion returns a distinct 410. Standard download failures redirect with a message. Invalid CSRF returns 403. |
| `GET /preview/:key` | Login, `previewFile`, `isOwner`, expiry, type and file checks precede `res.sendFile`. Anonymous requests redirect to login. Non-owners and missing keys return 404 without expiry information. Expired or invalid owner previews return 410. Active owners can preview a supported file even at zero quota. Preview never spends quota. |
| `GET /upload`, `GET /download` | Dashboard redirects only. |
| Static and other routes | Only CSS, assets and the fixed favicon are served directly. Direct requests for synthetic uploads, the registry and the inactive multi-download path returned 404. The settings controller handles team data separately. No alternate file sender or ZIP route was found. |

Public share pages, the dashboard and successful previews use private, no-store caching. Preview responses also set a specific media type and `nosniff`. Existing authentication, CSRF, session renewal and logout tests passed with mocked persistence.

## Concurrent reservations and expiry

[The Phase 4 tests](../tests/share-security-verification.test.js) send concurrent HTTP requests against a single Express process using [startShareApp](../tests/support/shareApp.js). The test observes every successful registry rename, parses the resulting snapshot and compares all fields with the expected record.

| Initial allowance and clock | Concurrent requests | Files sent | Rejected | Counters after each commit |
| --- | ---: | ---: | ---: | --- |
| 1, active | 12 | 1 | 11 | 0 |
| 4, active | 12 | 4 | 8 | 3, 2, 1, 0 |
| 4, deadline crossed after first reservation | 12 | 1 | 11 | 3 |

Each rejection returned the expected 410 JSON without attachment headers or file bytes. No commit went negative. Lifecycle and unknown fields remained intact. `downloadFile` reads the current share, checks time and quota, confirms file availability and decrements the counter in one synchronous store operation. There is no asynchronous yield between validation and reservation. Transmission begins after the rename. This guarantee applies to one writer process.

At one millisecond before the deadline the first request was accepted. A controlled clock advanced to equality before Express started streaming. The authorized request completed and the other requests failed with quota still available. Owner preview failed at equality. At one millisecond after expiry the page and XHR failed and the earlier form redirected without spending quota. [Phase 2 flow tests](../tests/share-expiry-flow.test.js) also advance the clock during a response write, verify expiry takes precedence over exhaustion and check owners and non-owners separately.

## Full process restarts

[shareRestart.js](../tests/support/shareRestart.js) runs in four sequential Node child processes. Each starts a fresh Express server with a new in-memory session store and exits before the next child starts. All use the same private directory. The parent waits for each exit and compares the complete parsed registry. This supplements the earlier module reload test.

| Process | Clock and observed state |
| --- | --- |
| 1 | Uploaded a one-hour share with three downloads and spent one. Two remained at exit. |
| 2 | One millisecond before the original deadline the page and download worked. One remained. |
| 3 | At the original deadline, page, download and owner preview returned 410. One remained. A legacy download succeeded. |
| 4 | One millisecond later the same timed share remained expired with one left. The legacy share spent its final allowance. |

The timed file's contents, deadline, duration and other fields persisted. These were clean application exits. Abrupt power loss and real database-backed sessions were outside this test.

## Interrupted and failed transfers

| Scenario | Observed result in `downloadFile` |
| --- | --- |
| Client disconnect | Paused a real 1 MiB synthetic disk stream after its first chunk, read a partial response and cancelled it. The server closed before finishing. The counter stayed at 3 of 4. |
| Disk read failure after reservation | Injected a read error before any file bytes. XHR returned 500 with generic JSON. The original file remained and the counter stayed at 3. See finding F2. |
| File disappears after reservation | Moved only a temporary fixture between commit and Express opening it. XHR returned 500 and one allowance stayed spent. |
| File already missing on a subsequent active request | The availability check returned 404 and removed that active registry entry. The unrelated entry was unchanged. The existing expired-file test confirms expiry blocks this deletion path. |

Registry snapshots remained valid. Following cancellation and read failure, a new request at expiry was denied with no additional decrement. Reservations are consumed on commit. A refund would require a separate policy and concurrency design. None was implemented.

## Integrity and cleanup

- [Store tests](../tests/share-store.test.js) show malformed JSON, invalid registry shapes and simulated access denial stop updates without overwriting original bytes. Only a genuinely absent registry starts empty. Failed writes and renames preserve the prior registry and remove the operation's temporary file when unlink succeeds. A pre-existing temporary name collision leaves that file untouched.
- [Policy tests](../tests/share-lifecycle.test.js) and HTTP tests cover unknown lifecycle versions, missing versioned deadlines, null, malformed and noncanonical timestamps. These deny access. Invalid quota denies recipient access. Owners use the separate time-only rule. Records missing both version and expiry retain the legacy lifetime. An unversioned record with a deadline still receives the time check.
- [Upload tests](../tests/share-upload-expiry.test.js) verify failed validation and failed persistence leave earlier records and unrelated files unchanged. `discardRejectedUpload` restricts removal to the current Multer path, directly inside the upload directory, with a matching generated 32-character hex basename. It ignores the original filename. Outside paths and the registry were protected. This relies on trusted Multer metadata and trusted local storage.
- A failed unlink can leave an unreferenced upload or temporary registry. Errors use generic cleanup logs. Expiry itself leaves the record and file in place. No cleanup job runs.

## Browser verification

Headless Chrome used a temporary application copy, a synthetic signup, mocked database operations and a controlled server clock. Dashboard widths were 320, 390, 561, 768, 851, 1024 and 1440 pixels. No horizontal page overflow was detected. The required selector had one label and one default `24h` value. Keyboard Tab moved from the limit to expiry.

The browser submitted 24 hours at 1440 pixels, one hour at 768 and seven days at 390. The success panel's machine-readable deadline matched storage and the recipient showed the same UTC time to the second. The copy control was enabled and produced feedback. The active recipient download control was enabled. Clipboard contents were not independently read. HTTP tests verified the file bytes.

After advancing the server clock one hour, both 390 and 1440 pixel views showed the generic expired message without file details or a form. The refreshed dashboard showed one expired entry without a copy control and two active entries with copy controls. Chrome logged the two expected HTTP 410 document responses. No unexpected console errors or script exceptions were observed. Mobile viewports were emulated. Physical devices were untested.

## Findings by severity

No critical, high or medium severity lifecycle defect was observed in the tested scenarios. At the end of Phase 4, separate isolated fault checks confirmed both findings despite the passing suite. Production code stayed unchanged until Phase 4A.

### F1 — Low severity, development error pages can disclose filesystem paths

**Resolved in Phase 4A.** The file-stat failure now returns generic HTML in both development and production modes.

- **Location** — [errorHandler.js](../middleware/errorHandler.js), `createErrorHandler(false)`, reached from `renderShare` in [fileController.js](../controllers/fileController.js).
- **Reproduction** — In an isolated development fixture, allow the existence check for an active synthetic file to succeed, then simulate an access-denied error containing the file path from `fs.statSync`. Request the public share page.
- **Expected** — A generic 500 response without a local path, private metadata or stack trace.
- **Observed** — The page rendered the raw error message including the temporary path. No stack trace appeared. The production handler uses generic text, covered by the existing production handler unit test. A live production deployment was not exercised.
- **Proposed correction** — Return a generic message for unexpected server errors in development as well. Keep explicit safe CSRF and size messages. Add a regression assertion for path absence.

### F2 — Informational, a failed authorized download can retain its filename header

**Resolved in Phase 4A.** Failed downloads clear stale file headers before responding. A failure after transmission starts terminates the incomplete response.

- **Location** — [fileController.js](../controllers/fileController.js), `downloadFile`, the `res.download` error callback and `failDownload`.
- **Reproduction** — Use the synthetic disk read failure from the Phase 4 suite. Inspect response headers after Express prepares the attachment and the read fails before sending bytes.
- **Expected** — A generic 500 JSON response without attachment metadata.
- **Observed** — The body was generic. `Content-Disposition` still included the original filename. The requester already had valid access to that filename on the active public page. No expired or unauthorized transfer was observed.
- **Proposed correction** — Clear attachment and stale file-specific headers before sending a pre-header error response and add a response-header regression assertion. Preserve committed quota.

## Limitations and local verification checklist

A single Node writer and a trusted server clock are required. The JSON file has no cross-process lock or authenticity check. Time enforcement relies on the persisted deadline and version. It does not reconstruct expiry from the descriptive duration or defend against privileged edits to storage. Atomic replacement does not guarantee power-loss durability. Authorized streams may finish after expiry. Old client pages need refreshing to submit the required field.

The following checks remain manual. Obtain permission before using real MySQL or live storage. Use dedicated test accounts, a disposable registry and synthetic files. Keep existing user uploads outside the exercise.

1. Run one ByteSafe instance privately on port 3001, leaving the older server on 3000 alone. Confirm the intended test database and storage before creating records. Sign in as an owner and a second user in different browser profiles.
2. Upload a small supported image for each duration. Leave 24 hours selected once. Compare sender and recipient UTC times. Paste the copied link in the other profile, download once, compare the bytes and confirm the counter drops once. Check that only the owner can preview.
3. Use a one-hour link with unused downloads. Leave its page open, restart only the approved ByteSafe test process and sign back in if needed. Check the same deadline and counter. At the real deadline, try the stale form, fresh link, dashboard download and owner preview. Confirm generic denial, no new allowance spent and an expired dashboard label.
4. Use a separate one-download fixture in two browser profiles. Submit together and confirm only one attachment. Check interrupted downloads with a disposable file and expect the committed reservation to stay spent.
5. Repeat upload, copy, download and expiry checks on a physical phone in an approved private setup. Keep private URLs and keys out of reports. Do not alter the system clock, induce storage faults or remove real files.

**Original readiness assessment** — Controlled local verification could proceed with these boundaries. F1 and F2 required review before broader testing. Concurrent writer deployments require separate engineering and validation.

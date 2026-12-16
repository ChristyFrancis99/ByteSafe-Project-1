# Phase 4A — Security audit finding remediation

**Both original findings are resolved in isolated verification.** The two regression checks reproduced F1 and F2 before the fixes and passed afterward. The [Phase 4 report](PHASE_4_SECURITY_VERIFICATION.md) retains the original evidence and severity classifications.

## F1 — Internal path disclosure in development

An unexpected filesystem error in `renderShare` reached the shared Express error handler. In development the handler rendered the raw exception message, which could include a local path or other operational details. Production already used generic text.

[utils/errorHandler.js](../utils/errorHandler.js) now selects safe client text independently of the environment. [app.js](../app.js) calls `createErrorHandler()` without a mode switch. The fix covers the existing exception path from `renderShare` without adding a second handler there. The server logs the error code or name without serializing the message, stack, request or session.

| Request | Before | After |
| --- | --- | --- |
| Public share with an injected file-stat failure in development | 500 HTML with the temporary file path | 500 HTML with “Something went wrong. Please try again.” |
| Same failure in production mode | Generic 500 HTML | Same generic 500 HTML |
| Invalid duration, invalid CSRF, oversized form, expired public share | Intentional 400, 403, 413 and 410 messages | Status and safe public messages preserved |

The reproduction exercises the real public route using an existing synthetic file and a simulated access-denied error. Both modes returned private, no-store pages without the path, diagnostic marker, filename, description or stack. The logged diagnostic contained only the fixed label and error code.

## F2 — Stale attachment metadata after failed transmission

Express prepares transfer headers before the first disk read. The previous `downloadFile` error callback reused them for a generic failure body. The original filename could remain in `Content-Disposition`, and a JSON response could retain the file media type.

[controllers/fileController.js](../controllers/fileController.js) now handles failures at the point where `res.download` calls back.

| Transfer state | Corrected behaviour |
| --- | --- |
| Failure before headers are sent | Remove disposition, media type, length, encoding, range headers, last-modified time and the file ETag. Keep security headers and cache policy. Express computes the error body headers. |
| XHR disk read error | HTTP 500 JSON with “The file could not be sent.” No attachment filename. The content length matches the JSON bytes. Express may generate a fresh ETag for the error body. |
| Standard form failure | HTTP 302 to the existing home-page error message. The redirect has its own content type and length. |
| Failure after bytes have been sent | Destroy the incomplete response. Do not send another response. Already closed or ended responses require no action. |
| Success | Retain the original attachment filename, content length and file bytes. |

Authorization and expiry checks still precede the synchronous quota reservation. An authorized transfer that fails still consumes its reservation. The registry retains the other record fields and the file stays in place.

## Verification

[Security verification tests](../test/share-security-verification.test.js) gained four test cases and stronger assertions for existing successful and failed downloads. They use temporary registries, mocked database and session services, synthetic files and controlled clocks. Production mode used isolated startup placeholders and memory storage. No real MySQL service, live upload, private share or local environment file was used.

| Check | Result |
| --- | --- |
| Isolated baseline, `npm test` | 66/66 passed |
| Before fixes, targeted reproduction | Development path and attachment-header checks both failed as expected. Validation checks passed. |
| `node --test test/error-handler.test.js test/share-security-verification.test.js` | 11/11 passed |
| Final isolated `npm test` | 70/70 passed, zero failures, skips or cancellations |
| `git diff --check` | Passed |

The full suite retained the single-process concurrency checks, exact expiry boundary, owner restrictions, clean process restarts and legacy compatibility. A partial stream test read a first chunk before injecting an I/O failure. The reader observed termination, with no second JSON response or redirect. The tests also verified the reserved counter and complete registry contents.

## Separate observations and limits

- A separate isolated fault check of `previewFile` found that an authorized owner preview can return generic 500 HTML with a stale image media type and last-modified header. No internal path or attachment filename was returned. The preview uses `res.sendFile` and a separate error path. Its headers were left unchanged for separate review.
- Source review found that `readTeams` in [controllers/settingsController.js](../controllers/settingsController.js) logs a raw error message on team registry failure. This server-side log could include a local path. The branch does not return that message to the client. Team handling was outside this remediation.
- Once a response has started, status and headers cannot be replaced. A client can receive partial bytes before the connection closes. There are no quota refunds, changes to expiry, or new storage guarantees.
- The feature is ready for controlled, single-writer local testing with disposable data. Live MySQL sessions, physical devices, and public deployment were outside Phase 4A. Browser checks from Phase 4 were not repeated.

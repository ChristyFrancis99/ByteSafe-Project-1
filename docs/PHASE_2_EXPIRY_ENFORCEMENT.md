# Phase 2 share expiry enforcement

ByteSafe now enforces stored deadlines on the server. In Phase 1, the controller preserved expiry fields but checked only availability, download limits and preview ownership. Opening a share page grants no continuing permission to fetch the file.

**Sender-selected expiry starts in Phase 3.** The current upload form and controller still create legacy records. This release adds no automatic deletion, migration, revocation or scheduled cleanup.

## Access rules

| Request | Server behavior |
| --- | --- |
| `GET /?key=…` | Available shares return 200. Missing shares or files return 404. An exhausted share returns the existing 410 limit page. Expired or invalid lifecycle data returns a generic 410 error page without share details or a form. |
| `POST /download` | CSRF and field validation still run first. Expired or invalid shares return 410 JSON for XHR. Standard forms redirect with the same generic message. The existing missing and exhausted responses remain separate. |
| `GET /preview/:key` | Anonymous users redirect to login. Missing records and non-owners receive 404. Owners receive 410 for expired or invalid expiry data. Otherwise the existing preview type, availability and response header checks apply. |
| `GET /dashboard` | Shows owned records with files in the original order. Expired and invalid entries remain visible to their owner. Only downloadable shares offer copy-link and success controls. |
| `GET /download` and `GET /upload` | Redirect to dashboard controls. Neither route transfers a file. |

Express exposes CSS, assets and a favicon. There is no static uploads mount or active ZIP download handler.

## Validation and quota protection

1. Load the record through `shareStore`. Read failures stop the operation. A missing key retains the existing missing-share response.
2. Apply the Phase 1 policy in `shareLifecycle`. A deadline is inclusive. Only records lacking both `lifecycleVersion` and `expiresAt` keep their legacy lifetime. Unknown versions, missing versioned deadlines, null values and malformed timestamps deny access.
3. Public pages and downloads use `getShareStatus`. Only active and legacy shares with quota may download. Expired and malformed links receive “This link is invalid or has expired.”
4. Every download repeats the check inside the synchronous registry update, before file availability checks, quota reservation or any attachment response. Rejected expiry checks skip the write. An accepted download decrements the counter once, preserving expiry and unknown fields. Transmission begins only after successful replacement of the registry.
5. Owner previews verify the session and ownership before calling the time-only `isShareExpired` check. They neither require nor consume a remaining download. Invalid expiry metadata denies the preview without revealing lifecycle information to non-owners.

The dashboard prepares `expiresAt`, `lifecycleStatus`, `isExpired`, `canDownload` and `previewable` at render time. The server rechecks subsequent access independently of that snapshot.

## Validation

| Check | Result |
| --- | --- |
| Isolated Phase 1 baseline | 35/35 passed |
| `node --test test/share-expiry-flow.test.js` | 15/15 passed |
| Isolated `npm test` after integration | 50/50 passed |

Tests used synthetic files, temporary registries, a controlled clock and mocked database or session storage. Coverage includes the exact deadline, a stale form, direct requests, CSRF, failed persistence, owner authorization, exhausted previews, unchanged rejected registries and an in-progress transfer crossing the deadline.

## Limitations and Phase 3

Transfers already underway can finish. An interrupted authorized download can still consume its allowance. The JSON store coordinates synchronous updates within one process and has no cross-process locking. Existing files and records are retained on expiry.

Phase 3 should add the sender selector with a 24-hour UI default, allowlist the duration field, require exactly `1h`, `24h` or `7d`, and create versioned timestamps with `createLifecycleMetadata` using server time. Test the full upload-to-expiry flow. Leave legacy records unchanged.

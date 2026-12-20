# Phase 3 — Sender-controlled link expiry

> Historical implementation snapshot, superseded by the React migration and current route code. The older template paths and 50 MiB cap described below are historical and not current. For active limits and operation, use `../../README.md`, `backend/routes/fileRoutes.js`, and the `backend/tests/`.

Every new share has a finite lifetime chosen by the sender. The server sets the deadline. Recipients can download only while both time and download allowance remain.

## Dashboard and request

The required **Link expires after** select in the former dashboard upload form is part of `#upload-form`. Its label and helper text explain the limits. The existing XHR sends `new FormData(form)` with one `expiryDuration` field to `POST /upload` and keeps its CSRF header.

| Value | Choice |
| --- | --- |
| `1h` | 1 hour |
| `24h` | 24 hours, selected by default |
| `7d` | 7 days |

The default applies only in the browser. The controller calls `validateExpiryOption` and rejects missing, empty, unlimited, unsupported, absolute or non-string values. Duplicate or nested fields produce arrays or objects and fail validation. The upload allowlist accepts only `_csrf`, `name`, `description`, `limit` and `expiryDuration` alongside the single file. Unexpected fields, including client-supplied timestamps, version markers and owner IDs, return HTTP 400.

## Trusted metadata and persistence

1. After CSRF and authentication checks, Multer accepts one file up to 50 MiB and writes it under a random name in the upload directory.
2. The controller validates the request and generates a share key. Inside the synchronous `shareStore.updateShares` callback, `createLifecycleMetadata(expiryDuration)` uses one server clock reading for both UTC timestamps.
3. The store writes the complete registry to a unique sibling file and renames it over the registry. Existing records and unknown fields are retained.
4. After commit, the server redirects to the dashboard with the key. The success panel shows the saved duration, UTC deadline, remaining allowance, recipient link and copy control.

A synthetic share record illustrates how the initial allowance and remaining count are stored separately.

```json
{
  "storedName": "00000000000000000000000000000001",
  "originalName": "notes.txt",
  "displayName": "Project notes",
  "description": "Review copy",
  "ownerId": "fixture-owner",
  "downloadLimit": 3,
  "remainingDownloads": 3,
  "expiryDuration": "24h",
  "lifecycleVersion": 1,
  "createdAt": "2032-02-28T23:30:00.123Z",
  "expiresAt": "2032-02-29T23:30:00.123Z"
}
```

## Failure handling and compatibility

If validation or metadata persistence fails after Multer writes a file, the controller checks that the request's path is a direct child of the upload directory and the basename matches Multer's 32-character hexadecimal filename. It attempts to remove only that upload. The original filename never determines a cleanup path. Registry failures return HTTP 500 without a share link. A failed unlink produces a generic server log and may leave an unreferenced file.

[Phase 2 enforcement](PHASE_2_EXPIRY_ENFORCEMENT.md) still governs access. At and after the deadline, public pages, XHR downloads and owner previews return 410. Standard download forms redirect with a generic expiry message. Rejections preserve quota. Non-owners retain the existing preview response. Legacy records without both lifecycle fields keep their previous lifetime. No migration runs.

## Verification

The isolated baseline passed 50/50 tests. `node --test test/share-upload-expiry.test.js` passed 10/10 grouped cases and isolated `npm test` passed 60/60. Tests used temporary registries, synthetic files, in-memory sessions and controlled time. The restart test reloads the app and store against the same temporary directory. Include `backend/tests/support/` when copying source for isolated regression tests. Exclude live uploads and local configuration.

Headless Chrome checked widths of 320, 390, 561, 768, 851, 1024 and 1440 pixels. Uploads at 390, 768 and 1440 pixels exercised all three durations, keyboard focus and matching sender and recipient deadlines. No horizontal overflow or browser console errors were observed.

### Manual checks

1. Use an isolated test instance, disposable account and synthetic file. Open the dashboard at desktop and phone widths.
2. Select a file, enter a name, set three downloads and tab from **Download limit** to **Link expires after**. Confirm the default is 24 hours and the alternatives are 1 hour and 7 days.
3. Submit each choice. Check the browser network panel for one duration per multipart request. Verify the copy control and recipient link, and compare the displayed UTC deadlines.
4. Download once and confirm two downloads remain. Run the focused tests to exercise the exact deadline, restart and rejection paths without changing the system clock.

## Limitations and future verification

Expiry leaves stored files intact. Authorized transfers can finish. The JSON store assumes a single writer process. Older clients must refresh the form to submit the required field. Future verification should repeat the flow in a staging deployment, including restarts, concurrent final-download requests and interrupted transfers. No scheduler or automatic expiry cleanup was added.

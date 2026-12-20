# Phase 1 share lifecycle foundation

**Production routes do not enforce expiry yet.** Uploads still use the existing fields and record format. The dashboard, public page, previews and downloads retain their current authorization and download rules. This phase does not migrate records, schedule cleanup or delete expired files.

## Lifecycle policy

The CommonJS module `backend/services/shareLifecycle.js` is independent of the controller.

- `validateExpiryOption(option)` accepts exactly `1h`, `24h` or `7d`. The future UI will preselect `24h`. Missing or invalid input has no server fallback.
- `calculateExpiresAt(option, createdAtMs)` returns the UTC ISO timestamp for the chosen duration. Invalid options throw. Clock arguments are trusted server epoch milliseconds and default to `Date.now()`.
- `createLifecycleMetadata(option, createdAtMs)` uses one clock reading for `createdAt` and `expiresAt` and sets `lifecycleVersion` to 1. Future uploads should call this helper with the duration only. Never take the clock, version or deadline from the client.
- `isShareExpired(share, nowMs)` checks time alone. Equality with the deadline counts as expired. Invalid expiry metadata throws, so callers must deny access on error. This check never reads or consumes the download quota.
- `getShareStatus(share, nowMs)` combines time and quota without mutating the record. Invalid metadata takes priority, then expiry, then an exhausted quota. Otherwise the result is `active` or `legacy-non-expiring`. The other results are `invalid-metadata`, `expired` and `limit-reached`.

Only records missing **both** `lifecycleVersion` and `expiresAt` retain the legacy lifetime. A present timestamp must round-trip through `Date.toISOString()`. Null, malformed dates, unknown versions and a missing deadline on a versioned record are invalid. The combined status also requires a nonnegative integer quota.

## Registry persistence

`createShareStore(registryPath)` in `backend/services/shareStore.js` keeps the existing JSON object keyed by share ID. A missing file reads as an empty registry. Unreadable files, malformed JSON and invalid registry structures raise errors before any mutation. The store preserves fields it does not interpret.

`updateShares(change)` reads the latest snapshot and runs a synchronous callback. Return `true` to commit or `false` to skip writing. A commit writes an exclusively created, uniquely named sibling file, closes it and renames it over the registry. Failed writes and renames leave the original in place and attempt to remove only the temporary file created by that operation.

The controller keeps its existing upload failure redirect and download error responses. Other read failures reach Express error handling. Updates run synchronously in one Node.js process. There is no cross-process lock. Do not run multiple writers against the same registry.

## Verification and next phase

Run `node --test test/share-lifecycle.test.js test/share-store.test.js` for the isolated policy, storage and controller tests. Run `npm test` in an isolated source copy without live uploads or configuration for the regression suite.

Phase 2 must apply the policy to public share access, downloads, owner previews and dashboard status. Keep preview authorization separate from download quotas. Sender input and versioned record creation remain disabled until the upload integration phase.

const DURATIONS_MS = Object.freeze({
  '1h': 3600000,
  '24h': 86400000,
  '7d': 604800000
});
const LIFECYCLE_VERSION = 1;

function validateExpiryOption(option) {
  return typeof option === 'string' && Object.hasOwn(DURATIONS_MS, option);
}

function checkTime(ms) {
  if (!Number.isSafeInteger(ms) || !Number.isFinite(new Date(ms).getTime())) {
    throw new TypeError('Expected a valid server timestamp in milliseconds.');
  }
}

function calculateExpiresAt(option, createdAtMs = Date.now()) {
  if (!validateExpiryOption(option)) throw new RangeError('Unsupported share duration.');
  checkTime(createdAtMs);
  return new Date(createdAtMs + DURATIONS_MS[option]).toISOString();
}

// Future uploads should take one clock reading for both timestamps.
function createLifecycleMetadata(option, createdAtMs = Date.now()) {
  const expiresAt = calculateExpiresAt(option, createdAtMs);
  return {
    lifecycleVersion: LIFECYCLE_VERSION,
    createdAt: new Date(createdAtMs).toISOString(),
    expiresAt
  };
}

function expiryStatus(share, nowMs) {
  checkTime(nowMs);
  if (!share || typeof share !== 'object' || Array.isArray(share)) return 'invalid-metadata';
  const versioned = Object.hasOwn(share, 'lifecycleVersion');
  if (versioned && share.lifecycleVersion !== LIFECYCLE_VERSION) return 'invalid-metadata';
  if (!Object.hasOwn(share, 'expiresAt')) {
    return versioned ? 'invalid-metadata' : 'legacy-non-expiring';
  }

  // Round-trip the server format to reject ambiguous dates and calendar rollovers.
  if (typeof share.expiresAt !== 'string') return 'invalid-metadata';
  const deadline = Date.parse(share.expiresAt);
  if (!Number.isFinite(deadline) || new Date(deadline).toISOString() !== share.expiresAt) {
    return 'invalid-metadata';
  }
  return nowMs >= deadline ? 'expired' : 'active';
}

// Preview callers need a time-only check. Invalid metadata must never grant access.
function isShareExpired(share, nowMs = Date.now()) {
  const status = expiryStatus(share, nowMs);
  if (status === 'invalid-metadata') throw new TypeError('Invalid share expiry metadata.');
  return status === 'expired';
}

function getShareStatus(share, nowMs = Date.now()) {
  const status = expiryStatus(share, nowMs);
  if (status === 'invalid-metadata' || !Number.isSafeInteger(share.remainingDownloads) ||
      share.remainingDownloads < 0) return 'invalid-metadata';
  if (status === 'expired') return status;
  return share.remainingDownloads === 0 ? 'limit-reached' : status;
}

module.exports = {
  validateExpiryOption,
  calculateExpiresAt,
  createLifecycleMetadata,
  isShareExpired,
  getShareStatus
};

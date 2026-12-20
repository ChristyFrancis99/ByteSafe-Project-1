const test = require('node:test');
const assert = require('node:assert/strict');
const {
  validateExpiryOption,
  calculateExpiresAt,
  createLifecycleMetadata,
  isShareExpired,
  getShareStatus
} = require('../services/shareLifecycle');

const createdAt = '2028-02-28T23:30:00.123Z';
const start = Date.parse(createdAt);
const deadline = start + 3600000;

test('each duration produces exact UTC metadata from a single creation time', () => {
  for (const [option, expiresAt] of [
    ['1h', '2028-02-29T00:30:00.123Z'],
    ['24h', '2028-02-29T23:30:00.123Z'],
    ['7d', '2028-03-06T23:30:00.123Z']
  ]) {
    assert.equal(validateExpiryOption(option), true);
    assert.equal(calculateExpiresAt(option, start), expiresAt);
    assert.deepEqual(createLifecycleMetadata(option, start), { lifecycleVersion: 1, createdAt, expiresAt });
  }
});

test('the default server clock is read only once when building metadata', (t) => {
  const clock = t.mock.method(Date, 'now', () => start);
  const metadata = createLifecycleMetadata('24h');
  assert.equal(clock.mock.callCount(), 1);
  assert.equal(metadata.createdAt, createdAt);
  assert.equal(Date.parse(metadata.expiresAt) - start, 86400000);
});

test('duration inputs are exact strings with no coercion or default', () => {
  assert.throws(() => createLifecycleMetadata(), RangeError);
  for (const option of [
    undefined, null, true, 1, 3600000, [], ['1h'], {}, new String('24h'),
    '', 'never', '6h', '30d', '1H', ' 1h', '7d\n', '01h', 'constructor', '__proto__', createdAt
  ]) {
    assert.equal(validateExpiryOption(option), false);
    assert.throws(() => calculateExpiresAt(option, start), RangeError);
  }
});

test('invalid clock values cannot silently disable expiry', () => {
  for (const time of [null, createdAt, NaN, Infinity, {}, 1.5, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => calculateExpiresAt('1h', time), TypeError);
    assert.throws(() => isShareExpired({ expiresAt: createdAt }, time), TypeError);
  }
});

test('expiry is inclusive at the millisecond boundary', () => {
  const share = Object.freeze({ ...createLifecycleMetadata('1h', start), remainingDownloads: 2 });
  assert.equal(getShareStatus(share, deadline - 1), 'active');
  assert.equal(isShareExpired(share, deadline - 1), false);
  for (const now of [deadline, deadline + 1]) {
    assert.equal(isShareExpired(share, now), true);
    assert.equal(getShareStatus(share, now), 'expired');
  }
});

test('only a genuinely unversioned record without expiry is legacy', () => {
  const legacy = Object.freeze({ createdAt, remainingDownloads: 1 });
  assert.equal(isShareExpired(legacy, deadline), false);
  assert.equal(getShareStatus(legacy, deadline), 'legacy-non-expiring');
  assert.equal(getShareStatus({ ...legacy, expiresAt: createdAt }, deadline), 'expired');
  for (const lifecycleVersion of [1, 2, null, undefined]) {
    const incomplete = { ...legacy, lifecycleVersion };
    assert.equal(getShareStatus(incomplete, deadline), 'invalid-metadata');
    assert.throws(() => isShareExpired(incomplete, deadline), TypeError);
  }
});

test('malformed expiry values and unsupported records never grant unlimited access', () => {
  for (const expiresAt of [
    null, undefined, false, [], {}, deadline, '', 'never', '2028-02-29', '2028-02-29T00:30:00',
    '2028-02-30T00:30:00.123Z', '2028-02-29T00:30:00.123Z extra'
  ]) {
    const share = { remainingDownloads: 1, expiresAt };
    assert.equal(getShareStatus(share, start), 'invalid-metadata');
    assert.throws(() => isShareExpired(share, start), TypeError);
  }
  for (const share of [null, undefined, [], 5, { lifecycleVersion: 2, expiresAt: createdAt, remainingDownloads: 1 }]) {
    assert.equal(getShareStatus(share, start), 'invalid-metadata');
  }
});

test('quota does not affect the time-only check or consume downloads', () => {
  const share = Object.freeze({ ...createLifecycleMetadata('1h', start), remainingDownloads: 0 });
  assert.equal(getShareStatus(share, start), 'limit-reached');
  assert.equal(isShareExpired(share, start), false);
  assert.equal(getShareStatus(share, deadline), 'expired');
  assert.equal(isShareExpired(share, deadline), true);
  assert.equal(getShareStatus({ remainingDownloads: 0 }, start), 'limit-reached');
  for (const remainingDownloads of [undefined, null, '1', -1, 1.5]) {
    const invalidQuota = { ...share, remainingDownloads };
    assert.equal(getShareStatus(invalidQuota, start), 'invalid-metadata');
    assert.equal(isShareExpired(invalidQuota, start), false);
  }
});

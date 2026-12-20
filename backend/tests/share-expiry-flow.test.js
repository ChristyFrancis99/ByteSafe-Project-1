const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startShareApp } = require('./support/shareApp');
const { createLifecycleMetadata } = require('../services/shareLifecycle');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bytesafe-expiry-'));
const registry = path.join(root, 'backend', 'uploads', 'shares.json');
const deadline = Date.parse('2030-01-02T00:00:00.000Z');
const content = 'synthetic transfer bytes';
const invalidLink = 'This link is invalid or has expired.';
const legacy = {
  ownerId: '7', storedName: 'fixture-content', originalName: 'sample.jpg',
  displayName: 'Example photo', description: 'Sample description',
  createdAt: '2029-12-01T00:00:00.000Z', remainingDownloads: 2,
  extra: { retained: true }
};
const active = { ...legacy, ...createLifecycleMetadata('24h', deadline - 86400000) };
const expired = { ...legacy, ...createLifecycleMetadata('1h', deadline - 3601000) };
const invalid = {
  missing: { ...legacy, lifecycleVersion: 1 },
  blank: { ...active, expiresAt: null },
  malformed: { ...active, expiresAt: 'private-invalid-value' },
  unknown: { ...active, lifecycleVersion: 2 }
};
let app, base, controller, client, close;

test.before(async (t) => {
  ({ app, base, controller, client, close } = await startShareApp(t, root));
  fs.writeFileSync(path.join(root, 'backend', 'uploads', legacy.storedName), content);
});

test.after(async () => {
  if (close) await close();
  fs.rmSync(root, { recursive: true, force: true });
});

function seed(records) {
  const bytes = JSON.stringify(records);
  fs.writeFileSync(registry, bytes);
  return bytes;
}

function snapshot() {
  return fs.readFileSync(registry, 'utf8');
}

test.beforeEach((t) => {
  t.mock.timers.enable({ apis: ['Date'], now: deadline - 1 });
  seed({ active, legacy, expired, exhausted: { ...active, remainingDownloads: 0 }, ...invalid });
});

function forbidTransfers(t) {
  const download = t.mock.method(app.response, 'download', assert.fail);
  const sendFile = t.mock.method(app.response, 'sendFile', assert.fail);
  t.after(() => {
    assert.equal(download.mock.callCount(), 0);
    assert.equal(sendFile.mock.callCount(), 0);
  });
}

test('active and legacy share APIs return safe file details and expiration', async () => {
  for (const key of ['active', 'legacy']) {
    const response = await fetch(base + '/api/share?key=' + key);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    const payload = await response.json();
    assert.equal(payload.status, 'available');
    assert.equal(payload.share.key, key);
    assert.equal(payload.share.expiresAt, key === 'active' ? new Date(deadline).toISOString() : null);
    assert.doesNotMatch(JSON.stringify(payload), /storedName|fixture-content|uploads[\\/]/i);
  }
});

test('expired and invalid public links return only a generic 410 without a download form', async (t) => {
  const before = snapshot();
  t.mock.timers.tick(1);
  for (const key of ['active', 'expired', ...Object.keys(invalid)]) {
    const response = await fetch(base + '/api/share?key=' + key);
    assert.equal(response.status, 410);
    const payload = await response.json();
    assert.equal(payload.error, invalidLink);
    assert.doesNotMatch(JSON.stringify(payload), /sample\.jpg|Example photo|Sample description|fixture-content|private-invalid-value|uploads[\\/]/);
    assert.ok(!JSON.stringify(payload).includes(root));
  }
  assert.equal(snapshot(), before);
});

test('missing records, missing files and exhausted public shares keep their existing responses', async () => {
  seed({ missingFile: { ...active, storedName: 'absent' }, exhausted: { ...active, remainingDownloads: 0 } });
  for (const key of ['unknown', 'missingFile', 'exhausted']) {
    const response = await fetch(base + '/api/share?key=' + key);
    assert.equal(response.status, key === 'exhausted' ? 410 : 404);
    const payload = await response.json();
    if (key === 'exhausted') assert.equal(payload.status, 'limit-reached');
  }
});

test('active and legacy downloads reserve one allowance each and preserve all other fields', async (t) => {
  const { download } = await client(t);
  const expected = JSON.parse(snapshot());
  for (const key of ['active', 'legacy']) {
    const response = await download(key, { xhr: key === 'active' });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-disposition'), /attachment; filename="sample.jpg"/);
    assert.equal(await response.text(), content);
    expected[key].remainingDownloads -= 1;
    assert.deepEqual(JSON.parse(snapshot()), expected);
  }
});

test('opening an active share cannot authorize a later form submission at the deadline', async (t) => {
  const { get, download } = await client(t);
  const page = await get('/api/share?key=active');
  const csrf = (await page.json()).csrfToken;
  const before = snapshot();
  forbidTransfers(t);
  t.mock.timers.tick(1);
  const response = await download('active', { xhr: false, csrf });
  assert.equal(response.status, 302);
  assert.equal(new URL(response.headers.get('location'), base).searchParams.get('message'), invalidLink);
  assert.equal(snapshot(), before);
});

test('direct expired and malformed downloads cannot reserve quota or send bytes', async (t) => {
  const { download } = await client(t);
  const before = snapshot();
  forbidTransfers(t);
  const rename = t.mock.method(fs, 'renameSync', assert.fail);
  for (const key of ['expired', ...Object.keys(invalid)]) {
    const response = await download(key);
    assert.equal(response.status, 410);
    assert.equal(response.headers.has('content-disposition'), false);
    assert.deepEqual(await response.json(), { error: invalidLink });
  }
  assert.equal(rename.mock.callCount(), 0);
  assert.equal(snapshot(), before);
});

test('missing, exhausted and invalid CSRF requests keep their distinct responses', async (t) => {
  const { download } = await client(t);
  const before = snapshot();
  forbidTransfers(t);
  assert.equal((await download('absent')).status, 404);
  const exhausted = await download('exhausted');
  assert.equal(exhausted.status, 410);
  assert.match((await exhausted.json()).error, /download limit/);
  for (const key of ['active', 'expired']) {
    assert.equal((await download(key, { csrf: 'invalid' })).status, 403);
  }
  assert.equal(snapshot(), before);
});

test('registry read and rename failures block transmission and preserve the original bytes', async (t) => {
  const { download } = await client(t);
  forbidTransfers(t);
  t.mock.method(console, 'error', () => {});
  const rename = t.mock.method(fs, 'renameSync', () => { throw new Error('private detail'); });
  for (const data of [snapshot(), '{private detail']) {
    fs.writeFileSync(registry, data);
    const response = await download('active');
    assert.equal(response.status, 500);
    assert.equal(response.headers.has('content-disposition'), false);
    assert.doesNotMatch(await response.text(), /private detail|fixture-content/);
    assert.equal(snapshot(), data);
  }
  assert.equal(rename.mock.callCount(), 1);
});

test('owner previews keep security headers and never reserve download quota', async (t) => {
  const { get } = await client(t, 7);
  const before = snapshot();
  for (const key of ['active', 'legacy', 'exhausted']) {
    const response = await get('/preview/' + key);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'image/jpeg');
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(await response.text(), content);
  }
  assert.equal(snapshot(), before);
});

test('owner previews deny expired and invalid records before checking type or availability', async (t) => {
  const { get } = await client(t, 7);
  const before = seed({
    active, expired, ...invalid, absent: { ...expired, storedName: 'absent', originalName: 'notes.txt' }
  });
  forbidTransfers(t);
  t.mock.timers.tick(1);
  for (const key of ['active', 'expired', 'absent', ...Object.keys(invalid)]) {
    const response = await get('/preview/' + key);
    assert.equal(response.status, 410);
    assert.equal(await response.text(), 'Gone');
  }
  assert.equal(snapshot(), before);
});

test('preview authorization conceals expiry from anonymous users and non-owners', async (t) => {
  seed({ active, expired, ...invalid, unowned: { ...legacy, ownerId: undefined } });
  const { get } = await client(t, 8);
  forbidTransfers(t);
  for (const key of ['active', 'expired', 'unknown', 'unowned', 'absent']) {
    const url = '/preview/' + key;
    const anonymous = await fetch(base + url, { redirect: 'manual' });
    assert.equal(anonymous.status, 302);
    assert.equal(anonymous.headers.get('location'), '/login?next=dashboard');
    const response = await get(url);
    assert.equal(response.status, 404);
    assert.equal(await response.text(), 'Not Found');
  }
});

test('dashboard retains owned records and ordering but offers only available links', async (t) => {
  const before = seed({
    legacy, expired, active,
    exhausted: { ...active, remainingDownloads: 0 },
    malformed: invalid.malformed,
    unowned: { ...legacy, ownerId: undefined },
    other: { ...active, ownerId: '8' }
  });
  let model;
  controller.dashboardData(
    { session: { user: { id: 7, name: 'Fixture user', username: 'fixture' } }, query: { key: 'expired' } },
    { locals: { csrfToken: 'fixture-token' }, set() { return this; }, json: (payload) => { model = payload; } }
  );
  assert.equal(model.shareKey, null);
  assert.deepEqual(model.shares.map((item) => item.key), ['expired', 'active', 'exhausted', 'malformed', 'legacy']);
  assert.deepEqual(model.shares.map((item) => item.lifecycleStatus),
    ['expired', 'active', 'limit-reached', 'invalid-metadata', 'legacy-non-expiring']);
  assert.deepEqual(model.shares.map((item) => item.canDownload), [false, true, false, false, true]);
  assert.deepEqual(model.shares.map((item) => item.previewable), [false, true, true, false, true]);
  assert.equal(model.shares[0].isExpired, true);
  assert.equal(model.shares[0].expiresAt, expired.expiresAt);
  assert.equal(model.shares[0].name, expired.displayName);
  assert.equal(model.shares[0].description, expired.description);
  assert.equal(model.shares[3].expiresAt, null);
  const { get, apiDashboard } = await client(t, 7);
  const response = await get('/dashboard?key=expired');
  assert.equal(response.status, 200);
  assert.match(await response.text(), /id="root"/);
  const dataResponse = await apiDashboard('/api/dashboard?key=expired');
  const dashboardData = await dataResponse.json();
  assert.equal(dashboardData.shareKey, null);
  assert.deepEqual(dashboardData.shares.map((item) => item.key), ['expired', 'active', 'exhausted', 'malformed', 'legacy']);
  const activeResponse = await apiDashboard('/api/dashboard?key=active');
  assert.equal((await activeResponse.json()).shareKey, 'active');
  assert.equal(snapshot(), before);
});

test('a missing file cannot cause an expired record to be deleted', async (t) => {
  const { download } = await client(t);
  const before = seed({ gone: { ...expired, storedName: 'missing-file' } });
  forbidTransfers(t);
  assert.equal((await download('gone')).status, 410);
  assert.equal(snapshot(), before);
});

test('an authorized transfer can finish across the boundary but a second request cannot start', async (t) => {
  const { download } = await client(t);
  const write = app.response.write;
  const sending = t.mock.method(app.response, 'write', function (...args) {
    const result = write.apply(this, args);
    t.mock.timers.tick(1);
    return result;
  });
  const response = await download('active');
  assert.equal(response.status, 200);
  assert.equal(await response.text(), content);
  assert.ok(sending.mock.callCount() > 0);
  sending.mock.restore();
  assert.equal((await download('active')).status, 410);
  assert.equal(JSON.parse(snapshot()).active.remainingDownloads, 1);
});

test('uploads and the share registry are private and the GET download route only redirects', async (t) => {
  const { get } = await client(t, 7);
  for (const url of ['/uploads/fixture-content', '/uploads/shares.json']) {
    assert.equal((await get(url)).status, 404);
  }
  assert.match(await (await get('/multi_download')).text(), /id="root"/);
  const redirect = await get('/download');
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.get('location'), '/dashboard#download-workspace');
});

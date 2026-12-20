const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startShareApp } = require('./support/shareApp');
const { createShareStore } = require('../services/shareStore');

const start = Date.parse('2032-02-28T23:30:00.123Z');
const content = 'synthetic upload bytes';
const legacy = {
  storedName: 'existing-file', originalName: 'archive.txt', ownerId: '7',
  createdAt: '2028-01-01T00:00:00.000Z', remainingDownloads: 2, other: { retained: true }
};

async function fixture(t) {
  t.mock.timers.enable({ apis: ['Date'], now: start });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bytesafe-upload-'));
  let app;
  t.after(async () => {
    if (app) await app.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  app = await startShareApp(t, root);
  const directory = path.join(root, 'backend', 'uploads');
  const registry = path.join(directory, 'shares.json');
  fs.writeFileSync(path.join(directory, legacy.storedName), 'existing bytes');
  fs.writeFileSync(registry, JSON.stringify({ legacy }));
  return {
    app, root, directory, registry,
    read: () => createShareStore(registry).readShares(),
    snapshot: () => fs.readFileSync(registry, 'utf8'),
    assertUnchanged() {
      assert.equal(this.snapshot(), JSON.stringify({ legacy }));
      assert.deepEqual(fs.readdirSync(directory).sort(), [legacy.storedName, 'shares.json']);
      assert.equal(fs.readFileSync(path.join(directory, legacy.storedName), 'utf8'), 'existing bytes');
    },
    async restart() {
      await app.close();
      app = await startShareApp(t, root);
      return app;
    }
  };
}

function form(duration, bytes = content) {
  const body = new FormData();
  body.append('name', 'Example');
  body.append('description', 'Synthetic notes');
  body.append('file', new Blob([bytes], { type: 'image/jpeg' }), 'photo.jpg');
  body.append('limit', '3');
  if (duration !== undefined) body.append('expiryDuration', duration);
  return body;
}

async function uploadShare(client, duration) {
  const response = await client.upload(form(duration));
  assert.equal(response.status, 302);
  const url = new URL(response.headers.get('location'), 'http://localhost');
  assert.equal(url.pathname, '/dashboard');
  const key = url.searchParams.get('key');
  assert.match(key, /^[\w-]{32}$/);
  return key;
}

test('production dashboard route serves the React shell', async (t) => {
  const { app } = await fixture(t);
  const client = await app.client(t, 7);
  const page = await client.get('/dashboard');
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /id="root"/);
  assert.match(html, /assets\/index-.*\.js/);
});

test('React dashboard API lists owned shares and reuses protected upload and download flows', async (t) => {
  const f = await fixture(t);
  const owner = await f.app.client(t, 7);
  const visitor = await f.app.client(t);
  assert.equal((await visitor.apiDashboard()).status, 401);

  const uploaded = await owner.apiUpload(form('24h'));
  assert.equal(uploaded.status, 201);
  const { shareKey } = await uploaded.json();
  assert.match(shareKey, /^[\w-]{32}$/);

  const dashboard = await owner.apiDashboard(`/api/dashboard?key=${shareKey}`);
  assert.equal(dashboard.status, 200);
  const data = await dashboard.json();
  assert.equal(data.shareKey, shareKey);
  assert.deepEqual(data.shares.map((share) => share.key), [shareKey, 'legacy']);
  assert.doesNotMatch(JSON.stringify(data), /storedName|uploads[\\/]/i);

  const download = await owner.apiDownload(shareKey);
  assert.equal(download.status, 200);
  assert.match(download.headers.get('content-disposition'), /attachment/i);
  assert.equal(await download.text(), content);
  assert.equal(f.read()[shareKey].remainingDownloads, 2);
  assert.equal((await owner.apiUpload(form('24h'), 'invalid')).status, 403);
});

test('all three durations persist complete server-timed records and return saved deadline data', async (t) => {
  const f = await fixture(t);
  const client = await f.app.client(t, 7);
  for (const [duration, expiresAt] of [
    ['1h', '2032-02-29T00:30:00.123Z'],
    ['24h', '2032-02-29T23:30:00.123Z'],
    ['7d', '2032-03-06T23:30:00.123Z']
  ]) {
    const key = await uploadShare(client, duration);
    const record = f.read()[key];
    assert.match(record.storedName, /^[a-f0-9]{32}$/);
    assert.deepEqual(record, {
      storedName: record.storedName, originalName: 'photo.jpg', ownerId: '7',
      displayName: 'Example', description: 'Synthetic notes', downloadLimit: 3, remainingDownloads: 3,
      expiryDuration: duration, lifecycleVersion: 1, createdAt: new Date(start).toISOString(), expiresAt
    });
    assert.equal(fs.readFileSync(path.join(f.directory, record.storedName), 'utf8'), content);
    const apiResponse = await client.apiDashboard('/api/dashboard?key=' + key);
    const panel = await apiResponse.json();
    assert.equal(panel.createdShare.expiresAt, expiresAt);
    assert.equal(panel.createdShare.key, key);
    assert.equal(panel.createdShare.remainingDownloads, 3);
  }
  assert.deepEqual(f.read().legacy, legacy);
  assert.equal(Object.keys(f.read()).length, 4);
});

test('missing, unlimited, unsupported, absolute and ambiguous durations leave no new file or record', async (t) => {
  const f = await fixture(t);
  const { upload } = await f.app.client(t, 7);
  const duplicate = form('24h');
  duplicate.append('expiryDuration', '24h');
  const conflicting = form('24h');
  conflicting.append('expiryDuration', '7d');
  const nested = form();
  nested.append('expiryDuration[unit]', '1h');
  const array = form();
  array.append('expiryDuration[]', '7d');
  for (const body of [duplicate, conflicting, nested, array,
    ...[undefined, '', 'never', 'unlimited', '30d', '24', ' 1h', '24H', new Date(start).toISOString()].map((d) => form(d))]) {
    const response = await upload(body);
    assert.equal(response.status, 400);
    assert.equal(response.headers.has('location'), false);
    f.assertUnchanged();
  }
});

test('forged lifecycle fields are rejected even alongside a valid duration', async (t) => {
  const f = await fixture(t);
  const { upload } = await f.app.client(t, 7);
  for (const field of ['createdAt', 'expiresAt', 'lifecycleVersion', 'expiresIn', 'ownerId']) {
    const body = form('24h');
    body.append(field, '2039-01-01T00:00:00.000Z');
    assert.equal((await upload(body)).status, 400);
    f.assertUnchanged();
  }
});

test('non-string values are rejected and cleanup cannot target another directory or registry', async (t) => {
  const f = await fixture(t);
  const filename = 'a'.repeat(32);
  const outside = path.join(f.root, filename);
  fs.writeFileSync(outside, 'protected');
  const log = t.mock.method(console, 'error', () => {});
  const response = { status(code) { assert.equal(code, 400); return this; }, json: t.mock.fn() };
  const invalid = [null, 24, false, ['1h'], { value: '24h' }];
  for (const expiryDuration of invalid) {
    for (const target of [outside, f.registry]) {
      f.app.controller.uploadFile({
        file: { path: target, filename: path.basename(target), originalname: 'photo.jpg', size: 1 },
        body: { name: 'Example', limit: '1', expiryDuration }, session: { user: { id: 7 } }
      }, response);
    }
  }
  assert.equal(response.json.mock.callCount(), invalid.length * 2);
  assert.equal(log.mock.callCount(), invalid.length * 2);
  assert.equal(fs.readFileSync(outside, 'utf8'), 'protected');
  f.assertUnchanged();
});

test('failed registry reads or commits reject creation and remove only the new upload', async (t) => {
  const f = await fixture(t);
  const { upload } = await f.app.client(t, 7);
  const log = t.mock.method(console, 'error', () => {});
  const rename = t.mock.method(fs, 'renameSync', () => { throw new Error('sensitive failure detail'); });
  for (const initial of [f.snapshot(), '{corrupt']) {
    fs.writeFileSync(f.registry, initial);
    const response = await upload(form('7d'));
    assert.equal(response.status, 500);
    assert.equal(response.headers.has('location'), false);
    assert.doesNotMatch(await response.text(), /sensitive failure detail|SHARE LINK READY/);
    assert.equal(f.snapshot(), initial);
    assert.deepEqual(fs.readdirSync(f.directory).sort(), [legacy.storedName, 'shares.json']);
    assert.equal(fs.readFileSync(path.join(f.directory, legacy.storedName), 'utf8'), 'existing bytes');
  }
  assert.equal(rename.mock.callCount(), 1);
  assert.equal(log.mock.callCount(), 2);
});

test('a cleanup failure reports a safe error without exposing paths or returning success', async (t) => {
  const f = await fixture(t);
  const { upload } = await f.app.client(t, 7);
  const log = t.mock.method(console, 'error', () => {});
  const unlink = t.mock.method(fs, 'unlinkSync', () => { throw new Error(f.directory); });
  const response = await upload(form('never'));
  unlink.mock.restore();
  assert.equal(unlink.mock.callCount(), 1);
  assert.equal(response.status, 400);
  assert.ok(!(await response.text()).includes(f.directory));
  assert.deepEqual(log.mock.calls[0].arguments, ['Could not remove a rejected upload.']);
  assert.deepEqual(f.read(), { legacy });
});

test('authentication and CSRF still run before multipart processing', async (t) => {
  const f = await fixture(t);
  const visitor = await f.app.client(t);
  const redirect = await visitor.upload(form('1h'));
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.get('location'), '/login?next=dashboard');
  const owner = await f.app.client(t, 7);
  assert.equal((await owner.upload(form('1h'), 'invalid')).status, 403);
  f.assertUnchanged();
});

test('homepage policy accepts exactly 5 MiB, rejects larger files and caps share quota at three', async (t) => {
  const f = await fixture(t);
  const { upload, homeUpload } = await f.app.client(t, 7);
  const accepted = await homeUpload(form('24h', new Uint8Array(5 * 1024 * 1024)));
  assert.equal(accepted.status, 201);
  const key = (await accepted.json()).shareKey;
  assert.equal(f.read()[key].downloadLimit, 3);
  const overQuota = form('24h');
  overQuota.set('limit', '4');
  assert.equal((await homeUpload(overQuota)).status, 400);
  assert.equal(f.read()[key].downloadLimit, 3);
  const largeHome = await homeUpload(form('24h', new Uint8Array(5 * 1024 * 1024 + 1)));
  assert.equal(largeHome.status, 413);
  assert.match((await largeHome.json()).error, /up to 5 MiB/);
  assert.equal(require('../routes/fileRoutes').homepageUploadLimitBytes, 5 * 1024 * 1024);
});

test('registered shares cap quota at ten and retain the 1 GiB middleware limit', async (t) => {
  const f = await fixture(t);
  const { upload } = await f.app.client(t, 7);
  for (const limit of ['0', '11']) {
    const body = form('7d');
    body.set('limit', limit);
    const response = await upload(body);
    assert.equal(response.status, 302);
    assert.match(response.headers.get('location'), /^\/dashboard\?message=/);
    f.assertUnchanged();
  }
  const double = form('1h');
  double.append('file', new Blob(['second']), 'second.jpg');
  const log = t.mock.method(console, 'error', () => {});
  assert.ok((await upload(double)).status >= 400);
  f.assertUnchanged();
  const registered = form('24h');
  registered.set('limit', '10');
  const created = await upload(registered);
  assert.equal(created.status, 302);
  assert.equal(require('../routes/fileRoutes').registeredUploadLimitBytes, 1024 * 1024 * 1024);
  assert.deepEqual(log.mock.calls.map((call) => call.arguments[1]), ['LIMIT_UNEXPECTED_FILE']);
  assert.equal(Object.values(f.read()).some((share) => share.downloadLimit === 10), true);
});

test('a new share survives restart and expires across access routes without consuming more downloads', async (t) => {
  const f = await fixture(t);
  const sender = await f.app.client(t, 7);
  const key = await uploadShare(sender, '1h');
  const record = f.read()[key];
  const app = await f.restart();
  t.mock.timers.tick(3600000 - 1);
  const owner = await app.client(t, 7);
  const other = await app.client(t, 8);
  const shareUrl = '/api/share?key=' + key;
  const preview = '/preview/' + key;
  const page = await owner.get(shareUrl);
  assert.equal(page.status, 200);
  assert.ok((await page.json()).share.expiresAt === record.expiresAt);
  assert.equal((await owner.get('/uploads/' + record.storedName)).status, 404);
  assert.equal((await other.get(preview)).status, 404);
  assert.equal(await (await owner.get(preview)).text(), content);
  assert.equal(await (await owner.download(key)).text(), content);
  assert.deepEqual(f.read()[key], { ...record, remainingDownloads: 2 });
  const before = f.snapshot();
  for (const tick of [1, 1000]) {
    t.mock.timers.tick(tick);
    const expired = await owner.get(shareUrl);
    assert.equal(expired.status, 410);
    assert.match((await expired.json()).error, /This link is invalid or has expired/);
    assert.equal((await owner.get(preview)).status, 410);
    assert.equal((await other.get(preview)).status, 404);
    const rejected = await owner.download(key);
    assert.equal(rejected.status, 410);
    assert.match((await rejected.json()).error, /expired/);
    const redirect = await owner.download(key, { xhr: false });
    assert.equal(redirect.status, 302);
    assert.match(redirect.headers.get('location'), /expired/);
    const dashboard = await owner.apiDashboard('/api/dashboard?key=' + key);
    const dashboardData = await dashboard.json();
    assert.equal(dashboardData.shareKey, null);
    assert.equal(dashboardData.shares.find((share) => share.key === key).isExpired, true);
    assert.equal(f.snapshot(), before);
  }
  assert.equal(fs.readFileSync(path.join(f.directory, record.storedName), 'utf8'), content);
  assert.equal(await (await owner.download('legacy')).text(), 'existing bytes');
  assert.deepEqual(f.read().legacy, { ...legacy, remainingDownloads: 1 });
});

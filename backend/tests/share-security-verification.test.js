const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { PassThrough, Readable } = require('node:stream');
const { startShareApp } = require('./support/shareApp');
const { createLifecycleMetadata } = require('../services/shareLifecycle');

const deadline = Date.parse('2032-01-01T01:00:00.000Z');
const content = 'synthetic verification data';
const active = {
  storedName: 'sample', originalName: 'sample.jpg', ownerId: '7',
  downloadLimit: 4, remainingDownloads: 4, expiryDuration: '1h',
  ...createLifecycleMetadata('1h', deadline - 3600000), extra: { preserve: true }
};

function storage() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bytesafe-verification-'));
  const directory = path.join(root, 'backend', 'uploads');
  fs.mkdirSync(directory, { recursive: true });
  const registry = path.join(directory, 'shares.json');
  const file = path.join(directory, active.storedName);
  fs.writeFileSync(file, content);
  return {
    root, file, registry,
    read: () => JSON.parse(fs.readFileSync(registry, 'utf8')),
    seed: records => fs.writeFileSync(registry, JSON.stringify(records)),
    remove: () => fs.rmSync(root, { recursive: true, force: true })
  };
}

async function fixture(t) {
  t.mock.timers.enable({ apis: ['Date'], now: deadline - 1 });
  const files = storage();
  let server;
  t.after(async () => {
    if (server) await server.close();
    files.remove();
  });
  server = await startShareApp(t, files.root);
  files.seed({ timed: active });
  return { ...files, ...server, ...await server.client(t, 7) };
}

test('share stat failures return a generic JSON 500 in development and production', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: deadline - 1 });
  const files = storage();
  t.after(files.remove);
  files.seed({ timed: { ...active, description: 'private description' } });
  const log = t.mock.method(console, 'error', () => {});
  const stat = fs.statSync;
  t.mock.method(fs, 'statSync', function (file, ...args) {
    if (file !== files.file) return stat.call(this, file, ...args);
    throw Object.assign(new Error('Access denied for ' + file + ' (private diagnostic)'), { code: 'EACCES' });
  });

  for (const mode of ['development', 'production']) {
    // Satisfy startup checks only. startShareApp replaces the database and session store.
    const env = process.env;
    let server;
    try {
      process.env = {
        ...env, NODE_ENV: mode, DB_HOST: 'example.invalid', DB_USER: 'sft_app',
        DB_NAME: 'secure_file_transfer', DB_PASSWORD: crypto.randomUUID(),
        SESSION_SECRET: crypto.randomUUID(), TRUST_PROXY: ''
      };
      server = await startShareApp(t, files.root);
    } finally {
      process.env = env;
    }
    try {
      const response = await fetch(server.base + '/api/share?key=timed');
      assert.equal(response.status, 500);
      assert.match(response.headers.get('content-type'), /^application\/json/);
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
      const body = await response.text();
      assert.ok(!body.includes(files.root), mode);
      assert.doesNotMatch(body, /private diagnostic|EACCES|private description|sample\.jpg|at .*fileController/);
      assert.deepEqual(JSON.parse(body), { error: 'Something went wrong. Please try again.' });
    } finally {
      await server.close();
    }
  }
  assert.deepEqual(log.mock.calls.map(call => call.arguments), [
    ['Request failed:', 'EACCES'], ['Request failed:', 'EACCES']
  ]);
});

test('safe validation messages and expired share responses remain distinct', async (t) => {
  const f = await fixture(t);
  const csrf = await f.download('timed', { csrf: 'invalid' });
  assert.equal(csrf.status, 403);
  assert.match(await csrf.text(), /Your form expired or was invalid/);
  const log = t.mock.method(console, 'error', () => {});
  const oversized = await f.download('x'.repeat(21 * 1024));
  log.mock.restore();
  assert.equal(oversized.status, 413);
  assert.match(await oversized.text(), /The submitted file or form is too large/);
  const body = new FormData();
  body.set('file', new Blob([content]), 'sample.jpg');
  body.set('expiryDuration', 'unsupported');
  const invalid = await f.upload(body);
  assert.equal(invalid.status, 400);
  assert.match(await invalid.text(), /Choose a valid link expiry duration/);
  t.mock.timers.tick(1);
  const expired = await f.apiShare('timed');
  assert.equal(expired.status, 410);
  assert.deepEqual(await expired.json(), { error: 'This link is invalid or has expired.' });
  assert.deepEqual(f.read(), { timed: active });
});

async function burst(download, allowed, reason) {
  const responses = await Promise.all(Array.from({ length: 12 }, () => download('timed')));
  assert.equal(responses.filter(r => r.status === 200).length, allowed);
  for (const response of responses) {
    if (response.status === 200) {
      assert.match(response.headers.get('content-disposition'), /attachment; filename="sample\.jpg"/);
      assert.equal(Number(response.headers.get('content-length')), Buffer.byteLength(content));
      assert.equal(await response.text(), content);
    } else {
      assert.equal(response.status, 410);
      assert.equal(response.headers.has('content-disposition'), false);
      assert.deepEqual(await response.json(), { error: reason });
    }
  }
}

test('simultaneous requests consume exactly the configured quota up to ten downloads in one process', async (t) => {
  const f = await fixture(t);
  const rename = fs.renameSync;
  const commits = [];
  t.mock.method(fs, 'renameSync', (from, to) => {
    rename(from, to);
    if (to === f.registry) commits.push(f.read());
  });
  for (const count of [1, 3, 4, 10]) {
    commits.length = 0;
    f.seed({ timed: { ...active, remainingDownloads: count } });
    await burst(f.download, count, 'This share has reached its download limit.');
    assert.deepEqual(commits, Array.from({ length: count }, (_, i) => ({
      timed: { ...active, remainingDownloads: count - i - 1 }
    })));
    assert.deepEqual(f.read(), { timed: { ...active, remainingDownloads: 0 } });
  }
});

test('concurrent requests recheck expiry at reservation even with a previously valid form', async (t) => {
  const f = await fixture(t);
  const share = await (await f.apiShare('timed')).json();
  const csrf = share.csrfToken;
  const send = f.app.response.download;
  const starts = [];
  // The first reservation completes at T-1. Move to T before Express streams its bytes.
  t.mock.method(f.app.response, 'download', function (...args) {
    starts.push([Date.now(), f.read().timed.remainingDownloads]);
    t.mock.timers.tick(1);
    return send.apply(this, args);
  });
  await burst(f.download, 1, 'This link is invalid or has expired.');
  assert.deepEqual(starts, [[deadline - 1, 3]]);
  assert.equal(Date.now(), deadline);
  assert.equal((await f.get('/preview/timed')).status, 410);
  t.mock.timers.tick(1);
  assert.equal((await f.apiShare('timed')).status, 410);
  assert.equal((await f.download('timed')).status, 410);
  const stale = await f.download('timed', { xhr: false, csrf });
  assert.equal(stale.status, 302);
  assert.match(stale.headers.get('location'), /expired/);
  assert.deepEqual(f.read(), { timed: { ...active, remainingDownloads: 3 } });
});

test('a client disconnect during an authorized stream leaves its reservation consumed', { timeout: 15000 }, async (t) => {
  const f = await fixture(t);
  fs.writeFileSync(f.file, Buffer.alloc(1024 * 1024, 65));
  const open = fs.createReadStream;
  // Hold the real disk stream after the first chunk so cancellation beats EOF.
  t.mock.method(fs, 'createReadStream', function (file, options) {
    if (file !== f.file) return open.call(this, file, options);
    const stream = open.call(this, file, { ...options, highWaterMark: 4096 });
    stream.once('data', () => stream.pause());
    return stream;
  });
  const closed = Promise.withResolvers();
  const send = f.app.response.download;
  t.mock.method(f.app.response, 'download', function (...args) {
    this.once('close', () => closed.resolve(this.writableFinished));
    return send.apply(this, args);
  });
  const response = await f.download('timed');
  assert.equal(response.status, 200);
  const reader = response.body.getReader();
  const { value } = await reader.read();
  assert.ok(value.length > 0 && value.length < 1024 * 1024);
  const committed = { timed: { ...active, remainingDownloads: 3 } };
  assert.deepEqual(f.read(), committed);
  await reader.cancel();
  assert.equal(await closed.promise, false);
  t.mock.timers.tick(1);
  assert.equal((await f.download('timed')).status, 410);
  assert.deepEqual(f.read(), committed);
});

test('a mid-stream disk failure closes the partial response without a second body', { timeout: 15000 }, async (t) => {
  const f = await fixture(t);
  const stream = new PassThrough();
  const open = fs.createReadStream;
  t.mock.method(fs, 'createReadStream', function (file, options) {
    return file === f.file ? stream : open.call(this, file, options);
  });
  const json = t.mock.method(f.app.response, 'json');
  const redirect = t.mock.method(f.app.response, 'redirect');
  stream.write('partial');
  const response = await f.download('timed');
  assert.equal(response.status, 200);
  const reader = response.body.getReader();
  const first = await reader.read();
  assert.equal(Buffer.from(first.value).toString(), 'partial');
  const rest = reader.read();
  stream.destroy(Object.assign(new Error('private read failure'), { code: 'EIO' }));
  await assert.rejects(rest, /terminated|aborted|reset|closed/i);
  assert.equal(json.mock.callCount(), 0);
  assert.equal(redirect.mock.callCount(), 0);
  assert.deepEqual(f.read(), { timed: { ...active, remainingDownloads: 3 } });
});

test('a disk read error after reservation keeps the file and counter intact on subsequent expiry', async (t) => {
  const f = await fixture(t);
  const open = fs.createReadStream;
  let reserved;
  const send = f.app.response.download;
  let fileTag;
  t.mock.method(f.app.response, 'download', function (file, name, done) {
    this.set('Cache-Control', 'private, no-store');
    return send.call(this, file, name, error => {
      fileTag = this.get('ETag');
      done(error);
    });
  });
  const failure = t.mock.method(fs, 'createReadStream', function (file, options) {
    if (file !== f.file) return open.call(this, file, options);
    reserved = f.read();
    return new Readable({
      read() {
        this.destroy(Object.assign(new Error('Read failed at ' + file), { code: 'EIO' }));
      }
    });
  });
  const response = await f.download('timed');
  failure.mock.restore();
  assert.equal(response.status, 500);
  for (const header of ['content-disposition', 'accept-ranges', 'content-range', 'last-modified']) {
    assert.equal(response.headers.has(header), false, header);
  }
  assert.ok(fileTag);
  assert.notEqual(response.headers.get('etag'), fileTag);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.match(response.headers.get('content-type'), /^application\/json/);
  const body = await response.text();
  assert.equal(Number(response.headers.get('content-length')), Buffer.byteLength(body));
  assert.deepEqual(JSON.parse(body), { error: 'The file could not be sent.' });
  assert.deepEqual(reserved, { timed: { ...active, remainingDownloads: 3 } });
  assert.deepEqual(f.read(), reserved);
  assert.equal(fs.readFileSync(f.file, 'utf8'), content);
  t.mock.timers.tick(1);
  assert.equal((await f.download('timed')).status, 410);
  assert.deepEqual(f.read(), reserved);
});

test('failed form downloads redirect without stale attachment or range headers', async (t) => {
  const f = await fixture(t);
  t.mock.method(f.app.response, 'download', function (file, name, done) {
    this.set({
      'Content-Disposition': 'attachment; filename="sample.jpg"',
      'Content-Type': 'image/jpeg',
      'Content-Length': '1024',
      'Content-Range': 'bytes 0-1023/2048',
      'Content-Encoding': 'gzip'
    });
    done(new Error('private diagnostic'));
  });
  const response = await f.download('timed', { xhr: false });
  assert.equal(response.status, 302);
  const location = new URL(response.headers.get('location'), f.base);
  assert.equal(location.pathname, '/');
  assert.equal(location.searchParams.get('message'), 'The file could not be sent.');
  for (const header of ['content-disposition', 'content-range', 'content-encoding']) {
    assert.equal(response.headers.has(header), false, header);
  }
  assert.match(response.headers.get('content-type'), /^text\//);
  const body = await response.text();
  assert.equal(Number(response.headers.get('content-length')), Buffer.byteLength(body));
  assert.doesNotMatch(body, /sample\.jpg|private diagnostic/);
  assert.deepEqual(f.read(), { timed: { ...active, remainingDownloads: 3 } });
});

test('a file disappearing after commit costs one reservation, while an already missing file drops the active record', async (t) => {
  const f = await fixture(t);
  f.seed({ timed: active, unrelated: { ...active, storedName: 'other' } });
  const before = f.read();
  const send = f.app.response.download;
  let reserved;
  const hook = t.mock.method(f.app.response, 'download', function (...args) {
    reserved = f.read();
    fs.renameSync(f.file, f.file + '.moved');
    return send.apply(this, args);
  });
  const response = await f.download('timed');
  hook.mock.restore();
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: 'The file could not be sent.' });
  assert.deepEqual(reserved, { ...before, timed: { ...active, remainingDownloads: 3 } });
  assert.deepEqual(f.read(), reserved);
  const missing = await f.download('timed');
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.has('content-disposition'), false);
  assert.deepEqual(f.read(), { unrelated: before.unrelated });
});

test('separate Node processes preserve a timed upload, spent quota, expiry and a legacy share', (t) => {
  const f = storage();
  t.after(f.remove);
  const legacy = { storedName: active.storedName, originalName: 'old.txt', remainingDownloads: 2 };
  f.seed({ legacy });
  // Each invocation waits for the previous server process to exit completely.
  function run(now, action) {
    execFileSync(process.execPath, [path.join(__dirname, 'support/shareRestart.js'), String(now), action],
      { cwd: f.root, timeout: 20000, stdio: 'pipe' });
    return f.read();
  }
  const created = run(deadline - 3600000, 'upload');
  const [key] = Object.keys(created).filter(k => k !== 'legacy');
  assert.equal(created[key].expiresAt, active.expiresAt);
  assert.equal(created[key].remainingDownloads, 2);
  assert.deepEqual(created.legacy, legacy);
  const restored = run(deadline - 1, 'active');
  assert.deepEqual(restored, { ...created, [key]: { ...created[key], remainingDownloads: 1 } });
  const expired = run(deadline, 'expired');
  assert.deepEqual(expired, { ...restored, legacy: { ...legacy, remainingDownloads: 1 } });
  const later = run(deadline + 1, 'expired');
  assert.deepEqual(later, { ...restored, legacy: { ...legacy, remainingDownloads: 0 } });
  assert.equal(fs.readFileSync(path.join(f.root, 'backend', 'uploads', created[key].storedName), 'utf8'), content);
});

const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash, randomBytes, randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const { createDB } = require('mysql-memory-server');
const createApp = require('../src/app');
const { createPool, initializeDatabase } = require('../src/config/database');
const { sweep } = require('../src/services/cleanup');
const { startDownload, finishDownload } = require('../src/services/downloads');
const { accessToken, seal, open, profile } = require('../test-support/client');

const original = Buffer.from('Private test file content with binary data \0\x01');
const password = 'only used by the test client';
let database, pool, server, baseUrl, sample;

// Test setup
before(async () => {
  database = await createDB({ version: '8.4.x', xEnabled: 'OFF' });
  pool = createPool(`mysql://${database.username}@127.0.0.1:${database.port}/${database.dbName}`);
  await initializeDatabase(pool);
  server = createApp(pool, 'loopback').listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${server.address().port}/api/files`;
  sample = await seal(original, password);
});

// Test cleanup
after(async () => {
  server?.close();
  await pool?.end();
  await database?.stop();
});

// API request
function request(path, method = 'GET', token, headers = {}, body) {
  const fields = { 'X-Forwarded-Proto': 'https', ...headers };
  if (token) fields.Authorization = 'Bearer ' + token;
  return fetch(baseUrl + path, { method, headers: fields, body });
}

// Sample upload
async function upload(limit = 1) {
  const response = await request('', 'POST', sample.token, {
    'Content-Type': 'application/octet-stream',
    'X-Bytesafe-Salt': sample.salt,
    'X-Download-Limit': String(limit),
    'X-Expires-In': '1h'
  }, sample.envelope);
  assert.equal(response.status, 201);
  const { fileId } = await response.json();
  assert.match(fileId, /^[a-f0-9-]{36}$/);
  return fileId;
}

// Reserve slot
async function reserve(id) {
  const response = await request('/' + id + '/reservations', 'POST', sample.token);
  assert.equal(response.status, 201);
  return (await response.json()).reservationId;
}

// Download file
function download(id, reservationId, token = sample.token) {
  return request('/' + id + '/download', 'POST', token, { 'X-Reservation-Id': reservationId });
}

// Verify deletion
async function assertDeleted(id) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const [rows] = await pool.execute('SELECT file_id FROM bytesafe_files WHERE file_id = ?', [id]);
    if (!rows.length) break;
    await delay(20);
  }
  const [records] = await pool.execute(
    `SELECT file_id FROM bytesafe_files WHERE file_id = ?
     UNION ALL SELECT file_id FROM bytesafe_reservations WHERE file_id = ?`, [id, id]
  );
  assert.deepEqual(records, []);
}

test('send and receive pages serve only the selected frontend files over HTTPS', async () => {
  const origin = new URL(baseUrl).origin;
  const load = path => fetch(origin + path, { headers: { 'X-Forwarded-Proto': 'https' } });
  const assets = new Set(['/assets/images/bytesafe.svg']);
  for (const path of ['/', '/download', '/download/' + randomUUID()]) {
    const page = await load(path);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-security-policy'), /'wasm-unsafe-eval'/);
    assert.equal(page.headers.get('referrer-policy'), 'no-referrer');
    const html = await page.text();
    for (const extension of ['js', 'css']) {
      const match = html.match(new RegExp('"(/assets/[a-zA-Z0-9_-]+[.]' + extension + ')"'));
      assert.ok(match, extension);
      assets.add(match[1]);
    }
  }
  for (const path of assets) {
    const asset = await load(path);
    assert.equal(asset.status, 200, path);
    await asset.body.cancel();
  }
  for (const path of ['/.env', '/src/main.jsx', '/assets/../.env', '/uploads/shares.json', '/views/index.ejs', '/app.js']) {
    assert.equal((await load(path)).status, 404, path);
  }
});

test('a normal browser file interoperates with the v1 test client in both directions', async () => {
  const browser = await import('../../frontend/src/services/fileCrypto.js');
  const file = new File([original], 'Lab notes 2.✓.pdf', { type: 'application/pdf' });
  const { envelope, secret, salt } = await browser.sealFile(file, password);
  const token = await browser.accessToken(secret);
  assert.equal(token, accessToken(secret));
  const response = await request('', 'POST', token, {
    'Content-Type': 'application/octet-stream', 'X-Bytesafe-Salt': salt,
    'X-Download-Limit': '1', 'X-Forwarded-For': '192.0.2.20'
  }, envelope);
  assert.equal(response.status, 201);
  const { fileId } = await response.json();
  const metadata = await (await request('/' + fileId)).json();
  const reservation = await request('/' + fileId + '/reservations', 'POST', token);
  const data = await download(fileId, (await reservation.json()).reservationId, token);
  const bytes = Buffer.from(await data.arrayBuffer());
  assert.equal(bytes.includes(file.name), false);
  const result = await open(bytes, password, secret, metadata);
  assert.equal(result.info.name, file.name);
  assert.equal(result.info.mimeType, file.type);
  assert.equal(result.info.extension, 'pdf');
  assert.deepEqual(result.bytes, original);
  await assertDeleted(fileId);

  const sampleSalt = browser.readSalt({ ...metadata, salt: sample.salt });
  const shared = browser.decode(browser.encode(sample.secret), 32);
  await assert.rejects(browser.openFile(sample.envelope, 'wrong', shared, sampleSalt), { name: 'OperationError' });
  const recovered = await browser.openFile(sample.envelope, password, shared, sampleSalt);
  assert.equal(recovered.name, 'marksheet.pdf');
  assert.deepEqual(Buffer.from(await recovered.blob.arrayBuffer()), original);
  assert.throws(() => browser.readSalt({ ...metadata, argon2id: { ...profile, iterations: 1 } }));
});

test('encrypted round trip keeps the name, contents, keys and raw token off the server', async () => {
  const id = await upload();
  const metadata = await (await request('/' + id)).json();
  assert.deepEqual(Object.keys(metadata).sort(),
    ['argon2id', 'available', 'cryptoVersion', 'expiresAt', 'packageVersion', 'salt']);
  assert.deepEqual(metadata.argon2id, profile);
  assert.equal(metadata.salt, sample.salt);
  assert.equal(metadata.cryptoVersion, 1);
  assert.equal(metadata.packageVersion, 1);
  assert.equal(metadata.available, true);
  const [rows] = await pool.execute('SELECT * FROM bytesafe_files WHERE file_id = ?', [id]);
  const row = rows[0];
  const token = Buffer.from(sample.token, 'base64url');
  assert.deepEqual(row.auth_token_hash, createHash('sha256').update(token).digest());
  assert.deepEqual(row.encrypted_package, sample.envelope);
  assert.equal(row.ciphertext_size, sample.envelope.length - 32);
  for (const secret of [original, 'marksheet.pdf', 'application/pdf', password, sample.secret, token]) {
    assert.equal(row.encrypted_package.includes(secret), false);
    assert.equal(JSON.stringify(metadata).includes(Buffer.from(secret).toString('base64url')), false);
  }
  const reservation = await reserve(id);
  assert.equal((await (await request('/' + id)).json()).available, false);
  const response = await download(id, reservation, accessToken(sample.secret));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('content-disposition'), null);
  const payload = Buffer.from(await response.arrayBuffer());
  assert.deepEqual(payload, sample.envelope);
  const file = await open(payload, password, sample.secret, metadata);
  assert.deepEqual(file.bytes, original);
  assert.equal(file.info.name, 'marksheet.pdf');
  assert.equal(file.info.extension, 'pdf');
  await assertDeleted(id);
});

test('the client rejects wrong secrets, passcodes, changed ciphertext and altered tags', async () => {
  const metadata = { salt: sample.salt, argon2id: profile };
  const second = await seal(original, password);
  assert.notDeepEqual(second.envelope.subarray(4, 16), sample.envelope.subarray(4, 16));
  assert.notEqual(sample.token, second.token);
  await assert.rejects(open(sample.envelope, 'incorrect', sample.secret, metadata), { name: 'OperationError' });
  await assert.rejects(open(sample.envelope, password, second.secret, metadata), { name: 'OperationError' });
  for (const offset of [16, sample.envelope.length - 1]) {
    const modified = Buffer.from(sample.envelope);
    modified[offset] ^= 1;
    await assert.rejects(open(modified, password, sample.secret, metadata), { name: 'OperationError' });
  }
});

test('unencrypted forms, query strings, invalid metadata and plain HTTP are rejected', async () => {
  const headers = {
    'Content-Type': 'application/octet-stream', 'X-Bytesafe-Salt': sample.salt,
    'X-Download-Limit': '2', 'X-Forwarded-For': '192.0.2.10'
  };
  assert.equal((await fetch(baseUrl)).status, 400);
  assert.equal((await request('?token=unexpected', 'POST', sample.token)).status, 400);
  assert.equal((await request('', 'POST', sample.token, {}, 'unprotected')).status, 415);
  assert.equal((await request('', 'POST', sample.token, headers, original)).status, 400);
  for (const invalid of [{ 'X-Download-Limit': '11' }, { 'X-Expires-In': '0' }, { 'X-Bytesafe-Salt': 'bad' }]) {
    const response = await request('', 'POST', sample.token, { ...headers, ...invalid }, sample.envelope);
    assert.equal(response.status, 400);
  }
});

test('a bad token or mismatched reservation never releases ciphertext or consumes a slot', async () => {
  const id = await upload();
  const bad = randomBytes(32).toString('base64url');
  const denied = await request('/' + id + '/reservations', 'POST', bad);
  assert.equal(denied.status, 404);
  assert.deepEqual(await denied.json(), { error: 'File unavailable.' });
  const reservation = await reserve(id);
  assert.equal((await download(id, reservation, bad)).status, 404);
  assert.equal((await download(id, randomUUID())).status, 404);
  assert.equal((await download(id, reservation)).status, 200);
  await assertDeleted(id);
});

test('competing reservations and replays cannot exceed the final slot', async () => {
  const id = await upload();
  const attempts = await Promise.all(Array.from({ length: 12 }, () =>
    request('/' + id + '/reservations', 'POST', sample.token)));
  const allowed = attempts.filter(response => response.status === 201);
  assert.equal(allowed.length, 1);
  assert.equal(attempts.filter(response => response.status === 404).length, 11);
  const { reservationId } = await allowed[0].json();
  const results = await Promise.all([download(id, reservationId), download(id, reservationId)]);
  assert.deepEqual(results.map(response => response.status).sort(), [200, 404]);
  await assertDeleted(id);
});

test('unstarted reservations expire and release their slots even before cleanup', async () => {
  const id = await upload();
  const old = await reserve(id);
  await pool.execute('UPDATE bytesafe_reservations SET expires_at = UTC_TIMESTAMP() WHERE reservation_id = ?', [old]);
  assert.equal((await download(id, old)).status, 404);
  const fresh = await reserve(id);
  await sweep(pool);
  assert.equal((await download(id, fresh)).status, 200);
  await assertDeleted(id);
});

test('a disconnect before streaming preserves the slot and expiry blocks a late start', async () => {
  const id = await upload();
  const reservation = await reserve(id);
  const hash = createHash('sha256').update(Buffer.from(sample.token, 'base64url')).digest();
  assert.equal(await startDownload(pool, id, reservation, hash, () => true), null);
  const [rows] = await pool.execute('SELECT consumed_downloads FROM bytesafe_files WHERE file_id = ?', [id]);
  assert.equal(rows[0].consumed_downloads, 0);
  await pool.execute('UPDATE bytesafe_files SET expires_at = UTC_TIMESTAMP() WHERE file_id = ?', [id]);
  assert.equal((await download(id, reservation)).status, 404);
  await sweep(pool);
  await assertDeleted(id);
});

test('exhaustion waits for all streams and interruption after start consumes the slot', async () => {
  const id = await upload(2);
  const first = await reserve(id);
  const second = await reserve(id);
  const hash = createHash('sha256').update(Buffer.from(sample.token, 'base64url')).digest();
  await startDownload(pool, id, first, hash, () => false);
  await startDownload(pool, id, second, hash, () => false);
  await finishDownload(pool, id, second, false);
  await sweep(pool);
  const [rows] = await pool.execute('SELECT status, consumed_downloads FROM bytesafe_files WHERE file_id = ?', [id]);
  assert.deepEqual(rows, [{ status: 'exhausted', consumed_downloads: 2 }]);
  assert.equal((await request('/' + id + '/reservations', 'POST', sample.token)).status, 404);
  await finishDownload(pool, id, first, true);
  await assertDeleted(id);
});

test('cleanup recovers from abandoned streams, expired files and pending deletions', async () => {
  const expired = await upload();
  const abandoned = await upload();
  const pending = await upload();
  const reservation = await reserve(abandoned);
  const hash = createHash('sha256').update(Buffer.from(sample.token, 'base64url')).digest();
  await startDownload(pool, abandoned, reservation, hash, () => false);
  await pool.execute('UPDATE bytesafe_files SET expires_at = UTC_TIMESTAMP() WHERE file_id = ?', [expired]);
  await pool.execute('UPDATE bytesafe_reservations SET expires_at = UTC_TIMESTAMP() WHERE file_id = ?', [abandoned]);
  await pool.execute("UPDATE bytesafe_files SET status = 'delete_pending' WHERE file_id = ?", [pending]);
  assert.equal((await request('/' + expired)).status, 404);
  await sweep(pool);
  await sweep(pool);
  for (const id of [expired, abandoned, pending]) await assertDeleted(id);
});

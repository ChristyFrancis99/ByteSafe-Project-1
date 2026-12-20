const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createShareStore } = require('../services/shareStore');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bytesafe-store-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const directory = path.join(root, 'uploads');
  fs.mkdirSync(directory);
  const registry = path.join(directory, 'shares.json');
  return { root, directory, registry, store: createShareStore(registry) };
}

const legacy = {
  storedName: 'fixture-file',
  originalName: 'sample.txt',
  remainingDownloads: 2,
  createdAt: '2026-01-01T00:00:00.000Z',
  extra: { tags: ['retain'] }
};
const finite = {
  ...legacy,
  storedName: 'second-file',
  lifecycleVersion: 1,
  expiresAt: '2026-01-02T00:00:00.000Z'
};

test('a missing registry reads as empty without creating a file', (t) => {
  const { store, registry } = fixture(t);
  assert.deepEqual(store.readShares(), {});
  assert.equal(fs.existsSync(registry), false);
  store.updateShares((shares) => {
    shares.first = legacy;
    return true;
  });
  assert.deepEqual(createShareStore(registry).readShares(), { first: legacy });
});

test('sequential updates preserve legacy records, unknown fields and expiry across reloads', (t) => {
  const { store, registry } = fixture(t);
  fs.writeFileSync(registry, JSON.stringify({ first: legacy }));
  const other = createShareStore(registry);
  assert.deepEqual(other.readShares(), { first: legacy });
  store.updateShares((shares) => {
    shares.second = finite;
    return true;
  });
  other.updateShares((shares) => {
    shares.second.remainingDownloads -= 1;
    return true;
  });
  assert.deepEqual(createShareStore(registry).readShares(), {
    first: legacy,
    second: { ...finite, remainingDownloads: 1 }
  });
});

test('malformed JSON and invalid registry structures cannot trigger an update', (t) => {
  const { store, registry } = fixture(t);
  for (const data of ['', '{', 'null', '[]', '42', '"text"', '{"a":null}', '{"a":[]}', '{"a":false}']) {
    fs.writeFileSync(registry, data);
    assert.throws(() => store.readShares(), /Invalid share registry/);
    const change = t.mock.fn(() => true);
    assert.throws(() => store.updateShares(change), /Invalid share registry/);
    assert.equal(change.mock.callCount(), 0);
    assert.equal(fs.readFileSync(registry, 'utf8'), data);
  }
});

test('an unreadable registry cannot be replaced by a new registry', (t) => {
  const { store, registry } = fixture(t);
  const data = JSON.stringify({ first: legacy });
  fs.writeFileSync(registry, data);
  const read = t.mock.method(fs, 'readFileSync', () => {
    throw Object.assign(new Error('access denied'), { code: 'EACCES' });
  });
  assert.throws(() => store.updateShares(() => true), /Could not read/);
  read.mock.restore();
  assert.equal(fs.readFileSync(registry, 'utf8'), data);
});

test('cancelled, asynchronous, invalid or throwing changes leave the original bytes intact', (t) => {
  const { store, registry } = fixture(t);
  const data = JSON.stringify({ first: legacy });
  fs.writeFileSync(registry, data);
  store.updateShares((shares) => { delete shares.first; return false; });
  assert.throws(() => store.updateShares(async () => true), /synchronous/);
  assert.throws(() => store.updateShares((shares) => { shares.first = null; return true; }), TypeError);
  assert.throws(() => store.updateShares(() => { throw new Error('cancel'); }), /cancel/);
  assert.equal(fs.readFileSync(registry, 'utf8'), data);
});

test('replacement renames a complete sibling file over the still-intact registry', (t) => {
  const { directory, store, registry } = fixture(t);
  const data = JSON.stringify({ first: legacy });
  fs.writeFileSync(registry, data);
  const rename = fs.renameSync;
  const spy = t.mock.method(fs, 'renameSync', (from, to) => {
    assert.equal(path.dirname(from), directory);
    assert.notEqual(from, registry);
    assert.equal(to, registry);
    assert.equal(fs.readFileSync(registry, 'utf8'), data);
    assert.deepEqual(JSON.parse(fs.readFileSync(from, 'utf8')), { first: legacy, second: finite });
    rename(from, to);
  });
  store.updateShares((shares) => { shares.second = finite; return true; });
  assert.equal(spy.mock.callCount(), 1);
  assert.deepEqual(fs.readdirSync(directory), ['shares.json']);
});

for (const operation of ['writeFileSync', 'renameSync']) {
  test(`a failed ${operation} preserves the previous registry and removes the temporary file`, (t) => {
    const { directory, store, registry } = fixture(t);
    const data = JSON.stringify({ first: legacy });
    fs.writeFileSync(registry, data);
    const write = fs.writeFileSync;
    const failure = t.mock.method(fs, operation, (fd) => {
      if (operation === 'writeFileSync') write(fd, 'partial');
      throw new Error('simulated failure');
    });
    assert.throws(() => store.updateShares((shares) => { shares.second = finite; return true; }), /simulated failure/);
    failure.mock.restore();
    assert.equal(fs.readFileSync(registry, 'utf8'), data);
    assert.deepEqual(fs.readdirSync(directory), ['shares.json']);
  });
}

test('a temporary filename collision never overwrites or removes another writer’s file', (t) => {
  const { store, registry } = fixture(t);
  t.mock.method(crypto, 'randomUUID', () => 'collision');
  const occupied = registry + '.collision.tmp';
  fs.writeFileSync(occupied, 'unrelated');
  assert.throws(() => store.updateShares(() => true), { code: 'EEXIST' });
  assert.equal(fs.readFileSync(occupied, 'utf8'), 'unrelated');
  assert.equal(fs.existsSync(registry), false);
});

// Resolve the controller's relative uploads path inside the fixture, even when
// this test is run directly from a working tree containing real uploads.
function controllerFixture(t) {
  const files = fixture(t);
  for (const file of ['backend/controllers/fileController.js', 'backend/services/shareStore.js', 'backend/services/shareLifecycle.js', 'security/validation/index.js']) {
    const destination = path.join(files.root, file);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(path.join(__dirname, '..', '..', file), destination);
  }
  files.directory = path.join(files.root, 'backend', 'uploads');
  fs.mkdirSync(files.directory, { recursive: true });
  files.registry = path.join(files.directory, 'shares.json');
  files.store = createShareStore(files.registry);
  const controller = require(path.join(files.root, 'backend/controllers/fileController.js'));
  return { ...files, controller };
}

test('uploads append a versioned record and keep older records unchanged', (t) => {
  t.mock.method(Date, 'now', () => Date.parse(finite.createdAt));
  const { controller, store, registry, directory } = controllerFixture(t);
  fs.writeFileSync(registry, JSON.stringify({ first: legacy }));
  const file = { filename: 'new-file', originalname: 'notes.txt', path: path.join(directory, 'new-file'), size: 15 };
  fs.writeFileSync(file.path, 'fixture content');
  let redirect;
  controller.uploadFile({
    file, body: { name: 'Notes', description: 'Sample', limit: '3', expiryDuration: '24h' }, session: { user: { id: 7 } }
  }, { redirect(url) { redirect = url; } });
  assert.match(redirect, /^\/dashboard\?key=[\w-]{32}$/);
  const shares = store.readShares();
  const added = shares[new URL(redirect, 'http://localhost').searchParams.get('key')];
  assert.deepEqual(shares.first, legacy);
  assert.equal(added.remainingDownloads, 3);
  assert.equal(added.storedName, file.filename);
  assert.equal(added.originalName, file.originalname);
  assert.equal(added.ownerId, '7');
  assert.equal(added.createdAt, finite.createdAt);
  assert.equal(added.expiresAt, finite.expiresAt);
  assert.equal(added.expiryDuration, '24h');
  assert.equal(added.lifecycleVersion, 1);
});

test('registered upload controller accepts the exact 1 GiB boundary and removes an over-limit file', (t) => {
  const { controller, store, directory } = controllerFixture(t);
  const response = { redirect(url) { this.url = url; }, status(code) { this.code = code; return this; }, json(value) { this.body = value; } };
  const makeFile = (name, size) => {
    const filePath = path.join(directory, name);
    fs.writeFileSync(filePath, 'small controlled fixture');
    return { filename: name, originalname: 'fixture.txt', path: filePath, size };
  };
  controller.uploadFile({
    path: '/api/dashboard/upload', file: makeFile('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 1024 * 1024 * 1024),
    body: { name: 'At limit', description: '', limit: '10', expiryDuration: '1h' }, session: { user: { id: 7 } }
  }, response);
  assert.equal(response.code, 201);
  const accepted = Object.values(store.readShares()).find((share) => share.displayName === 'At limit');
  assert.ok(accepted);
  const overLimitFile = makeFile('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 1024 * 1024 * 1024 + 1);
  controller.uploadFile({
    path: '/api/dashboard/upload', file: overLimitFile,
    body: { name: 'Over limit', description: '', limit: '10', expiryDuration: '1h' }, session: { user: { id: 7 } }
  }, response);
  assert.equal(response.code, 413);
  assert.equal(fs.existsSync(overLimitFile.path), false);
  assert.equal(Object.values(store.readShares()).some((share) => share.displayName === 'Over limit'), false);
});

test('the last download commits before sending and the deadline still applies after quota exhaustion', (t) => {
  const { controller, store, registry, directory } = controllerFixture(t);
  const share = { ...finite, remainingDownloads: 1 };
  let now = Date.parse(share.expiresAt) - 1;
  t.mock.method(Date, 'now', () => now);
  fs.writeFileSync(registry, JSON.stringify({ fixture: share }));
  const filePath = path.join(directory, share.storedName);
  fs.writeFileSync(filePath, 'fixture content');
  const request = { body: { secure_key: 'fixture' }, xhr: true };
  const response = {
    status(code) { this.code = code; return this; },
    json(value) { this.body = value; },
    set() { return this; },
    locals: { csrfToken: 'test-token' },
    download: t.mock.fn((file, name) => {
      assert.equal(file, filePath);
      assert.equal(name, share.originalName);
      assert.deepEqual(store.readShares().fixture, { ...share, remainingDownloads: 0 });
    })
  };
  controller.getShareData({ query: { key: 'fixture' } }, response);
  assert.equal(response.code, 200);
  assert.equal(response.body.status, 'available');
  controller.downloadFile(request, response);
  controller.downloadFile(request, response);
  assert.equal(response.download.mock.callCount(), 1);
  assert.equal(response.code, 410);
  assert.match(response.body.error, /download limit/);
  now += 1;
  controller.downloadFile(request, response);
  assert.equal(response.code, 410);
  assert.match(response.body.error, /expired/);
  assert.equal(response.download.mock.callCount(), 1);
  assert.deepEqual(store.readShares().fixture, { ...share, remainingDownloads: 0 });
});

test('failed registry reads and commits never start a download or expose registry contents', (t) => {
  const { controller, registry, directory } = controllerFixture(t);
  fs.writeFileSync(path.join(directory, legacy.storedName), 'fixture content');
  const request = { body: { secure_key: 'fixture' }, xhr: true };
  const response = {
    status(code) { this.code = code; return this; },
    json(value) { this.body = value; },
    download: assert.fail
  };
  const log = t.mock.method(console, 'error', () => {});
  const rename = t.mock.method(fs, 'renameSync', () => { throw new Error('private detail'); });
  for (const data of ['{private detail', JSON.stringify({ fixture: legacy })]) {
    fs.writeFileSync(registry, data);
    controller.downloadFile(request, response);
    assert.equal(response.code, 500);
    assert.equal(response.body.error, 'The download could not be started. Please try again.');
    assert.equal(fs.readFileSync(registry, 'utf8'), data);
  }
  assert.equal(rename.mock.callCount(), 1);
  for (const call of log.mock.calls) assert.doesNotMatch(call.arguments.join(' '), /private detail/);
});

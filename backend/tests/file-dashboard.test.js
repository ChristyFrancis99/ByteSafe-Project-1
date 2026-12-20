const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const fileController = require('../controllers/fileController');

const uploads = path.join(__dirname, '..', 'uploads');
const registryPath = path.join(uploads, 'shares.json');

function mockShareFiles(t, shares) {
  const originalReadFileSync = fs.readFileSync;
  const originalExistsSync = fs.existsSync;
  const originalStatSync = fs.statSync;
  const availableFiles = new Set(
    Object.values(shares).map((share) => path.join(uploads, path.basename(share.storedName)))
  );

  fs.readFileSync = function (filePath, ...args) {
    if (path.resolve(filePath) === path.resolve(registryPath)) return JSON.stringify(shares);
    return originalReadFileSync.call(this, filePath, ...args);
  };
  fs.existsSync = function (filePath) {
    if (path.resolve(filePath).startsWith(path.resolve(uploads) + path.sep)) {
      return availableFiles.has(path.resolve(filePath));
    }
    return originalExistsSync.call(this, filePath);
  };
  fs.statSync = function (filePath, ...args) {
    if (availableFiles.has(path.resolve(filePath))) return { size: 1536 };
    return originalStatSync.call(this, filePath, ...args);
  };

  t.after(() => {
    fs.readFileSync = originalReadFileSync;
    fs.existsSync = originalExistsSync;
    fs.statSync = originalStatSync;
  });
}

test('dashboard includes only the signed-in user shares and classifies common documents', (t) => {
  mockShareFiles(t, {
    own: {
      storedName: 'owned-upload',
      originalName: 'project-notes.docx',
      ownerId: '7',
      remainingDownloads: 2,
      createdAt: '2026-01-01T12:00:00.000Z'
    },
    other: {
      storedName: 'other-upload',
      originalName: 'private-photo.jpg',
      ownerId: '8',
      remainingDownloads: 1,
      createdAt: '2026-01-02T12:00:00.000Z'
    },
    legacy: {
      storedName: 'legacy-upload',
      originalName: 'legacy.txt',
      remainingDownloads: 1,
      createdAt: '2026-01-03T12:00:00.000Z'
    }
  });

  let apiPayload;
  fileController.dashboardData(
    { session: { user: { id: 7, name: 'User', username: 'user' } }, query: {} },
    { locals: { csrfToken: 'test-token' }, set() { return this; }, json: (payload) => { apiPayload = payload; } }
  );
  assert.deepEqual(apiPayload.shares.map((share) => share.key), ['own']);
  assert.equal(apiPayload.shares[0].category, 'document');
  assert.equal(apiPayload.shares[0].sizeLabel, '1.5 KB');
  assert.equal(apiPayload.csrfToken, 'test-token');
  assert.doesNotMatch(JSON.stringify(apiPayload), /storedName|filePath|uploads[\\/]/i);
});

test('file previews are restricted to the share owner and supported formats', (t) => {
  mockShareFiles(t, {
    owned: {
      storedName: 'private-image',
      originalName: 'photo.jpg',
      ownerId: '7'
    },
    document: {
      storedName: 'private-document',
      originalName: 'notes.docx',
      ownerId: '7'
    }
  });

  let sentFile;
  let status;
  const response = {
    sendStatus: (code) => { status = code; },
    sendFile: (filePath, options) => { sentFile = { filePath, options }; }
  };

  fileController.previewFile({ params: { key: 'owned' }, session: { user: { id: 7 } } }, response, assert.fail);
  assert.equal(sentFile.options.headers['Content-Type'], 'image/jpeg');
  assert.equal(sentFile.options.headers['Cache-Control'], 'private, no-store');

  sentFile = null;
  fileController.previewFile({ params: { key: 'owned' }, session: { user: { id: 8 } } }, response, assert.fail);
  assert.equal(status, 404);
  assert.equal(sentFile, null);

  fileController.previewFile({ params: { key: 'document' }, session: { user: { id: 7 } } }, response, assert.fail);
  assert.equal(status, 415);
});

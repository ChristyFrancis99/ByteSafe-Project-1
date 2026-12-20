// One isolated HTTP server lifetime per invocation from share-security-verification.test.js.
const assert = require('node:assert/strict');
const { mock } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startShareApp } = require('./shareApp');

async function run() {
  const root = process.cwd();
  assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
  assert.match(path.basename(root), /^bytesafe-verification-[a-zA-Z0-9]+$/);
  const action = process.argv[3];
  mock.timers.enable({ apis: ['Date'], now: Number(process.argv[2]) });
  const server = await startShareApp({ mock }, root);
  try {
    const client = await server.client({ mock }, 7);
    const content = 'synthetic verification data';
    if (action === 'upload') {
      const body = new FormData();
      body.set('name', 'Restart fixture');
      body.set('limit', '3');
      body.set('expiryDuration', '1h');
      body.set('file', new Blob([content]), 'sample.jpg');
      const response = await client.upload(body);
      assert.equal(response.status, 302);
      const key = new URL(response.headers.get('location'), server.base).searchParams.get('key');
      assert.ok(key);
      assert.equal(await (await client.download(key)).text(), content);
      return;
    }
    const records = JSON.parse(fs.readFileSync(path.join(root, 'backend', 'uploads', 'shares.json'), 'utf8'));
    const [key] = Object.keys(records).filter(k => k !== 'legacy');
    assert.ok(key);
    const page = await client.apiShare(key);
    const response = await client.download(key);
    if (action === 'active') {
      assert.equal(page.status, 200);
      assert.equal(response.status, 200);
      assert.equal(await response.text(), content);
    } else {
      assert.equal(action, 'expired');
      assert.equal(page.status, 410);
      assert.equal(response.status, 410);
      assert.deepEqual(await response.json(), { error: 'This link is invalid or has expired.' });
      assert.equal((await client.get('/preview/' + key)).status, 410);
      assert.equal(await (await client.download('legacy')).text(), content);
    }
  } finally {
    await server.close();
    mock.restoreAll();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

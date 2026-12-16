const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { once } = require('node:events');

test('ByteSafe rejects an occupied port and serves the current frontend assets', async (t) => {
  const occupied = net.createServer();
  occupied.listen(0);
  await once(occupied, 'listening');
  t.after(() => occupied.close());
  process.env.PORT = String(occupied.address().port);
  process.env.NODE_ENV = 'test';

  const db = require('../config/database');
  t.mock.method(db, 'getConnection', async () => ({ query: async () => [[]], release() {} }));
  t.mock.method(db, 'query', async () => [[]]);
  t.mock.method(db, 'execute', async () => { throw new Error('Static requests must not touch the database'); });
  const { app, start } = require('../app');
  await assert.rejects(start(), { code: 'EADDRINUSE' });

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const assets = new Set();
  for (const sheet of ['public', 'auth', 'dashboard']) {
    const response = await fetch(`${base}/css/${sheet}.css`);
    assert.equal(response.status, 200, sheet);
    assert.match(response.headers.get('content-type'), /^text\/css/);
    for (const match of (await response.text()).matchAll(/url\(['"]?(\/assets\/images\/[^'")]+)['"]?\)/g)) {
      assets.add(match[1]);
    }
  }
  assert.ok(assets.has('/assets/images/hero-paper-planes.png'));
  assert.ok(assets.has('/assets/images/collaborative-file-sharing-scene.png'));
  assert.ok(assets.has('/assets/images/friendly-file-sharing-collaboration.png'));
  assert.ok(assets.has('/assets/images/friendly-file-sharing-collaboration-1.png'));
  for (const url of [...assets, '/favicon.ico']) {
    const response = await fetch(base + url);
    assert.equal(response.status, 200, url);
    assert.match(response.headers.get('content-type'), /^image\//);
    assert.equal(response.headers.has('set-cookie'), false);
    await response.body.cancel();
  }
});

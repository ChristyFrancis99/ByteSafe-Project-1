const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { once } = require('node:events');

test('Express serves the built React app on every page route and preserves backend static assets', async (t) => {
  const occupied = net.createServer();
  occupied.listen(0);
  await once(occupied, 'listening');
  t.after(() => occupied.close());
  process.env.PORT = String(occupied.address().port);
  process.env.NODE_ENV = 'test';
  const db = require('../../database/connection');
  t.mock.method(db, 'getConnection', async () => ({ query: async () => [[]], release() {} }));
  t.mock.method(db, 'query', async () => [[]]);
  t.mock.method(db, 'execute', async () => { throw new Error('Static requests must not touch the database'); });
  const { app, start } = require('../app');
  await assert.rejects(start(), { code: 'EADDRINUSE' });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  const landing = await fetch(base + '/');
  assert.equal(landing.status, 200);
  const html = await landing.text();
  assert.match(html, /id="root"/);
  const scriptUrl = html.match(/src="([^"]+\.js)"/)?.[1];
  const stylesheetUrl = html.match(/href="([^"]+\.css)"/)?.[1];
  assert.ok(scriptUrl);
  assert.ok(stylesheetUrl);
  for (const route of ['/', '/login', '/signup', '/waiting', '/dashboard', '/dashboard/settings', '/admin', '/admin/users', '/admin/requests', '/admin/activity', '/admin/settings', '/error', '/?key=fixture']) {
    const response = await fetch(base + route, { redirect: 'manual' });
    assert.equal(response.status, 200, route);
    assert.match(await response.text(), /id="root"/, route);
  }
  for (const url of [scriptUrl, stylesheetUrl, '/css/public.css', '/css/auth.css', '/css/dashboard.css', '/css/admin.css', '/assets/images/hero-paper-planes.png', '/favicon.ico']) {
    const response = await fetch(base + url);
    assert.equal(response.status, 200, url);
    await response.body.cancel();
  }
  const missingApi = await fetch(base + '/api/not-a-route', { headers: { accept: 'text/html' } });
  assert.equal(missingApi.status, 404);
  assert.match(missingApi.headers.get('content-type'), /application\/json/);
});

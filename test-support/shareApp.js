const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { registerHooks } = require('node:module');
const { pathToFileURL } = require('node:url');
const { MemoryStore } = require('express-session');

async function startShareApp(t, root) {
  let app, controller;
  // Run the real Express routes and CSRF middleware against a private uploads
  // directory. No runtime registry, database configuration or .env is copied.
  for (const file of ['app.js', 'controllers', 'routes', 'utils']) {
    fs.cpSync(path.join(__dirname, '..', file), path.join(root, file), { recursive: true });
  }
  fs.mkdirSync(path.join(root, 'frontend'), { recursive: true });
  const dist = path.join(__dirname, '..', 'frontend', 'dist');
  if (fs.existsSync(dist)) fs.cpSync(dist, path.join(root, 'frontend', 'dist'), { recursive: true });
  else {
    fs.mkdirSync(path.join(root, 'frontend', 'dist'), { recursive: true });
    fs.writeFileSync(path.join(root, 'frontend', 'dist', 'index.html'), '<!doctype html><div id="root"></div>');
  }
  fs.mkdirSync(path.join(root, 'config'), { recursive: true });
  fs.writeFileSync(path.join(root, 'config', 'database.js'), `module.exports = { execute: async () => [[{ role: 'user', account_status: 'approved', deactivated_until: null }]] };`);
  fs.writeFileSync(path.join(root, 'config', 'sessionStore.js'),
    "module.exports = require('express-session').MemoryStore;");
  const dotenv = t.mock.method(require('dotenv'), 'config', () => ({}));
  // Resolve package imports from the project while keeping relative modules isolated.
  const prefix = pathToFileURL(root + path.sep).href;
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (context.parentURL?.startsWith(prefix) && !specifier.startsWith('.') && !path.isAbsolute(specifier)) {
        return nextResolve(require.resolve(specifier), context);
      }
      return nextResolve(specifier, context);
    }
  });
  try {
    ({ app } = require(path.join(root, 'app.js')));
    controller = require(path.join(root, 'controllers', 'fileController.js'));
  } finally {
    hooks.deregister();
    dotenv.mock.restore();
  }
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  async function close() {
    await new Promise((resolve) => server.close(resolve));
    // A restart must load a new controller, registry store and session store.
    for (const id of Object.keys(require.cache)) {
      if (id.startsWith(root + path.sep)) delete require.cache[id];
    }
  }
  return { app, controller, base, close, client: (t, userId) => createClient(t, base, userId) };
}

async function createClient(t, base, userId) {
  const csrfResponse = await fetch(base + '/api/auth/csrf');
  const cookie = csrfResponse.headers.getSetCookie().find((item) => item.startsWith('scft.sid=')).split(';')[0];
  const token = (await csrfResponse.json()).csrfToken;
  if (userId !== undefined) {
    const get = MemoryStore.prototype.get;
    t.mock.method(MemoryStore.prototype, 'get', function (id, done) {
      get.call(this, id, (err, session) => {
        if (session?.csrfToken === token) session.user = { id: userId, name: 'Fixture user' };
        done(err, session);
      });
    });
  }
  return {
    upload: (body, csrf = token) => fetch(base + '/upload', {
      method: 'POST', redirect: 'manual', headers: { cookie, 'X-CSRF-Token': csrf }, body
    }),
    apiDashboard: (url = '/api/dashboard') => fetch(base + url, { headers: { cookie, accept: 'application/json' } }),
    apiShare: (key) => fetch(base + '/api/share?key=' + encodeURIComponent(key), { headers: { cookie, accept: 'application/json' } }),
    apiUpload: (body, csrf = token) => fetch(base + '/api/dashboard/upload', {
      method: 'POST', redirect: 'manual', headers: { cookie, accept: 'application/json', 'X-CSRF-Token': csrf }, body
    }),
    homeUpload: (body, csrf = token) => fetch(base + '/api/home/upload', {
      method: 'POST', redirect: 'manual', headers: { cookie, accept: 'application/json', 'X-CSRF-Token': csrf }, body
    }),
    apiDownload: (key, csrf = token) => fetch(base + '/api/dashboard/download', {
      method: 'POST', redirect: 'manual',
      headers: { cookie, accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest', 'X-CSRF-Token': csrf },
      body: new URLSearchParams({ secure_key: key })
    }),
    get: (url) => fetch(base + url, { headers: { cookie }, redirect: 'manual' }),
    download: (key, { xhr = true, csrf = token } = {}) => fetch(base + '/download', {
      method: 'POST', redirect: 'manual',
      headers: { cookie, ...(xhr ? { 'X-Requested-With': 'XMLHttpRequest', 'X-CSRF-Token': csrf } : {}) },
      body: new URLSearchParams({ secure_key: key, ...(!xhr && { _csrf: csrf }) })
    })
  };
}

module.exports = { startShareApp };

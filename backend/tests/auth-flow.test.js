const test = require('node:test');
const assert = require('node:assert/strict');

test('React auth APIs preserve registration approval, CSRF, login sessions, logout, headers, and rate limiting', async (t) => {
  process.env.NODE_ENV = 'test';
  process.env.SESSION_SECRET = 'test-only-session-secret-with-more-than-32-characters';
  process.env.DB_USER = 'sft_app';
  process.env.DB_NAME = 'secure_file_transfer';
  const db = require('../../database/connection');
  const accounts = new Map();
  const sessions = new Map();
  db.getConnection = async () => ({ query: async () => [[]], release() {} });
  db.query = async () => [[1]];
  db.end = async () => {};
  db.execute = async (sql, params) => {
    if (sql.includes('SELECT role, account_status, deactivated_until FROM users')) {
      const account = [...accounts.values()].find((item) => String(item.id) === String(params[0]));
      return [account ? [{ role: account.role, account_status: account.account_status, deactivated_until: account.deactivated_until }] : []];
    }
    if (sql.includes('SELECT id FROM users WHERE username = ? LIMIT 1')) return [accounts.has(params[0]) ? [{ id: accounts.get(params[0]).id }] : []];
    if (sql.includes('SELECT id, name, username, email, password, role, account_status, deactivated_until FROM users')) {
      const account = accounts.get(params[0]) || [...accounts.values()].find((item) => item.email === params[1]);
      return [account ? [account] : []];
    }
    if (sql.includes('INSERT INTO users')) {
      const [name, username, email, password, personalKey] = params;
      if (accounts.has(username) || [...accounts.values()].some((account) => account.email === email)) {
        const error = new Error('duplicate'); error.code = 'ER_DUP_ENTRY'; throw error;
      }
      accounts.set(username, { id: accounts.size + 1, name, username, email, password, personal_key: personalKey, role: 'user', account_status: 'pending', deactivated_until: null });
      return [{ insertId: accounts.size }];
    }
    if (sql.includes('INSERT INTO sessions')) { sessions.set(params[0], { expires: params[1], session_data: params[2] }); return [{}]; }
    if (sql.includes('SELECT session_data, expires FROM sessions')) { const row = sessions.get(params[0]); return [row ? [row] : []]; }
    if (sql.includes('DELETE FROM sessions')) { sessions.delete(params[0]); return [{}]; }
    if (sql.includes('UPDATE sessions SET expires')) { const row = sessions.get(params[1]); if (row) row.expires = params[0]; return [{}]; }
    return [[]];
  };
  const { app } = require('../app');
  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const cookieFrom = (response) => response.headers.getSetCookie().find((value) => value.startsWith('scft.sid='))?.split(';')[0];
  const getCsrf = async (cookie) => {
    const response = await fetch(base + '/api/auth/csrf', { headers: cookie ? { cookie } : {} });
    const data = await response.json();
    return { response, data, cookie: cookieFrom(response) || cookie };
  };
  const post = (url, cookie, token, fields) => fetch(base + url, {
    method: 'POST', headers: { cookie, accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded', ...(token ? { 'x-csrf-token': token } : {}) },
    body: new URLSearchParams(fields), redirect: 'manual'
  });
  const landing = await fetch(base + '/');
  assert.equal(landing.status, 200);
  assert.match(await landing.text(), /id="root"/);
  assert.equal((await fetch(base + '/api/share?key=not-a-real-share')).status, 404);
  const protectedPreview = await fetch(base + '/preview/not-a-real-share', { redirect: 'manual' });
  assert.equal(protectedPreview.status, 302);
  assert.match(protectedPreview.headers.get('location'), /login/);
  const signupCsrf = await getCsrf();
  const registration = { name: 'Test Person', username: 'test_person', email: 'TEST@EXAMPLE.COM', password: 'a long test password' };
  const created = await post('/api/auth/signup', signupCsrf.cookie, signupCsrf.data.csrfToken, registration);
  assert.equal(created.status, 201);
  assert.equal((await created.json()).redirect, '/waiting');
  assert.equal(accounts.get('test_person').email, 'test@example.com');
  assert.notEqual(accounts.get('test_person').password, registration.password);
  const unapproved = await post('/api/auth/login', signupCsrf.cookie, signupCsrf.data.csrfToken, { identifier: 'test_person', password: registration.password });
  assert.equal((await unapproved.json()).redirect, '/waiting');
  accounts.get('test_person').account_status = 'approved';
  assert.equal((await post('/api/auth/signup', signupCsrf.cookie, signupCsrf.data.csrfToken, registration)).status, 409);
  assert.equal((await post('/api/auth/signup', signupCsrf.cookie, signupCsrf.data.csrfToken, { ...registration, username: 'x' })).status, 400);
  assert.equal((await post('/api/auth/login', signupCsrf.cookie, '', { identifier: 'test_person', password: registration.password })).status, 403);
  const incorrect = await post('/api/auth/login', signupCsrf.cookie, signupCsrf.data.csrfToken, { identifier: 'test_person', password: 'wrong password' });
  assert.equal(incorrect.status, 401);
  assert.match((await incorrect.json()).error, /Invalid username or password/);
  const authenticated = await post('/api/auth/login', signupCsrf.cookie, signupCsrf.data.csrfToken, { identifier: 'test_person', password: registration.password });
  assert.equal(authenticated.status, 200);
  const loggedInCookie = cookieFrom(authenticated);
  assert.ok(loggedInCookie);
  assert.notEqual(loggedInCookie, signupCsrf.cookie);
  const dashboard = await fetch(base + '/dashboard', { headers: { cookie: loggedInCookie } });
  assert.equal(dashboard.status, 200);
  assert.equal(dashboard.headers.get('cache-control'), 'private, no-store');
  assert.match(dashboard.headers.get('content-security-policy'), /nonce-/);
  assert.equal(dashboard.headers.get('x-frame-options'), 'DENY');
  assert.equal(dashboard.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.equal((await fetch(base + '/api/dashboard', { headers: { cookie: loggedInCookie, accept: 'application/json' } })).status, 200);
  assert.equal((await fetch(base + '/api/settings', { headers: { cookie: loggedInCookie, accept: 'application/json' } })).status, 200);
  const token = (await getCsrf(loggedInCookie)).data.csrfToken;
  const loggedOut = await post('/logout', loggedInCookie, token, { _csrf: token });
  assert.equal(loggedOut.status, 302);
  assert.match(loggedOut.headers.getSetCookie().join(';'), /scft\.sid=;/);
  assert.equal((await fetch(base + '/api/dashboard', { headers: { cookie: loggedInCookie, accept: 'application/json' } })).status, 401);
  assert.equal((await fetch(base + '/api/settings', { headers: { cookie: loggedInCookie, accept: 'application/json' } })).status, 401);
  const emailCsrf = await getCsrf();
  const emailAuth = await post('/api/auth/login', emailCsrf.cookie, emailCsrf.data.csrfToken, { identifier: registration.email.toLowerCase(), password: registration.password });
  assert.equal(emailAuth.status, 200);
  const emailCookie = cookieFrom(emailAuth);
  assert.equal((await fetch(base + '/api/dashboard', { headers: { cookie: emailCookie, accept: 'application/json' } })).status, 200);
  const emailToken = (await getCsrf(emailCookie)).data.csrfToken;
  assert.equal((await post('/logout', emailCookie, emailToken, { _csrf: emailToken })).status, 302);
  const fresh = await getCsrf();
  for (let attempt = 0; attempt < 6; attempt += 1) {
    assert.equal((await post('/api/auth/login', fresh.cookie, fresh.data.csrfToken, { identifier: 'test_person', password: 'wrong password' })).status, 401);
  }
  assert.equal((await post('/api/auth/login', fresh.cookie, fresh.data.csrfToken, { identifier: 'test_person', password: 'wrong password' })).status, 429);
  const expiredSession = [...sessions.values()].find((row) => JSON.parse(row.session_data).csrfToken === fresh.data.csrfToken);
  assert.ok(expiredSession);
  expiredSession.expires = 0;
  assert.equal((await fetch(base + '/', { headers: { cookie: fresh.cookie } })).status, 200);
  db.query = async () => { const error = new Error('connection unavailable'); error.code = 'ECONNREFUSED'; throw error; };
  await assert.rejects(require('../app').start(), /connection unavailable/);
});

const test = require('node:test');
const assert = require('node:assert/strict');

test('registration, CSRF, login, session renewal, logout, headers, and rate limiting', async (t) => {
  process.env.NODE_ENV = 'test';
  process.env.SESSION_SECRET = 'test-only-session-secret-with-more-than-32-characters';
  process.env.DB_USER = 'sft_app';
  process.env.DB_NAME = 'secure_file_transfer';

  const db = require('../config/database');
  const accounts = new Map();
  const sessions = new Map();
  db.getConnection = async () => ({ query: async () => [[]], release() {} });
  db.query = async () => [[1]];
  db.end = async () => {};
  db.execute = async (sql, params) => {
    if (sql.includes('SELECT id, name, username, email, password FROM users')) {
      const account = accounts.get(params[0]) || [...accounts.values()].find((item) => item.email === params[1]);
      return [account ? [account] : []];
    }
    if (sql.includes('INSERT INTO users')) {
      const [name, username, email, password, personalKey] = params;
      if (accounts.has(username) || [...accounts.values()].some((account) => account.email === email)) {
        const error = new Error('duplicate');
        error.code = 'ER_DUP_ENTRY';
        throw error;
      }
      accounts.set(username, { id: accounts.size + 1, name, username, email, password, personal_key: personalKey });
      return [{ insertId: accounts.size }];
    }
    if (sql.includes('INSERT INTO sessions')) {
      sessions.set(params[0], { expires: params[1], session_data: params[2] });
      return [{}];
    }
    if (sql.includes('SELECT session_data, expires FROM sessions')) {
      const row = sessions.get(params[0]);
      return [row ? [row] : []];
    }
    if (sql.includes('DELETE FROM sessions')) {
      sessions.delete(params[0]);
      return [{}];
    }
    if (sql.includes('UPDATE sessions SET expires')) {
      const row = sessions.get(params[1]);
      if (row) row.expires = params[0];
      return [{}];
    }
    return [[]];
  };

  const { app } = require('../app');
  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const base = `http://127.0.0.1:${server.address().port}`;
  const cookieFrom = (response) => response.headers.getSetCookie().find((value) => value.startsWith('scft.sid='))?.split(';')[0];
  const tokenFrom = (html) => html.match(/name="_csrf" value="([^"]+)"/)?.[1];
  const getForm = async (url) => {
    const response = await fetch(`${base}${url}`);
    return { response, cookie: cookieFrom(response), token: tokenFrom(await response.text()) };
  };
  const post = (url, cookie, fields) => fetch(`${base}${url}`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields),
    redirect: 'manual'
  });

  const landing = await fetch(`${base}/`);
  assert.equal(landing.status, 200);
  assert.match(await landing.text(), /Share Files\./);
  const invalidShare = await fetch(`${base}/?key=not-a-real-share`);
  assert.equal(invalidShare.status, 404);

  const protectedPreview = await fetch(`${base}/preview/not-a-real-share`, { redirect: 'manual' });
  assert.equal(protectedPreview.status, 302);
  assert.match(protectedPreview.headers.get('location'), /login/);

  const signup = await getForm('/signup');
  assert.equal(signup.response.status, 200);
  assert.match(signup.response.headers.get('content-security-policy'), /nonce-/);
  assert.equal(signup.response.headers.get('x-content-type-options'), 'nosniff');
  const registration = { name: 'Test Person', username: 'test_person', email: 'TEST@EXAMPLE.COM', password: 'a long test password', _csrf: signup.token };
  const created = await post('/signup', signup.cookie, registration);
  assert.equal(created.status, 302);
  assert.equal(created.headers.get('location'), '/dashboard');
  assert.equal(accounts.get('test_person').email, 'test@example.com');
  assert.notEqual(accounts.get('test_person').password, registration.password);
  const registeredCookie = cookieFrom(created);
  const registeredDashboard = await fetch(`${base}/dashboard`, { headers: { cookie: registeredCookie } });
  assert.equal(registeredDashboard.status, 200);
  const registeredToken = tokenFrom(await registeredDashboard.text());
  for (const route of ['/dashboard/my-files', '/dashboard/shared-files', '/dashboard/received-files', '/dashboard/downloads', '/dashboard/settings']) {
    const page = await fetch(`${base}${route}`, { headers: { cookie: registeredCookie } });
    assert.equal(page.status, 200, `${route} is available to an authenticated user`);
  }

  const duplicate = await post('/signup', registeredCookie, { ...registration, _csrf: registeredToken });
  assert.equal(duplicate.status, 409);
  const invalid = await post('/signup', registeredCookie, { ...registration, username: 'x', _csrf: registeredToken });
  assert.equal(invalid.status, 400);
  assert.equal((await post('/logout', registeredCookie, { _csrf: registeredToken })).status, 302);

  const login = await getForm('/login');
  const blockedCsrf = await post('/login', login.cookie, { identifier: 'test_person', password: registration.password });
  assert.equal(blockedCsrf.status, 403);
  const incorrect = await post('/login', login.cookie, { identifier: 'test_person', password: 'wrong password', _csrf: login.token });
  assert.equal(incorrect.status, 401);
  assert.match(await incorrect.text(), /Invalid username or password/);

  const beforeId = login.cookie;
  const authenticated = await post('/login', login.cookie, { identifier: 'test_person', password: registration.password, _csrf: login.token });
  assert.equal(authenticated.status, 302);
  const loggedInCookie = cookieFrom(authenticated);
  assert.ok(loggedInCookie);
  assert.notEqual(loggedInCookie, beforeId);

  const dashboard = await fetch(`${base}/dashboard`, { headers: { cookie: loggedInCookie } });
  assert.equal(dashboard.status, 200);
  assert.equal(dashboard.headers.get('cache-control'), 'private, no-store');
  const dashboardHtml = await dashboard.text();
  assert.match(dashboardHtml, /test_person|Test Person/);
  const cspNonce = dashboard.headers.get('content-security-policy').match(/nonce-([^;' ]+)/)?.[1];
  const scriptNonce = dashboardHtml.match(/<script nonce="([^"]+)">/)?.[1];
  assert.ok(cspNonce);
  assert.equal(scriptNonce, cspNonce);
  assert.equal(dashboard.headers.get('x-frame-options'), 'DENY');
  assert.equal(dashboard.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  const dashboardToken = tokenFrom(dashboardHtml);
  const loggedOut = await post('/logout', loggedInCookie, { _csrf: dashboardToken });
  assert.equal(loggedOut.status, 302);
  assert.match(loggedOut.headers.getSetCookie().join(';'), /scft\.sid=;/);
  const afterLogout = await fetch(`${base}/dashboard`, { headers: { cookie: loggedInCookie }, redirect: 'manual' });
  assert.equal(afterLogout.status, 302);

  for (const route of ['/dashboard', '/dashboard/my-files', '/dashboard/shared-files', '/dashboard/received-files', '/dashboard/downloads', '/dashboard/settings']) {
    const page = await fetch(`${base}${route}`, { headers: { cookie: loggedInCookie }, redirect: 'manual' });
    assert.equal(page.status, 302, `${route} remains protected after logout`);
  }

  const emailLogin = await getForm('/login');
  const emailAuth = await post('/login', emailLogin.cookie, { identifier: registration.email.toLowerCase(), password: registration.password, _csrf: emailLogin.token });
  assert.equal(emailAuth.status, 302);
  const emailCookie = cookieFrom(emailAuth);
  const emailDashboard = await fetch(`${base}/dashboard`, { headers: { cookie: emailCookie } });
  assert.match(await emailDashboard.text(), /Test Person/);
  const emailLogoutToken = tokenFrom(await (await fetch(`${base}/dashboard`, { headers: { cookie: emailCookie } })).text());
  assert.equal((await post('/logout', emailCookie, { _csrf: emailLogoutToken })).status, 302);

  const freshLogin = await getForm('/login');
  for (let attempt = 0; attempt < 7; attempt += 1) {
    const last = await post('/login', freshLogin.cookie, { identifier: 'test_person', password: 'wrong password', _csrf: freshLogin.token });
    assert.equal(last.status, 401);
  }
  const limited = await post('/login', freshLogin.cookie, { identifier: 'test_person', password: 'wrong password', _csrf: freshLogin.token });
  assert.equal(limited.status, 429);

  const expiredForm = await getForm('/login');
  const storedSession = [...sessions.values()].find((row) => JSON.parse(row.session_data).csrfToken === expiredForm.token);
  assert.ok(storedSession);
  storedSession.expires = 0;
  const afterExpiry = await fetch(`${base}/`, { headers: { cookie: expiredForm.cookie } });
  assert.equal(afterExpiry.status, 200);
  assert.doesNotMatch(await afterExpiry.text(), /Test Person/);

  db.query = async () => { const error = new Error('connection unavailable'); error.code = 'ECONNREFUSED'; throw error; };
  await assert.rejects(require('../app').start(), /connection unavailable/);
});

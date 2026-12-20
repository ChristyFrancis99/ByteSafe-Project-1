const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');

test('React auth API bootstraps CSRF and preserves session based login and signup', async (t) => {
  process.env.NODE_ENV = 'test';
  process.env.SESSION_SECRET = 'test-only-session-secret-for-react-auth-api';
  process.env.DB_USER = 'sft_app';
  process.env.DB_NAME = 'secure_file_transfer';

  const db = require('../../database/connection');
  const accounts = new Map();
  const sessions = new Map();
  const password = 'a valid test password';
  accounts.set('approved_user', {
    id: 1, name: 'Approved User', username: 'approved_user', email: 'approved@example.com',
    password: await bcrypt.hash(password, 4), role: 'user', account_status: 'approved', deactivated_until: null
  });
  accounts.set('admin_user', {
    id: 2, name: 'Admin User', username: 'admin_user', email: 'admin@example.com',
    password: await bcrypt.hash(password, 4), role: 'admin', account_status: 'approved', deactivated_until: null
  });
  db.getConnection = async () => ({ query: async () => [[]], release() {} });
  db.query = async () => [[1]];
  db.end = async () => {};
  db.execute = async (sql, params) => {
    if (sql.includes('COUNT(*) total')) return [[{ total: 2, pending: 0, active: 1, deactivated: 0 }]];
    if (sql.includes('SELECT id,name,username,email,role,account_status,deactivated_until,created_at FROM users')) {
      return [[...accounts.values()].map((entry) => ({ ...entry, created_at: '2026-01-01T00:00:00.000Z' }))];
    }
    if (sql.includes('SELECT setting_key,setting_value FROM admin_settings')) return [[{ setting_key: 'guest_uploads_enabled', setting_value: '0' }]];
    if (sql.includes('SELECT id,name,account_status,created_at FROM users')) {
      return [[...accounts.values()].map((entry) => ({ id: entry.id, name: entry.name, account_status: entry.account_status, email: entry.email, created_at: '2026-01-01T00:00:00.000Z' }))];
    }
    if (sql.includes('SELECT role, account_status, deactivated_until FROM users')) {
      const account = [...accounts.values()].find((entry) => String(entry.id) === String(params[0]));
      return [account ? [{ role: account.role, account_status: account.account_status, deactivated_until: account.deactivated_until }] : []];
    }
    if (sql.includes('SELECT id, name, username, email, password, role, account_status')) {
      const value = params[0];
      const account = accounts.get(value) || [...accounts.values()].find((entry) => entry.email === params[1]);
      return [account ? [account] : []];
    }
    if (sql.includes('SELECT password FROM users WHERE id = ? LIMIT 1')) {
      const account = [...accounts.values()].find((entry) => String(entry.id) === String(params[0]));
      return [account ? [{ password: account.password }] : []];
    }
    if (sql.includes('UPDATE users SET name = ?, username = ?, email = ?, password = ? WHERE id = ?')) {
      const account = [...accounts.values()].find((entry) => String(entry.id) === String(params[4]));
      if (account) Object.assign(account, { name: params[0], username: params[1], email: params[2], password: params[3] });
      return [{}];
    }
    if (sql.includes('UPDATE users SET name = ?, username = ?, email = ? WHERE id = ?')) {
      const account = [...accounts.values()].find((entry) => String(entry.id) === String(params[3]));
      if (account) Object.assign(account, { name: params[0], username: params[1], email: params[2] });
      return [{}];
    }
    if (sql.includes('SELECT id FROM users WHERE username = ? LIMIT 1')) {
      return [accounts.has(params[0]) ? [{ id: accounts.get(params[0]).id }] : []];
    }
    if (sql.includes('INSERT INTO users')) {
      const [name, username, email, hashedPassword] = params;
      if (accounts.has(username) || [...accounts.values()].some((entry) => entry.email === email)) {
        const error = new Error('Duplicate account');
        error.code = 'ER_DUP_ENTRY';
        throw error;
      }
      const id = accounts.size + 1;
      accounts.set(username, { id, name, username, email, password: hashedPassword, role: 'user', account_status: 'pending' });
      return [{ insertId: id }];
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
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const cookieFrom = (response) => response.headers.getSetCookie().find((item) => item.startsWith('scft.sid='))?.split(';')[0];
  const getCsrf = async (cookie) => {
    const response = await fetch(`${base}/api/auth/csrf`, { headers: cookie ? { cookie } : {} });
    return { response, data: await response.json(), cookie: cookieFrom(response) || cookie };
  };
  const post = (url, cookie, token, fields) => fetch(`${base}${url}`, {
    method: 'POST',
    headers: {
      cookie,
      accept: 'application/json',
      'content-type': 'application/x-www-form-urlencoded',
      ...(token ? { 'x-csrf-token': token } : {})
    },
    body: new URLSearchParams(fields),
    redirect: 'manual'
  });

  const csrf = await getCsrf();
  assert.equal(csrf.response.status, 200);
  assert.equal(csrf.response.headers.get('cache-control'), 'private, no-store');
  assert.ok(csrf.data.csrfToken);
  assert.match(csrf.response.headers.getSetCookie().join(';'), /HttpOnly/i);
  assert.match(csrf.response.headers.getSetCookie().join(';'), /SameSite=Lax/i);

  const blocked = await post('/api/auth/login', csrf.cookie, '', { identifier: 'approved_user', password });
  assert.equal(blocked.status, 403);
  assert.match((await blocked.json()).error, /form expired or was invalid/i);

  const incorrect = await post('/api/auth/login', csrf.cookie, csrf.data.csrfToken, { identifier: 'approved_user', password: 'incorrect password' });
  assert.equal(incorrect.status, 401);
  assert.equal((await incorrect.json()).error, 'Invalid username or password.');

  const authenticated = await post('/api/auth/login', csrf.cookie, csrf.data.csrfToken, { identifier: 'approved_user', password });
  assert.equal(authenticated.status, 200);
  const authData = await authenticated.json();
  assert.equal(authData.redirect, '/dashboard');
  assert.deepEqual(authData.user, { name: 'Approved User', username: 'approved_user', email: 'approved@example.com' });
  const newCookie = cookieFrom(authenticated);
  assert.ok(newCookie);
  assert.notEqual(newCookie, csrf.cookie, 'login regenerates the session cookie');
  const authenticatedCsrf = await getCsrf(newCookie);
  assert.equal(authenticatedCsrf.data.user.username, 'approved_user');

  const visitorDashboard = await fetch(`${base}/api/dashboard`, { headers: { accept: 'application/json' } });
  assert.equal(visitorDashboard.status, 401);
  assert.match((await visitorDashboard.json()).error, /session has expired/i);
  const dashboard = await fetch(`${base}/api/dashboard`, { headers: { cookie: newCookie, accept: 'application/json' } });
  assert.equal(dashboard.status, 200);
  assert.equal(dashboard.headers.get('cache-control'), 'private, no-store');
  const dashboardData = await dashboard.json();
  assert.equal(dashboardData.user.username, 'approved_user');
  assert.ok(dashboardData.csrfToken);
  assert.ok(Array.isArray(dashboardData.shares));
  assert.doesNotMatch(JSON.stringify(dashboardData), /storedName|uploads[\\/]/i);
  const settingsResponse = await fetch(`${base}/api/settings`, { headers: { cookie: newCookie, accept: 'application/json' } });
  assert.equal(settingsResponse.status, 200);
  const settingsData = await settingsResponse.json();
  assert.equal(settingsData.user.username, 'approved_user');
  assert.equal(settingsData.teamMembers[0].isOwner, true);
  const noCsrfSettings = await fetch(`${base}/api/settings`, {
    method: 'POST', headers: { cookie: newCookie, accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ name: 'Altered Name', username: 'approved_user', email: 'approved@example.com' }), redirect: 'manual'
  });
  assert.equal(noCsrfSettings.status, 403);
  const settingsCsrf = authenticatedCsrf.data.csrfToken;
  const savedSettings = await post('/api/settings', newCookie, settingsCsrf, { name: 'Updated User', username: 'approved_user', email: 'approved@example.com', _csrf: settingsCsrf });
  assert.equal(savedSettings.status, 200);
  assert.equal((await savedSettings.json()).user.name, 'Updated User');
  const newPassword = 'replacement account password';
  const badCurrentPassword = await post('/api/settings', newCookie, settingsCsrf, {
    name: 'Updated User', username: 'approved_user', email: 'approved@example.com',
    current_password: 'incorrect old password', new_password: newPassword,
    confirm_password: newPassword, _csrf: settingsCsrf
  });
  assert.equal(badCurrentPassword.status, 401);
  assert.ok(await bcrypt.compare(password, accounts.get('approved_user').password));
  const passwordChanged = await post('/api/settings', newCookie, settingsCsrf, {
    name: 'Updated User', username: 'approved_user', email: 'approved@example.com',
    current_password: password, new_password: newPassword,
    confirm_password: newPassword, _csrf: settingsCsrf
  });
  assert.equal(passwordChanged.status, 200);
  assert.match((await passwordChanged.json()).message, /password updated/i);
  assert.ok(await bcrypt.compare(newPassword, accounts.get('approved_user').password));
  assert.notEqual(accounts.get('approved_user').password, newPassword);
  const passwordLoginCsrf = await getCsrf();
  assert.equal((await post('/api/auth/login', passwordLoginCsrf.cookie, passwordLoginCsrf.data.csrfToken, { identifier: 'approved_user', password })).status, 401);
  assert.equal((await post('/api/auth/login', passwordLoginCsrf.cookie, passwordLoginCsrf.data.csrfToken, { identifier: 'approved_user', password: newPassword })).status, 200);
  const noCsrfUpload = await fetch(`${base}/api/dashboard/upload`, {
    method: 'POST', headers: { cookie: newCookie, accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ name: 'test', description: '', limit: '1', expiryDuration: '24h' }), redirect: 'manual'
  });
  assert.equal(noCsrfUpload.status, 403);
  assert.equal((await fetch(`${base}/api/admin/dashboard`, { headers: { cookie: newCookie, accept: 'application/json' } })).status, 403);
  const adminCsrf = await getCsrf();
  const adminLogin = await post('/api/auth/login', adminCsrf.cookie, adminCsrf.data.csrfToken, { identifier: 'admin_user', password });
  assert.equal(adminLogin.status, 200);
  const adminCookie = cookieFrom(adminLogin);
  const adminDashboard = await fetch(`${base}/api/admin/dashboard?section=users`, { headers: { cookie: adminCookie, accept: 'application/json' } });
  assert.equal(adminDashboard.status, 200);
  const adminData = await adminDashboard.json();
  assert.equal(adminData.section, 'users');
  assert.equal(adminData.users.length, 2);
  assert.doesNotMatch(JSON.stringify(adminData.fileItems), /storedName|uploads[\\/]/i);

  const signupCsrf = await getCsrf();
  const registration = {
    name: 'New User', username: 'new_user', email: 'NEW@example.com', password: 'new account password'
  };
  const created = await post('/api/auth/signup', signupCsrf.cookie, signupCsrf.data.csrfToken, registration);
  assert.equal(created.status, 201);
  assert.equal((await created.json()).redirect, '/waiting');
  assert.equal(accounts.get('new_user').email, 'new@example.com');
  assert.notEqual(accounts.get('new_user').password, registration.password);

  const rejected = await post('/api/auth/signup', signupCsrf.cookie, signupCsrf.data.csrfToken, { ...registration, username: 'bad name' });
  assert.equal(rejected.status, 400);
  assert.match((await rejected.json()).error, /Username must be 3 to 30 characters/);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');

test('authentication routes are mounted by the application', () => {
  const app = fs.readFileSync(path.join(root, 'backend', 'app.js'), 'utf8');
  assert.ok(app.includes("app.use('/', authRoutes({ authRateLimit, signupRateLimit }))"));
  assert.ok(app.includes('csrfSynchronisedProtection'));
  assert.ok(app.includes("httpOnly: true"));
  assert.ok(app.includes("sameSite: 'lax'"));
  assert.ok(app.includes('res.locals.shares = [];'));
});

test('login and logout use the expected routes', () => {
  const routes = fs.readFileSync(path.join(root, 'security', 'authentication', 'authRoutes.js'), 'utf8');
  assert.ok(routes.includes("router.post('/login'"));
  assert.ok(routes.includes("router.post('/logout'"));
  assert.ok(routes.includes("router.post('/signup'"));
});

test('file uploads require a signed-in session', () => {
  const routes = fs.readFileSync(path.join(root, 'backend', 'routes', 'fileRoutes.js'), 'utf8');
  assert.ok(routes.includes("router.post('/upload', requireLogin"));
});

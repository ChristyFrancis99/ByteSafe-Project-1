const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createRequire } = require('node:module');
const { validateProfileUpdate, validatePasswordChange, validateTeamInvite } = require('../../security/validation');

test('settings validators enforce profile, team invite, and existing password rules', () => {
  assert.deepEqual(validateProfileUpdate({ name: '  Alice  ', username: 'alice_1', email: ' ALICE@Example.COM ' }).value,
    { name: 'Alice', username: 'alice_1', email: 'alice@example.com' });
  assert.ok(validateProfileUpdate({ name: '', username: 'alice_1', email: 'a@b.com' }).error);
  assert.deepEqual(validatePasswordChange({ current_password: 'old-password-123', new_password: '12345678', confirm_password: '12345678' }).value,
    { currentPassword: 'old-password-123', newPassword: '12345678' });
  assert.ok(validatePasswordChange({ current_password: 'old-password-123', new_password: '123456789', confirm_password: 'different' }).error);
  assert.deepEqual(validateTeamInvite({ invite_email: ' TEAM@Example.COM ', invite_role: 'Admin' }).value,
    { email: 'team@example.com', role: 'Admin' });
  assert.ok(validateTeamInvite({ invite_email: 'not-an-email', invite_role: 'Editor' }).error);
});

test('React application registers protected dashboard, settings, pending and admin pages', async () => {
  const frontend = path.join(__dirname, '..', '..', 'frontend');
  const fromFrontend = createRequire(path.join(frontend, 'package.json'));
  const vite = await import(pathToFileURL(fromFrontend.resolve('vite')));
  const React = fromFrontend('react');
  const { renderToString } = fromFrontend('react-dom/server');
  const { MemoryRouter } = fromFrontend('react-router-dom');
  const server = await vite.createServer({ root: frontend, configFile: path.join(frontend, 'vite.config.js'), server: { middlewareMode: true } });
  try {
    const { default: App } = await server.ssrLoadModule('/src/App.jsx');
    const render = (url) => renderToString(React.createElement(MemoryRouter, { initialEntries: [url] }, React.createElement(App)));
    assert.match(render('/dashboard'), /Loading your dashboard/);
    assert.match(render('/dashboard/settings'), /Loading settings/);
    assert.match(render('/waiting'), /Waiting for confirmation/);
    assert.match(render('/admin/users'), /Loading admin workspace/);
    assert.match(render('/?key=share-key'), /Loading share details/);
    assert.match(render('/unrecognized-route'), /Page not found/);
  } finally { await server.close(); }
});

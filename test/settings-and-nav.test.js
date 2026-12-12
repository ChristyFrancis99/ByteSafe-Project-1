const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ejs = require('ejs');
const {
  validateProfileUpdate,
  validatePasswordChange,
  validateTeamInvite
} = require('../utils/validation');

const viewsDir = path.join(__dirname, '..', 'views');

test('settings validators enforce profile, team invite, and >8 character password rules', () => {
  assert.deepEqual(
    validateProfileUpdate({ name: '  Alice  ', username: 'alice_1', email: ' ALICE@Example.COM ' }).value,
    { name: 'Alice', username: 'alice_1', email: 'alice@example.com' }
  );
  assert.ok(validateProfileUpdate({ name: '', username: 'alice_1', email: 'a@b.com' }).error);

  assert.ok(validatePasswordChange({
    current_password: 'old-password-123',
    new_password: '12345678',
    confirm_password: '12345678'
  }).error);

  assert.ok(validatePasswordChange({
    current_password: 'old-password-123',
    new_password: '123456789',
    confirm_password: 'different'
  }).error);

  assert.deepEqual(
    validatePasswordChange({
      current_password: 'old-password-123',
      new_password: '123456789',
      confirm_password: '123456789'
    }).value,
    { currentPassword: 'old-password-123', newPassword: '123456789' }
  );

  assert.deepEqual(
    validateTeamInvite({ invite_email: ' TEAM@Example.COM ', invite_role: 'Admin' }).value,
    { email: 'team@example.com', role: 'Admin' }
  );
  assert.ok(validateTeamInvite({ invite_email: 'not-an-email', invite_role: 'Editor' }).error);
});

test('dashboard renders top navbar with My Files, Shared Files, Received Files, Downloads and user dropdown', async () => {
  const html = await ejs.renderFile(path.join(viewsDir, 'index.ejs'), {
    activePage: 'dashboard',
    shareKey: null,
    message: null,
    shares: [],
    counts: { image: 0, video: 0, audio: 0, document: 0, other: 0 },
    currentUser: { id: 1, name: 'Mr Unknown', username: 'mrunknown', email: 'mr@example.com' },
    csrfToken: 'test-csrf',
    cspNonce: 'test-nonce'
  });

  assert.doesNotMatch(html, /class="sidebar"/);
  assert.match(html, /class="site-header dashboard-header"/);
  assert.match(html, /href="\/dashboard\/my-files">My Files<\/a>/);
  assert.match(html, /href="\/dashboard\/shared-files">Shared Files<\/a>/);
  assert.match(html, /href="\/dashboard\/received-files">Received Files<\/a>/);
  assert.match(html, /href="\/dashboard\/downloads">Downloads<\/a>/);
  assert.match(html, /id="user-menu-dropdown"[\s\S]*href="\/dashboard\/settings"[^>]*>Settings<\/a>[\s\S]*Logout<\/button>/);
});

test('settings renders Profile, Team, and Change password in one continuous section', async () => {
  const html = await ejs.renderFile(path.join(viewsDir, 'settings.ejs'), {
    activePage: 'settings',
    currentUser: { id: 1, name: 'Mr Unknown', username: 'mrunknown', email: 'mr@example.com' },
    formValues: { name: 'Mr Unknown', username: 'mrunknown', email: 'mr@example.com' },
    teamMembers: [{ id: 'owner', name: 'Mr Unknown', email: 'mr@example.com', role: 'Owner', isOwner: true }],
    message: null,
    error: null,
    csrfToken: 'test-csrf',
    cspNonce: 'test-nonce'
  });

  const formMatches = html.match(/class="settings-single-section"/g) || [];
  assert.equal(formMatches.length, 1);

  const profilePos = html.indexOf('<h2>Profile</h2>');
  const teamPos = html.indexOf('<h2>Team</h2>');
  const passwordPos = html.indexOf('<h2>Change password</h2>');
  assert.ok(profilePos > 0 && teamPos > profilePos && passwordPos > teamPos);
  assert.match(html, /Your new password must be more than 8 characters\./);
});

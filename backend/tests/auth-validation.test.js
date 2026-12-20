const test = require('node:test');
const assert = require('node:assert/strict');
const { validateSignup, validateLogin } = require('../../security/validation');
const bcrypt = require('bcrypt');

test('signup validates fields and normalizes email', () => {
  const result = validateSignup({
    name: '  Christy  ', username: 'christy_1', email: '  PERSON@Example.COM ',
    password: 'correct horse battery staple', _csrf: 'token'
  });
  assert.deepEqual(result.value, {
    name: 'Christy', username: 'christy_1', email: 'person@example.com',
    password: 'correct horse battery staple'
  });
});

test('signup rejects short passwords, malformed usernames, and unexpected fields', () => {
  assert.ok(validateSignup({ name: 'A', username: 'ok_name', email: 'a@example.com', password: 'short' }).error);
  assert.ok(validateSignup({ name: 'A', username: 'ok_name', email: 'a@example.com', password: '12345678' }).value);
  assert.ok(validateSignup({ name: 'A', username: 'bad username', email: 'a@example.com', password: 'long enough password' }).error);
  assert.ok(validateSignup({ name: 'A', username: 'valid_name', email: 'a@example.com', password: 'long enough password', admin: 'true' }).error);
});

test('login accepts only expected fields and bounds bcrypt input', () => {
  assert.deepEqual(validateLogin({ identifier: ' user ', password: 'correct horse battery staple', _csrf: 'token' }).value,
    { identifier: 'user', password: 'correct horse battery staple' });
  assert.ok(validateLogin({ identifier: 'user', password: 'x'.repeat(73) }).error);
});

test('bcrypt hash verifies the password and does not contain the plaintext', async () => {
  const password = 'correct horse battery staple';
  const hash = await bcrypt.hash(password, 4);
  assert.notEqual(hash, password);
  assert.equal(await bcrypt.compare(password, hash), true);
  assert.equal(await bcrypt.compare('wrong password', hash), false);
});

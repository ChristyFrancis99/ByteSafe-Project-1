const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..', '..');
const script = `
  const pool = require('./database/connection');
  const options = pool.pool.config.connectionConfig;
  console.log(JSON.stringify({
    tls: Boolean(options.ssl),
    rejectUnauthorized: options.ssl?.rejectUnauthorized ?? null,
    verifyIdentity: options.ssl?.verifyIdentity ?? null,
    caLoaded: Boolean(options.ssl?.ca),
    allowPublicKeyRetrieval: options.allowPublicKeyRetrieval
  }));
  pool.end();
`;

function inspectDatabaseConfig(overrides = {}) {
  const env = { ...process.env };
  for (const name of ['DB_SSL', 'DB_SSL_CA', 'DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME']) delete env[name];
  Object.assign(env, {
    NODE_ENV: 'production', DB_HOST: 'db.example.test', DB_USER: 'sft_app',
    DB_PASSWORD: 'not-a-real-password', DB_NAME: 'secure_file_transfer', ...overrides
  });
  return spawnSync(process.execPath, ['-e', script], { cwd: root, env, encoding: 'utf8' });
}

test('production MySQL configuration refuses a plaintext connection', () => {
  const result = inspectDatabaseConfig();
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Production database connections require DB_SSL=true or DB_SSL_CA/);
});

test('production MySQL TLS verifies the certificate chain and server identity', () => {
  const result = inspectDatabaseConfig({ DB_SSL: 'true' });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    tls: true, rejectUnauthorized: true, verifyIdentity: true,
    caLoaded: false, allowPublicKeyRetrieval: false
  });
});

test('a configured CA bundle enables verified MySQL TLS', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bytesafe-db-ca-'));
  const caPath = path.join(directory, 'ca.pem');
  fs.writeFileSync(caPath, 'test CA bundle');
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));

  const result = inspectDatabaseConfig({ DB_SSL_CA: caPath });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    tls: true, rejectUnauthorized: true, verifyIdentity: true,
    caLoaded: true, allowPublicKeyRetrieval: false
  });
});

test('invalid DB_SSL values are rejected instead of silently disabling TLS', () => {
  const result = inspectDatabaseConfig({ DB_SSL: 'preferred' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /DB_SSL must be set to true or false/);
});

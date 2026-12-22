const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const createApp = require('./app');
const { createPool, initializeDatabase } = require('./config/database');
const { sweep } = require('./services/cleanup');

async function runCleanup(pool) {
  try {
    await sweep(pool);
  } catch {
    console.error('File cleanup failed. Retrying in one minute.');
  }
  setTimeout(runCleanup, 60_000, pool).unref();
}

async function start() {
  const url = process.env.MYSQL_PUBLIC_URL || process.env.MYSQL_URL;
  if (!url) {
    console.error('Set MYSQL_PUBLIC_URL or MYSQL_URL in backend/.env.');
    process.exitCode = 1;
    return;
  }
  const proxy = process.env.TRUST_PROXY;
  const pool = createPool(url, process.env.MYSQL_CA_FILE);
  const app = createApp(pool, proxy);
  const port = Number(process.env.PORT || 4000);
  const server = proxy ? http.createServer(app) : https.createServer({
    key: fs.readFileSync(process.env.TLS_KEY_FILE || 'localhost-key.pem'),
    cert: fs.readFileSync(process.env.TLS_CERT_FILE || 'localhost-cert.pem')
  }, app);

  await initializeDatabase(pool);
  await runCleanup(pool);
  server.listen(port, proxy ? '0.0.0.0' : '127.0.0.1', () => {
    console.log(`ByteSafe API listening on port ${port}`);
    if (!proxy) console.log(`Send or receive a file at https://127.0.0.1:${port}/`);
  });
}

start().catch(error => {
  console.error('ByteSafe startup failed. Check TLS and MySQL settings.', error.code || '');
  process.exit(1);
});

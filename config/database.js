const mysql = require('mysql2/promise');
const fs = require('node:fs');
const path = require('node:path');

const host = process.env.DB_HOST || 'localhost';
const isProduction = process.env.NODE_ENV === 'production';
const isLocalDevelopment = process.env.NODE_ENV !== 'production'
  && ['localhost', '127.0.0.1', '::1'].includes(host);
const sslSetting = process.env.DB_SSL;
const caPath = process.env.DB_SSL_CA;

if (sslSetting && !['true', 'false'].includes(sslSetting.toLowerCase())) {
  throw new Error('DB_SSL must be set to true or false.');
}
const sslEnabled = sslSetting?.toLowerCase() === 'true' || Boolean(caPath);
if (isProduction && !sslEnabled) {
  throw new Error('Production database connections require DB_SSL=true or DB_SSL_CA.');
}

const ssl = sslEnabled ? {
  rejectUnauthorized: true,
  verifyIdentity: true,
  ...(caPath ? { ca: fs.readFileSync(path.resolve(caPath)) } : {})
} : undefined;

const pool = mysql.createPool({
  host,
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'sft_app',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'secure_file_transfer',
  // Retrieval of the server's RSA key is limited to loopback development.
  // Production requires TLS with certificate-chain and hostname verification.
  allowPublicKeyRetrieval: isLocalDevelopment && !sslEnabled,
  ...(ssl ? { ssl } : {}),
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

module.exports = pool;

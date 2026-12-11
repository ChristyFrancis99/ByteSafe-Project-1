const mysql = require('mysql2/promise');

const host = process.env.DB_HOST || 'localhost';
const isLocalDevelopment = process.env.NODE_ENV !== 'production'
  && ['localhost', '127.0.0.1', '::1'].includes(host);

const pool = mysql.createPool({
  host,
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'sft_app',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'secure_file_transfer',
  // MySQL's caching_sha2_password plugin needs its RSA key for local TCP
  // connections. Permit retrieval only on loopback in development. Production
  // must use TLS or configure a pinned serverPublicKey instead.
  allowPublicKeyRetrieval: isLocalDevelopment,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

module.exports = pool;

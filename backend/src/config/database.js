const fs = require('node:fs');
const path = require('node:path');
const mysql = require('mysql2/promise');

// Connection pool
function createPool(uri, caFile) {
  const url = new URL(uri);
  if (url.protocol !== 'mysql:' || url.pathname.length < 2 || url.search || url.hash) {
    throw new Error('Invalid MySQL URL');
  }

  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  const ssl = caFile ? { ca: fs.readFileSync(caFile) } : { verifyIdentity: true };
  return mysql.createPool({
    uri,
    ssl: local && !caFile ? undefined : ssl,
    timezone: 'Z',
    connectionLimit: 5,
    queueLimit: 30
  });
}

// Initialize tables
async function initializeDatabase(pool) {
  const schema = fs.readFileSync(path.join(__dirname, '../../database/schema.sql'), 'utf8');
  for (const statement of schema.split(';')) {
    if (statement.trim()) await pool.query(statement);
  }
}

// Transaction
async function transaction(pool, work) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

module.exports = { createPool, initializeDatabase, transaction };

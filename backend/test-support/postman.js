const { createDB } = require('mysql-memory-server');

// Temporary database
async function startDemo() {
  console.log('Starting temporary MySQL for Postman...');
  const db = await createDB({ version: '8.4.x', xEnabled: 'OFF' });
  process.env.MYSQL_PUBLIC_URL = `mysql://${db.username}@127.0.0.1:${db.port}/${db.dbName}`;
  process.env.PORT = '4000';
  delete process.env.MYSQL_CA_FILE;
  delete process.env.TRUST_PROXY;
  require('../src/server');
}

startDemo().catch(error => {
  console.error('Unable to start the Postman demo.', error.code || '');
  process.exitCode = 1;
});

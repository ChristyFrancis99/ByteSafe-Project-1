const { start } = require('./app');
const { sessionStore } = require('./app');
const db = require('../database/connection');

start().then((server) => {
  const shutdown = () => server.close(async () => {
    await new Promise((resolve) => sessionStore.close(resolve));
    await db.end();
    process.exit(0);
  });
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}).catch(async (error) => {
  const port = Number(process.env.PORT) || 3000;
  if (error.code === 'EADDRINUSE') {
    console.error(`ByteSafe could not start. Port ${port} is already in use. Choose another PORT or stop the other server.`);
  } else {
    console.error('Application startup failed:', error.code || 'ConfigurationOrDatabaseError');
  }
  process.exitCode = 1;
  sessionStore.close();
  await db.end();
});
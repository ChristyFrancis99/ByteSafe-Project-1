const express = require('express');
const helmet = require('helmet');
const files = require('./routes/files');
const transfer = require('./routes/transfer');

// HTTPS app
function createApp(pool, trustedProxy) {
  const app = express();
  app.locals.pool = pool;
  app.disable('etag');
  if (trustedProxy) app.set('trust proxy', trustedProxy);
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        baseUri: ["'none'"],
        connectSrc: ["'self'"],
        formAction: ["'none'"],
        frameAncestors: ["'none'"],
        scriptSrc: ["'self'", "'wasm-unsafe-eval'"], // Argon2id
        styleSrc: ["'self'"]
      }
    }
  }));

  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!req.secure) return res.status(400).json({ error: 'HTTPS required.' });
    next();
  });

  app.get('/health', async (req, res) => {
    await pool.query('SELECT 1');
    res.json({ status: 'ok' });
  });
  app.use('/api/files', files);
  app.use(transfer);

  app.use((req, res) => res.status(404).json({ error: 'Route unavailable.' }));

  app.use((error, req, res, next) => {
    if (res.headersSent || res.destroyed) return res.destroy();
    if (error.status === 413) return res.status(413).json({ error: 'Upload exceeds 50 MiB.' });
    if (error.status >= 400 && error.status < 500) {
      return res.status(error.status).json({ error: 'Invalid request.' });
    }
    res.status(500).json({ error: 'Request failed.' });
  });
  return app;
}

module.exports = createApp;

const dotenv = require('dotenv');
dotenv.config();

const crypto = require('crypto');
const path = require('path');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const { csrfSync } = require('csrf-sync');
const createErrorHandler = require('./utils/errorHandler');
const db = require('./config/database');
const MySQLSessionStore = require('./config/sessionStore');
const fileRoutes = require('./routes/fileRoutes');
const authRoutes = require('./routes/auth');
const fileController = require('./controllers/fileController');
const adminRoutes = require('./routes/admin');

const app = express();
const port = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';
const sessionSecret = process.env.SESSION_SECRET;

if (process.env.DB_USER && process.env.DB_USER !== 'sft_app') {
  throw new Error('DB_USER must be the restricted sft_app application account.');
}
if (process.env.DB_NAME && process.env.DB_NAME !== 'secure_file_transfer') {
  throw new Error('DB_NAME must match the database selected by database/schema.sql.');
}
if (isProduction) {
  const required = ['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME', 'SESSION_SECRET'];
  const missing = required.filter((key) => !process.env[key]);
  if (missing.length) throw new Error(`Missing required production configuration: ${missing.join(', ')}`);
  if (process.env.DB_USER !== 'sft_app') throw new Error('Production DB_USER must be the restricted sft_app account.');
}
if (!sessionSecret || sessionSecret.length < 32) {
  if (isProduction) throw new Error('SESSION_SECRET must be at least 32 characters in production.');
  console.warn('Warning: configure SESSION_SECRET with a random value of at least 32 characters.');
}

// Only trust explicitly configured proxy addresses/subnets. Never trust every forwarded header.
if (isProduction && process.env.TRUST_PROXY) {
  const trustedProxies = process.env.TRUST_PROXY.split(',').map((value) => value.trim());
  if (trustedProxies.some((value) => !value || value === '*' || value.toLowerCase() === 'true' || /^\d+$/.test(value))) {
    throw new Error('TRUST_PROXY must contain explicit proxy IP addresses or CIDRs, not a wildcard or hop count.');
  }
  app.set('trust proxy', trustedProxies);
}

const { generateToken, csrfSynchronisedProtection } = csrfSync({
  getTokenFromRequest: (req) => req.body?._csrf || req.headers['x-csrf-token']
});

app.disable('x-powered-by');
app.use((req, res, next) => {
  res.locals.cspNonce = crypto.randomBytes(18).toString('base64');
  next();
});
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      baseUri: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      formAction: ["'self'"],
      scriptSrc: ["'self'", (req, res) => `'nonce-${res.locals.cspNonce}'`],
      styleSrc: ["'self'", 'https://cdnjs.cloudflare.com'],
      fontSrc: ["'self'", 'https://cdnjs.cloudflare.com', 'data:'],
      imgSrc: ["'self'", 'data:'],
      mediaSrc: ["'self'"],
      connectSrc: ["'self'"],
      upgradeInsecureRequests: isProduction ? [] : null
    }
  },
  frameguard: { action: 'deny' },
  crossOriginEmbedderPolicy: false,
  hsts: isProduction ? undefined : false,
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' }
}));
app.use(express.urlencoded({ extended: false, limit: '20kb', parameterLimit: 20 }));
app.use('/css', express.static(path.join(__dirname, 'css'), { maxAge: isProduction ? '1h' : 0 }));
app.use('/assets', express.static(path.join(__dirname, 'assets'), { maxAge: isProduction ? '1h' : 0 }));
app.use('/js', express.static(path.join(__dirname, 'js'), { maxAge: isProduction ? '1h' : 0 }));
app.get('/favicon.ico', (req, res) => res.sendFile(path.join(__dirname, 'assets', 'images', 'bytesafe.svg')));

const frontendBuild = path.join(__dirname, 'frontend', 'dist');

const sessionStore = new MySQLSessionStore();
app.use(session({
  name: 'scft.sid',
  secret: sessionSecret || crypto.randomBytes(48).toString('hex'),
  genid: () => crypto.randomBytes(32).toString('base64url'),
  store: sessionStore,
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax',
    maxAge: 30 * 60 * 1000
  }
}));

app.use((req, res, next) => {
  res.locals.csrfToken = generateToken(req);
  res.locals.currentUser = req.session.user || null;
  res.locals.shares = [];
  next();
});
app.use(csrfSynchronisedProtection);
app.use('/dashboard', (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

app.get('/api/share', fileController.getShareData);

const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: 'Too many authentication attempts. Please wait a few minutes and try again.'
});
const signupRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: 'Too many registration attempts. Please try again later.'
});

app.use('/', authRoutes({ authRateLimit, signupRateLimit }));
app.use('/api/admin', adminRoutes);
app.use('/', fileRoutes);

app.use('/uploads', (req, res) => res.sendStatus(404));
app.use(express.static(frontendBuild, { index: false, maxAge: isProduction ? '1h' : 0 }));
app.use((req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'API endpoint not found.' });
  if (req.method === 'GET' && req.accepts('html')) {
    const indexPath = path.join(frontendBuild, 'index.html');
    if (require('fs').existsSync(indexPath)) return res.sendFile(indexPath);
    return res.status(503).type('text').send('Frontend build is missing. Run npm run build in frontend/.');
  }
  return res.status(404).json({ error: 'Page not found.' });
});

app.use(createErrorHandler());

async function start() {
  await sessionStore.ready;
  await db.query('SELECT 1');
  await db.query('SELECT id FROM users LIMIT 0');
  return new Promise((resolve, reject) => {
    const server = app.listen(port, (error) => {
      if (error) return reject(error);
      console.log(`ByteSafe listening on port ${port}`);
      resolve(server);
    });
  });
}

if (require.main === module) {
  start().then((server) => {
    const shutdown = () => server.close(async () => {
      await new Promise((resolve) => sessionStore.close(resolve));
      await db.end();
      process.exit(0);
    });
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  }).catch(async (error) => {
    if (error.code === 'EADDRINUSE') {
      console.error(`ByteSafe could not start. Port ${port} is already in use. Choose another PORT or stop the other server.`);
    } else {
      console.error('Application startup failed:', error.code || 'ConfigurationOrDatabaseError');
    }
    process.exitCode = 1;
    sessionStore.close();
    await db.end();
  });
}

module.exports = { app, start };

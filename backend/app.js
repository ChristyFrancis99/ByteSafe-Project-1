const path = require('path');
const dotenv = require('dotenv');
dotenv.config({ path: path.join(__dirname, '..', '.env') });

const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const createErrorHandler = require('./middleware/errorHandler');
const db = require('../database/connection');
const MySQLSessionStore = require('../security/session/store');
const fileRoutes = require('./routes/fileRoutes');
const authRoutes = require('../security/authentication/authRoutes');
const fileController = require('./controllers/fileController');
const adminRoutes = require('./routes/admin');
const securityHeaders = require('../security/security-config/headers');
const csrfConfig = require('../security/csrf/config');
const { authRateLimit, signupRateLimit } = require('../security/rate-limiting/config');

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

const { generateToken, csrfSynchronisedProtection } = csrfConfig;

app.disable('x-powered-by');
app.use((req, res, next) => {
  res.locals.cspNonce = crypto.randomBytes(18).toString('base64');
  next();
});
app.use(helmet(securityHeaders(isProduction)));
app.use(express.urlencoded({ extended: false, limit: '20kb', parameterLimit: 20 }));
const frontendBuild = path.join(__dirname, '..', 'frontend', 'dist');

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

app.use('/', authRoutes({ authRateLimit, signupRateLimit }));
app.use('/api/admin', adminRoutes);
app.use('/', fileRoutes);

app.use('/uploads', (req, res) => res.sendStatus(404));
app.get('/favicon.ico', (req, res) => res.sendFile(path.join(frontendBuild, 'assets', 'images', 'bytesafe.svg')));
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

module.exports = { app, start, sessionStore };

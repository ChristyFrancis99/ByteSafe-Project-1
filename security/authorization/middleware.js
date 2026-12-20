const db = require('../../database/connection');
const { hasOnlyFields } = require('../validation');

async function requireLogin(req, res, next) {
  const isApi = req.path.startsWith('/api/');
  if (!req.session.user) return isApi ? res.status(401).json({ error: 'Your session has expired. Please sign in again.' }) : res.redirect('/login?next=dashboard');
  try {
    const [rows] = await db.execute('SELECT role, account_status, deactivated_until FROM users WHERE id = ? LIMIT 1', [req.session.user.id]);
    const account = rows[0];
    if (account?.account_status === 'deactivated' && account.deactivated_until && new Date(account.deactivated_until) <= new Date()) {
      await db.execute("UPDATE users SET account_status='approved', deactivated_until=NULL WHERE id=? AND account_status='deactivated'", [req.session.user.id]);
      account.account_status = 'approved';
    }
    if (!account || (account.role !== 'admin' && account.account_status !== 'approved') || account.account_status === 'deactivated') {
      return req.session.destroy(() => isApi
        ? res.status(403).json({ error: 'Your account is not active.' })
        : res.redirect('/login?error=' + encodeURIComponent('Your account is not active.')));
    }
    next();
  } catch (error) { next(error); }
}

async function checkDownloadAccount(req, res, next) {
  if (req.session.user) {
    try {
      const [rows] = await db.execute('SELECT role, account_status FROM users WHERE id=? LIMIT 1', [req.session.user.id]);
      if (!rows[0] || (rows[0].role !== 'admin' && rows[0].account_status !== 'approved') || rows[0].account_status === 'deactivated') {
        return req.session.destroy(() => res.sendStatus(403));
      }
    } catch (error) { return next(error); }
  }
  next();
}

function validateDownloadInput(req, res, next) {
  if (!hasOnlyFields(req.body, ['_csrf', 'secure_key']) || typeof req.body.secure_key !== 'string' || req.body.secure_key.length > 128) {
    return res.status(400).json({ error: 'Enter a valid share key.' });
  }
  next();
}

async function requireAdmin(req, res, next) {
  if (!req.session.user) return res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
  try {
    const [rows] = await db.execute('SELECT role, account_status, deactivated_until FROM users WHERE id = ? LIMIT 1', [req.session.user.id]);
    const user = rows[0];
    if (!user || user.role !== 'admin' || user.account_status !== 'approved') return res.status(403).json({ error: 'Administrator access is required.' });
    req.adminUser = user;
    next();
  } catch (error) { next(error); }
}

module.exports = { requireLogin, checkDownloadAccount, validateDownloadInput, requireAdmin };
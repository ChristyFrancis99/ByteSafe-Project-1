const bcrypt = require('bcrypt');
const crypto = require('crypto');
const db = require('../../database/connection');
const { validateSignup, validateLogin } = require('../validation');

function formError(req, res, view, status, error) { return res.status(status).json({ error }); }

exports.csrfToken = (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const user = req.session.user;
  return res.json({
    csrfToken: res.locals.csrfToken,
    user: user ? { id: user.id, name: user.name, username: user.username, email: user.email } : null
  });
};

exports.signup = async (req, res, next) => {
  try {
    const validation = validateSignup(req.body);
    if (validation.error) return formError(req, res, 'Signup', 400, validation.error);
    const { name, username, email, password } = validation.value;
    const [existingUsername] = await db.execute(
      'SELECT id FROM users WHERE username = ? LIMIT 1',
      [username]
    );
    if (existingUsername.length) {
      return formError(req, res, 'Signup', 409, 'That username is already taken. Choose another one.');
    }
    const hashedPassword = await bcrypt.hash(password, 12);
    const personalKey = crypto.randomBytes(32).toString('hex');
    const [result] = await db.execute(
      'INSERT INTO users (name, username, email, password, personal_key) VALUES (?, ?, ?, ?, ?)',
      [name, username, email, hashedPassword, personalKey]
    );

      return res.status(201).json({ redirect: '/waiting' });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      return formError(req, res, 'Signup', 409, 'That username or email is already registered. Choose a different username or email.');
    }
    if (error.code === 'ER_NO_SUCH_TABLE') {
      return formError(req, res, 'Signup', 500, 'Registration is temporarily unavailable.');
    }
    next(error);
  }
};

exports.login = async (req, res, next) => {
  try {
    const validation = validateLogin(req.body);
    if (validation.error) return formError(req, res, 'login', 400, validation.error);
    const { identifier, password } = validation.value;

    const [rows] = await db.execute(
      'SELECT id, name, username, email, password, role, account_status, deactivated_until FROM users WHERE username = ? OR email = ? LIMIT 1',
      [identifier, identifier.toLowerCase()]
    );
    const user = rows[0];
    const valid = user ? await bcrypt.compare(password, user.password) : false;
    if (!valid) {
      return formError(req, res, 'login', 401, 'Invalid username or password.');
    }
    if (user.account_status === 'banned') {
      return formError(req, res, 'login', 403, 'This account is banned. Contact an administrator for help.');
    }
    if (user.account_status === 'deactivated') {
      const expiry = user.deactivated_until ? new Date(user.deactivated_until) : null;
      if (expiry && expiry <= new Date()) {
        await db.execute("UPDATE users SET account_status='approved', deactivated_until=NULL WHERE id=? AND account_status='deactivated'", [user.id]);
        user.account_status = 'approved';
      } else {
        return formError(req, res, 'login', 403, 'This account is temporarily restricted.');
      }
    }
    if (user.account_status !== 'approved' && user.role !== 'admin') {
      return res.json({ redirect: '/waiting' });
    }

    // Regenerate session on authentication to prevent session fixation.
    req.session.regenerate((err) => {
      if (err) return next(err);
      req.session.user = { id: user.id, name: user.name, username: user.username, email: user.email };
      req.session.save((saveErr) => {
        if (saveErr) return next(saveErr);
        return res.json({ redirect: '/dashboard', user: { name: user.name, username: user.username, email: user.email } });
      });
    });
  } catch (error) {
    next(error);
  }
};

exports.logout = (req, res, next) => {
  req.session.destroy((error) => {
    if (error) return next(error);
    res.clearCookie('scft.sid', { path: '/', httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' });
    res.redirect('/');
  });
};

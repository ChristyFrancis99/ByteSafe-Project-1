const bcrypt = require('bcrypt');
const crypto = require('crypto');
const db = require('../config/database');
const { validateSignup, validateLogin } = require('../utils/validation');

exports.renderSignup = (req, res) => {
  if (req.session.user) return res.redirect('/dashboard');
  res.render('Signup', { error: null });
};

exports.renderLogin = (req, res) => {
  if (req.session.user) return res.redirect('/dashboard');
  res.render('login', { error: null });
};

exports.signup = async (req, res, next) => {
  try {
    const validation = validateSignup(req.body);
    if (validation.error) return res.status(400).render('Signup', { error: validation.error });
    const { name, username, email, password } = validation.value;
    const hashedPassword = await bcrypt.hash(password, 12);
    const personalKey = crypto.randomBytes(32).toString('hex');
    const [result] = await db.execute(
      'INSERT INTO users (name, username, email, password, personal_key) VALUES (?, ?, ?, ?, ?)',
      [name, username, email, hashedPassword, personalKey]
    );

    return req.session.regenerate((sessionError) => {
      if (sessionError) return next(sessionError);
      req.session.user = { id: result.insertId, name, username, email };
      req.session.save((saveError) => {
        if (saveError) return next(saveError);
        return res.redirect('/dashboard');
      });
    });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).render('Signup', { error: 'That username or email is already registered.' });
    }
    if (error.code === 'ER_NO_SUCH_TABLE') {
      return res.status(500).render('Signup', { error: 'Registration is temporarily unavailable.' });
    }
    next(error);
  }
};

exports.login = async (req, res, next) => {
  try {
    const validation = validateLogin(req.body);
    if (validation.error) return res.status(400).render('login', { error: validation.error });
    const { identifier, password } = validation.value;

    const [rows] = await db.execute(
      'SELECT id, name, username, email, password FROM users WHERE username = ? OR email = ? LIMIT 1',
      [identifier, identifier.toLowerCase()]
    );
    const user = rows[0];
    const valid = user ? await bcrypt.compare(password, user.password) : false;
    if (!valid) {
      return res.status(401).render('login', { error: 'Invalid username or password.' });
    }

    // Regenerate session on authentication to prevent session fixation.
    req.session.regenerate((err) => {
      if (err) return next(err);
      req.session.user = { id: user.id, name: user.name, username: user.username, email: user.email };
      req.session.save((saveErr) => {
        if (saveErr) return next(saveErr);
        res.redirect('/dashboard');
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

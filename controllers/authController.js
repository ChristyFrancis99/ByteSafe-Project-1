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
  res.render('login', { error: typeof req.query.error === 'string' ? req.query.error : null });
};

const GOOGLE_AUTHORIZE = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO = 'https://openidconnect.googleapis.com/v1/userinfo';

exports.googleStart = (req, res, next) => {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_CALLBACK_URL } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GOOGLE_CALLBACK_URL) {
    return res.redirect('/login?error=' + encodeURIComponent('Google sign-in is not configured yet.'));
  }
  const state = crypto.randomBytes(32).toString('base64url');
  req.session.googleOAuthState = state;
  req.session.save((error) => {
    if (error) return next(error);
    const url = new URL(GOOGLE_AUTHORIZE);
    url.search = new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID,
      redirect_uri: GOOGLE_CALLBACK_URL,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account'
    }).toString();
    res.redirect(url.toString());
  });
};

exports.googleCallback = async (req, res, next) => {
  try {
    const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_CALLBACK_URL } = process.env;
    const state = req.query.state;
    const expectedState = req.session.googleOAuthState;
    delete req.session.googleOAuthState;
    if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GOOGLE_CALLBACK_URL) {
      return res.redirect('/login?error=' + encodeURIComponent('Google sign-in is not configured yet.'));
    }
    if (typeof state !== 'string' || typeof expectedState !== 'string'
      || state.length !== expectedState.length
      || !crypto.timingSafeEqual(Buffer.from(state), Buffer.from(expectedState))) {
      return res.redirect('/login?error=' + encodeURIComponent('Google sign-in could not be verified. Please try again.'));
    }
    if (typeof req.query.code !== 'string') {
      return res.redirect('/login?error=' + encodeURIComponent('Google sign-in was cancelled.'));
    }

    const tokenResponse = await fetch(GOOGLE_TOKEN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: req.query.code,
        client_id: GOOGLE_CLIENT_ID,
        client_secret: GOOGLE_CLIENT_SECRET,
        redirect_uri: GOOGLE_CALLBACK_URL,
        grant_type: 'authorization_code'
      }),
      signal: AbortSignal.timeout(10000)
    });
    if (!tokenResponse.ok) throw new Error('Google token exchange failed');
    const tokens = await tokenResponse.json();
    if (typeof tokens.access_token !== 'string') throw new Error('Google returned no access token');
    const profileResponse = await fetch(GOOGLE_USERINFO, {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
      signal: AbortSignal.timeout(10000)
    });
    if (!profileResponse.ok) throw new Error('Google profile lookup failed');
    const profile = await profileResponse.json();
    const email = typeof profile.email === 'string' ? profile.email.trim().toLowerCase() : '';
    const name = typeof profile.name === 'string' && profile.name.trim() ? profile.name.trim().slice(0, 120) : email;
    if (profile.email_verified !== true || !email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.redirect('/login?error=' + encodeURIComponent('Use a verified Google email address to continue.'));
    }

    const [rows] = await db.execute('SELECT id, name, username, email, role, account_status FROM users WHERE email = ? LIMIT 1', [email]);
    let user = rows[0];
    if (!user) {
      const base = (email.split('@')[0].replace(/[^A-Za-z0-9._-]/g, '').slice(0, 20) || 'googleuser').padEnd(3, '_');
      let username;
      for (let attempt = 0; attempt < 5; attempt += 1) {
        username = `${base}-${crypto.randomBytes(4).toString('hex')}`;
        const [existing] = await db.execute('SELECT id FROM users WHERE username = ? LIMIT 1', [username]);
        if (!existing.length) break;
      }
      const personalKey = crypto.randomBytes(32).toString('hex');
      const unusablePassword = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 12);
      const [result] = await db.execute(
        'INSERT INTO users (name, username, email, password, personal_key) VALUES (?, ?, ?, ?, ?)',
        [name, username, email, unusablePassword, personalKey]
      );
      user = { id: result.insertId, name, username, email, role: 'user', account_status: 'pending' };
    }

    if (user.account_status && user.account_status !== 'approved') return res.redirect('/waiting');
    req.session.regenerate((error) => {
      if (error) return next(error);
      req.session.user = { id: user.id, name: user.name, username: user.username, email: user.email };
      req.session.save((saveError) => {
        if (saveError) return next(saveError);
        res.redirect('/dashboard');
      });
    });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      return res.redirect('/login?error=' + encodeURIComponent('An account with that Google email already exists. Please try again.'));
    }
    next(error);
  }
};

exports.signup = async (req, res, next) => {
  try {
    const validation = validateSignup(req.body);
    if (validation.error) return res.status(400).render('Signup', { error: validation.error });
    const { name, username, email, password } = validation.value;
    const [existingUsername] = await db.execute(
      'SELECT id FROM users WHERE username = ? LIMIT 1',
      [username]
    );
    if (existingUsername.length) {
      return res.status(409).render('Signup', { error: 'That username is already taken. Choose another one.' });
    }
    const hashedPassword = await bcrypt.hash(password, 12);
    const personalKey = crypto.randomBytes(32).toString('hex');
    const [result] = await db.execute(
      'INSERT INTO users (name, username, email, password, personal_key) VALUES (?, ?, ?, ?, ?)',
      [name, username, email, hashedPassword, personalKey]
    );

      return res.redirect('/waiting');
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).render('Signup', { error: 'That username or email is already registered. Choose a different username or email.' });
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
      'SELECT id, name, username, email, password, role, account_status, deactivated_until FROM users WHERE username = ? OR email = ? LIMIT 1',
      [identifier, identifier.toLowerCase()]
    );
    const user = rows[0];
    const valid = user ? await bcrypt.compare(password, user.password) : false;
    if (!valid) {
      return res.status(401).render('login', { error: 'Invalid username or password.' });
    }
    if (user.account_status === 'banned') {
      return res.status(403).render('login', { error: 'This account is banned. Contact an administrator for help.' });
    }
    if (user.account_status === 'deactivated') {
      const expiry = user.deactivated_until ? new Date(user.deactivated_until) : null;
      if (expiry && expiry <= new Date()) {
        await db.execute("UPDATE users SET account_status='approved', deactivated_until=NULL WHERE id=? AND account_status='deactivated'", [user.id]);
        user.account_status = 'approved';
      } else {
        return res.status(403).render('login', { error: 'This account is temporarily restricted. Contact an administrator if you need help.' });
      }
    }
    if (user.account_status !== 'approved' && user.role !== 'admin') return res.redirect('/waiting');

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

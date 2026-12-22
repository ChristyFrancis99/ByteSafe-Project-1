const { createHash } = require('node:crypto');

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

// Unavailable
function unavailable(res) {
  return res.status(404).json({ error: 'File unavailable.' });
}

// Token validation
function readToken(req, res, next) {
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.get('Authorization'));
  if (!match) return unavailable(res);

  const token = Buffer.from(match[1], 'base64url');
  if (token.toString('base64url') !== match[1]) return unavailable(res);
  req.tokenHash = createHash('sha256').update(token).digest();
  token.fill(0);
  next();
}

module.exports = { readToken, unavailable, uuid };

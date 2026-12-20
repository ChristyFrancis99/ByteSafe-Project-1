const { rateLimit } = require('express-rate-limit');
module.exports = {
  authRateLimit: rateLimit({
    windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false,
    message: 'Too many authentication attempts. Please wait a few minutes and try again.'
  }),
  signupRateLimit: rateLimit({
    windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false,
    message: 'Too many registration attempts. Please try again later.'
  })
};
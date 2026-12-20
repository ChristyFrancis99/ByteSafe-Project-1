module.exports = function securityHeaders(isProduction) {
  return {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"], baseUri: ["'self'"], objectSrc: ["'none'"],
        frameAncestors: ["'none'"], formAction: ["'self'"],
        scriptSrc: ["'self'", (req, res) => `'nonce-${res.locals.cspNonce}'`],
        styleSrc: ["'self'", 'https://cdnjs.cloudflare.com'],
        fontSrc: ["'self'", 'https://cdnjs.cloudflare.com', 'data:'],
        imgSrc: ["'self'", 'data:'], mediaSrc: ["'self'"], connectSrc: ["'self'"],
        upgradeInsecureRequests: isProduction ? [] : null
      }
    },
    frameguard: { action: 'deny' }, crossOriginEmbedderPolicy: false,
    hsts: isProduction ? undefined : false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' }
  };
};
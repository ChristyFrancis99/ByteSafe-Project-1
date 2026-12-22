const express = require('express');
const { rateLimit } = require('express-rate-limit');
const files = require('../controllers/files');
const { readToken, unavailable, uuid } = require('../middleware/authorization');

const router = express.Router();
const uploads = rateLimit({ windowMs: 60_000, limit: 10 });
const attempts = rateLimit({ windowMs: 60_000, limit: 60 });
const encryptedBody = express.raw({ type: 'application/octet-stream', limit: '50mb', inflate: false });

// Validate request
router.use((req, res, next) => {
  if (req.url.includes('?') || req.get('Content-Disposition')) {
    return res.status(400).json({ error: 'Unexpected request metadata.' });
  }
  if (req.method === 'POST' && req.path === '/') {
    if (req.get('Content-Type')?.toLowerCase() !== 'application/octet-stream') {
      return res.status(415).json({ error: 'Use application/octet-stream.' });
    }
  } else if (req.headers['transfer-encoding'] || Number(req.headers['content-length']) > 0) {
    return res.status(400).json({ error: 'Unexpected request body.' });
  }
  next();
});

// Validate ID
router.param('fileId', (req, res, next, id) => {
  if (!uuid.test(id)) return unavailable(res);
  next();
});

router.post('/', uploads, readToken, encryptedBody, files.upload);
router.get('/:fileId', attempts, files.metadata);
router.post('/:fileId/reservations', attempts, readToken, files.reserve);
router.post('/:fileId/download', attempts, readToken, files.download);

module.exports = router;

const path = require('node:path');
const express = require('express');

const router = express.Router();
const dist = path.resolve(__dirname, '../../../frontend/dist');

// React assets
router.use('/assets', express.static(path.join(dist, 'assets'), { index: false, redirect: false }));

// React routes
router.get([
  '/', '/login', '/signup', '/register', '/waiting',
  '/dashboard', '/dashboard/settings', '/admin', '/admin/*',
  '/download', '/download/:fileId'
], (req, res) => {
  res.sendFile('index.html', { root: dist });
});

module.exports = router;

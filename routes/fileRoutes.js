const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const fileController = require('../controllers/fileController');
const settingsController = require('../controllers/settingsController');
const { hasOnlyFields } = require('../utils/validation');
const db = require('../config/database');

const router = express.Router();
const uploadDirectory = path.join(__dirname, '../uploads');
const REGISTERED_UPLOAD_LIMIT_BYTES = 1024 * 1024 * 1024;
fs.mkdirSync(uploadDirectory, { recursive: true });

const upload = multer({
  dest: uploadDirectory,
  limits: { fileSize: REGISTERED_UPLOAD_LIMIT_BYTES }
});

const homeUpload = multer({
  dest: uploadDirectory,
  limits: { fileSize: 5 * 1024 * 1024 }
});

const requireLogin = async (req, res, next) => {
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
};

router.get('/api/dashboard', requireLogin, fileController.dashboardData);
router.get('/api/settings', requireLogin, settingsController.getSettings);
router.post('/api/settings', requireLogin, settingsController.updateSettings);
router.post('/api/settings/team/invite', requireLogin, settingsController.inviteTeamMember);
router.post('/api/settings/team/remove', requireLogin, settingsController.removeTeamMember);
router.get('/upload', (req, res) => res.redirect('/dashboard#upload-workspace'));
router.get('/download', (req, res) => res.redirect('/dashboard#download-workspace'));

router.post('/upload', requireLogin, upload.single('file'), fileController.uploadFile);
router.post('/api/dashboard/upload', requireLogin, upload.single('file'), fileController.uploadFile);
router.post('/api/home/upload', requireLogin, (req, res, next) => {
  homeUpload.single('file')(req, res, (error) => {
    if (!error) return next();
    if (error.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Choose a file up to 5 MB.' });
    return next(error);
  });
}, fileController.uploadFile);
const checkDownloadAccount = async (req, res, next) => {
  if (req.session.user) {
    try {
      const [rows] = await db.execute('SELECT role, account_status FROM users WHERE id=? LIMIT 1', [req.session.user.id]);
      if (!rows[0] || (rows[0].role !== 'admin' && rows[0].account_status !== 'approved') || rows[0].account_status === 'deactivated') {
        return req.session.destroy(() => res.sendStatus(403));
      }
    } catch (error) { return next(error); }
  }
  next();
};
const validateDownloadInput = (req, res, next) => {
  if (!hasOnlyFields(req.body, ['_csrf', 'secure_key']) || typeof req.body.secure_key !== 'string' || req.body.secure_key.length > 128) {
    if (req.path.startsWith('/api/')) return res.status(400).json({ error: 'Enter a valid share key.' });
    return res.status(400).json({ error: 'Enter a valid share key.' });
  }
  next();
};
router.post('/download', checkDownloadAccount, validateDownloadInput, fileController.downloadFile);
router.post('/api/dashboard/download', requireLogin, checkDownloadAccount, validateDownloadInput, fileController.downloadFile);
router.get('/preview/:key', requireLogin, fileController.previewFile);

router.registeredUploadLimitBytes = REGISTERED_UPLOAD_LIMIT_BYTES;
module.exports = router;

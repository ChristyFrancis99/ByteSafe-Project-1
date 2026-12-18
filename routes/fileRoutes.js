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
fs.mkdirSync(uploadDirectory, { recursive: true });

const upload = multer({
  dest: uploadDirectory,
  limits: { fileSize: 50 * 1024 * 1024 }
});
const homeUpload = multer({
  dest: uploadDirectory,
  limits: { fileSize: 5 * 1024 * 1024 }
});

const requireLogin = async (req, res, next) => {
  if (!req.session.user) return res.redirect('/login?next=dashboard');
  try {
    const [rows] = await db.execute('SELECT role, account_status, deactivated_until FROM users WHERE id = ? LIMIT 1', [req.session.user.id]);
    const account = rows[0];
    if (account?.account_status === 'deactivated' && account.deactivated_until && new Date(account.deactivated_until) <= new Date()) {
      await db.execute("UPDATE users SET account_status='approved', deactivated_until=NULL WHERE id=? AND account_status='deactivated'", [req.session.user.id]);
      account.account_status = 'approved';
    }
    if (!account || (account.role !== 'admin' && account.account_status !== 'approved') || account.account_status === 'deactivated') {
      return req.session.destroy(() => res.redirect('/login?error=' + encodeURIComponent('Your account is not active.')));
    }
    next();
  } catch (error) { next(error); }
};

router.get('/dashboard', requireLogin, (req, res) => fileController.renderHome(req, res));
router.get('/dashboard/settings', requireLogin, settingsController.renderSettings);
router.post('/dashboard/settings', requireLogin, settingsController.updateSettings);
router.post('/dashboard/settings/team/invite', requireLogin, settingsController.inviteTeamMember);
router.post('/dashboard/settings/team/remove', requireLogin, settingsController.removeTeamMember);
router.get('/upload', (req, res) => res.redirect('/dashboard#upload-workspace'));
router.get('/download', (req, res) => res.redirect('/dashboard#download-workspace'));

router.post('/upload', requireLogin, upload.single('file'), fileController.uploadFile);
router.post('/home/upload', requireLogin, (req, res, next) => {
  homeUpload.single('file')(req, res, (error) => {
    if (!error) return next();
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.redirect('/?message=' + encodeURIComponent('Choose a file up to 5 MB.'));
    }
    return next(error);
  });
}, fileController.uploadFile);
router.post('/download', async (req, res, next) => {
  if (req.session.user) {
    try {
      const [rows] = await db.execute('SELECT role, account_status FROM users WHERE id=? LIMIT 1', [req.session.user.id]);
      if (!rows[0] || (rows[0].role !== 'admin' && rows[0].account_status !== 'approved') || rows[0].account_status === 'deactivated') {
        return req.session.destroy(() => res.sendStatus(403));
      }
    } catch (error) { return next(error); }
  }
  next();
}, (req, res, next) => {
  if (!hasOnlyFields(req.body, ['_csrf', 'secure_key']) || typeof req.body.secure_key !== 'string' || req.body.secure_key.length > 128) {
    return res.status(400).render('error', { error: 'Enter a valid share key.' });
  }
  next();
}, fileController.downloadFile);
router.get('/preview/:key', requireLogin, fileController.previewFile);

module.exports = router;

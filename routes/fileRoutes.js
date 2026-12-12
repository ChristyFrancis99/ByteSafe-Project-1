const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const fileController = require('../controllers/fileController');
const settingsController = require('../controllers/settingsController');
const { hasOnlyFields } = require('../utils/validation');

const router = express.Router();
const uploadDirectory = path.join(__dirname, '../uploads');
fs.mkdirSync(uploadDirectory, { recursive: true });

const upload = multer({
  dest: uploadDirectory,
  limits: { fileSize: 50 * 1024 * 1024 }
});

const requireLogin = (req, res, next) => {
  if (!req.session.user) return res.redirect('/login?next=dashboard');
  next();
};

router.get('/dashboard', requireLogin, (req, res) => fileController.renderHome(req, res));
router.get('/dashboard/my-files', requireLogin, (req, res) => fileController.renderHome(req, res, 'my-files'));
router.get('/dashboard/shared-files', requireLogin, (req, res) => fileController.renderHome(req, res, 'shared-files'));
router.get('/dashboard/received-files', requireLogin, (req, res) => fileController.renderUnavailableDashboard(req, res, 'received-files'));
router.get('/dashboard/downloads', requireLogin, (req, res) => fileController.renderUnavailableDashboard(req, res, 'downloads'));
router.get('/dashboard/settings', requireLogin, settingsController.renderSettings);
router.post('/dashboard/settings', requireLogin, settingsController.updateSettings);
router.post('/dashboard/settings/team/invite', requireLogin, settingsController.inviteTeamMember);
router.post('/dashboard/settings/team/remove', requireLogin, settingsController.removeTeamMember);
router.get('/upload', (req, res) => res.redirect('/dashboard#upload'));
router.get('/download', (req, res) => res.redirect('/dashboard#download'));

router.post('/upload', requireLogin, upload.single('file'), (req, res, next) => {
  if (!hasOnlyFields(req.body, ['_csrf', 'limit'])) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(400).render('error', { error: 'The submitted form contains unexpected fields.' });
  }
  next();
}, fileController.uploadFile);
router.post('/download', (req, res, next) => {
  if (!hasOnlyFields(req.body, ['_csrf', 'secure_key']) || typeof req.body.secure_key !== 'string' || req.body.secure_key.length > 128) {
    return res.status(400).render('error', { error: 'Enter a valid share key.' });
  }
  next();
}, fileController.downloadFile);
router.get('/preview/:key', requireLogin, fileController.previewFile);

module.exports = router;

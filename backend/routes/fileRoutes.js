const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const fileController = require('../controllers/fileController');
const settingsController = require('../controllers/settingsController');
const { requireLogin, checkDownloadAccount, validateDownloadInput } = require('../../security/authorization/middleware');

const router = express.Router();
const uploadDirectory = path.join(__dirname, '../uploads');
const REGISTERED_UPLOAD_LIMIT_BYTES = 1024 * 1024 * 1024;
const HOMEPAGE_UPLOAD_LIMIT_BYTES = 5 * 1024 * 1024;
fs.mkdirSync(uploadDirectory, { recursive: true });

const upload = multer({
  dest: uploadDirectory,
  limits: { fileSize: REGISTERED_UPLOAD_LIMIT_BYTES }
});

const homeUpload = multer({
  dest: uploadDirectory,
  limits: { fileSize: HOMEPAGE_UPLOAD_LIMIT_BYTES }
});

router.get('/api/dashboard', requireLogin, fileController.dashboardData);
router.get('/api/settings', requireLogin, settingsController.getSettings);
router.post('/api/settings', requireLogin, settingsController.updateSettings);
router.post('/api/settings/team/invite', requireLogin, settingsController.inviteTeamMember);
router.post('/api/settings/team/remove', requireLogin, settingsController.removeTeamMember);
router.get('/upload', (req, res) => res.redirect('/dashboard#upload-workspace'));
router.get('/download', (req, res) => res.redirect('/dashboard#download-workspace'));

const markRegisteredUpload = (req, res, next) => { req.uploadPolicy = 'registered'; next(); };
router.post('/upload', requireLogin, markRegisteredUpload, upload.single('file'), fileController.uploadFile);
router.post('/api/dashboard/upload', requireLogin, markRegisteredUpload, upload.single('file'), fileController.uploadFile);
router.post('/api/home/upload', requireLogin, (req, res, next) => {
  req.uploadPolicy = 'homepage';
  homeUpload.single('file')(req, res, (error) => {
    if (!error) return next();
    if (error.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Choose a file up to 5 MiB.' });
    return next(error);
  });
}, fileController.uploadFile);
router.post('/download', checkDownloadAccount, validateDownloadInput, fileController.downloadFile);
router.post('/api/dashboard/download', requireLogin, checkDownloadAccount, validateDownloadInput, fileController.downloadFile);
router.get('/preview/:key', requireLogin, fileController.previewFile);

router.registeredUploadLimitBytes = REGISTERED_UPLOAD_LIMIT_BYTES;
router.homepageUploadLimitBytes = HOMEPAGE_UPLOAD_LIMIT_BYTES;
module.exports = router;

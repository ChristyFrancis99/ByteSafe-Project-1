const express = require('express');
const authController = require('../controllers/authController');

module.exports = ({ authRateLimit, signupRateLimit }) => {
const router = express.Router();

router.get('/api/auth/csrf', authController.csrfToken);
router.post('/api/auth/signup', signupRateLimit, authController.signup);
router.post('/api/auth/login', authRateLimit, authController.login);
router.post('/signup', signupRateLimit, authController.signup);
router.post('/login', authRateLimit, authController.login);
router.post('/logout', authController.logout);

return router;
};

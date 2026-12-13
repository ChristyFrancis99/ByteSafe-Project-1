const express = require('express');
const authController = require('../controllers/authController');

module.exports = ({ authRateLimit, signupRateLimit }) => {
const router = express.Router();

router.get('/signup', authController.renderSignup);
router.post('/signup', signupRateLimit, authController.signup);
router.get('/Signup', (req, res) => res.redirect(301, '/signup'));
router.get('/login', authController.renderLogin);
router.post('/login', authRateLimit, authController.login);
router.get('/auth/google', authController.googleStart);
router.get('/auth/google/callback', authController.googleCallback);
router.post('/logout', authController.logout);

return router;
};

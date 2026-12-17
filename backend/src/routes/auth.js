const { Router } = require('express');
const { register, login, getMe, registerRules, loginRules } = require('../controllers/authController');
const { protect } = require('../middleware/auth');
const { authLimiter } = require('../middleware/security');

const router = Router();

router.post('/register', authLimiter, registerRules, register);
router.post('/login',    authLimiter, loginRules,    login);
router.get('/me',        protect,     getMe);

module.exports = router;

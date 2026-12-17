const { Router } = require('express');
const { protect } = require('../middleware/auth');
const { getOverview, overviewRules } = require('../controllers/analyticsController');

const router = Router();

router.use(protect);

router.get('/overview', overviewRules, getOverview);

module.exports = router;

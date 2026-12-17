const { Router } = require('express');
const { protect } = require('../middleware/auth');
const {
  generate,
  regenerate,
  getCurrent,
  getHistory,
} = require('../controllers/scheduleController');

const router = Router();

// All schedule routes require authentication
router.use(protect);

router.post('/generate', generate);
router.post('/regenerate', regenerate);
router.get('/current', getCurrent);
router.get('/history', getHistory);

module.exports = router;

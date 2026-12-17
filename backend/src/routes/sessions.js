const { Router } = require('express');
const { protect } = require('../middleware/auth');
const {
  completeSession,
  completeRules,
  missSession,
  rescheduleSession,
  rescheduleRules,
} = require('../controllers/sessionController');

const router = Router();

// All session routes require authentication and enforce ownership in controller queries
router.use(protect);

router.post('/:id/complete', completeRules, completeSession);
router.post('/:id/miss', missSession);
router.put('/:id/reschedule', rescheduleRules, rescheduleSession);

module.exports = router;

const { Router } = require('express');
const {
  updateProfile,
  updateProfileRules,
  getAvailability,
  updateAvailability,
  updateAvailabilityRules,
} = require('../controllers/userController');
const { protect } = require('../middleware/auth');

const router = Router();

// All user routes require authentication
router.use(protect);

router.put('/profile', updateProfileRules, updateProfile);
router.get('/availability', getAvailability);
router.put('/availability', updateAvailabilityRules, updateAvailability);

module.exports = router;

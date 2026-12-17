const { body, validationResult } = require('express-validator');
const User = require('../models/User');
const { validateAvailability } = require('../utils/availabilityValidator');
const scheduleHooks = require('../utils/scheduleHooks');
const { IANAZone } = require('luxon');

function validPreferences(prefs, res) {
  if (prefs.preferredSessionMinutes < prefs.minSessionMinutes ||
      prefs.maxDailyStudyMinutes < prefs.minSessionMinutes) {
    res.status(422).json({ success: false, message: 'Minimum session length cannot exceed the preferred length or daily limit.' });
    return false;
  }
  return true;
}

const preferenceRules = [
  body('preferences').optional()
    .isObject({ strict: true }).withMessage('preferences must be an object'),
  body('preferences.maxDailyStudyMinutes').optional()
    .isInt({ min: 30 }).withMessage('maxDailyStudyMinutes must be at least 30').toInt(),
  body('preferences.preferredSessionMinutes').optional()
    .isInt({ min: 10 }).withMessage('preferredSessionMinutes must be at least 10').toInt(),
  body('preferences.minSessionMinutes').optional()
    .isInt({ min: 5 }).withMessage('minSessionMinutes must be at least 5').toInt(),
  body('preferences.breakMinutes').optional()
    .isInt({ min: 0 }).withMessage('breakMinutes cannot be negative').toInt(),
  body('preferences.timezone').optional()
    .isString().bail().custom((zone) => IANAZone.isValidZone(zone)).withMessage('Choose a valid time zone'),
];

const updateProfileRules = [
  body('name').optional().trim().notEmpty().withMessage('Name cannot be blank')
    .isLength({ max: 100 }).withMessage('Name cannot exceed 100 characters'),
  body('email').optional().trim().isEmail().withMessage('Valid email is required')
    .normalizeEmail(),
  ...preferenceRules,
];

const updateAvailabilityRules = [
  body('availability')
    .exists({ values: 'null' }).withMessage('availability is required')
    .isArray().withMessage('availability must be an array of time windows'),
  ...preferenceRules,
];

const updateProfile = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(422).json({ success: false, errors: errors.array() });
    }

    const { name, email, preferences } = req.body;

    // If email is changing, make sure it isn't taken by another account
    if (email && email !== req.user.email) {
      const taken = await User.findOne({ email, _id: { $ne: req.user._id } });
      if (taken) {
        return res.status(409).json({ success: false, message: 'Email already in use' });
      }
    }

    // Build a flat update object — only include fields that were actually sent
    const updates = {};
    if (name) updates.name = name;
    if (email) updates.email = email;

    // Merge preferences: spread existing, then overwrite only the sent keys
    if (preferences) {
      const current = req.user.preferences.toObject?.() ?? req.user.preferences;
      updates.preferences = { ...current, ...preferences };
      if (!validPreferences(updates.preferences, res)) return;
    }

    const updated = await User.findByIdAndUpdate(
      req.user._id,
      { $set: updates },
      { new: true, runValidators: true }
    );

    if (preferences) {
      await scheduleHooks.onAvailabilityUpdated(req.user._id);
    }

    res.json({ success: true, user: updated });
  } catch (err) {
    next(err);
  }
};

const getAvailability = async (req, res) => {
  res.json({
    success: true,
    availability: req.user.availability ?? [],
    preferences: req.user.preferences,
  });
};

const updateAvailability = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      const list = errors.array();
      return res.status(422).json({
        success: false,
        message: list[0]?.msg ?? 'Invalid availability input',
        errors: list,
      });
    }

    const { availability, preferences } = req.body;
    const currentPrefs = req.user.preferences?.toObject?.() ?? req.user.preferences ?? {};

    const allowedPrefKeys = [
      'maxDailyStudyMinutes',
      'preferredSessionMinutes',
      'minSessionMinutes',
      'breakMinutes',
      'timezone',
    ];
    let mergedPrefs = currentPrefs;
    if (preferences) {
      const filteredPrefs = {};
      for (const key of allowedPrefKeys) {
        if (preferences[key] !== undefined) filteredPrefs[key] = preferences[key];
      }
      mergedPrefs = { ...currentPrefs, ...filteredPrefs };
    }

    if (!validPreferences(mergedPrefs, res)) return;
    const minSessionMinutes = Number(mergedPrefs.minSessionMinutes ?? 20);
    const result = validateAvailability(availability, minSessionMinutes);

    if (!result.valid) {
      return res.status(422).json({
        success: false,
        message: result.errors[0].msg,
        errors: result.errors,
      });
    }

    const updates = { availability: result.slots };
    if (preferences) {
      updates.preferences = mergedPrefs;
    }

    const updated = await User.findByIdAndUpdate(
      req.user._id,
      { $set: updates },
      { new: true, runValidators: true }
    );

    await scheduleHooks.onAvailabilityUpdated(req.user._id);

    res.json({
      success: true,
      availability: updated.availability,
      preferences: updated.preferences,
      user: updated,
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  updateProfile,
  updateProfileRules,
  getAvailability,
  updateAvailability,
  updateAvailabilityRules,
};

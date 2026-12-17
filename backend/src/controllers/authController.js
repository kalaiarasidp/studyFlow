const { body, validationResult } = require('express-validator');
const User = require('../models/User');
const { signToken } = require('../utils/jwt');

// ── Validation rule sets ──────────────────────────────────────────────────────

const registerRules = [
  body('name').trim().notEmpty().withMessage('Name is required')
    .isLength({ max: 100 }).withMessage('Name cannot exceed 100 characters'),
  body('email').trim().isEmail().withMessage('Valid email is required')
    .normalizeEmail(),
  body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
];

const loginRules = [
  body('email').trim().isEmail().withMessage('Valid email is required').normalizeEmail(),
  body('password').notEmpty().withMessage('Password is required'),
];

// ── Helper ────────────────────────────────────────────────────────────────────

const validate = (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    res.status(422).json({ success: false, errors: errors.array() });
    return false;
  }
  return true;
};

const buildToken = (user) =>
  signToken({ id: user._id, name: user.name, email: user.email });

// ── Controllers ───────────────────────────────────────────────────────────────

const register = async (req, res, next) => {
  try {
    if (!validate(req, res)) return;

    const { name, email, password } = req.body;

    const existing = await User.findOne({ email });
    if (existing) {
      return res.status(409).json({ success: false, message: 'Email already registered' });
    }

    // Password is hashed by the pre-save hook in User.js
    const user = await User.create({ name, email, password });
    const token = buildToken(user);

    res.status(201).json({
      success: true,
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        preferences: user.preferences,
        availability: user.availability,
      },
    });
  } catch (err) {
    next(err);
  }
};

const login = async (req, res, next) => {
  try {
    if (!validate(req, res)) return;

    const { email, password } = req.body;

    // select('+password') overrides the schema's select:false
    const user = await User.findOne({ email }).select('+password');

    // Generic message — never reveal whether email or password was wrong
    const INVALID = 'Invalid credentials';
    if (!user) return res.status(401).json({ success: false, message: INVALID });

    const match = await user.comparePassword(password);
    if (!match) return res.status(401).json({ success: false, message: INVALID });

    const token = buildToken(user);

    res.json({
      success: true,
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        preferences: user.preferences,
        availability: user.availability,
      },
    });
  } catch (err) {
    next(err);
  }
};

const getMe = async (req, res) => {
  // req.user is already attached by the protect middleware — no DB call needed
  res.json({ success: true, user: req.user });
};

module.exports = { register, login, getMe, registerRules, loginRules };

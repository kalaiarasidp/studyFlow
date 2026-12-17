const rateLimit = require('express-rate-limit');
const sanitize = require('mongo-sanitize');

/**
 * Recursively remove MongoDB operator keys ($-prefixed or dotted) from an object in-place
 * without reassigning top-level read-only properties like Express 5's `req.query`.
 */
function stripOperatorsInPlace(target) {
  if (!target || typeof target !== 'object') return;
  if (Array.isArray(target)) {
    for (let i = 0; i < target.length; i += 1) {
      if (target[i] && typeof target[i] === 'object') {
        stripOperatorsInPlace(target[i]);
      }
    }
    return;
  }

  for (const key of Object.keys(target)) {
    if (key.startsWith('$') || key.includes('.')) {
      delete target[key];
    } else if (target[key] && typeof target[key] === 'object') {
      stripOperatorsInPlace(target[key]);
    }
  }
}

/**
 * Express 5-compatible NoSQL injection sanitisation middleware using mongo-sanitize.
 */
function sanitizeInput(req, res, next) {
  if (req.body && typeof req.body === 'object') {
    req.body = sanitize(req.body);
  }
  if (req.params && typeof req.params === 'object') {
    for (const key of Object.keys(req.params)) {
      req.params[key] = sanitize(req.params[key]);
    }
  }
  if (req.query && typeof req.query === 'object') {
    stripOperatorsInPlace(req.query);
  }
  next();
}

/**
 * Strict rate limiter for authentication routes (/api/auth/login, /api/auth/register).
 */
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { ip: false },
  message: {
    success: false,
    message: 'Too many authentication attempts. Please try again in 15 minutes.',
  },
});

/**
 * General API rate limiter across all /api routes.
 */
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { ip: false },
  message: {
    success: false,
    message: 'Too many requests. Please slow down and try again later.',
  },
});

module.exports = {
  sanitizeInput,
  authLimiter,
  apiLimiter,
};

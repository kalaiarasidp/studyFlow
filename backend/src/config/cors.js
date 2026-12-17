/**
 * Shared CORS allow-list derived strictly from CLIENT_URL (supports comma-separated origins).
 */
function getAllowedOrigins() {
  return (process.env.CLIENT_URL || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

function corsOriginValidator(origin, callback) {
  // Allow non-browser / same-origin requests without an Origin header (e.g. curl, healthchecks, Supertest)
  if (!origin) return callback(null, true);

  const allowed = getAllowedOrigins();
  if (allowed.includes(origin)) {
    return callback(null, true);
  }

  const err = new Error(`Origin ${origin} is not allowed by CORS`);
  err.statusCode = 403;
  return callback(err);
}

module.exports = {
  getAllowedOrigins,
  corsOriginValidator,
};

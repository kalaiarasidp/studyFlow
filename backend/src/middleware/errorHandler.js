// Centralised error handler — must be registered LAST in app.js (after all routes).
// Express recognises a 4-argument middleware as an error handler.
const errorHandler = (err, req, res, next) => {
  if (err.name === 'VersionError') {
    return res.status(409).json({ success: false, message: 'This item changed in another tab. Refresh and try again.' });
  }
  const statusCode = err.statusCode || 500;
  res.status(statusCode).json({
    success: false,
    message: err.message || 'Internal Server Error',
    // Only expose stack trace in development so production logs stay clean
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
  });
};

module.exports = errorHandler;

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const { corsOriginValidator } = require('./config/cors');
const { sanitizeInput, apiLimiter } = require('./middleware/security');
const errorHandler = require('./middleware/errorHandler');

const app = express();

// Trust first reverse proxy (Render / Railway / Nginx) for accurate rate-limit IPs
app.set('trust proxy', 1);

// Security headers
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);

// Lock CORS strictly to CLIENT_URL
app.use(cors({ origin: corsOriginValidator, credentials: true }));

// Parse JSON bodies with size limit & strip MongoDB $-operator injection
app.use(express.json({ limit: '100kb' }));
app.use(sanitizeInput);

// HTTP request logger (only in development)
if (process.env.NODE_ENV !== 'production') {
  app.use(morgan('dev'));
}

// Baseline API rate limiter
app.use('/api', apiLimiter);

// ── Routes ────────────────────────────────────────────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({ success: true, message: 'StudyFlow API is running' });
});

app.use('/api/auth',          require('./routes/auth'));
app.use('/api/users',         require('./routes/users'));
app.use('/api/tasks',         require('./routes/tasks'));
app.use('/api/schedules',     require('./routes/schedules'));
app.use('/api/sessions',      require('./routes/sessions'));
app.use('/api/notifications', require('./routes/notifications'));
app.use('/api/analytics',     require('./routes/analytics'));

// ── Global error handler (must be last) ───────────────────────────────────────
app.use(errorHandler);

module.exports = app;

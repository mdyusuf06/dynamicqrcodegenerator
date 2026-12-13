const crypto = require('crypto');
const rateLimit = require('express-rate-limit');

/**
 * Ensures the current session has a cryptographic CSRF token.
 */
function ensureCsrfToken(req) {
  if (!req.session) {
    throw new Error('Session middleware is required for CSRF protection.');
  }
  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  }
  return req.session.csrfToken;
}

/**
 * Constant-time CSRF validation middleware.
 */
function verifyCsrf(req, res, next) {
  const sessionToken = req.session && req.session.csrfToken;
  const submittedToken =
    req.get('x-csrf-token') ||
    (req.body && typeof req.body._csrf === 'string' ? req.body._csrf : '');

  if (!sessionToken || !submittedToken || typeof submittedToken !== 'string') {
    return respondCsrfError(req, res);
  }

  const a = Buffer.from(sessionToken, 'utf8');
  const b = Buffer.from(submittedToken, 'utf8');

  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return respondCsrfError(req, res);
  }

  return next();
}

function respondCsrfError(req, res) {
  const acceptsJson =
    req.path.startsWith('/admin/api') ||
    (req.get('accept') || '').includes('application/json') ||
    req.is('application/json');

  if (acceptsJson) {
    return res.status(403).json({ error: 'Invalid or missing CSRF token. Please refresh the page.' });
  }
  return res.status(403).send('Invalid or missing CSRF token. Please go back, refresh, and try again.');
}

/**
 * Protects HTML admin pages — redirects unauthenticated visitors to /login.
 */
function requireAdminPage(req, res, next) {
  if (req.session && req.session.isAdmin === true) {
    return next();
  }
  return res.redirect('/login');
}

/**
 * Protects JSON/download admin API endpoints — returns 401 without leaking details.
 */
function requireAdminApi(req, res, next) {
  if (req.session && req.session.isAdmin === true) {
    return next();
  }
  return res.status(401).json({ error: 'Unauthorized' });
}

/**
 * Creates rate limiters for login and password-protected actions.
 */
function createRateLimiters(options = {}) {
  const windowMs = options.windowMs || 15 * 60 * 1000; // 15 minutes
  const loginMax = options.loginMax || 10;
  const actionMax = options.actionMax || 20;

  const loginLimiter = rateLimit({
    windowMs,
    max: loginMax,
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    handler: (req, res) => {
      const acceptsJson =
        (req.get('accept') || '').includes('application/json') || req.is('application/json');
      if (acceptsJson) {
        return res.status(429).json({
          error: 'Too many failed login attempts. Please wait 15 minutes before trying again.',
        });
      }
      return res
        .status(429)
        .send('Too many failed login attempts. Please wait 15 minutes before trying again.');
    },
  });

  const passwordActionLimiter = rateLimit({
    windowMs,
    max: actionMax,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      return res.status(429).json({
        error: 'Too many password verification attempts. Please wait before trying again.',
      });
    },
  });

  return { loginLimiter, passwordActionLimiter };
}

module.exports = {
  ensureCsrfToken,
  verifyCsrf,
  requireAdminPage,
  requireAdminApi,
  createRateLimiters,
};

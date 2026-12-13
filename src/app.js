require('dotenv').config();

const path = require('path');
const crypto = require('crypto');
const express = require('express');
const cookieSession = require('cookie-session');
const helmet = require('helmet');
const bcrypt = require('bcrypt');
const QRCode = require('qrcode');

const { loadConfig } = require('./config');
const { createLazySupabaseClient } = require('./supabase');
const { createCodesRepo } = require('./db/codesRepo');

const {
  isValidCodeId,
  isValidHttpUrl,
  buildQrUrl,
  formatCodeNumber,
} = require('./utils/qr');
const {
  ensureCsrfToken,
  verifyCsrf,
  requireAdminPage,
  requireAdminApi,
  createRateLimiters,
} = require('./middleware/security');
const {
  renderNeutralMessagePage,
  renderLoginPage,
  renderAdminActivationPage,
  renderPrintableSheet,
} = require('./views');

function createApp({ config, codesRepo, rateLimitOptions = {} }) {
  const app = express();

  app.set('trust proxy', 1);

  // Strict security headers with Helmet
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          styleSrcAttr: ["'none'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
        },
      },
      crossOriginEmbedderPolicy: false,
    })
  );

  app.use(express.json({ limit: '64kb' }));
  app.use(express.urlencoded({ extended: false, limit: '64kb' }));

  app.use(
    cookieSession({
      name: 'qr_admin_sid',
      keys: [config.sessionSecret],
      signed: true,
      httpOnly: true,
      secure: config.cookieSecure,
      sameSite: 'strict',
      maxAge: 8 * 60 * 60 * 1000, // 8 hours
    })
  );

  // Serve only static CSS and JS assets (never serve admin.html directly)
  app.use('/css', express.static(path.join(__dirname, '..', 'public', 'css')));
  app.use('/js', express.static(path.join(__dirname, '..', 'public', 'js')));

  const { loginLimiter, passwordActionLimiter } = createRateLimiters(rateLimitOptions);

  // Root route redirects (302) to the admin dashboard
  app.get('/', (req, res) => {
    return res.redirect(302, '/admin');
  });

  // ---------------------------------------------------------------------------
  // Public QR Scan Route (/q/:id)
  // ---------------------------------------------------------------------------
  app.get('/q/:id', async (req, res, next) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!isValidCodeId(id)) {
        return res.status(404).send(
          renderNeutralMessagePage({
            title: 'QR Code Not Found',
            heading: 'QR code not found',
            message: 'This QR code does not exist.',
          })
        );
      }

      const code = await codesRepo.getCodeById(id);
      if (!code) {
        return res.status(404).send(
          renderNeutralMessagePage({
            title: 'QR Code Not Found',
            heading: 'QR code not found',
            message: 'This QR code does not exist.',
          })
        );
      }

      // Active QR code -> increment scan count atomically & issue 302 redirect
      if (code.destination) {
        if (!isValidHttpUrl(code.destination)) {
          return res.status(500).send(
            renderNeutralMessagePage({
              title: 'Invalid Destination',
              heading: 'Unable to redirect',
              message: 'This QR code destination is invalid.',
            })
          );
        }

        try {
          await codesRepo.incrementScanCount(code.id);
        } catch (err) {
          console.error('Failed to increment scan_count for code:', code.id);
        }

        return res.redirect(302, code.destination);
      }

      // Blank QR code:
      // Show activation form ONLY if an admin session is active
      if (req.session && req.session.isAdmin === true) {
        const csrfToken = ensureCsrfToken(req);
        const qrUrl = buildQrUrl(config.baseUrl, code.id);
        return res.status(200).send(
          renderAdminActivationPage({
            code,
            qrUrl,
            csrfToken,
          })
        );
      }

      // Non-admin scanning a blank QR code -> neutral page, zero admin leaks
      return res.status(200).send(
        renderNeutralMessagePage({
          title: 'QR Code Not Activated',
          heading: 'Not Activated',
          message: 'This QR code is not activated yet.',
        })
      );
    } catch (err) {
      return next(err);
    }
  });

  // ---------------------------------------------------------------------------
  // Admin Authentication (/login, /logout)
  // ---------------------------------------------------------------------------
  app.get('/login', (req, res) => {
    if (req.session && req.session.isAdmin === true) {
      return res.redirect('/admin');
    }
    const csrfToken = ensureCsrfToken(req);
    return res.status(200).send(renderLoginPage({ csrfToken }));
  });

  app.post('/login', loginLimiter, verifyCsrf, async (req, res, next) => {
    try {
      const password = req.body && typeof req.body.password === 'string' ? req.body.password : '';
      const acceptsJson =
        (req.get('accept') || '').includes('application/json') || req.is('application/json');

      if (!password) {
        const csrfToken = ensureCsrfToken(req);
        if (acceptsJson) {
          return res.status(400).json({ error: 'Password is required.' });
        }
        return res.status(400).send(renderLoginPage({ csrfToken, error: 'Password is required.' }));
      }

      if (!config.adminPasswordHash) {
        const csrfToken = ensureCsrfToken(req);
        if (acceptsJson) {
          return res.status(503).json({ error: 'Server authentication is not configured.' });
        }
        return res.status(503).send(
          renderLoginPage({ csrfToken, error: 'Server authentication is not configured.' })
        );
      }

      const valid = await bcrypt.compare(password, config.adminPasswordHash);
      if (!valid) {
        const csrfToken = ensureCsrfToken(req);
        if (acceptsJson) {
          return res.status(401).json({ error: 'Invalid password.' });
        }
        return res.status(401).send(renderLoginPage({ csrfToken, error: 'Invalid password.' }));
      }

      // Replace session payload cleanly (rotates CSRF token and prevents fixation)
      req.session = {
        isAdmin: true,
        csrfToken: crypto.randomBytes(32).toString('hex'),
      };

      if (acceptsJson) {
        return res.status(200).json({ ok: true });
      }
      return res.redirect('/admin');
    } catch (err) {
      return next(err);
    }
  });

  app.post('/logout', requireAdminApi, verifyCsrf, (req, res) => {
    req.session = null;
    return res.status(200).json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // Admin Protected HTML Pages (/admin, /admin/print)
  // ---------------------------------------------------------------------------
  app.get('/admin', requireAdminPage, (req, res) => {
    ensureCsrfToken(req);
    return res.sendFile(path.join(__dirname, '..', 'views', 'admin.html'));
  });

  app.get('/admin/print', requireAdminPage, async (req, res, next) => {
    try {
      const filter = String(req.query.filter || 'all').toLowerCase();
      const codes = await codesRepo.listCodes();

      const filtered = codes.filter((c) => {
        const isActive = Boolean(c.destination);
        if (filter === 'blank') return !isActive;
        if (filter === 'active') return isActive;
        if (filter === 'locked') return Boolean(c.locked);
        return true;
      });

      const items = await Promise.all(
        filtered.map(async (code) => {
          const qrUrl = buildQrUrl(config.baseUrl, code.id);
          const svg = await QRCode.toString(qrUrl, {
            type: 'svg',
            margin: 1,
            width: 160,
            errorCorrectionLevel: 'M',
          });
          return { code, svg, qrUrl };
        })
      );

      const filterLabel =
        filter === 'blank'
          ? 'Blank'
          : filter === 'active'
          ? 'Active'
          : filter === 'locked'
          ? 'Locked'
          : 'All';

      return res.status(200).send(renderPrintableSheet({ items, filterLabel }));
    } catch (err) {
      return next(err);
    }
  });

  // ---------------------------------------------------------------------------
  // Admin Protected API Routes (/admin/api/*)
  // ---------------------------------------------------------------------------
  app.get('/admin/api/csrf', requireAdminApi, (req, res) => {
    return res.status(200).json({ csrfToken: ensureCsrfToken(req) });
  });

  app.get('/admin/api/codes', requireAdminApi, async (req, res, next) => {
    try {
      const codes = await codesRepo.listCodes();
      const enriched = codes.map((code) => ({
        ...code,
        qrUrl: buildQrUrl(config.baseUrl, code.id),
      }));
      return res.status(200).json({ codes: enriched });
    } catch (err) {
      return next(err);
    }
  });

  app.post('/admin/api/codes/generate', requireAdminApi, verifyCsrf, async (req, res, next) => {
    try {
      const count = Number(req.body && req.body.count);
      if (!Number.isInteger(count) || count < 1 || count > 100) {
        return res.status(400).json({ error: 'Count must be a whole number between 1 and 100.' });
      }

      const created = await codesRepo.createBlankCodes(count);
      const enriched = created.map((code) => ({
        ...code,
        qrUrl: buildQrUrl(config.baseUrl, code.id),
      }));

      return res.status(201).json({ codes: enriched });
    } catch (err) {
      return next(err);
    }
  });

  app.get('/admin/api/codes/:id/qr.png', requireAdminApi, async (req, res, next) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!isValidCodeId(id)) {
        return res.status(400).json({ error: 'Invalid QR code ID.' });
      }
      const code = await codesRepo.getCodeById(id);
      if (!code) {
        return res.status(404).json({ error: 'QR code not found.' });
      }

      const qrUrl = buildQrUrl(config.baseUrl, code.id);
      const pngBuffer = await QRCode.toBuffer(qrUrl, {
        type: 'png',
        width: 512,
        margin: 2,
        errorCorrectionLevel: 'M',
      });

      const numPart = formatCodeNumber(code.number).replace('#', '');
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Content-Disposition', `inline; filename="qr-${numPart}-${code.id}.png"`);
      return res.status(200).send(pngBuffer);
    } catch (err) {
      return next(err);
    }
  });

  app.get('/admin/api/codes/:id/qr.svg', requireAdminApi, async (req, res, next) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!isValidCodeId(id)) {
        return res.status(400).json({ error: 'Invalid QR code ID.' });
      }
      const code = await codesRepo.getCodeById(id);
      if (!code) {
        return res.status(404).json({ error: 'QR code not found.' });
      }

      const qrUrl = buildQrUrl(config.baseUrl, code.id);
      const svg = await QRCode.toString(qrUrl, {
        type: 'svg',
        width: 512,
        margin: 2,
        errorCorrectionLevel: 'M',
      });

      const numPart = formatCodeNumber(code.number).replace('#', '');
      res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
      res.setHeader('Content-Disposition', `inline; filename="qr-${numPart}-${code.id}.svg"`);
      return res.status(200).send(svg);
    } catch (err) {
      return next(err);
    }
  });

  // Set initial destination on a Blank code -> automatically locks it
  app.post('/admin/api/codes/:id/destination', requireAdminApi, verifyCsrf, async (req, res, next) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!isValidCodeId(id)) {
        return res.status(400).json({ error: 'Invalid QR code ID.' });
      }

      const destination =
        req.body && typeof req.body.destination === 'string' ? req.body.destination.trim() : '';

      if (!isValidHttpUrl(destination)) {
        return res.status(400).json({ error: 'Destination must be a valid http:// or https:// URL.' });
      }

      const updated = await codesRepo.setInitialDestination(id, destination);
      if (!updated) {
        const existing = await codesRepo.getCodeById(id);
        if (!existing) {
          return res.status(404).json({ error: 'QR code not found.' });
        }
        return res.status(409).json({
          error: 'This QR code already has a destination and is locked. Unlock it to edit.',
        });
      }

      return res.status(200).json({
        code: {
          ...updated,
          qrUrl: buildQrUrl(config.baseUrl, updated.id),
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  // Unlock a locked code after re-entering admin password
  app.post(
    '/admin/api/codes/:id/unlock',
    requireAdminApi,
    passwordActionLimiter,
    verifyCsrf,
    async (req, res, next) => {
      try {
        const id = String(req.params.id || '').trim();
        if (!isValidCodeId(id)) {
          return res.status(400).json({ error: 'Invalid QR code ID.' });
        }

        const password = req.body && typeof req.body.password === 'string' ? req.body.password : '';
        if (!password) {
          return res.status(400).json({ error: 'Admin password is required.' });
        }

        if (!config.adminPasswordHash) {
          return res.status(503).json({ error: 'Server authentication is not configured.' });
        }

        const valid = await bcrypt.compare(password, config.adminPasswordHash);
        if (!valid) {
          return res.status(403).json({ error: 'Incorrect admin password.' });
        }

        const updated = await codesRepo.unlockCode(id);
        if (!updated) {
          return res.status(404).json({ error: 'QR code not found.' });
        }

        return res.status(200).json({
          code: {
            ...updated,
            qrUrl: buildQrUrl(config.baseUrl, updated.id),
          },
        });
      } catch (err) {
        return next(err);
      }
    }
  );

  // Re-lock without modifying destination (e.g. Cancel edit)
  app.post('/admin/api/codes/:id/lock', requireAdminApi, verifyCsrf, async (req, res, next) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!isValidCodeId(id)) {
        return res.status(400).json({ error: 'Invalid QR code ID.' });
      }

      const updated = await codesRepo.relockCode(id);
      if (!updated) {
        return res.status(404).json({ error: 'QR code not found.' });
      }

      return res.status(200).json({
        code: {
          ...updated,
          qrUrl: buildQrUrl(config.baseUrl, updated.id),
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  // Update destination on an unlocked code -> automatically re-locks
  app.put('/admin/api/codes/:id/destination', requireAdminApi, verifyCsrf, async (req, res, next) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!isValidCodeId(id)) {
        return res.status(400).json({ error: 'Invalid QR code ID.' });
      }

      const destination =
        req.body && typeof req.body.destination === 'string' ? req.body.destination.trim() : '';

      if (!isValidHttpUrl(destination)) {
        return res.status(400).json({ error: 'Destination must be a valid http:// or https:// URL.' });
      }

      const updated = await codesRepo.updateUnlockedDestination(id, destination);
      if (!updated) {
        const existing = await codesRepo.getCodeById(id);
        if (!existing) {
          return res.status(404).json({ error: 'QR code not found.' });
        }
        return res.status(409).json({
          error: 'Code is locked. Unlock it with your admin password before saving changes.',
        });
      }

      return res.status(200).json({
        code: {
          ...updated,
          qrUrl: buildQrUrl(config.baseUrl, updated.id),
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  // Delete code (requires admin password verification + CSRF)
  app.delete(
    '/admin/api/codes/:id',
    requireAdminApi,
    passwordActionLimiter,
    verifyCsrf,
    async (req, res, next) => {
      try {
        const id = String(req.params.id || '').trim();
        if (!isValidCodeId(id)) {
          return res.status(400).json({ error: 'Invalid QR code ID.' });
        }

        const password = req.body && typeof req.body.password === 'string' ? req.body.password : '';
        if (!password) {
          return res.status(400).json({ error: 'Admin password is required.' });
        }

        if (!config.adminPasswordHash) {
          return res.status(503).json({ error: 'Server authentication is not configured.' });
        }

        const valid = await bcrypt.compare(password, config.adminPasswordHash);
        if (!valid) {
          return res.status(403).json({ error: 'Incorrect admin password.' });
        }

        const deleted = await codesRepo.deleteCode(id);
        if (!deleted) {
          return res.status(404).json({ error: 'QR code not found.' });
        }

        return res.status(200).json({ ok: true });
      } catch (err) {
        return next(err);
      }
    }
  );

  // Protect any unknown /admin/* route with authentication before 404
  app.use('/admin', requireAdminPage, (req, res) => {
    return res.status(404).json({ error: 'Not found.' });
  });

  // Generic plain 404 (never reveal the dashboard)
  app.use((req, res) => {
    if (req.path.startsWith('/admin/api')) {
      return res.status(404).json({ error: 'Not found.' });
    }
    return res.status(404).type('text/plain').send('404 Not Found');
  });

  // Safe global error handler (never expose stack traces or secret keys)
  app.use((err, req, res, next) => {
    console.error('Unhandled error:', err && err.message ? err.message : 'Unknown error');
    const status = err && Number.isInteger(err.statusCode) ? err.statusCode : 500;
    const isApi =
      req.path.startsWith('/admin/api') ||
      (req.get('accept') || '').includes('application/json') ||
      req.is('application/json');

    if (isApi) {
      return res.status(status).json({
        error: status === 503 ? err.message : 'An unexpected error occurred.',
      });
    }

    return res.status(status).send(
      renderNeutralMessagePage({
        title: status === 503 ? 'Service Unavailable' : 'Server Error',
        heading: status === 503 ? 'Service unavailable' : 'Something went wrong',
        message: status === 503 ? 'Server configuration is incomplete.' : 'Please try again later.',
      })
    );
  });

  return app;
}

const defaultConfig = loadConfig();
const defaultLazySupabase = createLazySupabaseClient(
  defaultConfig.supabaseUrl,
  defaultConfig.supabaseSecretKey
);
const defaultCodesRepo = createCodesRepo(defaultLazySupabase);
const app = createApp({ config: defaultConfig, codesRepo: defaultCodesRepo });

app.createApp = createApp;

module.exports = app;

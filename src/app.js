require('dotenv').config();

const path = require('path');
const crypto = require('crypto');
const express = require('express');
const cookieSession = require('cookie-session');
const helmet = require('helmet');
const bcrypt = require('bcrypt');

const { loadConfig } = require('./config');
const { createSupabaseClient } = require('./supabase');
const { createCodesRepo } = require('./db/codesRepo');

const {
  isValidCodeId,
  parseCodeNumber,
  isHttpScheme,
  validateDestinationUrl,
  buildUpiLink,
  extractUpiDetails,
  buildUpiPickerApps,
  normalizeBaseUrl,
  buildQrUrl,
  formatCodeNumber,
  sanitizeNextPath,
} = require('./utils/qr');

// Lazy-load heavy image modules (sharp, opentype.js, qrcode) only on image/print routes
// so /q/:id stays lightweight while Vercel's file tracer still bundles assets/fonts/.
let qrImageMod = null;
function getQrImage() {
  if (!qrImageMod) {
    qrImageMod = require('./utils/qrImage');
  }
  return qrImageMod;
}

function fireAndForgetScanIncrement(codesRepo, id) {
  const p = Promise.resolve()
    .then(() => codesRepo.incrementScanCount(id))
    .catch(() => {
      console.error('Failed to increment scan_count for code:', id);
    });
  try {
    const ctxSymbol = Symbol.for('@vercel/request-context');
    const ctx = globalThis[ctxSymbol] && globalThis[ctxSymbol].get && globalThis[ctxSymbol].get();
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(p);
    }
  } catch (_) {}
}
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
  renderAppRedirectPage,
  renderUpiPickerPage,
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

  // Serve static assets from public/ using an absolute path (views/ remains protected)
  app.use(express.static(path.join(__dirname, '../public')));
  app.use('/public/upi-logos', express.static(path.join(__dirname, '../public/upi-logos')));

  const { loginLimiter, passwordActionLimiter } = createRateLimiters(rateLimitOptions);

  function getRequestBaseUrl(req) {
    if (config.baseUrlExplicit && config.baseUrl) {
      return config.baseUrl;
    }
    const host = (req.get('x-forwarded-host') || req.get('host') || '').trim();
    if (host) {
      const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
      const proto = req.get('x-forwarded-proto') || (isLocal ? 'http' : 'https');
      return normalizeBaseUrl(`${proto}://${host}`);
    }
    return config.baseUrl;
  }

  function getQrEncodedContent(req, code) {
    if (code && code.direct && code.destination) {
      return code.destination;
    }
    return buildQrUrl(getRequestBaseUrl(req), code.id);
  }

  function resolveDestinationInput(existing, body) {
    if (existing.direct) {
      return {
        ok: false,
        status: 403,
        error: 'Printed QR holds the UPI ID. It cannot be unlocked or changed.',
        direct: true,
      };
    }

    if (existing.type === 'upi') {
      const upiId = body && typeof body.upiId === 'string' ? body.upiId : '';
      const upiName = body && typeof body.upiName === 'string' ? body.upiName : '';
      const upiCheck = buildUpiLink({ upiId, upiName });
      if (!upiCheck.valid) {
        return { ok: false, status: 400, error: upiCheck.error };
      }
      return {
        ok: true,
        destination: upiCheck.destination,
        extra: { upiId: upiCheck.upiId, upiName: upiCheck.upiName },
        warnings: [],
      };
    }

    const rawDestination = body && typeof body.destination === 'string' ? body.destination : '';
    const destCheck = validateDestinationUrl(rawDestination);
    if (!destCheck.valid) {
      return { ok: false, status: 400, error: destCheck.error };
    }
    return {
      ok: true,
      destination: destCheck.value,
      extra: {},
      warnings: destCheck.warnings || [],
    };
  }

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

      // Active QR code -> increment scan count without blocking & redirect
      if (code.destination) {
        const destCheck = validateDestinationUrl(code.destination);
        if (!destCheck.valid) {
          return res.status(500).send(
            renderNeutralMessagePage({
              title: 'Invalid Destination',
              heading: 'Unable to redirect',
              message: 'This QR code destination is invalid.',
            })
          );
        }

        fireAndForgetScanIncrement(codesRepo, code.id);
        res.setHeader('Cache-Control', 'no-store');

        if (isHttpScheme(destCheck.value)) {
          return res.redirect(302, destCheck.value);
        }

        const nonce = crypto.randomBytes(16).toString('base64');
        res.setHeader('Referrer-Policy', 'no-referrer');

        // UPI codes with picker enabled -> Apple-style glassmorphic UPI app picker page (never for direct UPI QRs)
        if (code.type === 'upi' && !code.direct && code.picker !== false) {
          const { upiId, upiName } = extractUpiDetails(code);
          if (upiId) {
            res.setHeader(
              'Content-Security-Policy',
              `default-src 'none'; img-src 'self'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; frame-ancestors 'none'`
            );
            const apps = buildUpiPickerApps({
              upiId,
              upiName: upiName || '',
              userAgent: req.get('user-agent') || '',
            });
            return res.status(200).send(
              renderUpiPickerPage({
                upiId,
                upiName,
                apps,
                nonce,
                isPreview: false,
              })
            );
          }
        }

        // Non-http(s) deep links (or picker=false): minimal blank page with immediate <head> location.replace + 2s hidden fallback
        res.setHeader(
          'Content-Security-Policy',
          `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; frame-ancestors 'none'`
        );
        return res.status(200).send(
          renderAppRedirectPage({
            destination: destCheck.value,
            nonce,
          })
        );
      }

      // Blank QR code:
      // If logged in, show the set-link form directly; otherwise redirect to /login?next=/q/<id>
      if (req.session && req.session.isAdmin === true) {
        const csrfToken = ensureCsrfToken(req);
        return res.status(200).send(
          renderAdminActivationPage({
            code,
            csrfToken,
          })
        );
      }

      return res.redirect(302, `/login?next=${encodeURIComponent(`/q/${code.id}`)}`);
    } catch (err) {
      return next(err);
    }
  });

  // ---------------------------------------------------------------------------
  // Admin Authentication (/login, /logout)
  // ---------------------------------------------------------------------------
  app.get('/login', (req, res) => {
    const safeNext = sanitizeNextPath(req.query && req.query.next);
    if (req.session && req.session.isAdmin === true) {
      return res.redirect(302, safeNext);
    }
    const csrfToken = ensureCsrfToken(req);
    return res.status(200).send(renderLoginPage({ csrfToken, next: safeNext }));
  });

  app.post('/login', loginLimiter, verifyCsrf, async (req, res, next) => {
    try {
      const password = req.body && typeof req.body.password === 'string' ? req.body.password : '';
      const rawNext =
        (req.body && typeof req.body.next === 'string' ? req.body.next : '') ||
        (req.query && typeof req.query.next === 'string' ? req.query.next : '');
      const safeNext = sanitizeNextPath(rawNext);
      const acceptsJson =
        (req.get('accept') || '').includes('application/json') || req.is('application/json');

      if (!password) {
        const csrfToken = ensureCsrfToken(req);
        if (acceptsJson) {
          return res.status(400).json({ error: 'Password is required.' });
        }
        return res
          .status(400)
          .send(renderLoginPage({ csrfToken, error: 'Password is required.', next: safeNext }));
      }

      if (!config.adminPasswordHash) {
        const csrfToken = ensureCsrfToken(req);
        if (acceptsJson) {
          return res.status(503).json({ error: 'Server authentication is not configured.' });
        }
        return res.status(503).send(
          renderLoginPage({
            csrfToken,
            error: 'Server authentication is not configured.',
            next: safeNext,
          })
        );
      }

      const valid = await bcrypt.compare(password, config.adminPasswordHash);
      if (!valid) {
        const csrfToken = ensureCsrfToken(req);
        if (acceptsJson) {
          return res.status(401).json({ error: 'Invalid password.' });
        }
        return res
          .status(401)
          .send(renderLoginPage({ csrfToken, error: 'Invalid password.', next: safeNext }));
      }

      // Replace session payload cleanly (rotates CSRF token and prevents fixation)
      req.session = {
        isAdmin: true,
        csrfToken: crypto.randomBytes(32).toString('hex'),
      };

      if (acceptsJson) {
        return res.status(200).json({ ok: true, next: safeNext });
      }
      return res.redirect(302, safeNext);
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
    return res.sendFile(path.join(__dirname, '../views/admin.html'));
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

      const { generateLabeledQrSvg } = getQrImage();
      const items = filtered.map((code) => {
        const qrUrl = getQrEncodedContent(req, code);
        const svg = generateLabeledQrSvg({
          qrUrl,
          number: code.number,
          width: 240,
        });
        return { code, svg, qrUrl };
      });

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
      const reqBase = getRequestBaseUrl(req);
      const codes = await codesRepo.listCodes();
      const enriched = codes.map((code) => ({
        ...code,
        qrUrl: buildQrUrl(reqBase, code.id),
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

      const rawName = req.body && typeof req.body.name === 'string' ? req.body.name.trim() : '';
      if (rawName.length > 120) {
        return res.status(400).json({ error: 'Name must be 120 characters or fewer.' });
      }

      const type = req.body && req.body.type === 'upi' ? 'upi' : 'normal';
      const direct = type === 'upi' && Boolean(req.body && req.body.direct);
      const picker =
        type === 'upi' && !direct
          ? req.body && req.body.picker !== undefined
            ? Boolean(req.body.picker)
            : true
          : false;

      let createOpts;
      if (direct) {
        const upiId = req.body && typeof req.body.upiId === 'string' ? req.body.upiId : '';
        const upiName = req.body && typeof req.body.upiName === 'string' ? req.body.upiName : '';
        const upiCheck = buildUpiLink({ upiId, upiName });
        if (!upiCheck.valid) {
          return res.status(400).json({ error: upiCheck.error });
        }
        createOpts = {
          count,
          name: rawName || null,
          type: 'upi',
          direct: true,
          picker: false,
          upiId: upiCheck.upiId,
          upiName: upiCheck.upiName,
          destination: upiCheck.destination,
          locked: true,
        };
      } else {
        createOpts = {
          count,
          name: rawName || null,
          type,
          direct: false,
          picker,
          upiId: null,
          upiName: null,
          destination: null,
          locked: false,
        };
      }

      const reqBase = getRequestBaseUrl(req);
      const created = await codesRepo.createBlankCodes(createOpts);
      const enriched = created.map((code) => ({
        ...code,
        qrUrl: buildQrUrl(reqBase, code.id),
      }));

      return res.status(201).json({ codes: enriched });
    } catch (err) {
      return next(err);
    }
  });

  // Set link manually by QR number (e.g. 4 or #004)
  app.post('/admin/api/codes/set-by-identifier', requireAdminApi, verifyCsrf, async (req, res, next) => {
    try {
      const rawNumber =
        req.body && (req.body.number !== undefined ? req.body.number : req.body.identifier);

      const num = parseCodeNumber(rawNumber);
      if (num === null) {
        return res.status(400).json({ error: 'Please enter a valid QR number (e.g. 4 or #004).' });
      }

      const existing = await codesRepo.getCodeByNumber(num);
      if (!existing) {
        return res.status(404).json({ error: `No QR code found for ${formatCodeNumber(num)}.` });
      }

      const reqBase = getRequestBaseUrl(req);
      const qrUrl = buildQrUrl(reqBase, existing.id);

      if (existing.direct) {
        return res.status(403).json({
          error: 'Printed QR holds the UPI ID. It cannot be changed.',
          direct: true,
          code: { ...existing, qrUrl },
        });
      }

      const resolved = resolveDestinationInput(existing, req.body);
      if (!resolved.ok) {
        return res.status(resolved.status).json({ error: resolved.error });
      }

      if (existing.locked) {
        return res.status(409).json({
          error: `Code ${formatCodeNumber(existing.number)} is locked. Unlock it with your admin password before changing its link.`,
          locked: true,
          code: { ...existing, qrUrl },
        });
      }

      const updated = existing.destination
        ? await codesRepo.updateUnlockedDestination(existing.id, resolved.destination, resolved.extra)
        : await codesRepo.setInitialDestination(existing.id, resolved.destination, resolved.extra);

      if (!updated) {
        return res.status(409).json({
          error: `Code ${formatCodeNumber(existing.number)} is locked. Unlock it first.`,
          locked: true,
        });
      }

      return res.status(200).json({
        code: {
          ...updated,
          qrUrl,
        },
        warnings: resolved.warnings,
      });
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

      const qrContent = getQrEncodedContent(req, code);
      const pngBuffer = await getQrImage().generateLabeledQrPng({
        qrUrl: qrContent,
        number: code.number,
        width: 1200,
      });

      const numPart = formatCodeNumber(code.number).replace('#', '');
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Content-Disposition', `inline; filename="qr-${numPart}.png"`);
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

      const qrContent = getQrEncodedContent(req, code);
      const svg = getQrImage().generateLabeledQrSvg({
        qrUrl: qrContent,
        number: code.number,
        width: 400,
      });

      const numPart = formatCodeNumber(code.number).replace('#', '');
      res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
      res.setHeader('Content-Disposition', `inline; filename="qr-${numPart}.svg"`);
      return res.status(200).send(svg);
    } catch (err) {
      return next(err);
    }
  });

  // Direct UPI QR (encodes code.destination directly when it starts with upi://)
  app.get('/admin/api/codes/:id/upi-qr.png', requireAdminApi, async (req, res, next) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!isValidCodeId(id)) {
        return res.status(400).json({ error: 'Invalid QR code ID.' });
      }
      const code = await codesRepo.getCodeById(id);
      if (!code) {
        return res.status(404).json({ error: 'QR code not found.' });
      }
      if (!code.destination || !/^upi:\/\//i.test(code.destination)) {
        return res.status(400).json({ error: 'Direct UPI QR is only available for upi:// destinations.' });
      }

      const pngBuffer = await getQrImage().generateLabeledQrPng({
        qrUrl: code.destination,
        number: code.number,
        width: 1200,
      });

      const numPart = formatCodeNumber(code.number).replace('#', '');
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Content-Disposition', `inline; filename="upi-qr-${numPart}.png"`);
      return res.status(200).send(pngBuffer);
    } catch (err) {
      return next(err);
    }
  });

  app.get('/admin/api/codes/:id/upi-qr.svg', requireAdminApi, async (req, res, next) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!isValidCodeId(id)) {
        return res.status(400).json({ error: 'Invalid QR code ID.' });
      }
      const code = await codesRepo.getCodeById(id);
      if (!code) {
        return res.status(404).json({ error: 'QR code not found.' });
      }
      if (!code.destination || !/^upi:\/\//i.test(code.destination)) {
        return res.status(400).json({ error: 'Direct UPI QR is only available for upi:// destinations.' });
      }

      const svg = getQrImage().generateLabeledQrSvg({
        qrUrl: code.destination,
        number: code.number,
        width: 400,
      });

      const numPart = formatCodeNumber(code.number).replace('#', '');
      res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
      res.setHeader('Content-Disposition', `inline; filename="upi-qr-${numPart}.svg"`);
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

      const existing = await codesRepo.getCodeById(id);
      if (!existing) {
        return res.status(404).json({ error: 'QR code not found.' });
      }

      const resolved = resolveDestinationInput(existing, req.body);
      if (!resolved.ok) {
        return res.status(resolved.status).json({ error: resolved.error });
      }

      const updated = await codesRepo.setInitialDestination(
        id,
        resolved.destination,
        resolved.extra
      );
      if (!updated) {
        return res.status(409).json({
          error: 'This QR code already has a destination and is locked. Unlock it to edit.',
        });
      }

      return res.status(200).json({
        code: {
          ...updated,
          qrUrl: buildQrUrl(getRequestBaseUrl(req), updated.id),
        },
        warnings: resolved.warnings,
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

        const existing = await codesRepo.getCodeById(id);
        if (!existing) {
          return res.status(404).json({ error: 'QR code not found.' });
        }
        if (existing.direct) {
          return res.status(403).json({
            error: 'Printed QR holds the UPI ID. It cannot be unlocked or changed.',
            direct: true,
          });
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
            qrUrl: buildQrUrl(getRequestBaseUrl(req), updated.id),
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
          qrUrl: buildQrUrl(getRequestBaseUrl(req), updated.id),
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  // Toggle "Show UPI app picker" on a UPI code (allowed anytime even when locked; inapplicable to direct/normal)
  app.patch('/admin/api/codes/:id/picker', requireAdminApi, verifyCsrf, async (req, res, next) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!isValidCodeId(id)) {
        return res.status(400).json({ error: 'Invalid QR code ID.' });
      }

      if (!req.body || typeof req.body.picker !== 'boolean') {
        return res.status(400).json({ error: 'picker must be a boolean.' });
      }

      const existing = await codesRepo.getCodeById(id);
      if (!existing) {
        return res.status(404).json({ error: 'QR code not found.' });
      }
      if (existing.type !== 'upi') {
        return res.status(400).json({ error: 'App picker is only available for UPI QR codes.' });
      }
      if (existing.direct) {
        return res.status(403).json({
          error: 'Direct UPI QRs hold the UPI ID inside the QR and do not use the picker page.',
        });
      }

      const updated = await codesRepo.updateCodePicker(id, req.body.picker);
      if (!updated) {
        return res.status(404).json({ error: 'QR code not found.' });
      }

      return res.status(200).json({
        code: {
          ...updated,
          qrUrl: buildQrUrl(getRequestBaseUrl(req), updated.id),
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  // Admin preview of the UPI app picker page (does not increment scan_count)
  app.get('/admin/codes/:id/preview-picker', requireAdminPage, async (req, res, next) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!isValidCodeId(id)) {
        return res.status(400).type('text/plain').send('Invalid QR code ID.');
      }

      const code = await codesRepo.getCodeById(id);
      if (!code || code.type !== 'upi' || code.direct) {
        return res.status(404).type('text/plain').send('UPI picker preview unavailable for this QR code.');
      }

      const extracted = extractUpiDetails(code);
      const upiId = extracted.upiId || 'example@upi';
      const upiName = extracted.upiName || (extracted.upiId ? null : code.name || 'Demo Payee');

      const osParam = String((req.query && req.query.os) || '').toLowerCase();
      let ua = req.get('user-agent') || '';
      if (osParam === 'android') ua = 'Mozilla/5.0 (Linux; Android 14)';
      else if (osParam === 'ios') ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)';

      const apps = buildUpiPickerApps({ upiId, upiName: upiName || '', userAgent: ua });
      const nonce = crypto.randomBytes(16).toString('base64');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader(
        'Content-Security-Policy',
        `default-src 'none'; img-src 'self'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; frame-ancestors 'none'`
      );

      return res.status(200).send(
        renderUpiPickerPage({
          upiId,
          upiName,
          apps,
          nonce,
          isPreview: true,
        })
      );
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

      const existing = await codesRepo.getCodeById(id);
      if (!existing) {
        return res.status(404).json({ error: 'QR code not found.' });
      }

      const resolved = resolveDestinationInput(existing, req.body);
      if (!resolved.ok) {
        return res.status(resolved.status).json({ error: resolved.error });
      }

      const updated = await codesRepo.updateUnlockedDestination(
        id,
        resolved.destination,
        resolved.extra
      );
      if (!updated) {
        return res.status(409).json({
          error: 'Code is locked. Unlock it with your admin password before saving changes.',
        });
      }

      return res.status(200).json({
        code: {
          ...updated,
          qrUrl: buildQrUrl(getRequestBaseUrl(req), updated.id),
        },
        warnings: resolved.warnings,
      });
    } catch (err) {
      return next(err);
    }
  });

  // Update optional label name (allowed anytime, even when destination is locked)
  app.patch('/admin/api/codes/:id/name', requireAdminApi, verifyCsrf, async (req, res, next) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!isValidCodeId(id)) {
        return res.status(400).json({ error: 'Invalid QR code ID.' });
      }

      const rawName = req.body && typeof req.body.name === 'string' ? req.body.name.trim() : '';
      if (rawName.length > 120) {
        return res.status(400).json({ error: 'Name must be 120 characters or fewer.' });
      }

      const updated = await codesRepo.updateCodeName(id, rawName || null);
      if (!updated) {
        return res.status(404).json({ error: 'QR code not found.' });
      }

      return res.status(200).json({
        code: {
          ...updated,
          qrUrl: buildQrUrl(getRequestBaseUrl(req), updated.id),
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  // Toggle "Show UPI app picker" on a UPI code (allowed anytime even when locked; inapplicable to direct/normal)
  app.patch('/admin/api/codes/:id/picker', requireAdminApi, verifyCsrf, async (req, res, next) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!isValidCodeId(id)) {
        return res.status(400).json({ error: 'Invalid QR code ID.' });
      }

      if (!req.body || typeof req.body.picker !== 'boolean') {
        return res.status(400).json({ error: 'picker must be a boolean.' });
      }

      const existing = await codesRepo.getCodeById(id);
      if (!existing) {
        return res.status(404).json({ error: 'QR code not found.' });
      }
      if (existing.type !== 'upi') {
        return res.status(400).json({ error: 'App picker is only available for UPI QR codes.' });
      }
      if (existing.direct) {
        return res.status(403).json({
          error: 'Direct UPI QRs hold the UPI ID inside the QR and do not use the picker page.',
        });
      }

      const updated = await codesRepo.updateCodePicker(id, req.body.picker);
      if (!updated) {
        return res.status(404).json({ error: 'QR code not found.' });
      }

      return res.status(200).json({
        code: {
          ...updated,
          qrUrl: buildQrUrl(getRequestBaseUrl(req), updated.id),
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  // Admin preview of the UPI app picker page (does not increment scan_count)
  app.get('/admin/codes/:id/preview-picker', requireAdminPage, async (req, res, next) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!isValidCodeId(id)) {
        return res.status(400).type('text/plain').send('Invalid QR code ID.');
      }

      const code = await codesRepo.getCodeById(id);
      if (!code || code.type !== 'upi' || code.direct) {
        return res.status(404).type('text/plain').send('UPI picker preview unavailable for this QR code.');
      }

      const extracted = extractUpiDetails(code);
      const upiId = extracted.upiId || 'example@upi';
      const upiName = extracted.upiName || (extracted.upiId ? null : code.name || 'Demo Payee');

      const osParam = String((req.query && req.query.os) || '').toLowerCase();
      let ua = req.get('user-agent') || '';
      if (osParam === 'android') ua = 'Mozilla/5.0 (Linux; Android 14)';
      else if (osParam === 'ios') ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)';

      const apps = buildUpiPickerApps({ upiId, upiName: upiName || '', userAgent: ua });
      const nonce = crypto.randomBytes(16).toString('base64');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader(
        'Content-Security-Policy',
        `default-src 'none'; img-src 'self'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; frame-ancestors 'none'`
      );

      return res.status(200).send(
        renderUpiPickerPage({
          upiId,
          upiName,
          apps,
          nonce,
          isPreview: true,
        })
      );
    } catch (err) {
      return next(err);
    }
  });

  // Delete selected QR codes (requires admin password verification + CSRF)
  app.post(
    '/admin/api/codes/delete-selected',
    requireAdminApi,
    passwordActionLimiter,
    verifyCsrf,
    async (req, res, next) => {
      try {
        const rawIds = req.body && Array.isArray(req.body.ids) ? req.body.ids : [];
        const ids = Array.from(
          new Set(rawIds.map((v) => String(v || '').trim()).filter((v) => isValidCodeId(v)))
        );

        if (ids.length === 0) {
          return res.status(400).json({ error: 'Select at least one valid QR code to delete.' });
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

        const deletedCount = await codesRepo.deleteCodesByIds(ids);
        return res.status(200).json({ ok: true, deletedCount });
      } catch (err) {
        return next(err);
      }
    }
  );

  // Delete ALL QR codes (requires admin password + typing "DELETE ALL" + CSRF)
  app.delete(
    '/admin/api/codes',
    requireAdminApi,
    passwordActionLimiter,
    verifyCsrf,
    async (req, res, next) => {
      try {
        const confirmText =
          req.body && typeof req.body.confirmText === 'string' ? req.body.confirmText.trim() : '';
        if (confirmText !== 'DELETE ALL') {
          return res.status(400).json({ error: 'Type DELETE ALL exactly to confirm.' });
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

        const deletedCount = await codesRepo.deleteAllCodes();
        return res.status(200).json({ ok: true, deletedCount });
      } catch (err) {
        return next(err);
      }
    }
  );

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
const defaultSupabase = createSupabaseClient(
  defaultConfig.supabaseUrl,
  defaultConfig.supabaseSecretKey
);
const defaultCodesRepo = createCodesRepo(defaultSupabase);
const app = createApp({ config: defaultConfig, codesRepo: defaultCodesRepo });

app.createApp = createApp;

module.exports = app;

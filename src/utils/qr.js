const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const ID_LENGTH = 8;
const ID_REGEX = /^[A-Za-z0-9]{8}$/;

/**
 * Generates a cryptographically random 8-character unguessable ID.
 */
function generateShortId() {
  let id = '';
  for (let i = 0; i < ID_LENGTH; i++) {
    const idx = crypto.randomInt(0, ID_ALPHABET.length);
    id += ID_ALPHABET[idx];
  }
  return id;
}

/**
 * Validates that a string matches the 8-character ID format.
 */
function isValidCodeId(id) {
  return typeof id === 'string' && ID_REGEX.test(id);
}

/**
 * Parses a sequential number from strings like "#001", "001", "1", or 1.
 * Returns null if not a positive integer.
 */
function parseCodeNumber(raw) {
  if (typeof raw === 'number') {
    return Number.isInteger(raw) && raw > 0 ? raw : null;
  }
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^#/, '');
  if (!/^\d+$/.test(cleaned)) return null;
  const num = Number(cleaned);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

/**
 * Formats sequential number as #001, #012, #100, #1001.
 */
function formatCodeNumber(num) {
  const n = Number(num);
  if (!Number.isFinite(n) || n < 0) return '#000';
  return `#${String(Math.trunc(n)).padStart(3, '0')}`;
}

const BLOCKED_SCHEMES = new Set(['javascript', 'data', 'vbscript', 'file', 'blob']);

/**
 * Checks whether a string uses the http: or https: scheme.
 */
function isHttpScheme(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  return /^https?:\/\//i.test(rawUrl.trim());
}

/**
 * Validates that a destination URL uses http: or https: and has no control chars.
 */
function isValidHttpUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  if (/[\s\u0000-\u001f\u007f]/.test(trimmed)) return false;

  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Validates any destination URL (http/https or app deep links like upi://, tel:, mailto:, etc.).
 * Blocks dangerous schemes (javascript:, data:, vbscript:, file:, blob:).
 * Preserves the trimmed value exactly as entered without re-encoding.
 */
function validateDestinationUrl(rawUrl) {
  if (typeof rawUrl !== 'string') {
    return { valid: false, error: 'Destination link is required.' };
  }

  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, error: 'Destination link is required.' };
  }
  if (trimmed.length > 2048) {
    return { valid: false, error: 'Destination link must be 2048 characters or fewer.' };
  }
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
    return { valid: false, error: 'Destination link contains invalid control characters.' };
  }

  const match = /^([a-zA-Z][a-zA-Z0-9+.-]*):(.*)$/.exec(trimmed);
  if (!match) {
    return {
      valid: false,
      error: 'Link must include a valid scheme (e.g. https://… or upi://pay?…).',
    };
  }

  const scheme = match[1].toLowerCase();
  const rest = match[2];

  if (BLOCKED_SCHEMES.has(scheme)) {
    return {
      valid: false,
      error: `The "${scheme}:" URL scheme is blocked for security reasons.`,
    };
  }

  if (!rest || !rest.trim() || (rest.startsWith('//') && !rest.slice(2).trim())) {
    return {
      valid: false,
      error: 'Destination link must include content after the scheme.',
    };
  }

  if (scheme === 'http' || scheme === 'https') {
    if (!isValidHttpUrl(trimmed)) {
      return { valid: false, error: 'Please enter a valid http:// or https:// URL.' };
    }
  }

  let value = trimmed;
  const warnings = [];

  if (scheme === 'upi') {
    if (/^upi:\/\/pay(\?|$)/i.test(value) && !/[?&]cu=/i.test(value)) {
      if (value.includes('?')) {
        const sep = value.endsWith('?') || value.endsWith('&') ? '' : '&';
        value = `${value}${sep}cu=INR`;
      } else {
        value = `${value}?cu=INR`;
      }
    }
    if (/[?&]aid=/i.test(value)) {
      warnings.push(
        'This UPI link contains an aid= parameter, which some UPI apps may handle differently or restrict.'
      );
    }
  }

  return { valid: true, value, scheme, warnings };
}

const UPI_ID_REGEX = /^[a-zA-Z0-9.\-_]{2,}@[a-zA-Z]{2,}$/;

/**
 * Validates a UPI VPA / UPI ID (e.g. name@bank).
 */
function isValidUpiId(rawId) {
  if (typeof rawId !== 'string') return false;
  return UPI_ID_REGEX.test(rawId.trim());
}

/**
 * Strips any aid= query parameter from a UPI URI cleanly.
 */
function stripUpiAid(rawUrl) {
  const cleaned = String(rawUrl || '').trim();
  const qIdx = cleaned.indexOf('?');
  if (qIdx === -1) return cleaned;
  const base = cleaned.slice(0, qIdx);
  const query = cleaned
    .slice(qIdx + 1)
    .split('&')
    .filter((part) => part && !/^aid=/i.test(part))
    .join('&');
  return query ? `${base}?${query}` : base;
}

/**
 * Extracts upiId and upiName from a code record or upi:// destination URI (without aid=).
 */
function extractUpiDetails(code) {
  let upiId = code && typeof code.upi_id === 'string' ? code.upi_id.trim() : '';
  let upiName = code && typeof code.upi_name === 'string' ? code.upi_name.trim() : '';

  if (!upiId && code && typeof code.destination === 'string' && /^upi:\/\//i.test(code.destination)) {
    const qIdx = code.destination.indexOf('?');
    if (qIdx !== -1) {
      const sp = new URLSearchParams(code.destination.slice(qIdx + 1));
      upiId = (sp.get('pa') || '').trim();
      if (!upiName) {
        upiName = (sp.get('pn') || '').trim();
      }
    }
  }

  return { upiId, upiName: upiName || null };
}

/**
 * Builds encoded query parameters (pa, optional pn, cu=INR) for UPI payment links. Never includes aid=.
 */
function buildUpiPickerQuery({ upiId, upiName = '' }) {
  const cleanId = typeof upiId === 'string' ? upiId.trim() : '';
  const cleanName = typeof upiName === 'string' ? upiName.trim() : '';
  const params = [`pa=${encodeURIComponent(cleanId)}`];
  if (cleanName) {
    params.push(`pn=${encodeURIComponent(cleanName)}`);
  }
  params.push('cu=INR');
  return params.join('&');
}

function detectMobileOs(userAgent) {
  const ua = String(userAgent || '');
  if (/android/i.test(ua)) return 'android';
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && /Mobile/i.test(ua))) return 'ios';
  return 'other';
}

const UPI_LOGOS_DIR = path.join(__dirname, '../../public/upi-logos');

function resolveUpiLogoUrl(slug) {
  for (const ext of ['.png', '.svg']) {
    const filename = `${slug}${ext}`;
    try {
      if (fs.existsSync(path.join(UPI_LOGOS_DIR, filename))) {
        return `/public/upi-logos/${filename}`;
      }
    } catch (_) {}
  }
  return null;
}

const UPI_PICKER_APP_DEFS = [
  { id: 'gpay', slug: 'google-pay', label: 'Google Pay', short: 'G', androidPkg: 'com.google.android.apps.nbu.paisa.user', iosPrefix: 'gpay://upi/pay?' },
  { id: 'phonepe', slug: 'phonepe', label: 'PhonePe', short: 'P', androidPkg: 'com.phonepe.app', iosPrefix: 'phonepe://pay?' },
  { id: 'paytm', slug: 'paytm', label: 'Paytm', short: 'Pt', androidPkg: 'net.one97.paytm', iosPrefix: 'paytmmp://pay?' },
  { id: 'bhim', slug: 'bhim', label: 'BHIM', short: 'B', androidPkg: 'in.org.npci.upiapp', iosPrefix: null },
  { id: 'cred', slug: 'cred', label: 'CRED', short: 'C', androidPkg: 'com.dreamplug.androidapp', iosPrefix: 'credpay://upi/pay?' },
  { id: 'amazonpay', slug: 'amazon-pay', label: 'Amazon Pay', short: 'A', androidPkg: 'in.amazon.mShop.android.shopping', iosPrefix: null },
  { id: 'whatsapp', slug: 'whatsapp', label: 'WhatsApp', short: 'W', androidPkg: 'com.whatsapp', iosPrefix: null },
  { id: 'supermoney', slug: 'super-money', label: 'super.money', short: 'S', androidPkg: 'money.super.payments', iosPrefix: null },
  { id: 'navi', slug: 'navi', label: 'Navi', short: 'N', androidPkg: 'com.naviapp', iosPrefix: null },
  { id: 'mobikwik', slug: 'mobikwik', label: 'MobiKwik', short: 'M', androidPkg: 'com.mobikwik_new', iosPrefix: null },
  { id: 'freecharge', slug: 'freecharge', label: 'Freecharge', short: 'F', androidPkg: 'com.freecharge.android', iosPrefix: null },
  { id: 'slice', slug: 'slice', label: 'slice', short: 'S', androidPkg: 'indwin.c3.shareapp', iosPrefix: null },
  { id: 'jupiter', slug: 'jupiter', label: 'Jupiter', short: 'J', androidPkg: 'network.jupiter.android', iosPrefix: null },
  { id: 'fimoney', slug: 'fi-money', label: 'Fi', short: 'F', androidPkg: 'com.fi.money', iosPrefix: null },
  { id: 'other', slug: 'other', label: 'Other UPI apps', short: 'U', androidPkg: null, iosPrefix: null },
];

/**
 * Builds platform-specific UPI app payment links from saved upi_id, upi_name, and cu=INR.
 */
function buildUpiPickerApps({ upiId, upiName = '', userAgent = '' }) {
  const params = buildUpiPickerQuery({ upiId, upiName });
  const genericUrl = `upi://pay?${params}`;
  const os = detectMobileOs(userAgent);

  return UPI_PICKER_APP_DEFS.map((app) => {
    let url = genericUrl;
    if (os === 'android' && app.androidPkg) {
      url = `intent://pay?${params}#Intent;scheme=upi;package=${app.androidPkg};end`;
    } else if (os === 'ios' && app.iosPrefix) {
      url = `${app.iosPrefix}${params}`;
    }
    return {
      id: app.id,
      slug: app.slug,
      label: app.label,
      short: app.short,
      logoUrl: resolveUpiLogoUrl(app.slug),
      url,
    };
  });
}

/**
 * Validates a UPI ID + optional payee name and builds a clean upi://pay link with cu=INR and no aid=.
 */
function buildUpiLink({ upiId, upiName = '' }) {
  const cleanId = typeof upiId === 'string' ? upiId.trim() : '';
  if (!isValidUpiId(cleanId)) {
    return {
      valid: false,
      error: 'Please enter a valid UPI ID (e.g. name@bank).',
    };
  }

  const cleanName = typeof upiName === 'string' ? upiName.trim() : '';
  if (cleanName.length > 100) {
    return {
      valid: false,
      error: 'Payee name must be 100 characters or fewer.',
    };
  }

  const params = [`pa=${cleanId}`];
  if (cleanName) {
    params.push(`pn=${encodeURIComponent(cleanName)}`);
  }
  params.push('cu=INR');

  return {
    valid: true,
    upiId: cleanId,
    upiName: cleanName || null,
    destination: stripUpiAid(`upi://pay?${params.join('&')}`),
  };
}

/**
 * Normalizes a base URL: prepends https:// if missing a scheme, and strips trailing slashes.
 */
function normalizeBaseUrl(rawBaseUrl) {
  let base = String(rawBaseUrl || '').trim();
  if (!base) return '';
  if (!/^https?:\/\//i.test(base)) {
    base = `https://${base.replace(/^\/+/, '')}`;
  }
  return base.replace(/\/+$/, '');
}

/**
 * Builds the permanent short URL encoded inside the QR image: https://<host>/q/<id>
 */
function buildQrUrl(baseUrl, id) {
  const cleanBase = normalizeBaseUrl(baseUrl);
  return `${cleanBase}/q/${id}`;
}

/**
 * Restricts post-login redirect targets to safe relative /q/<id> or /admin paths.
 */
function sanitizeNextPath(rawNext) {
  if (typeof rawNext !== 'string') return '/admin';
  const trimmed = rawNext.trim();
  if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return '/admin';
  }
  if (/^\/q\/[A-Za-z0-9]{8}$/.test(trimmed)) {
    return trimmed;
  }
  if (trimmed === '/admin' || /^\/admin(\/[A-Za-z0-9_-]+)?$/.test(trimmed)) {
    return trimmed;
  }
  return '/admin';
}

/**
 * Escapes HTML special characters to prevent XSS.
 */
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

module.exports = {
  generateShortId,
  isValidCodeId,
  parseCodeNumber,
  formatCodeNumber,
  isHttpScheme,
  isValidHttpUrl,
  validateDestinationUrl,
  isValidUpiId,
  stripUpiAid,
  buildUpiLink,
  extractUpiDetails,
  buildUpiPickerQuery,
  detectMobileOs,
  buildUpiPickerApps,
  normalizeBaseUrl,
  buildQrUrl,
  sanitizeNextPath,
  escapeHtml,
};

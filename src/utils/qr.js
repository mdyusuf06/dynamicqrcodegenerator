const crypto = require('crypto');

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
  isValidHttpUrl,
  normalizeBaseUrl,
  buildQrUrl,
  sanitizeNextPath,
  escapeHtml,
};

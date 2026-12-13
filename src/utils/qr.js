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
 * Builds the permanent short URL encoded inside the QR image.
 */
function buildQrUrl(baseUrl, id) {
  const cleanBase = String(baseUrl || '').replace(/\/+$/, '');
  return `${cleanBase}/q/${id}`;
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
  formatCodeNumber,
  isValidHttpUrl,
  buildQrUrl,
  escapeHtml,
};

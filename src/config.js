const crypto = require('crypto');
const bcrypt = require('bcrypt');

const BCRYPT_HASH_REGEX = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;

/**
 * Loads configuration from environment variables without crashing on missing values.
 * Missing variables are logged clearly via console.error.
 */
function loadConfig(overrides = {}) {
  const env = { ...process.env, ...overrides };

  const port = Number(env.PORT || 3000);
  const nodeEnv = env.NODE_ENV || 'development';
  const isVercel = Boolean(env.VERCEL);

  let baseUrl = String(env.BASE_URL || '').trim().replace(/\/+$/, '');
  if (!baseUrl) {
    if (env.VERCEL_URL) {
      baseUrl = `https://${String(env.VERCEL_URL).trim().replace(/\/+$/, '')}`;
    } else {
      baseUrl = `http://localhost:${port}`;
      if (isVercel || nodeEnv === 'production') {
        console.error('[config] Missing environment variable: BASE_URL (falling back to localhost)');
      }
    }
  }

  let sessionSecret = String(env.SESSION_SECRET || '').trim();
  const adminPasswordRaw = String(env.ADMIN_PASSWORD || '').trim();
  const supabaseUrl = String(env.SUPABASE_URL || '').trim();
  const supabaseSecretKey = String(
    env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || ''
  ).trim();

  const missingEnv = [];

  if (!adminPasswordRaw) {
    missingEnv.push('ADMIN_PASSWORD');
    console.error('[config] Missing required environment variable: ADMIN_PASSWORD');
  }
  if (!sessionSecret) {
    missingEnv.push('SESSION_SECRET');
    console.error('[config] Missing required environment variable: SESSION_SECRET (using ephemeral fallback)');
    sessionSecret = crypto.randomBytes(32).toString('hex');
  }
  if (!supabaseUrl) {
    missingEnv.push('SUPABASE_URL');
    console.error('[config] Missing required environment variable: SUPABASE_URL');
  }
  if (!supabaseSecretKey) {
    missingEnv.push('SUPABASE_SECRET_KEY');
    console.error(
      '[config] Missing required environment variable: SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY)'
    );
  }

  // Accept either a pre-hashed bcrypt string or hash plaintext once at startup
  let adminPasswordHash = null;
  if (adminPasswordRaw) {
    adminPasswordHash = BCRYPT_HASH_REGEX.test(adminPasswordRaw)
      ? adminPasswordRaw
      : bcrypt.hashSync(adminPasswordRaw, 12);
  }

  let cookieSecure;
  if (env.COOKIE_SECURE === 'true') {
    cookieSecure = true;
  } else if (env.COOKIE_SECURE === 'false') {
    cookieSecure = false;
  } else {
    cookieSecure = isVercel || nodeEnv === 'production' || baseUrl.startsWith('https://');
  }

  return {
    port,
    nodeEnv,
    isVercel,
    baseUrl,
    sessionSecret,
    adminPasswordHash,
    supabaseUrl,
    supabaseSecretKey,
    cookieSecure,
    missingEnv,
  };
}

module.exports = { loadConfig };

const bcrypt = require('bcrypt');

const BCRYPT_HASH_REGEX = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;

/**
 * Loads and validates runtime configuration from environment variables or overrides.
 */
function loadConfig(overrides = {}) {
  const env = { ...process.env, ...overrides };

  const port = Number(env.PORT || 3000);
  const nodeEnv = env.NODE_ENV || 'development';
  const baseUrl = String(env.BASE_URL || `http://localhost:${port}`).trim().replace(/\/+$/, '');
  const sessionSecret = String(env.SESSION_SECRET || '').trim();
  const adminPasswordRaw = String(env.ADMIN_PASSWORD || '').trim();
  const supabaseUrl = String(env.SUPABASE_URL || '').trim();
  const supabaseServiceRoleKey = String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

  const missing = [];
  if (!adminPasswordRaw) missing.push('ADMIN_PASSWORD');
  if (!sessionSecret) missing.push('SESSION_SECRET');
  if (!supabaseUrl) missing.push('SUPABASE_URL');
  if (!supabaseServiceRoleKey) missing.push('SUPABASE_SERVICE_ROLE_KEY');

  if (missing.length > 0) {
    throw new Error(`Missing required environment variable(s): ${missing.join(', ')}`);
  }

  // Accept either a pre-hashed bcrypt string or hash plaintext once at startup
  const adminPasswordHash = BCRYPT_HASH_REGEX.test(adminPasswordRaw)
    ? adminPasswordRaw
    : bcrypt.hashSync(adminPasswordRaw, 12);

  let cookieSecure;
  if (env.COOKIE_SECURE === 'true') {
    cookieSecure = true;
  } else if (env.COOKIE_SECURE === 'false') {
    cookieSecure = false;
  } else {
    cookieSecure = nodeEnv === 'production' || baseUrl.startsWith('https://');
  }

  return {
    port,
    nodeEnv,
    baseUrl,
    sessionSecret,
    adminPasswordHash,
    supabaseUrl,
    supabaseServiceRoleKey,
    cookieSecure,
  };
}

module.exports = { loadConfig };

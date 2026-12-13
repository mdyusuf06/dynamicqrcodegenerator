const { createClient } = require('@supabase/supabase-js');

/**
 * Creates a server-only Supabase client using SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY).
 * Returns null if credentials are missing so serverless startup never crashes.
 */
function createSupabaseClient(supabaseUrl, supabaseSecretKey) {
  if (!supabaseUrl || !supabaseSecretKey) {
    return null;
  }
  return createClient(supabaseUrl, supabaseSecretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

/**
 * Lazily instantiates and caches the Supabase client on first DB access
 * instead of at module import time.
 */
function createLazySupabaseClient(supabaseUrl, supabaseSecretKey) {
  let cachedClient = undefined;

  return {
    getClient() {
      if (cachedClient === undefined) {
        cachedClient = createSupabaseClient(supabaseUrl, supabaseSecretKey);
      }
      return cachedClient;
    },
  };
}

module.exports = {
  createSupabaseClient,
  createLazySupabaseClient,
};

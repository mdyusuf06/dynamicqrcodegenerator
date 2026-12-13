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

module.exports = { createSupabaseClient };

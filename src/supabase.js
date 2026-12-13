const { createClient } = require('@supabase/supabase-js');

/**
 * Creates a server-only Supabase client using the Service Role key.
 * Never expose this client or key to frontend code.
 */
function createSupabaseClient(supabaseUrl, serviceRoleKey) {
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

module.exports = { createSupabaseClient };

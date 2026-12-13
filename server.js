require('dotenv').config();

const { loadConfig } = require('./src/config');
const { createSupabaseClient } = require('./src/supabase');
const { createCodesRepo } = require('./src/db/codesRepo');
const { createApp } = require('./src/app');

function startServer() {
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    console.error(`Configuration error: ${err.message}`);
    console.error('Copy .env.example to .env and fill in SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ADMIN_PASSWORD, and SESSION_SECRET.');
    process.exit(1);
  }

  const supabase = createSupabaseClient(config.supabaseUrl, config.supabaseServiceRoleKey);
  const codesRepo = createCodesRepo(supabase);
  const app = createApp({ config, codesRepo });

  app.listen(config.port, () => {
    console.log(`Dynamic QR Code Manager running on port ${config.port} (${config.baseUrl})`);
  });
}

startServer();

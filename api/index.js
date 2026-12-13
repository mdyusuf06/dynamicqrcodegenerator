require('dotenv').config();

const { loadConfig } = require('../src/config');
const { createSupabaseClient } = require('../src/supabase');
const { createCodesRepo } = require('../src/db/codesRepo');
const { createApp } = require('../src/app');

const config = loadConfig();
const supabase = createSupabaseClient(config.supabaseUrl, config.supabaseSecretKey);
const codesRepo = createCodesRepo(supabase);
const app = createApp({ config, codesRepo });

if (!process.env.VERCEL) {
  app.listen(config.port, () => {
    console.log(`Dynamic QR Code Manager running on port ${config.port} (${config.baseUrl})`);
  });
}

module.exports = app;

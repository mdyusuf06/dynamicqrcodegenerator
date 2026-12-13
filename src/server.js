const app = require('./app');

const port = Number(process.env.PORT || 3000);
const baseUrl = String(process.env.BASE_URL || `http://localhost:${port}`).trim().replace(/\/+$/, '');

if (!process.env.VERCEL) {
  app.listen(port, () => {
    console.log(`Dynamic QR Code Manager running on port ${port} (${baseUrl})`);
  });
}

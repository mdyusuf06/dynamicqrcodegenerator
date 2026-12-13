const QRCode = require('qrcode');
const sharp = require('sharp');
const { formatCodeNumber, escapeHtml } = require('./qr');

function buildQrModulesPath(qrUrl, margin = 4) {
  const qr = QRCode.create(qrUrl, { errorCorrectionLevel: 'M' });
  const size = qr.modules.size;
  const data = qr.modules.data;
  const totalModules = size + margin * 2;

  let d = '';
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (data[r * size + c]) {
        d += `M${c + margin} ${r + margin}h1v1h-1z`;
      }
    }
  }

  return { d, totalModules };
}

/**
 * Generates a vector QR SVG with a quiet-zone margin and a single centered #number
 * <text> label underneath on a white background.
 */
function generateLabeledQrSvg({ qrUrl, number, width = 400 }) {
  const numLabel = formatCodeNumber(number);
  const { d, totalModules } = buildQrModulesPath(qrUrl, 4);

  const fontSize = Math.round(width * 0.06); // ~6% of QR width
  const labelBandHeight = Math.round(width * 0.09);
  const totalHeight = width + labelBandHeight;
  const qrScale = width / totalModules;
  const textY = width + Math.round(fontSize * 0.45);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${totalHeight}" width="${width}" height="${totalHeight}">
  <rect width="${width}" height="${totalHeight}" fill="#ffffff"/>
  <g transform="scale(${qrScale})">
    <path d="${d}" fill="#000000" shape-rendering="crispEdges"/>
  </g>
  <text x="${width / 2}" y="${textY}" text-anchor="middle" font-family="Inter, Arial, Helvetica, sans-serif" font-weight="600" font-size="${fontSize}" fill="#111">${escapeHtml(numLabel)}</text>
</svg>`;
}

/**
 * Rasterizes the labeled SVG at high resolution (>= 1000px wide) using sharp
 * so both QR modules and label text remain crisp.
 */
async function generateLabeledQrPng({ qrUrl, number, width = 1200 }) {
  const targetWidth = Math.max(1000, width);
  const svg = generateLabeledQrSvg({ qrUrl, number, width: targetWidth });
  return sharp(Buffer.from(svg)).png().toBuffer();
}

module.exports = {
  generateLabeledQrSvg,
  generateLabeledQrPng,
};

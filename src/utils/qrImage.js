const fs = require('fs');
const path = require('path');
const QRCode = require('qrcode');
const sharp = require('sharp');
const opentype = require('opentype.js');
const { formatCodeNumber } = require('./qr');

const FONT_PATH = path.join(__dirname, '../../assets/fonts/Roboto-Bold.ttf');
let cachedFont = null;

function getFont() {
  if (!cachedFont) {
    const buf = fs.readFileSync(FONT_PATH);
    cachedFont = opentype.parse(
      buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
    );
  }
  return cachedFont;
}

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
 * Generates a pure vector QR SVG with a quiet-zone margin and a single centered
 * #number label converted to vector <path> via opentype.js (no SVG <text>).
 */
function generateLabeledQrSvg({ qrUrl, number, width = 400 }) {
  const numLabel = formatCodeNumber(number);
  const { d, totalModules } = buildQrModulesPath(qrUrl, 4);

  const fontSize = Math.round(width * 0.07); // ~7% of QR width
  const gap = Math.round(width * 0.015);
  const bottomPadding = Math.round(width * 0.06);

  const font = getFont();
  const measurePath = font.getPath(numLabel, 0, 0, fontSize);
  const bbox = measurePath.getBoundingBox();
  const textWidth = bbox.x2 - bbox.x1;
  const textHeight = bbox.y2 - bbox.y1;

  const x = (width - textWidth) / 2 - bbox.x1;
  const y = width + gap - bbox.y1;
  const totalHeight = Math.ceil(width + gap + textHeight + bottomPadding);

  const labelPath = font.getPath(numLabel, x, y, fontSize);
  labelPath.fill = '#111';
  const labelPathSvg = labelPath.toSVG(2);

  const qrScale = width / totalModules;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${totalHeight}" width="${width}" height="${totalHeight}">
  <rect width="${width}" height="${totalHeight}" fill="#ffffff"/>
  <g transform="scale(${qrScale})">
    <path d="${d}" fill="#000000" shape-rendering="crispEdges"/>
  </g>
  ${labelPathSvg}
</svg>`;
}

/**
 * Rasterizes the pure path-based SVG at high resolution (>= 1000px wide) using sharp.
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

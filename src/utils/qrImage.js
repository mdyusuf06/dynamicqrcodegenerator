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

  return { d, size, margin, totalModules };
}

/**
 * Generates a pure vector QR SVG with equal 4-module quiet-zone padding around
 * top/left/right and below the #number label, with a ~3% gap below the QR modules.
 */
function generateLabeledQrSvg({ qrUrl, number, width = 400 }) {
  const numLabel = formatCodeNumber(number);
  const { d, size, margin, totalModules } = buildQrModulesPath(qrUrl, 4);

  const qrScale = width / totalModules;
  const sidePadding = margin * qrScale;
  const qrBottomY = (margin + size) * qrScale;

  const gap = Math.round(width * 0.03); // ~3% of QR width
  const fontSize = Math.round(width * 0.07); // ~7% of QR width
  const bottomPadding = sidePadding;

  const font = getFont();
  const measurePath = font.getPath(numLabel, 0, 0, fontSize);
  const bbox = measurePath.getBoundingBox();
  const textWidth = bbox.x2 - bbox.x1;
  const textHeight = bbox.y2 - bbox.y1;

  const x = (width - textWidth) / 2 - bbox.x1;
  const y = qrBottomY + gap - bbox.y1;
  const totalHeight = Math.ceil(qrBottomY + gap + textHeight + bottomPadding);

  const labelPath = font.getPath(numLabel, x, y, fontSize);
  labelPath.fill = '#111';
  const labelPathSvg = labelPath.toSVG(2);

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

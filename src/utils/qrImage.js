const QRCode = require('qrcode');
const sharp = require('sharp');
const { formatCodeNumber, escapeHtml } = require('./qr');

/**
 * Compact 5x7 bitmap font for crisp, font-independent PNG rendering on any OS (Windows & Vercel Linux).
 * Covers '#', '-', '0'-'9', 'A'-'Z', and 'a'-'z'.
 */
const FONT_5X7 = {
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
  '#': ['01010', '01010', '11111', '01010', '11111', '01010', '01010'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11100', '10010', '10001', '10001', '10001', '10010', '11100'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01110', '10001', '10000', '01110', '00001', '10001', '01110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  a: ['00000', '00000', '01110', '00001', '01111', '10001', '01111'],
  b: ['10000', '10000', '11110', '10001', '10001', '10001', '11110'],
  c: ['00000', '00000', '01110', '10001', '10000', '10001', '01110'],
  d: ['00001', '00001', '01111', '10001', '10001', '10001', '01111'],
  e: ['00000', '00000', '01110', '10001', '11111', '10000', '01110'],
  f: ['00110', '01001', '01000', '11100', '01000', '01000', '01000'],
  g: ['00000', '01111', '10001', '10001', '01111', '00001', '01110'],
  h: ['10000', '10000', '11110', '10001', '10001', '10001', '10001'],
  i: ['00100', '00000', '01100', '00100', '00100', '00100', '01110'],
  j: ['00010', '00000', '00110', '00010', '00010', '10010', '01100'],
  k: ['10000', '10000', '10010', '10100', '11000', '10100', '10010'],
  l: ['01100', '00100', '00100', '00100', '00100', '00100', '01110'],
  m: ['00000', '00000', '11010', '10101', '10101', '10001', '10001'],
  n: ['00000', '00000', '11110', '10001', '10001', '10001', '10001'],
  o: ['00000', '00000', '01110', '10001', '10001', '10001', '01110'],
  p: ['00000', '11110', '10001', '10001', '11110', '10000', '10000'],
  q: ['00000', '01111', '10001', '10001', '01111', '00001', '00001'],
  r: ['00000', '00000', '10110', '11001', '10000', '10000', '10000'],
  s: ['00000', '00000', '01111', '10000', '01110', '00001', '11110'],
  t: ['01000', '01000', '11100', '01000', '01000', '01001', '00110'],
  u: ['00000', '00000', '10001', '10001', '10001', '10011', '01101'],
  v: ['00000', '00000', '10001', '10001', '10001', '01010', '00100'],
  w: ['00000', '00000', '10001', '10001', '10101', '10101', '01010'],
  x: ['00000', '00000', '10001', '01010', '00100', '01010', '10001'],
  y: ['00000', '10001', '10001', '01111', '00001', '10001', '01110'],
  z: ['00000', '00000', '11111', '00010', '00100', '01000', '11111'],
};

function textToSvgPath({ text, centerX, topY, scale, fill }) {
  const chars = String(text || '').split('');
  const charW = 5 * scale;
  const gap = 2 * scale;
  const totalW = chars.length > 0 ? chars.length * charW + (chars.length - 1) * gap : 0;
  let cursorX = Math.round(centerX - totalW / 2);

  let d = '';
  for (const ch of chars) {
    const glyph = FONT_5X7[ch] || FONT_5X7[' '];
    for (let row = 0; row < glyph.length; row++) {
      const line = glyph[row];
      for (let col = 0; col < line.length; col++) {
        if (line[col] === '1') {
          const x = cursorX + col * scale;
          const y = topY + row * scale;
          d += `M${x} ${y}h${scale}v${scale}h-${scale}z`;
        }
      }
    }
    cursorX += charW + gap;
  }

  return `<path d="${d}" fill="${fill}"/>`;
}

function buildQrModulesPath(qrUrl, margin = 2) {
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
 * Generates an SVG containing the QR code plus #number and short ID as <text> elements underneath.
 */
function generateLabeledQrSvg({ qrUrl, number, id, width = 400 }) {
  const numLabel = formatCodeNumber(number);
  const { d, totalModules } = buildQrModulesPath(qrUrl, 2);

  const labelHeight = Math.round(width * 0.24);
  const totalHeight = width + labelHeight;
  const qrScale = width / totalModules;

  const numFontSize = Math.round(width * 0.085);
  const idFontSize = Math.round(width * 0.048);
  const numY = width + Math.round(labelHeight * 0.36);
  const idY = width + Math.round(labelHeight * 0.78);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${totalHeight}" width="${width}" height="${totalHeight}" shape-rendering="crispEdges">
  <rect width="${width}" height="${totalHeight}" fill="#ffffff"/>
  <g transform="scale(${qrScale})">
    <path d="${d}" fill="#000000"/>
  </g>
  <text x="${width / 2}" y="${numY}" text-anchor="middle" font-family="system-ui, -apple-system, Segoe UI, Roboto, sans-serif" font-size="${numFontSize}" font-weight="800" fill="#0f172a">${escapeHtml(numLabel)}</text>
  <text x="${width / 2}" y="${idY}" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="${idFontSize}" font-weight="600" fill="#475569">${escapeHtml(id)}</text>
</svg>`;
}

/**
 * Generates a PNG buffer by rendering the QR code and compositing crisp #number + short ID
 * labels underneath onto a white canvas using sharp.
 */
async function generateLabeledQrPng({ qrUrl, number, id, width = 512 }) {
  const numLabel = formatCodeNumber(number);
  const qrBuffer = await QRCode.toBuffer(qrUrl, {
    type: 'png',
    width,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#000000',
      light: '#ffffff',
    },
  });

  const labelHeight = 112;
  const numScale = 6; // 6 * 7 = 42px tall
  const idScale = 3;  // 3 * 7 = 21px tall

  const labelSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${labelHeight}" viewBox="0 0 ${width} ${labelHeight}">
  <rect width="${width}" height="${labelHeight}" fill="#ffffff"/>
  ${textToSvgPath({ text: numLabel, centerX: width / 2, topY: 10, scale: numScale, fill: '#0f172a' })}
  ${textToSvgPath({ text: id, centerX: width / 2, topY: 66, scale: idScale, fill: '#475569' })}
</svg>`;

  return sharp(qrBuffer)
    .extend({
      bottom: labelHeight,
      background: '#ffffff',
    })
    .composite([{ input: Buffer.from(labelSvg), top: width, left: 0 }])
    .png()
    .toBuffer();
}

module.exports = {
  generateLabeledQrSvg,
  generateLabeledQrPng,
};

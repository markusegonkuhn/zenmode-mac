/**
 * Erzeugt PNG-Icons für die Chrome-Erweiterung (Store + manifest).
 * Ausführung: node scripts/generate-extension-icons.js
 */
const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');

const OUT_DIR = path.join(__dirname, '..', 'browser-extension', 'icons');
const STORE_ASSETS_DIR = path.join(
  __dirname,
  '..',
  'browser-extension',
  'store-assets'
);

const BG = { r: 0x1c, g: 0x1c, b: 0x1e };
const ACCENT = { r: 0x64, g: 0xd2, b: 0xff };

function drawIcon(size) {
  const png = new PNG({ width: size, height: size });
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  const rMax = size * 0.38;

  function inZ(px, py) {
    const m = size * 0.2;
    const th = Math.max(2, size * 0.1);
    if (px < m || px >= size - m || py < m || py >= size - m) return false;
    const w = size - 2 * m;
    if (py >= m && py < m + th && px >= m && px < m + w) return true;
    if (py >= size - m - th && py < size - m && px >= m && px < m + w)
      return true;
    const x1 = m;
    const y1 = m + th;
    const x2 = m + w - th * 0.3;
    const y2 = size - m - th;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const t = th * 0.55;
    const vx = px - x1;
    const vy = py - y1;
    const dist = Math.abs(vx * nx + vy * ny);
    const along = vx * (dx / len) + vy * (dy / len);
    return along >= -t && along <= len + t && dist < t;
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (size * y + x) << 2;
      const dist = Math.hypot(x - cx, y - cy);
      let r = BG.r;
      let g = BG.g;
      let b = BG.b;
      if (dist < rMax) {
        const t = dist / rMax;
        r = Math.round(BG.r + (ACCENT.r - BG.r) * (1 - t) * 0.35);
        g = Math.round(BG.g + (ACCENT.g - BG.g) * (1 - t) * 0.35);
        b = Math.round(BG.b + (ACCENT.b - BG.b) * (1 - t) * 0.35);
      }
      if (inZ(x, y)) {
        r = Math.min(255, r + 55);
        g = Math.min(255, g + 55);
        b = Math.min(255, b + 55);
      }
      png.data[i] = r;
      png.data[i + 1] = g;
      png.data[i + 2] = b;
      png.data[i + 3] = 255;
    }
  }

  return PNG.sync.write(png);
}

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const size of [16, 48, 128]) {
    const buf = drawIcon(size);
    const file = path.join(OUT_DIR, `icon${size}.png`);
    fs.writeFileSync(file, buf);
    console.log('Wrote', file);
    if (size === 128) {
      fs.mkdirSync(STORE_ASSETS_DIR, { recursive: true });
      const haendler = path.join(STORE_ASSETS_DIR, 'haendler-128x128.png');
      fs.writeFileSync(haendler, buf);
      console.log('Wrote', haendler);
    }
  }
}

main();

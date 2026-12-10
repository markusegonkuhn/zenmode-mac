/**
 * Chrome Web Store: Promo-Grafik 640×400 px (PNG).
 * Ausführung: node scripts/generate-store-tile-640x400.js
 */
const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');

const W = 640;
const H = 400;
const OUT = path.join(
  __dirname,
  '..',
  'browser-extension',
  'store-assets',
  'promo-640x400.png'
);

const BG = { r: 0x1c, g: 0x1c, b: 0x1e };
const ACCENT = { r: 0x64, g: 0xd2, b: 0xff };

function inZ(px, py, size) {
  const m = size * 0.2;
  const th = Math.max(2, size * 0.1);
  if (px < m || px >= size - m || py < m || py >= size - m) return false;
  const w = size - 2 * m;
  if (py >= m && py < m + th && px >= m && px < m + w) return true;
  if (py >= size - m - th && py < size - m && px >= m && px < m + w) return true;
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

function logoPixel(lx, ly, logoSize) {
  const cx = (logoSize - 1) / 2;
  const cy = (logoSize - 1) / 2;
  const rMax = logoSize * 0.38;
  const dist = Math.hypot(lx - cx, ly - cy);
  let r = BG.r;
  let g = BG.g;
  let b = BG.b;
  if (dist < rMax) {
    const t = dist / rMax;
    r = Math.round(BG.r + (ACCENT.r - BG.r) * (1 - t) * 0.35);
    g = Math.round(BG.g + (ACCENT.g - BG.g) * (1 - t) * 0.35);
    b = Math.round(BG.b + (ACCENT.b - BG.b) * (1 - t) * 0.35);
  }
  if (inZ(lx, ly, logoSize)) {
    r = Math.min(255, r + 55);
    g = Math.min(255, g + 55);
    b = Math.min(255, b + 55);
  }
  return { r, g, b, a: 255 };
}

function main() {
  const png = new PNG({ width: W, height: H });
  const logoSize = 280;
  const ox = Math.round((W - logoSize) / 2);
  const oy = Math.round((H - logoSize) / 2);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (W * y + x) << 2;
      const gx = x / (W - 1);
      const gy = y / (H - 1);
      let br = Math.round(BG.r + 18 * (1 - gx * 0.5) * (1 - gy * 0.3));
      let bg = Math.round(BG.g + 18 * (1 - gx * 0.5) * (1 - gy * 0.3));
      let bb = Math.round(BG.b + 22 * (1 - gx * 0.5) * (1 - gy * 0.3));

      const lx = x - ox;
      const ly = y - oy;
      if (lx >= 0 && lx < logoSize && ly >= 0 && ly < logoSize) {
        const p = logoPixel(lx, ly, logoSize);
        const edge = Math.min(
          lx,
          ly,
          logoSize - 1 - lx,
          logoSize - 1 - ly
        );
        const blend = Math.min(1, edge / 24);
        png.data[i] = Math.round(br * (1 - blend) + p.r * blend);
        png.data[i + 1] = Math.round(bg * (1 - blend) + p.g * blend);
        png.data[i + 2] = Math.round(bb * (1 - blend) + p.b * blend);
      } else {
        const vx = (x - W * 0.5) / W;
        const vy = (y - H * 0.5) / H;
        const v = Math.min(1, Math.hypot(vx, vy) * 1.15);
        png.data[i] = Math.round(br * (1 - v * 0.25));
        png.data[i + 1] = Math.round(bg * (1 - v * 0.25));
        png.data[i + 2] = Math.round(bb * (1 - v * 0.25));
      }
      png.data[i + 3] = 255;
    }
  }

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, PNG.sync.write(png));
  console.log('Wrote', OUT);
}

main();

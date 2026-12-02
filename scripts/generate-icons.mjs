#!/usr/bin/env node
/**
 * Dependency-free PWA icon generator.
 * Rasterises the MIZAN mark at 4x and encodes RGBA PNGs with zlib.
 * Run: npm run icons
 */
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";

const SS = 4; // supersampling factor

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => Math.min(1, Math.max(0, v));

function insideRoundedRect(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

function insidePolygon(x, y, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const M_MARK = [
  [0.3, 0.74],
  [0.3, 0.27],
  [0.41, 0.27],
  [0.5, 0.415],
  [0.59, 0.27],
  [0.7, 0.27],
  [0.7, 0.74],
  [0.58, 0.74],
  [0.58, 0.475],
  [0.5, 0.6],
  [0.42, 0.475],
  [0.42, 0.74],
];

function drawIcon(size, { maskable = false } = {}) {
  const W = size * SS;
  const H = size * SS;
  const pixels = Buffer.alloc(W * H * 4);

  // MIZAN palette
  const gTop = [0x3d, 0xf0, 0xbe];
  const gBottom = [0x0b, 0x9c, 0x78];
  const ink = [0x04, 0x18, 0x12];
  const canvas = [0x06, 0x09, 0x0e];

  const radius = maskable ? 0 : 0.235 * W;

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const index = (y * W + x) * 4;
      const nx = x / W;
      const ny = y / H;

      const inside = maskable
        ? insideRoundedRect(x, y, 0, 0, W, H, 0)
        : insideRoundedRect(x, y, 0, 0, W - 1, H - 1, radius);

      if (!inside) {
        pixels[index] = 0;
        pixels[index + 1] = 0;
        pixels[index + 2] = 0;
        pixels[index + 3] = 0;
        continue;
      }

      // Deep canvas base with a diagonal jade gradient panel.
      const t = clamp01((nx * 0.55 + ny * 0.75) * 1.15);
      let r = lerp(0x07, 0x0d, t);
      let g = lerp(0x14, 0x24, t);
      let b = lerp(0x12, 0x1f, t);

      // Glow behind the mark.
      const glow = Math.max(0, 1 - Math.hypot(nx - 0.38, ny - 0.28) / 0.62);
      const glowStrength = glow ** 2 * 0.55;
      r = lerp(r, gTop[0], glowStrength);
      g = lerp(g, gTop[1], glowStrength);
      b = lerp(b, gTop[2], glowStrength);

      // Panel: rounded jade tile inset, holding the dark M.
      const inset = maskable ? 0.235 : 0.155;
      const panel = insideRoundedRect(
        nx,
        ny,
        inset,
        inset,
        1 - inset,
        1 - inset,
        maskable ? 0.16 : 0.185,
      );

      if (panel) {
        const pt = clamp01((nx + ny) / 2);
        r = lerp(gTop[0], gBottom[0], pt);
        g = lerp(gTop[1], gBottom[1], pt);
        b = lerp(gTop[2], gBottom[2], pt);
        // soft top-left sheen
        const sheen = Math.max(0, 1 - Math.hypot(nx - inset, ny - inset) / 0.5);
        r = lerp(r, 0xff, sheen * sheen * 0.22);
        g = lerp(g, 0xff, sheen * sheen * 0.16);
        b = lerp(b, 0xff, sheen * sheen * 0.18);

        const scale = maskable ? 0.62 : 0.72;
        const offset = (1 - scale) / 2;
        const mx = (nx - offset) / scale;
        const my = (ny - offset) / scale;
        if (mx >= 0 && mx <= 1 && my >= 0 && my <= 1 && insidePolygon(mx, my, M_MARK)) {
          r = ink[0];
          g = ink[1];
          b = ink[2];
        }
      }

      // subtle vignette
      const vignette = Math.max(0, Math.hypot(nx - 0.5, ny - 0.5) - 0.55) * 0.55;
      r = lerp(r, canvas[0], vignette);
      g = lerp(g, canvas[1], vignette);
      b = lerp(b, canvas[2], vignette);

      pixels[index] = Math.round(r);
      pixels[index + 1] = Math.round(g);
      pixels[index + 2] = Math.round(b);
      pixels[index + 3] = 255;
    }
  }

  // Downsample with box averaging (anti-aliasing).
  const out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const i = ((y * SS + sy) * W + (x * SS + sx)) * 4;
          const alpha = pixels[i + 3] / 255;
          r += pixels[i] * alpha;
          g += pixels[i + 1] * alpha;
          b += pixels[i + 2] * alpha;
          a += pixels[i + 3];
        }
      }
      const count = SS * SS;
      const o = (y * size + x) * 4;
      const alpha = a / count;
      const norm = Math.max(alpha / 255, 0.0001) * count;
      out[o] = Math.round(r / norm);
      out[o + 1] = Math.round(g / norm);
      out[o + 2] = Math.round(b / norm);
      out[o + 3] = Math.round(alpha);
    }
  }

  return encodePng(size, size, out);
}

mkdirSync("public/icons", { recursive: true });

const jobs = [
  ["public/icons/icon-192.png", 192, {}],
  ["public/icons/icon-512.png", 512, {}],
  ["public/icons/icon-maskable-512.png", 512, { maskable: true }],
  ["public/icons/apple-touch-icon.png", 180, {}],
];

for (const [path, size, options] of jobs) {
  writeFileSync(path, drawIcon(size, options));
  console.log(`wrote ${path}`);
}

writeFileSync("app/icon.png", drawIcon(64));
console.log("wrote app/icon.png");

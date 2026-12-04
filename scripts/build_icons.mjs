// P0-a: generic map-pin icon set, drawn from plain geometry (no letters, so it outlives any rename).
// Parchment ground (--bg-parchment) + vermilion pin (--vermilion) with a parchment hole and a soft ink shadow.
//   favicon.ico                    16 + 32 + 48 px, 32-bit DIB entries (widest browser / crawler support)
//   img/brand/icon-192.png         192 px, rounded parchment tile, transparent corners
//   img/brand/apple-touch-icon.png 180 px, full-bleed opaque square (iOS masks the corners itself)
// No dependencies: shapes are supersampled (8 x 8 per pixel) and encoded with node:zlib.
// Usage: node scripts/build_icons.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const PARCHMENT = [0xf3, 0xee, 0xe4];
const VERMILION = [0xb5, 0x45, 0x2f];
const INK = [0x2b, 0x26, 0x22];

// Unit square, y down. Pin = head circle + the cone of its two tangents from the tip.
const PIN = { cx: 0.5, cy: 0.4, r: 0.25, tipY: 0.885 };
const HOLE_R = 0.095;
const SHADOW = { cx: 0.5, cy: 0.89, rx: 0.17, ry: 0.045, alpha: 0.22 };
const TILE_RADIUS = 0.22;
const SS = 8;

const theta = Math.acos(PIN.r / (PIN.tipY - PIN.cy));
const TAN_Y = PIN.cy + PIN.r * Math.cos(theta);
const TAN_HALF_W = PIN.r * Math.sin(theta);

function inPin(x, y) {
  const dx = x - PIN.cx;
  const dy = y - PIN.cy;
  if (dx * dx + dy * dy <= PIN.r * PIN.r) return true;
  if (y < TAN_Y || y > PIN.tipY) return false;
  return Math.abs(dx) <= ((PIN.tipY - y) / (PIN.tipY - TAN_Y)) * TAN_HALF_W;
}

function inHole(x, y) {
  const dx = x - PIN.cx;
  const dy = y - PIN.cy;
  return dx * dx + dy * dy <= HOLE_R * HOLE_R;
}

function inShadow(x, y) {
  const dx = (x - SHADOW.cx) / SHADOW.rx;
  const dy = (y - SHADOW.cy) / SHADOW.ry;
  return dx * dx + dy * dy <= 1;
}

function inTile(x, y, radius) {
  if (radius <= 0) return x >= 0 && x <= 1 && y >= 0 && y <= 1;
  const qx = Math.max(Math.abs(x - 0.5) - (0.5 - radius), 0);
  const qy = Math.max(Math.abs(y - 0.5) - (0.5 - radius), 0);
  return qx * qx + qy * qy <= radius * radius;
}

/** RGBA (straight alpha), row-major, top-down. */
export function renderIcon(size, { rounded }) {
  const out = Buffer.alloc(size * size * 4);
  const radius = rounded ? TILE_RADIUS : 0;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = (px + (sx + 0.5) / SS) / size;
          const y = (py + (sy + 0.5) / SS) / size;
          // Premultiplied "over" compositing, bottom layer first.
          let cr = 0;
          let cg = 0;
          let cb = 0;
          let ca = 0;
          const over = (col, alpha) => {
            cr = col[0] * alpha + cr * (1 - alpha);
            cg = col[1] * alpha + cg * (1 - alpha);
            cb = col[2] * alpha + cb * (1 - alpha);
            ca = alpha + ca * (1 - alpha);
          };
          if (inTile(x, y, radius)) over(PARCHMENT, 1);
          if (inShadow(x, y) && !inPin(x, y)) over(INK, SHADOW.alpha);
          if (inPin(x, y)) over(inHole(x, y) ? PARCHMENT : VERMILION, 1);
          r += cr;
          g += cg;
          b += cb;
          a += ca;
        }
      }
      const n = SS * SS;
      const i = (py * size + px) * 4;
      const alpha = a / n;
      out[i] = alpha > 0 ? Math.round(r / n / alpha) : 0;
      out[i + 1] = alpha > 0 ? Math.round(g / n / alpha) : 0;
      out[i + 2] = alpha > 0 ? Math.round(b / n / alpha) : 0;
      out[i + 3] = Math.round(alpha * 255);
    }
  }
  return out;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(body) >>> 0);
  return Buffer.concat([len, body, crc]);
}

export function encodePng(size, rgba) {
  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/** One ICO image entry as a 32-bit BITMAPINFOHEADER DIB: bottom-up BGRA rows, then the 1-bit AND mask. */
function encodeDib(size, rgba) {
  const header = Buffer.alloc(40);
  const maskStride = Math.ceil(size / 32) * 4;
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8); // XOR + AND masks
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  header.writeUInt32LE(0, 16); // BI_RGB
  header.writeUInt32LE(size * size * 4 + maskStride * size, 20);
  const pixels = Buffer.alloc(size * size * 4);
  const mask = Buffer.alloc(maskStride * size);
  for (let y = 0; y < size; y++) {
    const src = (size - 1 - y) * size * 4;
    for (let x = 0; x < size; x++) {
      const s = src + x * 4;
      const d = (y * size + x) * 4;
      pixels[d] = rgba[s + 2];
      pixels[d + 1] = rgba[s + 1];
      pixels[d + 2] = rgba[s];
      pixels[d + 3] = rgba[s + 3];
      if (rgba[s + 3] === 0) mask[y * maskStride + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return Buffer.concat([header, pixels, mask]);
}

export function encodeIco(images) {
  const dir = Buffer.alloc(6 + 16 * images.length);
  dir.writeUInt16LE(0, 0);
  dir.writeUInt16LE(1, 2); // icon
  dir.writeUInt16LE(images.length, 4);
  let offset = dir.length;
  const blobs = [];
  images.forEach(({ size, rgba }, i) => {
    const blob = encodeDib(size, rgba);
    const e = 6 + 16 * i;
    dir[e] = size >= 256 ? 0 : size;
    dir[e + 1] = size >= 256 ? 0 : size;
    dir.writeUInt16LE(1, e + 4); // planes
    dir.writeUInt16LE(32, e + 6); // bit count
    dir.writeUInt32LE(blob.length, e + 8);
    dir.writeUInt32LE(offset, e + 12);
    offset += blob.length;
    blobs.push(blob);
  });
  return Buffer.concat([dir, ...blobs]);
}

export const OUTPUTS = {
  'favicon.ico': () => encodeIco([16, 32, 48].map((size) => ({ size, rgba: renderIcon(size, { rounded: true }) }))),
  'img/brand/icon-192.png': () => encodePng(192, renderIcon(192, { rounded: true })),
  'img/brand/apple-touch-icon.png': () => encodePng(180, renderIcon(180, { rounded: false })),
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const [rel, make] of Object.entries(OUTPUTS)) {
    const file = path.join(ROOT, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const buf = make();
    fs.writeFileSync(file, buf);
    console.log(`build_icons: wrote ${rel} (${buf.length} B)`);
  }
}

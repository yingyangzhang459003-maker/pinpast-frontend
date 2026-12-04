// P0-a (SEO stop-the-bleeding): 404.html generated from index.html with noindex, /en redirects, /pages/* noindex
// header, and the letter-free map-pin icon set (favicon.ico 16/32/48 + icon-192 + apple-touch-icon) wired into
// index.html in place of the empty data: icon.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { ROOT } from './_load.mjs';
import { build404, HEADER, NOINDEX } from '../../scripts/build_404.mjs';
import { OUTPUTS } from '../../scripts/build_icons.mjs';

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const bytes = (rel) => fs.readFileSync(path.join(ROOT, rel));
const rules = (rel) => read(rel).split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('#'));

test('404.html = index.html + robots noindex, generated header first, in sync', () => {
  const index = read('index.html');
  const page = read('404.html');
  assert.equal(page, build404(index), '404.html is stale: run node scripts/build_404.mjs');
  const lines = page.split('\n');
  assert.equal(lines[0], HEADER);
  assert.match(lines[1], /^<!doctype html>$/i);
  assert.equal(page.split(NOINDEX).length - 1, 1);
  assert.ok(page.indexOf(NOINDEX) > page.indexOf('<head>') && page.indexOf(NOINDEX) < page.indexOf('</head>'));
  assert.equal(lines.slice(1).filter((l) => !l.includes(NOINDEX)).join('\n'), index);
  assert.ok(!/<meta name="robots"/.test(index), 'index.html itself stays indexable');
  assert.throws(() => build404(page.slice(HEADER.length + 1)), /robots meta/);
});

test('index.html links the icon set instead of data:, and every linked icon exists', () => {
  const index = read('index.html');
  assert.ok(!index.includes('href="data:,"'));
  assert.ok(index.includes('<link rel="icon" href="/favicon.ico" sizes="48x48">'));
  assert.ok(index.includes('<link rel="apple-touch-icon" href="/img/brand/apple-touch-icon.png">'));
  for (const rel of ['favicon.ico', 'img/brand/apple-touch-icon.png', 'img/brand/icon-192.png']) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), rel);
  }
});

test('favicon.ico: 16/32/48 px 32-bit DIB entries, transparent corners, vermilion pin body', () => {
  const ico = bytes('favicon.ico');
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), 3);
  const sizes = [];
  for (let i = 0; i < 3; i++) {
    const e = 6 + 16 * i;
    const size = ico[e];
    const len = ico.readUInt32LE(e + 8);
    const off = ico.readUInt32LE(e + 12);
    sizes.push(size);
    assert.equal(ico.readUInt16LE(e + 6), 32, `bpp ${size}`);
    assert.ok(off + len <= ico.length, `entry ${size} inside file`);
    assert.equal(ico.readUInt32LE(off), 40, 'BITMAPINFOHEADER');
    assert.equal(ico.readInt32LE(off + 4), size);
    assert.equal(ico.readInt32LE(off + 8), size * 2);
    const px = (x, y) => {
      const p = off + 40 + ((size - 1 - y) * size + x) * 4; // bottom-up BGRA
      return { b: ico[p], g: ico[p + 1], r: ico[p + 2], a: ico[p + 3] };
    };
    assert.equal(px(0, 0).a, 0, `corner transparent ${size}`);
    const body = px(Math.floor(size / 2), Math.floor(size * 0.6));
    assert.equal(body.a, 255);
    assert.ok(body.r > 150 && body.g < 110 && body.b < 90, `pin is vermilion at ${size}: ${JSON.stringify(body)}`);
  }
  assert.deepEqual(sizes, [16, 32, 48]);
  assert.ok(OUTPUTS['favicon.ico']().equals(ico), 'favicon.ico matches scripts/build_icons.mjs');
});

function decodePng(buf) {
  assert.deepEqual([...buf.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  let p = 8;
  let w = 0;
  let h = 0;
  const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p);
    const type = buf.toString('ascii', p + 4, p + 8);
    const data = buf.subarray(p + 8, p + 8 + len);
    assert.equal(zlib.crc32(buf.subarray(p + 4, p + 8 + len)) >>> 0, buf.readUInt32BE(p + 8 + len), `crc ${type}`);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      assert.equal(data[8], 8);
      assert.equal(data[9], 6);
    }
    if (type === 'IDAT') idat.push(data);
    p += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const rgba = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    assert.equal(raw[y * (w * 4 + 1)], 0, 'filter 0 rows');
    raw.copy(rgba, y * w * 4, y * (w * 4 + 1) + 1, (y + 1) * (w * 4 + 1));
  }
  return { w, h, rgba };
}

test('icon-192 (rounded tile) and apple-touch-icon (180, opaque) decode and match the generator', () => {
  const icon = decodePng(bytes('img/brand/icon-192.png'));
  assert.deepEqual([icon.w, icon.h], [192, 192]);
  assert.equal(icon.rgba[3], 0, 'icon-192 corner transparent');
  const touch = decodePng(bytes('img/brand/apple-touch-icon.png'));
  assert.deepEqual([touch.w, touch.h], [180, 180]);
  for (let i = 3; i < touch.rgba.length; i += 4) assert.equal(touch.rgba[i], 255, 'apple-touch-icon must be opaque');
  for (const rel of ['img/brand/icon-192.png', 'img/brand/apple-touch-icon.png']) {
    const fresh = decodePng(OUTPUTS[rel]());
    assert.ok(fresh.rgba.equals(decodePng(bytes(rel)).rgba), `${rel} pixels match scripts/build_icons.mjs`);
  }
});

test('_redirects: /en and /en/* 301 to the unprefixed URL; _headers: /pages/* noindex', () => {
  assert.deepEqual(rules('_redirects').map((l) => l.trim().split(/\s+/)), [
    ['/en', '/', '301'],
    ['/en/*', '/:splat', '301'],
  ]);
  assert.deepEqual(rules('_headers').map((l) => l.replace(/\s+$/, '')), ['/pages/*', '  X-Robots-Tag: noindex']);
});

test('the new files are deployed (not excluded by .assetsignore) and robots/sitemap/llms stay Worker-only', () => {
  const ignore = rules('.assetsignore').map((l) => l.trim());
  for (const rel of ['404.html', 'favicon.ico', '_redirects', '_headers', 'img/brand']) {
    assert.ok(!ignore.includes(rel), rel);
  }
  assert.ok(!ignore.some((g) => g === 'img' || g === 'img/*' || g === '*.ico' || g === '*.png'));
  for (const rel of ['robots.txt', 'sitemap.xml', 'llms.txt', 'manifest.webmanifest']) {
    assert.ok(!fs.existsSync(path.join(ROOT, rel)), `${rel} must not be a static file`);
  }
});

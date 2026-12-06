// pkg4: CrazyGames loader ZIP (scripts/build_crazygames_zip.mjs): args, loader shell, ZIP structure, reproducibility.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.resolve(HERE, '../../scripts/build_crazygames_zip.mjs');
const Z = await import(pathToFileURL(SCRIPT).href);
const ORIGIN = 'https://game.example.com';

function runCli(args, cwd) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { cwd: cwd || os.tmpdir(), encoding: 'utf8' });
}

// Minimal reader: EOCD (no comment) -> central directory -> local header -> data.
function readZip(buf) {
  const e = buf.length - 22;
  assert.equal(buf.readUInt32LE(e), 0x06054b50, 'EOCD signature');
  const count = buf.readUInt16LE(e + 10);
  const cdSize = buf.readUInt32LE(e + 12);
  const cdOff = buf.readUInt32LE(e + 16);
  assert.equal(cdOff + cdSize, e, 'central directory ends at EOCD');
  const out = [];
  let p = cdOff;
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(p), 0x02014b50, 'central header signature');
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28);
    const xlen = buf.readUInt16LE(p + 30);
    const clen = buf.readUInt16LE(p + 32);
    const lo = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nlen).toString('utf8');
    assert.equal(buf.readUInt32LE(lo), 0x04034b50, 'local header signature');
    assert.equal(buf.readUInt32LE(lo + 14), crc, 'local CRC matches central CRC');
    const start = lo + 30 + buf.readUInt16LE(lo + 26) + buf.readUInt16LE(lo + 28);
    const body = buf.subarray(start, start + csize);
    const data = method === 8 ? zlib.inflateRawSync(body) : Buffer.from(body);
    assert.equal(data.length, usize, 'uncompressed size');
    out.push({ name, method, crc, data });
    p += 46 + nlen + xlen + clen;
  }
  return { count, entries: out };
}

test('parseArgs: --url is required, https only, origin only; unknown flags rejected', () => {
  const bad = [
    [],
    ['--out', 'x.zip'],
    ['--url'],
    ['--url', 'http://game.example.com'],
    ['--url', 'game.example.com'],
    ['--url', 'https://game.example.com/play'],
    ['--url', 'https://game.example.com/?portal=crazygames'],
    ['--url', 'https://game.example.com#top'],
    ['--url', 'https://user:pw@game.example.com'],
    ['--url', ORIGIN, '--zip'],
  ];
  for (const argv of bad) assert.throws(() => Z.parseArgs(argv), Z.UsageError, JSON.stringify(argv));
  assert.deepEqual(Z.parseArgs(['--url', ORIGIN]), { help: false, url: ORIGIN, out: 'crazygames-build.zip' });
  assert.deepEqual(Z.parseArgs([`--url=${ORIGIN}/`, '--out', 'dist/cg.zip']), { help: false, url: ORIGIN, out: 'dist/cg.zip' });
  assert.equal(Z.parseArgs(['--help']).help, true);
});

test('CLI: bad --url exits 2 with usage; --help exits 0', () => {
  for (const args of [[], ['--url', 'http://game.example.com'], ['--url', `${ORIGIN}/play`]]) {
    const r = runCli(args);
    assert.equal(r.status, 2, JSON.stringify(args));
    assert.match(r.stderr, /Usage:/);
  }
  const h = runCli(['--help']);
  assert.equal(h.status, 0);
  assert.match(h.stdout, /Usage:/);
});

test('loader html: frames ?portal=crazygames full-size; no links, scripts or top.location', () => {
  const html = Z.buildLoaderHtml(ORIGIN);
  assert.ok(html.startsWith('<!doctype html>'));
  assert.match(html, /<html lang="en">/);
  assert.match(html, /<meta name="viewport"/);
  assert.ok(html.includes(`src="${ORIGIN}/?portal=crazygames"`));
  assert.ok(html.includes('allow="autoplay; fullscreen; clipboard-write"'));
  assert.ok(html.includes('referrerpolicy="origin"'));
  assert.match(html, /overflow: hidden/);
  for (const p of ['-webkit-user-select: none', '-moz-user-select: none', '-ms-user-select: none', ' user-select: none']) {
    assert.ok(html.includes(p), p);
  }
  assert.match(html, /<title>[^<]+<\/title>/);
  assert.doesNotMatch(html, /<a\s/i);
  assert.doesNotMatch(html, /<script/i);
  assert.doesNotMatch(html, /top\.location/);
  assert.doesNotMatch(html, /http:\/\//);
  // Only one absolute URL: the framed game origin (the bundle itself has no absolute asset paths).
  assert.deepEqual(html.match(/https:\/\/[^"\s]+/g), [`${ORIGIN}/?portal=crazygames`]);
});

test('zip: valid structure, single index.html, CRC32 matches (deflate and stored)', () => {
  assert.equal(Z.crc32(Buffer.from('123456789')), 0xcbf43926);
  const html = Buffer.from(Z.buildLoaderHtml(ORIGIN), 'utf8');
  for (const method of [8, 0]) {
    const buf = method === 8 ? Z.buildZipBuffer(ORIGIN) : Z.buildZipBuffer(ORIGIN, { method: 0 });
    assert.equal(buf.readUInt32LE(0), 0x04034b50);
    const z = readZip(buf);
    assert.equal(z.count, 1);
    const [e] = z.entries;
    assert.equal(e.name, 'index.html');
    assert.equal(e.method, method);
    assert.deepEqual(e.data, html);
    assert.equal(e.crc, Z.crc32(html));
    if (typeof zlib.crc32 === 'function') assert.equal(e.crc, zlib.crc32(html) >>> 0);
  }
});

test('zip: same input gives byte-identical output; CLI default --out lands in the cwd', () => {
  assert.equal(Buffer.compare(Z.buildZipBuffer(ORIGIN), Z.buildZipBuffer(ORIGIN)), 0);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pkg4-cg-'));
  try {
    const r1 = runCli(['--url', ORIGIN], dir);
    assert.equal(r1.status, 0, r1.stderr);
    const a = fs.readFileSync(path.join(dir, 'crazygames-build.zip'));
    const r2 = runCli(['--url', `${ORIGIN}/`, '--out', 'again.zip'], dir);
    assert.equal(r2.status, 0, r2.stderr);
    const b = fs.readFileSync(path.join(dir, 'again.zip'));
    assert.equal(Buffer.compare(a, b), 0);
    assert.equal(Buffer.compare(a, Z.buildZipBuffer(ORIGIN)), 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

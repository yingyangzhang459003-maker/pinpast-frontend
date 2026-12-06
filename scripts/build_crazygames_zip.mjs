#!/usr/bin/env node
// pkg4: CrazyGames loader ZIP. Zero dependencies (node: built-ins only).
// The uploaded ZIP holds a single index.html (no absolute paths, no scripts, no links) that frames
// <origin>/?portal=crazygames full-size. The game keeps running on our own origin, so /api/* stays
// same-origin inside the frame and no CORS is needed for this route.
//
// Usage: node scripts/build_crazygames_zip.mjs --url https://<host> [--out <file.zip>]
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_OUT = 'crazygames-build.zip';
export const PORTAL_QUERY = '?portal=crazygames';
export const USAGE = [
  'Usage: node scripts/build_crazygames_zip.mjs --url https://<host> [--out <file.zip>]',
  '  --url   https origin that serves the game (origin only: no path, query or hash)',
  `  --out   output zip path, relative to the current directory (default: ${DEFAULT_OUT})`,
  '  --help  show this message',
].join('\n');

export class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

// Accepts "https://host" or "https://host/" only; returns the bare origin.
export function normalizeOrigin(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s) throw new UsageError('--url is required');
  if (/[?#]/.test(s)) throw new UsageError('--url must be an origin only (no query or hash)');
  let u;
  try {
    u = new URL(s);
  } catch {
    throw new UsageError(`--url is not an absolute URL: ${s}`);
  }
  if (u.protocol !== 'https:') throw new UsageError('--url must use https://');
  if (u.username || u.password) throw new UsageError('--url must not carry credentials');
  if (u.pathname !== '/' || u.search || u.hash) throw new UsageError('--url must be an origin only (no path)');
  return u.origin;
}

// argv = process.argv.slice(2). Returns { help, url, out }; throws UsageError on bad input.
export function parseArgs(argv) {
  const args = Array.isArray(argv) ? argv.slice() : [];
  const opts = { help: false, url: null, out: DEFAULT_OUT };
  let rawUrl = null;
  for (let i = 0; i < args.length; i++) {
    const a = String(args[i]);
    if (a === '--help' || a === '-h') {
      opts.help = true;
      continue;
    }
    const m = /^--(url|out)(?:=(.*))?$/.exec(a);
    if (!m) throw new UsageError(`unknown argument: ${a}`);
    let v = m[2];
    if (v === undefined) {
      if (i + 1 >= args.length) throw new UsageError(`--${m[1]} needs a value`);
      v = String(args[++i]);
    }
    if (m[1] === 'url') rawUrl = v;
    else {
      if (!v.trim()) throw new UsageError('--out needs a value');
      opts.out = v;
    }
  }
  if (opts.help) return opts;
  opts.url = normalizeOrigin(rawUrl);
  return opts;
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Page title = brand name from packs/_shared/brand.json (the only place it lives); neutral fallback.
export function loaderTitle() {
  try {
    const b = JSON.parse(fs.readFileSync(path.join(ROOT, 'packs/_shared/brand.json'), 'utf8'));
    if (b && typeof b.name === 'string' && b.name.trim()) return b.name.trim();
  } catch (_) {}
  return 'Loading';
}

export function buildLoaderHtml(url, title = loaderTitle()) {
  const origin = normalizeOrigin(url);
  const t = escapeHtml(title);
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
    `<title>${t}</title>`,
    '<style>',
    'html, body { width: 100%; height: 100%; margin: 0; padding: 0; overflow: hidden; background: #f3eee4; }',
    'body { -webkit-user-select: none; -moz-user-select: none; -ms-user-select: none; user-select: none; }',
    'iframe { display: block; width: 100%; height: 100%; border: 0; }',
    '</style>',
    '</head>',
    '<body>',
    `<iframe id="game" src="${escapeHtml(origin + '/' + PORTAL_QUERY)}" title="${t}" allow="autoplay; fullscreen; clipboard-write" referrerpolicy="origin"></iframe>`,
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Fixed DOS timestamp (1980-01-01 00:00:00) so the same input always gives the same bytes.
const DOS_TIME = 0x0000;
const DOS_DATE = 0x0021;

// entries: [{ name, data: Buffer|string }]; opts.method: 8 = deflate (default), 0 = stored.
export function makeZip(entries, opts = {}) {
  const method = opts.method === 0 ? 0 : 8;
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(String(e.name), 'utf8');
    const data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(String(e.data), 'utf8');
    const body = method === 8 ? zlib.deflateRawSync(data, { level: 9 }) : data;
    const crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4); // version needed
    lh.writeUInt16LE(0, 6); // flags
    lh.writeUInt16LE(method, 8);
    lh.writeUInt16LE(DOS_TIME, 10);
    lh.writeUInt16LE(DOS_DATE, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(body.length, 18);
    lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(name.length, 26);
    lh.writeUInt16LE(0, 28); // extra length
    locals.push(lh, name, body);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE((3 << 8) | 20, 4); // made by: Unix, spec 2.0
    ch.writeUInt16LE(20, 6); // version needed
    ch.writeUInt16LE(0, 8); // flags
    ch.writeUInt16LE(method, 10);
    ch.writeUInt16LE(DOS_TIME, 12);
    ch.writeUInt16LE(DOS_DATE, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(body.length, 20);
    ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(name.length, 28);
    ch.writeUInt16LE(0, 30); // extra length
    ch.writeUInt16LE(0, 32); // comment length
    ch.writeUInt16LE(0, 34); // disk number start
    ch.writeUInt16LE(0, 36); // internal attributes
    ch.writeUInt32LE((0o100644 << 16) >>> 0, 38); // external attributes: regular file, rw-r--r--
    ch.writeUInt32LE(offset, 42);
    centrals.push(ch, name);

    offset += lh.length + name.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4); // this disk
  eocd.writeUInt16LE(0, 6); // disk with central directory
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20); // comment length
  return Buffer.concat([...locals, cd, eocd]);
}

export function buildZipBuffer(url, opts = {}) {
  return makeZip([{ name: 'index.html', data: buildLoaderHtml(url, opts.title) }], opts);
}

export function main(argv, io = { out: process.stdout, err: process.stderr, cwd: process.cwd() }) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    io.err.write(`error: ${e.message}\n${USAGE}\n`);
    return 2;
  }
  if (opts.help) {
    io.out.write(`${USAGE}\n`);
    return 0;
  }
  const zip = buildZipBuffer(opts.url);
  const outPath = path.resolve(io.cwd, opts.out);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, zip);
  const sha = crypto.createHash('sha256').update(zip).digest('hex');
  io.out.write(`wrote ${outPath} (${zip.length} B, sha256 ${sha})\n`);
  io.out.write(`  index.html frames ${opts.url}/${PORTAL_QUERY}\n`);
  return 0;
}

const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) process.exitCode = main(process.argv.slice(2));

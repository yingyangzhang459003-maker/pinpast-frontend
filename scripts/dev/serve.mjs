// Dev server: static files + SPA fallback + contract-shaped mock API (tests/mock/mock_core.js), local only.
// /data/* is served from data/ when the pipeline output exists, otherwise from tests/fixtures/data/.
// usage: node scripts/dev/serve.mjs [--port 4173] [--now 2026-12-01T08:00:00Z]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const arg = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : dflt;
};
const PORT = Number(arg('port', process.env.PORT || 4173));
const NOW = Date.parse(arg('now', '2026-12-01T08:00:00Z')); // fixed dev clock, same as tools/dev.ps1
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ics': 'text/calendar',
  '.webp': 'image/webp', '.mp4': 'video/mp4', '.webm': 'video/webm',
};

const { createMock } = require(path.join(ROOT, 'tests/mock/mock_core.js'));
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const mock = createMock({
  bank: readJson('tests/fixtures/api/bank.json'),
  runs: readJson('tests/fixtures/api/runs.json'),
  hist_seed: readJson('tests/fixtures/api/hist_seed.json').totals,
  pack: readJson('packs/italy/pack.json'),
}, { fixedNow: NOW });

function cookieUid(req) {
  const m = /(?:^|;\s*)pp_uid=([^;]+)/.exec(req.headers.cookie || '');
  return m ? decodeURIComponent(m[1]).split('.')[0] : null;
}

function sendFile(res, file) {
  fs.readFile(file, (err, buf) => {
    if (err) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(buf);
  });
}

function resolveStatic(urlPath) {
  const clean = path.normalize(decodeURIComponent(urlPath)).replace(/^([/\\])+/, '');
  if (clean.startsWith('..')) return null;
  if (clean.startsWith(`data${path.sep}`)) {
    const real = path.join(ROOT, clean);
    if (fs.existsSync(real)) return real;
    return path.join(ROOT, 'tests/fixtures', clean);
  }
  return path.join(ROOT, clean);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname.startsWith('/api/')) {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      let body = {};
      try { body = raw ? JSON.parse(raw) : {}; } catch (_) {
        res.writeHead(400, { 'content-type': TYPES['.json'] });
        res.end(JSON.stringify({ error: { code: 'BAD_REQUEST', message_key: 'err.bad_request' } }));
        return;
      }
      const out = mock.request(req.method, url.pathname + url.search, body, cookieUid(req));
      const headers = { 'content-type': TYPES['.json'], 'cache-control': 'no-store' };
      if (url.pathname === '/api/session' && out.uid) {
        // No Secure flag: plain http on 127.0.0.1 in dev only.
        headers['set-cookie'] = `pp_uid=${out.uid}.mock; HttpOnly; SameSite=Lax; Path=/; Max-Age=34560000`;
      }
      res.writeHead(out.status, headers);
      res.end(JSON.stringify(out.body));
    });
    return;
  }
  const file = resolveStatic(url.pathname);
  if (!file) {
    res.writeHead(400);
    res.end();
    return;
  }
  fs.stat(file, (err, st) => {
    if (!err && st.isFile()) return sendFile(res, file);
    // SPA fallback for route paths (no extension).
    if (!path.extname(url.pathname)) return sendFile(res, path.join(ROOT, 'index.html'));
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('not found');
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`dev server on http://127.0.0.1:${PORT} (mock API, clock ${new Date(NOW).toISOString()})`);
});

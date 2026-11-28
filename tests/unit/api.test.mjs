import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './_load.mjs';

const API = load('js/core/api.js');
// Node ≥21 defines a read-only global navigator; replace it for these tests.
const setNavigator = (v) => Object.defineProperty(globalThis, 'navigator', { value: v, configurable: true, writable: true });
const mem = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
};

test('mock branch is unreachable off localhost, even with ?mock=1 or a stored flag', () => {
  const s = mem();
  s.setItem('pp.mock', '1');
  for (const hostname of ['example.app', '10.0.0.2', '127.0.0.1.evil.test', 'localhost.evil.test']) {
    assert.equal(API.mockRequested({ hostname, search: '?mock=1' }, s), false, hostname);
  }
});

test('?mock=1 on 127.0.0.1 / localhost enables and remembers mock; ?mock=0 clears it', () => {
  const s = mem();
  assert.equal(API.mockRequested({ hostname: '127.0.0.1', search: '?mock=1' }, s), true);
  assert.equal(API.mockRequested({ hostname: 'localhost', search: '' }, s), true);
  assert.equal(API.mockRequested({ hostname: 'localhost', search: '?mock=0' }, s), false);
  assert.equal(API.mockRequested({ hostname: 'localhost', search: '' }, s), false);
});

test('ApiError carries status, code and the contract message_key fallback', () => {
  const e = new API.ApiError(402, 'LOCKED', undefined, { sku: 'pass_italy' });
  assert.equal(e.messageKey, 'err.locked');
  assert.equal(new API.ApiError(0, 'OFFLINE').messageKey, 'err.offline');
  assert.equal(new API.ApiError(409, 'ALREADY_GUESSED').messageKey, 'err.already_played');
  assert.equal(API.buildUrl('/api/daily', { pack: 'italy', d: '2026-12-01', challenge: undefined }), '/api/daily?pack=italy&d=2026-12-01');
});

test('401 NO_SESSION → POST /api/session once, then retry', async () => {
  const calls = [];
  let sessions = 0;
  setNavigator({ onLine: true });
  globalThis.fetch = async (url, init) => {
    calls.push(`${init.method} ${url}`);
    if (url === '/api/session') { sessions++; return { status: 200, json: async () => ({ uid: 'u_x' }) }; }
    if (sessions === 0) return { status: 401, json: async () => ({ error: { code: 'NO_SESSION', message_key: 'err.server' } }) };
    return { status: 200, json: async () => ({ ok: true }) };
  };
  API.mock = false;
  assert.deepEqual(await API.get('/api/account'), { ok: true });
  assert.deepEqual(calls, ['GET /api/account', 'POST /api/session', 'GET /api/account']);
});

test('network failure surfaces as OFFLINE / err.offline', async () => {
  globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
  await assert.rejects(API.get('/api/daily'), (e) => e.code === 'OFFLINE' && e.messageKey === 'err.offline');
  setNavigator({ onLine: false });
  await assert.rejects(API.get('/api/daily'), (e) => e.code === 'OFFLINE');
});

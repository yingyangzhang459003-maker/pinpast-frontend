import test from 'node:test';
import assert from 'node:assert/strict';
import { load, json } from './_load.mjs';

const S = load('js/share.js');
const COPY = load('js/core/copy.js');
const pack = json('packs/italy/pack.json');
const brand = json('packs/_shared/brand.json');
const { createMock } = load('tests/mock/mock_core.js');

test('emoji thresholds follow pack.emoji (first km < lt_km wins, null is the fallback)', () => {
  const cases = [[0, '🟩'], [14.9, '🟩'], [15, '🟨'], [49.9, '🟨'], [50, '🟧'], [149.9, '🟧'], [150, '🟥'], [2000, '🟥']];
  for (const [km, ch] of cases) assert.equal(S.emojiFor(km, pack.emoji), ch, `km=${km}`);
  assert.equal(S.emojiLine([37.4, 120.0, 4.2, 300.9, 61.0], pack.emoji), '🟨🟧🟩🟥🟧');
});

test('server emoji wins and mismatches are warned', () => {
  const orig = console.warn;
  let warned = 0;
  console.warn = () => { warned++; };
  try {
    assert.equal(S.reconcile('🟨🟧', [37.4, 120], pack.emoji), '🟨🟧');
    assert.equal(warned, 0);
    assert.equal(S.reconcile('🟥🟥', [37.4, 120], pack.emoji), '🟥🟥');
    assert.equal(warned, 1);
  } finally {
    console.warn = orig;
  }
});

test('mock server (stand-in for the Worker) and the client agree on emoji for the same kms', () => {
  const mock = createMock({ bank: json('tests/fixtures/api/bank.json'), runs: json('tests/fixtures/api/runs.json'), hist_seed: [], pack }, {});
  const s = mock.request('POST', '/api/session', {}, null);
  let run = mock.request('GET', '/api/daily', {}, s.uid).body;
  let tok = run.token;
  const guesses = [[43.7696, 11.2558], [45.0, 9.0], [44.0, 12.0], [40.0, 15.0], [38.0, 13.0]];
  for (let i = 0; i < 5; i++) {
    const r = mock.request('POST', '/api/guess', { token: tok, idx: i, lat: guesses[i][0], lng: guesses[i][1] }, s.uid).body;
    tok = r.next_token;
  }
  const fin = mock.request('POST', '/api/finish', { token: tok, challenge: null }, s.uid).body;
  assert.equal(S.emojiLine(fin.kms, pack.emoji), fin.emoji);
});

test('share text matches result.share_text_tpl and the challenge URL', () => {
  COPY.load(json('packs/italy/ui-copy.json'), { brand: brand.name, domain: brand.domain });
  const url = S.challengeUrl(brand, 'K7Q2M9XD', false);
  assert.equal(url, `https://${brand.domain}/c/K7Q2M9XD?utm_source=share`);
  assert.equal(S.challengeUrl(brand, 'K7Q2M9XD', true), `${brand.base_url_dev}/c/K7Q2M9XD?utm_source=share`);
  const text = S.shareText(COPY.t, { kindLabel: 'Daily 5', date: '2026-12-01', emoji: '🟨🟧🟩🟥🟨', total: 3412, max: 5000, url });
  assert.equal(text, `${brand.name} Daily 5 2026-12-01\n🟨🟧🟩🟥🟨\n3412/5000\n${url}`);
});

test('share(): Web Share first, clipboard fallback, abort is not retried', async () => {
  let shared = null;
  assert.equal(await S.share({ text: 'x', url: 'u' }, { share: async (p) => { shared = p; } }), 'shared');
  assert.deepEqual(shared, { text: 'x', url: 'u' });
  let copied = null;
  assert.equal(await S.share({ text: 'y' }, { clipboard: { writeText: async (s) => { copied = s; } } }), 'copied');
  assert.equal(copied, 'y');
  const abort = Object.assign(new Error('x'), { name: 'AbortError' });
  assert.equal(await S.share({ text: 'z' }, { share: async () => { throw abort; }, clipboard: { writeText: async () => {} } }), 'failed');
});

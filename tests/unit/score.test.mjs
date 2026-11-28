import test from 'node:test';
import assert from 'node:assert/strict';
import { load, json } from './_load.mjs';

const { scoreLocateKm } = load('js/atlas_quiz.js');
const cases = json('tests/fixtures/score_cases.json');
const pack = json('packs/italy/pack.json');

test('score fixtures (shared with the Worker Vitest): pts = round(1000·e^(−km/150))', () => {
  assert.deepEqual(cases.map((c) => c.km), [0, 15, 50, 150, 500, 1000]);
  for (const c of cases) assert.equal(scoreLocateKm(c.km, pack.score.S_km), c.pts, `km=${c.km}`);
});

test('mock API scores with the same curve and 1-decimal km', () => {
  const { createMock } = load('tests/mock/mock_core.js');
  const bank = json('tests/fixtures/api/bank.json');
  const mock = createMock({ bank, runs: json('tests/fixtures/api/runs.json'), hist_seed: [], pack }, {});
  const s = mock.request('POST', '/api/session', {}, null);
  const run = mock.request('GET', '/api/daily', {}, s.uid).body;
  const r = mock.request('POST', '/api/guess', { token: run.token, idx: 0, lat: 44.0, lng: 11.0 }, s.uid).body;
  assert.equal(r.reveal.km, Math.round(r.reveal.km * 10) / 10);
  assert.equal(r.reveal.pts, scoreLocateKm(r.reveal.km, pack.score.S_km));
});

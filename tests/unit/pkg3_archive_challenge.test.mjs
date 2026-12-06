// pkg3: an old Daily / Countdown challenge link replays the original run (archived) instead of today's run.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { load, ROOT } from './_load.mjs';

const A = load('js/app.js');

test('challengeStartOpts: closed Daily day keeps the original date and the code (archived replay)', () => {
  const f = A.challengeStartOpts;
  assert.deepEqual(f({ kind: 'daily', date: '2026-12-03' }, 'S7ZR76S9', '2026-12-06', '2026-12-06'),
    { kind: 'daily', date: '2026-12-03', challengeCode: 'S7ZR76S9', archived: true });
  assert.deepEqual(f({ kind: 'countdown', run_id: 'countdown:italy:2026-11-20' }, 'ABCDEFGH', '2026-12-06', '2026-12-06'),
    { kind: 'countdown', date: '2026-11-20', challengeCode: 'ABCDEFGH', archived: true });
});

test('challengeStartOpts: open day (±1) is a normal challenge; quest returns null', () => {
  const f = A.challengeStartOpts;
  assert.deepEqual(f({ kind: 'daily', date: '2026-12-05' }, 'S7ZR76S9', '2026-12-06', '2026-12-06'),
    { kind: 'daily', date: '2026-12-05', challengeCode: 'S7ZR76S9', archived: false });
  assert.equal(f({ kind: 'quest', slug: 'italy-warmup' }, 'S7ZR76S9', '2026-12-06', '2026-12-06'), null);
});

test('viewChallenge accept no longer drops the code on a closed day', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  assert.match(src, /challengeStartOpts\(c, code, this\.today\(\), this\.playDate\(\)\)/);
  assert.doesNotMatch(src, /dated\.closed \? null : code/);
});

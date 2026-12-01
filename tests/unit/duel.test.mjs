import test from 'node:test';
import assert from 'node:assert/strict';
import { load, json, ROOT } from './_load.mjs';
import fs from 'node:fs';
import path from 'node:path';

const D = load('js/duel.js');
const en = json('packs/italy/ui-copy.json');
const lookup = (k) => k.split('.').reduce((n, p) => (n == null ? n : n[p]), en);
const t = (k, v = {}) => {
  let s = lookup(k);
  if (typeof s !== 'string' && typeof v.n === 'number') s = lookup(`${k}_${v.n === 1 ? 'one' : 'other'}`);
  assert.equal(typeof s, 'string', `copy key ${k}`);
  return s.replace(/\{([a-z_]+)\}/g, (m, x) => (x in v ? String(v[x]) : m));
};

test('roundVerdict: points decide, km breaks ties, deltas are absolute (km 1 decimal, pts int)', () => {
  assert.deepEqual(D.roundVerdict(12.3, 940, 43.7, 846), { state: 'ahead', km_delta: 31.4, pts_delta: 94 });
  assert.deepEqual(D.roundVerdict(60.2, 700, 42, 790), { state: 'behind', km_delta: 18.2, pts_delta: 90 });
  assert.deepEqual(D.roundVerdict(5, 980, 5, 980), { state: 'tie', km_delta: 0, pts_delta: 0 });
  assert.equal(D.roundVerdict(5.2, 980, 5.6, 980).state, 'ahead');
  assert.equal(D.roundVerdict(5.6, 980, 5.2, 980).state, 'behind');
  assert.equal(D.roundVerdict(0.04, 1000, 0.01, 1000).state, 'tie');
  const v = D.roundVerdict(100.06, 500, 50.01, 700);
  assert.equal(v.km_delta, 50.1);
  assert.ok(Number.isInteger(v.pts_delta));
});

test('isNearMiss: strictly below 35 km (34.9 yes, 35 no)', () => {
  assert.equal(D.NEAR_MISS_KM, 35);
  assert.equal(D.isNearMiss(34.9), true);
  assert.equal(D.isNearMiss(35), false);
  assert.equal(D.isNearMiss(0), true);
  assert.equal(D.isNearMiss('nope'), false);
  assert.equal(D.isNearMiss(null), false);
});

test('pickTaunt: deterministic per (outcome, seed), always one of duel.taunt.1..6 with existing copy', () => {
  const seen = new Set();
  for (const o of ['win', 'lose', 'tie']) {
    for (const seed of ['ABCD1234', 'ZZZZ9999', 'K7M3P9Q2', '', 'X']) {
      const k = D.pickTaunt(o, seed);
      assert.equal(k, D.pickTaunt(o, seed));
      assert.match(k, /^duel\.taunt\.[1-6]$/);
      assert.ok(t(k).length > 10);
      seen.add(k);
    }
  }
  assert.ok(seen.size >= 3, 'taunts spread over the pool');
  for (let i = 1; i <= D.TAUNTS; i++) assert.ok(!/—/.test(t(`duel.taunt.${i}`)));
});

test('buildDuelShare: outcome head, emoji track, per-round km deltas when from_kms known, absolute /c/CODE link', () => {
  const ctx = { t, code: 'K7M3P9Q2', base: 'https://example.test/', youTotal: 3120, fromTotal: 2980, emoji: '🟩🟨🟧🟩🟥', outcome: 'win', youKms: [10, 50.5, 120, 8, 400], fromKms: [20, 40, 120, 30.2, 350] };
  const s = D.buildDuelShare(ctx);
  assert.ok(s.includes('https://example.test/c/K7M3P9Q2'));
  assert.ok(s.includes('🟩🟨🟧🟩🟥'));
  assert.ok(s.startsWith(t('duel.share_win_tpl', { you: 3120, from: 2980 })));
  assert.ok(s.includes(t('duel.share_round_tpl', { i: 1, delta: '-10.0' })));
  assert.ok(s.includes(t('duel.share_round_tpl', { i: 2, delta: '+10.5' })));
  assert.ok(s.includes(t('duel.share_round_tpl', { i: 3, delta: '0.0' })));
  assert.equal(s.split('\n').length, 1 + 1 + 5 + 1);
  const noKms = D.buildDuelShare({ ...ctx, fromKms: undefined, outcome: 'lose' });
  assert.equal(noKms.split('\n').length, 3);
  assert.ok(noKms.includes('/c/K7M3P9Q2'));
  assert.ok(noKms.startsWith(t('duel.share_lose_tpl', { you: 3120, from: 2980 })));
  assert.equal(D.buildDuelShare({ ...ctx, fromKms: [1, 2] }).split('\n').length, 3, 'length mismatch → no round lines');
});

test('V4 CP13 closeGap + buildDuelShare: near-miss head when lost by <= max(1, round(5 % of max)), hint 💡 kept', () => {
  assert.equal(D.closeGap('lose', 4760, 5000, 5000), 240, '250 threshold on a 5000 run');
  assert.equal(D.closeGap('lose', 4750, 5000, 5000), 250);
  assert.equal(D.closeGap('lose', 4749, 5000, 5000), null, '251 is a plain loss');
  assert.equal(D.closeGap('win', 5000, 4990, 5000), null);
  assert.equal(D.closeGap('tie', 10, 10, 5000), null);
  assert.equal(D.closeGap('lose', 9, 10, 10), 1, 'floor of 1 point on a tiny max');
  assert.equal(D.closeGap('lose', 8, 10, 10), null);
  assert.equal(D.closeGap('lose', 1, 2, 0), null, 'no max, no near miss');
  assert.equal(D.closeGap('lose', 'x', 10, 5000), null);
  const ctx = { t, code: 'K7M3P9Q2', base: 'https://example.test', youTotal: 4900, fromTotal: 4980, emoji: '🟩🟩🟨🟩🟩 💡', outcome: 'lose', max: 5000 };
  const s = D.buildDuelShare(ctx);
  assert.ok(s.startsWith(t('duel.share_close_tpl', { gap: 80, you: 4900, from: 4980 })));
  assert.ok(s.includes('🟩🟩🟨🟩🟩 💡'));
  assert.ok(s.endsWith('https://example.test/c/K7M3P9Q2'));
  assert.ok(D.buildDuelShare({ ...ctx, youTotal: 3000 }).startsWith(t('duel.share_lose_tpl', { you: 3000, from: 4980 })));
  assert.ok(D.buildDuelShare({ ...ctx, max: undefined }).startsWith(t('duel.share_lose_tpl', { you: 4900, from: 4980 })));
  for (const lang of ['', '.zh', '.de', '.fr', '.it', '.es']) {
    const tpl = json(`packs/italy/ui-copy${lang}.json`).duel.share_close_tpl;
    assert.equal(typeof tpl, 'string', `share_close_tpl ${lang}`);
    assert.deepEqual([...tpl.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]).sort(), ['from', 'gap', 'you']);
    assert.ok(!/—/.test(tpl));
  }
});

test('ghostFrameBox: bbox grows to include the ghost pin; ignores missing points', () => {
  const guess = { x: 100, y: 200 };
  const ans = { x: 150, y: 260 };
  assert.deepEqual(D.ghostFrameBox([guess, ans]), { x0: 100, y0: 200, x1: 150, y1: 260 });
  assert.deepEqual(D.ghostFrameBox([guess, ans, { x: 40, y: 300 }]), { x0: 40, y0: 200, x1: 150, y1: 300 });
  assert.deepEqual(D.ghostFrameBox([guess, null, { x: NaN, y: 1 }]), { x0: 100, y0: 200, x1: 100, y1: 200 });
  assert.equal(D.ghostFrameBox([]), null);
});

test('inboxSummary: only unseen rows, most unseen first, max 3, with totals', () => {
  const list = {
    total_unseen: 9,
    challenges: [
      { code: 'AAAAAAAA', unseen: 0, wins: 2, losses: 1, ties: 0 },
      { code: 'BBBBBBBB', unseen: 2, wins: 1, losses: 1, ties: 0 },
      { code: 'CCCCCCCC', unseen: 5, wins: 4, losses: 1, ties: 0 },
      { code: 'DDDDDDDD', unseen: 1, wins: 0, losses: 1, ties: 0 },
      { code: 'EEEEEEEE', unseen: 1, wins: 1, losses: 0, ties: 1 },
    ],
  };
  const s = D.inboxSummary(list);
  assert.equal(s.total, 9);
  assert.deepEqual(s.rows.map((r) => r.code), ['CCCCCCCC', 'BBBBBBBB', 'DDDDDDDD']);
  assert.deepEqual(s.rows[0], { code: 'CCCCCCCC', n: 5, wins: 4, losses: 1, ties: 0 });
  assert.deepEqual(D.inboxSummary(null), { total: 0, rows: [] });
  assert.deepEqual(D.inboxSummary({ challenges: 'x' }), { total: 0, rows: [] });
  assert.equal(t('inbox.row_tpl', { code: 'CCCCCCCC', n: 5, wins: 4, losses: 1 }), 'Your challenge CCCCCCCC: 5 new finishes (you beat 4, 1 beat you)');
});

test('landing helpers: proof line hides at 0 opens; podium places with ties; next duel path', () => {
  assert.equal(D.proofLine({ opens: 0, finishes: 0 }), null);
  assert.equal(D.proofLine({}), null);
  assert.deepEqual(D.proofLine({ opens: 4, finishes: 0 }), { key: 'duel.proof_opens_tpl', vars: { opens: 4 } });
  assert.deepEqual(D.proofLine({ opens: 7, finishes: 3 }), { key: 'duel.proof_tpl', vars: { opens: 7, finishes: 3 } });
  assert.deepEqual(D.podium([{ total: 4000 }, { total: 3000 }, { total: 3000 }, { total: 2000 }, { total: 1000 }]), [1, 2, 2, 3, 0]);
  assert.deepEqual(D.podium([]), []);
  assert.equal(D.nextDuelPath(false), '/daily');
  assert.equal(D.nextDuelPath(true), '/q/italy-warmup');
});

test('duel copy: every duel.* / inbox.* key in all six languages, no em dash, placeholders match', () => {
  const flat = (o, p = '', out = {}) => {
    for (const [k, v] of Object.entries(o)) (v && typeof v === 'object' ? flat(v, `${p}${k}.`, out) : (out[`${p}${k}`] = v));
    return out;
  };
  const vars = (s) => [...String(s).matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]).sort().join(',');
  const enFlat = flat({ duel: en.duel, inbox: en.inbox });
  assert.equal(Object.keys(enFlat).length, 29, "V4 CP13 adds duel.share_close_tpl");
  for (const l of ['zh', 'de', 'fr', 'it', 'es']) {
    const d = json(`packs/italy/ui-copy.${l}.json`);
    const f = flat({ duel: d.duel, inbox: d.inbox });
    assert.deepEqual(Object.keys(f).sort(), Object.keys(enFlat).sort(), l);
    for (const [k, v] of Object.entries(f)) {
      assert.ok(!v.includes('—'), `${l} ${k}`);
      assert.equal(vars(v), vars(enFlat[k]), `${l} ${k}`);
    }
  }
  for (const v of Object.values(enFlat)) assert.ok(!v.includes('—'));
});

test('lazy: index.html never references js/duel.js or css/duel.css; both files exist', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(!html.includes('duel.js'));
  assert.ok(!html.includes('duel.css'));
  assert.ok(fs.existsSync(path.join(ROOT, 'js/duel.js')));
  assert.ok(fs.existsSync(path.join(ROOT, 'css/duel.css')));
  const app = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  assert.ok(app.includes("'/js/duel.js'"), 'app.js injects duel.js on demand');
});

test('mock (stand-in for the Worker) speaks the V4 duel contract: ghost after guess, opens/finishes, from_kms, inbox + seen', () => {
  const { createMock } = load('tests/mock/mock_core.js');
  const mock = createMock({ bank: json('tests/fixtures/api/bank.json'), runs: json('tests/fixtures/api/runs.json'), hist_seed: [], pack: json('packs/italy/pack.json') }, {});
  const play = (uid, ch) => {
    let tok = mock.request('GET', `/api/daily${ch ? `?challenge=${ch}` : ''}`, {}, uid).body.token;
    const ghosts = [];
    for (let i = 0; i < 5; i++) {
      const r = mock.request('POST', '/api/guess', { token: tok, idx: i, lat: 42 + i * 0.3 + (ch ? 1 : 0), lng: 12 + i * 0.2 }, uid).body;
      ghosts.push(r.ghost);
      tok = r.next_token;
    }
    return { ghosts, fin: mock.request('POST', '/api/finish', { token: tok, challenge: ch }, uid).body };
  };
  const a = mock.request('POST', '/api/session', {}, null).uid;
  const A = play(a);
  assert.ok(A.ghosts.every((g) => g === undefined), 'no ghost on your own run');
  const code = A.fin.challenge_code;
  const b = mock.request('POST', '/api/session', {}, null).uid;
  const land = mock.request('GET', `/api/c/${code}`, {}, b).body;
  assert.equal(land.opens, 1);
  assert.equal(land.finishes, 0);
  const B = play(b, code);
  assert.ok(B.ghosts.every((g) => Number.isFinite(g.lat) && Number.isFinite(g.km) && Number.isFinite(g.pts)));
  assert.deepEqual(B.fin.challenge_compare.from_kms, A.fin.kms);
  const inbox = mock.request('GET', '/api/me/challenges', {}, a).body;
  assert.equal(inbox.total_unseen, 1);
  assert.equal(D.inboxSummary(inbox).rows[0].code, code);
  mock.request('POST', '/api/me/challenges/seen', { code }, a);
  assert.equal(mock.request('GET', '/api/me/challenges', {}, a).body.total_unseen, 0);
});

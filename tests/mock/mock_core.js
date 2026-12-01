/**
 * Contract-shaped mock of the Worker API (00 §3.4), for frontend development and Playwright runs
 * before the real Worker exists. Used two ways:
 *   - in the browser with ?mock=1 on localhost (state in localStorage, one fake user), and
 *   - in node by scripts/dev/serve.mjs (state in memory, one user per pp_uid cookie).
 * Nothing here is authoritative: tokens are unsigned and the question bank is test data.
 * GPL-3.0 (see LICENSE).
 */
(function (root) {
  'use strict';

  const R_KM = 6371.0088;
  const D2R = Math.PI / 180;
  const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  const DAY = 86400000;

  function haversine(a, b) {
    const dLat = (b.lat - a.lat) * D2R;
    const dLng = (b.lng - a.lng) * D2R;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * D2R) * Math.cos(b.lat * D2R) * Math.sin(dLng / 2) ** 2;
    return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function b64e(obj) {
    const s = JSON.stringify(obj);
    const b = typeof Buffer !== 'undefined' ? Buffer.from(s, 'utf8').toString('base64') : btoa(unescape(encodeURIComponent(s)));
    return b.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64d(str) {
    const b = String(str).replace(/-/g, '+').replace(/_/g, '/');
    const s = typeof Buffer !== 'undefined' ? Buffer.from(b, 'base64').toString('utf8') : decodeURIComponent(escape(atob(b)));
    return JSON.parse(s);
  }
  function rand(n, alphabet) {
    let s = '';
    for (let i = 0; i < n; i++) s += alphabet[Math.floor(Math.random() * alphabet.length)];
    return s;
  }
  const err = (status, code, key, detail) => ({ status, body: { error: { code, message_key: key, detail: detail || undefined } } });
  const ok = (body, status) => ({ status: status || 200, body });

  function createMock(fx, opts) {
    const o = opts || {};
    const bank = new Map(fx.bank.items.map((it) => [it.item_id, it]));
    const pack = fx.pack;
    const fresh = () => ({
      clock: o.fixedNow || null,
      clockSetAt: Date.now(),
      users: {},
      results: {},
      guesses: {},
      hist: {},
      challenges: {},
      reports: {},
      pulled: {},
      purchases: [],
      outbox: [],
      refunds: {},
      profiles: {},
    });
    let st = (o.load && o.load()) || fresh();
    const save = () => o.save && o.save(st);
    // A set clock keeps ticking from the moment it was set (dev clock semantics of POST /api/dev/clock).
    const now = () => (st.clock ? st.clock + (Date.now() - st.clockSetAt) : Date.now());
    const today = () => new Date(now()).toISOString().slice(0, 10);
    const qitem = (id, idx) => {
      const it = bank.get(id);
      return { idx, item_id: it.item_id, year: it.year, clue: it.clue, date_precision: it.date_precision };
    };
    const PROFILE_FIELDS = ['alias_id', 'figurine', 'home_city'];
    const FIGURINE_IDS = ['01', '02', '03', '04', '05', '06'];
    const HOME_CITIES = ['rome', 'florence', 'venice', 'south', 'north'];
    function profileOf(uid) {
      const p = (st.profiles || {})[uid] || {};
      return {
        alias_id: Number.isInteger(p.alias_id) ? p.alias_id : null,
        figurine: FIGURINE_IDS.includes(p.figurine) ? p.figurine : null,
        home_city: HOME_CITIES.includes(p.home_city) ? p.home_city : null,
      };
    }
    // V4 CP17: same shape as Worker profile.ts loadStreak (null when no Daily ever counted).
    function streakOf(u) {
      const s = u && u.streak;
      return s && (s.cur > 0 || s.best > 0)
        ? { cur: s.cur, best: s.best, last_date: s.last || null, shields: s.shields || 0 }
        : null;
    }
    function emojiFor(km) {
      for (const r of pack.emoji) if (r.lt_km === null || km < r.lt_km) return r.char;
      return '';
    }
    function user(uid) {
      if (!st.users[uid]) st.users[uid] = { uid, ent: {}, streak: { cur: 0, best: 0, last: null } };
      return st.users[uid];
    }
    function entitlements(u) {
      const t = now();
      return Object.entries(u.ent)
        .filter(([, e]) => !e.revoked && (e.expires_at === null || e.expires_at > t))
        .map(([sku, e]) => ({ sku, expires_at: e.expires_at }));
    }
    function hasAccess(u, sku) {
      return entitlements(u).some((e) => e.sku === sku || e.sku === 'pro');
    }
    function runDef(rid) {
      const [kind, a, b] = rid.split(':');
      if (kind === 'daily') return { rid, kind, pack: a, date: b, ids: fx.runs.daily };
      if (kind === 'countdown') return { rid, kind, pack: a, date: b, ids: fx.runs.countdown };
      if (kind === 'quest') {
        const q = fx.runs.quests.find((x) => x.slug === a);
        return q ? { rid, kind, slug: a, ids: q.items, quest: q } : null;
      }
      return null;
    }
    function token(p) {
      return `${b64e(p)}.mock`;
    }
    function readToken(tok, uid) {
      if (typeof tok !== 'string' || !tok.endsWith('.mock')) return [null, err(422, 'TOKEN_INVALID', 'err.token_invalid')];
      let p;
      try { p = b64d(tok.slice(0, -5)); } catch (_) { return [null, err(422, 'TOKEN_INVALID', 'err.token_invalid')]; }
      if (p.exp < now()) return [null, err(410, 'TOKEN_EXPIRED', 'err.token_expired')];
      if (p.uid !== uid) return [null, err(422, 'TOKEN_INVALID', 'err.token_invalid')];
      return [p, null];
    }
    function startRun(u, def, ch) {
      const played = (st.results[u.uid] || {})[def.rid] || null;
      const t = now();
      const items = def.ids.map(qitem);
      const base = { run_id: def.rid, kind: def.kind, n: items.length, items, played };
      if (!played) {
        base.token = token({ v: 1, rid: def.rid, uid: u.uid, nonce: rand(16, CROCKFORD), n: items.length, i: 0, kms: [], pts: [], gl: [], fast: 0, ch: ch || null, iat: t, ts: t, exp: t + 2 * 3600000 });
      } else base.token = null;
      return base;
    }
    function reveal(it, guess) {
      const km = Math.round(haversine(guess, it.answer) * 10) / 10;
      const pts = Math.round(pack.score.max_pts * Math.exp(-km / pack.score.S_km));
      return { item_id: it.item_id, answer: it.answer, km, pts, emoji: emojiFor(km), card: it.card };
    }
    function rankIndex(ratio) {
      const cuts = [0.2, 0.4, 0.55, 0.7, 0.85];
      let i = 0;
      while (i < cuts.length && ratio >= cuts[i]) i++;
      return i;
    }
    function challengeFor(uid, rid, total, emoji, def) {
      for (const c of Object.values(st.challenges)) if (c.uid === uid && c.rid === rid) return c;
      let code;
      do code = rand(8, CROCKFORD); while (st.challenges[code]);
      st.challenges[code] = { code, uid, rid, kind: def.kind, slug: def.slug || null, date: def.date || null, from_total: total, from_emoji: emoji, plays: {}, opens: {} };
      return st.challenges[code];
    }
    function liveEvent(it) {
      return it.atlas && !st.pulled[it.item_id];
    }
    function uidFromToken(tok) {
      try { return b64d(String(tok).split('.')[0]).uid; } catch (_) { return null; }
    }

    const routes = [
      ['POST', /^\/api\/session$/, (u) => ok({ uid: u.uid, entitlements: entitlements(u), today_utc: today() })],
      ['GET', /^\/api\/daily$/, (u, m, q) => {
        const d = q.get('d') || today();
        if (Math.abs(Date.parse(d) - Date.parse(today())) > DAY) return err(400, 'BAD_REQUEST', 'err.bad_request');
        const r = startRun(u, runDef(`daily:italy:${d}`), q.get('challenge'));
        return ok(Object.assign(r, { pack: 'italy', date: d }));
      }],
      ['GET', /^\/api\/countdown$/, (u, m, q) => {
        const d = q.get('d') || today();
        const r = startRun(u, runDef(`countdown:italy:${d}`), q.get('challenge'));
        return ok(Object.assign(r, { pack: 'italy', date: d }));
      }],
      ['GET', /^\/api\/quests$/, (u) => ok({
        quests: fx.runs.quests.map((x) => ({
          slug: x.slug, meta: x.meta, free: x.free, locked: !x.free && !hasAccess(u, x.sku),
          played_total: ((st.results[u.uid] || {})[`quest:${x.slug}`] || {}).total || null,
        })),
      })],
      ['GET', /^\/api\/quest\/([a-z0-9-]+)$/, (u, m, q) => {
        const def = runDef(`quest:${m[1]}`);
        if (!def) return err(404, 'NOT_FOUND', 'err.not_found');
        const ch = q.get('challenge');
        const chOk = ch && st.challenges[ch] && st.challenges[ch].rid === def.rid;
        if (!def.quest.free && !hasAccess(u, def.quest.sku) && !chOk) {
          return err(402, 'LOCKED', 'err.locked', { sku: def.quest.sku, meta: def.quest.meta, preview: qitem(def.ids[0], 0) });
        }
        return ok(Object.assign(startRun(u, def, chOk ? ch : null), { pack: 'italy', slug: m[1], meta: def.quest.meta }));
      }],
      ['POST', /^\/api\/guess$/, (u, m, q, b) => {
        const [p, e] = readToken(b.token, u.uid);
        if (e) return e;
        if (!Number.isFinite(b.lat) || !Number.isFinite(b.lng) || Math.abs(b.lat) > 90 || Math.abs(b.lng) > 180 || b.idx !== p.i) {
          return err(400, 'BAD_REQUEST', 'err.bad_request');
        }
        const def = runDef(p.rid);
        const gk = `${p.nonce}:${b.idx}`;
        // V4 CP4: the challenger's pin for this round, only on a challenge run by someone else.
        const gc = p.ch && st.challenges[p.ch];
        const gp = gc && gc.uid !== u.uid && gc.pins && gc.pins[b.idx];
        const ghost = gp ? { lat: gp[0], lng: gp[1], km: gc.kms[b.idx], pts: gc.pts[b.idx] } : undefined;
        if (st.guesses[gk]) return err(409, 'ALREADY_GUESSED', 'err.already_played', { reveal: st.guesses[gk], ghost });
        const rv = reveal(bank.get(def.ids[b.idx]), b);
        st.guesses[gk] = rv;
        const t = now();
        const fast = p.fast | (t - p.ts < 1500 ? 1 << b.idx : 0);
        const next = Object.assign({}, p, { i: p.i + 1, kms: p.kms.concat(rv.km), pts: p.pts.concat(rv.pts), gl: (p.gl || []).concat([[b.lat, b.lng]]), fast, ts: t });
        save();
        return ok({ reveal: rv, next_token: token(next), done: next.i === next.n, ghost });
      }],
      ['POST', /^\/api\/finish$/, (u, m, q, b) => {
        const [p, e] = readToken(b.token, u.uid);
        if (e) return e;
        if (p.i !== p.n) return err(400, 'BAD_REQUEST', 'err.bad_request');
        const def = runDef(p.rid);
        const mine = (st.results[u.uid] = st.results[u.uid] || {});
        if (mine[p.rid]) return ok(mine[p.rid]);
        const total = p.pts.reduce((s, x) => s + x, 0);
        const max = p.n * pack.score.max_pts;
        const emoji = p.kms.map(emojiFor).join('');
        const ranked = p.fast === 0;
        const hist = (st.hist[p.rid] = st.hist[p.rid] || (fx.hist_seed || []).slice());
        const below = hist.filter((x) => x < total).length;
        const percentile = hist.length >= 20 ? Math.round((below / hist.length) * 100) : null;
        if (ranked) hist.push(total);
        const counts = new Array(Math.ceil(max / 100) + 1).fill(0);
        hist.forEach((x) => counts[Math.floor(x / 100)]++);
        let streak = null;
        if (def.kind === 'daily') {
          const s = u.streak;
          const yesterday = new Date(Date.parse(def.date) - DAY).toISOString().slice(0, 10);
          s.cur = s.last === yesterday ? s.cur + 1 : 1;
          s.best = Math.max(s.best, s.cur);
          s.last = def.date;
          streak = { cur: s.cur, best: s.best, shield_used: false };
        }
        const chal = challengeFor(u.uid, p.rid, total, emoji, def);
        if (!chal.pins) Object.assign(chal, { pins: p.gl || [], kms: p.kms, pts: p.pts });
        let compare = null;
        const chCode = b.challenge || p.ch;
        if (chCode && st.challenges[chCode] && st.challenges[chCode].uid !== u.uid) {
          const c = st.challenges[chCode];
          c.plays[u.uid] = { total, emoji, seen: false };
          compare = { from_total: c.from_total, you_total: total, outcome: total > c.from_total ? 'win' : total < c.from_total ? 'lose' : 'tie' };
          if (c.kms) compare.from_kms = c.kms;
        }
        const res = {
          run_id: p.rid, total, max, kms: p.kms, emoji, ranked, percentile,
          hist: { bucket_size: 100, counts }, streak, rank_index: rankIndex(total / max),
          challenge_code: chal.code, challenge_compare: compare, atlas_year: bank.get(def.ids[0]).year,
        };
        mine[p.rid] = res;
        save();
        return ok(res);
      }],
      ['GET', /^\/api\/stats$/, (u, m, q) => {
        const hist = st.hist[q.get('run')] || [];
        const sorted = hist.slice().sort((a, b) => a - b);
        return ok({ run_id: q.get('run'), players: hist.length, hist: { bucket_size: 100, counts: [] }, median: sorted.length ? sorted[sorted.length >> 1] : null });
      }],
      ['GET', /^\/api\/c\/([0-9A-Z]{8})$/, (u, m) => {
        const c = st.challenges[m[1]];
        if (!c) return err(404, 'NOT_FOUND', 'err.not_found');
        c.opens[u.uid] = 1;
        save();
        // V4 CP6: enum-only identity per row + the challenger's (same shape as the Worker's LEFT JOIN player_profile).
        const friends = Object.entries(c.plays).map(([uid, r]) => Object.assign({ total: r.total, emoji: r.emoji, is_you: uid === u.uid }, profileOf(uid)))
          .sort((a, b) => b.total - a.total).slice(0, 20);
        const fp = profileOf(c.uid);
        return ok({
          code: c.code, run_id: c.rid, kind: c.kind, slug: c.slug, date: c.date, from_total: c.from_total, from_emoji: c.from_emoji,
          from_profile: fp.alias_id === null && fp.figurine === null && fp.home_city === null ? null : fp, friends,
          you_played: Boolean(c.plays[u.uid]) || c.uid === u.uid, opens: Object.keys(c.opens).length, finishes: Object.keys(c.plays).length,
        });
      }],
      // V4 CP6: preset identity (enum ids only) + city stamps from finished quest routes.
      ['GET', /^\/api\/me\/profile$/, (u) => {
        const mine = st.results[u.uid] || {};
        const slugs = Object.keys(mine).filter((rid) => rid.startsWith('quest:'));
        return ok(Object.assign(profileOf(u.uid), {
          stamps: slugs.map((rid) => rid.slice(6)),
          stamp_best: Object.fromEntries(slugs.map((rid) => [rid.slice(6), mine[rid].total])),
          streak: streakOf(u),
        }));
      }],
      ['PUT', /^\/api\/me\/profile$/, (u, m, q, b) => {
        const keys = b && typeof b === 'object' && !Array.isArray(b) ? Object.keys(b) : [];
        if (!keys.length || keys.some((k) => !PROFILE_FIELDS.includes(k))) return err(400, 'BAD_REQUEST', 'err.bad_request');
        if ('alias_id' in b && b.alias_id !== null && !(Number.isInteger(b.alias_id) && b.alias_id >= 0 && b.alias_id <= 23)) return err(400, 'BAD_REQUEST', 'err.bad_request', { field: 'alias_id' });
        if ('figurine' in b && b.figurine !== null && !FIGURINE_IDS.includes(b.figurine)) return err(400, 'BAD_REQUEST', 'err.bad_request', { field: 'figurine' });
        if ('home_city' in b && b.home_city !== null && !HOME_CITIES.includes(b.home_city)) return err(400, 'BAD_REQUEST', 'err.bad_request', { field: 'home_city' });
        st.profiles = st.profiles || {};
        st.profiles[u.uid] = Object.assign(profileOf(u.uid), b);
        save();
        const mine = st.results[u.uid] || {};
        const slugs = Object.keys(mine).filter((rid) => rid.startsWith('quest:'));
        return ok(Object.assign(profileOf(u.uid), {
          stamps: slugs.map((rid) => rid.slice(6)),
          stamp_best: Object.fromEntries(slugs.map((rid) => [rid.slice(6), mine[rid].total])),
          streak: streakOf(u),
        }));
      }],
      // V4 CP4 challenger inbox (owner view; wins = friends below the owner's total).
      ['GET', /^\/api\/me\/challenges$/, (u) => {
        const mineC = Object.values(st.challenges).filter((c) => c.uid === u.uid).slice(-10).reverse();
        const challenges = mineC.map((c) => {
          const plays = Object.values(c.plays);
          return {
            code: c.code, run_id: c.rid, kind: c.kind, slug: c.slug, date: c.date, score: c.from_total, emoji: c.from_emoji,
            opens: Object.keys(c.opens).length, finishes: plays.length, unseen: plays.filter((r) => !r.seen).length,
            wins: plays.filter((r) => r.total < c.from_total).length, losses: plays.filter((r) => r.total > c.from_total).length,
            ties: plays.filter((r) => r.total === c.from_total).length,
          };
        });
        return ok({ challenges, total_unseen: challenges.reduce((s, c) => s + c.unseen, 0) });
      }],
      ['POST', /^\/api\/me\/challenges\/seen$/, (u, m, q, b) => {
        for (const c of Object.values(st.challenges)) {
          if (c.uid === u.uid && (!b.code || b.code === c.code)) Object.values(c.plays).forEach((r) => { r.seen = true; });
        }
        save();
        return ok({ ok: true });
      }],
      ['GET', /^\/api\/atlas\/events$/, (u, m, q) => {
        const from = Number(q.get('from'));
        const to = Number(q.get('to'));
        if (!Number.isFinite(from) || !Number.isFinite(to) || to < from || to - from > 50) return err(400, 'BAD_REQUEST', 'err.bad_request');
        // V4 CP12: same visibility rule (liveEvent) for the window and for prev_year / next_year.
        const allVisible = fx.bank.items.filter(liveEvent);
        const events = allVisible
          .filter((it) => it.year >= from && it.year <= to)
          .map((it) => ({ item_id: it.item_id, year: it.year, lat: it.answer.lat, lng: it.answer.lng, title: it.card.what.split(/\s+/).slice(0, 8).join(' '), card: it.card }));
        const before = allVisible.filter((it) => it.year < from).map((it) => it.year);
        const after = allVisible.filter((it) => it.year > to).map((it) => it.year);
        const prev_year = before.length ? Math.max(...before) : null;
        const next_year = after.length ? Math.min(...after) : null;
        return ok({ events, prev_year, next_year });
      }],
      ['POST', /^\/api\/report$/, (u, m, q, b) => {
        const reasons = ['wrong_place', 'wrong_year', 'wrong_polity', 'wording', 'other'];
        if (!bank.has(b.item_id) || !reasons.includes(b.reason)) return err(400, 'BAD_REQUEST', 'err.bad_request');
        const r = (st.reports[b.item_id] = st.reports[b.item_id] || {});
        r[u.uid] = b.reason;
        if (Object.keys(r).length >= 5) st.pulled[b.item_id] = 'reports';
        save();
        return ok({ ok: true, pulled: Boolean(st.pulled[b.item_id]) });
      }],
      ['POST', /^\/api\/checkout$/, (u, m, q, b) => {
        if (!pack.skus[b.sku] || b.sku === 'upgrade_credit') return err(400, 'BAD_REQUEST', 'err.bad_request');
        if (b.sku === 'pass_italy' && hasAccess(u, 'pass_italy')) return err(400, 'BAD_REQUEST', 'err.bad_request');
        if (o.autoGrant) grant(u, b.sku, `tran_mock_${rand(10, CROCKFORD)}`);
        const r = encodeURIComponent(b.return_path || '/');
        return ok({ checkout_url: `/account?paid=1&r=${r}` });
      }],
      ['POST', /^\/api\/upgrade-offer$/, (u) => {
        const pass = st.purchases.find((x) => x.uid === u.uid && x.sku === 'pass_italy' && x.status === 'paid');
        if (!pass || hasAccess(u, 'pro')) return err(400, 'BAD_REQUEST', 'err.bad_request');
        return ok({ code: `UPG${pass.txn_id.slice(-6)}`, expires_at: pass.created_at + 30 * DAY });
      }],
      ['POST', /^\/api\/refund$/, (u, m, q, b) => {
        const p = st.purchases.find((x) => x.txn_id === b.txn_id && x.uid === u.uid);
        if (!p || p.status !== 'paid' || now() - p.created_at > 7 * DAY) return ok({ status: 'ineligible' });
        st.refunds[p.txn_id] = 'pending';
        if (o.autoGrant) refundCreated(p.txn_id);
        save();
        return ok({ status: st.refunds[p.txn_id] === 'succeeded' ? 'succeeded' : 'pending' });
      }],
      ['GET', /^\/api\/account$/, (u) => {
        const purchases = st.purchases.filter((x) => x.uid === u.uid).map((x) => ({
          txn_id: x.txn_id, sku: x.sku, created_at: x.created_at, status: x.status,
          refundable: x.status === 'paid' && now() - x.created_at <= 7 * DAY,
        }));
        const pass = purchases.find((x) => x.sku === 'pass_italy' && x.status === 'paid');
        const offer = pass && !hasAccess(u, 'pro') && now() - pass.created_at <= 30 * DAY
          ? { code: null, expires_at: pass.created_at + 30 * DAY } : null;
        return ok({ uid: u.uid, entitlements: entitlements(u), purchases, upgrade_offer: offer, portal_available: purchases.some((x) => x.sku.startsWith('pro')) });
      }],
      ['POST', /^\/api\/portal$/, () => ok({ url: '/account?portal=1' })],
      ['POST', /^\/api\/restore$/, (u, m, q, b) => {
        if (typeof b.email !== 'string' || !b.email.includes('@')) return err(400, 'BAD_REQUEST', 'err.bad_request');
        const owner = Object.values(st.users).find((x) => x.email === b.email.toLowerCase());
        if (owner) st.outbox.push({ to: b.email, link: `/api/restore/verify?t=${b64e({ uid: owner.uid, exp: now() + 15 * 60000 })}` });
        save();
        return ok({ ok: true }, 202);
      }],
      ['POST', /^\/api\/webhook\/creem$/, (u, m, q, b) => {
        const obj = (b && b.object) || {};
        if (b.eventType === 'checkout.completed') {
          const uid = (obj.metadata && obj.metadata.uid) || String(obj.request_id || '').split(':')[0];
          const target = user(uid);
          if (obj.customer && obj.customer.email) target.email = String(obj.customer.email).toLowerCase();
          grant(target, obj.metadata.sku, (obj.order && obj.order.transaction) || `tran_mock_${rand(10, CROCKFORD)}`);
        } else if (b.eventType === 'refund.created') {
          refundCreated(obj.transaction && obj.transaction.id);
        }
        save();
        return ok({ ok: true });
      }],
      ['GET', /^\/api\/dev\/outbox$/, () => ok({ messages: st.outbox })],
      ['POST', /^\/api\/dev\/clock$/, (u, m, q, b) => { st.clock = Number(b.now) || null; st.clockSetAt = Date.now(); save(); return ok({ now: now() }); }],
      ['POST', /^\/api\/dev\/reset$/, () => { st = fresh(); save(); return ok({ ok: true }); }],
    ];

    function grant(u, sku, txn) {
      if (st.purchases.some((x) => x.txn_id === txn)) return;
      st.purchases.push({ txn_id: txn, uid: u.uid, sku, created_at: now(), status: 'paid' });
      u.ent[sku.startsWith('pro') ? 'pro' : sku] = { expires_at: sku.startsWith('pro') ? now() + 33 * DAY : null, revoked: false, txn };
    }
    function refundCreated(txn) {
      const p = st.purchases.find((x) => x.txn_id === txn);
      if (!p) return;
      p.status = 'refunded';
      st.refunds[txn] = 'succeeded';
      const u = user(p.uid);
      for (const e of Object.values(u.ent)) if (e.txn === txn) e.revoked = true;
    }

    // request(method, url, body, uid) → { status, body }
    function request(method, url, body, uid) {
      const [path, qs] = url.split('?');
      const q = new URLSearchParams(qs || '');
      for (const [mth, re, fn] of routes) {
        const mt = mth === method && re.exec(path);
        if (!mt) continue;
        const isSession = /^\/api\/(session|webhook\/creem|dev\/)/.test(path);
        if (!uid && !isSession) return err(401, 'NO_SESSION', 'err.server');
        const u = user(uid || `u_${rand(22, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789')}`);
        const res = fn(u, mt, q, body || {});
        save();
        return Object.assign({ uid: u.uid }, res);
      }
      return err(404, 'NOT_FOUND', 'err.not_found');
    }

    return { request, state: () => st, uidFromToken };
  }

  // Browser flavour: single fake user, state in localStorage, fixtures fetched from /tests/fixtures/api/.
  let browserPromise = null;
  function browserInstance() {
    if (browserPromise) return browserPromise;
    const names = ['bank', 'runs', 'hist_seed'];
    browserPromise = Promise.all([
      ...names.map((n) => fetch(`/tests/fixtures/api/${n}.json`).then((r) => r.json())),
      fetch('/packs/italy/pack.json').then((r) => r.json()),
    ]).then(([bank, runs, histSeed, pack]) => {
      const KEY = 'pp.mock.state';
      const mock = createMock({ bank, runs, hist_seed: histSeed.totals, pack }, {
        autoGrant: true,
        load: () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch (_) { return null; } },
        save: (s) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (_) {} },
      });
      const UID = 'u_mockbrowser0000000000';
      return {
        request(method, url, body) {
          return Promise.resolve(mock.request(method, url, body, UID));
        },
      };
    });
    return browserPromise;
  }

  const PP_MOCK = { createMock, browserInstance };
  root.PP_MOCK = PP_MOCK;
  if (typeof module !== 'undefined' && module.exports) module.exports = PP_MOCK;
})(typeof window !== 'undefined' ? window : globalThis);

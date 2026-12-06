/**
 * V4 CP4 friend duels: challenger ghost pin + round verdict during a /c/{code} run, a target-score HUD pill,
 * social proof + podium on the challenge landing, a rematch card on the result page, and the Home challenger
 * inbox. Injected on demand by app.js (_loadDuel); never referenced by index.html. css/duel.css is injected here.
 * V4 CP5: the Home "City Blitz" list (5 free 5-stop city routes) and the "Next duel" rotation through the
 * routes not played yet (local record pp.blitz, merged with the server's played_total), then Daily / Warmup.
 * The challenger's coordinates arrive only after your own guess is scored (POST /api/guess ghost); the HUD shows
 * the target score only, never a location.
 * New file (not upstream code). GPL-3.0, see LICENSE.
 */
(function (root) {
  'use strict';

  const NEAR_MISS_KM = 35;
  const TAUNTS = 6;
  const MEDALS = ['', '\u{1F947}', '\u{1F948}', '\u{1F949}'];

  // ---------- pure helpers (unit-tested in tests/unit/duel.test.mjs) ----------
  const r1 = (x) => Math.round(Number(x) * 10) / 10;
  const fmtKm = (x) => r1(x).toFixed(1);

  // Points decide the round (the score is the sum of points); km breaks a points tie.
  function roundVerdict(youKm, youPts, ghostKm, ghostPts) {
    const km = r1(Math.abs(r1(youKm) - r1(ghostKm)));
    const pts = Math.abs(Math.round(Number(youPts) || 0) - Math.round(Number(ghostPts) || 0));
    let state = 'tie';
    if (pts > 0) state = Number(youPts) > Number(ghostPts) ? 'ahead' : 'behind';
    else if (km > 0) state = r1(youKm) < r1(ghostKm) ? 'ahead' : 'behind';
    return { state, km_delta: km, pts_delta: pts };
  }

  function isNearMiss(km) {
    if (km === null || km === undefined || km === '') return false;
    const n = Number(km);
    return Number.isFinite(n) && n >= 0 && n < NEAR_MISS_KM;
  }

  function hash(s) {
    let x = 2166136261;
    for (const ch of String(s)) x = Math.imul(x ^ ch.codePointAt(0), 16777619) >>> 0;
    return x;
  }

  // Same (outcome, seed) → same taunt key; the seed is usually the challenge code.
  function pickTaunt(outcome, seed) {
    return `duel.taunt.${(hash(`${outcome || 'tie'}|${seed || ''}`) % TAUNTS) + 1}`;
  }

  const signed = (x) => (x > 0 ? `+${fmtKm(x)}` : fmtKm(x));

  // V4 CP11: re-viewing a finished /c/ run returns challenge_compare: null; compare the totals against the landing's
  // from_total instead of falling back to 'tie'. 'tie' only when both totals are equal or one is unknown.
  function duelOutcome(cmp, youTotal, from) {
    if (cmp && ['win', 'lose', 'tie'].includes(cmp.outcome)) return cmp.outcome;
    const f = from && from.from_total;
    const y = Number(youTotal);
    const ft = Number(f);
    if (f === null || f === undefined || f === '' || youTotal === null || youTotal === undefined || youTotal === '' || !Number.isFinite(y) || !Number.isFinite(ft)) return 'tie';
    return y > ft ? 'win' : y < ft ? 'lose' : 'tie';
  }

  // V4 CP13: a loss by at most max(1, round(5 % of the run max)) points reads as a near miss.
  function closeGap(outcome, youTotal, fromTotal, max) {
    const y = Number(youTotal);
    const f = Number(fromTotal);
    const m = Number(max);
    if (outcome !== 'lose' || !Number.isFinite(y) || !Number.isFinite(f) || !Number.isFinite(m) || m <= 0) return null;
    const gap = f - y;
    return gap > 0 && gap <= Math.max(1, Math.round(m * 0.05)) ? gap : null;
  }

  // ctx: { t, code, base, youTotal, fromTotal, emoji, outcome, max?, youKms?, fromKms?, route? }
  // emoji already carries the hint marker (💡) when a hint was used (V1.1 disclosure rule).
  // V4 CP19 (R8-3a): an optional route name goes on line 2, so line 1 stays the outcome and the last line the link.
  function buildDuelShare(ctx) {
    const t = ctx.t;
    const head = { win: 'duel.share_win_tpl', lose: 'duel.share_lose_tpl', tie: 'duel.share_tie_tpl' }[ctx.outcome] || 'duel.share_tie_tpl';
    const gap = closeGap(ctx.outcome, ctx.youTotal, ctx.fromTotal, ctx.max);
    const lines = [gap === null
      ? t(head, { you: ctx.youTotal, from: ctx.fromTotal })
      : t('duel.share_close_tpl', { gap, you: ctx.youTotal, from: ctx.fromTotal })];
    if (typeof ctx.route === 'string' && ctx.route.trim()) lines.push(ctx.route.trim());
    if (ctx.emoji) lines.push(ctx.emoji);
    const yk = ctx.youKms || [];
    const fk = ctx.fromKms || [];
    if (yk.length && fk.length === yk.length) {
      yk.forEach((km, i) => lines.push(t('duel.share_round_tpl', { i: i + 1, delta: signed(r1(km) - r1(fk[i])) })));
    }
    const link = `${String(ctx.base || '').replace(/\/+$/, '')}/c/${ctx.code}`;
    const S = root.PP_SHARE;
    // Pkg 1: the live share path opts in (ctx.ref) so the link carries utm_source=share.
    lines.push(t('duel.share_link_tpl', { url: ctx.ref && S && typeof S.withShareRef === 'function' ? S.withShareRef(link) : link }));
    return lines.join('\n');
  }

  // /api/me/challenges → rows with unseen finishes (most unseen first, at most 3) for the Home inbox card.
  // V4 CP19 (R8-2): kind / slug / date ride along only when the Worker sent a kind (for the route line).
  function inboxSummary(list) {
    const items = (list && Array.isArray(list.challenges) ? list.challenges : Array.isArray(list) ? list : [])
      .filter((c) => c && c.code && Number(c.unseen) > 0)
      .map((c) => ({
        code: c.code, n: Number(c.unseen) || 0, wins: Number(c.wins) || 0, losses: Number(c.losses) || 0, ties: Number(c.ties) || 0,
        ...(c.kind ? { kind: c.kind, slug: c.slug ?? null, date: c.date ?? null } : {}),
      }));
    items.sort((a, b) => b.n - a.n);
    return { total: items.reduce((s, c) => s + c.n, 0), rows: items.slice(0, 3) };
  }

  // Bounding box of every finite world point (guess, answer, ghost) so the reveal frame keeps all of them visible.
  function ghostFrameBox(points) {
    const ps = (points || []).filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
    if (!ps.length) return null;
    return {
      x0: Math.min(...ps.map((p) => p.x)), y0: Math.min(...ps.map((p) => p.y)),
      x1: Math.max(...ps.map((p) => p.x)), y1: Math.max(...ps.map((p) => p.y)),
    };
  }

  // Landing social proof: real counts only; nothing when nobody opened yet.
  function proofLine(c) {
    const opens = Math.max(0, Number(c && c.opens) || 0);
    const finishes = Math.max(0, Number(c && c.finishes) || 0);
    if (!opens) return null;
    return finishes ? { key: 'duel.proof_tpl', vars: { opens, finishes } } : { key: 'duel.proof_opens_tpl', vars: { opens } };
  }

  // Podium place (1–3, ties share a place, 0 = none) for each friend row; friends arrive sorted desc.
  function podium(friends) {
    const totals = (friends || []).map((f) => Number(f && f.total) || 0);
    return totals.map((x) => {
      const place = new Set(totals.filter((y) => y > x)).size + 1;
      return place <= 3 ? place : 0;
    });
  }

  // ---------- V4 CP5 City Blitz ----------
  const BLITZ = Object.freeze(['rome', 'florence', 'venice', 'south', 'north'].map((k) => Object.freeze({ key: k, slug: `city-${k}` })));
  const BLITZ_KEY = 'pp.blitz';
  const isBlitzSlug = (slug) => BLITZ.some((b) => b.slug === slug);

  // { slug: total } of finished City Blitz routes; junk in storage reads as empty.
  function readBlitz(storage) {
    try {
      const raw = storage && storage.getItem(BLITZ_KEY);
      const obj = raw ? JSON.parse(raw) : {};
      const out = {};
      for (const b of BLITZ) if (obj && Number.isFinite(Number(obj[b.slug])) && obj[b.slug] !== null) out[b.slug] = Math.round(Number(obj[b.slug]));
      return out;
    } catch (_) { return {}; }
  }

  function saveBlitz(storage, slug, total) {
    if (!isBlitzSlug(slug) || !Number.isFinite(Number(total))) return readBlitz(storage);
    const rec = readBlitz(storage);
    rec[slug] = Math.round(Number(total));
    try { if (storage) storage.setItem(BLITZ_KEY, JSON.stringify(rec)); } catch (_) {}
    return rec;
  }

  // Next unplayed route in list order, starting after `current` (wrapping); null when all five are played.
  function nextCitySlug(record, current) {
    const rec = record || {};
    const start = BLITZ.findIndex((b) => b.slug === current);
    for (let i = 1; i <= BLITZ.length; i++) {
      const b = BLITZ[(start + i + BLITZ.length) % BLITZ.length];
      if (b.slug !== current && !(b.slug in rec)) return b.slug;
    }
    return null;
  }

  // "Next duel": an unplayed City Blitz route first (when a record is known), then today's Daily, then the Warmup.
  function nextDuelPath(dailyPlayed, record, current) {
    if (record) {
      const city = nextCitySlug(record, current);
      if (city) return `/q/${city}`;
    }
    return dailyPlayed ? '/q/italy-warmup' : '/daily';
  }

  // V4 CP19 (R8-3b): era routes by name (local map; this lazy module stays independent of atlas_quiz.js).
  const ERA_KEYS = Object.freeze({ 'italy-renaissance-wars': 'og.page_era_wars', 'italy-risorgimento': 'og.page_era_risorgimento' });

  // V4 CP15 C1: the /c/ route line from public fields only (kind, slug, run day). t = copy lookup, date = run day or null.
  // Countdown is a one-pin run, so its line carries the day instead of a stop count.
  function routeLabel(c, tr, date) {
    if (!c) return '';
    const stops = tr('blitz.rounds_badge');
    const city = BLITZ.find((b) => b.slug === c.slug);
    if (c.kind === 'quest' && city) return tr('challenge.route_city_tpl', { city: tr(`blitz.name.${city.key}`), stops });
    if (c.kind === 'quest' && ERA_KEYS[c.slug]) return tr('challenge.route_kind_tpl', { kind: tr(ERA_KEYS[c.slug]), stops });
    if (c.kind === 'daily') return date ? tr('challenge.route_daily_tpl', { date }) : tr('result.kind.daily5');
    if (c.kind === 'countdown') return date ? tr('challenge.route_kind_tpl', { kind: tr('result.kind.countdown'), stops: date }) : tr('result.kind.countdown');
    const kind = c.slug === 'italy-warmup' ? tr('result.kind.warmup') : tr('result.kind.quest');
    return tr('challenge.route_kind_tpl', { kind, stops });
  }

  // Rows for the Home list: local record merged with /api/quests played_total (server wins when present).
  function blitzRows(record, quests) {
    const server = {};
    for (const q of (quests && Array.isArray(quests.quests) ? quests.quests : [])) {
      if (q && isBlitzSlug(q.slug) && q.played_total !== null && q.played_total !== undefined) server[q.slug] = Number(q.played_total);
    }
    return BLITZ.map((b) => {
      const v = b.slug in server ? server[b.slug] : (record || {})[b.slug];
      return { key: b.key, slug: b.slug, played: v === undefined ? null : v };
    });
  }

  function reducedMotion() {
    try { return Boolean(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (_) { return false; }
  }

  // ---------- DOM (app = the atlas controller) ----------
  const t = (k, v) => root.PP_COPY.t(k, v);
  const quiet = (p) => { if (p && typeof p.catch === 'function') p.catch(() => {}); };

  // V4 CP20b: returns the <link> so first-paint cards can wait for it (same pattern as pride.js).
  function ensureCss() {
    const doc = root.document;
    if (!doc) return null;
    let link = doc.getElementById('duel-css');
    if (!link) {
      link = doc.createElement('link');
      link.id = 'duel-css';
      link.rel = 'stylesheet';
      link.href = '/css/duel.css';
      doc.head.appendChild(link);
    }
    return link;
  }

  // Hidden until duel.css applies (load / error / 1.5 s), so a cold load never paints unstyled tap targets.
  function waitForCss(css) {
    return Boolean(css && !css.sheet && typeof css.addEventListener === 'function');
  }

  function revealAfterCss(css, card) {
    const show = () => { card.hidden = false; };
    css.addEventListener('load', show, { once: true });
    css.addEventListener('error', show, { once: true });
    setTimeout(show, 1500);
  }

  // "Next duel" link shared by the result card (#duel-next) and the /c/ landing (#landing-next). When no City Blitz
  // route is left and today's Daily is not known as played, /api/daily decides between /daily and the Warmup.
  function nextLink(app, todayDaily, record, current, id) {
    const a = app.h('a', { href: nextDuelPath(todayDaily, record, current), 'data-route': '', class: 'btn secondary', id }, t('duel.next_btn'));
    if (!todayDaily && !nextCitySlug(record, current) && root.PP_API) {
      root.PP_API.get('/api/daily', { pack: app.pack.id, d: app.playDate() })
        .then((run) => { if (run && run.played) a.setAttribute('href', nextDuelPath(true)); })
        .catch(() => {});
    }
    return a;
  }

  // V4 CP15 B1/B2: players already on the board get "invite one more friend to THIS board" + "next duel".
  // The invite reuses challenge.invite_text_tpl ({url} only) with the current /c/{code}, so the group gathers on one board.
  function landingActions(app, c, date) {
    const invite = app.h('button', { type: 'button', class: 'btn primary', id: 'landing-invite' }, t('challenge.group_invite_btn'));
    invite.addEventListener('click', async () => {
      // Same public URL outlet as CP14 (baseUrl + localized path): prod https://{domain}/c/..., dev the current origin.
      const S = root.PP_SHARE;
      const raw = S ? `${app.baseUrl()}${S.localPath(`/c/${c.code}`)}` : '';
      const url = raw && typeof S.withShareRef === 'function' ? S.withShareRef(raw) : raw;
      const text = t('challenge.invite_text_tpl', { url });
      const r = root.PP_SHARE ? await root.PP_SHARE.share({ text }) : 'failed';
      if (r === 'copied') app.toast(t('result.copied'));
    });
    const record = readBlitz(storageOf());
    const current = c.kind === 'quest' ? c.slug : null;
    const todayDaily = c.kind === 'daily' && Boolean(date) && date === app.playDate();
    return app.h('section', { class: 'landing-actions', id: 'landing-actions' },
      app.h('h2', {}, t('challenge.group_title')),
      app.h('div', { class: 'duel-actions' }, invite, nextLink(app, todayDaily, record, current, 'landing-next')));
  }

  function decorateLanding(app, c) {
    ensureCss();
    const section = root.document.querySelector('.challenge-landing');
    if (!section) return;
    const date = typeof root.PP_challengeRunDate === 'function' ? root.PP_challengeRunDate(c) : (c.date || null);
    app._duelFrom = { code: c.code, from_total: c.from_total };
    const p = proofLine(c);
    if (p && !section.querySelector('#duel-proof')) {
      const line = app.h('p', { class: 'small duel-proof', id: 'duel-proof', 'data-opens': p.vars.opens, 'data-finishes': p.vars.finishes || 0 }, t(p.key, p.vars));
      const sub = section.querySelector('h1 + p');
      if (sub) sub.after(line);
      else section.append(line);
    }
    // Podium: data attribute + CSS medal only, so the #friend-board rows keep their exact text and structure.
    const rows = [...section.querySelectorAll('#friend-board > li:not(.muted)')];
    const places = podium(c.friends || []);
    rows.forEach((li, i) => {
      if (places[i]) {
        li.dataset.podium = String(places[i]);
        li.setAttribute('data-medal', MEDALS[places[i]]);
      }
    });
    const h1 = section.querySelector('h1');
    if (h1 && !section.querySelector('#challenge-route')) {
      h1.after(app.h('p', { class: 'challenge-route', id: 'challenge-route' }, routeLabel(c, t, date)));
    }
    const board = section.querySelector('#friend-board');
    // CP15b: pride.js may have placed #camp-spark first (lazy modules race); keep board, spark, actions.
    if (c.you_played && board && !section.querySelector('#landing-actions')) (section.querySelector('#camp-spark') || board).after(landingActions(app, c, date));
  }

  function startRun(app, q) {
    ensureCss();
    const from = app._duelFrom;
    const vf = app._id('viewport-frame');
    const old = app._id('duel-hud');
    if (old) old.remove();
    if (!vf || !from || from.code !== q.code || from.from_total === undefined || from.from_total === null) return;
    vf.append(app.h('div', { class: 'duel-hud', id: 'duel-hud', role: 'status' }, t('duel.hud_tpl', { score: from.from_total })));
  }

  function drawGhost(app, guess, ans, reveal, ghost) {
    const g = app.grpChallenge;
    const gw = app.geoToWorld(ghost.lat, ghost.lng);
    const s = app._pxPerWorld();
    const grp = app._svgNode('g', { class: 'duel-ghost' }, g);
    if (root.PP_GEO && reveal && reveal.answer) {
      const pts = root.PP_GEO.greatCircle({ lat: ghost.lat, lng: ghost.lng }, reveal.answer, 48).map((p) => app.geoToWorld(p.lat, p.lng));
      const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join('');
      app._svgNode('path', { class: `ghost-arc${reducedMotion() ? '' : ' is-drawn'}`, d, pathLength: 1, 'data-sw': 1.8, 'stroke-width': (1.8 / s).toFixed(3) }, grp);
    }
    app._svgNode('circle', { class: 'pin ghost-pin', cx: gw.x, cy: gw.y, 'data-r': 7, r: 7 / s, role: 'img', 'aria-label': t('duel.ghost_label') }, grp);
    // Keep the answer + your pin drawn above the ghost.
    if (g.firstChild !== grp) g.insertBefore(grp, g.firstChild);
    const box = ghostFrameBox([guess, ans, gw]);
    if (box && typeof app.frameBox === 'function') {
      const min = typeof app._fxMinRevealSpan === 'function' ? app._fxMinRevealSpan(reveal.answer.lat, reveal.answer.lng) : 0;
      app.frameBox(box.x0, box.y0, box.x1, box.y1, !reducedMotion(), min);
    }
    return gw;
  }

  function onReveal(app, q, guess, ans, reveal, ghost) {
    if (!ghost || !Number.isFinite(Number(ghost.lat)) || !Number.isFinite(Number(ghost.lng))) return null;
    if (app.challenge !== q || !q.answered || app._id('duel-round')) return null;
    ensureCss();
    // V4 CP20b: keep the challenger pin for the recap film (memory only, like q.guesses).
    (q.ghosts = q.ghosts || [])[q.idx] = {
      lat: Number(ghost.lat),
      lng: Number(ghost.lng),
      km: Number.isFinite(Number(ghost.km)) ? Number(ghost.km) : null,
      pts: Number.isFinite(Number(ghost.pts)) ? Math.round(Number(ghost.pts)) : null,
    };
    drawGhost(app, guess, ans, reveal, ghost);
    const v = roundVerdict(reveal.km, reveal.pts, ghost.km, ghost.pts);
    (q.duel = q.duel || [])[q.idx] = v.state;
    const box = app._id('reveal-box');
    if (box) {
      const key = { ahead: 'duel.verdict_ahead_tpl', behind: 'duel.verdict_behind_tpl', tie: 'duel.verdict_tie' }[v.state];
      const lines = [
        app.h('p', { class: 'small duel-ghost-line' }, t('duel.ghost_line_tpl', { km: fmtKm(ghost.km), pts: Math.round(Number(ghost.pts) || 0) })),
        app.h('p', { class: `duel-verdict is-${v.state}`, id: 'duel-verdict', 'data-state': v.state }, t(key, { km: fmtKm(v.km_delta), pts: v.pts_delta })),
      ];
      if (isNearMiss(reveal.km)) lines.push(app.h('p', { class: 'small duel-near', id: 'duel-near' }, t('duel.near_miss_tpl', { km: fmtKm(reveal.km) })));
      const verdict = box.querySelector('.verdict');
      const wrap = app.h('div', { class: 'duel-round', id: 'duel-round' }, ...lines);
      if (verdict && verdict.nextSibling) box.insertBefore(wrap, verdict.nextSibling);
      else box.append(wrap);
    }
    const S = root.PP_SFX;
    if (S && typeof S.play === 'function' && !(typeof S.isMuted === 'function' && S.isMuted()) && v.state !== 'tie') {
      try { S.play(v.state === 'ahead' ? 'seal' : 'paper'); } catch (_) {}
    }
    return v;
  }

  async function copyText(app, text) {
    const nav = root.navigator || {};
    if (nav.clipboard && typeof nav.clipboard.writeText === 'function') {
      try {
        await nav.clipboard.writeText(text);
        app.toast(t('result.copied'));
        return 'copied';
      } catch (_) {}
    }
    const r = root.PP_SHARE ? await root.PP_SHARE.share({ text }) : 'failed';
    if (r === 'copied') app.toast(t('result.copied'));
    return r;
  }

  function renderResult(app, q, res) {
    ensureCss();
    const hud = app._id('duel-hud');
    if (hud) hud.remove();
    const result = app._id('result');
    if (!result || !q || !q.code || app._id('duel-rematch')) return null;
    const cmp = res.challenge_compare || null;
    const from = app._duelFrom && app._duelFrom.code === q.code ? app._duelFrom : null;
    const fromTotal = cmp ? cmp.from_total : (from && from.from_total);
    const outcome = duelOutcome(cmp, res.total, from);
    // Share the player's OWN challenge code for this run, so the next friend duels them (A -> B -> C chain).
    const shareCode = (res && res.challenge_code) || q.code;
    const base = root.PP_SHARE ? root.PP_SHARE.challengeUrl(app.brand, shareCode, app.isDev()).replace(/\/c\/[^/]*$/, '') : '';
    const marker = typeof app.hintMarker === 'function' ? app.hintMarker() : '';
    const text = buildDuelShare({
      t, code: shareCode, base, ref: true, youTotal: res.total, fromTotal, emoji: `${res.emoji || ''}${marker}`, outcome, max: res.max,
      youKms: res.kms, fromKms: cmp && Array.isArray(cmp.from_kms) ? cmp.from_kms : null, route: routeLabel(q, t, q.date || null),
    });
    const copy = app.h('button', { type: 'button', class: 'btn primary', id: 'duel-copy' }, t('duel.copy_btn'));
    copy.addEventListener('click', () => copyText(app, text));
    // V4 CP13: the generic "Share Score" (#btn-share, second row) sends the same duel text and own /c/{code} link.
    const oldShare = result.querySelector('#btn-share');
    if (oldShare && oldShare.parentNode) {
      const share = oldShare.cloneNode(true);
      share.setAttribute('data-duel', outcome);
      share.addEventListener('click', async () => {
        const r = root.PP_SHARE ? await root.PP_SHARE.share({ text, url: `${base}/c/${shareCode}` }) : 'failed';
        if (r === 'copied') app.toast(t('result.copied'));
      });
      oldShare.replaceWith(share);
    }
    const todayDaily = q.kind === 'daily' && q.date === app.playDate();
    const record = readBlitz(storageOf());
    if (q.kind === 'quest' && isBlitzSlug(q.slug)) record[q.slug] = res.total;
    const current = q.kind === 'quest' ? q.slug : null;
    const next = nextLink(app, todayDaily, record, current, 'duel-next');
    // V4 CP19 (R8-1): back to this run's own board (/c/{code}), between copy and next duel.
    const board = app.h('a', { href: `/c/${q.code}`, 'data-route': '', class: 'btn secondary', id: 'duel-board' }, t('inbox.open_btn'));
    const card = app.h('section', { class: 'duel-rematch', id: 'duel-rematch', 'data-outcome': outcome },
      app.h('h2', {}, t('duel.rematch_title')),
      app.h('p', { class: 'duel-taunt', id: 'duel-taunt' }, t(pickTaunt(outcome, q.code))),
      app.h('div', { class: 'duel-actions' }, copy, board, next));
    // Outside and after .result-actions (its first-row ids stay buddy / calendar / map).
    const row = result.querySelector('.result-actions');
    const anchor = result.querySelector('.cal-box') || row;
    if (anchor && anchor.parentNode === result) result.insertBefore(card, anchor.nextSibling);
    else result.append(card);
    return card;
  }

  function storageOf() {
    try { return root.localStorage || null; } catch (_) { return null; }
  }

  function saveBlitzRun(app, q, res) {
    if (!q || q.kind !== 'quest' || !res) return null;
    return saveBlitz(storageOf(), q.slug, res.total);
  }

  function fillBlitzList(app, list, rows) {
    list.textContent = '';
    for (const r of rows) {
      const badge = r.played === null
        ? app.h('span', { class: 'blitz-badge is-new' }, t('blitz.new_badge'))
        : app.h('span', { class: 'blitz-badge is-played', 'data-score': r.played }, t('blitz.played_tpl', { score: r.played }));
      list.append(app.h('li', {},
        app.h('a', { href: `/q/${r.slug}`, 'data-route': '', class: 'blitz-city', id: `blitz-${r.key}`, 'data-slug': r.slug, 'data-played': r.played === null ? '0' : '1' },
          app.h('span', { class: 'blitz-name' }, t(`blitz.name.${r.key}`)),
          app.h('span', { class: 'blitz-theme small' }, t(`blitz.theme.${r.key}`)),
          app.h('span', { class: 'blitz-meta' }, app.h('span', { class: 'blitz-rounds' }, t('blitz.rounds_badge')), badge))));
    }
  }

  // Home: compact City Blitz list under the main CTA (below the challenger inbox when that is shown).
  function renderCityList(app) {
    const view = app._id('view');
    const home = view && view.querySelector('.panel.home');
    if (!home || app._id('home-blitz')) return null;
    const css = ensureCss();
    const waitCss = waitForCss(css);
    const list = app.h('ul', { class: 'blitz-list', 'aria-label': t('blitz.list_label') });
    const card = app.h('section', { class: 'panel home-blitz', id: 'home-blitz', hidden: waitCss || null },
      app.h('h2', {}, t('blitz.title')), app.h('p', { class: 'small blitz-sub' }, t('blitz.sub')), list);
    if (waitCss) revealAfterCss(css, card);
    const record = readBlitz(storageOf());
    fillBlitzList(app, list, blitzRows(record, null));
    const inbox = app._id('home-inbox');
    (inbox && inbox.parentNode === home.parentNode ? inbox : home).after(card);
    if (root.PP_API) {
      quiet(root.PP_API.get('/api/quests', { pack: app.pack.id }).then((res) => {
        if (!card.isConnected) return;
        const rows = blitzRows(record, res);
        for (const r of rows) if (r.played !== null && record[r.slug] !== r.played) saveBlitz(storageOf(), r.slug, r.played);
        fillBlitzList(app, list, rows);
      }));
    }
    return card;
  }

  function markSeen(code) {
    if (root.PP_API) quiet(root.PP_API.post('/api/me/challenges/seen', code ? { code } : {}));
  }

  function renderInbox(app, data) {
    const sum = inboxSummary(data);
    const view = app._id('view');
    if (!sum.rows.length || !view || app._id('home-inbox')) return null;
    const css = ensureCss();
    const waitCss = waitForCss(css);
    const card = app.h('section', { class: 'panel home-inbox', id: 'home-inbox', 'aria-live': 'polite', hidden: waitCss || null }, app.h('h2', {}, t('inbox.title')));
    if (waitCss) revealAfterCss(css, card);
    for (const r of sum.rows) {
      const open = app.h('a', { href: `/c/${r.code}`, 'data-route': '', class: 'btn secondary inbox-open' }, t('inbox.open_btn'));
      open.addEventListener('click', () => markSeen(r.code));
      const dismiss = app.h('button', { type: 'button', class: 'btn link inbox-dismiss' }, t('inbox.dismiss_btn'));
      // V4 CP19 (R8-2): route name above the unchanged row text ({code} stays); data-beaten = someone is above you.
      const route = r.kind ? routeLabel(r, t, r.date) : '';
      const row = app.h('div', { class: 'inbox-row', 'data-code': r.code, 'data-beaten': r.losses > 0 ? '1' : null },
        route ? app.h('p', { class: 'small inbox-route' }, route) : null,
        app.h('p', {}, t('inbox.row_tpl', { code: r.code, n: r.n, wins: r.wins, losses: r.losses })),
        app.h('div', { class: 'inbox-actions' }, open, dismiss));
      dismiss.addEventListener('click', () => {
        markSeen(r.code);
        row.remove();
        if (!card.querySelector('.inbox-row')) card.remove();
      });
      card.append(row);
    }
    const home = view.querySelector('.panel.home');
    if (home) home.after(card);
    else view.prepend(card);
    return card;
  }

  const PP_DUEL = {
    NEAR_MISS_KM, TAUNTS, roundVerdict, isNearMiss, pickTaunt, buildDuelShare, closeGap, duelOutcome, inboxSummary, ghostFrameBox,
    proofLine, podium, nextDuelPath, routeLabel, nextLink, decorateLanding, startRun, onReveal, renderResult, renderInbox,
    BLITZ, BLITZ_KEY, readBlitz, saveBlitz, nextCitySlug, blitzRows, saveBlitzRun, renderCityList,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = PP_DUEL;
  if (typeof window !== 'undefined') root.PP_DUEL = PP_DUEL;
})(typeof window !== 'undefined' ? window : globalThis);

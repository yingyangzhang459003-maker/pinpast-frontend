/**
 * V4 CP5 reveal extras for every mode (Daily 5, Countdown, City Blitz, friend duels, Warmup):
 *   - landmark card: era banner + self-hosted landmark photo + Commons credit, whenever the revealed item has a
 *     landmark photo in /packs/<pack>/landmark-credits.json (looked up by reveal.card.landmark.qid, then by item id);
 *   - hot-streak flame: display only. Consecutive pins under 50 km light a 2x..5x badge plus a soft rising chime
 *     (PP_SFX 'chime'; silent when muted, no pulse under prefers-reduced-motion). It never touches the score.
 * V4 CP11: atlasPhoto() puts the same photo + credit on the /italy event card (app.js _openAtlasEvent).
 * Injected on demand by app.js (_loadRevealFx); never referenced by index.html. Styles live in css/theater.css.
 * New file (not upstream code). GPL-3.0, see LICENSE.
 */
(function (root) {
  'use strict';

  const STREAK_KM = 50; // the green and yellow emoji tiers (pack.json emoji: 15 / 50 km)
  const STREAK_MIN = 2;
  const STREAK_MAX = 5;

  // ---------- pure helpers (unit-tested in tests/unit/reveal_fx.test.mjs) ----------
  function isHit(km) {
    if (km === null || km === undefined || km === '') return false;
    const n = Number(km);
    return Number.isFinite(n) && n >= 0 && n < STREAK_KM;
  }

  // Streak ending at round idx: count of consecutive hits idx, idx-1, ... (unknown rounds stop the count).
  function streakAt(kms, idx) {
    let n = 0;
    for (let i = idx; i >= 0; i--) {
      if (!kms || !isHit(kms[i])) break;
      n++;
    }
    return n;
  }

  // State machine: { n } -> next state after a reveal at km. A miss resets to 0 ("the flame goes out").
  function streakStep(state, km) {
    const n = state && Number.isFinite(state.n) ? state.n : 0;
    return { n: isHit(km) ? n + 1 : 0 };
  }

  // Badge model or null (no badge below 2 in a row); capped at 5x (five rounds).
  function flameBadge(n) {
    const k = Math.min(STREAK_MAX, Math.max(0, Math.floor(Number(n) || 0)));
    return k >= STREAK_MIN ? { n: k, level: k } : null;
  }

  // Landmark credit row for a reveal, or null. credits = landmark-credits.json.
  function landmarkFor(credits, reveal) {
    if (!credits || !reveal) return null;
    const lms = credits.landmarks || {};
    const lq = reveal.card && reveal.card.landmark && reveal.card.landmark.qid;
    if (lq && lms[lq]) return Object.assign({ qid: lq }, lms[lq]);
    const viaItem = credits.items && reveal.item_id ? credits.items[reveal.item_id] : null;
    if (viaItem && lms[viaItem]) return Object.assign({ qid: viaItem }, lms[viaItem]);
    return null;
  }

  function photoSrc(c) {
    const p = c && (c.local_path || (c.qid ? `/img/landmarks/${c.qid}.webp` : ''));
    return typeof p === 'string' && /^\/img\/landmarks\/Q[0-9]+\.webp$/.test(p) ? p : null;
  }

  function reducedMotion() {
    try { return Boolean(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (_) { return false; }
  }

  // ---------- DOM (app = the atlas controller) ----------
  const t = (k, v) => root.PP_COPY.t(k, v);

  function renderFlame(app, q, reveal) {
    const kms = (q.revealKms = q.revealKms || []);
    kms[q.idx] = reveal.km;
    const n = streakAt(kms, q.idx);
    q.streak = { n };
    const badge = flameBadge(n);
    const box = app._id('reveal-box');
    const old = app._id('streak-flame');
    if (old) old.remove();
    if (!badge || !box) return n;
    const el = app.h('span', {
      class: `streak-flame lv-${badge.level}${reducedMotion() ? '' : ' is-pulse'}`, id: 'streak-flame', role: 'status',
      'data-n': badge.n, 'aria-label': t('streak.aria_tpl', { n: badge.n }),
    }, app.h('i', { class: 'streak-icon', 'aria-hidden': 'true' }, '\u{1F525}'), ' ', t('streak.flame_tpl', { n: badge.n }));
    const verdict = box.querySelector('.verdict');
    if (verdict) verdict.append(el);
    else box.prepend(el);
    const S = root.PP_SFX;
    if (S && typeof S.play === 'function') {
      try { S.play('chime', badge.n); } catch (_) {}
    }
    return n;
  }

  // Self-hosted landmark photo + Commons credit (CC BY-SA needs author, licence link); removed if the image fails.
  function photoFigure(app, c, src, place) {
    const img = app.h('img', { class: 'pp-lm-photo', src, alt: t('reveal.photo_alt_tpl', { place }), loading: 'lazy', decoding: 'async', width: c.width || 640, height: c.height || 400 });
    const credit = app.h('figcaption', { class: 'pp-lm-credit small' });
    const txt = [c.author, c.license].filter(Boolean).join(' · ');
    const url = c.commons_page || c.license_url;
    if (txt) credit.append(`${t('theater.photo_credit_label')} `, url ? app.extLink(url, txt, 'pp-credit-link') : txt);
    const fig = app.h('figure', { class: 'pp-lm', 'data-lm': c.qid }, img, credit);
    img.onerror = () => fig.remove();
    return fig;
  }

  // Shared by the answer reveal and the /italy event card. ev = { card, item_id }; extra(c, place) = nodes before the figure.
  function mountPhoto(app, cardEl, ev, extra) {
    if (!cardEl || !ev || cardEl.querySelector('.pp-lm') || typeof app._theaterCredits !== 'function') return Promise.resolve(null);
    return app._theaterCredits().then((data) => {
      const c = landmarkFor(data, ev);
      const src = photoSrc(c);
      if (!c || !src || !cardEl.isConnected || cardEl.querySelector('.pp-lm')) return null;
      const place = (ev.card && ev.card.landmark && ev.card.landmark.name) || c.landmark_name || '';
      const fig = photoFigure(app, c, src, place);
      cardEl.prepend(...(extra ? extra(place) : []), fig);
      return fig;
    }).catch(() => null);
  }

  function renderLandmark(app, q, reveal) {
    const box = app._id('reveal-box');
    const item = q.items && q.items[q.idx];
    const year = (item && item.year) || (reveal.card && reveal.card.year) || '';
    return mountPhoto(app, box && box.querySelector('.learn-card'), reveal,
      (place) => [app.h('p', { class: 'pp-era-banner' }, t('reveal.era_tpl', { year, place }))]);
  }

  /** V4 CP11: landmark photo on the /italy atlas event card (ev = /api/atlas/events row: { item_id, card }). */
  function atlasPhoto(app, cardEl, ev) {
    if (!ev || !ev.card) return Promise.resolve(null);
    return mountPhoto(app, cardEl, { card: ev.card, item_id: ev.item_id }, null);
  }

  function onReveal(app, q, reveal) {
    if (!q || !reveal || app.challenge !== q) return null;
    const n = renderFlame(app, q, reveal);
    return { n, card: renderLandmark(app, q, reveal) };
  }

  const PP_REVEAL = { STREAK_KM, STREAK_MIN, STREAK_MAX, isHit, streakAt, streakStep, flameBadge, landmarkFor, photoSrc, onReveal, atlasPhoto };
  if (typeof module !== 'undefined' && module.exports) module.exports = PP_REVEAL;
  if (typeof window !== 'undefined') root.PP_REVEAL = PP_REVEAL;
})(typeof window !== 'undefined' ? window : globalThis);

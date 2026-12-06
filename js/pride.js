/**
 * V4 CP6 "Pride": preset identity (24 titles, 6 figurines, 5 camps), city stamp passport,
 * challenge-board identity chips and the spoiler-free "Ask a friend" text.
 * Lazy: injected by app.js (_loadPride) together with css/pride.css, never referenced by index.html.
 * Privacy: enum ids only (alias_id 0..23, figurine "01".."06", home_city 5 keys), no free text, no PII.
 */
(function (root) {
  'use strict';

  const t = (k, v) => root.PP_COPY.t(k, v);
  const ALIAS_COUNT = 24;
  const FIGURINES = {
    '01': '/img/figurines/01_venice_doge.webp',
    '02': '/img/figurines/02_renaissance_artist.webp',
    '03': '/img/figurines/03_papal_herald.webp',
    '04': '/img/figurines/04_alpine_knight.webp',
    '05': '/img/figurines/05_napoleon.webp',
    '06': '/img/figurines/06_garibaldi.webp',
  };
  const CAMPS = ['rome', 'florence', 'venice', 'south', 'north'];
  const CAMP_COLORS = { rome: '#8e2c1d', florence: '#6b3f8a', venice: '#1f5f7a', south: '#a5651a', north: '#3f6b3a' };
  // Passport: main tour + 5 City Blitz routes, in this order.
  const STAMPS = ['italy-warmup', 'city-rome', 'city-florence', 'city-venice', 'city-south', 'city-north'];
  const PROFILE_KEY = 'pp.profile';
  const BLITZ_KEY = 'pp.blitz';

  function storageOf() {
    try { return root.localStorage || null; } catch (_) { return null; }
  }

  function isAlias(v) {
    return Number.isInteger(v) && v >= 0 && v < ALIAS_COUNT;
  }

  /** Whitelist an arbitrary object down to the three enum fields. */
  function cleanProfile(p) {
    const o = p && typeof p === 'object' ? p : {};
    return {
      alias_id: isAlias(o.alias_id) ? o.alias_id : null,
      figurine: Object.prototype.hasOwnProperty.call(FIGURINES, o.figurine) ? o.figurine : null,
      home_city: CAMPS.includes(o.home_city) ? o.home_city : null,
    };
  }

  function hasProfile(p) {
    const c = cleanProfile(p);
    return c.alias_id !== null || c.figurine !== null || c.home_city !== null;
  }

  function figurineSrc(id) {
    return Object.prototype.hasOwnProperty.call(FIGURINES, id) ? FIGURINES[id] : null;
  }

  function aliasKey(id) {
    return isAlias(id) ? `pride.aliases.a${id}` : null;
  }

  function campKey(c) {
    return CAMPS.includes(c) ? `pride.camps.${c}` : null;
  }

  function readProfile(store) {
    const s = store === undefined ? storageOf() : store;
    if (!s) return cleanProfile(null);
    try { return cleanProfile(JSON.parse(s.getItem(PROFILE_KEY) || 'null')); } catch (_) { return cleanProfile(null); }
  }

  function writeProfile(store, p) {
    const s = store === undefined ? storageOf() : store;
    const c = cleanProfile(p);
    if (s) {
      try { s.setItem(PROFILE_KEY, JSON.stringify(c)); } catch (_) {}
    }
    return c;
  }

  function readBlitz(store) {
    const s = store === undefined ? storageOf() : store;
    if (!s) return {};
    try {
      const o = JSON.parse(s.getItem(BLITZ_KEY) || '{}');
      return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
    } catch (_) { return {}; }
  }

  /** Passport rows: done when the server lists the stamp or the local City Blitz record has a score. */
  function stampRows(serverStamps, blitzRecord) {
    const set = new Set(Array.isArray(serverStamps) ? serverStamps : []);
    const rec = blitzRecord || {};
    return STAMPS.map((slug) => ({
      slug,
      key: slug === 'italy-warmup' ? 'warmup' : slug.slice('city-'.length),
      done: set.has(slug) || Number.isFinite(Number(rec[slug])) && rec[slug] !== null && rec[slug] !== undefined,
    }));
  }

  function stampName(row) {
    return row.key === 'warmup' ? t('pride.stamp_warmup') : t(`blitz.name.${row.key}`);
  }

  /**
   * Spoiler-free share text for the current question: year + clue + the run link only.
   * Never includes answer coordinates, landmark names or the reveal card.
   */
  function askText(tr, o) {
    const clue = String(o.clue || '').replace(/\s+/g, ' ').trim();
    return tr('pride.ask_text_tpl', { brand: o.brand || '', year: o.year, clue, url: o.url || '' });
  }

  // V4 CP9: localized like every other public link (/zh/c/…); English (and node without PP_I18N) stays bare.
  function askUrl(app, q, lang) {
    const base = (app.baseUrl ? app.baseUrl() : '') || '';
    let path = '/daily';
    if (q && q.code) path = `/c/${q.code}`;
    else if (q && q.kind === 'quest' && q.slug) path = `/q/${q.slug}`;
    else if (q && q.kind === 'countdown') path = '/italy/daily';
    const S = root.PP_SHARE;
    return `${base}${S && S.localPath ? S.localPath(path, lang) : path}`;
  }

  async function copyText(text) {
    const nav = root.navigator || {};
    if (nav.clipboard && typeof nav.clipboard.writeText === 'function') {
      try { await nav.clipboard.writeText(text); return 'copied'; } catch (_) {}
    }
    return root.PP_SHARE ? root.PP_SHARE.share({ text }) : 'failed';
  }

  async function askFriend(app) {
    ensureCss();
    const q = app.challenge;
    if (!q || q.answered || q.finished) return null;
    const item = q.items[q.idx];
    if (!item) return null;
    const S = root.PP_SHARE;
    const ask = askUrl(app, q);
    // Pkg 1: the outbound ask link carries utm_source=share (askUrl itself stays a clean URL builder).
    const text = askText(t, { brand: app.brand && app.brand.name, year: item.year, clue: item.clue, url: S && typeof S.withShareRef === 'function' ? S.withShareRef(ask) : ask });
    const r = await copyText(text);
    if (r === 'copied') {
      // Top toast during play, so it never covers the map pin row or the confirm button at 390 px.
      const el = app._id ? app._id('toast') : null;
      if (el) {
        el.classList.add('is-top');
        clearTimeout(app._askToastTimer);
        app._askToastTimer = setTimeout(() => el.classList.remove('is-top'), 3000);
      }
      app.toast(t('pride.ask_copied'));
    }
    return text;
  }

  // ---------- small DOM pieces ----------
  function avatar(app, fig, size) {
    const src = figurineSrc(fig);
    if (!src) return app.h('span', { class: `pp-avatar is-empty s${size}`, 'aria-hidden': 'true' });
    return app.h('img', { class: `pp-avatar s${size}`, src, alt: t(`pride.figurines.f${fig}`), width: size, height: size, loading: 'lazy', decoding: 'async' });
  }

  function campSeal(app, camp) {
    const k = campKey(camp);
    if (!k) return null;
    return app.h('span', { class: `pp-camp camp-${camp}`, 'data-camp': camp, title: t(k) }, t(k));
  }

  /** Identity chip for a board row: 28 px figurine + preset title + camp seal. */
  function identityChip(app, p) {
    const c = cleanProfile(p);
    if (!hasProfile(c)) return null;
    const ak = aliasKey(c.alias_id);
    return app.h('span', { class: 'pp-id', 'data-alias': c.alias_id === null ? '' : String(c.alias_id), 'data-figurine': c.figurine || '' },
      avatar(app, c.figurine, 28),
      ak ? app.h('span', { class: 'pp-alias' }, t(ak)) : null,
      campSeal(app, c.home_city));
  }

  function ensureCss() {
    const doc = root.document;
    if (!doc) return null;
    let link = doc.getElementById('pride-css');
    if (!link) {
      link = doc.createElement('link');
      link.id = 'pride-css';
      link.rel = 'stylesheet';
      link.href = '/css/pride.css';
      doc.head.appendChild(link);
    }
    return link;
  }

  // ---------- Home: identity pill + passport ----------
  function fillIdentity(app, card, p) {
    card.textContent = '';
    const c = cleanProfile(p);
    const btn = app.h('button', { type: 'button', class: 'pp-id-btn', id: 'home-identity-btn' });
    if (hasProfile(c)) {
      const ak = aliasKey(c.alias_id);
      btn.append(avatar(app, c.figurine, 32),
        app.h('span', { class: 'pp-alias' }, ak ? t(ak) : t('pride.picker_title')),
        campSeal(app, c.home_city) || '',
        app.h('span', { class: 'pp-edit small' }, t('pride.badge_edit')));
      card.dataset.state = 'set';
    } else {
      btn.append(app.h('span', { class: 'pp-avatar is-empty s32', 'aria-hidden': 'true' }), app.h('span', { class: 'pp-alias' }, t('pride.badge_cta')));
      card.dataset.state = 'empty';
    }
    btn.addEventListener('click', () => openPicker(app));
    card.append(btn);
  }

  function fillPassport(app, card, rows) {
    card.textContent = '';
    const done = rows.filter((r) => r.done).length;
    card.append(app.h('div', { class: 'pp-pass-head' },
      app.h('h2', {}, t('pride.passport_title')),
      app.h('span', { class: 'small pp-pass-count', id: 'passport-count' }, t('pride.passport_count_tpl', { done, n: rows.length }))));
    const list = app.h('ul', { class: 'pr-stamps', 'aria-label': t('pride.passport_title') });
    for (const r of rows) {
      const name = stampName(r);
      const label = t(r.done ? 'pride.stamp_done_tpl' : 'pride.stamp_todo_tpl', { name });
      const seal = app.h('span', { class: 'pp-seal', 'aria-hidden': 'true' }, name.charAt(0));
      const inner = [seal, app.h('span', { class: 'pr-stamp-name' }, name)];
      // V4 CP14: a done stamp is a replay link too (beat the personal best, chronicle #result-pb).
      const aria = r.done ? `${label}. ${t('pride.stamp_replay_tpl', { name })}` : label;
      const el = app.h('a', { class: `pr-stamp ${r.done ? 'is-done' : 'is-todo'}`, href: `/q/${r.slug}`, 'data-route': '', 'aria-label': aria, title: aria }, ...inner);
      list.append(app.h('li', { id: `stamp-${r.key}`, 'data-slug': r.slug, 'data-done': r.done ? '1' : '0' }, el));
    }
    card.append(list);
    // V4 CP16: 6/6 ceremony line + full-passport share copy.
    const full = rows.length > 0 && done === rows.length;
    if (card.classList) card.classList.toggle('is-complete', full);
    if (full) card.append(app.h('p', { class: 'pp-pass-complete', id: 'passport-complete', role: 'status' }, t('pride.passport_complete')));
    // V4 CP14: share only with at least one stamp (no "0 stamps" brag).
    if (done < 1) return;
    card.append(app.h('button', {
      type: 'button', id: 'passport-share', class: 'btn link pp-pass-share',
      onclick: async () => {
        const S = root.PP_SHARE;
        const url = `${(app.baseUrl ? app.baseUrl() : '') || ''}${S && S.localPath ? S.localPath('/') : '/'}`;
        const text = passportShareText(t, { alias: aliasLabel(app._profile), done, n: rows.length, url, full });
        const res = S ? await S.share({ text, url }) : 'failed';
        if (res === 'copied' && app.toast) app.toast(t('result.copied'));
      },
    }, t('pride.passport_share_btn')));
  }

  function aliasLabel(p) {
    const ak = p ? aliasKey(p.alias_id) : null;
    return ak ? t(ak) : '';
  }

  /** V4 CP14: {who} is "alias · " with a profile title, empty otherwise. V4 CP16: o.full (6/6) uses the full-passport copy. */
  function passportShareText(tr, o) {
    const full = Boolean(o.full) && o.n > 0 && o.done === o.n;
    return tr(full ? 'pride.passport_share_full_tpl' : 'pride.passport_share_tpl', { who: o.alias ? `${o.alias} · ` : '', done: o.done, n: o.n, url: o.url });
  }

  // ---------- V4 CP17: honest pre-play streak line (profile.streak, client play date) ----------
  const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;
  function ymdUtc(v) {
    const m = typeof v === 'string' ? YMD.exec(v) : null;
    if (!m) return null;
    const y = Number(m[1]); const mo = Number(m[2]); const d = Number(m[3]);
    const ms = Date.UTC(y, mo - 1, d);
    const back = new Date(ms);
    // Reject calendar overflow such as 2026-02-30.
    if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
    return ms;
  }
  /** Whole calendar days from fromYmd to toYmd, or null when either is not a valid YYYY-MM-DD. */
  function dayDiff(fromYmd, toYmd) {
    const a = ymdUtc(fromYmd);
    const b = ymdUtc(toYmd);
    if (a === null || b === null) return null;
    return Math.round((b - a) / 86400000);
  }
  /**
   * today must be app.playDate() (the date the Worker counts the Daily under), never server UTC.
   * keep: yesterday (or two days ago with a shield) and cur >= 1. best: an old best >= 2.
   * null: no streak, already played today (CP16b #daily-note owns that line), or nothing worth showing.
   */
  function homeStreakState(streak, today) {
    if (!streak || typeof streak !== 'object' || (!streak.cur && !streak.best)) return null;
    const gap = dayDiff(streak.last_date, today);
    if (gap !== null && gap <= 0) return null;
    const cur = streak.cur;
    const best = streak.best;
    if ((gap === 1 || (gap === 2 && Number(streak.shields) > 0)) && Number.isInteger(cur) && cur >= 1) {
      return { kind: 'keep', cur, best: Number.isInteger(best) && best >= cur ? best : cur };
    }
    if (Number.isInteger(best) && best >= 2) return { kind: 'best', best };
    return null;
  }

  function streakNode(app, st) {
    if (!st) return null;
    if (st.kind === 'keep') {
      return app.h('a', { id: 'home-streak', href: '/daily', 'data-route': '', class: 'home-streak is-keep', 'data-kind': 'keep', 'data-cur': String(st.cur) },
        t('pride.streak_keep_tpl', { n: st.cur }));
    }
    return app.h('p', { id: 'home-streak', class: 'small home-streak is-best', 'data-kind': 'best', 'data-best': String(st.best) },
      t('pride.streak_best_tpl', { n: st.best }));
  }

  /** Replace #home-streak right after the identity pill. Returns the new node or null. */
  function placeHomeStreak(app, idCard, streak) {
    const old = app._id('home-streak');
    if (old) old.remove();
    if (!idCard || !idCard.isConnected) return null;
    const today = typeof app.playDate === 'function' ? app.playDate() : null;
    const el = streakNode(app, today ? homeStreakState(streak, today) : null);
    if (!el) return null;
    el.hidden = Boolean(idCard.hidden);
    idCard.after(el);
    return el;
  }

  function renderHome(app) {
    const view = app._id('view');
    const home = view && view.querySelector('.panel.home');
    if (!home || app._id('home-identity')) return null;
    const css = ensureCss();
    const waitCss = Boolean(css && !css.sheet && typeof css.addEventListener === 'function');
    const idCard = app.h('div', { class: 'home-identity', id: 'home-identity', hidden: waitCss || null });
    const pass = app.h('section', { class: 'panel home-passport', id: 'home-passport', hidden: waitCss || null });
    if (waitCss) {
      const show = () => {
        idCard.hidden = false; pass.hidden = false;
        const sk = app._id('home-streak');
        if (sk) sk.hidden = false;
      };
      css.addEventListener('load', show, { once: true });
      css.addEventListener('error', show, { once: true });
      setTimeout(show, 1500);
    }
    const local = readProfile();
    app._profile = local;
    fillIdentity(app, idCard, local);
    fillPassport(app, pass, stampRows([], readBlitz()));
    home.prepend(idCard);
    const blitz = app._id('home-blitz');
    const inbox = app._id('home-inbox');
    const anchor = (blitz && blitz.parentNode === home.parentNode && blitz) || (inbox && inbox.parentNode === home.parentNode && inbox) || home;
    anchor.after(pass);
    if (root.PP_API) {
      root.PP_API.get('/api/me/profile').then((res) => {
        if (!res) return;
        const p = cleanProfile(res);
        // Server is the source of truth when it has a profile; otherwise keep the local pick.
        const use = hasProfile(p) ? writeProfile(undefined, p) : local;
        app._profile = use;
        if (idCard.isConnected) fillIdentity(app, idCard, use);
        if (pass.isConnected) fillPassport(app, pass, stampRows(res.stamps, readBlitz()));
        placeHomeStreak(app, idCard, res.streak);
      }).catch(() => {});
    }
    return { idCard, pass };
  }

  // Keep the passport after the City Blitz list once duel.js has added it.
  function placePassport(app) {
    const pass = app._id('home-passport');
    const blitz = app._id('home-blitz');
    if (pass && blitz && blitz.nextSibling !== pass) blitz.after(pass);
  }

  // ---------- picker modal ----------
  function closePicker() {
    const m = root.document.getElementById('pride-modal');
    if (m) m.remove();
  }

  function openPicker(app) {
    ensureCss();
    closePicker();
    const h = app.h;
    const cur = cleanProfile(app._profile || readProfile());
    const draft = { alias_id: cur.alias_id === null ? Math.floor(Math.random() * ALIAS_COUNT) : cur.alias_id, figurine: cur.figurine, home_city: cur.home_city };
    const figGrid = h('div', { class: 'pr-fig-grid', role: 'radiogroup', 'aria-label': t('pride.figurine_label') });
    const paint = () => {
      figGrid.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', b.dataset.fig === draft.figurine ? 'true' : 'false'));
      aliasSel.value = String(draft.alias_id);
      campGrid.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', (b.dataset.camp || '') === (draft.home_city || '') ? 'true' : 'false'));
    };
    for (const id of Object.keys(FIGURINES)) {
      const b = h('button', { type: 'button', class: 'pr-fig', role: 'radio', 'data-fig': id, id: `pride-fig-${id}`, 'aria-label': t(`pride.figurines.f${id}`) },
        h('img', { src: FIGURINES[id], alt: '', width: 72, height: 72, loading: 'lazy', decoding: 'async' }),
        h('span', { class: 'small' }, t(`pride.figurines.f${id}`)));
      b.addEventListener('click', () => { draft.figurine = id; paint(); });
      figGrid.append(b);
    }
    const aliasSel = h('select', { id: 'pride-alias', class: 'pp-alias-select' });
    for (let i = 0; i < ALIAS_COUNT; i++) aliasSel.append(h('option', { value: String(i) }, t(`pride.aliases.a${i}`)));
    aliasSel.addEventListener('change', () => { draft.alias_id = Number(aliasSel.value); });
    const shuffle = h('button', { type: 'button', class: 'btn link', id: 'pride-shuffle' }, t('pride.alias_random'));
    shuffle.addEventListener('click', () => {
      let n = Math.floor(Math.random() * (ALIAS_COUNT - 1));
      if (n >= draft.alias_id) n += 1;
      draft.alias_id = n;
      paint();
    });
    const campGrid = h('div', { class: 'pp-camp-grid', role: 'radiogroup', 'aria-label': t('pride.camp_label') });
    for (const c of [...CAMPS, '']) {
      const b = h('button', { type: 'button', class: `pp-camp-opt${c ? ` camp-${c}` : ''}`, role: 'radio', 'data-camp': c, id: `pride-camp-${c || 'none'}` },
        c ? t(`pride.camps.${c}`) : t('pride.camp_none'));
      b.addEventListener('click', () => { draft.home_city = c || null; paint(); });
      campGrid.append(b);
    }
    const msg = h('p', { class: 'form-error', role: 'alert' });
    const save = h('button', { type: 'button', class: 'btn primary', id: 'pride-save' }, t('pride.save_btn'));
    const cancel = h('button', { type: 'button', class: 'btn secondary', id: 'pride-cancel' }, t('pride.cancel_btn'));
    cancel.addEventListener('click', closePicker);
    save.addEventListener('click', async () => {
      save.disabled = true;
      const body = cleanProfile(draft);
      try {
        const res = root.PP_API ? await root.PP_API.put('/api/me/profile', body) : body;
        const p = writeProfile(undefined, res || body);
        app._profile = p;
        // V4 CP16b: any profile GET still in flight is now stale and must not repaint over this save.
        bumpSeq(app);
        closePicker();
        refreshAfterSave(app, p);
        app.toast(t('pride.saved'));
      } catch (e) {
        save.disabled = false;
        msg.textContent = t((e && e.messageKey) || 'err.server');
      }
    });
    const modal = h('div', { class: 'pride-modal', id: 'pride-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'pride-title' },
      h('div', { class: 'pride-inner' },
        h('h2', { id: 'pride-title' }, t('pride.picker_title')),
        h('p', { class: 'small muted' }, t('pride.picker_sub')),
        h('h3', {}, t('pride.figurine_label')), figGrid,
        h('label', { for: 'pride-alias' }, t('pride.alias_label')),
        h('div', { class: 'pp-alias-row' }, aliasSel, shuffle),
        h('h3', {}, t('pride.camp_label')), campGrid,
        msg,
        h('div', { class: 'pp-actions' }, save, cancel)));
    modal.addEventListener('click', (e) => { if (e.target === modal) closePicker(); });
    modal.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePicker(); });
    root.document.body.append(modal);
    paint();
    const first = figGrid.querySelector('[aria-checked="true"]') || figGrid.querySelector('button');
    if (first) first.focus();
    return modal;
  }

  // ---------- challenge landing + rematch ----------
  function validCamp(p) {
    const v = p && p.home_city;
    return CAMPS.includes(v) ? v : null;
  }

  /**
   * V4 CP15b camp spark (pure). Compares me (viewer) with from (challenger). When me has no camp
   * (or the caller passes null because the viewer is the challenger), the top-ranked finished friend
   * with a valid camp (not the viewer's own row) stands in. Self side first: a = me, else a = from.
   * Returns {kind:'rival', a, b} | {kind:'same', a} | null; only the 5 enum camps count.
   */
  function campSpark(me, from, friends) {
    const f = validCamp(from);
    if (!f) return null;
    let a = validCamp(me);
    let b = f;
    if (!a) {
      const top = (Array.isArray(friends) ? friends : []).find((x) => x && !x.is_you && validCamp(x));
      if (!top) return null;
      a = f;
      b = validCamp(top);
    }
    return a === b ? { kind: 'same', a } : { kind: 'rival', a, b };
  }

  function sparkNode(app, spark) {
    if (!spark) return null;
    const camp = (k) => t(`pride.camps.${k}`);
    const text = spark.kind === 'rival'
      ? t('pride.camp_rival_tpl', { a: camp(spark.a), b: camp(spark.b) })
      : t('pride.camp_same_tpl', { a: camp(spark.a) });
    return app.h('p', { class: `small camp-spark spark-${spark.a}`, id: 'camp-spark', 'data-kind': spark.kind, 'data-a': spark.a, 'data-b': spark.b || spark.a }, text);
  }

  function placeSpark(app, spark, anchor) {
    const old = root.document.getElementById('camp-spark');
    if (old) old.remove();
    const node = sparkNode(app, spark);
    if (node && anchor) anchor.after(node);
    return node;
  }

  // ---------- V4 CP16b: set identity in place (/c/ board + rematch card) ----------
  function bumpSeq(app) {
    app._sparkSeq = (Number(app._sparkSeq) || 0) + 1;
    return app._sparkSeq;
  }

  /** One guarded GET /api/me/profile: resolves the clean server profile, or null when stale, detached or failed. */
  function serverProfile(app, node) {
    if (!root.PP_API) return Promise.resolve(null);
    const seq = bumpSeq(app);
    return root.PP_API.get('/api/me/profile').then((res) => {
      if (app._sparkSeq !== seq || !node.isConnected) return null;
      return { p: cleanProfile(res && (res.profile || res)) };
    }).catch(() => null);
  }

  function ctaText(other) {
    const camp = validCamp(other);
    return camp ? t('pride.set_cta_camp_tpl', { a: t(`pride.camps.${camp}`) }) : t('pride.set_cta');
  }

  function setCta(app, other) {
    return app.h('button', { type: 'button', id: 'pride-set-cta', class: 'btn link pride-set-cta', 'data-camp': validCamp(other) || '', onclick: () => openPicker(app) }, ctaText(other));
  }

  /** The challenger revisiting (played, no own row) is compared with the top friend, never with itself. */
  function boardIsFrom(c) {
    return Boolean(c.you_played) && !(c.friends || []).some((f) => f && f.is_you);
  }

  function boardSpark(app, section, c, profile) {
    const board = section.querySelector('#friend-board');
    const friends = c.friends || [];
    const me = boardIsFrom(c) ? null : cleanProfile(profile);
    if (board) placeSpark(app, campSpark(me, c.from_profile, friends), board);
  }

  /** Own row chip: replace or prepend .pp-id only; the li text, data-podium and data-medal stay. */
  function setYouChip(app, section, p) {
    const you = section.querySelector('#friend-board > li.is-you');
    if (!you) return;
    const old = you.querySelector('.pp-id');
    if (old) old.remove();
    const chip = identityChip(app, p);
    if (chip) you.prepend(chip);
  }

  // A player already on the board without a local identity: ask the server once; set it in place or offer the CTA
  // at the very end of the section (after #landing-actions, so board, spark, actions keep their order).
  function boardCta(app, section, c) {
    if (!c.you_played || section.querySelector('#pride-set-cta')) return;
    if (hasProfile(app._profile || readProfile())) return;
    serverProfile(app, section).then((r) => {
      if (!r) return;
      if (hasProfile(r.p)) {
        app._profile = writeProfile(undefined, r.p);
        refreshAfterSave(app, app._profile);
      } else if (!section.querySelector('#pride-set-cta')) {
        section.append(setCta(app, boardIsFrom(c) ? null : c.from_profile));
      }
    });
  }

  // V4 CP21 (R10-1): solo #result, no identity anywhere: "sign this score" right before .secondary-row
  // (outside .result-actions, so #result-next / #stamp-banner / #chr-best / #result-chronicle keep their order).
  function soloCta(app, q) {
    if (!q || q.code) return null;
    const result = app._id('result');
    const sec = result && result.querySelector('.result-actions.secondary-row');
    if (!result || !sec || result.querySelector('#pride-set-cta') || result.querySelector('#result-identity')) return null;
    const css = ensureCss();
    if (hasProfile(app._profile || readProfile())) return null;
    return serverProfile(app, result).then((r) => {
      if (!r) return null;
      if (hasProfile(r.p)) {
        app._profile = writeProfile(undefined, r.p);
        refreshAfterSave(app, app._profile);
        return null;
      }
      if (!result.isConnected || !sec.isConnected || result.querySelector('#pride-set-cta')) return null;
      const waitCss = Boolean(css && !css.sheet && typeof css.addEventListener === 'function');
      const btn = app.h('button', { type: 'button', id: 'pride-set-cta', class: 'btn link pride-set-cta', 'data-solo': '1', hidden: waitCss || null, onclick: () => openPicker(app) }, t('pride.sign_cta'));
      if (waitCss) {
        const show = () => { btn.hidden = false; };
        css.addEventListener('load', show, { once: true });
        css.addEventListener('error', show, { once: true });
        setTimeout(show, 1500);
      }
      sec.before(btn);
      return btn;
    });
  }

  /** Solo #result after a save: drop the CTA, show the compact identity line before .secondary-row. */
  function soloIdentity(app, p) {
    const result = app._id('result');
    if (!result || app._id('duel-rematch')) return;
    const cta = result.querySelector('#pride-set-cta');
    if (cta) cta.remove();
    const old = result.querySelector('#result-identity');
    if (old) old.remove();
    const sec = result.querySelector('.result-actions.secondary-row');
    const chip = hasProfile(p) && sec ? identityChip(app, p) : null;
    if (chip) sec.before(app.h('p', { id: 'result-identity', class: 'result-identity' }, chip));
  }

  /** After a save (or a server profile found later): repaint home pill, /c/ board and rematch card without reload. */
  function refreshAfterSave(app, p) {
    const doc = root.document;
    const idCard = app._id('home-identity');
    if (idCard) fillIdentity(app, idCard, p);
    const section = doc.querySelector('.challenge-landing');
    const c = app._prideBoardCtx;
    if (section && c && String(section.getAttribute('data-code')) === String(c.code)) {
      const cta = section.querySelector('#pride-set-cta');
      if (cta) cta.remove();
      setYouChip(app, section, p);
      boardSpark(app, section, c, p);
    }
    const card = app._id('duel-rematch');
    if (card) {
      for (const sel of ['#duel-vs', '#camp-spark', '#pride-set-cta']) {
        const n = card.querySelector(sel);
        if (n) n.remove();
      }
      decorateRematch(app);
    }
    soloIdentity(app, p);
  }

  function decorateBoard(app, c) {
    ensureCss();
    const section = root.document.querySelector('.challenge-landing');
    if (!section || !c) return null;
    app._duelFromProfile = c.from_profile ? cleanProfile(c.from_profile) : null;
    const chip = c.from_profile ? identityChip(app, c.from_profile) : null;
    if (chip && !section.querySelector('#challenge-from-id')) {
      chip.id = 'challenge-from-id';
      const h1 = section.querySelector('h1');
      if (h1) h1.after(chip);
    }
    const rows = [...section.querySelectorAll('#friend-board > li:not(.muted)')];
    rows.forEach((li, i) => {
      const f = (c.friends || [])[i];
      if (!f || li.querySelector('.pp-id')) return;
      const id = identityChip(app, f);
      if (id) li.prepend(id);
    });
    // CP15b: spark right after #friend-board (before #landing-actions). The challenger revisiting
    // (played, but no own row) is compared with the top friend instead of with itself.
    const board = section.querySelector('#friend-board');
    const friends = c.friends || [];
    const isFrom = Boolean(c.you_played) && !friends.some((f) => f && f.is_you);
    const me = isFrom ? null : cleanProfile(app._profile || readProfile());
    if (board) placeSpark(app, campSpark(me, c.from_profile, friends), board);
    app._prideBoardCtx = c;
    boardCta(app, section, c);
    return chip;
  }

  function vsRow(app, card, me, them) {
    const mine = identityChip(app, me);
    const theirs = them ? identityChip(app, them) : null;
    if (!mine && !theirs) return null;
    const row = app.h('div', { class: 'pp-vs', id: 'duel-vs' },
      mine ? app.h('span', { class: 'pp-vs-side is-you' }, mine, app.h('span', { class: 'small pp-you' }, t('pride.you_tag'))) : null,
      theirs ? app.h('span', { class: 'pp-vs-side' }, theirs) : null);
    const h2 = card.querySelector('h2');
    if (h2) h2.after(row);
    else card.prepend(row);
    // CP15b: only when both sides have a camp (no friend stand-in here).
    placeSpark(app, validCamp(me) && validCamp(them) ? campSpark(me, them, []) : null, row);
    return row;
  }

  function decorateRematch(app) {
    ensureCss();
    const card = app._id('duel-rematch');
    if (!card || card.querySelector('.pp-vs') || card.querySelector('#pride-set-cta')) return null;
    const me = cleanProfile(app._profile || readProfile());
    const them = app._duelFromProfile;
    const row = vsRow(app, card, me, them);
    if (hasProfile(me)) {
      // CP15b: a camp saved on another device is read from the server once when the local copy has none.
      if (!validCamp(me) && validCamp(them)) {
        serverProfile(app, card).then((r) => {
          if (r && validCamp(r.p) && row && row.isConnected) placeSpark(app, campSpark(r.p, them, []), row);
        });
      }
      return row;
    }
    // V4 CP16b: no local identity (whatever the opponent has). The server decides: a profile from another
    // device is set in place; an empty one gets #pride-set-cta after .duel-actions (never in .result-actions).
    serverProfile(app, card).then((r) => {
      if (!r) return;
      if (hasProfile(r.p)) {
        app._profile = writeProfile(undefined, r.p);
        refreshAfterSave(app, app._profile);
        return;
      }
      if (card.querySelector('#pride-set-cta')) return;
      const btn = setCta(app, them);
      const acts = card.querySelector('.duel-actions');
      if (acts && acts.parentNode === card) acts.after(btn);
      else card.append(btn);
    });
    return row;
  }

  // ---------- poster ----------
  function loadImage(src, timeoutMs) {
    return new Promise((resolve) => {
      if (!src || typeof root.Image !== 'function') return resolve(null);
      const img = new root.Image();
      let done = false;
      const finish = (v) => { if (!done) { done = true; resolve(v); } };
      const timer = setTimeout(() => finish(null), timeoutMs || 1500);
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      img.onload = () => { clearTimeout(timer); finish(img.complete && img.naturalWidth > 0 ? img : null); };
      img.onerror = () => { clearTimeout(timer); finish(null); };
      img.src = src;
    });
  }

  /** Poster identity block: preset title, camp, figurine image (null when nothing was picked). */
  async function posterIdentity(app, timeoutMs) {
    const p = cleanProfile(app._profile || readProfile());
    if (!hasProfile(p)) return null;
    const ak = aliasKey(p.alias_id);
    const ck = campKey(p.home_city);
    return {
      alias: ak ? t(ak) : null,
      camp: ck ? t(ck) : null,
      campColor: p.home_city ? CAMP_COLORS[p.home_city] : null,
      figurine: p.figurine,
      img: p.figurine ? await loadImage(figurineSrc(p.figurine), timeoutMs) : null,
    };
  }

  /** Duel ribbon text from /api/finish challenge_compare (null outside /c/ runs). */
  function duelRibbon(tr, cmp) {
    if (!cmp || !cmp.outcome) return null;
    if (cmp.outcome === 'win') return { outcome: 'win', text: tr('pride.vs_win') };
    if (cmp.outcome === 'tie') return { outcome: 'tie', text: tr('pride.vs_tie') };
    const gap = Math.max(0, Math.round(Number(cmp.from_total) - Number(cmp.you_total)) || 0);
    return { outcome: 'lose', text: tr('pride.vs_lose_tpl', { pts: gap }) };
  }

  const PP_PRIDE = {
    ALIAS_COUNT, FIGURINES, CAMPS, CAMP_COLORS, STAMPS, PROFILE_KEY,
    cleanProfile, hasProfile, figurineSrc, aliasKey, campKey, readProfile, writeProfile, stampRows,
    askText, askUrl, askFriend, identityChip, renderHome, placePassport, openPicker, closePicker,
    decorateBoard, decorateRematch, refreshAfterSave, soloCta, ctaText, campSpark, dayDiff, homeStreakState, placeHomeStreak, posterIdentity, duelRibbon, loadImage, fillPassport, passportShareText,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = PP_PRIDE;
  if (typeof window !== 'undefined') root.PP_PRIDE = PP_PRIDE;
})(typeof window !== 'undefined' ? window : globalThis);

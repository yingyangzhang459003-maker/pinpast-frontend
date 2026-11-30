/**
 * Pinpoint Quiz Module — attaches run loading, pin preview, server-scored reveal, great-circle arc,
 * three-part learning card and result page onto the atlas controller prototype.
 * Upstream header: "Ancient Place Pinpoint Quiz Module … Attaches quiz deck construction, clue sanitization,
 * SVG ring/chip rendering, and scoring methods onto HistoricalAtlasController.prototype."
 * Derived from DeanChensj/jiangshan-map@b51504d (js/atlas_quiz.js, 992 lines; structure, method names, install hook kept)
 * Modified by the brand contributors (name in packs/_shared/brand.json), 2026:
 *   - local scoring tables and scoreLocateKm 80/200/400/700 km bands removed; pts come only from POST /api/guess.
 *     scoreLocateKm(km, S) remains as a pure function for the front/back-end fixture comparison test;
 *   - _sanitizeChallengeClue, _buildChallengeDeck (ROUND=[2,2,1], Math.random) and the place-name chips removed;
 *     runs come from /api/daily, /api/countdown, /api/quest/:slug via _loadRun();
 *   - _evaluateLocateClick posts the guess; _renderChallengeAnsweredVerdict renders the three-part card.
 * GPL-3.0, see LICENSE.
 */
(function () {
  'use strict';

  // Bound at install time so this file may load before or after js/app.js.
  let HistoricalAtlasController = null;
  const t = (k, v) => window.PP_COPY.t(k, v);
  const KEY_STEP = 8; // screen pixels per arrow-key press

  // Same curve as the Worker; used only by tests/unit to assert both sides agree on the fixtures.
  // V2A-1 square colour chip: index of the pack.emoji band for a distance (0 = closest).
  function emojiTier(km, bands) {
    const list = bands || [];
    for (let i = 0; i < list.length; i++) if (list[i].lt_km === null || Number(km) < list[i].lt_km) return i;
    return Math.max(0, list.length - 1);
  }

  function scoreLocateKm(km, S) {
    return Math.round(1000 * Math.exp(-km / S));
  }

  class AtlasQuizMixin {
    async _loadRun(kind, params) {
      const api = window.PP_API;
      const ch = params.challengeCode || undefined;
      if (kind === 'daily') return api.get('/api/daily', { pack: this.pack.id, d: params.date, challenge: ch });
      if (kind === 'countdown') return api.get('/api/countdown', { pack: this.pack.id, d: params.date, challenge: ch });
      return api.get(`/api/quest/${params.slug}`, { challenge: ch });
    }

    _syncChallengeScrubberState(locked) {
      const dock = this._id('scrubber-dock');
      if (dock) dock.classList.toggle('is-challenge-locked', Boolean(locked));
      const inp = this._id('inp-year');
      if (inp) inp.disabled = Boolean(locked);
    }

    async startChallenge(opts) {
      const o = opts || {};
      const view = this._id('view');
      let run;
      try {
        run = o.preloaded || (await this._loadRun(o.kind, o));
      } catch (e) {
        if (e.code === 'NOT_FOUND') {
          const key = o.kind === 'countdown' ? 'empty.no_countdown' : o.kind === 'daily' ? 'empty.no_daily' : 'err.not_found';
          view.append(this.h('section', { class: 'panel' }, this.h('p', { role: 'status' }, t(key)), this.h('a', { href: '/', 'data-route': '', class: 'btn secondary' }, t('nav.home'))));
          return;
        }
        if (e.code === 'LOCKED') {
          this.renderPaywall(view, Object.assign({ returnPath: location.pathname }, e.detail || {}));
          return;
        }
        throw e;
      }
      this.grpEvents.textContent = '';
      this._hintOn = false;
      this.challenge = {
        kind: o.kind,
        slug: o.slug || run.slug || null,
        date: run.date || o.date || this.today(),
        code: o.challengeCode || null,
        run,
        items: run.items || [],
        idx: 0,
        token: run.token,
        reveals: [],
        pending: null,
        answered: false,
        busy: false,
        finished: false,
        result: null,
        hintUsed: false,
      };
      const vf = this._id('viewport-frame');
      if (vf) vf.classList.add('has-active-challenge');
      if (run.played) {
        this.challenge.finished = true;
        this.challenge.result = run.played;
        this._renderResult(run.played);
        return;
      }
      this._syncChallengeScrubberState(true);
      if (o.challengeCode && typeof this._duel === 'function') this._duel('startRun', this.challenge);
      window.PP_PACK.prefetch(this.challenge.items.map((i) => i.year));
      if (typeof this._loadRevealFx === 'function') this._loadRevealFx().catch(() => {});
      this.presentChallengeRound();
    }

    stopChallenge() {
      this._clearChallengeTimers();
      this.challenge = null;
      const hud = this._id('duel-hud');
      if (hud) hud.remove();
      if (this.grpChallenge) this.grpChallenge.textContent = '';
      const vf = this._id('viewport-frame');
      if (vf) vf.classList.remove('has-active-challenge', 'is-challenge-answered', 'is-challenge-finished');
      this._syncChallengeScrubberState(false);
      if (window.PP_QuizPoster) window.PP_QuizPoster.close();
      this._hintOn = false;
      if (typeof this._theaterClear === 'function') this._theaterClear();
      if (typeof this._syncMapChrome === 'function') this._syncMapChrome();
    }

    presentChallengeRound() {
      // V3 CP3: the tour runs the story-theater transition first (no-op elsewhere).
      if (typeof this._theaterTransition === 'function' && this._theaterTransition(this.challenge.idx, () => this._presentRoundNow())) return;
      this._presentRoundNow();
    }

    _presentRoundNow() {
      const q = this.challenge;
      const item = q.items[q.idx];
      q.pending = null;
      q.answered = false;
      this.grpChallenge.textContent = '';
      this.setYear(item.year, { immediate: true });
      this._resetCamera(true);
      this._renderChallengeQuestionText();
      if (typeof this._tourDecorate === 'function') this._tourDecorate(item, q.idx);
      if (typeof this._syncMapChrome === 'function') this._syncMapChrome();
      this._syncChallengeMobileDock();
      this._startChallengeTimers();
    }

    _renderChallengeQuestionText() {
      const q = this.challenge;
      const item = q.items[q.idx];
      const h = this.h;
      const view = this._id('view');
      const keep = view.querySelector('#countdown-left');
      view.textContent = '';
      if (keep) view.append(keep);
      const confirm = h('button', { type: 'button', class: 'btn primary btn-confirm', id: 'btn-confirm', disabled: true }, t('play.confirm_btn'));
      confirm.addEventListener('click', () => this._evaluateLocateClick());
      const clear = h('button', { type: 'button', class: 'btn secondary', id: 'btn-clear', disabled: true }, t('play.cancel_btn'));
      clear.addEventListener('click', () => {
        q.pending = null;
        this.grpChallenge.textContent = '';
        this._syncChallengeMobileDock();
      });
      // V4 CP6: spoiler-free "Ask a friend" (year + clue + link only); hidden once the guess is scored.
      const ask = typeof this._pride === 'function' ? h('button', { type: 'button', class: 'btn link btn-ask-friend', id: 'btn-ask-friend' }, t('pride.ask_btn')) : null;
      if (ask) ask.addEventListener('click', () => this._pride('askFriend'));
      view.append(h('section', { class: 'panel play', id: 'play-panel', 'data-idx': q.idx, 'data-item': item.item_id, 'data-year': item.year },
        h('div', { class: 'play-head' },
          h('span', { class: 'progress', id: 'q-progress' }, t('play.progress_tpl', { i: q.idx + 1, n: q.items.length })),
          h('span', { class: 'year-chip', id: 'q-year' }, t('play.year_tpl', { year: item.year }))),
        h('p', { class: 'clue', id: 'q-clue' }, item.clue),
        h('p', { class: 'prompt play-hint' }, t('play.prompt')),
        h('p', { class: 'small play-hint', id: 'q-hint' }, t('play.tap_hint')),
        h('p', { class: 'small timer-hint', id: 'timer-hint', 'aria-live': 'polite' }),
        h('div', { class: 'play-actions' }, confirm, clear, ask),
        h('div', { id: 'reveal-box', 'aria-live': 'polite' })));
    }

    // 45 s soft timer: hint at hint_sec, reassurance at soft_sec; never penalises, never auto-submits.
    _startChallengeTimers() {
      this._clearChallengeTimers();
      const tm = this.pack.timer;
      const show = (key) => {
        const el = this._id('timer-hint');
        if (el && this.challenge && !this.challenge.answered) el.textContent = t(key);
      };
      this._timerA = setTimeout(() => show('play.timer_hint'), tm.hint_sec * 1000);
      this._timerB = setTimeout(() => show('play.timer_soft'), tm.soft_sec * 1000);
    }

    _clearChallengeTimers() {
      clearTimeout(this._timerA);
      clearTimeout(this._timerB);
    }

    // Drives the three-state sheet: question → peek, reveal → half, results → full.
    _syncChallengeMobileDock() {
      const q = this.challenge;
      if (!q) return;
      const confirm = this._id('btn-confirm');
      const clear = this._id('btn-clear');
      if (confirm) confirm.disabled = !q.pending || q.answered || q.busy;
      if (clear) clear.disabled = !q.pending || q.answered || q.busy;
      const hint = this._id('q-hint');
      if (hint && !q.answered) hint.textContent = t(q.pending ? 'play.drag_hint' : 'play.tap_hint');
      this.setSheet(q.finished ? 'full' : q.answered ? 'half' : 'peek');
      const vf = this._id('viewport-frame');
      if (vf) {
        vf.classList.toggle('is-challenge-answered', q.answered);
        vf.classList.toggle('is-challenge-finished', q.finished);
      }
    }

    _onChallengeTap(p) {
      const q = this.challenge;
      if (!q || q.answered || q.busy || q.finished) return;
      this._previewLocatePin(p.x, p.y);
    }

    _onChallengeKey(e) {
      const q = this.challenge;
      if (!q || q.answered || q.busy || q.finished) return false;
      const v = this.pack.view;
      const step = KEY_STEP / this._pxPerWorld();
      const cur = q.pending
        ? { x: q.pending.x, y: q.pending.y }
        : { x: (v.width / 2 - this.camera.x) / this.camera.k, y: (v.height / 2 - this.camera.y) / this.camera.k };
      const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      if (moves[e.key]) {
        this._previewLocatePin(cur.x + (q.pending ? moves[e.key][0] : 0), cur.y + (q.pending ? moves[e.key][1] : 0), Boolean(q.pending));
        return true;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        if (q.pending) this._evaluateLocateClick();
        else this._previewLocatePin(cur.x, cur.y);
        return true;
      }
      return false;
    }

    // Ink hollow circle = the player's pin; vermilion solid = the answer.
    _drawQuizMark(svgX, svgY, confirmed) {
      const g = this._svgNode('g', { class: `quiz-mark${confirmed ? ' is-confirmed' : ''}`, 'data-x': svgX.toFixed(1), 'data-y': svgY.toFixed(1) }, this.grpChallenge);
      this._svgNode('circle', { class: 'pin guess-pin', cx: svgX, cy: svgY, 'data-r': 8, r: 8 / this._pxPerWorld(), role: 'img', 'aria-label': t('a11y.pin_label') }, g);
      return g;
    }

    // quiet: keyboard nudges move the pin without replaying the V2A-1 drop.
    _previewLocatePin(svgX, svgY, quiet) {
      const q = this.challenge;
      if (!q || q.answered) return;
      const geo = this.worldToGeo(svgX, svgY);
      q.pending = { x: svgX, y: svgY, lat: geo.lat, lng: geo.lng };
      this.grpChallenge.textContent = '';
      const mark = this._drawQuizMark(svgX, svgY, false);
      if (!quiet && typeof this._fxPinDrop === 'function') this._fxPinDrop(mark, svgX, svgY);
      this._syncChallengeMobileDock();
    }

    async _evaluateLocateClick() {
      const q = this.challenge;
      if (!q || !q.pending || q.answered || q.busy) return;
      q.busy = true;
      const confirm = this._id('btn-confirm');
      if (confirm) confirm.classList.add('is-loading');
      this._syncChallengeMobileDock();
      const guess = q.pending;
      let reveal;
      let res = null;
      let ghost = null;
      try {
        res = await window.PP_API.post('/api/guess', {
          token: q.token,
          idx: q.idx,
          lat: Math.round(guess.lat * 1e5) / 1e5,
          lng: Math.round(guess.lng * 1e5) / 1e5,
        });
        reveal = res.reveal;
        ghost = res.ghost || null;
      } catch (e) {
        if (e.code === 'ALREADY_GUESSED' && e.detail && e.detail.reveal) {
          // First guess wins: show the stored result instead of the new click.
          reveal = e.detail.reveal;
          ghost = e.detail.ghost || null;
          this.toast(t('err.already_played'));
        } else {
          q.busy = false;
          if (confirm) confirm.classList.remove('is-loading');
          this._syncChallengeMobileDock();
          this.toast(t(e.messageKey || 'err.server'));
          return;
        }
      }
      if (this.challenge !== q) return;
      q.busy = false;
      if (confirm) confirm.classList.remove('is-loading');
      q.answered = true;
      q.reveals[q.idx] = reveal;
      (q.guesses = q.guesses || [])[q.idx] = { lat: guess.lat, lng: guess.lng }; // V2A-2 recap video arcs
      if (res && res.next_token) q.token = res.next_token;
      else q.stale = true;
      q.done = Boolean(res && res.done);
      this._clearChallengeTimers();
      const ans = this.geoToWorld(reveal.answer.lat, reveal.answer.lng);
      this.grpChallenge.textContent = '';
      this._drawArc(guess, reveal, ans);
      this._drawQuizMark(guess.x, guess.y, true);
      this._frameChallengeReveal(guess.x, guess.y, ans.x, ans.y, reveal.answer);
      this._renderChallengeAnsweredVerdict(reveal);
      if (typeof this._fxReveal === 'function') this._fxReveal(guess, ans, reveal);
      // V4 CP4: the challenger's pin for this round (only on /c/{code} runs, only after your guess is scored).
      if (ghost && q.code && typeof this._duel === 'function') this._duel('onReveal', q, guess, ans, reveal, ghost);
      this._syncChallengeMobileDock();
      const isMobile = Boolean(window.matchMedia && window.matchMedia('(max-width: 900px)').matches);
      const target = isMobile ? this._id('reveal-box') : this._id('btn-next');
      if (target && typeof target.scrollIntoView === 'function') target.scrollIntoView({ block: isMobile ? 'start' : 'nearest' });
    }

    _drawArc(guess, reveal, ans) {
      const pts = window.PP_GEO.greatCircle({ lat: guess.lat, lng: guess.lng }, reveal.answer, 64).map((p) => this.geoToWorld(p.lat, p.lng));
      const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join('');
      const g = this._svgNode('g', { class: 'reveal' }, this.grpChallenge);
      const arc = this._svgNode('path', { class: 'gc-arc', d, pathLength: 1, 'data-sw': 2.5, 'stroke-width': (2.5 / this._pxPerWorld()).toFixed(3) }, g);
      const done = () => {
        if (!arc.isConnected) return;
        arc.style.strokeDasharray = 'none';
        arc.style.strokeDashoffset = '0';
      };
      arc.addEventListener('animationend', done, { once: true });
      setTimeout(done, 650);
      const answerPin = this._svgNode('circle', { class: 'pin answer-pin is-cinnabar', cx: ans.x, cy: ans.y, 'data-r': 8, r: 8 / this._pxPerWorld() }, g);
      answerPin.style.animationDelay = '600ms';
      const mid = pts[pts.length >> 1];
      const label = this._svgNode('text', { class: 'arc-label', x: mid.x, y: mid.y, 'data-fs': 15, 'font-size': 15 / this._pxPerWorld(), 'text-anchor': 'middle', dy: '-0.6em' }, g);
      label.textContent = t('play.km', { n: reveal.km, km: reveal.km });
    }

    // Frame both pins with 20% padding (upstream _frameChallengeReveal semantics).
    // V2A-1: never tighter than about 120 km around the answer (PP_FX.MIN_REVEAL_KM).
    _frameChallengeReveal(svgX, svgY, ax, ay, answer) {
      const min = answer && typeof this._fxMinRevealSpan === 'function' ? this._fxMinRevealSpan(answer.lat, answer.lng) : 0;
      this.frameBox(Math.min(svgX, ax), Math.min(svgY, ay), Math.max(svgX, ax), Math.max(svgY, ay), true, min);
      return true;
    }

    _renderChallengeAnsweredVerdict(reveal) {
      const q = this.challenge;
      const h = this.h;
      const box = this._id('reveal-box');
      const panel = this._id('play-panel');
      if (panel) panel.classList.add('is-answered');
      const ask = this._id('btn-ask-friend');
      if (ask) ask.hidden = true;
      if (!box) return;
      box.textContent = '';
      const ptsEl = h('strong', { class: 'pts', id: 'q-pts', 'data-pts': reveal.pts }, t('play.pts_tpl', { pts: 0 }));
      this._countUp(ptsEl, reveal.pts);
      const last = q.idx === q.items.length - 1;
      const next = h('button', { type: 'button', class: 'btn primary', id: 'btn-next' }, t(last ? 'play.finish_btn' : 'play.next_btn'));
      next.addEventListener('click', () => {
        if (last) this._finishChallenge();
        else {
          q.idx += 1;
          this.presentChallengeRound();
        }
      });
      if (q.stale && !last) next.disabled = true;
      box.append(
        h('div', { class: 'verdict' },
          h('span', { class: 'km', id: 'q-km' }, t('play.km', { n: reveal.km, km: reveal.km })),
          ptsEl,
          h('span', { class: 'emoji-cell', 'data-tier': emojiTier(reveal.km, this.pack.emoji), role: 'img', 'aria-label': reveal.emoji },
            h('i', { class: 'emoji-chip', 'aria-hidden': 'true' })),
          reveal.pts >= 990 ? h('span', { class: 'perfect' }, t('play.perfect')) : null),
        this.renderCard(reveal.card, { itemId: reveal.item_id, allowMap: false }),
        h('div', { class: 'play-actions' }, next));
      if (typeof this._tourAfterReveal === 'function') this._tourAfterReveal(q.idx, reveal);
      // V4 CP5: landmark photo card (all modes) + display-only streak flame; the score above is untouched.
      if (typeof this._revealFx === 'function') this._revealFx(q, reveal);
      next.focus({ preventScroll: true });
    }

    _countUp(el, target) {
      if (typeof this._fxCountUp === 'function') return this._fxCountUp(el, target, (n) => t('play.pts_tpl', { pts: n }));
      const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduce) {
        el.textContent = t('play.pts_tpl', { pts: target });
        return;
      }
      const t0 = performance.now();
      const step = (now) => {
        const f = Math.min(1, (now - t0) / 400);
        el.textContent = t('play.pts_tpl', { pts: Math.round(target * f) });
        if (f < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
      setTimeout(() => { el.textContent = t('play.pts_tpl', { pts: target }); }, 450);
    }

    async _finishChallenge() {
      const q = this.challenge;
      if (!q || q.busy) return;
      q.busy = true;
      try {
        const res = await window.PP_API.post('/api/finish', { token: q.token, challenge: q.code });
        if (this.challenge !== q) return;
        q.finished = true;
        q.result = res;
        this._renderResult(res);
      } catch (e) {
        q.busy = false;
        this.toast(t(e.messageKey || 'err.server'));
      }
    }

    _kindLabel() {
      const q = this.challenge;
      if (q.kind === 'daily') return t('result.kind.daily5');
      if (q.kind === 'countdown') return t('result.kind.countdown');
      return t(q.slug === 'italy-warmup' ? 'result.kind.warmup' : 'result.kind.quest');
    }

    // Fixed order (V5 1.2): buddy → calendar → map, then emoji / total / percentile / streak, share, poster.
    _renderResult(res) {
      const q = this.challenge;
      const h = this.h;
      const view = this._id('view');
      this._clearChallengeTimers();
      this._syncChallengeScrubberState(false);
      view.textContent = '';
      const S = window.PP_SHARE;
      const emoji = S.reconcile(res.emoji, res.kms, this.pack.emoji);
      const url = S.challengeUrl(this.brand, res.challenge_code, this.isDev());
      const buddy = h('button', { type: 'button', class: 'btn primary', id: 'btn-buddy' }, t('result.btn_buddy'));
      buddy.addEventListener('click', async () => {
        const r = await S.share({ text: t('challenge.invite_text_tpl', { url }), url });
        if (r === 'copied') this.toast(t('result.copied'));
      });
      const calBox = h('div', { class: 'cal-box', hidden: true });
      const cal = h('button', { type: 'button', class: 'btn secondary', id: 'btn-calendar' }, t('result.btn_calendar'));
      cal.addEventListener('click', () => {
        const trip = window.PP_ICS.loadTrip(this.pack.id);
        if (trip && !window.PP_ICS.validateDepart(trip.depart, this.today())) {
          this.downloadIcs(trip.depart);
          return;
        }
        calBox.hidden = false;
        const input = calBox.querySelector('input');
        if (input) input.focus();
      });
      const today = this.today();
      const dateIn = h('input', { type: 'date', id: 'result-depart', min: window.PP_ICS.addDays(today, 1), max: window.PP_ICS.addDays(today, window.PP_ICS.MAX_DAYS) });
      const dateMsg = h('p', { class: 'form-error', role: 'alert' });
      const dateGo = h('button', { type: 'button', class: 'btn secondary', id: 'btn-calendar-save' }, t('result.btn_calendar'));
      dateGo.addEventListener('click', () => {
        const bad = window.PP_ICS.validateDepart(dateIn.value, today);
        if (bad) {
          dateMsg.textContent = t(bad);
          return;
        }
        window.PP_ICS.saveTrip(this.pack.id, dateIn.value);
        this.downloadIcs(dateIn.value);
        calBox.hidden = true;
      });
      calBox.append(h('label', { for: 'result-depart' }, t('countdown.date_label')), dateIn, dateMsg, dateGo);
      const mapBtn = h('a', { href: `/italy?y=${res.atlas_year}`, 'data-route': '', class: 'btn secondary', id: 'btn-map' }, t('result.btn_map_tpl', { year: res.atlas_year }));
      const share = h('button', { type: 'button', class: 'btn secondary', id: 'btn-share' }, t('result.btn_share'));
      share.addEventListener('click', async () => {
        // V1.1: a client-only hint is disclosed in the share line (💡), never deducted from the server score.
        const marker = typeof this.hintMarker === 'function' ? this.hintMarker() : '';
        const text = S.shareText(t, { kindLabel: this._kindLabel(), date: q.date, emoji: `${emoji}${marker}`, total: res.total, max: res.max, url });
        const r = await S.share({ text, url });
        if (r === 'copied') this.toast(t('result.copied'));
      });
      const poster = h('button', { type: 'button', class: 'btn secondary', id: 'btn-poster' }, t('result.btn_poster'));
      poster.addEventListener('click', () => this._openQuizPoster());
      let compare = null;
      if (res.challenge_compare) {
        const key = { win: 'challenge.compare_win', lose: 'challenge.compare_lose', tie: 'challenge.compare_tie' }[res.challenge_compare.outcome];
        compare = h('div', { class: 'compare', id: 'compare', 'data-outcome': res.challenge_compare.outcome },
          h('p', {}, t(key)),
          h('p', { class: 'small' }, `${res.challenge_compare.you_total} · ${res.challenge_compare.from_total}`));
      }
      view.append(h('section', { class: 'panel result', id: 'result', 'data-challenge-code': res.challenge_code, 'data-total': res.total },
        h('h1', {}, t('result.title_tpl', { kind_label: this._kindLabel(), date: q.date })),
        compare,
        h('div', { class: 'result-actions' }, buddy, cal, mapBtn),
        calBox,
        h('p', { class: 'emoji-line', id: 'result-emoji', 'data-emoji': emoji }, emoji),
        h('p', { class: 'total', id: 'result-total' }, t('result.total_tpl', { total: res.total, max: res.max })),
        h('p', { class: 'rank-title', 'data-rank': res.rank_index }, t(`rank.ladder.${res.rank_index}`)),
        res.percentile === null || res.percentile === undefined ? null : h('p', { id: 'result-pct' }, t('result.percentile_tpl', { p: res.percentile })),
        q.kind === 'daily' && res.streak ? h('p', { id: 'result-streak' }, t('result.streak_tpl', { n: res.streak.cur })) : null,
        res.ranked === false ? h('p', { class: 'small muted' }, t('result.unranked_note')) : null,
        h('div', { class: 'result-actions secondary-row' }, share, poster)));
      // V4 CP5: remember finished City Blitz routes locally (Home badges, "Next duel" rotation), before the rematch card reads it.
      if (q.kind === 'quest' && /^city-/.test(q.slug || '') && typeof this._duel === 'function') this._duel('saveBlitzRun', q, res);
      if (q.code && typeof this._duel === 'function') {
        this._duel('renderResult', q, res).then(() => (typeof this._pride === 'function' ? this._pride('decorateRematch') : null));
      }
      if (typeof this._renderTourFinale === 'function') this._renderTourFinale(res);
      if (typeof this._syncMapChrome === 'function') this._syncMapChrome();
      this._syncChallengeMobileDock();
      this.setSheet('full');
    }

    _openQuizPoster() {
      // Tour runs: the readiness card becomes the 1478 → 1861 timeline card.
      if (window.PP_QuizPoster && typeof this._isTourRun === 'function' && this._isTourRun()) return window.PP_QuizPoster.open(this, { variant: 'timeline' });
      if (window.PP_QuizPoster) return window.PP_QuizPoster.open(this);
      return null;
    }
  }

  function install(Ctrl) {
    HistoricalAtlasController = Ctrl;
    Ctrl._extendPrototype(AtlasQuizMixin);
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { scoreLocateKm, emojiTier, AtlasQuizMixin };
  if (typeof window === 'undefined') return;
  window.PP_scoreLocateKm = scoreLocateKm;
  const readyCtrl = window.HistoricalAtlasController;
  if (readyCtrl && typeof readyCtrl._extendPrototype === 'function') {
    install(readyCtrl);
  } else {
    (window.__ATLAS_MIXINS = window.__ATLAS_MIXINS || []).push(install);
  }
})();

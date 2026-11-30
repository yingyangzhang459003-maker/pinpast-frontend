/**
 * V1.1 guided 5-minute tour + home state machine.
 *   Home: first visit → one red "Start the 5-minute tour"; tour finished → Daily Challenge; departure date set → countdown pin.
 *   Tour = the existing free quest:italy-warmup run (same 5 items, same /api/guess five slots), wrapped in:
 *     Step 0  ungraded 1478 map warm-up (tap Republic of Venice, then Papal States; client-only via polityAt()),
 *     Stops 1–5  stage card (no answer names) → pin (city names on) → reveal + bridge line,
 *     Finale  ungraded 1861 card + "1478 → 1861" timeline poster + three next steps; sets the tour-done flag.
 * New file (not upstream code). GPL-3.0, see LICENSE.
 */
(function (root) {
  'use strict';

  const t = (k, v) => root.PP_COPY.t(k, v);
  const TOUR_SLUG = 'italy-warmup';
  // Stage copy is written for these exact items (seed runs_def quest:italy-warmup). Any other item gets no stage text.
  const TOUR_ITEMS = ['ita-00043', 'ita-00012', 'ita-00058', 'ita-00099', 'ita-00163'];
  const WARMUP_YEAR = 1478;
  const FINALE_YEAR = 1861;
  // Warm-up targets by Wikidata QID (topo property q): Republic of Venice, then Papal States.
  const WARMUP_TARGETS = ['Q4948', 'Q170174'];
  const DONE_KEY = (pack) => `pp.tour_done.${pack}`;

  // ---------- pure helpers (unit-tested in tests/unit/tour_guide.test.mjs) ----------

  // 'countdown' when a valid future departure is stored, else 'returning' once the tour is done, else 'new'.
  function homeState(o) {
    if (o.trip && o.trip.depart && o.daysLeft > 0 && !o.tripInvalid) return 'countdown';
    return o.tourDone ? 'returning' : 'new';
  }

  // Warm-up step evaluation: returns { hit, done, next } for a tapped polity QID.
  function warmupStep(step, tappedQid, targets) {
    const list = targets || WARMUP_TARGETS;
    const want = list[step];
    const hit = Boolean(tappedQid) && tappedQid === want;
    const next = hit ? step + 1 : step;
    return { hit, next, done: next >= list.length };
  }

  function stageFor(idx, itemId) {
    return TOUR_ITEMS[idx] === itemId ? idx : null;
  }

  function readFlag(storage, pack) {
    try { return storage.getItem(DONE_KEY(pack)) === '1'; } catch (_) { return false; }
  }

  function writeFlag(storage, pack) {
    try { storage.setItem(DONE_KEY(pack), '1'); } catch (_) {}
  }

  // ---------- controller mixin ----------

  class TourGuideMixin {
    _isTourSlug(slug) {
      return slug === TOUR_SLUG;
    }

    _isTourRun() {
      const q = this.challenge;
      return Boolean(q && q.kind === 'quest' && q.slug === TOUR_SLUG);
    }

    tourDone() {
      return readFlag(root.localStorage, this.pack.id);
    }

    // Peninsula-centred framing (the projection frame leaves open sea on the east at k = 1).
    _homeCamera(animate) {
      const v = this.pack.view;
      const narrow = window.matchMedia && window.matchMedia('(max-width: 480px)').matches;
      const k = narrow ? v.mobile_initial_zoom * 1.1 : 1.08;
      this.centerOn(narrow ? 42.6 : 41.9, 12.6, k, animate);
    }

    _homeState() {
      const trip = root.PP_ICS.loadTrip(this.pack.id);
      const today = this.today();
      const daysLeft = trip ? root.PP_ICS.daysBetween(today, trip.depart) : 0;
      const tripInvalid = trip ? Boolean(root.PP_ICS.validateDepart(trip.depart, today)) : true;
      return { state: homeState({ trip, daysLeft, tripInvalid, tourDone: this.tourDone() }), daysLeft };
    }

    async viewHome() {
      this._setMode('home', 'half');
      this.setYear(this.pack.years.atlas_default, { immediate: true });
      this._homeCamera(false);
      const h = this.h;
      const view = this._id('view');
      const { state, daysLeft } = this._homeState();
      const cta = {
        new: h('a', { href: '/q/italy-warmup', 'data-route': '', class: 'btn primary btn-hero', id: 'cta-tour' }, t('home.tour_cta')),
        returning: h('a', { href: '/daily', 'data-route': '', class: 'btn primary btn-hero', id: 'cta-daily' }, t('home.daily_cta_v11')),
        countdown: h('a', { href: '/italy/daily', 'data-route': '', class: 'btn primary btn-hero', id: 'cta-countdown' }, t('home.countdown_cta_pin', { n: daysLeft })),
      }[state];
      const dailyNote = h('p', { class: 'daily-note', id: 'daily-note' });
      const steps = h('ol', { class: 'home-steps' }, ['home.step_1', 'home.step_2', 'home.step_3'].map((k) => h('li', {}, t(k))));
      const focus = h('section', { class: 'panel home', 'data-home-state': state },
        h('p', { class: 'tagline' }, t('home.eyebrow')),
        h('h1', { class: 'hero-title' }, t('home.hero_title')),
        state === 'new' ? steps : h('p', { class: 'hero-sub' }, t('home.hero_sub')),
        h('div', { class: 'home-daily' }, state === 'returning' ? dailyNote : null, cta),
        state === 'new' ? h('p', { class: 'small hero-meta' }, t('home.tour_meta')) : null,
        state === 'new' ? h('p', { class: 'small home-alt' }, t('home.returning_prompt'), ' ',
          h('a', { href: '/daily', 'data-route': '', class: 'inline-link', id: 'alt-daily' }, t('nav.daily5')), ' · ',
          h('a', { href: '/italy', 'data-route': '', class: 'inline-link', id: 'alt-map' }, t('home.map_link'))) : null);
      // "More ways to play": never a wall of equal buttons above the fold; no prices on the home screen.
      const card = (id, line, href, label) => h('div', { class: 'home-row', id }, h('p', {}, line), h('a', { href, 'data-route': '', class: 'btn secondary' }, label));
      const more = h('section', { class: 'panel home-more', id: 'home-more' }, h('h2', {}, t('home.more_title')),
        state === 'returning' ? card('row-tour', t('home.tour_again_line'), '/q/italy-warmup', t('home.tour_again_cta'))
          : card('row-daily', t('home.daily_line'), '/daily', t('home.daily_cta')),
        state === 'countdown' ? null : card('row-countdown', t('home.countdown_line'), '/italy/daily', t('home.countdown_cta')),
        card('row-atlas', t('home.atlas_line'), '/italy', t('home.atlas_cta')));
      const homeFilm = this._buildFilmCard({
        cardId: 'home-film',
        prefix: 'home-film',
        primaryPlay: false,
        titleKey: 'home.film_title',
        playKey: 'home.film_play',
        captionKey: 'tour.finale.clip_caption',
      });
      view.append(focus, homeFilm, more);
      try {
        const run = await root.PP_API.get('/api/daily', { pack: this.pack.id, d: this.playDate() });
        if (run.played) {
          const row = this._id('row-daily');
          const txt = t('home.daily_done_tpl', { score: run.played.total });
          if (state === 'returning') dailyNote.textContent = txt;
          else if (row) row.prepend(h('p', { class: 'daily-done' }, txt));
        }
      } catch (e) {
        if (e.code === 'NOT_FOUND' && state === 'returning') dailyNote.textContent = t('empty.no_daily');
      }
    }

    // ---------- Step 0: 1478 warm-up on the tour landing ----------
    _renderTourLanding(view, run, start) {
      const h = this.h;
      this._setMode('tour', 'half');
      this.setYear(WARMUP_YEAR, { immediate: true });
      this._homeCamera(true);
      const prompt = h('p', { class: 'tour-prompt', id: 'tour-prompt' }, t('tour.warmup.prompt_1'));
      const feedback = h('p', { class: 'tour-feedback', id: 'tour-feedback', role: 'status', 'aria-live': 'polite' });
      const go = () => {
        this._stopTourPractice();
        this._setMode('play', 'peek');
        start();
      };
      const startBtn = h('button', { type: 'button', class: 'btn primary', id: 'quest-start', hidden: true, onclick: go }, t('tour.warmup.start_cta'));
      const skip = h('button', { type: 'button', class: 'btn link', id: 'tour-skip', onclick: go }, t('tour.warmup.skip_cta'));
      view.append(h('section', { class: 'panel tour-landing', id: 'tour-landing', 'data-step': 0 },
        h('p', { class: 'tour-badge' }, t('tour.warmup.badge')),
        h('h1', {}, t('tour.title')),
        h('p', {}, t('tour.warmup.intro')),
        prompt, feedback,
        h('div', { class: 'play-actions' }, startBtn, skip),
        h('p', { class: 'small quest-meta' }, t('home.tour_meta'))));
      this._tourPractice = { step: 0, prompt, feedback, startBtn, skip, run };
      // Polities render asynchronously: (re)mark the target whenever the 1478 layer lands.
      if (!this._tourListening) {
        this._tourListening = true;
        this.svg.addEventListener('pp:polities', () => { if (this._tourPractice) this._markTourTarget(); });
      }
      this._markTourTarget();
      return null;
    }

    _markTourTarget() {
      const tp = this._tourPractice;
      this.grpPolities.querySelectorAll('.is-tour-target').forEach((el) => el.classList.remove('is-tour-target'));
      if (!tp || tp.step >= WARMUP_TARGETS.length) return;
      const qid = WARMUP_TARGETS[tp.step];
      const el = this.grpPolities.querySelector(`path[data-q="${qid}"]`);
      if (el) el.classList.add('is-tour-target');
      else if (this.grpPolities.dataset.year === String(WARMUP_YEAR) && this._features.length
        && !this._features.some((f) => f.properties.q === qid)) this._finishWarmup(); // data lacks the target: don't trap the player
    }

    _onTourTap(p) {
      const tp = this._tourPractice;
      if (!tp || this.mode !== 'tour') return false;
      if (tp.step >= WARMUP_TARGETS.length) return false; // done: normal bubble behaviour
      const pol = this.polityAt(this.worldToGeo(p.x, p.y));
      const solid = pol && Number(pol.sub) !== 1 ? pol : null;
      const r = warmupStep(tp.step, solid ? solid.q : null, WARMUP_TARGETS);
      if (!r.hit) {
        tp.feedback.textContent = solid
          ? t(`tour.warmup.wrong_${tp.step + 1}_tpl`, { polity: root.PP_MAP_LABELS.displayName(solid.n) })
          : t('tour.warmup.miss');
        return true;
      }
      tp.step = r.next;
      this._id('tour-landing').dataset.step = String(tp.step);
      if (r.done) this._finishWarmup();
      else {
        tp.feedback.textContent = t('tour.warmup.hit_1');
        tp.prompt.textContent = t('tour.warmup.prompt_2');
        this._markTourTarget();
      }
      return true;
    }

    _finishWarmup() {
      const tp = this._tourPractice;
      if (!tp) return;
      tp.step = WARMUP_TARGETS.length;
      this._markTourTarget();
      tp.prompt.textContent = t('tour.warmup.done_title');
      tp.feedback.textContent = t('tour.warmup.done_body');
      tp.startBtn.hidden = false;
      tp.skip.hidden = true;
      const landing = this._id('tour-landing');
      if (landing) landing.dataset.step = 'done';
      tp.startBtn.focus({ preventScroll: true });
    }

    _stopTourPractice() {
      if (this.grpPolities) this.grpPolities.querySelectorAll('.is-tour-target').forEach((el) => el.classList.remove('is-tour-target'));
      this._tourPractice = null;
    }

    // ---------- Stops 1–5 (called from atlas_quiz.js) ----------
    _tourDecorate(item, idx) {
      if (!this._isTourRun()) return;
      const panel = this._id('play-panel');
      if (!panel) return;
      const h = this.h;
      const s = stageFor(idx, item.item_id);
      const badge = t('tour.stop_badge_tpl', { i: idx + 1, n: TOUR_ITEMS.length, year: item.year, title: s === null ? '' : t(`tour.stop.${s}.title`) });
      const stage = h('div', { class: 'tour-stage', id: 'tour-stage', 'data-stop': idx },
        h('p', { class: 'tour-badge' }, s === null ? t('tour.stop_badge_short_tpl', { i: idx + 1, n: TOUR_ITEMS.length, year: item.year }) : badge),
        s === null ? null : h('p', { class: 'tour-stage-text' }, t(`tour.stop.${s}.stage`)));
      panel.prepend(stage);
      // V2A-1 pre-guess motion is whole-polity only (one breath on the polity the stage card names).
      if (s !== null && typeof this._fxStageFocus === 'function') this._fxStageFocus(s, item.year);
      if (idx === 0) {
        const coach = h('p', { class: 'tour-coach', id: 'tour-coach' }, t('tour.coach'));
        const hint = this._id('q-hint');
        if (hint) hint.after(coach);
      }
    }

    _tourAfterReveal(idx) {
      if (!this._isTourRun()) return;
      const q = this.challenge;
      const coach = this._id('tour-coach');
      if (coach) coach.remove();
      const s = stageFor(idx, q.items[idx] && q.items[idx].item_id);
      const next = this._id('btn-next');
      if (s !== null && next) next.before(this.h('p', { class: 'tour-bridge', id: 'tour-bridge' }, t(`tour.stop.${s}.bridge`)));
      if (next && idx === q.items.length - 1) next.textContent = t('tour.finish_cta');
    }

    // ---------- Finale & Home 30s Film Card ----------
    // V2A-2 + 30s upgrade: 16:9 film card. Poster image only until click (preload="none", no video bytes before that).
    // Follows sound toggle (or unmuted by default) with fallback to muted if autoplay policy blocks sound.
    _buildFilmCard(opts) {
      const o = Object.assign({
        cardId: 'tour-film',
        prefix: 'film',
        primaryPlay: true,
        titleKey: 'tour.finale.clip_title',
        playKey: 'tour.finale.clip_play',
        captionKey: 'tour.finale.clip_caption',
      }, opts);
      const h = this.h;
      const base = '/media/italy-1861-climax';
      const reduce = Boolean(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
      const cap = h('p', { class: 'film-caption small', id: `${o.prefix}-caption` }, t(o.captionKey));
      const card = h('figure', { class: 'tour-film', id: o.cardId, 'data-state': reduce ? 'static' : 'poster' });
      const img = h('img', { class: 'film-poster', id: `${o.prefix}-poster`, src: `${base}-poster.webp`, alt: t(o.titleKey), width: 1280, height: 720, loading: 'lazy', decoding: 'async' });
      card.append(h('figcaption', { class: 'film-title' }, t(o.titleKey)), img, cap);
      if (reduce) return card;
      const video = h('video', { class: 'film-video', id: `${o.prefix}-video`, preload: 'none', playsinline: '', poster: `${base}-poster.webp`, hidden: true, 'aria-label': t(o.titleKey) },
        h('source', { src: `${base}.mp4`, type: 'video/mp4' }),
        h('source', { src: `${base}.webm`, type: 'video/webm' }));
      const play = h('button', { type: 'button', class: `btn ${o.primaryPlay ? 'primary' : 'secondary'} film-play`, id: `${o.prefix}-play` }, t(o.playKey));
      const mute = h('button', { type: 'button', class: 'btn chip film-mute', id: `${o.prefix}-mute`, hidden: true }, t('map.sfx_mute'));
      const skip = h('button', { type: 'button', class: 'btn chip film-skip', id: `${o.prefix}-skip`, hidden: true }, t('tour.finale.clip_skip'));
      const replay = h('button', { type: 'button', class: 'btn secondary film-replay', id: `${o.prefix}-replay`, hidden: true }, t('tour.finale.clip_replay'));
      const syncMute = () => {
        mute.textContent = t(video.muted ? 'map.sfx_unmute' : 'map.sfx_mute');
        mute.setAttribute('aria-pressed', String(video.muted));
      };
      const setState = (s) => {
        card.dataset.state = s;
        const playing = s === 'playing';
        video.hidden = !(playing || s === 'ended');
        img.hidden = !video.hidden;
        play.hidden = s !== 'poster';
        mute.hidden = !playing;
        skip.hidden = !playing;
        replay.hidden = !(s === 'ended' || s === 'skipped');
      };
      const fail = () => {
        try { video.pause(); } catch (_) {}
        setState('static');
        play.hidden = true;
        mute.hidden = true;
        replay.hidden = true;
      };
      const start = () => {
        const sfxMuted = Boolean(root.PP_SFX && typeof root.PP_SFX.isMuted === 'function' && root.PP_SFX.isMuted());
        video.muted = sfxMuted;
        syncMute();
        setState('playing');
        try { video.currentTime = 0; } catch (_) {}
        const p = video.play();
        if (p && typeof p.catch === 'function') {
          p.catch((err) => {
            if (!video.muted && err && err.name === 'NotAllowedError') {
              video.muted = true;
              syncMute();
              const retry = video.play();
              if (retry && typeof retry.catch === 'function') retry.catch(fail);
            } else {
              fail();
            }
          });
        }
      };
      mute.addEventListener('click', () => {
        video.muted = !video.muted;
        syncMute();
      });
      video.addEventListener('ended', () => setState('ended'));
      video.addEventListener('error', fail, true);
      const last = video.lastElementChild;
      if (last) last.addEventListener('error', fail);
      play.addEventListener('click', start);
      replay.addEventListener('click', start);
      skip.addEventListener('click', () => { video.pause(); setState('skipped'); });
      card.insertBefore(video, cap);
      card.insertBefore(h('div', { class: 'film-actions' }, play, mute, skip, replay), cap);
      setState('poster');
      return card;
    }

    _tourFilm() {
      return this._buildFilmCard();
    }

    _renderTourFinale(res) {
      if (!this._isTourRun()) return;
      const h = this.h;
      writeFlag(root.localStorage, this.pack.id);
      if (this.grpChallenge) this.grpChallenge.textContent = '';
      this.setYear(FINALE_YEAR, { immediate: true });
      this._homeCamera(true);
      const result = this._id('result');
      if (!result) return;
      const timeline = h('button', { type: 'button', class: 'btn primary', id: 'btn-timeline' }, t('tour.finale.poster_cta'));
      timeline.addEventListener('click', () => root.PP_QuizPoster && root.PP_QuizPoster.open(this, { variant: 'timeline' }));
      const buddy = h('button', { type: 'button', class: 'btn secondary', id: 'tour-next-buddy' }, t('tour.next.buddy'));
      buddy.addEventListener('click', () => { const b = this._id('btn-buddy'); if (b) b.click(); });
      const finale = h('section', { class: 'tour-finale', id: 'tour-finale' },
        h('p', { class: 'tour-badge' }, t('tour.finale.badge')),
        h('p', { class: 'tour-stage-text' }, t('tour.finale.body')),
        this._tourFilm(),
        h('p', { class: 'small' }, t('tour.finale.poster_sub')),
        timeline,
        typeof this._fxTimelapseButton === 'function' ? this._fxTimelapseButton('btn-finale-timelapse') : null,
        h('h2', {}, t('tour.finale.next_title')),
        h('div', { class: 'tour-next' }, buddy,
          h('a', { href: '/italy/daily', 'data-route': '', class: 'btn secondary', id: 'tour-next-countdown' }, t('tour.next.countdown')),
          h('a', { href: '/q', 'data-route': '', class: 'btn secondary', id: 'tour-next-deeper' }, t('tour.next.deeper'))));
      const title = result.querySelector('h1');
      if (title) title.after(finale);
      else result.prepend(finale);
      return res;
    }
  }

  const PP_TOUR = { TOUR_SLUG, TOUR_ITEMS, WARMUP_TARGETS, WARMUP_YEAR, FINALE_YEAR, homeState, warmupStep, stageFor, readFlag, writeFlag, DONE_KEY, TourGuideMixin };
  if (typeof module !== 'undefined' && module.exports) module.exports = PP_TOUR;
  if (typeof window === 'undefined') return;
  root.PP_TOUR = PP_TOUR;
  const install = (Ctrl) => Ctrl._extendPrototype(TourGuideMixin);
  if (root.HistoricalAtlasController && typeof root.HistoricalAtlasController._extendPrototype === 'function') install(root.HistoricalAtlasController);
  else (root.__ATLAS_MIXINS = root.__ATLAS_MIXINS || []).push(install);
})(typeof window !== 'undefined' ? window : globalThis);

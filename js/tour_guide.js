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
  const INTRO_KEY = (pack) => `pp.intro_seen.${pack}`;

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

  function readIntroSeen(storage, pack) {
    try { return storage.getItem(INTRO_KEY(pack)) === '1'; } catch (_) { return false; }
  }

  function writeIntroSeen(storage, pack) {
    try { storage.setItem(INTRO_KEY(pack), '1'); } catch (_) {}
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
        openInModal: true,
        titleKey: 'home.film_title',
        playKey: 'home.film_play',
        captionKey: 'tour.finale.clip_caption',
      });
      view.append(focus, homeFilm, more);
      // V4 CP5: City Blitz list right under the main CTA (lazy duel.js; free 5-stop city routes).
      if (typeof this._duel === 'function') this._duel('renderCityList').then(() => (typeof this._pride === 'function' ? this._pride('placePassport') : null));
      // V4 CP6: identity pill + city stamp passport (lazy pride.js).
      if (typeof this._pride === 'function') this._pride('renderHome');
      const reduce = Boolean(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
      const isRender = /[?&]render=1(?:&|$)/.test(root.location ? root.location.search : '');
      // V3 CP3: the film pops only on the very first visit (pp.film.seen); the home film card stays for rewatching.
      // Close / end / "start the tour" of that first showing goes straight into the stop-1 transition.
      const TH = root.PP_THEATER;
      if (TH && TH.shouldAutoplayFilm(root.localStorage) && !this.tourDone() && !reduce && !isRender) {
        TH.markFilmSeen(root.localStorage);
        this._openFilmModal({ autoplay: false, onDone: () => this._startTourTheater() });
      }
      try {
        const run = await root.PP_API.get('/api/daily', { pack: this.pack.id, d: this.playDate() });
        if (run.played) {
          const row = this._id('row-daily');
          const txt = dailyDoneCopy(t, run.played);
          if (state === 'returning') dailyNote.textContent = txt;
          else if (row) row.prepend(h('p', { class: 'daily-done' }, txt));
        }
      } catch (e) {
        if (e.code === 'NOT_FOUND' && state === 'returning') dailyNote.textContent = t('empty.no_daily');
      }
    }

    _startTourTheater() {
      this._theaterAutoStart = true;
      this.navigate('/q/italy-warmup');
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
      if (this._theaterAutoStart) { this._theaterAutoStart = false; setTimeout(go, 0); }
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

    _tourAfterReveal(idx, reveal) {
      if (!this._isTourRun()) return;
      if (typeof this._theaterReveal === 'function') this._theaterReveal(idx, reveal);
      const q = this.challenge;
      const coach = this._id('tour-coach');
      if (coach) coach.remove();
      const s = stageFor(idx, q.items[idx] && q.items[idx].item_id);
      const next = this._id('btn-next');
      if (s !== null && next) next.before(this.h('p', { class: 'tour-bridge', id: 'tour-bridge' }, t(`tour.stop.${s}.bridge`)));
      if (next && idx === q.items.length - 1) next.textContent = t('tour.finish_cta');
    }

    // V3 i18n: subtitles in the UI language (media/italy-1861-climax.<lang>.vtt; English too).
    _filmTrack(base) {
      const I = root.PP_I18N;
      const lang = (I && I.lang) || 'en';
      const label = I && I.LOCALES[lang] ? I.LOCALES[lang].label : lang;
      return this.h('track', { kind: 'subtitles', srclang: lang, label, src: `${base}.${lang}.vtt`, default: true });
    }

    // ---------- Cinema Lightbox Modal (#film-modal) ----------
    // Pops on Home first visit (autoplay: false, zero video bytes before Play) or opens zoomed on Play/Expand.
    _openFilmModal(opts) {
      const o = Object.assign({ autoplay: false, startTime: 0 }, opts);
      const prevModal = document.getElementById('film-modal');
      if (prevModal) prevModal.remove();
      const h = this.h;
      const base = '/media/italy-1861-climax';
      const packId = (this.pack && this.pack.id) || 'italy';
      const prevFocus = document.activeElement;
      const modal = h('div', {
        class: 'film-modal',
        id: 'film-modal',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': t('film.dialog_label'),
        'data-state': 'poster',
      });
      const closeBtn = h('button', { type: 'button', class: 'film-modal-close', id: 'film-modal-close', 'aria-label': t('film.close') }, '×');
      const img = h('img', {
        class: 'film-modal-poster',
        id: 'film-modal-poster',
        src: `${base}-poster.webp`,
        alt: t('tour.finale.clip_title'),
        width: 1280,
        height: 720,
      });
      const play = h('button', { type: 'button', class: 'btn primary film-modal-play', id: 'film-modal-play' }, t('tour.finale.clip_play'));
      const video = h('video', {
        class: 'film-modal-video',
        id: 'film-modal-video',
        preload: 'none',
        playsinline: '',
        controls: '',
        poster: `${base}-poster.webp`,
        hidden: true,
        'aria-label': t('tour.finale.clip_title'),
      },
        h('source', { src: `${base}.mp4`, type: 'video/mp4' }),
        h('source', { src: `${base}.webm`, type: 'video/webm' }),
        this._filmTrack(base));
      const stage = h('div', { class: 'film-modal-stage', id: 'film-modal-stage' }, img, play, video);
      const replay = h('button', { type: 'button', class: 'btn primary film-modal-replay', id: 'film-modal-replay', hidden: true }, t('tour.finale.clip_replay'));
      const mute = h('button', { type: 'button', class: 'btn chip film-modal-mute', id: 'film-modal-mute', hidden: true }, t('map.sfx_mute'));
      const fsBtn = h('button', { type: 'button', class: 'btn chip film-modal-fs', id: 'film-modal-fs' }, t('film.fullscreen'));
      const skip = h('button', { type: 'button', class: 'btn secondary film-modal-skip', id: 'film-modal-skip' }, t('film.close'));
      const cap = h('p', { class: 'film-caption small', id: 'film-modal-caption' }, t('tour.finale.clip_caption'));

      const syncMute = () => {
        mute.textContent = t(video.muted ? 'map.sfx_unmute' : 'map.sfx_mute');
        mute.setAttribute('aria-pressed', String(video.muted));
      };
      const setState = (s) => {
        modal.dataset.state = s;
        const playing = s === 'playing';
        video.hidden = !(playing || s === 'ended');
        img.hidden = !video.hidden;
        play.hidden = s !== 'poster';
        mute.hidden = !playing;
        replay.hidden = s !== 'ended';
      };
      const fail = () => {
        try { video.pause(); } catch (_) {}
        setState('static');
        play.hidden = true;
        mute.hidden = true;
        replay.hidden = true;
      };
      const start = (seekSec) => {
        const sfxMuted = Boolean(root.PP_SFX && typeof root.PP_SFX.isMuted === 'function' && root.PP_SFX.isMuted());
        video.muted = sfxMuted;
        syncMute();
        setState('playing');
        try { video.currentTime = Number(seekSec) || 0; } catch (_) {}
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
      const cleanup = () => {
        try { video.pause(); } catch (_) {}
        document.removeEventListener('keydown', onKey);
        writeIntroSeen(root.sessionStorage, packId);
        if (!modal.isConnected) return false;
        modal.remove();
        return true;
      };
      const dismiss = () => {
        if (!cleanup()) return;
        if (prevFocus && prevFocus.isConnected && typeof prevFocus.focus === 'function') prevFocus.focus();
      };
      const goTour = () => {
        if (!cleanup()) return;
        if (typeof o.onDone === 'function') o.onDone();
      };
      const onKey = (e) => {
        if (e.key === 'Escape') dismiss();
      };

      play.addEventListener('click', () => start(0));
      img.addEventListener('click', () => start(0));
      replay.addEventListener('click', () => start(0));
      mute.addEventListener('click', () => {
        video.muted = !video.muted;
        syncMute();
      });
      fsBtn.addEventListener('click', () => {
        if (modal.dataset.state === 'poster') start(0);
        const req = stage.requestFullscreen || video.requestFullscreen || video.webkitEnterFullscreen;
        if (typeof req === 'function') Promise.resolve(req.call(stage.requestFullscreen ? stage : video)).catch(() => {});
      });
      video.addEventListener('ended', () => { setState('ended'); if (typeof o.onDone === 'function') goTour(); });
      video.addEventListener('error', fail, true);
      const sources = video.querySelectorAll('source');
      const last = sources[sources.length - 1];
      if (last) last.addEventListener('error', fail);
      const tourBtn = o.onDone ? h('button', { type: 'button', class: 'btn primary film-modal-tour', id: 'film-modal-tour', onclick: goTour }, t('home.tour_cta')) : null;
      closeBtn.addEventListener('click', dismiss);
      skip.addEventListener('click', dismiss);
      modal.addEventListener('click', (e) => { if (e.target === modal) dismiss(); });
      document.addEventListener('keydown', onKey);

      modal.appendChild(h('div', { class: 'film-modal-box' },
        h('div', { class: 'film-modal-head' }, h('h2', { class: 'film-modal-title' }, t('tour.finale.clip_title')), closeBtn),
        stage,
        h('div', { class: 'film-modal-actions' }, tourBtn, replay, mute, fsBtn, skip),
        cap));
      document.body.appendChild(modal);
      if (o.autoplay) start(o.startTime);
      else closeBtn.focus({ preventScroll: true });
      return modal;
    }

    // ---------- Finale & Home 30s Film Card ----------
    // V2A-2 + 30s upgrade: 16:9 film card. Poster image only until click (preload="none", no video bytes before that).
    // Supports inline playback (#tour-film), Expand to Cinema Lightbox (#film-expand), and modal launch on Home.
    _buildFilmCard(opts) {
      const o = Object.assign({
        cardId: 'tour-film',
        prefix: 'film',
        primaryPlay: true,
        openInModal: false,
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
        h('source', { src: `${base}.webm`, type: 'video/webm' }),
        this._filmTrack(base));
      const play = h('button', { type: 'button', class: `btn ${o.primaryPlay ? 'primary' : 'secondary'} film-play`, id: `${o.prefix}-play` }, t(o.playKey));
      const expand = h('button', { type: 'button', class: 'btn chip film-expand', id: `${o.prefix}-expand` }, t('film.expand'));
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
        if (o.openInModal) {
          this._openFilmModal({ autoplay: true });
          return;
        }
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
      const openExpanded = () => {
        const curTime = !video.hidden && Number.isFinite(video.currentTime) ? video.currentTime : 0;
        if (!video.paused) try { video.pause(); } catch (_) {}
        this._openFilmModal({ autoplay: true, startTime: curTime });
      };
      if (o.openInModal) {
        img.style.cursor = 'pointer';
        img.addEventListener('click', openExpanded);
      }
      mute.addEventListener('click', () => {
        video.muted = !video.muted;
        syncMute();
      });
      expand.addEventListener('click', openExpanded);
      video.addEventListener('ended', () => setState('ended'));
      video.addEventListener('error', fail, true);
      const sources = video.querySelectorAll('source');
      const last = sources[sources.length - 1];
      if (last) last.addEventListener('error', fail);
      play.addEventListener('click', start);
      replay.addEventListener('click', start);
      skip.addEventListener('click', () => { video.pause(); setState('skipped'); });
      card.insertBefore(video, cap);
      card.insertBefore(h('div', { class: 'film-actions' }, play, mute, expand, skip, replay), cap);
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

  /** V4 CP16b: today's score, plus the server streak (played.streak.cur) only when it is a whole number >= 1. */
  function dailyDoneCopy(tr, played) {
    const s = played && played.streak;
    const n = s && Number.isInteger(s.cur) ? s.cur : 0;
    const score = played ? played.total : 0;
    return n >= 1 ? tr('home.daily_done_streak_tpl', { score, n }) : tr('home.daily_done_tpl', { score });
  }

  const PP_TOUR = { dailyDoneCopy, TOUR_SLUG, TOUR_ITEMS, WARMUP_TARGETS, WARMUP_YEAR, FINALE_YEAR, homeState, warmupStep, stageFor, readFlag, writeFlag, readIntroSeen, writeIntroSeen, DONE_KEY, INTRO_KEY, TourGuideMixin };
  if (typeof module !== 'undefined' && module.exports) module.exports = PP_TOUR;
  if (typeof window === 'undefined') return;
  root.PP_TOUR = PP_TOUR;
  const install = (Ctrl) => Ctrl._extendPrototype(TourGuideMixin);
  if (root.HistoricalAtlasController && typeof root.HistoricalAtlasController._extendPrototype === 'function') install(root.HistoricalAtlasController);
  else (root.__ATLAS_MIXINS = root.__ATLAS_MIXINS || []).push(install);
})(typeof window !== 'undefined' ? window : globalThis);

/**
 * V2A-2 B2: 15-second 9:16 recap video (720×1280, 30 fps), recorded in the browser.
 * Injected by quiz_poster.js on the first "Export 15s Video" click; never referenced by index.html.
 * Drawing reuses PP_QuizPoster.kit (paper, fonts, wax seal, colour chips) and PP_Projector.fitBounds (same map
 * projection as the PNG card); polity colours come from PP_PALETTE.
 * Recording: canvas.captureStream(30) + MediaRecorder, MIME probed in order mp4/avc1 → webm/vp9 → webm; none →
 * error code 'unsupported' (the caller saves the PNG instead). Progress follows the real clock
 * (performance.now() - t0), so dropped frames never stretch the 15 s. Tab hidden → stop at once, code 'bg_abort'.
 * Audio track: not mixed in this wave (see receipt).
 * V4 CP20: localized outro link, subtitle fit, stops on the original round index with names (none for a same-day
 * Daily), chip · km · points row, Pride medal / camp seal / title line / duel ribbon (origin-clean figurine only).
 * New file (not upstream code). GPL-3.0, see LICENSE.
 */
(function (root) {
  'use strict';

  const W = 720;
  const H = 1280;
  const FPS = 30;
  const DURATION_MS = 15000;
  const MIME_ORDER = [
    { mime: 'video/mp4;codecs=avc1', ext: '.mp4' },
    { mime: 'video/webm;codecs=vp9', ext: '.webm' },
    { mime: 'video/webm', ext: '.webm' },
  ];
  const UNIFY_YEAR = 1861;
  const MAP_BOX = { x: 40, y: 250, w: 640, h: 640 };
  const GHOST = '#4b5684';

  // ---------- pure helpers (unit-tested) ----------
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const smooth = (p) => { const x = clamp01(p); return x * x * (3 - 2 * x); };

  // First supported MIME in MIME_ORDER, or null. `MR` is the MediaRecorder constructor (or a stub).
  function pickMime(MR) {
    if (!MR || typeof MR.isTypeSupported !== 'function') return null;
    for (const m of MIME_ORDER) {
      try { if (MR.isTypeSupported(m.mime)) return m; } catch (_) {}
    }
    return null;
  }

  // Timeline: ms → { phase, stop, p } where p is the 0..1 progress inside the phase (stop: inside that stop).
  //   intro 0–1.5 s · stops 1.5–11.5 s (n stops share 10 s, 2 s each for 5) · unify 11.5–13.5 s · outro 13.5–15 s
  function phaseAt(ms, nStops) {
    const t = Math.max(0, Math.min(DURATION_MS, ms));
    const n = Math.max(1, nStops || 5);
    if (t < 1500) return { phase: 'intro', stop: -1, p: t / 1500 };
    if (t < 11500) {
      const per = 10000 / n;
      const i = Math.min(n - 1, Math.floor((t - 1500) / per));
      return { phase: 'stop', stop: i, p: (t - 1500 - i * per) / per };
    }
    if (t < 13500) return { phase: 'unify', stop: n - 1, p: (t - 11500) / 2000 };
    return { phase: 'outro', stop: n - 1, p: Math.min(1, (t - 13500) / 1500) };
  }

  // Sub-beats inside one stop (p 0..1): year flip, map dissolve, arc draw, chip + score roll.
  function stopBeats(p) {
    return {
      flip: smooth(p / 0.15),
      map: smooth(p / 0.3),
      arc: smooth((p - 0.3) / 0.35),
      chip: smooth((p - 0.65) / 0.12),
      score: smooth((p - 0.65) / 0.3),
    };
  }

  const pct = (ms) => Math.max(0, Math.min(100, Math.floor((ms / DURATION_MS) * 100)));

  // V4 CP20: outro link follows the poster footer rule (quiz_poster.js drawFooter): {domain}/{lang} for non-en.
  // Pkg 1: preview hosts print the host the player is on (path only, never a query string).
  function footerHost(brand) {
    const S = root.PP_SHARE;
    return S && typeof S.publicHost === 'function' ? S.publicHost(brand) : brand.domain;
  }

  function localizedFooterDomain(domain, i18n) {
    const lang = i18n && i18n.lang;
    return lang && lang !== 'en' && typeof i18n.isLocale === 'function' && i18n.isLocale(lang) ? `${domain}/${lang}` : domain;
  }

  // V4 CP20: stop name (PP_CHRONICLE.stopName). A Daily of the current day stays name-free so a shared clip does not
  // give away today's answers. `today` is one ISO day or a list (server UTC day + local play day).
  function stopLabel(stop, q, today) {
    const days = [].concat(today || []).filter(Boolean);
    if (q && q.kind === 'daily' && days.includes(q.date)) return '';
    const C = root.PP_CHRONICLE;
    return stop && C && typeof C.stopName === 'function' ? C.stopName({ reveal: stop.reveal }) || '' : '';
  }

  // V4 CP20: true when drawing `img` leaves a canvas readable (same-origin / CORS-approved); false on SecurityError.
  function isOriginCleanImg(img, doc) {
    if (!img) return false;
    try {
      const c = (doc || document).createElement('canvas');
      c.width = 1;
      c.height = 1;
      const x = c.getContext('2d');
      if (!x) return false;
      x.drawImage(img, 0, 0, 1, 1);
      x.getImageData(0, 0, 1, 1);
      return true;
    } catch (_) {
      return false;
    }
  }

  // Largest size from `max` down to `min` (1px steps) whose text width fits `maxW`; leaves x.font at that size.
  function fitFont(x, s, max, min, maxW, font, weight) {
    let px = max;
    for (;;) {
      x.font = `${weight || ''} ${px}px ${font}`.trim();
      if (px <= min || x.measureText(s).width <= maxW) return px;
      px -= 1;
    }
  }

  // ---------- drawing ----------
  function project(box, bounds) {
    const proj = root.PP_Projector.fitBounds(box.w, box.h, bounds);
    return (lat, lng) => { const [x, y] = proj.toScreen(lng, lat); return [box.x + x, box.y + y]; };
  }

  function mapCanvas(fc, toXY) {
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const x = cv.getContext('2d');
    if (!x) return cv;
    const b = MAP_BOX;
    x.fillStyle = 'rgba(214,224,222,0.6)';
    x.fillRect(b.x, b.y, b.w, b.h);
    // V4 CP20: clip polities to the map box (they used to spill over the subtitle and the year line).
    x.save();
    x.beginPath();
    x.rect(b.x, b.y, b.w, b.h);
    x.clip();
    x.lineWidth = 0.9;
    x.strokeStyle = 'rgba(43,38,34,0.5)';
    const P = root.PP_PALETTE;
    for (const f of (fc && fc.features) || []) {
      if (Number(f.properties.sub) === 1) continue;
      const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      x.beginPath();
      for (const poly of polys) {
        for (const ring of poly) {
          ring.forEach(([lng, lat], i) => { const [px, py] = toXY(lat, lng); if (i) x.lineTo(px, py); else x.moveTo(px, py); });
          x.closePath();
        }
      }
      x.globalAlpha = 0.78;
      x.fillStyle = P ? P.fillFor(f.properties, P.isForeignQid(f.properties.q)) : '#efe8da';
      x.fill('evenodd');
      x.globalAlpha = 1;
      x.stroke();
    }
    x.restore();
    x.strokeStyle = 'rgba(43,38,34,0.35)';
    x.strokeRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1);
    return cv;
  }

  function arc(x, a, b, p, color, width) {
    if (!a || !b || p <= 0) return;
    const mx = (a[0] + b[0]) / 2;
    const my = (a[1] + b[1]) / 2 - Math.min(140, Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.35 + 20);
    x.strokeStyle = color;
    x.lineWidth = width || 4;
    x.lineCap = 'round';
    x.beginPath();
    x.moveTo(a[0], a[1]);
    const steps = 40;
    for (let i = 1; i <= Math.round(steps * p); i++) {
      const s = i / steps;
      x.lineTo((1 - s) * (1 - s) * a[0] + 2 * (1 - s) * s * mx + s * s * b[0], (1 - s) * (1 - s) * a[1] + 2 * (1 - s) * s * my + s * s * b[1]);
    }
    x.stroke();
  }

  function pin(x, at, fill, r) {
    if (!at) return;
    x.beginPath();
    x.fillStyle = fill;
    x.arc(at[0], at[1], r, 0, Math.PI * 2);
    x.fill();
    x.strokeStyle = '#ffffff';
    x.lineWidth = 2;
    x.stroke();
  }

  function makeScene(ctrl) {
    const QP = root.PP_QuizPoster;
    const K = QP.kit;
    const t = K.t;
    const data = QP.buildPosterData(ctrl);
    const q = ctrl.challenge;
    const guesses = q.guesses || [];
    const ghosts = q.ghosts || [];
    const kms = (q.result && q.result.kms) || [];
    const cells = Array.from(data.emoji || '');
    const toXY = project(MAP_BOX, data.pack.bounds);
    const today = [ctrl.today, ctrl.playDate].map((f) => (typeof f === 'function' ? f.call(ctrl) : null));
    const stops = [];
    // V4 CP20: walk the original round index so a missing reveal never shifts years, guesses or cells.
    (q.reveals || []).forEach((r, idx) => {
      if (!r) return;
      const rawKm = kms[idx] != null && kms[idx] !== '' ? kms[idx] : r.km;
      const km = rawKm == null || rawKm === '' ? NaN : Number(rawKm);
      const s = {
        idx,
        year: (data.items[idx] && data.items[idx].year) || null,
        pts: Number(r.pts) || 0,
        km: Number.isFinite(km) ? km : null,
        cell: cells[idx] || null,
        answer: r.answer ? toXY(r.answer.lat, r.answer.lng) : null,
        guess: guesses[idx] ? toXY(guesses[idx].lat, guesses[idx].lng) : null,
        reveal: r,
        // V4 CP20b: challenger pin from duel.js onReveal, on the same round index.
        ghost: null,
        ghostKm: null,
        ghostPts: null,
      };
      const g = ghosts[idx];
      if (g && Number.isFinite(Number(g.lat)) && Number.isFinite(Number(g.lng))) s.ghost = toXY(Number(g.lat), Number(g.lng));
      if (g && g.km != null && g.km !== '' && Number.isFinite(Number(g.km))) s.ghostKm = Number(g.km);
      if (g && g.pts != null && g.pts !== '' && Number.isFinite(Number(g.pts))) s.ghostPts = Math.round(Number(g.pts));
      s.name = stopLabel(s, q, today);
      stops.push(s);
    });
    const paper = document.createElement('canvas');
    paper.width = W;
    paper.height = H;
    K.drawParchmentBase(paper.getContext('2d'), W, H, String(data.code || data.runId));
    return { K, t, data, stops, toXY, paper, maps: new Map(), extras: null };
  }

  async function loadMaps(sc) {
    const years = [...new Set(sc.stops.map((s) => s.year).filter(Boolean).concat([UNIFY_YEAR]))];
    await Promise.all(years.map(async (y) => {
      try { sc.maps.set(y, mapCanvas((await root.PP_PACK.polities(y)).fc, sc.toXY)); } catch (_) { sc.maps.set(y, mapCanvas(null, sc.toXY)); }
    }));
  }

  function text(x, s, px, y, opts) {
    const o = opts || {};
    x.font = `${o.weight || ''} ${px}px ${o.font}`.trim();
    x.fillStyle = o.color;
    x.textAlign = o.align || 'center';
    x.globalAlpha = o.alpha == null ? 1 : o.alpha;
    x.fillText(s, o.x == null ? W / 2 : o.x, y);
    x.globalAlpha = 1;
  }

  // Pride extras for the film; a figurine that would taint the canvas (captureStream stops) falls back to the medal.
  async function loadExtras(sc, ctrl) {
    const K = sc.K;
    const ex = typeof K.loadPrideExtras === 'function' ? await K.loadPrideExtras(ctrl).catch(() => null) : null;
    if (ex && ex.ident && ex.ident.img && !isOriginCleanImg(ex.ident.img)) ex.ident.img = null;
    sc.extras = ex || { ident: null, ribbon: null };
    return sc.extras;
  }

  function drawFrame(x, sc, ms) {
    const { K, t, data, stops } = sc;
    const ph = phaseAt(ms, stops.length);
    const ident = sc.extras && sc.extras.ident;
    x.globalAlpha = 1;
    x.drawImage(sc.paper, 0, 0);
    const head = ph.phase === 'intro' ? smooth(ph.p / 0.8) : 1;
    text(x, data.brand.name, 26, 90, { font: K.SANS, weight: 600, color: K.INK, alpha: head });
    text(x, t('poster.title'), 46, 160, { font: K.SERIF, color: K.INK, alpha: head });
    const sub = t('poster.subtitle_tpl', { pack: data.packName, date: data.date });
    text(x, sub, fitFont(x, sub, 24, 14, W - 80, K.SERIF), 205, { font: K.SERIF, color: K.INK_2, alpha: head });
    // V4 CP20: figurine medal + camp seal top right (poster geometry is 750 wide, so shift by -15 to the 720 frame).
    if (ident && K.drawFigurineMedal) {
      x.save();
      x.globalAlpha = head;
      x.translate(-15, 0);
      K.drawFigurineMedal(x, ident);
      K.drawCampSeal(x, ident);
      x.restore();
    }
    if (ph.phase === 'intro') return ph;
    let running = 0;
    if (ph.phase === 'stop') {
      const s = stops[ph.stop];
      const prev = ph.stop > 0 ? stops[ph.stop - 1] : null;
      const b = stopBeats(ph.p);
      if (prev && sc.maps.get(prev.year)) x.drawImage(sc.maps.get(prev.year), 0, 0);
      x.globalAlpha = prev ? b.map : Math.max(b.map, 0.0001);
      if (sc.maps.get(s.year)) x.drawImage(sc.maps.get(s.year), 0, 0);
      x.globalAlpha = 1;
      // V4 CP20b: pins and arcs stay inside the map box; the challenger (slate dashed) sits under the player.
      x.save();
      x.beginPath();
      x.rect(MAP_BOX.x, MAP_BOX.y, MAP_BOX.w, MAP_BOX.h);
      x.clip();
      if (s.ghost) {
        x.globalAlpha = 0.75;
        x.setLineDash([8, 6]);
        arc(x, s.ghost, s.answer, b.arc, GHOST, 3);
        x.setLineDash([]);
        x.globalAlpha = 1;
        pin(x, s.ghost, GHOST, 7);
      }
      pin(x, s.guess, K.INK_2, 8);
      arc(x, s.guess, s.answer, b.arc, K.VERMILION);
      if (b.arc >= 1) pin(x, s.answer, K.VERMILION, 10);
      x.restore();
      const flipY = 1 - b.flip;
      x.save();
      x.translate(W / 2, 940);
      x.scale(1, Math.max(0.05, 1 - flipY * 0.9));
      text(x, s.year == null ? '' : String(s.year), 64, 0, { font: K.SERIF, color: K.INK, x: 0 });
      x.restore();
      if (s.name) text(x, s.name, fitFont(x, s.name, 30, 20, W - 80, K.SERIF), 975, { font: K.SERIF, color: K.INK_2, alpha: b.flip });
      // chip · km · points on one centred row (top 1030, baseline 1066)
      const ptsStr = String(Math.round(s.pts * b.score));
      const kmStr = Number.isFinite(s.km) ? t('chronicle.km_tpl', { km: s.km }) : '';
      x.font = `28px ${K.SANS}`;
      const kmW = kmStr ? x.measureText(kmStr).width + 24 : 0;
      x.font = `44px ${K.SERIF}`;
      const left = W / 2 - (44 + 24 + kmW + x.measureText(ptsStr).width) / 2;
      if (b.chip > 0) {
        x.globalAlpha = b.chip;
        x.fillStyle = K.EMOJI_COLORS[s.cell] || K.INK_2;
        x.fillRect(left, 1030, 44, 44);
        x.globalAlpha = 1;
      }
      if (kmStr) text(x, kmStr, 28, 1062, { font: K.SANS, color: K.INK_2, x: left + 68, align: 'left', alpha: b.chip });
      text(x, ptsStr, 44, 1068, { font: K.SERIF, color: K.INK, x: left + 68 + kmW, align: 'left', alpha: b.chip });
      if (s.ghost && Number.isFinite(s.ghostKm) && Number.isFinite(s.ghostPts) && b.chip > 0) {
        const line = t('duel.ghost_line_tpl', { km: Math.round(s.ghostKm * 10) / 10, pts: s.ghostPts });
        const px = fitFont(x, line, 22, 14, W - 104, K.SANS);
        const lw = x.measureText(line).width;
        const lx = W / 2 - (lw + 22) / 2;
        x.globalAlpha = b.chip;
        x.fillStyle = GHOST;
        x.beginPath();
        x.arc(lx + 6, 1114 - px * 0.35, 6, 0, Math.PI * 2);
        x.fill();
        x.globalAlpha = 1;
        text(x, line, px, 1114, { font: K.SANS, color: GHOST, x: lx + 22, align: 'left', alpha: b.chip });
      }
      for (let i = 0; i < ph.stop; i++) running += stops[i].pts;
      running += Math.round(s.pts * b.score);
    } else {
      const m = sc.maps.get(UNIFY_YEAR);
      const fade = ph.phase === 'unify' ? smooth(ph.p / 0.4) : 1;
      if (m) { x.globalAlpha = fade; x.drawImage(m, 0, 0); x.globalAlpha = 1; }
      running = data.total;
      if (ph.phase === 'unify') text(x, String(UNIFY_YEAR), 72, 990, { font: K.SERIF, color: K.INK, alpha: fade });
    }
    if (ph.phase === 'outro') {
      const a = smooth(ph.p / 0.4);
      x.globalAlpha = a * 0.82;
      x.fillStyle = K.PARCHMENT;
      x.fillRect(0, 230, W, 700);
      x.globalAlpha = 1;
      text(x, t('poster.score_tpl', { total: data.total, max: data.max }), 96, 560, { font: K.SERIF, color: K.INK, alpha: a });
      text(x, t(`rank.ladder.${data.rankIndex}`), 40, 650, { font: K.SERIF, color: K.GOLD, alpha: a });
      if (ident && K.drawIdentityLine) {
        x.save();
        x.globalAlpha = a;
        x.translate(-15, 470);
        K.drawIdentityLine(x, ident);
        x.restore();
      }
      const ribbon = sc.extras && sc.extras.ribbon;
      if (ribbon && K.drawDuelRibbon) {
        x.save();
        x.globalAlpha = a;
        K.drawDuelRibbon(x, ribbon, { x: MAP_BOX.x, y: MAP_BOX.y + 20, w: MAP_BOX.w, h: MAP_BOX.h });
        x.restore();
      }
      if (ph.p > 0.25) {
        x.save();
        const s = smooth((ph.p - 0.25) / 0.2);
        x.globalAlpha = s;
        K.drawSeal(x, data, { x: W / 2, y: 790, size: 96 - 20 * s });
        x.restore();
      }
      text(x, t('poster.footer_tpl', { domain: localizedFooterDomain(footerHost(data.brand), root.PP_I18N), code: data.code }), 28, 1170, { font: K.SANS, weight: 600, color: K.INK, alpha: a });
      text(x, t('poster.attribution'), 18, 1210, { font: K.SANS, color: K.INK_2, alpha: a });
    } else {
      text(x, t('poster.score_tpl', { total: running, max: data.max }), 34, 1170, { font: K.SERIF, color: K.INK_2 });
    }
    return ph;
  }

  // ---------- recorder ----------
  let active = null;

  function fail(code) { const e = new Error(code); e.code = code; return e; }

  function abort(reason) {
    if (active) active.stop(reason === 'close' ? 'closed' : 'bg_abort');
  }

  async function record(ctrl, opts) {
    const o = opts || {};
    if (active) throw fail('busy');
    if (document.hidden) throw fail('bg_abort');
    const MR = root.MediaRecorder;
    const pick = pickMime(MR);
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    if (!pick || typeof canvas.captureStream !== 'function') throw fail('unsupported');
    const sc = makeScene(ctrl);
    let earlyAbort = false;
    const onEarlyHide = () => { if (document.hidden) earlyAbort = true; };
    document.addEventListener('visibilitychange', onEarlyHide);
    try {
      await Promise.all([loadMaps(sc), loadExtras(sc, ctrl)]);
    } finally {
      document.removeEventListener('visibilitychange', onEarlyHide);
    }
    if (earlyAbort || document.hidden) throw fail('bg_abort');
    const x = canvas.getContext('2d');
    drawFrame(x, sc, 0);
    const stream = canvas.captureStream(FPS);
    let rec;
    try { rec = new MR(stream, { mimeType: pick.mime, videoBitsPerSecond: 2500000 }); } catch (_) { throw fail('unsupported'); }
    const chunks = [];
    return new Promise((resolve, reject) => {
      let raf = 0;
      let abortCode = null;
      let last = -1;
      const onHide = () => { if (document.hidden) finish('bg_abort'); };
      const cleanup = () => {
        cancelAnimationFrame(raf);
        document.removeEventListener('visibilitychange', onHide);
        stream.getTracks().forEach((tr) => tr.stop());
        active = null;
      };
      function finish(code) {
        if (abortCode !== null) return;
        abortCode = code || '';
        try { if (rec.state !== 'inactive') rec.stop(); else rec.onstop(); } catch (_) { cleanup(); reject(fail(code || 'error')); }
      }
      active = { stop: finish };
      rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = () => {
        cleanup();
        if (abortCode) return reject(fail(abortCode));
        const blob = new Blob(chunks, { type: pick.mime.split(';')[0] });
        if (!blob.size) return reject(fail('empty'));
        resolve({ blob, mime: pick.mime, ext: pick.ext, bytes: blob.size });
      };
      rec.onerror = () => finish('error');
      document.addEventListener('visibilitychange', onHide);
      const t0 = performance.now();
      const tick = () => {
        const ms = performance.now() - t0;
        drawFrame(x, sc, ms);
        const p = pct(ms);
        if (p !== last) { last = p; if (o.onProgress) o.onProgress(p); }
        if (ms >= DURATION_MS) { finish(''); return; }
        raf = requestAnimationFrame(tick);
      };
      rec.start(1000);
      raf = requestAnimationFrame(tick);
    });
  }

  const PP_RECAP = { W, H, FPS, DURATION_MS, MIME_ORDER, UNIFY_YEAR, MAP_BOX, GHOST, pickMime, phaseAt, stopBeats, pct, localizedFooterDomain, footerHost, stopLabel, isOriginCleanImg, fitFont, makeScene, loadMaps, loadExtras, drawFrame, record, abort };
  if (typeof module !== 'undefined' && module.exports) module.exports = PP_RECAP;
  if (typeof window !== 'undefined') root.PP_RECAP = PP_RECAP;
})(typeof window !== 'undefined' ? window : globalThis);

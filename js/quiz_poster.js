/**
 * Result Poster Renderer & Share Modal — "Trip History Readiness" card (750×1000 canvas).
 * Upstream header: "Route A Locate Quiz Result Poster Renderer & Share Modal … Lazy-loaded on demand when clicking
 * the share button on the quiz completion card so first-paint bundle size stays unchanged."
 * Derived from DeanChensj/jiangshan-map@b51504d (js/quiz_poster.js, 1,086 lines; canvas size, modal + share flow kept)
 * Modified by the brand contributors (name in packs/_shared/brand.json), 2026:
 *   - hard-coded share URL (L11–12) → {brand.domain}/c/{code}; terrain image, river names and fallback ring removed;
 *   - QR_MATRIX (L23) and its drawing (L814–815) removed: the poster prints the short link instead (V5 decision);
 *   - font constants → system serif / sans stacks; locale text helpers removed; all strings via t();
 *   - rank comes from the server rank_index; poster data from the /api/finish response + run items;
 *   - navigator.share({ files }) with PNG download fallback kept (upstream L965 / L1017).
 * GPL-3.0, see LICENSE.
 */
(function () {
  'use strict';

  const POSTER_W = 750;
  const POSTER_H = 1000;
  const SERIF = '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif';
  const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  const INK = '#2b2622';
  const INK_2 = '#5d554c';
  const PARCHMENT = '#f3eee4';
  const VERMILION = '#b5452f';
  const GOLD = '#c6952b';
  const EMOJI_COLORS = { '🟩': '#5f8f55', '🟨': '#d8b33f', '🟧': '#d9822b', '🟥': '#b5452f' };
  const MAP_BOX = { x: 115, y: 250, w: 520, h: 400 };
  // V1.1 tour variant: smaller map (1861 borders) + a 1478 → 1861 timeline instead of the rank block.
  const TIMELINE_MAP_BOX = { x: 155, y: 220, w: 440, h: 330 };
  const t = (k, v) => window.PP_COPY.t(k, v);

  let modalRefs = null;
  let lastRenderState = null;
  let escListenerAttached = false;

  function seededRandom(seedText) {
    let s = 2166136261;
    for (let i = 0; i < seedText.length; i++) s = Math.imul(s ^ seedText.charCodeAt(i), 16777619);
    return function () {
      s = (s + 0x6d2b79f5) | 0;
      let r = Math.imul(s ^ (s >>> 15), 1 | s);
      r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }

  function buildPosterData(ctrl) {
    const q = ctrl.challenge;
    const res = q.result;
    return {
      brand: ctrl.brand,
      pack: ctrl.pack,
      // V4 CP18 (R7-1): quest posters carry the real route name; Daily / Countdown / stubs keep the pack name.
      packName: q && q.kind === 'quest' && typeof ctrl._kindLabel === 'function' ? ctrl._kindLabel() : t(ctrl.pack.name_key),
      date: q.date,
      runId: res.run_id,
      code: res.challenge_code,
      total: res.total,
      max: res.max,
      rankIndex: res.rank_index,
      emoji: window.PP_SHARE.reconcile(res.emoji, res.kms, ctrl.pack.emoji),
      atlasYear: res.atlas_year,
      answers: (q.reveals || []).filter(Boolean).map((r) => r.answer),
      items: (q.items || []).map((i) => ({ item_id: i.item_id, year: i.year })),
    };
  }

  function drawParchmentBase(ctx, W, H, seed) {
    ctx.fillStyle = PARCHMENT;
    ctx.fillRect(0, 0, W, H);
    const rnd = seededRandom(seed);
    for (let i = 0; i < 2600; i++) {
      const a = 0.02 + rnd() * 0.05;
      ctx.fillStyle = rnd() < 0.5 ? `rgba(43,38,34,${a.toFixed(3)})` : `rgba(255,255,255,${(a * 1.5).toFixed(3)})`;
      ctx.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 2, 1 + rnd() * 2);
    }
    const edge = 24;
    const sides = [
      [0, 0, W, edge, 0, 0, 0, edge], [0, H - edge, W, edge, 0, H, 0, H - edge],
      [0, 0, edge, H, 0, 0, edge, 0], [W - edge, 0, edge, H, W, 0, W - edge, 0],
    ];
    for (const [x, y, w, hgt, x0, y0, x1, y1] of sides) {
      const g = ctx.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, 'rgba(93,85,76,0.22)');
      g.addColorStop(1, 'rgba(93,85,76,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, hgt);
    }
  }

  function drawHeader(ctx, data) {
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = INK;
    ctx.font = `600 22px ${SANS}`;
    ctx.textAlign = 'left';
    ctx.fillText(data.brand.name, 48, 70);
    ctx.textAlign = 'center';
    ctx.font = `44px ${SERIF}`;
    ctx.fillText(t('poster.title'), POSTER_W / 2, 150);
    ctx.fillStyle = INK_2;
    // V4 CP18: long de/fr route names shrink 22px → 14px until they fit (same loop as drawIdentityLine).
    const sub = t('poster.subtitle_tpl', { pack: data.packName, date: data.date });
    let size = 22;
    do {
      ctx.font = `${size}px ${SERIF}`;
      size -= 1;
    } while (ctx.measureText(sub).width > POSTER_W - 96 && size >= 14);
    ctx.fillText(sub, POSTER_W / 2, 192);
  }

  function drawMapSection(ctx, data, fc, mapBox) {
    const box = mapBox || MAP_BOX;
    const proj = window.PP_Projector.fitBounds(box.w, box.h, data.pack.bounds);
    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.w, box.h);
    ctx.clip();
    ctx.fillStyle = 'rgba(214,224,222,0.55)';
    ctx.fillRect(box.x, box.y, box.w, box.h);
    ctx.strokeStyle = 'rgba(43,38,34,0.55)';
    ctx.lineWidth = 0.8;
    ctx.fillStyle = 'rgba(239,232,218,0.9)';
    for (const f of (fc && fc.features) || []) {
      if (Number(f.properties.sub) === 1) continue;
      const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      ctx.beginPath();
      for (const poly of polys) {
        for (const ring of poly) {
          ring.forEach(([lng, lat], i) => {
            const [x, y] = proj.toScreen(lng, lat);
            if (i) ctx.lineTo(box.x + x, box.y + y);
            else ctx.moveTo(box.x + x, box.y + y);
          });
          ctx.closePath();
        }
      }
      ctx.fill('evenodd');
      ctx.stroke();
    }
    data.answers.forEach((a, i) => {
      const [x, y] = proj.toScreen(a.lng, a.lat);
      ctx.beginPath();
      ctx.fillStyle = VERMILION;
      ctx.arc(box.x + x, box.y + y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 10px ${SANS}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), box.x + x, box.y + y + 0.5);
    });
    ctx.restore();
    ctx.strokeStyle = 'rgba(43,38,34,0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(box.x + 0.5, box.y + 0.5, box.w - 1, box.h - 1);
  }

  function drawRank(ctx, data) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = INK_2;
    ctx.font = `600 15px ${SANS}`;
    ctx.fillText(t('poster.rank_label').toUpperCase(), POSTER_W / 2, 706);
    ctx.fillStyle = GOLD;
    let size = 56;
    const title = t(`rank.ladder.${data.rankIndex}`);
    do {
      ctx.font = `${size}px ${SERIF}`;
      size -= 2;
    } while (ctx.measureText(title).width > POSTER_W - 120 && size > 30);
    ctx.fillText(title, POSTER_W / 2, 768);
    ctx.fillStyle = INK;
    ctx.font = `30px ${SERIF}`;
    ctx.fillText(t('poster.score_tpl', { total: data.total, max: data.max }), POSTER_W / 2, 812);
  }

  // Emoji row drawn as coloured squares so it looks the same without an emoji font.
  function drawEmojiCells(ctx, data) {
    const cells = Array.from(data.emoji);
    const size = 34;
    const gap = 10;
    const w = cells.length * size + (cells.length - 1) * gap;
    let x = (POSTER_W - w) / 2;
    for (const c of cells) {
      ctx.fillStyle = EMOJI_COLORS[c] || INK_2;
      ctx.fillRect(x, 836, size, size);
      x += size + gap;
    }
  }

  function drawSeal(ctx, data, at) {
    const s = (at && at.size) || 64;
    const x = at ? at.x - s / 2 : POSTER_W - 48 - s;
    const y = at ? at.y - s / 2 : POSTER_H - 150 - s;
    ctx.save();
    ctx.translate(x + s / 2, y + s / 2);
    ctx.rotate(-0.06);
    ctx.fillStyle = VERMILION;
    ctx.fillRect(-s / 2, -s / 2, s, s);
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 2;
    ctx.strokeRect(-s / 2 + 5, -s / 2 + 5, s - 10, s - 10);
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 34px ${SERIF}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(data.brand.name.charAt(0).toUpperCase(), 0, 2);
    ctx.restore();
  }

  function drawFooter(ctx, data) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = INK;
    ctx.font = `600 24px ${SANS}`;
    // V4 CP9: non-English posters print the localized link ({domain}/zh/c/CODE); the template stays {domain}/c/{code}.
    const I = window.PP_I18N;
    const lang = I && I.lang;
    // Pkg 1: preview hosts print the host the player is on (path only, never a query string).
    const SH = window.PP_SHARE;
    const host = SH && typeof SH.publicHost === 'function' ? SH.publicHost(data.brand) : data.brand.domain;
    const domain = lang && lang !== 'en' && I.isLocale(lang) ? `${host}/${lang}` : host;
    ctx.fillText(t('poster.footer_tpl', { domain, code: data.code }), POSTER_W / 2, POSTER_H - 74);
    ctx.fillStyle = INK_2;
    ctx.font = `14px ${SANS}`;
    ctx.fillText(t('poster.attribution'), POSTER_W / 2, POSTER_H - 44);
  }

  // V4 CP6: preset title line under the subtitle (readiness variant only; nothing drawn without a profile).
  function drawIdentityLine(ctx, ident) {
    const parts = [ident.alias, ident.camp].filter(Boolean);
    if (!parts.length) return false;
    const text = parts.join(' · ');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = VERMILION;
    let size = 21;
    do {
      ctx.font = `italic 600 ${size}px ${SERIF}`;
      size -= 1;
    } while (ctx.measureText(text).width > POSTER_W - 160 && size > 14);
    ctx.fillText(text, POSTER_W / 2, 230);
    return true;
  }

  // V4 CP6: figurine in a vintage round frame (top right) + a wax seal in the camp colour. Image is optional.
  function drawFigurineMedal(ctx, ident) {
    const cx = POSTER_W - 76;
    const cy = 66;
    const r = 38;
    let drew = false;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r + 5, 0, Math.PI * 2);
    ctx.fillStyle = GOLD;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = '#efe6d2';
    ctx.fill();
    if (ident.img) {
      try {
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, r - 2, 0, Math.PI * 2);
        ctx.clip();
        const iw = ident.img.naturalWidth || ident.img.width;
        const ih = ident.img.naturalHeight || ident.img.height;
        const k = (2 * r) / Math.min(iw, ih);
        ctx.drawImage(ident.img, cx - (iw * k) / 2, cy - (ih * k) / 2, iw * k, ih * k);
        ctx.restore();
        drew = true;
      } catch (_) {
        ctx.restore();
      }
    }
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(43,38,34,0.55)';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    return drew;
  }

  function drawCampSeal(ctx, ident) {
    if (!ident.camp) return false;
    const cx = POSTER_W - 112;
    const cy = 100;
    const r = 18;
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const rr = r + (i % 2 ? 2 : 0);
      if (i) ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      else ctx.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fillStyle = ident.campColor || VERMILION;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 15px ${SERIF}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(Array.from(ident.camp.replace(/^(Team|Camp de|Camp du|Squadra|Bando de|Bando del)\s+/i, ''))[0] || '', cx, cy + 1);
    ctx.restore();
    return true;
  }

  // V4 CP6: duel result ribbon across the bottom of the map (only after a /c/{code} run).
  function drawDuelRibbon(ctx, ribbon, box) {
    const y = box.y + box.h - 46;
    const colors = { win: GOLD, tie: INK_2, lose: VERMILION };
    ctx.save();
    ctx.fillStyle = colors[ribbon.outcome] || VERMILION;
    ctx.beginPath();
    ctx.moveTo(box.x - 14, y);
    ctx.lineTo(box.x + box.w + 14, y);
    ctx.lineTo(box.x + box.w + 2, y + 19);
    ctx.lineTo(box.x + box.w + 14, y + 38);
    ctx.lineTo(box.x - 14, y + 38);
    ctx.lineTo(box.x - 2, y + 19);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 22px ${SERIF}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ribbon.text, box.x + box.w / 2, y + 20);
    ctx.restore();
  }

  async function loadPrideExtras(ctrl) {
    if (!ctrl || typeof ctrl._loadPride !== 'function') return { ident: null, ribbon: null };
    try {
      const P = await ctrl._loadPride();
      if (!P) return { ident: null, ribbon: null };
      const res = ctrl.challenge && ctrl.challenge.result;
      const ribbon = P.duelRibbon(t, res && res.challenge_compare);
      const ident = await P.posterIdentity(ctrl, 1500).catch(() => null);
      return { ident, ribbon };
    } catch (_) {
      return { ident: null, ribbon: null };
    }
  }

  function drawTimelineHeader(ctx, data) {
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = INK;
    ctx.font = `600 22px ${SANS}`;
    ctx.textAlign = 'left';
    ctx.fillText(data.brand.name, 48, 70);
    ctx.textAlign = 'center';
    let size = 38;
    const title = t('tour.finale.poster_title');
    do {
      ctx.font = `${size}px ${SERIF}`;
      size -= 2;
    } while (ctx.measureText(title).width > POSTER_W - 96 && size > 24);
    ctx.fillText(title, POSTER_W / 2, 140);
    ctx.fillStyle = INK_2;
    ctx.font = `22px ${SERIF}`;
    ctx.fillText(t('poster.score_tpl', { total: data.total, max: data.max }), POSTER_W / 2, 184);
  }

  // Rows: 1478 warm-up map, the 5 pinned stops (with their emoji cell), 1861 finale.
  function timelineRows(data) {
    const T = window.PP_TOUR;
    const cells = Array.from(data.emoji || '');
    const rows = [{ year: T.WARMUP_YEAR, label: t(`map.era.${T.WARMUP_YEAR}.btn`), cell: null }];
    data.items.forEach((it, i) => {
      const s = T.stageFor(i, it.item_id);
      rows.push({ year: it.year, label: s === null ? t('play.progress_tpl', { i: i + 1, n: data.items.length }) : t(`tour.stop.${s}.title`), cell: cells[i] || null });
    });
    rows.push({ year: T.FINALE_YEAR, label: t(`map.era.${T.FINALE_YEAR}.btn`), cell: null });
    return rows;
  }

  function drawTimeline(ctx, data) {
    const rows = timelineRows(data);
    const x0 = 120;
    const y0 = 600;
    const dy = 44;
    ctx.strokeStyle = 'rgba(43,38,34,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0, y0 + dy * (rows.length - 1));
    ctx.stroke();
    rows.forEach((r, i) => {
      const y = y0 + i * dy;
      ctx.beginPath();
      ctx.fillStyle = r.cell ? (EMOJI_COLORS[r.cell] || VERMILION) : GOLD;
      ctx.arc(x0, y, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillStyle = INK;
      ctx.font = `700 24px ${SERIF}`;
      ctx.fillText(String(r.year), x0 + 26, y);
      ctx.fillStyle = INK_2;
      ctx.font = `20px ${SANS}`;
      ctx.fillText(r.label, x0 + 112, y);
    });
  }

  async function render(ctrl, opts) {
    const data = buildPosterData(ctrl);
    const timeline = Boolean(opts && opts.variant === 'timeline' && window.PP_TOUR);
    let fc = null;
    try {
      fc = (await window.PP_PACK.polities(timeline ? window.PP_TOUR.FINALE_YEAR : data.atlasYear)).fc;
    } catch (_) {}
    const extras = await loadPrideExtras(ctrl);
    const canvas = (opts && opts.canvas) || document.createElement('canvas');
    canvas.width = POSTER_W;
    canvas.height = POSTER_H;
    const ctx = canvas.getContext('2d');
    const layers = [];
    drawParchmentBase(ctx, POSTER_W, POSTER_H, data.code || data.runId);
    layers.push('parchment');
    if (timeline) {
      drawTimelineHeader(ctx, data);
      layers.push('header');
      drawMapSection(ctx, data, fc, TIMELINE_MAP_BOX);
      layers.push('map');
      drawTimeline(ctx, data);
      layers.push('timeline');
      if (extras.ribbon) {
        drawDuelRibbon(ctx, extras.ribbon, TIMELINE_MAP_BOX);
        layers.push('duel-ribbon');
      }
    } else {
      drawHeader(ctx, data);
      layers.push('header');
      if (extras.ident && drawIdentityLine(ctx, extras.ident)) layers.push('identity');
      drawMapSection(ctx, data, fc);
      layers.push('map');
      if (extras.ribbon) {
        drawDuelRibbon(ctx, extras.ribbon, MAP_BOX);
        layers.push('duel-ribbon');
      }
      drawRank(ctx, data);
      layers.push('rank');
      drawEmojiCells(ctx, data);
      layers.push('emoji');
    }
    if (extras.ident) {
      layers.push(drawFigurineMedal(ctx, extras.ident) ? 'figurine' : 'medal');
      if (drawCampSeal(ctx, extras.ident)) layers.push('camp-seal');
    }
    drawSeal(ctx, data);
    layers.push('seal');
    drawFooter(ctx, data);
    layers.push('footer-link');
    lastRenderState = { canvas, data, layers };
    PP_QuizPoster.lastRenderInfo = { width: canvas.width, height: canvas.height, layers: layers.slice(), variant: timeline ? 'timeline' : 'readiness', identity: extras.ident ? { alias: extras.ident.alias, camp: extras.ident.camp, figurine: extras.ident.figurine } : null, ribbon: extras.ribbon ? extras.ribbon.outcome : null };
    return lastRenderState;
  }

  function canvasToBlob(canvas) {
    return new Promise((resolve) => {
      if (typeof canvas.toBlob === 'function') canvas.toBlob((b) => resolve(b), 'image/png');
      else resolve(null);
    });
  }

  function fileName(data) {
    return `${data.brand.name}-${String(data.runId).replace(/:/g, '')}.png`;
  }

  function downloadBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // CP21: system share for PNG + video
  const mkFile = (b, n, type) => (typeof File === 'function' ? new File([b], n, { type }) : null);
  function canShareFile(f) {
    try { return Boolean(f && typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [f] })); } catch (_) { return false; }
  }
  function shareFile(blob, name, type) {
    const f = mkFile(blob, name, type);
    return canShareFile(f) ? navigator.share({ files: [f], title: t('poster.title') }).catch(() => {}) : downloadBlob(blob, name);
  }

  function ensureModalDom(ctrl) {
    if (modalRefs) return modalRefs;
    const h = ctrl.h;
    const canvas = h('canvas', { class: 'poster-canvas', id: 'poster-canvas', role: 'img' });
    const saveBtn = h('button', { type: 'button', class: 'btn primary', id: 'poster-save' });
    const shareBtn = h('button', { type: 'button', class: 'btn secondary', id: 'poster-share', hidden: true });
    const closeBtn = h('button', { type: 'button', class: 'btn secondary', id: 'poster-close' });
    // V2A-2 B2: 15 s 9:16 recap video. js/recap_video.js is injected on the first click only.
    const videoBtn = h('button', { type: 'button', class: 'btn secondary', id: 'poster-video' });
    const videoSave = h('button', { type: 'button', class: 'btn primary', id: 'poster-video-save', hidden: true });
    const videoShare = h('button', { type: 'button', class: 'btn secondary', id: 'poster-video-share', hidden: true });
    const videoStatus = h('p', { class: 'poster-video-status small', id: 'poster-video-status', role: 'status', 'aria-live': 'polite' });
    const root = h('div', { class: 'poster-modal', id: 'poster-modal', role: 'dialog', 'aria-modal': 'true', hidden: true },
      h('div', { class: 'poster-inner' }, canvas, h('div', { class: 'poster-actions' }, saveBtn, shareBtn, videoBtn, videoSave, videoShare, closeBtn), videoStatus));
    videoBtn.addEventListener('click', () => exportVideo(ctrl));
    document.body.appendChild(root);
    saveBtn.addEventListener('click', () => {
      if (!lastRenderState) return;
      canvasToBlob(lastRenderState.canvas).then((blob) => blob && downloadBlob(blob, fileName(lastRenderState.data)));
    });
    shareBtn.addEventListener('click', () => {
      if (!lastRenderState || typeof navigator.share !== 'function') return;
      canvasToBlob(lastRenderState.canvas).then((blob) => blob && typeof File === 'function' && shareFile(blob, fileName(lastRenderState.data), 'image/png'));
    });
    closeBtn.addEventListener('click', close);
    if (!escListenerAttached) {
      escListenerAttached = true;
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && modalRefs && !modalRefs.root.hidden) close();
      });
    }
    modalRefs = { root, canvas, saveBtn, shareBtn, closeBtn, videoBtn, videoSave, videoShare, videoStatus };
    return modalRefs;
  }

  function applyModalLocale(refs, data) {
    refs.saveBtn.textContent = t('poster.save_btn');
    refs.shareBtn.textContent = t('poster.share_btn');
    refs.closeBtn.textContent = t('poster.close_btn');
    refs.videoBtn.textContent = t('poster.export_video_btn');
    refs.videoSave.textContent = t('poster.save_video_btn');
    refs.videoShare.textContent = t('poster.share_video_btn');
    if (!refs.videoBtn.disabled) { refs.videoSave.hidden = refs.videoShare.hidden = true; refs.videoStatus.textContent = ''; }
    refs.closeBtn.setAttribute('aria-label', t('a11y.close'));
    refs.canvas.setAttribute('aria-label', `${t('poster.title')} · ${t('poster.score_tpl', { total: data.total, max: data.max })}`);
    refs.root.setAttribute('aria-label', t('poster.title'));
    refs.shareBtn.hidden = !(typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && typeof File === 'function');
  }

  async function open(ctrl, opts) {
    if (!ctrl || !ctrl.challenge || !ctrl.challenge.finished) return null;
    const refs = ensureModalDom(ctrl);
    const res = await render(ctrl, Object.assign({}, opts || {}, { canvas: refs.canvas }));
    applyModalLocale(refs, res.data);
    refs.root.hidden = false;
    refs.saveBtn.focus();
    return res;
  }

  function close() {
    if (modalRefs && modalRefs.root) modalRefs.root.hidden = true;
    if (window.PP_RECAP) window.PP_RECAP.abort('close');
  }

  function loadRecap() {
    if (window.PP_RECAP) return Promise.resolve(window.PP_RECAP);
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = '/js/recap_video.js';
      s.onload = () => resolve(window.PP_RECAP);
      s.onerror = () => reject(new Error('recap_video.js'));
      document.head.appendChild(s);
    });
  }

  function savePng() {
    if (!lastRenderState) return;
    canvasToBlob(lastRenderState.canvas).then((blob) => blob && downloadBlob(blob, fileName(lastRenderState.data)));
  }

  // Record → status line 0..100 % → "Save Video". Unsupported browser: PNG download + fallback note.
  async function exportVideo(ctrl) {
    const refs = modalRefs;
    if (!refs || refs.videoBtn.disabled) return;
    refs.videoBtn.disabled = true;
    refs.videoSave.hidden = true;
    refs.videoShare.hidden = true;
    refs.videoStatus.textContent = t('poster.export_video_busy', { pct: 0 });
    try {
      const R = await loadRecap();
      const out = await R.record(ctrl, { onProgress: (pct) => { refs.videoStatus.textContent = t('poster.export_video_busy', { pct }); } });
      refs.videoStatus.textContent = t('poster.export_video_done');
      refs.videoSave.hidden = false;
      const vName = fileName(lastRenderState.data).replace(/\.png$/, out.ext);
      const vMime = String(out.mime || '').split(';')[0] || 'video/webm';
      refs.videoSave.onclick = () => downloadBlob(out.blob, vName);
      const canSys = canShareFile(mkFile(out.blob, vName, vMime));
      refs.videoShare.hidden = !canSys;
      refs.videoShare.onclick = canSys ? () => shareFile(out.blob, vName, vMime) : null;
      refs.root.dataset.videoMime = out.mime;
    } catch (e) {
      const code = e && e.code;
      if (code === 'bg_abort') refs.videoStatus.textContent = t('poster.export_video_bg_abort');
      else if (code === 'closed') refs.videoStatus.textContent = '';
      else {
        savePng();
        refs.videoStatus.textContent = t('poster.export_video_fallback');
      }
      refs.root.dataset.videoMime = code || 'error';
    } finally {
      refs.videoBtn.disabled = false;
    }
  }

  // Shared with js/recap_video.js (same paper, fonts, seal, colour chips and map projection).
  const kit = { SERIF, SANS, INK, INK_2, PARCHMENT, VERMILION, GOLD, EMOJI_COLORS, seededRandom, drawParchmentBase, drawSeal, t, drawIdentityLine, drawFigurineMedal, drawCampSeal, drawDuelRibbon, loadPrideExtras };
  const PP_QuizPoster = { POSTER_W, POSTER_H, buildPosterData, drawHeader, render, open, close, exportVideo, kit, lastRenderInfo: null };
  window.PP_QuizPoster = PP_QuizPoster;
})();

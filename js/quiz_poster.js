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
      packName: t(ctrl.pack.name_key),
      date: q.date,
      runId: res.run_id,
      code: res.challenge_code,
      total: res.total,
      max: res.max,
      rankIndex: res.rank_index,
      emoji: window.PP_SHARE.reconcile(res.emoji, res.kms, ctrl.pack.emoji),
      atlasYear: res.atlas_year,
      answers: (q.reveals || []).filter(Boolean).map((r) => r.answer),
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
    ctx.font = `22px ${SERIF}`;
    ctx.fillText(t('poster.subtitle_tpl', { pack: data.packName, date: data.date }), POSTER_W / 2, 192);
  }

  function drawMapSection(ctx, data, fc) {
    const box = MAP_BOX;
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

  function drawSeal(ctx, data) {
    const s = 64;
    const x = POSTER_W - 48 - s;
    const y = POSTER_H - 150 - s;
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
    ctx.fillText(t('poster.footer_tpl', { domain: data.brand.domain, code: data.code }), POSTER_W / 2, POSTER_H - 74);
    ctx.fillStyle = INK_2;
    ctx.font = `14px ${SANS}`;
    ctx.fillText(t('poster.attribution'), POSTER_W / 2, POSTER_H - 44);
  }

  async function render(ctrl, opts) {
    const data = buildPosterData(ctrl);
    let fc = null;
    try {
      fc = (await window.PP_PACK.polities(data.atlasYear)).fc;
    } catch (_) {}
    const canvas = (opts && opts.canvas) || document.createElement('canvas');
    canvas.width = POSTER_W;
    canvas.height = POSTER_H;
    const ctx = canvas.getContext('2d');
    const layers = [];
    drawParchmentBase(ctx, POSTER_W, POSTER_H, data.code || data.runId);
    layers.push('parchment');
    drawHeader(ctx, data);
    layers.push('header');
    drawMapSection(ctx, data, fc);
    layers.push('map');
    drawRank(ctx, data);
    layers.push('rank');
    drawEmojiCells(ctx, data);
    layers.push('emoji');
    drawSeal(ctx, data);
    layers.push('seal');
    drawFooter(ctx, data);
    layers.push('footer-link');
    lastRenderState = { canvas, data, layers };
    PP_QuizPoster.lastRenderInfo = { width: canvas.width, height: canvas.height, layers: layers.slice() };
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

  function ensureModalDom(ctrl) {
    if (modalRefs) return modalRefs;
    const h = ctrl.h;
    const canvas = h('canvas', { class: 'poster-canvas', id: 'poster-canvas', role: 'img' });
    const saveBtn = h('button', { type: 'button', class: 'btn primary', id: 'poster-save' });
    const shareBtn = h('button', { type: 'button', class: 'btn secondary', id: 'poster-share', hidden: true });
    const closeBtn = h('button', { type: 'button', class: 'btn secondary', id: 'poster-close' });
    const root = h('div', { class: 'poster-modal', id: 'poster-modal', role: 'dialog', 'aria-modal': 'true', hidden: true },
      h('div', { class: 'poster-inner' }, canvas, h('div', { class: 'poster-actions' }, saveBtn, shareBtn, closeBtn)));
    document.body.appendChild(root);
    saveBtn.addEventListener('click', () => {
      if (!lastRenderState) return;
      canvasToBlob(lastRenderState.canvas).then((blob) => blob && downloadBlob(blob, fileName(lastRenderState.data)));
    });
    shareBtn.addEventListener('click', () => {
      if (!lastRenderState || typeof navigator.share !== 'function') return;
      canvasToBlob(lastRenderState.canvas).then((blob) => {
        if (!blob || typeof File !== 'function') return;
        const file = new File([blob], fileName(lastRenderState.data), { type: 'image/png' });
        if (typeof navigator.canShare === 'function' && !navigator.canShare({ files: [file] })) {
          downloadBlob(blob, file.name);
          return;
        }
        navigator.share({ files: [file], title: t('poster.title') }).catch(() => {});
      });
    });
    closeBtn.addEventListener('click', close);
    if (!escListenerAttached) {
      escListenerAttached = true;
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && modalRefs && !modalRefs.root.hidden) close();
      });
    }
    modalRefs = { root, canvas, saveBtn, shareBtn, closeBtn };
    return modalRefs;
  }

  function applyModalLocale(refs, data) {
    refs.saveBtn.textContent = t('poster.save_btn');
    refs.shareBtn.textContent = t('poster.share_btn');
    refs.closeBtn.textContent = t('poster.close_btn');
    refs.closeBtn.setAttribute('aria-label', t('a11y.close'));
    refs.canvas.setAttribute('aria-label', `${t('poster.title')} · ${t('poster.score_tpl', { total: data.total, max: data.max })}`);
    refs.root.setAttribute('aria-label', t('poster.title'));
    refs.shareBtn.hidden = !(typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && typeof File === 'function');
  }

  async function open(ctrl) {
    if (!ctrl || !ctrl.challenge || !ctrl.challenge.finished) return null;
    const refs = ensureModalDom(ctrl);
    const res = await render(ctrl, { canvas: refs.canvas });
    applyModalLocale(refs, res.data);
    refs.root.hidden = false;
    refs.saveBtn.focus();
    return res;
  }

  function close() {
    if (modalRefs && modalRefs.root) modalRefs.root.hidden = true;
  }

  const PP_QuizPoster = { POSTER_W, POSTER_H, buildPosterData, render, open, close, lastRenderInfo: null };
  window.PP_QuizPoster = PP_QuizPoster;
})();

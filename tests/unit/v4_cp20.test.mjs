// V4 CP20: R9-4 OG copy grammar, R9-1 recap video (localized footer, subtitle fit, round-index alignment, stop names
// with the same-day Daily gate, Pride extras with the origin-clean guard), R9-3 #chr-best, R9-2 CJK label width.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { load, json, ROOT } from './_load.mjs';

const LANGS = ['en', 'zh', 'de', 'fr', 'it', 'es'];
const copy = Object.fromEntries(LANGS.map((l) => [l, json(l === 'en' ? 'packs/italy/ui-copy.json' : `packs/italy/ui-copy.${l}.json`)]));
const pack = json('packs/italy/pack.json');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const get = (o, k) => k.split('.').reduce((a, p) => (a ? a[p] : undefined), o);
const tFor = (l) => (k, v) => String(get(copy[l], k)).replace(/\{([a-z_]+)\}/g, (_, n) => (v && v[n] !== undefined ? String(v[n]) : `{${n}}`));
const flatKeys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? flatKeys(v, `${p}${k}.`) : [`${p}${k}`]));
const C = load('js/chronicle.js');
const TL = load('js/timelapse.js');

// ---------- R9-4 ----------
const OG = {
  en: { wars: 'the Italian Wars (1494–1559)', ris: 'the Road to Unification (1848–1871)', title: '{who} scored {score} on {route}. Your turn?', alt: '{brand} challenge card: {route}' },
  zh: { wars: '意大利战争（1494–1559）', ris: '意大利统一之路（1848–1871）', title: '{who} 在{route}拿了 {score} 分，轮到你了？', alt: '{brand} 挑战卡：{route}' },
  de: { wars: 'den Italienischen Kriegen (1494–1559)', ris: 'der Einigung Italiens (1848–1871)', title: '{who} hat {score} Punkte bei {route}. Du bist dran?', alt: '{brand}-Herausforderung bei {route}' },
  fr: { wars: 'les guerres d’Italie (1494–1559)', ris: 'l’unité italienne (1848–1871)', title: '{who} a marqué {score} sur {route}. À toi ?', alt: 'Défi {brand} : {route}' },
  it: { wars: 'le Guerre d’Italia (1494–1559)', ris: 'il Risorgimento (1848–1871)', title: '{who} ha fatto {score} punti con {route}. Tocca a te?', alt: 'Sfida {brand}: {route}' },
  es: { wars: 'las Guerras Italianas (1494–1559)', ris: 'la unificación italiana (1848–1871)', title: '{who} sacó {score} en {route}. ¿Te toca?', alt: 'Reto {brand}: {route}' },
};

test('R9-4: og title / alt / era routes per language; no em dash; en dash years', () => {
  for (const l of LANGS) {
    const og = copy[l].og;
    assert.equal(og.title_tpl, OG[l].title, `${l} title_tpl`);
    assert.equal(og.image_alt_tpl, OG[l].alt, `${l} image_alt_tpl`);
    assert.equal(og.route_era_wars, OG[l].wars, `${l} wars`);
    assert.equal(og.route_era_risorgimento, OG[l].ris, `${l} risorgimento`);
    for (const v of [og.route_era_wars, og.route_era_risorgimento]) assert.ok(v.includes('–') && !v.includes('\u2014'), `${l}: ${v}`);
  }
  // it: "con" + article reads as written Italian (no "su il"); de alt keeps the dative route after "bei".
  assert.ok(!/ su (il|le|la|i|gli|lo|l’) /.test(OG.it.title.replace('{route}', copy.it.og.route_warmup)));
});

test('R9-4 + R9-3: 532 keys in all 6 languages, 0 em dash anywhere in copy; generated og_copy.ts in sync', () => {
  const en = flatKeys(copy.en).sort();
  assert.equal(en.length, 532); // pkg3: +3 result copy keys
  for (const l of LANGS) {
    assert.deepEqual(flatKeys(copy[l]).sort(), en, l);
    assert.ok(!read(l === 'en' ? 'packs/italy/ui-copy.json' : `packs/italy/ui-copy.${l}.json`).includes('\u2014'), `${l} em dash`);
  }
  const gen = path.join(ROOT, '..', 'worker', 'src', 'generated', 'og_copy.ts');
  if (!fs.existsSync(gen)) return;
  const src = fs.readFileSync(gen, 'utf8');
  for (const l of LANGS) for (const v of Object.values(OG[l])) assert.ok(src.includes(JSON.stringify(v).slice(1, -1)), `${l}: ${v}`);
  assert.ok(!src.includes('punti su {route}'));
});

// ---------- R9-1: recap video in a vm sandbox with the real quiz_poster.js kit and a recording 2D context ----------
function mockCtx(log) {
  const st = { font: '10px serif', tx: 0, ty: 0, stack: [] };
  const px = () => Number((/(\d+(?:\.\d+)?)px/.exec(st.font) || [0, 10])[1]);
  const ctx = {
    canvas: null, globalAlpha: 1, fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineCap: 'butt', textAlign: 'start', textBaseline: 'alphabetic',
    get font() { return st.font; }, set font(v) { st.font = v; },
    measureText(s) { return { width: Array.from(String(s)).reduce((w, ch) => w + (/[　-鿿＀-￯]/.test(ch) ? 1 : 0.55), 0) * px() }; },
    fillText(s, x, y) { log.push({ op: 'text', s: String(s), x: x + st.tx, y: y + st.ty, px: px(), font: st.font }); },
    save() { st.stack.push([st.tx, st.ty]); }, restore() { [st.tx, st.ty] = st.stack.pop() || [0, 0]; },
    translate(x, y) { st.tx += x; st.ty += y; },
    drawImage(img) { log.push({ op: 'img', img }); },
    getImageData() { if (log.taint) { const e = new Error('tainted'); e.name = 'SecurityError'; throw e; } return { data: [0, 0, 0, 0] }; },
  };
  for (const m of ['scale', 'beginPath', 'arc', 'fill', 'stroke', 'moveTo', 'lineTo', 'closePath', 'clip', 'fillRect', 'strokeRect', 'rect', 'quadraticCurveTo', 'createRadialGradient', 'createLinearGradient', 'setLineDash', 'ellipse', 'rotate']) {
    ctx[m] = (...a) => { if (m === 'fillRect') log.push({ op: 'rect', x: a[0] + st.tx, y: a[1] + st.ty, w: a[2] }); return { addColorStop() {} }; };
  }
  return ctx;
}

function recapSandbox(lang, opts) {
  const o = opts || {};
  const log = [];
  log.taint = Boolean(o.taint);
  const mkCanvas = () => { const c = { width: 0, height: 0, getContext: () => mockCtx(log) }; return c; };
  const sb = {
    PP_COPY: { t: tFor(lang) },
    PP_I18N: { lang, isLocale: (l) => LANGS.includes(l) },
    PP_SHARE: { reconcile: (e) => e },
    PP_Projector: { fitBounds: () => ({ toScreen: (lng, lat) => [(lng - 6) * 40, (47 - lat) * 50] }) },
    PP_PACK: { polities: async () => ({ fc: { features: [] } }) },
    document: { createElement: mkCanvas, hidden: false, addEventListener() {}, removeEventListener() {} },
  };
  if (o.chronicle !== false) sb.PP_CHRONICLE = C;
  sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(read('js/quiz_poster.js'), sb);
  vm.runInContext(read('js/recap_video.js'), sb);
  return { sb, R: sb.PP_RECAP, log, mkCanvas };
}

const YEARS = [1478, 1527, 1571, 1797, 1848];
function mkCtrl(over) {
  const o = over || {};
  const reveals = YEARS.map((year, i) => ({ pts: 900 - i * 100, km: i + 0.5, answer: { lat: 45.43, lng: 12.33 }, card: { year, polity: `Polity ${i}`, what: 'w' } }));
  if (o.holes) for (const i of o.holes) reveals[i] = null;
  const q = {
    kind: o.kind || 'quest', slug: 'city-venice', date: o.date || '2026-11-20', code: o.code,
    items: YEARS.map((year, i) => ({ item_id: `x${i}`, year })),
    reveals,
    guesses: YEARS.map(() => ({ lat: 45.44, lng: 12.34 })),
    result: { run_id: 'r1', challenge_code: 'ABCDEFGH', total: 3000, max: 5000, rank_index: 2, emoji: '🟩🟨🟧🟥🟩', kms: [0.5, 1.5, 2.5, 3.5, 4.5], atlas_year: 1478, challenge_compare: o.cmp || null },
  };
  return {
    challenge: q,
    brand: { name: 'Brand', domain: 'example.app' },
    pack: { name_key: 'meta.locale', emoji: pack.emoji, bounds: pack.bounds },
    today: () => o.today || '2026-11-30',
    playDate: () => o.today || '2026-11-30',
    _kindLabel: () => o.label || 'City Blitz: Venice',
  };
}

test('R9-1 localizedFooterDomain: en bare domain, zh/de/fr/it/es prefixed, unknown lang bare', () => {
  const { R } = recapSandbox('en');
  const I = (lang) => ({ lang, isLocale: (l) => LANGS.includes(l) });
  assert.equal(R.localizedFooterDomain('example.app', I('en')), 'example.app');
  for (const l of ['zh', 'de', 'fr', 'it', 'es']) assert.equal(R.localizedFooterDomain('example.app', I(l)), `example.app/${l}`);
  assert.equal(R.localizedFooterDomain('example.app', I('xx')), 'example.app');
  assert.equal(R.localizedFooterDomain('example.app', null), 'example.app');
});

test('R9-1 stopLabel: same-day Daily is name-free; past Daily / City Blitz use PP_CHRONICLE.stopName', () => {
  const { R } = recapSandbox('en');
  const stop = { reveal: { card: { year: 1478, polity: 'Republic of Venice' } } };
  assert.equal(R.stopLabel(stop, { kind: 'daily', date: '2026-11-30' }, '2026-11-30'), '');
  assert.equal(R.stopLabel(stop, { kind: 'daily', date: '2026-11-30' }, ['2026-12-01', '2026-11-30']), '');
  assert.equal(R.stopLabel(stop, { kind: 'daily', date: '2026-11-20' }, '2026-11-30'), 'Republic of Venice');
  assert.equal(R.stopLabel(stop, { kind: 'quest', slug: 'city-venice', date: '2026-11-30' }, '2026-11-30'), 'Republic of Venice');
  assert.equal(R.stopLabel(stop, { kind: 'countdown', date: '2026-11-30' }, '2026-11-30'), 'Republic of Venice');
  // No chronicle module loaded -> '' (year only), never an invented name.
  const bare = recapSandbox('en', { chronicle: false });
  assert.equal(bare.R.stopLabel(stop, { kind: 'quest' }, '2026-11-30'), '');
});

test('R9-1 makeScene: a skipped round keeps year, cell, km and guess on the original round index', () => {
  const { R } = recapSandbox('en');
  const sc = R.makeScene(mkCtrl({ holes: [1] }));
  const plain = (v) => JSON.parse(JSON.stringify(v));
  assert.deepEqual(plain(sc.stops.map((s) => s.idx)), [0, 2, 3, 4]);
  assert.deepEqual(plain(sc.stops.map((s) => s.year)), [1478, 1571, 1797, 1848]);
  assert.deepEqual(plain(sc.stops.map((s) => s.cell)), ['🟩', '🟧', '🟥', '🟩']);
  assert.deepEqual(plain(sc.stops.map((s) => s.km)), [0.5, 2.5, 3.5, 4.5]);
  assert.deepEqual(plain(sc.stops.map((s) => s.name)), ['Polity 0', 'Polity 2', 'Polity 3', 'Polity 4']);
  assert.deepEqual(plain(sc.stops.map((s) => s.pts)), [900, 700, 600, 500]);
  // Same-day Daily: names blank, years kept.
  const d = R.makeScene(mkCtrl({ kind: 'daily', date: '2026-11-30', today: '2026-11-30' }));
  assert.ok(d.stops.every((s) => s.name === '' && s.year));
});

test('R9-1 isOriginCleanImg: readable -> true, SecurityError -> false; loadExtras drops a tainted figurine', async () => {
  const ok = recapSandbox('en');
  assert.equal(ok.R.isOriginCleanImg({ width: 1 }), true);
  assert.equal(ok.R.isOriginCleanImg(null), false);
  const bad = recapSandbox('en', { taint: true });
  assert.equal(bad.R.isOriginCleanImg({ width: 1 }), false);
  const sc = bad.R.makeScene(mkCtrl());
  bad.sb.PP_QuizPoster.kit.loadPrideExtras = async () => ({ ident: { alias: 'A', camp: 'Team Venice', img: { width: 64 } }, ribbon: null });
  const ex = await bad.R.loadExtras(sc, {});
  assert.equal(ex.ident.img, null, 'falls back to the plain gold medal');
  assert.equal(ex.ident.alias, 'A');
});

test('R9-1 drawFrame stop (zh): year at 940, stop name at 975, chip + km + points on one row, medal shifted -15', async () => {
  const { R, sb, log } = recapSandbox('zh');
  const sc = R.makeScene(mkCtrl());
  await R.loadMaps(sc);
  const calls = [];
  const K = sb.PP_QuizPoster.kit;
  for (const f of ['drawFigurineMedal', 'drawCampSeal', 'drawIdentityLine', 'drawDuelRibbon']) { const orig = K[f]; K[f] = (...a) => { calls.push(f); return orig(...a); }; }
  sc.extras = { ident: { alias: '威尼斯总督', camp: '威尼斯阵营', campColor: '#2f5d8a', img: null }, ribbon: null };
  log.length = 0;
  const ctx = mockCtx(log);
  // 2800 ms = stop 0 at p 0.65 (chip just starting), all beats past the flip.
  const ph = R.drawFrame(ctx, sc, 3400);
  assert.equal(ph.phase, 'stop');
  const texts = log.filter((e) => e.op === 'text');
  const year = texts.find((e) => e.s === '1478');
  assert.equal(year.y, 940);
  assert.equal(year.px, 64);
  const name = texts.find((e) => e.s === 'Polity 0');
  assert.equal(name.y, 975);
  assert.ok(name.px <= 30 && name.px >= 20);
  const km = texts.find((e) => e.s === '0.5 公里');
  assert.ok(km, 'km uses chronicle.km_tpl');
  const pts = texts.find((e) => e.y === 1068);
  assert.ok(pts && km.x < pts.x, 'km left of points');
  const chip = log.find((e) => e.op === 'rect' && e.y === 1030);
  assert.ok(chip && chip.x + chip.w <= km.x, 'chip left of km');
  assert.ok(calls.includes('drawFigurineMedal') && calls.includes('drawCampSeal'));
  assert.ok(!calls.includes('drawIdentityLine'), 'identity line only in the outro');
});

test('R9-1 drawFrame outro (zh duel): /zh footer, identity line at y 700, ribbon 20 px lower, seal untouched', () => {
  const { R, sb, log } = recapSandbox('zh');
  const sc = R.makeScene(mkCtrl({ code: 'ABCDEFGH' }));
  const K = sb.PP_QuizPoster.kit;
  const boxes = [];
  const orig = K.drawDuelRibbon;
  K.drawDuelRibbon = (x, r, box) => { boxes.push(box); return orig(x, r, box); };
  sc.extras = { ident: { alias: '威尼斯总督', camp: '威尼斯阵营', img: null }, ribbon: { outcome: 'win', text: 'W' } };
  log.length = 0;
  const ph = R.drawFrame(mockCtx(log), sc, 14600);
  assert.equal(ph.phase, 'outro');
  const texts = log.filter((e) => e.op === 'text');
  assert.ok(texts.some((e) => e.y === 1170 && e.s.includes('example.app/zh/c/ABCDEFGH')), 'localized footer');
  const ident = texts.find((e) => e.s === '威尼斯总督 · 威尼斯阵营');
  assert.equal(ident.y, 700);
  assert.equal(ident.x, 360);
  assert.deepEqual(JSON.parse(JSON.stringify(boxes[0])), { x: 40, y: 270, w: 640, h: 640 });
  // en: bare domain.
  const en = recapSandbox('en');
  const sc2 = en.R.makeScene(mkCtrl());
  en.R.drawFrame(mockCtx(en.log), sc2, 14600);
  assert.ok(en.log.some((e) => e.op === 'text' && e.s.includes('example.app/c/ABCDEFGH') && !e.s.includes('/en/')));
});

test('R9-1 subtitle: 24px when it fits 640, shrinks 1px steps for long routes, floor 14px', () => {
  const { R, log } = recapSandbox('en');
  const draw = (label) => {
    const sc = R.makeScene(mkCtrl({ label }));
    log.length = 0;
    R.drawFrame(mockCtx(log), sc, 5000);
    return log.find((e) => e.op === 'text' && e.y === 205);
  };
  assert.equal(draw('City Blitz: Venice').px, 24);
  const long = draw('Die Italienischen Kriege und noch viel mehr (1494–1559) · ein sehr langer Name');
  assert.ok(long.px < 24 && long.px >= 14);
  assert.ok(Array.from(long.s).length * 0.55 * long.px <= 640 || long.px === 14);
  assert.equal(draw('x'.repeat(200)).px, 14);
  // fitFont is the shared rule.
  const ctx = mockCtx([]);
  assert.equal(R.fitFont(ctx, 'abc', 30, 20, 640, 'serif'), 30);
  assert.equal(R.fitFont(ctx, 'a'.repeat(100), 30, 20, 640, 'serif'), 20);
});

test('R9-1: kit exports the Pride draw functions; poster lastRenderInfo shape untouched', () => {
  const { sb } = recapSandbox('en');
  const K = sb.PP_QuizPoster.kit;
  for (const f of ['drawIdentityLine', 'drawFigurineMedal', 'drawCampSeal', 'drawDuelRibbon', 'loadPrideExtras']) assert.equal(typeof K[f], 'function', f);
  const src = read('js/quiz_poster.js');
  assert.match(src, /lastRenderInfo = \{ width: canvas\.width, height: canvas\.height, layers: layers\.slice\(\), variant: timeline \? 'timeline' : 'readiness', identity:/);
  assert.match(src, /const POSTER_W = 750;\n  const POSTER_H = 1000;/);
});

// ---------- R9-3 #chr-best ----------
const bands = pack.emoji;
const st = (idx, km, year) => ({ idx, km, year: year || 1400 + idx, reveal: { card: { year: year || 1400 + idx, polity: `P${idx}` } } });

test('R9-3 bestPin: 2+ stops with km, smallest km, ties -> smallest idx, tier 0/1 only, null km skipped', () => {
  assert.equal(C.bestPin([st(0, 3)], bands), null, 'one stop');
  assert.equal(C.bestPin([st(0, 3), st(1, null)], bands), null, 'one stop with km');
  assert.equal(C.bestPin([st(0, 12), st(1, 3), st(2, 40)], bands).idx, 1);
  assert.equal(C.bestPin([st(3, 5), st(1, 5), st(2, 9)], bands).idx, 1, 'tie -> smaller idx');
  assert.equal(C.bestPin([st(0, 49.9), st(1, 80)], bands).idx, 0, 'tier 1');
  assert.equal(C.bestPin([st(0, 50), st(1, 80)], bands), null, 'tier 2');
  assert.equal(C.bestPin([st(0, 300), st(1, 900)], bands), null, 'never a 300 km miss');
  assert.equal(C.bestPin([st(0, null), st(1, 2), st(2, undefined), st(3, 7)], bands).idx, 1);
  assert.equal(C.bestPin([st(0, -1), st(1, 2)], bands), null, 'negative km ignored');
  assert.equal(C.bestPin([st(0, 1), st(1, 2)], []), null, 'no bands');
});

class El {
  constructor(tag) { this.tagName = String(tag).toUpperCase(); this.attrs = {}; this.children = []; this.parentNode = null; this.dataset = {}; this.style = {}; this._text = ''; }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k.startsWith('data-')) this.dataset[k.slice(5)] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  get id() { return this.attrs.id || ''; }
  get className() { return this.attrs.class || ''; }
  _adopt(n) { if (typeof n === 'string') { const t = new El('#text'); t._text = n; n = t; } if (n.parentNode) n.remove(); n.parentNode = this; return n; }
  append(...ns) { for (const n of ns) if (n !== null && n !== undefined) this.children.push(this._adopt(n)); }
  appendChild(n) { this.append(n); return n; }
  prepend(...ns) { this.children.unshift(...ns.filter(Boolean).map((n) => this._adopt(n))); }
  insertBefore(n, ref) { const i = ref ? this.children.indexOf(ref) : -1; const x = this._adopt(n); if (i < 0) this.children.push(x); else this.children.splice(i, 0, x); return n; }
  before(n) { this.parentNode.insertBefore(n, this); }
  after(n) { const p = this.parentNode; p.insertBefore(n, p.children[p.children.indexOf(this) + 1] || null); }
  remove() { const p = this.parentNode; if (p) p.children.splice(p.children.indexOf(this), 1); this.parentNode = null; }
  replaceWith(n) { const p = this.parentNode; p.insertBefore(n, this); this.remove(); }
  get nextSibling() { const p = this.parentNode; return p ? p.children[p.children.indexOf(this) + 1] || null : null; }
  get isConnected() { return true; }
  set textContent(v) { this.children = []; this._text = String(v); }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  addEventListener() {}
  _all() { return this.children.flatMap((c) => [c, ...c._all()]); }
  _match(sel) { if (sel.startsWith('#')) return this.attrs.id === sel.slice(1); if (sel.startsWith('.')) return this.className.split(/\s+/).includes(sel.slice(1)); return this.tagName === sel.toUpperCase(); }
  querySelectorAll(sel) { const m = /^:scope > (.+)$/.exec(sel); return m ? this.children.filter((c) => c._match(m[1])) : this._all().filter((c) => c._match(sel)); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}
const h = (tag, attrs, ...kids) => { const el = new El(tag); for (const [k, v] of Object.entries(attrs || {})) if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v); el.append(...kids.flat()); return el; };

function chronicleRun(code, kms, cmp) {
  const sb = { PP_COPY: { t: tFor('en') }, localStorage: { getItem: () => null, setItem() {} }, document: { getElementById: () => ({}), createElement: () => new El('link'), head: new El('head') } };
  sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(read('js/chronicle.js'), sb);
  const root = new El('div');
  const result = h('section', { id: 'result' }, h('div', { class: 'result-actions' }));
  root.append(result);
  const years = [1870, 1568, 1638, 1321, 1471];
  const q = { kind: 'quest', slug: 'city-rome', code, items: years.map((year) => ({ year })), reveals: years.map((year, i) => ({ item_id: `x${i}`, km: 1, answer: { lat: 41.9, lng: 12.5 }, card: { year, what: 'w', polity: `Polity ${i}` } })) };
  const app = { h, pack: { id: 'italy', emoji: pack.emoji, score: pack.score }, _id: (id) => root._all().find((e) => e.attrs.id === id) || null };
  const details = sb.PP_CHRONICLE.render(app, q, { total: 4000, kms, challenge_compare: cmp || null });
  return { result, details };
}

test('R9-3 render: solo run -> #chr-best right before #result-chronicle with stop + km text; duel run -> none', () => {
  const solo = chronicleRun(undefined, [12, 0.4, 30, 0.4, 200]);
  const best = solo.result.querySelector('#chr-best');
  assert.ok(best);
  assert.equal(best.nextSibling, solo.details);
  assert.equal(best.getAttribute('data-idx'), '1');
  assert.equal(best.getAttribute('data-km'), '0.4');
  assert.equal(best.getAttribute('role'), 'note');
  assert.equal(best.textContent, 'Closest pin: 1568 · Polity 1 (0.4 km)');
  const duel = chronicleRun('ABCDEFGH', [12, 0.4, 30, 0.4, 200], { outcome: 'win', from_total: 1, you_total: 2, from_kms: [300, 300, 300, 300, 300] });
  assert.equal(duel.result.querySelector('#chr-best'), null, 'q.code gate');
  assert.ok(duel.result.querySelector('#chr-turn'));
  // Solo but every pin far off -> no highlight.
  assert.equal(chronicleRun(undefined, [120, 300, 400, 500, 600]).result.querySelector('#chr-best'), null);
});

test('R9-3 copy: chronicle.best_pin_tpl in 6 languages with {stop} + {km}, no banned superlatives', () => {
  const want = { en: 'Closest pin: {stop} ({km})', zh: '最准一钉：{stop}（{km}）', de: 'Genauester Pin: {stop} ({km})', fr: 'Pin le plus précis : {stop} ({km})', it: 'Pin più preciso: {stop} ({km})', es: 'Pin más preciso: {stop} ({km})' };
  for (const l of LANGS) assert.equal(copy[l].chronicle.best_pin_tpl, want[l], l);
  assert.ok(!/\b(only|first|best|most)\b/i.test(want.en));
});

test('R9-3 css: .chr-best shares the .chr-turn rule with a gold border; chronicle.css <= 8192 B, not in index.html', () => {
  const css = read('css/chronicle.css');
  assert.match(css, /\.chr-turn, \.chr-best \{/);
  assert.match(css, /\.chr-best \{ border-left-color: #c6952b; \}/);
  assert.ok(Buffer.byteLength(css) <= 8192);
  assert.ok(!read('index.html').includes('chronicle.css'));
});

// ---------- R9-2 ----------
test('R9-2 labelWidth: CJK 1 em, Latin 0.65 em at 13px, + 8 px padding', () => {
  assert.equal(TL.labelWidth('Venezia'), Math.round((7 * 0.65 * 13 + 8) * 10) / 10);
  assert.equal(TL.labelWidth('威尼斯共和国'), 6 * 13 + 8);
  assert.ok(TL.labelWidth('威尼斯共和国') > 'xxxxxx'.length * 13 * 0.65 + 8, 'wider than the old estimate');
  assert.equal(TL.labelWidth('A威'), Math.round(((0.65 + 1) * 13 + 8) * 10) / 10);
  assert.equal(TL.labelWidth(''), 8);
  assert.match(read('js/timelapse.js'), /w: labelWidth\(l\.n\)/);
});

// ---------- budgets ----------
test('CP20 budgets: first screen <= 409600 B; lazy CSS <= 8192 B; lazy JS <= 122880 B; lazy files not in index.html', () => {
  const idx = read('index.html');
  const assets = [...idx.matchAll(/(?:src|href)="(\/[^"?#]+\.(?:js|css))"/g)].map((m) => m[1]);
  const total = Buffer.byteLength(idx) + assets.reduce((s, a) => s + fs.statSync(path.join(ROOT, a.slice(1))).size, 0);
  assert.ok(total <= 409600, `first screen ${total}`);
  for (const f of ['css/chronicle.css', 'css/duel.css', 'css/pride.css']) assert.ok(fs.statSync(path.join(ROOT, f)).size <= 8192, f);
  for (const f of ['js/recap_video.js', 'js/chronicle.js', 'js/timelapse.js', 'js/duel.js', 'js/pride.js']) {
    assert.ok(fs.statSync(path.join(ROOT, f)).size <= 122880, f);
    assert.ok(!idx.includes(f), `${f} lazy`);
  }
});

// Pkg 1: share links, poster/recap footers and app.baseUrl() follow the host the player is on when it is a deployed
// host other than brand.domain (e.g. a workers.dev preview); node (no location), brand.domain and local hosts keep
// the configured origin. Outbound challenge links carry utm_source=share.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { load, json, ROOT } from './_load.mjs';

const S = load('js/share.js');
const D = load('js/duel.js');
const R = load('js/recap_video.js');
const brand = json('packs/_shared/brand.json');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const PREVIEW = 'game-preview.example.workers.dev';

function withLocation(href, fn) {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'location');
  const saved = globalThis.location;
  globalThis.location = new URL(href);
  try { return fn(); } finally {
    if (had) globalThis.location = saved; else delete globalThis.location;
  }
}

test('no location (node): configured origin, unchanged behaviour', () => {
  assert.equal(typeof globalThis.location, 'undefined');
  assert.equal(S.runtimeOrigin(brand), null);
  assert.equal(S.publicOrigin(brand, false), `https://${brand.domain}`);
  assert.equal(S.publicHost(brand), brand.domain);
  assert.equal(S.publicUrl(brand, '/daily', false, 'en'), `https://${brand.domain}/daily`);
  assert.equal(R.footerHost(brand), brand.domain);
});

test('preview host: links, publicHost and recap footer use the current host', () => {
  withLocation(`https://${PREVIEW}/c/AB12CD34`, () => {
    assert.equal(S.runtimeOrigin(brand), `https://${PREVIEW}`);
    assert.equal(S.publicOrigin(brand, false), `https://${PREVIEW}`);
    assert.equal(S.publicHost(brand), PREVIEW);
    assert.equal(S.publicUrl(brand, '/daily', false, 'en'), `https://${PREVIEW}/daily`);
    assert.equal(S.publicUrl(brand, '/q/city-rome', false, 'zh'), `https://${PREVIEW}/zh/q/city-rome`);
    assert.equal(S.challengeUrl(brand, 'AB12CD34', false), `https://${PREVIEW}/c/AB12CD34?utm_source=share`);
    assert.equal(S.challengeUrl(brand, 'AB12CD34', false, 'de'), `https://${PREVIEW}/de/c/AB12CD34?utm_source=share`);
    assert.equal(R.footerHost(brand), PREVIEW);
    assert.ok(!R.footerHost(brand).includes('?'));
  });
});

test('on brand.domain itself: original behaviour', () => {
  withLocation(`https://${brand.domain}/daily`, () => {
    assert.equal(S.runtimeOrigin(brand), null);
    assert.equal(S.publicHost(brand), brand.domain);
    assert.equal(S.challengeUrl(brand, 'AB12CD34', false), `https://${brand.domain}/c/AB12CD34?utm_source=share`);
    assert.equal(R.footerHost(brand), brand.domain);
  });
});

test('local hosts: dev uses base_url_dev, non-dev never leaks the local origin', () => {
  withLocation('http://localhost:8788/', () => {
    assert.equal(S.runtimeOrigin(brand), null);
    assert.equal(S.publicUrl(brand, '/c/AB12CD34', true, 'en'), `${brand.base_url_dev}/c/AB12CD34`);
    assert.equal(S.publicOrigin(brand, false), `https://${brand.domain}`);
  });
  withLocation('http://127.0.0.1:8788/', () => assert.equal(S.runtimeOrigin(brand), null));
});

test('non-http(s) protocol is ignored', () => {
  withLocation('file:///tmp/index.html', () => assert.equal(S.runtimeOrigin(brand), null));
});

test('withShareRef appends utm_source=share once', () => {
  assert.equal(S.withShareRef('https://h.test/c/X'), 'https://h.test/c/X?utm_source=share');
  assert.equal(S.withShareRef('https://h.test/italy?y=1500&e=a'), 'https://h.test/italy?y=1500&e=a&utm_source=share');
  const once = S.withShareRef('https://h.test/c/X');
  assert.equal(S.withShareRef(once), once);
  assert.equal(S.withShareRef('https://h.test/c/X?utm_source=other'), 'https://h.test/c/X?utm_source=other');
  assert.equal(S.withShareRef(''), '');
});

test('duel share link: live path (ref) carries utm_source=share, plain builder stays clean', () => {
  const t = (k, v) => (v && v.url ? v.url : k);
  const base = { t, code: 'WXYZ2345', base: `https://${PREVIEW}`, youTotal: 1, fromTotal: 0, outcome: 'win', max: 5000 };
  assert.equal(D.buildDuelShare(base).split('\n').pop(), `https://${PREVIEW}/c/WXYZ2345`);
  assert.equal(D.buildDuelShare({ ...base, ref: true }).split('\n').pop(), `https://${PREVIEW}/c/WXYZ2345?utm_source=share`);
  // challengeUrl-derived base (query included) still strips cleanly back to the origin.
  withLocation(`https://${PREVIEW}/`, () => {
    const derived = S.challengeUrl(brand, 'ABCDEFGH', false).replace(/\/c\/[^/]*$/, '');
    assert.equal(derived, `https://${PREVIEW}`);
  });
});

test('wiring: app.baseUrl, poster footer and share call sites use the pkg 1 helpers', () => {
  const app = read('js/app.js');
  assert.match(app, /S\.runtimeOrigin\(this\.brand\)/);
  assert.match(app, /return here \|\| this\.brand\.base_url_prod;/);
  const poster = read('js/quiz_poster.js');
  assert.match(poster, /SH\.publicHost\(data\.brand\)/);
  assert.ok(!/footer_tpl[^\n]*utm_source/.test(poster));
  const recap = read('js/recap_video.js');
  assert.match(recap, /localizedFooterDomain\(footerHost\(data\.brand\)/);
  assert.match(read('js/duel.js'), /base, ref: true,/);
  assert.match(read('js/pride.js'), /S\.withShareRef\(ask\)/);
});

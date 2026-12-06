// Pkg 4: ?portal=crazygames portal mode (js/portal.js). Detection persists per tab session; the app drops login,
// pricing, support mail, outbound links and share buttons, and lands `/` in the Daily 5; API calls carry X-PP-Portal.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { load, ROOT } from './_load.mjs';

const P = load('js/portal.js');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function memStore() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
}

test('detect: ?portal=crazygames turns portal mode on and remembers it for the tab session', () => {
  const s = memStore();
  assert.equal(P.detect('?portal=crazygames', s), 'crazygames');
  assert.equal(s.getItem('pp.portal'), 'crazygames');
  assert.equal(P.detect('', s), 'crazygames', 'later SPA routes without the query stay in portal mode');
  assert.equal(P.detect('?portal=0', s), '');
  assert.equal(s.getItem('pp.portal'), null);
  assert.equal(P.detect('', s), '');
});

test('detect: unknown portals and broken storage are ignored safely', () => {
  const s = memStore();
  assert.equal(P.detect('?portal=evil', s), '');
  assert.equal(s.getItem('pp.portal'), null);
  const throwing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } };
  assert.equal(P.detect('?portal=crazygames', throwing), 'crazygames');
  assert.equal(P.detect('', throwing), '');
  assert.equal(P.detect('', null), '');
});

test('outside a portal the module is inactive and adds no API header', () => {
  assert.equal(P.active, false);
  assert.deepEqual(P.headers(), {});
});

test('index.html loads portal.js before every other script', () => {
  const html = read('index.html');
  const first = html.indexOf('<script');
  assert.ok(first > 0);
  assert.ok(html.slice(first).startsWith('<script defer src="/js/portal.js"></script>'));
});

test('app.js portal guards: Daily 5 landing, no pricing/account/support, no outbound links, no paywall checkout', () => {
  const app = read('js/app.js');
  assert.match(app, /inPortal\(\) && \(path === '\/' \|\| path === '\/account' \|\| path === '\/pricing'\)\) return await this\.viewDaily\(\)/);
  assert.match(app, /const moreItems = inPortal\(\) \? \[\['\/italy\/daily', 'nav\.countdown'\]\]/);
  assert.match(app, /if \(inPortal\(\)\) return h\('span'/);
  assert.match(app, /if \(I18N\(\) && !inPortal\(\)\) I18N\(\)\.maybeBanner/);
  assert.match(app, /renderPaywall\(container, opts\) \{\n      if \(inPortal\(\)\) \{/);
  assert.equal((app.match(/inPortal\(\) \? null : h\('a', \{ href: `mailto:/g) || []).length, 2);
  assert.doesNotMatch(read('js/portal.js'), /top\.location|window\.top/);
});

test('api.js sends the portal header; parchment.css hides share buttons and selection in portal mode', () => {
  assert.match(read('js/core/api.js'), /root\.PP_PORTAL \? root\.PP_PORTAL\.headers\(\) : \{\}/);
  const css = read('css/parchment.css');
  assert.match(css, /html\[data-portal\] #btn-share/);
  assert.match(css, /html\[data-portal\] #film-modal-fs \{ display: none !important; \}/, 'CrazyGames forbids custom fullscreen buttons');
  assert.match(css, /html\[data-portal\] body \{ -webkit-user-select: none; -moz-user-select: none; -ms-user-select: none; user-select: none;/);
});

// P1 SSR-lite: the Worker injects <section class="ssr-about" data-ssr="1" data-route="<path>"> as the only child of
// <main id="view">. The first route() detaches it before the view renders and re-appends it under the rendered view
// (h1 demoted to h2 when the view has its own h1); a block for another path is dropped; later routes never re-add it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './_load.mjs';
import { makeDoc, El, Text } from './_minidom.mjs';

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const APP = read('js/app.js');
const between = (src, from, to) => src.slice(src.indexOf(from), src.indexOf(to, src.indexOf(from)));
const ROUTE = between(APP, '    async route() {', '    _takeSsr(view) {');
const SSR_METHODS = between(APP, '    _takeSsr(view) {', '    _setMode(mode, sheetState) {');

// minidom has no hasAttribute / attributes / Text#remove; the browser does.
if (!Text.prototype.remove) {
  Text.prototype.remove = function remove() {
    const p = this.parentNode;
    if (p) { p.childNodes.splice(p.childNodes.indexOf(this), 1); this.parentNode = null; }
  };
}
if (!El.prototype.hasAttribute) El.prototype.hasAttribute = function hasAttribute(k) { return k in this.attrs; };
if (!Object.getOwnPropertyDescriptor(El.prototype, 'attributes')) {
  Object.defineProperty(El.prototype, 'attributes', {
    get() { return Object.entries(this.attrs).map(([name, value]) => ({ name, value })); },
  });
}

function harness(pathname) {
  const doc = makeDoc();
  const Cls = new Function('location', 'document', `return class { ${SSR_METHODS} };`)({ pathname }, doc);
  const view = doc.createElement('main');
  view.id = 'view';
  view.setAttribute('id', 'view');
  doc.body.append(view);
  const block = doc.createElement('section');
  block.setAttribute('class', 'ssr-about');
  block.setAttribute('data-ssr', '1');
  block.setAttribute('data-route', '/q/city-venice');
  const h1 = doc.createElement('h1');
  h1.setAttribute('id', 'ssr-h');
  h1.append('VENICE');
  const p = doc.createElement('p');
  p.append('LEDE');
  block.append(h1, p);
  view.append(block);
  return { app: new Cls(), doc, view, block };
}

test('route() takes the SSR block once, before clearing the view, and places it after the render settles', () => {
  assert.ok(ROUTE.includes('const ssr = this._ssrTaken ? null : this._takeSsr(view);'));
  assert.ok(ROUTE.indexOf('this._takeSsr(view)') < ROUTE.indexOf("view.textContent = ''"), 'taken before the view is cleared');
  assert.match(ROUTE, /\} finally \{\s+if \(ssr && seq === this\._routeSeq\) this\._placeSsr\(view, ssr\);\s+\}/);
  assert.ok(SSR_METHODS.includes('this._ssrTaken = true;'), 'one-shot flag set on the first call');
  assert.equal(APP.split('_takeSsr(').length - 1, 2, 'one definition + one call site');
  assert.equal(APP.split('_placeSsr(').length - 1, 2, 'one definition + one call site');
});

test('matching data-route: detached, then re-appended last with its h1 demoted to h2 when the view has an h1', () => {
  const { app, doc, view, block } = harness('/q/city-venice/');
  const taken = app._takeSsr(view);
  assert.equal(taken, block);
  assert.equal(view.children.length, 0, 'detached before render');
  assert.equal(app._ssrTaken, true);
  const viewH1 = doc.createElement('h1');
  viewH1.append('QUEST');
  view.append(doc.createElement('div'), viewH1);
  app._placeSsr(view, taken);
  assert.equal(view.children[view.children.length - 1], block, 'appended at the end of the view');
  assert.equal(view.querySelectorAll('h1').length, 1, 'exactly one h1 after the render');
  const h2 = block.querySelector('h2');
  assert.ok(h2);
  assert.equal(h2.textContent, 'VENICE');
  assert.equal(h2.getAttribute('id'), 'ssr-h', 'attributes carried over');
  assert.equal(block.textContent, 'VENICELEDE');
});

test('the SSR h1 stays when the rendered view has none', () => {
  const { app, view, block } = harness('/q/city-venice');
  app._placeSsr(view, app._takeSsr(view));
  assert.equal(view.querySelectorAll('h1').length, 1);
  assert.equal(block.querySelector('h1').textContent, 'VENICE');
});

test('a block for another path is dropped, not re-added', () => {
  const { app, view } = harness('/zh/q/city-venice');
  assert.equal(app._takeSsr(view), null);
  assert.equal(view.children.length, 0);
  assert.equal(app._ssrTaken, true);
});

test('no hard-coded English sentences in the SSR code; parchment.css styles .ssr-about', () => {
  for (const [, s] of SSR_METHODS.matchAll(/'([^']*)'/g)) {
    assert.ok(!/[A-Za-z]+ [A-Za-z]+ [A-Za-z]+/.test(s), `string literal looks like copy: ${s}`);
  }
  const css = read('css/parchment.css');
  assert.match(css, /^\.ssr-about \{[^}]*border-top:/m);
  assert.match(css, /^\.ssr-about ul \{/m);
});

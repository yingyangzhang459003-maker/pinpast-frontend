// Shared mini DOM for pride.js unit tests (no jsdom in devDependencies). Extracted from v4_cp16b in CP17.
// ---------- a small DOM, enough for pride.js (no jsdom in devDependencies) ----------
export class Text {
  constructor(s) { this.data = String(s); this.parentNode = null; this.nodeType = 3; }
  get textContent() { return this.data; }
}
export class El {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase(); this.doc = doc; this.childNodes = []; this.parentNode = null;
    this.attrs = {}; this.listeners = {}; this.nodeType = 1; this.value = '';
    const self = this;
    this.classList = {
      add: (...c) => { const s = self._cls(); c.forEach((x) => s.add(x)); self.attrs.class = [...s].join(' '); },
      remove: (...c) => { const s = self._cls(); c.forEach((x) => s.delete(x)); self.attrs.class = [...s].join(' '); },
      toggle: (c, on) => { const want = on === undefined ? !self._cls().has(c) : Boolean(on); if (want) self.classList.add(c); else self.classList.remove(c); return want; },
      contains: (c) => self._cls().has(c),
    };
    this.dataset = new Proxy({}, {
      get: (_, k) => self.attrs[`data-${String(k).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`],
      set: (_, k, v) => { self.attrs[`data-${String(k).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`] = String(v); return true; },
    });
  }
  _cls() { return new Set(String(this.attrs.class || '').split(/\s+/).filter(Boolean)); }
  get id() { return this.attrs.id || ''; }
  set id(v) { this.attrs.id = String(v); }
  get className() { return this.attrs.class || ''; }
  get children() { return this.childNodes.filter((n) => n instanceof El); }
  get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n === this.doc.documentElement; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { this.childNodes.forEach((n) => { n.parentNode = null; }); this.childNodes = []; if (v) this.append(String(v)); }
  get hidden() { return 'hidden' in this.attrs; }
  set hidden(v) { if (v) this.attrs.hidden = ''; else delete this.attrs.hidden; }
  get nextElementSibling() { const s = this.parentNode ? this.parentNode.children : []; return s[s.indexOf(this) + 1] || null; }
  get previousElementSibling() { const s = this.parentNode ? this.parentNode.children : []; const i = s.indexOf(this); return i > 0 ? s[i - 1] : null; }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  _adopt(x) { const n = x instanceof El || x instanceof Text ? x : new Text(x); if (n.parentNode) n.remove(); n.parentNode = this; return n; }
  _insert(i, xs) { const ns = xs.filter((x) => x !== null && x !== undefined && x !== '').map((x) => this._adopt(x)); this.childNodes.splice(i, 0, ...ns); }
  append(...xs) { this._insert(this.childNodes.length, xs); }
  appendChild(x) { this.append(x); return x; }
  prepend(...xs) { this._insert(0, xs); }
  before(...xs) { const p = this.parentNode; if (p) p._insert(p.childNodes.indexOf(this), xs); }
  after(...xs) { const p = this.parentNode; if (p) p._insert(p.childNodes.indexOf(this) + 1, xs); }
  remove() { const p = this.parentNode; if (p) { p.childNodes.splice(p.childNodes.indexOf(this), 1); this.parentNode = null; } }
  replaceWith(x) { this.after(x); this.remove(); }
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  async click() { await Promise.all((this.listeners.click || []).map((fn) => fn({ target: this }))); }
  focus() {}
  _all() { const out = []; const walk = (n) => n.children.forEach((c) => { out.push(c); walk(c); }); walk(this); return out; }
  querySelectorAll(sel) { return this._all().filter((e) => matches(e, sel, this)); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}
function compound(e, s) {
  if (!e || !(e instanceof El)) return false;
  const nots = [];
  s = s.replace(/:not\(([^)]*)\)/g, (_, x) => { nots.push(x); return ''; });
  for (const m of s.matchAll(/\[([a-z-]+)(?:="([^"]*)")?\]/g)) { if (!(m[1] in e.attrs) || (m[2] !== undefined && e.attrs[m[1]] !== m[2])) return false; }
  s = s.replace(/\[[^\]]*\]/g, '');
  const tag = s.match(/^[a-z0-9]+/i);
  if (tag && e.tagName !== tag[0].toUpperCase()) return false;
  for (const m of s.matchAll(/#([\w-]+)/g)) if (e.id !== m[1]) return false;
  for (const m of s.matchAll(/\.([\w-]+)/g)) if (!e.classList.contains(m[1])) return false;
  return nots.every((x) => !compound(e, x));
}
export function matches(e, sel, scope) {
  const parts = sel.trim().replace(/\s*>\s*/g, ' > ').split(/\s+/);
  const test = (el, i) => {
    if (!compound(el, parts[i])) return false;
    if (i === 0) return true;
    if (parts[i - 1] === '>') return el.parentNode !== scope && test(el.parentNode, i - 2);
    for (let p = el.parentNode; p && p !== scope; p = p.parentNode) if (test(p, i - 1)) return true;
    return false;
  };
  return test(e, parts.length - 1);
}
export function makeDoc() {
  const doc = {};
  doc.documentElement = new El('html', doc);
  doc.head = new El('head', doc);
  doc.body = new El('body', doc);
  doc.documentElement.append(doc.head, doc.body);
  doc.createElement = (tag) => new El(tag, doc);
  doc.getElementById = (id) => doc.documentElement.querySelector(`#${id}`);
  doc.querySelector = (s) => doc.documentElement.querySelector(s);
  doc.querySelectorAll = (s) => doc.documentElement.querySelectorAll(s);
  return doc;
}

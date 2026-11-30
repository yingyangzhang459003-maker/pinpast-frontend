/**
 * Copy dictionary: every user-visible string comes from packs/<id>/ui-copy.json through t().
 * GPL-3.0 (see LICENSE). New file, not derived from upstream code.
 */
(function (root) {
  'use strict';

  function lookup(dict, key) {
    let node = dict;
    for (const part of key.split('.')) {
      if (node == null || typeof node !== 'object' || !(part in node)) return undefined;
      node = node[part];
    }
    return typeof node === 'string' ? node : undefined;
  }

  const isCopyDict = (x) => Boolean(x && typeof x === 'object' && x.meta && typeof x.meta.schema === 'string');

  // Intl.PluralRules per locale (en: one/other, zh: other, fr: 0 and 1 → one). Cached; tolerant of missing Intl.
  const rulesCache = {};
  function pluralCategory(lang, n) {
    try {
      if (!rulesCache[lang]) rulesCache[lang] = new Intl.PluralRules(lang);
      return rulesCache[lang].select(n);
    } catch (_) {
      return n === 1 ? 'one' : 'other';
    }
  }

  // Exact key, else (when vars.n is a number) `${key}_${category}`, else `${key}_other`.
  function resolveIn(dict, key, lang, n) {
    const hit = lookup(dict, key);
    if (hit !== undefined || typeof n !== 'number') return hit;
    const cat = pluralCategory(lang, n);
    const p = lookup(dict, `${key}_${cat}`);
    return p !== undefined ? p : lookup(dict, `${key}_other`);
  }

  const PP_COPY = {
    dict: {},
    fallback: null,
    lang: 'en',
    globals: {},
    missing: [],
    fallbacks: [],

    // load(dict, globals)                          — single English dictionary (V1 callers).
    // load(dict, globals, { fallback, lang })      — localized dict with the English dict as fallback.
    // load(dict, fallbackDict, lang)               — same, positional form (2nd arg is a copy dict with meta.schema).
    load(dictJson, globals, opts) {
      let g = globals;
      let o = opts;
      if (isCopyDict(globals)) {
        o = { fallback: globals, lang: typeof opts === 'string' ? opts : (opts && opts.lang) };
        g = (opts && typeof opts === 'object' && opts.globals) || {};
      } else if (typeof opts === 'string') {
        o = { lang: opts };
      }
      o = o || {};
      this.dict = dictJson || {};
      this.lang = o.lang || (this.dict.meta && this.dict.meta.locale) || 'en';
      this.fallback = o.fallback && o.fallback !== this.dict ? o.fallback : null;
      this.globals = Object.assign({}, g || {});
      this.missing = [];
      this.fallbacks = [];
      return this;
    },

    has(key) {
      return lookup(this.dict, key) !== undefined || (this.fallback !== null && lookup(this.fallback, key) !== undefined);
    },

    // Plural: when vars.n is a number, `${key}_${Intl.PluralRules(lang) category}` then `${key}_other`.
    // Missing in the current language → English fallback dict (recorded in `fallbacks`); missing in both → ⟦key⟧.
    t(key, vars) {
      const v = Object.assign({}, this.globals, vars || {});
      const n = typeof v.n === 'number' ? v.n : undefined;
      let tpl = resolveIn(this.dict, key, this.lang, n);
      if (tpl === undefined && this.fallback) {
        tpl = resolveIn(this.fallback, key, 'en', n);
        if (tpl !== undefined && !this.fallbacks.includes(key)) {
          this.fallbacks.push(key);
          if (typeof console !== 'undefined') console.warn('copy: fallback to en for', key);
        }
      }
      if (tpl === undefined) {
        this.missing.push(key);
        if (typeof console !== 'undefined') console.error('copy: missing key', key);
        return `⟦${key}⟧`;
      }
      return tpl.replace(/\{([a-z_]+)\}/g, (m, name) => (v[name] === undefined || v[name] === null ? m : String(v[name])));
    },

    // <el data-copy="key"> sets textContent; data-copy-attr="aria-label:key;title:key" sets attributes.
    applyDom(rootEl) {
      const scope = rootEl || (typeof document !== 'undefined' ? document : null);
      if (!scope) return;
      scope.querySelectorAll('[data-copy]').forEach((el) => {
        el.textContent = this.t(el.getAttribute('data-copy'));
      });
      scope.querySelectorAll('[data-copy-attr]').forEach((el) => {
        for (const pair of el.getAttribute('data-copy-attr').split(';')) {
          const i = pair.indexOf(':');
          if (i > 0) el.setAttribute(pair.slice(0, i).trim(), this.t(pair.slice(i + 1).trim()));
        }
      });
    },
  };

  PP_COPY.pluralCategory = pluralCategory;
  const rawT = PP_COPY.t;
  // Independent instance (own dict / fallbacks), e.g. for the language-suggestion banner.
  PP_COPY.fork = function fork() {
    const c = Object.assign(Object.create(PP_COPY), { dict: {}, fallback: null, lang: 'en', globals: Object.assign({}, PP_COPY.globals), missing: [], fallbacks: [] });
    c.t = rawT.bind(c);
    return c;
  };
  PP_COPY.t = PP_COPY.t.bind(PP_COPY);
  root.PP_COPY = PP_COPY;
  root.t = PP_COPY.t;
  if (typeof module !== 'undefined' && module.exports) module.exports = PP_COPY;
})(typeof window !== 'undefined' ? window : globalThis);

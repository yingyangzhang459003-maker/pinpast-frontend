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

  const PP_COPY = {
    dict: {},
    globals: {},
    missing: [],

    load(dictJson, globals) {
      this.dict = dictJson || {};
      this.globals = Object.assign({}, globals || {});
      this.missing = [];
      return this;
    },

    has(key) {
      return lookup(this.dict, key) !== undefined;
    },

    // Plural: when vars.n is a number and `${key}_one` / `${key}_other` exist, pick one.
    t(key, vars) {
      const v = Object.assign({}, this.globals, vars || {});
      let tpl = lookup(this.dict, key);
      if (tpl === undefined && typeof v.n === 'number') {
        tpl = lookup(this.dict, `${key}_${v.n === 1 ? 'one' : 'other'}`);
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

  PP_COPY.t = PP_COPY.t.bind(PP_COPY);
  root.PP_COPY = PP_COPY;
  root.t = PP_COPY.t;
  if (typeof module !== 'undefined' && module.exports) module.exports = PP_COPY;
})(typeof window !== 'undefined' ? window : globalThis);

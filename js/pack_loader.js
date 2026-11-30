/**
 * Country pack loader: brand.json + pack.json + ui-copy.json + polity epoch manifest, epoch lookup, LRU cache.
 * GPL-3.0 (see LICENSE). New file, not derived from upstream code.
 */
(function (root) {
  'use strict';

  const LRU_MAX = 8;

  // Binary search over manifest.epochs (sorted by from, contiguous). Returns null outside coverage.
  function epochFor(manifest, year) {
    const list = (manifest && manifest.epochs) || [];
    let lo = 0;
    let hi = list.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const e = list[mid];
      if (year < e.from) hi = mid - 1;
      else if (year > e.to) lo = mid + 1;
      else return e;
    }
    return null;
  }

  async function fetchJson(url) {
    let res;
    try {
      res = await fetch(url, { credentials: 'same-origin' });
    } catch (_) {
      throw new root.PP_API.ApiError(0, 'OFFLINE', 'err.network');
    }
    if (!res.ok) throw new root.PP_API.ApiError(res.status, 'NOT_FOUND', 'err.network');
    return res.json();
  }

  const PP_PACK = {
    brand: null,
    pack: null,
    copy: null,
    manifest: null,
    dataBase: '',
    _cache: new Map(),
    _regions: null,
    epochFor(year) {
      return epochFor(this.manifest, year);
    },

    // In mock mode the data files come from the committed test fixtures, never from data/.
    dataUrl(url) {
      if (root.PP_API && root.PP_API.mock && url.startsWith('/data/')) return `/tests/fixtures${url}`;
      return url;
    },

    polityNames: null,
    lang: 'en',

    // V3 i18n: ui-copy.<lang>.json next to ui-copy.json (English, always loaded as the fallback).
    copyUrl(lang) {
      const base = (this.pack && this.pack.copy) || '/packs/italy/ui-copy.json';
      return !lang || lang === 'en' ? base : base.replace(/\.json$/, `.${lang}.json`);
    },

    async load(packId, lang) {
      const id = /^[a-z]{2,16}$/.test(packId) ? packId : 'italy';
      const [brand, pack] = await Promise.all([
        fetchJson('/packs/_shared/brand.json'),
        fetchJson(`/packs/${id}/pack.json`),
      ]);
      if (pack.schema !== 'pack/1') throw new root.PP_API.ApiError(0, 'SERVER', 'err.network');
      const want = lang || (root.PP_I18N && root.PP_I18N.lang) || 'en';
      const l = /^[a-z]{2}$/.test(want) ? want : 'en';
      this.pack = pack;
      const [copyEn, copyLang, polityNames, manifest] = await Promise.all([
        fetchJson(pack.copy),
        l === 'en' ? Promise.resolve(null) : fetchJson(this.copyUrl(l)).catch(() => {
          console.warn('pack: ui-copy missing, English fallback for', l);
          return null;
        }),
        fetchJson(`/packs/${id}/polity-names.json`).catch(() => null),
        fetchJson(this.dataUrl(pack.polities.manifest)).catch((e) => {
          console.warn('pack: polity manifest unavailable', e && e.code);
          return { epochs: [] };
        }),
      ]);
      if (!copyEn.meta || copyEn.meta.content_version !== pack.content_version) {
        console.warn('pack: ui-copy content_version differs from pack.content_version');
      }
      const copy = copyLang || copyEn;
      const copyLangEff = copyLang ? l : 'en';
      if (root.PP_I18N) root.PP_I18N.polityNames = polityNames;
      Object.assign(this, { brand, pack, copy, copyEn, manifest, polityNames, lang: copyLangEff });
      return { brand, pack, copy, copyEn, lang: copyLangEff, polityNames, manifest };
    },

    async polities(year) {
      const e = this.epochFor(year);
      if (!e) return { epoch: null, fc: { type: 'FeatureCollection', features: [] } };
      const key = e.file;
      if (this._cache.has(key)) {
        const hit = this._cache.get(key);
        this._cache.delete(key);
        this._cache.set(key, hit);
        return { epoch: e, fc: await hit };
      }
      const base = this.pack.polities.manifest.replace(/[^/]+$/, '');
      const p = fetchJson(this.dataUrl(base + e.file)).then((topo) => root.PP_TOPO.decode(topo, this.manifest.object || 'polities'));
      this._cache.set(key, p);
      p.catch(() => this._cache.delete(key));
      while (this._cache.size > LRU_MAX) this._cache.delete(this._cache.keys().next().value);
      return { epoch: e, fc: await p };
    },

    async regions() {
      if (!this._regions) {
        this._regions = fetchJson(this.dataUrl(this.pack.modern.regions))
          .then((topo) => root.PP_TOPO.decode(topo, Object.keys(topo.objects)[0]))
          .catch((e) => {
            this._regions = null;
            throw e;
          });
      }
      return this._regions;
    },

    async prefetch(years) {
      await Promise.all((years || []).map((y) => this.polities(y).catch(() => null)));
    },
  };

  PP_PACK._epochFor = epochFor;
  root.PP_PACK = PP_PACK;
  if (typeof module !== 'undefined' && module.exports) module.exports = PP_PACK;
})(typeof window !== 'undefined' ? window : globalThis);

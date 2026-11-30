/**
 * Locale resolution, URL prefixes (/zh/…), language switcher helpers, suggestion banner, polity display names.
 * Precedence: URL path prefix → pp_lang cookie → 'en'. Never auto-redirects.
 * GPL-3.0 (see LICENSE). New file, not derived from upstream code.
 */
(function (root) {
  'use strict';

  const LOCALES = {
    en: { label: 'English', tier: 'official' },
    zh: { label: '简体中文', tier: 'official' },
    de: { label: 'Deutsch', tier: 'beta' },
    fr: { label: 'Français', tier: 'beta' },
    it: { label: 'Italiano', tier: 'beta' },
    es: { label: 'Español', tier: 'beta' },
  };
  // Reserved for later rounds: no copy ships for these yet, so they never resolve.
  const RESERVED = ['ko', 'ja', 'pt'];
  const DEFAULT = 'en';
  const COOKIE = 'pp_lang';
  const DISMISS_COOKIE = 'pp_lang_dismissed';
  const C_DISMISS = 'pp_lang_c_dismissed';
  const YEAR_S = 31536000;
  // BCP 47 tag for <html lang> / hreflang.
  const HTML_LANG = { zh: 'zh-Hans' };
  // Paths that are assets or API calls, never localized.
  const NON_ROUTE = /^\/(api|pages|media|packs|js|css|data|img|tests)(\/|$)/;

  const isLocale = (l) => Object.prototype.hasOwnProperty.call(LOCALES, l);
  const htmlLang = (l) => HTML_LANG[l] || l;

  function readCookie(cookieStr, name) {
    for (const part of String(cookieStr || '').split(';')) {
      const i = part.indexOf('=');
      if (i > 0 && part.slice(0, i).trim() === name) {
        try { return decodeURIComponent(part.slice(i + 1).trim()); } catch (_) { return part.slice(i + 1).trim(); }
      }
    }
    return null;
  }

  // '/zh/daily' → 'zh'; '/daily' → null. Only supported non-default locales are URL prefixes.
  function prefixOf(pathname) {
    const m = /^\/([a-z]{2})(?=[/?#]|$)/.exec(String(pathname || ''));
    return m && isLocale(m[1]) && m[1] !== DEFAULT ? m[1] : null;
  }

  // '/zh/daily' → '/daily'; '/zh' and '/zh/' → '/'. Accepts a path with ?query / #hash.
  function stripPrefix(path) {
    const s = String(path || '/');
    const lang = prefixOf(s);
    if (!lang) return s || '/';
    const rest = s.slice(lang.length + 1);
    return !rest || rest[0] === '?' || rest[0] === '#' ? `/${rest}` : rest;
  }

  // localizePath('/daily?c=X#y', 'zh') → '/zh/daily?c=X#y'; English has no prefix. External/asset URLs untouched.
  function localizePath(path, lang) {
    const s = String(path == null ? '/' : path);
    if (s[0] !== '/' || s[1] === '/') return s;
    const bare = stripPrefix(s);
    if (NON_ROUTE.test(bare)) return bare;
    const l = isLocale(lang) ? lang : DEFAULT;
    if (l === DEFAULT) return bare;
    return `/${l}${bare}`;
  }

  // Precedence: URL prefix → pp_lang cookie → 'en'.
  function resolve(pathname, cookieStr) {
    const byPath = prefixOf(pathname);
    if (byPath) return byPath;
    const c = readCookie(cookieStr, COOKIE);
    if (c && isLocale(c)) return c;
    return DEFAULT;
  }

  // Suggest a locale only on a first visit to '/' (no prefix, no pp_lang cookie, not dismissed) when the browser
  // prefers a supported non-English locale. Returns the locale or null.
  function suggestFor(pathname, cookieStr, languages, dismissed) {
    if ((String(pathname || '/').replace(/\/+$/, '') || '/') !== '/') return null;
    if (readCookie(cookieStr, COOKIE) || dismissed) return null;
    for (const tag of languages || []) {
      const base = String(tag || '').toLowerCase().split(/[-_]/)[0];
      if (RESERVED.includes(base)) continue;
      if (isLocale(base)) return base === DEFAULT ? null : base;
    }
    return null;
  }

  // V4 CP9: on a shared /c/{code} landing ('/zh/c/X' or '/c/X') suggest the visitor's own language when it differs
  // from the link's: pp_lang cookie first, else the first supported browser language. Null when dismissed this session.
  function suggestForChallenge(pathname, cookieStr, languages, dismissed) {
    const p = String(pathname || '/');
    if (dismissed || !/^\/c\/[^/]+\/?$/.test(stripPrefix(p))) return null;
    const here = prefixOf(p) || DEFAULT;
    let want = readCookie(cookieStr, COOKIE);
    if (!isLocale(want)) {
      want = null;
      for (const tag of languages || []) {
        const base = String(tag || '').toLowerCase().split(/[-_]/)[0];
        if (isLocale(base)) { want = base; break; }
      }
    }
    return want && want !== here ? want : null;
  }

  // Adds ?lang= to same-origin /api/ requests when the UI is not English.
  function withLang(url, lang) {
    const l = lang || PP_I18N.lang;
    const s = String(url);
    if (!/^\/api\//.test(s) || !isLocale(l) || l === DEFAULT || /[?&]lang=/.test(s)) return s;
    const hash = s.indexOf('#');
    const head = hash < 0 ? s : s.slice(0, hash);
    const tail = hash < 0 ? '' : s.slice(hash);
    return `${head}${head.includes('?') ? '&' : '?'}lang=${l}${tail}`;
  }

  // Localized polity name from packs/<id>/polity-names.json (key = Cliopatria English name, topojson property n).
  function polityName(enName, lang) {
    const n = String(enName == null ? '' : enName);
    const l = lang || PP_I18N.lang;
    const rec = PP_I18N.polityNames && PP_I18N.polityNames.names && PP_I18N.polityNames.names[n];
    const v = rec && typeof rec[l] === 'string' && rec[l].trim() ? rec[l] : null;
    return v || n;
  }

  const PP_I18N = {
    LOCALES,
    RESERVED,
    DEFAULT,
    COOKIE,
    lang: DEFAULT,
    polityNames: null,
    isLocale,
    htmlLang,
    readCookie,
    prefixOf,
    stripPrefix,
    localizePath(path, lang) {
      return localizePath(path, lang || this.lang);
    },
    resolve,
    suggestFor,
    suggestForChallenge,
    withLang,
    polityName,

    // Browser entry: resolves the language, sets <html lang> and the hreflang alternates.
    init(doc, loc) {
      const d = doc || root.document;
      const l = loc || root.location;
      this.lang = resolve(l && l.pathname, d && d.cookie);
      if (d && d.documentElement) d.documentElement.setAttribute('lang', htmlLang(this.lang));
      this.syncAlternates(d, l);
      return this.lang;
    },

    // <link rel="alternate" hreflang> for every locale + x-default, pointing at the current route.
    syncAlternates(doc, loc) {
      const d = doc || root.document;
      const l = loc || root.location;
      if (!d || !d.head || !l) return;
      d.head.querySelectorAll('link[rel="alternate"][hreflang]').forEach((el) => el.remove());
      const route = stripPrefix(l.pathname || '/');
      const add = (hl, lang) => {
        const link = d.createElement('link');
        link.setAttribute('rel', 'alternate');
        link.setAttribute('hreflang', hl);
        link.setAttribute('href', `${l.origin || ''}${localizePath(route, lang)}`);
        d.head.appendChild(link);
      };
      for (const lang of Object.keys(LOCALES)) add(htmlLang(lang), lang);
      add('x-default', DEFAULT);
    },

    setCookie(name, value) {
      const secure = root.location && root.location.protocol === 'https:' ? '; Secure' : '';
      root.document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${YEAR_S}; SameSite=Lax${secure}`;
    },

    // Writes pp_lang and reloads on the prefixed URL, keeping the rest of the route, the query and the hash.
    setLang(lang) {
      if (!isLocale(lang)) return;
      this.setCookie(COOKIE, lang);
      const l = root.location;
      const target = localizePath(`${l.pathname}${l.search}${l.hash}`, lang);
      l.assign(target);
    },

    dismissed() {
      if (readCookie(root.document.cookie, DISMISS_COOKIE)) return true;
      try { return root.localStorage.getItem(DISMISS_COOKIE) === '1'; } catch (_) { return false; }
    },

    dismiss() {
      this.setCookie(DISMISS_COOKIE, '1');
      try { root.localStorage.setItem(DISMISS_COOKIE, '1'); } catch (_) {}
    },

    cDismissed() {
      try { return root.sessionStorage.getItem(C_DISMISS) === '1'; } catch (_) { return false; }
    },

    // Suggestion banner (first visit to '/', no pp_lang; or a /c/ landing in another language, V4 CP9). Text comes from the suggested locale's ui-copy when it
    // loads, else from the current dictionary. `copyUrl(lang)` returns that file's URL.
    async maybeBanner(host, copyUrl) {
      const nav = root.navigator || {};
      const langs = nav.languages || [nav.language];
      const path = root.location.pathname;
      const home = this.lang === DEFAULT ? suggestFor(path, root.document.cookie, langs, this.dismissed()) : null;
      const onC = !home && suggestForChallenge(path, root.document.cookie, langs, this.cDismissed());
      const sug = home || onC;
      if (!sug || !host) return null;
      let tr = (k, v) => root.PP_COPY.t(k, v);
      try {
        const res = await fetch(copyUrl(sug), { credentials: 'same-origin' });
        if (res.ok) {
          const dict = await res.json();
          const C = root.PP_COPY.fork();
          C.load(dict, C.globals, { fallback: root.PP_COPY.dict, lang: sug });
          tr = (k, v) => C.t(k, v);
        }
      } catch (_) { /* English text */ }
      const language = LOCALES[sug].label;
      const doc = root.document;
      const el = doc.createElement('div');
      el.className = 'lang-banner';
      el.id = 'lang-banner';
      if (onC) el.dataset.context = 'challenge';
      el.setAttribute('role', 'region');
      el.setAttribute('lang', htmlLang(sug));
      el.setAttribute('aria-label', tr('i18n.switcher_label'));
      const p = doc.createElement('p');
      p.textContent = tr('i18n.banner_suggest_tpl', { language });
      const go = doc.createElement('button');
      go.type = 'button';
      go.className = 'btn primary small';
      go.textContent = tr('i18n.banner_switch_tpl', { language });
      go.addEventListener('click', () => this.setLang(sug));
      const no = doc.createElement('button');
      no.type = 'button';
      no.className = 'btn link small';
      no.textContent = tr('i18n.banner_dismiss');
      no.addEventListener('click', () => {
        if (onC) { try { root.sessionStorage.setItem(C_DISMISS, '1'); } catch (_) {} } else this.dismiss();
        el.remove();
      });
      el.append(p, go, no);
      host.prepend(el);
      return sug;
    },
  };

  root.PP_I18N = PP_I18N;
  if (typeof module !== 'undefined' && module.exports) module.exports = PP_I18N;
})(typeof window !== 'undefined' ? window : globalThis);

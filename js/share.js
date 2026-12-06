/**
 * Emoji result line, share text, Web Share with clipboard fallback.
 * GPL-3.0 (see LICENSE). The navigator.share capability checks follow upstream js/quiz_poster.js L965 / L1017.
 * Derived from DeanChensj/jiangshan-map@b51504d (share capability pattern only)
 */
(function (root) {
  'use strict';

  // pack.emoji: ascending lt_km; first rule with km < lt_km wins; lt_km === null is the fallback.
  function emojiFor(km, rules) {
    for (const r of rules) {
      if (r.lt_km === null || km < r.lt_km) return r.char;
    }
    return rules.length ? rules[rules.length - 1].char : '';
  }

  function emojiLine(kms, rules) {
    return (kms || []).map((km) => emojiFor(km, rules)).join('');
  }

  // The server's emoji is authoritative; a mismatch is logged so E2E / review can catch drift.
  function reconcile(serverEmoji, kms, rules) {
    const local = emojiLine(kms, rules);
    if (serverEmoji && serverEmoji !== local) {
      console.warn('share: emoji mismatch, using server value', { server: serverEmoji, local });
    }
    return serverEmoji || local;
  }

  // V4 CP9: the one public URL outlet. Path gets the /{lang} prefix for non-English (via PP_I18N.localizePath when
  // loaded); English stays bare. Without PP_I18N (node) an explicit non-'en' lang still prefixes.
  function publicUrl(brand, path, dev, lang) {
    return `${publicOrigin(brand, dev)}${localPath(path, lang)}`;
  }

  // Pkg 1: on a deployed host that is not brand.domain (e.g. a workers.dev preview), links point at the host the
  // player is actually on. Node (no location), brand.domain itself and local hosts keep the configured origin.
  function isLocal(hostname) {
    const api = root.PP_API;
    if (api && typeof api.isLocalHost === 'function') return api.isLocalHost(hostname);
    return /^(localhost|127\.0\.0\.1|\[::1\]|::1|0\.0\.0\.0)$/i.test(String(hostname || ''));
  }

  function runtimeOrigin(brand) {
    const loc = typeof location !== 'undefined' ? location : null;
    if (!loc || !/^https?:$/.test(loc.protocol || '') || !loc.hostname) return null;
    if (loc.hostname === (brand && brand.domain) || isLocal(loc.hostname)) return null;
    return loc.origin || null;
  }

  function publicOrigin(brand, dev) {
    if (dev) return brand.base_url_dev;
    return runtimeOrigin(brand) || `https://${brand.domain}`;
  }

  function publicHost(brand) {
    return runtimeOrigin(brand) ? location.host : brand.domain;
  }

  // Pkg 1: outbound share links carry utm_source=share so the Worker counts ref:share:<page>. Idempotent.
  function withShareRef(url) {
    const u = String(url || '');
    if (!u || /[?&]utm_source=/.test(u)) return u;
    return `${u}${u.includes('?') ? '&' : '?'}utm_source=share`;
  }

  function localPath(path, lang) {
    const I = root.PP_I18N;
    const locale = lang || (I && I.lang) || 'en';
    if (I && typeof I.localizePath === 'function') return I.localizePath(path, locale);
    return locale === 'en' || !/^[a-z]{2}$/.test(locale) ? path : `/${locale}${path}`;
  }

  function challengeUrl(brand, code, dev, lang) {
    return withShareRef(publicUrl(brand, `/c/${code}`, dev, lang));
  }

  function shareText(t, ctx) {
    return t('result.share_text_tpl', {
      kind_label: ctx.kindLabel,
      date: ctx.date,
      emoji: ctx.emoji,
      total: ctx.total,
      max: ctx.max,
      url: ctx.url,
    });
  }

  // Pkg 3: one-tap Wordle-style "copy result text" (no share sheet). Async Clipboard API first; a hidden readonly
  // textarea + execCommand('copy') covers plain-http hosts, older WebViews and browsers that refuse writeText.
  // Returns 'copied' | 'failed'.
  async function copyText(text, nav, doc) {
    const s = String(text || '');
    if (!s) return 'failed';
    const n = nav || (typeof navigator !== 'undefined' ? navigator : {});
    if (n.clipboard && typeof n.clipboard.writeText === 'function') {
      try {
        await n.clipboard.writeText(s);
        return 'copied';
      } catch (_) {}
    }
    const d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d || !d.body || typeof d.createElement !== 'function' || typeof d.execCommand !== 'function') return 'failed';
    const ta = d.createElement('textarea');
    ta.value = s;
    ta.setAttribute('readonly', '');
    ta.setAttribute('aria-hidden', 'true');
    ta.style.position = 'fixed';
    ta.style.top = '0';
    ta.style.left = '-9999px';
    ta.style.opacity = '0';
    d.body.appendChild(ta);
    try {
      if (typeof ta.focus === 'function') ta.focus();
      if (typeof ta.select === 'function') ta.select();
      if (typeof ta.setSelectionRange === 'function') ta.setSelectionRange(0, s.length);
      return d.execCommand('copy') ? 'copied' : 'failed';
    } catch (_) {
      return 'failed';
    } finally {
      if (ta.parentNode) ta.parentNode.removeChild(ta);
    }
  }

  // Returns 'shared' | 'copied' | 'failed'.
  async function share(payload, nav) {
    const n = nav || (typeof navigator !== 'undefined' ? navigator : {});
    if (typeof n.share === 'function') {
      try {
        // V4 CP9: when the text already carries the link, send text only so targets that join text + url
        // do not show the link twice.
        const dup = payload.url && typeof payload.text === 'string' && payload.text.includes(payload.url);
        await n.share(dup ? { text: payload.text } : { text: payload.text, url: payload.url });
        return 'shared';
      } catch (e) {
        if (e && e.name === 'AbortError') return 'failed';
      }
    }
    if (n.clipboard && typeof n.clipboard.writeText === 'function') {
      try {
        await n.clipboard.writeText(payload.text);
        return 'copied';
      } catch (_) {}
    }
    return 'failed';
  }

  const PP_SHARE = {
    emojiFor, emojiLine, reconcile, publicUrl, localPath, challengeUrl, shareText, share, copyText,
    runtimeOrigin, publicOrigin, publicHost, withShareRef,
  };
  root.PP_SHARE = PP_SHARE;
  if (typeof module !== 'undefined' && module.exports) module.exports = PP_SHARE;
})(typeof window !== 'undefined' ? window : globalThis);

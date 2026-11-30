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
    const base = dev ? brand.base_url_dev : `https://${brand.domain}`;
    return `${base}${localPath(path, lang)}`;
  }

  function localPath(path, lang) {
    const I = root.PP_I18N;
    const locale = lang || (I && I.lang) || 'en';
    if (I && typeof I.localizePath === 'function') return I.localizePath(path, locale);
    return locale === 'en' || !/^[a-z]{2}$/.test(locale) ? path : `/${locale}${path}`;
  }

  function challengeUrl(brand, code, dev, lang) {
    return publicUrl(brand, `/c/${code}`, dev, lang);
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

  const PP_SHARE = { emojiFor, emojiLine, reconcile, publicUrl, localPath, challengeUrl, shareText, share };
  root.PP_SHARE = PP_SHARE;
  if (typeof module !== 'undefined' && module.exports) module.exports = PP_SHARE;
})(typeof window !== 'undefined' ? window : globalThis);

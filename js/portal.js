/**
 * Pkg 4: game-portal mode. `?portal=crazygames` on any landing turns it on for the rest of the tab session
 * (sessionStorage `pp.portal`); `?portal=0` turns it off. In portal mode the app stays guest-only: no login,
 * pricing, support mail or outbound links, no language banner, `/` lands straight in the Daily 5, and API calls
 * carry `X-PP-Portal` so the Worker issues a partitioned SameSite=None session cookie that works inside the
 * portal's cross-site iframe. Loaded first (defer order) so app.js / api.js can read root.PP_PORTAL.
 * GPL-3.0 (see LICENSE). New file, not derived from upstream code.
 */
(function (root) {
  'use strict';

  const KNOWN = ['crazygames'];
  const KEY = 'pp.portal';

  // search: location.search; store: sessionStorage-like (may be null or throw). Returns a known portal id or ''.
  function detect(search, store) {
    let q = null;
    try { q = new URLSearchParams(search || '').get('portal'); } catch (_) { q = null; }
    if (q === '0') {
      try { store && store.removeItem(KEY); } catch (_) {}
      return '';
    }
    if (q && KNOWN.includes(q)) {
      try { store && store.setItem(KEY, q); } catch (_) {}
      return q;
    }
    let saved = null;
    try { saved = store ? store.getItem(KEY) : null; } catch (_) { saved = null; }
    return saved && KNOWN.includes(saved) ? saved : '';
  }

  let store = null;
  try { store = root.sessionStorage || null; } catch (_) { store = null; }
  const id = detect(root.location ? root.location.search : '', store);

  const PP_PORTAL = {
    id,
    active: Boolean(id),
    detect,
    // Header for /api/* calls; empty object outside portal mode.
    headers() { return id ? { 'X-PP-Portal': id } : {}; },
  };

  if (id && root.document && root.document.documentElement) root.document.documentElement.setAttribute('data-portal', id);
  root.PP_PORTAL = PP_PORTAL;
  if (typeof module !== 'undefined' && module.exports) module.exports = PP_PORTAL;
})(typeof window !== 'undefined' ? window : globalThis);

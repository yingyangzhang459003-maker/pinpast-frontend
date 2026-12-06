/**
 * The only fetch() exit for /api/*. Errors surface as ApiError; UI shows t(err.messageKey) only.
 * GPL-3.0 (see LICENSE). New file, not derived from upstream code.
 *
 * ?mock=1 (only on 127.0.0.1 / localhost): requests are answered in-browser by tests/mock/mock_core.js
 * using tests/fixtures/api/*.json, so the frontend can be exercised before the Worker exists.
 */
(function (root) {
  'use strict';

  const LOCAL_HOSTS = /^(127\.0\.0\.1|localhost)$/;
  const CODE_KEYS = {
    BAD_REQUEST: 'err.bad_request',
    NO_SESSION: 'err.server',
    LOCKED: 'err.locked',
    NOT_FOUND: 'err.not_found',
    ALREADY_GUESSED: 'err.already_played',
    TOKEN_EXPIRED: 'err.token_expired',
    TOKEN_INVALID: 'err.token_invalid',
    RATE_LIMITED: 'err.rate_limited',
    SERVER: 'err.server',
    PAYMENT_UNAVAILABLE: 'err.payment_unavailable',
    OFFLINE: 'err.offline',
  };

  class ApiError extends Error {
    constructor(status, code, messageKey, detail) {
      super(code);
      this.name = 'ApiError';
      this.status = status;
      this.code = code;
      this.messageKey = messageKey || CODE_KEYS[code] || 'err.server';
      this.detail = detail || null;
    }
  }

  function isLocalHost(hostname) {
    return LOCAL_HOSTS.test(String(hostname || ''));
  }

  // The mock branch is unreachable unless the page is served from a local host.
  function mockRequested(loc, store) {
    if (!loc || !isLocalHost(loc.hostname)) return false;
    const q = new URLSearchParams(loc.search || '');
    if (q.get('mock') === '1') {
      try { store && store.setItem('pp.mock', '1'); } catch (_) {}
      return true;
    }
    if (q.get('mock') === '0') {
      try { store && store.removeItem('pp.mock'); } catch (_) {}
      return false;
    }
    try { return Boolean(store && store.getItem('pp.mock') === '1'); } catch (_) { return false; }
  }

  let mockPromise = null;
  function loadMock() {
    if (mockPromise) return mockPromise;
    mockPromise = new Promise((resolve, reject) => {
      if (root.PP_MOCK) return resolve(root.PP_MOCK);
      const s = document.createElement('script');
      s.src = '/tests/mock/mock_core.js';
      s.onload = () => resolve(root.PP_MOCK);
      s.onerror = () => reject(new ApiError(0, 'OFFLINE'));
      document.head.appendChild(s);
    }).then((M) => M.browserInstance());
    return mockPromise;
  }

  function buildUrl(path, query) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(query || {})) {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    }
    const s = qs.toString();
    return path + (s ? `?${s}` : '');
  }

  async function rawRequest(method, url, body) {
    if (PP_API.mock) {
      const inst = await loadMock();
      return inst.request(method, url, body);
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new ApiError(0, 'OFFLINE');
    let res;
    try {
      res = await fetch(url, {
        method,
        credentials: 'same-origin',
        // Pkg 4: X-PP-Portal (js/portal.js) lets the Worker issue a cookie that survives a portal's cross-site iframe.
        headers: Object.assign(body === undefined ? { accept: 'application/json' } : { 'content-type': 'application/json', accept: 'application/json' },
          root.PP_PORTAL ? root.PP_PORTAL.headers() : {}),
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (e) {
      throw new ApiError(0, 'OFFLINE');
    }
    let data = null;
    try { data = await res.json(); } catch (_) { data = null; }
    return { status: res.status, body: data };
  }

  async function request(method, path, query, body, retried) {
    // V3: the Worker localizes card text from ?lang= (js/i18n.js; absent → English).
    const url = root.PP_I18N ? root.PP_I18N.withLang(buildUrl(path, query)) : buildUrl(path, query);
    const { status, body: data } = await rawRequest(method, url, body);
    if (status >= 200 && status < 300) return data;
    const err = (data && data.error) || {};
    if (status === 401 && err.code === 'NO_SESSION' && !retried && path !== '/api/session') {
      await PP_API.session(true);
      return request(method, path, query, body, true);
    }
    throw new ApiError(status, err.code || (status >= 500 ? 'SERVER' : 'BAD_REQUEST'), err.message_key, err.detail);
  }

  let sessionPromise = null;
  const PP_API = {
    ApiError,
    mock: false,
    isLocalHost,
    mockRequested,
    buildUrl,
    init(loc, store) {
      this.mock = mockRequested(loc, store);
      return this;
    },
    get(path, query) {
      return request('GET', path, query);
    },
    post(path, body) {
      return request('POST', path, null, body || {});
    },
    put(path, body) {
      return request('PUT', path, null, body || {});
    },
    session(force) {
      if (!sessionPromise || force) {
        sessionPromise = request('POST', '/api/session', null, {}).catch((e) => {
          sessionPromise = null;
          throw e;
        });
      }
      return sessionPromise;
    },
  };

  root.PP_API = PP_API;
  if (typeof module !== 'undefined' && module.exports) module.exports = PP_API;
})(typeof window !== 'undefined' ? window : globalThis);

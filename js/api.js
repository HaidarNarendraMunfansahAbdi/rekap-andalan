// Adapter komunikasi HTTP GET dan POST (text/plain) ke Google Apps Script Web App.
(function (global) {
  'use strict';

  /** Mengambil token sesi aktif dari modul RekapAuth bila tersedia. */
  function getSessionToken(overrideToken) {
    if (overrideToken) return String(overrideToken);
    const auth = global.RekapAuth;
    if (!auth) return '';
    try {
      if (typeof auth.getToken === 'function') return String(auth.getToken() || '');
      if (typeof auth.getSession === 'function') {
        const session = auth.getSession();
        return session && (session.token || session.sessionToken) ? String(session.token || session.sessionToken) : '';
      }
    } catch (e) {
      return '';
    }
    return '';
  }

  /** Memeriksa apakah URL backend GAS sudah dikonfigurasi dengan benar. */
  function getConfiguredUrl() {
    const cfg = global.RekapConfig || {};
    const url = String(cfg.WEB_APP_URL || '').trim();
    if (!url || url.indexOf('GANTI_DENGAN_') !== -1) return '';
    return url;
  }

  /** Menyusun URL query string untuk permintaan GET ke GAS. */
  function buildGetUrl(baseUrl, action, params, token) {
    const query = new URLSearchParams();
    query.set('action', String(action || ''));
    if (token) query.set('token', token);

    if (params && typeof params === 'object') {
      Object.keys(params).forEach(function (key) {
        const val = params[key];
        if (val !== undefined && val !== null) query.set(key, String(val));
      });
    }
    const sep = baseUrl.indexOf('?') === -1 ? '?' : '&';
    return baseUrl + sep + query.toString();
  }

  /** Menyeragamkan respons JSON dari server menjadi { ok, data, error }. */
  function normalizeJsonResult(json) {
    if (!json || typeof json !== 'object') {
      return { ok: false, data: null, error: 'Respons server kosong atau tidak dikenali.' };
    }
    if (json.ok === false) {
      return {
        ok: false,
        data: json.data !== undefined ? json.data : null,
        error: String(json.error || json.message || 'Permintaan gagal diproses server.')
      };
    }
    if (json.ok === true) {
      return {
        ok: true,
        data: json.data !== undefined ? json.data : json,
        error: null
      };
    }
    if (json.error) {
      return { ok: false, data: null, error: String(json.error) };
    }
    return { ok: true, data: json, error: null };
  }

  /** Mengubah error teknis jaringan/timeout menjadi pesan ramah berbahasa Indonesia. */
  function toFriendlyError(err) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return 'Perangkat sedang offline. Periksa koneksi internet Anda.';
    }
    if (err && err.name === 'AbortError') {
      return 'Koneksi ke server melebihi batas waktu. Silakan coba lagi.';
    }
    if (err && err.message) {
      if (err.message.indexOf('Failed to fetch') !== -1 || err.message.indexOf('NetworkError') !== -1) {
        return 'Tidak dapat terhubung ke server Google Apps Script. Periksa koneksi internet Anda.';
      }
      return String(err.message);
    }
    return 'Terjadi gangguan koneksi saat menghubungi server.';
  }

  /** Menjalankan permintaan GET atau POST ke GAS dengan timeout dan format kembalian seragam. */
  async function request(method, action, payload, options) {
    const opts = options || {};
    const baseUrl = getConfiguredUrl();
    if (!baseUrl) {
      return {
        ok: false,
        data: null,
        error: 'URL backend GAS (WEB_APP_URL) belum dikonfigurasi pada js/config.js.'
      };
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return {
        ok: false,
        data: null,
        error: 'Perangkat sedang offline. Periksa koneksi internet Anda.'
      };
    }

    const cfg = global.RekapConfig || {};
    const timeoutMs = Number(opts.timeoutMs) || Number(cfg.REQUEST_TIMEOUT_MS) || 20000;
    const token = getSessionToken(opts.token);
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timerId = controller ? setTimeout(function () { controller.abort(); }, timeoutMs) : null;

    try {
      const fetchOptions = {
        method: method,
        redirect: 'follow',
        signal: controller ? controller.signal : undefined
      };

      let targetUrl = baseUrl;
      if (method === 'GET') {
        targetUrl = buildGetUrl(baseUrl, action, payload, token);
      } else {
        const bodyObj = Object.assign({ action: String(action || '') }, payload || {});
        if (token && bodyObj.token === undefined) bodyObj.token = token;
        // Wajib text/plain agar tidak memicu preflight CORS OPTIONS pada GAS Web App
        fetchOptions.headers = { 'Content-Type': 'text/plain;charset=utf-8' };
        fetchOptions.body = JSON.stringify(bodyObj);
      }

      const res = await fetch(targetUrl, fetchOptions);
      if (!res.ok) {
        return {
          ok: false,
          data: null,
          error: 'Server merespons dengan status kesalahan (HTTP ' + res.status + ').'
        };
      }

      const rawText = await res.text();
      let parsed;
      try {
        parsed = JSON.parse(rawText);
      } catch (parseErr) {
        return {
          ok: false,
          data: null,
          error: 'Respons server tidak valid (bukan format JSON).'
        };
      }

      return normalizeJsonResult(parsed);
    } catch (err) {
      return {
        ok: false,
        data: null,
        error: toFriendlyError(err)
      };
    } finally {
      if (timerId !== null) clearTimeout(timerId);
    }
  }

  global.RekapApi = {
    get: function (action, params, options) {
      return request('GET', action, params, options);
    },
    post: function (action, payload, options) {
      return request('POST', action, payload, options);
    }
  };
})(window);

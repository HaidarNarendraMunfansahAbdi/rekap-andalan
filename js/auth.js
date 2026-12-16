// Pengelola autentikasi satu pintu (localStorage), verifikasi sesi, dan routing peran.
(function (global) {
  'use strict';

  const STORAGE_KEY = 'rekap_andalan_session_v1';
  const VALID_ROLES = ['SUPERADMIN', 'PENYELENGGARA', 'JURI', 'STOPWATCH'];

  function normalizeRole(peran) {
    const r = String(peran || '').trim().toUpperCase();
    return VALID_ROLES.indexOf(r) !== -1 ? r : '';
  }

  function readStorage() {
    try {
      const raw = global.localStorage ? global.localStorage.getItem(STORAGE_KEY) : null;
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.token || !normalizeRole(parsed.peran)) return null;
      parsed.peran = normalizeRole(parsed.peran);
      return parsed;
    } catch (e) {
      return null;
    }
  }

  function writeStorage(session) {
    try {
      if (!global.localStorage) return;
      if (!session) global.localStorage.removeItem(STORAGE_KEY);
      else global.localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    } catch (e) {
      // Abaikan bila mode privat memblokir localStorage
    }
  }

  function navigateTo(url) {
    if (global.location) global.location.href = url;
  }

  global.RekapAuth = {
    STORAGE_KEY: STORAGE_KEY,

    /** Mengembalikan objek sesi aktif dari localStorage atau null. */
    getSession: function () {
      return readStorage();
    },

    /** Mengembalikan token sesi aktif untuk header/body RekapApi. */
    getToken: function () {
      const s = readStorage();
      return s && s.token ? String(s.token) : '';
    },

    /** Menyimpan data sesi terverifikasi ke localStorage. */
    saveSession: function (data) {
      const peran = normalizeRole(data && data.peran);
      if (!peran || !data || !data.token) return null;
      const session = {
        token: String(data.token),
        peran: peran,
        nama: String(data.nama || '').trim(),
        username: String(data.username || '').trim(),
        savedAt: Date.now()
      };
      if (peran === 'JURI' || peran === 'STOPWATCH') {
        session.kodeEvent = String(data.kodeEvent || '').trim();
        if (peran === 'JURI') {
          session.juriSlot = data.juriSlot || null;
          session.jenjangTugas = String(data.jenjangTugas || '').trim();
          session.aspekTugas = Array.isArray(data.aspekTugas)
            ? data.aspekTugas.join(',')
            : String(data.aspekTugas || '').trim();
          session.tugas = Array.isArray(data.tugas) ? data.tugas.slice() : [];
        }
      }
      writeStorage(session);
      return session;
    },

    /** Menghapus sesi dari localStorage. */
    clearSession: function () {
      writeStorage(null);
    },

    /** Mengirim kredensial login satu pintu ke GAS dan menyimpan sesi bila valid. */
    login: async function (credentials) {
      const creds = credentials || {};
      const kodeEvent = String(creds.kodeEvent || '').trim();
      const username = String(creds.username || '').trim();
      const pin = String(creds.pin || '').trim();

      if (!username || !pin) {
        return { ok: false, data: null, error: 'Username dan PIN wajib diisi.' };
      }

      const api = global.RekapApi;
      if (!api || typeof api.post !== 'function') {
        return { ok: false, data: null, error: 'Modul API belum siap.' };
      }

      const res = await api.post('login', {
        kodeEvent: kodeEvent,
        username: username,
        pin: pin
      });

      if (!res || !res.ok || !res.data) {
        return {
          ok: false,
          data: null,
          error: (res && res.error) ? res.error : 'Login gagal. Periksa kembali kredensial Anda.'
        };
      }

      const session = this.saveSession(res.data);
      if (!session) {
        return { ok: false, data: null, error: 'Data sesi dari server tidak valid.' };
      }

      return { ok: true, data: session, error: null };
    },

    /** Memastikan pengguna sudah login; jika belum, mengarahkan ke index.html. */
    requireLogin: function () {
      const session = readStorage();
      if (!session) {
        writeStorage(null);
        navigateTo('index.html');
        return null;
      }
      return session;
    },

    /** Menghapus sesi lokal dan memberitahu server (best-effort), lalu kembali ke index.html. */
    logout: function () {
      const token = this.getToken();
      writeStorage(null);
      if (token && global.RekapApi && typeof global.RekapApi.post === 'function') {
        global.RekapApi.post('logout', { token: token }, { timeoutMs: 4000 }).catch(function () {});
      }
      navigateTo('index.html');
    },

    /** Mengarahkan pengguna ke layar sesuai perannya. */
    routeByRole: function (session) {
      const s = session || readStorage();
      if (!s) {
        navigateTo('index.html');
        return 'index.html';
      }
      const target = s.peran === 'STOPWATCH'
        ? 'stopwatch.html'
        : s.peran === 'JURI' ? 'juri.html' : 'dashboard.html';
      navigateTo(target);
      return target;
    }
  };
})(window);

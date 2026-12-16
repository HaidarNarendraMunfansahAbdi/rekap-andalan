// Konfigurasi aplikasi Rekap Andalan: endpoint GAS, ID penyimpanan, konstanta jenjang, helper tab, dan registrasi SW.
(function (global) {
  'use strict';

  const BRAND_LOGO_PATH = 'img/Salinan%20LOGO%20REKAPANDALAN.png';

  const ROLE_LABELS = {
    SUPERADMIN: 'Super Admin',
    SUPER_ADMIN: 'Super Admin',
    'SUPER ADMIN': 'Super Admin',
    PENYELENGGARA: 'Penyelenggara',
    JURI: 'Juri',
    STOPWATCH: 'Juri Stopwatch'
  };

  /** Membersihkan segmen nama tab agar bebas spasi berlebih di awal/akhir. */
  function cleanTabPart(value) {
    return String(value == null ? '' : value).trim();
  }

  /** Mendaftarkan Service Worker PWA sekali pada protokol HTTP/HTTPS. */
  function registerServiceWorker() {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    if (global.location && global.location.protocol !== 'http:' && global.location.protocol !== 'https:') return;

    const doRegister = function () {
      navigator.serviceWorker.register('./sw.js').catch(function () {
        // Gagal registrasi SW tidak boleh memblokir jalannya aplikasi
      });
    };

    if (document.readyState === 'complete') doRegister();
    else global.addEventListener('load', doRegister, { once: true });
  }

  global.RekapConfig = {
    APP_NAME: 'Rekap Andalan',
    APP_VERSION: '2.0',
    WEB_APP_URL: 'https://script.google.com/macros/s/AKfycbwWTn9w5fU-V8_DE2iR57v17wcHEALoNzG_H_a0cArg698IF4W8TYYzuHojNe5i3vLs/exec',
    KONTAK_ADMIN_WA: '',
    REQUEST_TIMEOUT_MS: 20000,
    JENJANG_LIST: ['SD/MI', 'SMP/MTs', 'SMA/SMK/MA', 'Purna/Umum'],

    /** Mengembalikan label peran berbahasa Indonesia untuk 3 peran SPEC. */
    roleLabel: function (peran) {
      const key = String(peran == null ? '' : peran).trim().toUpperCase();
      return ROLE_LABELS[key] || (cleanTabPart(peran) || '-');
    },

    /** Membentuk nama tab rincian skor tim: TIM_[JENJANG]_[NO_TAMPIL]. */
    tabTim: function (jenjang, noTampil) {
      return 'TIM_' + cleanTabPart(jenjang) + '_' + cleanTabPart(noTampil);
    },

    /** Membentuk nama tab olah data jenjang: OLAH_DATA_[JENJANG]. */
    olahData: function (jenjang) {
      return 'OLAH_DATA_' + cleanTabPart(jenjang);
    },

    /** Membentuk nama tab klasemen jenjang: RANKING_[JENJANG]. */
    ranking: function (jenjang) {
      return 'RANKING_' + cleanTabPart(jenjang);
    },

    /** Mengisi sumber gambar logo bawaan pada elemen img[data-brand-logo]. */
    applyBrandImages: function (root) {
      if (typeof document === 'undefined') return;
      const scope = root && typeof root.querySelectorAll === 'function' ? root : document;
      const nodes = scope.querySelectorAll('img[data-brand-logo]');
      for (let i = 0; i < nodes.length; i++) {
        const img = nodes[i];
        if (!img.getAttribute('src')) img.setAttribute('src', BRAND_LOGO_PATH);
        if (!img.getAttribute('alt')) img.setAttribute('alt', 'Logo Rekap Andalan');
      }
    }
  };

  registerServiceWorker();
})(window);

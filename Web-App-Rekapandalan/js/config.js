// Konfigurasi aplikasi Rekap Andalan: endpoint GAS, ID penyimpanan, konstanta jenjang, helper tab, dan registrasi SW.
(function (global) {
  'use strict';

  const BRAND_LOGO_SVG =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="Rekap Andalan">' +
        '<rect width="64" height="64" rx="14" fill="#0D1B2A"/>' +
        '<rect x="8" y="8" width="48" height="48" rx="10" fill="#1B263B" stroke="#3D5A80" stroke-width="2"/>' +
        '<path d="M18 44V20h14c6 0 10 3.4 10 8.5 0 3.7-2.2 6.6-5.7 7.8L43 44h-7.2l-5.8-7H25v7h-7zm7-13h6.4c2.4 0 3.9-1 3.9-2.8s-1.5-2.8-3.9-2.8H25V31z" fill="#FFFFFF"/>' +
        '<circle cx="46" cy="18" r="4" fill="#C8D9E6"/>' +
      '</svg>'
    );

  const ROLE_LABELS = {
    SUPERADMIN: 'Super Admin',
    SUPER_ADMIN: 'Super Admin',
    'SUPER ADMIN': 'Super Admin',
    PENYELENGGARA: 'Penyelenggara',
    JURI: 'Juri'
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
    WEB_APP_URL: 'https://script.google.com/macros/s/GANTI_DENGAN_ID_DEPLOY_GAS_ANDA/exec',
    ROOT_FOLDER_ID: 'GANTI_DENGAN_ROOT_FOLDER_ID_DRIVE',
    MASTER_INDEX_ID: 'GANTI_DENGAN_SPREADSHEET_ID_MASTER_INDEX_EVENT',
    TEMPLATE_DB_ID: 'GANTI_DENGAN_SPREADSHEET_ID_TEMPLATE_EVENT',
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
        if (!img.getAttribute('src')) img.setAttribute('src', BRAND_LOGO_SVG);
        if (!img.getAttribute('alt')) img.setAttribute('alt', 'Logo Rekap Andalan');
      }
    }
  };

  registerServiceWorker();
})(window);

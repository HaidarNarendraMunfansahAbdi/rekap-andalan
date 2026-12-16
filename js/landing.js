// Pengendali cover publik: daftar event, navigasi section, kontak paket, dan modal login.
(function (global) {
  'use strict';

  const CACHE_KEY = 'landing:public:v1';
  const ICON_CALENDAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>';
  const ICON_BUILDING = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21h18M5 21V5l7-3v19M19 21V9l-7-4M8 8v.01M8 12v.01M8 16v.01M16 13v.01M16 17v.01"/></svg>';
  const ICON_PIN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0z"/><circle cx="12" cy="10" r="2.5"/></svg>';

  let events = [];
  let pollTimer = null;
  let fetching = false;
  let refreshPending = false;
  let sectionObserver = null;

  function $(id) {
    return document.getElementById(id);
  }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function safeImageUrl(value) {
    const url = String(value || '').trim();
    return /^https?:\/\/[^\s"'<>]+$/i.test(url) ? url : '';
  }

  function formatDate(value) {
    const raw = String(value || '').trim();
    const parts = raw.split('-');
    if (parts.length !== 3) return raw || 'Tanggal belum ditentukan';
    const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
      'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    const month = months[Number(parts[1]) - 1];
    return month ? Number(parts[2]) + ' ' + month + ' ' + parts[0] : raw;
  }

  function dateRange(event) {
    const start = event && (event.tanggalMulai || event.tanggal) || '';
    const end = event && event.tanggalSelesai || '';
    if (!start) return 'Tanggal belum ditentukan';
    if (!end || end === start) return formatDate(start);
    return formatDate(start) + ' – ' + formatDate(end);
  }

  function statusLabel(status) {
    const value = String(status || '').trim().toUpperCase();
    if (value === 'AKTIF' || value === 'BERLANGSUNG') return 'Aktif';
    if (value === 'SELESAI' || value === 'PENILAIAN SELESAI') return 'Penilaian Selesai';
    if (value === 'HASIL DISAHKAN') return 'Hasil Disahkan';
    if (value === 'DIARSIPKAN') return 'Diarsipkan';
    return 'Persiapan';
  }

  function statusClass(status) {
    const label = statusLabel(status).toUpperCase();
    if (label === 'AKTIF') return 'badge-status--aktif';
    if (label === 'PENILAIAN SELESAI') return 'badge-status--penilaian-selesai';
    if (label === 'HASIL DISAHKAN') return 'badge-status--hasil-disahkan';
    if (label === 'DIARSIPKAN') return 'badge-status--diarsipkan';
    return 'badge-status--persiapan';
  }

  function initials(value) {
    return String(value || 'RA').trim().split(/\s+/).slice(0, 2)
      .map(function (part) { return part.charAt(0).toUpperCase(); }).join('') || 'RA';
  }

  function locationLabel(event) {
    const region = [event && event.kabupatenKota, event && event.provinsi].filter(Boolean).join(', ');
    return [event && event.tingkatanEvent, region].filter(Boolean).join(' · ') || 'Lokasi belum ditentukan';
  }

  function renderEvents() {
    const track = $('event-carousel');
    const previous = $('event-carousel-prev');
    const next = $('event-carousel-next');
    if (!track || !previous || !next) return;
    previous.hidden = events.length <= 1;
    next.hidden = events.length <= 1;

    if (!events.length) {
      track.innerHTML = '<div class="event-empty-state"><span class="feature-icon" aria-hidden="true">RA</span>' +
        '<h3>Belum ada event</h3><p>Event yang tersedia untuk publik akan tampil di sini.</p></div>';
      return;
    }

    track.innerHTML = events.map(function (event) {
      const code = String(event.kodeEvent || '').trim();
      const name = String(event.namaEvent || code || 'Event');
      const image = safeImageUrl(event.pamfletUrl);
      const poster = image
        ? '<img src="' + esc(image) + '" alt="Pamflet ' + esc(name) + '" loading="lazy">'
        : '<span class="poster-placeholder" aria-hidden="true">' + esc(initials(name)) + '</span>';
      const href = 'event.html?event=' + encodeURIComponent(code);
      return '<a class="poster-card" href="' + esc(href) + '">' +
        '<span class="poster-media">' + poster +
          '<span class="badge-status ' + statusClass(event.status) + '">' + esc(statusLabel(event.status)) + '</span>' +
        '</span><span class="poster-content">' +
          '<span class="poster-title">' + esc(name) + '</span>' +
          '<span class="poster-meta">' + ICON_CALENDAR + '<span>' + esc(dateRange(event)) + '</span></span>' +
          '<span class="poster-meta">' + ICON_BUILDING + '<span>' + esc(event.penanggungjawab || event.instansi || 'Penyelenggara belum ditentukan') + '</span></span>' +
          '<span class="poster-meta">' + ICON_PIN + '<span>' + esc(locationLabel(event)) + '</span></span>' +
        '</span></a>';
    }).join('');
  }

  function showMessage(message) {
    if (global.Swal && typeof global.Swal.fire === 'function') {
      global.Swal.fire({ icon: 'info', text: message, confirmButtonText: 'Tutup' });
    } else {
      global.alert(message);
    }
  }

  function bindPackageButtons() {
    document.querySelectorAll('.package-contact').forEach(function (button) {
      button.addEventListener('click', function () {
        const configured = String((global.RekapConfig && global.RekapConfig.KONTAK_ADMIN_WA) || '').trim();
        const number = configured.replace(/[^\d]/g, '');
        if (!number) {
          showMessage('Kontak admin belum diatur');
          return;
        }
        global.open('https://wa.me/' + encodeURIComponent(number), '_blank', 'noopener');
      });
    });
  }

  function setActiveSection(id) {
    document.querySelectorAll('#cover-nav .pill-nav-item').forEach(function (link) {
      const active = link.getAttribute('href') === '#' + id;
      link.classList.toggle('active', active);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
  }

  function bindNavigation() {
    const nav = $('cover-nav');
    if (!nav) return;
    nav.addEventListener('click', function (event) {
      const link = event.target.closest ? event.target.closest('a[href^="#"]') : null;
      if (!link) return;
      const target = document.querySelector(link.getAttribute('href'));
      if (!target) return;
      event.preventDefault();
      const reducedMotion = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
      target.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
      setActiveSection(target.id);
      global.history.replaceState(null, '', '#' + target.id);
    });

    if ('IntersectionObserver' in global) {
      sectionObserver = new IntersectionObserver(function (entries) {
        const visible = entries.filter(function (entry) { return entry.isIntersecting; })
          .sort(function (a, b) { return b.intersectionRatio - a.intersectionRatio; })[0];
        if (visible) setActiveSection(visible.target.id);
      }, { rootMargin: '-24% 0px -58% 0px', threshold: [0, 0.1, 0.4, 0.7] });
      ['hero', 'event', 'ticketing', 'voting', 'paket'].forEach(function (id) {
        const section = $(id);
        if (section) sectionObserver.observe(section);
      });
    }
  }

  async function fetchEvents() {
    if (fetching) {
      refreshPending = true;
      return;
    }
    if (global.navigator && global.navigator.onLine === false) return;
    if (!global.RekapApi || typeof global.RekapApi.get !== 'function') return;

    fetching = true;
    try {
      const result = await global.RekapApi.get('listEvents');
      if (result && result.ok && result.data) {
        events = Array.isArray(result.data.events) ? result.data.events : [];
        renderEvents();
        if (global.RekapDB && typeof global.RekapDB.cacheSet === 'function') {
          global.RekapDB.cacheSet(CACHE_KEY, { events: events }).catch(function () {});
        }
      }
    } finally {
      fetching = false;
      if (refreshPending) {
        refreshPending = false;
        fetchEvents();
      }
    }
  }

  function openLoginModal() {
    const overlay = $('panel-login');
    const errorBox = $('login-error');
    const eventCode = $('login-kode');
    if (errorBox) errorBox.hidden = true;
    overlay.classList.add('open');
    const focusTarget = eventCode && eventCode.value ? $('login-username') : eventCode;
    if (focusTarget) focusTarget.focus();
  }

  function closeLoginModal() {
    $('panel-login').classList.remove('open');
  }

  async function handleLoginSubmit(event) {
    event.preventDefault();
    const errorBox = $('login-error');
    const button = $('btn-login-submit');
    errorBox.hidden = true;

    const kodeEvent = $('login-kode').value.trim();
    const username = $('login-username').value.trim();
    const pin = $('login-pin').value.trim();
    if (!username || !pin) {
      errorBox.textContent = 'Username dan PIN wajib diisi. Kode Event hanya diperlukan untuk Juri.';
      errorBox.hidden = false;
      return;
    }

    button.disabled = true;
    button.textContent = 'Memeriksa…';
    try {
      const result = await global.RekapAuth.login({
        kodeEvent: kodeEvent,
        username: username,
        pin: pin
      });
      if (!result.ok) {
        errorBox.textContent = result.error || 'Login ditolak.';
        errorBox.hidden = false;
        return;
      }
      closeLoginModal();
      global.RekapAuth.routeByRole(result.data);
    } finally {
      button.disabled = false;
      button.textContent = 'Masuk';
    }
  }

  function bindLogin() {
    ['btn-login-desktop', 'btn-login-floating', 'btn-login-hero'].forEach(function (id) {
      const button = $(id);
      if (button) button.addEventListener('click', openLoginModal);
    });
    $('btn-login-close').addEventListener('click', closeLoginModal);
    $('panel-login').addEventListener('click', function (event) {
      if (event.target === $('panel-login')) closeLoginModal();
    });
    $('form-login').addEventListener('submit', handleLoginSubmit);
  }

  function bindCarousel() {
    $('event-carousel-prev').addEventListener('click', function () {
      const track = $('event-carousel');
      const reduce = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
      track.scrollBy({ left: -Math.max(240, track.clientWidth * 0.8), behavior: reduce ? 'auto' : 'smooth' });
    });
    $('event-carousel-next').addEventListener('click', function () {
      const track = $('event-carousel');
      const reduce = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
      track.scrollBy({ left: Math.max(240, track.clientWidth * 0.8), behavior: reduce ? 'auto' : 'smooth' });
    });
  }

  async function init() {
    const queryEvent = String(new URLSearchParams(global.location.search).get('event') || '').trim();
    if (queryEvent) {
      global.location.replace('event.html?event=' + encodeURIComponent(queryEvent));
      return;
    }
    if (global.RekapConfig && typeof global.RekapConfig.applyBrandImages === 'function') {
      global.RekapConfig.applyBrandImages();
    }
    bindNavigation();
    bindLogin();
    bindCarousel();
    bindPackageButtons();

    if (global.RekapDB && typeof global.RekapDB.cacheGet === 'function') {
      try {
        const cached = await global.RekapDB.cacheGet(CACHE_KEY);
        if (cached && Array.isArray(cached.events)) {
          events = cached.events;
          renderEvents();
        }
      } catch (error) {
        // Cache tidak tersedia; halaman tetap dapat menampilkan event saat jaringan pulih.
      }
    }

    await fetchEvents();
    pollTimer = global.setInterval(function () {
      if (document.hidden || !global.navigator.onLine) return;
      fetchEvents();
    }, 30000);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) fetchEvents();
    });
    global.addEventListener('online', fetchEvents);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);

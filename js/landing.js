// Pengendali Halaman 1 Landing Publik (index.html): daftar event publik, linimasa adaptif, tabel peserta/klasemen, polling hemat, dan modal login satu pintu.
(function (global) {
  'use strict';

  const POLL_INTERVAL_MS = 30000;
  const CACHE_KEY = 'landing:public:v1';

  const state = {
    events: [],
    selectedKode: '',
    detail: null,
    jenjang: 'SEMUA',
    pollTimer: null,
    isFetching: false
  };

  function $(id) {
    return document.getElementById(id);
  }

  function esc(val) {
    return String(val == null ? '' : val).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function showBanner(msg, type) {
    const el = $('landing-banner');
    if (!el) return;
    el.hidden = false;
    el.className = 'banner ' + (type || '');
    el.textContent = msg;
  }

  function hideBanner() {
    const el = $('landing-banner');
    if (el) el.hidden = true;
  }

  function statusBadgeClass(status) {
    const s = String(status || '').trim().toUpperCase();
    if (s === 'AKTIF' || s === 'BERLANGSUNG' || s === 'SELESAI' || s === 'PENILAIAN SELESAI' || s === 'HASIL DISAHKAN') return 'badge-emerald';
    if (s === 'FREEZE' || s === 'DIARSIPKAN') return 'badge-coral';
    return 'badge-amber';
  }

  function formatTanggalIndo(isoDate) {
    const raw = String(isoDate || '').trim();
    if (!raw) return '-';
    const parts = raw.split('-');
    if (parts.length !== 3) return raw;
    const bulan = [
      'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
      'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
    ];
    const mIdx = Number(parts[1]) - 1;
    if (!bulan[mIdx]) return raw;
    return Number(parts[2]) + ' ' + bulan[mIdx] + ' ' + parts[0];
  }

  function todayIsoLocal() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function computeTimeline(detail, pesertaList) {
    const total = pesertaList.length;
    const tampil = pesertaList.filter(function (p) { return Boolean(p.sudahTampil); }).length;
    const eventDate = String((detail && detail.tanggal) || '').trim();
    const today = todayIsoLocal();
    const statusUp = String((detail && detail.status) || '').trim().toUpperCase();

    if (tampil > 0 || statusUp === 'BERLANGSUNG' || statusUp === 'SELESAI') {
      const pct = total > 0 ? Math.min(100, Math.round((tampil / total) * 100)) : 0;
      return {
        mode: 'progress',
        label: 'Sudah Tampil: ' + tampil + ' dari ' + total + ' Pasukan',
        sub: pct + '% selesai',
        pct: pct
      };
    }

    if (/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) {
      if (today < eventDate) {
        const diffDays = Math.ceil((new Date(eventDate + 'T00:00:00') - new Date(today + 'T00:00:00')) / 86400000);
        return {
          mode: 'countdown',
          label: diffDays + ' Hari Lagi',
          sub: total + ' Pasukan Terdaftar',
          pct: 0
        };
      }
      if (today === eventDate) {
        return {
          mode: 'today',
          label: 'Hari-H • Segera Dimulai',
          sub: total + ' Pasukan Terdaftar',
          pct: 0
        };
      }
    }

    return {
      mode: 'idle',
      label: detail && detail.namaEvent ? 'Persiapan Event' : 'Menunggu Event Aktif',
      sub: total + ' Pasukan Terdaftar',
      pct: 0
    };
  }

  function renderEventSelector() {
    const sel = $('event-selector');
    if (!sel) return;
    if (state.events.length <= 1) {
      sel.hidden = true;
      sel.innerHTML = '';
      return;
    }
    sel.hidden = false;
    sel.innerHTML = state.events.map(function (ev) {
      const selected = ev.kodeEvent === state.selectedKode ? ' selected' : '';
      return '<option value="' + esc(ev.kodeEvent) + '"' + selected + '>' + esc(ev.namaEvent || ev.kodeEvent) + '</option>';
    }).join('');
  }

  function renderHero() {
    const d = state.detail;
    if (!d) {
      $('hero-event-name').textContent = 'Belum Ada Event Terdaftar';
      $('hero-status').className = 'badge badge-amber';
      $('hero-status').textContent = 'Kosong';
      $('hero-instansi').textContent = '-';
      $('hero-pj').textContent = '-';
      $('hero-venue').textContent = '-';
      $('hero-tanggal').textContent = '-';
      $('hero-org-logo').hidden = true;
      $('topbar-org-logo').hidden = true;
      $('hero-org-fallback').hidden = false;
      $('hero-org-fallback').textContent = 'RA';
      $('hero-pamflet').hidden = true;
      $('hero-pamflet-empty').hidden = false;
      return;
    }

    $('hero-event-name').textContent = d.namaEvent || d.kodeEvent;
    $('hero-status').className = 'badge ' + statusBadgeClass(d.status);
    $('hero-status').textContent = d.status || 'Draft';
    $('hero-instansi').textContent = d.instansi || '-';
    $('hero-pj').textContent = d.penanggungjawab || '-';
    $('hero-venue').textContent = d.venue || 'Belum ditentukan';
    $('hero-tanggal').textContent = formatTanggalIndo(d.tanggal);

    const orgLogo = $('hero-org-logo');
    const orgFallback = $('hero-org-fallback');
    const topLogo = $('topbar-org-logo');
    if (d.logoUrl) {
      orgLogo.src = d.logoUrl;
      orgLogo.hidden = false;
      orgFallback.hidden = true;
      topLogo.src = d.logoUrl;
      topLogo.hidden = false;
    } else {
      orgLogo.hidden = true;
      topLogo.hidden = true;
      orgFallback.hidden = false;
      const initials = String(d.instansi || d.namaEvent || 'RA')
        .split(/\s+/)
        .slice(0, 2)
        .map(function (w) { return w.charAt(0).toUpperCase(); })
        .join('') || 'RA';
      orgFallback.textContent = initials;
    }

    const pamfletImg = $('hero-pamflet');
    const pamfletEmpty = $('hero-pamflet-empty');
    if (d.pamfletUrl) {
      pamfletImg.src = d.pamfletUrl;
      pamfletImg.hidden = false;
      pamfletEmpty.hidden = true;
    } else {
      pamfletImg.hidden = true;
      pamfletEmpty.hidden = false;
    }
  }

  function filterByJenjang(items) {
    if (state.jenjang === 'SEMUA') return items;
    return items.filter(function (item) {
      return String(item.jenjang || '').trim() === state.jenjang;
    });
  }

  function renderTimelineAndTables() {
    const d = state.detail || {};
    const allPeserta = Array.isArray(d.peserta) ? d.peserta : [];
    const filteredPeserta = filterByJenjang(allPeserta);

    const tl = computeTimeline(d, filteredPeserta);
    $('timeline-label').textContent = tl.label;
    $('timeline-sub').textContent = tl.sub;
    const pWrap = $('timeline-progress-wrap');
    const pBar = $('timeline-progress-bar');
    if (tl.mode === 'progress') {
      pWrap.hidden = false;
      pBar.style.width = tl.pct + '%';
    } else {
      pWrap.hidden = true;
      pBar.style.width = '0%';
    }

    // Tabel Peserta
    $('peserta-count').textContent = filteredPeserta.length + ' Pasukan';
    const pBody = $('peserta-tbody');
    if (!filteredPeserta.length) {
      pBody.innerHTML = '<tr><td colspan="5" class="empty">Belum ada peserta pada divisi jenjang ini.</td></tr>';
    } else {
      pBody.innerHTML = filteredPeserta.map(function (p) {
        const stCls = p.sudahTampil ? 'badge-emerald' : 'badge-amber';
        return '<tr>' +
          '<td class="sticky-left"><b>' + esc(p.noTampil) + '</b></td>' +
          '<td><span class="badge badge-steel">' + esc(p.jenjang || '-') + '</span></td>' +
          '<td>' + esc(p.namaTim || '-') + '</td>' +
          '<td>' + esc(p.asalSekolah || '-') + '</td>' +
          '<td><span class="badge ' + stCls + '">' + esc(p.status || 'Terdaftar') + '</span></td>' +
          '</tr>';
      }).join('');
    }

    // Klasemen Sementara & Saklar Freeze
    const jenLabel = state.jenjang === 'SEMUA' ? 'Semua Jenjang' : state.jenjang;
    $('klasemen-meta').textContent = jenLabel;
    const isFrozen = Boolean(d.freeze) || String(d.status || '').trim().toUpperCase() === 'FREEZE';
    $('klasemen-freeze-msg').hidden = !isFrozen;
    $('klasemen-wrap').hidden = isFrozen;

    if (!isFrozen) {
      const kList = filterByJenjang(Array.isArray(d.klasemen) ? d.klasemen : []);
      const kBody = $('klasemen-tbody');
      if (!kList.length) {
        kBody.innerHTML = '<tr><td colspan="5" class="empty">Belum ada nilai klasemen yang dipublikasikan.</td></tr>';
      } else {
        kBody.innerHTML = kList.map(function (row) {
          return '<tr>' +
            '<td class="sticky-left"><b>#' + esc(row.peringkat) + '</b></td>' +
            '<td>' + esc(row.noTampil || '-') + '</td>' +
            '<td><span class="badge badge-steel">' + esc(row.jenjang || '-') + '</span></td>' +
            '<td>' + esc(row.namaTim || '-') + '</td>' +
            '<td><b>' + esc(row.totalNilai) + '</b></td>' +
            '</tr>';
        }).join('');
      }
    }
  }

  function renderAll() {
    renderEventSelector();
    renderHero();
    renderTimelineAndTables();
  }

  function applyPayload(data) {
    const payload = data || {};
    state.events = Array.isArray(payload.events) ? payload.events : [];
    state.detail = payload.selected || null;
    if (state.detail && state.detail.kodeEvent) {
      state.selectedKode = state.detail.kodeEvent;
    } else if (!state.selectedKode && state.events.length) {
      state.selectedKode = state.events[0].kodeEvent;
    }
    renderAll();
  }

  async function fetchPublicData(kodeOverride) {
    if (state.isFetching) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (!global.RekapApi) return;

    state.isFetching = true;
    try {
      const targetKode = kodeOverride !== undefined ? kodeOverride : state.selectedKode;
      const params = targetKode ? { kodeEvent: targetKode } : {};
      const res = await global.RekapApi.get('listEvents', params);

      if (res && res.ok && res.data) {
        hideBanner();
        applyPayload(res.data);
        if (global.RekapDB && typeof global.RekapDB.cacheSet === 'function') {
          global.RekapDB.cacheSet(CACHE_KEY, res.data).catch(function () {});
        }
      } else if (!state.detail && res && res.error) {
        showBanner(res.error, 'warning');
      }
    } finally {
      state.isFetching = false;
    }
  }

  function stopPolling() {
    if (state.pollTimer !== null) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  }

  function startPolling() {
    stopPolling();
    if (typeof document !== 'undefined' && document.hidden) return;
    state.pollTimer = setInterval(function () {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchPublicData();
    }, POLL_INTERVAL_MS);
  }

  function openLoginModal() {
    const overlay = $('panel-login');
    const errBox = $('login-error');
    const kodeInput = $('login-kode');
    if (errBox) errBox.hidden = true;
    if (kodeInput && !kodeInput.value && state.selectedKode) {
      kodeInput.value = state.selectedKode;
    }
    overlay.classList.add('open');
    const focusTarget = (kodeInput && kodeInput.value) ? $('login-username') : kodeInput;
    if (focusTarget) focusTarget.focus();
  }

  function closeLoginModal() {
    $('panel-login').classList.remove('open');
  }

  async function handleLoginSubmit(ev) {
    ev.preventDefault();
    const errBox = $('login-error');
    const btn = $('btn-login-submit');
    errBox.hidden = true;

    const kodeEvent = $('login-kode').value.trim();
    const username = $('login-username').value.trim();
    const pin = $('login-pin').value.trim();

    if (!kodeEvent || !username || !pin) {
      errBox.textContent = 'Kode Event, Username, dan PIN wajib diisi.';
      errBox.hidden = false;
      return;
    }

    btn.disabled = true;
    btn.textContent = 'Memeriksa…';
    try {
      const res = await global.RekapAuth.login({
        kodeEvent: kodeEvent,
        username: username,
        pin: pin
      });
      if (!res.ok) {
        errBox.textContent = res.error || 'Login ditolak.';
        errBox.hidden = false;
        return;
      }
      closeLoginModal();
      global.RekapAuth.routeByRole(res.data);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Masuk';
    }
  }

  function bindEvents() {
    $('btn-login-desktop').addEventListener('click', openLoginModal);
    $('btn-login-floating').addEventListener('click', openLoginModal);
    $('btn-login-close').addEventListener('click', closeLoginModal);

    $('panel-login').addEventListener('click', function (ev) {
      if (ev.target === $('panel-login')) closeLoginModal();
    });

    $('form-login').addEventListener('submit', handleLoginSubmit);

    $('event-selector').addEventListener('change', function (ev) {
      state.selectedKode = ev.target.value;
      fetchPublicData(state.selectedKode);
    });

    $('jenjang-filter').addEventListener('click', function (ev) {
      const btn = ev.target.closest ? ev.target.closest('[data-jenjang]') : null;
      if (!btn) return;
      state.jenjang = btn.getAttribute('data-jenjang') || 'SEMUA';
      document.querySelectorAll('#jenjang-filter .tab').forEach(function (t) {
        t.classList.toggle('active', t === btn);
      });
      renderTimelineAndTables();
    });

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', function () {
        if (document.hidden) {
          stopPolling();
        } else {
          fetchPublicData();
          startPolling();
        }
      });
    }

    if (typeof global.addEventListener === 'function') {
      global.addEventListener('online', function () {
        hideBanner();
        fetchPublicData();
      });
    }
  }

  async function init() {
    if (global.RekapConfig && typeof global.RekapConfig.applyBrandImages === 'function') {
      global.RekapConfig.applyBrandImages();
    }

    const params = new URLSearchParams(global.location ? global.location.search : '');
    if (params.get('event')) state.selectedKode = params.get('event').trim();

    bindEvents();

    if (global.RekapDB && typeof global.RekapDB.cacheGet === 'function') {
      try {
        const cached = await global.RekapDB.cacheGet(CACHE_KEY);
        if (cached && cached.events) applyPayload(cached);
      } catch (e) { }
    }

    await fetchPublicData();
    startPolling();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);

// Halaman event publik: membaca action listEvents dan merender hanya data publik.
(function (global) {
  'use strict';

  const GRADE_OPTIONS = ['SD/MI', 'SMP/MTs', 'SMA/SMK/MA', 'Purna/Umum'];
  const POLL_INTERVAL_MS = 30000;
  const query = new URLSearchParams(global.location.search);
  const kodeEvent = String(query.get('event') || '').trim();
  const state = { detail: null, jenjang: 'SEMUA', busy: false };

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
    if (parts.length !== 3) return raw || 'Belum ditentukan';
    const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
      'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    const month = months[Number(parts[1]) - 1];
    return month ? Number(parts[2]) + ' ' + month + ' ' + parts[0] : raw;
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

  function activeGrades(detail) {
    const declared = String((detail && detail.jenjangAktif) || '').split(',')
      .map(function (grade) { return grade.trim(); })
      .filter(function (grade, index, list) {
        return GRADE_OPTIONS.indexOf(grade) !== -1 && list.indexOf(grade) === index;
      });
    if (declared.length) return declared;
    const participants = Array.isArray(detail && detail.peserta) ? detail.peserta : [];
    return GRADE_OPTIONS.filter(function (grade) {
      return participants.some(function (participant) { return String(participant.jenjang || '').trim() === grade; });
    });
  }

  function filtered(items) {
    if (state.jenjang === 'SEMUA') return items;
    return items.filter(function (item) { return String(item.jenjang || '').trim() === state.jenjang; });
  }

  function localToday() {
    const now = new Date();
    return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' +
      String(now.getDate()).padStart(2, '0');
  }

  function timeline(detail, participants) {
    const total = participants.length;
    const performed = participants.filter(function (item) { return Boolean(item.sudahTampil); }).length;
    const status = String(detail.status || '').trim().toUpperCase();
    const date = String(detail.tanggalMulai || detail.tanggal || '').trim();
    if (performed || status === 'BERLANGSUNG' || status === 'SELESAI' || status === 'PENILAIAN SELESAI') {
      const percent = total ? Math.min(100, Math.round(performed / total * 100)) : 0;
      return { mode: 'progress', label: 'Sudah Tampil: ' + performed + ' dari ' + total + ' Pasukan', sub: percent + '% selesai', percent: percent };
    }
    const today = localToday();
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      if (today < date) {
        const days = Math.ceil((new Date(date + 'T00:00:00') - new Date(today + 'T00:00:00')) / 86400000);
        return { mode: 'countdown', label: days + ' Hari Lagi', sub: total + ' Pasukan Terdaftar', percent: 0 };
      }
      if (today === date) {
        return { mode: 'today', label: 'Hari-H • Segera Dimulai', sub: total + ' Pasukan Terdaftar', percent: 0 };
      }
    }
    return { mode: 'idle', label: detail.namaEvent ? 'Persiapan Event' : 'Menunggu Event', sub: total + ' Pasukan Terdaftar', percent: 0 };
  }

  function setImage(imageId, fallbackId, url) {
    const image = $(imageId);
    const fallback = $(fallbackId);
    const safe = safeImageUrl(url);
    image.hidden = !safe;
    fallback.hidden = Boolean(safe);
    if (safe) image.src = safe;
    else image.removeAttribute('src');
  }

  function renderIdentity(detail) {
    $('event-name').textContent = detail.namaEvent || detail.kodeEvent;
    $('event-status').className = 'badge-status ' + statusClass(detail.status);
    $('event-status').textContent = statusLabel(detail.status);
    $('event-instansi').textContent = detail.instansi || '-';
    $('event-pj').textContent = detail.penanggungjawab || '-';
    $('event-venue').textContent = detail.venue || 'Belum ditentukan';
    $('event-location').textContent = [detail.lokasi, detail.kabupatenKota, detail.provinsi].filter(Boolean).join(', ') || '-';
    $('event-tier').textContent = detail.tingkatanEvent || 'Belum ditentukan';
    $('event-start-date').textContent = formatDate(detail.tanggalMulai || detail.tanggal);
    $('event-end-date').textContent = formatDate(detail.tanggalSelesai);
    $('event-org-fallback').textContent = initials(detail.instansi || detail.namaEvent);
    setImage('event-org-logo', 'event-org-fallback', detail.logoUrl);
    setImage('event-pamflet', 'event-pamflet-empty', detail.pamfletUrl);
  }

  function renderGrades(detail) {
    const grades = activeGrades(detail);
    if (grades.indexOf(state.jenjang) === -1) state.jenjang = 'SEMUA';
    const options = ['SEMUA'].concat(grades);
    $('event-grade-filter').innerHTML = options.map(function (grade) {
      const active = grade === state.jenjang;
      return '<button type="button" class="tab' + (active ? ' active' : '') +
        '" data-jenjang="' + esc(grade) + '" aria-pressed="' + active + '">' +
        esc(grade === 'SEMUA' ? 'Semua Jenjang' : grade) + '</button>';
    }).join('');
    $('event-grade-empty').hidden = grades.length > 0;
  }

  function renderTables(detail) {
    const participants = filtered(Array.isArray(detail.peserta) ? detail.peserta : []);
    const standings = filtered(Array.isArray(detail.klasemen) ? detail.klasemen : []);
    const progress = timeline(detail, participants);
    $('event-participant-count').textContent = participants.length + ' Pasukan';
    $('event-participants-count').textContent = participants.length + ' Pasukan';
    $('event-timeline-label').textContent = progress.label;
    $('event-timeline-sub').textContent = progress.sub;
    $('event-progress-wrap').hidden = progress.mode !== 'progress';
    $('event-progress-bar').style.width = progress.percent + '%';

    $('event-participants-body').innerHTML = participants.length
      ? participants.map(function (participant) {
        const badge = participant.sudahTampil ? 'badge-emerald' : 'badge-amber';
        return '<tr><td class="sticky-left"><b>' + esc(participant.noTampil) + '</b></td>' +
          '<td><span class="badge badge-steel">' + esc(participant.jenjang || '-') + '</span></td>' +
          '<td>' + esc(participant.namaTim || '-') + '</td><td>' +
          esc(participant.namaTampil || (participant.asalSekolah || '') +
            (participant.regu ? ' (' + participant.regu + ')' : '') || '-') + '</td>' +
          '<td><span class="badge ' + badge + '">' + esc(participant.status || 'Terdaftar') + '</span></td></tr>';
      }).join('')
      : '<tr><td colspan="5" class="empty">Belum ada peserta pada jenjang ini.</td></tr>';

    const freeze = Boolean(detail.freeze) || String(detail.status || '').toUpperCase() === 'FREEZE';
    $('event-freeze-message').hidden = !freeze;
    $('event-standings-wrap').hidden = freeze;
    $('event-standings-meta').textContent = state.jenjang === 'SEMUA' ? 'Semua Jenjang' : state.jenjang;
    if (!freeze) {
      $('event-standings-body').innerHTML = standings.length
        ? standings.map(function (row) {
          return '<tr><td class="sticky-left"><b>#' + esc(row.peringkat) + '</b></td>' +
            '<td>' + esc(row.noTampil || '-') + '</td>' +
            '<td><span class="badge badge-steel">' + esc(row.jenjang || '-') + '</span></td>' +
            '<td>' + esc(row.namaTim || '-') + '</td><td><b>' + esc(row.totalNilai) + '</b></td></tr>';
        }).join('')
        : '<tr><td colspan="5" class="empty">Belum ada nilai klasemen yang dipublikasikan.</td></tr>';
    }
  }

  function showDetail(detail) {
    state.detail = detail;
    $('event-not-found').hidden = true;
    $('event-public-content').hidden = false;
    renderIdentity(detail);
    renderGrades(detail);
    renderTables(detail);
  }

  function showNotFound(message) {
    $('event-public-content').hidden = true;
    $('event-not-found').hidden = false;
    $('event-not-found-message').textContent = message ||
      'Periksa kembali tautan event atau pilih event dari halaman utama.';
  }

  async function fetchDetail() {
    if (state.busy || !kodeEvent || (global.navigator && global.navigator.onLine === false)) return;
    state.busy = true;
    try {
      const result = await global.RekapApi.get('listEvents', { kodeEvent: kodeEvent });
      if (result && result.ok && result.data) {
        const selected = result.data.selected;
        if (!selected || String(selected.kodeEvent || '').toUpperCase() !== kodeEvent.toUpperCase()) {
          if (!state.detail) showNotFound('Kode event tidak ditemukan. Pilih event lain dari halaman utama.');
          return;
        }
        showDetail(selected);
      } else if (!state.detail) {
        showNotFound((result && result.error) || 'Informasi event gagal dimuat.');
      }
    } finally {
      state.busy = false;
    }
  }

  function bindGradeFilter() {
    $('event-grade-filter').addEventListener('click', function (event) {
      const button = event.target.closest ? event.target.closest('[data-jenjang]') : null;
      if (!button || !state.detail) return;
      state.jenjang = button.getAttribute('data-jenjang') || 'SEMUA';
      renderGrades(state.detail);
      renderTables(state.detail);
    });
  }

  async function init() {
    if (global.RekapConfig && typeof global.RekapConfig.applyBrandImages === 'function') {
      global.RekapConfig.applyBrandImages();
    }
    bindGradeFilter();
    if (!kodeEvent) {
      showNotFound('Tautan ini belum menyertakan kode event.');
      return;
    }
    await fetchDetail();
    global.setInterval(function () {
      if (!document.hidden && global.navigator.onLine) fetchDetail();
    }, POLL_INTERVAL_MS);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) fetchDetail();
    });
    global.addEventListener('online', fetchDetail);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);

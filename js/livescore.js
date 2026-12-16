// Renderer Live Score publik berbasis konfigurasi parameter pada tautan.
(function (global) {
  'use strict';

  const root = document.getElementById('ls-root');
  if (!root) return;

  const POLL_INTERVAL_MS = 30000;
  const BRAND_LOGO_PATH = 'img/Salinan%20LOGO%20REKAPANDALAN.png';
  const params = new URLSearchParams(global.location.search);
  const eventCode = String(params.get('event') || params.get('kodeEvent') || '').trim();
  const grade = String(params.get('jenjang') || '').trim();
  const columns = String(params.get('kolom') || '').split(',').filter(Boolean);
  const order = params.get('urutan') === 'nomor' ? 'nomor' : 'peringkat';
  let pollTimer = null;
  let resizeTimer = null;
  let inFlight = false;
  let frozen = false;
  let previousRanks = null;
  let currentView = null;
  let lastUpdated = null;

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function imageUrl(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    try {
      const url = new URL(raw, global.location.href);
      return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
    } catch (error) {
      return '';
    }
  }

  function stopPolling() {
    if (pollTimer !== null) global.clearTimeout(pollTimer);
    pollTimer = null;
  }

  function schedulePoll() {
    stopPolling();
    if (frozen || document.hidden) return;
    pollTimer = global.setTimeout(function () { load(); }, POLL_INTERVAL_MS);
  }

  function attachRetry(forceAfterFreeze) {
    const button = root.querySelector('[data-ls-retry]');
    if (button) button.addEventListener('click', function () { load(forceAfterFreeze); });
  }

  function renderMessage(title, text, isError, buttonText, forceAfterFreeze) {
    root.innerHTML = '<section class="ls-state' + (isError ? ' is-error' : '') + '">' +
      '<h1>' + esc(title) + '</h1><p>' + esc(text) + '</p>' +
      (buttonText ? '<button type="button" data-ls-retry>' + esc(buttonText) + '</button>' : '') +
      '</section>';
    attachRetry(Boolean(forceAfterFreeze));
  }

  function markMovements(view) {
    const nextRanks = new Map();
    const rows = view.rows.map(function (row) {
      const teamNo = String(row.team.no || row.team.teamId || '');
      let movement = 0;
      if (row.rank !== null && row.rank !== undefined) {
        const hasOldRank = previousRanks && previousRanks.has(teamNo);
        const oldRank = hasOldRank ? previousRanks.get(teamNo) : null;
        if (hasOldRank && oldRank !== row.rank) movement = oldRank - row.rank;
        nextRanks.set(teamNo, row.rank);
      }
      return Object.assign({}, row, { movement: movement });
    });
    previousRanks = nextRanks;
    return Object.assign({}, view, { rows: rows });
  }

  function updateBoardSizing() {
    const board = root.querySelector('[data-ls-board]');
    if (!board) return;
    const columnsPerRow = global.matchMedia('(max-width: 700px)').matches ? 1 : 2;
    const rowCount = Math.max(1, Math.ceil(board.children.length / columnsPerRow));
    board.style.setProperty('--ls-column-count', String(columnsPerRow));
    board.style.setProperty('--ls-row-count', String(rowCount));
    board.style.setProperty('--ls-value-columns', String(Math.max(1, Math.min(4,
      currentView ? currentView.columns.length : 1))));

    const rowHeight = board.clientHeight / rowCount;
    const valueSize = Math.max(9, Math.min(40, rowHeight * (columnsPerRow === 1 ? 0.28 : 0.3)));
    const labelSize = Math.max(8, Math.min(18, rowHeight * 0.14));
    const cardPadding = Math.max(3, Math.min(20, rowHeight * 0.08));
    board.style.setProperty('--ls-value-size', valueSize + 'px');
    board.style.setProperty('--ls-label-size', labelSize + 'px');
    board.style.setProperty('--ls-card-padding', cardPadding + 'px');
  }

  function render(view, status) {
    const state = status || {};
    const organizerLogo = imageUrl(view.logoUrl);
    const logo = organizerLogo || BRAND_LOGO_PATH;
    let usingBrandFallback = !organizerLogo;
    const cards = view.rows.map(function (row) {
      const rankClass = row.rank >= 1 && row.rank <= 3 ? ' is-champion-' + row.rank : '';
      const isDq = row.team.dq || String(row.team.status || '').toUpperCase() === 'DQ';
      const values = row.values.map(function (value, index) {
        const column = view.columns[index];
        return '<div class="ls-value" data-column="' + esc(column.id) + '">' +
          '<span class="ls-value-label">' + esc(column.label) + '</span>' +
          '<strong>' + esc(value) + '</strong></div>';
      }).join('');
      let movement = '';
      if (row.movement) {
        const up = row.movement > 0;
        const amount = Math.abs(row.movement);
        movement = '<span class="ls-movement ' + (up ? 'is-up' : 'is-down') +
          '" aria-label="' + (up ? 'Naik ' : 'Turun ') + amount + ' peringkat" title="' +
          (up ? 'Naik ' : 'Turun ') + amount + ' peringkat dibanding pembaruan sebelumnya">' +
          (up ? '▲' : '▼') + amount + '</span>';
      }
      return '<article class="ls-team' + rankClass + (isDq ? ' is-dq' : '') + '" role="listitem">' +
        movement + '<div class="ls-values">' + values + '</div></article>';
    }).join('');
    const updatedText = lastUpdated
      ? 'Diperbarui ' + new Intl.DateTimeFormat('id-ID', {
        hour: '2-digit', minute: '2-digit', second: '2-digit'
      }).format(lastUpdated)
      : 'Menunggu data pertama';
    const stateLabel = state.error ? 'Koneksi terganggu' : state.refreshing ? 'Memperbarui…' : 'Langsung';

    root.innerHTML = '<header class="ls-heading"><div class="ls-brand"><div class="ls-brand-logo">' +
      '<span>RA</span><img data-ls-logo src="' + esc(logo) + '" alt="' +
      esc(organizerLogo ? 'Logo Penyelenggara' : 'Logo Rekap Andalan') + '">' +
      '</div><div class="ls-brand-copy"><p class="ls-kicker">REKAP ANDALAN · LIVE SCORE</p>' +
      '<h1>' + esc(view.eventName || eventCode) + '</h1><p>' +
      esc(view.organizer || 'Instansi penyelenggara') + '</p></div></div>' +
      '<div class="ls-live-state' + (state.error ? ' is-error' : '') + '">' +
      '<span class="ls-live-dot"></span><span>' + esc(stateLabel) + '</span>' +
      '<span class="ls-grade">' + esc(view.jenjang) + '</span></div></header>' +
      '<main class="ls-content"><div class="ls-board" data-ls-board role="list">' +
      (cards || '<p class="ls-empty" role="status">Belum ada data peserta untuk ditampilkan.</p>') +
      '</div></main><footer class="ls-updated"><span>' + esc(updatedText) +
      ' · Pembaruan otomatis setiap 30 detik</span><span class="ls-poll-error" role="status">' +
      esc(state.error || '') + '</span>' +
      (state.error ? '<button type="button" class="ls-retry" data-ls-retry>Coba perbarui</button>' : '') +
      '</footer>';

    const logoImage = root.querySelector('[data-ls-logo]');
    if (logoImage) {
      logoImage.addEventListener('error', function () {
        if (!usingBrandFallback) {
          usingBrandFallback = true;
          logoImage.src = BRAND_LOGO_PATH;
          logoImage.alt = 'Logo Rekap Andalan';
        } else {
          logoImage.remove();
        }
      });
    }
    attachRetry(false);
    updateBoardSizing();
  }

  async function load(forceAfterFreeze) {
    if (inFlight || (frozen && !forceAfterFreeze)) return;
    stopPolling();
    if (!eventCode || !grade) {
      renderMessage('Tautan Live Score tidak lengkap',
        'Parameter event dan jenjang harus tersedia. Buat ulang tautan dari Tab Rekap Juara.', true);
      return;
    }

    const api = global.RekapApi;
    if (!api || typeof api.get !== 'function') {
      renderMessage('Live Score tidak tersedia', 'Modul API belum dimuat.', true, 'Coba Lagi');
      schedulePoll();
      return;
    }

    inFlight = true;
    if (currentView) render(currentView, { refreshing: true });
    try {
      const result = await api.get('getPublicLiveScore', { event: eventCode, jenjang: grade });
      if (result && result.data && result.data.frozen) {
        frozen = true;
        previousRanks = null;
        stopPolling();
        renderMessage('Klasemen sedang dibekukan',
          'Penyelenggara menyembunyikan klasemen publik. Pembaruan otomatis dihentikan.',
          false, 'Periksa kembali', true);
        return;
      }
      if (!result || !result.ok || !result.data) {
        throw new Error(result && result.error ? result.error : 'Periksa koneksi atau tautan event.');
      }

      const module = global.RekapTabRekapJuara;
      if (!module || typeof module.buildLiveView !== 'function') {
        throw new Error('Modul klasemen belum termuat.');
      }
      const ctx = {
        kodeEvent: eventCode,
        jenjang: grade,
        state: { overview: result.data.overview || {}, tabs: result.data.tabs || {} }
      };
      currentView = markMovements(module.buildLiveView(ctx, grade, {
        columns: columns,
        order: order
      }));
      lastUpdated = new Date();
      frozen = false;
      render(currentView);
    } catch (error) {
      if (currentView) {
        render(currentView, { error: error.message || 'Pembaruan data gagal.' });
      } else {
        renderMessage('Live Score gagal dimuat',
          error.message || 'Periksa koneksi atau tautan event.', true, 'Coba Lagi');
      }
    } finally {
      inFlight = false;
      schedulePoll();
    }
  }

  if (global.matchMedia) {
    global.addEventListener('resize', function () {
      if (resizeTimer !== null) global.clearTimeout(resizeTimer);
      resizeTimer = global.setTimeout(function () {
        if (currentView) render(currentView);
      }, 120);
    });
  }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      stopPolling();
    } else if (!frozen) {
      load();
    }
  });
  global.addEventListener('pagehide', stopPolling);
  load();
})(window);

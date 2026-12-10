// Tab 4: pembukaan kunci nilai oleh Super Admin dan layar input khusus Juri.
(function (global) {
  'use strict';

  const juriState = {
    ctx: null,
    panel: null,
    jenjang: '',
    juriSlot: 0,
    teams: [],
    aspects: [],
    rubric: [],
    selectedTeam: '',
    selectedAspect: '',
    filterEmpty: false,
    drafts: Object.create(null),
    localSubmissions: Object.create(null),
    pendingByTeam: Object.create(null),
    serverLocked: Object.create(null),
    localLocked: Object.create(null),
    draftWrites: Object.create(null),
    pendingTransactions: Object.create(null),
    message: '',
    saving: false,
    loadId: 0,
    pollTimer: null,
    claimTimer: null,
    claim: null,
    claimBlockedTeam: '',
    claimOwner: ''
  };

  const tab4State = {
    ctx: null,
    panel: null,
    pollTimer: null,
    clockTimer: null,
    claimTimer: null,
    claim: null,
    editorScores: Object.create(null),
    editorAspect: '',
    editorTeam: '',
    editorSlot: 1,
    timerTeam: '',
    message: ''
  };

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function rowsOf(ctx, tabName) {
    const tab = ctx.state && ctx.state.tabs ? ctx.state.tabs[tabName] : null;
    return tab && Array.isArray(tab.rows) ? tab.rows : [];
  }

  function parseList(value) {
    if (Array.isArray(value)) return value.map(String);
    const text = String(value || '').trim();
    if (!text) return [];
    if (text.charAt(0) === '[') {
      try {
        const parsed = JSON.parse(text);
        return Array.isArray(parsed) ? parsed.map(String) : [];
      } catch (error) {
        return [];
      }
    }
    return text.split(',').map(function (item) { return item.trim(); }).filter(Boolean);
  }

  function gradeKey(value) {
    return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/gi, '');
  }

  function safeTeamNo(value) {
    return String(value || '').trim().replace(/\s+/g, '_').replace(/[:\\/?*\[\]]/g, '-');
  }

  function teamTabName(jenjang, noTampil) {
    return 'TIM_' + gradeKey(jenjang) + '_' + safeTeamNo(noTampil);
  }

  function draftKey(ctx, jenjang, slot, noTampil) {
    return ['juri-draft', ctx.kodeEvent, jenjang, slot, ctx.session.username, noTampil].join(':');
  }

  function submissionKey(ctx, jenjang, slot, noTampil) {
    return ['juri-submission', ctx.kodeEvent, jenjang, slot, noTampil].join(':');
  }

  function parseNumber(value) {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    const text = String(value == null ? '' : value).trim();
    if (!text) return null;
    const normalized = text.replace(/\s/g, '').replace(/\.(?=\d{3}(?:\D|$))/g, '').replace(',', '.');
    const number = Number(normalized);
    return Number.isFinite(number) ? number : null;
  }

  function formatNumber(value) {
    const number = Number(value);
    return Number.isFinite(number)
      ? new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(number)
      : '';
  }

  function isSelectedValue(value, selected) {
    return value !== undefined && value !== null && value !== '' && Number(value) === Number(selected);
  }

  function itemScoreMap(ctx, team) {
    const tab = ctx.state.tabs[teamTabName(juriState.jenjang, team.noTampil)];
    if (!tab || !Array.isArray(tab.rows)) return {};
    const tabHeaders = tab.headers || [];
    const codeIndex = tabHeaders.indexOf('Kode_Aba');
    const nameQueues = Object.create(null);
    juriState.rubric.forEach(function (item) {
      if (!nameQueues[item.name]) nameQueues[item.name] = [];
      nameQueues[item.name].push(item.code);
    });
    const result = {};
    tab.rows.forEach(function (row) {
      const code = codeIndex >= 0 ? String(row[codeIndex] || '').trim() : '';
      const name = String(row[0] || '').trim();
      const itemCode = code || (nameQueues[name] && nameQueues[name].length ? nameQueues[name].shift() : '');
      const value = parseNumber(row[1]);
      if (itemCode && value !== null) result[itemCode] = value;
    });
    return result;
  }

  function assignedTeamLocks(ctx) {
    const lockMap = Object.create(null);
    const roleContext = ctx.state.roleContext || {};
    (roleContext.lockedTeams || []).forEach(function (entry) {
      if (String(entry.jenjang || '') === juriState.jenjang) {
        lockMap[String(entry.noTampil || '')] = true;
      }
    });
    (roleContext.finalizedTeams || []).forEach(function (entry) {
      if (String(entry.jenjang || '') === juriState.jenjang) {
        lockMap[String(entry.noTampil || '')] = true;
      }
    });
    return lockMap;
  }

  function findPendingQueue(ctx, jenjang, teams) {
    const pending = Object.create(null);
    const teamSet = Object.create(null);
    teams.forEach(function (team) { teamSet[team.noTampil] = true; });
    const queue = global.RekapDB && typeof global.RekapDB.getQueue === 'function'
      ? global.RekapDB.getQueue()
      : [];
    queue.forEach(function (entry) {
      const payload = entry.payload || {};
      if (entry.action !== 'submitJuriScores' || payload.kodeEvent !== ctx.kodeEvent ||
          payload.jenjang !== jenjang || !teamSet[String(payload.noTampil || '')]) return;
      const noTampil = String(payload.noTampil);
      pending[noTampil] = entry;
      juriState.pendingTransactions[entry.transaction_id] = noTampil;
      if (!juriState.localSubmissions[noTampil]) {
        const scores = Object.create(null);
        (payload.scores || []).forEach(function (item) { scores[item.itemCode] = Number(item.score); });
        juriState.localSubmissions[noTampil] = { scores: scores, submittedAt: entry.createdAt };
      }
    });
    return pending;
  }

  function setMessage(message, type) {
    juriState.message = message || '';
    const node = juriState.panel && juriState.panel.querySelector('#juri-message');
    if (node) {
      node.textContent = juriState.message;
      node.className = 'juri-message' + (type ? ' ' + type : '');
      node.hidden = !juriState.message;
    }
  }

  function teamDraft(noTampil) {
    if (!juriState.drafts[noTampil]) juriState.drafts[noTampil] = { scores: {} };
    if (!juriState.drafts[noTampil].scores) juriState.drafts[noTampil].scores = {};
    return juriState.drafts[noTampil];
  }

  function scoreFor(noTampil, itemCode) {
    const draft = juriState.drafts[noTampil];
    if (draft && Object.prototype.hasOwnProperty.call(draft.scores, itemCode)) return draft.scores[itemCode];
    const localSubmission = juriState.localSubmissions[noTampil];
    if (localSubmission && localSubmission.scores &&
        Object.prototype.hasOwnProperty.call(localSubmission.scores, itemCode)) {
      return localSubmission.scores[itemCode];
    }
    const team = juriState.teams.find(function (item) { return item.noTampil === noTampil; });
    return team ? team.serverScores[itemCode] : undefined;
  }

  function scoreIsBlank(noTampil, itemCode) {
    const value = scoreFor(noTampil, itemCode);
    return value === undefined || value === null || value === '';
  }

  function teamStatus(noTampil) {
    if (juriState.serverLocked[noTampil]) return { text: 'Terkunci • Terkirim', className: 'badge-emerald' };
    const pending = juriState.pendingByTeam[noTampil];
    if (pending) {
      return pending.status === 'failed'
        ? { text: 'Gagal • Perlu ulang sinkronisasi', className: 'badge-coral' }
        : { text: 'Terkirim lokal • Menunggu sinkronisasi', className: 'badge-amber' };
    }
    if (juriState.localLocked[noTampil]) return { text: 'Terkirim lokal', className: 'badge-amber' };
    const hasScore = juriState.rubric.some(function (item) { return !scoreIsBlank(noTampil, item.code); });
    return hasScore
      ? { text: 'Draf lokal', className: 'badge-amber' }
      : { text: 'Belum dinilai', className: 'badge-steel' };
  }

  function teamIsLocked(noTampil) {
    return Boolean(juriState.serverLocked[noTampil] || juriState.pendingByTeam[noTampil] ||
      juriState.localLocked[noTampil] || juriState.claimBlockedTeam === noTampil);
  }

  async function releaseJuriClaim(claim) {
    if (!claim || !global.RekapApi || typeof global.RekapApi.post !== 'function') return;
    try {
      await global.RekapApi.post('releaseRekapInput', {
        kodeEvent: claim.kodeEvent,
        jenjang: claim.jenjang,
        noTampil: claim.noTampil,
        juriSlot: claim.juriSlot,
        claimToken: claim.token
      });
    } catch (error) {
      setMessage('Claim akan kedaluwarsa otomatis; pelepasan gagal: ' +
        (error.message || 'koneksi gagal.'), 'warning');
    }
  }

  async function claimJuriTeam(ctx, noTampil) {
    const api = global.RekapApi;
    if (!api || typeof api.post !== 'function' ||
        (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
    const existing = juriState.claim;
    if (existing && existing.noTampil !== noTampil) {
      juriState.claim = null;
      await releaseJuriClaim(existing);
    }
    const result = await api.post('claimRekapInput', {
      kodeEvent: ctx.kodeEvent,
      jenjang: juriState.jenjang,
      noTampil: noTampil,
      juriSlot: juriState.juriSlot
    });
    if (!result || !result.ok) {
      juriState.claimBlockedTeam = '';
      juriState.claimOwner = '';
      setMessage('Claim tidak tersedia; draf lokal tetap dapat dibuat dan server tetap memeriksa benturan saat kirim.',
        'warning');
      return;
    }
    if (!result.data || !result.data.claimed) {
      juriState.claimBlockedTeam = noTampil;
      juriState.claimOwner = result.data && result.data.claim
        ? (result.data.claim.nama || result.data.claim.username)
        : 'pengguna lain';
      setMessage('Sedang diinput oleh ' + juriState.claimOwner + '. Pilih peserta lain atau tunggu claim berakhir.', 'warning');
      return;
    }
    juriState.claimBlockedTeam = '';
    juriState.claimOwner = '';
    juriState.claim = {
      kodeEvent: ctx.kodeEvent,
      jenjang: juriState.jenjang,
      noTampil: noTampil,
      juriSlot: juriState.juriSlot,
      token: result.data.claimToken,
      expiresAt: result.data.expiresAt
    };
  }

  function startJuriClaimRenewal(ctx) {
    if (juriState.claimTimer !== null) global.clearInterval(juriState.claimTimer);
    juriState.claimTimer = global.setInterval(function () {
      if (!juriState.selectedTeam || !juriState.ctx || juriState.ctx !== ctx) return;
      claimJuriTeam(ctx, juriState.selectedTeam).catch(function () {});
    }, 30000);
  }

  function teamTotal(noTampil) {
    return juriState.rubric.reduce(function (sum, item) {
      const value = scoreFor(noTampil, item.code);
      return value === undefined || value === null || value === '' ? sum : sum + Number(value);
    }, 0);
  }

  function selectedTeam() {
    return juriState.teams.find(function (team) { return team.noTampil === juriState.selectedTeam; }) || null;
  }

  function selectedAspect() {
    return juriState.aspects.find(function (item) { return item.code === juriState.selectedAspect; }) || null;
  }

  function scoreCard(item, index, editable) {
    const selected = scoreFor(juriState.selectedTeam, item.code);
    const aspect = selectedAspect();
    const isManual = aspect && aspect.type === 'MANUAL';
    const count = Math.min(9, Math.max(5, Math.round(Number(aspect && aspect.columns) || 5)));
    const options = isManual
      ? '<label class="field juri-manual-field"><span>Nilai angka</span><input type="text" inputmode="numeric" pattern="[0-9.]*" class="input juri-manual-score" data-item-code="' +
        esc(item.code) + '" value="' + esc(formatNumber(selected)) + '" aria-label="Nilai ' + esc(item.name) + '"' +
        (editable ? '' : ' disabled') + '></label>'
      : '<div class="juri-score-options" role="group" aria-label="Pilih nilai untuk ' + esc(item.name) + '">' +
        Array.from({ length: count }, function (_, optionIndex) {
          const value = optionIndex + 1;
          const active = isSelectedValue(selected, value);
          return '<button type="button" class="juri-score-pill' + (active ? ' is-selected' : '') +
            '" data-juri-score="' + value + '" data-item-code="' + esc(item.code) + '" aria-pressed="' +
            (active ? 'true' : 'false') + '" aria-label="Nilai ' + value + ' untuk ' + esc(item.name) + '"' +
            (editable ? '' : ' disabled') + '>' + value + '</button>';
        }).join('') + '</div>';
    const criteria = item.note
      ? '<details class="juri-criteria"><summary>(i) Kriteria</summary><p>' + esc(item.note) + '</p></details>'
      : '';
    const isBlank = selected === undefined || selected === null || selected === '';
    return '<article class="juri-score-item' + (isBlank ? ' is-empty' : '') + '" id="juri-item-' + index +
      '" data-juri-item="' + index + '" data-item-code="' + esc(item.code) + '"' +
      (juriState.filterEmpty && !isBlank ? ' hidden' : '') + '>' +
      '<div class="juri-item-heading"><span class="juri-item-number">' + (index + 1) + '</span>' +
        '<div class="juri-item-copy"><h3>' + esc(item.name) + '</h3>' +
          (item.category ? '<span class="hint">' + esc(item.category) + '</span>' : '') + '</div>' +
        criteria +
      '</div>' + options + '</article>';
  }

  function renderJuri(panel, ctx) {
    const team = selectedTeam();
    if (!team) {
      panel.innerHTML = '<div class="card juri-empty"><h2>Layar Penilaian Juri</h2>' +
        '<p class="hint">Belum ada peserta pada jenjang tugas Anda.</p></div>';
      return;
    }
    const aspect = selectedAspect();
    if (!aspect) {
      panel.innerHTML = '<div class="card juri-empty"><h2>Layar Penilaian Juri</h2>' +
        '<p class="hint">Akun Juri belum memiliki aspek penilaian aktif.</p></div>';
      return;
    }
    const teamStatusValue = teamStatus(team.noTampil);
    const editable = !teamIsLocked(team.noTampil);
    const aspectItems = juriState.rubric.filter(function (item) { return item.aspectCode === aspect.code; });
    const allFilled = juriState.rubric.every(function (item) { return !scoreIsBlank(team.noTampil, item.code); });
    const failedPending = Object.keys(juriState.pendingByTeam).some(function (no) {
      return juriState.pendingByTeam[no].status === 'failed';
    });
    const message = juriState.message;
    panel.innerHTML = '<div class="juri-workspace">' +
      '<section class="juri-selection-bar card">' +
        '<label class="field"><span>Nomor urut tampil</span><select class="input" id="juri-team-select">' +
          juriState.teams.map(function (item) {
            const status = teamStatus(item.noTampil);
            return '<option value="' + esc(item.noTampil) + '"' +
              (item.noTampil === team.noTampil ? ' selected' : '') + '>' +
              esc(item.noTampil + ' — ' + (item.school || item.name)) +
              (status.text.indexOf('Terkunci') === 0 || status.text.indexOf('Terkirim') === 0 ? ' (' + status.text + ')' : '') +
            '</option>';
          }).join('') +
        '</select></label>' +
        '<span class="badge ' + teamStatusValue.className + '" id="juri-team-status">' + esc(teamStatusValue.text) + '</span>' +
        (juriState.aspects.length > 1
          ? '<label class="field juri-aspect-picker"><span>Aspek tugas</span><select class="input" id="juri-aspect-select">' +
            juriState.aspects.map(function (item) {
              return '<option value="' + esc(item.code) + '"' + (item.code === aspect.code ? ' selected' : '') + '>' +
                esc(item.name) + '</option>';
            }).join('') + '</select></label>'
          : '<span class="badge badge-steel juri-single-aspect">' + esc(aspect.name) + '</span>') +
      '</section>' +
      '<p class="juri-message" id="juri-message" role="status"' + (message ? '' : ' hidden') + '>' + esc(message) + '</p>' +
      '<section class="juri-score-list" aria-label="Butir penilaian">' +
        (aspectItems.length
          ? aspectItems.map(function (item, index) { return scoreCard(item, index, editable); }).join('')
          : '<div class="card"><p class="hint">Belum ada butir pada aspek ini.</p></div>') +
      '</section>' +
      '<footer class="juri-bottom-bar">' +
        '<div class="juri-total"><span>Total Poin Sementara</span><strong id="juri-total-points">' +
          esc(formatNumber(teamTotal(team.noTampil))) + '</strong><small id="juri-progress">' +
          juriState.rubric.filter(function (item) { return !scoreIsBlank(team.noTampil, item.code); }).length +
          '/' + juriState.rubric.length + ' butir terisi</small></div>' +
        '<nav class="juri-minimap" aria-label="Lompat ke nomor gerakan">' +
          aspectItems.map(function (item, index) {
            const blank = scoreIsBlank(team.noTampil, item.code);
            return '<button type="button" class="juri-map-dot' + (blank ? ' is-empty' : '') +
              '" data-juri-jump="' + index + '" title="' + esc((index + 1) + '. ' + item.name) + '"' +
              (juriState.filterEmpty && !blank ? ' hidden' : '') + '>' + (index + 1) + '</button>';
          }).join('') +
        '</nav>' +
        '<label class="juri-empty-filter"><input type="checkbox" id="juri-empty-filter"' +
          (juriState.filterEmpty ? ' checked' : '') + '> Butir Kosong</label>' +
        (failedPending ? '<button type="button" class="btn btn-outline" id="juri-retry">Ulangi Sinkronisasi</button>' : '') +
        '<button type="button" class="btn btn-navy juri-submit" id="juri-submit"' +
          (editable && allFilled && !juriState.saving ? '' : ' disabled') + '>' +
          (juriState.saving ? 'Menyimpan…' : 'Simpan &amp; Kirim') + '</button>' +
      '</footer>' +
    '</div>';
    bindJuri(panel, ctx);
  }

  function updateJuriProgress(panel) {
    const team = selectedTeam();
    if (!team) return;
    const total = panel.querySelector('#juri-total-points');
    const progress = panel.querySelector('#juri-progress');
    if (total) total.textContent = formatNumber(teamTotal(team.noTampil));
    const filled = juriState.rubric.filter(function (item) {
      return !scoreIsBlank(team.noTampil, item.code);
    }).length;
    if (progress) progress.textContent = filled + '/' + juriState.rubric.length + ' butir terisi';
    const statusNode = panel.querySelector('#juri-team-status');
    const status = teamStatus(team.noTampil);
    if (statusNode) {
      statusNode.textContent = status.text;
      statusNode.className = 'badge ' + status.className;
    }
    const submit = panel.querySelector('#juri-submit');
    if (submit) submit.disabled = juriState.saving || teamIsLocked(team.noTampil) ||
      filled !== juriState.rubric.length;
  }

  function persistDraft(ctx, team) {
    const db = global.RekapDB;
    if (!db || typeof db.saveDraft !== 'function') {
      setMessage('IndexedDB tidak tersedia. Nilai belum tersimpan lokal.', 'error');
      return Promise.reject(new Error('IndexedDB tidak tersedia.'));
    }
    const key = draftKey(ctx, juriState.jenjang, juriState.juriSlot, team.noTampil);
    const snapshot = {
      kodeEvent: ctx.kodeEvent,
      jenjang: juriState.jenjang,
      noTampil: team.noTampil,
      scores: Object.assign({}, teamDraft(team.noTampil).scores),
      updatedAt: Date.now()
    };
    const write = db.saveDraft(key, snapshot);
    juriState.draftWrites[team.noTampil] = write;
    write.catch(function (error) {
      setMessage('Gagal menyimpan draf ke IndexedDB: ' + (error.message || 'penyimpanan lokal gagal.'), 'error');
    });
    return write;
  }

  function applyScore(panel, ctx, itemCode, value) {
    const team = selectedTeam();
    if (!team || teamIsLocked(team.noTampil)) return;
    const item = juriState.rubric.find(function (row) { return row.code === itemCode; });
    if (!item) return;
    const draft = teamDraft(team.noTampil);
    if (value === null || value === undefined || value === '') delete draft.scores[itemCode];
    else draft.scores[itemCode] = Number(value);
    const card = panel.querySelector('[data-item-code="' + itemCode + '"]');
    if (card) {
      card.classList.toggle('is-empty', scoreIsBlank(team.noTampil, itemCode));
      card.querySelectorAll('[data-juri-score]').forEach(function (button) {
        const active = isSelectedValue(value, button.getAttribute('data-juri-score'));
        button.classList.toggle('is-selected', active);
        button.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      const mapButton = panel.querySelector('[data-juri-jump="' +
        card.getAttribute('data-juri-item') + '"]');
      if (mapButton) {
        mapButton.classList.toggle('is-empty', scoreIsBlank(team.noTampil, itemCode));
        mapButton.hidden = juriState.filterEmpty && !scoreIsBlank(team.noTampil, itemCode);
      }
      card.hidden = juriState.filterEmpty && !scoreIsBlank(team.noTampil, itemCode);
    }
    updateJuriProgress(panel);
    persistDraft(ctx, team).catch(function () {});
  }

  function parseManualInput(value) {
    const digits = String(value || '').replace(/\D/g, '');
    if (!digits) return { text: '', value: null };
    const number = Number(digits);
    return {
      text: digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.'),
      value: Number.isFinite(number) ? number : null
    };
  }

  function bindJuri(panel, ctx) {
    panel.onchange = function (event) {
      if (event.target.id === 'juri-team-select') {
        juriState.selectedTeam = event.target.value;
        juriState.message = '';
        claimJuriTeam(ctx, juriState.selectedTeam).then(function () {
          renderJuri(panel, ctx);
        }).catch(function (error) {
          setMessage('Claim input gagal: ' + (error.message || 'koneksi gagal.'), 'warning');
          renderJuri(panel, ctx);
        });
      } else if (event.target.id === 'juri-aspect-select') {
        juriState.selectedAspect = event.target.value;
        renderJuri(panel, ctx);
      } else if (event.target.id === 'juri-empty-filter') {
        juriState.filterEmpty = event.target.checked;
        renderJuri(panel, ctx);
      }
    };
    panel.oninput = function (event) {
      if (!event.target.classList.contains('juri-manual-score')) return;
      const parsed = parseManualInput(event.target.value);
      event.target.value = parsed.text;
      applyScore(panel, ctx, event.target.getAttribute('data-item-code'), parsed.value);
    };
    panel.onclick = function (event) {
      const scoreButton = event.target.closest ? event.target.closest('[data-juri-score]') : null;
      if (scoreButton) {
        applyScore(panel, ctx, scoreButton.getAttribute('data-item-code'),
          Number(scoreButton.getAttribute('data-juri-score')));
        const aspect = selectedAspect();
        if (aspect && /^(true|ya|1)$/i.test(String(aspect.autoStep || ''))) {
          const currentIndex = Number(scoreButton.closest('[data-juri-item]').getAttribute('data-juri-item'));
          const next = panel.querySelector('[data-juri-item="' + (currentIndex + 1) + '"]');
          if (next) {
            next.scrollIntoView({ behavior: 'smooth', block: 'center' });
            const focusTarget = next.querySelector('[data-juri-score], .juri-manual-score');
            if (focusTarget) focusTarget.focus({ preventScroll: true });
          }
        }
        return;
      }
      const jump = event.target.closest ? event.target.closest('[data-juri-jump]') : null;
      if (jump) {
        const target = panel.querySelector('[data-juri-item="' + jump.getAttribute('data-juri-jump') + '"]');
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      if (event.target.closest && event.target.closest('#juri-submit')) {
        submitJuriScores(panel, ctx);
        return;
      }
      if (event.target.closest && event.target.closest('#juri-retry')) {
        const db = global.RekapDB;
        if (db && typeof db.retryFailed === 'function') {
          db.retryFailed().then(function () {
            setMessage('Antrean gagal diminta untuk dikirim ulang.', 'info');
            watchPendingSubmissions(ctx);
          }).catch(function (error) {
            setMessage('Pengiriman ulang gagal: ' + (error.message || 'kesalahan sinkronisasi.'), 'error');
          });
        }
      }
    };
  }

  function chooseNextTeam(currentNo) {
    const currentIndex = juriState.teams.findIndex(function (team) { return team.noTampil === currentNo; });
    for (let offset = 1; offset <= juriState.teams.length; offset++) {
      const candidate = juriState.teams[(currentIndex + offset) % juriState.teams.length];
      if (!teamIsLocked(candidate.noTampil)) return candidate.noTampil;
    }
    return currentNo;
  }

  function watchPendingSubmissions(ctx) {
    if (juriState.pollTimer !== null) return;
    juriState.pollTimer = global.setInterval(function () {
      const queue = global.RekapDB && global.RekapDB.getQueue ? global.RekapDB.getQueue() : [];
      const queuedIds = Object.create(null);
      queue.forEach(function (item) { queuedIds[item.transaction_id] = true; });
      let completed = false;
      Object.keys(juriState.pendingTransactions).forEach(function (id) {
        if (!queuedIds[id]) {
          delete juriState.pendingTransactions[id];
          completed = true;
        }
      });
      if (completed) {
        const panel = juriState.panel;
        if (panel && juriState.ctx === ctx) {
          setMessage('Antrean tersinkronisasi. Memperbarui status tim…', 'info');
          Promise.resolve(ctx.reloadState()).catch(function (error) {
            setMessage('Nilai terkirim, tetapi status tim gagal diperbarui: ' +
              (error.message || 'muat ulang data untuk memeriksa.'), 'warning');
          });
        }
      }
      if (!Object.keys(juriState.pendingTransactions).length) {
        global.clearInterval(juriState.pollTimer);
        juriState.pollTimer = null;
      }
    }, 1200);
  }

  async function submitJuriScores(panel, ctx) {
    const team = selectedTeam();
    if (!team || teamIsLocked(team.noTampil) || juriState.saving) return;
    const missing = juriState.rubric.find(function (item) {
      const value = scoreFor(team.noTampil, item.code);
      return value === undefined || value === null || value === '' ||
        !Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > item.maxScore;
    });
    if (missing) {
      juriState.selectedAspect = missing.aspectCode;
      renderJuri(panel, ctx);
      setMessage('Butir "' + missing.name + '" belum memiliki nilai valid. Lengkapi semua aspek tugas sebelum mengirim.', 'error');
      const index = juriState.rubric.filter(function (item) { return item.aspectCode === missing.aspectCode; })
        .findIndex(function (item) { return item.code === missing.code; });
      const target = panel.querySelector('[data-juri-item="' + index + '"]');
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const pendingWrite = juriState.draftWrites[team.noTampil];
    if (pendingWrite) {
      try {
        await pendingWrite;
      } catch (error) {
        setMessage('Draf belum berhasil dipastikan tersimpan. Periksa penyimpanan lokal sebelum mengirim.', 'error');
        return;
      }
    }
    const payload = {
      kodeEvent: ctx.kodeEvent,
      jenjang: juriState.jenjang,
      noTampil: team.noTampil,
      scores: juriState.rubric.map(function (item) {
        return { itemCode: item.code, score: Number(scoreFor(team.noTampil, item.code)) };
      })
    };
    const db = global.RekapDB;
    if (!db || typeof db.saveLocal !== 'function') {
      setMessage('IndexedDB belum siap. Nilai belum dikirim.', 'error');
      return;
    }
    juriState.saving = true;
    renderJuri(panel, ctx);
    const started = global.performance && global.performance.now ? global.performance.now() : Date.now();
    try {
      const saved = await db.saveLocal({
        key: submissionKey(ctx, juriState.jenjang, juriState.juriSlot, team.noTampil),
        value: {
          kodeEvent: ctx.kodeEvent,
          jenjang: juriState.jenjang,
          noTampil: team.noTampil,
          scores: payload.scores.reduce(function (map, item) {
            map[item.itemCode] = item.score;
            return map;
          }, {}),
          submittedAt: Date.now(),
          status: 'PENDING'
        },
        clearDraftKey: draftKey(ctx, juriState.jenjang, juriState.juriSlot, team.noTampil),
        action: 'submitJuriScores',
        payload: payload
      });
      const ended = global.performance && global.performance.now ? global.performance.now() : Date.now();
      const elapsed = Math.max(0, Math.round(ended - started));
      juriState.localSubmissions[team.noTampil] = {
        scores: payload.scores.reduce(function (map, item) {
          map[item.itemCode] = item.score;
          return map;
        }, {}),
        submittedAt: Date.now()
      };
      juriState.localLocked[team.noTampil] = true;
      juriState.pendingByTeam[team.noTampil] = { status: 'pending', transaction_id: saved.queued.transaction_id };
      juriState.pendingTransactions[saved.queued.transaction_id] = team.noTampil;
      delete juriState.drafts[team.noTampil];
      delete juriState.draftWrites[team.noTampil];
      juriState.selectedTeam = chooseNextTeam(team.noTampil);
      juriState.saving = false;
      juriState.message = 'Nilai disimpan lokal (' + elapsed + ' ms) dan masuk antrean. Tim ini terkunci untuk slot Anda.';
      claimJuriTeam(ctx, juriState.selectedTeam).catch(function () {});
      renderJuri(panel, ctx);
      watchPendingSubmissions(ctx);
    } catch (error) {
      juriState.saving = false;
      renderJuri(panel, ctx);
      setMessage('Nilai belum dapat disimpan ke antrean lokal: ' +
        (error.message || 'IndexedDB gagal.'), 'error');
    }
  }

  function serverScores(ctx, team) {
    const tab = ctx.state.tabs[teamTabName(juriState.jenjang, team.noTampil)];
    if (!tab || !Array.isArray(tab.rows)) return {};
    const headers = tab.headers || [];
    const codeIndex = headers.indexOf('Kode_Aba');
    const byName = Object.create(null);
    juriState.rubric.forEach(function (item) {
      if (!byName[item.name]) byName[item.name] = [];
      byName[item.name].push(item.code);
    });
    const result = {};
    tab.rows.forEach(function (row) {
      const code = codeIndex >= 0 ? String(row[codeIndex] || '').trim() : '';
      const name = String(row[0] || '').trim();
      const itemCode = code || (byName[name] && byName[name].length ? byName[name].shift() : '');
      const score = parseNumber(row[1]);
      if (itemCode && score !== null) result[itemCode] = score;
    });
    return result;
  }

  async function hydrateJuri(ctx, panel, loadId) {
    const db = global.RekapDB;
    if (!db || typeof db.ready !== 'function' || typeof db.loadDraft !== 'function' ||
        typeof db.cacheGet !== 'function' || typeof db.getQueue !== 'function') {
      throw new Error('Modul IndexedDB/antrean belum siap.');
    }
    await db.ready();
    if (loadId !== juriState.loadId) return;
    const roleContext = ctx.state.roleContext || {};
    const session = ctx.session || {};
    const jenjang = String(roleContext.jenjangTugas || session.jenjangTugas || '').trim();
    const assignedAspects = parseList(roleContext.aspekTugas || session.aspekTugas);
    const juriSlot = Number(roleContext.juriSlot || session.juriSlot);
    if (!jenjang || !assignedAspects.length || !Number.isInteger(juriSlot) || juriSlot < 1) {
      throw new Error('Akun Juri belum memiliki jenjang, aspek, atau slot tugas yang lengkap.');
    }
    juriState.ctx = ctx;
    juriState.panel = panel;
    juriState.jenjang = jenjang;
    juriState.juriSlot = juriSlot;
    const aspectMap = Object.create(null);
    assignedAspects.forEach(function (code) { aspectMap[String(code)] = true; });
    juriState.aspects = rowsOf(ctx, 'Aspek_Penilaian').filter(function (row) {
      return String(row[3] || '').trim() === jenjang && aspectMap[String(row[0] || '').trim()];
    }).map(function (row) {
      return {
        code: String(row[0] || '').trim(),
        name: String(row[1] || row[0] || '').trim(),
        order: Number(row[4]) || 0,
        type: String(row[5] || '').toUpperCase() === 'MANUAL' ? 'MANUAL' : 'TOMBOL',
        columns: Number(row[6]) || 5,
        autoStep: row[7] === true || /^(true|ya|1)$/i.test(String(row[7] || ''))
      };
    }).sort(function (a, b) { return a.order - b.order; });
    const activeAspects = Object.create(null);
    juriState.aspects.forEach(function (item) { activeAspects[item.code] = true; });
    juriState.rubric = rowsOf(ctx, 'Rubrik_Aba_Aba').filter(function (row) {
      return String(row[3] || '').trim() === jenjang && activeAspects[String(row[4] || '').trim()];
    }).map(function (row) {
      return {
        code: String(row[0] || '').trim(),
        name: String(row[1] || row[0] || '').trim(),
        category: String(row[2] || '').trim(),
        aspectCode: String(row[4] || '').trim(),
        maxScore: Number(row[5]),
        order: Number(row[6]) || 0,
        note: String(row[7] || '').trim()
      };
    }).sort(function (a, b) {
      return activeAspects[a.aspectCode].order - activeAspects[b.aspectCode].order || a.order - b.order;
    });
    const collator = new Intl.Collator('id', { numeric: true, sensitivity: 'base' });
    juriState.teams = rowsOf(ctx, 'Peserta').filter(function (row) {
      return String(row[1] || '').trim() === jenjang && String(row[0] || '').trim();
    }).map(function (row) {
      const team = {
        noTampil: String(row[0]).trim(),
        name: String(row[2] || row[3] || '').trim(),
        school: String(row[3] || row[2] || '').trim(),
        serverScores: {}
      };
      team.serverScores = serverScores(ctx, team);
      return team;
    }).sort(function (a, b) { return collator.compare(a.noTampil, b.noTampil); });
    juriState.serverLocked = assignedTeamLocks(ctx);
    juriState.pendingByTeam = findPendingQueue(ctx, jenjang, juriState.teams);

    await Promise.all(juriState.teams.map(async function (team) {
      const savedDraft = await db.loadDraft(draftKey(ctx, jenjang, juriSlot, team.noTampil));
      if (savedDraft && savedDraft.kodeEvent === ctx.kodeEvent && savedDraft.jenjang === jenjang) {
        juriState.drafts[team.noTampil] = { scores: Object.assign({}, savedDraft.scores || {}) };
      }
      const localSubmission = await db.cacheGet(submissionKey(ctx, jenjang, juriSlot, team.noTampil));
      if (localSubmission) juriState.localSubmissions[team.noTampil] = localSubmission;
      const pending = juriState.pendingByTeam[team.noTampil];
      if (juriState.serverLocked[team.noTampil] || pending) {
        juriState.localLocked[team.noTampil] = true;
      } else if (localSubmission && !ctx.dataFresh) {
        juriState.localLocked[team.noTampil] = true;
      } else if (localSubmission && ctx.dataFresh) {
        delete juriState.localSubmissions[team.noTampil];
        delete juriState.localLocked[team.noTampil];
        await db.cacheRemove(submissionKey(ctx, jenjang, juriSlot, team.noTampil));
      }
    }));
    if (loadId !== juriState.loadId) return;
    if (!juriState.teams.some(function (team) { return team.noTampil === juriState.selectedTeam; })) {
      juriState.selectedTeam = juriState.teams[0] ? juriState.teams[0].noTampil : '';
    }
    if (!juriState.aspects.some(function (aspect) { return aspect.code === juriState.selectedAspect; })) {
      juriState.selectedAspect = juriState.aspects[0] ? juriState.aspects[0].code : '';
    }
    await claimJuriTeam(ctx, juriState.selectedTeam);
    renderJuri(panel, ctx);
    watchPendingSubmissions(ctx);
    startJuriClaimRenewal(ctx);
  }

  function tab4GradeKey(value) {
    return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/gi, '');
  }

  function tab4TeamKey(jenjang, noTampil) {
    return String(jenjang || '') + '|' + String(noTampil || '');
  }

  function tab4ClaimKey(jenjang, noTampil, slot) {
    return tab4TeamKey(jenjang, noTampil) + '|' + slot;
  }

  function tab4JuryCount(ctx, jenjang) {
    const overview = ctx.state.overview || {};
    return Math.max(1, Math.floor(Number(overview['Jumlah_Juri_' + tab4GradeKey(jenjang)]) ||
      Number(overview.Jumlah_Juri) || 3));
  }

  function tab4Teams(ctx, jenjang) {
    return rowsOf(ctx, 'Peserta').filter(function (row) {
      return String(row[0] || '').trim() && String(row[1] || '').trim() === jenjang;
    }).map(function (row) {
      return {
        noTampil: String(row[0]).trim(),
        jenjang: String(row[1] || '').trim(),
        name: String(row[2] || '').trim(),
        school: String(row[3] || '').trim(),
        status: String(row[6] || '').trim()
      };
    }).sort(function (a, b) {
      return new Intl.Collator('id', { numeric: true, sensitivity: 'base' }).compare(a.noTampil, b.noTampil);
    });
  }

  function tab4Aspects(ctx, jenjang) {
    return rowsOf(ctx, 'Aspek_Penilaian').filter(function (row) {
      return String(row[0] || '').trim() && String(row[3] || '').trim() === jenjang;
    }).map(function (row) {
      return {
        code: String(row[0]).trim(),
        name: String(row[1] || row[0]).trim(),
        type: String(row[5] || '').toUpperCase() === 'MANUAL' ? 'MANUAL' : 'TOMBOL',
        columns: Math.min(9, Math.max(5, Math.round(Number(row[6]) || 5)))
      };
    }).sort(function (a, b) {
      const aRow = rowsOf(ctx, 'Aspek_Penilaian').find(function (row) { return String(row[0]) === a.code; }) || [];
      const bRow = rowsOf(ctx, 'Aspek_Penilaian').find(function (row) { return String(row[0]) === b.code; }) || [];
      return (Number(aRow[4]) || 0) - (Number(bRow[4]) || 0);
    });
  }

  function tab4Rubric(ctx, jenjang) {
    return rowsOf(ctx, 'Rubrik_Aba_Aba').filter(function (row) {
      return String(row[0] || '').trim() && String(row[3] || '').trim() === jenjang;
    }).map(function (row) {
      return {
        code: String(row[0]).trim(),
        name: String(row[1] || row[0]).trim(),
        category: String(row[2] || '').trim(),
        aspectCode: String(row[4] || '').trim(),
        maxScore: Number(row[5]),
        order: Number(row[6]) || 0
      };
    }).sort(function (a, b) { return a.order - b.order; });
  }

  function tab4TeamTab(ctx, team) {
    return ctx.state.tabs[teamTabName(team.jenjang, team.noTampil)] || { headers: [], rows: [] };
  }

  function tab4Scores(ctx, team, slot) {
    const tab = tab4TeamTab(ctx, team);
    const codeIndex = (tab.headers || []).indexOf('Kode_Aba');
    const scoreIndex = (tab.headers || []).indexOf('J' + slot);
    const scores = Object.create(null);
    if (scoreIndex < 0) return scores;
    const rubric = tab4Rubric(ctx, team.jenjang);
    const nameCodes = Object.create(null);
    rubric.forEach(function (item) {
      if (!nameCodes[item.name]) nameCodes[item.name] = [];
      nameCodes[item.name].push(item.code);
    });
    (tab.rows || []).forEach(function (row) {
      const name = String(row[0] || '').trim();
      const code = codeIndex >= 0 ? String(row[codeIndex] || '').trim() :
        (nameCodes[name] && nameCodes[name].length ? nameCodes[name].shift() : '');
      if (!code) return;
      const raw = row[scoreIndex];
      scores[code] = raw === '' || raw === null || raw === undefined ? '' : parseNumber(raw);
      if (scores[code] === null) scores[code] = 'INVALID';
    });
    return scores;
  }

  function tab4JuriName(ctx, slot, jenjang) {
    const rowIndex = rowsOf(ctx, 'Daftar_Juri').findIndex(function (row, index) {
      const rowSlot = Number(row[0]) || index + 1;
      return rowSlot === slot && String(row[4] || '').trim() === jenjang &&
        String(row[6] || 'Aktif').toUpperCase() !== 'NONAKTIF';
    });
    const row = rowIndex >= 0 ? rowsOf(ctx, 'Daftar_Juri')[rowIndex] : null;
    return row ? String(row[1] || ('Juri ' + slot)).trim() : 'Juri ' + slot;
  }

  function tab4FinalMap(ctx) {
    const map = Object.create(null);
    (ctx.state.roleContext && ctx.state.roleContext.finalizedTeams || []).forEach(function (item) {
      map[tab4TeamKey(item.jenjang, item.noTampil)] = item;
    });
    return map;
  }

  function tab4EventValidated(ctx) {
    const overview = ctx.state.overview || {};
    const status = String(overview.Status_Validasi_Nilai || overview.Freeze_Nilai || '').trim().toUpperCase();
    return ['TERVALIDASI', 'VALIDATED', 'FINAL', 'FREEZE', 'TRUE', 'LOCKED'].indexOf(status) !== -1;
  }

  function tab4ClaimMap(ctx) {
    const map = Object.create(null);
    (ctx.state.roleContext && ctx.state.roleContext.softClaims || []).forEach(function (item) {
      map[tab4ClaimKey(item.jenjang, item.noTampil, item.juriSlot)] = item;
    });
    return map;
  }

  function tab4TimerRow(ctx, team) {
    return rowsOf(ctx, 'Timer_Lapangan').find(function (row) {
      return String(row[0] || '').trim() === team.noTampil &&
        String(row[2] || '').trim() === team.jenjang;
    }) || [];
  }

  function tab4TimerPenalties(ctx, row) {
    const headers = (ctx.state.tabs.Timer_Lapangan || {}).headers || [];
    const rankIndex = headers.indexOf('Penalti_Peringkat');
    const generalIndex = headers.indexOf('Penalti_Umum');
    const rankRaw = rankIndex >= 0 ? row[rankIndex] : '';
    const generalRaw = generalIndex >= 0 ? row[generalIndex] : '';
    const hasTypedValues = (rankRaw !== '' && rankRaw != null) ||
      (generalRaw !== '' && generalRaw != null);
    if (!hasTypedValues) {
      return { peringkat: 0, umum: Math.max(0, Number(row[6]) || 0) };
    }
    return {
      peringkat: Math.max(0, Number(rankRaw) || 0),
      umum: Math.max(0, Number(generalRaw) || 0)
    };
  }

  function tab4TimerSettings(ctx) {
    const row = rowsOf(ctx, 'Waktu_Penalti').find(function (item) {
      return String(item[0] || '').trim() === '__KONFIGURASI_WAKTU__';
    }) || [];
    return {
      maxSeconds: Math.max(1, Number(row[4]) || Number((ctx.state.overview || {}).Durasi_Target_Detik) || 480),
      rate: Math.max(0, Number(row[3]) || 0)
    };
  }

  function tab4Overtime(duration, settings) {
    return Math.max(0, Number(duration || 0) - settings.maxSeconds) * settings.rate;
  }

  function tab4ScoreStatus(ctx, team, slot) {
    const scores = tab4Scores(ctx, team, slot);
    const rubric = tab4Rubric(ctx, team.jenjang);
    const timer = tab4TimerRow(ctx, team);
    const status = String(timer[7] || team.status || '').trim().toUpperCase();
    if (status === 'DQ') return { className: 'badge-coral', label: 'DQ / Masalah', filled: 0, total: rubric.length };
    let filled = 0;
    let invalid = false;
    rubric.forEach(function (item) {
      const value = scores[item.code];
      if (value === undefined || value === '') return;
      if (value === 'INVALID' || !Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > item.maxScore) {
        invalid = true;
      } else {
        filled++;
      }
    });
    if (invalid) return { className: 'badge-coral', label: 'Nilai bermasalah', filled: filled, total: rubric.length };
    if (rubric.length && filled === rubric.length) {
      return { className: 'badge-emerald', label: 'Lengkap', filled: filled, total: rubric.length };
    }
    return { className: 'badge-amber', label: filled ? 'Draf / cek OMR' : 'Belum lengkap', filled: filled, total: rubric.length };
  }

  function tab4AuditRows(ctx) {
    return rowsOf(ctx, 'Audit_Log').slice().reverse().slice(0, 100);
  }

  function renderTab4Matrix(ctx, teams, slots, claims, finalMap) {
    const rows = teams.map(function (team) {
      const teamKey = tab4TeamKey(team.jenjang, team.noTampil);
      const finalized = finalMap[teamKey];
      const locked = Boolean(finalized || tab4EventValidated(ctx));
      const cells = slots.map(function (slot) {
        const scoreStatus = tab4ScoreStatus(ctx, team, slot);
        const claim = claims[tab4ClaimKey(team.jenjang, team.noTampil, slot)];
        return '<td><span class="badge ' + scoreStatus.className + '">' +
          scoreStatus.filled + '/' + scoreStatus.total + ' • ' + esc(scoreStatus.label) + '</span>' +
          (claim ? '<small class="tab4-claim">Sedang diinput oleh ' + esc(claim.nama || claim.username) +
            '<br>Sampai ' + esc(new Date(claim.expiresAt).toLocaleTimeString('id-ID')) + '</small>' : '') +
          '<button type="button" class="btn btn-sm btn-outline tab4-cell-input" data-tab4-manual="' +
            esc(team.noTampil) + '" data-tab4-slot="' + slot + '"' +
            (locked && ctx.peran !== 'SUPERADMIN' ? ' disabled' : '') + '>' +
            (locked && ctx.peran === 'SUPERADMIN' ? 'Revisi' : 'Input') + '</button></td>';
      }).join('');
      const timer = tab4TimerRow(ctx, team);
      const timerStatus = String(timer[7] || team.status || 'BELUM').toUpperCase();
      return '<tr><th scope="row">' + esc(team.noTampil) + '</th><td>' +
        esc(team.name || team.school || '-') + '</td><td>' + esc(team.school || '-') + '</td>' +
        cells + '<td><span class="badge ' + (finalized ? 'badge-emerald' : 'badge-steel') + '">' +
          (finalized ? 'Final' : esc(timerStatus)) + '</span></td><td>' +
          (finalized ? '<span class="hint">' + esc(finalized.username || 'Terkunci') + '</span>' :
            '<button type="button" class="btn btn-sm btn-outline" data-tab4-finalize="' +
              esc(team.noTampil) + '">Validasi Final</button>') +
        '</td></tr>';
    }).join('');
    return '<div class="table-wrap tab4-matrix-wrap"><table class="tbl tab4-matrix"><thead><tr>' +
      '<th>No. Tampil</th><th>Nama Tim</th><th>Sekolah</th>' +
      slots.map(function (slot) {
        return '<th>J' + slot + '<small>' + esc(tab4JuriName(ctx, slot, ctx.jenjang)) + '</small></th>';
      }).join('') + '<th>Timer / Status</th><th>Validasi</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="' + (5 + slots.length) + '">Belum ada peserta pada jenjang ini.</td></tr>') +
      '</tbody></table></div>';
  }

  function renderTab4Unlocks(ctx) {
    const states = Object.create(null);
    rowsOf(ctx, 'Audit_Log').forEach(function (row) {
      const action = String(row[3] || '').trim();
      if (action !== 'KIRIM_NILAI_JURI' && action !== 'BUKA_KUNCI_NILAI_JURI') return;
      const match = /^JURI_SUBMISSION\|([^|]+)\|([^|]+)\|(\d+)(?:\||$)/.exec(String(row[5] || ''));
      if (!match) return;
      const key = match[1] + '|' + match[2] + '|' + match[3];
      states[key] = {
        jenjang: match[1],
        noTampil: match[2],
        juriSlot: Number(match[3]),
        waktu: String(row[0] || ''),
        namaJuri: String(row[1] || ''),
        locked: action === 'KIRIM_NILAI_JURI'
      };
    });
    const locks = Object.keys(states).map(function (key) { return states[key]; })
      .filter(function (item) { return item.locked; });
    return '<section class="card"><div class="card-title"><h3>Kunci Kiriman Juri</h3>' +
      '<span class="badge badge-steel">' + locks.length + ' terkunci</span></div>' +
      '<div class="table-wrap"><table class="tbl juri-lock-table"><thead><tr><th>Jenjang</th><th>No. Tampil</th>' +
      '<th>Slot</th><th>Juri</th><th>Waktu</th><th>Aksi</th></tr></thead><tbody>' +
      (locks.length ? locks.map(function (item, index) {
        return '<tr><td>' + esc(item.jenjang) + '</td><td>' + esc(item.noTampil) + '</td>' +
          '<td>J' + item.juriSlot + '</td><td>' + esc(item.namaJuri) + '</td><td>' + esc(item.waktu) + '</td><td>' +
          (ctx.peran === 'SUPERADMIN'
            ? '<button type="button" class="btn btn-sm btn-outline" data-juri-unlock="' + index + '">Buka Kunci</button>'
            : '<span class="hint">Hanya Super Admin</span>') + '</td></tr>';
      }).join('') : '<tr><td colspan="6">Belum ada kiriman Juri terkunci.</td></tr>') +
      '</tbody></table></div>' +
      '<p class="hint">Pembukaan kunci tidak tersedia untuk tim yang sudah divalidasi final.</p></section>';
  }

  function renderTab4Audit(ctx) {
    const rows = tab4AuditRows(ctx);
    return '<section class="card"><div class="card-title"><h3>Audit Log</h3>' +
      '<span class="badge badge-steel">100 catatan terbaru</span></div><div class="table-wrap">' +
      '<table class="tbl tab4-audit"><thead><tr><th>Waktu</th><th>Pengguna</th><th>Peran</th>' +
      '<th>Aksi</th><th>Alasan</th><th>Detail</th></tr></thead><tbody>' +
      (rows.length ? rows.map(function (row) {
        return '<tr><td>' + esc(row[0]) + '</td><td>' + esc(row[1]) + '</td><td>' + esc(row[2]) +
          '</td><td>' + esc(row[3]) + '</td><td>' + esc(row[4]) + '</td><td>' + esc(row[5]) + '</td></tr>';
      }).join('') : '<tr><td colspan="6">Belum ada catatan audit.</td></tr>') +
      '</tbody></table></div></section>';
  }

  function manualEditorMarkup(ctx) {
    if (!tab4State.claim) return '';
    const team = tab4Teams(ctx, ctx.jenjang).find(function (item) { return item.noTampil === tab4State.editorTeam; });
    const aspects = tab4Aspects(ctx, ctx.jenjang);
    const aspect = aspects.find(function (item) { return item.code === tab4State.editorAspect; }) || aspects[0];
    if (!team || !aspect) return '';
    const items = tab4Rubric(ctx, ctx.jenjang).filter(function (item) { return item.aspectCode === aspect.code; });
    const finalized = Boolean(tab4FinalMap(ctx)[tab4TeamKey(team.jenjang, team.noTampil)] ||
      tab4EventValidated(ctx));
    const buttons = aspect.type === 'TOMBOL'
      ? '<div class="tab4-score-cards">' + items.map(function (item) {
        return '<fieldset class="tab4-score-card"><legend>' + esc(item.name) +
          '<small>Maks. ' + esc(item.maxScore) + '</small></legend><div class="juri-score-options">' +
          Array.from({ length: aspect.columns }, function (_, index) {
            const score = index + 1;
            const active = Number(tab4State.editorScores[item.code]) === score;
            return '<button type="button" class="juri-score-pill' + (active ? ' is-selected' : '') +
              '" data-tab4-score="' + score + '" data-tab4-code="' + esc(item.code) + '"' +
              ' aria-pressed="' + (active ? 'true' : 'false') + '">' + score + '</button>';
          }).join('') + '</div></fieldset>';
      }).join('') + '</div>'
      : '<label class="field"><span>Tempel nilai berurutan (' + items.length +
        ' angka, pisahkan dengan baris atau koma)</span><textarea class="input tab4-bulk-scores" rows="8" ' +
        'placeholder="Contoh: 8&#10;9&#10;10">' +
        esc(items.map(function (item) {
          const value = tab4State.editorScores[item.code];
          return value === undefined || value === '' ? '' : formatNumber(value);
        }).join('\n')) + '</textarea></label>';
    return '<div class="tab4-modal-backdrop"><section class="tab4-modal card" role="dialog" aria-modal="true" ' +
      'aria-labelledby="tab4-editor-title"><div class="card-title"><h3 id="tab4-editor-title">' +
      (finalized ? 'Revisi Nilai Resmi' : 'Input Nilai Manual') + '</h3>' +
      '<button type="button" class="btn btn-sm btn-outline" data-tab4-close>Keluar</button></div>' +
      '<p class="hint">' + esc(team.noTampil + ' — ' + (team.name || team.school)) + ' · J' +
      tab4State.editorSlot + ' · claim aktif sampai ' +
      esc(new Date(tab4State.claim.expiresAt).toLocaleTimeString('id-ID')) + '</p>' +
      '<label class="field"><span>Aspek / Kategori</span><select class="input" id="tab4-editor-aspect">' +
      aspects.map(function (item) {
        return '<option value="' + esc(item.code) + '"' + (item.code === aspect.code ? ' selected' : '') +
          '>' + esc(item.name + ' (' + item.type + ')') + '</option>';
      }).join('') + '</select></label>' +
      (aspect.type === 'TOMBOL'
        ? '<p class="hint">Gunakan tombol panah untuk berpindah nilai, Enter untuk memilih, dan Tab untuk pindah kontrol.</p>'
        : '') + buttons +
      (finalized && ctx.peran === 'SUPERADMIN'
        ? '<label class="field"><span>Alasan revisi wajib</span><textarea class="input" id="tab4-revision-reason" rows="2"></textarea></label>'
        : '') +
      '<p class="tab4-message" id="tab4-editor-message" role="status"></p>' +
      '<div class="tab4-editor-actions"><button type="button" class="btn btn-navy" data-tab4-save>Validasi &amp; Simpan</button></div>' +
      '</section></div>';
  }

  function renderAdminTab4(panel, ctx) {
    if (tab4State.pollTimer !== null) global.clearInterval(tab4State.pollTimer);
    if (tab4State.clockTimer !== null) global.clearInterval(tab4State.clockTimer);
    if (tab4State.claim && (tab4State.claim.kodeEvent !== ctx.kodeEvent ||
        tab4State.claim.jenjang !== ctx.jenjang)) {
      releaseTab4Claim(tab4State.claim);
      tab4State.claim = null;
      if (tab4State.claimTimer !== null) global.clearInterval(tab4State.claimTimer);
      tab4State.claimTimer = null;
    }
    tab4State.panel = panel;
    tab4State.ctx = ctx;
    const teams = tab4Teams(ctx, ctx.jenjang);
    const slots = Array.from({ length: tab4JuryCount(ctx, ctx.jenjang) }, function (_, index) { return index + 1; });
    const claims = tab4ClaimMap(ctx);
    const finalMap = tab4FinalMap(ctx);
    if (!teams.some(function (team) { return team.noTampil === tab4State.timerTeam; })) {
      tab4State.timerTeam = teams[0] ? teams[0].noTampil : '';
    }
    const method = String((ctx.state.overview || {}).Metode_Input_Nilai || 'DIGITAL').toUpperCase();
    const selectedTimerTeam = teams.find(function (team) { return team.noTampil === tab4State.timerTeam; }) || teams[0];
    const timerRow = selectedTimerTeam ? tab4TimerRow(ctx, selectedTimerTeam) : [];
    const timerSettings = tab4TimerSettings(ctx);
    const duration = Number(timerRow[5]) || 0;
    const storedPenalty = Number(timerRow[6]) || 0;
    const storedPenaltyTypes = tab4TimerPenalties(ctx, timerRow);
    const manualPenaltyPeringkat = storedPenaltyTypes.peringkat;
    const manualPenaltyUmum = Math.max(0,
      storedPenaltyTypes.umum - tab4Overtime(duration, timerSettings));
    const isSuperAdmin = ctx.peran === 'SUPERADMIN';
    const isLocked = selectedTimerTeam && Boolean(
      finalMap[tab4TeamKey(selectedTimerTeam.jenjang, selectedTimerTeam.noTampil)] || tab4EventValidated(ctx)
    );
    const timerRunning = String(timerRow[7] || '').toUpperCase() === 'BERJALAN';
    panel.innerHTML = '<div class="tab4-dashboard">' +
      '<section class="card tab4-heading"><div><h2>Rekapitulasi Nilai</h2>' +
      '<p class="hint">Pemantauan per peserta dan slot Juri · pembaruan berkala setiap 15 detik.</p></div>' +
      '<div class="tab4-method"><span>Metode: <b>' + (method === 'KERTAS' ? 'Kertas' : 'Digital') + '</b></span>' +
      (isSuperAdmin ? '<button type="button" class="btn btn-sm btn-outline" data-tab4-method="' +
        (method === 'KERTAS' ? 'DIGITAL' : 'KERTAS') + '">Alih ke ' +
        (method === 'KERTAS' ? 'Digital' : 'Kertas') + '</button>' : '') + '</div></section>' +
      '<section class="tab4-entry-grid">' +
        '<article class="card tab4-entry-card"><h3>Juri Online (JJJ)</h3><p>Juri mengisi nilai dari layar khusus; status kiriman tampil pada matriks.</p></article>' +
        '<article class="card tab4-entry-card"><h3>Pemindai OMR</h3><p>Masuk ke modul pemindai kertas.</p>' +
          '<button type="button" class="btn btn-outline" data-tab4-omr>Buka Pemindai OMR</button></article>' +
        '<article class="card tab4-entry-card"><h3>Input Manual</h3><p>Pilih slot Juri, lalu gunakan kartu tombol atau input massal aspek MANUAL.</p>' +
          '<button type="button" class="btn btn-navy" data-tab4-manual="' +
            esc(teams[0] ? teams[0].noTampil : '') + '" data-tab4-slot="1" ' +
            (teams.length ? '' : 'disabled') + '>Input Nilai</button></article>' +
      '</section>' +
      '<section class="card"><div class="card-title"><h3>Matriks Nilai per Tim × Juri</h3>' +
      '<span class="badge badge-emerald">Emerald: lengkap</span><span class="badge badge-amber">Amber: draf / cek OMR</span>' +
      '<span class="badge badge-coral">Coral: nilai bermasalah / DQ</span></div>' +
      renderTab4Matrix(ctx, teams, slots, claims, finalMap) + '</section>' +
      '<section class="card tab4-timer"><div class="card-title"><h3>Stopwatch Timer &amp; Pelanggaran Lapangan / DP</h3>' +
      '<span class="badge badge-steel">Batas ' + timerSettings.maxSeconds + ' dtk · tarif ' +
      esc(formatNumber(timerSettings.rate)) + ' poin/dtk</span></div>' +
      '<div class="tab4-timer-controls"><label class="field"><span>Pilih tim</span><select class="input" id="tab4-timer-team">' +
        teams.map(function (team) {
          return '<option value="' + esc(team.noTampil) + '"' +
            (selectedTimerTeam && team.noTampil === selectedTimerTeam.noTampil ? ' selected' : '') + '>' +
            esc(team.noTampil + ' — ' + (team.name || team.school)) + '</option>';
        }).join('') + '</select></label>' +
        '<div class="tab4-clock" id="tab4-clock" data-start="' + esc(timerRow[3] || '') +
          '" data-status="' + esc(timerRow[7] || 'BELUM') + '" data-duration="' + duration + '">' +
          '00:00:00</div>' +
        '<label class="field"><span>Penalti Peringkat manual (poin)</span><input class="input" id="tab4-penalty-rank" type="number" min="0" step="0.01" value="' +
          esc(manualPenaltyPeringkat) + '"></label>' +
        '<label class="field"><span>Penalti Umum manual (poin)</span><input class="input" id="tab4-penalty-general" type="number" min="0" step="0.01" value="' +
          esc(manualPenaltyUmum) + '"></label>' +
        '<div class="tab4-timer-actions"><button type="button" class="btn btn-navy" data-tab4-timer="start"' +
          ((isLocked && !isSuperAdmin) || timerRunning ? ' disabled' : '') + '>Mulai</button>' +
          '<button type="button" class="btn btn-outline" data-tab4-timer="stop"' +
          ((isLocked && !isSuperAdmin) || !timerRunning ? ' disabled' : '') + '>Berhenti</button>' +
          '<button type="button" class="btn btn-outline" data-tab4-timer="reset"' +
          (isLocked && !isSuperAdmin ? ' disabled' : '') + '>Reset</button>' +
          '<button type="button" class="btn btn-outline btn-coral" data-tab4-timer="dq"' +
          (isLocked && !isSuperAdmin ? ' disabled' : '') + '>DQ</button></div>' +
          '<button type="button" class="btn btn-outline" data-tab4-timer="penalty"' +
          (isLocked && !isSuperAdmin ? ' disabled' : '') + '>Simpan Penalti</button>' +
        (isLocked && isSuperAdmin ? '<label class="field"><span>Alasan revisi timer wajib</span>' +
          '<input class="input" id="tab4-timer-reason" maxlength="500"></label>' : '') +
        '<p class="hint">Durasi saat ini: ' + duration + ' dtk · denda waktu (Penalti Umum): ' +
          esc(formatNumber(tab4Overtime(duration, timerSettings))) + ' · total tersimpan: ' +
          esc(formatNumber(storedPenalty)) + ' poin.</p></div></section>' +
      (isSuperAdmin ? renderTab4Unlocks(ctx) : '') +
      (isSuperAdmin ? renderTab4Audit(ctx) : '') +
      '<p class="tab4-message" id="tab4-message" role="status">' + esc(tab4State.message) + '</p>' +
      manualEditorMarkup(ctx) + '</div>';
    bindTab4(panel, ctx, teams);
    tab4State.clockTimer = global.setInterval(updateTab4Clock, 1000);
    tab4State.pollTimer = global.setInterval(function () {
      if (!panel.isConnected || panel.hidden) {
        global.clearInterval(tab4State.pollTimer);
        tab4State.pollTimer = null;
        if (tab4State.claimTimer !== null) global.clearInterval(tab4State.claimTimer);
        tab4State.claimTimer = null;
        const claim = tab4State.claim;
        tab4State.claim = null;
        if (claim) releaseTab4Claim(claim);
        return;
      }
      if (typeof ctx.reloadState === 'function') {
        Promise.resolve(ctx.reloadState()).catch(function (error) {
          showTab4Message('Pembaruan matriks gagal: ' + (error.message || 'periksa koneksi.'), 'warning');
        });
      }
    }, 15000);
  }

  function showTab4Message(message, type) {
    tab4State.message = message || '';
    const node = tab4State.panel && tab4State.panel.querySelector('#tab4-message');
    if (node) {
      node.textContent = tab4State.message;
      node.className = 'tab4-message' + (type ? ' ' + type : '');
    }
  }

  function updateTab4Clock() {
    const node = tab4State.panel && tab4State.panel.querySelector('#tab4-clock');
    if (!node || tab4State.panel.hidden) {
      if (tab4State.clockTimer !== null) global.clearInterval(tab4State.clockTimer);
      tab4State.clockTimer = null;
      return;
    }
    const start = Date.parse(node.getAttribute('data-start') || '');
    const status = String(node.getAttribute('data-status') || '').toUpperCase();
    let seconds = Number(node.getAttribute('data-duration')) || 0;
    if (status === 'BERJALAN' && Number.isFinite(start)) {
      seconds = Math.max(0, Math.floor((Date.now() - start) / 1000));
    }
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remainder = seconds % 60;
    node.textContent = [hours, minutes, remainder].map(function (value) {
      return String(value).padStart(2, '0');
    }).join(':');
  }

  function tab4TransactionId() {
    return global.crypto && typeof global.crypto.randomUUID === 'function'
      ? global.crypto.randomUUID()
      : 'tab4-' + Date.now() + '-' + Math.random().toString(16).slice(2);
  }

  async function acquireTab4Claim(ctx, jenjang, noTampil, slot) {
    const api = global.RekapApi;
    if (!api || typeof api.post !== 'function') throw new Error('Modul API belum siap.');
    const result = await api.post('claimRekapInput', {
      kodeEvent: ctx.kodeEvent, jenjang: jenjang, noTampil: noTampil, juriSlot: slot
    });
    if (!result || !result.ok) throw new Error((result && result.error) || 'Claim input gagal.');
    if (!result.data || !result.data.claimed) {
      const owner = result.data && result.data.claim ? result.data.claim.nama : 'pengguna lain';
      throw new Error('Sedang diinput oleh ' + owner + '. Tunggu claim kedaluwarsa lalu coba lagi.');
    }
    return {
      kodeEvent: ctx.kodeEvent,
      jenjang: jenjang,
      noTampil: noTampil,
      juriSlot: slot,
      token: result.data.claimToken,
      expiresAt: result.data.expiresAt
    };
  }

  async function releaseTab4Claim(claim) {
    if (!claim || !global.RekapApi || typeof global.RekapApi.post !== 'function') return;
    try {
      await global.RekapApi.post('releaseRekapInput', {
        kodeEvent: claim.kodeEvent,
        jenjang: claim.jenjang,
        noTampil: claim.noTampil,
        juriSlot: claim.juriSlot,
        claimToken: claim.token
      });
    } catch (error) {
      showTab4Message('Claim akan kedaluwarsa otomatis; pelepasan manual gagal: ' +
        (error.message || 'koneksi gagal.'), 'warning');
    }
  }

  async function openTab4Editor(ctx, noTampil, slot) {
    const team = tab4Teams(ctx, ctx.jenjang).find(function (item) { return item.noTampil === noTampil; });
    if (!team) return;
    if (tab4State.claim) await releaseTab4Claim(tab4State.claim);
    if (tab4State.claimTimer !== null) global.clearInterval(tab4State.claimTimer);
    tab4State.claim = null;
    tab4State.editorTeam = noTampil;
    tab4State.editorSlot = Number(slot) || 1;
    const aspects = tab4Aspects(ctx, ctx.jenjang);
    tab4State.editorAspect = aspects[0] ? aspects[0].code : '';
    tab4State.editorScores = Object.assign(Object.create(null),
      tab4Scores(ctx, team, tab4State.editorSlot));
    try {
      tab4State.claim = await acquireTab4Claim(ctx, ctx.jenjang, noTampil, tab4State.editorSlot);
      renderAdminTab4(tab4State.panel, ctx);
      tab4State.claimTimer = global.setInterval(async function () {
        if (!tab4State.claim) return;
        try {
          const renewed = await acquireTab4Claim(ctx, ctx.jenjang, noTampil, tab4State.editorSlot);
          tab4State.claim.expiresAt = renewed.expiresAt;
          const hint = tab4State.panel.querySelector('.tab4-modal .hint');
          if (hint) hint.textContent = noTampil + ' · J' + tab4State.editorSlot + ' · claim diperpanjang';
        } catch (error) {
          const message = tab4State.panel.querySelector('#tab4-editor-message');
          if (message) message.textContent = error.message || 'Claim input berakhir.';
        }
      }, 30000);
    } catch (error) {
      showTab4Message(error.message || 'Claim input tidak tersedia.', 'warning');
    }
  }

  async function closeTab4Editor() {
    if (tab4State.claimTimer !== null) global.clearInterval(tab4State.claimTimer);
    tab4State.claimTimer = null;
    const claim = tab4State.claim;
    tab4State.claim = null;
    if (claim) await releaseTab4Claim(claim);
    if (tab4State.ctx && tab4State.panel) renderAdminTab4(tab4State.panel, tab4State.ctx);
  }

  function editorScoresForSave(panel, ctx) {
    const aspect = tab4Aspects(ctx, ctx.jenjang).find(function (item) {
      return item.code === tab4State.editorAspect;
    });
    const items = tab4Rubric(ctx, ctx.jenjang).filter(function (item) {
      return item.aspectCode === tab4State.editorAspect;
    });
    if (!aspect || !items.length) throw new Error('Aspek belum memiliki butir penilaian.');
    if (aspect.type === 'MANUAL') {
      const text = panel.querySelector('.tab4-bulk-scores').value.trim();
      const values = text ? text.split(/[,\s;]+/).filter(Boolean).map(parseNumber) : [];
      if (values.length !== items.length || values.some(function (value) { return !Number.isFinite(value); })) {
        throw new Error('Masukkan tepat ' + items.length + ' angka valid, satu per butir.');
      }
      items.forEach(function (item, index) { tab4State.editorScores[item.code] = values[index]; });
    }
    return items.map(function (item) {
      const score = Number(tab4State.editorScores[item.code]);
      if (!Number.isFinite(score) || score < 0 || score > item.maxScore) {
        throw new Error('Nilai "' + item.name + '" harus 0 sampai ' + item.maxScore + '.');
      }
      return { itemCode: item.code, score: score };
    });
  }

  async function saveTab4ManualScores(panel, ctx) {
    if (!tab4State.claim) throw new Error('Claim input tidak aktif.');
    const scores = editorScoresForSave(panel, ctx);
    const reason = panel.querySelector('#tab4-revision-reason');
    const api = global.RekapApi;
    const result = await api.post('saveManualScores', {
      transaction_id: tab4TransactionId(),
      kodeEvent: ctx.kodeEvent,
      jenjang: ctx.jenjang,
      noTampil: tab4State.editorTeam,
      juriSlot: tab4State.editorSlot,
      aspectCode: tab4State.editorAspect,
      scores: scores,
      claimToken: tab4State.claim.token,
      alasan: reason ? reason.value.trim() : ''
    });
    if (!result || !result.ok) throw new Error((result && result.error) || 'Nilai manual gagal disimpan.');
    if (tab4State.claimTimer !== null) global.clearInterval(tab4State.claimTimer);
    tab4State.claimTimer = null;
    tab4State.claim = null;
    showTab4Message(result.data && result.data.revised
      ? 'Revisi resmi berhasil dicatat pada Audit_Log.'
      : 'Nilai manual berhasil disimpan dan dicatat pada Audit_Log.');
    await ctx.reloadState();
  }

  async function saveTab4Timer(panel, ctx, action) {
    const team = tab4Teams(ctx, ctx.jenjang).find(function (item) {
      return item.noTampil === String(panel.querySelector('#tab4-timer-team').value);
    });
    if (!team) throw new Error('Pilih tim lebih dahulu.');
    const current = tab4TimerRow(ctx, team);
    const now = new Date().toISOString();
    let start = String(current[3] || '');
    let stop = String(current[4] || '');
    let status = String(current[7] || 'BELUM').toUpperCase();
    let manualPeringkat = Number(panel.querySelector('#tab4-penalty-rank').value);
    let manualUmum = Number(panel.querySelector('#tab4-penalty-general').value);
    if (!Number.isFinite(manualPeringkat) || manualPeringkat < 0 ||
        !Number.isFinite(manualUmum) || manualUmum < 0) {
      throw new Error('Penalti manual tidak boleh negatif.');
    }
    if (action === 'start') {
      start = now;
      stop = '';
      status = 'BERJALAN';
    } else if (action === 'stop') {
      if (!start) throw new Error('Timer belum dimulai.');
      stop = now;
      status = 'SELESAI';
    } else if (action === 'reset') {
      start = '';
      stop = '';
      status = 'BELUM';
      manualPeringkat = 0;
      manualUmum = 0;
    } else if (action === 'dq') {
      if (!start) start = now;
      if (!stop) stop = now;
      status = 'DQ';
    }
    const result = await global.RekapApi.post('saveTimerLapangan', {
      transaction_id: tab4TransactionId(),
      kodeEvent: ctx.kodeEvent,
      jenjang: ctx.jenjang,
      noTampil: team.noTampil,
      waktuMulai: start,
      waktuSelesai: stop,
      status: status,
      penaltiPeringkatManual: manualPeringkat,
      penaltiUmumManual: manualUmum,
      alasan: panel.querySelector('#tab4-timer-reason')
        ? panel.querySelector('#tab4-timer-reason').value.trim()
        : ''
    });
    if (!result || !result.ok) throw new Error((result && result.error) || 'Timer gagal disimpan.');
    showTab4Message(action === 'dq' ? 'Status DQ disimpan.' : 'Data timer diperbarui.');
    await ctx.reloadState();
  }

  async function finalizeTab4Team(ctx, noTampil) {
    const confirmText = 'Validasi final akan mengunci nilai tim. Pastikan seluruh nilai Juri sudah benar.';
    let accepted = true;
    if (global.Swal && typeof global.Swal.fire === 'function') {
      const answer = await global.Swal.fire({
        title: 'Validasi final tim?',
        text: confirmText,
        showCancelButton: true,
        confirmButtonText: 'Validasi Final',
        cancelButtonText: 'Batal'
      });
      accepted = answer.isConfirmed;
    } else {
      accepted = global.confirm(confirmText);
    }
    if (!accepted) return;
    const result = await global.RekapApi.post('validateFinalTeam', {
      transaction_id: tab4TransactionId(),
      kodeEvent: ctx.kodeEvent,
      jenjang: ctx.jenjang,
      noTampil: noTampil
    });
    if (!result || !result.ok) throw new Error((result && result.error) || 'Validasi final gagal.');
    showTab4Message('Tim ' + noTampil + ' berhasil dikunci sebagai hasil final.');
    await ctx.reloadState();
  }

  async function changeTab4Method(ctx, method) {
    let alasan = '';
    if (global.Swal && typeof global.Swal.fire === 'function') {
      const answer = await global.Swal.fire({
        title: 'Alih metode nilai?',
        text: 'Perubahan metode dicatat pada Audit_Log.',
        input: 'textarea',
        inputPlaceholder: 'Alasan wajib diisi',
        showCancelButton: true,
        confirmButtonText: 'Simpan Metode',
        cancelButtonText: 'Batal'
      });
      if (!answer.isConfirmed) return;
      alasan = String(answer.value || '').trim();
    } else {
      alasan = String(global.prompt('Alasan alih metode:') || '').trim();
    }
    if (!alasan) throw new Error('Alasan alih metode wajib diisi.');
    const result = await global.RekapApi.post('setScoringMethod', {
      transaction_id: tab4TransactionId(),
      kodeEvent: ctx.kodeEvent,
      metode: method,
      alasan: alasan
    });
    if (!result || !result.ok) throw new Error((result && result.error) || 'Alih metode gagal.');
    await ctx.reloadState();
  }

  function bindTab4(panel, ctx, teams) {
    panel.onkeydown = function (event) {
      const current = event.target.closest
        ? event.target.closest('[data-tab4-score], [data-tab4-manual], [data-tab4-timer]')
        : null;
      const directions = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1]
      };
      const direction = directions[event.key];
      if (!current || !direction) return;

      const group = current.closest('.juri-score-options') ||
        current.closest('tbody') ||
        current.closest('.tab4-timer-actions') ||
        panel;
      const candidates = Array.from(group.querySelectorAll(
        '[data-tab4-score]:not(:disabled), [data-tab4-manual]:not(:disabled), [data-tab4-timer]:not(:disabled)'
      )).filter(function (button) {
        return button !== current && button.getClientRects().length > 0;
      });
      const currentRect = current.getBoundingClientRect();
      const currentX = currentRect.left + currentRect.width / 2;
      const currentY = currentRect.top + currentRect.height / 2;
      const dx = direction[0];
      const dy = direction[1];
      const next = candidates.map(function (button) {
        const rect = button.getBoundingClientRect();
        const x = rect.left + rect.width / 2;
        const y = rect.top + rect.height / 2;
        const primary = dx ? (x - currentX) * dx : (y - currentY) * dy;
        if (primary <= 0) return null;
        const secondary = dx ? Math.abs(y - currentY) : Math.abs(x - currentX);
        return { button: button, distance: primary + secondary * 2 };
      }).filter(Boolean).sort(function (a, b) {
        return a.distance - b.distance;
      })[0];
      if (next) {
        event.preventDefault();
        next.button.focus();
      }
    };
    panel.onchange = function (event) {
      if (event.target.id === 'tab4-timer-team') {
        tab4State.timerTeam = event.target.value;
        renderAdminTab4(panel, ctx);
      } else if (event.target.id === 'tab4-editor-aspect') {
        tab4State.editorAspect = event.target.value;
        const team = teams.find(function (item) { return item.noTampil === tab4State.editorTeam; });
        if (team) {
          tab4State.editorScores = Object.assign(Object.create(null),
            tab4Scores(ctx, team, tab4State.editorSlot));
        }
        renderAdminTab4(panel, ctx);
      }
    };
    panel.onclick = function (event) {
      const manual = event.target.closest ? event.target.closest('[data-tab4-manual]') : null;
      if (manual) {
        openTab4Editor(ctx, manual.getAttribute('data-tab4-manual'), manual.getAttribute('data-tab4-slot'))
          .catch(function (error) { showTab4Message(error.message || 'Editor manual gagal dibuka.', 'error'); });
        return;
      }
      const score = event.target.closest ? event.target.closest('[data-tab4-score]') : null;
      if (score) {
        const scoreCode = score.getAttribute('data-tab4-code');
        const scoreValue = score.getAttribute('data-tab4-score');
        tab4State.editorScores[scoreCode] = Number(scoreValue);
        renderAdminTab4(panel, ctx);
        const focusedScore = Array.from(panel.querySelectorAll('[data-tab4-score]')).find(function (button) {
          return button.getAttribute('data-tab4-code') === scoreCode &&
            button.getAttribute('data-tab4-score') === scoreValue;
        });
        if (focusedScore) focusedScore.focus();
        return;
      }
      if (event.target.closest && event.target.closest('[data-tab4-close]')) {
        closeTab4Editor();
        return;
      }
      if (event.target.closest && event.target.closest('[data-tab4-save]')) {
        saveTab4ManualScores(panel, ctx).catch(function (error) {
          const message = panel.querySelector('#tab4-editor-message');
          if (message) message.textContent = error.message || 'Nilai manual gagal disimpan.';
        });
        return;
      }
      const timer = event.target.closest ? event.target.closest('[data-tab4-timer]') : null;
      if (timer) {
        saveTab4Timer(panel, ctx, timer.getAttribute('data-tab4-timer')).catch(function (error) {
          showTab4Message(error.message || 'Perubahan timer gagal disimpan.', 'error');
        });
        return;
      }
      const finalize = event.target.closest ? event.target.closest('[data-tab4-finalize]') : null;
      if (finalize) {
        finalizeTab4Team(ctx, finalize.getAttribute('data-tab4-finalize')).catch(function (error) {
          showTab4Message(error.message || 'Validasi final gagal.', 'error');
        });
        return;
      }
      const unlock = event.target.closest ? event.target.closest('[data-juri-unlock]') : null;
      if (unlock) {
        const locks = [];
        rowsOf(ctx, 'Audit_Log').forEach(function (row) {
          const action = String(row[3] || '').trim();
          if (action !== 'KIRIM_NILAI_JURI' && action !== 'BUKA_KUNCI_NILAI_JURI') return;
          const match = /^JURI_SUBMISSION\|([^|]+)\|([^|]+)\|(\d+)(?:\||$)/.exec(String(row[5] || ''));
          if (!match) return;
          const key = match[1] + '|' + match[2] + '|' + match[3];
          const existing = locks.find(function (item) {
            return item.key === key;
          });
          if (existing) existing.locked = action === 'KIRIM_NILAI_JURI';
          else locks.push({
            key: key,
            jenjang: match[1],
            noTampil: match[2],
            juriSlot: Number(match[3]),
            waktu: String(row[0] || ''),
            namaJuri: String(row[1] || ''),
            locked: action === 'KIRIM_NILAI_JURI'
          });
        });
        const activeLocks = locks.filter(function (item) { return item.locked; });
        const item = activeLocks[Number(unlock.getAttribute('data-juri-unlock'))];
        if (item) unlockJuriTeam(panel, ctx, item, unlock);
        return;
      }
      const method = event.target.closest ? event.target.closest('[data-tab4-method]') : null;
      if (method) {
        changeTab4Method(ctx, method.getAttribute('data-tab4-method')).catch(function (error) {
          showTab4Message(error.message || 'Alih metode gagal.', 'error');
        });
        return;
      }
      if (event.target.closest && event.target.closest('[data-tab4-omr]')) {
        const omr = global.RekapOMRScanner;
        if (omr && typeof omr.open === 'function') {
          omr.open({ panel: panel, ctx: ctx, jenjang: ctx.jenjang });
        } else {
          showTab4Message('Modul Pemindai OMR belum tersedia. Modul tersebut akan diisi pada Prompt 13.', 'warning');
        }
      }
    };
  }

  async function unlockJuriTeam(panel, ctx, item, button) {
    let alasan = '';
    if (global.Swal && typeof global.Swal.fire === 'function') {
      const response = await global.Swal.fire({
        title: 'Buka kunci nilai Juri?',
        text: 'Berikan alasan pembukaan kunci. Nilai sebelumnya tetap tersimpan.',
        input: 'textarea',
        inputPlaceholder: 'Alasan wajib diisi',
        showCancelButton: true,
        confirmButtonText: 'Buka Kunci',
        cancelButtonText: 'Batal'
      });
      if (!response.isConfirmed) return;
      alasan = String(response.value || '').trim();
    } else {
      alasan = String(global.prompt('Alasan pembukaan kunci:') || '').trim();
    }
    if (!alasan) {
      global.alert('Alasan pembukaan kunci wajib diisi.');
      return;
    }
    const api = global.RekapApi;
    if (!api || typeof api.post !== 'function') {
      global.alert('Modul API belum siap.');
      return;
    }
    button.disabled = true;
    try {
      const transactionId = global.crypto && global.crypto.randomUUID
        ? global.crypto.randomUUID()
        : 'unlock-' + Date.now() + '-' + Math.random().toString(16).slice(2);
      const result = await api.post('unlockJuriSubmission', {
        transaction_id: transactionId,
        kodeEvent: ctx.kodeEvent,
        jenjang: item.jenjang,
        noTampil: item.noTampil,
        juriSlot: item.juriSlot,
        alasan: alasan
      });
      if (!result || !result.ok) {
        throw new Error((result && result.error) || 'Pembukaan kunci gagal.');
      }
      if (typeof ctx.reloadState === 'function') await ctx.reloadState();
    } catch (error) {
      global.alert(error.message || 'Pembukaan kunci gagal.');
      button.disabled = false;
    }
  }

  global.RekapTabRekapNilai = {
    init: function (panel, ctx) {
      if (panel) renderAdminTab4(panel, ctx || {});
    }
  };

  global.RekapLayarJuri = {
    init: function (panel, ctx) {
      if (!panel) return;
      if (juriState.pollTimer !== null) {
        global.clearInterval(juriState.pollTimer);
        juriState.pollTimer = null;
      }
      if (juriState.claimTimer !== null) {
        global.clearInterval(juriState.claimTimer);
        juriState.claimTimer = null;
      }
      const safeCtx = ctx || {};
      const loadId = ++juriState.loadId;
      panel.innerHTML = '<div class="card"><h2>Memuat tugas penilaian…</h2></div>';
      hydrateJuri(safeCtx, panel, loadId).catch(function (error) {
        if (loadId !== juriState.loadId) return;
        panel.innerHTML = '<div class="card juri-empty"><h2>Layar Penilaian Juri</h2>' +
          '<p class="banner error">' + esc(error.message || 'Data tugas Juri tidak dapat dimuat.') + '</p></div>';
      });
    }
  };
})(window);

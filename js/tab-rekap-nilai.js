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
    tasks: [],
    taskTabs: [],
    rekapAspects: [],
    rekapRubric: [],
    selectedTeam: '',
    selectedJenjang: '',
    selectedAspect: '',
    selectedTask: '',
    filterEmpty: false,
    drafts: Object.create(null),
    localSubmissions: Object.create(null),
    pendingByTeam: Object.create(null),
    serverLocked: Object.create(null),
    serverOwners: Object.create(null),
    finalized: Object.create(null),
    localLocked: Object.create(null),
    editingTeams: Object.create(null),
    penaltyDrafts: Object.create(null),
    penaltyDraftWrites: Object.create(null),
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
    editorAspectCodes: [],
    editorFormKey: '',
    editorDrafts: Object.create(null),
    editorBulkDrafts: Object.create(null),
    editorTeam: '',
    editorSlot: 1,
    editorSource: 'KERTAS',
    timerTeam: '',
    message: ''
  };
  const CHOICE_COLOR_CLASSES = {
    coral: 'choice-tone-coral',
    amber: 'choice-tone-amber',
    steel: 'choice-tone-steel',
    teal: 'choice-tone-teal',
    emerald: 'choice-tone-emerald',
    navy: 'choice-tone-navy'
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

  function parseJsonArray(value) {
    if (Array.isArray(value)) return value;
    if (!String(value || '').trim()) return [];
    try {
      const parsed = JSON.parse(String(value));
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      return [];
    }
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
    return ['juri-submission', ctx.kodeEvent, jenjang, slot, ctx.session.username, noTampil].join(':');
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

  function formatDuration(seconds) {
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    return Math.floor(total / 60) + ':' + String(total % 60).padStart(2, '0');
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
    const ownerMap = Object.create(null);
    const finalizedMap = Object.create(null);
    const roleContext = ctx.state.roleContext || {};
    (roleContext.lockedTeams || []).forEach(function (entry) {
      const noTampil = String(entry.noTampil || '');
      const jenjang = String(entry.jenjang || '');
      ownerMap[jenjang + '|' + noTampil] = String(entry.username || '');
      if (!juriState.jenjang || jenjang === juriState.jenjang) {
        lockMap[noTampil] = true;
        ownerMap[noTampil] = String(entry.username || '');
      }
    });
    (roleContext.finalizedTeams || []).forEach(function (entry) {
      const noTampil = String(entry.noTampil || '');
      const jenjang = String(entry.jenjang || '');
      finalizedMap[jenjang + '|' + noTampil] = true;
      if (!juriState.jenjang || jenjang === juriState.jenjang) {
        lockMap[noTampil] = true;
        finalizedMap[noTampil] = true;
      }
    });
    juriState.serverOwners = ownerMap;
    juriState.finalized = finalizedMap;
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
          payload.jenjang !== jenjang || !teamSet[String(payload.noTampil || '')] ||
          (payload.clientRole === 'JURI' &&
            String(payload.clientUsername || '').toLowerCase() !==
              String(ctx.session.username || '').toLowerCase())) return;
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

  function juriEventLocked() {
    const overview = juriState.ctx && juriState.ctx.state ? juriState.ctx.state.overview || {} : {};
    const status = String(overview.Status_Validasi_Nilai || overview.Freeze_Nilai || '').trim().toUpperCase();
    return ['TERVALIDASI', 'VALIDATED', 'FINAL', 'FREEZE', 'TRUE', 'LOCKED'].indexOf(status) !== -1;
  }

  function teamStatus(noTampil) {
    if (juriState.serverLocked[noTampil]) {
      return juriState.serverOwners[noTampil] === String((juriState.ctx.session || {}).username || '')
        ? { text: 'Terkirim • dapat diubah', className: 'badge-emerald' }
        : { text: 'Terkunci • Terkirim', className: 'badge-emerald' };
    }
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
    const username = juriState.ctx && juriState.ctx.session
      ? String(juriState.ctx.session.username || '')
      : '';
    const ownSubmission = juriState.serverLocked[noTampil] &&
      juriState.serverOwners[noTampil] === username;
    return Boolean(juriEventLocked() || (juriState.serverLocked[noTampil] &&
        (!ownSubmission || !juriState.editingTeams[noTampil] || juriState.finalized[noTampil])) ||
      juriState.pendingByTeam[noTampil] ||
      juriState.localLocked[noTampil] || juriState.claimBlockedTeam === noTampil);
  }

  function canReviseTeam(noTampil) {
    const username = juriState.ctx && juriState.ctx.session
      ? String(juriState.ctx.session.username || '')
      : '';
    return Boolean(juriState.serverLocked[noTampil] &&
      juriState.serverOwners[noTampil] === username &&
      !juriEventLocked() && !juriState.finalized[noTampil] && !juriState.pendingByTeam[noTampil] &&
      !juriState.localLocked[noTampil]);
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
      const activeTab = currentTaskTab();
      if (!juriState.selectedTeam || !juriState.ctx || juriState.ctx !== ctx ||
          !activeTab || activeTab.id.indexOf('score:') !== 0) return;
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
    const activeTab = currentTaskTab();
    const teamPool = activeTab && (activeTab.id === 'PENGURANGAN' || activeTab.id === 'REKAP')
      ? juriState.rekapTeams
      : juriState.teams;
    return teamPool.find(function (team) {
      return team.noTampil === juriState.selectedTeam &&
        (!juriState.selectedJenjang || team.jenjang === juriState.selectedJenjang);
    }) || null;
  }

  function teamSelectionKey(team) {
    return team.jenjang + '|' + team.noTampil;
  }

  function selectedAspect() {
    return juriState.aspects.find(function (item) { return item.code === juriState.selectedAspect; }) || null;
  }

  function aspectKey(aspect) {
    return String((aspect && (aspect.code || aspect.name)) || '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  }

  function makeTaskTabs() {
    const tabs = [];
    const addAspectTab = function (id, label, matcher) {
      const aspects = juriState.aspects.filter(function (aspect) {
        return matcher.test(aspectKey(aspect));
      });
      if (!aspects.length) return;
      tabs.push({ id: id, label: label, aspectCodes: aspects.map(function (aspect) { return aspect.code; }) });
    };
    if (juriState.tasks.indexOf('PBB_DANTON') !== -1) {
      addAspectTab('score:PBB_DANTON', 'PBB & Danton', /PBB|DANTON/);
    }
    if (juriState.tasks.indexOf('VARIASI_FORMASI') !== -1) {
      addAspectTab('score:VARIASI', 'Variasi', /VARIASI/);
      addAspectTab('score:FORMASI', 'Formasi', /FORMASI/);
    }
    if (juriState.tasks.indexOf('KOSTUM') !== -1) {
      addAspectTab('score:KOSTUM', 'Kostum', /KOSTUM/);
    }
    if (juriState.tasks.indexOf('PENGURANGAN') !== -1) {
      tabs.push({ id: 'PENGURANGAN', label: 'Pengurangan Poin', aspectCodes: [] });
    }
    if (juriState.tasks.indexOf('REKAP') !== -1) {
      tabs.push({ id: 'REKAP', label: 'Rekap Nilai', aspectCodes: [] });
    }
    juriState.taskTabs = tabs;
    if (!tabs.some(function (tab) { return tab.id === juriState.selectedTask; })) {
      juriState.selectedTask = tabs[0] ? tabs[0].id : '';
    }
  }

  function currentTaskTab() {
    return juriState.taskTabs.find(function (tab) { return tab.id === juriState.selectedTask; }) || null;
  }

  function taskRubric(tab) {
    if (!tab) return [];
    return juriState.rubric.filter(function (item) {
      return tab.aspectCodes.indexOf(item.aspectCode) !== -1;
    });
  }

  function teamParity(noTampil) {
    const number = Number.parseInt(String(noTampil || '').replace(/\D/g, ''), 10);
    return Number.isFinite(number) ? (number % 2 ? 'Ganjil' : 'Genap') : '';
  }

  function timerForTeam(ctx, team) {
    const data = ctx.state.tabs.Timer_Lapangan || {};
    const headers = data.headers || [];
    const row = (data.rows || []).find(function (entry) {
      return String(entry[headers.indexOf('No_Tampil')] || '').trim() === team.noTampil &&
        String(entry[headers.indexOf('Jenjang')] || '').trim() === team.jenjang;
    });
    if (!row) return null;
    const statusIndex = headers.indexOf('Status');
    const durationIndex = headers.indexOf('Durasi_Detik');
    const status = statusIndex >= 0 ? String(row[statusIndex] || '') : '';
    const duration = durationIndex >= 0 ? Number(row[durationIndex]) : NaN;
    if (!status && !Number.isFinite(duration)) return null;
    return {
      status: status || 'Belum tercatat',
      duration: Number.isFinite(duration) && duration > 0 ? formatDuration(duration) : ''
    };
  }

  function scoreCard(item, index, editable, aspect) {
    const selected = scoreFor(juriState.selectedTeam, item.code);
    const isManual = aspect && aspect.type === 'MANUAL';
    const count = Math.min(9, Math.max(5, Math.round(Number(aspect && aspect.columns) || 5)));
    const groups = aspect && Array.isArray(aspect.groups) ? aspect.groups : [];
    const options = isManual
      ? '<label class="field juri-manual-field"><span>Nilai angka</span><input type="text" inputmode="numeric" pattern="[0-9.]*" class="input juri-manual-score" data-item-code="' +
        esc(item.code) + '" value="' + esc(formatNumber(selected)) + '" aria-label="Nilai ' + esc(item.name) + '"' +
        (editable ? '' : ' disabled') + '></label>'
      : '<div class="juri-score-options" role="group" aria-label="Pilih nilai untuk ' + esc(item.name) + '">' +
        [0].concat(Array.isArray(item.choices) && item.choices.length
          ? item.choices
          : Array.from({ length: count }, function (_, optionIndex) { return optionIndex + 1; }))
          .map(function (value, optionIndex) {
          const groupLabel = Number(value) === 0 ? '0' : String((item.choiceGroups || [])[optionIndex - 1] || '');
          const group = groups.find(function (entry) { return entry.label === groupLabel; });
          const tone = Number(value) === 0 ? 'steel' : group && group.color || 'steel';
          const active = isSelectedValue(selected, value);
          return '<button type="button" class="juri-score-pill ' +
            (CHOICE_COLOR_CLASSES[tone] || CHOICE_COLOR_CLASSES.steel) + (active ? ' is-selected' : '') +
            '" data-juri-score="' + value + '" data-item-code="' + esc(item.code) + '" aria-pressed="' +
            (active ? 'true' : 'false') + '" aria-label="Nilai ' + value +
            (groupLabel && groupLabel !== '0' ? ', grup ' + esc(groupLabel) : '') + ' untuk ' + esc(item.name) + '"' +
            (editable ? '' : ' disabled') + '><span>' + esc(value) + '</span>' +
            (groupLabel !== '0' ? '<small>' + esc(groupLabel) + '</small>' : '') + '</button>';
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
    const activeTab = currentTaskTab();
    const isScoreTab = Boolean(activeTab && activeTab.id.indexOf('score:') === 0);
    const availableTeams = activeTab && (activeTab.id === 'PENGURANGAN' || activeTab.id === 'REKAP')
      ? juriState.rekapTeams
      : juriState.teams;
    const teamOptions = activeTab && activeTab.id === 'REKAP'
      ? []
      : (availableTeams.length ? availableTeams : juriState.teams);
    const renderTeam = team && teamOptions.some(function (item) {
      return item.noTampil === team.noTampil && item.jenjang === team.jenjang;
    }) ? team : (teamOptions[0] || null);
    if (renderTeam && (!team || renderTeam.noTampil !== team.noTampil ||
        renderTeam.jenjang !== team.jenjang)) {
      juriState.selectedTeam = renderTeam.noTampil;
      juriState.selectedJenjang = renderTeam.jenjang;
    }
    const currentTeam = renderTeam;
    const teamStatusValue = currentTeam ? teamStatus(currentTeam.noTampil) : null;
    const editable = currentTeam && !teamIsLocked(currentTeam.noTampil);
    const visibleRubric = isScoreTab ? taskRubric(activeTab) : [];
    const allFilled = isScoreTab && currentTeam && juriState.rubric.length > 0 &&
      juriState.rubric.every(function (item) { return !scoreIsBlank(currentTeam.noTampil, item.code); });
    const failedPending = Object.keys(juriState.pendingByTeam).some(function (no) {
      return juriState.pendingByTeam[no].status === 'failed';
    }) || (global.RekapDB && global.RekapDB.getQueue
      ? global.RekapDB.getQueue().some(function (item) {
        return item.status === 'failed' &&
          ['submitJuriScores', 'saveTimerLapangan'].indexOf(item.action) !== -1;
      })
      : false);
    const message = juriState.message;
    const timer = currentTeam ? timerForTeam(ctx, currentTeam) : null;
    const taskNav = juriState.taskTabs.map(function (tab) {
      const tabItems = taskRubric(tab);
      const scoreTeam = juriState.teams.find(function (item) {
        return item.noTampil === juriState.selectedTeam &&
          item.jenjang === (juriState.selectedJenjang || juriState.jenjang);
      });
      const complete = tabItems.length > 0 && scoreTeam &&
        tabItems.every(function (item) { return !scoreIsBlank(scoreTeam.noTampil, item.code); });
      return '<button type="button" class="juri-task-tab' +
        (tab.id === juriState.selectedTask ? ' active' : '') + (complete ? ' is-complete' : '') +
        '" data-juri-task="' + esc(tab.id) + '" aria-pressed="' +
        (tab.id === juriState.selectedTask ? 'true' : 'false') + '">' +
        (complete ? '<span aria-hidden="true">✓</span> ' : '') + esc(tab.label) + '</button>';
    }).join('');
    let taskContent = '';
    let footer = '';
    if ((!currentTeam && activeTab && activeTab.id !== 'REKAP') || !juriState.taskTabs.length) {
      taskContent = '<div class="card juri-empty"><h2>Tugas Juri</h2>' +
        '<p class="hint">Belum ada peserta atau tugas yang dapat ditampilkan.</p></div>';
    } else if (activeTab && activeTab.id === 'REKAP') {
      taskContent = renderJuriRekap(ctx);
    } else if (activeTab && activeTab.id === 'PENGURANGAN') {
      taskContent = renderJuriPenalty(ctx, currentTeam);
    } else if (isScoreTab && currentTeam) {
      const aspectSections = activeTab.aspectCodes.map(function (aspectCode) {
        const aspect = juriState.aspects.find(function (item) { return item.code === aspectCode; });
        const aspectItems = visibleRubric.filter(function (item) { return item.aspectCode === aspectCode; });
        if (!aspect) return '';
        return '<section class="juri-aspect-section" aria-label="Aspek ' + esc(aspect.name) + '">' +
          (activeTab.aspectCodes.length > 1 ? '<h2>' + esc(aspect.name) + '</h2>' : '') +
          (aspectItems.length
            ? aspectItems.map(function (item) {
              return scoreCard(item, juriState.rubric.indexOf(item), editable, aspect);
            }).join('')
            : '<div class="card"><p class="hint">Belum ada butir pada aspek ini.</p></div>') +
        '</section>';
      }).join('');
      const totalFilled = juriState.rubric.filter(function (item) {
        return !scoreIsBlank(currentTeam.noTampil, item.code);
      }).length;
      const reviseButton = canReviseTeam(currentTeam.noTampil) && !juriState.editingTeams[currentTeam.noTampil]
        ? '<button type="button" class="btn btn-outline" id="juri-edit">Ubah Nilai</button>'
        : '';
      taskContent = '<section class="juri-score-list" aria-label="Butir penilaian">' +
        (aspectSections || '<p class="hint">Tidak ada butir pada tugas ini.</p>') + '</section>';
      footer = '<footer class="juri-bottom-bar">' +
        '<div class="juri-total"><span>Total Poin Sementara</span><strong id="juri-total-points">' +
          esc(formatNumber(teamTotal(currentTeam.noTampil))) + '</strong><small id="juri-progress">' +
          totalFilled + '/' + juriState.rubric.length + ' butir terisi</small></div>' +
        '<nav class="juri-minimap" aria-label="Lompat ke nomor butir">' +
          visibleRubric.map(function (item) {
            const index = juriState.rubric.indexOf(item);
            const blank = scoreIsBlank(currentTeam.noTampil, item.code);
            return '<button type="button" class="juri-map-dot' + (blank ? ' is-empty' : '') +
              '" data-juri-jump="' + index + '" title="' + esc(item.name) + '"' +
              (juriState.filterEmpty && !blank ? ' hidden' : '') + '>' + (index + 1) + '</button>';
          }).join('') +
        '</nav>' +
        '<label class="juri-empty-filter"><input type="checkbox" id="juri-empty-filter"' +
          (juriState.filterEmpty ? ' checked' : '') + '> Butir Kosong</label>' +
        (failedPending ? '<button type="button" class="btn btn-outline" id="juri-retry">Ulangi Sinkronisasi</button>' : '') +
        reviseButton +
        '<button type="button" class="btn btn-navy juri-submit" id="juri-submit"' +
          (editable && allFilled && !juriState.saving ? '' : ' disabled') + '>' +
          (juriState.saving ? 'Menyimpan…' :
            (juriState.editingTeams[currentTeam.noTampil] ? 'Simpan Perubahan' : 'Simpan &amp; Kirim')) +
        '</button></footer>';
    }
    panel.innerHTML = '<div class="juri-workspace">' +
      (teamOptions.length ? '<section class="juri-selection-bar card">' +
        '<label class="field"><span>Pilih tim</span><select class="input" id="juri-team-select">' +
          teamOptions.map(function (item) {
            const status = teamStatus(item.noTampil);
            return '<option value="' + esc(teamSelectionKey(item)) + '"' +
              (currentTeam && item.noTampil === currentTeam.noTampil && item.jenjang === currentTeam.jenjang
                ? ' selected' : '') + '>' +
              esc(item.noTampil + ' — ' + item.school + ' [' + item.jenjang + ']') +
              (status.text.indexOf('Terkunci') === 0 || status.text.indexOf('Terkirim') === 0 ? ' (' + status.text + ')' : '') +
            '</option>';
          }).join('') +
        '</select></label>' +
        '<button type="button" class="btn btn-outline juri-team-step" data-juri-step="-1" aria-label="Tim sebelumnya">Back</button>' +
        '<button type="button" class="btn btn-outline juri-team-step" data-juri-step="1" aria-label="Tim berikutnya">Next</button>' +
        (currentTeam ? '<span class="badge badge-steel">' + esc(teamParity(currentTeam.noTampil)) + '</span>' : '') +
        (teamStatusValue ? '<span class="badge ' + teamStatusValue.className + '" id="juri-team-status">' +
          esc(teamStatusValue.text) + '</span>' : '') +
        (timer ? '<span class="juri-time-box"><small>WAKTU TAMPIL</small><strong>' +
          esc(timer.duration || timer.status) + '</strong>' +
          (timer.duration ? '<span>' + esc(timer.status) + '</span>' : '') + '</span>' : '') +
      '</section>' : '') +
      '<nav class="juri-task-tabs" aria-label="Tugas Juri">' + taskNav + '</nav>' +
      '<p class="juri-message" id="juri-message" role="status"' + (message ? '' : ' hidden') + '>' + esc(message) + '</p>' +
      (failedPending && activeTab && activeTab.id === 'PENGURANGAN'
        ? '<button type="button" class="btn btn-outline" id="juri-retry">Ulangi Sinkronisasi</button>' : '') +
      taskContent +
      footer +
    '</div>';
    bindJuri(panel, ctx);
  }

  function renderJuriPenalty(ctx, team) {
    if (!team) return '<div class="card juri-empty"><p class="hint">Tidak ada tim yang dapat dipilih.</p></div>';
    const settings = tab4TimerSettings(ctx);
    const timerRow = tab4TimerRow(ctx, team);
    const quantities = Object.assign({}, tab4ManualPenaltyQuantities(ctx, timerRow));
    const draft = juriState.penaltyDrafts[team.jenjang + '|' + team.noTampil];
    if (draft) Object.keys(draft).forEach(function (code) { quantities[code] = draft[code]; });
    const locked = juriEventLocked() || Boolean(juriState.finalized[team.jenjang + '|' + team.noTampil] ||
      juriState.finalized[team.noTampil]);
    return '<section class="card juri-penalty-card">' +
      '<div class="card-title"><h2>Pengurangan Poin</h2><span class="hint">' +
      esc(team.school + ' • ' + team.jenjang) + '</span></div>' +
      '<p class="hint">Masukkan jumlah sesuai satuan. Penalti dihitung dan dicatat oleh server.</p>' +
      renderTab4PenaltyInputs(settings, quantities, locked) +
      '<p class="juri-message" id="juri-penalty-message" role="status" hidden></p>' +
      '<button type="button" class="btn btn-navy" id="juri-penalty-save"' +
        (locked ? ' disabled' : '') + '>Simpan Pengurangan</button>' +
      '</section>';
  }

  function rekapAspectProgress(ctx, team, aspect) {
    const tab = ctx.state.tabs[teamTabName(team.jenjang, team.noTampil)];
    if (!tab || !Array.isArray(tab.rows)) return 'Belum ada nilai';
    const rubric = juriState.rekapRubric.filter(function (item) {
      return item.jenjang === team.jenjang && item.aspectCode === aspect.code;
    });
    if (!rubric.length) return 'Belum ada butir';
    const headers = tab.headers || [];
    const codeIndex = headers.indexOf('Kode_Aba');
    const juryColumns = headers.map(function (header, index) {
      return /^J\d+$/i.test(String(header || '').trim()) ? index : -1;
    }).filter(function (index) { return index >= 0; });
    const rowByCode = Object.create(null);
    tab.rows.forEach(function (row) {
      if (codeIndex >= 0) rowByCode[String(row[codeIndex] || '').trim()] = row;
    });
    let completeJuries = 0;
    juryColumns.forEach(function (column) {
      const complete = rubric.every(function (item) {
        const row = rowByCode[item.code];
        const value = row && row[column];
        return value !== '' && value != null && Number.isFinite(Number(value));
      });
      if (complete) completeJuries++;
    });
    const juryNames = juryColumns.map(function (column) { return String(headers[column] || 'Juri'); });
    const details = rubric.map(function (item) {
      const row = rowByCode[item.code];
      return '<tr><th>' + esc(item.name) + '</th>' + juryColumns.map(function (column) {
        const value = row && row[column] !== '' && row[column] != null ? row[column] : '—';
        return '<td>' + esc(value) + '</td>';
      }).join('') + '</tr>';
    }).join('');
    return '<span>' + completeJuries + '/' + juryColumns.length + ' juri lengkap</span>' +
      '<details class="juri-rekap-details"><summary>Lihat nilai</summary><div class="table-wrap">' +
      '<table class="data-table"><thead><tr><th>Butir</th>' +
      juryNames.map(function (name) { return '<th>' + esc(name) + '</th>'; }).join('') +
      '</tr></thead><tbody>' + details + '</tbody></table></div></details>';
  }

  function renderJuriRekap(ctx) {
    const teams = juriState.rekapTeams;
    const aspects = juriState.rekapAspects;
    if (!teams.length || !aspects.length) {
      return '<div class="card juri-empty"><h2>Rekap Nilai</h2><p class="hint">Data rekap belum tersedia.</p></div>';
    }
    return '<section class="card juri-rekap-card"><div class="card-title"><h2>Rekap Nilai</h2>' +
      '<span class="badge badge-steel">Hanya baca</span></div><div class="table-wrap juri-rekap-table-wrap">' +
      '<table class="data-table juri-rekap-table"><thead><tr><th>No. Tampil</th><th>Peserta / Jenjang</th>' +
      aspects.map(function (aspect) { return '<th>' + esc(aspect.name) + '</th>'; }).join('') +
      '</tr></thead><tbody>' + teams.map(function (item) {
        return '<tr><td data-label="No. Tampil">' + esc(item.noTampil) + '</td><td data-label="Peserta / Jenjang">' +
          esc(item.school + ' • ' + item.jenjang) + '</td>' + aspects.map(function (aspect) {
          return '<td data-label="' + esc(aspect.name) + '">' + (item.jenjang === aspect.jenjang
            ? rekapAspectProgress(ctx, item, aspect)
            : '—') + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div></section>';
  }

  function updateJuriProgress(panel) {
    const team = selectedTeam();
    if (!team || !currentTaskTab() || currentTaskTab().id.indexOf('score:') !== 0) return;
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

  function penaltyDraftKey(ctx, team) {
    return ['juri-penalty-draft', ctx.kodeEvent, team.jenjang, ctx.session.username, team.noTampil].join(':');
  }

  function readPenaltyInputs(panel) {
    return Array.from(panel.querySelectorAll('[data-penalty-count]')).map(function (input) {
      return { code: input.getAttribute('data-penalty-count'), quantity: Number(input.value) };
    }).concat(Array.from(panel.querySelectorAll('[data-penalty-dq]')).map(function (input) {
      return { code: input.getAttribute('data-penalty-dq'), quantity: input.checked ? 1 : 0 };
    }));
  }

  function persistPenaltyDraft(ctx, team, panel) {
    const db = global.RekapDB;
    if (!db || typeof db.saveDraft !== 'function') {
      setMessage('IndexedDB tidak tersedia. Perubahan penalti belum tersimpan lokal.', 'error');
      return Promise.reject(new Error('IndexedDB tidak tersedia.'));
    }
    const values = readPenaltyInputs(panel);
    const snapshot = values.reduce(function (result, item) {
      result[item.code] = item.quantity;
      return result;
    }, {});
    const key = team.jenjang + '|' + team.noTampil;
    juriState.penaltyDrafts[key] = snapshot;
    const write = db.saveDraft(penaltyDraftKey(ctx, team), {
      kodeEvent: ctx.kodeEvent,
      jenjang: team.jenjang,
      noTampil: team.noTampil,
      quantities: snapshot,
      updatedAt: Date.now()
    });
    juriState.penaltyDraftWrites[key] = write;
    write.catch(function (error) {
      setMessage('Gagal menyimpan draf penalti: ' + (error.message || 'penyimpanan lokal gagal.'), 'error');
    });
    return write;
  }

  async function saveJuriPenalty(panel, ctx) {
    const team = selectedTeam();
    if (!team || juriState.saving || juriEventLocked() ||
        juriState.finalized[team.jenjang + '|' + team.noTampil] ||
        juriState.finalized[team.noTampil]) return;
    const penalties = readPenaltyInputs(panel);
    if (penalties.some(function (item) {
      return !item.code || !Number.isInteger(item.quantity) || item.quantity < 0;
    })) {
      setMessage('Jumlah penalti harus berupa bilangan bulat nol atau lebih.', 'error');
      return;
    }
    const key = team.jenjang + '|' + team.noTampil;
    const pendingWrite = juriState.penaltyDraftWrites[key];
    if (pendingWrite) await pendingWrite;
    const payload = {
      kodeEvent: ctx.kodeEvent,
      jenjang: team.jenjang,
      noTampil: team.noTampil,
      clientRole: 'JURI',
      clientUsername: ctx.session.username,
      penaltiManual: penalties
    };
    const db = global.RekapDB;
    if (!db || typeof db.saveLocal !== 'function') {
      setMessage('IndexedDB belum siap. Penalti belum dapat disimpan.', 'error');
      return;
    }
    juriState.saving = true;
    renderJuri(panel, ctx);
    try {
      const saved = await db.saveLocal({
        key: ['juri-penalty', ctx.kodeEvent, team.jenjang, ctx.session.username, team.noTampil].join(':'),
        value: { quantities: juriState.penaltyDrafts[key] || {}, savedAt: Date.now() },
        clearDraftKey: penaltyDraftKey(ctx, team),
        action: 'saveTimerLapangan',
        payload: payload
      });
      delete juriState.penaltyDraftWrites[key];
      juriState.pendingTransactions[saved.queued.transaction_id] = team.noTampil;
      juriState.saving = false;
      juriState.message = 'Pengurangan disimpan lokal dan masuk antrean sinkronisasi.';
      renderJuri(panel, ctx);
      watchPendingSubmissions(ctx);
    } catch (error) {
      juriState.saving = false;
      setMessage('Pengurangan belum dapat disimpan ke antrean: ' +
        (error.message || 'IndexedDB gagal.'), 'error');
    }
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
        const selected = String(event.target.value || '').split('|');
        juriState.selectedJenjang = selected[0] || '';
        juriState.selectedTeam = selected.slice(1).join('|');
        juriState.message = '';
        const activeTab = currentTaskTab();
        const claim = activeTab && activeTab.id.indexOf('score:') === 0
          ? claimJuriTeam(ctx, juriState.selectedTeam)
          : Promise.resolve();
        claim.then(function () {
          renderJuri(panel, ctx);
        }).catch(function (error) {
          setMessage('Claim input gagal: ' + (error.message || 'koneksi gagal.'), 'warning');
          renderJuri(panel, ctx);
        });
      } else if (event.target.id === 'juri-empty-filter') {
        juriState.filterEmpty = event.target.checked;
        renderJuri(panel, ctx);
      }
    };
    panel.oninput = function (event) {
      if (event.target.classList.contains('juri-manual-score')) {
        const parsed = parseManualInput(event.target.value);
        event.target.value = parsed.text;
        applyScore(panel, ctx, event.target.getAttribute('data-item-code'), parsed.value);
      } else if (event.target.matches('[data-penalty-count], [data-penalty-dq]')) {
        const team = selectedTeam();
        if (team) persistPenaltyDraft(ctx, team, panel).catch(function () {});
      }
    };
    panel.onclick = function (event) {
      const taskButton = event.target.closest ? event.target.closest('[data-juri-task]') : null;
      if (taskButton) {
        juriState.selectedTask = taskButton.getAttribute('data-juri-task');
        const task = currentTaskTab();
        if (task && task.aspectCodes.length) juriState.selectedAspect = task.aspectCodes[0];
        juriState.message = '';
        if (task && task.id.indexOf('score:') === 0) {
          if (juriState.selectedJenjang !== juriState.jenjang && juriState.teams.length) {
            juriState.selectedTeam = juriState.teams[0].noTampil;
            juriState.selectedJenjang = juriState.teams[0].jenjang;
          }
          claimJuriTeam(ctx, juriState.selectedTeam).catch(function (error) {
            setMessage('Klaim tim belum dapat diperbarui: ' + (error.message || 'koneksi gagal.'), 'warning');
          }).then(function () { renderJuri(panel, ctx); });
          renderJuri(panel, ctx);
          return;
        }
        if (juriState.claim) {
          const claim = juriState.claim;
          juriState.claim = null;
          releaseJuriClaim(claim);
        }
        renderJuri(panel, ctx);
        return;
      }
      const step = event.target.closest ? event.target.closest('[data-juri-step]') : null;
      if (step) {
        const activeTab = currentTaskTab();
        const list = activeTab && activeTab.id === 'PENGURANGAN'
          ? juriState.rekapTeams
          : juriState.teams;
        const current = selectedTeam();
        if (!list.length || !current) return;
        const currentIndex = list.findIndex(function (item) {
          return item.noTampil === current.noTampil && item.jenjang === current.jenjang;
        });
        const offset = Number(step.getAttribute('data-juri-step')) < 0 ? -1 : 1;
        const next = list[(currentIndex + offset + list.length) % list.length];
        juriState.selectedTeam = next.noTampil;
        juriState.selectedJenjang = next.jenjang;
        renderJuri(panel, ctx);
        return;
      }
      if (event.target.closest && event.target.closest('#juri-edit')) {
        const team = selectedTeam();
        if (team && canReviseTeam(team.noTampil)) {
          juriState.editingTeams[team.noTampil] = true;
          renderJuri(panel, ctx);
        }
        return;
      }
      const scoreButton = event.target.closest ? event.target.closest('[data-juri-score]') : null;
      if (scoreButton) {
        const code = scoreButton.getAttribute('data-item-code');
        const scoreItem = juriState.rubric.find(function (item) { return item.code === code; });
        if (scoreItem) juriState.selectedAspect = scoreItem.aspectCode;
        applyScore(panel, ctx, code,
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
      if (event.target.closest && event.target.closest('#juri-penalty-save')) {
        saveJuriPenalty(panel, ctx).catch(function (error) {
          setMessage('Pengurangan gagal disimpan: ' + (error.message || 'kesalahan lokal.'), 'error');
        });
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
      const missingTask = juriState.taskTabs.find(function (tab) {
        return tab.aspectCodes.indexOf(missing.aspectCode) !== -1;
      });
      if (missingTask) juriState.selectedTask = missingTask.id;
      renderJuri(panel, ctx);
      setMessage('Butir "' + missing.name + '" belum memiliki nilai valid. Lengkapi semua aspek tugas sebelum mengirim.', 'error');
      const index = juriState.rubric.indexOf(missing);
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
      clientRole: 'JURI',
      clientUsername: ctx.session.username,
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
      delete juriState.editingTeams[team.noTampil];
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
    const tab = ctx.state.tabs[teamTabName(team.jenjang, team.noTampil)];
    if (!tab || !Array.isArray(tab.rows)) return {};
    const headers = tab.headers || [];
    const codeIndex = headers.indexOf('Kode_Aba');
    const scoreIndex = headers.indexOf('J' + juriState.juriSlot);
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
      const score = parseNumber(row[scoreIndex >= 0 ? scoreIndex : 1]);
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
    juriState.tasks = parseList(roleContext.tugas || session.tugas).map(function (task) {
      return String(task).toUpperCase();
    });
    const hasScoringTask = juriState.tasks.some(function (task) {
      return ['PBB_DANTON', 'VARIASI_FORMASI', 'KOSTUM'].indexOf(task) !== -1;
    });
    const hasPenaltyTask = juriState.tasks.indexOf('PENGURANGAN') !== -1;
    const hasRekapTask = juriState.tasks.indexOf('REKAP') !== -1;
    const juriSlot = Number(roleContext.juriSlot || session.juriSlot);
    if (hasScoringTask && (!jenjang || !assignedAspects.length ||
        !Number.isInteger(juriSlot) || juriSlot < 1)) {
      throw new Error('Akun Juri belum memiliki jenjang, aspek, atau slot tugas yang lengkap.');
    }
    if (!hasScoringTask && !hasPenaltyTask && !hasRekapTask) {
      throw new Error('Akun Juri belum memiliki tugas yang aktif.');
    }
    juriState.ctx = ctx;
    juriState.panel = panel;
    juriState.jenjang = jenjang;
    juriState.juriSlot = hasScoringTask ? juriSlot : 0;
    juriState.drafts = Object.create(null);
    juriState.localSubmissions = Object.create(null);
    juriState.pendingTransactions = Object.create(null);
    juriState.localLocked = Object.create(null);
    juriState.penaltyDrafts = Object.create(null);
    const aspectData = rowsOf(ctx, 'Aspek_Penilaian');
    const aspectHeaders = (ctx.state.tabs.Aspek_Penilaian || {}).headers || [];
    const aspectJuryIndex = aspectHeaders.indexOf('Jumlah_Juri');
    const mapAspect = function (row) {
      const groups = parseJsonArray(row[11]).map(function (group) {
        return {
          label: String(group.label || group.nama || ''),
          columns: Number(group.columns || group.jumlah_kolom) || 1,
          color: String(group.color || group.warna || 'steel').toLowerCase()
        };
      });
      return {
        code: String(row[0] || '').trim(),
        name: String(row[1] || row[0] || '').trim(),
        jenjang: String(row[3] || '').trim(),
        order: Number(row[4]) || 0,
        type: String(row[5] || '').toUpperCase() === 'MANUAL' ? 'MANUAL' : 'TOMBOL',
        columns: Number(row[6]) || 5,
        autoStep: row[7] === true || /^(true|ya|1)$/i.test(String(row[7] || '')),
        jumlahJuri: aspectJuryIndex >= 0 ? Number(row[aspectJuryIndex]) || 0 : 0,
        groups: groups
      };
    };
    juriState.rekapAspects = hasRekapTask
      ? aspectData.map(mapAspect).filter(function (aspect) { return aspect.code && aspect.jenjang; })
      : [];
    const aspectMap = Object.create(null);
    assignedAspects.forEach(function (code) { aspectMap[String(code)] = true; });
    juriState.aspects = hasScoringTask
      ? aspectData.filter(function (row) {
        return String(row[3] || '').trim() === jenjang && aspectMap[String(row[0] || '').trim()];
      }).map(mapAspect).sort(function (a, b) { return a.order - b.order; })
      : [];
    const rubricData = rowsOf(ctx, 'Rubrik_Aba_Aba');
    const mapRubric = function (row) {
      return {
        code: String(row[0] || '').trim(),
        name: String(row[1] || row[0] || '').trim(),
        category: String(row[2] || '').trim(),
        jenjang: String(row[3] || '').trim(),
        aspectCode: String(row[4] || '').trim(),
        maxScore: Number(row[5]),
        order: Number(row[6]) || 0,
        note: String(row[7] || '').trim(),
        choices: parseList(row[8]).map(Number),
        choiceGroups: parseList(row[9])
      };
    };
    juriState.rekapRubric = hasRekapTask
      ? rubricData.map(mapRubric).filter(function (item) { return item.code; })
      : [];
    const scoringAspectMap = Object.create(null);
    juriState.aspects.forEach(function (item) { scoringAspectMap[item.code] = item; });
    juriState.rubric = hasScoringTask
      ? rubricData.map(mapRubric).filter(function (item) {
        return item.jenjang === jenjang && scoringAspectMap[item.aspectCode];
      }).sort(function (a, b) {
        return scoringAspectMap[a.aspectCode].order - scoringAspectMap[b.aspectCode].order || a.order - b.order;
      })
      : [];
    const collator = new Intl.Collator('id', { numeric: true, sensitivity: 'base' });
    const participantRows = rowsOf(ctx, 'Peserta').filter(function (row) {
      return String(row[0] || '').trim();
    });
    const mapTeam = function (row) {
      const team = {
        noTampil: String(row[0]).trim(),
        jenjang: String(row[1] || '').trim(),
        name: String(row[2] || row[3] || '').trim(),
        school: String(row[3] || row[2] || '').trim() +
          (String(row[7] || '').trim() ? ' (' + String(row[7]).trim() + ')' : ''),
        regu: String(row[7] || '').trim(),
        serverScores: {}
      };
      team.serverScores = serverScores(ctx, team);
      return team;
    };
    juriState.rekapTeams = participantRows.map(mapTeam).sort(function (a, b) {
      return collator.compare(a.jenjang, b.jenjang) || collator.compare(a.noTampil, b.noTampil);
    });
    juriState.teams = juriState.rekapTeams.filter(function (team) {
      return hasScoringTask ? team.jenjang === jenjang : true;
    });
    juriState.serverLocked = assignedTeamLocks(ctx);
    juriState.pendingByTeam = hasScoringTask
      ? findPendingQueue(ctx, jenjang, juriState.teams)
      : Object.create(null);
    if (hasPenaltyTask) {
      db.getQueue().forEach(function (entry) {
        const payload = entry.payload || {};
        if (entry.action !== 'saveTimerLapangan' || payload.kodeEvent !== ctx.kodeEvent ||
            (payload.clientRole === 'JURI' &&
              String(payload.clientUsername || '').toLowerCase() !==
                String(ctx.session.username || '').toLowerCase())) return;
        const teamKey = String(payload.jenjang || '') + '|' + String(payload.noTampil || '');
        juriState.pendingTransactions[entry.transaction_id] = String(payload.noTampil || '');
        juriState.penaltyDrafts[teamKey] = (payload.penaltiManual || []).reduce(function (result, item) {
          result[item.code] = Number(item.quantity) || 0;
          return result;
        }, {});
      });
    }

    if (hasScoringTask) {
      await Promise.all(juriState.teams.map(async function (team) {
        const savedDraft = await db.loadDraft(draftKey(ctx, jenjang, juriSlot, team.noTampil));
        if (savedDraft && savedDraft.kodeEvent === ctx.kodeEvent && savedDraft.jenjang === jenjang) {
          juriState.drafts[team.noTampil] = { scores: Object.assign({}, savedDraft.scores || {}) };
        }
        const localSubmission = await db.cacheGet(submissionKey(ctx, jenjang, juriSlot, team.noTampil));
        if (localSubmission) juriState.localSubmissions[team.noTampil] = localSubmission;
        const pending = juriState.pendingByTeam[team.noTampil];
        if (pending || (localSubmission && !ctx.dataFresh)) {
          juriState.localLocked[team.noTampil] = true;
        } else if (localSubmission && ctx.dataFresh) {
          delete juriState.localSubmissions[team.noTampil];
          delete juriState.localLocked[team.noTampil];
          await db.cacheRemove(submissionKey(ctx, jenjang, juriSlot, team.noTampil));
        }
      }));
      if (hasPenaltyTask) {
        await Promise.all(juriState.rekapTeams.map(async function (team) {
          const savedDraft = await db.loadDraft(penaltyDraftKey(ctx, team));
          if (savedDraft && savedDraft.kodeEvent === ctx.kodeEvent) {
            juriState.penaltyDrafts[team.jenjang + '|' + team.noTampil] =
              Object.assign({}, savedDraft.quantities || {});
          }
        }));
      }
    }
    if (loadId !== juriState.loadId) return;
    makeTaskTabs();
    const activeTab = currentTaskTab();
    const initialTeams = activeTab && (activeTab.id === 'PENGURANGAN' || activeTab.id === 'REKAP')
      ? juriState.rekapTeams
      : juriState.teams;
    if (!initialTeams.some(function (team) {
      return team.noTampil === juriState.selectedTeam &&
        (!juriState.selectedJenjang || team.jenjang === juriState.selectedJenjang);
    })) {
      juriState.selectedTeam = juriState.teams[0] ? juriState.teams[0].noTampil : '';
      juriState.selectedJenjang = juriState.teams[0] ? juriState.teams[0].jenjang : '';
    }
    if (!juriState.aspects.some(function (aspect) { return aspect.code === juriState.selectedAspect; })) {
      juriState.selectedAspect = juriState.aspects[0] ? juriState.aspects[0].code : '';
    }
    if (hasScoringTask && juriState.selectedTask.indexOf('score:') === 0) {
      try {
        await claimJuriTeam(ctx, juriState.selectedTeam);
      } catch (error) {
        setMessage('Klaim tim belum dapat diperbarui; draf lokal tetap tersedia. ' +
          (error.message || ''), 'warning');
      }
      startJuriClaimRenewal(ctx);
    }
    renderJuri(panel, ctx);
    watchPendingSubmissions(ctx);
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
        status: String(row[6] || '').trim(),
        regu: String(row[7] || '').trim()
      };
    }).sort(function (a, b) {
      return new Intl.Collator('id', { numeric: true, sensitivity: 'base' }).compare(a.noTampil, b.noTampil);
    });
  }

  function tab4Aspects(ctx, jenjang) {
    return rowsOf(ctx, 'Aspek_Penilaian').filter(function (row) {
      return String(row[0] || '').trim() && String(row[3] || '').trim() === jenjang;
    }).map(function (row) {
      const groups = parseJsonArray(row[11]).map(function (group) {
        return {
          label: String(group.label || group.nama || ''),
          columns: Number(group.columns || group.jumlah_kolom) || 1,
          color: String(group.color || group.warna || 'steel').toLowerCase()
        };
      });
      return {
        code: String(row[0]).trim(),
        name: String(row[1] || row[0]).trim(),
        type: String(row[5] || '').toUpperCase() === 'MANUAL' ? 'MANUAL' : 'TOMBOL',
        columns: Math.min(9, Math.max(5, Math.round(Number(row[6]) || 5))),
        juryCount: Math.max(1, Math.floor(Number(row[8]) || tab4JuryCount(ctx, jenjang))),
        groups: groups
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
        order: Number(row[6]) || 0,
        choices: parseList(row[8]).map(Number),
        choiceGroups: parseList(row[9])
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

  function tab4ManualPenaltyQuantities(ctx, row) {
    const headers = (ctx.state.tabs.Timer_Lapangan || {}).headers || [];
    const index = headers.indexOf('Penalti_Manual_JSON');
    if (index < 0 || !row[index]) return Object.create(null);
    try {
      const parsed = JSON.parse(String(row[index]));
      return parsed && parsed.counts && typeof parsed.counts === 'object'
        ? parsed.counts
        : (parsed && typeof parsed === 'object' ? parsed : Object.create(null));
    } catch (error) {
      return Object.create(null);
    }
  }

  function tab4TimerSettings(ctx) {
    const data = ctx.state.tabs.Waktu_Penalti || {};
    const headers = data.headers || [];
    const rows = Array.isArray(data.rows) ? data.rows : [];
    const index = function (name, fallback) {
      const found = headers.findIndex(function (header) {
        return String(header || '').trim().toLowerCase() === name.toLowerCase();
      });
      return found >= 0 ? found : fallback;
    };
    const row = rows.find(function (item) {
      return String(item[index('Kode_Penalti', 0)] || '').trim() === '__KONFIGURASI_WAKTU__';
    }) || [];
    const cell = function (name, fallback) {
      return row[index(name, fallback)];
    };
    const penalties = rows.filter(function (item) {
      return String(item[index('Kode_Penalti', 0)] || '').trim() &&
        String(item[index('Kode_Penalti', 0)] || '').trim() !== '__KONFIGURASI_WAKTU__';
    }).map(function (item) {
      return {
        code: String(item[index('Kode_Penalti', 0)] || '').trim(),
        name: String(item[index('Nama_Pelanggaran', 1)] || '').trim(),
        type: String(item[index('Jenis', 2)] || '').trim().toUpperCase(),
        points: Number(item[index('Poin_Pengurang', 3)]) || 0,
        unit: String(item[index('Satuan', 6)] || 'KEJADIAN').trim().toUpperCase(),
        disqualification: /^(TRUE|1|YA)$/i.test(String(item[index('Diskualifikasi', 7)] || '')),
        automaticFrom: String(item[index('Otomatis_Dari', 8)] || '').trim().toLowerCase()
      };
    });
    const minimumRaw = cell('Batas_Minimum_Detik', 11);
    return {
      maxSeconds: Math.max(1, Number(cell('Interval_Detik', 4)) ||
        Number((ctx.state.overview || {}).Durasi_Target_Detik) || 480),
      overtimeRate: Math.max(0, Number(cell('Poin_Pengurang', 3)) || 0),
      overtimeUnit: String(cell('Satuan', 6) || 'DETIK').toUpperCase(),
      rounding: String(cell('Pembulatan', 10) || 'TEPAT').toUpperCase(),
      timePenaltyRealm: String(cell('Ranah_Denda_Waktu', 9) || 'PERINGKAT').toUpperCase(),
      minSeconds: minimumRaw === '' || minimumRaw == null ? null : Number(minimumRaw),
      minimumRule: String(cell('Aturan_Bawah_Minimum', 12) || 'NONAKTIF').toUpperCase(),
      minimumValue: cell('Nilai_Bawah_Minimum', 13) === '' ||
        cell('Nilai_Bawah_Minimum', 13) == null ? null : Number(cell('Nilai_Bawah_Minimum', 13)),
      penalties: penalties
    };
  }

  function tab4Overtime(duration, settings) {
    const engine = global.RekapHitung && global.RekapHitung.hitungPenalti;
    if (typeof engine !== 'function') throw new Error('Mesin hitung penalti belum tersedia.');
    return engine({
      durationSeconds: duration,
      time: settings,
      penalties: [],
      quantities: {}
    }).overtime;
  }

  function renderTab4PenaltyInputs(settings, quantities, locked) {
    return ['PERINGKAT', 'UMUM'].map(function (type) {
      const items = settings.penalties.filter(function (penalty) {
        return penalty.type === type && penalty.automaticFrom !== 'stopwatch';
      });
      if (!items.length) return '';
      return '<fieldset class="tab4-penalty-list"><legend>Penalti ' + type + '</legend>' +
        items.map(function (penalty) {
          const value = Number(quantities[penalty.code]) || 0;
          const label = penalty.disqualification
            ? 'Tandai DQ'
            : 'Jumlah (' + penalty.unit + ') · ' + formatNumber(penalty.points) + ' poin per satuan';
          return '<label class="tab4-penalty-input"><span><b>' + esc(penalty.name) + '</b><small>' +
            esc(label) + '</small></span>' + (penalty.disqualification
              ? '<input type="checkbox" data-penalty-dq="' + esc(penalty.code) + '"' +
                (value > 0 ? ' checked' : '') + (locked ? ' disabled' : '') + '>'
              : '<input type="number" min="0" step="1" inputmode="numeric" data-penalty-count="' +
                esc(penalty.code) + '" value="' + esc(value) + '"' + (locked ? ' disabled' : '') + '>') +
            '</label>';
        }).join('') + '</fieldset>';
    }).join('');
  }

  function tab4FormGroups(ctx, jenjang) {
    const groups = Object.create(null);
    const definitions = [
      { key: 'PBB_DANTON', label: 'PBB & Danton', order: 0, test: /PBB|DANTON/ },
      { key: 'VARIASI', label: 'Variasi', order: 1, test: /VARIASI/ },
      { key: 'FORMASI', label: 'Formasi', order: 2, test: /FORMASI/ },
      { key: 'KOSTUM', label: 'Kostum', order: 3, test: /KOSTUM/ }
    ];
    tab4Aspects(ctx, jenjang).forEach(function (aspect, index) {
      const key = aspectKey(aspect);
      let definition = definitions.find(function (item) { return item.test.test(key); });
      if (!definition) {
        definition = { key: aspect.code, label: aspect.name, order: 10 + index };
      }
      if (!groups[definition.key]) {
        groups[definition.key] = {
          key: definition.key,
          label: definition.label,
          order: definition.order,
          aspectCodes: [],
          juryCount: 1
        };
      }
      groups[definition.key].aspectCodes.push(aspect.code);
      groups[definition.key].juryCount = Math.max(groups[definition.key].juryCount, aspect.juryCount);
    });
    return Object.keys(groups).map(function (key) { return groups[key]; })
      .sort(function (a, b) { return a.order - b.order; });
  }

  function tab4FormSlots(ctx, jenjang) {
    const aspects = tab4Aspects(ctx, jenjang);
    return tab4FormGroups(ctx, jenjang).reduce(function (slots, group) {
      for (let slot = 1; slot <= group.juryCount; slot++) {
        const aspectCodes = group.aspectCodes.filter(function (code) {
          const aspect = aspects.find(function (item) { return item.code === code; });
          return aspect && aspect.juryCount >= slot;
        });
        if (!aspectCodes.length) continue;
        slots.push({
          formKey: group.key,
          formName: group.label,
          aspectCodes: aspectCodes,
          slot: slot
        });
      }
      return slots;
    }, []);
  }

  function tab4FormAspectCodes(ctx, form, slot) {
    return tab4Aspects(ctx, ctx.jenjang).filter(function (aspect) {
      return form.aspectCodes.indexOf(aspect.code) !== -1 && aspect.juryCount >= slot;
    }).map(function (aspect) { return aspect.code; });
  }

  function tab4ScoreStatus(ctx, team, form) {
    const scores = tab4Scores(ctx, team, form.slot);
    const rubric = tab4Rubric(ctx, team.jenjang).filter(function (item) {
      return form.aspectCodes.indexOf(item.aspectCode) !== -1;
    });
    if (!rubric.length) {
      return { className: 'badge-coral', label: 'Form belum disetel', filled: 0, total: 0, complete: false };
    }
    let filled = 0;
    let invalid = false;
    rubric.forEach(function (item) {
      const value = scores[item.code];
      if (value === undefined || value === '') return;
      if (value === 'INVALID' || !Number.isFinite(Number(value)) ||
          Number(value) < 0 || Number(value) > item.maxScore) {
        invalid = true;
      } else {
        filled++;
      }
    });
    if (invalid) {
      return { className: 'badge-coral', label: 'Nilai bermasalah', filled: filled, total: rubric.length, complete: false };
    }
    if (filled === rubric.length) {
      return { className: 'badge-emerald', label: 'Lengkap', filled: filled, total: rubric.length, complete: true };
    }
    return {
      className: 'badge-amber',
      label: filled ? 'Draf / cek OMR' : 'Belum lengkap',
      filled: filled,
      total: rubric.length,
      complete: false
    };
  }

  function tab4AuditRows(ctx) {
    return rowsOf(ctx, 'Audit_Log').slice().reverse();
  }

  function tab4AuditForForm(ctx, team, form) {
    const actions = ['INPUT_NILAI_MANUAL', 'INPUT_NILAI_KERTAS', 'INPUT_NILAI_OMR',
      'REVISI_NILAI_RESMI', 'KIRIM_NILAI_JURI'];
    return tab4AuditRows(ctx).find(function (row) {
      if (actions.indexOf(String(row[3] || '').trim()) === -1) return false;
      const parts = String(row[5] || '').split('|');
      if (parts[0] === 'FINAL_TIM') {
        if (parts[1] !== team.jenjang || parts[2] !== team.noTampil ||
            parts[3] !== 'J' + form.slot) return false;
        const formData = /^FORM=(.*)$/.exec(parts[5] || '');
        return !formData || form.aspectCodes.some(function (code) {
          return formData[1].split(',').indexOf(code) !== -1;
        });
      }
      return parts[0] === 'JURI_SUBMISSION' && parts[1] === team.jenjang &&
        parts[2] === team.noTampil && Number(parts[3]) === Number(form.slot);
    }) || null;
  }

  function tab4AuditForTimer(ctx, team, actions) {
    return tab4AuditRows(ctx).find(function (row) {
      if (actions.indexOf(String(row[3] || '').trim()) === -1) return false;
      const parts = String(row[5] || '').split('|');
      return parts[0] === team.noTampil && parts[1] === team.jenjang;
    }) || null;
  }

  function tab4AuditAttribution(ctx, team, slot, row, kind) {
    if (!row) return '';
    const role = String(row[2] || '').toUpperCase();
    const username = String(row[1] || 'pengguna');
    let source = kind;
    if (kind === 'form') {
      const sourceMatch = /(?:^|\|)SUMBER=([^|]+)/.exec(String(row[5] || ''));
      source = role === 'JURI' ? 'Juri Online' :
        sourceMatch ? (sourceMatch[1] === 'KERTAS' ? 'Kertas' :
          sourceMatch[1] === 'OMR' ? 'OMR' : 'Manual') : 'Input';
      return source + ' · diinput oleh ' + username + ' · atas nama ' +
        tab4JuriName(ctx, slot, team.jenjang);
    }
    const timerSource = role === 'STOPWATCH' ? 'Stopwatch'
      : role === 'JURI' ? 'Juri Pengurangan' : 'Manual';
    return timerSource + ' · diinput oleh ' + username;
  }

  function tab4PenaltyStatus(ctx, team, settings) {
    const manualPenalties = settings.penalties.filter(function (penalty) {
      return penalty.automaticFrom !== 'stopwatch';
    });
    const timer = tab4TimerRow(ctx, team);
    const status = String(timer[7] || '').trim().toUpperCase();
    const audit = tab4AuditForTimer(ctx, team, [
      'SIMPAN_PENALTI_JURI', 'SIMPAN_PENALTI_MANUAL', 'SIMPAN_TIMER_LAPANGAN', 'REVISI_TIMER_LAPANGAN'
    ]);
    if (status === 'DQ') {
      return { className: 'badge-coral', label: 'DQ', complete: true, attribution: tab4AuditAttribution(ctx, team, 0, audit, 'timer') };
    }
    if (!manualPenalties.length) {
      return { className: 'badge-emerald', label: 'Tidak ada penalti', complete: true, attribution: '' };
    }
    if (!audit) {
      return { className: 'badge-amber', label: 'Belum diperiksa', complete: false, attribution: '' };
    }
    return {
      className: 'badge-emerald',
      label: 'Tersimpan',
      complete: true,
      attribution: tab4AuditAttribution(ctx, team, 0, audit, 'timer')
    };
  }

  function tab4TimeStatus(ctx, team) {
    const timer = tab4TimerRow(ctx, team);
    const status = String(timer[7] || '').trim().toUpperCase();
    const audit = tab4AuditForTimer(ctx, team, ['SIMPAN_TIMER_LAPANGAN', 'REVISI_TIMER_LAPANGAN']);
    const duration = Number(timer[5]) || 0;
    if (status === 'DQ') {
      return { className: 'badge-coral', label: 'DQ', complete: true, attribution: tab4AuditAttribution(ctx, team, 0, audit, 'timer') };
    }
    if (status === 'SELESAI') {
      return {
        className: 'badge-emerald',
        label: formatDuration(duration),
        complete: true,
        attribution: tab4AuditAttribution(ctx, team, 0, audit, 'timer')
      };
    }
    return {
      className: 'badge-amber',
      label: status === 'BERJALAN' ? 'Berjalan' : 'Belum dicatat',
      complete: false,
      attribution: tab4AuditAttribution(ctx, team, 0, audit, 'timer')
    };
  }

  function renderTab4Matrix(ctx, teams, slots, claims, finalMap, timerSettings) {
    const rows = teams.map(function (team) {
      const teamKey = tab4TeamKey(team.jenjang, team.noTampil);
      const finalized = finalMap[teamKey];
      const locked = Boolean(finalized || tab4EventValidated(ctx));
      const scoreStates = slots.map(function (form) {
        const scoreStatus = Object.assign({}, tab4ScoreStatus(ctx, team, form));
        const audit = tab4AuditForForm(ctx, team, form);
        if (audit && String(audit[3] || '').trim() === 'INPUT_NILAI_OMR' && scoreStatus.complete) {
          scoreStatus.className = 'badge-amber';
          scoreStatus.label = 'Perlu cek OMR';
          scoreStatus.complete = false;
        }
        return scoreStatus;
      });
      const penaltyState = tab4PenaltyStatus(ctx, team, timerSettings);
      const timeState = tab4TimeStatus(ctx, team);
      const savedCount = scoreStates.filter(function (state) { return state.complete; }).length +
        (penaltyState.complete ? 1 : 0) + (timeState.complete ? 1 : 0);
      const totalForms = slots.length + 2;
      const readyForFinal = String(tab4TimerRow(ctx, team)[7] || '').toUpperCase() === 'DQ' ||
        savedCount === totalForms;
      const cells = slots.map(function (form, index) {
        const claim = claims[tab4ClaimKey(team.jenjang, team.noTampil, form.slot)];
        const audit = tab4AuditForForm(ctx, team, form);
        const scoreStatus = scoreStates[index];
        const label = form.formName + ' J' + form.slot;
        const attribution = tab4AuditAttribution(ctx, team, form.slot, audit, 'form');
        return '<td data-label="' + esc(label) + '"><span class="badge ' + scoreStatus.className + '">' +
          scoreStatus.filled + '/' + scoreStatus.total + ' · ' + esc(scoreStatus.label) + '</span>' +
          (claim ? '<small class="tab4-claim">Sedang diinput oleh ' +
            esc(claim.nama || claim.username) + '</small>' : '') +
          (attribution ? '<small class="tab4-attribution">' + esc(attribution) + '</small>' : '') +
          '<button type="button" class="btn btn-sm btn-outline tab4-cell-input" data-tab4-manual="' +
            esc(team.noTampil) + '" data-tab4-slot="' + form.slot + '" data-tab4-form="' +
            esc(form.formKey) + '"' + (locked && ctx.peran !== 'SUPERADMIN' ? ' disabled' : '') + '>' +
            (locked && ctx.peran === 'SUPERADMIN' ? 'Revisi' : 'Input') + '</button></td>';
      }).join('');
      const summaryName = (team.name || team.school || '-') + (team.regu ? ' (' + team.regu + ')' : '');
      const rowHead = '<th scope="row" class="tab4-team-identity"><strong>' + esc(team.noTampil) +
        ' · ' + esc(summaryName) + '</strong><small>' + esc(team.school || '') + '</small>' +
        '<span class="tab4-saved-count">' + savedCount + '/' + totalForms + ' form tersimpan</span></th>';
      const penaltyCell = '<td data-label="Pengurangan"><span class="badge ' + penaltyState.className + '">' +
        esc(penaltyState.label) + '</span>' + (penaltyState.attribution
          ? '<small class="tab4-attribution">' + esc(penaltyState.attribution) + '</small>' : '') +
        '<button type="button" class="btn btn-sm btn-outline" data-tab4-select-team="' +
          esc(team.noTampil) + '">Buka panel</button></td>';
      const timeCell = '<td data-label="Waktu"><span class="badge ' + timeState.className + '">' +
        esc(timeState.label) + '</span>' + (timeState.attribution
          ? '<small class="tab4-attribution">' + esc(timeState.attribution) + '</small>' : '') +
        '<button type="button" class="btn btn-sm btn-outline" data-tab4-select-team="' +
          esc(team.noTampil) + '">Buka panel</button></td>';
      const validationCell = '<td data-label="Validasi">' +
        (finalized ? '<span class="badge badge-emerald">Final</span><small class="tab4-attribution">' +
          esc(finalized.username || 'Terkunci') + '</small>' :
          '<button type="button" class="btn btn-sm btn-outline" data-tab4-finalize="' +
            esc(team.noTampil) + '"' + (readyForFinal ? '' : ' disabled') +
            '>Validasi Final Tim</button>') + '</td>';
      return '<tr>' + rowHead + cells + penaltyCell + timeCell + validationCell + '</tr>';
    }).join('');
    const emptyCols = slots.length + 4;
    return '<div class="table-wrap tab4-matrix-wrap"><table class="tbl tab4-matrix"><thead><tr>' +
      '<th>Tim · n/N form tersimpan</th>' +
      slots.map(function (form) {
        return '<th>' + esc(form.formName + ' J' + form.slot) + '<small>' +
          esc(tab4JuriName(ctx, form.slot, ctx.jenjang)) + '</small></th>';
      }).join('') + '<th>Pengurangan</th><th>Waktu</th><th>Validasi</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="' + emptyCols + '">Belum ada peserta pada jenjang ini.</td></tr>') +
      '</tbody></table></div>';
  }

  function renderTab4TeamSummary(ctx, team, settings) {
    if (!team) return '<section class="card"><h3>Pemeriksaan total per aspek</h3>' +
      '<p class="hint">Belum ada tim untuk diringkas.</p></section>';
    const aspects = tab4Aspects(ctx, team.jenjang);
    const rubric = tab4Rubric(ctx, team.jenjang);
    const totals = Object.create(null);
    const rows = aspects.map(function (aspect) {
      const items = rubric.filter(function (item) { return item.aspectCode === aspect.code; });
      let total = 0;
      let filled = 0;
      let expected = items.length * aspect.juryCount;
      for (let slot = 1; slot <= aspect.juryCount; slot++) {
        const scores = tab4Scores(ctx, team, slot);
        items.forEach(function (item) {
          const value = scores[item.code];
          if (value === undefined || value === '' || value === 'INVALID' ||
              !Number.isFinite(Number(value))) return;
          total += Number(value);
          filled++;
        });
      }
      const bucket = aspectKey(aspect);
      if (bucket.indexOf('PBB') !== -1) totals.PBB = (totals.PBB || 0) + total;
      if (bucket.indexOf('DANTON') !== -1) totals.DANTON = (totals.DANTON || 0) + total;
      if (bucket.indexOf('VARIASI') !== -1) totals.VARIASI = (totals.VARIASI || 0) + total;
      if (bucket.indexOf('FORMASI') !== -1) totals.FORMASI = (totals.FORMASI || 0) + total;
      if (bucket.indexOf('KOSTUM') !== -1) totals.KOSTUM = (totals.KOSTUM || 0) + total;
      const max = items.reduce(function (sum, item) { return sum + (Number(item.maxScore) || 0); }, 0) *
        aspect.juryCount;
      return '<tr><th scope="row">' + esc(aspect.name) + '</th><td class="tabular-nums">' +
        esc(formatNumber(total)) + ' / ' + esc(formatNumber(max)) + '</td><td>' +
        '<span class="badge ' + (expected > 0 && filled === expected ? 'badge-emerald' : 'badge-amber') +
        '">' + filled + '/' + expected + ' butir</span></td></tr>';
    }).join('');
    const timerRow = tab4TimerRow(ctx, team);
    const quantities = tab4ManualPenaltyQuantities(ctx, timerRow);
    const duration = Number(timerRow[5]) || 0;
    const penalty = global.RekapHitung.hitungPenalti({
      durationSeconds: duration,
      time: settings,
      penalties: settings.penalties,
      quantities: quantities
    });
    const rank = (totals.PBB || 0) + (totals.DANTON || 0) - penalty.peringkat;
    const general = rank + (totals.VARIASI || 0) + (totals.FORMASI || 0) +
      (totals.KOSTUM || 0) - penalty.umum;
    const rankTotal = penalty.scoreCaps.PERINGKAT == null
      ? rank : Math.min(rank, penalty.scoreCaps.PERINGKAT);
    const generalTotal = penalty.scoreCaps.UMUM == null
      ? general : Math.min(general, penalty.scoreCaps.UMUM);
    const teamName = (team.name || team.school || '-') + (team.regu ? ' (' + team.regu + ')' : '');
    return '<section class="card tab4-aspect-summary"><div class="card-title"><h3>Pemeriksaan total per aspek</h3>' +
      '<span class="badge badge-steel">' + esc(team.noTampil + ' · ' + teamName) + '</span></div>' +
      '<div class="table-wrap"><table class="tbl"><thead><tr><th>Aspek</th><th>Total tim</th>' +
      '<th>Kelengkapan</th></tr></thead><tbody>' + (rows ||
        '<tr><td colspan="3">Belum ada aspek penilaian.</td></tr>') + '</tbody></table></div>' +
      '<div class="tab4-total-checks"><p><span>Total Peringkat</span><strong class="tabular-nums">' +
      esc(formatNumber(rankTotal)) + '</strong></p><p><span>Total Umum</span><strong class="tabular-nums">' +
      esc(formatNumber(generalTotal)) + '</strong></p></div></section>';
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
    const teams = tab4Teams(ctx, ctx.jenjang);
    const teamIndex = teams.findIndex(function (item) { return item.noTampil === tab4State.editorTeam; });
    const team = teamIndex >= 0 ? teams[teamIndex] : null;
    const aspects = tab4Aspects(ctx, ctx.jenjang);
    const forms = tab4FormGroups(ctx, ctx.jenjang);
    const form = forms.find(function (item) { return item.key === tab4State.editorFormKey; }) || forms[0];
    if (!team || !form) return '';
    const formAspectCodes = tab4FormAspectCodes(ctx, form, tab4State.editorSlot);
    const formAspects = aspects.filter(function (item) { return formAspectCodes.indexOf(item.code) !== -1; });
    const items = tab4Rubric(ctx, ctx.jenjang).filter(function (item) {
      return formAspectCodes.indexOf(item.aspectCode) !== -1;
    });
    const finalized = Boolean(tab4FinalMap(ctx)[tab4TeamKey(team.jenjang, team.noTampil)] ||
      tab4EventValidated(ctx));
    const editorContent = formAspects.map(function (aspect) {
      const aspectItems = items.filter(function (item) { return item.aspectCode === aspect.code; });
      if (aspect.type === 'MANUAL') {
        return '<section class="tab4-editor-aspect"><h4>' + esc(aspect.name) + '</h4>' +
          '<label class="field"><span>Nilai untuk ' + aspectItems.length +
          ' butir (pisahkan dengan baris atau koma)</span><textarea class="input tab4-bulk-scores" ' +
          'data-tab4-bulk-aspect="' + esc(aspect.code) + '" rows="6" placeholder="Contoh: 8&#10;9&#10;10">' +
          esc(tab4State.editorBulkDrafts[tab4EditorDraftKey(team, tab4State.editorSlot, form.key) +
            '|' + aspect.code] || aspectItems.map(function (item) {
            const value = tab4State.editorScores[item.code];
            return value === undefined || value === '' ? '' : formatNumber(value);
          }).join('\n')) + '</textarea></label></section>';
      }
      return '<section class="tab4-editor-aspect"><h4>' + esc(aspect.name) + '</h4>' +
        '<div class="tab4-score-cards">' + aspectItems.map(function (item) {
          return '<fieldset class="tab4-score-card"><legend>' + esc(item.name) +
            '<small>Maks. ' + esc(item.maxScore) + '</small></legend><div class="juri-score-options">' +
            [0].concat(item.choices.length ? item.choices :
              Array.from({ length: aspect.columns }, function (_, index) { return index + 1; }))
              .map(function (score, optionIndex) {
                const groupLabel = Number(score) === 0 ? '0' : String(item.choiceGroups[optionIndex - 1] || '');
                const group = aspect.groups.find(function (entry) { return entry.label === groupLabel; });
                const tone = Number(score) === 0 ? 'steel' : group && group.color || 'steel';
                const active = Number(tab4State.editorScores[item.code]) === score;
                return '<button type="button" class="juri-score-pill ' +
                  (CHOICE_COLOR_CLASSES[tone] || CHOICE_COLOR_CLASSES.steel) +
                  (active ? ' is-selected' : '') + '" data-tab4-score="' + score +
                  '" data-tab4-code="' + esc(item.code) + '" aria-pressed="' +
                  (active ? 'true' : 'false') + '"><span>' + esc(score) + '</span>' +
                  (groupLabel !== '0' ? '<small>' + esc(groupLabel) + '</small>' : '') + '</button>';
              }).join('') + '</div></fieldset>';
        }).join('') + '</div></section>';
    }).join('');
    return '<div class="tab4-modal-backdrop"><section class="tab4-modal card" role="dialog" aria-modal="true" ' +
      'aria-labelledby="tab4-editor-title"><div class="card-title"><h3 id="tab4-editor-title">' +
      (finalized ? 'Revisi Nilai Resmi' : 'Input Nilai Kertas / OMR') + '</h3>' +
      '<button type="button" class="btn btn-sm btn-outline" data-tab4-close>Keluar</button></div>' +
      '<p class="hint">' + esc(team.noTampil + ' — ' + (team.name || team.school) +
        (team.regu ? ' (' + team.regu + ')' : '')) + ' · ' + esc(form.label) + ' · J' +
      tab4State.editorSlot + ' · claim aktif sampai ' +
      esc(new Date(tab4State.claim.expiresAt).toLocaleTimeString('id-ID')) + '</p>' +
      '<div class="tab4-form-tabs" role="tablist" aria-label="Pilih form penilaian">' +
        forms.filter(function (item) {
          return tab4FormAspectCodes(ctx, item, tab4State.editorSlot).length > 0;
        }).map(function (item) {
          return '<button type="button" class="tab4-form-tab' +
            (item.key === form.key ? ' is-active' : '') + '" role="tab" aria-selected="' +
            (item.key === form.key ? 'true' : 'false') + '" data-tab4-editor-form="' +
            esc(item.key) + '">' + esc(item.label) + '</button>';
        }).join('') + '</div>' +
      '<label class="field"><span>Sumber nilai</span><select class="input" id="tab4-editor-source">' +
        '<option value="KERTAS"' + (tab4State.editorSource === 'KERTAS' ? ' selected' : '') +
          '>Lembar kertas</option><option value="OMR"' +
          (tab4State.editorSource === 'OMR' ? ' selected' : '') + '>Hasil OMR</option></select></label>' +
      '<p class="hint">Diinput oleh ' + esc((ctx.session && (ctx.session.nama || ctx.session.username)) || 'pengguna') +
        ' atas nama ' + esc(tab4JuriName(ctx, tab4State.editorSlot, team.jenjang)) +
        '. Nilai disimpan per butir sesuai form Juri.</p>' +
      '<div class="tab4-editor-team-nav"><button type="button" class="btn btn-outline" data-tab4-editor-team="-1"' +
        (teamIndex <= 0 ? ' disabled' : '') + '>Kembali ke tim sebelumnya</button>' +
        '<span>Tim ' + (teamIndex + 1) + ' dari ' + teams.length + '</span>' +
        '<button type="button" class="btn btn-outline" data-tab4-editor-team="1"' +
        (teamIndex < 0 || teamIndex >= teams.length - 1 ? ' disabled' : '') +
        '>Tim berikutnya</button></div>' +
      (formAspects.some(function (item) { return item.type === 'TOMBOL'; })
        ? '<p class="hint">Pilih nilai memakai tombol; tombol panah untuk navigasi keyboard.</p>' : '') +
      editorContent +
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
    const forms = tab4FormGroups(ctx, ctx.jenjang);
    const slots = tab4FormSlots(ctx, ctx.jenjang);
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
    const manualPenaltyQuantities = selectedTimerTeam
      ? tab4ManualPenaltyQuantities(ctx, timerRow) : Object.create(null);
    const timeResult = global.RekapHitung.hitungPenalti({
      durationSeconds: duration,
      time: timerSettings,
      penalties: timerSettings.penalties,
      quantities: manualPenaltyQuantities
    });
    const minimumImpact = timeResult.belowMinimum > 0
      ? ' · potongan minimum: ' + formatNumber(timeResult.belowMinimum) + ' poin'
      : timeResult.scoreCaps[timerSettings.timePenaltyRealm] != null
        ? ' · batas nilai: ' + formatNumber(timeResult.scoreCaps[timerSettings.timePenaltyRealm])
        : '';
    const isSuperAdmin = ctx.peran === 'SUPERADMIN';
    const isLocked = selectedTimerTeam && Boolean(
      finalMap[tab4TeamKey(selectedTimerTeam.jenjang, selectedTimerTeam.noTampil)] || tab4EventValidated(ctx)
    );
    const timerWasSaved = ['SELESAI', 'DQ'].indexOf(String(timerRow[7] || '').toUpperCase()) !== -1;
    const canCorrectTimer = ctx.peran === 'SUPERADMIN' || ctx.peran === 'PENYELENGGARA';
    const showTimerReason = Boolean((isLocked && isSuperAdmin) || (timerWasSaved && canCorrectTimer));
    const timerRunning = String(timerRow[7] || '').toUpperCase() === 'BERJALAN';
    panel.innerHTML = '<div class="section-head dashboard-section-head"><div class="section-head-copy">' +
      '<span class="eyebrow">PEMANTAUAN PENILAIAN</span><h2 class="display">REKAPITULASI NILAI</h2></div></div>' +
      '<div class="tab4-dashboard">' +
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
        '<article class="card tab4-entry-card"><h3>Pintu Input Kertas</h3><p>Masukkan nilai per form dan atas nama Juri yang tercetak pada lembar.</p>' +
          '<button type="button" class="btn btn-navy" data-tab4-manual="' +
            esc(teams[0] ? teams[0].noTampil : '') + '" data-tab4-slot="1" data-tab4-form="' +
            esc(forms[0] ? forms[0].key : '') + '"' +
            (teams.length && forms.length ? '' : ' disabled') + '>Input dari Kertas / OMR</button></article>' +
      '</section>' +
      '<section class="card"><div class="card-title"><h3>Matriks Tim × Form</h3>' +
      '<span class="badge badge-emerald">Emerald: lengkap</span><span class="badge badge-amber">Amber: draf / cek OMR</span>' +
      '<span class="badge badge-coral">Coral: nilai bermasalah / DQ</span></div>' +
      renderTab4Matrix(ctx, teams, slots, claims, finalMap, timerSettings) + '</section>' +
      renderTab4TeamSummary(ctx, selectedTimerTeam, timerSettings) +
      '<section class="card tab4-timer"><div class="card-title"><h3>Pengurangan, DQ &amp; Waktu Tampil</h3>' +
      '<span class="badge badge-steel">Batas ' + esc(formatDuration(timerSettings.maxSeconds)) + ' · tarif ' +
      esc(formatNumber(timerSettings.overtimeRate)) + ' poin/' + esc(timerSettings.overtimeUnit.toLowerCase()) +
      ' · ranah ' + esc(timerSettings.timePenaltyRealm) + '</span></div>' +
      '<div class="tab4-timer-controls"><label class="field"><span>Pilih tim</span><select class="input" id="tab4-timer-team">' +
        teams.map(function (team) {
          return '<option value="' + esc(team.noTampil) + '"' +
            (selectedTimerTeam && team.noTampil === selectedTimerTeam.noTampil ? ' selected' : '') + '>' +
            esc(team.noTampil + ' — ' + (team.name || team.school)) + '</option>';
        }).join('') + '</select></label>' +
        '<div class="tab4-clock" id="tab4-clock" data-start="' + esc(timerRow[3] || '') +
          '" data-status="' + esc(timerRow[7] || 'BELUM') + '" data-duration="' + duration + '">' +
          '00:00:00</div>' +
        renderTab4PenaltyInputs(timerSettings, manualPenaltyQuantities, Boolean(isLocked && !isSuperAdmin)) +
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
        (showTimerReason ? '<label class="field"><span>Alasan koreksi/revisi timer wajib</span>' +
          '<input class="input" id="tab4-timer-reason" maxlength="500" required></label>' : '') +
        '<p class="hint">Durasi saat ini: ' + esc(formatDuration(duration)) + ' · denda waktu (' +
          esc(timerSettings.timePenaltyRealm) + '): ' + esc(formatNumber(timeResult.overtime)) +
          esc(minimumImpact) +
          (selectedTimerTeam ? ' · ' + esc(tab4AuditAttribution(ctx, selectedTimerTeam, 0,
            tab4AuditForTimer(ctx, selectedTimerTeam, ['SIMPAN_TIMER_LAPANGAN', 'REVISI_TIMER_LAPANGAN']),
            'timer')) : '') +
          ' · Penalti Peringkat tersimpan: ' + esc(formatNumber(storedPenaltyTypes.peringkat)) +
          ' · Penalti Umum tersimpan: ' + esc(formatNumber(storedPenaltyTypes.umum)) +
          ' · total tersimpan: ' +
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

  function tab4EditorDraftKey(team, slot, formKey) {
    return [team.jenjang, team.noTampil, slot, formKey].join('|');
  }

  function captureTab4BulkDraft(panel, ctx) {
    const form = tab4FormGroups(ctx, ctx.jenjang).find(function (item) {
      return item.key === tab4State.editorFormKey;
    });
    if (!form) return;
    const team = { jenjang: ctx.jenjang, noTampil: tab4State.editorTeam };
    const key = tab4EditorDraftKey(team, tab4State.editorSlot, form.key);
    panel.querySelectorAll('[data-tab4-bulk-aspect]').forEach(function (input) {
      const aspectCode = input.getAttribute('data-tab4-bulk-aspect');
      const aspectItems = tab4Rubric(ctx, ctx.jenjang).filter(function (item) {
        return item.aspectCode === aspectCode;
      });
      tab4State.editorBulkDrafts[key + '|' + aspectCode] = input.value;
      const values = input.value.trim()
        ? input.value.trim().split(/[,\s;]+/).filter(Boolean).map(parseNumber)
        : [];
      if (values.length === aspectItems.length &&
          values.every(function (value) { return Number.isFinite(value); })) {
        aspectItems.forEach(function (item, index) {
          tab4State.editorScores[item.code] = values[index];
        });
      }
    });
  }

  async function openTab4Editor(ctx, noTampil, slot, formKey) {
    const team = tab4Teams(ctx, ctx.jenjang).find(function (item) { return item.noTampil === noTampil; });
    if (!team) return;
    if (tab4State.claim) await releaseTab4Claim(tab4State.claim);
    if (tab4State.claimTimer !== null) global.clearInterval(tab4State.claimTimer);
    tab4State.claim = null;
    tab4State.editorTeam = noTampil;
    const forms = tab4FormGroups(ctx, ctx.jenjang);
    const form = forms.find(function (item) { return item.key === formKey; }) || forms[0];
    if (!form) throw new Error('Form penilaian tidak tersedia.');
    if (tab4State.editorFormKey && tab4State.editorTeam) {
      const previousKey = tab4EditorDraftKey(
        { jenjang: ctx.jenjang, noTampil: tab4State.editorTeam },
        tab4State.editorSlot,
        tab4State.editorFormKey
      );
      tab4State.editorDrafts[previousKey] = Object.assign({}, tab4State.editorScores);
    }
    tab4State.editorFormKey = form.key;
    tab4State.editorAspectCodes = tab4FormAspectCodes(
      ctx, form, Math.min(Math.max(1, Number(slot) || 1), form.juryCount)
    );
    if (!tab4State.editorAspectCodes.length) throw new Error('Form ini tidak memiliki tugas Juri pada slot tersebut.');
    tab4State.editorAspect = form.aspectCodes[0] || '';
    tab4State.editorSlot = Math.min(Math.max(1, Number(slot) || 1), form.juryCount);
    const draftKey = tab4EditorDraftKey(team, tab4State.editorSlot, form.key);
    tab4State.editorScores = Object.assign(Object.create(null),
      tab4State.editorDrafts[draftKey] || tab4Scores(ctx, team, tab4State.editorSlot));
    try {
      tab4State.claim = await acquireTab4Claim(ctx, ctx.jenjang, noTampil, tab4State.editorSlot);
      renderAdminTab4(tab4State.panel, ctx);
      tab4State.claimTimer = global.setInterval(async function () {
        if (!tab4State.claim) return;
        try {
          const renewed = await acquireTab4Claim(ctx, ctx.jenjang, tab4State.editorTeam, tab4State.editorSlot);
          tab4State.claim.expiresAt = renewed.expiresAt;
          const hint = tab4State.panel.querySelector('.tab4-modal .hint');
          if (hint) hint.textContent = tab4State.editorTeam + ' · J' +
            tab4State.editorSlot + ' · claim diperpanjang';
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
    const aspects = tab4Aspects(ctx, ctx.jenjang).filter(function (item) {
      return tab4State.editorAspectCodes.indexOf(item.code) !== -1;
    });
    const items = tab4Rubric(ctx, ctx.jenjang).filter(function (item) {
      return tab4State.editorAspectCodes.indexOf(item.aspectCode) !== -1;
    });
    if (!aspects.length || !items.length) throw new Error('Form belum memiliki butir penilaian.');
    aspects.filter(function (aspect) { return aspect.type === 'MANUAL'; }).forEach(function (aspect) {
      const input = panel.querySelector('[data-tab4-bulk-aspect="' + aspect.code + '"]');
      const text = input ? input.value.trim() : '';
      const aspectItems = items.filter(function (item) { return item.aspectCode === aspect.code; });
      const values = text ? text.split(/[,\s;]+/).filter(Boolean).map(parseNumber) : [];
      if (values.length !== aspectItems.length || values.some(function (value) { return !Number.isFinite(value); })) {
        throw new Error('Masukkan tepat ' + aspectItems.length + ' angka valid untuk aspek ' + aspect.name + '.');
      }
      aspectItems.forEach(function (item, index) { tab4State.editorScores[item.code] = values[index]; });
    });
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
      aspectCode: tab4State.editorAspectCodes[0],
      aspectCodes: tab4State.editorAspectCodes,
      source: tab4State.editorSource,
      scores: scores,
      claimToken: tab4State.claim.token,
      alasan: reason ? reason.value.trim() : ''
    });
    if (!result || !result.ok) throw new Error((result && result.error) || 'Nilai manual gagal disimpan.');
    if (tab4State.claimTimer !== null) global.clearInterval(tab4State.claimTimer);
    tab4State.claimTimer = null;
    tab4State.claim = null;
    delete tab4State.editorDrafts[tab4EditorDraftKey(
      { jenjang: ctx.jenjang, noTampil: tab4State.editorTeam },
      tab4State.editorSlot,
      tab4State.editorFormKey
    )];
    tab4State.editorAspectCodes.forEach(function (code) {
      delete tab4State.editorBulkDrafts[tab4EditorDraftKey(
        { jenjang: ctx.jenjang, noTampil: tab4State.editorTeam },
        tab4State.editorSlot,
        tab4State.editorFormKey
      ) + '|' + code];
    });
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
    let manualPenalties = Array.from(panel.querySelectorAll('[data-penalty-count]')).map(function (input) {
      return { code: input.getAttribute('data-penalty-count'), quantity: Number(input.value) };
    }).concat(Array.from(panel.querySelectorAll('[data-penalty-dq]')).map(function (input) {
      return { code: input.getAttribute('data-penalty-dq'), quantity: input.checked ? 1 : 0 };
    }));
    if (manualPenalties.some(function (item) {
      return !Number.isInteger(item.quantity) || item.quantity < 0;
    })) throw new Error('Jumlah penalti harus berupa bilangan bulat nol atau lebih.');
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
      manualPenalties = manualPenalties.map(function (item) {
        return { code: item.code, quantity: 0 };
      });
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
      penaltiManual: manualPenalties,
      penaltyOnly: action === 'penalty',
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
      } else if (event.target.id === 'tab4-editor-source') {
        tab4State.editorSource = event.target.value;
      }
    };
    panel.onclick = function (event) {
      const manual = event.target.closest ? event.target.closest('[data-tab4-manual]') : null;
      if (manual) {
        openTab4Editor(ctx, manual.getAttribute('data-tab4-manual'),
          manual.getAttribute('data-tab4-slot'), manual.getAttribute('data-tab4-form'))
          .catch(function (error) { showTab4Message(error.message || 'Editor manual gagal dibuka.', 'error'); });
        return;
      }
      const formTab = event.target.closest ? event.target.closest('[data-tab4-editor-form]') : null;
      if (formTab) {
        captureTab4BulkDraft(panel, ctx);
        openTab4Editor(ctx, tab4State.editorTeam, tab4State.editorSlot,
          formTab.getAttribute('data-tab4-editor-form'))
          .catch(function (error) { showTab4Message(error.message || 'Form gagal dibuka.', 'error'); });
        return;
      }
      const teamNav = event.target.closest ? event.target.closest('[data-tab4-editor-team]') : null;
      if (teamNav) {
        captureTab4BulkDraft(panel, ctx);
        const editorTeams = tab4Teams(ctx, ctx.jenjang);
        const index = editorTeams.findIndex(function (item) { return item.noTampil === tab4State.editorTeam; });
        const nextTeam = editorTeams[index + Number(teamNav.getAttribute('data-tab4-editor-team'))];
        if (nextTeam) {
          openTab4Editor(ctx, nextTeam.noTampil, tab4State.editorSlot, tab4State.editorFormKey)
            .catch(function (error) { showTab4Message(error.message || 'Tim berikutnya gagal dibuka.', 'error'); });
        }
        return;
      }
      const score = event.target.closest ? event.target.closest('[data-tab4-score]') : null;
      if (score) {
        const scoreCode = score.getAttribute('data-tab4-code');
        const scoreValue = score.getAttribute('data-tab4-score');
        tab4State.editorScores[scoreCode] = Number(scoreValue);
        const draftKey = tab4EditorDraftKey(
          { jenjang: ctx.jenjang, noTampil: tab4State.editorTeam },
          tab4State.editorSlot,
          tab4State.editorFormKey
        );
        tab4State.editorDrafts[draftKey] = Object.assign({}, tab4State.editorScores);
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
      const selectTeam = event.target.closest ? event.target.closest('[data-tab4-select-team]') : null;
      if (selectTeam) {
        tab4State.timerTeam = selectTeam.getAttribute('data-tab4-select-team');
        renderAdminTab4(panel, ctx);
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

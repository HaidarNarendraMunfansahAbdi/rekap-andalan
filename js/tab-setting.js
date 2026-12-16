// Tab 3A: kanvas aspek, rubrik, penalti, waktu, impor, salin template, dan cetak.
(function (global) {
  'use strict';

  const TIME_CONFIG_CODE = '__KONFIGURASI_WAKTU__';
  const DEFAULT_MAX_SECONDS = 480;
  const DEFAULT_OVERTIME_RATE = 0;
  const DEFAULT_TIME_CONFIG = {
    overtimeUnit: 'DETIK',
    rounding: 'TEPAT',
    timePenaltyRealm: 'PERINGKAT',
    minSeconds: null,
    minimumRule: 'NONAKTIF',
    minimumValue: null
  };
  const JURY_AGGREGATION = 'JUMLAH';
  const DQ_POLICY = 'KELUARKAN';
  const JENJANG = (global.RekapConfig && global.RekapConfig.JENJANG_LIST) ||
    ['SD/MI', 'SMP/MTs', 'SMA/SMK/MA', 'Purna/Umum'];
  const CHOICE_COLORS = {
    coral: 'var(--coral-red)',
    amber: 'var(--amber-solid)',
    steel: 'var(--steel-blue)',
    teal: 'var(--teal)',
    emerald: 'var(--emerald-solid)',
    navy: 'var(--navy)'
  };
  const DEFAULT_GROUPS = [{ label: 'Pilihan', columns: 5, color: 'steel' }];
  const drafts = Object.create(null);
  const championshipDrafts = Object.create(null);
  const activeSubTabs = Object.create(null);
  const DEFAULT_AWARDS = [
    { code: 'JUARA-UTAMA', name: 'Utama / Harapan', winners: 4, penalty: 'PERINGKAT', sources: ['PBB', 'DANTON'], ties: ['PBB'] },
    { code: 'JUARA-UMUM', name: 'Juara Umum', winners: 1, penalty: 'UMUM', sources: ['PBB', 'DANTON', 'VARIASI', 'FORMASI', 'KOSTUM'], ties: ['TOTAL_PERINGKAT', 'PBB'] },
    { code: 'BEST-PBB', name: 'Best PBB', winners: 1, penalty: 'TANPA_POTONGAN', sources: ['PBB'], ties: ['PBB', 'DANTON'] },
    { code: 'BEST-DANTON', name: 'Best Danton', winners: 1, penalty: 'TANPA_POTONGAN', sources: ['DANTON'], ties: ['DANTON', 'PBB'] },
    { code: 'BEST-VARIASI', name: 'Best Variasi', winners: 1, penalty: 'TANPA_POTONGAN', sources: ['VARIASI'], ties: ['VARIASI', 'PBB', 'DANTON'] },
    { code: 'BEST-FORMASI', name: 'Best Formasi', winners: 1, penalty: 'TANPA_POTONGAN', sources: ['FORMASI'], ties: ['FORMASI', 'PBB', 'DANTON'] },
    { code: 'BEST-KOSTUM', name: 'Best Kostum', winners: 1, penalty: 'TANPA_POTONGAN', sources: ['KOSTUM'], ties: ['KOSTUM', 'PBB', 'DANTON'] },
    { code: 'JUARA-FAVORIT', name: 'Favorit', winners: 1, penalty: 'TANPA_POTONGAN', sources: [], ties: [], manualInput: true }
  ];

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  function rowsOf(ctx, tabName) {
    const tab = ctx.state && ctx.state.tabs ? ctx.state.tabs[tabName] : null;
    return tab && Array.isArray(tab.rows) ? tab.rows : [];
  }

  function columnsOf(ctx, tabName, fallbackHeaders) {
    const tab = ctx.state && ctx.state.tabs ? ctx.state.tabs[tabName] : null;
    const headers = tab && Array.isArray(tab.headers) ? tab.headers : fallbackHeaders;
    const map = Object.create(null);
    headers.forEach(function (header, index) {
      const key = String(header || '').trim().toLowerCase();
      if (key) map[key] = index;
    });
    return map;
  }

  function colIndex(columns, name, fallback) {
    return columns[name.toLowerCase()] === undefined ? fallback : columns[name.toLowerCase()];
  }

  function eventKey(ctx, jenjang) {
    return String(ctx.kodeEvent || '') + '|' + String(jenjang || '');
  }

  function gradeKey(jenjang) {
    return String(jenjang || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/gi, '');
  }

  function numeric(value, fallback) {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    const text = String(value == null ? '' : value).trim();
    if (!text) return fallback;
    const normalized = text.replace(/\s/g, '').replace(/\.(?=\d{3}(?:\D|$))/g, '').replace(',', '.');
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  function parseBoolean(value) {
    return value === true || /^(true|ya|1|aktif)$/i.test(String(value || '').trim());
  }

  function parseJson(value, fallback) {
    if (!value) return fallback;
    try {
      return JSON.parse(String(value));
    } catch (error) {
      return fallback;
    }
  }

  function parseArray(value) {
    const parsed = parseJson(value, []);
    return Array.isArray(parsed) ? parsed : [];
  }

  function parseDuration(value) {
    const match = String(value || '').trim().match(/^(\d{1,5}):([0-5]\d)$/);
    return match ? Number(match[1]) * 60 + Number(match[2]) : NaN;
  }

  function formatDuration(seconds) {
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    return Math.floor(total / 60) + ':' + String(total % 60).padStart(2, '0');
  }

  function calculateEventPenalties(input) {
    const data = input || {};
    const settings = data.time || {};
    const duration = Math.max(0, Math.floor(Number(data.durationSeconds) || 0));
    const maxSeconds = Math.max(1, Math.floor(Number(settings.maxSeconds) || DEFAULT_MAX_SECONDS));
    const unit = String(settings.overtimeUnit || 'DETIK').toUpperCase() === 'MENIT' ? 60 : 1;
    const roundMode = String(settings.rounding || 'TEPAT').toUpperCase();
    const pointsPerUnit = Math.max(0, Number(settings.overtimeRate) || 0);
    const roundedUnits = function (seconds) {
      const units = seconds / unit;
      return roundMode === 'NAIK' ? Math.ceil(units) : units;
    };
    const realm = String(settings.timePenaltyRealm || 'PERINGKAT').toUpperCase() === 'UMUM'
      ? 'UMUM' : 'PERINGKAT';
    const totals = { PERINGKAT: 0, UMUM: 0 };
    const overtime = Math.round(roundedUnits(Math.max(0, duration - maxSeconds)) *
      pointsPerUnit * 100) / 100;
    const missing = duration === 0 || settings.minSeconds == null || settings.minSeconds === ''
      ? 0
      : Math.max(0, Math.floor(Number(settings.minSeconds) || 0) - duration);
    let belowMinimum = 0;
    const caps = { PERINGKAT: null, UMUM: null };
    let disqualified = false;
    totals[realm] += overtime;
    if (missing > 0) {
      const rule = String(settings.minimumRule || 'NONAKTIF').toUpperCase();
      if (rule === 'POTONG_TETAP') belowMinimum = Math.max(0, Number(settings.minimumValue) || 0);
      if (rule === 'POTONG_PER_SATUAN') belowMinimum = roundedUnits(missing) * pointsPerUnit;
      if (rule === 'BATAS_NILAI') {
        caps[realm] = Math.max(0, Number(settings.minimumValue) || 0);
      }
      totals[realm] += belowMinimum;
    }
    (Array.isArray(data.penalties) ? data.penalties : []).forEach(function (penalty) {
      if (!penalty || penalty.automaticFrom === 'stopwatch') return;
      const quantity = Math.max(0, Number((data.quantities || {})[penalty.code]) || 0);
      if (quantity <= 0) return;
      if (penalty.disqualification) {
        disqualified = true;
        return;
      }
      const penaltyRealm = String(penalty.type || '').toUpperCase() === 'UMUM'
        ? 'UMUM' : 'PERINGKAT';
      totals[penaltyRealm] += quantity * Math.max(0, Number(penalty.points) || 0);
    });
    totals.PERINGKAT = Math.round(totals.PERINGKAT * 100) / 100;
    totals.UMUM = Math.round(totals.UMUM * 100) / 100;
    return {
      peringkat: totals.PERINGKAT,
      umum: totals.UMUM,
      overtime: overtime,
      belowMinimum: belowMinimum,
      timePenaltyRealm: realm,
      scoreCaps: caps,
      disqualified: disqualified
    };
  }

  function normalizeGroups(value) {
    const groups = Array.isArray(value) ? value.map(function (group) {
      if (Array.isArray(group)) {
        return { label: String(group[0] || ''), columns: Number(group[1]) || 1, color: 'steel' };
      }
      return {
        label: String(group && (group.label || group.nama) || ''),
        columns: Math.max(1, Math.round(Number(group && (group.columns || group.jumlah_kolom)) || 1)),
        color: Object.prototype.hasOwnProperty.call(CHOICE_COLORS, group && (group.color || group.warna))
          ? (group.color || group.warna)
          : 'steel'
      };
    }).filter(function (group) { return group.label; }) : [];
    return groups.length ? groups : DEFAULT_GROUPS.map(function (group) {
      return Object.assign({}, group);
    });
  }

  function parsePenaltyType(value) {
    return /peringkat/i.test(String(value || '')) ? 'PERINGKAT' : 'UMUM';
  }

  function createCode(prefix, used) {
    let index = 1;
    let code = '';
    do {
      code = prefix + '-' + String(index).padStart(3, '0');
      index++;
    } while (used[code.toLowerCase()]);
    used[code.toLowerCase()] = true;
    return code;
  }

  function readDraft(ctx, jenjang) {
    const key = eventKey(ctx, jenjang);
    if (drafts[key]) return drafts[key];

    const aspectColumns = columnsOf(ctx, 'Aspek_Penilaian',
      ['Kode_Aspek', 'Nama_Aspek', 'Bobot_Persen', 'Jenjang', 'Urutan', 'Tipe_Input',
        'Jumlah_Kolom', 'Auto_Step', 'Jumlah_Juri', 'Pagu_Per_Juri', 'Kejuaraan_JSON', 'Grup_Pilihan_JSON']);
    const aspectIndex = {
      code: colIndex(aspectColumns, 'kode_aspek', 0),
      name: colIndex(aspectColumns, 'nama_aspek', 1),
      weight: colIndex(aspectColumns, 'bobot_persen', 2),
      grade: colIndex(aspectColumns, 'jenjang', 3),
      order: colIndex(aspectColumns, 'urutan', 4),
      type: colIndex(aspectColumns, 'tipe_input', 5),
      columns: colIndex(aspectColumns, 'jumlah_kolom', 6),
      autoStep: colIndex(aspectColumns, 'auto_step', 7),
      juryCount: colIndex(aspectColumns, 'jumlah_juri', 8),
      budget: colIndex(aspectColumns, 'pagu_per_juri', 9),
      championships: colIndex(aspectColumns, 'kejuaraan_json', 10),
      groups: colIndex(aspectColumns, 'grup_pilihan_json', 11)
    };
    const aspectRows = rowsOf(ctx, 'Aspek_Penilaian').filter(function (row) {
      return String(row[aspectIndex.grade] || '').trim() === jenjang &&
        String(row[aspectIndex.code] || '').trim();
    });
    const aspects = aspectRows.map(function (row) {
      return {
        code: String(row[aspectIndex.code] || '').trim(),
        name: String(row[aspectIndex.name] || '').trim(),
        weight: numeric(row[aspectIndex.weight], 0),
        order: numeric(row[aspectIndex.order], 0),
        type: String(row[aspectIndex.type] || '').toUpperCase() === 'MANUAL' ? 'MANUAL' : 'TOMBOL',
        columns: Math.min(9, Math.max(5, Math.round(numeric(row[aspectIndex.columns], 5)))),
        autoStep: parseBoolean(row[aspectIndex.autoStep]),
        juryCount: Math.max(1, Math.round(numeric(row[aspectIndex.juryCount], 1))),
        budgetPerJury: Math.max(0, numeric(row[aspectIndex.budget], 0)),
        championships: parseArray(row[aspectIndex.championships]),
        groups: normalizeGroups(parseJson(row[aspectIndex.groups], []))
      };
    }).sort(function (a, b) { return a.order - b.order; });

    const rubricColumns = columnsOf(ctx, 'Rubrik_Aba_Aba',
      ['Kode_Aba', 'Nama_Aba', 'Kategori', 'Jenjang', 'Kode_Aspek', 'Nilai_Maks',
        'Urutan', 'Keterangan', 'Pilihan_Nilai_JSON', 'Grup_Pilihan_Per_Nilai_JSON']);
    const rubricIndex = {
      code: colIndex(rubricColumns, 'kode_aba', 0),
      name: colIndex(rubricColumns, 'nama_aba', 1),
      category: colIndex(rubricColumns, 'kategori', 2),
      grade: colIndex(rubricColumns, 'jenjang', 3),
      aspect: colIndex(rubricColumns, 'kode_aspek', 4),
      max: colIndex(rubricColumns, 'nilai_maks', 5),
      order: colIndex(rubricColumns, 'urutan', 6),
      note: colIndex(rubricColumns, 'keterangan', 7),
      choices: colIndex(rubricColumns, 'pilihan_nilai_json', 8),
      choiceGroups: colIndex(rubricColumns, 'grup_pilihan_per_nilai_json', 9)
    };
    const rubric = rowsOf(ctx, 'Rubrik_Aba_Aba').filter(function (row) {
      return String(row[rubricIndex.grade] || '').trim() === jenjang &&
        String(row[rubricIndex.code] || '').trim();
    }).map(function (row) {
      return {
        code: String(row[rubricIndex.code] || '').trim(),
        name: String(row[rubricIndex.name] || '').trim(),
        category: String(row[rubricIndex.category] || 'Utama').trim(),
        aspectCode: String(row[rubricIndex.aspect] || '').trim(),
        maxScore: numeric(row[rubricIndex.max], 0),
        order: numeric(row[rubricIndex.order], 0),
        note: String(row[rubricIndex.note] || '').trim(),
        choices: parseArray(row[rubricIndex.choices]),
        choiceGroups: parseArray(row[rubricIndex.choiceGroups])
      };
    }).sort(function (a, b) { return a.order - b.order; });

    const penaltyHeaders = columnsOf(ctx, 'Waktu_Penalti',
      ['Kode_Penalti', 'Nama_Pelanggaran', 'Jenis', 'Poin_Pengurang', 'Interval_Detik', 'Keterangan',
        'Satuan', 'Diskualifikasi', 'Otomatis_Dari', 'Ranah_Denda_Waktu', 'Pembulatan',
        'Batas_Minimum_Detik', 'Aturan_Bawah_Minimum', 'Nilai_Bawah_Minimum']);
    const penaltyIndex = {
      code: colIndex(penaltyHeaders, 'kode_penalti', 0),
      name: colIndex(penaltyHeaders, 'nama_pelanggaran', 1),
      type: colIndex(penaltyHeaders, 'jenis', 2),
      points: colIndex(penaltyHeaders, 'poin_pengurang', 3),
      interval: colIndex(penaltyHeaders, 'interval_detik', 4),
      note: colIndex(penaltyHeaders, 'keterangan', 5),
      unit: colIndex(penaltyHeaders, 'satuan', 6),
      disqualification: colIndex(penaltyHeaders, 'diskualifikasi', 7),
      automaticFrom: colIndex(penaltyHeaders, 'otomatis_dari', 8),
      timeRealm: colIndex(penaltyHeaders, 'ranah_denda_waktu', 9),
      rounding: colIndex(penaltyHeaders, 'pembulatan', 10),
      minimum: colIndex(penaltyHeaders, 'batas_minimum_detik', 11),
      minimumRule: colIndex(penaltyHeaders, 'aturan_bawah_minimum', 12),
      minimumValue: colIndex(penaltyHeaders, 'nilai_bawah_minimum', 13)
    };
    const penaltyRows = rowsOf(ctx, 'Waktu_Penalti');
    const timeConfig = penaltyRows.filter(function (row) {
      return String(row[penaltyIndex.code] || '').trim() === TIME_CONFIG_CODE;
    })[0];
    const penalties = penaltyRows.filter(function (row) {
      return String(row[penaltyIndex.code] || '').trim() &&
        String(row[penaltyIndex.code] || '').trim() !== TIME_CONFIG_CODE;
    }).map(function (row) {
      return {
        code: String(row[penaltyIndex.code] || '').trim(),
        name: String(row[penaltyIndex.name] || '').trim(),
        type: parsePenaltyType(row[penaltyIndex.type]),
        points: numeric(row[penaltyIndex.points], 0),
        interval: numeric(row[penaltyIndex.interval], 0),
        unit: String(row[penaltyIndex.unit] || 'KEJADIAN').trim().toUpperCase(),
        disqualification: parseBoolean(row[penaltyIndex.disqualification]),
        automaticFrom: String(row[penaltyIndex.automaticFrom] || '').trim().toLowerCase(),
        note: String(row[penaltyIndex.note] || '').trim()
      };
    });

    const overview = (ctx.state && ctx.state.overview) || {};
    const countKey = 'Jumlah_Juri_' + gradeKey(jenjang);
    drafts[key] = {
      aspects: aspects,
      rubric: rubric,
      penalties: penalties,
      maxSeconds: timeConfig
        ? numeric(timeConfig[penaltyIndex.interval], numeric(overview.Durasi_Target_Detik, DEFAULT_MAX_SECONDS))
        : numeric(overview.Durasi_Target_Detik, DEFAULT_MAX_SECONDS),
      overtimeRate: timeConfig ? numeric(timeConfig[penaltyIndex.points], DEFAULT_OVERTIME_RATE) : DEFAULT_OVERTIME_RATE,
      overtimeUnit: String(timeConfig && timeConfig[penaltyIndex.unit] || DEFAULT_TIME_CONFIG.overtimeUnit).toUpperCase(),
      rounding: String(timeConfig && timeConfig[penaltyIndex.rounding] || DEFAULT_TIME_CONFIG.rounding).toUpperCase(),
      timePenaltyRealm: String(timeConfig && timeConfig[penaltyIndex.timeRealm] || DEFAULT_TIME_CONFIG.timePenaltyRealm).toUpperCase(),
      minSeconds: timeConfig && timeConfig[penaltyIndex.minimum] !== '' &&
        timeConfig[penaltyIndex.minimum] != null ? numeric(timeConfig[penaltyIndex.minimum], null) : null,
      minimumRule: String(timeConfig && timeConfig[penaltyIndex.minimumRule] ||
        DEFAULT_TIME_CONFIG.minimumRule).toUpperCase(),
      minimumValue: timeConfig && timeConfig[penaltyIndex.minimumValue] !== '' &&
        timeConfig[penaltyIndex.minimumValue] != null
        ? numeric(timeConfig[penaltyIndex.minimumValue], null) : null,
      testDurationSeconds: timeConfig
        ? numeric(timeConfig[penaltyIndex.interval], numeric(overview.Durasi_Target_Detik, DEFAULT_MAX_SECONDS))
        : numeric(overview.Durasi_Target_Detik, DEFAULT_MAX_SECONDS),
      juryCount: Math.max(1, Math.round(numeric(overview[countKey], numeric(overview.Jumlah_Juri, 3)))),
      awardBudgets: parseJson(overview.Pagu_Kejuaraan_JSON, {}),
      dirty: false
    };
    return drafts[key];
  }

  function readChampionshipDraft(ctx, jenjang) {
    const key = eventKey(ctx, jenjang);
    if (championshipDrafts[key]) return championshipDrafts[key];
    const rows = rowsOf(ctx, 'Kejuaraan').filter(function (row) {
      return String(row[2] || '').trim() === jenjang && String(row[0] || '').trim();
    });
    if (!rows.length) {
      const sources = availableScoreSources(ctx, jenjang);
      const findAspect = function (code) {
        return sources.aspects.find(function (row) {
          return String(row[0] || '').trim().toUpperCase() === code ||
            String(row[1] || '').trim().toUpperCase() === code;
        });
      };
      const selector = function (value) {
        if (value === 'TOTAL_PERINGKAT') return { type: 'RUMUS', code: 'TOTAL_PERINGKAT' };
        const aspect = findAspect(value);
        return aspect ? { type: 'ASPEK', code: String(aspect[0]).trim() } : null;
      };
      championshipDrafts[key] = {
        awards: DEFAULT_AWARDS.map(function (item, index) {
          return {
            code: item.code,
            name: item.name,
            winners: item.winners,
            penalty: item.penalty,
            mappings: item.sources.map(selector).filter(Boolean),
            tieBreakers: item.ties.map(selector).filter(Boolean),
            manualInput: item.manualInput === true,
            manualScores: {},
            mcOrder: index + 1
          };
        }),
        finalTieBreakRule: 'NO_TAMPIL_TERKECIL',
        dirty: false
      };
      return championshipDrafts[key];
    }

    try {
      const readArray = function (value, label) {
        if (!value) return [];
        const parsed = JSON.parse(String(value));
        if (!Array.isArray(parsed)) throw new Error(label + ' harus berbentuk daftar.');
        return parsed;
      };
      const awards = rows.map(function (row, index) {
        return {
          code: String(row[0] || '').trim(),
          name: String(row[1] || '').trim(),
          winners: Math.max(1, Math.round(numeric(row[4], 1))),
          penalty: String(row[7] || 'TANPA_POTONGAN').toUpperCase(),
          mappings: readArray(row[6], 'Pemetaan gelar ' + (row[1] || row[0])),
          tieBreakers: readArray(row[8], 'Prioritas Tie-Breaker ' + (row[1] || row[0])),
          manualInput: String(row[0] || '').toUpperCase() === 'JUARA-FAVORIT',
          manualScores: row[9] ? JSON.parse(String(row[9])) : {},
          mcOrder: Math.max(1, Math.round(numeric(row[5], index + 1)))
        };
      }).sort(function (a, b) { return a.mcOrder - b.mcOrder; });
      championshipDrafts[key] = {
        awards: awards,
        finalTieBreakRule: String((ctx.state && ctx.state.overview &&
          ctx.state.overview.Aturan_Seri_Akhir) || rows[0][10] ||
          'NO_TAMPIL_TERKECIL').toUpperCase(),
        dirty: false
      };
    } catch (error) {
      championshipDrafts[key] = {
        awards: [],
        finalTieBreakRule: 'NO_TAMPIL_TERKECIL',
        dirty: false,
        loadError: error.message || 'Konfigurasi Kejuaraan tidak dapat dibaca.'
      };
    }
    return championshipDrafts[key];
  }

  function alertBox(ok, text) {
    if (global.Swal && typeof global.Swal.fire === 'function') {
      return global.Swal.fire({
        icon: ok ? 'success' : 'error',
        title: ok ? 'Berhasil' : 'Gagal',
        text: text,
        confirmButtonText: 'Tutup'
      });
    }
    global.alert(text);
    return Promise.resolve();
  }

  async function confirmAction(text) {
    if (global.Swal && typeof global.Swal.fire === 'function') {
      const result = await global.Swal.fire({
        icon: 'warning',
        text: text,
        showCancelButton: true,
        confirmButtonText: 'Ya, lanjutkan',
        cancelButtonText: 'Batal'
      });
      return Boolean(result && result.isConfirmed);
    }
    return global.confirm(text);
  }

  function postAction(action, payload) {
    const api = global.RekapApi;
    if (!api || typeof api.post !== 'function') {
      return Promise.resolve({ ok: false, error: 'Modul API belum siap.' });
    }
    const transactionId = global.crypto && global.crypto.randomUUID
      ? global.crypto.randomUUID()
      : 'tx-' + Date.now() + '-' + Math.random().toString(16).slice(2);
    return api.post(action, Object.assign({ transaction_id: transactionId }, payload));
  }

  function aspectOptions(aspects, selected) {
    return aspects.map(function (aspect) {
      return '<option value="' + esc(aspect.code) + '"' +
        (aspect.code === selected ? ' selected' : '') + '>' +
        esc(aspect.name || aspect.code) + ' (' + esc(aspect.code) + ')</option>';
    }).join('');
  }

  function colorOptions(selected) {
    return Object.keys(CHOICE_COLORS).map(function (color) {
      return '<option value="' + color + '"' + (selected === color ? ' selected' : '') + '>' +
        color.charAt(0).toUpperCase() + color.slice(1) + '</option>';
    }).join('');
  }

  function renderGroupRows(groups) {
    return groups.map(function (group, index) {
      return '<div class="setting-choice-group" data-group-index="' + index + '">' +
        '<label class="field"><span>Label grup</span><input class="input setting-group-label" value="' +
          esc(group.label) + '" required></label>' +
        '<label class="field"><span>Jumlah kolom</span><input class="input setting-group-columns" type="number" min="1" max="9" value="' +
          esc(group.columns) + '" required></label>' +
        '<label class="field"><span>Warna</span><select class="input setting-group-color">' +
          colorOptions(group.color) + '</select></label>' +
        '<button type="button" class="btn btn-sm btn-outline" data-group-delete' +
          (groups.length <= 1 ? ' disabled' : '') + '>Hapus grup</button>' +
      '</div>';
    }).join('');
  }

  function renderAspectCard(aspect, index, total) {
    const isButton = aspect.type === 'TOMBOL';
    const columnCount = Math.min(9, Math.max(5, Number(aspect.columns) || 5));
    const preview = isButton
      ? '<div class="setting-score-preview" style="grid-template-columns:repeat(' + columnCount + ',minmax(34px,1fr))">' +
        Array.from({ length: columnCount }, function (_, scoreIndex) {
          const group = aspect.groups[scoreIndex % aspect.groups.length] || DEFAULT_GROUPS[0];
          return '<button type="button" class="setting-score-card" style="background:' +
            CHOICE_COLORS[group.color] + '">' + (scoreIndex + 1) + '</button>';
        }).join('') + '</div>'
      : '<label class="field setting-manual-preview"><span>Contoh Vote Like IG</span>' +
        '<input type="text" inputmode="numeric" class="input setting-manual-number" placeholder="Contoh: 1.250"></label>';

    return '<article class="card setting-aspect" data-aspect-index="' + index +
      '" data-aspect-code="' + esc(aspect.code) + '">' +
      '<div class="setting-row-heading"><h3>Aspek ' + (index + 1) + '</h3><span class="badge badge-steel">' +
        esc(aspect.code) + '</span><div class="setting-order-controls">' +
        '<button type="button" class="btn btn-sm btn-outline" data-aspect-move="-1" aria-label="Pindah aspek ke atas"' +
          (index === 0 ? ' disabled' : '') + '>Naik</button>' +
        '<button type="button" class="btn btn-sm btn-outline" data-aspect-move="1" aria-label="Pindah aspek ke bawah"' +
          (index === total - 1 ? ' disabled' : '') + '>Turun</button>' +
        '<button type="button" class="btn btn-sm btn-outline" data-aspect-delete>Hapus</button>' +
        '</div></div>' +
      '<div class="setting-aspect-fields">' +
          '<label class="field"><span>Kode Aspek</span><input class="input setting-aspect-code" value="' + esc(aspect.code) + '" required></label>' +
        '<label class="field"><span>Nama Aspek</span><input class="input setting-aspect-name" value="' + esc(aspect.name) + '" required></label>' +
        '<label class="field"><span>Bobot (%)</span><input class="input setting-aspect-weight" type="number" min="0" max="100" step="0.01" value="' + esc(aspect.weight) + '" required></label>' +
          '<label class="field"><span>Jumlah Juri Aspek</span><input class="input setting-aspect-jury-count" type="number" min="1" max="99" step="1" value="' + esc(aspect.juryCount) + '" required></label>' +
          '<label class="field"><span>Pagu per Juri</span><input class="input setting-aspect-budget" type="number" min="0" step="0.01" value="' + esc(aspect.budgetPerJury) + '" required></label>' +
        '<label class="field"><span>Tipe Aspek</span><select class="input setting-aspect-type">' +
          '<option value="TOMBOL"' + (isButton ? ' selected' : '') + '>TOMBOL</option>' +
          '<option value="MANUAL"' + (!isButton ? ' selected' : '') + '>MANUAL</option>' +
        '</select></label>' +
        (isButton ? '<label class="field"><span>Kolom Kartu Nilai (5–9)</span><select class="input setting-aspect-columns">' +
          [5, 6, 7, 8, 9].map(function (count) {
            return '<option value="' + count + '"' + (count === columnCount ? ' selected' : '') + '>' + count + ' kolom</option>';
          }).join('') + '</select></label>' : '') +
        (isButton ? '<label class="setting-autostep"><input type="checkbox" class="setting-aspect-autostep"' +
          (aspect.autoStep ? ' checked' : '') + '> Aktifkan Auto-Step</label>' : '') +
      '</div>' +
      '<fieldset class="setting-aspect-championships"><legend>Kejuaraan yang memakai aspek ini</legend>' +
        ['PERINGKAT', 'UMUM'].map(function (championship) {
          return '<label><input type="checkbox" class="setting-aspect-championship" value="' + championship + '"' +
            (aspect.championships.indexOf(championship) !== -1 ? ' checked' : '') + '> ' + championship + '</label>';
        }).join('') +
      '</fieldset>' +
      '<fieldset class="setting-groups"><legend>Grup pilihan berwarna</legend>' +
        '<div class="setting-group-list">' + renderGroupRows(aspect.groups) + '</div>' +
        '<button type="button" class="btn btn-sm btn-outline" data-group-add>Tambah grup pilihan</button>' +
      '</fieldset>' + preview +
    '</article>';
  }

  function renderChoiceEditor(item, groups) {
    const labels = groups.map(function (group) { return group.label; });
    const choices = Array.isArray(item.choices) ? item.choices : [];
    const groupRows = choices.map(function (value, index) {
      const selectedGroup = item.choiceGroups[index] || labels[0] || '';
      return '<div class="setting-choice-option" data-choice-index="' + index + '">' +
        '<label class="field"><span>Pilihan ' + (index + 1) + '</span><input class="input setting-choice-value" type="number" min="0.01" step="any" value="' +
          esc(value) + '" required></label>' +
        '<label class="field"><span>Grup</span><select class="input setting-choice-group">' +
          labels.map(function (label) {
            return '<option value="' + esc(label) + '"' + (selectedGroup === label ? ' selected' : '') + '>' +
              esc(label) + '</option>';
          }).join('') + '</select></label>' +
        '<button type="button" class="btn btn-sm btn-outline" data-choice-delete aria-label="Hapus pilihan ' + (index + 1) + '">Hapus</button>' +
      '</div>';
    }).join('');
    return '<div class="setting-choice-editor"><div class="setting-choice-list">' +
        (groupRows || '<p class="setting-empty">Belum ada pilihan nilai. Opsi 0 selalu tersedia untuk Juri.</p>') +
      '</div><div class="setting-choice-actions">' +
        '<button type="button" class="btn btn-sm btn-outline" data-choice-add>Tambah pilihan</button>' +
        '<button type="button" class="btn btn-sm btn-outline" data-choice-auto>Buat pilihan otomatis</button>' +
      '</div></div>';
  }

  function generatedChoices(maxScore, groups) {
    const columnTotal = groups.reduce(function (sum, group) {
      return sum + Math.max(1, Number(group.columns) || 1);
    }, 0);
    const result = [];
    let position = 0;
    let lastValue = 0;
    groups.forEach(function (group) {
      for (let column = 0; column < Math.max(1, Number(group.columns) || 1); column++) {
        position += 1;
        const value = Math.round(Number(maxScore) * position / columnTotal);
        if (value > lastValue && value <= maxScore) {
          result.push({ value: value, group: group.label });
          lastValue = value;
        }
      }
    });
    if (Number(maxScore) > lastValue) {
      result.push({ value: Number(maxScore), group: groups[groups.length - 1].label });
    }
    return result;
  }

  function renderRubricRows(rubric, aspects) {
    if (!rubric.length) return '<tr><td colspan="8" class="setting-empty">Belum ada butir aba-aba.</td></tr>';
    return rubric.map(function (item, index) {
      const aspect = aspects.find(function (candidate) { return candidate.code === item.aspectCode; }) || aspects[0];
      return '<tr data-rubric-index="' + index + '">' +
        '<td>' + (index + 1) + '</td>' +
        '<td><input class="input setting-rubric-category" value="' + esc(item.category) + '" aria-label="Kategori butir ' + (index + 1) + '"></td>' +
        '<td><input class="input setting-rubric-name" value="' + esc(item.name) + '" aria-label="Nama aba-aba ' + (index + 1) + '" required></td>' +
        '<td><select class="input setting-rubric-aspect" aria-label="Aspek aba-aba ' + (index + 1) + '">' +
          aspectOptions(aspects, item.aspectCode) + '</select></td>' +
        '<td><input class="input setting-rubric-max" type="number" min="0.01" step="0.01" value="' + esc(item.maxScore) + '" aria-label="Nilai maksimal ' + (index + 1) + '" required></td>' +
        '<td><input class="input setting-rubric-note" value="' + esc(item.note) + '" aria-label="Keterangan ' + (index + 1) + '"></td>' +
        '<td>' + renderChoiceEditor(item, aspect ? aspect.groups : DEFAULT_GROUPS) + '</td>' +
        '<td><div class="table-actions">' +
          '<button type="button" class="btn btn-sm btn-outline" data-rubric-move="-1" aria-label="Pindah butir ke atas"' + (index === 0 ? ' disabled' : '') + '>↑</button>' +
          '<button type="button" class="btn btn-sm btn-outline" data-rubric-move="1" aria-label="Pindah butir ke bawah"' + (index === rubric.length - 1 ? ' disabled' : '') + '>↓</button>' +
          '<button type="button" class="btn btn-sm btn-outline" data-rubric-delete>Hapus</button>' +
        '</div></td>' +
      '</tr>';
    }).join('');
  }

  function renderPenaltyRows(penalties, type) {
    const rows = penalties.map(function (item, index) {
      return item.type === type
        ? '<tr data-penalty-index="' + index + '">' +
          '<td><input class="input setting-penalty-code" value="' + esc(item.code) + '" aria-label="Kode penalti"></td>' +
          '<td><input class="input setting-penalty-name" value="' + esc(item.name) + '" aria-label="Nama penalti">' +
            (item.automaticFrom === 'stopwatch' ? '<small>Otomatis dari stopwatch</small>' : '') + '</td>' +
          '<td><input class="input setting-penalty-points" type="number" min="0" step="0.01" value="' + esc(item.points) + '" aria-label="Poin per satuan"' +
            (item.disqualification || item.automaticFrom === 'stopwatch' ? ' disabled' : '') + '></td>' +
          '<td><select class="input setting-penalty-unit" aria-label="Satuan penalti"' +
            (item.automaticFrom === 'stopwatch' ? ' disabled' : '') + '>' +
            ['KEJADIAN', 'ORANG', 'MENIT', 'DETIK'].map(function (unit) {
              return '<option value="' + unit + '"' + ((item.unit || 'KEJADIAN') === unit ? ' selected' : '') + '>' + unit + '</option>';
            }).join('') + '</select></td>' +
          '<td><label class="setting-penalty-dq"><input type="checkbox" class="setting-penalty-disqualification"' +
            (item.disqualification ? ' checked' : '') + '> Diskualifikasi</label></td>' +
          '<td><input class="input setting-penalty-note" value="' + esc(item.note) + '" aria-label="Keterangan penalti"></td>' +
          '<td><button type="button" class="btn btn-sm btn-outline" data-penalty-delete>Hapus</button></td>' +
        '</tr>'
        : '';
    }).join('');
    return rows || '<tr><td colspan="7" class="setting-empty">Belum ada ' +
      (type === 'PERINGKAT' ? 'Penalti Peringkat' : 'Penalti Umum') + '.</td></tr>';
  }

  function timePreviewMarkup(draft) {
    if (!Number.isInteger(draft.testDurationSeconds) || draft.testDurationSeconds < 0 ||
        !Number.isInteger(draft.maxSeconds) || draft.maxSeconds < 1) {
      return '<div class="setting-time-preview" id="setting-time-preview" aria-live="polite">' +
        '<b>Contoh hitung</b><label class="field"><span>Durasi uji (mm:ss)</span><input class="input" id="setting-test-duration" inputmode="numeric" pattern="\\d{1,5}:[0-5]\\d" value="' +
        esc(Number.isInteger(draft.testDurationSeconds) ? formatDuration(draft.testDurationSeconds) : '') +
        '" aria-label="Durasi uji"></label><p id="setting-time-preview-result">Masukkan durasi mm:ss yang valid.</p></div>';
    }
    const result = calculateEventPenalties({
      durationSeconds: draft.testDurationSeconds,
      time: draft,
      penalties: draft.penalties,
      quantities: {}
    });
    const inMinimum = draft.minSeconds != null && draft.testDurationSeconds < draft.minSeconds;
    const summary = result.overtime > 0
      ? 'Denda kelebihan: −' + formatNumber(result.overtime) + ' poin (' + result.timePenaltyRealm + ').'
      : 'Denda kelebihan: 0 poin.';
    const minimumSummary = inMinimum
      ? (draft.minimumRule === 'BATAS_NILAI'
        ? 'Nilai gelar ' + draft.timePenaltyRealm + ' dibatasi maksimal ' + formatNumber(draft.minimumValue) + '.'
        : result.belowMinimum > 0
          ? 'Potongan bawah minimum: −' + formatNumber(result.belowMinimum) + ' poin.'
          : 'Aturan bawah minimum nonaktif.')
      : 'Durasi tidak di bawah batas minimum.';
    return '<div class="setting-time-preview" id="setting-time-preview" aria-live="polite">' +
      '<b>Contoh hitung</b><label class="field"><span>Durasi uji (mm:ss)</span><input class="input" id="setting-test-duration" inputmode="numeric" pattern="\\d{1,5}:[0-5]\\d" value="' +
      esc(formatDuration(draft.testDurationSeconds)) + '" aria-label="Durasi uji"></label>' +
      '<p id="setting-time-preview-result">' + esc(summary + ' ' + minimumSummary) + '</p></div>';
  }

  function updateTimePreview(panel, draft) {
    draft.penalties.forEach(function (penalty, index) {
      if (penalty.automaticFrom !== 'stopwatch') return;
      const row = panel.querySelector('[data-penalty-index="' + index + '"]');
      if (!row) return;
      row.querySelector('.setting-penalty-points').value = String(draft.overtimeRate);
      row.querySelector('.setting-penalty-unit').value = draft.overtimeUnit;
    });
    const resultNode = panel.querySelector('#setting-time-preview-result');
    if (!resultNode) return;
    if (!Number.isInteger(draft.testDurationSeconds) || draft.testDurationSeconds < 0 ||
        !Number.isInteger(draft.maxSeconds) || draft.maxSeconds < 1) {
      resultNode.textContent = 'Masukkan durasi mm:ss yang valid.';
      return;
    }
    const result = calculateEventPenalties({
      durationSeconds: draft.testDurationSeconds,
      time: draft,
      penalties: draft.penalties,
      quantities: {}
    });
    const inMinimum = draft.minSeconds != null && draft.testDurationSeconds < draft.minSeconds;
    const summary = result.overtime > 0
      ? 'Denda kelebihan: −' + formatNumber(result.overtime) + ' poin (' + result.timePenaltyRealm + ').'
      : 'Denda kelebihan: 0 poin.';
    const minimumSummary = inMinimum
      ? (draft.minimumRule === 'BATAS_NILAI'
        ? 'Nilai gelar ' + draft.timePenaltyRealm + ' dibatasi maksimal ' + formatNumber(draft.minimumValue) + '.'
        : result.belowMinimum > 0
          ? 'Potongan bawah minimum: −' + formatNumber(result.belowMinimum) + ' poin.'
          : 'Aturan bawah minimum nonaktif.')
      : 'Durasi tidak di bawah batas minimum.';
    resultNode.textContent = summary + ' ' + minimumSummary;
  }

  function renderTimeSettings(draft) {
    const ruleOptions = [
      ['NONAKTIF', 'Nonaktif'],
      ['POTONG_TETAP', 'Potong tetap (poin)'],
      ['POTONG_PER_SATUAN', 'Potong per satuan'],
      ['BATAS_NILAI', 'Batas nilai maksimal']
    ];
    return '<section class="card setting-time-card">' +
      '<div class="card-title"><h3>Waktu Tampil dan Batas Minimum</h3></div>' +
      '<div class="setting-time-fields">' +
        '<label class="field"><span>Batas waktu maksimum (mm:ss)</span><input class="input" id="setting-max-duration" inputmode="numeric" pattern="\\d{1,5}:[0-5]\\d" value="' + esc(formatDuration(draft.maxSeconds)) + '" required></label>' +
        '<label class="field"><span>Denda kelebihan (poin per satuan)</span><input type="number" class="input" id="setting-overtime-rate" min="0" step="0.01" value="' + esc(draft.overtimeRate) + '" required></label>' +
        '<label class="field"><span>Satuan denda waktu</span><select class="input" id="setting-overtime-unit"><option value="DETIK"' + (draft.overtimeUnit === 'DETIK' ? ' selected' : '') + '>Per detik</option><option value="MENIT"' + (draft.overtimeUnit === 'MENIT' ? ' selected' : '') + '>Per menit</option></select></label>' +
        '<label class="field"><span>Pembulatan</span><select class="input" id="setting-time-rounding"><option value="TEPAT"' + (draft.rounding === 'TEPAT' ? ' selected' : '') + '>Tepat</option><option value="NAIK"' + (draft.rounding === 'NAIK' ? ' selected' : '') + '>Naik ke atas</option></select></label>' +
        '<label class="field"><span>Denda waktu masuk ranah</span><select class="input" id="setting-time-realm"><option value="PERINGKAT"' + (draft.timePenaltyRealm === 'PERINGKAT' ? ' selected' : '') + '>PERINGKAT</option><option value="UMUM"' + (draft.timePenaltyRealm === 'UMUM' ? ' selected' : '') + '>UMUM</option></select></label>' +
        '<label class="field"><span>Batas minimum opsional (mm:ss)</span><input class="input" id="setting-min-duration" inputmode="numeric" pattern="\\d{1,5}:[0-5]\\d" value="' + (draft.minSeconds == null ? '' : esc(formatDuration(draft.minSeconds))) + '" placeholder="Kosong = tanpa minimum"></label>' +
        '<label class="field"><span>Aturan di bawah minimum</span><select class="input" id="setting-minimum-rule">' +
          ruleOptions.map(function (item) { return '<option value="' + item[0] + '"' + (draft.minimumRule === item[0] ? ' selected' : '') + '>' + item[1] + '</option>'; }).join('') +
        '</select></label>' +
        '<label class="field"><span>Nilai aturan (poin / batas nilai)</span><input type="number" class="input" id="setting-minimum-value" min="0" step="0.01" value="' + (draft.minimumValue == null ? '' : esc(draft.minimumValue)) + '" placeholder="Isi setelah memilih aturan"' +
          (['POTONG_TETAP', 'BATAS_NILAI'].indexOf(draft.minimumRule) === -1 ? ' disabled' : '') + '></label>' +
      '</div>' + timePreviewMarkup(draft) + '</section>';
  }

  function budgetState(draft) {
    const itemTotals = Object.create(null);
    draft.aspects.forEach(function (aspect) { itemTotals[aspect.code] = 0; });
    draft.rubric.forEach(function (item) {
      if (Object.prototype.hasOwnProperty.call(itemTotals, item.aspectCode)) {
        itemTotals[item.aspectCode] += numeric(item.maxScore, 0);
      }
    });
    const championships = ['PERINGKAT', 'UMUM'].map(function (name) {
      const used = draft.aspects.reduce(function (sum, aspect) {
        return aspect.championships.indexOf(name) !== -1
          ? sum + (numeric(aspect.budgetPerJury, 0) * numeric(aspect.juryCount, 0))
          : sum;
      }, 0);
      const target = numeric(draft.awardBudgets[name], 0);
      return { name: name, target: target, used: used, difference: target - used };
    });
    return { itemTotals: itemTotals, championships: championships };
  }

  function differenceBadge(value) {
    return Number(value) === 0 ? 'badge-emerald' : 'badge-coral';
  }

  function renderBudgetSummary(draft) {
    const state = budgetState(draft);
    const aspectRows = draft.aspects.map(function (aspect) {
      const used = Number(state.itemTotals[aspect.code] || 0);
      const difference = Number((numeric(aspect.budgetPerJury, 0) - used).toFixed(2));
      return '<tr data-budget-aspect="' + esc(aspect.code) + '"><th>' + esc(aspect.name || aspect.code) +
        ' (' + esc(aspect.code) + ')</th><td data-budget-target>' + esc(aspect.budgetPerJury) +
        '</td><td data-budget-used>' + esc(used) + '</td>' +
        '<td><span class="badge ' + differenceBadge(difference) + '" data-budget-difference>' +
          esc(difference) + '</span></td></tr>';
    }).join('');
    const championshipRows = state.championships.map(function (item) {
      return '<tr data-budget-championship="' + item.name + '"><th>' + item.name + '</th>' +
        '<td><input class="input setting-award-budget" data-award-budget="' + item.name +
          '" type="number" min="0" step="0.01" value="' + esc(item.target) + '" aria-label="Target pagu ' + item.name + '"></td>' +
        '<td data-budget-used>' + esc(item.used) + '</td><td><span class="badge ' + differenceBadge(item.difference) +
          '" data-budget-difference>' +
          esc(item.difference) + '</span></td></tr>';
    }).join('');
    return '<div class="setting-budget-tables"><div><h4>Pagu per Aspek</h4>' +
        '<div class="table-wrap"><table class="tbl"><thead><tr><th>Aspek</th><th>Target Pagu/Juri</th><th>Total Butir</th><th>SELISIH</th></tr></thead>' +
          '<tbody>' + (aspectRows || '<tr><td colspan="4" class="setting-empty">Belum ada aspek.</td></tr>') + '</tbody></table></div></div>' +
      '<div><h4>Total per Kejuaraan</h4><div class="table-wrap"><table class="tbl"><thead>' +
        '<tr><th>Kejuaraan</th><th>Target Pagu</th><th>Total Terpakai</th><th>SELISIH</th></tr></thead>' +
        '<tbody>' + championshipRows + '</tbody></table></div></div></div>';
  }

  function eventOptions(ctx) {
    const isSuperAdmin = ctx.peran === 'SUPERADMIN';
    let events = isSuperAdmin && ctx.state && Array.isArray(ctx.state.events) ? ctx.state.events.slice() : [];
    if (!events.some(function (event) { return event.kodeEvent === ctx.kodeEvent; })) {
      events.unshift({ kodeEvent: ctx.kodeEvent, namaEvent: (ctx.state.overview || {}).Nama_Event || ctx.kodeEvent });
    }
    return events.filter(function (event, index, list) {
      return event.kodeEvent && list.findIndex(function (item) { return item.kodeEvent === event.kodeEvent; }) === index;
    }).map(function (event) {
      return '<option value="' + esc(event.kodeEvent) + '">' +
        esc(event.kodeEvent + ' — ' + (event.namaEvent || event.kodeEvent)) + '</option>';
    }).join('');
  }

  function renderFormContent(panel, ctx) {
    const jenjangList = Array.isArray(ctx.activeJenjangList) ? ctx.activeJenjangList : [];
    const jenjang = jenjangList.indexOf(ctx.jenjang) !== -1 ? ctx.jenjang : (jenjangList[0] || '');
    if (!ctx.kodeEvent || !jenjang) {
      panel.innerHTML = '<div class="card"><h2>Form Nilai Lomba</h2>' +
        '<p class="hint">Pilih event dan jenjang aktif untuk menyusun form penilaian.</p></div>';
      return;
    }
    const draft = readDraft(ctx, jenjang);
    panel.innerHTML = '<div class="setting-root">' +
      '<section class="card setting-heading">' +
        '<div><span class="badge badge-steel">Sub-Tab 3A</span><h2>Form Nilai Lomba — ' + esc(jenjang) + '</h2>' +
          '<p class="hint">Atur pagu per aspek, jumlah Juri, kejuaraan, pilihan nilai, dan grup warna.</p></div>' +
        '<div class="setting-print-controls"><label class="field"><span>Ukuran kertas</span><select class="input" id="setting-paper"><option value="F4">F4 (215 × 330 mm)</option><option value="A4">A4 (210 × 297 mm)</option></select></label>' +
          '<button type="button" class="btn btn-outline" id="setting-print">Cetak Ringkasan Form</button>' +
          '<button type="button" class="btn btn-navy" id="setting-print-omr">Cetak Lembar Penilaian Juri OMR</button></div>' +
      '</section>' +
      '<section class="card setting-copy">' +
        '<div><h3>Salin Template Tersimpan</h3><p class="hint">Menyalin aspek, rubrik, penalti, batas waktu, dan jumlah juri dari event/jenjang ini. Perubahan draf harus disimpan terlebih dahulu.</p></div>' +
        '<label class="field"><span>Event tujuan</span><select class="input" id="setting-copy-event">' + eventOptions(ctx) + '</select></label>' +
        '<label class="field"><span>Jenjang tujuan</span><select class="input" id="setting-copy-grade">' +
          JENJANG.map(function (grade) { return '<option value="' + esc(grade) + '">' + esc(grade) + '</option>'; }).join('') +
        '</select></label>' +
        '<button type="button" class="btn btn-outline" id="setting-copy">Salin Template</button>' +
      '</section>' +
      '<section class="setting-budget-bar" aria-live="polite">' +
        '<div class="setting-budget-heading"><b>Target Pagu / Total Terpakai / SELISIH</b>' +
          '<span>Selisih nol berwarna Emerald; selain nol Coral Red.</span></div>' +
        '<div id="setting-budget-summary">' + renderBudgetSummary(draft) + '</div>' +
      '</section>' +
      '<section class="card">' +
        '<div class="card-title"><h3>Aspek Penilaian</h3><button type="button" class="btn btn-sm btn-outline" id="setting-add-aspect">Tambah Aspek</button></div>' +
        '<div id="setting-aspect-list">' + (draft.aspects.length
          ? draft.aspects.map(function (aspect, index) { return renderAspectCard(aspect, index, draft.aspects.length); }).join('')
          : '<p class="setting-empty" id="setting-no-aspects">Belum ada aspek. Tambahkan aspek untuk mulai menyusun form.</p>') + '</div>' +
      '</section>' +
      '<section class="card">' +
        '<div class="card-title"><h3>Butir Aba-Aba</h3><div class="flex-gap">' +
            '<button type="button" class="btn btn-sm btn-navy" id="setting-import-preset">Impor Preset (JSON)</button>' +
          '<label class="btn btn-outline btn-sm setting-import-label">Impor Excel/CSV' +
            '<input type="file" id="setting-import" accept=".xlsx,.xls,.csv" hidden></label>' +
            '<label class="btn btn-outline btn-sm setting-import-label">Pilih JSON' +
              '<input type="file" id="setting-import-json" accept=".json,application/json" hidden></label>' +
          '<button type="button" class="btn btn-sm btn-outline" id="setting-add-rubric">Tambah Butir</button>' +
        '</div></div>' +
        '<p class="hint">Setiap butir memiliki pilihan angka dan grup warna tersendiri. Opsi 0 selalu tersedia untuk Juri. Impor form Excel mengenali kolom SB sebagai nilai maksimum.</p>' +
        '<div class="table-wrap setting-rubric-wrap"><table class="tbl setting-rubric-table">' +
            '<thead><tr><th>No.</th><th>Kategori</th><th>Nama Aba-Aba</th><th>Aspek</th><th>Nilai Maks.</th><th>Keterangan</th><th>Pilihan Nilai / Grup</th><th>Urutan/Aksi</th></tr></thead>' +
          '<tbody id="setting-rubric-body">' + renderRubricRows(draft.rubric, draft.aspects) + '</tbody>' +
        '</table></div>' +
      '</section>' +
      '<section class="card"><div class="card-title"><h3>Jumlah Juri</h3></div>' +
        '<label class="field setting-jury-count-field"><span>Jumlah Juri pada Jenjang Ini</span><input type="number" class="input" id="setting-jury-count" min="1" max="99" step="1" value="' + esc(draft.juryCount) + '" required></label>' +
      '</section>' + renderTimeSettings(draft) +
      '<section class="card">' +
        '<div class="card-title"><h3>Penalti Peringkat</h3><button type="button" class="btn btn-sm btn-outline" data-penalty-add="PERINGKAT">Tambah Penalti Peringkat</button></div>' +
        '<p class="hint">Isi jumlah kejadian/orang/menit/detik saat mencatat pelanggaran di Tab 4. Penalti otomatis dari stopwatch tidak dihitung dua kali.</p>' +
        '<div class="table-wrap"><table class="tbl"><thead><tr><th>Kode</th><th>Nama</th><th>Poin per Satuan</th><th>Satuan</th><th>Diskualifikasi</th><th>Keterangan</th><th>Aksi</th></tr></thead><tbody id="setting-penalty-rank">' + renderPenaltyRows(draft.penalties, 'PERINGKAT') + '</tbody></table></div>' +
      '</section>' +
      '<section class="card">' +
        '<div class="card-title"><h3>Penalti Umum</h3><button type="button" class="btn btn-sm btn-outline" data-penalty-add="UMUM">Tambah Penalti Umum</button></div>' +
        '<div class="table-wrap"><table class="tbl"><thead><tr><th>Kode</th><th>Nama</th><th>Poin per Satuan</th><th>Satuan</th><th>Diskualifikasi</th><th>Keterangan</th><th>Aksi</th></tr></thead><tbody id="setting-penalty-general">' + renderPenaltyRows(draft.penalties, 'UMUM') + '</tbody></table></div>' +
      '</section>' +
      '<div class="card-actions setting-save-actions">' +
        '<span class="hint setting-draft-state" id="setting-draft-state">' + (draft.dirty ? 'Ada perubahan yang belum disimpan.' : 'Perubahan tersimpan.') + '</span>' +
        '<button type="button" class="btn btn-navy" id="setting-save">Simpan Form Nilai</button>' +
      '</div>' +
    '</div>';
  }

  function availableScoreSources(ctx, jenjang) {
    const aspects = rowsOf(ctx, 'Aspek_Penilaian').filter(function (row) {
    return String(row[3] || '').trim() === jenjang && String(row[0] || '').trim();
    }).sort(function (a, b) { return numeric(a[4], 0) - numeric(b[4], 0); });
    const rubric = rowsOf(ctx, 'Rubrik_Aba_Aba').filter(function (row) {
    return String(row[3] || '').trim() === jenjang && String(row[0] || '').trim();
    }).sort(function (a, b) { return numeric(a[6], 0) - numeric(b[6], 0); });
    return { aspects: aspects, rubric: rubric };
  }

  function sourceLabel(ctx, jenjang, selector) {
    const sources = availableScoreSources(ctx, jenjang);
    if (selector.type === 'RUMUS' && selector.code === 'TOTAL_PERINGKAT') {
      return 'Total Peringkat';
    }
    if (selector.type === 'ASPEK') {
    const aspect = sources.aspects.find(function (row) { return String(row[0]) === selector.code; });
    return aspect ? 'Aspek: ' + String(aspect[1] || aspect[0]) : 'Aspek: ' + selector.code;
    }
    const item = sources.rubric.find(function (row) { return String(row[0]) === selector.code; });
    return item ? 'Sub-materi: ' + String(item[1] || item[0]) : 'Sub-materi: ' + selector.code;
  }

  function renderAwardTieBreakers(ctx, jenjang, award, tieOptions) {
    const ties = Array.isArray(award.tieBreakers) ? award.tieBreakers : [];
    return '<fieldset class="championship-tie-settings"><legend>Rantai Tie-Breaker</legend>' +
      '<p class="hint">Nilai utama gelar (hasil pemetaan atau angka manual) selalu diperiksa pertama. Urutkan kriteria berikutnya; nilainya hanya dipakai internal.</p>' +
      '<ol class="championship-tie-list">' + ties.map(function (item, index) {
        return '<li data-award-tie-index="' + index + '" data-tie-key="' +
          esc(item.type + '|' + item.code) + '"><span>' + (index + 1) + '. ' +
          esc(sourceLabel(ctx, jenjang, item)) + '</span><div class="setting-order-controls">' +
          '<button type="button" class="btn btn-sm btn-outline" data-tie-move="-1" aria-label="Naikkan prioritas"' +
          (index === 0 ? ' disabled' : '') + '>Naik</button>' +
          '<button type="button" class="btn btn-sm btn-outline" data-tie-move="1" aria-label="Turunkan prioritas"' +
          (index === ties.length - 1 ? ' disabled' : '') + '>Turun</button>' +
          '<button type="button" class="btn btn-sm btn-outline" data-tie-delete>Hapus</button></div></li>';
      }).join('') + (ties.length ? '' :
        '<li class="setting-empty">Belum ada prioritas khusus; aturan seri akhir event digunakan.</li>') +
      '</ol><div class="championship-tie-add"><label class="field"><span>Tambah kriteria</span>' +
      '<select class="input championship-tie-option">' + tieOptions + '</select></label>' +
      '<button type="button" class="btn btn-outline" data-tie-add' + (tieOptions ? '' : ' disabled') +
      '>Tambah Tie-Breaker</button></div></fieldset>';
  }

  function renderManualScores(ctx, jenjang, award) {
    if (!award.manualInput) return '';
    const participants = rowsOf(ctx, 'Peserta').filter(function (row) {
      return String(row[0] || '').trim() && String(row[1] || '').trim() === jenjang;
    });
    const participantTab = ctx.state && ctx.state.tabs ? ctx.state.tabs.Peserta : null;
    const headers = participantTab && Array.isArray(participantTab.headers)
      ? participantTab.headers.map(function (header) { return String(header || '').toLowerCase(); }) : [];
    const schoolIndex = headers.indexOf('asal_sekolah');
    const teamIndex = headers.indexOf('nama_tim');
    const scores = award.manualScores || {};
    return '<fieldset class="championship-favorite-scores"><legend>Nilai Favorit Manual</legend>' +
      '<p class="hint">Masukkan angka vote/like untuk setiap peserta. Peserta tanpa nilai belum masuk peringkat Favorit.</p>' +
      '<div class="table-wrap"><table class="tbl"><thead><tr><th>No. Tampil</th><th>Nama Peserta</th>' +
      '<th>Nilai Favorit</th></tr></thead><tbody>' +
      (participants.map(function (row) {
        const no = String(row[0]).trim();
        return '<tr><td>' + esc(no) + '</td><td>' + esc(row[teamIndex >= 0 ? teamIndex : 2] ||
          row[schoolIndex >= 0 ? schoolIndex : 3] || no) + '</td><td><input class="input" type="number" min="0" ' +
          'step="0.01" data-manual-score="' + esc(no) + '" aria-label="Nilai Favorit ' + esc(no) + '" value="' +
          (scores[no] == null ? '' : esc(scores[no])) + '"></td></tr>';
      }).join('') || '<tr><td colspan="3">Belum ada peserta pada jenjang ini.</td></tr>') +
      '</tbody></table></div></fieldset>';
  }

  function renderAwardMappings(ctx, jenjang, award) {
    const sources = availableScoreSources(ctx, jenjang);
    const selected = Object.create(null);
    award.mappings.forEach(function (item) { selected[item.type + ':' + item.code] = true; });
    if (!sources.aspects.length) return '<p class="setting-empty">Simpan aspek dan butir pada Sub-Tab 3A sebelum memilih sumber nilai.</p>';
    return sources.aspects.map(function (aspect) {
    const aspectCode = String(aspect[0]);
    const aspectItems = sources.rubric.filter(function (item) { return String(item[4]) === aspectCode; });
    return '<div class="championship-map-group">' +
      '<label class="championship-map-option"><input type="checkbox" class="championship-map" data-source-type="ASPEK" data-aspect-code="' +
        esc(aspectCode) + '" value="ASPEK|' + esc(aspectCode) + '"' +
        (selected['ASPEK:' + aspectCode] ? ' checked' : '') + '> Seluruh aspek: <b>' +
        esc(aspect[1] || aspectCode) + '</b></label>' +
      aspectItems.map(function (item) {
        const itemCode = String(item[0]);
        return '<label class="championship-map-option championship-map-child"><input type="checkbox" class="championship-map" data-source-type="BUTIR" data-aspect-code="' +
          esc(aspectCode) + '" value="BUTIR|' + esc(itemCode) + '"' +
          (selected['BUTIR:' + itemCode] ? ' checked' : '') + '> Sub-materi: ' +
          esc(item[1] || itemCode) + '</label>';
      }).join('') +
    '</div>';
    }).join('');
  }

  function renderChampionship(panel, ctx, jenjang) {
    if (!ctx.kodeEvent || !jenjang) {
    panel.innerHTML = '<div class="card"><h2>Pengaturan Kejuaraan</h2>' +
      '<p class="hint">Pilih event dan jenjang aktif untuk menyusun gelar kejuaraan.</p></div>';
    return;
    }
    const draft = readChampionshipDraft(ctx, jenjang);
    const sources = availableScoreSources(ctx, jenjang);
    const tieOptions = sources.aspects.map(function (aspect) {
    return '<option value="ASPEK|' + esc(aspect[0]) + '">Aspek: ' + esc(aspect[1] || aspect[0]) + '</option>';
    }).concat(sources.rubric.map(function (item) {
    return '<option value="BUTIR|' + esc(item[0]) + '">Sub-materi: ' + esc(item[1] || item[0]) + '</option>';
    }), ['<option value="RUMUS|TOTAL_PERINGKAT">Total Peringkat</option>']).join('');
    if (draft.loadError) {
    panel.innerHTML = '<section class="card"><h2>Pengaturan Kejuaraan</h2>' +
      '<p class="banner warning">' + esc(draft.loadError) + '</p>' +
      '<p class="hint">Periksa data pada tab Kejuaraan sebelum menyimpan konfigurasi baru.</p></section>';
    return;
    }
    panel.innerHTML = '<div class="championship-root">' +
    '<section class="card setting-heading">' +
      '<div><span class="badge badge-steel">Sub-Tab 3B</span><h2>Pengaturan Kejuaraan — ' + esc(jenjang) + '</h2>' +
        '<p class="hint">Atur gelar, sumber nilai, potongan penalti, Tie-Breaker, dan urutan pembacaan MC.</p></div>' +
    '</section>' +
    '<section class="card championship-policy"><b>Aturan mesin hitung:</b> skor antarjuri dijumlahkan. DQ tidak mendapat peringkat dan tetap ditandai DQ. Total Umum mengurangi penalti Peringkat dan Umum.</section>' +
    '<section class="card">' +
      '<div class="card-title"><h3>Gelar dan Dynamic Award Mapping</h3>' +
        '<button type="button" class="btn btn-sm btn-outline" data-award-add>Tambah Gelar</button></div>' +
      '<p class="hint">Pilih seluruh aspek atau sub-materi tertentu. Keduanya tidak dapat dipilih bersamaan dalam aspek yang sama.</p>' +
      '<div class="championship-award-list">' + draft.awards.map(function (award, index) {
        return '<article class="championship-award" data-award-index="' + index + '" data-award-code="' + esc(award.code) + '">' +
          '<div class="championship-award-heading"><h4>' + esc(award.name || 'Gelar ' + (index + 1)) + '</h4>' +
            '<span class="badge badge-steel">Urutan MC ' + (index + 1) + '</span><div class="setting-order-controls">' +
              '<button type="button" class="btn btn-sm btn-outline" data-award-move="-1" aria-label="Pindah gelar ke atas"' + (index === 0 ? ' disabled' : '') + '>Naik</button>' +
              '<button type="button" class="btn btn-sm btn-outline" data-award-move="1" aria-label="Pindah gelar ke bawah"' + (index === draft.awards.length - 1 ? ' disabled' : '') + '>Turun</button>' +
              '<button type="button" class="btn btn-sm btn-outline" data-award-delete>Hapus</button>' +
            '</div></div>' +
          '<div class="championship-award-fields">' +
            '<label class="field"><span>Nama Gelar</span><input class="input championship-award-name" value="' + esc(award.name) + '" required></label>' +
            '<label class="field"><span>Jumlah Pemenang</span><input class="input championship-award-winners" type="number" min="1" max="99" step="1" value="' + esc(award.winners) + '" required></label>' +
            '<label class="field"><span>Potongan Penalti</span><select class="input championship-award-penalty">' +
              '<option value="TANPA_POTONGAN"' + (award.penalty === 'TANPA_POTONGAN' ? ' selected' : '') + '>Tanpa potongan</option>' +
              '<option value="PERINGKAT"' + (award.penalty === 'PERINGKAT' ? ' selected' : '') + '>Penalti Peringkat</option>' +
              '<option value="UMUM"' + (award.penalty === 'UMUM' ? ' selected' : '') + '>Penalti Peringkat + Umum</option>' +
            '</select></label>' +
          '</div>' +
          '<fieldset class="championship-mappings"><legend>Sumber nilai gelar</legend>' +
            renderAwardMappings(ctx, jenjang, award) +
          '</fieldset>' +
          renderAwardTieBreakers(ctx, jenjang, award, tieOptions) +
          renderManualScores(ctx, jenjang, award) +
        '</article>';
      }).join('') + '</div>' +
    '</section>' +
    '<section class="card">' +
      '<div class="card-title"><h3>Aturan Seri Akhir Event</h3></div>' +
      '<label class="field"><span>Jika skor dan seluruh Tie-Breaker sama</span><select class="input" id="championship-final-tie">' +
      '<option value="NO_TAMPIL_TERKECIL"' + (draft.finalTieBreakRule === 'NO_TAMPIL_TERKECIL' ? ' selected' : '') +
      '>Nomor tampil lebih kecil menang</option><option value="TETAP_SERI"' +
      (draft.finalTieBreakRule === 'TETAP_SERI' ? ' selected' : '') + '>Tetap seri</option></select></label>' +
      '<p class="hint">Angka bantu Tie-Breaker hanya dipakai mesin hitung dan tidak ditampilkan pada tabel, cetakan, atau Live Score.</p>' +
    '</section>' +
    '<div class="card-actions setting-save-actions"><span class="hint" id="championship-draft-state">' +
      (draft.dirty ? 'Ada perubahan yang belum disimpan.' : 'Perubahan tersimpan.') + '</span>' +
      '<button type="button" class="btn btn-navy" id="setting-save-awards">Simpan Pengaturan Kejuaraan</button></div>' +
    '</div>';
  }

  function render(panel, ctx) {
    const jenjangList = Array.isArray(ctx.activeJenjangList) ? ctx.activeJenjangList : [];
    const jenjang = jenjangList.indexOf(ctx.jenjang) !== -1 ? ctx.jenjang : (jenjangList[0] || '');
    const key = eventKey(ctx, jenjang);
    const active = activeSubTabs[key] || 'form';
    panel.innerHTML = '<div class="section-head dashboard-section-head"><div class="section-head-copy">' +
    '<span class="eyebrow">PENGATURAN NILAI &amp; KEJUARAAN</span><h2 class="display">SETTING NILAI DAN JUARA</h2></div></div>' +
    '<nav class="setting-subtabs" aria-label="Sub-tab pengaturan">' +
    '<button type="button" class="btn btn-sm ' + (active === 'form' ? 'btn-navy' : 'btn-outline') + '" data-setting-subtab="form">3A Form Nilai Lomba</button>' +
    '<button type="button" class="btn btn-sm ' + (active === 'championship' ? 'btn-navy' : 'btn-outline') + '" data-setting-subtab="championship">3B Pengaturan Kejuaraan</button>' +
    '</nav><div class="setting-subtab-content"></div>';
    const content = panel.querySelector('.setting-subtab-content');
    if (active === 'championship') renderChampionship(content, ctx, jenjang);
    else renderFormContent(content, ctx);
  }

  function updateBudget(panel, draft) {
    const state = budgetState(draft);
    draft.aspects.forEach(function (aspect) {
      const row = Array.from(panel.querySelectorAll('[data-budget-aspect]')).find(function (node) {
        return node.getAttribute('data-budget-aspect') === aspect.code;
      });
      if (!row) return;
      row.querySelector('[data-budget-target]').textContent = String(aspect.budgetPerJury);
      row.querySelector('[data-budget-used]').textContent = String(state.itemTotals[aspect.code] || 0);
      const difference = Number((numeric(aspect.budgetPerJury, 0) -
        numeric(state.itemTotals[aspect.code], 0)).toFixed(2));
      const badge = row.querySelector('[data-budget-difference]');
      badge.textContent = String(difference);
      badge.classList.toggle('badge-emerald', difference === 0);
      badge.classList.toggle('badge-coral', difference !== 0);
    });
    state.championships.forEach(function (item) {
      const row = panel.querySelector('[data-budget-championship="' + item.name + '"]');
      if (!row) return;
      row.querySelector('[data-budget-used]').textContent = String(item.used);
      const badge = row.querySelector('[data-budget-difference]');
      badge.textContent = String(Number(item.difference.toFixed(2)));
      badge.classList.toggle('badge-emerald', item.difference === 0);
      badge.classList.toggle('badge-coral', item.difference !== 0);
    });
  }

  function collectDraft(panel, draft) {
    draft.aspects = Array.from(panel.querySelectorAll('.setting-aspect')).map(function (node, index) {
      const previous = draft.aspects[Number(node.getAttribute('data-aspect-index'))] || {};
      const type = node.querySelector('.setting-aspect-type').value;
      const groups = Array.from(node.querySelectorAll('[data-group-index]')).map(function (groupNode) {
        return {
          label: groupNode.querySelector('.setting-group-label').value.trim(),
          columns: Number(groupNode.querySelector('.setting-group-columns').value),
          color: groupNode.querySelector('.setting-group-color').value
        };
      });
      return {
        code: node.querySelector('.setting-aspect-code').value.trim(),
        name: node.querySelector('.setting-aspect-name').value.trim(),
        weight: numeric(node.querySelector('.setting-aspect-weight').value, NaN),
        order: index + 1,
        type: type,
        columns: type === 'TOMBOL' ? Number(node.querySelector('.setting-aspect-columns').value) : 5,
        autoStep: type === 'TOMBOL' && node.querySelector('.setting-aspect-autostep').checked,
        juryCount: Number(node.querySelector('.setting-aspect-jury-count').value),
        budgetPerJury: numeric(node.querySelector('.setting-aspect-budget').value, NaN),
        championships: Array.from(node.querySelectorAll('.setting-aspect-championship:checked')).map(function (input) {
          return input.value;
        }),
        groups: groups.length ? groups : previous.groups || []
      };
    });
    draft.rubric = Array.from(panel.querySelectorAll('[data-rubric-index]')).map(function (node, index) {
      const previous = draft.rubric[Number(node.getAttribute('data-rubric-index'))] || {};
      const choices = Array.from(node.querySelectorAll('[data-choice-index]')).map(function (choiceNode) {
        return {
          value: numeric(choiceNode.querySelector('.setting-choice-value').value, NaN),
          group: choiceNode.querySelector('.setting-choice-group').value
        };
      });
      return {
        code: previous.code || '',
        name: node.querySelector('.setting-rubric-name').value.trim(),
        category: node.querySelector('.setting-rubric-category').value.trim() || 'Utama',
        aspectCode: node.querySelector('.setting-rubric-aspect').value,
        maxScore: numeric(node.querySelector('.setting-rubric-max').value, NaN),
        order: index + 1,
        note: node.querySelector('.setting-rubric-note').value.trim(),
        choices: choices.map(function (choice) { return choice.value; }),
        choiceGroups: choices.map(function (choice) { return choice.group; })
      };
    });
    const collectedPenalties = draft.penalties.slice();
    panel.querySelectorAll('[data-penalty-index]').forEach(function (node) {
      const index = Number(node.getAttribute('data-penalty-index'));
      const previous = draft.penalties[index] || {};
      collectedPenalties[index] = {
        code: node.querySelector('.setting-penalty-code').value.trim(),
        name: node.querySelector('.setting-penalty-name').value.trim(),
        type: previous.type,
        points: numeric(node.querySelector('.setting-penalty-points').value, NaN),
        unit: node.querySelector('.setting-penalty-unit').value,
        disqualification: node.querySelector('.setting-penalty-disqualification').checked,
        automaticFrom: previous.automaticFrom || '',
        note: node.querySelector('.setting-penalty-note').value.trim()
      };
    });
    draft.penalties = collectedPenalties.filter(Boolean);
    draft.juryCount = Number(panel.querySelector('#setting-jury-count').value);
    draft.maxSeconds = parseDuration(panel.querySelector('#setting-max-duration').value);
    draft.overtimeRate = numeric(panel.querySelector('#setting-overtime-rate').value, NaN);
    draft.overtimeUnit = panel.querySelector('#setting-overtime-unit').value;
    draft.rounding = panel.querySelector('#setting-time-rounding').value;
    draft.timePenaltyRealm = panel.querySelector('#setting-time-realm').value;
    const minDurationText = panel.querySelector('#setting-min-duration').value.trim();
    draft.minSeconds = minDurationText ? parseDuration(minDurationText) : null;
    draft.minimumRule = panel.querySelector('#setting-minimum-rule').value;
    const minimumValueText = panel.querySelector('#setting-minimum-value').value.trim();
    draft.minimumValue = minimumValueText ? numeric(minimumValueText, NaN) : null;
    draft.testDurationSeconds = parseDuration(panel.querySelector('#setting-test-duration').value);
    draft.penalties.forEach(function (penalty) {
      if (penalty.automaticFrom === 'stopwatch') {
        penalty.points = draft.overtimeRate;
        penalty.unit = draft.overtimeUnit;
        penalty.type = draft.timePenaltyRealm;
        penalty.disqualification = false;
      }
    });
    draft.awardBudgets = {
      PERINGKAT: numeric(panel.querySelector('[data-award-budget="PERINGKAT"]').value, NaN),
      UMUM: numeric(panel.querySelector('[data-award-budget="UMUM"]').value, NaN)
    };
    draft.dirty = true;
    const state = panel.querySelector('#setting-draft-state');
    if (state) state.textContent = 'Ada perubahan yang belum disimpan.';
    updateBudget(panel, draft);
  }

  function collectForCopy(panel, draft) {
    const dirty = draft.dirty;
    collectDraft(panel, draft);
    draft.dirty = dirty;
    const state = panel.querySelector('#setting-draft-state');
    if (state) state.textContent = dirty ? 'Ada perubahan yang belum disimpan.' : 'Perubahan tersimpan.';
  }

  function renderAfterDraftMutation(panel, ctx, jenjang, draft) {
    drafts[eventKey(ctx, jenjang)] = draft;
    render(panel, ctx);
    bind(panel, ctx, jenjang);
  }

  function normalizeImportedNumber(value) {
    if (typeof value === 'number') return value;
    return numeric(value, NaN);
  }

  function groupFromHeader(value, groups) {
    const header = String(value == null ? '' : value).trim().toUpperCase();
    const match = groups.find(function (group) {
      const label = String(group.label || '').trim().toUpperCase();
      return header === label || (label.length <= 3 && header.indexOf(label) === 0);
    });
    return match ? match.label : '';
  }

  function parseImportedRubric(workbook, aspects, startingOrder) {
    const errors = [];
    const imported = [];
    let currentCategory = 'Utama';
    const aspectCodes = aspects.map(function (aspect) { return aspect.code; });
    const defaultAspect = aspectCodes[0] || '';
    const sheetNames = workbook.SheetNames || [];

    sheetNames.forEach(function (sheetName) {
      const sheet = workbook.Sheets[sheetName];
      (sheet && sheet['!merges'] || []).forEach(function (merge) {
        const from = global.XLSX.utils.encode_cell(merge.s);
        const to = global.XLSX.utils.encode_cell(merge.e);
        errors.push(sheetName + ': sel tergabung ' + from + ':' + to +
          ' (baris ' + (merge.s.r + 1) + '–' + (merge.e.r + 1) + ') tidak diizinkan.');
      });
    });
    if (errors.length) return { imported: [], errors: errors };

    const firstSheetName = sheetNames[0];
    if (!firstSheetName) return { imported: [], errors: ['Berkas tidak memiliki lembar kerja.'] };
    const matrix = global.XLSX.utils.sheet_to_json(workbook.Sheets[firstSheetName], {
      header: 1,
      defval: '',
      raw: true
    });
    let headerRowIndex = -1;
    let maximumColumn = -1;
    matrix.some(function (row, index) {
      const found = row.reduce(function (selected, cell, cellIndex) {
        return /^SB(?:\s*(?:=|:|\()\s*(?:MAX|MAKS)?\)?)?$/i.test(String(cell || '').trim())
          ? cellIndex
          : selected;
      }, -1);
      if (found >= 0) {
        headerRowIndex = index;
        maximumColumn = found;
        return true;
      }
      return false;
    });
    const groupHeaderRow = headerRowIndex >= 0 ? matrix[headerRowIndex] : [];
    matrix.forEach(function (row, index) {
      const line = index + 1;
      if (index === headerRowIndex || index < headerRowIndex) return;
      if (!row.some(function (cell) { return String(cell == null ? '' : cell).trim() !== ''; })) return;
      const marker = String(row[0] == null ? '' : row[0]).trim();
      const normalizedMarker = marker.toUpperCase();
      if (normalizedMarker === 'SUB') {
        const label = String(row[1] == null ? '' : row[1]).trim();
        if (!label) errors.push('Baris ' + line + ': penanda SUB wajib memiliki nama kategori di kolom B.');
        else currentCategory = label;
        return;
      }
      if (normalizedMarker === 'END' || normalizedMarker === 'TOTAL' || normalizedMarker === 'END/TOTAL') {
        currentCategory = 'Utama';
        return;
      }
      const isItem = normalizedMarker === 'ANGKA' || /^\d+(?:[.,]\d+)?$/.test(marker);
      if (!isItem) {
        errors.push('Baris ' + line + ': kolom A harus berisi nomor butir, ANGKA, SUB, END, atau TOTAL.');
        return;
      }
      const name = String(row[1] == null ? '' : row[1]).trim();
      const aspectFromCell = String(row[2] == null ? '' : row[2]).trim();
      const aspectCode = aspectCodes.indexOf(aspectFromCell) !== -1 ? aspectFromCell : defaultAspect;
      const selectedAspect = aspects.find(function (aspect) { return aspect.code === aspectCode; });
      const maxScore = maximumColumn >= 0
        ? normalizeImportedNumber(row[maximumColumn])
        : normalizeImportedNumber(row[3]);
      const choices = [];
      const choiceGroups = [];
      if (maximumColumn >= 0) {
        for (let column = 2; column <= maximumColumn; column++) {
          if (column === 2 && aspectCodes.indexOf(String(row[column] || '').trim()) !== -1) continue;
          const value = normalizeImportedNumber(row[column]);
          if (!Number.isFinite(value)) continue;
          const group = groupFromHeader(groupHeaderRow[column], selectedAspect ? selectedAspect.groups : []);
          if (!group) {
            errors.push('Baris ' + line + ', kolom ' + (column + 1) +
              ': pilihan nilai tidak memiliki grup pada header Excel.');
            continue;
          }
          choices.push(value);
          choiceGroups.push(group);
        }
      } else {
        for (let column = 5; column < row.length; column++) {
          const value = normalizeImportedNumber(row[column]);
          if (!Number.isFinite(value)) continue;
          const group = groupFromHeader(groupHeaderRow[column], selectedAspect ? selectedAspect.groups : []);
          if (!group) {
            errors.push('Baris ' + line + ', kolom ' + (column + 1) +
              ': pilihan nilai perlu header grup yang cocok dengan grup aspek.');
            continue;
          }
          choices.push(value);
          choiceGroups.push(group);
        }
      }
      if (!name) errors.push('Baris ' + line + ': nama aba-aba wajib diisi di kolom B.');
      if (!aspectCode || aspectCodes.indexOf(aspectCode) === -1) {
        errors.push('Baris ' + line + ': kode aspek "' + (aspectCode || '-') + '" tidak ada pada jenjang ini.');
      }
      if (!Number.isFinite(maxScore) || maxScore <= 0) {
        errors.push('Baris ' + line + ': nilai maksimal pada kolom SB harus lebih besar dari 0.');
      }
      if (!choices.length) errors.push('Baris ' + line + ': pilihan nilai tidak ditemukan.');
      if (Number.isFinite(maxScore) && choices.length && !choices.some(function (value) {
        return Number(value) === Number(maxScore);
      })) errors.push('Baris ' + line + ': kolom SB (maksimum) harus muncul di daftar pilihan nilai.');
      if (!name || !aspectCode || aspectCodes.indexOf(aspectCode) === -1 ||
          !Number.isFinite(maxScore) || maxScore <= 0 || !choices.length ||
          errors.some(function (error) { return error.indexOf('Baris ' + line + ',') === 0; })) return;
      imported.push({
        code: '',
        name: name,
        category: currentCategory,
        aspectCode: aspectCode,
        maxScore: maxScore,
        order: startingOrder + imported.length,
        note: '',
        choices: choices,
        choiceGroups: choiceGroups
      });
    });
    if (!imported.length && !errors.length) errors.push('Tidak ditemukan baris aba-aba yang dapat diimpor.');
    return { imported: imported, errors: errors };
  }

  async function importRubric(panel, ctx, jenjang, draft, input) {
    const file = input.files && input.files[0];
    if (!file) return;
    try {
      if (!global.XLSX || !global.XLSX.read || !global.XLSX.utils) {
        throw new Error('SheetJS tidak tersedia. Periksa CDN lalu coba lagi.');
      }
      const workbook = global.XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false });
      const result = parseImportedRubric(workbook, draft.aspects, draft.rubric.length + 1);
      if (result.errors.length) {
        const report = result.errors.slice(0, 20).join('\n') +
          (result.errors.length > 20 ? '\nDan ' + (result.errors.length - 20) + ' kesalahan lainnya.' : '');
        await alertBox(false, report);
        return;
      }
      const used = Object.create(null);
      draft.rubric.forEach(function (item) { used[item.code.toLowerCase()] = true; });
      result.imported.forEach(function (item) { item.code = createCode('ABA', used); });
      draft.rubric = draft.rubric.concat(result.imported);
      draft.dirty = true;
      renderAfterDraftMutation(panel, ctx, jenjang, draft);
      await alertBox(true, result.imported.length + ' butir aba-aba dimuat ke draf. Tekan Simpan Form Nilai untuk menyimpan.');
    } catch (error) {
      await alertBox(false, error.message || 'Berkas Excel/CSV tidak dapat dibaca.');
    } finally {
      input.value = '';
    }
  }

  function normalizePreset(preset, draft) {
    if (!preset || !Array.isArray(preset.aspek) || !preset.aspek.length) {
      throw new Error('Preset harus memiliki daftar aspek.');
    }
    const aspects = [];
    const rubric = [];
    const usedCodes = Object.create(null);
    let totalJuryCount = 1;
    preset.aspek.forEach(function (source, aspectIndex) {
      if (!source || !source.kode || !Array.isArray(source.butir)) {
        throw new Error('Data aspek preset ke-' + (aspectIndex + 1) + ' tidak lengkap.');
      }
      const groups = normalizeGroups(source.grup_pilihan);
      const aspect = {
        code: String(source.kode).trim(),
        name: String(source.nama || source.kode).trim(),
        weight: 0,
        order: aspectIndex + 1,
        type: 'TOMBOL',
        columns: Math.min(9, Math.max(5, groups.reduce(function (sum, group) {
          return sum + group.columns;
        }, 0))),
        autoStep: false,
        juryCount: Math.max(1, Math.round(Number(source.jumlah_juri) || 1)),
        budgetPerJury: Number(source.pagu_per_juri) || 0,
        championships: Array.isArray(source.kejuaraan) ? source.kejuaraan.slice() : [],
        groups: groups
      };
      totalJuryCount = Math.max(totalJuryCount, aspect.juryCount);
      aspects.push(aspect);
      source.butir.forEach(function (item, itemIndex) {
        if (!Array.isArray(item.pilihan) || !item.pilihan.length) {
          throw new Error('Daftar pilihan kosong pada ' + aspect.name + ', butir ' + (item.no || itemIndex + 1) + '.');
        }
        const code = String(source.kode).replace(/[^a-z0-9._-]/gi, '-') + '-' +
          String(item.no || itemIndex + 1).padStart(3, '0');
        if (usedCodes[code.toLowerCase()]) throw new Error('Kode butir preset duplikat: ' + code + '.');
        usedCodes[code.toLowerCase()] = true;
        let groupLabels = Array.isArray(item.grup_per_pilihan) ? item.grup_per_pilihan.slice() : [];
        if (groupLabels.length !== item.pilihan.length) {
          groupLabels = [];
          groups.forEach(function (group) {
            for (let index = 0; index < group.columns; index++) groupLabels.push(group.label);
          });
          groupLabels = item.pilihan.map(function (_, index) {
            return groupLabels[index] || groups[groups.length - 1].label;
          });
        }
        rubric.push({
          code: code,
          name: String(item.nama || '').trim(),
          category: String(source.nama || source.kode).trim(),
          aspectCode: aspect.code,
          maxScore: Number(item.max),
          order: rubric.length + 1,
          note: '',
          choices: item.pilihan.map(Number),
          choiceGroups: groupLabels
        });
      });
    });
    const targets = preset.pagu_total || {};
    const presetTime = preset.waktu || {};
    const overtime = presetTime.denda_lebih || {};
    const minimumRule = String(presetTime.aturan_kurang_dari_min ||
      presetTime.aturan_bawah_minimum || 'NONAKTIF').toUpperCase();
    const importedPenalties = Array.isArray(preset.penalti)
      ? preset.penalti.map(function (item, index) {
        const type = String(item.ranah || item.type || 'PERINGKAT').toUpperCase();
        return {
          code: createCode(type === 'UMUM' ? 'PU' : 'PR', Object.create(null)) + '-' + String(index + 1),
          name: String(item.nama || item.name || '').trim(),
          type: type,
          points: Number(item.poin == null ? item.points : item.poin) || 0,
          unit: String(item.per || item.unit || 'KEJADIAN').toUpperCase(),
          disqualification: item.diskualifikasi === true || item.disqualification === true,
          automaticFrom: String(item.otomatis_dari || item.automaticFrom || '').toLowerCase(),
          note: String(item.keterangan || item.note || '')
        };
      })
      : draft.penalties;
    const minSeconds = presetTime.min_detik == null ? null : Number(presetTime.min_detik);
    const minimumObject = presetTime.aturan_kurang_dari_min;
    const minimumValue = typeof minimumObject === 'object' && minimumObject
      ? Number(minimumObject.nilai == null ? minimumObject.poin : minimumObject.nilai)
      : (presetTime.nilai_bawah_minimum == null ? null : Number(presetTime.nilai_bawah_minimum));
    return {
      aspects: aspects,
      rubric: rubric,
      awardBudgets: {
        PERINGKAT: Number(targets.PERINGKAT) || 0,
        UMUM: Number(targets.UMUM) || 0
      },
      juryCount: totalJuryCount,
      maxSeconds: Number(presetTime.maks_detik) || draft.maxSeconds,
      overtimeRate: Number(overtime.poin) || 0,
      overtimeUnit: String(overtime.per || DEFAULT_TIME_CONFIG.overtimeUnit).toUpperCase(),
      rounding: String(overtime.pembulatan || presetTime.pembulatan || DEFAULT_TIME_CONFIG.rounding).toUpperCase(),
      timePenaltyRealm: String(overtime.ranah || DEFAULT_TIME_CONFIG.timePenaltyRealm).toUpperCase(),
      minSeconds: minSeconds,
      minimumRule: typeof minimumObject === 'object' && minimumObject
        ? String(minimumObject.jenis || minimumObject.aturan || 'NONAKTIF').toUpperCase()
        : minimumRule,
      minimumValue: Number.isFinite(minimumValue) ? minimumValue : null,
      testDurationSeconds: Number(presetTime.maks_detik) || draft.maxSeconds,
      penalties: importedPenalties
    };
  }

  async function applyPreset(panel, ctx, jenjang, draft, preset) {
    const normalized = normalizePreset(preset, draft);
    if (!await confirmAction('Preset "' + String(preset.nama_template || preset.nama || 'tanpa nama') +
        '" akan mengganti aspek dan butir pada draf jenjang ' + jenjang + '. Lanjutkan?')) return;
    draft.aspects = normalized.aspects;
    draft.rubric = normalized.rubric;
    draft.awardBudgets = normalized.awardBudgets;
    draft.juryCount = normalized.juryCount;
    draft.maxSeconds = normalized.maxSeconds;
    draft.overtimeRate = normalized.overtimeRate;
    draft.overtimeUnit = normalized.overtimeUnit;
    draft.rounding = normalized.rounding;
    draft.timePenaltyRealm = normalized.timePenaltyRealm;
    draft.minSeconds = normalized.minSeconds;
    draft.minimumRule = normalized.minimumRule;
    draft.minimumValue = normalized.minimumValue;
    draft.testDurationSeconds = normalized.testDurationSeconds;
    draft.penalties = normalized.penalties;
    draft.dirty = true;
    renderAfterDraftMutation(panel, ctx, jenjang, draft);
    await alertBox(true, normalized.aspects.length + ' aspek dan ' + normalized.rubric.length +
      ' butir dimuat. Periksa SELISIH sebelum menyimpan.');
  }

  async function importPresetFile(panel, ctx, jenjang, draft, input) {
    const file = input.files && input.files[0];
    if (!file) return;
    try {
      await applyPreset(panel, ctx, jenjang, draft, JSON.parse(await file.text()));
    } catch (error) {
      await alertBox(false, error.message || 'Berkas preset JSON tidak valid.');
    } finally {
      input.value = '';
    }
  }

  async function importBundledPreset(panel, ctx, jenjang, draft, button) {
    button.disabled = true;
    try {
      const response = await global.fetch(new URL('data/preset-paskaraksa.json', document.baseURI));
      if (!response.ok) throw new Error('Preset gagal dimuat (HTTP ' + response.status + ').');
      await applyPreset(panel, ctx, jenjang, draft, await response.json());
    } catch (error) {
      await alertBox(false, error.message || 'Preset data/preset-paskaraksa.json gagal dimuat.');
    } finally {
      button.disabled = false;
    }
  }

  function validateDraft(draft) {
    const errors = [];
    const aspectUsed = Object.create(null);
    if (!draft.aspects.length) errors.push('Tambahkan minimal satu aspek penilaian.');
    draft.aspects.forEach(function (aspect, index) {
      const label = 'Aspek ' + (index + 1);
      const code = String(aspect.code || '').trim();
      const codeKey = code.toLowerCase();
      if (!/^[a-z0-9._-]{1,60}$/i.test(code)) errors.push(label + ': kode aspek tidak valid.');
      if (!aspect.name) errors.push(label + ': nama aspek wajib diisi.');
      if (!Number.isFinite(aspect.weight) || aspect.weight < 0 || aspect.weight > 100) {
        errors.push(label + ': bobot harus antara 0 sampai 100.');
      }
      if (aspectUsed[codeKey]) errors.push(label + ': kode aspek duplikat.');
      aspectUsed[codeKey] = true;
      if (['TOMBOL', 'MANUAL'].indexOf(aspect.type) === -1) errors.push(label + ': tipe tidak valid.');
      if (aspect.type === 'TOMBOL' && (aspect.columns < 5 || aspect.columns > 9)) {
        errors.push(label + ': jumlah kolom kartu harus 5 sampai 9.');
      }
      if (!Number.isInteger(aspect.juryCount) || aspect.juryCount < 1 || aspect.juryCount > 99) {
        errors.push(label + ': jumlah Juri harus bilangan bulat antara 1 sampai 99.');
      }
      if (!Number.isFinite(aspect.budgetPerJury) || aspect.budgetPerJury < 0) {
        errors.push(label + ': pagu per Juri tidak valid.');
      }
      if (!Array.isArray(aspect.championships) ||
          aspect.championships.some(function (name) { return ['PERINGKAT', 'UMUM'].indexOf(name) === -1; })) {
        errors.push(label + ': kejuaraan hanya boleh PERINGKAT atau UMUM.');
      }
      const groups = Object.create(null);
      if (!aspect.groups.length) errors.push(label + ': tambahkan minimal satu grup pilihan.');
      aspect.groups.forEach(function (group, groupIndex) {
        const groupName = String(group.label || '').trim();
        if (!groupName) errors.push(label + ', grup ' + (groupIndex + 1) + ': label wajib diisi.');
        if (groups[groupName.toLowerCase()]) errors.push(label + ': label grup "' + groupName + '" duplikat.');
        groups[groupName.toLowerCase()] = true;
        if (!Number.isInteger(group.columns) || group.columns < 1 || group.columns > 9) {
          errors.push(label + ', grup ' + (groupIndex + 1) + ': jumlah kolom harus 1 sampai 9.');
        }
        if (!Object.prototype.hasOwnProperty.call(CHOICE_COLORS, group.color)) {
          errors.push(label + ', grup ' + (groupIndex + 1) + ': warna tidak valid.');
        }
      });
    });
    const rubricUsed = Object.create(null);
    draft.rubric.forEach(function (item, index) {
      const label = 'Butir ' + (index + 1);
      const code = String(item.code || '').trim();
      const codeKey = code.toLowerCase();
      if (!/^[a-z0-9._-]{1,60}$/i.test(code)) errors.push(label + ': kode aba-aba tidak valid.');
      if (rubricUsed[codeKey]) errors.push(label + ': kode aba-aba duplikat.');
      rubricUsed[codeKey] = true;
      if (!item.name) errors.push(label + ': nama aba-aba wajib diisi.');
      if (!aspectUsed[String(item.aspectCode || '').toLowerCase()]) errors.push(label + ': pilih aspek penilaian yang tersedia.');
      if (!Number.isFinite(item.maxScore) || item.maxScore <= 0) errors.push(label + ': nilai maksimal harus lebih besar dari 0.');
      if (!Array.isArray(item.choices) || !item.choices.length) {
        errors.push(label + ': tambahkan minimal satu pilihan nilai selain 0.');
      } else {
        const choiceValues = Object.create(null);
        const aspect = draft.aspects.find(function (candidate) { return candidate.code === item.aspectCode; });
        item.choices.forEach(function (value, choiceIndex) {
          const valueKey = String(value);
          if (!Number.isFinite(value) || value <= 0 || value > item.maxScore) {
            errors.push(label + ', pilihan ' + (choiceIndex + 1) + ': nilai harus lebih besar dari 0 dan tidak melebihi maksimum.');
          }
          if (choiceValues[valueKey]) errors.push(label + ': pilihan nilai duplikat.');
          choiceValues[valueKey] = true;
          if (!item.choiceGroups[choiceIndex] ||
              !aspect || !aspect.groups.some(function (group) { return group.label === item.choiceGroups[choiceIndex]; })) {
            errors.push(label + ', pilihan ' + (choiceIndex + 1) + ': pilih grup warna yang tersedia.');
          }
        });
        if (Number.isFinite(item.maxScore) && !item.choices.some(function (value) {
          return Number(value) === Number(item.maxScore);
        })) errors.push(label + ': daftar pilihan harus memuat nilai maksimum.');
      }
      if (item.choices.length !== item.choiceGroups.length) {
        errors.push(label + ': setiap pilihan harus memiliki satu grup warna.');
      }
    });
    const penaltyUsed = Object.create(null);
    let automaticPenaltyCount = 0;
    draft.penalties.forEach(function (penalty, index) {
      const label = 'Penalti ' + (index + 1);
      if (!penalty.code || !penalty.name) errors.push(label + ': kode dan nama wajib diisi.');
      if (penalty.code.toUpperCase() === TIME_CONFIG_CODE) errors.push(label + ': kode dicadangkan untuk konfigurasi waktu.');
      const key = penalty.code.toLowerCase();
      if (!/^[a-z0-9._-]{1,60}$/i.test(penalty.code)) errors.push(label + ': kode penalti tidak valid.');
      if (key && penaltyUsed[key]) errors.push(label + ': kode penalti duplikat.');
      if (key) penaltyUsed[key] = true;
      if (penalty.automaticFrom && penalty.automaticFrom !== 'stopwatch') {
        errors.push(label + ': sumber otomatis tidak valid.');
      }
      if (penalty.automaticFrom === 'stopwatch') automaticPenaltyCount++;
      if (!penalty.disqualification && (!Number.isFinite(penalty.points) || penalty.points < 0)) {
        errors.push(label + ': poin per satuan tidak boleh negatif.');
      }
      if (['KEJADIAN', 'ORANG', 'MENIT', 'DETIK'].indexOf(penalty.unit) === -1) {
        errors.push(label + ': satuan tidak valid.');
      }
    });
    if (automaticPenaltyCount > 1) errors.push('Denda otomatis stopwatch cukup satu; atur tarifnya pada Pengaturan Waktu.');
    if (!Number.isInteger(draft.juryCount) || draft.juryCount < 1 || draft.juryCount > 99) {
      errors.push('Jumlah juri harus bilangan bulat antara 1 sampai 99.');
    }
    if (!Number.isInteger(draft.maxSeconds) || draft.maxSeconds < 1) {
      errors.push('Batas waktu maksimum harus berformat mm:ss yang valid.');
    }
    if (!Number.isFinite(draft.overtimeRate) || draft.overtimeRate < 0) {
      errors.push('Tarif denda waktu tidak boleh negatif.');
    }
    if (['DETIK', 'MENIT'].indexOf(draft.overtimeUnit) === -1) errors.push('Satuan denda waktu tidak valid.');
    if (['TEPAT', 'NAIK'].indexOf(draft.rounding) === -1) errors.push('Pembulatan denda waktu tidak valid.');
    if (['PERINGKAT', 'UMUM'].indexOf(draft.timePenaltyRealm) === -1) errors.push('Ranah denda waktu tidak valid.');
    if (draft.minSeconds != null && (!Number.isInteger(draft.minSeconds) || draft.minSeconds < 1)) {
      errors.push('Batas minimum harus berformat mm:ss yang valid.');
    }
    if (draft.minSeconds != null && draft.minSeconds >= draft.maxSeconds) {
      errors.push('Batas minimum harus lebih kecil daripada batas maksimum.');
    }
    if (['NONAKTIF', 'POTONG_TETAP', 'POTONG_PER_SATUAN', 'BATAS_NILAI'].indexOf(draft.minimumRule) === -1) {
      errors.push('Aturan bawah minimum tidak valid.');
    }
    if (draft.minimumRule !== 'NONAKTIF' && draft.minSeconds == null) {
      errors.push('Isi batas minimum sebelum mengaktifkan aturannya.');
    }
    if (draft.minimumRule === 'POTONG_TETAP' &&
        (!Number.isFinite(draft.minimumValue) || draft.minimumValue < 0)) {
      errors.push('Isi poin untuk potong tetap.');
    }
    if (draft.minimumRule === 'BATAS_NILAI' &&
        (!Number.isFinite(draft.minimumValue) || draft.minimumValue < 0)) {
      errors.push('Isi nilai maksimum untuk aturan batas nilai.');
    }
    if (draft.minimumRule === 'POTONG_PER_SATUAN' && draft.overtimeRate <= 0) {
      errors.push('Isi tarif denda lebih dari 0 untuk potong per satuan.');
    }
    if (!Number.isInteger(draft.testDurationSeconds) || draft.testDurationSeconds < 0) {
      errors.push('Durasi uji harus berformat mm:ss yang valid.');
    }
    ['PERINGKAT', 'UMUM'].forEach(function (name) {
      if (!Number.isFinite(draft.awardBudgets[name]) || draft.awardBudgets[name] < 0) {
        errors.push('Target pagu ' + name + ' tidak valid.');
      }
    });
    return errors;
  }

  async function saveDraft(panel, ctx, jenjang, draft, button) {
    collectDraft(panel, draft);
    const errors = validateDraft(draft);
    if (errors.length) {
      await alertBox(false, errors.slice(0, 12).join('\n') +
        (errors.length > 12 ? '\nDan ' + (errors.length - 12) + ' kesalahan lainnya.' : ''));
      return;
    }
    button.disabled = true;
    try {
      const result = await postAction('saveScoringForm', {
        kodeEvent: ctx.kodeEvent,
        jenjang: jenjang,
        aspects: draft.aspects,
        rubric: draft.rubric,
        penalties: draft.penalties,
        maxSeconds: draft.maxSeconds,
        overtimeRate: draft.overtimeRate,
        overtimeUnit: draft.overtimeUnit,
        rounding: draft.rounding,
        timePenaltyRealm: draft.timePenaltyRealm,
        minSeconds: draft.minSeconds,
        minimumRule: draft.minimumRule,
        minimumValue: draft.minimumValue,
        juryCount: draft.juryCount,
        awardBudgets: draft.awardBudgets
      });
      if (!result || !result.ok) {
        await alertBox(false, (result && result.error) || 'Form nilai gagal disimpan.');
        return;
      }
      draft.dirty = false;
      delete drafts[eventKey(ctx, jenjang)];
      if (typeof ctx.reloadState === 'function') await ctx.reloadState();
      await alertBox(true, 'Form nilai jenjang ' + jenjang + ' tersimpan dan tercatat pada Audit_Log.');
    } catch (error) {
      await alertBox(false, error.message || 'Terjadi kesalahan saat menyimpan form nilai.');
    } finally {
      button.disabled = false;
    }
  }

  async function copyTemplate(panel, ctx, jenjang, draft, button) {
    collectForCopy(panel, draft);
    if (draft.dirty && !await confirmAction('Draf belum disimpan. Salin template tersimpan tanpa menyimpan draf?')) return;
    const targetEvent = panel.querySelector('#setting-copy-event').value;
    const targetGrade = panel.querySelector('#setting-copy-grade').value;
    if (!targetEvent || !targetGrade) {
      await alertBox(false, 'Pilih event dan jenjang tujuan.');
      return;
    }
    if (targetEvent === ctx.kodeEvent && targetGrade === jenjang) {
      await alertBox(false, 'Event dan jenjang tujuan sama dengan sumber.');
      return;
    }
    if (!await confirmAction('Template tersimpan ' + ctx.kodeEvent + ' / ' + jenjang +
        ' akan menggantikan konfigurasi ' + targetEvent + ' / ' + targetGrade + '. Lanjutkan?')) return;
    button.disabled = true;
    try {
      const result = await postAction('copyScoringTemplate', {
        sourceKodeEvent: ctx.kodeEvent,
        sourceJenjang: jenjang,
        targetKodeEvent: targetEvent,
        targetJenjang: targetGrade
      });
      if (!result || !result.ok) {
        await alertBox(false, (result && result.error) || 'Template gagal disalin.');
        return;
      }
      await alertBox(true, 'Template berhasil disalin ke ' + targetEvent + ' / ' + targetGrade + '.');
      if (targetEvent === ctx.kodeEvent && typeof ctx.reloadState === 'function') {
        delete drafts[eventKey(ctx, targetGrade)];
        await ctx.reloadState();
      }
    } catch (error) {
      await alertBox(false, error.message || 'Terjadi kesalahan saat menyalin template.');
    } finally {
      button.disabled = false;
    }
  }

  function moveItem(items, index, delta) {
    const target = index + delta;
    if (target < 0 || target >= items.length) return;
    const item = items.splice(index, 1)[0];
    items.splice(target, 0, item);
  }

  function collectChampionshipDraft(panel, draft) {
    draft.awards = Array.from(panel.querySelectorAll('[data-award-index]')).map(function (node, index) {
      const previous = draft.awards[index] || {};
      const manualScores = Object.create(null);
      node.querySelectorAll('[data-manual-score]').forEach(function (input) {
        if (input.value.trim() !== '') manualScores[input.getAttribute('data-manual-score')] = Number(input.value);
      });
      return {
        code: node.getAttribute('data-award-code') || '',
        name: node.querySelector('.championship-award-name').value.trim(),
        winners: Number(node.querySelector('.championship-award-winners').value),
        penalty: node.querySelector('.championship-award-penalty').value,
        mappings: Array.from(node.querySelectorAll('.championship-map:checked')).map(function (input) {
          return {
            type: input.getAttribute('data-source-type'),
            code: input.value.split('|').slice(1).join('|')
          };
        }),
        tieBreakers: Array.from(node.querySelectorAll('[data-award-tie-index]')).map(function (tieNode) {
          const parts = String(tieNode.getAttribute('data-tie-key') || '').split('|');
          return { type: parts[0] || '', code: parts.slice(1).join('|') };
        }),
        manualInput: previous.manualInput === true,
        manualScores: manualScores,
        mcOrder: index + 1
      };
    });
    const finalTie = panel.querySelector('#championship-final-tie');
    draft.finalTieBreakRule = finalTie ? finalTie.value : 'NO_TAMPIL_TERKECIL';
    draft.dirty = true;
    const state = panel.querySelector('#championship-draft-state');
    if (state) state.textContent = 'Ada perubahan yang belum disimpan.';
  }

  function validateChampionshipDraft(draft, ctx, jenjang) {
    const errors = [];
    const sources = availableScoreSources(ctx, jenjang);
    const aspectMap = Object.create(null);
    const rubricMap = Object.create(null);
    sources.aspects.forEach(function (row) { aspectMap[String(row[0])] = true; });
    sources.rubric.forEach(function (row) { rubricMap[String(row[0])] = String(row[4] || ''); });
    if (!draft.awards.length) errors.push('Tambahkan minimal satu gelar kejuaraan.');
    const usedCodes = Object.create(null);
    draft.awards.forEach(function (award, index) {
      const label = 'Gelar ' + (index + 1);
      if (!/^[a-z0-9._-]{1,60}$/i.test(award.code)) errors.push(label + ': kode gelar tidak valid.');
      if (usedCodes[String(award.code).toLowerCase()]) errors.push(label + ': kode gelar duplikat.');
      usedCodes[String(award.code).toLowerCase()] = true;
      if (!award.name) errors.push(label + ': nama gelar wajib diisi.');
      if (!Number.isInteger(award.winners) || award.winners < 1 || award.winners > 99) {
        errors.push(label + ': jumlah pemenang harus 1 sampai 99.');
      }
      if (['TANPA_POTONGAN', 'PERINGKAT', 'UMUM'].indexOf(award.penalty) === -1) {
        errors.push(label + ': aturan penalti tidak valid.');
      }
      if (!award.manualInput && !award.mappings.length) errors.push(label + ': pilih minimal satu sumber nilai.');
      const usedMaps = Object.create(null);
      const mappedAspects = Object.create(null);
      award.mappings.forEach(function (mapping) {
        const key = mapping.type + ':' + mapping.code;
        if (usedMaps[key]) errors.push(label + ': sumber nilai duplikat.');
        usedMaps[key] = true;
        if ((mapping.type === 'ASPEK' && !aspectMap[mapping.code]) ||
            (mapping.type === 'BUTIR' && !Object.prototype.hasOwnProperty.call(rubricMap, mapping.code))) {
          errors.push(label + ': sumber nilai tidak ditemukan pada jenjang aktif.');
        }
        if (mapping.type === 'ASPEK') mappedAspects[mapping.code] = true;
      });
      award.mappings.forEach(function (mapping) {
        if (mapping.type === 'BUTIR' && mappedAspects[rubricMap[mapping.code]]) {
          errors.push(label + ': pilih aspek utuh atau sub-materi, bukan keduanya.');
        }
      });
      const usedTieBreakers = Object.create(null);
      (award.tieBreakers || []).forEach(function (item, tieIndex) {
        const key = item.type + ':' + item.code;
        const formulaIsValid = item.type === 'RUMUS' && item.code === 'TOTAL_PERINGKAT';
        const sourceIsValid = (item.type === 'ASPEK' && aspectMap[item.code]) ||
          (item.type === 'BUTIR' && Object.prototype.hasOwnProperty.call(rubricMap, item.code));
        if (!formulaIsValid && !sourceIsValid) {
          errors.push(label + ': Tie-Breaker ' + (tieIndex + 1) + ' tidak ditemukan pada jenjang aktif.');
        }
        if (usedTieBreakers[key]) errors.push(label + ': Tie-Breaker "' + item.code + '" duplikat.');
        usedTieBreakers[key] = true;
      });
      Object.keys(award.manualScores || {}).forEach(function (teamNo) {
        const score = Number(award.manualScores[teamNo]);
        if (!award.manualInput || !Number.isFinite(score) || score < 0 ||
            !rowsOf(ctx, 'Peserta').some(function (row) {
              return String(row[0] || '').trim() === teamNo && String(row[1] || '').trim() === jenjang;
            })) {
          errors.push(label + ': nilai manual harus angka tidak negatif pada peserta jenjang ini.');
        }
      });
    });
    if (['NO_TAMPIL_TERKECIL', 'TETAP_SERI'].indexOf(draft.finalTieBreakRule) === -1) {
      errors.push('Aturan seri akhir event tidak dikenali.');
    }
    return errors;
  }

  async function saveChampionshipDraft(panel, ctx, jenjang, draft, button) {
    collectChampionshipDraft(panel, draft);
    const errors = validateChampionshipDraft(draft, ctx, jenjang);
    if (errors.length) {
      await alertBox(false, errors.slice(0, 12).join('\n') +
        (errors.length > 12 ? '\nDan ' + (errors.length - 12) + ' kesalahan lainnya.' : ''));
      return;
    }
    button.disabled = true;
    try {
      const result = await postAction('saveChampionship', {
        kodeEvent: ctx.kodeEvent,
        jenjang: jenjang,
        awards: draft.awards,
        tieBreakers: [],
        finalTieBreakRule: draft.finalTieBreakRule,
        basisHitung: JURY_AGGREGATION,
        perlakuanDQ: DQ_POLICY
      });
      if (!result || !result.ok) {
        await alertBox(false, (result && result.error) || 'Pengaturan Kejuaraan gagal disimpan.');
        return;
      }
      const eventPrefix = String(ctx.kodeEvent || '') + '|';
      Object.keys(championshipDrafts).forEach(function (key) {
        if (key.indexOf(eventPrefix) === 0) delete championshipDrafts[key];
      });
      if (typeof ctx.reloadState === 'function') await ctx.reloadState();
      await alertBox(true, 'Pengaturan Kejuaraan jenjang ' + jenjang + ' tersimpan dan tercatat pada Audit_Log.');
    } catch (error) {
      await alertBox(false, error.message || 'Terjadi kesalahan saat menyimpan Pengaturan Kejuaraan.');
    } finally {
      button.disabled = false;
    }
  }

  function bindChampionship(panel, ctx, jenjang) {
    const draft = readChampionshipDraft(ctx, jenjang);
    panel.oninput = function (event) {
      if (event.target.classList.contains('championship-award-name') ||
          event.target.classList.contains('championship-award-winners') ||
          event.target.matches('[data-manual-score]')) {
        collectChampionshipDraft(panel, draft);
      }
    };
    panel.onchange = function (event) {
      if (event.target.classList.contains('championship-map') && event.target.checked) {
        const aspectCode = event.target.getAttribute('data-aspect-code');
        const sourceType = event.target.getAttribute('data-source-type');
        const card = event.target.closest('.championship-award');
        if (card && sourceType === 'ASPEK') {
          card.querySelectorAll('.championship-map-child[data-aspect-code="' + aspectCode + '"] input').forEach(function (input) {
            input.checked = false;
          });
        } else if (card && sourceType === 'BUTIR') {
          const wholeAspect = card.querySelector('.championship-map[data-source-type="ASPEK"][data-aspect-code="' + aspectCode + '"]');
          if (wholeAspect) wholeAspect.checked = false;
        }
      }
      if (event.target.classList.contains('championship-map') ||
          event.target.classList.contains('championship-award-penalty') ||
          event.target.classList.contains('championship-award-winners') ||
          event.target.matches('.championship-tie-option') ||
          event.target.id === 'championship-final-tie' ||
          event.target.matches('[data-manual-score]')) {
        collectChampionshipDraft(panel, draft);
      }
    };
    const saveButton = panel.querySelector('#setting-save-awards');
    if (saveButton) {
      saveButton.addEventListener('click', function () {
        saveChampionshipDraft(panel, ctx, jenjang, draft, this);
      });
    }
  }

  function handleChampionshipClick(panel, ctx, jenjang, event) {
    const button = event.target.closest ? event.target.closest('button') : null;
    if (!button) return;
    const navButton = button.closest('[data-setting-subtab]');
    if (navButton) {
      activeSubTabs[eventKey(ctx, jenjang)] = navButton.getAttribute('data-setting-subtab');
      render(panel, ctx);
      bind(panel, ctx, jenjang);
      return;
    }
    if (!panel.querySelector('#setting-save-awards')) return;
    const draft = readChampionshipDraft(ctx, jenjang);
    if (button.hasAttribute('data-award-add')) {
      collectChampionshipDraft(panel, draft);
      const used = Object.create(null);
      draft.awards.forEach(function (award) { used[award.code.toLowerCase()] = true; });
      draft.awards.push({
        code: createCode('GELAR', used),
        name: 'Gelar Baru',
        winners: 1,
        penalty: 'TANPA_POTONGAN',
        mappings: [],
        tieBreakers: [],
        manualInput: false,
        manualScores: {},
        mcOrder: draft.awards.length + 1
      });
    } else if (button.hasAttribute('data-award-delete')) {
      collectChampionshipDraft(panel, draft);
      const index = Number(button.closest('[data-award-index]').getAttribute('data-award-index'));
      draft.awards.splice(index, 1);
    } else if (button.hasAttribute('data-award-move')) {
      collectChampionshipDraft(panel, draft);
      const index = Number(button.closest('[data-award-index]').getAttribute('data-award-index'));
      moveItem(draft.awards, index, Number(button.getAttribute('data-award-move')));
    } else if (button.hasAttribute('data-tie-add')) {
      collectChampionshipDraft(panel, draft);
      const awardIndex = Number(button.closest('[data-award-index]').getAttribute('data-award-index'));
      const award = draft.awards[awardIndex];
      const value = button.closest('[data-award-index]').querySelector('.championship-tie-option').value;
      const parts = value.split('|');
      const selector = { type: parts[0], code: parts.slice(1).join('|') };
      if (!award.tieBreakers) award.tieBreakers = [];
      if (selector.type && selector.code && !award.tieBreakers.some(function (item) {
        return item.type === selector.type && item.code === selector.code;
      })) award.tieBreakers.push(selector);
      else if (!selector.type || !selector.code) return;
    } else if (button.hasAttribute('data-tie-delete')) {
      collectChampionshipDraft(panel, draft);
      const card = button.closest('[data-award-index]');
      const award = draft.awards[Number(card.getAttribute('data-award-index'))];
      const index = Number(button.closest('[data-award-tie-index]').getAttribute('data-award-tie-index'));
      award.tieBreakers.splice(index, 1);
    } else if (button.hasAttribute('data-tie-move')) {
      collectChampionshipDraft(panel, draft);
      const card = button.closest('[data-award-index]');
      const award = draft.awards[Number(card.getAttribute('data-award-index'))];
      const index = Number(button.closest('[data-award-tie-index]').getAttribute('data-award-tie-index'));
      moveItem(award.tieBreakers, index, Number(button.getAttribute('data-tie-move')));
    } else {
      return;
    }
    draft.dirty = true;
    championshipDrafts[eventKey(ctx, jenjang)] = draft;
    render(panel, ctx);
    bind(panel, ctx, jenjang);
  }

  function bind(panel, ctx, jenjang) {
    panel.onclick = function (event) {
      handleChampionshipClick(panel, ctx, jenjang, event);
    };
    if (!panel.querySelector('#setting-save')) {
      bindChampionship(panel, ctx, jenjang);
      return;
    }
    const draft = readDraft(ctx, jenjang);
    const aspectList = panel.querySelector('#setting-aspect-list');
    const rubricBody = panel.querySelector('#setting-rubric-body');
    const penaltyTables = [
      panel.querySelector('#setting-penalty-rank'),
      panel.querySelector('#setting-penalty-general')
    ];

    panel.oninput = function (event) {
      if (event.target.id === 'setting-copy-event' || event.target.id === 'setting-copy-grade' ||
          event.target.id === 'setting-paper' || event.target.id === 'setting-import' ||
          event.target.id === 'setting-import-json') return;
      if (event.target.classList.contains('setting-manual-number')) {
        const digits = event.target.value.replace(/\D/g, '');
        event.target.value = digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
        return;
      }
      collectDraft(panel, draft);
      updateTimePreview(panel, draft);
    };

    panel.onchange = function (event) {
      if (event.target.id === 'setting-copy-event' || event.target.id === 'setting-copy-grade' ||
          event.target.id === 'setting-paper' || event.target.id === 'setting-import' ||
          event.target.id === 'setting-import-json' ||
          event.target.classList.contains('setting-manual-number')) return;
      if (event.target.classList.contains('setting-aspect-code')) {
        const card = event.target.closest('.setting-aspect');
        const oldCode = card.getAttribute('data-aspect-code');
        const newCode = event.target.value.trim();
        Array.from(panel.querySelectorAll('.setting-rubric-aspect')).forEach(function (select) {
          if (select.value === oldCode) select.value = newCode;
        });
        collectDraft(panel, draft);
        renderAfterDraftMutation(panel, ctx, jenjang, draft);
        return;
      }
      if (event.target.classList.contains('setting-aspect-type') ||
          event.target.classList.contains('setting-group-label') ||
          event.target.classList.contains('setting-group-columns') ||
          event.target.classList.contains('setting-group-color') ||
          event.target.classList.contains('setting-penalty-disqualification') ||
          event.target.classList.contains('setting-aspect-championship') ||
          event.target.classList.contains('setting-rubric-aspect')) {
        collectDraft(panel, draft);
        renderAfterDraftMutation(panel, ctx, jenjang, draft);
        return;
      }
      if (event.target.id === 'setting-minimum-rule') {
        const minimumValue = panel.querySelector('#setting-minimum-value');
        minimumValue.disabled = ['POTONG_TETAP', 'BATAS_NILAI'].indexOf(event.target.value) === -1;
      }
      if (event.target.id === 'setting-time-realm') {
        collectDraft(panel, draft);
        renderAfterDraftMutation(panel, ctx, jenjang, draft);
        return;
      }
      collectDraft(panel, draft);
      updateTimePreview(panel, draft);
    };

    aspectList.addEventListener('click', function (event) {
      const button = event.target.closest ? event.target.closest('button') : null;
      if (!button) return;
      collectDraft(panel, draft);
      const card = button.closest('.setting-aspect');
      const index = Number(card.getAttribute('data-aspect-index'));
      if (button.hasAttribute('data-aspect-delete')) {
        draft.aspects.splice(index, 1);
        draft.rubric.forEach(function (item) {
          if (!draft.aspects.some(function (aspect) { return aspect.code === item.aspectCode; })) {
            item.aspectCode = draft.aspects[0] ? draft.aspects[0].code : '';
            item.choiceGroups = (item.choices || []).map(function () {
              return draft.aspects[0] && draft.aspects[0].groups[0]
                ? draft.aspects[0].groups[0].label
                : '';
            });
          }
        });
      } else if (button.hasAttribute('data-aspect-move')) {
        moveItem(draft.aspects, index, Number(button.getAttribute('data-aspect-move')));
      } else if (button.hasAttribute('data-group-add')) {
        draft.aspects[index].groups.push({
          label: 'Grup ' + (draft.aspects[index].groups.length + 1),
          columns: 1,
          color: 'steel'
        });
      } else if (button.hasAttribute('data-group-delete')) {
        const groupRow = button.closest('[data-group-index]');
        draft.aspects[index].groups.splice(Number(groupRow.getAttribute('data-group-index')), 1);
        const nextLabel = draft.aspects[index].groups[0].label;
        draft.rubric.filter(function (item) {
          return item.aspectCode === draft.aspects[index].code;
        }).forEach(function (item) {
          item.choiceGroups = item.choiceGroups.map(function (label) {
            return draft.aspects[index].groups.some(function (group) { return group.label === label; })
              ? label
              : nextLabel;
          });
        });
      } else {
        return;
      }
      draft.dirty = true;
      renderAfterDraftMutation(panel, ctx, jenjang, draft);
    });

    panel.querySelector('#setting-add-aspect').addEventListener('click', function () {
      collectDraft(panel, draft);
      const used = Object.create(null);
      draft.aspects.forEach(function (aspect) { used[aspect.code.toLowerCase()] = true; });
      draft.aspects.push({
        code: createCode('ASP', used),
        name: '',
        weight: 0,
        order: draft.aspects.length + 1,
        type: 'TOMBOL',
        columns: 5,
        autoStep: false,
        juryCount: draft.juryCount,
        budgetPerJury: 0,
        championships: [],
        groups: DEFAULT_GROUPS.map(function (group) { return Object.assign({}, group); })
      });
      draft.dirty = true;
      renderAfterDraftMutation(panel, ctx, jenjang, draft);
      const inputs = panel.querySelectorAll('.setting-aspect-name');
      if (inputs.length) inputs[inputs.length - 1].focus();
    });

    panel.querySelector('#setting-add-rubric').addEventListener('click', function () {
      collectDraft(panel, draft);
      const used = Object.create(null);
      draft.rubric.forEach(function (item) { used[item.code.toLowerCase()] = true; });
      const aspect = draft.aspects[0];
      draft.rubric.push({
        code: createCode('ABA', used),
        name: '',
        category: 'Utama',
        aspectCode: aspect ? aspect.code : '',
        maxScore: 1,
        order: draft.rubric.length + 1,
        note: '',
        choices: [1],
        choiceGroups: [aspect && aspect.groups[0] ? aspect.groups[0].label : '']
      });
      draft.dirty = true;
      renderAfterDraftMutation(panel, ctx, jenjang, draft);
      const inputs = panel.querySelectorAll('.setting-rubric-name');
      if (inputs.length) inputs[inputs.length - 1].focus();
    });

    rubricBody.addEventListener('click', function (event) {
      const button = event.target.closest ? event.target.closest('button') : null;
      if (!button) return;
      collectDraft(panel, draft);
      const row = button.closest('[data-rubric-index]');
      const index = Number(row.getAttribute('data-rubric-index'));
      if (button.hasAttribute('data-rubric-delete')) draft.rubric.splice(index, 1);
      else if (button.hasAttribute('data-rubric-move')) moveItem(draft.rubric, index, Number(button.getAttribute('data-rubric-move')));
      else if (button.hasAttribute('data-choice-add')) {
        const item = draft.rubric[index];
        const value = Number(item.maxScore) || 1;
        const aspect = draft.aspects.find(function (candidate) { return candidate.code === item.aspectCode; });
        item.choices.push(value);
        item.choiceGroups.push(aspect && aspect.groups[0] ? aspect.groups[0].label : '');
      } else if (button.hasAttribute('data-choice-delete')) {
        const choiceRow = button.closest('[data-choice-index]');
        draft.rubric[index].choices.splice(Number(choiceRow.getAttribute('data-choice-index')), 1);
        draft.rubric[index].choiceGroups.splice(Number(choiceRow.getAttribute('data-choice-index')), 1);
      } else if (button.hasAttribute('data-choice-auto')) {
        const item = draft.rubric[index];
        const aspect = draft.aspects.find(function (candidate) { return candidate.code === item.aspectCode; });
        const generated = generatedChoices(item.maxScore, aspect ? aspect.groups : DEFAULT_GROUPS);
        item.choices = generated.map(function (choice) { return choice.value; });
        item.choiceGroups = generated.map(function (choice) { return choice.group; });
      }
      else return;
      draft.dirty = true;
      renderAfterDraftMutation(panel, ctx, jenjang, draft);
    });

    panel.querySelectorAll('[data-penalty-add]').forEach(function (button) {
      button.addEventListener('click', function () {
        collectDraft(panel, draft);
        const type = button.getAttribute('data-penalty-add');
        const used = Object.create(null);
        draft.penalties.forEach(function (penalty) { used[penalty.code.toLowerCase()] = true; });
        draft.penalties.push({
          code: createCode(type === 'PERINGKAT' ? 'PR' : 'PU', used),
          name: '',
          type: type,
          points: 0,
          unit: 'KEJADIAN',
          disqualification: false,
          automaticFrom: '',
          note: ''
        });
        draft.dirty = true;
        renderAfterDraftMutation(panel, ctx, jenjang, draft);
      });
    });

    penaltyTables.forEach(function (table) {
      table.addEventListener('click', function (event) {
        const button = event.target.closest ? event.target.closest('[data-penalty-delete]') : null;
        if (!button) return;
        collectDraft(panel, draft);
        const row = button.closest('[data-penalty-index]');
        draft.penalties.splice(Number(row.getAttribute('data-penalty-index')), 1);
        draft.dirty = true;
        renderAfterDraftMutation(panel, ctx, jenjang, draft);
      });
    });

    panel.querySelector('#setting-import').addEventListener('change', function () {
      importRubric(panel, ctx, jenjang, draft, this);
    });
    panel.querySelector('#setting-import-json').addEventListener('change', function () {
      importPresetFile(panel, ctx, jenjang, draft, this);
    });
    panel.querySelector('#setting-import-preset').addEventListener('click', function () {
      importBundledPreset(panel, ctx, jenjang, draft, this);
    });
    panel.querySelector('#setting-save').addEventListener('click', function () {
      saveDraft(panel, ctx, jenjang, draft, this);
    });
    panel.querySelector('#setting-copy').addEventListener('click', function () {
      copyTemplate(panel, ctx, jenjang, draft, this);
    });
    panel.querySelector('#setting-print').addEventListener('click', async function () {
      const printable = document.createElement('section');
      printable.innerHTML = '<h2>Form Nilai Lomba — ' + esc(jenjang) + '</h2>' +
        '<table><thead><tr><th>No.</th><th>Nama Aspek</th><th>Bobot</th><th>Tipe</th></tr></thead><tbody>' +
        draft.aspects.map(function (aspect, index) {
          return '<tr><td>' + (index + 1) + '</td><td>' + esc(aspect.name) + '</td><td>' + esc(aspect.weight) + '%</td><td>' + esc(aspect.type) + '</td></tr>';
        }).join('') + '</tbody></table>' +
        '<h3>Butir Aba-Aba</h3><table><thead><tr><th>No.</th><th>Kategori</th><th>Nama Aba-Aba</th><th>Aspek</th><th>Nilai Maks.</th></tr></thead><tbody>' +
        draft.rubric.map(function (item, index) {
          return '<tr><td>' + (index + 1) + '</td><td>' + esc(item.category) + '</td><td>' + esc(item.name) + '</td><td>' + esc(item.aspectCode) + '</td><td>' + esc(item.maxScore) + '</td></tr>';
        }).join('') + '</tbody></table>';
      try {
        global.printSheet(printable, {
          paper: panel.querySelector('#setting-paper').value,
          logoUrl: (ctx.state.overview || {}).Logo_URL || '',
          eventName: (ctx.state.overview || {}).Nama_Event || ctx.kodeEvent,
          markers: true
        });
      } catch (error) {
        await alertBox(false, error.message || 'Lembar cetak tidak dapat dibuka.');
      }
    });
    panel.querySelector('#setting-print-omr').addEventListener('click', async function () {
      try {
        const omr = global.RekapOMRScanner;
        if (!omr || typeof omr.print !== 'function') throw new Error('Modul cetak OMR belum siap.');
        omr.print({ ctx: ctx, jenjang: jenjang, aspects: draft.aspects });
      } catch (error) {
        await alertBox(false, error.message || 'Lembar OMR tidak dapat disiapkan.');
      }
    });
  }

  function scoringRows(scores, rubric) {
    const rubricMap = Object.create(null);
    (rubric || []).forEach(function (item) {
      rubricMap[String(item.code)] = item;
    });
    return (scores || []).reduce(function (result, row, index) {
      if (!row || typeof row !== 'object') throw new Error('Baris nilai ' + (index + 1) + ' tidak valid.');
      if (row.score === '' || row.score === null || row.score === undefined) return result;
      const teamId = String(row.teamId || '').trim();
      const judgeId = String(row.juriId || '').trim();
      const itemCode = String(row.itemCode || '').trim();
      const score = Number(row.score);
      if (!teamId || !judgeId || !itemCode) throw new Error('Nilai harus memiliki teamId, juriId, dan itemCode.');
      if (!Object.prototype.hasOwnProperty.call(rubricMap, itemCode)) {
        throw new Error('Kode sub-materi "' + itemCode + '" tidak ada pada konfigurasi.');
      }
      if (!Number.isFinite(score)) throw new Error('Nilai untuk sub-materi "' + itemCode + '" harus berupa angka.');
      result.push({
        teamId: teamId,
        juriId: judgeId,
        itemCode: itemCode,
        aspectCode: String(rubricMap[itemCode].aspectCode || '').trim(),
        score: score
      });
      return result;
    }, []);
  }

  function addTotal(map, key, amount) {
    map[key] = (map[key] || 0) + amount;
  }

  function outputTotals(map, fields) {
    return Object.keys(map).map(function (key) {
      const row = { total: map[key] };
      fields.forEach(function (field, index) { row[field] = key.split('\u001f')[index]; });
      return row;
    }).sort(function (a, b) {
      return String(a.teamId).localeCompare(String(b.teamId)) ||
        String(a.juriId || a.aspectCode || '').localeCompare(String(b.juriId || b.aspectCode || ''));
    });
  }

  function totalPerJuri(scores, rubric) {
    const totals = Object.create(null);
    scoringRows(scores, rubric).forEach(function (row) {
      addTotal(totals, row.teamId + '\u001f' + row.juriId, row.score);
    });
    return outputTotals(totals, ['teamId', 'juriId']);
  }

  function totalPerAspek(scores, rubric) {
    const totals = Object.create(null);
    scoringRows(scores, rubric).forEach(function (row) {
      addTotal(totals, row.teamId + '\u001f' + row.aspectCode, row.score);
    });
    return outputTotals(totals, ['teamId', 'aspectCode']);
  }

  function totalPenalti(penalties) {
    const totals = Object.create(null);
    (penalties || []).forEach(function (item, index) {
      if (!item || typeof item !== 'object') throw new Error('Baris penalti ' + (index + 1) + ' tidak valid.');
      const teamId = String(item.teamId || '').trim();
      const type = String(item.type || '').trim().toUpperCase();
      const points = Number(item.points);
      if (!teamId || ['PERINGKAT', 'UMUM'].indexOf(type) === -1 ||
          !Number.isFinite(points) || points < 0) {
        throw new Error('Penalti baris ' + (index + 1) + ' tidak valid.');
      }
      const key = teamId + '\u001f' + type;
      addTotal(totals, key, points);
    });
    return Object.keys(totals).map(function (key) {
      const parts = key.split('\u001f');
      return { teamId: parts[0], type: parts[1], points: totals[key] };
    }).sort(function (a, b) {
      return a.teamId.localeCompare(b.teamId) || a.type.localeCompare(b.type);
    });
  }

  function isDisqualified(team) {
    return team.dq === true || /^(DQ|DISKUALIFIKASI|DISQUALIFIED)$/i.test(String(team.status || '').trim());
  }

  function calculateChampionship(input) {
    const data = input || {};
    const teams = Array.isArray(data.teams) ? data.teams : [];
    const aspects = Array.isArray(data.aspects) ? data.aspects : [];
    const rubric = Array.isArray(data.rubric) ? data.rubric : [];
    const awards = Array.isArray(data.awards) ? data.awards : [];
    const defaultTieBreakers = Array.isArray(data.tieBreakers) ? data.tieBreakers : [];
    const finalTieBreakRule = String(data.finalTieBreakRule || 'NO_TAMPIL_TERKECIL').toUpperCase();
    const rows = scoringRows(data.scores, rubric);
    const aspectMap = Object.create(null);
    aspects.forEach(function (item) { aspectMap[String(item.code)] = item; });
    const rubricMap = Object.create(null);
    rubric.forEach(function (item) { rubricMap[String(item.code)] = item; });
    const perAspect = Object.create(null);
    const perItem = Object.create(null);
    rows.forEach(function (row) {
      addTotal(perAspect, row.teamId + '\u001f' + row.aspectCode, row.score);
      addTotal(perItem, row.teamId + '\u001f' + row.itemCode, row.score);
    });
    const penaltyTotals = totalPenalti(data.penalties || []);
    const penaltyByTeam = Object.create(null);
    penaltyTotals.forEach(function (item) {
      if (!penaltyByTeam[item.teamId]) penaltyByTeam[item.teamId] = { PERINGKAT: 0, UMUM: 0 };
      penaltyByTeam[item.teamId][item.type] = item.points;
    });

    const getComponentTotal = function (teamId, selector) {
      const type = String(selector.type || '').toUpperCase();
      const code = String(selector.code || '');
      if (type === 'ASPEK' && Object.prototype.hasOwnProperty.call(aspectMap, code)) {
        return perAspect[teamId + '\u001f' + code] || 0;
      }
      if (type === 'BUTIR' && Object.prototype.hasOwnProperty.call(rubricMap, code)) {
        return perItem[teamId + '\u001f' + code] || 0;
      }
      if (type === 'RUMUS' && code === 'TOTAL_PERINGKAT') {
        return totalPeringkatByTeam[teamId] || 0;
      }
      throw new Error('Kriteria nilai "' + code + '" tidak dikenal.');
    };

    const mappedScore = function (teamId, mappings) {
      const selectedAspects = Object.create(null);
      (mappings || []).forEach(function (item) {
        if (String(item.type).toUpperCase() === 'ASPEK') selectedAspects[String(item.code)] = true;
      });
      return (mappings || []).reduce(function (sum, mapping) {
        if (String(mapping.type).toUpperCase() === 'BUTIR' &&
            selectedAspects[String(rubricMap[String(mapping.code)] &&
              rubricMap[String(mapping.code)].aspectCode || '')]) return sum;
        return sum + getComponentTotal(teamId, mapping);
      }, 0);
    };
    const peringkatAward = awards.find(function (award) {
      return String(award.code || '').toUpperCase() === 'JUARA-UTAMA' ||
        /^(PERINGKAT|JUARA PERINGKAT)$/i.test(String(award.name || '').trim());
    });
    const totalPeringkatByTeam = Object.create(null);
    const pbbAspect = aspects.find(function (item) {
      return String(item.code || '').toUpperCase() === 'PBB' || /^pbb$/i.test(String(item.name || '').trim());
    });
    const dantonAspect = aspects.find(function (item) {
      return String(item.code || '').toUpperCase() === 'DANTON' || /^danton$/i.test(String(item.name || '').trim());
    });
    teams.forEach(function (team) {
      const teamId = String(team.teamId || '').trim();
      const points = (penaltyByTeam[teamId] || { PERINGKAT: 0 }).PERINGKAT || 0;
      const base = peringkatAward
        ? mappedScore(teamId, peringkatAward.mappings)
        : (pbbAspect ? getComponentTotal(teamId, { type: 'ASPEK', code: pbbAspect.code }) : 0) +
          (dantonAspect ? getComponentTotal(teamId, { type: 'ASPEK', code: dantonAspect.code }) : 0);
      totalPeringkatByTeam[teamId] = base - points;
    });

    const results = awards.map(function (award) {
      const mappings = Array.isArray(award.mappings) ? award.mappings : [];
      const tieBreakers = Array.isArray(award.tieBreakers)
        ? award.tieBreakers : defaultTieBreakers;
      const penaltyMode = String(award.penalty || 'TANPA_POTONGAN').toUpperCase();
      if (['TANPA_POTONGAN', 'PERINGKAT', 'UMUM'].indexOf(penaltyMode) === -1) {
        throw new Error('Aturan penalti gelar "' + (award.name || award.code || '') + '" tidak valid.');
      }
      const manualInput = award.manualInput === true;
      const manualScores = award.manualScores && typeof award.manualScores === 'object'
        ? award.manualScores : {};
      const records = teams.map(function (team) {
        const teamId = String(team.teamId || '').trim();
        if (!teamId) throw new Error('Setiap tim harus memiliki teamId.');
        const hasManualScore = Object.prototype.hasOwnProperty.call(manualScores, teamId) &&
          manualScores[teamId] !== '' && manualScores[teamId] != null &&
          Number.isFinite(Number(manualScores[teamId]));
        const score = manualInput
          ? (hasManualScore ? Number(manualScores[teamId]) : 0)
          : mappedScore(teamId, mappings);
        const teamPenalties = penaltyByTeam[teamId] || { PERINGKAT: 0, UMUM: 0 };
        const penalty = penaltyMode === 'TANPA_POTONGAN' ? 0
          : penaltyMode === 'UMUM'
            ? teamPenalties.PERINGKAT + teamPenalties.UMUM
            : teamPenalties.PERINGKAT;
        const scoreCap = penaltyMode === 'TANPA_POTONGAN' || !team.scoreCaps
          ? null
          : team.scoreCaps[penaltyMode === 'UMUM' ? 'UMUM' : 'PERINGKAT'];
        const rankedScore = scoreCap != null && Number.isFinite(Number(scoreCap))
          ? Math.min(score, Number(scoreCap))
          : score;
        return {
          teamId: teamId,
          name: String(team.name || team.nama || teamId),
          isDQ: isDisqualified(team),
          score: score,
          rankedScore: rankedScore,
          penalty: penalty,
          netScore: rankedScore - penalty,
          isScored: !manualInput || hasManualScore
        };
      });
      const eligible = records.filter(function (record) {
        return !record.isDQ && record.isScored;
      });
      const compareTeamNo = function (a, b) {
        const order = new Intl.Collator('id', { numeric: true, sensitivity: 'base' })
          .compare(a.teamId, b.teamId);
        return finalTieBreakRule === 'NO_TAMPIL_TERBESAR' ? -order : order;
      };
      eligible.sort(function (a, b) {
        if (a.netScore !== b.netScore) return b.netScore - a.netScore;
        for (var i = 0; i < tieBreakers.length; i++) {
          const aValue = getComponentTotal(a.teamId, tieBreakers[i]);
          const bValue = getComponentTotal(b.teamId, tieBreakers[i]);
          if (aValue !== bValue) return bValue - aValue;
        }
        return compareTeamNo(a, b);
      });
      let previous = null;
      let rank = 0;
      const winners = Math.max(1, Math.floor(Number(award.winners) || 1));
      const ranked = eligible.map(function (record, index) {
        const tied = finalTieBreakRule === 'TETAP_SERI' && previous &&
          previous.netScore === record.netScore &&
          tieBreakers.every(function (selector) {
            return getComponentTotal(previous.teamId, selector) === getComponentTotal(record.teamId, selector);
          });
        if (!tied) rank = index + 1;
        previous = record;
        return {
          teamId: record.teamId,
          name: record.name,
          rank: rank,
          score: record.score,
          rankedScore: record.rankedScore,
          penalty: record.penalty,
          netScore: record.netScore,
          isWinner: rank <= winners,
          status: 'AKTIF'
        };
      });
      records.filter(function (record) { return record.isDQ || !record.isScored; }).forEach(function (record) {
        ranked.push({
          teamId: record.teamId,
          name: record.name,
          rank: null,
          score: record.score,
          rankedScore: record.rankedScore,
          penalty: record.penalty,
          netScore: record.netScore,
          isWinner: false,
          status: record.isDQ ? 'DQ' : 'BELUM'
        });
      });
      return {
        code: String(award.code || ''),
        name: String(award.name || award.code || ''),
        winners: winners,
        mcOrder: Number(award.mcOrder) || 0,
        rankings: ranked
      };
    });
    return { gelar: results };
  }

  function verifyGoldenPaskaraksa(golden) {
    if (!golden || !golden.data || typeof golden.data !== 'object') {
      throw new Error('Data golden Paskaraksa tidak memiliki bagian data.');
    }
    const aspectCodes = ['PBB', 'DANTON', 'VARIASI', 'FORMASI', 'KOSTUM'];
    const rankFields = [
      { code: 'JUARA-UTAMA', field: 'rank_peringkat' },
      { code: 'JUARA-UMUM', field: 'rank_umum' },
      { code: 'BEST-PBB', field: 'rank_best_pbb' },
      { code: 'BEST-DANTON', field: 'rank_best_danton' }
    ];
    const summary = { passed: true, checked: 0, checkedTotals: 0, skipped: [], failures: [], jenjang: [] };
    Object.keys(golden.data).forEach(function (grade) {
      const sourceRows = golden.data[grade];
      if (!Array.isArray(sourceRows) || !sourceRows.length) return;
      const expectedCount = grade === 'SMP/MTs' ? 10 : grade === 'SMA/SMK/MA' ? 30 : null;
      if (expectedCount !== null && sourceRows.length !== expectedCount) {
        summary.failures.push({
          jenjang: grade, field: 'jumlah_tim', expected: expectedCount, actual: sourceRows.length
        });
      }
      const validRows = sourceRows.filter(function (row) {
        if (!row.anomali) return true;
        summary.skipped.push({ jenjang: grade, no: row.no, nama: row.nama, alasan: row.anomali });
        return false;
      });
      if (!validRows.length) return;
      const teams = validRows.map(function (row) {
        return { teamId: String(row.no), name: row.nama };
      });
      const aspects = aspectCodes.map(function (code) { return { code: code, name: code }; });
      const rubric = aspectCodes.map(function (code) {
        return { code: 'ITEM-' + code, aspectCode: code };
      });
      const scores = [];
      const penalties = [];
      validRows.forEach(function (row) {
        const teamId = String(row.no);
        const juryValues = Array.isArray(row.pbb_juri) ? row.pbb_juri : [];
        juryValues.forEach(function (score, index) {
          scores.push({
            teamId: teamId, juriId: 'J' + (index + 1), itemCode: 'ITEM-PBB', score: Number(score)
          });
        });
        ['DANTON', 'VARIASI', 'FORMASI', 'KOSTUM'].forEach(function (code) {
          scores.push({
            teamId: teamId, juriId: 'J1', itemCode: 'ITEM-' + code, score: Number(row[code.toLowerCase()]) || 0
          });
        });
        const rankPenalty = Math.abs(Number(row.penalti_peringkat) || 0);
        const generalPenalty = Math.abs(Number(row.penalti_umum) || 0);
        if (rankPenalty) penalties.push({ teamId: teamId, type: 'PERINGKAT', points: rankPenalty });
        if (generalPenalty) penalties.push({ teamId: teamId, type: 'UMUM', points: generalPenalty });
        const pbbSum = juryValues.reduce(function (sum, value) { return sum + Number(value || 0); }, 0);
        if (pbbSum !== Number(row.pbb)) {
          summary.failures.push({
            jenjang: grade, no: row.no, nama: row.nama,
            field: 'pbb_juri', expected: Number(row.pbb), actual: pbbSum
          });
        }
      });
      const awardMap = [
        {
          code: 'JUARA-UTAMA', name: 'Utama / Harapan', penalty: 'PERINGKAT',
          mappings: [{ type: 'ASPEK', code: 'PBB' }, { type: 'ASPEK', code: 'DANTON' }],
          tieBreakers: [{ type: 'ASPEK', code: 'PBB' }]
        },
        {
          code: 'JUARA-UMUM', name: 'Umum', penalty: 'UMUM',
          mappings: aspectCodes.map(function (code) { return { type: 'ASPEK', code: code }; }),
          tieBreakers: [
            { type: 'RUMUS', code: 'TOTAL_PERINGKAT' },
            { type: 'ASPEK', code: 'PBB' }
          ]
        },
        {
          code: 'BEST-PBB', name: 'Best PBB', penalty: 'TANPA_POTONGAN',
          mappings: [{ type: 'ASPEK', code: 'PBB' }],
          tieBreakers: [{ type: 'ASPEK', code: 'PBB' }, { type: 'ASPEK', code: 'DANTON' }]
        },
        {
          code: 'BEST-DANTON', name: 'Best Danton', penalty: 'TANPA_POTONGAN',
          mappings: [{ type: 'ASPEK', code: 'DANTON' }],
          tieBreakers: [{ type: 'ASPEK', code: 'DANTON' }, { type: 'ASPEK', code: 'PBB' }]
        }
      ];
      const result = calculateChampionship({
        teams: teams, aspects: aspects, rubric: rubric, scores: scores, penalties: penalties,
        awards: awardMap, finalTieBreakRule: 'NO_TAMPIL_TERKECIL'
      });
      rankFields.forEach(function (expected) {
        const award = result.gelar.find(function (item) { return item.code === expected.code; });
        if (!award) throw new Error('Gelar golden tidak dihitung: ' + expected.code);
        validRows.forEach(function (row) {
          const entry = award.rankings.find(function (item) { return item.teamId === String(row.no); });
          const actual = entry ? entry.rank : null;
          const expectedRank = Number(row[expected.field]);
          const skippedBefore = sourceRows.filter(function (skippedRow) {
            return Boolean(skippedRow.anomali) &&
              Number(skippedRow[expected.field]) < expectedRank;
          }).length;
          const normalizedExpectedRank = expectedRank - skippedBefore;
          if (actual !== normalizedExpectedRank) {
            summary.failures.push({
              jenjang: grade, no: row.no, nama: row.nama,
              field: expected.field, expected: normalizedExpectedRank, actual: actual
            });
          }
          const expectedScore = expected.code === 'JUARA-UTAMA'
            ? Number(row.total_peringkat)
            : expected.code === 'JUARA-UMUM'
              ? Number(row.total_umum)
              : expected.code === 'BEST-PBB' ? Number(row.pbb) : Number(row.danton);
          const actualScore = entry
            ? (expected.code === 'BEST-PBB' || expected.code === 'BEST-DANTON'
              ? entry.score : entry.netScore)
            : null;
          if (actualScore !== expectedScore) {
            summary.failures.push({
              jenjang: grade, no: row.no, nama: row.nama,
              field: expected.code + '_total', expected: expectedScore, actual: actualScore
            });
          }
          summary.checked++;
          summary.checkedTotals++;
        });
      });
      summary.jenjang.push({ nama: grade, jumlahTim: validRows.length });
    });
    summary.passed = summary.failures.length === 0 && summary.checked === 156 &&
      summary.checkedTotals === 156;
    return summary;
  }

  function runCalculationTests() {
    const rubric = [
      { code: 'R1', aspectCode: 'A' },
      { code: 'R2', aspectCode: 'B' },
      { code: 'R3', aspectCode: 'C' }
    ];
    const scoresFor = function (entries) {
      return entries.map(function (entry) {
        return { teamId: entry[0], juriId: 'J1', itemCode: entry[1], score: entry[2] };
      });
    };
    const results = [];
    const verify = function (name, check) {
      let passed = false;
      try { passed = Boolean(check()); } catch (error) { passed = false; }
      results.push({ name: name, passed: passed });
    };
    verify('1. Total per juri menjumlahkan butir', function () {
      const totals = totalPerJuri([
        { teamId: 'T1', juriId: 'J1', itemCode: 'R1', score: 4 },
        { teamId: 'T1', juriId: 'J1', itemCode: 'R2', score: 3 },
        { teamId: 'T1', juriId: 'J2', itemCode: 'R1', score: 2 }
      ], rubric);
      return totals.length === 2 && totals[0].total === 7 && totals[1].total === 2;
    });
    verify('2. Total per aspek menggabungkan skor semua juri', function () {
      const totals = totalPerAspek([
        { teamId: 'T1', juriId: 'J1', itemCode: 'R1', score: 4 },
        { teamId: 'T1', juriId: 'J2', itemCode: 'R1', score: 3 },
        { teamId: 'T1', juriId: 'J1', itemCode: 'R2', score: 2 }
      ], rubric);
      return totals.length === 2 && totals[0].total === 7 && totals[1].total === 2;
    });
    verify('3. Mapping aspek utuh menjumlahkan seluruh sub-materi', function () {
      const result = calculateChampionship({
        teams: [{ teamId: 'T1' }], aspects: [{ code: 'A' }],
        rubric: rubric, scores: scoresFor([['T1', 'R1', 2], ['T1', 'R2', 3]]),
        awards: [{ code: 'G', mappings: [{ type: 'ASPEK', code: 'A' }] }]
      });
      return result.gelar[0].rankings[0].score === 2;
    });
    verify('4. Mapping sub-materi hanya mengambil butir terpilih', function () {
      const result = calculateChampionship({
        teams: [{ teamId: 'T1' }], aspects: [{ code: 'A' }, { code: 'B' }],
        rubric: rubric, scores: scoresFor([['T1', 'R1', 2], ['T1', 'R2', 3]]),
        awards: [{ code: 'G', mappings: [{ type: 'BUTIR', code: 'R2' }] }]
      });
      return result.gelar[0].rankings[0].score === 3;
    });
    verify('5. Gelar tanpa potongan tidak mengurangi penalti', function () {
      const result = calculateChampionship({
        teams: [{ teamId: 'T1' }], aspects: [{ code: 'A' }], rubric: rubric,
        scores: scoresFor([['T1', 'R1', 8]]),
        penalties: [{ teamId: 'T1', type: 'PERINGKAT', points: 2 }],
        awards: [{ code: 'G', penalty: 'TANPA_POTONGAN', mappings: [{ type: 'ASPEK', code: 'A' }] }]
      });
      return result.gelar[0].rankings[0].netScore === 8;
    });
    verify('6. Penalti Peringkat hanya diterapkan ke gelar yang memilihnya', function () {
      const result = calculateChampionship({
        teams: [{ teamId: 'T1' }], aspects: [{ code: 'A' }], rubric: rubric,
        scores: scoresFor([['T1', 'R1', 8]]),
        penalties: [{ teamId: 'T1', type: 'PERINGKAT', points: 2 }, { teamId: 'T1', type: 'UMUM', points: 3 }],
        awards: [{ code: 'G', penalty: 'PERINGKAT', mappings: [{ type: 'ASPEK', code: 'A' }] }]
      });
      return result.gelar[0].rankings[0].netScore === 6;
    });
    verify('7. Total Umum mengurangi Penalti Peringkat dan Penalti Umum', function () {
      const result = calculateChampionship({
        teams: [{ teamId: 'T1' }], aspects: [{ code: 'A' }], rubric: rubric,
        scores: scoresFor([['T1', 'R1', 8]]),
        penalties: [{ teamId: 'T1', type: 'PERINGKAT', points: 2 }, { teamId: 'T1', type: 'UMUM', points: 3 }],
        awards: [{ code: 'G', penalty: 'UMUM', mappings: [{ type: 'ASPEK', code: 'A' }] }]
      });
      return result.gelar[0].rankings[0].netScore === 3;
    });
    verify('8. Seri dua tim diputus Tie-Breaker tanpa mengekspos nilainya', function () {
      const result = calculateChampionship({
        teams: [{ teamId: 'T1' }, { teamId: 'T2' }],
        aspects: [{ code: 'A' }, { code: 'B' }], rubric: rubric,
        scores: scoresFor([['T1', 'R1', 7], ['T1', 'R2', 3], ['T2', 'R1', 6], ['T2', 'R2', 4]]),
        awards: [{ code: 'G', mappings: [{ type: 'ASPEK', code: 'A' }, { type: 'ASPEK', code: 'B' }] }],
        tieBreakers: [{ type: 'ASPEK', code: 'A' }]
      });
      const rankings = result.gelar[0].rankings;
      return rankings[0].teamId === 'T1' && rankings[0].rank === 1 &&
        rankings[1].teamId === 'T2' && rankings[1].rank === 2 &&
        !Object.prototype.hasOwnProperty.call(rankings[0], 'tieBreakNumbers') &&
        !Object.prototype.hasOwnProperty.call(result, 'totalPerAspek') &&
        !Object.prototype.hasOwnProperty.call(result, 'totalPerJuri');
    });
    verify('9. Seri tiga tim mengikuti prioritas Tie-Breaker bertingkat', function () {
      const result = calculateChampionship({
        teams: [{ teamId: 'T1' }, { teamId: 'T2' }, { teamId: 'T3' }],
        aspects: [{ code: 'A' }, { code: 'B' }, { code: 'C' }], rubric: rubric,
        scores: scoresFor([
          ['T1', 'R1', 5], ['T1', 'R2', 1], ['T1', 'R3', 4],
          ['T2', 'R1', 5], ['T2', 'R2', 3], ['T2', 'R3', 2],
          ['T3', 'R1', 4], ['T3', 'R2', 4], ['T3', 'R3', 2]
        ]),
        awards: [{ code: 'G', mappings: [
          { type: 'ASPEK', code: 'A' }, { type: 'ASPEK', code: 'B' }, { type: 'ASPEK', code: 'C' }
        ] }],
        tieBreakers: [{ type: 'ASPEK', code: 'A' }, { type: 'ASPEK', code: 'B' }]
      });
      return result.gelar[0].rankings.map(function (row) { return row.teamId + ':' + row.rank; }).join(',') === 'T2:1,T1:2,T3:3';
    });
    verify('10. DQ tidak mendapat peringkat, tetapi skor mentah tetap ada', function () {
      const result = calculateChampionship({
        teams: [{ teamId: 'T1' }, { teamId: 'T2', status: 'DQ' }],
        aspects: [{ code: 'A' }], rubric: rubric,
        scores: scoresFor([['T1', 'R1', 2], ['T2', 'R1', 100]]),
        awards: [{ code: 'G', mappings: [{ type: 'ASPEK', code: 'A' }] }]
      });
      const rankings = result.gelar[0].rankings;
      return rankings[0].teamId === 'T1' && rankings[0].rank === 1 &&
        rankings[1].teamId === 'T2' && rankings[1].rank === null &&
        rankings[1].score === 100 && rankings[1].isWinner === false;
    });
    verify('11. Denda stopwatch 9:40 dikurangi 50 poin pada batas 9:30', function () {
      const settings = {
        maxSeconds: 570, overtimeRate: 5, overtimeUnit: 'DETIK',
        rounding: 'TEPAT', timePenaltyRealm: 'PERINGKAT',
        minimumRule: 'NONAKTIF'
      };
      return calculateEventPenalties({ durationSeconds: 580, time: settings }).peringkat === 50 &&
        calculateEventPenalties({ durationSeconds: 570, time: settings }).peringkat === 0;
    });
    verify('12. Satu menit lebih pada tarif 10 poin per menit dikurangi 10 poin', function () {
      const result = calculateEventPenalties({
        durationSeconds: 630,
        time: {
          maxSeconds: 570, overtimeRate: 10, overtimeUnit: 'MENIT',
          rounding: 'TEPAT', timePenaltyRealm: 'PERINGKAT'
        }
      });
      return result.peringkat === 10;
    });
    verify('13. Penalti manual dikalikan jumlah dan DQ menandai tim', function () {
      const result = calculateEventPenalties({
        durationSeconds: 570,
        time: { maxSeconds: 570, overtimeRate: 0, overtimeUnit: 'DETIK', rounding: 'TEPAT' },
        penalties: [
          { code: 'P1', type: 'UMUM', points: 10, unit: 'ORANG' },
          { code: 'P2', type: 'PERINGKAT', disqualification: true }
        ],
        quantities: { P1: 3, P2: 1 }
      });
      return result.umum === 30 && result.disqualified;
    });
    verify('14. Batas nilai bawah minimum diterapkan pada ranah yang dipilih', function () {
      const result = calculateChampionship({
        teams: [{ teamId: 'T1', scoreCaps: { PERINGKAT: 50 } }],
        aspects: [{ code: 'A' }], rubric: rubric,
        scores: scoresFor([['T1', 'R1', 80]]),
        awards: [{ code: 'G', penalty: 'PERINGKAT', mappings: [{ type: 'ASPEK', code: 'A' }] }]
      });
      return result.gelar[0].rankings[0].score === 80 &&
        result.gelar[0].rankings[0].rankedScore === 50 &&
        result.gelar[0].rankings[0].netScore === 50;
    });
    verify('15. Pembulatan naik mengenakan satu unit penuh untuk kelebihan parsial', function () {
      const result = calculateEventPenalties({
        durationSeconds: 571,
        time: {
          maxSeconds: 570, overtimeRate: 10, overtimeUnit: 'MENIT',
          rounding: 'NAIK', timePenaltyRealm: 'PERINGKAT'
        }
      });
      return result.peringkat === 10;
    });
    verify('16. Aturan minimum nonaktif tidak memotong nilai', function () {
      const result = calculateEventPenalties({
        durationSeconds: 500,
        time: {
          maxSeconds: 570, overtimeRate: 5, overtimeUnit: 'DETIK',
          rounding: 'TEPAT', minSeconds: 540, minimumRule: 'NONAKTIF'
        }
      });
      return result.peringkat === 0 && result.belowMinimum === 0;
    });
    verify('17. Favorit memakai angka manual dan seri akhir nomor terkecil menang', function () {
      const result = calculateChampionship({
        teams: [{ teamId: '10' }, { teamId: '2' }, { teamId: '3' }],
        awards: [{
          code: 'JUARA-FAVORIT', manualInput: true,
          manualScores: { '10': 8, '2': 8 }, mappings: [], tieBreakers: []
        }],
        finalTieBreakRule: 'NO_TAMPIL_TERKECIL'
      });
      const rows = result.gelar[0].rankings;
      return rows[0].teamId === '2' && rows[0].rank === 1 &&
        rows[1].teamId === '10' && rows[1].rank === 2 &&
        rows[2].status === 'BELUM' && rows[2].rank === null;
    });
    verify('18. Aturan seri akhir dapat mempertahankan peringkat seri', function () {
      const result = calculateChampionship({
        teams: [{ teamId: '2' }, { teamId: '1' }],
        aspects: [{ code: 'A' }], rubric: rubric,
        scores: scoresFor([['1', 'R1', 5], ['2', 'R1', 5]]),
        awards: [{ code: 'G', mappings: [{ type: 'ASPEK', code: 'A' }], tieBreakers: [] }],
        finalTieBreakRule: 'TETAP_SERI'
      });
      return result.gelar[0].rankings[0].rank === 1 &&
        result.gelar[0].rankings[1].rank === 1;
    });
    return results;
  }

  global.RekapHitung = {
    agregasiJuri: JURY_AGGREGATION,
    perlakuanDQ: DQ_POLICY,
    totalPerJuri: totalPerJuri,
    totalPerAspek: totalPerAspek,
    totalPenalti: totalPenalti,
    hitungPenalti: calculateEventPenalties,
    hitung: calculateChampionship,
    ujiGoldenPaskaraksa: verifyGoldenPaskaraksa,
    runTests: runCalculationTests
  };

  function printSheet(htmlNode, options) {
    if (!htmlNode || typeof htmlNode.outerHTML !== 'string') {
      throw new Error('Konten cetak tidak valid.');
    }
    const opts = options || {};
    const paper = opts.paper || 'A4';
    if (paper !== 'F4' && paper !== 'A4') throw new Error('Ukuran kertas harus F4 atau A4.');
    const dimensions = paper === 'F4' ? '215mm 330mm' : '210mm 297mm';
    const popup = global.open('', '_blank');
    if (!popup) throw new Error('Jendela cetak diblokir. Izinkan pop-up lalu coba lagi.');
    popup.opener = null;
    const logo = opts.logoUrl
      ? '<img class="print-logo" src="' + esc(opts.logoUrl) + '" alt="Logo Penyelenggara">'
      : '';
    const markers = opts.markers
      ? '<div class="print-corners" aria-hidden="true"><span class="print-corner top-left"></span>' +
        '<span class="print-corner top-right"></span><span class="print-corner bottom-left"></span>' +
        '<span class="print-corner bottom-right"></span></div>'
      : '';
    popup.document.open();
    popup.document.write('<!doctype html><html lang="id"><head><meta charset="utf-8">' +
      '<title>Lembar Penilaian</title><style>' +
      '@page{size:' + dimensions + ';margin:12mm}' +
      'html,body{background:#fff;color:#0D1B2A;font-family:Arial,sans-serif;font-size:10pt}' +
      'body{margin:0}.print-header{display:flex;align-items:center;gap:12px;border-bottom:1px solid #0D1B2A;padding-bottom:8px;margin-bottom:12px}' +
      '.print-logo{width:48px;height:48px;object-fit:contain}.print-header h1{font-size:15pt;margin:0}.print-header p{margin:3px 0 0}' +
      'table{width:100%;border-collapse:collapse}th,td{border:.5pt solid #0D1B2A;padding:5px;text-align:left}' +
      'th{background:#fff;color:#0D1B2A}*{box-sizing:border-box}' +
      '.print-corner{position:fixed;width:8mm;height:8mm;background:#000;print-color-adjust:exact;-webkit-print-color-adjust:exact}' +
      '.print-corner.top-left{top:-8mm;left:-8mm}.print-corner.top-right{top:-8mm;right:-8mm}' +
      '.print-corner.bottom-left{bottom:-8mm;left:-8mm}.print-corner.bottom-right{bottom:-8mm;right:-8mm}' +
      '</style></head><body><header class="print-header">' + logo +
      '<div><h1>Rekap Andalan</h1><p>' + esc(opts.eventName || '') + '</p></div></header>' +
      htmlNode.outerHTML + markers + '</body></html>');
    popup.document.close();
    const waitImages = Array.from(popup.document.images).map(function (image) {
      if (image.complete) return Promise.resolve();
      return new Promise(function (resolve) {
        let settled = false;
        const finish = function () {
          if (settled) return;
          settled = true;
          global.clearTimeout(timeout);
          resolve();
        };
        const timeout = global.setTimeout(finish, 2000);
        image.addEventListener('load', finish, { once: true });
        image.addEventListener('error', finish, { once: true });
      });
    });
    Promise.all(waitImages).then(function () {
      global.setTimeout(function () {
        popup.focus();
        popup.print();
      }, 100);
    });
    return popup;
  }

  global.printSheet = printSheet;
  global.RekapTabSetting = {
    init: function (panel, ctx) {
      if (!panel) return;
      const safeCtx = ctx || {};
      const active = Array.isArray(safeCtx.activeJenjangList) ? safeCtx.activeJenjangList : [];
      const jenjang = active.indexOf(safeCtx.jenjang) !== -1 ? safeCtx.jenjang : (active[0] || '');
      render(panel, safeCtx);
      bind(panel, safeCtx, jenjang);
    },
    printSheet: printSheet
  };
})(window);

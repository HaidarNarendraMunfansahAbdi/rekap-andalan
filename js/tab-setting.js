// Tab 3A: kanvas aspek, rubrik, penalti, waktu, impor, salin template, dan cetak.
(function (global) {
  'use strict';

  const TIME_CONFIG_CODE = '__KONFIGURASI_WAKTU__';
  const DEFAULT_MAX_SECONDS = 480;
  const DEFAULT_OVERTIME_RATE = 0;
  const TARGET_BUDGET = 100;
  const JURY_AGGREGATION = 'JUMLAH';
  const DQ_POLICY = 'KELUARKAN';
  const JENJANG = (global.RekapConfig && global.RekapConfig.JENJANG_LIST) ||
    ['SD/MI', 'SMP/MTs', 'SMA/SMK/MA', 'Purna/Umum'];
  const BUTTON_COLORS = ['#991B1B', '#B45309', '#D97706', '#2563EB', '#0F766E', '#047857', '#065F46', '#064E3B', '#052E16'];
  const drafts = Object.create(null);
  const championshipDrafts = Object.create(null);
  const activeSubTabs = Object.create(null);
  const DEFAULT_AWARDS = [
    ['JUARA-UTAMA', 'Utama'],
    ['JUARA-HARAPAN', 'Harapan'],
    ['JUARA-MADYA', 'Madya'],
    ['JUARA-BINA', 'Bina'],
    ['JUARA-UMUM', 'Juara Umum'],
    ['BEST-KATEGORI', 'Best Kategori'],
    ['BEST-SUB-MATERI', 'Best Sub-Materi'],
    ['JUARA-FAVORIT', 'Juara Favorit']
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

    const aspectRows = rowsOf(ctx, 'Aspek_Penilaian').filter(function (row) {
      return String(row[3] || '').trim() === jenjang && String(row[0] || '').trim();
    });
    const aspects = aspectRows.map(function (row) {
      return {
        code: String(row[0] || '').trim(),
        name: String(row[1] || '').trim(),
        weight: numeric(row[2], 0),
        order: numeric(row[4], 0),
        type: String(row[5] || '').toUpperCase() === 'MANUAL' ? 'MANUAL' : 'TOMBOL',
        columns: Math.min(9, Math.max(5, Math.round(numeric(row[6], 5)))),
        autoStep: parseBoolean(row[7])
      };
    }).sort(function (a, b) { return a.order - b.order; });

    const rubric = rowsOf(ctx, 'Rubrik_Aba_Aba').filter(function (row) {
      return String(row[3] || '').trim() === jenjang && String(row[0] || '').trim();
    }).map(function (row) {
      return {
        code: String(row[0] || '').trim(),
        name: String(row[1] || '').trim(),
        category: String(row[2] || 'Utama').trim(),
        aspectCode: String(row[4] || '').trim(),
        maxScore: numeric(row[5], 0),
        order: numeric(row[6], 0),
        note: String(row[7] || '').trim()
      };
    }).sort(function (a, b) { return a.order - b.order; });

    const penaltyRows = rowsOf(ctx, 'Waktu_Penalti');
    const timeConfig = penaltyRows.filter(function (row) {
      return String(row[0] || '').trim() === TIME_CONFIG_CODE;
    })[0];
    const penalties = penaltyRows.filter(function (row) {
      return String(row[0] || '').trim() && String(row[0] || '').trim() !== TIME_CONFIG_CODE;
    }).map(function (row) {
      return {
        code: String(row[0] || '').trim(),
        name: String(row[1] || '').trim(),
        type: parsePenaltyType(row[2]),
        points: numeric(row[3], 0),
        interval: numeric(row[4], 0),
        note: String(row[5] || '').trim()
      };
    });

    const overview = (ctx.state && ctx.state.overview) || {};
    const countKey = 'Jumlah_Juri_' + gradeKey(jenjang);
    drafts[key] = {
      aspects: aspects,
      rubric: rubric,
      penalties: penalties,
      maxSeconds: timeConfig
        ? numeric(timeConfig[4], numeric(overview.Durasi_Target_Detik, DEFAULT_MAX_SECONDS))
        : numeric(overview.Durasi_Target_Detik, DEFAULT_MAX_SECONDS),
      overtimeRate: timeConfig ? numeric(timeConfig[3], DEFAULT_OVERTIME_RATE) : DEFAULT_OVERTIME_RATE,
      juryCount: Math.max(1, Math.round(numeric(overview[countKey], numeric(overview.Jumlah_Juri, 3)))),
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
      championshipDrafts[key] = {
        awards: DEFAULT_AWARDS.map(function (item, index) {
          return {
            code: item[0],
            name: item[1],
            winners: 1,
            penalty: 'TANPA_POTONGAN',
            mappings: [],
            mcOrder: index + 1
          };
        }),
        tieBreakers: [],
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
          mcOrder: Math.max(1, Math.round(numeric(row[5], index + 1)))
        };
      }).sort(function (a, b) { return a.mcOrder - b.mcOrder; });
      championshipDrafts[key] = {
        awards: awards,
        tieBreakers: readArray(rows[0][8], 'Prioritas Tie-Breaker'),
        dirty: false
      };
    } catch (error) {
      championshipDrafts[key] = {
        awards: [],
        tieBreakers: [],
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

  function renderAspectCard(aspect, index, total) {
    const isButton = aspect.type === 'TOMBOL';
    const columnCount = Math.min(9, Math.max(5, Number(aspect.columns) || 5));
    const preview = isButton
      ? '<div class="setting-score-preview" style="grid-template-columns:repeat(' + columnCount + ',minmax(34px,1fr))">' +
        Array.from({ length: columnCount }, function (_, scoreIndex) {
          return '<button type="button" class="setting-score-card" style="background:' +
            BUTTON_COLORS[scoreIndex] + '">' + (scoreIndex + 1) + '</button>';
        }).join('') + '</div>'
      : '<label class="field setting-manual-preview"><span>Contoh Vote Like IG</span>' +
        '<input type="text" inputmode="numeric" class="input setting-manual-number" placeholder="Contoh: 1.250"></label>';

    return '<article class="card setting-aspect" data-aspect-index="' + index + '">' +
      '<div class="setting-row-heading"><h3>Aspek ' + (index + 1) + '</h3><span class="badge badge-steel">' +
        esc(aspect.code) + '</span><div class="setting-order-controls">' +
        '<button type="button" class="btn btn-sm btn-outline" data-aspect-move="-1" aria-label="Pindah aspek ke atas"' +
          (index === 0 ? ' disabled' : '') + '>Naik</button>' +
        '<button type="button" class="btn btn-sm btn-outline" data-aspect-move="1" aria-label="Pindah aspek ke bawah"' +
          (index === total - 1 ? ' disabled' : '') + '>Turun</button>' +
        '<button type="button" class="btn btn-sm btn-outline" data-aspect-delete>Hapus</button>' +
        '</div></div>' +
      '<div class="setting-aspect-fields">' +
        '<label class="field"><span>Nama Aspek</span><input class="input setting-aspect-name" value="' + esc(aspect.name) + '" required></label>' +
        '<label class="field"><span>Bobot (%)</span><input class="input setting-aspect-weight" type="number" min="0" max="100" step="0.01" value="' + esc(aspect.weight) + '" required></label>' +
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
      '</div>' + preview +
    '</article>';
  }

  function renderRubricRows(rubric, aspects) {
    if (!rubric.length) return '<tr><td colspan="7" class="setting-empty">Belum ada butir aba-aba.</td></tr>';
    return rubric.map(function (item, index) {
      return '<tr data-rubric-index="' + index + '">' +
        '<td>' + (index + 1) + '</td>' +
        '<td><input class="input setting-rubric-category" value="' + esc(item.category) + '" aria-label="Kategori butir ' + (index + 1) + '"></td>' +
        '<td><input class="input setting-rubric-name" value="' + esc(item.name) + '" aria-label="Nama aba-aba ' + (index + 1) + '" required></td>' +
        '<td><select class="input setting-rubric-aspect" aria-label="Aspek aba-aba ' + (index + 1) + '">' +
          aspectOptions(aspects, item.aspectCode) + '</select></td>' +
        '<td><input class="input setting-rubric-max" type="number" min="0.01" step="0.01" value="' + esc(item.maxScore) + '" aria-label="Nilai maksimal ' + (index + 1) + '" required></td>' +
        '<td><input class="input setting-rubric-note" value="' + esc(item.note) + '" aria-label="Keterangan ' + (index + 1) + '"></td>' +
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
          '<td><input class="input setting-penalty-name" value="' + esc(item.name) + '" aria-label="Nama penalti"></td>' +
          '<td><input class="input setting-penalty-points" type="number" min="0" step="0.01" value="' + esc(item.points) + '" aria-label="Poin pengurang"></td>' +
          '<td><input class="input setting-penalty-interval" type="number" min="0" step="1" value="' + esc(item.interval) + '" aria-label="Interval detik"></td>' +
          '<td><input class="input setting-penalty-note" value="' + esc(item.note) + '" aria-label="Keterangan penalti"></td>' +
          '<td><button type="button" class="btn btn-sm btn-outline" data-penalty-delete>Hapus</button></td>' +
        '</tr>'
        : '';
    }).join('');
    return rows || '<tr><td colspan="6" class="setting-empty">Belum ada ' +
      (type === 'PERINGKAT' ? 'Penalti Peringkat' : 'Penalti Umum') + '.</td></tr>';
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
    const total = draft.aspects.reduce(function (sum, aspect) { return sum + numeric(aspect.weight, 0); }, 0);
    const difference = Number((TARGET_BUDGET - total).toFixed(2));
    const diffClass = difference === 0 ? 'badge-emerald' : 'badge-coral';

    panel.innerHTML = '<div class="setting-root">' +
      '<section class="card setting-heading">' +
        '<div><span class="badge badge-steel">Sub-Tab 3A</span><h2>Form Nilai Lomba — ' + esc(jenjang) + '</h2>' +
          '<p class="hint">Atur aspek, butir aba-aba, jumlah juri, waktu, dan penalti untuk jenjang ini.</p></div>' +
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
        '<span><b>Target Pagu</b><strong>' + TARGET_BUDGET + '%</strong></span>' +
        '<span><b>Total Terpakai</b><strong id="setting-budget-total">' + total.toFixed(2) + '%</strong></span>' +
        '<span><b>SELISIH</b><strong id="setting-budget-difference" class="badge ' + diffClass + '">' + difference.toFixed(2) + '%</strong></span>' +
      '</section>' +
      '<section class="card">' +
        '<div class="card-title"><h3>Aspek Penilaian</h3><button type="button" class="btn btn-sm btn-outline" id="setting-add-aspect">Tambah Aspek</button></div>' +
        '<div id="setting-aspect-list">' + (draft.aspects.length
          ? draft.aspects.map(function (aspect, index) { return renderAspectCard(aspect, index, draft.aspects.length); }).join('')
          : '<p class="setting-empty" id="setting-no-aspects">Belum ada aspek. Tambahkan aspek untuk mulai menyusun form.</p>') + '</div>' +
      '</section>' +
      '<section class="card">' +
        '<div class="card-title"><h3>Butir Aba-Aba</h3><div class="flex-gap">' +
          '<label class="btn btn-outline btn-sm setting-import-label">Impor Excel/CSV' +
            '<input type="file" id="setting-import" accept=".xlsx,.xls,.csv" hidden></label>' +
          '<button type="button" class="btn btn-sm btn-outline" id="setting-add-rubric">Tambah Butir</button>' +
        '</div></div>' +
        '<p class="hint">Kolom A: angka atau SUB / END / TOTAL; B: nama aba-aba/kategori; C: kode aspek (opsional); D: nilai maksimal; E: keterangan. Berkas tidak boleh memakai merged cells.</p>' +
        '<div class="table-wrap setting-rubric-wrap"><table class="tbl setting-rubric-table">' +
          '<thead><tr><th>No.</th><th>Kategori</th><th>Nama Aba-Aba</th><th>Aspek</th><th>Nilai Maks.</th><th>Keterangan</th><th>Urutan/Aksi</th></tr></thead>' +
          '<tbody id="setting-rubric-body">' + renderRubricRows(draft.rubric, draft.aspects) + '</tbody>' +
        '</table></div>' +
      '</section>' +
      '<section class="card">' +
        '<div class="card-title"><h3>Juri dan Pengaturan Waktu</h3></div>' +
        '<div class="setting-time-fields">' +
          '<label class="field"><span>Jumlah Juri pada Jenjang Ini</span><input type="number" class="input" id="setting-jury-count" min="1" max="99" step="1" value="' + esc(draft.juryCount) + '" required></label>' +
          '<label class="field"><span>Batas Waktu Tampil Maksimal (detik)</span><input type="number" class="input" id="setting-max-seconds" min="1" step="1" value="' + esc(draft.maxSeconds) + '" required></label>' +
          '<label class="field"><span>Tarif Denda per Detik Lebih (poin)</span><input type="number" class="input" id="setting-overtime-rate" min="0" step="0.01" value="' + esc(draft.overtimeRate) + '" required></label>' +
        '</div>' +
      '</section>' +
      '<section class="card">' +
        '<div class="card-title"><h3>Penalti Peringkat</h3><button type="button" class="btn btn-sm btn-outline" data-penalty-add="PERINGKAT">Tambah Penalti Peringkat</button></div>' +
        '<div class="table-wrap"><table class="tbl"><thead><tr><th>Kode</th><th>Nama</th><th>Poin Pengurang</th><th>Interval Detik</th><th>Keterangan</th><th>Aksi</th></tr></thead><tbody id="setting-penalty-rank">' + renderPenaltyRows(draft.penalties, 'PERINGKAT') + '</tbody></table></div>' +
      '</section>' +
      '<section class="card">' +
        '<div class="card-title"><h3>Penalti Umum</h3><button type="button" class="btn btn-sm btn-outline" data-penalty-add="UMUM">Tambah Penalti Umum</button></div>' +
        '<div class="table-wrap"><table class="tbl"><thead><tr><th>Kode</th><th>Nama</th><th>Poin Pengurang</th><th>Interval Detik</th><th>Keterangan</th><th>Aksi</th></tr></thead><tbody id="setting-penalty-general">' + renderPenaltyRows(draft.penalties, 'UMUM') + '</tbody></table></div>' +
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
    if (selector.type === 'ASPEK') {
    const aspect = sources.aspects.find(function (row) { return String(row[0]) === selector.code; });
    return aspect ? 'Aspek: ' + String(aspect[1] || aspect[0]) : 'Aspek: ' + selector.code;
    }
    const item = sources.rubric.find(function (row) { return String(row[0]) === selector.code; });
    return item ? 'Sub-materi: ' + String(item[1] || item[0]) : 'Sub-materi: ' + selector.code;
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
    })).join('');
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
    '<section class="card championship-policy"><b>Aturan mesin hitung:</b> skor antarjuri dijumlahkan. Peserta DQ dikeluarkan dari peringkat dan gelar; nilai mentah tetap tersedia untuk audit.</section>' +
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
              '<option value="UMUM"' + (award.penalty === 'UMUM' ? ' selected' : '') + '>Penalti Umum</option>' +
            '</select></label>' +
          '</div>' +
          '<fieldset class="championship-mappings"><legend>Sumber nilai gelar</legend>' +
            renderAwardMappings(ctx, jenjang, award) +
          '</fieldset>' +
        '</article>';
      }).join('') + '</div>' +
    '</section>' +
    '<section class="card">' +
      '<div class="card-title"><h3>Prioritas Tie-Breaker</h3></div>' +
      '<p class="hint">Kriteria dibaca dari atas ke bawah. Nilai bantu hanya dipakai internal untuk menentukan peringkat.</p>' +
      '<ol class="championship-tie-list">' + draft.tieBreakers.map(function (item, index) {
        return '<li data-tie-index="' + index + '" data-tie-key="' + esc(item.type + '|' + item.code) + '">' +
          '<span>' + (index + 1) + '. ' + esc(sourceLabel(ctx, jenjang, item)) + '</span><div class="setting-order-controls">' +
            '<button type="button" class="btn btn-sm btn-outline" data-tie-move="-1" aria-label="Naikkan prioritas"' + (index === 0 ? ' disabled' : '') + '>Naik</button>' +
            '<button type="button" class="btn btn-sm btn-outline" data-tie-move="1" aria-label="Turunkan prioritas"' + (index === draft.tieBreakers.length - 1 ? ' disabled' : '') + '>Turun</button>' +
            '<button type="button" class="btn btn-sm btn-outline" data-tie-delete>Hapus</button>' +
          '</div></li>';
      }).join('') + (draft.tieBreakers.length ? '' : '<li class="setting-empty">Belum ada prioritas Tie-Breaker. Tim dengan skor sama akan tetap berbagi peringkat.</li>') + '</ol>' +
      '<div class="championship-tie-add"><label class="field"><span>Tambah kriteria</span><select class="input" id="championship-tie-option">' +
        tieOptions + '</select></label><button type="button" class="btn btn-outline" data-tie-add' + (tieOptions ? '' : ' disabled') + '>Tambah Tie-Breaker</button></div>' +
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
    panel.innerHTML = '<nav class="setting-subtabs" aria-label="Sub-tab pengaturan">' +
    '<button type="button" class="btn btn-sm ' + (active === 'form' ? 'btn-navy' : 'btn-outline') + '" data-setting-subtab="form">3A Form Nilai Lomba</button>' +
    '<button type="button" class="btn btn-sm ' + (active === 'championship' ? 'btn-navy' : 'btn-outline') + '" data-setting-subtab="championship">3B Pengaturan Kejuaraan</button>' +
    '</nav><div class="setting-subtab-content"></div>';
    const content = panel.querySelector('.setting-subtab-content');
    if (active === 'championship') renderChampionship(content, ctx, jenjang);
    else renderFormContent(content, ctx);
  }

  function updateBudget(panel) {
    const weights = Array.from(panel.querySelectorAll('.setting-aspect-weight')).map(function (input) {
      return numeric(input.value, 0);
    });
    const total = Number(weights.reduce(function (sum, weight) { return sum + weight; }, 0).toFixed(2));
    const difference = Number((TARGET_BUDGET - total).toFixed(2));
    const totalNode = panel.querySelector('#setting-budget-total');
    const differenceNode = panel.querySelector('#setting-budget-difference');
    if (totalNode) totalNode.textContent = total.toFixed(2) + '%';
    if (differenceNode) {
      differenceNode.textContent = difference.toFixed(2) + '%';
      differenceNode.classList.toggle('badge-emerald', difference === 0);
      differenceNode.classList.toggle('badge-coral', difference !== 0);
    }
  }

  function collectDraft(panel, draft) {
    draft.aspects = Array.from(panel.querySelectorAll('.setting-aspect')).map(function (node, index) {
      const previous = draft.aspects[Number(node.getAttribute('data-aspect-index'))] || {};
      const type = node.querySelector('.setting-aspect-type').value;
      return {
        code: previous.code || '',
        name: node.querySelector('.setting-aspect-name').value.trim(),
        weight: numeric(node.querySelector('.setting-aspect-weight').value, NaN),
        order: index + 1,
        type: type,
        columns: type === 'TOMBOL' ? Number(node.querySelector('.setting-aspect-columns').value) : 5,
        autoStep: type === 'TOMBOL' && node.querySelector('.setting-aspect-autostep').checked
      };
    });
    draft.rubric = Array.from(panel.querySelectorAll('[data-rubric-index]')).map(function (node, index) {
      const previous = draft.rubric[Number(node.getAttribute('data-rubric-index'))] || {};
      return {
        code: previous.code || '',
        name: node.querySelector('.setting-rubric-name').value.trim(),
        category: node.querySelector('.setting-rubric-category').value.trim() || 'Utama',
        aspectCode: node.querySelector('.setting-rubric-aspect').value,
        maxScore: numeric(node.querySelector('.setting-rubric-max').value, NaN),
        order: index + 1,
        note: node.querySelector('.setting-rubric-note').value.trim()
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
        interval: numeric(node.querySelector('.setting-penalty-interval').value, NaN),
        note: node.querySelector('.setting-penalty-note').value.trim()
      };
    });
    draft.penalties = collectedPenalties.filter(Boolean);
    draft.juryCount = Number(panel.querySelector('#setting-jury-count').value);
    draft.maxSeconds = Number(panel.querySelector('#setting-max-seconds').value);
    draft.overtimeRate = numeric(panel.querySelector('#setting-overtime-rate').value, NaN);
    draft.dirty = true;
    const state = panel.querySelector('#setting-draft-state');
    if (state) state.textContent = 'Ada perubahan yang belum disimpan.';
    updateBudget(panel);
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

  function parseImportedRubric(workbook, aspectCodes, startingOrder) {
    const errors = [];
    const imported = [];
    let currentCategory = 'Utama';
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
    matrix.forEach(function (row, index) {
      const line = index + 1;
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
        errors.push('Baris ' + line + ': kolom A harus berisi angka, ANGKA, SUB, END, atau TOTAL.');
        return;
      }
      const name = String(row[1] == null ? '' : row[1]).trim();
      const aspectCode = String(row[2] == null ? '' : row[2]).trim() || defaultAspect;
      const maxScore = normalizeImportedNumber(row[3]);
      if (!name) errors.push('Baris ' + line + ': nama aba-aba wajib diisi di kolom B.');
      if (!aspectCode || aspectCodes.indexOf(aspectCode) === -1) {
        errors.push('Baris ' + line + ': kode aspek "' + (aspectCode || '-') + '" tidak ada pada jenjang ini.');
      }
      if (!Number.isFinite(maxScore) || maxScore <= 0) {
        errors.push('Baris ' + line + ': nilai maksimal di kolom D harus lebih besar dari 0.');
      }
      if (!name || !aspectCode || aspectCodes.indexOf(aspectCode) === -1 ||
          !Number.isFinite(maxScore) || maxScore <= 0) return;
      imported.push({
        code: '',
        name: name,
        category: currentCategory,
        aspectCode: aspectCode,
        maxScore: maxScore,
        order: startingOrder + imported.length,
        note: String(row[4] == null ? '' : row[4]).trim()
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
      const codes = draft.aspects.map(function (aspect) { return aspect.code; });
      const result = parseImportedRubric(workbook, codes, draft.rubric.length + 1);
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
    });
    const penaltyUsed = Object.create(null);
    draft.penalties.forEach(function (penalty, index) {
      const label = 'Penalti ' + (index + 1);
      if (!penalty.code || !penalty.name) errors.push(label + ': kode dan nama wajib diisi.');
      if (penalty.code.toUpperCase() === TIME_CONFIG_CODE) errors.push(label + ': kode dicadangkan untuk konfigurasi waktu.');
      const key = penalty.code.toLowerCase();
      if (!/^[a-z0-9._-]{1,60}$/i.test(penalty.code)) errors.push(label + ': kode penalti tidak valid.');
      if (key && penaltyUsed[key]) errors.push(label + ': kode penalti duplikat.');
      if (key) penaltyUsed[key] = true;
      if (!Number.isFinite(penalty.points) || penalty.points < 0) errors.push(label + ': poin pengurang tidak boleh negatif.');
      if (!Number.isInteger(penalty.interval) || penalty.interval < 0) errors.push(label + ': interval detik harus bilangan bulat nol atau lebih.');
    });
    if (!Number.isInteger(draft.juryCount) || draft.juryCount < 1 || draft.juryCount > 99) {
      errors.push('Jumlah juri harus bilangan bulat antara 1 sampai 99.');
    }
    if (!Number.isInteger(draft.maxSeconds) || draft.maxSeconds < 1) {
      errors.push('Batas waktu maksimal harus berupa bilangan bulat minimal 1 detik.');
    }
    if (!Number.isFinite(draft.overtimeRate) || draft.overtimeRate < 0) {
      errors.push('Tarif denda per detik tidak boleh negatif.');
    }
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
        juryCount: draft.juryCount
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
        mcOrder: index + 1
      };
    });
    draft.tieBreakers = Array.from(panel.querySelectorAll('[data-tie-index]')).map(function (node) {
      const parts = String(node.getAttribute('data-tie-key') || '').split('|');
      return { type: parts[0] || '', code: parts.slice(1).join('|') };
    });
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
      if (!award.mappings.length) errors.push(label + ': pilih minimal satu sumber nilai.');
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
    });
    const usedTieBreakers = Object.create(null);
    draft.tieBreakers.forEach(function (item, index) {
      const key = item.type + ':' + item.code;
      if ((item.type === 'ASPEK' && !aspectMap[item.code]) ||
          (item.type === 'BUTIR' && !Object.prototype.hasOwnProperty.call(rubricMap, item.code))) {
        errors.push('Tie-Breaker ' + (index + 1) + ': sumber nilai tidak ditemukan pada jenjang aktif.');
      }
      if (usedTieBreakers[key]) errors.push('Tie-Breaker "' + item.code + '" duplikat.');
      usedTieBreakers[key] = true;
    });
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
        tieBreakers: draft.tieBreakers,
        basisHitung: JURY_AGGREGATION,
        perlakuanDQ: DQ_POLICY
      });
      if (!result || !result.ok) {
        await alertBox(false, (result && result.error) || 'Pengaturan Kejuaraan gagal disimpan.');
        return;
      }
      delete championshipDrafts[eventKey(ctx, jenjang)];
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
          event.target.classList.contains('championship-award-winners')) {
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
          event.target.classList.contains('championship-award-winners')) {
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
      const value = panel.querySelector('#championship-tie-option').value;
      const parts = value.split('|');
      const selector = { type: parts[0], code: parts.slice(1).join('|') };
      if (selector.type && selector.code && !draft.tieBreakers.some(function (item) {
        return item.type === selector.type && item.code === selector.code;
      })) draft.tieBreakers.push(selector);
      else if (!selector.type || !selector.code) return;
    } else if (button.hasAttribute('data-tie-delete')) {
      collectChampionshipDraft(panel, draft);
      const index = Number(button.closest('[data-tie-index]').getAttribute('data-tie-index'));
      draft.tieBreakers.splice(index, 1);
    } else if (button.hasAttribute('data-tie-move')) {
      collectChampionshipDraft(panel, draft);
      const index = Number(button.closest('[data-tie-index]').getAttribute('data-tie-index'));
      moveItem(draft.tieBreakers, index, Number(button.getAttribute('data-tie-move')));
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
          event.target.id === 'setting-paper' || event.target.id === 'setting-import') return;
      if (event.target.classList.contains('setting-manual-number')) {
        const digits = event.target.value.replace(/\D/g, '');
        event.target.value = digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
        return;
      }
      collectDraft(panel, draft);
    };

    panel.onchange = function (event) {
      if (event.target.id === 'setting-copy-event' || event.target.id === 'setting-copy-grade' ||
          event.target.id === 'setting-paper' || event.target.id === 'setting-import' ||
          event.target.classList.contains('setting-manual-number')) return;
      if (event.target.classList.contains('setting-aspect-type')) {
        collectDraft(panel, draft);
        renderAfterDraftMutation(panel, ctx, jenjang, draft);
        return;
      }
      collectDraft(panel, draft);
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
          if (!draft.aspects.some(function (aspect) { return aspect.code === item.aspectCode; })) item.aspectCode = draft.aspects[0] ? draft.aspects[0].code : '';
        });
      } else if (button.hasAttribute('data-aspect-move')) {
        moveItem(draft.aspects, index, Number(button.getAttribute('data-aspect-move')));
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
        autoStep: false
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
      draft.rubric.push({
        code: createCode('ABA', used),
        name: '',
        category: 'Utama',
        aspectCode: draft.aspects[0] ? draft.aspects[0].code : '',
        maxScore: 1,
        order: draft.rubric.length + 1,
        note: ''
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
          interval: 0,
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
    const tieBreakers = Array.isArray(data.tieBreakers) ? data.tieBreakers : [];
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
      throw new Error('Kriteria nilai "' + code + '" tidak dikenal.');
    };

    const results = awards.map(function (award) {
      const mappings = Array.isArray(award.mappings) ? award.mappings : [];
      const mappedAspects = Object.create(null);
      mappings.forEach(function (item) {
        if (String(item.type).toUpperCase() === 'ASPEK') mappedAspects[String(item.code)] = true;
      });
      const penaltyMode = String(award.penalty || 'TANPA_POTONGAN').toUpperCase();
      if (['TANPA_POTONGAN', 'PERINGKAT', 'UMUM'].indexOf(penaltyMode) === -1) {
        throw new Error('Aturan penalti gelar "' + (award.name || award.code || '') + '" tidak valid.');
      }
      const records = teams.map(function (team) {
        const teamId = String(team.teamId || '').trim();
        if (!teamId) throw new Error('Setiap tim harus memiliki teamId.');
        const score = mappings.reduce(function (sum, mapping) {
          if (String(mapping.type).toUpperCase() === 'BUTIR' &&
              mappedAspects[String(rubricMap[String(mapping.code)] && rubricMap[String(mapping.code)].aspectCode || '')]) {
            return sum;
          }
          return sum + getComponentTotal(teamId, mapping);
        }, 0);
        const teamPenalties = penaltyByTeam[teamId] || { PERINGKAT: 0, UMUM: 0 };
        const penalty = penaltyMode === 'TANPA_POTONGAN' ? 0 : teamPenalties[penaltyMode];
        return {
          teamId: teamId,
          name: String(team.name || team.nama || teamId),
          isDQ: isDisqualified(team),
          score: score,
          penalty: penalty,
          netScore: score - penalty
        };
      });
      const eligible = records.filter(function (record) { return !record.isDQ; });
      eligible.sort(function (a, b) {
        if (a.netScore !== b.netScore) return b.netScore - a.netScore;
        for (var i = 0; i < tieBreakers.length; i++) {
          const aValue = getComponentTotal(a.teamId, tieBreakers[i]);
          const bValue = getComponentTotal(b.teamId, tieBreakers[i]);
          if (aValue !== bValue) return bValue - aValue;
        }
        return a.teamId.localeCompare(b.teamId);
      });
      let previous = null;
      let rank = 0;
      const winners = Math.max(1, Math.floor(Number(award.winners) || 1));
      const ranked = eligible.map(function (record, index) {
        const tied = previous && previous.netScore === record.netScore &&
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
          penalty: record.penalty,
          netScore: record.netScore,
          isWinner: rank <= winners,
          status: 'AKTIF'
        };
      });
      records.filter(function (record) { return record.isDQ; }).forEach(function (record) {
        ranked.push({
          teamId: record.teamId,
          name: record.name,
          rank: null,
          score: record.score,
          penalty: record.penalty,
          netScore: record.netScore,
          isWinner: false,
          status: 'DQ'
        });
      });
      return {
        code: String(award.code || ''),
        name: String(award.name || award.code || ''),
        rankings: ranked
      };
    });
    return { gelar: results };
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
    verify('7. Penalti Umum diterapkan terpisah dari Penalti Peringkat', function () {
      const result = calculateChampionship({
        teams: [{ teamId: 'T1' }], aspects: [{ code: 'A' }], rubric: rubric,
        scores: scoresFor([['T1', 'R1', 8]]),
        penalties: [{ teamId: 'T1', type: 'PERINGKAT', points: 2 }, { teamId: 'T1', type: 'UMUM', points: 3 }],
        awards: [{ code: 'G', penalty: 'UMUM', mappings: [{ type: 'ASPEK', code: 'A' }] }]
      });
      return result.gelar[0].rankings[0].netScore === 5;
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
    return results;
  }

  global.RekapHitung = {
    agregasiJuri: JURY_AGGREGATION,
    perlakuanDQ: DQ_POLICY,
    totalPerJuri: totalPerJuri,
    totalPerAspek: totalPerAspek,
    totalPenalti: totalPenalti,
    hitung: calculateChampionship,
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

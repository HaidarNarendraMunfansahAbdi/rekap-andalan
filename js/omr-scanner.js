// Pemindai lembar OMR tanpa library eksternal: deteksi penanda, koreksi perspektif, dan review hasil.
(function (global) {
  'use strict';

  const PAGE = {
    A4: { width: 210, height: 297 },
    F4: { width: 215, height: 330 }
  };
  const MARKER_MM = 8;
  const BARCODE_X_MM = 16;
  const BARCODE_Y_MM = 31.5;
  const BARCODE_MODULE_MM = 0.6;
  const ROW_START_MM = 52;
  const TOMBOL_ROW_MM = 9;
  const MANUAL_ROW_MM = 13.5;
  const TOMBOL_COLUMNS_X_MM = 94;
  const MANUAL_COLUMNS_X_MM = 60;
  const MANUAL_DIGIT_STEP_MM = 2.05;
  const MANUAL_PLACE_STEP_MM = 22;
  const MAX_UPLOAD_BYTES = 1000000;
  const PREFIX = [1, 0, 1, 1, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 1];

  let activeOverlay = null;
  let activeCamera = null;
  let scanState = null;

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function rowsOf(ctx, tabName) {
    const tab = ctx && ctx.state && ctx.state.tabs ? ctx.state.tabs[tabName] : null;
    return tab && Array.isArray(tab.rows) ? tab.rows : [];
  }

  function parseList(value) {
    if (Array.isArray(value)) return value.map(String);
    const raw = String(value || '').trim();
    if (!raw) return [];
    if (raw.charAt(0) === '[') {
      try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed.map(String) : [];
      } catch (error) {
        return [];
      }
    }
    return raw.split(',').map(function (item) { return item.trim(); }).filter(Boolean);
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

  function juryCount(ctx, jenjang) {
    const overview = ctx.state.overview || {};
    return Math.max(1, Math.floor(Number(overview['Jumlah_Juri_' + gradeKey(jenjang)]) ||
      Number(overview.Jumlah_Juri) || 3));
  }

  function teamsFor(ctx, jenjang) {
    return rowsOf(ctx, 'Peserta').filter(function (row) {
      return String(row[0] || '').trim() && String(row[1] || '').trim() === jenjang;
    }).map(function (row) {
      return {
        noTampil: String(row[0]).trim(),
        namaTim: String(row[2] || row[3] || row[0]).trim() +
          (String(row[7] || '').trim() ? ' (' + String(row[7]).trim() + ')' : ''),
        sekolah: String(row[3] || '').trim()
      };
    }).sort(function (a, b) {
      return new Intl.Collator('id', { numeric: true, sensitivity: 'base' }).compare(a.noTampil, b.noTampil);
    });
  }

  function aspectsFor(ctx, jenjang) {
    return rowsOf(ctx, 'Aspek_Penilaian').filter(function (row) {
      return String(row[0] || '').trim() && String(row[3] || '').trim() === jenjang;
    }).map(function (row) {
      const groups = parseJsonArray(row[11]).map(function (group) {
        return {
          label: String(group.label || group.nama || ''),
          columns: Number(group.columns || group.jumlah_kolom) || 1,
          color: String(group.color || group.warna || 'steel')
        };
      });
      return {
        code: String(row[0]).trim(),
        name: String(row[1] || row[0]).trim(),
        type: String(row[5] || '').toUpperCase() === 'MANUAL' ? 'MANUAL' : 'TOMBOL',
        columns: Math.min(9, Math.max(5, Math.round(Number(row[6]) || 5))),
        groups: groups
      };
    }).sort(function (a, b) {
      const aRow = rowsOf(ctx, 'Aspek_Penilaian').find(function (row) { return String(row[0]) === a.code; }) || [];
      const bRow = rowsOf(ctx, 'Aspek_Penilaian').find(function (row) { return String(row[0]) === b.code; }) || [];
      return (Number(aRow[4]) || 0) - (Number(bRow[4]) || 0);
    });
  }

  function rubricFor(ctx, jenjang, aspectCode) {
    return rowsOf(ctx, 'Rubrik_Aba_Aba').filter(function (row) {
      return String(row[0] || '').trim() && String(row[3] || '').trim() === jenjang &&
        String(row[4] || '').trim() === aspectCode;
    }).map(function (row) {
      return {
        code: String(row[0]).trim(),
        name: String(row[1] || row[0]).trim(),
        category: String(row[2] || '').trim(),
        maxScore: Number(row[5]),
        order: Number(row[6]) || 0,
        choices: parseList(row[8]).map(Number),
        choiceGroups: parseList(row[9])
      };
    }).sort(function (a, b) { return a.order - b.order; });
  }

  function scoreOptions(aspect, item) {
    const values = item && Array.isArray(item.choices) && item.choices.length
      ? item.choices
      : Array.from({ length: aspect.columns }, function (_, index) { return index + 1; });
    return [0].concat(values);
  }

  function utf8Bytes(text) {
    if (global.TextEncoder) return Array.from(new global.TextEncoder().encode(text));
    return unescape(encodeURIComponent(text)).split('').map(function (char) { return char.charCodeAt(0); });
  }

  function bytesToString(bytes) {
    const binary = bytes.map(function (byte) { return String.fromCharCode(byte); }).join('');
    try { return decodeURIComponent(escape(binary)); } catch (error) { return binary; }
  }

  function bitsForByte(byte) {
    const bits = [];
    for (let bit = 7; bit >= 0; bit--) bits.push((byte >> bit) & 1);
    return bits;
  }

  function barcodeBits(payload) {
    const bytes = utf8Bytes(payload);
    if (bytes.length > 255) throw new Error('Kode OMR terlalu panjang.');
    let checksum = bytes.length;
    bytes.forEach(function (byte) { checksum = (checksum + byte) & 255; });
    return PREFIX.concat(bitsForByte(bytes.length))
      .concat([].concat.apply([], bytes.map(bitsForByte)))
      .concat(bitsForByte(checksum));
  }

  function makeBarcodePayload(team, slot, aspect, page, paper) {
    return [encodeURIComponent(team), String(slot), encodeURIComponent(aspect),
      String(page), paper].join('|');
  }

  function parseBarcodePayload(payload) {
    const parts = String(payload || '').split('|');
    if (parts.length !== 5) throw new Error('Kode OMR tidak dikenali.');
    const result = {
      noTampil: decodeURIComponent(parts[0]),
      juriSlot: Number(parts[1]),
      aspectCode: decodeURIComponent(parts[2]),
      page: Number(parts[3]),
      paper: parts[4]
    };
    if (!result.noTampil || !Number.isInteger(result.juriSlot) || result.juriSlot < 1 ||
        !result.aspectCode || !Number.isInteger(result.page) || result.page < 1 ||
        !PAGE[result.paper]) throw new Error('Kode tim, slot Juri, aspek, halaman, atau kertas tidak valid.');
    return result;
  }

  function pageSize(aspect) {
    return aspect.type === 'MANUAL' ? 15 : 22;
  }

  function itemCenterMm(index, aspect, item) {
    return {
      x: aspect.type === 'MANUAL'
        ? MANUAL_COLUMNS_X_MM + (5 * MANUAL_PLACE_STEP_MM) + (9 * MANUAL_DIGIT_STEP_MM / 2)
        : TOMBOL_COLUMNS_X_MM + ((scoreOptions(aspect, item).length - 1) * 10 / 2) + 5,
      y: ROW_START_MM + index * (aspect.type === 'MANUAL' ? MANUAL_ROW_MM : TOMBOL_ROW_MM) +
        (aspect.type === 'MANUAL' ? MANUAL_ROW_MM : TOMBOL_ROW_MM) / 2
    };
  }

  function circleMarkup(className, value, title) {
    return '<span class="' + className + '" data-value="' + esc(value) + '" title="' + esc(title || value) + '">' +
      '<i></i></span>';
  }

  function renderPrintPage(ctx, jenjang, team, slot, aspect, items, pageIndex, totalPages, paper) {
    const payload = makeBarcodePayload(team.noTampil, slot, aspect.code, pageIndex + 1, paper);
    const bits = barcodeBits(payload);
    const barcode = bits.map(function (bit) {
      return '<i class="' + (bit ? 'omr-bit is-dark' : 'omr-bit') + '"></i>';
    }).join('');
    const rows = items.map(function (item, index) {
      const globalIndex = pageIndex * pageSize(aspect) + index;
      const bubbles = aspect.type === 'MANUAL'
        ? Array.from({ length: 6 }, function (_, place) {
          return '<span class="omr-digit-group" style="left:' +
            (MANUAL_COLUMNS_X_MM + place * MANUAL_PLACE_STEP_MM) + 'mm">' +
            Array.from({ length: 10 }, function (__, digit) {
              return '<span class="omr-digit-option"><small>' + digit + '</small>' +
                circleMarkup('omr-bubble omr-digit-bubble', digit, 'Digit ' + (place + 1) + ', nilai ' + digit) +
                '</span>';
            }).join('') + '</span>';
        }).join('')
        : scoreOptions(aspect, item).map(function (score, optionIndex) {
          return '<span class="omr-score-bubble" style="left:' +
            (TOMBOL_COLUMNS_X_MM + optionIndex * 10) + 'mm">' +
            circleMarkup('omr-bubble', score, 'Nilai ' + score) + '</span>';
        }).join('');
      return '<div class="omr-row ' + (aspect.type === 'MANUAL' ? 'is-manual' : '') +
        '" style="top:' + (ROW_START_MM + index * (aspect.type === 'MANUAL' ? MANUAL_ROW_MM : TOMBOL_ROW_MM)) +
        'mm"><div class="omr-item-label"><b>' + (globalIndex + 1) + '.</b> ' +
        esc(item.name) + (item.category ? '<small>' + esc(item.category) + '</small>' : '') +
        '</div>' + bubbles + '<span class="omr-item-code">' + esc(item.code) + '</span></div>';
    }).join('');
    const logo = String((ctx.state.overview || {}).Logo_URL || '').trim();
    return '<section class="omr-page">' +
      '<header class="omr-page-head">' + (logo ? '<img src="' + esc(logo) + '" alt="Logo Penyelenggara">' : '') +
        '<div><h2>Lembar Penilaian Juri</h2><p>' + esc((ctx.state.overview || {}).Nama_Event || ctx.kodeEvent) +
          ' · ' + esc(jenjang) + '</p></div></header>' +
      '<div class="omr-barcode" aria-label="Kode mesin">' + barcode + '</div>' +
      '<div class="omr-identifiers"><b>Tim: ' + esc(team.noTampil) + ' — ' + esc(team.namaTim) +
        '</b><span>Juri: J' + slot + '</span><span>Aspek: ' + esc(aspect.name) +
        ' (' + esc(aspect.code) + ')</span><span>Halaman: ' + (pageIndex + 1) + '/' + totalPages +
        ' · ' + paper + '</span></div>' +
      '<div class="omr-column-head">' +
        (aspect.type === 'MANUAL'
          ? '<span>Nilai hingga 6 digit (pilih satu bubble per digit)</span>' +
            Array.from({ length: 6 }, function (_, index) {
              return '<b style="left:' + (MANUAL_COLUMNS_X_MM + index * MANUAL_PLACE_STEP_MM) +
                'mm">D' + (index + 1) + '</b>';
            }).join('')
          : '<span>Pilihan nilai sesuai tiap butir (termasuk 0)</span>') +
      '</div>' + rows +
      '<p class="omr-instruction">Isi satu bubble untuk setiap butir. Jangan melipat atau menutupi empat kotak hitam di sudut.</p>' +
      '</section>';
  }

  function printPages(ctx, jenjang, team, slot, aspect, paper) {
    const items = rubricFor(ctx, jenjang, aspect.code);
    if (!items.length) throw new Error('Aspek ini belum memiliki butir penilaian.');
    if (items.some(function (item) { return !Number.isFinite(item.maxScore) || item.maxScore <= 0; })) {
      throw new Error('Nilai maksimal setiap butir harus lebih besar dari nol.');
    }
    if (aspect.type === 'MANUAL' && items.some(function (item) { return item.maxScore > 999999; })) {
      throw new Error('Nilai maksimal tipe MANUAL tidak boleh melebihi 999.999 untuk lembar OMR.');
    }
    const size = pageSize(aspect);
    const total = Math.ceil(items.length / size);
    const markup = Array.from({ length: total }, function (_, pageIndex) {
      return renderPrintPage(ctx, jenjang, team, slot, aspect,
        items.slice(pageIndex * size, (pageIndex + 1) * size), pageIndex, total, paper);
    }).join('');
    const printable = document.createElement('section');
    printable.className = 'omr-print-root';
    printable.innerHTML = '<style>' +
      '.print-header{display:none!important}.omr-page{position:relative;width:100%;height:273mm;min-height:273mm;' +
      'overflow:hidden;page-break-after:always;break-after:page;color:#111;background:#fff;font:8pt Arial,sans-serif}' +
      '.omr-page:last-child{page-break-after:auto;break-after:auto}.omr-page-head{position:absolute;left:2mm;top:1mm;' +
      'height:12mm;display:flex;align-items:center;gap:3mm}.omr-page-head img{width:10mm;height:10mm;object-fit:contain}' +
      '.omr-page-head h2{margin:0;font-size:12pt}.omr-page-head p{margin:1mm 0 0;font-size:8pt}' +
      '.omr-barcode{position:absolute;left:4mm;top:16mm;height:7mm;display:flex;align-items:stretch;white-space:nowrap}' +
      '.omr-bit{display:block;width:' + BARCODE_MODULE_MM + 'mm;height:7mm;background:#fff;flex:none}' +
      '.omr-bit.is-dark{background:#000}.omr-identifiers{position:absolute;left:3mm;top:25mm;right:2mm;height:7mm;' +
      'display:flex;align-items:center;gap:3mm;white-space:nowrap;font-size:7.5pt;border-bottom:.3mm solid #222}' +
      '.omr-identifiers b{max-width:76mm;overflow:hidden;text-overflow:ellipsis}.omr-column-head{position:absolute;' +
      'top:' + (ROW_START_MM - 5) + 'mm;left:2mm;right:2mm;height:4mm;border-bottom:.3mm solid #222;font-size:6pt}' +
      '.omr-column-head span{position:absolute;left:0;top:0;width:85mm;font-weight:bold}' +
      '.omr-column-head b{position:absolute;top:0;width:' + (aspect.type === 'MANUAL' ? 20 : 10) +
      'mm;text-align:center;font-size:6pt}.omr-row{position:absolute;left:2mm;right:2mm;height:' + TOMBOL_ROW_MM +
      'mm;border-bottom:.2mm solid #bbb}.omr-row.is-manual{height:' + MANUAL_ROW_MM +
      'mm}.omr-item-label{position:absolute;left:0;top:1mm;width:78mm;max-height:7mm;overflow:hidden;font-size:7pt}' +
      '.omr-row.is-manual .omr-item-label{top:4mm;width:52mm}.omr-item-label small{display:block;margin-left:5mm;font-size:6pt}' +
      '.omr-item-code{position:absolute;right:0;bottom:.4mm;font-size:5pt;color:#666}.omr-score-bubble{position:absolute;' +
      'top:2.1mm;width:10mm;height:5mm;display:flex;justify-content:center}.omr-bubble{width:4.7mm;height:4.7mm;' +
      'border:.35mm solid #111;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;' +
      'position:relative;background:#fff}.omr-bubble i{position:absolute;inset:.8mm;border-radius:50%}' +
      '.omr-digit-group{position:absolute;top:1.6mm;display:flex}.omr-digit-option{position:relative;display:block;width:' +
      MANUAL_DIGIT_STEP_MM + 'mm;height:2mm}.omr-digit-option small{position:absolute;top:-2.3mm;left:0;width:1.8mm;' +
      'text-align:center;font-size:4pt}.omr-digit-bubble{position:absolute;left:.05mm;top:.05mm;width:1.8mm;height:1.8mm;' +
      'border:.22mm solid #111}.omr-digit-bubble i{inset:.32mm}.omr-instruction{position:absolute;' +
      'left:2mm;bottom:1mm;margin:0;font-size:6.5pt;color:#333}' +
      '</style>' + markup;
    const printer = global.printSheet || (global.RekapTabSetting && global.RekapTabSetting.printSheet);
    if (typeof printer !== 'function') throw new Error('Modul cetak lembar belum siap.');
    return printer(printable, {
      paper: paper,
      eventName: (ctx.state.overview || {}).Nama_Event || ctx.kodeEvent,
      markers: true
    });
  }

  function showMessage(root, message, type) {
    const node = root && root.querySelector('[data-omr-message]');
    if (!node) return;
    node.textContent = message || '';
    node.className = 'omr-message' + (type ? ' ' + type : '');
  }

  function stopCamera() {
    if (activeCamera) {
      activeCamera.getTracks().forEach(function (track) { track.stop(); });
      activeCamera = null;
    }
  }

  function closeOverlay() {
    stopCamera();
    if (activeOverlay && activeOverlay.parentNode) activeOverlay.parentNode.removeChild(activeOverlay);
    activeOverlay = null;
    scanState = null;
  }

  function idbTransactionId() {
    return global.crypto && typeof global.crypto.randomUUID === 'function'
      ? global.crypto.randomUUID()
      : 'omr-' + Date.now() + '-' + Math.random().toString(16).slice(2);
  }

  function resultGroupKey(metadata) {
    return [metadata.noTampil, metadata.juriSlot, metadata.aspectCode].join('|');
  }

  function teamName(ctx, jenjang, noTampil) {
    const team = teamsFor(ctx, jenjang).find(function (item) { return item.noTampil === noTampil; });
    return team ? team.namaTim : noTampil;
  }

  function renderScannedGroups(root) {
    if (!scanState) return;
    const groups = Object.keys(scanState.groups).map(function (key) { return scanState.groups[key]; });
    const markup = groups.map(function (group) {
      const aspect = aspectsFor(scanState.ctx, scanState.jenjang).find(function (item) {
        return item.code === group.metadata.aspectCode;
      });
      const items = rubricFor(scanState.ctx, scanState.jenjang, group.metadata.aspectCode);
      const complete = aspect && items.every(function (item) {
        return group.scores[item.code] && group.scores[item.code].score !== null &&
          group.scores[item.code].score !== '' && Number.isFinite(Number(group.scores[item.code].score));
      });
      return '<section class="card omr-result-group"><div class="card-title"><div><h3>' +
        esc(teamName(scanState.ctx, scanState.jenjang, group.metadata.noTampil)) + ' · J' +
        group.metadata.juriSlot + '</h3><p class="hint">' + esc(group.metadata.aspectCode) +
        ' · ' + esc(aspect ? aspect.name : 'Aspek tidak ditemukan') + '</p></div>' +
        '<span class="badge ' + (complete ? 'badge-emerald' : 'badge-amber') + '">' +
        (complete ? 'Lengkap' : 'Perlu halaman/nilai tambahan') + '</span></div>' +
        '<div class="table-wrap"><table class="tbl"><thead><tr><th>Butir</th><th>Hasil terbaca</th>' +
        '<th>Koreksi nilai</th><th>Status</th></tr></thead><tbody>' +
        items.map(function (item) {
          const entry = group.scores[item.code];
          const raw = entry && entry.score !== null && entry.score !== undefined ? entry.score : '';
          const low = !entry || entry.confidence !== 'high';
          const options = aspect && aspect.type === 'TOMBOL' ? scoreOptions(aspect, item) : [];
          return '<tr><td>' + esc(item.name) + '<small class="omr-code">' + esc(item.code) + '</small></td>' +
            '<td>' + (entry ? esc(entry.readText) : 'Belum dipindai') + '</td><td>' +
            (options.length
              ? '<select class="input omr-correction" data-omr-correct="' + esc(group.key) +
                '" data-item-code="' + esc(item.code) + '" aria-label="Koreksi ' + esc(item.name) + '">' +
                '<option value="">Pilih nilai</option>' + options.map(function (value) {
                  return '<option value="' + esc(value) + '"' +
                    (String(raw) === String(value) ? ' selected' : '') + '>' + esc(value) + '</option>';
                }).join('') + '</select>'
              : '<input class="input omr-correction" type="number" min="0" max="' + esc(item.maxScore) +
                '" step="1" value="' + esc(raw) + '" data-omr-correct="' + esc(group.key) +
                '" data-item-code="' + esc(item.code) + '" aria-label="Koreksi ' + esc(item.name) + '">') +
            '</td><td><span class="badge ' +
            (low ? 'badge-amber' : 'badge-emerald') + '">' + (low ? 'Perlu cek OMR' : 'Terbaca') +
            '</span></td></tr>';
        }).join('') + '</tbody></table></div></section>';
    }).join('');
    const target = root.querySelector('[data-omr-results]');
    if (target) target.innerHTML = markup || '<p class="hint">Belum ada hasil scan. Pilih foto atau gunakan kamera.</p>';
    root.querySelectorAll('[data-omr-correct]').forEach(function (input) {
      input.addEventListener('input', function () {
        const group = scanState.groups[input.getAttribute('data-omr-correct')];
        const code = input.getAttribute('data-item-code');
        if (!group || !code) return;
        const previous = group.scores[code] || {};
        previous.score = input.value === '' ? null : Number(input.value);
        previous.readText = input.value === '' ? 'Belum diisi' : input.value;
        previous.confidence = 'manual';
        group.scores[code] = previous;
        const status = input.closest('tr').querySelector('.badge');
        status.className = 'badge badge-steel';
        status.textContent = 'Dikoreksi';
      });
    });
  }

  function renderScanner(root) {
    if (!scanState) return;
    root.innerHTML = '<div class="omr-modal-backdrop"><section class="omr-modal card" role="dialog" aria-modal="true" ' +
      'aria-labelledby="omr-title"><div class="card-title"><div><h2 id="omr-title">Pemindai Lembar OMR</h2>' +
      '<p class="hint">Foto atau unggah lembar; periksa dan koreksi nilai sebelum dikirim.</p></div>' +
      '<button type="button" class="btn btn-outline btn-sm" data-omr-close>Tutup</button></div>' +
      '<div class="omr-controls"><label class="btn btn-outline">Unggah foto lembar<input type="file" accept="image/*" ' +
      'multiple data-omr-file hidden></label><button type="button" class="btn btn-outline" data-omr-camera>' +
      'Buka Kamera</button><button type="button" class="btn btn-navy" data-omr-capture disabled>Tangkap Foto</button>' +
      '<button type="button" class="btn btn-outline" data-omr-evidence' +
      (scanState.files.length ? '' : ' disabled') + '>Simpan Foto Bukti</button>' +
      '<button type="button" class="btn btn-outline" data-omr-test>Uji sementara · 3 contoh</button></div>' +
      '<video class="omr-video" data-omr-video playsinline autoplay hidden></video>' +
      '<p class="omr-message" data-omr-message role="status"></p>' +
      '<div class="omr-results" data-omr-results></div>' +
      '<div class="omr-actions"><button type="button" class="btn btn-navy" data-omr-save disabled>Simpan Nilai OMR</button></div>' +
      '</section></div>';
    renderScannedGroups(root);
    bindScanner(root);
  }

  function scoreLimit(aspect, item) {
    return aspect.type === 'MANUAL' ? Math.min(999999, Math.floor(item.maxScore)) : item.maxScore;
  }

  function isValidScore(aspect, item, value) {
    const score = Number(value);
    if (!Number.isFinite(score) || score < 0 || score > scoreLimit(aspect, item)) return false;
    return aspect.type === 'MANUAL' || scoreOptions(aspect, item).indexOf(score) !== -1;
  }

  function updateSaveButton(root) {
    const groups = scanState ? Object.keys(scanState.groups).map(function (key) { return scanState.groups[key]; }) : [];
    const ready = groups.length > 0 && groups.every(function (group) {
      const aspect = aspectsFor(scanState.ctx, scanState.jenjang).find(function (item) {
        return item.code === group.metadata.aspectCode;
      });
      const items = rubricFor(scanState.ctx, scanState.jenjang, group.metadata.aspectCode);
      return aspect && items.length && items.every(function (item) {
        const result = group.scores[item.code];
        return result && result.score !== null && result.score !== '' &&
          isValidScore(aspect, item, result.score);
      });
    });
    const button = root.querySelector('[data-omr-save]');
    if (button) button.disabled = !ready;
  }

  function bindScanner(root) {
    root.onclick = async function (event) {
      const close = event.target.closest('[data-omr-close]');
      if (close) { closeOverlay(); return; }
      if (event.target.closest('[data-omr-camera]')) {
        try {
          if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            throw new Error('Kamera tidak tersedia. Gunakan unggah foto atau buka halaman melalui HTTPS.');
          }
          stopCamera();
          activeCamera = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
          const video = root.querySelector('[data-omr-video]');
          video.srcObject = activeCamera;
          video.hidden = false;
          root.querySelector('[data-omr-capture]').disabled = false;
          showMessage(root, 'Kamera siap. Tempatkan seluruh lembar dan empat sudut hitam di dalam bingkai.');
        } catch (error) {
          showMessage(root, error.message || 'Kamera tidak dapat dibuka.', 'error');
        }
        return;
      }
      if (event.target.closest('[data-omr-capture]')) {
        const video = root.querySelector('[data-omr-video]');
        if (!video.videoWidth) return;
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        canvas.getContext('2d').drawImage(video, 0, 0);
        try {
          const blob = await canvasBlob(canvas);
          scanState.files.push({ file: blob, name: 'Kamera-' + Date.now() + '.jpg' });
          root.querySelector('[data-omr-evidence]').disabled = false;
          await processImage(root, canvas, scanState.files[scanState.files.length - 1].name);
        } catch (error) {
          showMessage(root, error.message || 'Foto kamera gagal dipindai.', 'error');
        }
        return;
      }
      if (event.target.closest('[data-omr-evidence]')) {
        saveEvidence(root);
        return;
      }
      if (event.target.closest('[data-omr-test]')) {
        await renderSelfTest(root);
        return;
      }
      if (event.target.closest('[data-omr-save]')) {
        saveScannedGroups(root);
      }
    };
    root.onchange = async function (event) {
      if (!event.target.matches('[data-omr-file]')) return;
      const files = Array.from(event.target.files || []);
      if (!files.length) return;
      scanState.files = scanState.files.concat(files.map(function (file) { return { file: file, name: file.name }; }));
      root.querySelector('[data-omr-evidence]').disabled = false;
      for (let index = 0; index < files.length; index++) {
        try {
          const canvas = await imageFileToCanvas(files[index]);
          await processImage(root, canvas, files[index].name);
        } catch (error) {
          showMessage(root, files[index].name + ': ' + (error.message || 'foto gagal dipindai.'), 'error');
        }
      }
      updateSaveButton(root);
    };
    root.oninput = function (event) {
      if (event.target.matches('[data-omr-correct]')) updateSaveButton(root);
    };
  }

  function canvasBlob(canvas) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (blob) {
        if (blob) resolve(blob);
        else reject(new Error('Foto tidak dapat disiapkan untuk unggah.'));
      }, 'image/jpeg', 0.9);
    });
  }

  function imageFileToCanvas(file) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//i.test(file.type || '')) {
        reject(new Error('Berkas harus berupa gambar.'));
        return;
      }
      const url = URL.createObjectURL(file);
      const image = new Image();
      image.onload = function () {
        URL.revokeObjectURL(url);
        const scale = Math.min(1, 2400 / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas);
      };
      image.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('Foto tidak dapat dibuka.'));
      };
      image.src = url;
    });
  }

  function luminance(data, index) {
    return 0.299 * data[index] + 0.587 * data[index + 1] + 0.114 * data[index + 2];
  }

  function findCornerMarkers(canvas) {
    const maxSide = 1100;
    const scale = Math.min(1, maxSide / Math.max(canvas.width, canvas.height));
    const width = Math.max(1, Math.round(canvas.width * scale));
    const height = Math.max(1, Math.round(canvas.height * scale));
    const sample = document.createElement('canvas');
    sample.width = width;
    sample.height = height;
    const sampleContext = sample.getContext('2d', { willReadFrequently: true });
    sampleContext.drawImage(canvas, 0, 0, width, height);
    const pixels = sampleContext.getImageData(0, 0, width, height).data;
    const visited = new Uint8Array(width * height);
    const queue = new Int32Array(width * height);
    const candidates = [];
    const minSide = Math.max(10, Math.round(Math.min(width, height) * 0.012));
    for (let seed = 0; seed < width * height; seed++) {
      const offset = seed * 4;
      if (visited[seed] || pixels[offset + 3] < 200 || luminance(pixels, offset) > 85) continue;
      let head = 0;
      let tail = 0;
      queue[tail++] = seed;
      visited[seed] = 1;
      let minX = width;
      let minY = height;
      let maxX = 0;
      let maxY = 0;
      while (head < tail) {
        const point = queue[head++];
        const x = point % width;
        const y = Math.floor(point / width);
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const nx = x + dx;
            if (nx < 0 || nx >= width) continue;
            const next = ny * width + nx;
            const p = next * 4;
            if (visited[next] || pixels[p + 3] < 200 || luminance(pixels, p) > 85) continue;
            visited[next] = 1;
            queue[tail++] = next;
          }
        }
      }
      const boxWidth = maxX - minX + 1;
      const boxHeight = maxY - minY + 1;
      const ratio = boxWidth / boxHeight;
      const solidity = tail / (boxWidth * boxHeight);
      if (boxWidth < minSide || boxHeight < minSide || ratio < 0.62 || ratio > 1.48 || solidity < 0.55) continue;
      candidates.push({
        x: ((minX + maxX) / 2) / scale,
        y: ((minY + maxY) / 2) / scale,
        area: tail,
        solidity: solidity
      });
    }
    if (candidates.length < 4) {
      throw new Error('Empat kotak sudut tidak terdeteksi. Pastikan seluruh lembar terlihat dan sudut tidak tertutup.');
    }
    candidates.sort(function (a, b) { return b.area - a.area; });
    const pool = candidates.slice(0, Math.min(12, candidates.length));
    let best = null;
    for (let a = 0; a < pool.length - 3; a++) {
      for (let b = a + 1; b < pool.length - 2; b++) {
        for (let c = b + 1; c < pool.length - 1; c++) {
          for (let d = c + 1; d < pool.length; d++) {
            const points = orderCorners([pool[a], pool[b], pool[c], pool[d]]);
            const horizontal = (distance(points[0], points[1]) + distance(points[3], points[2])) / 2;
            const vertical = (distance(points[0], points[3]) + distance(points[1], points[2])) / 2;
            const ratio = horizontal / vertical;
            const polygonArea = polygonAreaOf(points);
            if (ratio < 0.48 || ratio > 0.92 || polygonArea < canvas.width * canvas.height * 0.16) continue;
            const areaSum = pool[a].area + pool[b].area + pool[c].area + pool[d].area;
            const score = areaSum * (1 - Math.abs(ratio - 0.66));
            if (!best || score > best.score) best = { points: points, score: score };
          }
        }
      }
    }
    if (!best) throw new Error('Empat kotak sudut ditemukan, tetapi bentuk halaman tidak valid.');
    return best.points;
  }

  function orderCorners(points) {
    return [
      points.reduce(function (best, point) { return point.x + point.y < best.x + best.y ? point : best; }),
      points.reduce(function (best, point) { return point.x - point.y > best.x - best.y ? point : best; }),
      points.reduce(function (best, point) { return point.x + point.y > best.x + best.y ? point : best; }),
      points.reduce(function (best, point) { return point.x - point.y < best.x - best.y ? point : best; })
    ];
  }

  function distance(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function polygonAreaOf(points) {
    let area = 0;
    for (let i = 0; i < points.length; i++) {
      const next = points[(i + 1) % points.length];
      area += points[i].x * next.y - next.x * points[i].y;
    }
    return Math.abs(area / 2);
  }

  function solveHomography(from, to) {
    const matrix = [];
    for (let i = 0; i < 4; i++) {
      const x = from[i][0];
      const y = from[i][1];
      const u = to[i][0];
      const v = to[i][1];
      matrix.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
      matrix.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
    }
    for (let col = 0; col < 8; col++) {
      let pivot = col;
      for (let row = col + 1; row < 8; row++) {
        if (Math.abs(matrix[row][col]) > Math.abs(matrix[pivot][col])) pivot = row;
      }
      if (Math.abs(matrix[pivot][col]) < 1e-10) throw new Error('Koreksi perspektif gagal dihitung.');
      const temp = matrix[col];
      matrix[col] = matrix[pivot];
      matrix[pivot] = temp;
      const divisor = matrix[col][col];
      for (let j = col; j <= 8; j++) matrix[col][j] /= divisor;
      for (let row = 0; row < 8; row++) {
        if (row === col) continue;
        const factor = matrix[row][col];
        for (let j = col; j <= 8; j++) matrix[row][j] -= factor * matrix[col][j];
      }
    }
    return matrix.map(function (row) { return row[8]; }).concat(1);
  }

  function mapHomography(h, x, y) {
    const divisor = h[6] * x + h[7] * y + 1;
    return [(h[0] * x + h[1] * y + h[2]) / divisor,
      (h[3] * x + h[4] * y + h[5]) / divisor];
  }

  function rectifiedCanvas(source, corners, paper, rotation) {
    const dim = PAGE[paper];
    const width = 1260;
    const height = Math.round(width * dim.height / dim.width);
    const targetMarkers = [
      [MARKER_MM / dim.width, MARKER_MM / dim.height],
      [1 - MARKER_MM / dim.width, MARKER_MM / dim.height],
      [1 - MARKER_MM / dim.width, 1 - MARKER_MM / dim.height],
      [MARKER_MM / dim.width, 1 - MARKER_MM / dim.height]
    ];
    const selected = corners.slice(rotation).concat(corners.slice(0, rotation));
    const sourceMarkers = selected.map(function (point) {
      return [point.x / source.width, point.y / source.height];
    });
    const transform = solveHomography(targetMarkers, sourceMarkers);
    const output = document.createElement('canvas');
    output.width = width;
    output.height = height;
    const outContext = output.getContext('2d', { willReadFrequently: true });
    const srcContext = source.getContext('2d', { willReadFrequently: true });
    const src = srcContext.getImageData(0, 0, source.width, source.height);
    const result = outContext.createImageData(width, height);
    for (let y = 0; y < height; y++) {
      const ny = y / (height - 1);
      for (let x = 0; x < width; x++) {
        const mapped = mapHomography(transform, x / (width - 1), ny);
        const sx = Math.round(mapped[0] * (source.width - 1));
        const sy = Math.round(mapped[1] * (source.height - 1));
        const target = (y * width + x) * 4;
        if (sx < 0 || sy < 0 || sx >= source.width || sy >= source.height) {
          result.data[target] = result.data[target + 1] = result.data[target + 2] = 255;
          result.data[target + 3] = 255;
        } else {
          const sourceIndex = (sy * source.width + sx) * 4;
          result.data[target] = src.data[sourceIndex];
          result.data[target + 1] = src.data[sourceIndex + 1];
          result.data[target + 2] = src.data[sourceIndex + 2];
          result.data[target + 3] = 255;
        }
      }
    }
    outContext.putImageData(result, 0, 0);
    return output;
  }

  function pixelDarkRatio(imageData, centerX, centerY, radiusX, radiusY, threshold) {
    const width = imageData.width;
    const height = imageData.height;
    let total = 0;
    let dark = 0;
    const x0 = Math.max(0, Math.floor(centerX - radiusX));
    const x1 = Math.min(width - 1, Math.ceil(centerX + radiusX));
    const y0 = Math.max(0, Math.floor(centerY - radiusY));
    const y1 = Math.min(height - 1, Math.ceil(centerY + radiusY));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = (x - centerX) / radiusX;
        const dy = (y - centerY) / radiusY;
        if (dx * dx + dy * dy > 1) continue;
        total++;
        if (luminance(imageData.data, (y * width + x) * 4) < threshold) dark++;
      }
    }
    return total ? dark / total : 0;
  }

  function readBarcode(canvas, paper) {
    const dim = PAGE[paper];
    const image = canvas.getContext('2d', { willReadFrequently: true })
      .getImageData(0, 0, canvas.width, canvas.height);
    const modulePx = BARCODE_MODULE_MM * canvas.width / dim.width;
    const scaleY = canvas.height / dim.height;
    const startX = BARCODE_X_MM * canvas.width / dim.width;
    function readBit(index, offsetXmm, offsetYmm) {
      const x = startX + (index + 0.5) * modulePx + offsetXmm * canvas.width / dim.width;
      const y = (BARCODE_Y_MM + offsetYmm) * scaleY;
      const sampleX = Math.max(0, Math.min(canvas.width - 1, Math.round(x)));
      const sampleY = Math.max(0, Math.min(canvas.height - 1, Math.round(y)));
      return luminance(image.data, (sampleY * canvas.width + sampleX) * 4) < 155 ? 1 : 0;
    }
    const offsets = [0, -0.15, 0.15, -0.3, 0.3];
    let lastError = null;
    let lastPrefix = '';
    for (let yIndex = 0; yIndex < offsets.length; yIndex++) {
      for (let xIndex = 0; xIndex < offsets.length; xIndex++) {
        const offsetY = offsets[yIndex];
        const offsetX = offsets[xIndex];
        const observedPrefix = PREFIX.map(function (_, index) {
          return readBit(index, offsetX, offsetY);
        });
        lastPrefix = observedPrefix.join('');
        if (observedPrefix.some(function (bit, index) { return bit !== PREFIX[index]; })) {
          lastError = new Error('Kode barcode tidak terbaca (' + lastPrefix + ').');
          continue;
        }
        let cursor = PREFIX.length;
        let length = 0;
        for (let i = 0; i < 8; i++) length = (length << 1) | readBit(cursor++, offsetX, offsetY);
        if (length < 1 || length > 255) {
          lastError = new Error('Panjang kode barcode tidak valid.');
          continue;
        }
        const bytes = [];
        let sum = length;
        for (let byteIndex = 0; byteIndex < length; byteIndex++) {
          let value = 0;
          for (let bit = 0; bit < 8; bit++) value = (value << 1) | readBit(cursor++, offsetX, offsetY);
          bytes.push(value);
          sum = (sum + value) & 255;
        }
        let checksum = 0;
        for (let bit = 0; bit < 8; bit++) checksum = (checksum << 1) | readBit(cursor++, offsetX, offsetY);
        if (checksum === sum) return bytesToString(bytes);
        lastError = new Error('Checksum barcode tidak cocok.');
      }
    }
    throw lastError || new Error('Kode barcode tidak terbaca (' + lastPrefix + ').');
  }

  function rectifyAndIdentify(source) {
    const corners = findCornerMarkers(source);
    const errors = [];
    const horizontal = (distance(corners[0], corners[1]) + distance(corners[3], corners[2])) / 2;
    const vertical = (distance(corners[0], corners[3]) + distance(corners[1], corners[2])) / 2;
    const measuredRatio = horizontal / vertical;
    const portraitRatio = measuredRatio > 1 ? 1 / measuredRatio : measuredRatio;
    const a4Ratio = (PAGE.A4.width - 2 * MARKER_MM) / (PAGE.A4.height - 2 * MARKER_MM);
    const f4Ratio = (PAGE.F4.width - 2 * MARKER_MM) / (PAGE.F4.height - 2 * MARKER_MM);
    const midpoint = (a4Ratio + f4Ratio) / 2;
    const papers = Math.abs(portraitRatio - midpoint) < 0.045
      ? ['A4', 'F4']
      : [Math.abs(portraitRatio - a4Ratio) < Math.abs(portraitRatio - f4Ratio) ? 'A4' : 'F4'];
    const rotations = measuredRatio > 1 ? [1, 3] : [0, 2];
    for (let paperIndex = 0; paperIndex < papers.length; paperIndex++) {
      const paper = papers[paperIndex];
      for (let rotationIndex = 0; rotationIndex < rotations.length; rotationIndex++) {
        const rotation = rotations[rotationIndex];
        try {
          const canvas = rectifiedCanvas(source, corners, paper, rotation);
          const metadata = parseBarcodePayload(readBarcode(canvas, paper));
          if (metadata.paper !== paper) continue;
          return { canvas: canvas, metadata: metadata };
        } catch (error) {
          errors.push(error);
        }
      }
    }
    throw new Error(errors.length ? 'Sudut terdeteksi, tetapi kode mesin gagal dibaca. ' +
      errors.slice(0, 2).map(function (error) { return error.message || ''; }).join(' / ') :
      'Kode mesin tidak terbaca.');
  }

  function bubbleSample(canvas, xMm, yMm, paper, radiusMm, threshold) {
    const dim = PAGE[paper];
    const context = canvas.getContext('2d', { willReadFrequently: true });
    const x = xMm * canvas.width / dim.width;
    const y = yMm * canvas.height / dim.height;
    const radiusX = radiusMm * canvas.width / dim.width;
    const radiusY = radiusMm * canvas.height / dim.height;
    const area = context.getImageData(
      Math.max(0, Math.floor(x - radiusX)), Math.max(0, Math.floor(y - radiusY)),
      Math.min(canvas.width - Math.floor(x - radiusX), Math.ceil(radiusX * 2 + 1)),
      Math.min(canvas.height - Math.floor(y - radiusY), Math.ceil(radiusY * 2 + 1))
    );
    const localX = x - Math.max(0, Math.floor(x - radiusX));
    const localY = y - Math.max(0, Math.floor(y - radiusY));
    return pixelDarkRatio(area, localX, localY, radiusX, radiusY, threshold);
  }

  function readBubbleScores(canvas, metadata, aspect, items) {
    const start = (metadata.page - 1) * pageSize(aspect);
    const pageItems = items.slice(start, start + pageSize(aspect));
    if (!pageItems.length) throw new Error('Nomor halaman di luar jumlah butir.');
    const scores = Object.create(null);
    pageItems.forEach(function (item, index) {
      const center = itemCenterMm(index, aspect, item);
      if (aspect.type === 'MANUAL') {
        const digits = [];
        let confidence = 'high';
        for (let place = 0; place < 6; place++) {
          const ratios = Array.from({ length: 10 }, function (_, digit) {
            return bubbleSample(canvas,
              MANUAL_COLUMNS_X_MM + place * MANUAL_PLACE_STEP_MM + digit * MANUAL_DIGIT_STEP_MM + 0.9,
              center.y, metadata.paper, 0.58, 155);
          });
          const ranked = ratios.map(function (ratio, digit) { return { ratio: ratio, digit: digit }; })
            .sort(function (a, b) { return b.ratio - a.ratio; });
          if (ranked[0].ratio < 0.20 || ranked[0].ratio - ranked[1].ratio < 0.07) {
            confidence = 'low';
            digits.push(null);
          } else {
            if (ranked[0].ratio < 0.35) confidence = 'low';
            digits.push(ranked[0].digit);
          }
        }
        const value = digits.some(function (digit) { return digit === null; })
          ? null : Number(digits.join(''));
        scores[item.code] = {
          score: value,
          confidence: confidence,
          readText: value === null ? 'Ragu-ragu' : String(value),
          ratios: digits
        };
        return;
      }
      const options = scoreOptions(aspect, item);
      const ratios = options.map(function (_, scoreIndex) {
        return bubbleSample(canvas, TOMBOL_COLUMNS_X_MM + scoreIndex * 10 + 5,
          center.y, metadata.paper, 1.35, 155);
      });
      const marked = ratios.map(function (ratio, scoreIndex) {
        return { ratio: ratio, score: options[scoreIndex] };
      }).filter(function (entry) { return entry.ratio >= 0.22; })
        .sort(function (a, b) { return b.ratio - a.ratio; });
      if (!marked.length) {
        scores[item.code] = { score: null, confidence: 'low', readText: 'Kosong', ratios: ratios };
      } else if (marked.length > 1 || marked[0].ratio < 0.35 ||
          (marked[1] && marked[0].ratio - marked[1].ratio < 0.08)) {
        scores[item.code] = { score: null, confidence: 'low', readText: 'Ragu-ragu', ratios: ratios };
      } else {
        scores[item.code] = {
          score: marked[0].score,
          confidence: 'high',
          readText: String(marked[0].score),
          ratios: ratios
        };
      }
    });
    return scores;
  }

  async function processImage(root, source, filename) {
    showMessage(root, 'Mendeteksi sudut dan mengoreksi perspektif: ' + filename);
    await new Promise(function (resolve) { global.setTimeout(resolve, 0); });
    const result = rectifyAndIdentify(source);
    const metadata = result.metadata;
    const aspect = aspectsFor(scanState.ctx, scanState.jenjang).find(function (item) {
      return item.code === metadata.aspectCode;
    });
    if (!aspect) throw new Error('Aspek pada lembar tidak tersedia untuk jenjang aktif.');
    const team = teamsFor(scanState.ctx, scanState.jenjang).find(function (item) {
      return item.noTampil === metadata.noTampil;
    });
    if (!team) throw new Error('Nomor tampil pada lembar tidak ditemukan untuk jenjang aktif.');
    if (metadata.juriSlot > juryCount(scanState.ctx, scanState.jenjang)) {
      throw new Error('Slot Juri pada lembar tidak tersedia pada jenjang aktif.');
    }
    const items = rubricFor(scanState.ctx, scanState.jenjang, aspect.code);
    const pages = Math.ceil(items.length / pageSize(aspect));
    if (metadata.page > pages) throw new Error('Nomor halaman di lembar melebihi jumlah halaman aspek.');
    const key = resultGroupKey(metadata);
    const group = scanState.groups[key] || {
      key: key,
      metadata: metadata,
      scores: Object.create(null),
      pages: Object.create(null)
    };
    group.pages[metadata.page] = filename;
    Object.assign(group.scores, readBubbleScores(result.canvas, metadata, aspect, items));
    scanState.groups[key] = group;
    scanState.filesProcessed.push(filename);
    renderScannedGroups(root);
    updateSaveButton(root);
    showMessage(root, 'Lembar ' + filename + ' berhasil dibaca. Periksa bubble Amber dan koreksi bila diperlukan.', 'success');
  }

  async function saveScannedGroups(root) {
    const groups = Object.keys(scanState.groups).map(function (key) { return scanState.groups[key]; });
    if (!groups.length) return;
    const api = global.RekapApi;
    if (!api || typeof api.post !== 'function') {
      showMessage(root, 'Modul API belum siap.', 'error');
      return;
    }
    const button = root.querySelector('[data-omr-save]');
    button.disabled = true;
    let saved = 0;
    try {
      for (let groupIndex = 0; groupIndex < groups.length; groupIndex++) {
        const group = groups[groupIndex];
        const metadata = group.metadata;
        const aspect = aspectsFor(scanState.ctx, scanState.jenjang).find(function (item) {
          return item.code === metadata.aspectCode;
        });
        const items = rubricFor(scanState.ctx, scanState.jenjang, metadata.aspectCode);
        if (!aspect || !items.length || !items.every(function (item) {
          return group.scores[item.code] && group.scores[item.code].score !== null &&
            group.scores[item.code].score !== '' && Number.isFinite(Number(group.scores[item.code].score));
        })) throw new Error('Butir ' + metadata.aspectCode + ' belum lengkap; pindai semua halaman dan isi nilai kosong.');
        if (global.Swal && typeof global.Swal.fire === 'function') {
          const confirm = await global.Swal.fire({
            title: 'Simpan nilai hasil OMR?',
            text: teamName(scanState.ctx, scanState.jenjang, metadata.noTampil) + ' · J' +
              metadata.juriSlot + ' · ' + aspect.name,
            showCancelButton: true,
            confirmButtonText: 'Simpan Nilai',
            cancelButtonText: 'Periksa Lagi'
          });
          if (!confirm.isConfirmed) break;
        } else if (!global.confirm('Simpan hasil OMR untuk tim ' + metadata.noTampil + ', J' +
            metadata.juriSlot + ', aspek ' + aspect.name + '?')) {
          break;
        }
        showMessage(root, 'Mengambil lock dan menyimpan nilai ' + (groupIndex + 1) + '/' + groups.length + '…');
        const claim = await api.post('claimRekapInput', {
          kodeEvent: scanState.ctx.kodeEvent,
          jenjang: scanState.jenjang,
          noTampil: metadata.noTampil,
          juriSlot: metadata.juriSlot
        });
        if (!claim || !claim.ok || !claim.data || !claim.data.claimed) {
          const owner = claim && claim.data && claim.data.claim ? claim.data.claim.nama : '';
          throw new Error((claim && claim.error) || ('Slot sedang diinput oleh ' + (owner || 'pengguna lain') + '.'));
        }
        const scores = items.map(function (item) {
          return { itemCode: item.code, score: Number(group.scores[item.code].score) };
        });
        const response = await api.post('saveManualScores', {
          transaction_id: idbTransactionId(),
          kodeEvent: scanState.ctx.kodeEvent,
          jenjang: scanState.jenjang,
          noTampil: metadata.noTampil,
          juriSlot: metadata.juriSlot,
          aspectCode: metadata.aspectCode,
          scores: scores,
          claimToken: claim.data.claimToken,
          source: 'OMR'
        });
        if (!response || !response.ok) {
          await api.post('releaseRekapInput', {
            kodeEvent: scanState.ctx.kodeEvent,
            jenjang: scanState.jenjang,
            noTampil: metadata.noTampil,
            juriSlot: metadata.juriSlot,
            claimToken: claim.data.claimToken
          });
          throw new Error((response && response.error) || 'Nilai OMR gagal disimpan.');
        }
        saved++;
      }
      if (!saved) {
        button.disabled = false;
        return;
      }
      showMessage(root, saved + ' aspek berhasil disimpan melalui lock Juri dan dicatat di Audit_Log.', 'success');
      if (typeof scanState.ctx.reloadState === 'function') await scanState.ctx.reloadState();
      if (saved === groups.length) {
        global.setTimeout(closeOverlay, 450);
      } else {
        button.disabled = false;
      }
    } catch (error) {
      showMessage(root, 'Simpan OMR gagal: ' + (error.message || 'kesalahan server.'), 'error');
      button.disabled = false;
    }
  }

  function base64FromBlob(blob) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function () {
        const data = String(reader.result || '');
        resolve(data.substring(data.indexOf(',') + 1));
      };
      reader.onerror = function () { reject(new Error('Foto bukti gagal dibaca.')); };
      reader.readAsDataURL(blob);
    });
  }

  async function compressedEvidence(file) {
    const source = await imageFileToCanvas(file);
    const scale = Math.min(1, 1800 / Math.max(source.width, source.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(source.width * scale));
    canvas.height = Math.max(1, Math.round(source.height * scale));
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    let quality = 0.82;
    let blob = await canvasBlobQuality(canvas, quality);
    while (blob.size > 850000 && quality > 0.42) {
      quality -= 0.1;
      blob = await canvasBlobQuality(canvas, quality);
    }
    if (blob.size > MAX_UPLOAD_BYTES) throw new Error('Foto bukti terlalu besar setelah dikompres.');
    return { blob: blob, base64: await base64FromBlob(blob), mimeType: 'image/jpeg' };
  }

  function canvasBlobQuality(canvas, quality) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (blob) {
        if (blob) resolve(blob);
        else reject(new Error('Foto bukti gagal dikompres.'));
      }, 'image/jpeg', quality);
    });
  }

  async function saveEvidence(root) {
    if (!scanState.files.length) return;
    const fileRecord = scanState.files[scanState.files.length - 1];
    const button = root.querySelector('[data-omr-evidence]');
    button.disabled = true;
    try {
      const compressed = await compressedEvidence(fileRecord.file);
      const group = Object.keys(scanState.groups).map(function (key) { return scanState.groups[key]; })[0];
      const metadata = group ? group.metadata : { noTampil: '', juriSlot: '', aspectCode: '' };
      const result = await global.RekapApi.post('uploadFile', {
        transaction_id: idbTransactionId(),
        kind: 'omr-bukti',
        kodeEvent: scanState.ctx.kodeEvent,
        jenjang: scanState.jenjang,
        noTampil: metadata.noTampil,
        juriSlot: metadata.juriSlot,
        aspectCode: metadata.aspectCode,
        filename: fileRecord.name,
        mimeType: compressed.mimeType,
        base64: compressed.base64
      });
      if (!result || !result.ok) throw new Error((result && result.error) || 'Foto bukti gagal diunggah.');
      showMessage(root, 'Foto bukti tersimpan di Drive event. ID berkas: ' +
        (result.data && result.data.fileId ? result.data.fileId : '-'), 'success');
    } catch (error) {
      showMessage(root, error.message || 'Foto bukti gagal diunggah.', 'error');
    } finally {
      button.disabled = false;
    }
  }

  function openPrintDialog(options) {
    const ctx = options.ctx;
    const jenjang = options.jenjang;
    const teams = teamsFor(ctx, jenjang);
    const aspects = options.aspects && options.aspects.length ? options.aspects : aspectsFor(ctx, jenjang);
    if (!teams.length) throw new Error('Belum ada peserta pada jenjang ' + jenjang + '.');
    if (!aspects.length) throw new Error('Belum ada aspek penilaian pada jenjang ' + jenjang + '.');
    const overlay = document.createElement('div');
    overlay.className = 'omr-modal-backdrop';
    overlay.innerHTML = '<section class="omr-modal card" role="dialog" aria-modal="true" aria-labelledby="omr-print-title">' +
      '<div class="card-title"><div><h2 id="omr-print-title">Cetak Lembar OMR</h2><p class="hint">' +
      'Lembar dibuat untuk peserta, slot Juri, dan aspek terpilih.</p></div>' +
      '<button type="button" class="btn btn-outline btn-sm" data-omr-print-close>Tutup</button></div>' +
      '<div class="omr-print-form"><label class="field"><span>Tim</span><select class="input" data-omr-team>' +
      teams.map(function (team) {
        return '<option value="' + esc(team.noTampil) + '">' + esc(team.noTampil + ' — ' + team.namaTim) + '</option>';
      }).join('') + '</select></label>' +
      '<label class="field"><span>Slot Juri</span><select class="input" data-omr-slot>' +
      Array.from({ length: juryCount(ctx, jenjang) }, function (_, index) {
        return '<option value="' + (index + 1) + '">J' + (index + 1) + '</option>';
      }).join('') + '</select></label>' +
      '<label class="field"><span>Aspek</span><select class="input" data-omr-aspect>' +
      aspects.map(function (aspect) {
        return '<option value="' + esc(aspect.code) + '">' + esc(aspect.name + ' (' + aspect.code + ')') + '</option>';
      }).join('') + '</select></label>' +
      '<label class="field"><span>Ukuran kertas</span><select class="input" data-omr-paper>' +
      '<option value="F4">F4 (215 × 330 mm)</option><option value="A4">A4 (210 × 297 mm)</option></select></label>' +
      '<p class="omr-message" data-omr-print-message role="status"></p>' +
      '<button type="button" class="btn btn-navy" data-omr-print>Siapkan dan Cetak</button></div></section>';
    document.body.appendChild(overlay);
    overlay.addEventListener('click', function (event) {
      if (event.target.closest('[data-omr-print-close]') || event.target === overlay) {
        overlay.remove();
        return;
      }
      if (!event.target.closest('[data-omr-print]')) return;
      try {
        const team = teams.find(function (item) {
          return item.noTampil === overlay.querySelector('[data-omr-team]').value;
        });
        const aspect = aspects.find(function (item) {
          return item.code === overlay.querySelector('[data-omr-aspect]').value;
        });
        printPages(ctx, jenjang, team, Number(overlay.querySelector('[data-omr-slot]').value),
          aspect, overlay.querySelector('[data-omr-paper]').value);
        overlay.remove();
      } catch (error) {
        const message = overlay.querySelector('[data-omr-print-message]');
        message.textContent = error.message || 'Lembar tidak dapat dicetak.';
        message.className = 'omr-message error';
      }
    });
  }

  function createReferencePage(paper, aspect, items, team, slot, page) {
    const dim = PAGE[paper];
    const width = 1050;
    const height = Math.round(width * dim.height / dim.width);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, width, height);
    const mmX = function (mm) { return mm * width / dim.width; };
    const mmY = function (mm) { return mm * height / dim.height; };
    context.fillStyle = '#000';
    [[4, 4], [dim.width - 12, 4], [dim.width - 12, dim.height - 12], [4, dim.height - 12]]
      .forEach(function (point) {
        context.fillRect(mmX(point[0]), mmY(point[1]), mmX(8), mmY(8));
      });
    const payload = makeBarcodePayload(team, slot, aspect.code, page, paper);
    barcodeBits(payload).forEach(function (bit, index) {
      if (bit) context.fillRect(mmX(BARCODE_X_MM + index * BARCODE_MODULE_MM),
        mmY(BARCODE_Y_MM - 3.5), mmX(BARCODE_MODULE_MM), mmY(7));
    });
    items.forEach(function (item, index) {
      const center = itemCenterMm(index, aspect, item);
      if (aspect.type === 'MANUAL') {
        const value = Number(item.testScore || 0);
        const digits = String(Math.floor(value)).padStart(6, '0').slice(-6).split('').map(Number);
        digits.forEach(function (digit, place) {
          const x = MANUAL_COLUMNS_X_MM + place * MANUAL_PLACE_STEP_MM + digit * MANUAL_DIGIT_STEP_MM + 0.9;
          context.beginPath();
          context.arc(mmX(x), mmY(center.y), mmX(0.9), 0, Math.PI * 2);
          context.fill();
        });
      } else {
        const options = scoreOptions(aspect, item);
        const foundIndex = options.indexOf(Number(item.testScore || 1));
        const scoreIndex = Math.max(0, foundIndex);
        const x = TOMBOL_COLUMNS_X_MM + scoreIndex * 10 + 5;
        context.beginPath();
        context.arc(mmX(x), mmY(center.y), mmX(2.35), 0, Math.PI * 2);
        context.fill();
      }
    });
    return canvas;
  }

  function createPerspectivePhoto(reference, paper, seed) {
    const dim = PAGE[paper];
    const width = 1250;
    const height = 1660;
    const photo = document.createElement('canvas');
    photo.width = width;
    photo.height = height;
    const context = photo.getContext('2d', { willReadFrequently: true });
    context.fillStyle = '#c9cdd0';
    context.fillRect(0, 0, width, height);
    const shifts = [[0, 0], [12, -8], [-9, 7]][seed % 3];
    const horizontalScale = 4.6;
    const verticalScale = 4.7;
    const points = [
      [135 + shifts[0], 90 + shifts[1]],
      [135 + (dim.width - 16) * horizontalScale - shifts[0], 115 + shifts[1]],
      [135 + (dim.width - 16) * horizontalScale - 35 - shifts[0],
        90 + (dim.height - 16) * verticalScale - shifts[1]],
      [110 + shifts[0], 90 + (dim.height - 16) * verticalScale - 30 - shifts[1]]
    ];
    const targetMarkers = [
      [MARKER_MM / dim.width, MARKER_MM / dim.height],
      [1 - MARKER_MM / dim.width, MARKER_MM / dim.height],
      [1 - MARKER_MM / dim.width, 1 - MARKER_MM / dim.height],
      [MARKER_MM / dim.width, 1 - MARKER_MM / dim.height]
    ];
    const photoMarkers = points.map(function (point) { return [point[0] / width, point[1] / height]; });
    const inverse = solveHomography(photoMarkers, targetMarkers);
    const sourceData = reference.getContext('2d').getImageData(0, 0, reference.width, reference.height);
    const output = context.createImageData(width, height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const target = (y * width + x) * 4;
        const normalized = mapHomography(inverse, x / width, y / height);
        const sx = Math.round(normalized[0] * reference.width);
        const sy = Math.round(normalized[1] * reference.height);
        if (sx >= 0 && sy >= 0 && sx < reference.width && sy < reference.height) {
          const src = (sy * reference.width + sx) * 4;
          output.data[target] = sourceData.data[src];
          output.data[target + 1] = sourceData.data[src + 1];
          output.data[target + 2] = sourceData.data[src + 2];
        } else {
          output.data[target] = 201;
          output.data[target + 1] = 205;
          output.data[target + 2] = 208;
        }
        output.data[target + 3] = 255;
      }
    }
    context.putImageData(output, 0, 0);
    return photo;
  }

  async function runSelfTest() {
    const outcomes = [];
    const cases = [
      { paper: 'A4', scores: [1, 3, 5], expected: [1, 3, 5] },
      { paper: 'F4', scores: [2, 4, 1], expected: [2, 4, 1] },
      { paper: 'A4', scores: [5, 2, 4], expected: [5, 2, 4] }
    ];
    for (let index = 0; index < cases.length; index++) {
      const example = cases[index];
      const aspect = { code: 'UJI-' + (index + 1), name: 'Contoh Uji', type: 'TOMBOL', columns: 5 };
      const items = example.scores.map(function (score, row) {
        return { code: 'B' + row, name: 'Butir ' + (row + 1), maxScore: 5, order: row, testScore: score };
      });
      const reference = createReferencePage(example.paper, aspect, items,
        String(index + 1), 1, 1, example.paper);
      const photo = createPerspectivePhoto(reference, example.paper, index);
      let diagnostic = '';
      try {
        const nativeBarcode = readBarcode(reference, example.paper);
        const decoded = rectifyAndIdentify(photo);
        diagnostic = 'Acuan: ' + nativeBarcode + ' · terbaca: ' +
          [decoded.metadata.noTampil, decoded.metadata.juriSlot, decoded.metadata.aspectCode,
            decoded.metadata.page, decoded.metadata.paper].join('|');
        const scores = readBubbleScores(decoded.canvas, decoded.metadata, aspect, items);
        const actual = items.map(function (item) { return scores[item.code].score; });
        outcomes.push({
          pass: JSON.stringify(actual) === JSON.stringify(example.expected),
          paper: decoded.metadata.paper,
          expected: example.expected,
          actual: actual,
          diagnostic: diagnostic,
          preview: photo.toDataURL('image/jpeg', 0.72)
        });
      } catch (error) {
        outcomes.push({
          pass: false,
          paper: example.paper,
          expected: example.expected,
          actual: [],
          error: error.message || 'Scan gagal.',
          diagnostic: diagnostic,
          preview: photo.toDataURL('image/jpeg', 0.72)
        });
      }
      await new Promise(function (resolve) { global.setTimeout(resolve, 0); });
    }
    return outcomes;
  }

  async function renderSelfTest(root) {
    showMessage(root, 'Membuat dan memindai tiga foto simulasi dengan sudut/perspektif berbeda…');
    const outcomes = await runSelfTest();
    const passed = outcomes.filter(function (item) { return item.pass; }).length;
    const page = document.createElement('div');
    page.className = 'omr-test-page';
    page.innerHTML = '<div class="card-title"><div><h3>Halaman Uji Sementara OMR</h3>' +
      '<p class="hint">Tiga foto simulasi dibuat lokal; bukan sampel foto lapangan.</p></div>' +
      '<span class="badge ' + (passed === 3 ? 'badge-emerald' : 'badge-coral') + '">' +
      passed + '/3 · ' + (passed / 3 * 100).toFixed(0) + '% exact match</span></div>' +
      '<div class="omr-test-grid">' + outcomes.map(function (item, index) {
        return '<article class="card"><img src="' + item.preview + '" alt="Contoh foto OMR ' + (index + 1) + '">' +
          '<h4>Contoh ' + (index + 1) + ' · ' + item.paper + '</h4><p>Harapan: ' +
          esc(item.expected.join(', ')) + '</p><p>Terbaca: ' + esc(item.actual.join(', ') || item.error) +
          '</p><small>Barcode acuan: ' + esc(item.diagnostic || '-') + '</small><br><span class="badge ' +
          (item.pass ? 'badge-emerald' : 'badge-coral') + '">' +
          (item.pass ? 'Lulus' : 'Gagal') + '</span></article>';
      }).join('') + '</div><p class="hint">Akurasi di atas hanya berlaku pada tiga lembar sintetis ini; belum mengukur foto kamera nyata, tulisan pensil, blur, atau pencahayaan lapangan.</p>' +
      '<button type="button" class="btn btn-outline" data-omr-test-close>Kembali ke pemindai</button>';
    const results = root.querySelector('[data-omr-results]');
    results.innerHTML = '';
    results.appendChild(page);
    root.querySelector('[data-omr-test-close]').addEventListener('click', function () {
      renderScanner(root);
      showMessage(root, passed + '/3 foto simulasi cocok tepat. Uji lapangan masih diperlukan.',
        passed === 3 ? 'success' : 'warning');
    });
    showMessage(root, 'Pengujian selesai: ' + passed + ' dari 3 foto simulasi cocok tepat.',
      passed === 3 ? 'success' : 'warning');
  }

  function open(options) {
    if (activeOverlay) closeOverlay();
    const opts = options || {};
    const jenjang = String(opts.jenjang || opts.ctx.jenjang || '').trim();
    scanState = {
      ctx: opts.ctx,
      jenjang: jenjang,
      groups: Object.create(null),
      files: [],
      filesProcessed: []
    };
    activeOverlay = document.createElement('div');
    activeOverlay.className = 'omr-host';
    document.body.appendChild(activeOverlay);
    renderScanner(activeOverlay);
  }

  global.RekapOMRScanner = {
    open: open,
    print: openPrintDialog,
    scan: rectifyAndIdentify,
    runSelfTest: runSelfTest
  };
})(window);

// Tab 2: peserta per jenjang serta akun Penyelenggara dan Juri.
(function (global) {
  'use strict';

  const JENJANG = (global.RekapConfig && global.RekapConfig.JENJANG_LIST) || [];
  const drafts = Object.create(null);
  const dirty = Object.create(null);

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function rowsOf(ctx, tabName) {
    const tab = ctx.state && ctx.state.tabs ? ctx.state.tabs[tabName] : null;
    return tab && Array.isArray(tab.rows) ? tab.rows : [];
  }

  function dataKey(ctx, jenjang) {
    return String(ctx.kodeEvent || '') + '|' + String(jenjang || '');
  }

  function participantData(ctx, jenjang) {
    return rowsOf(ctx, 'Peserta').filter(function (row) {
      return String(row[1] || '').trim() === jenjang &&
        row.slice(0, 7).some(function (value) { return String(value == null ? '' : value).trim() !== ''; });
    }).map(function (row) {
      return {
        noTampil: String(row[0] || '').trim(),
        jenjang: jenjang,
        namaTim: String(row[2] || '').trim(),
        namaSekolah: String(row[3] || '').trim(),
        namaPelatih: String(row[4] || '').trim(),
        waPelatih: String(row[5] || '').trim(),
        status: String(row[6] || 'Terdaftar').trim()
      };
    });
  }

  function getDraft(ctx, jenjang) {
    const key = dataKey(ctx, jenjang);
    if (!Object.prototype.hasOwnProperty.call(drafts, key)) drafts[key] = participantData(ctx, jenjang);
    return drafts[key];
  }

  function setDraft(ctx, jenjang, rows) {
    const key = dataKey(ctx, jenjang);
    drafts[key] = rows;
    dirty[key] = true;
  }

  function parseAspects(value) {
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

  function request(action, payload) {
    const api = global.RekapApi;
    if (!api || typeof api.post !== 'function') {
      return Promise.resolve({ ok: false, error: 'Modul API belum siap.' });
    }
    const transactionId = global.crypto && global.crypto.randomUUID
      ? global.crypto.randomUUID()
      : 'tx-' + Date.now() + '-' + Math.random().toString(16).slice(2);
    return api.post(action, Object.assign({ transaction_id: transactionId }, payload));
  }

  async function finishWrite(ctx, result, successMessage) {
    if (!result || !result.ok) {
      await alertBox(false, (result && result.error) || 'Perubahan gagal disimpan.');
      return false;
    }
    if (typeof ctx.reloadState === 'function') await ctx.reloadState();
    await alertBox(true, successMessage);
    return true;
  }

  function validateParticipantNumbers(rows) {
    const used = Object.create(null);
    for (let i = 0; i < rows.length; i++) {
      const no = String(rows[i].noTampil || '').trim();
      if (!no) continue;
      const key = no.toLowerCase();
      if (used[key]) return 'Nomor tampil "' + no + '" dipakai lebih dari sekali pada jenjang ini.';
      used[key] = true;
    }
    return '';
  }

  function renderParticipantRows(rows) {
    if (!rows.length) {
      return '<tr><td class="sticky-left" colspan="7">Belum ada peserta pada jenjang ini.</td></tr>';
    }
    return rows.map(function (row, index) {
      return '<tr>' +
        '<td class="sticky-left">' + esc(row.noTampil || 'Belum diundi') + '</td>' +
        '<td class="sticky-school">' + esc(row.namaSekolah) + '</td>' +
        '<td>' + esc(row.namaTim) + '</td>' +
        '<td>' + esc(row.namaPelatih) + '</td>' +
        '<td>' + esc(row.waPelatih) + '</td>' +
        '<td>' + esc(row.status || 'Terdaftar') + '</td>' +
        '<td><div class="table-actions">' +
          '<button type="button" class="btn btn-sm btn-outline" data-participant-edit="' + index + '">Ubah</button>' +
          '<button type="button" class="btn btn-sm btn-outline" data-participant-delete="' + index + '">Hapus</button>' +
        '</div></td>' +
      '</tr>';
    }).join('');
  }

  function renderOrganizerRows(ctx) {
    const overview = (ctx.state && ctx.state.overview) || {};
    let extras = [];
    try {
      extras = JSON.parse(overview.Akun_Penyelenggara_JSON || '[]');
      if (!Array.isArray(extras)) throw new Error('Daftar bukan array.');
    } catch (error) {
      return '<p class="hint">Data akun Penyelenggara tidak valid. Periksa Overview pada database event.</p>';
    }

    const mainUsername = String(overview.Penyelenggara_Username || '').trim();
    const accounts = [{
      primary: true,
      oldUsername: mainUsername,
      username: mainUsername,
      nama: String(overview.Penyelenggara_Nama || '').trim()
    }].concat(extras.map(function (account) {
      return {
        primary: false,
        oldUsername: String(account.username || '').trim(),
        username: String(account.username || '').trim(),
        nama: String(account.nama || '').trim()
      };
    }));

    return accounts.map(function (account) {
      return '<div class="account-row organizer-account-row" data-primary="' + (account.primary ? '1' : '0') +
        '" data-old-username="' + esc(account.oldUsername) + '">' +
        '<span class="badge ' + (account.primary ? 'badge-steel' : 'badge-amber') + '">' +
          (account.primary ? 'Akun Utama' : 'Penyelenggara Tambahan') + '</span>' +
        '<label class="field"><span>Username</span><input class="input organizer-username" value="' +
          esc(account.username) + '" required></label>' +
        '<label class="field"><span>Nama</span><input class="input organizer-name" value="' +
          esc(account.nama) + '" required></label>' +
        '<label class="field"><span>PIN ' + (account.oldUsername ? '(kosongkan jika tetap)' : '4–6 digit') +
          '</span><input class="input organizer-pin" type="password" inputmode="numeric" maxlength="6" pattern="[0-9]{4,6}" autocomplete="new-password"></label>' +
        (account.primary
          ? '<span class="hint">Akun utama wajib dipertahankan.</span>'
          : '<button type="button" class="btn btn-sm btn-outline" data-organizer-remove>Hapus</button>') +
      '</div>';
    }).join('');
  }

  function renderAspectChecks(aspects, assigned, index) {
    if (!aspects.length) return '<p class="hint">Aspek penilaian belum tersedia di Tab 3.</p>';
    return aspects.map(function (aspect) {
      const checked = assigned.indexOf(aspect.kode) !== -1 ? ' checked' : '';
      return '<label class="ov-check"><input class="juri-aspect" type="checkbox" value="' +
        esc(aspect.kode) + '" data-jenjang="' + esc(aspect.jenjang) +
        '" name="juri-aspek-' + index + '"' + checked + '> ' +
        esc(aspect.nama || aspect.kode) + (aspect.jenjang ? ' (' + esc(aspect.jenjang) + ')' : '') + '</label>';
    }).join('');
  }

  function renderJuriRows(ctx, jenjangList) {
    const aspects = rowsOf(ctx, 'Aspek_Penilaian').filter(function (row) {
      return String(row[0] || '').trim();
    }).map(function (row) {
      return {
        kode: String(row[0] || '').trim(),
        nama: String(row[1] || '').trim(),
        jenjang: String(row[3] || '').trim()
      };
    });
    const rows = rowsOf(ctx, 'Daftar_Juri').filter(function (row) {
      return row.slice(0, 3).some(function (value) { return String(value || '').trim(); });
    });
    if (!rows.length) rows.push(['', '', '', '', '', '', 'Aktif']);
    return rows.map(function (row, index) {
      const assigned = parseAspects(row[5]);
      const assignedJenjang = jenjangList.indexOf(String(row[4] || '').trim()) !== -1
        ? String(row[4]).trim()
        : (jenjangList[0] || '');
      const isExisting = Boolean(String(row[2] || '').trim());
      const gradeOptions = jenjangList.map(function (jenjang) {
        return '<option value="' + esc(jenjang) + '"' +
          (jenjang === assignedJenjang ? ' selected' : '') + '>' + esc(jenjang) + '</option>';
      }).join('');
      return '<div class="juri-account-row" data-juri-no="' + esc(row[0] || '') +
        '" data-old-username="' + esc(row[2] || '') + '">' +
        '<div class="account-row-head"><b>Juri ' + esc(row[0] || 'Baru') + '</b>' +
          '<button type="button" class="btn btn-sm btn-outline" data-juri-remove>Hapus</button></div>' +
        '<div class="form-row cols-2">' +
          '<label class="field"><span>Nama Juri</span><input class="input juri-name" value="' + esc(row[1] || '') + '" required></label>' +
          '<label class="field"><span>Username</span><input class="input juri-username" value="' + esc(row[2] || '') + '" required></label>' +
          '<label class="field"><span>PIN ' + (isExisting ? '(kosongkan jika tetap)' : '4–6 digit') +
            '</span><input class="input juri-pin" type="password" inputmode="numeric" maxlength="6" pattern="[0-9]{4,6}" autocomplete="new-password"></label>' +
          '<label class="field"><span>Jenjang Tugas</span><select class="input juri-jenjang" required>' +
            (gradeOptions || '<option value="">Belum ada jenjang aktif</option>') + '</select></label>' +
          '<label class="field"><span>Status</span><select class="input juri-status">' +
            '<option value="Aktif"' + (/non/i.test(String(row[6] || '')) ? '' : ' selected') + '>Aktif</option>' +
            '<option value="Nonaktif"' + (/non/i.test(String(row[6] || '')) ? ' selected' : '') + '>Nonaktif</option>' +
          '</select></label>' +
        '</div>' +
        '<fieldset class="field juri-aspects"><legend>Penugasan Aspek</legend>' +
          renderAspectChecks(aspects, assigned, index) +
        '</fieldset>' +
      '</div>';
    }).join('');
  }

  function bindParticipants(panel, ctx, jenjang) {
    const key = dataKey(ctx, jenjang);
    const getRows = function () { return getDraft(ctx, jenjang); };
    const form = panel.querySelector('#participant-form');
    const tbody = panel.querySelector('#participant-tbody');

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      const rows = getRows().slice();
      const editIndex = panel.querySelector('#participant-edit-index').value;
      const item = {
        noTampil: panel.querySelector('#participant-no').value.trim(),
        jenjang: jenjang,
        namaTim: panel.querySelector('#participant-team').value.trim(),
        namaSekolah: panel.querySelector('#participant-school').value.trim(),
        namaPelatih: panel.querySelector('#participant-coach').value.trim(),
        waPelatih: panel.querySelector('#participant-phone').value.trim(),
        status: editIndex === '' ? 'Terdaftar' : rows[Number(editIndex)].status
      };
      if (!item.namaSekolah) {
        alertBox(false, 'Nama sekolah wajib diisi.');
        return;
      }
      if (editIndex === '') rows.push(item);
      else rows[Number(editIndex)] = item;
      const invalid = validateParticipantNumbers(rows);
      if (invalid) {
        alertBox(false, invalid);
        return;
      }
      setDraft(ctx, jenjang, rows);
      render(panel, ctx);
      bind(panel, ctx);
    });

    tbody.addEventListener('click', async function (event) {
      const edit = event.target.closest ? event.target.closest('[data-participant-edit]') : null;
      if (edit) {
        const index = Number(edit.getAttribute('data-participant-edit'));
        const item = getRows()[index];
        panel.querySelector('#participant-edit-index').value = String(index);
        panel.querySelector('#participant-no').value = item.noTampil;
        panel.querySelector('#participant-school').value = item.namaSekolah;
        panel.querySelector('#participant-team').value = item.namaTim;
        panel.querySelector('#participant-coach').value = item.namaPelatih;
        panel.querySelector('#participant-phone').value = item.waPelatih;
        panel.querySelector('#participant-add').textContent = 'Simpan Baris';
        panel.querySelector('#participant-cancel').hidden = false;
        panel.querySelector('#participant-school').focus();
        return;
      }
      const remove = event.target.closest ? event.target.closest('[data-participant-delete]') : null;
      if (!remove) return;
      const index = Number(remove.getAttribute('data-participant-delete'));
      const item = getRows()[index];
      if (!await confirmAction('Hapus peserta ' + (item.namaSekolah || item.namaTim) + '?')) return;
      const rows = getRows().slice();
      rows.splice(index, 1);
      setDraft(ctx, jenjang, rows);
      render(panel, ctx);
      bind(panel, ctx);
    });

    panel.querySelector('#participant-cancel').addEventListener('click', function () {
      render(panel, ctx);
      bind(panel, ctx);
    });

    panel.querySelector('#participant-save').addEventListener('click', async function (event) {
      const rows = getRows();
      const invalid = validateParticipantNumbers(rows);
      if (invalid) {
        await alertBox(false, invalid);
        return;
      }
      const button = event.currentTarget;
      button.disabled = true;
      try {
        const result = await request('saveParticipants', {
          kodeEvent: ctx.kodeEvent,
          jenjang: jenjang,
          participants: rows
        });
        if (result && result.ok) {
          delete drafts[key];
          delete dirty[key];
        }
        await finishWrite(ctx, result, 'Perubahan peserta tersimpan.');
      } catch (error) {
        await alertBox(false, error.message || 'Perubahan peserta gagal disimpan.');
      } finally {
        button.disabled = false;
      }
    });

    const drawButton = panel.querySelector('#participant-draw');
    drawButton.addEventListener('click', async function () {
      if (dirty[key]) {
        await alertBox(false, 'Simpan perubahan peserta terlebih dahulu sebelum mengacak nomor tampil.');
        return;
      }
      if (!await confirmAction('Nomor tampil seluruh peserta jenjang ' + jenjang + ' akan ditimpa. Lanjutkan pengundian?')) return;
      drawButton.disabled = true;
      drawButton.classList.add('participant-spinning');
      const oldText = drawButton.textContent;
      drawButton.textContent = 'Mengacak...';
      try {
        await new Promise(function (resolve) { global.setTimeout(resolve, 650); });
        const result = await request('drawParticipants', { kodeEvent: ctx.kodeEvent, jenjang: jenjang });
        if (result && result.ok) {
          delete drafts[key];
          delete dirty[key];
        }
        await finishWrite(ctx, result, 'Nomor tampil berhasil diacak dan dicatat pada Audit_Log.');
      } catch (error) {
        await alertBox(false, error.message || 'Pengundian nomor tampil gagal.');
      } finally {
        drawButton.classList.remove('participant-spinning');
        drawButton.textContent = oldText;
        drawButton.disabled = false;
      }
    });

    const importInput = panel.querySelector('#participant-import');
    importInput.addEventListener('change', async function () {
      const file = importInput.files && importInput.files[0];
      if (!file) return;
      if (!global.XLSX || !global.XLSX.read || !global.XLSX.utils) {
        await alertBox(false, 'SheetJS tidak tersedia. Periksa koneksi CDN lalu coba lagi.');
        importInput.value = '';
        return;
      }
      try {
        const workbook = global.XLSX.read(await file.arrayBuffer(), { type: 'array', raw: false });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        const matrix = global.XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false });
        const headerIndex = matrix.findIndex(function (row) {
          return row.some(function (cell) { return String(cell || '').trim(); });
        });
        if (headerIndex < 0) throw new Error('File tidak memiliki baris judul kolom.');
        const normalize = function (value) {
          return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .toLowerCase().replace(/[^a-z0-9]/g, '');
        };
        const headerMap = Object.create(null);
        matrix[headerIndex].forEach(function (name, index) { headerMap[normalize(name)] = index; });
        const findColumn = function (aliases) {
          for (let i = 0; i < aliases.length; i++) {
            if (headerMap[aliases[i]] !== undefined) return headerMap[aliases[i]];
          }
          return -1;
        };
        const cols = {
          no: findColumn(['notampil', 'nomortampil', 'nomorurut']),
          jenjang: findColumn(['jenjang', 'divisi']),
          school: findColumn(['namasekolah', 'asalsekolah', 'sekolah']),
          team: findColumn(['namatim', 'namapasukan', 'tim']),
          coach: findColumn(['namapelatih', 'pelatih']),
          phone: findColumn(['nowapelatih', 'wapelatih', 'nomorwapelatih', 'whatsapp']),
          status: findColumn(['status'])
        };
        if (cols.school < 0) throw new Error('Header Nama Sekolah tidak ditemukan.');
        const imported = [];
        for (let i = headerIndex + 1; i < matrix.length; i++) {
          const row = matrix[i];
          if (!row.some(function (cell) { return String(cell || '').trim(); })) continue;
          const cell = function (index) { return index < 0 ? '' : String(row[index] == null ? '' : row[index]).trim(); };
          const rowJenjang = cell(cols.jenjang) || jenjang;
          if (rowJenjang !== jenjang) throw new Error('Baris ' + (i + 1) + ' memiliki jenjang selain ' + jenjang + '.');
          const school = cell(cols.school);
          const team = cell(cols.team);
          if (!school) throw new Error('Nama Sekolah kosong pada baris ' + (i + 1) + '.');
          imported.push({
            noTampil: cell(cols.no),
            jenjang: jenjang,
            namaSekolah: school,
            namaTim: team,
            namaPelatih: cell(cols.coach),
            waPelatih: cell(cols.phone),
            status: cell(cols.status) || 'Terdaftar'
          });
        }
        if (!imported.length) throw new Error('Tidak ada baris peserta untuk diimpor.');
        const merged = getRows().concat(imported);
        const invalid = validateParticipantNumbers(merged);
        if (invalid) throw new Error(invalid);
        setDraft(ctx, jenjang, merged);
        render(panel, ctx);
        bind(panel, ctx);
        await alertBox(true, imported.length + ' peserta ditambahkan ke draf. Tekan Simpan Perubahan untuk mengirimnya.');
      } catch (error) {
        await alertBox(false, error.message || 'File Excel/CSV tidak dapat dibaca.');
      } finally {
        importInput.value = '';
      }
    });
  }

  function render(panel, ctx) {
    const isSuperAdmin = ctx.peran === 'SUPERADMIN';
    const jenjangList = Array.isArray(ctx.activeJenjangList) ? ctx.activeJenjangList : [];
    const jenjang = jenjangList.indexOf(ctx.jenjang) !== -1 ? ctx.jenjang : (jenjangList[0] || '');
    const key = dataKey(ctx, jenjang);
    const participants = jenjang ? getDraft(ctx, jenjang) : [];
    const hasEvent = Boolean(ctx.kodeEvent);

    panel.innerHTML = '<div class="stack">' +
      '<section class="card">' +
        '<div class="card-title"><h2>Peserta ' + (jenjang ? '— ' + esc(jenjang) : '') +
          '</h2><span class="badge badge-steel">' + participants.length + ' peserta</span></div>' +
        (hasEvent && jenjang ? '<div class="participant-toolbar">' +
          '<label class="btn btn-outline btn-sm participant-import-label">Impor Excel/CSV' +
            '<input id="participant-import" type="file" accept=".xlsx,.xls,.csv" hidden></label>' +
          '<button type="button" class="btn btn-outline btn-sm" id="participant-draw"' +
            (participants.length ? '' : ' disabled') + '>Acak Nomor Urut Tampil</button>' +
          '<button type="button" class="btn btn-navy btn-sm" id="participant-save">Simpan Perubahan</button>' +
        '</div>' +
        '<p class="hint">Impor menambahkan baris ke daftar jenjang ini. Nomor tampil boleh dikosongkan sebelum pengundian.</p>' +
        '<form id="participant-form" class="participant-form">' +
          '<input type="hidden" id="participant-edit-index" value="">' +
          '<label class="field"><span>No. Tampil</span><input class="input" id="participant-no" maxlength="30"></label>' +
          '<label class="field"><span>Nama Sekolah</span><input class="input" id="participant-school" required></label>' +
          '<label class="field"><span>Nama Tim</span><input class="input" id="participant-team"></label>' +
          '<label class="field"><span>Nama Pelatih</span><input class="input" id="participant-coach"></label>' +
          '<label class="field"><span>No. WA Pelatih</span><input class="input" id="participant-phone" inputmode="tel"></label>' +
          '<button class="btn btn-outline" type="submit" id="participant-add">Tambah Peserta</button>' +
          '<button class="btn btn-outline" type="button" id="participant-cancel" hidden>Batal Ubah</button>' +
        '</form>' +
        '<div class="table-wrap participant-table-wrap"><table class="tbl participant-table">' +
          '<thead><tr><th class="sticky-left">No. Tampil</th><th class="sticky-school">Nama Sekolah</th>' +
            '<th>Nama Tim</th><th>Nama Pelatih</th><th>No. WA Pelatih</th><th>Status</th><th>Aksi</th></tr></thead>' +
          '<tbody id="participant-tbody">' + renderParticipantRows(participants) + '</tbody>' +
        '</table></div>' +
        '<p class="hint participant-dirty" ' + (dirty[key] ? '' : 'hidden') + '>Ada perubahan peserta yang belum disimpan.</p>' +
        '</section>' :
        '<p class="hint">Pilih event dan jenjang aktif terlebih dahulu untuk mengelola peserta.</p></section>') +
      (isSuperAdmin && hasEvent ? '<section class="card">' +
        '<div class="card-title"><h2>Akun Penyelenggara (xxx)</h2></div>' +
        '<p class="hint">Hanya Super Admin yang dapat mengelola akun Penyelenggara. PIN yang dikosongkan tidak diubah.</p>' +
        '<form id="organizer-form"><div id="organizer-account-list">' + renderOrganizerRows(ctx) + '</div>' +
          '<div class="card-actions"><button type="button" class="btn btn-outline" id="organizer-add">Tambah Penyelenggara</button>' +
          '<button type="submit" class="btn btn-navy" id="organizer-save">Simpan Akun Penyelenggara</button></div>' +
        '</form></section>' : '') +
      (hasEvent ? '<section class="card">' +
        '<div class="card-title"><h2>Akun Juri (JJJ)</h2><button type="button" class="btn btn-sm btn-outline" id="juri-add">Tambah Juri</button></div>' +
        '<p class="hint">PIN baru wajib 4–6 digit. Kosongkan PIN akun lama agar tetap memakai PIN yang tersimpan di server.</p>' +
        '<div id="juri-account-list">' + renderJuriRows(ctx, jenjangList) + '</div>' +
        '<div class="card-actions"><button type="button" class="btn btn-navy" id="juri-save">Simpan Akun Juri</button></div>' +
      '</section>' : '') +
    '</div>';
  }

  function bindOrganizerAccounts(panel, ctx) {
    const form = panel.querySelector('#organizer-form');
    if (!form) return;
    const list = panel.querySelector('#organizer-account-list');
    const addRow = function () {
      const row = document.createElement('div');
      row.className = 'account-row organizer-account-row';
      row.setAttribute('data-primary', '0');
      row.setAttribute('data-old-username', '');
      row.innerHTML = '<span class="badge badge-amber">Penyelenggara Tambahan</span>' +
        '<label class="field"><span>Username</span><input class="input organizer-username" required></label>' +
        '<label class="field"><span>Nama</span><input class="input organizer-name" required></label>' +
        '<label class="field"><span>PIN 4–6 digit</span><input class="input organizer-pin" type="password" inputmode="numeric" maxlength="6" pattern="[0-9]{4,6}" autocomplete="new-password"></label>' +
        '<button type="button" class="btn btn-sm btn-outline" data-organizer-remove>Hapus</button>';
      list.appendChild(row);
    };

    panel.querySelector('#organizer-add').addEventListener('click', addRow);
    list.addEventListener('click', function (event) {
      const remove = event.target.closest ? event.target.closest('[data-organizer-remove]') : null;
      if (remove) remove.closest('.organizer-account-row').remove();
    });
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      const accounts = Array.from(list.querySelectorAll('.organizer-account-row')).map(function (row) {
        return {
          primary: row.getAttribute('data-primary') === '1',
          oldUsername: row.getAttribute('data-old-username') || '',
          username: row.querySelector('.organizer-username').value.trim(),
          nama: row.querySelector('.organizer-name').value.trim(),
          pin: row.querySelector('.organizer-pin').value.trim()
        };
      });
      const usernames = Object.create(null);
      const primaryCount = accounts.filter(function (account) { return account.primary; }).length;
      if (primaryCount !== 1) {
        await alertBox(false, 'Harus tersedia tepat satu akun Penyelenggara utama.');
        return;
      }
      for (let i = 0; i < accounts.length; i++) {
        const account = accounts[i];
        if (!account.username || !account.nama) {
          await alertBox(false, 'Username dan nama Penyelenggara wajib diisi.');
          return;
        }
        const key = account.username.toLowerCase();
        if (usernames[key]) {
          await alertBox(false, 'Username Penyelenggara harus unik dalam event.');
          return;
        }
        usernames[key] = true;
        if ((account.pin || !account.oldUsername) && !/^\d{4,6}$/.test(account.pin)) {
          await alertBox(false, 'PIN akun baru atau PIN pengganti harus 4–6 digit.');
          return;
        }
      }
      const button = panel.querySelector('#organizer-save');
      button.disabled = true;
      try {
        const result = await request('saveOrganizerAccounts', {
          kodeEvent: ctx.kodeEvent,
          accounts: accounts
        });
        await finishWrite(ctx, result, 'Akun Penyelenggara tersimpan.');
      } catch (error) {
        await alertBox(false, error.message || 'Akun Penyelenggara gagal disimpan.');
      } finally {
        button.disabled = false;
      }
    });
  }

  function bindJuriAccounts(panel, ctx) {
    const list = panel.querySelector('#juri-account-list');
    const add = panel.querySelector('#juri-add');
    const save = panel.querySelector('#juri-save');
    if (!list || !save) return;

    const updateAspectVisibility = function (row) {
      const select = row.querySelector('.juri-jenjang');
      if (!select) return;
      row.querySelectorAll('.juri-aspect').forEach(function (checkbox) {
        const grade = checkbox.getAttribute('data-jenjang');
        const label = checkbox.closest('label');
        const visible = !grade || grade === select.value;
        label.hidden = !visible;
        if (!visible) checkbox.checked = false;
      });
    };

    list.querySelectorAll('.juri-account-row').forEach(updateAspectVisibility);

    if (add) {
      add.addEventListener('click', function () {
        const wrapper = document.createElement('div');
        wrapper.className = 'juri-account-row';
        wrapper.setAttribute('data-juri-no', '');
        wrapper.setAttribute('data-old-username', '');
        const grades = Array.isArray(ctx.activeJenjangList) ? ctx.activeJenjangList : [];
        const aspects = rowsOf(ctx, 'Aspek_Penilaian').filter(function (row) {
          return String(row[0] || '').trim();
        }).map(function (row) {
          return { kode: String(row[0] || '').trim(), nama: String(row[1] || '').trim(), jenjang: String(row[3] || '').trim() };
        });
        wrapper.innerHTML = '<div class="account-row-head"><b>Juri Baru</b><button type="button" class="btn btn-sm btn-outline" data-juri-remove>Hapus</button></div>' +
          '<div class="form-row cols-2">' +
            '<label class="field"><span>Nama Juri</span><input class="input juri-name" required></label>' +
            '<label class="field"><span>Username</span><input class="input juri-username" required></label>' +
            '<label class="field"><span>PIN 4–6 digit</span><input class="input juri-pin" type="password" inputmode="numeric" maxlength="6" pattern="[0-9]{4,6}" required></label>' +
            '<label class="field"><span>Jenjang Tugas</span><select class="input juri-jenjang" required>' +
              grades.map(function (grade) { return '<option value="' + esc(grade) + '">' + esc(grade) + '</option>'; }).join('') +
            '</select></label>' +
            '<label class="field"><span>Status</span><select class="input juri-status"><option value="Aktif">Aktif</option><option value="Nonaktif">Nonaktif</option></select></label>' +
          '</div><fieldset class="field juri-aspects"><legend>Penugasan Aspek</legend>' +
            renderAspectChecks(aspects, [], list.querySelectorAll('.juri-account-row').length) +
          '</fieldset>';
        list.appendChild(wrapper);
        updateAspectVisibility(wrapper);
      });
    }

    list.addEventListener('click', function (event) {
      const remove = event.target.closest ? event.target.closest('[data-juri-remove]') : null;
      if (remove) remove.closest('.juri-account-row').remove();
    });

    list.addEventListener('change', function (event) {
      const select = event.target.closest ? event.target.closest('.juri-jenjang') : null;
      if (!select) return;
      updateAspectVisibility(select.closest('.juri-account-row'));
    });

    save.addEventListener('click', async function () {
      const rows = Array.from(list.querySelectorAll('.juri-account-row'));
      const accounts = rows.map(function (row) {
        return {
          noJuri: row.getAttribute('data-juri-no') || '',
          oldUsername: row.getAttribute('data-old-username') || '',
          nama: row.querySelector('.juri-name').value.trim(),
          username: row.querySelector('.juri-username').value.trim(),
          pin: row.querySelector('.juri-pin').value.trim(),
          jenjang: row.querySelector('.juri-jenjang').value,
          aspek: Array.from(row.querySelectorAll('.juri-aspect:checked')).map(function (input) { return input.value; }),
          status: row.querySelector('.juri-status').value
        };
      });
      const seen = Object.create(null);
      const overview = (ctx.state && ctx.state.overview) || {};
      const orgNames = [overview.Penyelenggara_Username];
      try {
        JSON.parse(overview.Akun_Penyelenggara_JSON || '[]').forEach(function (account) {
          orgNames.push(account.username);
        });
      } catch (error) {
        await alertBox(false, 'Daftar akun Penyelenggara di Overview tidak valid.');
        return;
      }
      const organizerSet = Object.create(null);
      orgNames.forEach(function (name) { if (name) organizerSet[String(name).toLowerCase()] = true; });
      for (let i = 0; i < accounts.length; i++) {
        const account = accounts[i];
        if (!account.nama || !account.username || !account.jenjang) {
          await alertBox(false, 'Nama, username, dan jenjang tugas Juri wajib diisi.');
          return;
        }
        const username = account.username.toLowerCase();
        if (seen[username] || organizerSet[username]) {
          await alertBox(false, 'Username Juri harus unik dalam event.');
          return;
        }
        seen[username] = true;
        if ((account.pin || !account.oldUsername) && !/^\d{4,6}$/.test(account.pin)) {
          await alertBox(false, 'PIN Juri baru atau PIN pengganti harus 4–6 digit.');
          return;
        }
        if (!account.aspek.length) {
          await alertBox(false, 'Pilih minimal satu aspek untuk Juri ' + account.nama + '.');
          return;
        }
      }
      save.disabled = true;
      try {
        const result = await request('saveJuriAccounts', {
          kodeEvent: ctx.kodeEvent,
          accounts: accounts
        });
        await finishWrite(ctx, result, 'Akun dan penugasan Juri tersimpan.');
      } catch (error) {
        await alertBox(false, error.message || 'Akun Juri gagal disimpan.');
      } finally {
        save.disabled = false;
      }
    });
  }

  function bind(panel, ctx) {
    const jenjangList = Array.isArray(ctx.activeJenjangList) ? ctx.activeJenjangList : [];
    const jenjang = jenjangList.indexOf(ctx.jenjang) !== -1 ? ctx.jenjang : (jenjangList[0] || '');
    if (ctx.kodeEvent && jenjang) bindParticipants(panel, ctx, jenjang);
    bindOrganizerAccounts(panel, ctx);
    bindJuriAccounts(panel, ctx);
  }

  global.RekapTabPeserta = {
    init: function (panel, ctx) {
      if (!panel) return;
      render(panel, ctx || {});
      bind(panel, ctx || {});
    }
  };
})(window);

// Tab 1 Overview Lomba: identitas, berkas Drive, jenjang, dewan juri, siklus event, dan checklist kesiapan.
(function (global) {
  'use strict';

  const JENJANG = ['SD/MI', 'SMP/MTs', 'SMA/SMK/MA', 'Purna/Umum'];
  const STATUS_LIST = ['Persiapan', 'Aktif', 'Penilaian Selesai', 'Hasil Disahkan', 'Diarsipkan'];
  const MAX_IMAGE_BYTES = 700 * 1024;

  function esc(val) {
    return String(val == null ? '' : val).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function ov(ctx) {
    return (ctx && ctx.state && ctx.state.overview) || {};
  }

  function tabRows(ctx, name) {
    const tab = ctx && ctx.state && ctx.state.tabs ? ctx.state.tabs[name] : null;
    return tab && Array.isArray(tab.rows) ? tab.rows : [];
  }

  function jenjangAktif(map) {
    const parts = String((map && map.Jenjang_Aktif) || '').split(',').map(function (s) { return s.trim(); });
    return JENJANG.filter(function (j) { return parts.indexOf(j) !== -1; });
  }

  function isFrozen(map) {
    const flag = String((map && map.Freeze_Klasemen) || '').trim().toUpperCase();
    return flag === 'TRUE' || flag === 'YA' || flag === 'FREEZE';
  }

  function readJuri(ctx) {
    return tabRows(ctx, 'Daftar_Juri').filter(function (r) {
      return String(r[0] || '').trim() || String(r[1] || '').trim();
    }).map(function (r) {
      return {
        no: String(r[0] || '').trim(),
        nama: String(r[1] || '').trim(),
        username: String(r[2] || '').trim(),
        status: /non/i.test(String(r[6] || '')) ? 'Nonaktif' : 'Aktif'
      };
    });
  }

  function alertBox(ok, text) {
    if (global.Swal && typeof global.Swal.fire === 'function') {
      return global.Swal.fire({
        icon: ok ? 'success' : 'error',
        title: ok ? 'Tersimpan' : 'Gagal',
        text: text,
        confirmButtonText: 'Tutup'
      });
    }
    global.alert(text);
    return Promise.resolve();
  }

  function txId() {
    if (global.crypto && typeof global.crypto.randomUUID === 'function') return global.crypto.randomUUID();
    return 'tx-' + Date.now() + '-' + Math.random().toString(16).slice(2);
  }

  function liveScoreHref(kode) {
    const loc = global.location;
    const path = String(loc.pathname || '').replace(/[^/]*$/, 'livescore.html');
    return loc.origin + path + '?kodeEvent=' + encodeURIComponent(kode);
  }

  function checkedJenjang(root, boxName) {
    return Array.from(root.querySelectorAll('input[name="' + boxName + '"]:checked')).map(function (el) {
      return el.value;
    });
  }

  function compressImage(file, maxEdge) {
    if (!file || !/^image\/(jpeg|png|webp)$/i.test(file.type)) {
      return Promise.reject(new Error('Hanya berkas JPG, PNG, atau WEBP yang diizinkan.'));
    }
    if (file.size > 8 * 1024 * 1024) {
      return Promise.reject(new Error('Ukuran berkas asli melebihi 8 MB.'));
    }

    return new Promise(function (resolve, reject) {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('Berkas gambar tidak dapat dibaca.'));
      };
      img.src = url;
    }).then(function (img) {
      let edge = maxEdge;
      let quality = 0.82;

      function paint(nextEdge, nextQuality) {
        const scale = Math.min(1, nextEdge / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const g = canvas.getContext('2d');
        g.fillStyle = '#ffffff';
        g.fillRect(0, 0, canvas.width, canvas.height);
        g.drawImage(img, 0, 0, canvas.width, canvas.height);
        return new Promise(function (resolve) {
          canvas.toBlob(function (blob) { resolve(blob); }, 'image/jpeg', nextQuality);
        });
      }

      function attempt(step) {
        return paint(edge, quality).then(function (blob) {
          if (blob && blob.size <= MAX_IMAGE_BYTES) return blob;
          if (step >= 5) {
            throw new Error('Gambar masih terlalu besar setelah dikompres. Pilih berkas yang lebih kecil.');
          }
          quality = Math.max(0.4, quality - 0.12);
          edge = Math.round(edge * 0.8);
          return attempt(step + 1);
        });
      }

      return attempt(0);
    });
  }

  function blobToBase64(blob) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function () {
        const raw = String(reader.result || '');
        const cut = raw.indexOf(',');
        resolve(cut >= 0 ? raw.slice(cut + 1) : raw);
      };
      reader.onerror = function () { reject(new Error('Gagal membaca gambar.')); };
      reader.readAsDataURL(blob);
    });
  }

  function buildChecklist(ctx) {
    const map = ov(ctx);
    const aktif = jenjangAktif(map);
    const peserta = tabRows(ctx, 'Peserta').filter(function (r) { return String(r[0] || '').trim(); });
    const juri = readJuri(ctx).filter(function (j) { return j.status === 'Aktif' && j.nama; });
    const aspek = tabRows(ctx, 'Aspek_Penilaian').filter(function (r) { return String(r[0] || r[1] || '').trim(); });
    const rubrik = tabRows(ctx, 'Rubrik_Aba_Aba').filter(function (r) { return String(r[0] || r[1] || '').trim(); });

    let formOk = aktif.length > 0;
    const formNotes = [];
    if (!aktif.length) {
      formOk = false;
      formNotes.push('Jenjang aktif belum dipilih.');
    }
    aktif.forEach(function (j) {
      const aspekJ = aspek.filter(function (r) {
        const jj = String(r[3] || '').trim();
        return !jj || jj === j;
      });
      const rubrikJ = rubrik.filter(function (r) {
        const jj = String(r[3] || '').trim();
        return !jj || jj === j;
      });
      const kodeAspek = new Set(aspekJ.map(function (r) { return String(r[0] || '').trim(); }).filter(Boolean));
      const aspekValid = aspekJ.length > 0 && aspekJ.every(function (r) {
        const bobot = Number(r[2]);
        return Boolean(String(r[0] || '').trim() && String(r[1] || '').trim()) &&
          Number.isFinite(bobot) && bobot >= 0 && bobot <= 100;
      }) && kodeAspek.size === aspekJ.length;
      const rubrikValid = rubrikJ.length > 0 && rubrikJ.every(function (r) {
        const nilaiMaks = Number(r[5]);
        return Boolean(String(r[0] || '').trim() && String(r[1] || '').trim() &&
          kodeAspek.has(String(r[4] || '').trim())) && Number.isFinite(nilaiMaks) && nilaiMaks > 0;
      });
      const sum = aspekJ.reduce(function (acc, r) { return acc + (Number(r[2]) || 0); }, 0);
      const selisih = Math.round((100 - sum) * 100) / 100;
      const ok = aspekValid && rubrikValid && selisih === 0;
      if (!ok) formOk = false;
      formNotes.push(j + ': selisih ' + selisih +
        (aspekValid ? '' : ', aspek/bobot belum valid') +
        (rubrikValid ? '' : ', rubrik belum lengkap atau belum terhubung ke aspek'));
    });

    const identitasOk = Boolean(String(map.Nama_Event || '').trim() && String(map.Penanggungjawab_Event || '').trim() &&
      String(map.Instansi_Penyelenggara_Event || '').trim() && String(map.Tanggal || '').trim());

    return [
      { ok: identitasOk, label: 'Identitas lomba terisi (nama, penanggung jawab, instansi, tanggal)' },
      { ok: Boolean(String(map.Venue || '').trim()), label: 'Venue sudah diisi' },
      { ok: aktif.length > 0, label: 'Minimal satu divisi jenjang aktif' },
      { ok: peserta.length > 0, label: 'Peserta sudah ada (' + peserta.length + ' pasukan)' },
      { ok: juri.length > 0, label: 'Dewan juri aktif sudah ada (' + juri.length + ' orang)' },
      { ok: formOk, label: 'Form nilai valid dan selisih bobot = 0. ' + (formNotes.join(' · ') || 'Belum ada aspek.') }
    ];
  }

  function renderCreateCard(isSuper) {
    if (!isSuper) return '';
    const boxes = JENJANG.map(function (j) {
      const checked = (j === 'SMP/MTs' || j === 'SMA/SMK/MA') ? ' checked' : '';
      return '<label class="ov-check"><input type="checkbox" name="ov-new-jenjang" value="' + esc(j) + '"' + checked + '> ' + esc(j) + '</label>';
    }).join('');
    return '<section class="card">' +
      '<div class="card-title"><h2>Event Baru</h2><span class="badge badge-steel">Super Admin</span></div>' +
      '<p class="hint">Membuat spreadsheet event, folder Drive, dan akun Penyelenggara awal.</p>' +
      '<form id="ov-create-form">' +
        '<div class="form-row cols-2">' +
          '<div class="field"><label for="ov-new-kode">Kode Event</label><input class="input" id="ov-new-kode" maxlength="20" required placeholder="Contoh: LKBB2026"></div>' +
          '<div class="field"><label for="ov-new-nama">Nama Lomba</label><input class="input" id="ov-new-nama" required></div>' +
          '<div class="field"><label for="ov-new-pj">Penanggung Jawab</label><input class="input" id="ov-new-pj" required></div>' +
          '<div class="field"><label for="ov-new-instansi">Instansi</label><input class="input" id="ov-new-instansi" required></div>' +
          '<div class="field"><label for="ov-new-venue">Venue</label><input class="input" id="ov-new-venue"></div>' +
          '<div class="field"><label for="ov-new-tanggal">Tanggal</label><input class="input" id="ov-new-tanggal" type="date" required></div>' +
          '<div class="field"><label for="ov-new-user">Username Penyelenggara</label><input class="input" id="ov-new-user" required value="panitia"></div>' +
          '<div class="field"><label for="ov-new-nama-user">Nama Penyelenggara</label><input class="input" id="ov-new-nama-user" required value="Penyelenggara Utama"></div>' +
          '<div class="field"><label for="ov-new-pin">PIN Penyelenggara</label><input class="input" id="ov-new-pin" type="password" inputmode="numeric" minlength="4" maxlength="6" pattern="[0-9]{4,6}" required></div>' +
        '</div>' +
        '<div class="field"><span class="hint">Divisi jenjang awal</span><div class="ov-checks">' + boxes + '</div></div>' +
        '<div class="card-actions"><button class="btn btn-navy" type="submit">Buat Event</button></div>' +
      '</form></section>';
  }

  function renderJuriRows(list) {
    if (!list.length) {
      return '<p class="hint" id="ov-juri-empty">Belum ada nama dewan juri.</p>';
    }
    return list.map(function (j, idx) {
      const aktif = j.status !== 'Nonaktif';
      return '<div class="ov-juri-row" data-idx="' + idx + '">' +
        '<input class="input ov-juri-nama" value="' + esc(j.nama) + '" placeholder="Nama juri" data-no="' + esc(j.no) + '" data-user="' + esc(j.username) + '">' +
        '<button type="button" class="btn btn-sm ' + (aktif ? 'btn-emerald' : 'btn-outline') + ' ov-juri-status" data-status="' + (aktif ? 'Aktif' : 'Nonaktif') + '">' +
          (aktif ? 'Aktif' : 'Nonaktif') + '</button>' +
        (j.username
          ? '<span class="badge badge-steel">Akun ada</span>'
          : '<button type="button" class="btn btn-sm btn-outline ov-juri-remove">Hapus</button>') +
      '</div>';
    }).join('');
  }

  function render(panel, ctx) {
    const map = ov(ctx);
    const kode = ctx.kodeEvent || '';
    const isSuper = ctx.peran === 'SUPERADMIN';
    const frozen = isFrozen(map);
    const aktif = jenjangAktif(map);
    const status = STATUS_LIST.indexOf(String(map.Status || '')) !== -1 ? String(map.Status) : 'Persiapan';
    const checks = kode ? buildChecklist(ctx) : [];
    const siap = checks.filter(function (c) { return c.ok; }).length;
    const link = kode ? liveScoreHref(kode) : '';
    const logo = String(map.Logo_URL || '').trim();
    const pamflet = String(map.Pamflet_URL || '').trim();

    const jenjangBoxes = JENJANG.map(function (j) {
      const checked = aktif.indexOf(j) !== -1 ? ' checked' : '';
      return '<label class="ov-check"><input type="checkbox" name="ov-jenjang" value="' + esc(j) + '"' + checked + '> ' + esc(j) + '</label>';
    }).join('');

    const steps = STATUS_LIST.map(function (s) {
      return '<button type="button" class="ov-step' + (s === status ? ' active' : '') + '" data-status="' + esc(s) + '">' + esc(s) + '</button>';
    }).join('');

    const checkHtml = checks.map(function (c) {
      return '<li class="check-item ' + (c.ok ? 'ok' : 'miss') + '"><b>' + (c.ok ? 'Siap' : 'Belum') + '</b><span>' + esc(c.label) + '</span></li>';
    }).join('');

    panel.innerHTML = '<div class="stack">' +
      renderCreateCard(isSuper) +
      (kode ? '' : '<section class="card"><p class="hint">Pilih event pada daftar di atas, atau buat event baru bila Anda Super Admin.</p></section>') +
      '<section class="card"' + (kode ? '' : ' hidden') + '>' +
        '<div class="card-title"><h2>Identitas Lomba</h2><span class="badge badge-steel">' + esc(kode || '-') + '</span></div>' +
        '<form id="ov-identity-form">' +
          '<div class="form-row cols-2">' +
            '<div class="field"><label for="ov-nama">Nama Lomba</label><input class="input" id="ov-nama" required value="' + esc(map.Nama_Event || '') + '"></div>' +
            '<div class="field"><label for="ov-pj">Penanggung Jawab</label><input class="input" id="ov-pj" required value="' + esc(map.Penanggungjawab_Event || '') + '"></div>' +
            '<div class="field"><label for="ov-instansi">Instansi Penyelenggara</label><input class="input" id="ov-instansi" required value="' + esc(map.Instansi_Penyelenggara_Event || '') + '"></div>' +
            '<div class="field"><label for="ov-venue">Venue</label><input class="input" id="ov-venue" value="' + esc(map.Venue || '') + '"></div>' +
            '<div class="field"><label for="ov-tanggal">Tanggal</label><input class="input" id="ov-tanggal" type="date" required value="' + esc(map.Tanggal || '') + '"></div>' +
          '</div>' +
          '<div class="field"><span class="hint">Divisi jenjang yang ditampilkan</span><div class="ov-checks">' + jenjangBoxes + '</div></div>' +
          '<div class="card-actions"><button class="btn" type="submit" id="ov-save-identity">Simpan Identitas</button></div>' +
        '</form>' +
      '</section>' +
      '<section class="card"' + (kode ? '' : ' hidden') + '>' +
        '<div class="card-title"><h2>Logo dan Pamflet</h2></div>' +
        '<div class="media-grid">' +
          '<div class="field"><label for="ov-logo-file">Logo Penyelenggara</label>' +
            (logo ? '<img class="media-preview" alt="Pratinjau logo" src="' + esc(logo) + '">' : '<p class="hint">Belum ada logo.</p>') +
            '<input class="input" id="ov-logo-file" type="file" accept="image/jpeg,image/png,image/webp">' +
            '<button type="button" class="btn btn-outline" id="ov-upload-logo">Unggah Logo</button></div>' +
          '<div class="field"><label for="ov-pamflet-file">Pamflet Lomba</label>' +
            (pamflet ? '<img class="media-preview" alt="Pratinjau pamflet" src="' + esc(pamflet) + '">' : '<p class="hint">Belum ada pamflet.</p>') +
            '<input class="input" id="ov-pamflet-file" type="file" accept="image/jpeg,image/png,image/webp">' +
            '<button type="button" class="btn btn-outline" id="ov-upload-pamflet">Unggah Pamflet</button></div>' +
        '</div>' +
        '<p class="hint">Gambar dikompres di peramban lalu dikirim sebagai base64. Batas setelah kompresi 700 KB.</p>' +
      '</section>' +
      '<section class="card"' + (kode ? '' : ' hidden') + '>' +
        '<div class="card-title"><h2>Dewan Juri</h2><button type="button" class="btn btn-sm btn-outline" id="ov-juri-add">Tambah Juri</button></div>' +
        '<p class="hint">Nama dan status aktif dicatat di sini. Username serta PIN diatur pada tab Peserta dan Petugas. Juri yang sudah punya akun tidak dihapus, hanya dapat dinonaktifkan.</p>' +
        '<div id="ov-juri-list">' + renderJuriRows(readJuri(ctx)) + '</div>' +
        '<div class="card-actions"><button type="button" class="btn" id="ov-save-juri">Simpan Dewan Juri</button></div>' +
      '</section>' +
      '<section class="card"' + (kode ? '' : ' hidden') + '>' +
        '<div class="card-title"><h2>Klasemen Publik</h2></div>' +
        '<div class="seg" role="group" aria-label="Mode klasemen publik">' +
          '<button type="button" class="ov-freeze' + (frozen ? '' : ' active') + '" data-freeze="0">Live Rank</button>' +
          '<button type="button" class="ov-freeze' + (frozen ? ' active' : '') + '" data-freeze="1">Bekukan Klasemen</button>' +
        '</div>' +
        '<p class="hint">Saat dibekukan, tabel klasemen di halaman publik disembunyikan.</p>' +
        '<h3 class="ov-sub">Siklus Event</h3>' +
        '<div class="ov-steps">' + steps + '</div>' +
      '</section>' +
      '<section class="card"' + (kode ? '' : ' hidden') + '>' +
        '<div class="card-title"><h2>Checklist Kesiapan</h2><span class="badge ' + (siap === checks.length ? 'badge-emerald' : 'badge-amber') + '">' + siap + '/' + checks.length + '</span></div>' +
        '<ul class="check-list">' + checkHtml + '</ul>' +
        '<div class="field mt-2"><label for="ov-live-link">Tautan Live Score</label>' +
          '<input class="input" id="ov-live-link" readonly value="' + esc(link) + '">' +
        '</div>' +
        '<button type="button" class="btn btn-outline" id="ov-copy-link">Salin Tautan Live Score</button>' +
      '</section>' +
    '</div>';
  }

  function collectJuri(panel) {
    const rows = Array.from(panel.querySelectorAll('.ov-juri-row'));
    const used = rows.map(function (row) {
      return row.querySelector('.ov-juri-nama').getAttribute('data-no') || '';
    }).filter(Boolean);
    return rows.map(function (row) {
      const input = row.querySelector('.ov-juri-nama');
      const statusBtn = row.querySelector('.ov-juri-status');
      let no = input.getAttribute('data-no') || '';
      if (!no) {
        let n = 1;
        while (used.indexOf(String(n)) !== -1) n += 1;
        no = String(n);
        used.push(no);
        input.setAttribute('data-no', no);
      }
      return {
        noJuri: no,
        nama: input.value.trim(),
        status: statusBtn.getAttribute('data-status') === 'Nonaktif' ? 'Nonaktif' : 'Aktif'
      };
    }).filter(function (j) { return j.nama; });
  }

  async function postAction(action, payload) {
    const api = global.RekapApi;
    if (!api) return { ok: false, error: 'Modul API belum siap.' };
    return api.post(action, Object.assign({ transaction_id: txId() }, payload), { timeoutMs: action === 'uploadFile' ? 60000 : 25000 });
  }

  async function afterWrite(ctx, res, okText) {
    if (!res || !res.ok) {
      await alertBox(false, (res && res.error) || 'Gagal menyimpan.');
      return;
    }
    if (res.data && res.data.overview && typeof ctx.applyOverview === 'function') {
      ctx.applyOverview(res.data.overview);
    }
    if (typeof ctx.reloadState === 'function') await ctx.reloadState();
    await alertBox(true, okText);
  }

  function bind(panel, ctx) {
    const createForm = panel.querySelector('#ov-create-form');
    if (createForm) {
      createForm.addEventListener('submit', async function (ev) {
        ev.preventDefault();
        const pin = panel.querySelector('#ov-new-pin').value.trim();
        if (!/^\d{4,6}$/.test(pin)) {
          await alertBox(false, 'PIN Penyelenggara harus terdiri dari 4 sampai 6 digit.');
          return;
        }
        const jenjang = checkedJenjang(panel, 'ov-new-jenjang');
        if (!jenjang.length) {
          await alertBox(false, 'Pilih minimal satu divisi jenjang.');
          return;
        }
        const btn = createForm.querySelector('button[type="submit"]');
        btn.disabled = true;
        const res = await postAction('createEvent', {
          kodeEvent: panel.querySelector('#ov-new-kode').value.trim(),
          namaEvent: panel.querySelector('#ov-new-nama').value.trim(),
          penanggungjawab: panel.querySelector('#ov-new-pj').value.trim(),
          instansi: panel.querySelector('#ov-new-instansi').value.trim(),
          venue: panel.querySelector('#ov-new-venue').value.trim(),
          tanggal: panel.querySelector('#ov-new-tanggal').value,
          status: 'Persiapan',
          jenjangAktif: jenjang,
          penyelenggaraUsername: panel.querySelector('#ov-new-user').value.trim(),
          penyelenggaraNama: panel.querySelector('#ov-new-nama-user').value.trim(),
          penyelenggaraPin: pin
        });
        btn.disabled = false;
        if (!res || !res.ok) {
          await alertBox(false, (res && res.error) || 'Gagal membuat event.');
          return;
        }
        const kode = res.data && res.data.kodeEvent;
        if (ctx.state && Array.isArray(ctx.state.events) && kode) {
          ctx.state.events.push({
            kodeEvent: kode,
            namaEvent: res.data.namaEvent || kode
          });
        }
        await alertBox(true, 'Event berhasil dibuat.');
        if (kode && typeof ctx.selectEvent === 'function') await ctx.selectEvent(kode);
      });
    }

    const identityForm = panel.querySelector('#ov-identity-form');
    if (identityForm) {
      identityForm.addEventListener('submit', async function (ev) {
        ev.preventDefault();
        const jenjang = checkedJenjang(panel, 'ov-jenjang');
        if (!jenjang.length) {
          await alertBox(false, 'Pilih minimal satu divisi jenjang.');
          return;
        }
        const btn = panel.querySelector('#ov-save-identity');
        btn.disabled = true;
        const res = await postAction('updateOverview', {
          kodeEvent: ctx.kodeEvent,
          namaEvent: panel.querySelector('#ov-nama').value.trim(),
          penanggungjawab: panel.querySelector('#ov-pj').value.trim(),
          instansi: panel.querySelector('#ov-instansi').value.trim(),
          venue: panel.querySelector('#ov-venue').value.trim(),
          tanggal: panel.querySelector('#ov-tanggal').value,
          jenjangAktif: jenjang,
          alasan: 'Simpan identitas dan jenjang aktif'
        });
        btn.disabled = false;
        await afterWrite(ctx, res, 'Identitas lomba tersimpan dan akan tampil di halaman publik.');
      });
    }

    async function upload(kind) {
      const input = panel.querySelector(kind === 'logo' ? '#ov-logo-file' : '#ov-pamflet-file');
      const file = input && input.files && input.files[0];
      if (!file) {
        await alertBox(false, 'Pilih berkas gambar terlebih dahulu.');
        return;
      }
      const btn = panel.querySelector(kind === 'logo' ? '#ov-upload-logo' : '#ov-upload-pamflet');
      btn.disabled = true;
      try {
        const blob = await compressImage(file, kind === 'logo' ? 640 : 1280);
        const base64 = await blobToBase64(blob);
        const res = await postAction('uploadFile', {
          kodeEvent: ctx.kodeEvent,
          kind: kind,
          mimeType: 'image/jpeg',
          base64: base64
        });
        await afterWrite(ctx, res, (kind === 'logo' ? 'Logo' : 'Pamflet') + ' berhasil diunggah.');
      } catch (err) {
        await alertBox(false, err && err.message ? err.message : 'Gagal mengunggah berkas.');
      } finally {
        if (btn) btn.disabled = false;
      }
    }

    const logoBtn = panel.querySelector('#ov-upload-logo');
    const pamfletBtn = panel.querySelector('#ov-upload-pamflet');
    if (logoBtn) logoBtn.addEventListener('click', function () { upload('logo'); });
    if (pamfletBtn) pamfletBtn.addEventListener('click', function () { upload('pamflet'); });

    const juriList = panel.querySelector('#ov-juri-list');
    const addBtn = panel.querySelector('#ov-juri-add');
    if (addBtn && juriList) {
      addBtn.addEventListener('click', function () {
        const empty = juriList.querySelector('#ov-juri-empty');
        if (empty) empty.remove();
        const wrap = document.createElement('div');
        wrap.className = 'ov-juri-row';
        wrap.innerHTML = '<input class="input ov-juri-nama" placeholder="Nama juri" data-no="" data-user="">' +
          '<button type="button" class="btn btn-sm btn-emerald ov-juri-status" data-status="Aktif">Aktif</button>' +
          '<button type="button" class="btn btn-sm btn-outline ov-juri-remove">Hapus</button>';
        juriList.appendChild(wrap);
      });
      juriList.addEventListener('click', function (ev) {
        const statusBtn = ev.target.closest ? ev.target.closest('.ov-juri-status') : null;
        if (statusBtn) {
          const next = statusBtn.getAttribute('data-status') === 'Aktif' ? 'Nonaktif' : 'Aktif';
          statusBtn.setAttribute('data-status', next);
          statusBtn.textContent = next;
          statusBtn.classList.toggle('btn-emerald', next === 'Aktif');
          statusBtn.classList.toggle('btn-outline', next !== 'Aktif');
          return;
        }
        const removeBtn = ev.target.closest ? ev.target.closest('.ov-juri-remove') : null;
        if (removeBtn) removeBtn.closest('.ov-juri-row').remove();
      });
    }

    const saveJuri = panel.querySelector('#ov-save-juri');
    if (saveJuri) {
      saveJuri.addEventListener('click', async function () {
        saveJuri.disabled = true;
        const res = await postAction('updateOverview', {
          kodeEvent: ctx.kodeEvent,
          juri: collectJuri(panel),
          alasan: 'Simpan nama dan status dewan juri'
        });
        saveJuri.disabled = false;
        await afterWrite(ctx, res, 'Daftar dewan juri tersimpan.');
      });
    }

    panel.querySelectorAll('.ov-freeze').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        const freeze = btn.getAttribute('data-freeze') === '1';
        btn.disabled = true;
        const res = await postAction('updateOverview', {
          kodeEvent: ctx.kodeEvent,
          freezeKlasemen: freeze,
          alasan: freeze ? 'Bekukan klasemen publik' : 'Tampilkan live rank'
        });
        btn.disabled = false;
        await afterWrite(ctx, res, freeze ? 'Klasemen publik dibekukan.' : 'Klasemen publik ditampilkan kembali.');
      });
    });

    panel.querySelectorAll('.ov-step').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        const status = btn.getAttribute('data-status');
        btn.disabled = true;
        const res = await postAction('updateOverview', {
          kodeEvent: ctx.kodeEvent,
          status: status,
          alasan: 'Ubah siklus event menjadi ' + status
        });
        btn.disabled = false;
        await afterWrite(ctx, res, 'Status event diperbarui menjadi ' + status + '.');
      });
    });

    const copyBtn = panel.querySelector('#ov-copy-link');
    if (copyBtn) {
      copyBtn.addEventListener('click', async function () {
        const url = (panel.querySelector('#ov-live-link') || {}).value || '';
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(url);
          else throw new Error('clipboard');
          await alertBox(true, 'Tautan Live Score tersalin.');
        } catch (e) {
          await alertBox(false, 'Salin manual dari kotak tautan.');
        }
      });
    }
  }

  global.RekapTabOverview = {
    init: function (panel, ctx) {
      if (!panel) return;
      render(panel, ctx || {});
      bind(panel, ctx || {});
    }
  };
})(window);

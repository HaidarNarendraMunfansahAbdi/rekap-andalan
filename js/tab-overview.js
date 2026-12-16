// Tab 1 Overview Lomba: identitas, berkas Drive, jenjang, dewan juri, siklus event, dan checklist kesiapan.
(function (global) {
  'use strict';

  const JENJANG = ['SD/MI', 'SMP/MTs', 'SMA/SMK/MA', 'Purna/Umum'];
  const STATUS_LIST = ['Persiapan', 'Aktif', 'Penilaian Selesai', 'Hasil Disahkan', 'Diarsipkan'];
  const TINGKATAN_EVENT = ['Nasional', 'Provinsi', 'Kabupaten'];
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

  function regionData() {
    return global.RekapWilayah || [];
  }

  function renderTierRadios(prefix, level) {
    return '<div class="field ov-tier-field"><span class="hint">TINGKATAN EVENT <b>(wajib)</b></span>' +
      '<div class="seg ov-tier-options" role="radiogroup" aria-label="Tingkatan event">' +
      TINGKATAN_EVENT.map(function (item) {
        const selected = item === level;
        return '<label class="ov-tier-option"><input type="radio" name="' + prefix + '-level" value="' + item + '"' +
          (selected ? ' checked' : '') + '><span>' + item + '</span></label>';
      }).join('') + '</div>' +
      '<p class="hint ov-tier-hint" id="' + prefix + '-tier-hint"' + (level ? ' hidden' : '') + '>Pilih tingkatan event terlebih dahulu.</p>' +
      '</div>';
  }

  function renderRegionFields(prefix, province, city) {
    const regions = regionData();
    const selectedProvince = String(province || '');
    const provinceOptions = regions.map(function (item) {
      return '<option value="' + esc(item.nama) + '"' +
        (item.nama === selectedProvince ? ' selected' : '') + '>' + esc(item.nama) + '</option>';
    }).join('');
    const match = regions.filter(function (item) { return item.nama === selectedProvince; })[0];
    const cityOptions = match && Array.isArray(match.kabupatenKota) ? match.kabupatenKota : [];
    return '<div class="form-row cols-2 ov-region-fields">' +
      '<div class="field"><label for="' + prefix + '-provinsi">Provinsi</label>' +
        '<select class="input" id="' + prefix + '-provinsi" data-region-province><option value="">Pilih provinsi</option>' +
        provinceOptions + '</select><small class="ov-field-error" data-error-for="' + prefix + '-provinsi" aria-live="polite"></small></div>' +
      '<div class="field"><label for="' + prefix + '-kabupaten">Kabupaten/Kota</label>' +
        '<select class="input" id="' + prefix + '-kabupaten" data-region-city><option value="">Pilih kabupaten/kota</option>' +
        cityOptions.map(function (name) {
          return '<option value="' + esc(name) + '"' + (name === city ? ' selected' : '') + '>' + esc(name) + '</option>';
        }).join('') + '</select><small class="ov-field-error" data-error-for="' + prefix + '-kabupaten" aria-live="polite"></small></div>' +
      '</div>';
  }

  function renderPamfletField(prefix, imageUrl, create) {
    const preview = imageUrl
      ? '<img class="media-preview ov-pamflet-preview" data-pamflet-preview alt="Pratinjau pamflet" src="' + esc(imageUrl) + '">'
      : '<img class="media-preview ov-pamflet-preview" data-pamflet-preview alt="Pratinjau pamflet" hidden>';
    return '<div class="field ov-pamflet-field"><label for="' + prefix + '-pamflet-file">Pamflet (unggah, format potret)</label>' +
      preview + '<input class="input" id="' + prefix + '-pamflet-file" type="file" accept="image/jpeg,image/png,image/webp">' +
      '<small class="ov-field-error" data-error-for="' + prefix + '-pamflet-file" aria-live="polite"></small>' +
      (create ? '<p class="hint">Pamflet dikirim ke Drive setelah event berhasil dibuat.</p>' :
        '<button type="button" class="btn btn-outline" id="ov-upload-pamflet">Unggah Pamflet</button>') +
      '</div>';
  }

  function renderOverviewFields(prefix, map, create, activeGrades, isSuperAdmin) {
    const level = String(map.Tingkatan_Event || '');
    const dateStart = String(map.Tanggal_Mulai || map.Tanggal || '');
    const grades = activeGrades || [];
    const gradeBoxes = JENJANG.map(function (j) {
      return '<label class="ov-check"><input type="checkbox" name="' + prefix + '-jenjang" value="' + esc(j) + '"' +
        (grades.indexOf(j) !== -1 ? ' checked' : '') + '> ' + esc(j) + '</label>';
    }).join('');
    const fields = '<fieldset class="ov-event-fieldset" data-event-fields' + (level ? '' : ' disabled') + '>' +
      renderPamfletField(prefix, map.Pamflet_URL, create) +
      '<div class="form-row cols-2">' +
        '<div class="field"><label for="' + prefix + '-nama">Nama Event</label><input class="input" id="' + prefix + '-nama" value="' +
          esc(map.Nama_Event || '') + '"><small class="ov-field-error" data-error-for="' + prefix + '-nama" aria-live="polite"></small></div>' +
        '<div class="field"><label for="' + prefix + '-pj">Penyelenggara</label><input class="input" id="' + prefix + '-pj" value="' +
          esc(map.Penanggungjawab_Event || '') + '"><small class="ov-field-error" data-error-for="' + prefix + '-pj" aria-live="polite"></small></div>' +
        '<div class="field"><label for="' + prefix + '-instansi">Instansi</label><input class="input" id="' + prefix + '-instansi" value="' +
          esc(map.Instansi_Penyelenggara_Event || '') + '"><small class="ov-field-error" data-error-for="' + prefix + '-instansi" aria-live="polite"></small></div>' +
        '<div class="field"><label for="' + prefix + '-tanggal">Tanggal Pelaksanaan</label><input class="input" id="' + prefix + '-tanggal" type="date" value="' +
          esc(dateStart) + '"><small class="ov-field-error" data-error-for="' + prefix + '-tanggal" aria-live="polite"></small></div>' +
      '</div>' +
      '<div class="field"><span class="hint">Tingkatan Peserta</span><div class="ov-checks">' + gradeBoxes + '</div>' +
        '<small class="ov-field-error" data-error-for="' + prefix + '-jenjang" aria-live="polite"></small></div>' +
      '<section class="ov-location-section"><h3 class="ov-sub">LOKASI</h3>' +
        '<p class="hint">Pilih wilayah sesuai tingkatan event yang telah ditentukan.</p>' +
        '<div class="form-row cols-2">' +
          '<div class="field"><label for="' + prefix + '-venue">Venue</label><input class="input" id="' + prefix + '-venue" value="' + esc(map.Venue || '') + '">' +
            '<small class="ov-field-error" data-error-for="' + prefix + '-venue" aria-live="polite"></small></div>' +
          renderRegionFields(prefix, map.Provinsi, map.Kabupaten_Kota) +
          '<div class="field"><label for="' + prefix + '-lokasi">Lokasi (alamat atau tautan peta)</label><input class="input" id="' + prefix + '-lokasi" value="' + esc(map.Lokasi || '') + '"></div>' +
          '<div class="field"><label for="' + prefix + '-tanggal-mulai">Tanggal Mulai</label><input class="input" id="' + prefix + '-tanggal-mulai" type="date" value="' + esc(dateStart) + '">' +
            '<small class="ov-field-error" data-error-for="' + prefix + '-tanggal-mulai" aria-live="polite"></small></div>' +
          '<div class="field"><label for="' + prefix + '-tanggal-selesai">Tanggal Selesai</label><input class="input" id="' + prefix + '-tanggal-selesai" type="date" value="' +
            esc(map.Tanggal_Selesai || '') + '"><small class="ov-field-error" data-error-for="' + prefix + '-tanggal-selesai" aria-live="polite"></small></div>' +
        '</div></section>' +
      (create ? '<div class="form-row cols-2">' +
        '<div class="field"><label for="ov-new-kode">Kode Event</label><input class="input" id="ov-new-kode" maxlength="20" placeholder="Contoh: LKBB2026">' +
          '<small class="ov-field-error" data-error-for="ov-new-kode" aria-live="polite"></small></div>' +
        (isSuperAdmin
          ? '<div class="field"><label for="ov-new-owner">Pemilik Event</label><select class="input" id="ov-new-owner" required><option value="">Memuat akun Penyelenggara…</option></select>' +
            '<small class="ov-field-error" data-error-for="ov-new-owner" aria-live="polite"></small></div>'
          : '<p class="hint">Event baru akan dimiliki oleh akun Penyelenggara Anda.</p>') +
      '</div>' : '') +
      '<div class="card-actions"><button class="btn btn-navy" type="submit" id="' + prefix + '-save-event">' +
        (create ? 'Buat Event' : 'Simpan Overview') + '</button></div>' +
      '</fieldset>';
    return renderTierRadios(prefix, level) + fields;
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

  function renderCreateCard(isSuper, isOrganizer) {
    if (!isSuper && !isOrganizer) return '';
    return '<section class="card">' +
      '<div class="section-head"><div class="section-head-copy"><span class="eyebrow">' +
        (isSuper ? 'SUPER ADMIN' : 'PENYELENGGARA') + '</span><h2 class="display">Event Baru</h2></div></div>' +
      '<p class="hint">Membuat spreadsheet dan folder Drive untuk event. Akun Penyelenggara tetap dikelola secara global.</p>' +
      '<form id="ov-create-form">' +
        renderOverviewFields('ov-new', {}, true, ['SMP/MTs', 'SMA/SMK/MA'], isSuper) +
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
    const isOrganizer = ctx.peran === 'PENYELENGGARA';
    const frozen = isFrozen(map);
    const aktif = jenjangAktif(map);
    const status = STATUS_LIST.indexOf(String(map.Status || '')) !== -1 ? String(map.Status) : 'Persiapan';
    const checks = kode ? buildChecklist(ctx) : [];
    const siap = checks.filter(function (c) { return c.ok; }).length;
    const link = kode ? liveScoreHref(kode) : '';
    const logo = String(map.Logo_URL || '').trim();

    const steps = STATUS_LIST.map(function (s) {
      return '<button type="button" class="ov-step' + (s === status ? ' active' : '') + '" data-status="' + esc(s) + '">' + esc(s) + '</button>';
    }).join('');

    const checkHtml = checks.map(function (c) {
      return '<li class="check-item ' + (c.ok ? 'ok' : 'miss') + '"><b>' + (c.ok ? 'Siap' : 'Belum') + '</b><span>' + esc(c.label) + '</span></li>';
    }).join('');

    panel.innerHTML = '<div class="section-head dashboard-section-head"><div class="section-head-copy">' +
      '<span class="eyebrow">OVERVIEW LOMBA</span><h2 class="display">OVERVIEW LOMBA</h2></div></div>' +
      '<div class="stack">' +
      renderCreateCard(isSuper, isOrganizer) +
      (kode ? '' : '<section class="card"><p class="hint">Pilih event pada daftar di atas, atau buat event baru.</p></section>') +
      '<section class="card"' + (kode ? '' : ' hidden') + '>' +
        '<div class="card-title"><h2>Identitas Event</h2><span class="badge badge-steel">' + esc(kode || '-') + '</span></div>' +
        '<form id="ov-identity-form">' +
          renderOverviewFields('ov', map, false, aktif) +
        '</form>' +
      '</section>' +
      '<section class="card" data-event-tier-dependent' + (kode ? '' : ' hidden') + '>' +
        '<div class="card-title"><h2>Logo Penyelenggara</h2></div>' +
        '<div class="media-grid">' +
          '<div class="field"><label for="ov-logo-file">Logo Penyelenggara</label>' +
            (logo ? '<img class="media-preview" alt="Pratinjau logo" src="' + esc(logo) + '">' : '<p class="hint">Belum ada logo.</p>') +
            '<input class="input" id="ov-logo-file" type="file" accept="image/jpeg,image/png,image/webp">' +
            '<button type="button" class="btn btn-outline" id="ov-upload-logo">Unggah Logo</button></div>' +
        '</div>' +
        '<p class="hint">Gambar dikompres di peramban lalu dikirim sebagai base64. Batas setelah kompresi 700 KB.</p>' +
      '</section>' +
      '<section class="card" data-event-tier-dependent' + (kode ? '' : ' hidden') + '>' +
        '<div class="card-title"><h2>Dewan Juri</h2><button type="button" class="btn btn-sm btn-outline" id="ov-juri-add">Tambah Juri</button></div>' +
        '<p class="hint">Nama dan status aktif dicatat di sini. Username serta PIN diatur pada tab Peserta dan Petugas. Juri yang sudah punya akun tidak dihapus, hanya dapat dinonaktifkan.</p>' +
        '<div id="ov-juri-list">' + renderJuriRows(readJuri(ctx)) + '</div>' +
        '<div class="card-actions"><button type="button" class="btn" id="ov-save-juri">Simpan Dewan Juri</button></div>' +
      '</section>' +
      '<section class="card" data-event-tier-dependent' + (kode ? '' : ' hidden') + '>' +
        '<div class="card-title"><h2>Klasemen Publik</h2></div>' +
        '<div class="seg" role="group" aria-label="Mode klasemen publik">' +
          '<button type="button" class="ov-freeze' + (frozen ? '' : ' active') + '" data-freeze="0">Live Rank</button>' +
          '<button type="button" class="ov-freeze' + (frozen ? ' active' : '') + '" data-freeze="1">Bekukan Klasemen</button>' +
        '</div>' +
        '<p class="hint">Saat dibekukan, tabel klasemen di halaman publik disembunyikan.</p>' +
        '<h3 class="ov-sub">Siklus Event</h3>' +
        '<div class="ov-steps">' + steps + '</div>' +
      '</section>' +
      '<section class="card" data-event-tier-dependent' + (kode ? '' : ' hidden') + '>' +
        '<div class="card-title"><h2>Checklist Kesiapan</h2><span class="badge ' + (siap === checks.length ? 'badge-emerald' : 'badge-amber') + '">' + siap + '/' + checks.length + '</span></div>' +
        '<ul class="check-list">' + checkHtml + '</ul>' +
        '<div class="field mt-2"><label for="ov-live-link">Tautan Live Score</label>' +
          '<input class="input" id="ov-live-link" readonly value="' + esc(link) + '">' +
        '</div>' +
        '<button type="button" class="btn btn-outline" id="ov-copy-link">Salin Tautan Live Score</button>' +
      '</section>' +
    '</div>';
  }

  function showFieldError(panel, id, message) {
    const error = panel.querySelector('[data-error-for="' + id + '"]');
    if (error) error.textContent = message || '';
    const input = panel.querySelector('#' + id);
    if (input) {
      if (message) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
    }
  }

  function selectedTier(panel, prefix) {
    const selected = panel.querySelector('input[name="' + prefix + '-level"]:checked');
    return selected ? selected.value : '';
  }

  function selectedRegion(panel, prefix) {
    return {
      province: (panel.querySelector('#' + prefix + '-provinsi') || {}).value || '',
      city: (panel.querySelector('#' + prefix + '-kabupaten') || {}).value || ''
    };
  }

  function validateOverviewForm(panel, prefix, create) {
    let valid = true;
    const tier = selectedTier(panel, prefix);
    const region = selectedRegion(panel, prefix);
    const check = function (id, message) {
      showFieldError(panel, id, message);
      if (message) valid = false;
    };
    if (TINGKATAN_EVENT.indexOf(tier) === -1) {
      const hint = panel.querySelector('#' + (create ? 'ov-new' : 'ov') + '-tier-hint');
      if (hint) hint.hidden = false;
      const firstTier = panel.querySelector('input[name="' + prefix + '-level"]');
      if (firstTier) firstTier.focus();
      return false;
    }
    check(prefix + '-provinsi', tier !== 'Nasional' && !region.province ? 'Pilih provinsi.' : '');
    check(prefix + '-kabupaten', tier === 'Kabupaten' && !region.city ? 'Pilih kabupaten/kota.' : '');
    check(prefix + '-nama', panel.querySelector('#' + prefix + '-nama').value.trim() ? '' : 'Nama event wajib diisi.');
    check(prefix + '-pj', panel.querySelector('#' + prefix + '-pj').value.trim() ? '' : 'Penyelenggara wajib diisi.');
    check(prefix + '-instansi', panel.querySelector('#' + prefix + '-instansi').value.trim() ? '' : 'Instansi wajib diisi.');
    check(prefix + '-tanggal', panel.querySelector('#' + prefix + '-tanggal').value ? '' : 'Tanggal pelaksanaan wajib diisi.');
    const grades = checkedJenjang(panel, prefix + '-jenjang');
    check(prefix + '-jenjang', grades.length ? '' : 'Pilih minimal satu tingkatan peserta.');
    const start = panel.querySelector('#' + prefix + '-tanggal-mulai').value;
    const end = panel.querySelector('#' + prefix + '-tanggal-selesai').value;
    check(prefix + '-tanggal-mulai', start ? '' : 'Tanggal mulai wajib diisi.');
    check(prefix + '-tanggal-selesai', start && end && end < start ? 'Tanggal selesai tidak boleh sebelum tanggal mulai.' : '');
    if (create) {
      const code = panel.querySelector('#ov-new-kode').value.trim();
      check('ov-new-kode', code ? '' : 'Kode event wajib diisi.');
      const owner = panel.querySelector('#ov-new-owner');
      if (owner) check('ov-new-owner', owner.value ? '' : 'Pilih akun Penyelenggara aktif sebagai pemilik event.');
    }
    if (valid) {
      const tierHint = panel.querySelector('#' + prefix + '-tier-hint');
      if (tierHint) tierHint.hidden = true;
    }
    return valid;
  }

  function loadImageFile(file) {
    return new Promise(function (resolve, reject) {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('Berkas gambar tidak dapat dibaca.'));
      };
      img.src = url;
    });
  }

  function bindOverviewForm(panel, prefix) {
    const form = panel.querySelector(prefix === 'ov-new' ? '#ov-create-form' : '#ov-identity-form');
    if (!form) return;
    const fields = form.querySelector('[data-event-fields]');
    const tierRadios = Array.from(form.querySelectorAll('input[name="' + prefix + '-level"]'));
    tierRadios.forEach(function (radio) {
      radio.addEventListener('change', function () {
        const hint = form.querySelector('.ov-tier-hint');
        if (hint) hint.hidden = true;
        if (fields) fields.disabled = false;
        if (prefix === 'ov') syncTierDependentControls(panel);
        const city = form.querySelector('[data-region-city]');
        if (city && !radio.checked) city.value = '';
      });
    });
    const province = form.querySelector('[data-region-province]');
    const city = form.querySelector('[data-region-city]');
    if (province && city) {
      province.addEventListener('change', function () {
        const current = city.value;
        const region = regionData().filter(function (item) { return item.nama === province.value; })[0];
        city.innerHTML = '<option value="">Pilih kabupaten/kota</option>' +
          ((region && region.kabupatenKota) || []).map(function (name) {
            return '<option value="' + esc(name) + '"' + (name === current ? ' selected' : '') + '>' + esc(name) + '</option>';
          }).join('');
        if (city.value !== current) city.value = '';
      });
    }
    const date = form.querySelector('#' + prefix + '-tanggal');
    const start = form.querySelector('#' + prefix + '-tanggal-mulai');
    if (date && start) {
      date.addEventListener('change', function () { start.value = date.value; });
      start.addEventListener('change', function () { date.value = start.value; });
    }
    const pamphlet = form.querySelector('#' + prefix + '-pamflet-file');
    if (pamphlet) {
      pamphlet.addEventListener('change', async function () {
        const file = pamphlet.files && pamphlet.files[0];
        const errorId = prefix + '-pamflet-file';
        showFieldError(panel, errorId, '');
        if (!file) return;
        try {
          const img = await loadImageFile(file);
          if (img.width >= img.height) {
            showFieldError(panel, errorId, 'Pamflet harus berformat potret (tinggi harus lebih besar daripada lebar).');
            pamphlet.value = '';
            return;
          }
          const preview = form.querySelector('[data-pamflet-preview]');
          if (preview) {
            if (preview.dataset.objectUrl) URL.revokeObjectURL(preview.dataset.objectUrl);
            const url = URL.createObjectURL(file);
            preview.dataset.objectUrl = url;
            preview.src = url;
            preview.hidden = false;
          }
        } catch (error) {
          showFieldError(panel, errorId, error.message || 'Berkas gambar tidak dapat dibaca.');
          pamphlet.value = '';
        }
      });
    }
  }

  function syncTierDependentControls(panel) {
    const enabled = Boolean(selectedTier(panel, 'ov'));
    panel.querySelectorAll('[data-event-tier-dependent]').forEach(function (section) {
      section.querySelectorAll('button, input, select, textarea').forEach(function (control) {
        control.disabled = !enabled;
      });
    });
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

  function collectOverviewPayload(panel, prefix) {
    const region = selectedRegion(panel, prefix);
    const jenjang = checkedJenjang(panel, prefix + '-jenjang');
    const tanggalMulai = panel.querySelector('#' + prefix + '-tanggal-mulai').value;
    return {
      tingkatanEvent: selectedTier(panel, prefix),
      provinsi: region.province,
      kabupatenKota: region.city,
      namaEvent: panel.querySelector('#' + prefix + '-nama').value.trim(),
      penanggungjawab: panel.querySelector('#' + prefix + '-pj').value.trim(),
      instansi: panel.querySelector('#' + prefix + '-instansi').value.trim(),
      tanggal: tanggalMulai,
      tanggalMulai: tanggalMulai,
      tanggalSelesai: panel.querySelector('#' + prefix + '-tanggal-selesai').value,
      lokasi: panel.querySelector('#' + prefix + '-lokasi').value.trim(),
      venue: panel.querySelector('#' + prefix + '-venue').value.trim(),
      jenjangAktif: jenjang
    };
  }

  function bind(panel, ctx) {
    bindOverviewForm(panel, 'ov');
    bindOverviewForm(panel, 'ov-new');
    syncTierDependentControls(panel);
    const createForm = panel.querySelector('#ov-create-form');
    if (createForm) {
      const ownerSelect = createForm.querySelector('#ov-new-owner');
      if (ownerSelect) {
        global.RekapApi.post('listOrganizerAccounts', {}).then(function (res) {
          if (!res || !res.ok || !res.data || !Array.isArray(res.data.accounts)) {
            ownerSelect.innerHTML = '<option value="">Akun Penyelenggara gagal dimuat</option>';
            return;
          }
          const accounts = res.data.accounts.filter(function (account) {
            return String(account.status || '').toUpperCase() !== 'NONAKTIF';
          });
          ownerSelect.innerHTML = '<option value="">Pilih pemilik event</option>' +
            accounts.map(function (account) {
              return '<option value="' + esc(account.username) + '">' +
                esc(account.nama + ' (' + account.username + ')') + '</option>';
            }).join('');
        }).catch(function () {
          ownerSelect.innerHTML = '<option value="">Akun Penyelenggara gagal dimuat</option>';
        });
      }
      createForm.addEventListener('submit', async function (ev) {
        ev.preventDefault();
        if (!validateOverviewForm(panel, 'ov-new', true)) return;
        const eventData = collectOverviewPayload(panel, 'ov-new');
        const pamphletFile = panel.querySelector('#ov-new-pamflet-file').files[0] || null;
        if (pamphletFile) {
          if (!/^image\/(jpeg|png|webp)$/i.test(pamphletFile.type) || pamphletFile.size > 8 * 1024 * 1024) {
            showFieldError(panel, 'ov-new-pamflet-file', 'Pilih gambar JPG, PNG, atau WEBP dengan ukuran maksimal 8 MB.');
            return;
          }
          try {
            const image = await loadImageFile(pamphletFile);
            if (image.width >= image.height) {
              showFieldError(panel, 'ov-new-pamflet-file', 'Pamflet harus berformat potret (tinggi harus lebih besar daripada lebar).');
              return;
            }
          } catch (error) {
            showFieldError(panel, 'ov-new-pamflet-file', error.message || 'Berkas gambar tidak dapat dibaca.');
            return;
          }
        }
        const btn = createForm.querySelector('button[type="submit"]');
        btn.disabled = true;
        const res = await postAction('createEvent', {
          kodeEvent: panel.querySelector('#ov-new-kode').value.trim(),
          namaEvent: eventData.namaEvent,
          penanggungjawab: eventData.penanggungjawab,
          instansi: eventData.instansi,
          venue: eventData.venue,
          lokasi: eventData.lokasi,
          tanggal: eventData.tanggal,
          tanggalMulai: eventData.tanggalMulai,
          tanggalSelesai: eventData.tanggalSelesai,
          tingkatanEvent: eventData.tingkatanEvent,
          provinsi: eventData.provinsi,
          kabupatenKota: eventData.kabupatenKota,
          status: 'Persiapan',
          jenjangAktif: eventData.jenjangAktif,
          pemilikUsername: (panel.querySelector('#ov-new-owner') || {}).value || ''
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
        if (pamphletFile && kode) {
          try {
            await upload('pamflet', 'ov-new', kode, false);
            await alertBox(true, 'Event dan pamflet berhasil disimpan.');
          } catch (error) {
            await alertBox(false, 'Event berhasil dibuat, tetapi pamflet gagal diunggah: ' +
              (error.message || 'unggahan gagal.'));
          }
        }
        if (!pamphletFile) await alertBox(true, 'Event berhasil dibuat.');
        if (kode && typeof ctx.selectEvent === 'function') await ctx.selectEvent(kode);
      });
    }

    const identityForm = panel.querySelector('#ov-identity-form');
    if (identityForm) {
      identityForm.addEventListener('submit', async function (ev) {
        ev.preventDefault();
        if (!validateOverviewForm(panel, 'ov', false)) return;
        const eventData = collectOverviewPayload(panel, 'ov');
        const btn = panel.querySelector('#ov-save-event');
        btn.disabled = true;
        const res = await postAction('updateOverview', {
          kodeEvent: ctx.kodeEvent,
          namaEvent: eventData.namaEvent,
          penanggungjawab: eventData.penanggungjawab,
          instansi: eventData.instansi,
          venue: eventData.venue,
          lokasi: eventData.lokasi,
          tanggal: eventData.tanggal,
          tanggalMulai: eventData.tanggalMulai,
          tanggalSelesai: eventData.tanggalSelesai,
          tingkatanEvent: eventData.tingkatanEvent,
          provinsi: eventData.provinsi,
          kabupatenKota: eventData.kabupatenKota,
          jenjangAktif: eventData.jenjangAktif,
          alasan: 'Simpan identitas dan jenjang aktif'
        });
        btn.disabled = false;
        await afterWrite(ctx, res, 'Overview event tersimpan dan akan tampil di halaman publik.');
      });
    }

    async function upload(kind, prefix, kodeEvent, showSuccess) {
      const filePrefix = prefix || 'ov';
      const input = panel.querySelector(kind === 'logo' ? '#ov-logo-file' : '#' + filePrefix + '-pamflet-file');
      const file = input && input.files && input.files[0];
      if (!file) {
        throw new Error('Pilih berkas gambar terlebih dahulu.');
      }
      const btn = panel.querySelector(kind === 'logo' ? '#ov-upload-logo' : '#ov-upload-pamflet');
      if (btn) btn.disabled = true;
      try {
        if (kind === 'pamflet') {
          const image = await loadImageFile(file);
          if (image.width >= image.height) {
            showFieldError(panel, filePrefix + '-pamflet-file', 'Pamflet harus berformat potret (tinggi harus lebih besar daripada lebar).');
            throw new Error('Pamflet landscape ditolak. Pilih gambar potret.');
          }
        }
        const blob = await compressImage(file, kind === 'logo' ? 640 : 1400);
        const base64 = await blobToBase64(blob);
        const res = await postAction('uploadFile', {
          kodeEvent: kodeEvent || ctx.kodeEvent,
          kind: kind,
          mimeType: 'image/jpeg',
          base64: base64
        });
        if (!res || !res.ok) throw new Error((res && res.error) || 'Gagal mengunggah berkas.');
        if (showSuccess !== false) await afterWrite(ctx, res, (kind === 'logo' ? 'Logo' : 'Pamflet') + ' berhasil diunggah.');
        return res;
      } catch (err) {
        if (showSuccess !== false) await alertBox(false, err && err.message ? err.message : 'Gagal mengunggah berkas.');
        throw err;
      } finally {
        if (btn) btn.disabled = false;
      }
    }

    const logoBtn = panel.querySelector('#ov-upload-logo');
    const pamfletBtn = panel.querySelector('#ov-upload-pamflet');
    if (logoBtn) logoBtn.addEventListener('click', function () {
      upload('logo', 'ov', ctx.kodeEvent, true).catch(function () {});
    });
    if (pamfletBtn) pamfletBtn.addEventListener('click', function () {
      upload('pamflet', 'ov', ctx.kodeEvent, true).catch(function () {});
    });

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

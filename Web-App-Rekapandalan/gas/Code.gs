/**
 * ============================================================================
 * REKAP ANDALAN — BACKEND GOOGLE APPS SCRIPT (gas/Code.gs)
 * ============================================================================
 *
 * PANDUAN DEPLOY & KONFIGURASI AWAL:
 * 1. Buat proyek Google Apps Script baru (https://script.google.com) lalu
 *    salin seluruh isi file ini ke Code.gs.
 * 2. Buat folder induk di Google Drive untuk menampung seluruh event, salin ID
 *    foldernya.
 * 3. Buka Project Settings (Setelan Proyek) -> Script Properties, isi:
 *    - ROOT_FOLDER_ID : ID folder induk Google Drive
 *    (MASTER_INDEX_ID dan TEMPLATE_DB_ID dapat diisi otomatis oleh langkah 4)
 * 4. Di editor Apps Script, jalankan fungsi:
 *    - setupTemplateDatabase() -> membuat TEMPLATE_DATABASE_EVENT (9 tab SPEC)
 *      serta MASTER_INDEX_EVENT bila belum ada, lalu menyimpannya ke Script
 *      Properties (TEMPLATE_DB_ID & MASTER_INDEX_ID).
 *    - setupSuperAdmin('superadmin', '123456') -> menyimpan username & hash PIN
 *      Super Admin ke Script Properties (SUPERADMIN_USER & SUPERADMIN_PIN_HASH).
 *      (Ganti PIN default dengan PIN rahasia Anda sebelum dipakai produksi.)
 * 5. Deploy Web App:
 *    - Klik Deploy -> New deployment -> Type: Web app
 *    - Execute as: Me (Saya)
 *    - Who has access: Anyone (Siapa saja)
 * 6. Salin Web app URL (/exec) ke WEB_APP_URL di file js/config.js, serta
 *    isi ROOT_FOLDER_ID, MASTER_INDEX_ID, dan TEMPLATE_DB_ID bila diperlukan.
 * ============================================================================
 */

/* ==================== KONSTANTA & PROPERTI SCRIPT ==================== */

var LOCK_TIMEOUT_MS = 25000;
var SESSION_TTL_SEC = 21600; // 6 jam (batas maksimum CacheService GAS)
var TX_TTL_SEC = 21600;      // 6 jam cache idempotensi transaction_id

var GET_WHITELIST = ['ping', 'listEvents', 'getDataState'];
var POST_WHITELIST = [
  'login',
  'logout',
  'listEvents',
  'getDataState',
  'createEvent',
  'updateOverview',
  'uploadFile',
  'setBlock',
  'clearTab',
  'ensureTeamSheet',
  'writeAudit'
];

var MASTER_HEADERS = [
  'Kode_Event',
  'Nama_Event',
  'Penanggungjawab_Event',
  'Instansi_Penyelenggara_Event',
  'Tanggal',
  'Status',
  'Spreadsheet_ID_Event',
  'Folder_ID_Event'
];

var TEMPLATE_TABS = [
  {
    name: 'Overview',
    headers: ['Kunci', 'Nilai'],
    rows: [
      ['Kode_Event', ''],
      ['Nama_Event', ''],
      ['Penanggungjawab_Event', ''],
      ['Instansi_Penyelenggara_Event', ''],
      ['Venue', ''],
      ['Tanggal', ''],
      ['Status', 'Persiapan'],
      ['Jenjang_Aktif', 'SMP/MTs,SMA/SMK/MA'],
      ['Jumlah_Juri', 3],
      ['Mode_Penilaian', 'TOMBOL'],
      ['Durasi_Target_Detik', 480],
      ['Status_Validasi_Nilai', 'BELUM'],
      ['Freeze_Klasemen', 'FALSE'],
      ['Logo_URL', ''],
      ['Pamflet_URL', ''],
      ['Penyelenggara_Username', ''],
      ['Penyelenggara_Nama', ''],
      ['Penyelenggara_PIN_Hash', ''],
      ['Akun_Penyelenggara_JSON', '[]']
    ]
  },
  {
    name: 'Daftar_Juri',
    headers: ['No_Juri', 'Nama_Juri', 'Username', 'PIN_Hash', 'Jenjang_Tugas', 'Aspek_Tugas', 'Status'],
    rows: []
  },
  {
    name: 'Peserta',
    headers: ['No_Tampil', 'Jenjang', 'Nama_Tim', 'Asal_Sekolah', 'Nama_Pelatih', 'WA_Pelatih', 'Status'],
    rows: []
  },
  {
    name: 'Aspek_Penilaian',
    headers: ['Kode_Aspek', 'Nama_Aspek', 'Bobot_Persen', 'Jenjang', 'Urutan'],
    rows: []
  },
  {
    name: 'Rubrik_Aba_Aba',
    headers: ['Kode_Aba', 'Nama_Aba', 'Kategori', 'Jenjang', 'Kode_Aspek', 'Nilai_Maks', 'Urutan', 'Keterangan'],
    rows: []
  },
  {
    name: 'Waktu_Penalti',
    headers: ['Kode_Penalti', 'Nama_Pelanggaran', 'Jenis', 'Poin_Pengurang', 'Interval_Detik', 'Keterangan'],
    rows: []
  },
  {
    name: 'Kejuaraan',
    headers: ['Kode_Juara', 'Nama_Kategori', 'Jenjang', 'Basis_Hitung', 'Jumlah_Pemenang', 'Urutan'],
    rows: []
  },
  {
    name: 'Timer_Lapangan',
    headers: ['No_Tampil', 'Nama_Tim', 'Jenjang', 'Waktu_Mulai', 'Waktu_Selesai', 'Durasi_Detik', 'Penalti_Poin', 'Status'],
    rows: []
  },
  {
    name: 'Audit_Log',
    headers: ['Waktu', 'Username', 'Peran', 'Aksi', 'Alasan', 'Nilai_Lama_Baru'],
    rows: []
  }
];

function getScriptConfig_() {
  var props = PropertiesService.getScriptProperties();
  return {
    ROOT_FOLDER_ID: String(props.getProperty('ROOT_FOLDER_ID') || '').trim(),
    MASTER_INDEX_ID: String(props.getProperty('MASTER_INDEX_ID') || '').trim(),
    TEMPLATE_DB_ID: String(props.getProperty('TEMPLATE_DB_ID') || '').trim(),
    SUPERADMIN_USER: String(props.getProperty('SUPERADMIN_USER') || '').trim(),
    SUPERADMIN_PIN_HASH: String(props.getProperty('SUPERADMIN_PIN_HASH') || '').trim()
  };
}

/* ==================== ROUTER HTTP & UTILITAS RESPONS ==================== */

function jsonResponse_(ok, data, error) {
  var payload = {
    ok: Boolean(ok),
    data: data === undefined ? null : data,
    error: error ? String(error) : null
  };
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  try {
    var params = (e && e.parameter) ? e.parameter : {};
    var action = String(params.action || '').trim();
    if (GET_WHITELIST.indexOf(action) === -1) {
      return jsonResponse_(false, null, 'Aksi GET tidak diizinkan: ' + action);
    }
    return dispatchAction_(action, params);
  } catch (err) {
    return jsonResponse_(false, null, err && err.message ? err.message : 'Kesalahan internal server.');
  }
}

function doPost(e) {
  try {
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var body;
    try {
      body = JSON.parse(raw);
    } catch (parseErr) {
      return jsonResponse_(false, null, 'Body POST harus berupa JSON valid.');
    }
    var action = String((body && body.action) || '').trim();
    if (POST_WHITELIST.indexOf(action) === -1) {
      return jsonResponse_(false, null, 'Aksi POST tidak diizinkan: ' + action);
    }
    return dispatchAction_(action, body);
  } catch (err) {
    return jsonResponse_(false, null, err && err.message ? err.message : 'Kesalahan internal server.');
  }
}

function dispatchAction_(action, payload) {
  switch (action) {
    case 'ping':
      return jsonResponse_(true, { status: 'aktif', waktu: new Date().toISOString() }, null);
    case 'listEvents':
      return handleListEvents_(payload);
    case 'login':
      return handleLogin_(payload);
    case 'logout':
      return handleLogout_(payload);
    case 'getDataState':
      return handleGetDataState_(payload);
    case 'createEvent':
      return handleCreateEvent_(payload);
    case 'updateOverview':
      return handleUpdateOverview_(payload);
    case 'uploadFile':
      return handleUploadFile_(payload);
    case 'setBlock':
      return handleSetBlock_(payload);
    case 'clearTab':
      return handleClearTab_(payload);
    case 'ensureTeamSheet':
      return handleEnsureTeamSheet_(payload);
    case 'writeAudit':
      return handleWriteAudit_(payload);
    default:
      return jsonResponse_(false, null, 'Action tidak dikenali.');
  }
}

/* ==================== LOCK, IDEMPOTENSI, HASH & SESI ==================== */

function withScriptLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(LOCK_TIMEOUT_MS);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function withIdempotency_(payload, fn) {
  var txId = String((payload && payload.transaction_id) || '').trim();
  if (!txId) return fn();

  var cache = CacheService.getScriptCache();
  var cacheKey = 'tx:' + txId;
  var cachedRaw = cache.get(cacheKey);
  if (cachedRaw) {
    try {
      return JSON.parse(cachedRaw);
    } catch (e) {
      return { deduplicated: true };
    }
  }

  var result = fn();
  try {
    cache.put(cacheKey, JSON.stringify(result), TX_TTL_SEC);
  } catch (cacheErr) {
    // Abaikan bila ukuran hasil melebihi batas CacheService; tulis utama sudah sukses
  }
  return result;
}

function hashPin_(pin) {
  var digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(pin == null ? '' : pin).trim(),
    Utilities.Charset.UTF_8
  );
  return digest.map(function (b) {
    var v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? '0' + v : v;
  }).join('');
}

function generateSessionToken_() {
  return Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 16);
}

function saveSession_(sessionObj) {
  var token = generateSessionToken_();
  var cache = CacheService.getScriptCache();
  cache.put('sess:' + token, JSON.stringify(sessionObj), SESSION_TTL_SEC);
  return token;
}

function requireAuth_(payload, allowedRoles) {
  var token = String((payload && payload.token) || '').trim();
  if (!token) {
    throw new Error('Token sesi tidak ditemukan. Silakan login terlebih dahulu.');
  }
  var raw = CacheService.getScriptCache().get('sess:' + token);
  if (!raw) {
    throw new Error('Sesi tidak valid atau telah kedaluwarsa. Silakan login kembali.');
  }
  var session = JSON.parse(raw);
  if (allowedRoles && allowedRoles.indexOf(session.peran) === -1) {
    throw new Error('Akses ditolak untuk peran ' + session.peran + '.');
  }
  return session;
}

function assertEventScope_(session, kodeEvent) {
  var reqKode = String(kodeEvent || '').trim();
  if (!reqKode) throw new Error('Parameter kodeEvent wajib diisi.');
  if (session.peran === 'SUPERADMIN') return reqKode;
  if (String(session.kodeEvent || '').trim().toUpperCase() !== reqKode.toUpperCase()) {
    throw new Error('Akses ditolak: akun Anda terkunci pada event ' + session.kodeEvent + '.');
  }
  return reqKode;
}

/* ==================== HELPER SPREADSHEET & EVENT ==================== */

function openMasterSheet_() {
  var cfg = getScriptConfig_();
  if (!cfg.MASTER_INDEX_ID) {
    throw new Error('MASTER_INDEX_ID belum dikonfigurasi pada Script Properties.');
  }
  var ss = SpreadsheetApp.openById(cfg.MASTER_INDEX_ID);
  var sheet = ss.getSheetByName('MASTER_INDEX_EVENT') || ss.getSheets()[0];
  return sheet;
}

function findEventMeta_(kodeEvent) {
  var target = String(kodeEvent || '').trim().toUpperCase();
  var sheet = openMasterSheet_();
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    var row = values[i];
    if (String(row[0] || '').trim().toUpperCase() === target) {
      return {
        rowIndex: i + 1,
        kodeEvent: String(row[0] || '').trim(),
        namaEvent: String(row[1] || '').trim(),
        penanggungjawab: String(row[2] || '').trim(),
        instansi: String(row[3] || '').trim(),
        tanggal: row[4] instanceof Date ? Utilities.formatDate(row[4], Session.getScriptTimeZone(), 'yyyy-MM-dd') : String(row[4] || ''),
        status: String(row[5] || '').trim(),
        spreadsheetId: String(row[6] || '').trim(),
        folderId: String(row[7] || '').trim()
      };
    }
  }
  return null;
}

function openEventSpreadsheet_(kodeEvent) {
  var meta = findEventMeta_(kodeEvent);
  if (!meta || !meta.spreadsheetId) {
    throw new Error('Event "' + kodeEvent + '" tidak ditemukan atau belum memiliki Spreadsheet.');
  }
  return {
    meta: meta,
    ss: SpreadsheetApp.openById(meta.spreadsheetId)
  };
}

function readTabRaw_(sheet) {
  if (!sheet) return { headers: [], rows: [] };
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow === 0 || lastCol === 0) return { headers: [], rows: [] };
  var all = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  return {
    headers: all[0] || [],
    rows: all.slice(1)
  };
}

function parseOverviewRaw_(ss) {
  var sheet = ss.getSheetByName('Overview');
  var tab = readTabRaw_(sheet);
  var map = {};
  tab.rows.forEach(function (r) {
    var k = String(r[0] || '').trim();
    if (k) map[k] = r[1];
  });
  return map;
}

function sanitizeOverview_(overviewMap) {
  var clean = {};
  Object.keys(overviewMap).forEach(function (k) {
    if (k.toLowerCase().indexOf('pin_hash') !== -1) return;
    if (k === 'Akun_Penyelenggara_JSON') {
      try {
        var arr = JSON.parse(overviewMap[k] || '[]');
        clean[k] = JSON.stringify(arr.map(function (a) {
          return { username: a.username || '', nama: a.nama || '' };
        }));
      } catch (e) {
        clean[k] = '[]';
      }
      return;
    }
    clean[k] = overviewMap[k];
  });
  return clean;
}

function isOfficialScoreTab_(tabName) {
  return /^(TIM_|OLAH_DATA_|RANKING_)/i.test(String(tabName || '').trim());
}

function isEventValidated_(overviewMap) {
  var val = String(overviewMap.Status_Validasi_Nilai || overviewMap.Freeze_Nilai || '').trim().toUpperCase();
  return val === 'TERVALIDASI' || val === 'VALIDATED' || val === 'FINAL' || val === 'FREEZE' || val === 'TRUE' || val === 'LOCKED';
}

function invalidatePublicCache_(kodeEvent) {
  if (!kodeEvent) return;
  try {
    CacheService.getScriptCache().remove('pub_ev:' + String(kodeEvent).trim().toUpperCase());
  } catch (e) { }
}

function appendAuditRow_(ss, username, peran, aksi, alasan, detail) {
  var sheet = ss.getSheetByName('Audit_Log');
  if (!sheet) return;
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, 6).setValues([['Waktu', 'Username', 'Peran', 'Aksi', 'Alasan', 'Nilai_Lama_Baru']]);
  }
  var nextRow = sheet.getLastRow() + 1;
  var row = [[new Date().toISOString(), String(username || ''), String(peran || ''), String(aksi || ''), String(alasan || ''), String(detail || '')]];
  sheet.getRange(nextRow, 1, 1, 6).setValues(row);
}

/* ==================== AUTENTIKASI (3 PERAN SPEC) ==================== */

function handleLogin_(payload) {
  var kodeEvent = String((payload && payload.kodeEvent) || '').trim();
  var username = String((payload && payload.username) || '').trim();
  var pin = String((payload && payload.pin) || '').trim();

  if (!username || !pin) {
    return jsonResponse_(false, null, 'Username dan PIN wajib diisi.');
  }

  var cfg = getScriptConfig_();
  var pinHash = hashPin_(pin);

  // 1. Cek Super Admin Pusat (lintas event)
  if (
    cfg.SUPERADMIN_USER &&
    cfg.SUPERADMIN_PIN_HASH &&
    username.toLowerCase() === cfg.SUPERADMIN_USER.toLowerCase() &&
    pinHash === cfg.SUPERADMIN_PIN_HASH
  ) {
    var saSession = {
      peran: 'SUPERADMIN',
      kodeEvent: kodeEvent || 'PUSAT',
      username: cfg.SUPERADMIN_USER,
      nama: 'Super Admin',
      issuedAt: Date.now()
    };
    var saToken = saveSession_(saSession);
    return jsonResponse_(true, {
      peran: 'SUPERADMIN',
      kodeEvent: saSession.kodeEvent,
      nama: saSession.nama,
      username: saSession.username,
      token: saToken
    }, null);
  }

  if (!kodeEvent || kodeEvent.toUpperCase() === 'PUSAT') {
    return jsonResponse_(false, null, 'Kode Event, Username, atau PIN salah.');
  }

  var opened = openEventSpreadsheet_(kodeEvent);
  var ov = parseOverviewRaw_(opened.ss);

  // 2. Cek Penyelenggara Utama & Tambahan
  var pUser = String(ov.Penyelenggara_Username || '').trim();
  var pHash = String(ov.Penyelenggara_PIN_Hash || '').trim();
  if (pUser && pHash && username.toLowerCase() === pUser.toLowerCase() && pinHash === pHash) {
    var pSession = {
      peran: 'PENYELENGGARA',
      kodeEvent: opened.meta.kodeEvent,
      username: pUser,
      nama: String(ov.Penyelenggara_Nama || 'Penyelenggara'),
      issuedAt: Date.now()
    };
    return jsonResponse_(true, Object.assign({}, pSession, { token: saveSession_(pSession) }), null);
  }

  try {
    var extras = JSON.parse(ov.Akun_Penyelenggara_JSON || '[]');
    for (var i = 0; i < extras.length; i++) {
      var ex = extras[i];
      if (
        ex &&
        String(ex.username || '').trim().toLowerCase() === username.toLowerCase() &&
        String(ex.pinHash || '').trim() === pinHash
      ) {
        var exSession = {
          peran: 'PENYELENGGARA',
          kodeEvent: opened.meta.kodeEvent,
          username: String(ex.username),
          nama: String(ex.nama || 'Penyelenggara'),
          issuedAt: Date.now()
        };
        return jsonResponse_(true, Object.assign({}, exSession, { token: saveSession_(exSession) }), null);
      }
    }
  } catch (e) { }

  // 3. Cek Juri pada tab Daftar_Juri
  var juriTab = readTabRaw_(opened.ss.getSheetByName('Daftar_Juri'));
  for (var j = 0; j < juriTab.rows.length; j++) {
    var jr = juriTab.rows[j];
    var jUser = String(jr[2] || '').trim();
    var jHash = String(jr[3] || '').trim();
    var jStatus = String(jr[6] || 'Aktif').trim().toUpperCase();
    if (jUser && jHash && jStatus !== 'NONAKTIF' && jUser.toLowerCase() === username.toLowerCase() && jHash === pinHash) {
      var jSlot = Number(jr[0]) || (j + 1);
      var jSession = {
        peran: 'JURI',
        kodeEvent: opened.meta.kodeEvent,
        username: jUser,
        nama: String(jr[1] || ('Juri ' + jSlot)),
        juriSlot: jSlot,
        jenjangTugas: String(jr[4] || '').trim(),
        aspekTugas: String(jr[5] || '').trim(),
        issuedAt: Date.now()
      };
      return jsonResponse_(true, Object.assign({}, jSession, { token: saveSession_(jSession) }), null);
    }
  }

  return jsonResponse_(false, null, 'Kode Event, Username, atau PIN salah.');
}

function handleLogout_(payload) {
  var token = String((payload && payload.token) || '').trim();
  if (token) CacheService.getScriptCache().remove('sess:' + token);
  return jsonResponse_(true, { loggedOut: true }, null);
}

/* ==================== LIST EVENTS & CREATE EVENT ==================== */

function buildPublicEventDetail_(meta) {
  var cache = CacheService.getScriptCache();
  var cacheKey = 'pub_ev:' + meta.kodeEvent.toUpperCase();
  var cached = cache.get(cacheKey);
  if (cached) {
    try { return JSON.parse(cached); } catch (e) { }
  }

  var ss = SpreadsheetApp.openById(meta.spreadsheetId);
  var ov = parseOverviewRaw_(ss);
  var freezeFlag = String(ov.Freeze_Klasemen || ov.Freeze_Landing || '').trim().toUpperCase();
  var isFrozen = freezeFlag === 'TRUE' || freezeFlag === 'FREEZE' || freezeFlag === 'YA' ||
    String(meta.status || '').trim().toUpperCase() === 'FREEZE';

  var timerRows = readTabRaw_(ss.getSheetByName('Timer_Lapangan')).rows || [];
  var performedSet = {};
  timerRows.forEach(function (tr) {
    var no = String(tr[0] || '').trim();
    var st = String(tr[7] || '').trim().toUpperCase();
    if (no && (!st || st === 'SELESAI' || st === 'TAMPIL')) {
      performedSet[no] = true;
    }
  });

  var pesertaRows = readTabRaw_(ss.getSheetByName('Peserta')).rows || [];
  var peserta = [];
  pesertaRows.forEach(function (r) {
    var no = String(r[0] || '').trim();
    if (!no) return;
    var st = String(r[6] || '').trim();
    var sudahTampil = Boolean(performedSet[no]) || st.toUpperCase() === 'SELESAI' || st.toUpperCase() === 'SUDAH TAMPIL';
    peserta.push({
      noTampil: no,
      jenjang: String(r[1] || '').trim(),
      namaTim: String(r[2] || '').trim(),
      asalSekolah: String(r[3] || '').trim(),
      status: sudahTampil ? 'Sudah Tampil' : (st || 'Terdaftar'),
      sudahTampil: sudahTampil
    });
  });

  var klasemen = [];
  if (!isFrozen) {
    ss.getSheets().forEach(function (sh) {
      var name = sh.getName();
      if (!/^RANKING_/i.test(name)) return;
      var jenjang = name.replace(/^RANKING_/i, '').trim();
      var rTab = readTabRaw_(sh);
      rTab.rows.forEach(function (r, idx) {
        var no = String(r[1] || r[0] || '').trim();
        var nama = String(r[2] || r[1] || '').trim();
        if (!no && !nama) return;
        klasemen.push({
          peringkat: Number(r[0]) || (idx + 1),
          noTampil: String(r[1] || '').trim(),
          namaTim: String(r[2] || '').trim(),
          jenjang: jenjang,
          totalNilai: r[r.length - 1] !== undefined ? r[r.length - 1] : ''
        });
      });
    });
  }

  var detail = {
    kodeEvent: meta.kodeEvent,
    namaEvent: String(ov.Nama_Event || meta.namaEvent || ''),
    penanggungjawab: String(ov.Penanggungjawab_Event || meta.penanggungjawab || ''),
    instansi: String(ov.Instansi_Penyelenggara_Event || meta.instansi || ''),
    venue: String(ov.Venue || ov.Lokasi || ''),
    tanggal: String(ov.Tanggal || meta.tanggal || ''),
    status: String(ov.Status || meta.status || 'Draft'),
    logoUrl: String(ov.Logo_URL || ''),
    pamfletUrl: String(ov.Pamflet_URL || ''),
    freeze: isFrozen,
    peserta: peserta,
    klasemen: klasemen
  };

  try { cache.put(cacheKey, JSON.stringify(detail), 20); } catch (e) { }
  return detail;
}

function handleListEvents_(payload) {
  var sheet = openMasterSheet_();
  var values = sheet.getDataRange().getValues();
  var events = [];
  var metas = [];
  for (var i = 1; i < values.length; i++) {
    var r = values[i];
    if (!String(r[0] || '').trim()) continue;
    var meta = {
      kodeEvent: String(r[0] || '').trim(),
      namaEvent: String(r[1] || '').trim(),
      penanggungjawab: String(r[2] || '').trim(),
      instansi: String(r[3] || '').trim(),
      tanggal: r[4] instanceof Date ? Utilities.formatDate(r[4], Session.getScriptTimeZone(), 'yyyy-MM-dd') : String(r[4] || ''),
      status: String(r[5] || '').trim(),
      spreadsheetId: String(r[6] || '').trim()
    };
    metas.push(meta);
    events.push({
      kodeEvent: meta.kodeEvent,
      namaEvent: meta.namaEvent,
      penanggungjawab: meta.penanggungjawab,
      instansi: meta.instansi,
      tanggal: meta.tanggal,
      status: meta.status
    });
  }

  var reqKode = String((payload && payload.kodeEvent) || '').trim().toUpperCase();
  var targetMeta = null;
  if (reqKode) {
    targetMeta = metas.filter(function (m) { return m.kodeEvent.toUpperCase() === reqKode; })[0] || null;
  }
  if (!targetMeta && metas.length) {
    targetMeta = metas.filter(function (m) { return m.status.toUpperCase() === 'AKTIF'; })[0] || metas[0];
  }

  var selected = targetMeta && targetMeta.spreadsheetId ? buildPublicEventDetail_(targetMeta) : null;
  return jsonResponse_(true, { events: events, selected: selected }, null);
}

function handleCreateEvent_(payload) {
  var session = requireAuth_(payload, ['SUPERADMIN']);
  var kodeEvent = String(payload.kodeEvent || '').trim();
  var namaEvent = String(payload.namaEvent || '').trim();
  var pj = String(payload.penanggungjawab || '').trim();
  var instansi = String(payload.instansi || '').trim();
  var tanggal = String(payload.tanggal || '').trim();
  var status = String(payload.status || 'Aktif').trim();
  var jenjangAktif = Array.isArray(payload.jenjangAktif) ? payload.jenjangAktif.join(',') : String(payload.jenjangAktif || 'SMP/MTs,SMA/SMK/MA');
  var adminUser = String(payload.adminUsername || payload.penyelenggaraUsername || 'panitia').trim();
  var adminNama = String(payload.adminNama || payload.penyelenggaraNama || 'Penyelenggara Utama').trim();
  var adminPin = String(payload.adminPin || payload.penyelenggaraPin || '').trim();

  if (!kodeEvent || !namaEvent || !pj || !instansi || !tanggal || !adminPin) {
    return jsonResponse_(false, null, 'Data event dan PIN Penyelenggara awal wajib dilengkapi.');
  }

  var data = withScriptLock_(function () {
    return withIdempotency_(payload, function () {
      var cfg = getScriptConfig_();
      if (!cfg.ROOT_FOLDER_ID || !cfg.TEMPLATE_DB_ID) {
        throw new Error('ROOT_FOLDER_ID dan TEMPLATE_DB_ID wajib diisi pada Script Properties.');
      }
      if (findEventMeta_(kodeEvent)) {
        throw new Error('Kode Event "' + kodeEvent + '" sudah terdaftar.');
      }

      var rootFolder = DriveApp.getFolderById(cfg.ROOT_FOLDER_ID);
      var eventFolder = rootFolder.createFolder(kodeEvent + ' - ' + namaEvent);
      var dbCopy = DriveApp.getFileById(cfg.TEMPLATE_DB_ID).makeCopy('DB_' + kodeEvent, eventFolder);
      var ss = SpreadsheetApp.openById(dbCopy.getId());

      var overviewRows = [
        ['Kunci', 'Nilai'],
        ['Kode_Event', kodeEvent],
        ['Nama_Event', namaEvent],
        ['Penanggungjawab_Event', pj],
        ['Instansi_Penyelenggara_Event', instansi],
        ['Tanggal', tanggal],
        ['Status', status],
        ['Jenjang_Aktif', jenjangAktif],
        ['Jumlah_Juri', Number(payload.jumlahJuri) || 3],
        ['Mode_Penilaian', String(payload.modePenilaian || 'TOMBOL')],
        ['Durasi_Target_Detik', Number(payload.durasiTargetDetik) || 480],
        ['Status_Validasi_Nilai', 'BELUM'],
        ['Penyelenggara_Username', adminUser],
        ['Penyelenggara_Nama', adminNama],
        ['Penyelenggara_PIN_Hash', hashPin_(adminPin)],
        ['Akun_Penyelenggara_JSON', '[]']
      ];
      var ovSheet = ss.getSheetByName('Overview');
      ovSheet.getRange(1, 1, overviewRows.length, 2).setValues(overviewRows);

      var master = openMasterSheet_();
      var nextRow = master.getLastRow() + 1;
      master.getRange(nextRow, 1, 1, 8).setValues([[
        kodeEvent, namaEvent, pj, instansi, tanggal, status, dbCopy.getId(), eventFolder.getId()
      ]]);

      appendAuditRow_(ss, session.username, session.peran, 'CREATE_EVENT', 'Inisialisasi event baru', kodeEvent);

      return {
        kodeEvent: kodeEvent,
        namaEvent: namaEvent,
        spreadsheetId: dbCopy.getId(),
        folderId: eventFolder.getId(),
        penyelenggaraUsername: adminUser
      };
    });
  });

  return jsonResponse_(true, data, null);
}

/* ==================== GET DATA STATE (TERFILTER PER PERAN) ==================== */

function filterJuriTeamTab_(tabData, juriSlot, allowedAbasSet) {
  var headers = tabData.headers || [];
  var colIdx = juriSlot; // Kolom 1..N sesuai J1..JN
  var filteredHeaders = [headers[0] || 'Aba_Aba', headers[colIdx] || ('J' + juriSlot)];
  var filteredRows = [];
  (tabData.rows || []).forEach(function (r) {
    var abaName = String(r[0] || '').trim();
    if (allowedAbasSet && !allowedAbasSet[abaName]) return;
    filteredRows.push([r[0], r[colIdx] !== undefined ? r[colIdx] : '']);
  });
  return { headers: filteredHeaders, rows: filteredRows };
}

function buildJuriState_(ss, ov, session) {
  var assignedJen = String(session.jenjangTugas || '').trim();
  var assignedAsp = String(session.aspekTugas || '').trim();

  var safeOverview = {
    Kode_Event: ov.Kode_Event || '',
    Nama_Event: ov.Nama_Event || '',
    Status: ov.Status || '',
    Mode_Penilaian: ov.Mode_Penilaian || 'TOMBOL',
    Tombol_Skor_JSON: ov.Tombol_Skor_JSON || '',
    Jumlah_Juri: ov.Jumlah_Juri || 3,
    Status_Validasi_Nilai: ov.Status_Validasi_Nilai || 'BELUM'
  };

  var pesertaRaw = readTabRaw_(ss.getSheetByName('Peserta'));
  var pesertaFiltered = pesertaRaw.rows.filter(function (r) {
    if (!String(r[0] || '').trim()) return false;
    return !assignedJen || String(r[1] || '').trim() === assignedJen;
  });

  var aspekRaw = readTabRaw_(ss.getSheetByName('Aspek_Penilaian'));
  var aspekFiltered = aspekRaw.rows.filter(function (r) {
    var jenOk = !assignedJen || !String(r[3] || '').trim() || String(r[3] || '').trim() === assignedJen;
    var aspOk = !assignedAsp || String(r[0] || '').trim() === assignedAsp || String(r[1] || '').trim() === assignedAsp;
    return jenOk && aspOk;
  });

  var rubrikRaw = readTabRaw_(ss.getSheetByName('Rubrik_Aba_Aba'));
  var allowedAbasSet = assignedAsp ? {} : null;
  var rubrikFiltered = rubrikRaw.rows.filter(function (r) {
    var jenOk = !assignedJen || !String(r[3] || '').trim() || String(r[3] || '').trim() === assignedJen;
    var aspOk = !assignedAsp || String(r[4] || '').trim() === assignedAsp;
    if (jenOk && aspOk && allowedAbasSet) {
      allowedAbasSet[String(r[1] || r[0] || '').trim()] = true;
    }
    return jenOk && aspOk;
  });

  var tabs = {
    Peserta: { headers: pesertaRaw.headers, rows: pesertaFiltered },
    Aspek_Penilaian: { headers: aspekRaw.headers, rows: aspekFiltered },
    Rubrik_Aba_Aba: { headers: rubrikRaw.headers, rows: rubrikFiltered }
  };

  // Sertakan hanya tab TIM milik jenjang yang ditugaskan, dengan kolom juri lain disembunyikan
  var allowedTeamPrefix = {};
  pesertaFiltered.forEach(function (p) {
    allowedTeamPrefix['TIM_' + String(p[1] || '').trim() + '_' + String(p[0] || '').trim()] = true;
  });
  ss.getSheets().forEach(function (sh) {
    var name = sh.getName();
    if (allowedTeamPrefix[name]) {
      tabs[name] = filterJuriTeamTab_(readTabRaw_(sh), session.juriSlot || 1, allowedAbasSet);
    }
  });

  return {
    overview: safeOverview,
    tabs: tabs,
    roleContext: {
      peran: session.peran,
      kodeEvent: session.kodeEvent,
      nama: session.nama,
      juriSlot: session.juriSlot,
      jenjangTugas: assignedJen,
      aspekTugas: assignedAsp
    }
  };
}

function handleGetDataState_(payload) {
  var session = requireAuth_(payload, ['SUPERADMIN', 'PENYELENGGARA', 'JURI']);
  var kodeEvent = assertEventScope_(session, payload.kodeEvent || session.kodeEvent);
  var opened = openEventSpreadsheet_(kodeEvent);
  var ov = parseOverviewRaw_(opened.ss);

  if (session.peran === 'JURI') {
    return jsonResponse_(true, buildJuriState_(opened.ss, ov, session), null);
  }

  var tabs = {};
  opened.ss.getSheets().forEach(function (sh) {
    var name = sh.getName();
    var data = readTabRaw_(sh);
    if (name === 'Daftar_Juri') {
      // Jangan pernah kirim hash PIN juri ke browser
      data.rows = data.rows.map(function (r) {
        var copy = r.slice();
        copy[3] = '';
        return copy;
      });
    }
    tabs[name] = data;
  });

  return jsonResponse_(true, {
    overview: sanitizeOverview_(ov),
    tabs: tabs,
    roleContext: {
      peran: session.peran,
      kodeEvent: kodeEvent,
      nama: session.nama
    }
  }, null);
}

/* ==================== OPERASI TULIS BATCH & AUDIT ==================== */

function handleEnsureTeamSheet_(payload) {
  var session = requireAuth_(payload, ['SUPERADMIN', 'PENYELENGGARA', 'JURI']);
  var kodeEvent = assertEventScope_(session, payload.kodeEvent || session.kodeEvent);
  var jenjang = String(payload.jenjang || '').trim();
  var noTampil = String(payload.noTampil || '').trim();

  if (!jenjang || !noTampil) {
    return jsonResponse_(false, null, 'Parameter jenjang dan noTampil wajib diisi.');
  }
  if (session.peran === 'JURI' && session.jenjangTugas && session.jenjangTugas !== jenjang) {
    return jsonResponse_(false, null, 'Juri tidak berwenang mengakses jenjang ' + jenjang + '.');
  }

  var tabName = 'TIM_' + jenjang + '_' + noTampil;
  var result = withScriptLock_(function () {
    return withIdempotency_(payload, function () {
      var opened = openEventSpreadsheet_(kodeEvent);
      var ov = parseOverviewRaw_(opened.ss);
      var existing = opened.ss.getSheetByName(tabName);
      if (existing) return { tab: tabName, created: false };

      var jc = Math.max(1, Number(ov.Jumlah_Juri) || 3);
      var header = ['Aba_Aba'];
      for (var j = 1; j <= jc; j++) header.push('J' + j);
      header.push('Rata_Rata');

      var sh = opened.ss.insertSheet(tabName);
      sh.getRange(1, 1, 1, header.length).setValues([header]);
      return { tab: tabName, created: true };
    });
  });

  return jsonResponse_(true, result, null);
}

function getAllowedAbasForJuri_(ss, jenjang, aspekTugas) {
  if (!aspekTugas) return null;
  var rubrik = readTabRaw_(ss.getSheetByName('Rubrik_Aba_Aba'));
  var allowed = {};
  rubrik.rows.forEach(function (r) {
    var jenOk = !jenjang || !String(r[3] || '').trim() || String(r[3] || '').trim() === jenjang;
    var aspOk = String(r[4] || '').trim() === aspekTugas;
    if (jenOk && aspOk) {
      var aba = String(r[1] || r[0] || '').trim();
      if (aba) allowed[aba] = true;
    }
  });
  return allowed;
}

function validateAndApplyJuriBlock_(ss, ov, session, tabName, values) {
  if (!/^TIM_/i.test(tabName)) {
    throw new Error('Juri hanya diperbolehkan mengisi nilai pada tab TIM.');
  }
  if (isEventValidated_(ov)) {
    throw new Error('Penilaian sudah divalidasi/dikunci. Hubungi Super Admin untuk revisi.');
  }
  var parts = tabName.split('_');
  var tabJen = parts.slice(1, -1).join('_');
  if (session.jenjangTugas && tabJen !== session.jenjangTugas) {
    throw new Error('Juri hanya berwenang mengisi nilai untuk jenjang ' + session.jenjangTugas + '.');
  }

  var sh = ss.getSheetByName(tabName);
  if (!sh) throw new Error('Tab tim ' + tabName + ' belum dibuat.');

  var jSlot = session.juriSlot || 1;
  var jc = Math.max(jSlot, Number(ov.Jumlah_Juri) || 3);
  var allowedAbas = getAllowedAbasForJuri_(ss, tabJen, String(session.aspekTugas || '').trim());
  var curTab = readTabRaw_(sh);

  var mergedMap = {};
  var orderedAbas = [];
  curTab.rows.forEach(function (r) {
    var aba = String(r[0] || '').trim();
    if (!aba) return;
    mergedMap[aba] = r.slice();
    orderedAbas.push(aba);
  });

  var header = ['Aba_Aba'];
  for (var j = 1; j <= jc; j++) header.push('J' + j);
  header.push('Rata_Rata');

  // Gabungkan hanya skor kolom milik juri ini pada aba-aba yang menjadi tugasnya
  var inputRows = values.slice(1);
  inputRows.forEach(function (inRow) {
    var aba = String(inRow[0] || '').trim();
    if (!aba) return;
    if (allowedAbas && !allowedAbas[aba]) {
      throw new Error('Aba-aba "' + aba + '" bukan bagian dari aspek tugas Anda.');
    }
    var newScore = inRow.length > 2 ? inRow[jSlot] : inRow[1];
    if (!mergedMap[aba]) {
      mergedMap[aba] = [aba];
      orderedAbas.push(aba);
    }
    mergedMap[aba][jSlot] = newScore;
  });

  var outRows = [header];
  orderedAbas.forEach(function (aba) {
    var row = mergedMap[aba];
    var line = [aba];
    var sum = 0, cnt = 0;
    for (var col = 1; col <= jc; col++) {
      var v = row[col] !== undefined ? row[col] : '';
      line.push(v);
      if (v !== '' && v !== null && !isNaN(Number(v))) {
        sum += Number(v);
        cnt++;
      }
    }
    line.push(cnt ? Math.round((sum / cnt) * 100) / 100 : '');
    outRows.push(line);
  });

  sh.getRange(1, 1, outRows.length, header.length).setValues(outRows);
  return { tab: tabName, rowsWritten: outRows.length };
}

function hashPinsInAccountWrite_(tabName, values, startRow, ov) {
  if (tabName === 'Daftar_Juri') {
    return values.map(function (r, idx) {
      if (startRow === 1 && idx === 0) return r;
      var copy = r.slice();
      var rawPin = String(copy[3] || '').trim();
      if (rawPin && !/^[a-f0-9]{64}$/i.test(rawPin)) copy[3] = hashPin_(rawPin);
      return copy;
    });
  }
  if (tabName === 'Overview') {
    return values.map(function (r) {
      var copy = r.slice();
      var key = String(copy[0] || '').trim();
      if (key === 'Penyelenggara_PIN_Hash') {
        var raw = String(copy[1] || '').trim();
        if (!raw && ov && ov.Penyelenggara_PIN_Hash) copy[1] = ov.Penyelenggara_PIN_Hash;
        else if (raw && !/^[a-f0-9]{64}$/i.test(raw)) copy[1] = hashPin_(raw);
      } else if (key === 'Akun_Penyelenggara_JSON') {
        try {
          var arr = JSON.parse(copy[1] || '[]');
          var existingByUser = {};
          if (ov && ov.Akun_Penyelenggara_JSON) {
            JSON.parse(ov.Akun_Penyelenggara_JSON || '[]').forEach(function (ex) {
              if (ex && ex.username) existingByUser[String(ex.username).toLowerCase()] = ex.pinHash || '';
            });
          }
          copy[1] = JSON.stringify(arr.map(function (a) {
            var u = String(a.username || '').trim();
            var pinSource = a.pin || a.pinHash || existingByUser[u.toLowerCase()] || '';
            var hashed = pinSource && !/^[a-f0-9]{64}$/i.test(pinSource) ? hashPin_(pinSource) : pinSource;
            return { username: u, nama: String(a.nama || '').trim(), pinHash: hashed };
          }));
        } catch (e) { }
      }
      return copy;
    });
  }
  return values;
}

function handleSetBlock_(payload) {
  var session = requireAuth_(payload, ['SUPERADMIN', 'PENYELENGGARA', 'JURI']);
  var kodeEvent = assertEventScope_(session, payload.kodeEvent || session.kodeEvent);
  var tabName = String(payload.tab || '').trim();
  var startRow = Math.max(1, Number(payload.startRow) || 1);
  var startCol = Math.max(1, Number(payload.startCol) || 1);
  var values = payload.values;
  var alasan = String(payload.alasan || '').trim();

  if (!tabName || !Array.isArray(values) || !values.length || !Array.isArray(values[0])) {
    return jsonResponse_(false, null, 'Parameter tab dan matriks values wajib valid.');
  }

  var result = withScriptLock_(function () {
    return withIdempotency_(payload, function () {
      var opened = openEventSpreadsheet_(kodeEvent);
      var ov = parseOverviewRaw_(opened.ss);

      if (session.peran === 'JURI') {
        return validateAndApplyJuriBlock_(opened.ss, ov, session, tabName, values);
      }

      if (tabName === 'Audit_Log') {
        throw new Error('Tab Audit_Log hanya boleh ditulis melalui sistem audit.');
      }

      var isOfficial = isOfficialScoreTab_(tabName);
      var isValidated = isEventValidated_(ov);

      if (session.peran === 'PENYELENGGARA' && isOfficial && isValidated) {
        throw new Error('Nilai resmi sudah divalidasi. Hanya Super Admin yang dapat melakukan revisi.');
      }
      if (session.peran === 'PENYELENGGARA' && tabName === 'Overview') {
        // Penyelenggara tidak dapat membuka kembali kunci nilai yang sudah divalidasi
        values.forEach(function (r) {
          var key = String(r[0] || '').trim();
          if ((key === 'Status_Validasi_Nilai' || key === 'Freeze_Nilai') && isValidated) {
            var nextStatus = String(r[1] || '').trim().toUpperCase();
            if (nextStatus === 'BELUM' || nextStatus === 'FALSE' || nextStatus === 'OPEN') {
              throw new Error('Hanya Super Admin yang dapat membuka kembali kunci validasi nilai.');
            }
          }
        });
      }

      if (session.peran === 'SUPERADMIN' && isOfficial && isValidated && !alasan) {
        throw new Error('Alasan revisi wajib diisi oleh Super Admin saat mengubah nilai resmi tervalidasi.');
      }

      var sh = opened.ss.getSheetByName(tabName) || opened.ss.insertSheet(tabName);
      var numRows = values.length;
      var numCols = values[0].length;
      var oldSlice = sh.getRange(startRow, startCol, numRows, numCols).getValues();
      var sanitizedValues = hashPinsInAccountWrite_(tabName, values, startRow, ov);

      sh.getRange(startRow, startCol, numRows, numCols).setValues(sanitizedValues);

      if (isOfficial && isValidated) {
        appendAuditRow_(
          opened.ss,
          session.username,
          session.peran,
          'REVISI_NILAI:' + tabName,
          alasan,
          JSON.stringify(oldSlice) + ' -> ' + JSON.stringify(sanitizedValues)
        );
      }

      invalidatePublicCache_(kodeEvent);
      return { tab: tabName, rowsWritten: numRows, colsWritten: numCols };
    });
  });

  return jsonResponse_(true, result, null);
}

function handleClearTab_(payload) {
  var session = requireAuth_(payload, ['SUPERADMIN', 'PENYELENGGARA']);
  var kodeEvent = assertEventScope_(session, payload.kodeEvent || session.kodeEvent);
  var tabName = String(payload.tab || '').trim();
  var keepHeader = payload.keepHeader !== false;
  var alasan = String(payload.alasan || '').trim();

  if (!tabName || tabName === 'Audit_Log') {
    return jsonResponse_(false, null, 'Tab tidak valid atau dilindungi dari penghapusan.');
  }

  var result = withScriptLock_(function () {
    return withIdempotency_(payload, function () {
      var opened = openEventSpreadsheet_(kodeEvent);
      var ov = parseOverviewRaw_(opened.ss);
      var isOfficial = isOfficialScoreTab_(tabName);
      var isValidated = isEventValidated_(ov);

      if (session.peran === 'PENYELENGGARA' && isOfficial && isValidated) {
        throw new Error('Nilai resmi sudah divalidasi. Hanya Super Admin yang berwenang mengubahnya.');
      }
      if (session.peran === 'SUPERADMIN' && isOfficial && isValidated && !alasan) {
        throw new Error('Alasan wajib diisi oleh Super Admin saat membersihkan tab nilai tervalidasi.');
      }

      var sh = opened.ss.getSheetByName(tabName);
      if (!sh) return { tab: tabName, cleared: false };

      var lastRow = sh.getLastRow();
      var lastCol = sh.getLastColumn();
      if (lastRow === 0 || lastCol === 0) return { tab: tabName, cleared: true };

      if (keepHeader) {
        if (lastRow > 1) sh.getRange(2, 1, lastRow - 1, lastCol).clearContent();
      } else {
        sh.clearContents();
      }

      if (isOfficial && isValidated) {
        appendAuditRow_(opened.ss, session.username, session.peran, 'CLEAR_TAB:' + tabName, alasan, 'Baris dibersihkan');
      }
      invalidatePublicCache_(kodeEvent);
      return { tab: tabName, cleared: true };
    });
  });

  return jsonResponse_(true, result, null);
}

function handleWriteAudit_(payload) {
  var session = requireAuth_(payload, ['SUPERADMIN', 'PENYELENGGARA']);
  var kodeEvent = assertEventScope_(session, payload.kodeEvent || session.kodeEvent);
  var aksi = String(payload.aksi || '').trim();
  var alasan = String(payload.alasan || '').trim();
  var detail = String(payload.detail || '').trim();

  if (!aksi) return jsonResponse_(false, null, 'Parameter aksi wajib diisi.');

  var result = withScriptLock_(function () {
    return withIdempotency_(payload, function () {
      var opened = openEventSpreadsheet_(kodeEvent);
      appendAuditRow_(opened.ss, session.username, session.peran, aksi, alasan, detail);
      return { logged: true, aksi: aksi };
    });
  });

  return jsonResponse_(true, result, null);
}

/* ==================== SETUP TEMPLATE & SUPER ADMIN (SEKALI JALAN) ==================== */

/**
 * Jalankan SEKALI dari editor GAS untuk membuat TEMPLATE_DATABASE_EVENT
 * (9 tab sesuai SPEC) serta MASTER_INDEX_EVENT bila belum dikonfigurasi.
 */
function setupTemplateDatabase() {
  var props = PropertiesService.getScriptProperties();
  var cfg = getScriptConfig_();
  var rootFolder = cfg.ROOT_FOLDER_ID ? DriveApp.getFolderById(cfg.ROOT_FOLDER_ID) : null;

  var templateSs = SpreadsheetApp.create('TEMPLATE_DATABASE_EVENT');
  var defaultSheet = templateSs.getSheets()[0];

  TEMPLATE_TABS.forEach(function (spec) {
    var sh = templateSs.insertSheet(spec.name);
    var block = [spec.headers].concat(spec.rows || []);
    sh.getRange(1, 1, block.length, spec.headers.length).setValues(block);
    sh.setFrozenRows(1);
  });

  if (defaultSheet && templateSs.getSheets().length > 1) {
    templateSs.deleteSheet(defaultSheet);
  }

  var templateId = templateSs.getId();
  props.setProperty('TEMPLATE_DB_ID', templateId);
  if (rootFolder) {
    DriveApp.getFileById(templateId).moveTo(rootFolder);
  }

  var masterId = cfg.MASTER_INDEX_ID;
  if (!masterId) {
    var masterSs = SpreadsheetApp.create('MASTER_INDEX_EVENT');
    var masterSh = masterSs.getSheets()[0];
    masterSh.setName('MASTER_INDEX_EVENT');
    masterSh.getRange(1, 1, 1, MASTER_HEADERS.length).setValues([MASTER_HEADERS]);
    masterSh.setFrozenRows(1);
    masterId = masterSs.getId();
    props.setProperty('MASTER_INDEX_ID', masterId);
    if (rootFolder) {
      DriveApp.getFileById(masterId).moveTo(rootFolder);
    }
  }

  Logger.log('TEMPLATE_DB_ID = ' + templateId);
  Logger.log('MASTER_INDEX_ID = ' + masterId);
  return { TEMPLATE_DB_ID: templateId, MASTER_INDEX_ID: masterId };
}

/**
 * Jalankan SEKALI dari editor GAS untuk mengatur kredensial Super Admin.
 * Contoh: setupSuperAdmin('superadmin', '123456')
 */
function setupSuperAdmin(username, pin) {
  var u = String(username || '').trim();
  var p = String(pin || '').trim();
  if (!u || !p) throw new Error('Username dan PIN wajib diisi.');
  var props = PropertiesService.getScriptProperties();
  props.setProperty('SUPERADMIN_USER', u);
  props.setProperty('SUPERADMIN_PIN_HASH', hashPin_(p));
  Logger.log('Super Admin berhasil dikonfigurasi untuk username: ' + u);
  return { username: u, configured: true };
}

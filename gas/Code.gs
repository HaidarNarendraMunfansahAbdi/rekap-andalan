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
 *    - setupPinPepper() -> membuat PIN_PEPPER sekali di Script Properties.
 *      Jalankan sebelum membuat atau mengatur ulang hash PIN.
 *    - setupSuperAdmin('superadmin', '123456') -> menyimpan username & hash PIN
 *      Super Admin ke Script Properties (SUPERADMIN_USER & SUPERADMIN_PIN_HASH).
 *      (Ganti PIN default dengan PIN rahasia Anda sebelum dipakai produksi.)
 *      Hash SHA-256 lama ditingkatkan ke PBKDF2 setelah akun berhasil login.
 *    - Setelah memperbarui skrip Model Akun A, jalankan migrasiAkunPenyelenggara()
 *      sekali untuk memindahkan akun lama dari Overview ke master.
 * 5. Deploy Web App:
 *    - Klik Deploy -> New deployment -> Type: Web app
 *    - Execute as: Me (Saya)
 *    - Who has access: Anyone (Siapa saja)
 * 6. Salin Web app URL (/exec) ke WEB_APP_URL di file js/config.js.
 *    Simpan seluruh ID infrastruktur di Script Properties, bukan di frontend.
 * ============================================================================
 */

/* ==================== KONSTANTA & PROPERTI SCRIPT ==================== */

var LOCK_TIMEOUT_MS = 25000;
var SESSION_TTL_SEC = 21600; // 6 jam (batas maksimum CacheService GAS)
var TX_TTL_SEC = 21600;      // 6 jam cache idempotensi transaction_id
var PIN_HASH_ITERATIONS = 1000;
var PIN_HASH_MAX_ITERATIONS = 100000;
var PIN_HASH_PREFIX = 'pbkdf2-sha256$';
var LOGIN_FAILURE_LIMIT = 5;
var LOGIN_FAILURE_WINDOW_SEC = 600;
var LOGIN_LOCKOUT_SEC = 600;
var LOGIN_FAILURE_MESSAGE = 'Kode Event, username, atau PIN salah.';

var GET_WHITELIST = ['ping', 'listEvents', 'listMyEvents', 'getDataState', 'getPublicLiveScore'];
var POST_WHITELIST = [
  'login',
  'logout',
  'listEvents',
  'listMyEvents',
  'listOrganizerAccounts',
  'getDataState',
  'createEvent',
  'updateOverview',
  'uploadFile',
  'saveParticipants',
  'drawParticipants',
  'saveOrganizerAccounts',
  'saveJuriAccounts',
  'saveScoringForm',
  'copyScoringTemplate',
  'saveChampionship',
  'exportResultsWorkbook',
  'backupEventDatabase',
  'submitJuriScores',
  'unlockJuriSubmission',
  'claimRekapInput',
  'releaseRekapInput',
  'saveManualScores',
  'saveTimerLapangan',
  'setScoringMethod',
  'validateFinalTeam',
  'setBlock',
  'clearTab',
  'ensureTeamSheet',
  'writeAudit'
];

var JENJANG_LIST = ['SD/MI', 'SMP/MTs', 'SMA/SMK/MA', 'Purna/Umum'];
var EVENT_STATUS_LIST = ['Persiapan', 'Aktif', 'Penilaian Selesai', 'Hasil Disahkan', 'Diarsipkan'];
var UPLOAD_MAX_BYTES = 1000000;

var MASTER_HEADERS = [
  'Kode_Event',
  'Nama_Event',
  'Penanggungjawab_Event',
  'Instansi_Penyelenggara_Event',
  'Tanggal',
  'Status',
  'Tingkatan_Event',
  'Provinsi',
  'Kabupaten_Kota',
  'Tanggal_Selesai',
  'Pamflet_URL',
  'Pemilik_Username',
  'Spreadsheet_ID_Event',
  'Folder_ID_Event'
];

var ORGANIZER_HEADERS = ['Username', 'Nama', 'PIN_Hash', 'Status', 'Dibuat'];

var EVENT_SCOPED_ACTIONS = [
  'getDataState', 'updateOverview', 'uploadFile', 'saveParticipants', 'drawParticipants',
  'saveJuriAccounts', 'saveScoringForm', 'copyScoringTemplate', 'saveChampionship',
  'exportResultsWorkbook', 'backupEventDatabase', 'submitJuriScores',
  'unlockJuriSubmission', 'claimRekapInput', 'releaseRekapInput', 'saveManualScores',
  'saveTimerLapangan', 'setScoringMethod', 'validateFinalTeam', 'setBlock', 'clearTab',
  'ensureTeamSheet', 'writeAudit'
];
var JURI_TASKS = ['PBB_DANTON', 'VARIASI_FORMASI', 'KOSTUM', 'PENGURANGAN', 'REKAP'];
var JURI_TASK_ASPECT_ALIASES = {
  PBB_DANTON: ['PBB_DANTON', 'PBB', 'DANTON'],
  VARIASI_FORMASI: ['VARIASI_FORMASI', 'VARIASI', 'FORMASI'],
  KOSTUM: ['KOSTUM']
};
var EVENT_ROLE_HEADERS = {
  Daftar_Juri: ['Tugas', 'Jenis_Akun'],
  Peserta: ['Regu']
};
var EVENT_PARTICIPANT_HEADERS = [
  'No_Tampil', 'Jenjang', 'Nama_Tim', 'Asal_Sekolah', 'Nama_Pelatih',
  'WA_Pelatih', 'Status', 'Regu'
];
var EVENT_JURI_HEADERS = [
  'No_Juri', 'Nama_Juri', 'Username', 'PIN_Hash', 'Jenjang_Tugas',
  'Aspek_Tugas', 'Status', 'Tugas', 'Jenis_Akun'
];
var SCORING_ASPECT_HEADERS = [
  'Kode_Aspek', 'Nama_Aspek', 'Bobot_Persen', 'Jenjang', 'Urutan',
  'Tipe_Input', 'Jumlah_Kolom', 'Auto_Step', 'Jumlah_Juri',
  'Pagu_Per_Juri', 'Kejuaraan_JSON', 'Grup_Pilihan_JSON'
];
var SCORING_RUBRIC_HEADERS = [
  'Kode_Aba', 'Nama_Aba', 'Kategori', 'Jenjang', 'Kode_Aspek',
  'Nilai_Maks', 'Urutan', 'Keterangan', 'Pilihan_Nilai_JSON',
  'Grup_Pilihan_Per_Nilai_JSON'
];
var EVENT_PENALTY_HEADERS = [
  'Kode_Penalti', 'Nama_Pelanggaran', 'Jenis', 'Poin_Pengurang',
  'Interval_Detik', 'Keterangan', 'Satuan', 'Diskualifikasi',
  'Otomatis_Dari', 'Ranah_Denda_Waktu', 'Pembulatan',
  'Batas_Minimum_Detik', 'Aturan_Bawah_Minimum', 'Nilai_Bawah_Minimum'
];
var TIMER_LAPANGAN_HEADERS = [
  'No_Tampil', 'Nama_Tim', 'Jenjang', 'Waktu_Mulai', 'Waktu_Selesai',
  'Durasi_Detik', 'Penalti_Poin', 'Status', 'Penalti_Peringkat',
  'Penalti_Umum', 'Penalti_Manual_JSON',
  'Batas_Nilai_Peringkat', 'Batas_Nilai_Umum', 'Durasi_Milidetik'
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
      ['Tingkatan_Event', ''],
      ['Provinsi', ''],
      ['Kabupaten_Kota', ''],
      ['Lokasi', ''],
      ['Venue', ''],
      ['Tanggal', ''],
      ['Tanggal_Mulai', ''],
      ['Tanggal_Selesai', ''],
      ['Status', 'Persiapan'],
      ['Jenjang_Aktif', 'SMP/MTs,SMA/SMK/MA'],
      ['Jumlah_Juri', 3],
      ['Mode_Penilaian', 'TOMBOL'],
      ['Durasi_Target_Detik', 480],
      ['Status_Validasi_Nilai', 'BELUM'],
      ['Freeze_Klasemen', 'FALSE'],
      ['Metode_Input_Nilai', 'DIGITAL'],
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
    headers: EVENT_JURI_HEADERS,
    rows: []
  },
  {
    name: 'Peserta',
    headers: EVENT_PARTICIPANT_HEADERS,
    rows: []
  },
  {
    name: 'Aspek_Penilaian',
    headers: SCORING_ASPECT_HEADERS,
    rows: []
  },
  {
    name: 'Rubrik_Aba_Aba',
    headers: SCORING_RUBRIC_HEADERS,
    rows: []
  },
  {
    name: 'Waktu_Penalti',
    headers: EVENT_PENALTY_HEADERS,
    rows: []
  },
  {
    name: 'Kejuaraan',
    headers: ['Kode_Juara', 'Nama_Kategori', 'Jenjang', 'Basis_Hitung', 'Jumlah_Pemenang', 'Urutan_MC', 'Pemetaan_Nilai_JSON', 'Perlakuan_Penalti', 'Prioritas_Tie_Breaker_JSON', 'Nilai_Manual_JSON', 'Aturan_Seri_Akhir'],
    rows: []
  },
  {
    name: 'Timer_Lapangan',
    headers: TIMER_LAPANGAN_HEADERS,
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
  assertRoleActionAccess_(action, payload);
  assertOrganizerEventAccess_(action, payload);
  switch (action) {
    case 'ping':
      return jsonResponse_(true, { status: 'aktif', waktu: new Date().toISOString() }, null);
    case 'listEvents':
      return handleListEvents_(payload);
    case 'listMyEvents':
      return handleListMyEvents_(payload);
    case 'listOrganizerAccounts':
      return handleListOrganizerAccounts_(payload);
    case 'login':
      return handleLogin_(payload);
    case 'logout':
      return handleLogout_(payload);
    case 'getDataState':
      return handleGetDataState_(payload);
    case 'getPublicLiveScore':
      return handleGetPublicLiveScore_(payload);
    case 'createEvent':
      return handleCreateEvent_(payload);
    case 'updateOverview':
      return handleUpdateOverview_(payload);
    case 'uploadFile':
      return handleUploadFile_(payload);
    case 'saveParticipants':
      return handleSaveParticipants_(payload);
    case 'drawParticipants':
      return handleDrawParticipants_(payload);
    case 'saveOrganizerAccounts':
      return handleSaveOrganizerAccounts_(payload);
    case 'saveJuriAccounts':
      return handleSaveJuriAccounts_(payload);
    case 'saveScoringForm':
      return handleSaveScoringForm_(payload);
    case 'copyScoringTemplate':
      return handleCopyScoringTemplate_(payload);
    case 'saveChampionship':
      return handleSaveChampionship_(payload);
    case 'exportResultsWorkbook':
      return handleExportResultsWorkbook_(payload);
    case 'backupEventDatabase':
      return handleBackupEventDatabase_(payload);
    case 'submitJuriScores':
      return handleSubmitJuriScores_(payload);
    case 'unlockJuriSubmission':
      return handleUnlockJuriSubmission_(payload);
    case 'claimRekapInput':
      return handleClaimRekapInput_(payload);
    case 'releaseRekapInput':
      return handleReleaseRekapInput_(payload);
    case 'saveManualScores':
      return handleSaveManualScores_(payload);
    case 'saveTimerLapangan':
      return handleSaveTimerLapangan_(payload);
    case 'setScoringMethod':
      return handleSetScoringMethod_(payload);
    case 'validateFinalTeam':
      return handleValidateFinalTeam_(payload);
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

function sha256Hex_(value) {
  var digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(value == null ? '' : value),
    Utilities.Charset.UTF_8
  );
  return digest.map(function (b) {
    var v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? '0' + v : v;
  }).join('');
}

function getPinPepper_() {
  var pepper = String(PropertiesService.getScriptProperties().getProperty('PIN_PEPPER') || '');
  if (!pepper) throw new Error('PIN_PEPPER belum dikonfigurasi. Jalankan setupPinPepper() sekali dari editor GAS.');
  return pepper;
}

function pbkdf2PinHex_(pin, salt, iterations) {
  var password = String(pin == null ? '' : pin).trim() + '\u0000' + getPinPepper_();
  var key = Utilities.newBlob(password).getBytes(); // kunci HARUS byte[] karena pesan juga byte[]
  var block = Utilities.newBlob(String(salt) + '\u0000\u0000\u0000\u0001').getBytes();
  var u = Utilities.computeHmacSha256Signature(block, key);
  var derived = u.map(function (byte) { return byte < 0 ? byte + 256 : byte; });
  for (var round = 1; round < iterations; round++) {
    u = Utilities.computeHmacSha256Signature(u, key);
    for (var i = 0; i < derived.length; i++) {
      derived[i] ^= u[i] < 0 ? u[i] + 256 : u[i];
    }
  }
  return derived.map(function (byte) {
    var hex = byte.toString(16);
    return hex.length === 1 ? '0' + hex : hex;
  }).join('');
}

function hashPin_(pin) {
  var salt = Utilities.getUuid().replace(/-/g, '');
  var digest = pbkdf2PinHex_(pin, salt, PIN_HASH_ITERATIONS);
  return PIN_HASH_PREFIX + PIN_HASH_ITERATIONS + '$' + salt + '$' + digest;
}

function isStoredPinHash_(value) {
  var hash = String(value || '').trim();
  return /^[a-f0-9]{64}$/i.test(hash) ||
    /^pbkdf2-sha256\$\d+\$[a-f0-9]{32}\$[a-f0-9]{64}$/i.test(hash);
}

function constantTimeEquals_(left, right) {
  var a = String(left == null ? '' : left);
  var b = String(right == null ? '' : right);
  var difference = a.length ^ b.length;
  var length = Math.max(a.length, b.length);
  for (var i = 0; i < length; i++) {
    difference |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return difference === 0;
}

function verifyPin_(pin, storedHash) {
  var hash = String(storedHash || '').trim();
  var match = /^pbkdf2-sha256\$(\d+)\$([a-f0-9]{32})\$([a-f0-9]{64})$/i.exec(hash);
  if (match) {
    var iterations = Number(match[1]);
    if (iterations < 1000 || iterations > PIN_HASH_MAX_ITERATIONS) return false;
    return constantTimeEquals_(pbkdf2PinHex_(pin, match[2], iterations), match[3].toLowerCase());
  }
  if (/^[a-f0-9]{64}$/i.test(hash)) {
    return constantTimeEquals_(sha256Hex_(String(pin == null ? '' : pin).trim()), hash.toLowerCase());
  }
  return false;
}

function needsPinHashUpgrade_(storedHash) {
  return /^[a-f0-9]{64}$/i.test(String(storedHash || '').trim());
}

function setupPinPepper() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('PIN_PEPPER')) {
    throw new Error('PIN_PEPPER sudah ada. Jangan menggantinya karena hash PIN yang tersimpan akan tidak cocok.');
  }
  props.setProperty('PIN_PEPPER', Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, ''));
  Logger.log('PIN_PEPPER berhasil dibuat di Script Properties. Jangan simpan di spreadsheet atau frontend.');
  return { configured: true };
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
  if (session.peran === 'PENYELENGGARA') {
    assertEventOwner_(session, reqKode);
    return reqKode;
  }
  if (session.peran !== 'JURI' && session.peran !== 'STOPWATCH') throw new Error('Akses event ditolak.');
  if (String(session.kodeEvent || '').trim().toUpperCase() !== reqKode.toUpperCase()) {
    throw new Error('Akses ditolak.');
  }
  return reqKode;
}

function assertEventOwner_(session, kodeEvent) {
  if (!session || session.peran !== 'PENYELENGGARA') return;
  var meta = findEventMeta_(kodeEvent);
  if (!meta || !meta.pemilikUsername ||
      meta.pemilikUsername.toLowerCase() !== String(session.username || '').trim().toLowerCase()) {
    throw new Error('Akses ditolak: event ini bukan milik akun Anda.');
  }
}

function assertOrganizerEventAccess_(action, payload) {
  if (EVENT_SCOPED_ACTIONS.indexOf(action) === -1) return;
  var session = requireAuth_(payload);
  if (session.peran !== 'PENYELENGGARA') return;
  var eventCodes = action === 'copyScoringTemplate'
    ? [payload.sourceKodeEvent, payload.targetKodeEvent]
    : [payload.kodeEvent || payload.eventCode];
  if (eventCodes.some(function (code) { return !String(code || '').trim(); })) {
    throw new Error('Parameter kodeEvent wajib diisi.');
  }
  eventCodes.forEach(function (code) {
    assertEventOwner_(session, code);
  });
}

function assertRoleActionAccess_(action, payload) {
  if (['login', 'logout', 'ping', 'listEvents', 'listMyEvents', 'listOrganizerAccounts',
      'getPublicLiveScore'].indexOf(action) !== -1) return;
  var token = String((payload && payload.token) || '').trim();
  if (!token) return;
  var session = requireAuth_(payload);
  if (session.peran === 'SUPERADMIN' || session.peran === 'PENYELENGGARA') return;
  var tasks = parseJuriTasks_(session.tugas);
  if (session.peran === 'JURI') {
    var allowed = action === 'getDataState' ||
      (action === 'submitJuriScores' && tasks.some(function (task) {
        return ['PBB_DANTON', 'VARIASI_FORMASI', 'KOSTUM'].indexOf(task) !== -1;
      })) ||
      ((action === 'claimRekapInput' || action === 'releaseRekapInput') &&
        tasks.some(function (task) {
          return ['PBB_DANTON', 'VARIASI_FORMASI', 'KOSTUM'].indexOf(task) !== -1;
        })) ||
      (action === 'saveTimerLapangan' && tasks.indexOf('PENGURANGAN') !== -1);
    if (!allowed) throw new Error('Akses ditolak.');
    return;
  }
  if (session.peran === 'STOPWATCH' &&
      (action === 'getDataState' || action === 'saveTimerLapangan')) return;
  throw new Error('Akses ditolak.');
}

/* ==================== HELPER SPREADSHEET & EVENT ==================== */

function openMasterSpreadsheet_() {
  var cfg = getScriptConfig_();
  if (!cfg.MASTER_INDEX_ID) {
    throw new Error('MASTER_INDEX_ID belum dikonfigurasi pada Script Properties.');
  }
  return SpreadsheetApp.openById(cfg.MASTER_INDEX_ID);
}

function openMasterSheet_() {
  var ss = openMasterSpreadsheet_();
  var sheet = ss.getSheetByName('MASTER_INDEX_EVENT') || ss.getSheets()[0];
  ensureMasterHeaders_(sheet);
  return sheet;
}

function ensureOrganizerAccountSheet_(masterSs) {
  var sheet = masterSs.getSheetByName('Akun_Penyelenggara');
  if (!sheet) {
    sheet = masterSs.insertSheet('Akun_Penyelenggara');
    sheet.getRange(1, 1, 1, ORGANIZER_HEADERS.length).setValues([ORGANIZER_HEADERS]);
    sheet.setFrozenRows(1);
    return sheet;
  }

  var width = sheet.getLastColumn();
  var headers = width
    ? sheet.getRange(1, 1, 1, width).getValues()[0].map(function (value) {
      return String(value == null ? '' : value).trim();
    })
    : [];
  var known = Object.create(null);
  headers.forEach(function (value) {
    var key = masterHeaderKey_(value);
    if (key) known[key] = true;
  });
  var missing = ORGANIZER_HEADERS.filter(function (name) {
    return !known[masterHeaderKey_(name)];
  });
  if (missing.length) {
    sheet.getRange(1, width + 1, 1, missing.length).setValues([missing]);
  }
  if (sheet.getFrozenRows && sheet.getFrozenRows() < 1) sheet.setFrozenRows(1);
  return sheet;
}

function organizerHeaderMap_(sheet) {
  var width = sheet.getLastColumn();
  var headers = width
    ? sheet.getRange(1, 1, 1, width).getValues()[0].map(function (value) {
      return String(value == null ? '' : value).trim();
    })
    : [];
  var columns = Object.create(null);
  headers.forEach(function (name, index) {
    var key = masterHeaderKey_(name);
    if (key && !Object.prototype.hasOwnProperty.call(columns, key)) columns[key] = index;
  });
  var missing = ORGANIZER_HEADERS.filter(function (name) {
    return !Object.prototype.hasOwnProperty.call(columns, masterHeaderKey_(name));
  });
  if (missing.length) throw new Error('Header Akun_Penyelenggara tidak lengkap: ' + missing.join(', '));
  return { columns: columns, width: headers.length };
}

function findOrganizerAccount_(username) {
  var target = String(username || '').trim().toLowerCase();
  if (!target) return null;
  var sheet = ensureOrganizerAccountSheet_(openMasterSpreadsheet_());
  var header = organizerHeaderMap_(sheet);
  var rows = sheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    var row = rows[i];
    if (String(row[header.columns.username] || '').trim().toLowerCase() !== target) continue;
    return {
      rowIndex: i + 1,
      username: String(row[header.columns.username] || '').trim(),
      nama: String(row[header.columns.nama] || '').trim(),
      pinHash: String(row[header.columns.pin_hash] || '').trim(),
      status: String(row[header.columns.status] || 'Aktif').trim(),
      dibuat: row[header.columns.dibuat] || ''
    };
  }
  return null;
}

function masterHeaderKey_(value) {
  return String(value == null ? '' : value).trim().toLowerCase();
}

function ensureMasterHeaders_(sheet) {
  var lastColumn = sheet.getLastColumn();
  var headers = lastColumn
    ? sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map(function (value) {
      return String(value == null ? '' : value).trim();
    })
    : [];
  var hasHeader = headers.some(function (value) { return value !== ''; });

  if (!hasHeader) {
    headers = MASTER_HEADERS.slice();
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  } else {
    var known = Object.create(null);
    headers.forEach(function (value) {
      var key = masterHeaderKey_(value);
      if (key) known[key] = true;
    });
    var missing = MASTER_HEADERS.filter(function (name) {
      return !known[masterHeaderKey_(name)];
    });
    if (missing.length) {
      sheet.getRange(1, lastColumn + 1, 1, missing.length).setValues([missing]);
      headers = headers.concat(missing);
    }
  }

  if (sheet.getFrozenRows && sheet.getFrozenRows() < 1) sheet.setFrozenRows(1);
  return masterHeaderMap_(sheet);
}

function masterHeaderMap_(sheet) {
  var width = sheet.getLastColumn();
  var headers = width
    ? sheet.getRange(1, 1, 1, width).getValues()[0].map(function (value) {
      return String(value == null ? '' : value).trim();
    })
    : [];
  var columns = Object.create(null);
  headers.forEach(function (name, index) {
    var key = masterHeaderKey_(name);
    if (key && !Object.prototype.hasOwnProperty.call(columns, key)) columns[key] = index;
  });
  var missingRequired = MASTER_HEADERS.filter(function (name) {
    return !Object.prototype.hasOwnProperty.call(columns, masterHeaderKey_(name));
  });
  if (missingRequired.length) {
    throw new Error('Header MASTER_INDEX_EVENT tidak lengkap. Jalankan setupTemplateDatabase(): ' + missingRequired.join(', '));
  }
  return { headers: headers, columns: columns, width: headers.length };
}

function masterRowValue_(row, columns, name) {
  var index = columns[masterHeaderKey_(name)];
  return index == null ? '' : row[index];
}

function findEventMeta_(kodeEvent) {
  var target = String(kodeEvent || '').trim().toUpperCase();
  var sheet = openMasterSheet_();
  var header = masterHeaderMap_(sheet);
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    var row = values[i];
    if (String(masterRowValue_(row, header.columns, 'Kode_Event') || '').trim().toUpperCase() === target) {
      var tanggal = masterRowValue_(row, header.columns, 'Tanggal');
      return {
        rowIndex: i + 1,
        kodeEvent: String(masterRowValue_(row, header.columns, 'Kode_Event') || '').trim(),
        namaEvent: String(masterRowValue_(row, header.columns, 'Nama_Event') || '').trim(),
        penanggungjawab: String(masterRowValue_(row, header.columns, 'Penanggungjawab_Event') || '').trim(),
        instansi: String(masterRowValue_(row, header.columns, 'Instansi_Penyelenggara_Event') || '').trim(),
        tanggal: tanggal instanceof Date ? Utilities.formatDate(tanggal, Session.getScriptTimeZone(), 'yyyy-MM-dd') : String(tanggal || ''),
        status: String(masterRowValue_(row, header.columns, 'Status') || '').trim(),
        pemilikUsername: String(masterRowValue_(row, header.columns, 'Pemilik_Username') || '').trim(),
        spreadsheetId: String(masterRowValue_(row, header.columns, 'Spreadsheet_ID_Event') || '').trim(),
        folderId: String(masterRowValue_(row, header.columns, 'Folder_ID_Event') || '').trim()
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

function eventHeaderMap_(sheet) {
  var tab = readTabRaw_(sheet);
  var columns = Object.create(null);
  tab.headers.forEach(function (value, index) {
    var key = String(value == null ? '' : value).trim().toLowerCase();
    if (key && !Object.prototype.hasOwnProperty.call(columns, key)) columns[key] = index;
  });
  return { headers: tab.headers, columns: columns };
}

function ensureEventRoleColumns_(ss) {
  Object.keys(EVENT_ROLE_HEADERS).forEach(function (sheetName) {
    var sheet = ss.getSheetByName(sheetName);
    if (!sheet) return;
    var map = eventHeaderMap_(sheet);
    var missing = EVENT_ROLE_HEADERS[sheetName].filter(function (name) {
      return !Object.prototype.hasOwnProperty.call(map.columns, name.toLowerCase());
    });
    if (missing.length) {
      sheet.getRange(1, map.headers.length + 1, 1, missing.length).setValues([missing]);
    }
  });
}

function eventColumn_(headerMap, name) {
  var index = headerMap.columns[String(name || '').trim().toLowerCase()];
  return index === undefined ? -1 : index;
}

function parseJuriTasks_(value) {
  var values = parseAspekTugas_(value);
  var seen = Object.create(null);
  return values.map(function (task) { return String(task || '').trim().toUpperCase(); })
    .filter(function (task) {
      if (JURI_TASKS.indexOf(task) === -1 || seen[task]) return false;
      seen[task] = true;
      return true;
    });
}

function juriTaskMatchesAspect_(task, aspectValue) {
  var aspectKey = String(aspectValue || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  var aliases = JURI_TASK_ASPECT_ALIASES[task] || [task];
  return aliases.some(function (alias) {
    return String(alias).toUpperCase().replace(/[^A-Z0-9]/g, '') === aspectKey;
  });
}

function juriTaskAspects_(ss, jenjang, tasks, legacyAspects) {
  var allowed = Object.create(null);
  var assigned = Object.create(null);
  (legacyAspects || []).forEach(function (code) { assigned[String(code || '').trim()] = true; });
  var aspectRows = readTabRaw_(ss.getSheetByName('Aspek_Penilaian')).rows;
  aspectRows.forEach(function (row) {
    var code = String(row[0] || '').trim();
    var rowName = String(row[1] || '').trim().toUpperCase();
    var rowJenjang = String(row[3] || '').trim();
    if (!code || (rowJenjang && rowJenjang !== jenjang)) return;
    var taskMatch = tasks.filter(function (task) {
      return ['PBB_DANTON', 'VARIASI_FORMASI', 'KOSTUM'].indexOf(task) !== -1;
    }).some(function (task) {
      return juriTaskMatchesAspect_(task, code) || juriTaskMatchesAspect_(task, rowName);
    });
    if (assigned[code] || taskMatch) allowed[code] = true;
  });
  return Object.keys(allowed);
}

function overviewCellValue_(value) {
  if (value instanceof Date) {
    return Utilities.formatDate(value, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  return value;
}

function parseOverviewRaw_(ss) {
  var sheet = ss.getSheetByName('Overview');
  var tab = readTabRaw_(sheet);
  var map = {};
  tab.rows.forEach(function (r) {
    var k = String(r[0] || '').trim();
    if (k) map[k] = overviewCellValue_(r[1]);
  });
  return map;
}

function sanitizeOverview_(overviewMap) {
  var clean = {};
  Object.keys(overviewMap).forEach(function (k) {
    if (/pin|hash|token/i.test(k)) return;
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

function finalTeamLockKey_(jenjang, noTampil) {
  return 'FINAL_TIM|' + String(jenjang || '').trim() + '|' + String(noTampil || '').trim();
}

function getFinalizedTeams_(ss) {
  var sheet = ss.getSheetByName('Audit_Log');
  if (!sheet) return [];
  var states = Object.create(null);
  readTabRaw_(sheet).rows.forEach(function (row) {
    var action = String(row[3] || '').trim();
    if (action !== 'VALIDASI_FINAL_TIM' && action !== 'BATAL_VALIDASI_FINAL_TIM') return;
    var fields = String(row[5] || '').split('|');
    if (fields.length < 3 || fields[0] !== 'FINAL_TIM') return;
    var key = finalTeamLockKey_(fields[1], fields[2]);
    states[key] = {
      jenjang: fields[1],
      noTampil: fields[2],
      finalized: action === 'VALIDASI_FINAL_TIM',
      username: String(row[1] || ''),
      waktu: String(row[0] || '')
    };
  });
  return Object.keys(states).map(function (key) { return states[key]; })
    .filter(function (entry) { return entry.finalized; });
}

function isTeamFinalized_(ss, jenjang, noTampil) {
  var key = finalTeamLockKey_(jenjang, noTampil);
  return getFinalizedTeams_(ss).some(function (entry) {
    return finalTeamLockKey_(entry.jenjang, entry.noTampil) === key;
  });
}

function getParticipant_(ss, jenjang, noTampil) {
  var tab = readTabRaw_(ss.getSheetByName('Peserta'));
  var reguIdx = tab.headers.map(function (header) {
    return String(header || '').trim().toLowerCase();
  }).indexOf('regu');
  var rows = tab.rows;
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][0] || '').trim() === String(noTampil || '').trim() &&
        String(rows[i][1] || '').trim() === String(jenjang || '').trim()) {
      return {
        row: rows[i],
        noTampil: String(rows[i][0] || '').trim(),
        jenjang: String(rows[i][1] || '').trim(),
        namaTim: String(rows[i][2] || '').trim(),
        sekolah: String(rows[i][3] || '').trim(),
        regu: reguIdx < 0 ? '' : String(rows[i][reguIdx] || '').trim()
      };
    }
  }
  return null;
}

function getParticipantByTeamTabName_(ss, tabName) {
  var rows = readTabRaw_(ss.getSheetByName('Peserta')).rows;
  for (var i = 0; i < rows.length; i++) {
    if (teamSheetName_(rows[i][1], rows[i][0]) === String(tabName || '').trim()) {
      return getParticipant_(ss, rows[i][1], rows[i][0]);
    }
  }
  return null;
}

function juryCountForGrade_(overview, jenjang) {
  var byGrade = Number(overview['Jumlah_Juri_' + scoringGradeKey_(jenjang)]);
  var general = Number(overview.Jumlah_Juri);
  return Math.max(1, Math.floor(byGrade || general || 3));
}

function softClaimCacheKey_(kodeEvent, jenjang, noTampil, juriSlot) {
  return 'claim:' + sha256Hex_([
    String(kodeEvent || '').trim().toUpperCase(),
    String(jenjang || '').trim(),
    String(noTampil || '').trim(),
    String(juriSlot || '')
  ].join('|'));
}

function getActiveSoftClaim_(kodeEvent, jenjang, noTampil, juriSlot) {
  var cache = CacheService.getScriptCache();
  var key = softClaimCacheKey_(kodeEvent, jenjang, noTampil, juriSlot);
  var raw = cache.get(key);
  if (!raw) return null;
  try {
    var claim = JSON.parse(raw);
    if (!claim || Number(claim.expiresAt) <= Date.now()) {
      cache.remove(key);
      return null;
    }
    return claim;
  } catch (error) {
    cache.remove(key);
    return null;
  }
}

function getSoftClaims_(ss, kodeEvent, overview) {
  var participants = readTabRaw_(ss.getSheetByName('Peserta')).rows;
  var keys = [];
  var keyDetails = Object.create(null);
  participants.forEach(function (row) {
    var noTampil = String(row[0] || '').trim();
    var jenjang = String(row[1] || '').trim();
    if (!noTampil || !jenjang) return;
    var count = juryCountForGrade_(overview, jenjang);
    for (var slot = 1; slot <= count; slot++) {
      var key = softClaimCacheKey_(kodeEvent, jenjang, noTampil, slot);
      keys.push(key);
      keyDetails[key] = { jenjang: jenjang, noTampil: noTampil, juriSlot: slot };
    }
  });
  if (!keys.length) return [];
  var claims = Object.create(null);
  var cache = CacheService.getScriptCache();
  for (var start = 0; start < keys.length; start += 100) {
    Object.assign(claims, cache.getAll(keys.slice(start, start + 100)));
  }
  return keys.map(function (key) {
    var raw = claims[key];
    if (!raw) return null;
    try {
      var claim = JSON.parse(raw);
      if (!claim || Number(claim.expiresAt) <= Date.now()) return null;
      return Object.assign({}, keyDetails[key], {
        username: String(claim.username || ''),
        nama: String(claim.nama || ''),
        peran: String(claim.peran || ''),
        expiresAt: Number(claim.expiresAt)
      });
    } catch (error) {
      return null;
    }
  }).filter(Boolean);
}

function invalidatePublicCache_(kodeEvent) {
  if (!kodeEvent) return;
  try {
    CacheService.getScriptCache().remove('pub_ev:' + String(kodeEvent).trim().toUpperCase());
  } catch (e) { }
}

function appendAuditRow_(ss, username, peran, aksi, alasan, detail) {
  var sheet = ss.getSheetByName('Audit_Log');
  if (!sheet) throw new Error('Tab Audit_Log tidak ditemukan.');
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, 6).setValues([['Waktu', 'Username', 'Peran', 'Aksi', 'Alasan', 'Nilai_Lama_Baru']]);
  }
  var nextRow = sheet.getLastRow() + 1;
  var row = [[new Date().toISOString(), String(username || ''), String(peran || ''), String(aksi || ''), String(alasan || ''), String(detail || '')]];
  sheet.getRange(nextRow, 1, 1, 6).setValues(row);
}

/* ==================== AUTENTIKASI (3 PERAN SPEC) ==================== */

function loginFailureCacheKey_(username, kodeEvent) {
  var identity = String(username || '').trim().toLowerCase() + '\u001f' +
    String(kodeEvent || '').trim().toUpperCase();
  return 'login_fail:' + sha256Hex_(identity);
}

function isLoginLocked_(cacheKey) {
  return CacheService.getScriptCache().get(cacheKey) === 'LOCKED';
}

function auditLoginFailure_(ss, username) {
  if (!ss) return;
  try {
    appendAuditRow_(ss, username, 'TIDAK_LOGIN', 'LOGIN_GAGAL', '', 'Kredensial tidak valid atau percobaan dikunci.');
  } catch (error) {
    Logger.log('Gagal mencatat percobaan login untuk "' + String(username || '') + '": ' + error.message);
  }
}

function openEventForLoginAudit_(kodeEvent) {
  if (!String(kodeEvent || '').trim() || String(kodeEvent).trim().toUpperCase() === 'PUSAT') return null;
  try {
    return openEventSpreadsheet_(kodeEvent);
  } catch (error) {
    Logger.log('Tidak dapat membuka event untuk audit login: ' + error.message);
    return null;
  }
}

function recordLoginFailure_(username, kodeEvent, ss) {
  var cacheKey = loginFailureCacheKey_(username, kodeEvent);
  withScriptLock_(function () {
    var cache = CacheService.getScriptCache();
    var current = cache.get(cacheKey);
    var failures = current === 'LOCKED' ? LOGIN_FAILURE_LIMIT : Number(current) || 0;
    failures++;
    cache.put(
      cacheKey,
      failures >= LOGIN_FAILURE_LIMIT ? 'LOCKED' : String(failures),
      failures >= LOGIN_FAILURE_LIMIT ? LOGIN_LOCKOUT_SEC : LOGIN_FAILURE_WINDOW_SEC
    );
  });
  auditLoginFailure_(ss, username);
}

function clearLoginFailures_(cacheKey) {
  withScriptLock_(function () {
    CacheService.getScriptCache().remove(cacheKey);
  });
}

function handleLogin_(payload) {
  var kodeEvent = String((payload && payload.kodeEvent) || '').trim();
  var username = String((payload && payload.username) || '').trim();
  var pin = String((payload && payload.pin) || '').trim();
  var failureKey = loginFailureCacheKey_(username, kodeEvent);

  if (isLoginLocked_(failureKey)) {
    var lockedEvent = openEventForLoginAudit_(kodeEvent);
    auditLoginFailure_(lockedEvent && lockedEvent.ss, username);
    return jsonResponse_(false, null, LOGIN_FAILURE_MESSAGE);
  }

  var cfg = getScriptConfig_();

  // 1. Cek Super Admin Pusat (lintas event)
  if (
    cfg.SUPERADMIN_USER &&
    cfg.SUPERADMIN_PIN_HASH &&
    username.toLowerCase() === cfg.SUPERADMIN_USER.toLowerCase() &&
    verifyPin_(pin, cfg.SUPERADMIN_PIN_HASH)
  ) {
    clearLoginFailures_(failureKey);
    upgradeSuperAdminPinHash_(cfg.SUPERADMIN_PIN_HASH, pin);
    var saSession = {
      peran: 'SUPERADMIN',
      username: cfg.SUPERADMIN_USER,
      nama: 'Super Admin',
      issuedAt: Date.now()
    };
    var saToken = saveSession_(saSession);
    return jsonResponse_(true, {
      peran: 'SUPERADMIN',
      nama: saSession.nama,
      username: saSession.username,
      token: saToken
    }, null);
  }

  if (cfg.SUPERADMIN_USER && username.toLowerCase() === cfg.SUPERADMIN_USER.toLowerCase()) {
    var failedSuperAdminEvent = openEventForLoginAudit_(kodeEvent);
    recordLoginFailure_(username, kodeEvent, failedSuperAdminEvent && failedSuperAdminEvent.ss);
    return jsonResponse_(false, null, LOGIN_FAILURE_MESSAGE);
  }

  if (!username || !pin) {
    var incompleteEvent = openEventForLoginAudit_(kodeEvent);
    recordLoginFailure_(username, kodeEvent, incompleteEvent && incompleteEvent.ss);
    return jsonResponse_(false, null, LOGIN_FAILURE_MESSAGE);
  }

  // 2. Penyelenggara bersifat global dan tidak memakai Kode Event.
  var organizer = null;
  try {
    organizer = findOrganizerAccount_(username);
  } catch (organizerLookupError) {
    Logger.log('Lookup akun Penyelenggara gagal: ' + organizerLookupError.message);
  }
  if (organizer && String(organizer.status || 'Aktif').trim().toUpperCase() !== 'NONAKTIF' &&
      organizer.pinHash && verifyPin_(pin, organizer.pinHash)) {
    clearLoginFailures_(failureKey);
    upgradeGlobalOrganizerPinHash_(organizer, pin);
    var organizerSession = {
      peran: 'PENYELENGGARA',
      username: organizer.username,
      nama: organizer.nama || 'Penyelenggara',
      issuedAt: Date.now()
    };
    return jsonResponse_(true, Object.assign({}, organizerSession, {
      token: saveSession_(organizerSession)
    }), null);
  }

  if (organizer) {
    var failedOrganizerEvent = openEventForLoginAudit_(kodeEvent);
    recordLoginFailure_(username, kodeEvent, failedOrganizerEvent && failedOrganizerEvent.ss);
    return jsonResponse_(false, null, LOGIN_FAILURE_MESSAGE);
  }

  // 3. Kode Event hanya diperlukan untuk login Juri.
  if (!kodeEvent || kodeEvent.toUpperCase() === 'PUSAT') {
    var noEvent = openEventForLoginAudit_(kodeEvent);
    recordLoginFailure_(username, kodeEvent, noEvent && noEvent.ss);
    return jsonResponse_(false, null, LOGIN_FAILURE_MESSAGE);
  }

  var opened;
  try {
    opened = openEventSpreadsheet_(kodeEvent);
  } catch (error) {
    Logger.log('Login gagal membuka event "' + kodeEvent + '": ' + error.message);
    recordLoginFailure_(username, kodeEvent, null);
    return jsonResponse_(false, null, LOGIN_FAILURE_MESSAGE);
  }
  var ov = parseOverviewRaw_(opened.ss);

  // 4. Akun Juri dan Stopwatch tetap diverifikasi di spreadsheet event.
  var juriTab = readTabRaw_(opened.ss.getSheetByName('Daftar_Juri'));
  var juryHeader = eventHeaderMap_(opened.ss.getSheetByName('Daftar_Juri'));
  for (var j = 0; j < juriTab.rows.length; j++) {
    var jr = juriTab.rows[j];
    var jUser = String(jr[eventColumn_(juryHeader, 'Username')] || '').trim();
    var jHash = String(jr[eventColumn_(juryHeader, 'PIN_Hash')] || '').trim();
    var jStatus = String(jr[eventColumn_(juryHeader, 'Status')] || 'Aktif').trim().toUpperCase();
    if (jUser && jHash && jStatus !== 'NONAKTIF' &&
        jUser.toLowerCase() === username.toLowerCase() && verifyPin_(pin, jHash)) {
      clearLoginFailures_(failureKey);
      upgradeJuriPinHash_(opened.ss, jUser, jHash, pin);
      var accountType = String(jr[eventColumn_(juryHeader, 'Jenis_Akun')] || 'JURI').trim().toUpperCase();
      if (accountType !== 'JURI' && accountType !== 'STOPWATCH') continue;
      var jSlot = Number(jr[eventColumn_(juryHeader, 'No_Juri')]) || (j + 1);
      var assignedJenjang = String(jr[eventColumn_(juryHeader, 'Jenjang_Tugas')] || '').trim();
      var declaredTasks = parseJuriTasks_(jr[eventColumn_(juryHeader, 'Tugas')]);
      var legacyAspects = parseAspekTugas_(jr[eventColumn_(juryHeader, 'Aspek_Tugas')]);
      if (accountType === 'JURI' && !declaredTasks.length && legacyAspects.length) {
        declaredTasks = ['PBB_DANTON', 'VARIASI_FORMASI', 'KOSTUM'];
      }
      if (accountType === 'JURI' && !declaredTasks.length) continue;
      var assignedAspects = accountType === 'JURI'
        ? juriTaskAspects_(opened.ss, assignedJenjang, declaredTasks, legacyAspects)
        : [];
      var jSession = {
        peran: accountType,
        kodeEvent: opened.meta.kodeEvent,
        username: jUser,
        nama: String(jr[1] || ('Juri ' + jSlot)),
        juriSlot: accountType === 'JURI' ? jSlot : null,
        jenjangTugas: assignedJenjang,
        tugas: declaredTasks,
        aspekTugas: assignedAspects,
        issuedAt: Date.now()
      };
      return jsonResponse_(true, Object.assign({}, jSession, { token: saveSession_(jSession) }), null);
    }
  }

  recordLoginFailure_(username, kodeEvent, opened.ss);
  return jsonResponse_(false, null, LOGIN_FAILURE_MESSAGE);
}

function upgradeGlobalOrganizerPinHash_(account, pin) {
  if (!needsPinHashUpgrade_(account.pinHash)) return;
  var upgradedHash = hashPin_(pin);
  withScriptLock_(function () {
    var current = findOrganizerAccount_(account.username);
    if (!current || current.pinHash !== account.pinHash) return;
    var sheet = ensureOrganizerAccountSheet_(openMasterSpreadsheet_());
    var header = organizerHeaderMap_(sheet);
    sheet.getRange(current.rowIndex, header.columns.pin_hash + 1).setValue(upgradedHash);
  });
}

function upgradeSuperAdminPinHash_(expectedHash, pin) {
  if (!needsPinHashUpgrade_(expectedHash)) return;
  var upgradedHash = hashPin_(pin);
  withScriptLock_(function () {
    var props = PropertiesService.getScriptProperties();
    if (String(props.getProperty('SUPERADMIN_PIN_HASH') || '') === expectedHash) {
      props.setProperty('SUPERADMIN_PIN_HASH', upgradedHash);
    }
  });
}

function upgradeOrganizerPinHash_(ss, username, expectedHash, pin) {
  if (!needsPinHashUpgrade_(expectedHash)) return;
  var upgradedHash = hashPin_(pin);
  withScriptLock_(function () {
    var overview = parseOverviewRaw_(ss);
    var primaryUser = String(overview.Penyelenggara_Username || '').trim();
    if (primaryUser.toLowerCase() === String(username).toLowerCase() &&
        String(overview.Penyelenggara_PIN_Hash || '') === expectedHash) {
      upsertOverviewKeys_(ss.getSheetByName('Overview'), {
        Penyelenggara_PIN_Hash: upgradedHash
      });
      return;
    }

    var extras = JSON.parse(overview.Akun_Penyelenggara_JSON || '[]');
    var changed = false;
    extras.forEach(function (account) {
      if (account && String(account.username || '').toLowerCase() === String(username).toLowerCase() &&
          String(account.pinHash || '') === expectedHash) {
        account.pinHash = upgradedHash;
        changed = true;
      }
    });
    if (changed) {
      upsertOverviewKeys_(ss.getSheetByName('Overview'), {
        Akun_Penyelenggara_JSON: JSON.stringify(extras)
      });
    }
  });
}

function upgradeJuriPinHash_(ss, username, expectedHash, pin) {
  if (!needsPinHashUpgrade_(expectedHash)) return;
  var upgradedHash = hashPin_(pin);
  withScriptLock_(function () {
    var sheet = ss.getSheetByName('Daftar_Juri');
    ensureEventRoleColumns_(ss);
    var header = eventHeaderMap_(sheet);
    var usernameColumn = eventColumn_(header, 'Username');
    var hashColumn = eventColumn_(header, 'PIN_Hash');
    var data = readTabRaw_(sheet);
    for (var rowIndex = 0; rowIndex < data.rows.length; rowIndex++) {
      var row = data.rows[rowIndex];
      if (String(row[usernameColumn] || '').trim().toLowerCase() === String(username).toLowerCase() &&
          String(row[hashColumn] || '') === expectedHash) {
        sheet.getRange(rowIndex + 2, hashColumn + 1).setValue(upgradedHash);
        return;
      }
    }
  });
}

function handleLogout_(payload) {
  var token = String((payload && payload.token) || '').trim();
  if (token) CacheService.getScriptCache().remove('sess:' + token);
  return jsonResponse_(true, { loggedOut: true }, null);
}

/* ==================== LIST EVENTS & CREATE EVENT ==================== */

function buildPublicEventDetail_(meta) {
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
  var pesertaHeader = eventHeaderMap_(ss.getSheetByName('Peserta'));
  var reguIdx = eventColumn_(pesertaHeader, 'Regu');
  var peserta = [];
  pesertaRows.forEach(function (r) {
    var no = String(r[0] || '').trim();
    if (!no) return;
    var st = String(r[6] || '').trim();
    var sudahTampil = Boolean(performedSet[no]) || st.toUpperCase() === 'SELESAI' || st.toUpperCase() === 'SUDAH TAMPIL';
    var sekolah = String(r[3] || '').trim();
    var regu = reguIdx < 0 ? '' : String(r[reguIdx] || '').trim();
    peserta.push({
      noTampil: no,
      jenjang: String(r[1] || '').trim(),
      namaTim: String(r[2] || '').trim(),
      asalSekolah: sekolah,
      regu: regu,
      namaTampil: sekolah + (regu ? ' (' + regu + ')' : ''),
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
    lokasi: String(ov.Lokasi || ''),
    tanggal: String(ov.Tanggal || meta.tanggal || ''),
    tingkatanEvent: String(ov.Tingkatan_Event || ''),
    provinsi: String(ov.Provinsi || ''),
    kabupatenKota: String(ov.Kabupaten_Kota || ''),
    tanggalMulai: String(ov.Tanggal_Mulai || ov.Tanggal || ''),
    tanggalSelesai: String(ov.Tanggal_Selesai || ''),
    jenjangAktif: String(ov.Jenjang_Aktif || ''),
    status: String(ov.Status || meta.status || 'Draft'),
    logoUrl: String(ov.Logo_URL || ''),
    pamfletUrl: String(ov.Pamflet_URL || ''),
    freeze: isFrozen,
    peserta: peserta,
    klasemen: klasemen
  };

  return detail;
}

function handleListEvents_(payload) {
  var sheet = openMasterSheet_();
  var header = masterHeaderMap_(sheet);
  var values = sheet.getDataRange().getValues();
  var events = [];
  var metas = [];
  for (var i = 1; i < values.length; i++) {
    var r = values[i];
    var kodeEvent = String(masterRowValue_(r, header.columns, 'Kode_Event') || '').trim();
    if (!kodeEvent) continue;
    var tanggal = masterRowValue_(r, header.columns, 'Tanggal');
    var meta = {
      kodeEvent: kodeEvent,
      namaEvent: String(masterRowValue_(r, header.columns, 'Nama_Event') || '').trim(),
      penanggungjawab: String(masterRowValue_(r, header.columns, 'Penanggungjawab_Event') || '').trim(),
      instansi: String(masterRowValue_(r, header.columns, 'Instansi_Penyelenggara_Event') || '').trim(),
      tanggal: tanggal instanceof Date ? Utilities.formatDate(tanggal, Session.getScriptTimeZone(), 'yyyy-MM-dd') : String(tanggal || ''),
      status: String(masterRowValue_(r, header.columns, 'Status') || '').trim(),
      tingkatanEvent: String(masterRowValue_(r, header.columns, 'Tingkatan_Event') || '').trim(),
      provinsi: String(masterRowValue_(r, header.columns, 'Provinsi') || '').trim(),
      kabupatenKota: String(masterRowValue_(r, header.columns, 'Kabupaten_Kota') || '').trim(),
      tanggalSelesai: masterRowValue_(r, header.columns, 'Tanggal_Selesai') instanceof Date
        ? Utilities.formatDate(masterRowValue_(r, header.columns, 'Tanggal_Selesai'), Session.getScriptTimeZone(), 'yyyy-MM-dd')
        : String(masterRowValue_(r, header.columns, 'Tanggal_Selesai') || ''),
      pamfletUrl: String(masterRowValue_(r, header.columns, 'Pamflet_URL') || ''),
      spreadsheetId: String(masterRowValue_(r, header.columns, 'Spreadsheet_ID_Event') || '').trim(),
      folderId: String(masterRowValue_(r, header.columns, 'Folder_ID_Event') || '').trim()
    };
    metas.push(meta);
    events.push({
      kodeEvent: meta.kodeEvent,
      namaEvent: meta.namaEvent,
      penanggungjawab: meta.penanggungjawab,
      instansi: meta.instansi,
      tanggal: meta.tanggal,
      status: meta.status,
      tingkatanEvent: meta.tingkatanEvent,
      provinsi: meta.provinsi,
      kabupatenKota: meta.kabupatenKota,
      tanggalSelesai: meta.tanggalSelesai,
      pamfletUrl: meta.pamfletUrl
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

function handleListMyEvents_(payload) {
  var session = requireAuth_(payload, ['SUPERADMIN', 'PENYELENGGARA']);
  var sheet = openMasterSheet_();
  var header = masterHeaderMap_(sheet);
  var values = sheet.getDataRange().getValues();
  var events = [];
  for (var i = 1; i < values.length; i++) {
    var row = values[i];
    var owner = String(masterRowValue_(row, header.columns, 'Pemilik_Username') || '').trim();
    if (session.peran !== 'SUPERADMIN' &&
        owner.toLowerCase() !== String(session.username || '').trim().toLowerCase()) continue;
    var kodeEvent = String(masterRowValue_(row, header.columns, 'Kode_Event') || '').trim();
    if (!kodeEvent) continue;
    var tanggal = masterRowValue_(row, header.columns, 'Tanggal');
    var selesai = masterRowValue_(row, header.columns, 'Tanggal_Selesai');
    events.push({
      kodeEvent: kodeEvent,
      namaEvent: String(masterRowValue_(row, header.columns, 'Nama_Event') || '').trim(),
      penanggungjawab: String(masterRowValue_(row, header.columns, 'Penanggungjawab_Event') || '').trim(),
      instansi: String(masterRowValue_(row, header.columns, 'Instansi_Penyelenggara_Event') || '').trim(),
      tanggal: tanggal instanceof Date ? Utilities.formatDate(tanggal, Session.getScriptTimeZone(), 'yyyy-MM-dd') : String(tanggal || ''),
      status: String(masterRowValue_(row, header.columns, 'Status') || '').trim(),
      tingkatanEvent: String(masterRowValue_(row, header.columns, 'Tingkatan_Event') || '').trim(),
      provinsi: String(masterRowValue_(row, header.columns, 'Provinsi') || '').trim(),
      kabupatenKota: String(masterRowValue_(row, header.columns, 'Kabupaten_Kota') || '').trim(),
      tanggalSelesai: selesai instanceof Date ? Utilities.formatDate(selesai, Session.getScriptTimeZone(), 'yyyy-MM-dd') : String(selesai || ''),
      pamfletUrl: String(masterRowValue_(row, header.columns, 'Pamflet_URL') || '')
    });
  }
  return jsonResponse_(true, { events: events }, null);
}

function organizerAccountsForAdmin_() {
  var masterSs = openMasterSpreadsheet_();
  var sheet = ensureOrganizerAccountSheet_(masterSs);
  var header = organizerHeaderMap_(sheet);
  var accounts = [];
  var master = openMasterSheet_();
  var masterHeader = masterHeaderMap_(master);
  var masterRows = master.getDataRange().getValues();
  var eventCounts = Object.create(null);
  masterRows.slice(1).forEach(function (row) {
    var owner = String(masterRowValue_(row, masterHeader.columns, 'Pemilik_Username') || '').trim().toLowerCase();
    if (owner) eventCounts[owner] = (eventCounts[owner] || 0) + 1;
  });
  sheet.getDataRange().getValues().slice(1).forEach(function (row) {
    var username = String(row[header.columns.username] || '').trim();
    if (!username) return;
    accounts.push({
      username: username,
      nama: String(row[header.columns.nama] || '').trim(),
      status: String(row[header.columns.status] || 'Aktif').trim() || 'Aktif',
      dibuat: row[header.columns.dibuat] || '',
      hasPin: Boolean(String(row[header.columns.pin_hash] || '').trim()),
      eventCount: eventCounts[username.toLowerCase()] || 0
    });
  });
  return accounts;
}

function globalOrganizerUsernameSet_() {
  var sheet = ensureOrganizerAccountSheet_(openMasterSpreadsheet_());
  var header = organizerHeaderMap_(sheet);
  var used = Object.create(null);
  sheet.getDataRange().getValues().slice(1).forEach(function (row) {
    var username = String(row[header.columns.username] || '').trim().toLowerCase();
    if (username) used[username] = true;
  });
  return used;
}

function eventJuriUsernameSet_() {
  var master = openMasterSheet_();
  var header = masterHeaderMap_(master);
  var used = Object.create(null);
  master.getDataRange().getValues().slice(1).forEach(function (row) {
    var spreadsheetId = String(masterRowValue_(row, header.columns, 'Spreadsheet_ID_Event') || '').trim();
    if (!spreadsheetId) return;
    var juriSheet = SpreadsheetApp.openById(spreadsheetId).getSheetByName('Daftar_Juri');
    if (!juriSheet) return;
    readTabRaw_(juriSheet).rows.forEach(function (juriRow) {
      var username = String(juriRow[2] || '').trim().toLowerCase();
      if (username) used[username] = true;
    });
  });
  return used;
}

function handleListOrganizerAccounts_(payload) {
  requireAuth_(payload, ['SUPERADMIN']);
  return jsonResponse_(true, { accounts: organizerAccountsForAdmin_() }, null);
}

function handleCreateEvent_(payload) {
  var session = requireAuth_(payload, ['SUPERADMIN', 'PENYELENGGARA']);
  var kodeEvent = String(payload.kodeEvent || '').trim();
  var namaEvent = String(payload.namaEvent || '').trim();
  var pj = String(payload.penanggungjawab || '').trim();
  var instansi = String(payload.instansi || '').trim();
  var tanggal = String(payload.tanggal || '').trim();
  var status = String(payload.status || 'Persiapan').trim();
  if (EVENT_STATUS_LIST.indexOf(status) === -1) {
    return jsonResponse_(false, null, 'Status event tidak dikenali.');
  }
  var venue = String(payload.venue || '').trim();
  var level = String(payload.tingkatanEvent || '').trim();
  var provinsi = String(payload.provinsi || '').trim();
  var kabupatenKota = String(payload.kabupatenKota || '').trim();
  var lokasi = String(payload.lokasi || '').trim();
  var tanggalMulai = String(payload.tanggalMulai || tanggal).trim();
  var tanggalSelesai = String(payload.tanggalSelesai || '').trim();
  var jenjangParts = normalizeJenjangList_(payload.jenjangAktif);
  var jenjangAktif = jenjangParts.length ? jenjangParts.join(',') : 'SMP/MTs,SMA/SMK/MA';
  var ownerUsername = session.peran === 'PENYELENGGARA'
    ? String(session.username || '').trim()
    : String(payload.pemilikUsername || '').trim();
  var owner = ownerUsername ? findOrganizerAccount_(ownerUsername) : null;

  if (!kodeEvent || !namaEvent || !pj || !instansi || !tanggalMulai) {
    return jsonResponse_(false, null, 'Data event wajib dilengkapi.');
  }
  if (!owner || String(owner.status || 'Aktif').trim().toUpperCase() === 'NONAKTIF') {
    return jsonResponse_(false, null, 'Pilih akun Penyelenggara aktif sebagai pemilik event.');
  }
  if (['Nasional', 'Provinsi', 'Kabupaten'].indexOf(level) === -1) {
    return jsonResponse_(false, null, 'Pilih tingkatan event terlebih dahulu.');
  }
  if (level !== 'Nasional' && !provinsi) return jsonResponse_(false, null, 'Provinsi wajib dipilih.');
  if (level === 'Kabupaten' && !kabupatenKota) return jsonResponse_(false, null, 'Kabupaten/Kota wajib dipilih.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggalMulai)) {
    return jsonResponse_(false, null, 'Tanggal mulai harus berformat tahun-bulan-hari.');
  }
  if (tanggalSelesai && !/^\d{4}-\d{2}-\d{2}$/.test(tanggalSelesai)) {
    return jsonResponse_(false, null, 'Tanggal selesai harus berformat tahun-bulan-hari.');
  }
  if (tanggalSelesai && tanggalSelesai < tanggalMulai) {
    return jsonResponse_(false, null, 'Tanggal selesai tidak boleh sebelum tanggal mulai.');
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
        ['Tingkatan_Event', level],
        ['Provinsi', provinsi],
        ['Kabupaten_Kota', kabupatenKota],
        ['Lokasi', lokasi],
        ['Venue', venue],
        ['Tanggal', tanggalMulai],
        ['Tanggal_Mulai', tanggalMulai],
        ['Tanggal_Selesai', tanggalSelesai],
        ['Status', status],
        ['Jenjang_Aktif', jenjangAktif],
        ['Jumlah_Juri', Number(payload.jumlahJuri) || 3],
        ['Mode_Penilaian', String(payload.modePenilaian || 'TOMBOL')],
        ['Durasi_Target_Detik', Number(payload.durasiTargetDetik) || 480],
        ['Status_Validasi_Nilai', 'BELUM'],
        ['Freeze_Klasemen', 'FALSE'],
        ['Logo_URL', ''],
        ['Pamflet_URL', ''],
        ['Penyelenggara_Username', owner.username],
        ['Penyelenggara_Nama', owner.nama],
        ['Penyelenggara_PIN_Hash', ''],
        ['Akun_Penyelenggara_JSON', '[]']
      ];
      var ovSheet = ss.getSheetByName('Overview');
      ovSheet.getRange(1, 1, overviewRows.length, 2).setValues(overviewRows);

      var master = openMasterSheet_();
      var masterHeader = masterHeaderMap_(master);
      var nextRow = master.getLastRow() + 1;
      var masterRow = Array(masterHeader.width).fill('');
      masterRow[masterHeader.columns[masterHeaderKey_('Kode_Event')]] = kodeEvent;
      masterRow[masterHeader.columns[masterHeaderKey_('Nama_Event')]] = namaEvent;
      masterRow[masterHeader.columns[masterHeaderKey_('Penanggungjawab_Event')]] = pj;
      masterRow[masterHeader.columns[masterHeaderKey_('Instansi_Penyelenggara_Event')]] = instansi;
      masterRow[masterHeader.columns[masterHeaderKey_('Tanggal')]] = tanggalMulai;
      masterRow[masterHeader.columns[masterHeaderKey_('Tingkatan_Event')]] = level;
      masterRow[masterHeader.columns[masterHeaderKey_('Provinsi')]] = provinsi;
      masterRow[masterHeader.columns[masterHeaderKey_('Kabupaten_Kota')]] = kabupatenKota;
      masterRow[masterHeader.columns[masterHeaderKey_('Tanggal_Selesai')]] = tanggalSelesai;
      masterRow[masterHeader.columns[masterHeaderKey_('Pamflet_URL')]] = '';
      masterRow[masterHeader.columns[masterHeaderKey_('Pemilik_Username')]] = owner.username;
      masterRow[masterHeader.columns[masterHeaderKey_('Status')]] = status;
      masterRow[masterHeader.columns[masterHeaderKey_('Spreadsheet_ID_Event')]] = dbCopy.getId();
      masterRow[masterHeader.columns[masterHeaderKey_('Folder_ID_Event')]] = eventFolder.getId();
      master.getRange(nextRow, 1, 1, masterHeader.width).setValues([masterRow]);

      appendAuditRow_(ss, session.username, session.peran, 'CREATE_EVENT', 'Inisialisasi event baru', kodeEvent);

      return {
        kodeEvent: kodeEvent,
        namaEvent: namaEvent,
        spreadsheetId: dbCopy.getId(),
        folderId: eventFolder.getId(),
        pemilikUsername: owner.username
      };
    });
  });

  return jsonResponse_(true, data, null);
}

/* ==================== GET DATA STATE (TERFILTER PER PERAN) ==================== */

function teamSheetName_(jenjang, noTampil) {
  var safeNo = String(noTampil || '').trim().replace(/\s+/g, '_').replace(/[:\\/?*\[\]]/g, '-');
  return 'TIM_' + scoringGradeKey_(jenjang) + '_' + safeNo;
}

function juriSubmissionLockKey_(jenjang, noTampil, juriSlot) {
  return 'JURI_SUBMISSION|' + String(jenjang || '').trim() + '|' +
    String(noTampil || '').trim() + '|' + String(juriSlot || '');
}

function parseJuriSubmissionAudit_(row) {
  var action = String(row[3] || '').trim();
  if (action !== 'KIRIM_NILAI_JURI' && action !== 'BUKA_KUNCI_NILAI_JURI') return null;
  var fields = String(row[5] || '').split('|');
  if (fields.length < 4 || fields[0] !== 'JURI_SUBMISSION') return null;
  return {
    action: action,
    username: String(row[1] || ''),
    jenjang: fields[1],
    noTampil: fields[2],
    juriSlot: Number(fields[3]),
    transactionId: fields[4] || '',
    lockKey: fields.slice(0, 4).join('|'),
    waktu: String(row[0] || '')
  };
}

function getJuriSubmissionLocks_(ss, jenjang, juriSlot) {
  var sheet = ss.getSheetByName('Audit_Log');
  if (!sheet) return [];
  var states = Object.create(null);
  readTabRaw_(sheet).rows.forEach(function (row) {
    var entry = parseJuriSubmissionAudit_(row);
    if (!entry || entry.jenjang !== jenjang || entry.juriSlot !== Number(juriSlot)) return;
    states[entry.lockKey] = {
      noTampil: entry.noTampil,
      jenjang: entry.jenjang,
      juriSlot: entry.juriSlot,
      username: entry.username,
      locked: entry.action === 'KIRIM_NILAI_JURI',
      waktu: entry.waktu
    };
  });
  return Object.keys(states).map(function (key) { return states[key]; })
    .filter(function (entry) { return entry.locked; });
}

function getJuriSubmissionTransaction_(ss, transactionId) {
  var sheet = ss.getSheetByName('Audit_Log');
  if (!sheet) return null;
  var found = null;
  readTabRaw_(sheet).rows.forEach(function (row) {
    var entry = parseJuriSubmissionAudit_(row);
    if (entry && entry.action === 'KIRIM_NILAI_JURI' &&
        entry.transactionId === String(transactionId || '')) found = entry;
  });
  return found;
}

function getJuriSubmissionState_(ss, lockKey) {
  var sheet = ss.getSheetByName('Audit_Log');
  if (!sheet) return null;
  var latest = null;
  readTabRaw_(sheet).rows.forEach(function (row) {
    var entry = parseJuriSubmissionAudit_(row);
    if (entry && entry.lockKey === lockKey) latest = entry;
  });
  return latest;
}

function filterJuriTeamTab_(tabData, juriSlot, allowedAbasSet) {
  var headers = tabData.headers || [];
  var colIdx = headers.indexOf('J' + juriSlot);
  var codeIdx = headers.indexOf('Kode_Aba');
  var filteredHeaders = [headers[0] || 'Aba_Aba', colIdx >= 0 ? headers[colIdx] : ('J' + juriSlot), 'Kode_Aba'];
  var filteredRows = [];
  (tabData.rows || []).forEach(function (r) {
    var abaName = String(r[0] || '').trim();
    var code = codeIdx >= 0 ? String(r[codeIdx] || '').trim() : '';
    if (allowedAbasSet && !allowedAbasSet[code] && !allowedAbasSet[abaName]) return;
    filteredRows.push([r[0], colIdx >= 0 && r[colIdx] !== undefined ? r[colIdx] : '', code]);
  });
  return { headers: filteredHeaders, rows: filteredRows };
}

function safeParticipantRows_(ss) {
  var tab = readTabRaw_(ss.getSheetByName('Peserta'));
  var headers = tab.headers.map(function (header) {
    return String(header || '').trim().toLowerCase();
  });
  var statusIdx = headers.indexOf('status');
  var reguIdx = headers.indexOf('regu');
  return {
    headers: EVENT_PARTICIPANT_HEADERS,
    rows: tab.rows.map(function (row) {
      return [
        row[0],
        row[1],
        row[2],
        row[3],
        '',
        '',
        statusIdx < 0 ? '' : row[statusIdx],
        reguIdx < 0 ? '' : row[reguIdx]
      ];
    })
  };
}

function buildJuriRekapState_(ss, ov, session) {
  var tabs = { Peserta: safeParticipantRows_(ss) };
  ss.getSheets().forEach(function (sheet) {
    var name = sheet.getName();
    if (isOfficialScoreTab_(name)) tabs[name] = readTabRaw_(sheet);
  });
  var aspectTab = readTabRaw_(ss.getSheetByName('Aspek_Penilaian'));
  var rubricTab = readTabRaw_(ss.getSheetByName('Rubrik_Aba_Aba'));
  if (aspectTab.headers.length) tabs.Aspek_Penilaian = aspectTab;
  if (rubricTab.headers.length) tabs.Rubrik_Aba_Aba = rubricTab;
  return {
    overview: {
      Kode_Event: ov.Kode_Event || '',
      Nama_Event: ov.Nama_Event || '',
      Status: ov.Status || '',
      Status_Validasi_Nilai: ov.Status_Validasi_Nilai || 'BELUM'
    },
    tabs: tabs,
    roleContext: {
      peran: session.peran,
      kodeEvent: session.kodeEvent,
      nama: session.nama,
      juriSlot: session.juriSlot || null,
      jenjangTugas: session.jenjangTugas || '',
      aspekTugas: parseAspekTugas_(session.aspekTugas),
      tugas: ['REKAP'],
      readOnly: true
    }
  };
}

function buildJuriPenaltyState_(ss, ov, session) {
  var participants = safeParticipantRows_(ss);
  var penaltyTab = readTabRaw_(ss.getSheetByName('Waktu_Penalti'));
  var timer = readTabRaw_(ss.getSheetByName('Timer_Lapangan'));
  var timerColumns = [
    'No_Tampil', 'Nama_Tim', 'Jenjang', 'Penalti_Peringkat', 'Penalti_Umum',
    'Status', 'Durasi_Detik', 'Penalti_Manual_JSON'
  ];
  var indices = timerColumns.map(function (name) {
    return timer.headers.map(function (header) {
      return String(header || '').trim().toLowerCase();
    }).indexOf(name.toLowerCase());
  });
  var safeTimer = {
    headers: timerColumns,
    rows: timer.rows.map(function (row) {
      return indices.map(function (index) { return index < 0 ? '' : row[index]; });
    })
  };
  return {
    overview: {
      Kode_Event: ov.Kode_Event || '',
      Nama_Event: ov.Nama_Event || '',
      Status: ov.Status || '',
      Status_Validasi_Nilai: ov.Status_Validasi_Nilai || 'BELUM'
    },
    tabs: {
      Peserta: participants,
      Waktu_Penalti: penaltyTab,
      Timer_Lapangan: safeTimer
    },
    roleContext: {
      peran: session.peran,
      kodeEvent: session.kodeEvent,
      nama: session.nama,
      jenjangTugas: session.jenjangTugas || '',
      tugas: ['PENGURANGAN'],
      readOnly: false,
      finalizedTeams: getFinalizedTeams_(ss)
    }
  };
}

function buildStopwatchState_(ss, ov, session) {
  var participants = safeParticipantRows_(ss);
  var config = timerConfig_(ss, ov);
  var timer = readTabRaw_(ss.getSheetByName('Timer_Lapangan'));
  var timerColumns = [
    'No_Tampil', 'Nama_Tim', 'Jenjang', 'Waktu_Mulai', 'Waktu_Selesai',
    'Durasi_Detik', 'Status', 'Durasi_Milidetik'
  ];
  var indices = timerColumns.map(function (name) {
    return timer.headers.map(function (header) {
      return String(header || '').trim().toLowerCase();
    }).indexOf(name.toLowerCase());
  });
  var safeTimer = {
    headers: timerColumns,
    rows: timer.rows.map(function (row) {
      return indices.map(function (index) { return index < 0 ? '' : row[index]; });
    })
  };
  return {
    overview: {
      Kode_Event: ov.Kode_Event || '',
      Nama_Event: ov.Nama_Event || '',
      Status: ov.Status || '',
      Durasi_Target_Detik: config.maxSeconds
    },
    timeSettings: {
      maxSeconds: config.maxSeconds,
      overtimeRate: config.overtimeRate,
      overtimeUnit: config.overtimeUnit,
      rounding: config.rounding,
      timePenaltyRealm: config.timePenaltyRealm,
      minSeconds: config.minSeconds,
      minimumRule: config.minimumRule,
      minimumValue: config.minimumValue
    },
    tabs: { Peserta: participants, Timer_Lapangan: safeTimer },
    roleContext: {
      peran: 'STOPWATCH',
      kodeEvent: session.kodeEvent,
      nama: session.nama,
      readOnly: false
    }
  };
}

function buildJuriState_(ss, ov, session) {
  var tasks = parseJuriTasks_(session.tugas);
  var hasScoringTask = tasks.some(function (task) {
    return ['PBB_DANTON', 'VARIASI_FORMASI', 'KOSTUM'].indexOf(task) !== -1;
  });
  if (tasks.indexOf('REKAP') !== -1 && !hasScoringTask) {
    var rekapState = buildJuriRekapState_(ss, ov, session);
    if (tasks.indexOf('PENGURANGAN') !== -1) {
      var penaltyState = buildJuriPenaltyState_(ss, ov, session);
      rekapState.tabs.Waktu_Penalti = penaltyState.tabs.Waktu_Penalti;
      rekapState.tabs.Timer_Lapangan = penaltyState.tabs.Timer_Lapangan;
    }
    rekapState.roleContext.tugas = tasks;
    rekapState.roleContext.readOnly = tasks.length === 1;
    return rekapState;
  }
  var penaltyState = tasks.indexOf('PENGURANGAN') !== -1
    ? buildJuriPenaltyState_(ss, ov, session)
    : null;
  if (!tasks.some(function (task) {
    return ['PBB_DANTON', 'VARIASI_FORMASI', 'KOSTUM'].indexOf(task) !== -1;
  })) {
    if (penaltyState) return penaltyState;
    throw new Error('Akses ditolak.');
  }
  var assignedJen = String(session.jenjangTugas || '').trim();
  var assignedAspek = parseAspekTugas_(session.aspekTugas);
  if (!assignedJen || !assignedAspek.length) {
    throw new Error('Akun Juri belum memiliki jenjang dan aspek tugas yang lengkap.');
  }
  var assignedAspMap = {};
  assignedAspek.forEach(function (kode) { assignedAspMap[kode] = true; });

  var safeOverview = {
    Kode_Event: ov.Kode_Event || '',
    Nama_Event: ov.Nama_Event || '',
    Status: ov.Status || '',
    Mode_Penilaian: ov.Mode_Penilaian || 'TOMBOL',
    Tombol_Skor_JSON: ov.Tombol_Skor_JSON || '',
    Jumlah_Juri: ov.Jumlah_Juri || 3,
    Status_Validasi_Nilai: ov.Status_Validasi_Nilai || 'BELUM'
  };

  var pesertaRaw = safeParticipantRows_(ss);
  var pesertaFiltered = pesertaRaw.rows.filter(function (r) {
    if (!String(r[0] || '').trim()) return false;
    return String(r[1] || '').trim() === assignedJen;
  });

  var aspekRaw = readTabRaw_(ss.getSheetByName('Aspek_Penilaian'));
  var aspekFiltered = aspekRaw.rows.filter(function (r) {
    var jenOk = String(r[3] || '').trim() === assignedJen;
    var aspOk = assignedAspMap[String(r[0] || '').trim()];
    return jenOk && aspOk;
  });

  var rubrikRaw = readTabRaw_(ss.getSheetByName('Rubrik_Aba_Aba'));
  var allowedAbasSet = Object.create(null);
  var rubrikFiltered = rubrikRaw.rows.filter(function (r) {
    var jenOk = String(r[3] || '').trim() === assignedJen;
    var aspOk = assignedAspMap[String(r[4] || '').trim()];
    if (jenOk && aspOk) {
      allowedAbasSet[String(r[0] || '').trim()] = true;
      allowedAbasSet[String(r[1] || '').trim()] = true;
    }
    return jenOk && aspOk;
  });

  var tabs = {
    Peserta: { headers: pesertaRaw.headers, rows: pesertaFiltered },
    Aspek_Penilaian: { headers: aspekRaw.headers, rows: aspekFiltered },
    Rubrik_Aba_Aba: { headers: rubrikRaw.headers, rows: rubrikFiltered }
  };
  var safeTimer = buildStopwatchState_(ss, ov, session).tabs.Timer_Lapangan;
  safeTimer.rows = safeTimer.rows.filter(function (row) {
    return String(row[2] || '').trim() === assignedJen;
  });
  tabs.Timer_Lapangan = safeTimer;

  // Sertakan hanya tab TIM milik jenjang yang ditugaskan, dengan kolom juri lain disembunyikan
  var allowedTeamPrefix = {};
  var activeClaims = [];
  pesertaFiltered.forEach(function (p) {
    allowedTeamPrefix[teamSheetName_(p[1], p[0])] = true;
    var claim = getActiveSoftClaim_(session.kodeEvent, assignedJen, p[0], session.juriSlot || 1);
    if (claim) {
      activeClaims.push({
        jenjang: assignedJen,
        noTampil: String(p[0] || '').trim(),
        juriSlot: Number(session.juriSlot || 1),
        username: String(claim.username || ''),
        nama: String(claim.nama || ''),
        expiresAt: Number(claim.expiresAt)
      });
    }
  });
  ss.getSheets().forEach(function (sh) {
    var name = sh.getName();
    if (allowedTeamPrefix[name]) {
      tabs[name] = filterJuriTeamTab_(readTabRaw_(sh), session.juriSlot || 1, allowedAbasSet);
    }
  });

  if (penaltyState) {
    tabs.Waktu_Penalti = penaltyState.tabs.Waktu_Penalti;
    tabs.Timer_Lapangan = penaltyState.tabs.Timer_Lapangan;
  }
  if (tasks.indexOf('REKAP') !== -1) {
    var allValuesState = buildJuriRekapState_(ss, ov, session);
    Object.keys(allValuesState.tabs).forEach(function (name) {
      tabs[name] = allValuesState.tabs[name];
    });
  }

  return {
    overview: safeOverview,
    tabs: tabs,
    roleContext: {
      peran: session.peran,
      kodeEvent: session.kodeEvent,
      nama: session.nama,
      juriSlot: session.juriSlot,
      jenjangTugas: assignedJen,
      tugas: tasks,
      readOnly: false,
      aspekTugas: assignedAspek,
      lockedTeams: getJuriSubmissionLocks_(ss, assignedJen, session.juriSlot || 1),
      softClaims: activeClaims,
      finalizedTeams: getFinalizedTeams_(ss).filter(function (entry) {
        return entry.jenjang === assignedJen;
      })
    }
  };
}

function handleGetDataState_(payload) {
  var session = requireAuth_(payload, ['SUPERADMIN', 'PENYELENGGARA', 'JURI', 'STOPWATCH']);
  var kodeEvent = assertEventScope_(session, payload.kodeEvent || session.kodeEvent);
  var opened = openEventSpreadsheet_(kodeEvent);
  var ov = parseOverviewRaw_(opened.ss);

  if (session.peran === 'JURI') {
    return jsonResponse_(true, buildJuriState_(opened.ss, ov, session), null);
  }
  if (session.peran === 'STOPWATCH') {
    return jsonResponse_(true, buildStopwatchState_(opened.ss, ov, session), null);
  }

  var tabs = {};
  opened.ss.getSheets().forEach(function (sh) {
    var name = sh.getName();
    var data = readTabRaw_(sh);
    if (name === 'Overview') {
      data.rows = data.rows.filter(function (row) {
        return !/pin|hash|token/i.test(String(row[0] || '').trim());
      }).map(function (row) {
        var copy = row.slice();
        var key = String(copy[0] || '').trim();
        if (key === 'Akun_Penyelenggara_JSON') {
          try {
            copy[1] = JSON.stringify(JSON.parse(copy[1] || '[]').map(function (account) {
              return { username: account.username || '', nama: account.nama || '' };
            }));
          } catch (overviewParseError) {
            copy[1] = '[]';
          }
        }
        return copy;
      });
    } else if (name === 'Daftar_Juri') {
      var headers = data.headers.map(function (header) {
        return String(header == null ? '' : header).trim().toLowerCase();
      });
      data.headers = data.headers.map(function (header, index) {
        return /pin|hash|token/.test(headers[index]) ? '' : header;
      });
      data.rows = data.rows.map(function (r) {
        var copy = r.slice();
        headers.forEach(function (header, index) {
          if (/pin|hash|token/.test(header)) copy[index] = '';
        });
        return copy;
      });
    } else {
      var sensitiveColumns = data.headers.map(function (header) {
        return /pin|hash|token/i.test(String(header == null ? '' : header));
      });
      data.headers = data.headers.map(function (header, index) {
        return sensitiveColumns[index] ? '' : header;
      });
      data.rows = data.rows.map(function (row) {
        return row.map(function (value, index) {
          return sensitiveColumns[index] ? '' : value;
        });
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
      nama: session.nama,
      finalizedTeams: getFinalizedTeams_(opened.ss),
      softClaims: getSoftClaims_(opened.ss, kodeEvent, ov)
    }
  }, null);
}

function handleGetPublicLiveScore_(payload) {
  var kodeEvent = String(payload.kodeEvent || payload.event || '').trim();
  var jenjang = String(payload.jenjang || '').trim();
  if (!kodeEvent || JENJANG_LIST.indexOf(jenjang) === -1) {
    return jsonResponse_(false, null, 'Kode event dan jenjang Live Score wajib valid.');
  }
  var opened = openEventSpreadsheet_(kodeEvent);
  var overview = parseOverviewRaw_(opened.ss);
  var frozen = isPublicLiveScoreFrozen_(overview, opened.meta);
  if (frozen) {
    return jsonResponse_(false, { frozen: true }, 'Klasemen sedang dibekukan oleh penyelenggara.');
  }
  var activeGrades = String(overview.Jenjang_Aktif || '').split(',').map(function (item) {
    return item.trim();
  });
  if (activeGrades.indexOf(jenjang) === -1) {
    throw new Error('Jenjang Live Score tidak aktif pada event ini.');
  }
  var publicOverview = {
    Kode_Event: opened.meta.kodeEvent,
    Nama_Event: String(overview.Nama_Event || opened.meta.namaEvent || ''),
    Instansi_Penyelenggara_Event: String(overview.Instansi_Penyelenggara_Event || opened.meta.instansi || ''),
    Logo_URL: String(overview.Logo_URL || ''),
    Venue: String(overview.Venue || ''),
    Tanggal: String(overview.Tanggal || '')
  };

  var participants = readTabRaw_(opened.ss.getSheetByName('Peserta'));
  var participantHeader = eventHeaderMap_(opened.ss.getSheetByName('Peserta'));
  var reguIdx = eventColumn_(participantHeader, 'Regu');
  var gradeParticipants = participants.rows.filter(function (row) {
    return String(row[1] || '').trim() === jenjang && String(row[0] || '').trim();
  });
  var tabs = {
    Peserta: {
      headers: ['No_Tampil', 'Jenjang', 'Nama_Tim', 'Asal_Sekolah', 'Status', 'Regu', 'Nama_Tampil'],
      rows: gradeParticipants.map(function (row) {
        var regu = reguIdx < 0 ? '' : String(row[reguIdx] || '').trim();
        var school = String(row[3] || '').trim();
        return [row[0], row[1], row[2], school, row[6], regu,
          school + (regu ? ' (' + regu + ')' : '')];
      })
    }
  };
  ['Aspek_Penilaian', 'Rubrik_Aba_Aba', 'Kejuaraan'].forEach(function (name) {
    var data = readTabRaw_(opened.ss.getSheetByName(name));
    var gradeIndex = name === 'Kejuaraan' ? 2 : 3;
    tabs[name] = {
      headers: data.headers,
      rows: data.rows.filter(function (row) {
        return String(row[gradeIndex] || '').trim() === jenjang;
      })
    };
  });
  var timer = readTabRaw_(opened.ss.getSheetByName('Timer_Lapangan'));
  var publicTimerHeaders = [
    'No_Tampil', 'Nama_Tim', 'Jenjang', 'Waktu_Mulai', 'Waktu_Selesai',
    'Durasi_Detik', 'Penalti_Poin', 'Status', 'Penalti_Peringkat',
    'Penalti_Umum', 'Batas_Nilai_Peringkat', 'Batas_Nilai_Umum'
  ];
  var publicTimerIndices = publicTimerHeaders.map(function (name) {
    return timer.headers.map(function (header) {
      return String(header || '').trim().toLowerCase();
    }).indexOf(name.toLowerCase());
  });
  tabs.Timer_Lapangan = {
    headers: publicTimerHeaders,
    rows: timer.rows.filter(function (row) {
      return String(row[publicTimerIndices[2]] || '').trim() === jenjang;
    }).map(function (row) {
      return publicTimerIndices.map(function (index) {
        return index < 0 ? '' : row[index];
      });
    })
  };
  tabs.Daftar_Juri = {
    headers: ['No_Juri', 'Nama_Juri', 'Jenjang_Tugas', 'Status'],
    rows: [['1', 'Rekapitulasi', jenjang, 'Aktif']]
  };
  gradeParticipants.forEach(function (participant) {
    var name = teamSheetName_(jenjang, String(participant[0] || '').trim());
    var tab = publicAggregateTeamTab_(opened.ss.getSheetByName(name));
    if (tab.headers.length) tabs[name] = tab;
  });
  if (isPublicLiveScoreFrozen_(parseOverviewRaw_(opened.ss), opened.meta)) {
    return jsonResponse_(false, { frozen: true }, 'Klasemen sedang dibekukan oleh penyelenggara.');
  }
  return jsonResponse_(true, {
    frozen: false,
    jenjang: jenjang,
    overview: publicOverview,
    tabs: tabs
  }, null);
}

function publicAggregateTeamTab_(sheet) {
  var tab = readTabRaw_(sheet);
  if (!tab.headers.length) return tab;
  var scoreIndices = [];
  tab.headers.forEach(function (header, index) {
    if (/^J\d+$/i.test(String(header || '').trim())) scoreIndices.push(index);
  });
  var codeIndex = tab.headers.map(function (header) {
    return String(header || '').trim().toLowerCase();
  }).indexOf('kode_aba');
  return {
    headers: ['Aba_Aba', 'J1', 'Kode_Aba'],
    rows: tab.rows.map(function (row) {
      var hasScore = false;
      var total = 0;
      scoreIndices.forEach(function (index) {
        var value = row[index];
        if (value === '' || value === null || value === undefined) return;
        var score = Number(value);
        if (isFinite(score)) {
          total += score;
          hasScore = true;
        }
      });
      return [
        row[0],
        hasScore ? total : '',
        codeIndex < 0 ? '' : row[codeIndex]
      ];
    })
  };
}

function isPublicLiveScoreFrozen_(overview, meta) {
  var flag = String(overview.Freeze_Klasemen || overview.Freeze_Landing || '').trim().toUpperCase();
  return ['TRUE', 'FREEZE', 'YA'].indexOf(flag) !== -1 ||
    String(meta.status || '').trim().toUpperCase() === 'FREEZE';
}

/* ==================== OPERASI TULIS BATCH & AUDIT ==================== */

function getRubricRowsForJuri_(ss, jenjang) {
  var rubricTab = readTabRaw_(ss.getSheetByName('Rubrik_Aba_Aba'));
  var rubricColumns = Object.create(null);
  rubricTab.headers.forEach(function (header, index) {
    rubricColumns[String(header || '').trim().toLowerCase()] = index;
  });
  var aspectTab = readTabRaw_(ss.getSheetByName('Aspek_Penilaian'));
  var aspectColumns = Object.create(null);
  aspectTab.headers.forEach(function (header, index) {
    aspectColumns[String(header || '').trim().toLowerCase()] = index;
  });
  var aspectMap = Object.create(null);
  var aspectJenjangIndex = aspectColumns.jenjang === undefined ? 3 : aspectColumns.jenjang;
  var aspectCodeIndex = aspectColumns.kode_aspek === undefined ? 0 : aspectColumns.kode_aspek;
  var aspectTypeIndex = aspectColumns.tipe_input === undefined ? 5 : aspectColumns.tipe_input;
  aspectTab.rows.forEach(function (row) {
    if (String(row[aspectJenjangIndex] || '').trim() !== jenjang) return;
    var code = String(row[aspectCodeIndex] || '').trim();
    if (code) aspectMap[code] = String(row[aspectTypeIndex] || 'TOMBOL').trim().toUpperCase();
  });
  var jenjangIndex = rubricColumns.jenjang === undefined ? 3 : rubricColumns.jenjang;
  var codeIndex = rubricColumns.kode_aba === undefined ? 0 : rubricColumns.kode_aba;
  return rubricTab.rows.filter(function (row) {
    return String(row[jenjangIndex] || '').trim() === jenjang && String(row[codeIndex] || '').trim();
  }).map(function (row) {
    var choiceValue = rubricColumns.pilihan_nilai_json === undefined ? '' : row[rubricColumns.pilihan_nilai_json];
    var choices = [];
    if (String(choiceValue || '').trim()) {
      try {
        choices = JSON.parse(String(choiceValue));
      } catch (error) {
        throw new Error('Daftar pilihan nilai butir ' + String(row[codeIndex]) + ' tidak valid.');
      }
      if (!Array.isArray(choices)) throw new Error('Daftar pilihan nilai butir ' + String(row[codeIndex]) + ' harus berupa array.');
    }
    return {
      code: String(row[codeIndex] || '').trim(),
      name: String(row[rubricColumns.nama_aba === undefined ? 1 : rubricColumns.nama_aba] ||
        row[codeIndex] || '').trim(),
      aspectCode: String(row[rubricColumns.kode_aspek === undefined ? 4 : rubricColumns.kode_aspek] || '').trim(),
      maxScore: Number(row[rubricColumns.nilai_maks === undefined ? 5 : rubricColumns.nilai_maks]),
      order: Number(row[rubricColumns.urutan === undefined ? 6 : rubricColumns.urutan]) || 0,
      choices: choices.map(Number),
      aspectType: aspectMap[String(row[rubricColumns.kode_aspek === undefined ? 4 : rubricColumns.kode_aspek] || '').trim()] || 'TOMBOL'
    };
  }).sort(function (a, b) { return a.order - b.order; });
}

function ensureJuriTeamSheet_(ss, jenjang, noTampil, overview, rubricRows, juriSlot) {
  var tabName = teamSheetName_(jenjang, noTampil);
  var sheet = ss.getSheetByName(tabName);
  var juryCount = Math.max(
    Number(juriSlot) || 1,
    Number(overview['Jumlah_Juri_' + scoringGradeKey_(jenjang)]) || Number(overview.Jumlah_Juri) || 3
  );
  var headers;
  if (!sheet) {
    sheet = ss.insertSheet(tabName);
    headers = ['Aba_Aba'];
    for (var j = 1; j <= juryCount; j++) headers.push('J' + j);
    headers.push('Rata_Rata', 'Kode_Aba');
    var initialRows = rubricRows.map(function (item) {
      var row = [item.name];
      for (var col = 1; col <= juryCount; col++) row.push('');
      row.push('', item.code);
      return row;
    });
    sheet.getRange(1, 1, initialRows.length + 1, headers.length)
      .setValues([headers].concat(initialRows));
    var newRowByCode = Object.create(null);
    rubricRows.forEach(function (item, index) { newRowByCode[item.code] = index + 2; });
    return {
      sheet: sheet,
      headers: headers,
      rowByCode: newRowByCode,
      juriColumn: headers.indexOf('J' + juriSlot) + 1
    };
  }

  var lastColumn = Math.max(1, sheet.getLastColumn());
  headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map(function (value) {
    return String(value || '').trim();
  });
  for (var slot = 1; slot <= juryCount; slot++) {
    if (headers.indexOf('J' + slot) === -1) {
      headers.push('J' + slot);
      sheet.getRange(1, headers.length).setValue('J' + slot);
    }
  }
  var codeColumn = headers.indexOf('Kode_Aba');
  if (codeColumn === -1) {
    headers.push('Kode_Aba');
    codeColumn = headers.length - 1;
    sheet.getRange(1, codeColumn + 1).setValue('Kode_Aba');
    var sheetRows = sheet.getLastRow() > 1
      ? sheet.getRange(2, 1, sheet.getLastRow() - 1, codeColumn).getValues()
      : [];
    var codesByName = Object.create(null);
    rubricRows.forEach(function (item) {
      if (!codesByName[item.name]) codesByName[item.name] = [];
      codesByName[item.name].push(item.code);
    });
    if (sheetRows.length) {
      var codeValues = sheetRows.map(function (row) {
        var name = String(row[0] || '').trim();
        return [codesByName[name] && codesByName[name].length ? codesByName[name].shift() : ''];
      });
      sheet.getRange(2, codeColumn + 1, codeValues.length, 1).setValues(codeValues);
    }
  }

  var rowByCode = Object.create(null);
  if (sheet.getLastRow() > 1) {
    var allRows = sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).getValues();
    allRows.forEach(function (row, index) {
      var code = String(row[codeColumn] || '').trim();
      if (code) rowByCode[code] = index + 2;
    });
  }
  var missingRows = rubricRows.filter(function (item) { return !rowByCode[item.code]; });
  if (missingRows.length) {
    var width = headers.length;
    var startRow = sheet.getLastRow() + 1;
    var newRows = missingRows.map(function (item) {
      var row = [];
      for (var col = 0; col < width; col++) row.push('');
      row[0] = item.name;
      row[codeColumn] = item.code;
      return row;
    });
    sheet.getRange(startRow, 1, newRows.length, width).setValues(newRows);
    missingRows.forEach(function (item, index) { rowByCode[item.code] = startRow + index; });
  }
  var juriColumn = headers.indexOf('J' + juriSlot) + 1;
  if (juriColumn < 1) throw new Error('Kolom penilaian untuk slot Juri tidak tersedia.');
  return { sheet: sheet, headers: headers, rowByCode: rowByCode, juriColumn: juriColumn };
}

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

  var result = withScriptLock_(function () {
    return withIdempotency_(payload, function () {
      var opened = openEventSpreadsheet_(kodeEvent);
      var ov = parseOverviewRaw_(opened.ss);
      assertActiveJenjang_(ov, jenjang);
      if (session.peran === 'JURI' && session.jenjangTugas !== jenjang) {
        throw new Error('Juri tidak berwenang mengakses jenjang ' + jenjang + '.');
      }
      var tabName = teamSheetName_(jenjang, noTampil);
      var existed = Boolean(opened.ss.getSheetByName(tabName));
      var ensured = ensureJuriTeamSheet_(
        opened.ss,
        jenjang,
        noTampil,
        ov,
        getRubricRowsForJuri_(opened.ss, jenjang),
        session.juriSlot || 1
      );
      return { tab: ensured.sheet.getName(), created: !existed };
    });
  });

  return jsonResponse_(true, result, null);
}

function handleSubmitJuriScores_(payload) {
  var session = requireAuth_(payload, ['JURI']);
  if (payload.clientRole === 'JURI' &&
      String(payload.clientUsername || '').toLowerCase() !== String(session.username || '').toLowerCase()) {
    throw new Error('Akses ditolak.');
  }
  var kodeEvent = assertEventScope_(session, payload.kodeEvent || session.kodeEvent);
  var tasks = parseJuriTasks_(session.tugas);
  if (!tasks.some(function (task) {
    return ['PBB_DANTON', 'VARIASI_FORMASI', 'KOSTUM'].indexOf(task) !== -1;
  })) throw new Error('Akses ditolak.');
  var jenjang = String(payload.jenjang || '').trim();
  var noTampil = String(payload.noTampil || '').trim();
  var transactionId = String(payload.transaction_id || '').trim();
  var juriSlot = Number(session.juriSlot);
  if (!jenjang || !noTampil || !transactionId || !Array.isArray(payload.scores)) {
    return jsonResponse_(false, null, 'Event, jenjang, nomor tampil, transaction_id, dan daftar nilai wajib valid.');
  }
  if (!Number.isInteger(juriSlot) || juriSlot < 1) {
    return jsonResponse_(false, null, 'Slot Juri pada sesi tidak valid.');
  }
  if (session.jenjangTugas !== jenjang) {
    throw new Error('Akses ditolak.');
  }
  var assignedAspects = parseAspekTugas_(session.aspekTugas);
  if (!assignedAspects.length) throw new Error('Akses ditolak.');
  var assignedAspectMap = Object.create(null);
  assignedAspects.forEach(function (code) { assignedAspectMap[code] = true; });
  var lockKey = juriSubmissionLockKey_(jenjang, noTampil, juriSlot);
  var idempotencyPayload = Object.assign({}, payload, {
    transaction_id: 'JURI_SUBMIT|' + sha256Hex_(kodeEvent + '|' + transactionId + '|' + lockKey)
  });

  var result = withScriptLock_(function () {
    return withIdempotency_(idempotencyPayload, function () {
      var opened = openEventSpreadsheet_(kodeEvent);
      var overview = parseOverviewRaw_(opened.ss);
      assertActiveJenjang_(overview, jenjang);
      var priorTransaction = getJuriSubmissionTransaction_(opened.ss, transactionId);
      if (priorTransaction && priorTransaction.lockKey !== lockKey) {
        throw new Error('transaction_id ini sudah digunakan untuk tim atau slot Juri lain.');
      }
      if (priorTransaction) {
        return { kodeEvent: kodeEvent, jenjang: jenjang, noTampil: noTampil, locked: true, deduplicated: true };
      }
      if (isEventValidated_(overview)) {
        throw new Error('Penilaian sudah divalidasi/dikunci. Hubungi Super Admin untuk revisi.');
      }
      var priorLock = getJuriSubmissionState_(opened.ss, lockKey);
      if (priorLock && priorLock.action === 'KIRIM_NILAI_JURI' &&
          String(priorLock.username || '').toLowerCase() !== String(session.username || '').toLowerCase()) {
        throw new Error('Tim ini sudah terkunci untuk slot Juri Anda. Hubungi Super Admin melalui Tab 4 bila perlu dibuka.');
      }

      var pesertaFound = readTabRaw_(opened.ss.getSheetByName('Peserta')).rows.some(function (row) {
        return String(row[0] || '').trim() === noTampil && String(row[1] || '').trim() === jenjang;
      });
      if (!pesertaFound) throw new Error('Nomor tampil tidak ditemukan pada jenjang tugas Anda.');
      if (isTeamFinalized_(opened.ss, jenjang, noTampil)) {
        throw new Error('Tim sudah divalidasi final. Nilai hanya dapat direvisi oleh Super Admin.');
      }
      var activeClaim = getActiveSoftClaim_(kodeEvent, jenjang, noTampil, juriSlot);
      if (activeClaim && String(activeClaim.username || '').toLowerCase() !== session.username.toLowerCase()) {
        throw new Error('Slot Juri sedang diinput oleh ' + (activeClaim.nama || activeClaim.username) + '.');
      }

      var allRubric = getRubricRowsForJuri_(opened.ss, jenjang);
      var assignedRubric = allRubric.filter(function (item) { return assignedAspectMap[item.aspectCode]; });
      if (!assignedRubric.length) throw new Error('Belum ada butir nilai pada aspek tugas Anda.');
      var expected = Object.create(null);
      assignedRubric.forEach(function (item) { expected[item.code] = item; });
      if (payload.scores.length !== assignedRubric.length) {
        throw new Error('Jumlah nilai yang dikirim tidak sesuai dengan butir pada aspek tugas Anda.');
      }
      var received = Object.create(null);
      var submittedScores = payload.scores.map(function (item, index) {
        if (!item || typeof item !== 'object') throw new Error('Nilai butir ' + (index + 1) + ' tidak valid.');
        var code = String(item.itemCode || '').trim();
        var rubric = expected[code];
        if (item.score === '' || item.score === null || item.score === undefined) {
          throw new Error('Butir "' + code + '" belum memiliki nilai.');
        }
        var score = Number(item.score);
        if (!rubric) throw new Error('Akses ditolak.');
        if (received[code]) throw new Error('Butir "' + code + '" dikirim lebih dari sekali.');
        if (!isFinite(score) || score < 0 || !isFinite(rubric.maxScore) || score > rubric.maxScore) {
          throw new Error('Nilai butir "' + rubric.name + '" harus antara 0 sampai ' + rubric.maxScore + '.');
        }
        if (rubric.aspectType === 'TOMBOL' && rubric.choices.length &&
            score !== 0 && !rubric.choices.some(function (value) { return Number(value) === score; })) {
          throw new Error('Nilai ' + score + ' tidak tersedia pada pilihan butir "' + rubric.name + '".');
        }
        received[code] = true;
        return { code: code, score: score };
      });
      if (Object.keys(received).length !== assignedRubric.length) {
        throw new Error('Semua butir pada seluruh aspek tugas wajib dinilai sebelum dikirim.');
      }

      var teamSheet = ensureJuriTeamSheet_(
        opened.ss,
        jenjang,
        noTampil,
        overview,
        allRubric,
        juriSlot
      );
      var writes = submittedScores.map(function (item) {
        var row = teamSheet.rowByCode[item.code];
        if (!row) throw new Error('Baris Sheet untuk butir "' + item.code + '" tidak ditemukan.');
        return { row: row, score: item.score };
      }).sort(function (a, b) { return a.row - b.row; });
      var oldByCode = Object.create(null);
      var codeColumn = teamSheet.headers.indexOf('Kode_Aba');
      var currentRows = teamSheet.sheet.getLastRow() > 1
        ? teamSheet.sheet.getRange(2, 1, teamSheet.sheet.getLastRow() - 1, teamSheet.headers.length).getValues()
        : [];
      currentRows.forEach(function (row) {
        var code = codeColumn >= 0 ? String(row[codeColumn] || '').trim() : '';
        if (code) oldByCode[code] = row[teamSheet.juriColumn - 1];
      });
      var start = 0;
      while (start < writes.length) {
        var end = start + 1;
        while (end < writes.length && writes[end].row === writes[end - 1].row + 1) end++;
        var group = writes.slice(start, end).map(function (item) { return [item.score]; });
        teamSheet.sheet.getRange(writes[start].row, teamSheet.juriColumn, group.length, 1).setValues(group);
        start = end;
      }
      appendAuditRow_(
        opened.ss,
        session.username,
        session.peran,
        'KIRIM_NILAI_JURI',
        'Simpan nilai tim ' + noTampil + ' jenjang ' + jenjang,
        lockKey + '|' + transactionId + '|' + submittedScores.map(function (item) {
          var oldValue = oldByCode[item.code];
          return item.code + ':' + (oldValue == null || oldValue === '' ? '∅' : oldValue) + '->' + item.score;
        }).join(',')
      );
      CacheService.getScriptCache().remove(softClaimCacheKey_(kodeEvent, jenjang, noTampil, juriSlot));
      invalidatePublicCache_(kodeEvent);
      return {
        kodeEvent: kodeEvent,
        jenjang: jenjang,
        noTampil: noTampil,
        juriSlot: juriSlot,
        locked: true,
        jumlahButir: submittedScores.length
      };
    });
  });
  return jsonResponse_(true, result, null);
}

function handleUnlockJuriSubmission_(payload) {
  var session = requireAuth_(payload, ['SUPERADMIN']);
  var kodeEvent = assertEventScope_(session, payload.kodeEvent || session.kodeEvent);
  var jenjang = String(payload.jenjang || '').trim();
  var noTampil = String(payload.noTampil || '').trim();
  var juriSlot = Number(payload.juriSlot);
  var alasan = String(payload.alasan || '').trim();
  if (!jenjang || !noTampil || !Number.isInteger(juriSlot) || juriSlot < 1 || !alasan) {
    return jsonResponse_(false, null, 'Jenjang, nomor tampil, slot Juri, dan alasan pembukaan kunci wajib diisi.');
  }
  var result = withScriptLock_(function () {
    return withIdempotency_(payload, function () {
      var opened = openEventSpreadsheet_(kodeEvent);
      assertActiveJenjang_(parseOverviewRaw_(opened.ss), jenjang);
      if (isTeamFinalized_(opened.ss, jenjang, noTampil)) {
        throw new Error('Tim sudah divalidasi final. Gunakan Revisi Nilai Resmi oleh Super Admin.');
      }
      var lockKey = juriSubmissionLockKey_(jenjang, noTampil, juriSlot);
      var latest = getJuriSubmissionState_(opened.ss, lockKey);
      if (!latest || latest.action !== 'KIRIM_NILAI_JURI') {
        throw new Error('Tim ini tidak sedang terkunci untuk slot Juri tersebut.');
      }
      appendAuditRow_(
        opened.ss,
        session.username,
        session.peran,
        'BUKA_KUNCI_NILAI_JURI',
        alasan,
        lockKey + '|UNLOCK'
      );
      invalidatePublicCache_(kodeEvent);
      return { kodeEvent: kodeEvent, jenjang: jenjang, noTampil: noTampil, juriSlot: juriSlot, locked: false };
    });
  });
  return jsonResponse_(true, result, null);
}

function handleClaimRekapInput_(payload) {
  var session = requireAuth_(payload, ['SUPERADMIN', 'PENYELENGGARA', 'JURI']);
  var kodeEvent = assertEventScope_(session, payload.kodeEvent || session.kodeEvent);
  var jenjang = String(payload.jenjang || '').trim();
  var noTampil = String(payload.noTampil || '').trim();
  var juriSlot = Number(payload.juriSlot);
  if (!jenjang || !noTampil || !Number.isInteger(juriSlot) || juriSlot < 1) {
    return jsonResponse_(false, null, 'Jenjang, nomor tampil, dan slot Juri wajib valid.');
  }
  if (session.peran === 'JURI' &&
      (session.jenjangTugas !== jenjang || Number(session.juriSlot) !== juriSlot)) {
    return jsonResponse_(false, null, 'Juri hanya dapat mengambil claim untuk jenjang dan slot tugasnya.');
  }

  var result = withScriptLock_(function () {
    var opened = openEventSpreadsheet_(kodeEvent);
    var overview = parseOverviewRaw_(opened.ss);
    assertActiveJenjang_(overview, jenjang);
    if (!getParticipant_(opened.ss, jenjang, noTampil)) throw new Error('Tim tidak ditemukan.');
    if (juriSlot > juryCountForGrade_(overview, jenjang)) throw new Error('Slot Juri tidak tersedia untuk jenjang ini.');
    var finalized = isTeamFinalized_(opened.ss, jenjang, noTampil);
    if ((finalized || isEventValidated_(overview)) && session.peran !== 'SUPERADMIN') {
      throw new Error('Tim sudah dikunci untuk revisi Super Admin.');
    }

    var cache = CacheService.getScriptCache();
    var cacheKey = softClaimCacheKey_(kodeEvent, jenjang, noTampil, juriSlot);
    var current = getActiveSoftClaim_(kodeEvent, jenjang, noTampil, juriSlot);
    if (current && String(current.username || '').toLowerCase() !== session.username.toLowerCase()) {
      return {
        claimed: false,
        claim: {
          nama: current.nama || current.username,
          username: current.username,
          peran: current.peran,
          expiresAt: current.expiresAt
        }
      };
    }

    var expiresAt = Date.now() + 90000;
    var claim = {
      kodeEvent: kodeEvent,
      jenjang: jenjang,
      noTampil: noTampil,
      juriSlot: juriSlot,
      username: session.username,
      nama: session.nama || session.username,
      peran: session.peran,
      token: current && current.token ? current.token : Utilities.getUuid(),
      expiresAt: expiresAt
    };
    cache.put(cacheKey, JSON.stringify(claim), 90);
    return { claimed: true, claimToken: claim.token, expiresAt: expiresAt };
  });
  return jsonResponse_(true, result, null);
}

function handleReleaseRekapInput_(payload) {
  var session = requireAuth_(payload, ['SUPERADMIN', 'PENYELENGGARA', 'JURI']);
  var kodeEvent = assertEventScope_(session, payload.kodeEvent || session.kodeEvent);
  var jenjang = String(payload.jenjang || '').trim();
  var noTampil = String(payload.noTampil || '').trim();
  var juriSlot = Number(payload.juriSlot);
  var token = String(payload.claimToken || '').trim();
  if (!jenjang || !noTampil || !Number.isInteger(juriSlot) || juriSlot < 1 || !token) {
    return jsonResponse_(false, null, 'Data pembukaan claim tidak valid.');
  }
  if (session.peran === 'JURI' &&
      (session.jenjangTugas !== jenjang || Number(session.juriSlot) !== juriSlot)) {
    return jsonResponse_(false, null, 'Juri tidak berwenang melepas claim pada slot lain.');
  }
  var claim = getActiveSoftClaim_(kodeEvent, jenjang, noTampil, juriSlot);
  if (!claim || claim.username !== session.username || claim.token !== token) {
    return jsonResponse_(true, { released: false }, null);
  }
  CacheService.getScriptCache().remove(softClaimCacheKey_(kodeEvent, jenjang, noTampil, juriSlot));
  return jsonResponse_(true, { released: true }, null);
}

function writeJuriSlotScores_(ss, overview, jenjang, noTampil, juriSlot, scores) {
  var allRubric = getRubricRowsForJuri_(ss, jenjang);
  var teamSheet = ensureJuriTeamSheet_(ss, jenjang, noTampil, overview, allRubric, juriSlot);
  var writes = scores.map(function (item) {
    var row = teamSheet.rowByCode[item.code];
    if (!row) throw new Error('Baris Sheet untuk butir "' + item.code + '" tidak ditemukan.');
    return { row: row, score: item.score };
  }).sort(function (a, b) { return a.row - b.row; });
  var start = 0;
  while (start < writes.length) {
    var end = start + 1;
    while (end < writes.length && writes[end].row === writes[end - 1].row + 1) end++;
    teamSheet.sheet.getRange(writes[start].row, teamSheet.juriColumn, end - start, 1)
      .setValues(writes.slice(start, end).map(function (item) { return [item.score]; }));
    start = end;
  }
  return teamSheet;
}

function handleSaveManualScores_(payload) {
  var session = requireAuth_(payload, ['SUPERADMIN', 'PENYELENGGARA']);
  var kodeEvent = assertEventScope_(session, payload.kodeEvent || session.kodeEvent);
  var jenjang = String(payload.jenjang || '').trim();
  var noTampil = String(payload.noTampil || '').trim();
  var juriSlot = Number(payload.juriSlot);
  var aspectCode = String(payload.aspectCode || '').trim();
  var aspectCodes = Array.isArray(payload.aspectCodes)
    ? payload.aspectCodes.map(function (code) { return String(code || '').trim(); })
      .filter(function (code, index, list) { return code && list.indexOf(code) === index; })
    : (aspectCode ? [aspectCode] : []);
  var source = String(payload.source || 'MANUAL').trim().toUpperCase();
  var claimToken = String(payload.claimToken || '').trim();
  var alasan = String(payload.alasan || '').trim();
  if (!jenjang || !noTampil || !Number.isInteger(juriSlot) || juriSlot < 1 ||
      !aspectCodes.length || !claimToken || !Array.isArray(payload.scores) ||
      ['MANUAL', 'KERTAS', 'OMR'].indexOf(source) === -1) {
    return jsonResponse_(false, null, 'Data tim, slot Juri, aspek, claim, dan nilai wajib valid.');
  }

  var result = withScriptLock_(function () {
    return withIdempotency_(payload, function () {
      var opened = openEventSpreadsheet_(kodeEvent);
      var overview = parseOverviewRaw_(opened.ss);
      assertActiveJenjang_(overview, jenjang);
      if (!getParticipant_(opened.ss, jenjang, noTampil)) throw new Error('Tim tidak ditemukan.');
      var claim = getActiveSoftClaim_(kodeEvent, jenjang, noTampil, juriSlot);
      if (!claim || claim.username !== session.username || claim.token !== claimToken) {
        throw new Error('Claim input berakhir atau telah berpindah ke pengguna lain. Ambil claim kembali.');
      }
      var teamFinalized = isTeamFinalized_(opened.ss, jenjang, noTampil);
      var eventValidated = isEventValidated_(overview);
      if ((teamFinalized || eventValidated) &&
          (session.peran !== 'SUPERADMIN' || !alasan)) {
        throw new Error('Tim terkunci. Revisi hanya oleh Super Admin dan wajib disertai alasan.');
      }

      var aspects = readTabRaw_(opened.ss.getSheetByName('Aspek_Penilaian')).rows;
      var selectedAspectRows = aspects.filter(function (row) {
        return aspectCodes.indexOf(String(row[0] || '').trim()) !== -1 &&
          String(row[3] || '').trim() === jenjang;
      });
      if (selectedAspectRows.length !== aspectCodes.length) {
        throw new Error('Satu atau lebih aspek tidak terdaftar untuk jenjang ini.');
      }
      if (selectedAspectRows.some(function (row) {
        return juriSlot > Math.max(1,
          Math.floor(Number(row[8]) || juryCountForGrade_(overview, jenjang)));
      })) throw new Error('Slot Juri tidak tersedia untuk form ini.');
      var selectedAspectMap = Object.create(null);
      aspectCodes.forEach(function (code) { selectedAspectMap[code] = true; });
      var rubric = getRubricRowsForJuri_(opened.ss, jenjang).filter(function (item) {
        return selectedAspectMap[item.aspectCode];
      });
      if (!rubric.length || payload.scores.length !== rubric.length) {
        throw new Error('Jumlah nilai harus sama dengan jumlah butir pada aspek terpilih.');
      }
      var expected = Object.create(null);
      rubric.forEach(function (item) { expected[item.code] = item; });
      var received = Object.create(null);
      var scores = payload.scores.map(function (item, index) {
        var code = String(item && item.itemCode || '').trim();
        var row = expected[code];
        var score = Number(item && item.score);
        if (!row || received[code]) throw new Error('Kode butir pada nilai ke-' + (index + 1) + ' tidak valid atau duplikat.');
        if (!isFinite(score) || score < 0 || !isFinite(row.maxScore) || score > row.maxScore) {
          throw new Error('Nilai "' + row.name + '" harus antara 0 sampai ' + row.maxScore + '.');
        }
        if (row.aspectType === 'TOMBOL' && row.choices.length &&
            score !== 0 && !row.choices.some(function (value) { return Number(value) === score; })) {
          throw new Error('Nilai ' + score + ' tidak tersedia pada pilihan butir "' + row.name + '".');
        }
        received[code] = true;
        return { code: code, score: score, name: row.name };
      });
      if (Object.keys(received).length !== rubric.length) throw new Error('Semua butir aspek wajib disimpan.');

      var tabName = teamSheetName_(jenjang, noTampil);
      var currentTab = readTabRaw_(opened.ss.getSheetByName(tabName));
      var codeIdx = currentTab.headers.indexOf('Kode_Aba');
      var juryIdx = currentTab.headers.indexOf('J' + juriSlot);
      var oldByCode = Object.create(null);
      currentTab.rows.forEach(function (row) {
        var code = codeIdx >= 0 ? String(row[codeIdx] || '').trim() : '';
        if (code) oldByCode[code] = juryIdx >= 0 ? row[juryIdx] : '';
      });
      writeJuriSlotScores_(opened.ss, overview, jenjang, noTampil, juriSlot, scores);
      var detail = scores.map(function (item) {
        var oldValue = oldByCode[item.code];
        return item.code + ':' + (oldValue == null || oldValue === '' ? '' : oldValue) + '->' + item.score;
      }).join('|');
      var isRevision = teamFinalized || eventValidated;
      appendAuditRow_(
        opened.ss,
        session.username,
        session.peran,
        isRevision ? 'REVISI_NILAI_RESMI' : (source === 'OMR'
          ? 'INPUT_NILAI_OMR' : (source === 'KERTAS' ? 'INPUT_NILAI_KERTAS' : 'INPUT_NILAI_MANUAL')),
        alasan,
        finalTeamLockKey_(jenjang, noTampil) + '|J' + juriSlot + '|SUMBER=' + source +
          '|FORM=' + aspectCodes.join(',') + '|' + detail
      );
      CacheService.getScriptCache().remove(softClaimCacheKey_(kodeEvent, jenjang, noTampil, juriSlot));
      invalidatePublicCache_(kodeEvent);
      return {
        kodeEvent: kodeEvent, jenjang: jenjang, noTampil: noTampil,
        juriSlot: juriSlot, aspectCodes: aspectCodes, jumlahButir: scores.length, revised: isRevision
      };
    });
  });
  return jsonResponse_(true, result, null);
}

function timerConfig_(ss, overview) {
  var tab = readTabRaw_(ss.getSheetByName('Waktu_Penalti'));
  var columns = Object.create(null);
  tab.headers.forEach(function (name, index) {
    var key = timerHeaderKey_(name);
    if (key && columns[key] === undefined) columns[key] = index;
  });
  var getIndex = function (name, fallback) {
    var index = columns[timerHeaderKey_(name)];
    return index === undefined ? fallback : index;
  };
  var codeIndex = getIndex('Kode_Penalti', 0);
  var row = tab.rows.filter(function (item) {
    return String(item[codeIndex] || '').trim() === '__KONFIGURASI_WAKTU__';
  })[0] || [];
  var cell = function (name, fallback) {
    var index = getIndex(name, fallback);
    return row[index] === undefined ? '' : row[index];
  };
  var minimum = cell('Batas_Minimum_Detik', -1);
  var minimumValue = cell('Nilai_Bawah_Minimum', -1);
  var penalties = tab.rows.filter(function (item) {
    return String(item[codeIndex] || '').trim() &&
      String(item[codeIndex] || '').trim() !== '__KONFIGURASI_WAKTU__';
  }).map(function (item) {
    return {
      code: String(item[getIndex('Kode_Penalti', 0)] || '').trim(),
      name: String(item[getIndex('Nama_Pelanggaran', 1)] || '').trim(),
      type: String(item[getIndex('Jenis', 2)] || '').trim().toUpperCase(),
      points: Math.max(0, Number(item[getIndex('Poin_Pengurang', 3)]) || 0),
      unit: String(item[getIndex('Satuan', 6)] || 'KEJADIAN').trim().toUpperCase(),
      disqualification: /^(TRUE|1|YA)$/i.test(String(item[getIndex('Diskualifikasi', 7)] || '')),
      automaticFrom: String(item[getIndex('Otomatis_Dari', 8)] || '').trim().toLowerCase()
    };
  });
  return {
    maxSeconds: Math.max(1, Number(cell('Interval_Detik', 4)) || Number(overview.Durasi_Target_Detik) || 480),
    overtimeRate: Math.max(0, Number(cell('Poin_Pengurang', 3)) || 0),
    overtimeUnit: String(cell('Satuan', 6) || 'DETIK').toUpperCase(),
    rounding: String(cell('Pembulatan', 10) || 'TEPAT').toUpperCase(),
    timePenaltyRealm: String(cell('Ranah_Denda_Waktu', 9) || 'PERINGKAT').toUpperCase(),
    minSeconds: minimum === '' || minimum == null || Number(minimum) <= 0 ? null : Number(minimum),
    minimumRule: String(cell('Aturan_Bawah_Minimum', 12) || 'NONAKTIF').toUpperCase(),
    minimumValue: minimumValue === '' || minimumValue == null ? null : Number(minimumValue),
    penalties: penalties
  };
}

function calculateEventPenalties_(input) {
  var data = input || {};
  var settings = data.time || {};
  var duration = Math.max(0, Math.floor(Number(data.durationSeconds) || 0));
  var maxSeconds = Math.max(1, Math.floor(Number(settings.maxSeconds) || 480));
  var unitSeconds = String(settings.overtimeUnit || 'DETIK').toUpperCase() === 'MENIT' ? 60 : 1;
  var rounding = String(settings.rounding || 'TEPAT').toUpperCase();
  var rate = Math.max(0, Number(settings.overtimeRate) || 0);
  var realm = String(settings.timePenaltyRealm || 'PERINGKAT').toUpperCase() === 'UMUM'
    ? 'UMUM' : 'PERINGKAT';
  var unitsFor = function (seconds) {
    var units = seconds / unitSeconds;
    return rounding === 'NAIK' ? Math.ceil(units) : units;
  };
  var totals = { PERINGKAT: 0, UMUM: 0 };
  var overtime = unitsFor(Math.max(0, duration - maxSeconds)) * rate;
  var missing = duration === 0 || settings.minSeconds == null || settings.minSeconds === ''
    ? 0
    : Math.max(0, Math.floor(Number(settings.minSeconds) || 0) - duration);
  var belowMinimum = 0;
  var scoreCaps = { PERINGKAT: null, UMUM: null };
  var disqualified = false;
  totals[realm] += overtime;
  if (missing > 0) {
    var rule = String(settings.minimumRule || 'NONAKTIF').toUpperCase();
    if (rule === 'POTONG_TETAP') belowMinimum = Math.max(0, Number(settings.minimumValue) || 0);
    if (rule === 'POTONG_PER_SATUAN') belowMinimum = unitsFor(missing) * rate;
    if (rule === 'BATAS_NILAI') scoreCaps[realm] = Math.max(0, Number(settings.minimumValue) || 0);
    totals[realm] += belowMinimum;
  }
  var quantities = data.quantities || {};
  (Array.isArray(data.penalties) ? data.penalties : []).forEach(function (penalty) {
    if (!penalty || penalty.automaticFrom === 'stopwatch') return;
    var quantity = Math.max(0, Number(quantities[penalty.code]) || 0);
    if (quantity <= 0) return;
    if (penalty.disqualification) {
      disqualified = true;
      return;
    }
    var penaltyRealm = String(penalty.type || '').toUpperCase() === 'UMUM'
      ? 'UMUM' : 'PERINGKAT';
    totals[penaltyRealm] += quantity * Math.max(0, Number(penalty.points) || 0);
  });
  totals.PERINGKAT = Math.round(totals.PERINGKAT * 100) / 100;
  totals.UMUM = Math.round(totals.UMUM * 100) / 100;
  return {
    peringkat: totals.PERINGKAT,
    umum: totals.UMUM,
    overtime: Math.round(overtime * 100) / 100,
    belowMinimum: Math.round(belowMinimum * 100) / 100,
    scoreCaps: scoreCaps,
    disqualified: disqualified,
    timePenaltyRealm: realm
  };
}

function timerHeaderKey_(value) {
  return String(value == null ? '' : value).trim().toLowerCase();
}

function ensureTimerPenaltyColumns_(sheet) {
  var required = TIMER_LAPANGAN_HEADERS;
  var width = sheet.getLastColumn();
  var headers = width
    ? sheet.getRange(1, 1, 1, width).getValues()[0].map(function (value) {
      return String(value == null ? '' : value).trim();
    })
    : [];
  if (!headers.some(function (value) { return value !== ''; })) {
    headers = required.slice();
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  } else {
    var known = Object.create(null);
    headers.forEach(function (value) {
      var key = timerHeaderKey_(value);
      if (key) known[key] = true;
    });
    var missing = required.filter(function (name) { return !known[timerHeaderKey_(name)]; });
    if (missing.length) {
      sheet.getRange(1, width + 1, 1, missing.length).setValues([missing]);
      headers = headers.concat(missing);
    }
  }
  var columns = Object.create(null);
  headers.forEach(function (name, index) {
    var key = timerHeaderKey_(name);
    if (key && !Object.prototype.hasOwnProperty.call(columns, key)) columns[key] = index;
  });
  return { headers: headers, columns: columns, width: headers.length };
}

function handleSaveTimerLapangan_(payload) {
  var session = requireAuth_(payload, ['SUPERADMIN', 'PENYELENGGARA', 'JURI', 'STOPWATCH']);
  var kodeEvent = assertEventScope_(session, payload.kodeEvent || session.kodeEvent);
  var jenjang = String(payload.jenjang || '').trim();
  var noTampil = String(payload.noTampil || '').trim();
  var tasks = parseJuriTasks_(session.tugas);
  var isPenaltyJudge = session.peran === 'JURI' && tasks.indexOf('PENGURANGAN') !== -1;
  var isStopwatch = session.peran === 'STOPWATCH';
  var penaltyOnly = payload.penaltyOnly === true;
  if (payload.clientRole === 'JURI' &&
      (session.peran !== 'JURI' ||
       String(payload.clientUsername || '').toLowerCase() !== String(session.username || '').toLowerCase())) {
    throw new Error('Akses ditolak.');
  }
  if (payload.clientRole === 'STOPWATCH' &&
      (session.peran !== 'STOPWATCH' ||
       String(payload.clientUsername || '').toLowerCase() !== String(session.username || '').toLowerCase())) {
    throw new Error('Akses ditolak.');
  }
  if (session.peran === 'JURI' && !isPenaltyJudge) throw new Error('Akses ditolak.');
  if (isStopwatch && penaltyOnly) throw new Error('Akses ditolak.');
  if (isPenaltyJudge && (payload.status || payload.waktuMulai || payload.waktuSelesai)) {
    throw new Error('Akses ditolak.');
  }
  var status = isPenaltyJudge ? '' : String(payload.status || '').trim().toUpperCase();
  var startAt = String(payload.waktuMulai || '').trim();
  var stopAt = String(payload.waktuSelesai || '').trim();
  var hasPenaltyDetails = Array.isArray(payload.penaltiManual);
  var hasRankPenalty = payload.penaltiPeringkatManual != null;
  var hasGeneralPenalty = !hasPenaltyDetails &&
    (payload.penaltiUmumManual != null || payload.penaltiManual != null);
  var manualPenaltyPeringkat = Number(payload.penaltiPeringkatManual == null ? 0 : payload.penaltiPeringkatManual);
  var manualPenaltyUmum = Number(payload.penaltiUmumManual == null
    ? (!hasPenaltyDetails && payload.penaltiManual != null ? payload.penaltiManual : 0)
    : payload.penaltiUmumManual);
  var alasan = String(payload.alasan || '').trim();
  if (!jenjang || !noTampil || (!isPenaltyJudge &&
      ['BELUM', 'BERJALAN', 'SELESAI', 'DQ'].indexOf(status) === -1) ||
      (hasRankPenalty && (!isFinite(manualPenaltyPeringkat) || manualPenaltyPeringkat < 0)) ||
      (hasGeneralPenalty && (!isFinite(manualPenaltyUmum) || manualPenaltyUmum < 0))) {
    return jsonResponse_(false, null, 'Status timer dan data penalti tidak valid.');
  }
  var startMs = startAt ? Date.parse(startAt) : NaN;
  var stopMs = stopAt ? Date.parse(stopAt) : NaN;
  var submittedDuration = Number(payload.durasiDetik);
  var submittedDurationMs = Number(payload.durasiMilidetik);
  if (isStopwatch &&
      (status !== 'SELESAI' || !startAt || !stopAt || !isFinite(startMs) || !isFinite(stopMs) ||
       stopMs < startMs || !isFinite(submittedDuration) || submittedDuration < 0 ||
       Math.floor(submittedDuration) !== Math.floor((stopMs - startMs) / 1000) ||
       !isFinite(submittedDurationMs) || submittedDurationMs < 0 ||
       Math.floor(submittedDurationMs) !== stopMs - startMs)) {
    return jsonResponse_(false, null, 'Data waktu stopwatch tidak valid.');
  }
  if (!isPenaltyJudge && !isStopwatch &&
      ((startAt && !isFinite(startMs)) || (stopAt && !isFinite(stopMs)) ||
      (status === 'BERJALAN' && !isFinite(startMs)) ||
      (status === 'SELESAI' && (!isFinite(startMs) || !isFinite(stopMs) || stopMs < startMs)))) {
    return jsonResponse_(false, null, 'Waktu mulai/selesai timer tidak valid.');
  }

  var result = withScriptLock_(function () {
    return withIdempotency_(payload, function () {
      var opened = openEventSpreadsheet_(kodeEvent);
      var overview = parseOverviewRaw_(opened.ss);
      assertActiveJenjang_(overview, jenjang);
      var participant = getParticipant_(opened.ss, jenjang, noTampil);
      if (!participant) throw new Error('Tim tidak ditemukan.');
      var sheet = opened.ss.getSheetByName('Timer_Lapangan');
      if (!sheet) throw new Error('Tab Timer_Lapangan tidak ditemukan.');
      var timerHeader = ensureTimerPenaltyColumns_(sheet);
      var current = readTabRaw_(sheet);
      var targetRow = 0;
      current.rows.forEach(function (row, index) {
        if (String(row[timerHeader.columns[timerHeaderKey_('No_Tampil')]] || '').trim() === noTampil &&
            String(row[timerHeader.columns[timerHeaderKey_('Jenjang')]] || '').trim() === jenjang) {
          targetRow = index + 2;
        }
      });
      var name = participant.namaTim || participant.sekolah || noTampil;
      var values = Array(timerHeader.width).fill('');
      if (targetRow) {
        values = sheet.getRange(targetRow, 1, 1, timerHeader.width).getValues()[0];
      }
      var indexOf = function (name) { return timerHeader.columns[timerHeaderKey_(name)]; };
      var old = {
        start: values[indexOf('Waktu_Mulai')] || '',
        stop: values[indexOf('Waktu_Selesai')] || '',
        duration: Number(values[indexOf('Durasi_Detik')]) || 0,
        durationMs: Number(values[indexOf('Durasi_Milidetik')]) ||
          (Number(values[indexOf('Durasi_Detik')]) || 0) * 1000,
        status: String(values[indexOf('Status')] || 'BELUM').trim().toUpperCase(),
        rankPenalty: Number(values[indexOf('Penalti_Peringkat')]) || 0,
        generalPenalty: Number(values[indexOf('Penalti_Umum')]) || 0,
        manualJson: String(values[indexOf('Penalti_Manual_JSON')] || ''),
        rankCap: values[indexOf('Batas_Nilai_Peringkat')] || '',
        generalCap: values[indexOf('Batas_Nilai_Umum')] || ''
      };
      var isFinal = isTeamFinalized_(opened.ss, jenjang, noTampil) || isEventValidated_(overview);
      if (isFinal && (session.peran !== 'SUPERADMIN' || !alasan)) {
        throw new Error('Akses ditolak.');
      }
      if (isStopwatch) {
        if (payload.penaltiPeringkatManual != null || payload.penaltiUmumManual != null ||
            payload.penaltiManual != null || isFinal || status !== 'SELESAI' ||
            old.status === 'SELESAI' || old.status === 'DQ') throw new Error('Akses ditolak.');
        startMs = startAt ? Date.parse(startAt) : NaN;
        stopMs = stopAt ? Date.parse(stopAt) : NaN;
      }
      var timerChanged = status !== old.status ||
        String(startAt || '') !== String(old.start || '') ||
        String(stopAt || '') !== String(old.stop || '');
      if (!isStopwatch && !isPenaltyJudge &&
          (old.status === 'SELESAI' || old.status === 'DQ') &&
          timerChanged && !alasan) {
        throw new Error('Alasan koreksi waktu wajib diisi.');
      }
      if (isPenaltyJudge && isFinal) throw new Error('Akses ditolak.');
      var resultingStatus = isPenaltyJudge ? old.status : status;
      var duration = isPenaltyJudge ? old.duration :
        (status === 'SELESAI' || status === 'DQ'
          ? (isFinite(startMs) && isFinite(stopMs) ? Math.floor((stopMs - startMs) / 1000) : 0)
          : 0);
      var durationMs = isPenaltyJudge ? old.durationMs :
        (status === 'SELESAI' || status === 'DQ'
          ? (isFinite(startMs) && isFinite(stopMs) ? Math.max(0, stopMs - startMs) : 0)
          : 0);
      var config = timerConfig_(opened.ss, overview);
      var penaltyQuantities = Object.create(null);
      var storedPenaltyRecord = { counts: Object.create(null), legacy: null };
      if (old.manualJson) {
        try {
          var parsedPenaltyRecord = JSON.parse(old.manualJson);
          if (parsedPenaltyRecord && parsedPenaltyRecord.counts) {
            storedPenaltyRecord = parsedPenaltyRecord;
          } else if (parsedPenaltyRecord && typeof parsedPenaltyRecord === 'object') {
            storedPenaltyRecord.counts = parsedPenaltyRecord;
          }
        } catch (error) {
          throw new Error('Data rincian penalti tersimpan tidak valid.');
        }
      }
      if (hasPenaltyDetails) {
        var seenPenaltyCodes = Object.create(null);
        payload.penaltiManual.forEach(function (item, index) {
          if (!item || typeof item !== 'object') throw new Error('Jumlah penalti baris ' + (index + 1) + ' tidak valid.');
          var code = String(item.code || '').trim();
          var quantity = Number(item.quantity);
          var setting = config.penalties.filter(function (candidate) {
            return candidate.code === code && candidate.automaticFrom !== 'stopwatch';
          })[0];
          if (!setting || seenPenaltyCodes[code] || !isFinite(quantity) ||
              quantity < 0 || !Number.isInteger(quantity)) {
            throw new Error('Jumlah penalti manual tidak valid atau kode tidak terdaftar.');
          }
          seenPenaltyCodes[code] = true;
          penaltyQuantities[code] = quantity;
        });
      } else {
        penaltyQuantities = hasRankPenalty || hasGeneralPenalty
          ? Object.create(null)
          : (storedPenaltyRecord.counts || Object.create(null));
      }
      var penaltyResult = calculateEventPenalties_({
        durationSeconds: duration,
        time: config,
        penalties: config.penalties,
        quantities: penaltyQuantities
      });
      var oldPenaltyResult = calculateEventPenalties_({
        durationSeconds: old.duration,
        time: config,
        penalties: config.penalties,
        quantities: storedPenaltyRecord.counts || Object.create(null)
      });
      var legacyPenalty = storedPenaltyRecord.legacy &&
        typeof storedPenaltyRecord.legacy === 'object'
        ? {
          PERINGKAT: Math.max(0, Number(storedPenaltyRecord.legacy.PERINGKAT) || 0),
          UMUM: Math.max(0, Number(storedPenaltyRecord.legacy.UMUM) || 0)
        }
        : {
          PERINGKAT: Math.max(0, old.rankPenalty - oldPenaltyResult.peringkat),
          UMUM: Math.max(0, old.generalPenalty - oldPenaltyResult.umum)
        };
      if (hasRankPenalty) legacyPenalty.PERINGKAT = manualPenaltyPeringkat;
      if (hasGeneralPenalty) legacyPenalty.UMUM = manualPenaltyUmum;
      if (!hasPenaltyDetails && !old.manualJson && !hasRankPenalty && !hasGeneralPenalty) {
        legacyPenalty.PERINGKAT = Math.max(0, old.rankPenalty - oldPenaltyResult.peringkat);
        legacyPenalty.UMUM = Math.max(0, old.generalPenalty - oldPenaltyResult.umum);
      }
      var totalPenaltyPeringkat = penaltyResult.peringkat;
      var totalPenaltyUmum = penaltyResult.umum;
      totalPenaltyPeringkat += legacyPenalty.PERINGKAT;
      totalPenaltyUmum += legacyPenalty.UMUM;
      totalPenaltyPeringkat = Math.round(totalPenaltyPeringkat * 100) / 100;
      totalPenaltyUmum = Math.round(totalPenaltyUmum * 100) / 100;
      resultingStatus = penaltyResult.disqualified ? 'DQ' : resultingStatus;
      var totalPenalty = totalPenaltyPeringkat + totalPenaltyUmum;
      values[timerHeader.columns[timerHeaderKey_('No_Tampil')]] = noTampil;
      values[timerHeader.columns[timerHeaderKey_('Nama_Tim')]] = safeSheetText_(name);
      values[timerHeader.columns[timerHeaderKey_('Jenjang')]] = jenjang;
      if (!isPenaltyJudge) {
        values[indexOf('Waktu_Mulai')] = startAt;
        values[indexOf('Waktu_Selesai')] = stopAt;
      }
      values[timerHeader.columns[timerHeaderKey_('Durasi_Detik')]] = duration;
      values[indexOf('Durasi_Milidetik')] = durationMs;
      values[timerHeader.columns[timerHeaderKey_('Penalti_Poin')]] = totalPenalty;
      values[timerHeader.columns[timerHeaderKey_('Status')]] = resultingStatus;
      values[timerHeader.columns[timerHeaderKey_('Penalti_Peringkat')]] = totalPenaltyPeringkat;
      values[timerHeader.columns[timerHeaderKey_('Penalti_Umum')]] = totalPenaltyUmum;
      values[indexOf('Penalti_Manual_JSON')] = JSON.stringify({
        counts: penaltyQuantities,
        legacy: legacyPenalty
      });
      values[indexOf('Batas_Nilai_Peringkat')] = penaltyResult.scoreCaps.PERINGKAT == null
        ? '' : penaltyResult.scoreCaps.PERINGKAT;
      values[indexOf('Batas_Nilai_Umum')] = penaltyResult.scoreCaps.UMUM == null
        ? '' : penaltyResult.scoreCaps.UMUM;
      var writeRow = targetRow || sheet.getLastRow() + 1;
      sheet.getRange(writeRow, 1, 1, timerHeader.width).setValues([values]);
      appendAuditRow_(
        opened.ss,
        session.username,
        session.peran,
        isPenaltyJudge ? 'SIMPAN_PENALTI_JURI'
          : (penaltyOnly ? 'SIMPAN_PENALTI_MANUAL'
          : (isFinal || ((old.status === 'SELESAI' || old.status === 'DQ') && timerChanged)
            ? 'REVISI_TIMER_LAPANGAN' : 'SIMPAN_TIMER_LAPANGAN')),
        alasan,
        noTampil + '|' + jenjang + '|mulai=' + old.start + '->' + startAt +
          '|selesai=' + old.stop + '->' + stopAt +
          '|durasi=' + old.duration + '->' + duration +
          '|durasi_ms=' + old.durationMs + '->' + durationMs +
          '|penalti_peringkat=' + old.rankPenalty + '->' + totalPenaltyPeringkat +
          '|penalti_umum=' + old.generalPenalty + '->' + totalPenaltyUmum +
          '|rincian=' + old.manualJson + '->' + JSON.stringify({
            counts: penaltyQuantities, legacy: legacyPenalty
          }) +
          '|batas_nilai=' + old.rankCap + '/' + old.generalCap + '->' +
          String(penaltyResult.scoreCaps.PERINGKAT == null ? '' : penaltyResult.scoreCaps.PERINGKAT) + '/' +
          String(penaltyResult.scoreCaps.UMUM == null ? '' : penaltyResult.scoreCaps.UMUM) +
          '|status=' + old.status + '->' + resultingStatus
      );
      invalidatePublicCache_(kodeEvent);
      return {
        noTampil: noTampil,
        jenjang: jenjang,
        durasi: duration,
        penaltiPoin: totalPenalty,
        penaltiPeringkat: totalPenaltyPeringkat,
        penaltiUmum: totalPenaltyUmum,
        status: resultingStatus
      };
    });
  });
  return jsonResponse_(true, result, null);
}

function writeOverviewValue_(ss, key, value) {
  var sheet = ss.getSheetByName('Overview');
  if (!sheet) throw new Error('Tab Overview tidak ditemukan.');
  var data = readTabRaw_(sheet);
  for (var i = 0; i < data.rows.length; i++) {
    if (String(data.rows[i][0] || '').trim() === key) {
      sheet.getRange(i + 2, 2).setValue(value);
      return;
    }
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, 2).setValues([['Kunci', 'Nilai']]);
  }
  sheet.getRange(sheet.getLastRow() + 1, 1, 1, 2).setValues([[key, value]]);
}

function handleSetScoringMethod_(payload) {
  var session = requireAuth_(payload, ['SUPERADMIN']);
  var kodeEvent = assertEventScope_(session, payload.kodeEvent || session.kodeEvent);
  var method = String(payload.metode || '').trim().toUpperCase();
  var alasan = String(payload.alasan || '').trim();
  if (['DIGITAL', 'KERTAS'].indexOf(method) === -1) {
    return jsonResponse_(false, null, 'Metode nilai harus Digital atau Kertas.');
  }
  if (!alasan) return jsonResponse_(false, null, 'Alasan alih metode wajib diisi.');
  var result = withScriptLock_(function () {
    return withIdempotency_(payload, function () {
      var opened = openEventSpreadsheet_(kodeEvent);
      var oldMethod = String(parseOverviewRaw_(opened.ss).Metode_Input_Nilai || 'DIGITAL').toUpperCase();
      writeOverviewValue_(opened.ss, 'Metode_Input_Nilai', method);
      appendAuditRow_(opened.ss, session.username, session.peran, 'ALIH_METODE_NILAI',
        alasan, oldMethod + '->' + method);
      return { metode: method };
    });
  });
  return jsonResponse_(true, result, null);
}

function teamScoresComplete_(ss, overview, jenjang, noTampil) {
  var rubric = getRubricRowsForJuri_(ss, jenjang);
  if (!rubric.length) return false;
  var juryCountByAspect = Object.create(null);
  var aspectRows = readTabRaw_(ss.getSheetByName('Aspek_Penilaian')).rows;
  aspectRows.forEach(function (row) {
    if (String(row[3] || '').trim() !== jenjang) return;
    var code = String(row[0] || '').trim();
    if (code) {
      juryCountByAspect[code] = Math.max(1,
        Math.floor(Number(row[8]) || juryCountForGrade_(overview, jenjang)));
    }
  });
  var timerRows = readTabRaw_(ss.getSheetByName('Timer_Lapangan')).rows;
  var dq = timerRows.some(function (row) {
    return String(row[0] || '').trim() === noTampil &&
      String(row[2] || '').trim() === jenjang &&
      String(row[7] || '').trim().toUpperCase() === 'DQ';
  });
  if (dq) return true;
  var tab = readTabRaw_(ss.getSheetByName(teamSheetName_(jenjang, noTampil)));
  if (!tab.rows.length) return false;
  var codeIndex = tab.headers.indexOf('Kode_Aba');
  var rowByCode = Object.create(null);
  tab.rows.forEach(function (row) {
    var code = codeIndex >= 0 ? String(row[codeIndex] || '').trim() : '';
    if (code) rowByCode[code] = row;
  });
  for (var i = 0; i < rubric.length; i++) {
    var juryCount = juryCountByAspect[rubric[i].aspectCode] ||
      juryCountForGrade_(overview, jenjang);
    for (var slot = 1; slot <= juryCount; slot++) {
      var colIndex = tab.headers.indexOf('J' + slot);
      if (colIndex < 0) return false;
      var row = rowByCode[rubric[i].code];
      var score = Number(row && row[colIndex]);
      if (!row || row[colIndex] === '' || !isFinite(score) || score < 0 || score > rubric[i].maxScore) {
        return false;
      }
    }
  }
  return true;
}

function handleValidateFinalTeam_(payload) {
  var session = requireAuth_(payload, ['SUPERADMIN', 'PENYELENGGARA']);
  var kodeEvent = assertEventScope_(session, payload.kodeEvent || session.kodeEvent);
  var jenjang = String(payload.jenjang || '').trim();
  var noTampil = String(payload.noTampil || '').trim();
  var alasan = String(payload.alasan || '').trim();
  if (!jenjang || !noTampil) return jsonResponse_(false, null, 'Jenjang dan nomor tampil wajib diisi.');
  var result = withScriptLock_(function () {
    return withIdempotency_(payload, function () {
      var opened = openEventSpreadsheet_(kodeEvent);
      var overview = parseOverviewRaw_(opened.ss);
      assertActiveJenjang_(overview, jenjang);
      if (!getParticipant_(opened.ss, jenjang, noTampil)) throw new Error('Tim tidak ditemukan.');
      if (isTeamFinalized_(opened.ss, jenjang, noTampil)) {
        return { noTampil: noTampil, jenjang: jenjang, finalized: true, alreadyFinalized: true };
      }
      if (!teamScoresComplete_(opened.ss, overview, jenjang, noTampil)) {
        throw new Error('Tim belum siap final: lengkapi semua nilai Juri atau tandai DQ pada Timer Lapangan.');
      }
      appendAuditRow_(opened.ss, session.username, session.peran, 'VALIDASI_FINAL_TIM',
        alasan, finalTeamLockKey_(jenjang, noTampil));
      return { noTampil: noTampil, jenjang: jenjang, finalized: true };
    });
  });
  return jsonResponse_(true, result, null);
}

function hashPinsInAccountWrite_(tabName, values, startRow, ov) {
  if (tabName === 'Daftar_Juri') {
    return values.map(function (r, idx) {
      if (startRow === 1 && idx === 0) return r;
      var copy = r.slice();
      var rawPin = String(copy[3] || '').trim();
      if (rawPin && !isStoredPinHash_(rawPin)) copy[3] = hashPin_(rawPin);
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
        else if (raw && !isStoredPinHash_(raw)) copy[1] = hashPin_(raw);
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
            var hashed = pinSource && !isStoredPinHash_(pinSource) ? hashPin_(pinSource) : pinSource;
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
  if (session.peran === 'JURI') {
    return jsonResponse_(false, null, 'Juri harus mengirim nilai melalui aksi submitJuriScores.');
  }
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

      if (tabName === 'Peserta' || tabName === 'Daftar_Juri') {
        throw new Error('Gunakan aksi manajemen khusus untuk mengubah data ' + tabName + '.');
      }
      if (tabName === 'Overview' && values.some(function (row) {
        return ['Penyelenggara_Username', 'Penyelenggara_Nama', 'Penyelenggara_PIN_Hash', 'Akun_Penyelenggara_JSON']
          .indexOf(String(row[0] || '').trim()) !== -1;
      })) {
        throw new Error('Akun Penyelenggara kini dikelola secara global oleh Super Admin.');
      }
      if (tabName === 'Audit_Log') {
        throw new Error('Tab Audit_Log hanya boleh ditulis melalui sistem audit.');
      }
      if (tabName === 'Timer_Lapangan') {
        throw new Error('Gunakan aksi saveTimerLapangan agar timer tim tidak menimpa baris lain.');
      }
      if (tabName === 'Overview' && values.some(function (row) {
        return String(row[0] || '').trim() === 'Metode_Input_Nilai';
      })) {
        throw new Error('Hanya Super Admin melalui aksi setScoringMethod yang dapat mengubah metode input.');
      }

      var isOfficial = isOfficialScoreTab_(tabName);
      var isValidated = isEventValidated_(ov);
      var isTeamTab = /^TIM_/i.test(tabName);
      var teamIdentity = isTeamTab ? getParticipantByTeamTabName_(opened.ss, tabName) : null;
      if (isTeamTab && !teamIdentity) throw new Error('Tab tim tidak sesuai dengan daftar peserta event.');
      var teamFinalized = teamIdentity &&
        isTeamFinalized_(opened.ss, teamIdentity.jenjang, teamIdentity.noTampil);
      var derivedResultsLocked = /^(OLAH_DATA_|RANKING_)/i.test(tabName) &&
        getFinalizedTeams_(opened.ss).length > 0;

      if (session.peran === 'PENYELENGGARA' && isOfficial && isValidated) {
        throw new Error('Nilai resmi sudah divalidasi. Hanya Super Admin yang dapat melakukan revisi.');
      }
      if (session.peran === 'PENYELENGGARA' && teamFinalized) {
        throw new Error('Tim sudah divalidasi final. Hanya Super Admin yang dapat melakukan revisi.');
      }
      if (session.peran === 'PENYELENGGARA' && derivedResultsLocked) {
        throw new Error('Hasil turunan terkait tim final hanya dapat direvisi oleh Super Admin.');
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
      if (session.peran === 'SUPERADMIN' && teamFinalized && !alasan) {
        throw new Error('Alasan revisi wajib diisi untuk tim yang telah divalidasi final.');
      }
      if (session.peran === 'SUPERADMIN' && derivedResultsLocked && !alasan) {
        throw new Error('Alasan revisi wajib diisi untuk hasil dari tim final.');
      }

      var sh = opened.ss.getSheetByName(tabName) || opened.ss.insertSheet(tabName);
      var numRows = values.length;
      var numCols = values[0].length;
      var oldSlice = sh.getRange(startRow, startCol, numRows, numCols).getValues();
      var sanitizedValues = hashPinsInAccountWrite_(tabName, values, startRow, ov);

      sh.getRange(startRow, startCol, numRows, numCols).setValues(sanitizedValues);

      if (isOfficial && (isValidated || teamFinalized || derivedResultsLocked)) {
        appendAuditRow_(
          opened.ss,
          session.username,
          session.peran,
          (teamFinalized || derivedResultsLocked) ? 'REVISI_NILAI_RESMI' : 'REVISI_NILAI:' + tabName,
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

  if (!tabName || tabName === 'Audit_Log' || tabName === 'Timer_Lapangan' || tabName === 'Overview') {
    return jsonResponse_(false, null, 'Tab tidak valid atau dilindungi dari penghapusan.');
  }
  if (tabName === 'Peserta' || tabName === 'Daftar_Juri') {
    return jsonResponse_(false, null, 'Gunakan aksi manajemen khusus untuk mengubah data ' + tabName + '.');
  }

  var result = withScriptLock_(function () {
    return withIdempotency_(payload, function () {
      var opened = openEventSpreadsheet_(kodeEvent);
      var ov = parseOverviewRaw_(opened.ss);
      var isOfficial = isOfficialScoreTab_(tabName);
      var isValidated = isEventValidated_(ov);
      var isTeamTab = /^TIM_/i.test(tabName);
      var teamIdentity = isTeamTab ? getParticipantByTeamTabName_(opened.ss, tabName) : null;
      if (isTeamTab && !teamIdentity) throw new Error('Tab tim tidak sesuai dengan daftar peserta event.');
      var teamFinalized = teamIdentity &&
        isTeamFinalized_(opened.ss, teamIdentity.jenjang, teamIdentity.noTampil);
      var derivedResultsLocked = /^(OLAH_DATA_|RANKING_)/i.test(tabName) &&
        getFinalizedTeams_(opened.ss).length > 0;

      if (session.peran === 'PENYELENGGARA' && isOfficial && isValidated) {
        throw new Error('Nilai resmi sudah divalidasi. Hanya Super Admin yang berwenang mengubahnya.');
      }
      if (session.peran === 'PENYELENGGARA' && teamFinalized) {
        throw new Error('Tim sudah divalidasi final. Hanya Super Admin yang berwenang mengubahnya.');
      }
      if (session.peran === 'PENYELENGGARA' && derivedResultsLocked) {
        throw new Error('Hasil turunan terkait tim final hanya dapat diubah oleh Super Admin.');
      }
      if (session.peran === 'SUPERADMIN' && isOfficial &&
          (isValidated || teamFinalized || derivedResultsLocked) && !alasan) {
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

      if (isOfficial && (isValidated || teamFinalized || derivedResultsLocked)) {
        appendAuditRow_(
          opened.ss,
          session.username,
          session.peran,
          (teamFinalized || derivedResultsLocked) ? 'REVISI_NILAI_RESMI' : 'CLEAR_TAB:' + tabName,
          alasan,
          'Baris dibersihkan'
        );
      }
      invalidatePublicCache_(kodeEvent);
      return { tab: tabName, cleared: true };
    });
  });

  return jsonResponse_(true, result, null);
}

function normalizeJenjangList_(value) {
  var parts = Array.isArray(value) ? value : String(value || '').split(',');
  var out = [];
  parts.forEach(function (p) {
    var s = String(p || '').trim();
    if (JENJANG_LIST.indexOf(s) !== -1 && out.indexOf(s) === -1) out.push(s);
  });
  return out;
}

function parseAspekTugas_(value) {
  if (Array.isArray(value)) {
    return value.map(function (item) { return String(item || '').trim(); }).filter(function (item, idx, list) {
      return item && list.indexOf(item) === idx;
    });
  }
  var raw = String(value || '').trim();
  if (!raw) return [];
  if (raw.charAt(0) === '[') {
    var parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      throw new Error('Daftar penugasan aspek Juri tidak valid.');
    }
    if (!Array.isArray(parsed)) throw new Error('Daftar penugasan aspek Juri harus berupa array.');
    return parseAspekTugas_(parsed);
  }
  return parseAspekTugas_(raw.split(','));
}

function assertValidPin_(pin, label) {
  if (!/^\d{4,6}$/.test(String(pin || '').trim())) {
    throw new Error((label || 'PIN') + ' harus terdiri dari 4 sampai 6 digit.');
  }
}

function assertActiveJenjang_(overview, jenjang) {
  if (JENJANG_LIST.indexOf(jenjang) === -1 ||
      normalizeJenjangList_(overview.Jenjang_Aktif).indexOf(jenjang) === -1) {
    throw new Error('Jenjang tidak aktif atau tidak valid untuk event ini.');
  }
}

function participantHasData_(row) {
  return (row || []).some(function (value) { return String(value == null ? '' : value).trim() !== ''; });
}

function safeSheetText_(value) {
  var text = String(value == null ? '' : value).trim();
  return /^[=+\-@]/.test(text) ? "'" + text : text;
}

function writeTableBlock_(sheet, headers, rows) {
  var block = [headers].concat(rows);
  var oldLastRow = sheet.getLastRow();
  var width = Math.max(headers.length, sheet.getLastColumn() || headers.length);
  sheet.getRange(1, 1, block.length, headers.length).setValues(block);
  if (oldLastRow > block.length) {
    sheet.getRange(block.length + 1, 1, oldLastRow - block.length, width).clearContent();
  }
}

function ensureScoringHeaders_(sheet, requiredHeaders) {
  var headers = readTabRaw_(sheet).headers;
  var map = Object.create(null);
  headers.forEach(function (value, index) {
    var key = String(value || '').trim().toLowerCase();
    if (key) map[key] = index;
  });
  var missing = requiredHeaders.filter(function (name) {
    return map[name.toLowerCase()] === undefined;
  });
  if (missing.length) {
    sheet.getRange(1, headers.length + 1, 1, missing.length).setValues([missing]);
    missing.forEach(function (name, index) {
      map[name.toLowerCase()] = headers.length + index;
    });
    headers = headers.concat(missing);
  }
  return { headers: headers, columns: map };
}

function scoringRowFromObject_(headers, values) {
  var row = [];
  headers.forEach(function (header) {
    var key = String(header || '').trim();
    row.push(Object.prototype.hasOwnProperty.call(values, key) ? values[key] : '');
  });
  return row;
}

function scoringObjectFromRow_(headers, row) {
  var values = {};
  headers.forEach(function (header, index) {
    var key = String(header || '').trim();
    if (key) values[key] = row[index] === undefined ? '' : row[index];
  });
  return values;
}

function replaceScoringRowsForGrade_(sheet, requiredHeaders, jenjang, replacementRows) {
  var header = ensureScoringHeaders_(sheet, requiredHeaders);
  var current = readTabRaw_(sheet);
  var gradeIndex = header.columns.jenjang;
  var preserved = current.rows.filter(function (row) {
    return String(row[gradeIndex] || '').trim() !== jenjang && participantHasData_(row);
  }).map(function (row) {
    var copy = row.slice(0, header.headers.length);
    while (copy.length < header.headers.length) copy.push('');
    return copy;
  });
  var rows = preserved.concat(replacementRows.map(function (row) {
    return scoringRowFromObject_(header.headers, row);
  }));
  var block = [header.headers].concat(rows);
  var oldLastRow = sheet.getLastRow();
  sheet.getRange(1, 1, block.length, header.headers.length).setValues(block);
  if (oldLastRow > block.length) {
    sheet.getRange(block.length + 1, 1, oldLastRow - block.length, header.headers.length).clearContent();
  }
  return header;
}

function registerUniqueUsername_(used, username, label) {
  var key = String(username || '').trim().toLowerCase();
  if (!key) throw new Error('Username ' + (label || '') + ' wajib diisi.');
  if (used[key]) throw new Error('Username "' + username + '" sudah digunakan pada event ini.');
  used[key] = true;
}

function getOrganizerAccounts_(overview) {
  var extras;
  try {
    extras = JSON.parse(overview.Akun_Penyelenggara_JSON || '[]');
  } catch (e) {
    throw new Error('Data akun Penyelenggara di Overview tidak valid.');
  }
  if (!Array.isArray(extras)) throw new Error('Data akun Penyelenggara harus berupa daftar.');
  var accounts = [];
  var primaryUsername = String(overview.Penyelenggara_Username || '').trim();
  if (primaryUsername) {
    accounts.push({
      username: primaryUsername,
      nama: String(overview.Penyelenggara_Nama || 'Penyelenggara').trim(),
      pinHash: String(overview.Penyelenggara_PIN_Hash || '').trim()
    });
  }
  extras.forEach(function (account) {
    if (!account || !String(account.username || '').trim()) return;
    accounts.push({
      username: String(account.username).trim(),
      nama: String(account.nama || 'Penyelenggara').trim(),
      pinHash: String(account.pinHash || '').trim()
    });
  });
  return accounts;
}

function handleSaveParticipants_(payload) {
  var session = requireAuth_(payload, ['SUPERADMIN', 'PENYELENGGARA']);
  var kodeEvent = assertEventScope_(session, payload.kodeEvent || session.kodeEvent);
  var jenjang = String(payload.jenjang || '').trim();
  var incoming = payload.participants;
  if (!Array.isArray(incoming)) return jsonResponse_(false, null, 'Daftar peserta harus berupa array.');

  var result = withScriptLock_(function () {
    return withIdempotency_(payload, function () {
      var opened = openEventSpreadsheet_(kodeEvent);
      var overview = parseOverviewRaw_(opened.ss);
      assertActiveJenjang_(overview, jenjang);
      var sheet = opened.ss.getSheetByName('Peserta');
      if (!sheet) throw new Error('Tab Peserta tidak ditemukan.');
      ensureEventRoleColumns_(opened.ss);
      var current = readTabRaw_(sheet).rows;
      var kept = current.filter(function (row) {
        return String(row[1] || '').trim() !== jenjang && participantHasData_(row);
      }).map(function (row) {
        var copy = row.slice(0, EVENT_PARTICIPANT_HEADERS.length);
        while (copy.length < EVENT_PARTICIPANT_HEADERS.length) copy.push('');
        return copy;
      });

      var seenNumbers = {};
      var rows = incoming.map(function (item, idx) {
        if (!item || typeof item !== 'object') throw new Error('Data peserta baris ' + (idx + 1) + ' tidak valid.');
        var rowJenjang = String(item.jenjang || jenjang).trim();
        if (rowJenjang !== jenjang) throw new Error('Semua peserta harus berada pada jenjang yang sedang dipilih.');
        var noTampil = safeSheetText_(item.noTampil);
        var namaSekolah = safeSheetText_(item.namaSekolah || item.asalSekolah);
        var namaTim = safeSheetText_(item.namaTim);
        if (!namaSekolah) throw new Error('Nama sekolah wajib diisi pada baris peserta ' + (idx + 1) + '.');
        var key = noTampil.toLowerCase();
        if (key && seenNumbers[key]) {
          throw new Error('Nomor tampil "' + noTampil + '" digunakan lebih dari sekali pada jenjang ' + jenjang + '.');
        }
        if (key) seenNumbers[key] = true;
        return [
          noTampil,
          jenjang,
          namaTim,
          namaSekolah,
          safeSheetText_(item.namaPelatih),
          safeSheetText_(item.waPelatih),
          String(item.status || 'Terdaftar').trim(),
          safeSheetText_(item.regu)
        ];
      });

      writeTableBlock_(sheet, EVENT_PARTICIPANT_HEADERS, kept.concat(rows));
      appendAuditRow_(
        opened.ss,
        session.username,
        session.peran,
        'SIMPAN_PESERTA',
        'Perbarui peserta jenjang ' + jenjang,
        'Jumlah peserta sebelumnya: ' + current.filter(function (r) {
          return String(r[1] || '').trim() === jenjang && participantHasData_(r);
        }).length + '; jumlah setelah perubahan: ' + rows.length
      );
      invalidatePublicCache_(kodeEvent);
      return { kodeEvent: kodeEvent, jenjang: jenjang, jumlahPeserta: rows.length };
    });
  });
  return jsonResponse_(true, result, null);
}

function handleDrawParticipants_(payload) {
  var session = requireAuth_(payload, ['SUPERADMIN', 'PENYELENGGARA']);
  var kodeEvent = assertEventScope_(session, payload.kodeEvent || session.kodeEvent);
  var jenjang = String(payload.jenjang || '').trim();

  var result = withScriptLock_(function () {
    return withIdempotency_(payload, function () {
      var opened = openEventSpreadsheet_(kodeEvent);
      var overview = parseOverviewRaw_(opened.ss);
      assertActiveJenjang_(overview, jenjang);
      var sheet = opened.ss.getSheetByName('Peserta');
      if (!sheet) throw new Error('Tab Peserta tidak ditemukan.');
      ensureEventRoleColumns_(opened.ss);
      var current = readTabRaw_(sheet).rows;
      var entries = [];
      current.forEach(function (row, index) {
        if (String(row[1] || '').trim() !== jenjang || !participantHasData_(row)) return;
        var copy = row.slice(0, EVENT_PARTICIPANT_HEADERS.length);
        while (copy.length < EVENT_PARTICIPANT_HEADERS.length) copy.push('');
        entries.push({ index: index, row: copy });
      });
      if (!entries.length) throw new Error('Belum ada peserta pada jenjang ' + jenjang + ' untuk diacak.');

      var shuffled = entries.slice();
      for (var i = shuffled.length - 1; i > 0; i--) {
        var pick = Math.floor(Math.random() * (i + 1));
        var temp = shuffled[i];
        shuffled[i] = shuffled[pick];
        shuffled[pick] = temp;
      }

      var output = current.map(function (row) {
        var copy = row.slice(0, EVENT_PARTICIPANT_HEADERS.length);
        while (copy.length < EVENT_PARTICIPANT_HEADERS.length) copy.push('');
        return copy;
      });
      var detail = [];
      entries.forEach(function (entry, idx) {
        var drawn = shuffled[idx].row.slice();
        drawn[0] = String(idx + 1);
        output[entry.index] = drawn;
        detail.push(String(drawn[2] || drawn[3] || 'Peserta') + ' = ' + drawn[0]);
      });
      var otherRows = output.filter(function (row) { return participantHasData_(row); });
      writeTableBlock_(sheet, EVENT_PARTICIPANT_HEADERS, otherRows);
      appendAuditRow_(
        opened.ss,
        session.username,
        session.peran,
        'ACAK_NOMOR_TAMPIL',
        'Acak nomor tampil jenjang ' + jenjang,
        detail.join(' | ').slice(0, 4500)
      );
      invalidatePublicCache_(kodeEvent);
      return { kodeEvent: kodeEvent, jenjang: jenjang, jumlahPeserta: entries.length };
    });
  });
  return jsonResponse_(true, result, null);
}

function handleSaveOrganizerAccounts_(payload) {
  requireAuth_(payload, ['SUPERADMIN']);
  if (!Array.isArray(payload.accounts)) {
    return jsonResponse_(false, null, 'Daftar akun Penyelenggara harus berupa array.');
  }

  var result = withScriptLock_(function () {
    return withIdempotency_(payload, function () {
      var masterSs = openMasterSpreadsheet_();
      var sheet = ensureOrganizerAccountSheet_(masterSs);
      var header = organizerHeaderMap_(sheet);
      var currentRows = sheet.getDataRange().getValues();
      var existingByUsername = Object.create(null);
      currentRows.slice(1).forEach(function (row, index) {
        var username = String(row[header.columns.username] || '').trim();
        if (username) existingByUsername[username.toLowerCase()] = {
          row: row,
          rowIndex: index + 2,
          username: username,
          pinHash: String(row[header.columns.pin_hash] || '').trim()
        };
      });

      var master = openMasterSheet_();
      var masterHeader = masterHeaderMap_(master);
      var masterRows = master.getDataRange().getValues();
      var juriUsernames = eventJuriUsernameSet_();
      var ownerCounts = Object.create(null);
      masterRows.slice(1).forEach(function (row) {
        var owner = String(masterRowValue_(row, masterHeader.columns, 'Pemilik_Username') || '').trim().toLowerCase();
        if (owner) ownerCounts[owner] = (ownerCounts[owner] || 0) + 1;
      });

      var submitted = Object.create(null);
      var used = Object.create(null);
      var output = [];
      payload.accounts.forEach(function (item) {
        if (!item || typeof item !== 'object') throw new Error('Data akun Penyelenggara tidak valid.');
        var username = String(item.username || '').trim();
        var nama = String(item.nama || '').trim();
        var oldUsername = String(item.oldUsername || '').trim().toLowerCase();
        var status = String(item.status || 'Aktif').trim();
        var pin = String(item.pin || '').trim();
        if (!username || !nama) throw new Error('Username dan nama wajib diisi.');
        if (status !== 'Aktif' && status !== 'Nonaktif') throw new Error('Status akun tidak valid.');
        registerUniqueUsername_(used, username, 'Penyelenggara');

        var existing = existingByUsername[oldUsername || username.toLowerCase()];
        if (juriUsernames[username.toLowerCase()] && !existing) {
          throw new Error('Username "' + username + '" sudah dipakai akun Juri pada salah satu event.');
        }
        if (existing && existing.username.toLowerCase() !== username.toLowerCase()) {
          throw new Error('Username akun yang sudah ada tidak dapat diubah.');
        }
        if (existing && ownerCounts[existing.username.toLowerCase()] && status !== 'Aktif') {
          throw new Error('Akun pemilik event aktif tidak dapat dinonaktifkan.');
        }
        if (pin) assertValidPin_(pin, 'PIN Penyelenggara');
        var pinHash = pin ? hashPin_(pin) : (existing ? existing.pinHash : '');
        if (!pinHash || !isStoredPinHash_(pinHash)) {
          throw new Error('PIN 4–6 digit wajib diisi untuk akun baru atau akun tanpa hash valid.');
        }

        var row = existing ? existing.row.slice() : Array(header.width).fill('');
        row[header.columns.username] = username;
        row[header.columns.nama] = nama;
        row[header.columns.pin_hash] = pinHash;
        row[header.columns.status] = status;
        row[header.columns.dibuat] = existing
          ? (existing.row[header.columns.dibuat] || new Date().toISOString())
          : new Date().toISOString();
        output.push(row);
        submitted[username.toLowerCase()] = true;
      });

      Object.keys(existingByUsername).forEach(function (username) {
        if (!submitted[username] && ownerCounts[username]) {
          throw new Error('Akun "' + existingByUsername[username].username +
            '" masih memiliki event dan tidak dapat dihapus.');
        }
      });

      var lastRow = sheet.getLastRow();
      if (output.length) sheet.getRange(2, 1, output.length, header.width).setValues(output);
      if (lastRow > output.length + 1) {
        sheet.getRange(output.length + 2, 1, lastRow - output.length - 1, header.width).clearContent();
      }
      return { accounts: organizerAccountsForAdmin_() };
    });
  });
  return jsonResponse_(true, result, null);
}

function handleSaveJuriAccounts_(payload) {
  var session = requireAuth_(payload, ['SUPERADMIN', 'PENYELENGGARA']);
  var kodeEvent = assertEventScope_(session, payload.kodeEvent || session.kodeEvent);
  if (!Array.isArray(payload.accounts)) return jsonResponse_(false, null, 'Daftar akun Juri harus berupa array.');

  var result = withScriptLock_(function () {
    return withIdempotency_(payload, function () {
      var opened = openEventSpreadsheet_(kodeEvent);
      var overview = parseOverviewRaw_(opened.ss);
      var juriSheet = opened.ss.getSheetByName('Daftar_Juri');
      var aspectSheet = opened.ss.getSheetByName('Aspek_Penilaian');
      if (!juriSheet || !aspectSheet) throw new Error('Tab Daftar_Juri atau Aspek_Penilaian tidak ditemukan.');
      ensureEventRoleColumns_(opened.ss);
      var header = eventHeaderMap_(juriSheet);
      var currentRows = readTabRaw_(juriSheet).rows;
      var oldByNo = {};
      var maxNo = 0;
      currentRows.forEach(function (row, idx) {
        var no = String(row[eventColumn_(header, 'No_Juri')] || '').trim();
        if (no) oldByNo[no] = row;
        maxNo = Math.max(maxNo, Number(no) || idx + 1);
      });

      var organizerUsernames = globalOrganizerUsernameSet_();
      var activeJenjang = normalizeJenjangList_(overview.Jenjang_Aktif);
      var accounts = [];
      var usedUsernames = {};
      var usedNos = {};
      var auditDetails = [];

      payload.accounts.forEach(function (item) {
        if (!item || typeof item !== 'object') throw new Error('Data akun Juri tidak valid.');
        var no = String(item.noJuri || '').trim();
        if (!no) {
          maxNo += 1;
          no = String(maxNo);
        }
        if (usedNos[no]) throw new Error('Nomor Juri "' + no + '" digunakan lebih dari sekali.');
        usedNos[no] = true;

        var nama = String(item.nama || '').trim();
        var username = String(item.username || '').trim();
        var accountType = String(item.jenisAkun || 'JURI').trim().toUpperCase();
        var jenjang = String(item.jenjang || '').trim();
        var status = String(item.status || 'Aktif').trim().toLowerCase() === 'nonaktif' ? 'Nonaktif' : 'Aktif';
        var tasks = parseJuriTasks_(item.tugas);
        if (accountType !== 'JURI' && accountType !== 'STOPWATCH') {
          throw new Error('Jenis akun hanya boleh JURI atau STOPWATCH.');
        }
        if (!nama) throw new Error('Nama Juri wajib diisi.');
        registerUniqueUsername_(usedUsernames, username, accountType);
        if (organizerUsernames[username.toLowerCase()]) {
          throw new Error('Username "' + username + '" sudah digunakan oleh akun Penyelenggara pada event ini.');
        }
        if (accountType === 'JURI') {
          if (activeJenjang.indexOf(jenjang) === -1) throw new Error('Jenjang tugas Juri harus jenjang aktif event.');
          if (!tasks.length) throw new Error('Pilih minimal satu tugas untuk Juri ' + nama + '.');
        } else {
          tasks = [];
          jenjang = '';
        }

        var old = oldByNo[no] || null;
        var pin = String(item.pin || '').trim();
        if (pin) assertValidPin_(pin, 'PIN Juri');
        var pinHash = pin ? hashPin_(pin) : (old ? String(old[eventColumn_(header, 'PIN_Hash')] || '').trim() : '');
        if (!pinHash) throw new Error('PIN 4–6 digit wajib diisi untuk akun Juri baru: ' + username + '.');
        var oldAspects = old ? parseAspekTugas_(old[eventColumn_(header, 'Aspek_Tugas')]) : [];
        var aspects = accountType === 'JURI'
          ? juriTaskAspects_(opened.ss, jenjang, tasks, tasks.length ? [] : oldAspects)
          : [];
        accounts.push([
          no,
          safeSheetText_(nama),
          safeSheetText_(username),
          pinHash,
          jenjang,
          JSON.stringify(aspects),
          status,
          tasks.join(','),
          accountType
        ]);
        auditDetails.push(no + ':' + username + ' (' + accountType + ', ' +
          (jenjang || '-') + ', tugas ' + tasks.join(',') + ', ' + status + ')');
      });

      writeTableBlock_(juriSheet, EVENT_JURI_HEADERS, accounts);
      appendAuditRow_(
        opened.ss,
        session.username,
        session.peran,
        'SIMPAN_AKUN_JURI',
        'Perbarui akun dan penugasan Juri',
        auditDetails.join(' | ').slice(0, 4500)
      );
      return { kodeEvent: kodeEvent, jumlahJuri: accounts.length };
    });
  });
  return jsonResponse_(true, result, null);
}

function scoringGradeKey_(jenjang) {
  return String(jenjang || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/gi, '');
}

function rowsOtherThanJenjang_(rows, jenjang, width) {
  return rows.filter(function (row) {
    return String(row[3] || '').trim() !== jenjang && participantHasData_(row);
  }).map(function (row) {
    var copy = row.slice(0, width);
    while (copy.length < width) copy.push('');
    return copy;
  });
}

function scoringNumber_(value, label, min, max) {
  var number = Number(value);
  if (!isFinite(number) || number < min || (max != null && number > max)) {
    throw new Error(label + ' tidak valid.');
  }
  return number;
}

function handleSaveScoringForm_(payload) {
  var session = requireAuth_(payload, ['SUPERADMIN', 'PENYELENGGARA']);
  var kodeEvent = assertEventScope_(session, payload.kodeEvent || session.kodeEvent);
  var jenjang = String(payload.jenjang || '').trim();
  if (!Array.isArray(payload.aspects) || !Array.isArray(payload.rubric) || !Array.isArray(payload.penalties)) {
    return jsonResponse_(false, null, 'Data aspek, rubrik, dan penalti harus berupa daftar.');
  }

  var result = withScriptLock_(function () {
    return withIdempotency_(payload, function () {
      var opened = openEventSpreadsheet_(kodeEvent);
      var overview = parseOverviewRaw_(opened.ss);
      assertActiveJenjang_(overview, jenjang);
      var aspectSheet = opened.ss.getSheetByName('Aspek_Penilaian');
      var rubricSheet = opened.ss.getSheetByName('Rubrik_Aba_Aba');
      var penaltySheet = opened.ss.getSheetByName('Waktu_Penalti');
      var overviewSheet = opened.ss.getSheetByName('Overview');
      if (!aspectSheet || !rubricSheet || !penaltySheet || !overviewSheet) {
        throw new Error('Tab konfigurasi penilaian event tidak lengkap.');
      }

      var aspectHeaders = SCORING_ASPECT_HEADERS;
      var rubricHeaders = SCORING_RUBRIC_HEADERS;
      var penaltyHeaders = EVENT_PENALTY_HEADERS;
      var aspectCodes = Object.create(null);
      var aspectMap = Object.create(null);
      var aspects = payload.aspects.map(function (item, index) {
        if (!item || typeof item !== 'object') throw new Error('Data aspek baris ' + (index + 1) + ' tidak valid.');
        var code = String(item.code || '').trim();
        var name = String(item.name || '').trim();
        var type = String(item.type || '').trim().toUpperCase();
        var weight = scoringNumber_(item.weight, 'Bobot aspek baris ' + (index + 1), 0, 100);
        var columns = Number(item.columns);
        if (!/^[A-Za-z0-9._-]{1,60}$/.test(code)) throw new Error('Kode aspek baris ' + (index + 1) + ' harus berisi 1–60 karakter huruf, angka, titik, garis bawah, atau tanda hubung.');
        if (!name) throw new Error('Nama aspek baris ' + (index + 1) + ' wajib diisi.');
        if (aspectCodes[code.toLowerCase()]) throw new Error('Kode aspek "' + code + '" digunakan lebih dari sekali.');
        if (type !== 'TOMBOL' && type !== 'MANUAL') throw new Error('Tipe aspek "' + type + '" tidak dikenali.');
        if (type === 'TOMBOL' && (!Number.isInteger(columns) || columns < 5 || columns > 9)) {
          throw new Error('Jumlah kolom kartu aspek "' + name + '" harus antara 5 sampai 9.');
        }
        var juryCount = scoringNumber_(item.juryCount, 'Jumlah Juri aspek "' + name + '"', 1, 99);
        if (!Number.isInteger(juryCount)) throw new Error('Jumlah Juri aspek "' + name + '" harus bilangan bulat.');
        var budgetPerJury = scoringNumber_(item.budgetPerJury, 'Pagu per Juri aspek "' + name + '"', 0, null);
        var championships = Array.isArray(item.championships) ? item.championships.slice() : [];
        if (championships.some(function (value) {
          return ['PERINGKAT', 'UMUM'].indexOf(String(value || '').toUpperCase()) === -1;
        })) throw new Error('Kejuaraan aspek "' + name + '" hanya boleh PERINGKAT atau UMUM.');
        championships = championships.map(function (value) { return String(value).toUpperCase(); });
        if (championships.filter(function (value, position) {
          return championships.indexOf(value) !== position;
        }).length) throw new Error('Kejuaraan aspek "' + name + '" tidak boleh duplikat.');
        var groups = Array.isArray(item.groups) ? item.groups : [];
        if (!groups.length) throw new Error('Aspek "' + name + '" harus memiliki minimal satu grup pilihan.');
        var groupMap = Object.create(null);
        groups = groups.map(function (group, groupIndex) {
          var label = String(group && group.label || '').trim();
          var color = String(group && group.color || '').trim().toLowerCase();
          var groupColumns = Number(group && group.columns);
          if (!label || groupMap[label.toLowerCase()]) {
            throw new Error('Label grup pilihan aspek "' + name + '" kosong atau duplikat pada grup ' + (groupIndex + 1) + '.');
          }
          if (!Number.isInteger(groupColumns) || groupColumns < 1 || groupColumns > 9) {
            throw new Error('Jumlah kolom grup "' + label + '" harus 1 sampai 9.');
          }
          if (['coral', 'amber', 'steel', 'teal', 'emerald', 'navy'].indexOf(color) === -1) {
            throw new Error('Warna grup "' + label + '" tidak valid.');
          }
          groupMap[label.toLowerCase()] = true;
          return { label: safeSheetText_(label), columns: groupColumns, color: color };
        });
        aspectCodes[code.toLowerCase()] = true;
        var aspectRow = {
          Kode_Aspek: code,
          Nama_Aspek: safeSheetText_(name),
          Bobot_Persen: weight,
          Jenjang: jenjang,
          Urutan: index + 1,
          Tipe_Input: type,
          Jumlah_Kolom: type === 'TOMBOL' ? columns : 5,
          Auto_Step: item.autoStep === true ? 'TRUE' : 'FALSE',
          Jumlah_Juri: juryCount,
          Pagu_Per_Juri: budgetPerJury,
          Kejuaraan_JSON: JSON.stringify(championships),
          Grup_Pilihan_JSON: JSON.stringify(groups)
        };
        aspectMap[code.toLowerCase()] = { groups: groupMap, juryCount: juryCount };
        return aspectRow;
      });
      if (!aspects.length) throw new Error('Tambahkan minimal satu aspek penilaian.');

      var rubricCodes = Object.create(null);
      var rubric = payload.rubric.map(function (item, index) {
        if (!item || typeof item !== 'object') throw new Error('Data butir aba-aba baris ' + (index + 1) + ' tidak valid.');
        var code = String(item.code || '').trim();
        var name = String(item.name || '').trim();
        var aspectCode = String(item.aspectCode || '').trim();
        var maxScore = scoringNumber_(item.maxScore, 'Nilai maksimal aba-aba "' + name + '"', 0.01, null);
        var aspect = aspectMap[aspectCode.toLowerCase()];
        var choices = Array.isArray(item.choices) ? item.choices : [];
        var choiceGroups = Array.isArray(item.choiceGroups) ? item.choiceGroups.map(function (group) {
          return String(group || '').trim();
        }) : [];
        if (!/^[A-Za-z0-9._-]{1,60}$/.test(code)) throw new Error('Kode butir baris ' + (index + 1) + ' tidak valid.');
        if (!name) throw new Error('Nama aba-aba baris ' + (index + 1) + ' wajib diisi.');
        if (rubricCodes[code.toLowerCase()]) throw new Error('Kode aba-aba "' + code + '" digunakan lebih dari sekali.');
        if (!aspect) throw new Error('Aba-aba "' + name + '" harus ditautkan ke aspek pada jenjang ' + jenjang + '.');
        if (!choices.length || choices.length !== choiceGroups.length) {
          throw new Error('Butir "' + name + '" harus memiliki pilihan nilai dan satu grup untuk setiap pilihan.');
        }
        var usedChoices = Object.create(null);
        choices = choices.map(function (value, choiceIndex) {
          var score = scoringNumber_(value, 'Pilihan ' + (choiceIndex + 1) + ' butir "' + name + '"', 0.01, maxScore);
          var key = String(score);
          if (usedChoices[key]) throw new Error('Pilihan nilai butir "' + name + '" tidak boleh duplikat.');
          usedChoices[key] = true;
          if (!aspect.groups[choiceGroups[choiceIndex].toLowerCase()]) {
            throw new Error('Pilihan ' + score + ' pada butir "' + name + '" tidak memiliki grup warna yang valid.');
          }
          return score;
        });
        if (!choices.some(function (value) { return Number(value) === maxScore; })) {
          throw new Error('Daftar pilihan butir "' + name + '" harus memuat nilai maksimum.');
        }
        rubricCodes[code.toLowerCase()] = true;
        return {
          Kode_Aba: code,
          Nama_Aba: safeSheetText_(name),
          Kategori: safeSheetText_(String(item.category || 'Utama').trim()),
          Jenjang: jenjang,
          Kode_Aspek: aspectCode,
          Nilai_Maks: maxScore,
          Urutan: index + 1,
          Keterangan: safeSheetText_(item.note),
          Pilihan_Nilai_JSON: JSON.stringify(choices),
          Grup_Pilihan_Per_Nilai_JSON: JSON.stringify(choiceGroups)
        };
      });

      var penaltyCodes = Object.create(null);
      var penalties = payload.penalties.map(function (item, index) {
        if (!item || typeof item !== 'object') throw new Error('Data penalti baris ' + (index + 1) + ' tidak valid.');
        var code = String(item.code || '').trim();
        var name = String(item.name || '').trim();
        var type = String(item.type || '').trim().toUpperCase();
        var unit = String(item.unit || 'KEJADIAN').trim().toUpperCase();
        var disqualification = item.disqualification === true;
        var automaticFrom = String(item.automaticFrom || '').trim().toLowerCase();
        if (!/^[A-Za-z0-9._-]{1,60}$/.test(code) || code.toUpperCase() === '__KONFIGURASI_WAKTU__') {
          throw new Error('Kode penalti baris ' + (index + 1) + ' tidak valid atau dicadangkan.');
        }
        if (!name) throw new Error('Nama penalti baris ' + (index + 1) + ' wajib diisi.');
        if (type !== 'PERINGKAT' && type !== 'UMUM') throw new Error('Jenis penalti "' + type + '" tidak dikenali.');
        if (['KEJADIAN', 'ORANG', 'MENIT', 'DETIK'].indexOf(unit) === -1) {
          throw new Error('Satuan penalti "' + name + '" tidak valid.');
        }
        if (automaticFrom && automaticFrom !== 'stopwatch') {
          throw new Error('Sumber otomatis penalti "' + name + '" tidak valid.');
        }
        if (penaltyCodes[code.toLowerCase()]) throw new Error('Kode penalti "' + code + '" digunakan lebih dari sekali.');
        penaltyCodes[code.toLowerCase()] = true;
        return {
          Kode_Penalti: code,
          Nama_Pelanggaran: safeSheetText_(name),
          Jenis: type,
          Poin_Pengurang: disqualification ? 0 :
            scoringNumber_(item.points, 'Poin per satuan penalti "' + name + '"', 0, null),
          Interval_Detik: 0,
          Keterangan: safeSheetText_(item.note),
          Satuan: unit,
          Diskualifikasi: disqualification ? 'TRUE' : 'FALSE',
          Otomatis_Dari: automaticFrom
        };
      });

      var maxSeconds = scoringNumber_(payload.maxSeconds, 'Batas waktu maksimal', 1, null);
      if (!Number.isInteger(maxSeconds)) throw new Error('Batas waktu maksimal harus berupa bilangan bulat detik.');
      var overtimeRate = scoringNumber_(payload.overtimeRate, 'Tarif denda per detik', 0, null);
      var overtimeUnit = String(payload.overtimeUnit || 'DETIK').trim().toUpperCase();
      var rounding = String(payload.rounding || 'TEPAT').trim().toUpperCase();
      var timePenaltyRealm = String(payload.timePenaltyRealm || 'PERINGKAT').trim().toUpperCase();
      var minSeconds = payload.minSeconds == null || payload.minSeconds === ''
        ? null : scoringNumber_(payload.minSeconds, 'Batas waktu minimum', 1, null);
      var minimumRule = String(payload.minimumRule || 'NONAKTIF').trim().toUpperCase();
      var minimumValue = payload.minimumValue == null || payload.minimumValue === ''
        ? null : scoringNumber_(payload.minimumValue, 'Nilai aturan bawah minimum', 0, null);
      if (['DETIK', 'MENIT'].indexOf(overtimeUnit) === -1) throw new Error('Satuan denda waktu tidak valid.');
      if (['TEPAT', 'NAIK'].indexOf(rounding) === -1) throw new Error('Pembulatan denda waktu tidak valid.');
      if (['PERINGKAT', 'UMUM'].indexOf(timePenaltyRealm) === -1) throw new Error('Ranah denda waktu tidak valid.');
      if (minSeconds != null && (!Number.isInteger(minSeconds) || minSeconds >= maxSeconds)) {
        throw new Error('Batas waktu minimum harus bilangan bulat dan lebih kecil dari maksimum.');
      }
      if (['NONAKTIF', 'POTONG_TETAP', 'POTONG_PER_SATUAN', 'BATAS_NILAI'].indexOf(minimumRule) === -1) {
        throw new Error('Aturan bawah minimum tidak valid.');
      }
      if (minimumRule !== 'NONAKTIF' && minSeconds == null) {
        throw new Error('Batas minimum wajib diisi untuk mengaktifkan aturan bawah minimum.');
      }
      if ((minimumRule === 'POTONG_TETAP' || minimumRule === 'BATAS_NILAI') &&
          (!Number.isFinite(minimumValue) || minimumValue < 0)) {
        throw new Error('Nilai aturan bawah minimum wajib diisi.');
      }
      if (minimumRule === 'POTONG_PER_SATUAN' && overtimeRate <= 0) {
        throw new Error('Tarif denda wajib lebih besar dari 0 untuk potong per satuan.');
      }
      var juryCount = scoringNumber_(payload.juryCount, 'Jumlah juri', 1, 99);
      if (!Number.isInteger(juryCount)) throw new Error('Jumlah juri harus berupa bilangan bulat.');
      aspects.forEach(function (aspect) {
        juryCount = Math.max(juryCount, aspect.Jumlah_Juri);
      });
      var awardBudgets = payload.awardBudgets || {};
      var championshipBudgets = {
        PERINGKAT: scoringNumber_(awardBudgets.PERINGKAT, 'Target pagu PERINGKAT', 0, null),
        UMUM: scoringNumber_(awardBudgets.UMUM, 'Target pagu UMUM', 0, null)
      };
      penalties.push({
        Kode_Penalti: '__KONFIGURASI_WAKTU__',
        Nama_Pelanggaran: 'Pengaturan batas waktu',
        Jenis: 'KONFIGURASI',
        Poin_Pengurang: overtimeRate,
        Interval_Detik: maxSeconds,
        Keterangan: 'Tarif denda kelebihan waktu',
        Satuan: overtimeUnit,
        Diskualifikasi: 'FALSE',
        Otomatis_Dari: '',
        Ranah_Denda_Waktu: timePenaltyRealm,
        Pembulatan: rounding,
        Batas_Minimum_Detik: minSeconds == null ? '' : minSeconds,
        Aturan_Bawah_Minimum: minimumRule,
        Nilai_Bawah_Minimum: minimumValue == null ? '' : minimumValue
      });

      replaceScoringRowsForGrade_(aspectSheet, aspectHeaders, jenjang, aspects);
      replaceScoringRowsForGrade_(rubricSheet, rubricHeaders, jenjang, rubric);
      var penaltyHeader = ensureScoringHeaders_(penaltySheet, penaltyHeaders);
      writeTableBlock_(penaltySheet, penaltyHeader.headers, penalties.map(function (row) {
        return scoringRowFromObject_(penaltyHeader.headers, row);
      }));
      var juryUpdates = {};
      juryUpdates['Jumlah_Juri_' + scoringGradeKey_(jenjang)] = juryCount;
      juryUpdates.Durasi_Target_Detik = maxSeconds;
      juryUpdates.Pagu_Kejuaraan_JSON = JSON.stringify(championshipBudgets);
      upsertOverviewKeys_(overviewSheet, juryUpdates);
      appendAuditRow_(
        opened.ss,
        session.username,
        session.peran,
        'SIMPAN_FORM_NILAI',
        'Simpan form nilai jenjang ' + jenjang,
        (
          'Aspek: ' + aspects.map(function (row) {
            return row.Kode_Aspek + '=' + row.Nama_Aspek + ' (pagu/Juri ' +
              row.Pagu_Per_Juri + ', Juri ' + row.Jumlah_Juri + ')';
          }).join(', ') +
          '; aba-aba: ' + rubric.map(function (row) { return row.Kode_Aba + '=' + row.Nama_Aba; }).join(', ') +
          '; penalti: ' + penalties.slice(0, -1).map(function (row) {
            return row.Kode_Penalti + '=' + row.Nama_Pelanggaran + ' (' +
              (row.Diskualifikasi === 'TRUE' ? 'DQ' : row.Poin_Pengurang + '/' + row.Satuan) +
              ', ' + row.Jenis + ')';
          }).join(', ') +
          '; waktu maksimal: ' + maxSeconds + ' detik; denda/' + overtimeUnit + ': ' + overtimeRate +
          '; pembulatan: ' + rounding + '; ranah denda waktu: ' + timePenaltyRealm +
          '; minimum: ' + (minSeconds == null ? 'nonaktif' : minSeconds + ' detik (' + minimumRule + ')') +
          '; jumlah juri: ' + juryCount +
          '; pagu kejuaraan: ' + JSON.stringify(championshipBudgets)
        ).slice(0, 4500)
      );
      invalidatePublicCache_(kodeEvent);
      return { kodeEvent: kodeEvent, jenjang: jenjang, jumlahAspek: aspects.length, jumlahAbaAba: rubric.length };
    });
  });
  return jsonResponse_(true, result, null);
}

function handleCopyScoringTemplate_(payload) {
  var session = requireAuth_(payload, ['SUPERADMIN', 'PENYELENGGARA']);
  var sourceKode = String(payload.sourceKodeEvent || '').trim();
  var sourceJenjang = String(payload.sourceJenjang || '').trim();
  var targetKode = String(payload.targetKodeEvent || '').trim();
  var targetJenjang = String(payload.targetJenjang || '').trim();
  if (!sourceKode || !targetKode) return jsonResponse_(false, null, 'Event sumber dan tujuan wajib dipilih.');
  assertEventScope_(session, sourceKode);
  assertEventScope_(session, targetKode);
  if (sourceKode.toUpperCase() === targetKode.toUpperCase() && sourceJenjang === targetJenjang) {
    return jsonResponse_(false, null, 'Event dan jenjang tujuan sama dengan sumber.');
  }

  var result = withScriptLock_(function () {
    return withIdempotency_(payload, function () {
      var source = openEventSpreadsheet_(sourceKode);
      var target = openEventSpreadsheet_(targetKode);
      var sourceOverview = parseOverviewRaw_(source.ss);
      var targetOverview = parseOverviewRaw_(target.ss);
      assertActiveJenjang_(sourceOverview, sourceJenjang);
      assertActiveJenjang_(targetOverview, targetJenjang);

      var sourceAspectSheet = source.ss.getSheetByName('Aspek_Penilaian');
      var sourceRubricSheet = source.ss.getSheetByName('Rubrik_Aba_Aba');
      var sourcePenaltySheet = source.ss.getSheetByName('Waktu_Penalti');
      var targetAspectSheet = target.ss.getSheetByName('Aspek_Penilaian');
      var targetRubricSheet = target.ss.getSheetByName('Rubrik_Aba_Aba');
      var targetPenaltySheet = target.ss.getSheetByName('Waktu_Penalti');
      var targetOverviewSheet = target.ss.getSheetByName('Overview');
      if (!sourceAspectSheet || !sourceRubricSheet || !sourcePenaltySheet ||
          !targetAspectSheet || !targetRubricSheet || !targetPenaltySheet || !targetOverviewSheet) {
        throw new Error('Tab konfigurasi penilaian event tidak lengkap.');
      }

      var aspectHeaders = SCORING_ASPECT_HEADERS;
      var rubricHeaders = SCORING_RUBRIC_HEADERS;
      var penaltyHeaders = EVENT_PENALTY_HEADERS;
      var sourceAspectHeader = ensureScoringHeaders_(sourceAspectSheet, aspectHeaders);
      var sourceRubricHeader = ensureScoringHeaders_(sourceRubricSheet, rubricHeaders);
      ensureScoringHeaders_(targetAspectSheet, aspectHeaders);
      ensureScoringHeaders_(targetRubricSheet, rubricHeaders);
      var sourcePenaltyHeader = ensureScoringHeaders_(sourcePenaltySheet, penaltyHeaders);
      var targetPenaltyHeader = ensureScoringHeaders_(targetPenaltySheet, penaltyHeaders);
      var sourceAspects = readTabRaw_(sourceAspectSheet).rows.filter(function (row) {
        return String(row[sourceAspectHeader.columns.jenjang] || '').trim() === sourceJenjang &&
          String(row[sourceAspectHeader.columns.kode_aspek] || '').trim();
      }).map(function (row) {
        var copy = scoringObjectFromRow_(sourceAspectHeader.headers, row);
        copy.Jenjang = targetJenjang;
        return copy;
      });
      if (!sourceAspects.length) throw new Error('Jenjang sumber belum memiliki aspek yang dapat disalin.');
      var sourceRubric = readTabRaw_(sourceRubricSheet).rows.filter(function (row) {
        return String(row[sourceRubricHeader.columns.jenjang] || '').trim() === sourceJenjang &&
          String(row[sourceRubricHeader.columns.kode_aba] || '').trim();
      }).map(function (row) {
        var copy = scoringObjectFromRow_(sourceRubricHeader.headers, row);
        copy.Jenjang = targetJenjang;
        return copy;
      });
      var sourcePenalties = readTabRaw_(sourcePenaltySheet).rows.filter(function (row) {
        return String(row[sourcePenaltyHeader.columns.kode_penalti] || '').trim();
      }).map(function (row) {
        return scoringObjectFromRow_(sourcePenaltyHeader.headers, row);
      });
      var sourceTimeConfig = sourcePenalties.filter(function (row) {
        return String(row.Kode_Penalti || '').trim() === '__KONFIGURASI_WAKTU__';
      })[0];
      var maxSeconds = Number((sourceTimeConfig && sourceTimeConfig.Interval_Detik) ||
        sourceOverview.Durasi_Target_Detik) || 480;
      if (sourceTimeConfig) {
        sourceTimeConfig.Interval_Detik = maxSeconds;
      } else {
        sourceTimeConfig = {
          Kode_Penalti: '__KONFIGURASI_WAKTU__',
          Nama_Pelanggaran: 'Pengaturan batas waktu',
          Jenis: 'KONFIGURASI',
          Poin_Pengurang: 0,
          Interval_Detik: maxSeconds,
          Keterangan: 'Tarif denda kelebihan waktu',
          Satuan: 'DETIK',
          Diskualifikasi: 'FALSE',
          Ranah_Denda_Waktu: 'PERINGKAT',
          Pembulatan: 'TEPAT',
          Aturan_Bawah_Minimum: 'NONAKTIF'
        };
        sourcePenalties.push(sourceTimeConfig);
      }

      var sourceJuryKey = 'Jumlah_Juri_' + scoringGradeKey_(sourceJenjang);
      var targetJuryKey = 'Jumlah_Juri_' + scoringGradeKey_(targetJenjang);
      var juryCount = Number(sourceOverview[sourceJuryKey] || sourceOverview.Jumlah_Juri) || 3;

      replaceScoringRowsForGrade_(targetAspectSheet, aspectHeaders, targetJenjang, sourceAspects);
      replaceScoringRowsForGrade_(targetRubricSheet, rubricHeaders, targetJenjang, sourceRubric);
      writeTableBlock_(targetPenaltySheet, targetPenaltyHeader.headers, sourcePenalties.map(function (row) {
        return scoringRowFromObject_(targetPenaltyHeader.headers, row);
      }));
      upsertOverviewKeys_(targetOverviewSheet, (function () {
        var updates = {};
        updates[targetJuryKey] = juryCount;
        updates.Durasi_Target_Detik = maxSeconds;
        if (sourceOverview.Pagu_Kejuaraan_JSON) {
          updates.Pagu_Kejuaraan_JSON = sourceOverview.Pagu_Kejuaraan_JSON;
        }
        return updates;
      })());
      appendAuditRow_(
        target.ss,
        session.username,
        session.peran,
        'SALIN_TEMPLATE_NILAI',
        'Salin template dari ' + sourceKode + ' / ' + sourceJenjang,
        'Target ' + targetKode + ' / ' + targetJenjang
      );
      invalidatePublicCache_(targetKode);
      return {
        sourceKodeEvent: sourceKode,
        sourceJenjang: sourceJenjang,
        targetKodeEvent: targetKode,
        targetJenjang: targetJenjang
      };
    });
  });
  return jsonResponse_(true, result, null);
}

function handleSaveChampionship_(payload) {
  var session = requireAuth_(payload, ['SUPERADMIN', 'PENYELENGGARA']);
  var kodeEvent = assertEventScope_(session, payload.kodeEvent || session.kodeEvent);
  var jenjang = String(payload.jenjang || '').trim();
  if (!Array.isArray(payload.awards) || !Array.isArray(payload.tieBreakers)) {
    return jsonResponse_(false, null, 'Data gelar dan Tie-Breaker harus berupa daftar.');
  }

  var result = withScriptLock_(function () {
    return withIdempotency_(payload, function () {
      var opened = openEventSpreadsheet_(kodeEvent);
      var overview = parseOverviewRaw_(opened.ss);
      assertActiveJenjang_(overview, jenjang);
      var championshipSheet = opened.ss.getSheetByName('Kejuaraan');
      var aspectSheet = opened.ss.getSheetByName('Aspek_Penilaian');
      var rubricSheet = opened.ss.getSheetByName('Rubrik_Aba_Aba');
      if (!championshipSheet || !aspectSheet || !rubricSheet) {
        throw new Error('Tab Kejuaraan atau konfigurasi nilai tidak ditemukan.');
      }

      var aspectMap = Object.create(null);
      readTabRaw_(aspectSheet).rows.forEach(function (row) {
        if (String(row[3] || '').trim() !== jenjang) return;
        var code = String(row[0] || '').trim();
        if (code) aspectMap[code] = true;
      });
      var rubricMap = Object.create(null);
      readTabRaw_(rubricSheet).rows.forEach(function (row) {
        if (String(row[3] || '').trim() !== jenjang) return;
        var code = String(row[0] || '').trim();
        if (code) rubricMap[code] = String(row[4] || '').trim();
      });

      var defaultTieBreakers = payload.tieBreakers.map(function (item, index) {
        if (!item || typeof item !== 'object') throw new Error('Tie-Breaker baris ' + (index + 1) + ' tidak valid.');
        var type = String(item.type || '').trim().toUpperCase();
        var code = String(item.code || '').trim();
        if ((type !== 'ASPEK' && type !== 'BUTIR' && type !== 'RUMUS') ||
            (type === 'ASPEK' && !aspectMap[code]) ||
            (type === 'BUTIR' && !Object.prototype.hasOwnProperty.call(rubricMap, code)) ||
            (type === 'RUMUS' && code !== 'TOTAL_PERINGKAT')) {
          throw new Error('Tie-Breaker baris ' + (index + 1) + ' tidak cocok dengan jenjang aktif.');
        }
        return { type: type, code: code };
      });
      var finalTieBreakRule = String(payload.finalTieBreakRule || 'NO_TAMPIL_TERKECIL').trim().toUpperCase();
      if (['NO_TAMPIL_TERKECIL', 'TETAP_SERI'].indexOf(finalTieBreakRule) === -1) {
        throw new Error('Aturan seri akhir event tidak dikenali.');
      }

      var participantMap = Object.create(null);
      readTabRaw_(opened.ss.getSheetByName('Peserta')).rows.forEach(function (row) {
        if (String(row[1] || '').trim() !== jenjang) return;
        var no = String(row[0] || '').trim();
        if (no) participantMap[no] = true;
      });

      if (!payload.awards.length) throw new Error('Tambahkan minimal satu gelar kejuaraan.');
      var awardCodes = Object.create(null);
      var rows = payload.awards.map(function (item, index) {
        if (!item || typeof item !== 'object') throw new Error('Gelar baris ' + (index + 1) + ' tidak valid.');
        var code = String(item.code || '').trim();
        var name = String(item.name || '').trim();
        var penalty = String(item.penalty || '').trim().toUpperCase();
        var winners = Number(item.winners);
        if (!/^[A-Za-z0-9._-]{1,60}$/.test(code)) throw new Error('Kode gelar baris ' + (index + 1) + ' tidak valid.');
        if (!name) throw new Error('Nama gelar baris ' + (index + 1) + ' wajib diisi.');
        if (awardCodes[code.toLowerCase()]) throw new Error('Kode gelar "' + code + '" digunakan lebih dari sekali.');
        awardCodes[code.toLowerCase()] = true;
        if (!Number.isInteger(winners) || winners < 1 || winners > 99) {
          throw new Error('Jumlah pemenang gelar "' + name + '" harus 1 sampai 99.');
        }
        if (['TANPA_POTONGAN', 'PERINGKAT', 'UMUM'].indexOf(penalty) === -1) {
          throw new Error('Aturan penalti gelar "' + name + '" tidak dikenali.');
        }
        var manualInput = item.manualInput === true;
        var awardTieKeys = Object.create(null);
        var awardTieBreakers = (Array.isArray(item.tieBreakers) ? item.tieBreakers : defaultTieBreakers)
          .map(function (tieItem, tieIndex) {
            if (!tieItem || typeof tieItem !== 'object') {
              throw new Error('Tie-Breaker gelar "' + name + '" baris ' + (tieIndex + 1) + ' tidak valid.');
            }
            var tieType = String(tieItem.type || '').trim().toUpperCase();
            var tieCode = String(tieItem.code || '').trim();
            if ((tieType !== 'ASPEK' && tieType !== 'BUTIR' && tieType !== 'RUMUS') ||
                (tieType === 'ASPEK' && !aspectMap[tieCode]) ||
                (tieType === 'BUTIR' && !Object.prototype.hasOwnProperty.call(rubricMap, tieCode)) ||
                (tieType === 'RUMUS' && tieCode !== 'TOTAL_PERINGKAT')) {
              throw new Error('Tie-Breaker gelar "' + name + '" baris ' + (tieIndex + 1) + ' tidak cocok dengan jenjang aktif.');
            }
            var tieKey = tieType + ':' + tieCode;
            if (awardTieKeys[tieKey]) throw new Error('Tie-Breaker "' + tieCode + '" pada gelar "' + name + '" duplikat.');
            awardTieKeys[tieKey] = true;
            return { type: tieType, code: tieCode };
          });

        var mappedKeys = Object.create(null);
        var mappedAspects = Object.create(null);
        var mappings = (Array.isArray(item.mappings) ? item.mappings : []).map(function (mapping, mapIndex) {
          if (!mapping || typeof mapping !== 'object') {
            throw new Error('Pemetaan gelar "' + name + '" baris ' + (mapIndex + 1) + ' tidak valid.');
          }
          var type = String(mapping.type || '').trim().toUpperCase();
          var sourceCode = String(mapping.code || '').trim();
          if ((type !== 'ASPEK' && type !== 'BUTIR') ||
              (type === 'ASPEK' && !aspectMap[sourceCode]) ||
              (type === 'BUTIR' && !Object.prototype.hasOwnProperty.call(rubricMap, sourceCode))) {
            throw new Error('Pemetaan gelar "' + name + '" tidak cocok dengan jenjang aktif.');
          }
          var key = type + ':' + sourceCode;
          if (mappedKeys[key]) throw new Error('Pemetaan "' + sourceCode + '" pada gelar "' + name + '" duplikat.');
          if (type === 'ASPEK') mappedAspects[sourceCode] = true;
          mappedKeys[key] = true;
          return { type: type, code: sourceCode };
        });
        mappings.forEach(function (mapping) {
          if (mapping.type === 'BUTIR' && mappedAspects[rubricMap[mapping.code]]) {
            throw new Error('Gelar "' + name + '" tidak boleh memetakan seluruh aspek sekaligus butir di aspek yang sama.');
          }
        });
        if (!mappings.length && !manualInput) throw new Error('Pilih minimal satu sumber nilai untuk gelar "' + name + '".');
        var manualScores = item.manualScores && typeof item.manualScores === 'object'
          ? item.manualScores : {};
        Object.keys(manualScores).forEach(function (teamNo) {
          var score = Number(manualScores[teamNo]);
          if (!manualInput || !participantMap[teamNo] || !isFinite(score) || score < 0) {
            throw new Error('Nilai manual pada gelar "' + name + '" harus angka tidak negatif untuk peserta jenjang ini.');
          }
        });

        return [
          code,
          safeSheetText_(name),
          jenjang,
          'JUMLAH',
          winners,
          index + 1,
          JSON.stringify(mappings),
          penalty,
          JSON.stringify(awardTieBreakers),
          JSON.stringify(manualScores),
          finalTieBreakRule
        ];
      });

      var existingRows = readTabRaw_(championshipSheet).rows.filter(function (row) {
        return String(row[2] || '').trim() !== jenjang && participantHasData_(row);
      }).map(function (row) {
        var copy = row.slice(0, 11);
        while (copy.length < 11) copy.push('');
        return copy;
      });
      writeTableBlock_(
        championshipSheet,
        ['Kode_Juara', 'Nama_Kategori', 'Jenjang', 'Basis_Hitung', 'Jumlah_Pemenang', 'Urutan_MC', 'Pemetaan_Nilai_JSON', 'Perlakuan_Penalti', 'Prioritas_Tie_Breaker_JSON', 'Nilai_Manual_JSON', 'Aturan_Seri_Akhir'],
        existingRows.concat(rows)
      );
      upsertOverviewKeys_(opened.ss.getSheetByName('Overview'), {
        Aturan_Seri_Akhir: finalTieBreakRule
      });
      appendAuditRow_(
        opened.ss,
        session.username,
        session.peran,
        'SIMPAN_KEJUARAAN',
        'Simpan pengaturan kejuaraan jenjang ' + jenjang,
        'Gelar: ' + rows.map(function (row) { return row[0] + '=' + row[1] + ' (' + row[7] + ')'; }).join(', ') +
          '; agregasi juri: JUMLAH; perlakuan DQ: dikeluarkan dari peringkat dan ditandai'
      );
      invalidatePublicCache_(kodeEvent);
      return { kodeEvent: kodeEvent, jenjang: jenjang, jumlahGelar: rows.length };
    });
  });
  return jsonResponse_(true, result, null);
}

function sanitizeExportMatrix_(values, label) {
  if (!Array.isArray(values) || !values.length || !Array.isArray(values[0]) || !values[0].length) {
    throw new Error(label + ' harus berisi header dan baris data.');
  }
  var width = values[0].length;
  var cellCount = values.length * width;
  if (cellCount > 300000) throw new Error(label + ' terlalu besar untuk diekspor sekaligus.');
  return values.map(function (row, rowIndex) {
    if (!Array.isArray(row) || row.length !== width) {
      throw new Error(label + ' memiliki jumlah kolom berbeda pada baris ' + (rowIndex + 1) + '.');
    }
    return row.map(function (value) {
      if (value === null || value === undefined) return '';
      if (typeof value === 'number') {
        if (!isFinite(value)) throw new Error(label + ' memuat angka tidak valid.');
        return value;
      }
      if (typeof value === 'boolean') return value;
      if (typeof value !== 'string') throw new Error(label + ' memuat tipe data yang tidak didukung.');
      return safeSheetText_(value);
    });
  });
}

function writeExportMatrix_(sheet, values) {
  sheet.getRange(1, 1, values.length, values[0].length).setValues(values);
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, values[0].length).setFontWeight('bold');
}

function handleExportResultsWorkbook_(payload) {
  var session = requireAuth_(payload, ['SUPERADMIN', 'PENYELENGGARA']);
  var kodeEvent = assertEventScope_(session, payload.kodeEvent || session.kodeEvent);
  var jenjang = String(payload.jenjang || '').trim();
  var result = withScriptLock_(function () {
    return withIdempotency_(payload, function () {
      var opened = openEventSpreadsheet_(kodeEvent);
      var overview = parseOverviewRaw_(opened.ss);
      assertActiveJenjang_(overview, jenjang);
      var participantRows = readTabRaw_(opened.ss.getSheetByName('Peserta')).rows.filter(function (row) {
        return String(row[1] || '').trim() === jenjang && String(row[0] || '').trim();
      });
      var participants = Object.create(null);
      participantRows.forEach(function (row) {
        participants[String(row[0]).trim()] = true;
      });
      if (!participantRows.length) throw new Error('Belum ada peserta pada jenjang yang dipilih.');
      var olahData = sanitizeExportMatrix_(payload.olahData, 'OLAH_DATA');
      var ranking = sanitizeExportMatrix_(payload.ranking, 'RANKING');
      if (!Array.isArray(payload.teamTabs) || payload.teamTabs.length !== participantRows.length) {
        throw new Error('Ekspor harus memuat tepat satu tab rincian untuk setiap peserta jenjang ini.');
      }
      var teamTabs = [];
      var seen = Object.create(null);
      var totalCellCount = olahData.length * olahData[0].length +
        ranking.length * ranking[0].length;
      payload.teamTabs.forEach(function (item, index) {
        var noTampil = String(item && item.noTampil || '').trim();
        if (!participants[noTampil] || seen[noTampil]) {
          throw new Error('Nomor tampil pada tab rincian baris ' + (index + 1) + ' tidak valid atau duplikat.');
        }
        seen[noTampil] = true;
        var name = teamSheetName_(jenjang, noTampil);
        if (name.length > 100) throw new Error('Nama tab untuk nomor tampil ' + noTampil + ' terlalu panjang.');
        teamTabs.push({
          name: name,
          values: sanitizeExportMatrix_(item.values, 'Tab ' + name)
        });
        totalCellCount += teamTabs[teamTabs.length - 1].values.length *
          teamTabs[teamTabs.length - 1].values[0].length;
      });
      if (totalCellCount > 500000) {
        throw new Error('Ekspor melebihi 500.000 sel. Kurangi jumlah peserta atau butir per jenjang.');
      }
      var gradePart = scoringGradeKey_(jenjang);
      var olahName = 'OLAH_DATA_' + gradePart;
      var rankingName = 'RANKING_' + gradePart;
      var timestamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd_HHmmss');
      var output = SpreadsheetApp.create('REKAP_RINCI_' + kodeEvent + '_' + gradePart + '_' + timestamp);
      var first = output.getSheets()[0];
      first.setName(olahName);
      writeExportMatrix_(first, olahData);
      var rankingSheet = output.insertSheet(rankingName);
      writeExportMatrix_(rankingSheet, ranking);
      teamTabs.forEach(function (item) {
        var teamSheet = output.insertSheet(item.name);
        writeExportMatrix_(teamSheet, item.values);
      });
      SpreadsheetApp.flush();
      DriveApp.getFileById(output.getId()).moveTo(getEventMediaFolder_(opened.meta));
      var url = output.getUrl();
      appendAuditRow_(
        opened.ss, session.username, session.peran, 'EKSPOR_REKAP_RINCI',
        'Ekspor rekap rinci jenjang ' + jenjang,
        output.getId() + '|jumlah_peserta=' + participantRows.length
      );
      return { fileId: output.getId(), url: url, jenjang: jenjang, jumlahPeserta: participantRows.length };
    });
  });
  return jsonResponse_(true, result, null);
}

function handleBackupEventDatabase_(payload) {
  var session = requireAuth_(payload, ['SUPERADMIN', 'PENYELENGGARA']);
  var kodeEvent = assertEventScope_(session, payload.kodeEvent || session.kodeEvent);
  var result = withScriptLock_(function () {
    return withIdempotency_(payload, function () {
      var opened = openEventSpreadsheet_(kodeEvent);
      if (!opened.meta.folderId) throw new Error('Folder Drive event belum tersedia.');
      var folder = DriveApp.getFolderById(opened.meta.folderId);
      var timestamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd_HHmmss');
      var file = DriveApp.getFileById(opened.meta.spreadsheetId)
        .makeCopy('BACKUP_DATABASE_' + kodeEvent + '_' + timestamp, folder);
      appendAuditRow_(
        opened.ss, session.username, session.peran, 'BACKUP_DATABASE_EVENT',
        'Buat backup database event',
        file.getId() + '|' + file.getName()
      );
      return { fileId: file.getId(), url: file.getUrl(), name: file.getName() };
    });
  });
  return jsonResponse_(true, result, null);
}

function upsertOverviewKeys_(sheet, updates) {
  var data = sheet.getDataRange().getValues();
  var map = {};
  var order = [];
  for (var i = 1; i < data.length; i++) {
    var key = String(data[i][0] || '').trim();
    if (!key || map.hasOwnProperty(key)) continue;
    map[key] = data[i][1];
    order.push(key);
  }
  Object.keys(updates).forEach(function (key) {
    if (order.indexOf(key) === -1) order.push(key);
    map[key] = updates[key];
  });
  var rows = [['Kunci', 'Nilai']];
  order.forEach(function (key) { rows.push([key, map[key]]); });
  var last = sheet.getLastRow();
  if (last > rows.length) {
    sheet.getRange(rows.length + 1, 1, last - rows.length, 2).clearContent();
  }
  sheet.getRange(1, 1, rows.length, 2).setValues(rows);
  return map;
}

function syncMasterIdentity_(meta, fields) {
  var sheet = openMasterSheet_();
  var header = masterHeaderMap_(sheet);
  var row = sheet.getRange(meta.rowIndex, 1, 1, header.width).getValues()[0];
  var fieldsByHeader = {
    Nama_Event: fields.namaEvent,
    Penanggungjawab_Event: fields.penanggungjawab,
    Instansi_Penyelenggara_Event: fields.instansi,
    Tanggal: fields.tanggal,
    Status: fields.status,
    Tingkatan_Event: fields.tingkatanEvent,
    Provinsi: fields.provinsi,
    Kabupaten_Kota: fields.kabupatenKota,
    Tanggal_Selesai: fields.tanggalSelesai,
    Pamflet_URL: fields.pamfletUrl
  };
  Object.keys(fieldsByHeader).forEach(function (name) {
    if (fieldsByHeader[name] != null) {
      row[header.columns[masterHeaderKey_(name)]] = fieldsByHeader[name];
    }
  });
  sheet.getRange(meta.rowIndex, 1, 1, header.width).setValues([row]);
}

function applyJuriRoster_(ss, juriList) {
  var sh = ss.getSheetByName('Daftar_Juri');
  if (!sh) sh = ss.insertSheet('Daftar_Juri');
  var tab = readTabRaw_(sh);
  var byNo = {};
  tab.rows.forEach(function (r) {
    var no = String(r[0] || '').trim();
    if (no) byNo[no] = r;
  });

  var seen = {};
  var out = [];
  juriList.forEach(function (j, idx) {
    var nama = String((j && (j.nama || j.namaJuri)) || '').trim();
    if (!nama) return;
    var no = String((j && (j.noJuri || j.no)) || (idx + 1)).trim();
    var status = /non/i.test(String((j && j.status) || '')) ? 'Nonaktif' : 'Aktif';
    seen[no] = true;
    var old = byNo[no];
    if (old) {
      var copy = old.slice();
      while (copy.length < 7) copy.push('');
      copy[0] = no;
      copy[1] = nama;
      copy[6] = status;
      out.push(copy.slice(0, 7));
    } else {
      out.push([no, nama, '', '', '', '', status]);
    }
  });

  Object.keys(byNo).forEach(function (no) {
    if (seen[no]) return;
    var old = byNo[no].slice();
    while (old.length < 7) old.push('');
    var hasAccount = String(old[2] || '').trim() || String(old[3] || '').trim();
    if (!hasAccount) return;
    old[6] = 'Nonaktif';
    out.push(old.slice(0, 7));
  });

  out.sort(function (a, b) { return (Number(a[0]) || 0) - (Number(b[0]) || 0); });
  var header = ['No_Juri', 'Nama_Juri', 'Username', 'PIN_Hash', 'Jenjang_Tugas', 'Aspek_Tugas', 'Status'];
  var block = [header].concat(out);
  var last = sh.getLastRow();
  var width = Math.max(7, sh.getLastColumn() || 7);
  if (last > block.length) {
    sh.getRange(block.length + 1, 1, last - block.length, width).clearContent();
  }
  sh.getRange(1, 1, block.length, 7).setValues(block);
}

function getEventMediaFolder_(meta) {
  if (!meta.folderId) throw new Error('Folder event belum tercatat di master index.');
  var parent = DriveApp.getFolderById(meta.folderId);
  var found = parent.getFoldersByName('Media');
  if (found.hasNext()) return found.next();
  return parent.createFolder('Media');
}

function tryTrashDriveUrl_(url) {
  var match = String(url || '').match(/[?&/](?:id=|d\/)([a-zA-Z0-9_-]+)/);
  if (!match) return;
  try { DriveApp.getFileById(match[1]).setTrashed(true); } catch (e) { }
}

function handleUpdateOverview_(payload) {
  var session = requireAuth_(payload, ['SUPERADMIN', 'PENYELENGGARA']);
  var kodeEvent = assertEventScope_(session, payload.kodeEvent || session.kodeEvent);
  var updates = {};
  var masterFields = {};
  var touchJuri = Array.isArray(payload.juri);

  if (payload.namaEvent != null) {
    var nama = String(payload.namaEvent || '').trim();
    if (!nama) return jsonResponse_(false, null, 'Nama lomba wajib diisi.');
    updates.Nama_Event = nama;
    masterFields.namaEvent = nama;
  }
  if (payload.penanggungjawab != null) {
    var pj = String(payload.penanggungjawab || '').trim();
    if (!pj) return jsonResponse_(false, null, 'Penanggung jawab wajib diisi.');
    updates.Penanggungjawab_Event = pj;
    masterFields.penanggungjawab = pj;
  }
  if (payload.instansi != null) {
    var instansi = String(payload.instansi || '').trim();
    if (!instansi) return jsonResponse_(false, null, 'Instansi penyelenggara wajib diisi.');
    updates.Instansi_Penyelenggara_Event = instansi;
    masterFields.instansi = instansi;
  }
  if (payload.venue != null) {
    updates.Venue = String(payload.venue || '').trim();
  }
  if (payload.lokasi != null) {
    updates.Lokasi = String(payload.lokasi || '').trim();
  }
  if (payload.tingkatanEvent != null) {
    var tingkat = String(payload.tingkatanEvent || '').trim();
    if (['Nasional', 'Provinsi', 'Kabupaten'].indexOf(tingkat) === -1) {
      return jsonResponse_(false, null, 'Tingkatan event tidak dikenali.');
    }
    updates.Tingkatan_Event = tingkat;
    masterFields.tingkatanEvent = tingkat;
  }
  if (payload.provinsi != null) {
    updates.Provinsi = String(payload.provinsi || '').trim();
    masterFields.provinsi = updates.Provinsi;
  }
  if (payload.kabupatenKota != null) {
    updates.Kabupaten_Kota = String(payload.kabupatenKota || '').trim();
    masterFields.kabupatenKota = updates.Kabupaten_Kota;
  }
  var requestedLevel = payload.tingkatanEvent != null
    ? String(payload.tingkatanEvent || '').trim()
    : '';
  var requestedProvince = payload.provinsi != null
    ? String(payload.provinsi || '').trim()
    : '';
  var requestedCity = payload.kabupatenKota != null
    ? String(payload.kabupatenKota || '').trim()
    : '';
  if (requestedLevel && requestedLevel !== 'Nasional' && !requestedProvince) {
    return jsonResponse_(false, null, 'Provinsi wajib dipilih untuk tingkatan event ini.');
  }
  if (requestedLevel === 'Kabupaten' && !requestedCity) {
    return jsonResponse_(false, null, 'Kabupaten/Kota wajib dipilih untuk tingkatan Kabupaten.');
  }
  if (payload.tanggal != null || payload.tanggalMulai != null) {
    var tanggalMulai = String(payload.tanggalMulai != null ? payload.tanggalMulai : payload.tanggal || '').trim();
    if (tanggalMulai && !/^\d{4}-\d{2}-\d{2}$/.test(tanggalMulai)) {
      return jsonResponse_(false, null, 'Tanggal mulai harus berformat tahun-bulan-hari.');
    }
    updates.Tanggal = tanggalMulai;
    updates.Tanggal_Mulai = tanggalMulai;
    masterFields.tanggal = tanggalMulai;
  }
  if (payload.tanggalSelesai != null) {
    var tanggalSelesai = String(payload.tanggalSelesai || '').trim();
    if (tanggalSelesai && !/^\d{4}-\d{2}-\d{2}$/.test(tanggalSelesai)) {
      return jsonResponse_(false, null, 'Tanggal selesai harus berformat tahun-bulan-hari.');
    }
    var tanggalAwal = String(updates.Tanggal_Mulai || updates.Tanggal || '');
    if (tanggalSelesai && tanggalAwal && tanggalSelesai < tanggalAwal) {
      return jsonResponse_(false, null, 'Tanggal selesai tidak boleh sebelum tanggal mulai.');
    }
    updates.Tanggal_Selesai = tanggalSelesai;
    masterFields.tanggalSelesai = tanggalSelesai;
  }
  if (payload.status != null) {
    var status = String(payload.status || '').trim();
    if (EVENT_STATUS_LIST.indexOf(status) === -1) {
      return jsonResponse_(false, null, 'Status event tidak dikenali.');
    }
    updates.Status = status;
    masterFields.status = status;
  }
  if (payload.jenjangAktif != null) {
    var jenjang = normalizeJenjangList_(payload.jenjangAktif);
    if (!jenjang.length) return jsonResponse_(false, null, 'Pilih minimal satu divisi jenjang.');
    updates.Jenjang_Aktif = jenjang.join(',');
  }
  if (payload.freezeKlasemen != null) {
    updates.Freeze_Klasemen = payload.freezeKlasemen === true || String(payload.freezeKlasemen).toUpperCase() === 'TRUE' ? 'TRUE' : 'FALSE';
  }
  if (!Object.keys(updates).length && !touchJuri) {
    return jsonResponse_(false, null, 'Tidak ada data overview yang diubah.');
  }

  var data = withScriptLock_(function () {
    return withIdempotency_(payload, function () {
      var opened = openEventSpreadsheet_(kodeEvent);
      var before = parseOverviewRaw_(opened.ss);
      var sheet = opened.ss.getSheetByName('Overview');
      if (!sheet) throw new Error('Tab Overview tidak ditemukan.');
      if (Object.keys(updates).length) upsertOverviewKeys_(sheet, updates);
      if (touchJuri) applyJuriRoster_(opened.ss, payload.juri);
      if (Object.keys(masterFields).length) syncMasterIdentity_(opened.meta, masterFields);

      var changed = Object.keys(updates);
      var detail = changed.map(function (key) {
        return key + ': ' + String(before[key] == null ? '' : before[key]) + ' -> ' + String(updates[key]);
      }).join(' | ');
      if (touchJuri) detail += (detail ? ' | ' : '') + 'Daftar juri diperbarui';
      if (detail.length > 4500) detail = detail.slice(0, 4500);

      var aksi = 'UPDATE_OVERVIEW';
      if (changed.length === 1 && changed[0] === 'Freeze_Klasemen') {
        aksi = updates.Freeze_Klasemen === 'TRUE' ? 'FREEZE_KLASEMEN' : 'BUKA_KLASEMEN';
      } else if (changed.length === 1 && changed[0] === 'Status') {
        aksi = 'STATUS_EVENT';
      }
      appendAuditRow_(
        opened.ss,
        session.username,
        session.peran,
        aksi,
        String(payload.alasan || 'Perbarui data overview lomba'),
        detail
      );
      invalidatePublicCache_(kodeEvent);
      return { overview: sanitizeOverview_(parseOverviewRaw_(opened.ss)) };
    });
  });

  return jsonResponse_(true, data, null);
}

function handleUploadFile_(payload) {
  var session = requireAuth_(payload, ['SUPERADMIN', 'PENYELENGGARA', 'JURI']);
  var kodeEvent = assertEventScope_(session, payload.kodeEvent || session.kodeEvent);
  var kind = String(payload.kind || '').trim().toLowerCase();
  var isEvidence = kind === 'omr-bukti';
  var isPdf = kind === 'rekap-pdf';
  var maxBytes = isPdf ? 8 * 1024 * 1024 : UPLOAD_MAX_BYTES;
  if (kind !== 'logo' && kind !== 'pamflet' && !isEvidence && !isPdf) {
    return jsonResponse_(false, null, 'Jenis berkas harus logo, pamflet, omr-bukti, atau rekap-pdf.');
  }
  if (isPdf && session.peran === 'JURI') {
    throw new Error('Juri tidak berwenang menyimpan PDF rekap event.');
  }
  if (!isEvidence && !isPdf && session.peran === 'JURI') {
    throw new Error('Juri hanya dapat mengunggah foto sebagai bukti OMR.');
  }
  var b64 = String(payload.base64 || '').replace(/^data:[^;]+;base64,/, '').replace(/\s/g, '');
  if (!b64) return jsonResponse_(false, null, 'Data berkas kosong.');
  if (b64.length > Math.ceil(maxBytes * 4 / 3) + 8) {
    return jsonResponse_(false, null, 'Berkas melebihi batas ' + (isPdf ? '8 MB' : '1 MB') + '.');
  }
  var mime = String(payload.mimeType || 'image/jpeg').trim().toLowerCase();
  if (isPdf ? mime !== 'application/pdf' :
      (mime !== 'image/jpeg' && mime !== 'image/png' && mime !== 'image/webp')) {
    return jsonResponse_(false, null, isPdf
      ? 'PDF rincian harus berformat application/pdf.'
      : 'Hanya gambar JPG, PNG, atau WEBP yang diizinkan.');
  }

  var data = withScriptLock_(function () {
    return withIdempotency_(payload, function () {
      var bytes = Utilities.base64Decode(b64);
      if (!bytes || bytes.length > maxBytes) {
        throw new Error('Berkas melebihi batas ukuran ' + (isPdf ? '8 MB' : '1 MB') + '.');
      }
      if (isPdf && String.fromCharCode.apply(null, bytes.slice(0, 5)) !== '%PDF-') {
        throw new Error('Berkas rincian nilai bukan PDF yang valid.');
      }
      var opened = openEventSpreadsheet_(kodeEvent);
      var ov = parseOverviewRaw_(opened.ss);
      var evidenceMetadata = null;
      var pdfMetadata = null;
      if (isEvidence) {
        var jenjang = String(payload.jenjang || '').trim();
        var noTampil = String(payload.noTampil || '').trim();
        var juriSlot = Number(payload.juriSlot);
        var aspectCode = String(payload.aspectCode || '').trim();
        if (!jenjang || !noTampil || !Number.isInteger(juriSlot) || juriSlot < 1 || !aspectCode) {
          throw new Error('Jenjang, tim, slot Juri, dan aspek wajib diisi untuk foto bukti OMR.');
        }
        assertActiveJenjang_(ov, jenjang);
        if (!getParticipant_(opened.ss, jenjang, noTampil)) throw new Error('Tim foto bukti tidak ditemukan.');
        if (juriSlot > juryCountForGrade_(ov, jenjang)) throw new Error('Slot Juri foto bukti tidak tersedia.');
        if (!readTabRaw_(opened.ss.getSheetByName('Aspek_Penilaian')).rows.some(function (row) {
          return String(row[0] || '').trim() === aspectCode && String(row[3] || '').trim() === jenjang;
        })) throw new Error('Aspek foto bukti tidak terdaftar untuk jenjang ini.');
        if (session.peran === 'JURI' &&
            (session.jenjangTugas !== jenjang || Number(session.juriSlot) !== juriSlot ||
             parseAspekTugas_(session.aspekTugas).indexOf(aspectCode) === -1)) {
          throw new Error('Juri hanya dapat mengunggah bukti untuk tugas yang diberikan.');
        }
        evidenceMetadata = {
          jenjang: jenjang,
          noTampil: noTampil,
          juriSlot: juriSlot,
          aspectCode: aspectCode,
          filename: String(payload.filename || 'foto-lembar.jpg').replace(/[^\w.-]+/g, '_').slice(0, 100)
        };
      }
      if (isPdf) {
        var pdfJenjang = String(payload.jenjang || '').trim();
        var pdfNoTampil = String(payload.noTampil || '').trim();
        if (!pdfJenjang || !pdfNoTampil) {
          throw new Error('Jenjang dan nomor tampil wajib diisi untuk PDF rincian tim.');
        }
        assertActiveJenjang_(ov, pdfJenjang);
        if (!getParticipant_(opened.ss, pdfJenjang, pdfNoTampil)) {
          throw new Error('Tim PDF rincian tidak ditemukan pada jenjang ini.');
        }
        var pdfFilename = String(payload.filename || 'Rincian_Nilai.pdf')
          .replace(/[^\w.-]+/g, '_').slice(0, 100);
        if (!/\.pdf$/i.test(pdfFilename)) pdfFilename += '.pdf';
        pdfMetadata = { jenjang: pdfJenjang, noTampil: pdfNoTampil, filename: pdfFilename };
      }
      var folder = getEventMediaFolder_(opened.meta);
      var ext = isPdf ? '.pdf' : (mime === 'image/png' ? '.png' : (mime === 'image/webp' ? '.webp' : '.jpg'));
      var fileName = isEvidence
        ? 'OMR_' + opened.meta.kodeEvent + '_' + scoringGradeKey_(evidenceMetadata.jenjang) +
          '_' + evidenceMetadata.noTampil + '_J' + evidenceMetadata.juriSlot + '_' +
          evidenceMetadata.aspectCode + '_' + Date.now() + ext
        : (isPdf ? pdfMetadata.filename : kind + '_' + opened.meta.kodeEvent + ext);
      var blob = Utilities.newBlob(bytes, mime, fileName);
      var file = folder.createFile(blob);
      if (!isEvidence && !isPdf) {
        try {
          file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
        } catch (shareErr) {
          try {
            file.setTrashed(true);
          } catch (cleanupErr) {
            throw new Error('Drive menolak akses publik untuk gambar (' + shareErr.message +
              '), dan berkas sementara ' + file.getId() + ' gagal dibersihkan (' + cleanupErr.message + ').');
          }
          throw new Error('Drive menolak akses publik untuk gambar: ' + shareErr.message);
        }
      }
      var url = isEvidence || isPdf ? file.getUrl() : 'https://lh3.googleusercontent.com/d/' + file.getId();
      if (isEvidence || isPdf) {
        appendAuditRow_(
          opened.ss,
          session.username,
          session.peran,
          isPdf ? 'UPLOAD_PDF_REKAP_TIM' : 'UPLOAD_FOTO_BUKTI_OMR',
          isPdf ? 'PDF rincian nilai tim disimpan ke Drive' : 'Foto lembar OMR disimpan sebagai bukti',
          isPdf
            ? [pdfMetadata.jenjang, pdfMetadata.noTampil, file.getId()].join('|')
            : [evidenceMetadata.jenjang, evidenceMetadata.noTampil, 'J' + evidenceMetadata.juriSlot,
              evidenceMetadata.aspectCode, file.getId()].join('|')
        );
        return { kind: kind, fileId: file.getId(), url: url };
      } else {
        var key = kind === 'logo' ? 'Logo_URL' : 'Pamflet_URL';
        var previousUrl = ov[key];
        var sheet = opened.ss.getSheetByName('Overview');
        upsertOverviewKeys_(sheet, (function () {
          var patch = {};
          patch[key] = url;
          return patch;
        })());
        if (kind === 'pamflet') syncMasterIdentity_(opened.meta, { pamfletUrl: url });
        appendAuditRow_(
          opened.ss,
          session.username,
          session.peran,
          kind === 'logo' ? 'UPLOAD_LOGO' : 'UPLOAD_PAMFLET',
          'Unggah berkas ke folder Media event',
          file.getId()
        );
        tryTrashDriveUrl_(previousUrl);
        invalidatePublicCache_(kodeEvent);
        return { kind: kind, fileId: file.getId(), url: url, overview: sanitizeOverview_(parseOverviewRaw_(opened.ss)) };
      }
    });
  });

  return jsonResponse_(true, data, null);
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
    masterId = masterSs.getId();
    props.setProperty('MASTER_INDEX_ID', masterId);
    if (rootFolder) {
      DriveApp.getFileById(masterId).moveTo(rootFolder);
    }
  }

  ensureMasterHeaders_(openMasterSheet_());
  ensureOrganizerAccountSheet_(openMasterSpreadsheet_());

  Logger.log('TEMPLATE_DB_ID = ' + templateId);
  Logger.log('MASTER_INDEX_ID = ' + masterId);
  return { TEMPLATE_DB_ID: templateId, MASTER_INDEX_ID: masterId };
}

function migrasiAkunPenyelenggara() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('MIGRASI_AKUN_PENYELENGGARA_SELESAI') === 'true') {
    return { migrated: false, message: 'Migrasi akun Penyelenggara sudah pernah dijalankan.' };
  }

  return withScriptLock_(function () {
    if (props.getProperty('MIGRASI_AKUN_PENYELENGGARA_SELESAI') === 'true') {
      return { migrated: false, message: 'Migrasi akun Penyelenggara sudah pernah dijalankan.' };
    }

    var masterSs = openMasterSpreadsheet_();
    var accountSheet = ensureOrganizerAccountSheet_(masterSs);
    var accountHeader = organizerHeaderMap_(accountSheet);
    var accountRows = accountSheet.getDataRange().getValues();
    var accountsByUsername = Object.create(null);
    accountRows.slice(1).forEach(function (row, index) {
      var username = String(row[accountHeader.columns.username] || '').trim();
      if (username) accountsByUsername[username.toLowerCase()] = {
        rowIndex: index + 2,
        row: row,
        pinHash: String(row[accountHeader.columns.pin_hash] || '').trim()
      };
    });

    var master = openMasterSheet_();
    var masterHeader = masterHeaderMap_(master);
    var masterRows = master.getDataRange().getValues();
    var migratedAccounts = 0;
    var ownersAssigned = 0;
    var skippedWithoutHash = 0;
    var pinHashConflicts = [];
    var now = new Date().toISOString();

    for (var i = 1; i < masterRows.length; i++) {
      var masterRow = masterRows[i];
      var kodeEvent = String(masterRowValue_(masterRow, masterHeader.columns, 'Kode_Event') || '').trim();
      var spreadsheetId = String(masterRowValue_(masterRow, masterHeader.columns, 'Spreadsheet_ID_Event') || '').trim();
      if (!kodeEvent || !spreadsheetId) continue;

      var eventSs = SpreadsheetApp.openById(spreadsheetId);
      var overviewSheet = eventSs.getSheetByName('Overview');
      if (!overviewSheet) continue;
      var overview = parseOverviewRaw_(eventSs);
      var primaryUsername = String(overview.Penyelenggara_Username || '').trim();
      var legacyAccounts = [];
      if (primaryUsername) {
        var primaryHash = String(overview.Penyelenggara_PIN_Hash || '').trim();
        if (!isStoredPinHash_(primaryHash) && /^\d{4,6}$/.test(primaryHash)) {
          primaryHash = hashPin_(primaryHash);
        }
        legacyAccounts.push({
          username: primaryUsername,
          nama: String(overview.Penyelenggara_Nama || 'Penyelenggara').trim(),
          pinHash: primaryHash,
          status: 'Aktif'
        });
      }

      var extras = [];
      try {
        extras = JSON.parse(overview.Akun_Penyelenggara_JSON || '[]');
      } catch (parseError) {
        Logger.log('Akun Penyelenggara legacy tidak valid pada event ' + kodeEvent + '.');
      }
      if (Array.isArray(extras)) {
        extras.forEach(function (account) {
          if (!account || !String(account.username || '').trim()) return;
          var extraHash = String(account.pinHash || '').trim();
          var legacyPin = String(account.pin || '').trim();
          if (!isStoredPinHash_(extraHash) && /^\d{4,6}$/.test(legacyPin)) {
            extraHash = hashPin_(legacyPin);
          }
          legacyAccounts.push({
            username: String(account.username).trim(),
            nama: String(account.nama || 'Penyelenggara').trim(),
            pinHash: extraHash,
            status: String(account.status || 'Aktif').trim()
          });
        });
      }

      legacyAccounts.forEach(function (legacy) {
        var usernameKey = legacy.username.toLowerCase();
        var existing = accountsByUsername[usernameKey];
        if (existing) {
          if (!isStoredPinHash_(existing.pinHash) && isStoredPinHash_(legacy.pinHash)) {
            existing.row[accountHeader.columns.pin_hash] = legacy.pinHash;
            accountSheet.getRange(existing.rowIndex, accountHeader.columns.pin_hash + 1).setValue(legacy.pinHash);
            existing.pinHash = legacy.pinHash;
          }
          // Bila akun lama terduplikasi, hash valid pertama menjadi kredensial global.
          if (isStoredPinHash_(legacy.pinHash) && isStoredPinHash_(existing.pinHash) &&
              legacy.pinHash !== existing.pinHash) pinHashConflicts.push(legacy.username);
          return;
        }
        if (!isStoredPinHash_(legacy.pinHash)) {
          skippedWithoutHash++;
        }
        var row = Array(accountHeader.width).fill('');
        row[accountHeader.columns.username] = legacy.username;
        row[accountHeader.columns.nama] = legacy.nama;
        row[accountHeader.columns.pin_hash] = isStoredPinHash_(legacy.pinHash) ? legacy.pinHash : '';
        row[accountHeader.columns.status] =
          String(legacy.status || '').trim().toUpperCase() === 'NONAKTIF' ? 'Nonaktif' : 'Aktif';
        row[accountHeader.columns.dibuat] = now;
        accountSheet.getRange(accountSheet.getLastRow() + 1, 1, 1, accountHeader.width).setValues([row]);
        accountsByUsername[usernameKey] = {
          rowIndex: accountSheet.getLastRow(),
          row: row,
          pinHash: isStoredPinHash_(legacy.pinHash) ? legacy.pinHash : ''
        };
        migratedAccounts++;
      });

      var currentOwner = String(masterRowValue_(masterRow, masterHeader.columns, 'Pemilik_Username') || '').trim();
      var ownerUsername = currentOwner || primaryUsername;
      if (!ownerUsername && legacyAccounts.length) ownerUsername = legacyAccounts[0].username;
      if (!currentOwner && ownerUsername) {
        masterRow[masterHeader.columns[masterHeaderKey_('Pemilik_Username')]] = ownerUsername;
        ownersAssigned++;
      }
      master.getRange(i + 1, 1, 1, masterHeader.width).setValues([masterRow]);

      upsertOverviewKeys_(overviewSheet, {
        Penyelenggara_Username: ownerUsername,
        Penyelenggara_PIN_Hash: '',
        Akun_Penyelenggara_JSON: '[]'
      });
    }

    props.setProperty('MIGRASI_AKUN_PENYELENGGARA_SELESAI', 'true');
    return {
      migrated: true,
      accountsMigrated: migratedAccounts,
      ownersAssigned: ownersAssigned,
      accountsWithoutUsablePin: skippedWithoutHash,
      pinHashConflicts: pinHashConflicts.filter(function (name, index, list) {
        return list.indexOf(name) === index;
      })
    };
  });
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

// Layar Stopwatch mobile-first dengan antrean offline.
(function (global) {
  'use strict';

  const auth = global.RekapAuth;
  const session = auth && auth.requireLogin();
  if (!session) return;
  if (session.peran !== 'STOPWATCH') {
    auth.routeByRole(session);
    return;
  }

  const db = global.RekapDB;
  const eventCode = String(session.kodeEvent || '').trim();
  const owner = String(session.username || '').toLowerCase();
  const stateCacheKey = 'state:stopwatch:' + owner + ':' + eventCode;
  const localCacheKey = 'stopwatch-local:' + owner + ':' + eventCode;
  const elements = {
    event: document.getElementById('stopwatch-event-name'),
    sync: document.getElementById('stopwatch-sync'),
    menuToggle: document.getElementById('stopwatch-menu-toggle'),
    menu: document.getElementById('stopwatch-menu'),
    list: document.getElementById('stopwatch-team-select'),
    teamSummary: document.getElementById('stopwatch-team-summary'),
    max: document.getElementById('stopwatch-max'),
    minWrap: document.getElementById('stopwatch-min-wrap'),
    min: document.getElementById('stopwatch-min'),
    clock: document.getElementById('stopwatch-clock'),
    timeState: document.getElementById('stopwatch-time-state'),
    impact: document.getElementById('stopwatch-impact'),
    recordState: document.getElementById('stopwatch-record-state'),
    start: document.getElementById('stopwatch-start'),
    stop: document.getElementById('stopwatch-stop'),
    reset: document.getElementById('stopwatch-reset'),
    save: document.getElementById('stopwatch-save'),
    retry: document.getElementById('stopwatch-retry'),
    message: document.getElementById('stopwatch-message'),
    logout: document.getElementById('stopwatch-logout')
  };
  let serverData = null;
  let localData = { selectedKey: '', running: null, stoppedByKey: {} };
  let queueItems = [];
  let busy = false;
  let tickId = null;
  let queueWatchId = null;
  let wakeLock = null;

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function showMessage(text, isError) {
    elements.message.textContent = text || '';
    elements.message.classList.toggle('is-error', Boolean(isError));
  }

  function normalizeLocalData(value) {
    if (!value || typeof value !== 'object') {
      return { selectedKey: '', running: null, stoppedByKey: {}, submittedByKey: {} };
    }
    return {
      selectedKey: String(value.selectedKey || ''),
      running: value.running && typeof value.running === 'object' ? value.running : null,
      stoppedByKey: value.stoppedByKey && typeof value.stoppedByKey === 'object'
        ? value.stoppedByKey : {},
      submittedByKey: value.submittedByKey && typeof value.submittedByKey === 'object'
        ? value.submittedByKey : {}
    };
  }

  function keyFor(grade, no) {
    return String(grade || '').trim() + '|' + String(no || '').trim();
  }

  function columns(tab) {
    const result = Object.create(null);
    (tab && tab.headers || []).forEach(function (name, index) {
      result[String(name || '').trim().toLowerCase()] = index;
    });
    return result;
  }

  function participants() {
    const tab = serverData && serverData.tabs ? serverData.tabs.Peserta : null;
    const col = columns(tab);
    return (tab && tab.rows || []).filter(function (row) {
      return String(row[col.no_tampil] || '').trim() && String(row[col.jenjang] || '').trim();
    }).map(function (row) {
      const no = String(row[col.no_tampil]).trim();
      const grade = String(row[col.jenjang]).trim();
      const school = String(row[col.asal_sekolah] || '').trim();
      const teamName = String(row[col.nama_tim] || '').trim();
      const regu = String(row[col.regu] || '').trim();
      const name = school || teamName || 'Regu ' + no;
      return {
        no: no,
        grade: grade,
        name: name + (regu ? ' (' + regu + ')' : ''),
        regu: regu,
        key: keyFor(grade, no)
      };
    });
  }

  function timerFor(team) {
    const tab = serverData && serverData.tabs ? serverData.tabs.Timer_Lapangan : null;
    const col = columns(tab);
    const row = (tab && tab.rows || []).find(function (entry) {
      return String(entry[col.no_tampil] || '').trim() === team.no &&
        String(entry[col.jenjang] || '').trim() === team.grade;
    });
    if (!row) return { status: 'BELUM', duration: 0, start: '' };
    return {
      status: String(row[col.status] || 'BELUM').toUpperCase(),
      duration: Math.max(0, Number(row[col.durasi_detik]) || 0),
      durationMs: Math.max(0, Number(row[col.durasi_milidetik]) ||
        (Number(row[col.durasi_detik]) || 0) * 1000),
      start: String(row[col.waktu_mulai] || '')
    };
  }

  function isOwnTimerQueue(item) {
    const payload = item && item.payload || {};
    return item && item.action === 'saveTimerLapangan' &&
      payload.clientRole === 'STOPWATCH' &&
      String(payload.clientUsername || '').toLowerCase() === owner &&
      String(payload.kodeEvent || '') === eventCode;
  }

  function timerQueueFor(team) {
    return queueItems.find(function (item) {
      const payload = item.payload || {};
      return isOwnTimerQueue(item) &&
        String(payload.jenjang || '') === team.grade &&
        String(payload.noTampil || '') === team.no;
    }) || null;
  }

  function timeSettings() {
    const overview = serverData && serverData.overview || {};
    const value = serverData && serverData.timeSettings || {};
    return {
      maxSeconds: Math.max(1, Math.floor(Number(value.maxSeconds || overview.Durasi_Target_Detik) || 480)),
      overtimeRate: Math.max(0, Number(value.overtimeRate) || 0),
      overtimeUnit: String(value.overtimeUnit || 'DETIK').toUpperCase(),
      rounding: String(value.rounding || 'TEPAT').toUpperCase(),
      timePenaltyRealm: String(value.timePenaltyRealm || '').toUpperCase() === 'UMUM'
        ? 'UMUM' : 'PERINGKAT',
      minSeconds: value.minSeconds == null || value.minSeconds === ''
        ? null : Math.max(0, Number(value.minSeconds) || 0),
      minimumRule: String(value.minimumRule || 'NONAKTIF').toUpperCase(),
      minimumValue: value.minimumValue == null || value.minimumValue === ''
        ? null : Math.max(0, Number(value.minimumValue) || 0)
    };
  }

  function formatClock(milliseconds) {
    const tenths = Math.floor(Math.max(0, milliseconds) / 100);
    const totalSeconds = Math.floor(tenths / 10);
    return String(Math.floor(totalSeconds / 60)).padStart(2, '0') + ':' +
      String(totalSeconds % 60).padStart(2, '0') + '.' + String(tenths % 10);
  }

  function formatDuration(seconds) {
    const whole = Math.max(0, Math.floor(Number(seconds) || 0));
    return String(Math.floor(whole / 60)).padStart(2, '0') + ':' +
      String(whole % 60).padStart(2, '0');
  }

  function formatPoints(value) {
    return new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(Number(value) || 0);
  }

  function penaltyAt(seconds) {
    const settings = timeSettings();
    const duration = Math.max(0, Math.floor(Number(seconds) || 0));
    const unitSeconds = settings.overtimeUnit === 'MENIT' ? 60 : 1;
    const toUnits = function (value) {
      const units = value / unitSeconds;
      return settings.rounding === 'NAIK' ? Math.ceil(units) : units;
    };
    const overtimeSeconds = Math.max(0, duration - settings.maxSeconds);
    const overtime = toUnits(overtimeSeconds) * settings.overtimeRate;
    const shortfall = settings.minSeconds == null
      ? 0 : Math.max(0, Math.floor(settings.minSeconds) - duration);
    let belowPenalty = 0;
    let scoreCap = null;
    if (shortfall > 0) {
      if (settings.minimumRule === 'POTONG_TETAP') belowPenalty = settings.minimumValue || 0;
      if (settings.minimumRule === 'POTONG_PER_SATUAN') {
        belowPenalty = toUnits(shortfall) * settings.overtimeRate;
      }
      if (settings.minimumRule === 'BATAS_NILAI') scoreCap = settings.minimumValue;
    }
    return {
      overtimeSeconds: overtimeSeconds,
      overtime: Math.round(overtime * 100) / 100,
      shortfall: shortfall,
      belowPenalty: Math.round(belowPenalty * 100) / 100,
      scoreCap: scoreCap,
      realm: settings.timePenaltyRealm
    };
  }

  function queueForTeam(team) {
    const item = timerQueueFor(team);
    if (!item) return null;
    const payload = item.payload || {};
    const startMs = Date.parse(payload.waktuMulai || '');
    const stopMs = Date.parse(payload.waktuSelesai || '');
    return {
      item: item,
      startMs: startMs,
      stopMs: stopMs,
      durationMs: Math.max(0, Number(payload.durasiMilidetik) ||
        (Number(payload.durasiDetik) || 0) * 1000)
    };
  }

  function displayState(team) {
    const serverTimer = timerFor(team);
    const queued = queueForTeam(team);
    const stopped = localData.stoppedByKey[team.key] || null;
    const submitted = localData.submittedByKey[team.key] || null;
    const localRunning = localData.running && localData.running.key === team.key
      ? localData.running : null;
    const serverRunning = serverTimer.status === 'BERJALAN' && !localRunning
      ? { key: team.key, startMs: Date.parse(serverTimer.start), source: 'server' } : null;
    const running = localRunning || serverRunning;
    const saved = serverTimer.status === 'SELESAI' || serverTimer.status === 'DQ';
    let elapsedMs = 0;
    if (saved) elapsedMs = serverTimer.durationMs;
    else if (queued) elapsedMs = queued.durationMs;
    else if (stopped) elapsedMs = stopped.durationMs;
    else if (running && Number.isFinite(running.startMs)) elapsedMs = Math.max(0, Date.now() - running.startMs);
    return {
      timer: serverTimer,
      queued: queued,
      stopped: stopped,
      submitted: submitted,
      running: running,
      saved: saved,
      elapsedMs: elapsedMs
    };
  }

  function reconcileLocal() {
    const teams = participants();
    let changed = false;
    if (!teams.some(function (team) { return team.key === localData.selectedKey; })) {
      localData.selectedKey = teams[0] ? teams[0].key : '';
      changed = true;
    }
    teams.forEach(function (team) {
      const timer = timerFor(team);
      if ((timer.status === 'SELESAI' || timer.status === 'DQ') && !timerQueueFor(team) &&
          Object.prototype.hasOwnProperty.call(localData.stoppedByKey, team.key)) {
        delete localData.stoppedByKey[team.key];
        changed = true;
      }
      if ((timer.status === 'SELESAI' || timer.status === 'DQ') &&
          Object.prototype.hasOwnProperty.call(localData.submittedByKey, team.key)) {
        delete localData.submittedByKey[team.key];
        changed = true;
      }
      if ((timer.status === 'SELESAI' || timer.status === 'DQ') &&
          localData.running && localData.running.key === team.key) {
        localData.running = null;
        changed = true;
      }
    });
    if (!localData.running) {
      const serverRunningTeam = teams.find(function (team) {
        return timerFor(team).status === 'BERJALAN';
      });
      if (serverRunningTeam) {
        const startMs = Date.parse(timerFor(serverRunningTeam).start);
        if (Number.isFinite(startMs)) {
          localData.running = { key: serverRunningTeam.key, startMs: startMs, source: 'server' };
          localData.selectedKey = serverRunningTeam.key;
          changed = true;
        }
      }
    }
    if (changed && db && typeof db.cacheSet === 'function') {
      db.cacheSet(localCacheKey, localData).catch(function (error) {
        showMessage('Pembaruan stopwatch lokal gagal disimpan: ' + error.message, true);
      });
    }
  }

  function selectedTeam() {
    return participants().find(function (team) { return team.key === localData.selectedKey; }) || null;
  }

  function render() {
    if (!serverData) return;
    const teams = participants();
    const chosen = selectedTeam() || teams[0] || null;
    if (chosen && localData.selectedKey !== chosen.key) localData.selectedKey = chosen.key;
    elements.event.textContent = (serverData.overview || {}).Nama_Event || eventCode;
    elements.list.innerHTML = teams.length
      ? teams.map(function (team) {
        return '<option value="' + esc(team.key) + '">' + esc(team.no + ' — ' + team.name) +
          ' · ' + esc(team.grade) + '</option>';
      }).join('')
      : '<option value="">Belum ada regu</option>';
    elements.list.value = chosen ? chosen.key : '';
    elements.list.disabled = !teams.length || Boolean(localData.running);
    elements.teamSummary.textContent = chosen
      ? chosen.grade + ' · No. ' + chosen.no + ' · ' + chosen.name
      : 'Belum ada peserta pada event ini.';
    const settings = timeSettings();
    elements.max.textContent = formatDuration(settings.maxSeconds);
    elements.minWrap.hidden = settings.minSeconds == null;
    elements.min.textContent = settings.minSeconds == null ? '—' : formatDuration(settings.minSeconds);
    updateClockAndControls();
  }

  function setTimeIndicator(view) {
    const settings = timeSettings();
    const seconds = Math.floor(view.elapsedMs / 1000);
    const impact = penaltyAt(seconds);
    let label = 'Aman';
    let stateClass = 'state-safe';
    let detail = '';
    if (impact.overtimeSeconds > 0) {
      label = 'Melewati batas (+' + impact.overtimeSeconds + ' detik, -' +
        formatPoints(impact.overtime) + ' poin)';
      stateClass = 'state-over';
      detail = 'Denda ' + impact.realm + ': ' + formatPoints(impact.overtime) + ' poin.';
    } else if (impact.shortfall > 0) {
      label = 'Di bawah minimum';
      stateClass = 'state-below';
      if (impact.belowPenalty > 0) {
        detail = 'Potongan ' + impact.realm + ': ' + formatPoints(impact.belowPenalty) + ' poin.';
      } else if (impact.scoreCap != null) {
        detail = 'Batas nilai ' + impact.realm + ': ' + formatPoints(impact.scoreCap) + ' poin.';
      } else {
        detail = 'Kurang ' + impact.shortfall + ' detik dari batas minimum.';
      }
    } else if (settings.maxSeconds - seconds <= 60) {
      label = 'Mendekati batas';
      stateClass = 'state-near';
      detail = 'Sisa ' + Math.max(0, settings.maxSeconds - seconds) + ' detik.';
    } else {
      detail = 'Waktu masih dalam batas yang ditetapkan.';
    }
    elements.timeState.textContent = label;
    elements.timeState.className = 'stopwatch-time-state ' + stateClass;
    elements.impact.textContent = detail;
    elements.clock.textContent = formatClock(view.elapsedMs);
    elements.clock.setAttribute('aria-label', 'Waktu tampil ' + elements.clock.textContent);
  }

  function updateClockAndControls() {
    const teams = participants();
    const team = selectedTeam();
    if (!team) {
      elements.start.disabled = true;
      elements.stop.disabled = true;
      elements.reset.disabled = true;
      elements.save.hidden = true;
      elements.retry.hidden = true;
      elements.recordState.textContent = '';
      elements.clock.textContent = '00:00.0';
      elements.timeState.textContent = 'Aman';
      elements.impact.textContent = '';
      return;
    }
    const view = displayState(team);
    const failed = view.queued && view.queued.item.status === 'failed';
    const otherTimerRunning = Boolean(localData.running && localData.running.key !== team.key);
    const hasLocalStopped = Boolean(view.stopped);
    const canStart = !busy && !view.saved && !view.queued && !view.submitted && !hasLocalStopped &&
      !localData.running && view.timer.status !== 'BERJALAN' && !otherTimerRunning;
    const canStop = !busy && Boolean(view.running);
    const canReset = !busy && !view.saved && !view.queued && !view.submitted &&
      Boolean((localData.running && localData.running.key === team.key &&
        localData.running.source !== 'server') || hasLocalStopped);
    const canSave = !busy && !view.saved && !view.queued && !view.submitted && hasLocalStopped;
    elements.start.disabled = !canStart;
    elements.stop.disabled = !canStop;
    elements.reset.disabled = !canReset;
    elements.save.hidden = !canSave;
    elements.save.disabled = busy;
    elements.retry.hidden = !failed;
    elements.retry.disabled = busy;
    elements.list.disabled = !teams.length || Boolean(localData.running);
    elements.recordState.textContent = view.saved
      ? view.timer.status === 'DQ'
        ? 'Regu berstatus DQ dan terkunci untuk Stopwatch.'
        : 'Waktu sudah tersimpan di event dan regu terkunci untuk Stopwatch.'
      : failed
        ? 'Tersimpan lokal, tetapi sinkronisasi gagal: ' + (view.queued.item.lastError || 'coba lagi.')
        : view.queued
          ? 'Tersimpan lokal · menunggu sinkronisasi (' + view.queued.item.transaction_id + ').'
            : view.submitted
              ? 'Tersimpan lokal · menunggu konfirmasi server (' +
                view.submitted.transaction_id + ').'
          : view.running
            ? 'Sedang berjalan.'
            : view.stopped
              ? 'Berhenti · siap disimpan.'
              : view.timer.status === 'BERJALAN'
                ? 'Timer berjalan dari sesi sebelumnya.'
                : 'Siap mencatat waktu.';
    setTimeIndicator(view);
  }

  async function persistLocal(next) {
    if (!db || typeof db.cacheSet !== 'function') throw new Error('Penyimpanan lokal belum siap.');
    await db.cacheSet(localCacheKey, next);
    localData = next;
  }

  async function requestWakeLock() {
    if (!global.navigator || !global.navigator.wakeLock ||
        typeof global.navigator.wakeLock.request !== 'function' || wakeLock) return;
    try {
      wakeLock = await global.navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', function () { wakeLock = null; });
    } catch (error) {
      showMessage('Layar tidak dapat dikunci tetap menyala: ' + (error.message || 'izin tidak tersedia.'), true);
    }
  }

  async function releaseWakeLock() {
    if (!wakeLock) return;
    const current = wakeLock;
    wakeLock = null;
    try {
      await current.release();
    } catch (error) {
      showMessage('Kunci layar tidak dapat dilepas: ' + (error.message || 'perangkat menolak.'), true);
    }
  }

  function vibrate(pattern) {
    if (global.navigator && typeof global.navigator.vibrate === 'function') {
      global.navigator.vibrate(pattern);
    }
  }

  async function startTimer() {
    if (busy) return;
    const team = selectedTeam();
    if (!team || !elements.start || elements.start.disabled) return;
    busy = true;
    render();
    const wakeLockRequest = requestWakeLock();
    vibrate(100);
    try {
      const next = Object.assign({}, localData, {
        selectedKey: team.key,
        running: { key: team.key, startMs: Date.now(), source: 'local' }
      });
      await persistLocal(next);
      await wakeLockRequest;
      showMessage('Timer dimulai untuk No. ' + team.no + ' — ' + team.name + '.', false);
    } catch (error) {
      await releaseWakeLock();
      showMessage('Timer tidak dapat dimulai: ' + (error.message || 'penyimpanan lokal gagal.'), true);
    } finally {
      busy = false;
      render();
    }
  }

  async function stopTimer() {
    if (busy) return;
    const team = selectedTeam();
    if (!team) return;
    const view = displayState(team);
    if (!view.running) return;
    if (!Number.isFinite(view.running.startMs)) {
      showMessage('Waktu mulai tidak valid; minta Admin Event memeriksa catatan timer.', true);
      return;
    }
    busy = true;
    render();
    try {
      const stopMs = Date.now();
      const next = Object.assign({}, localData, {
        running: null,
        stoppedByKey: Object.assign({}, localData.stoppedByKey, {
          [team.key]: {
            startMs: view.running.startMs,
            stopMs: stopMs,
            durationMs: Math.max(0, stopMs - view.running.startMs)
          }
        })
      });
      localData = next;
      await persistLocal(next);
      await releaseWakeLock();
      vibrate([70, 40, 120]);
      showMessage('Timer berhenti. Periksa durasi lalu simpan catatan waktu.', false);
    } catch (error) {
      showMessage('Waktu berhenti, tetapi gagal disimpan lokal: ' + (error.message || 'penyimpanan gagal.'), true);
    } finally {
      busy = false;
      render();
    }
  }

  async function resetTimer() {
    if (busy) return;
    const team = selectedTeam();
    if (!team) return;
    const view = displayState(team);
    if (view.saved || view.queued || !view.stopped &&
        !(localData.running && localData.running.key === team.key &&
          localData.running.source !== 'server')) return;
    if (!global.confirm('Reset waktu lokal untuk ' + team.name + ' (No. ' + team.no + ')?')) return;
    busy = true;
    render();
    try {
      const stoppedByKey = Object.assign({}, localData.stoppedByKey);
      delete stoppedByKey[team.key];
      await persistLocal(Object.assign({}, localData, {
        running: localData.running && localData.running.key === team.key ? null : localData.running,
        stoppedByKey: stoppedByKey
      }));
      await releaseWakeLock();
      showMessage('Timer lokal sudah direset. Catatan tersimpan di server tidak diubah.', false);
    } catch (error) {
      showMessage('Timer tidak dapat direset: ' + (error.message || 'penyimpanan lokal gagal.'), true);
    } finally {
      busy = false;
      render();
    }
  }

  async function refreshFromServer() {
    const response = await global.RekapApi.get('getDataState', { kodeEvent: eventCode });
    if (!response || !response.ok || !response.data) {
      throw new Error((response && response.error) || 'Data event gagal dimuat.');
    }
    serverData = response.data;
    reconcileLocal();
    if (db && typeof db.cacheSet === 'function') await db.cacheSet(stateCacheKey, serverData);
    render();
    showMessage('');
  }

  async function saveTimer() {
    if (busy) return;
    const team = selectedTeam();
    if (!team) return;
    const view = displayState(team);
    if (!view.stopped || view.saved || view.queued || view.submitted) return;
    busy = true;
    render();
    const durationSeconds = Math.floor(view.stopped.durationMs / 1000);
    const confirmText = 'Simpan waktu tampil untuk ' + team.name + ' (No. ' + team.no +
      '), durasi ' + formatClock(view.stopped.durationMs) + '?';
    if (!global.confirm(confirmText)) {
      busy = false;
      render();
      return;
    }
    let cacheWarning = false;
    try {
      if (!db || typeof db.saveLocal !== 'function') throw new Error('Antrean offline belum siap.');
      const payload = {
        kodeEvent: eventCode,
        jenjang: team.grade,
        noTampil: team.no,
        status: 'SELESAI',
        waktuMulai: new Date(view.stopped.startMs).toISOString(),
        waktuSelesai: new Date(view.stopped.stopMs).toISOString(),
        durasiDetik: durationSeconds,
        durasiMilidetik: Math.floor(view.stopped.durationMs),
        clientRole: 'STOPWATCH',
        clientUsername: session.username
      };
      const saved = await db.saveLocal(localCacheKey, localData, {
        action: 'saveTimerLapangan',
        payload: payload
      });
      if (!saved || !saved.queued || !saved.queued.transaction_id) {
        throw new Error('Antrean tidak mengembalikan ID transaksi.');
      }
      const submittedByKey = Object.assign({}, localData.submittedByKey);
      submittedByKey[team.key] = { transaction_id: saved.queued.transaction_id };
      localData = Object.assign({}, localData, { submittedByKey: submittedByKey });
      try {
        await db.cacheSet(localCacheKey, localData);
      } catch (cacheError) {
        cacheWarning = true;
        showMessage('Antrean tersimpan, tetapi penanda lokal gagal diperbarui: ' +
          (cacheError.message || 'penyimpanan lokal gagal.'), true);
      }
      queueItems = db.getQueue();
      render();
      if (!cacheWarning) {
        showMessage('Waktu tersimpan di perangkat dan masuk antrean sinkronisasi.', false);
      }
    } catch (error) {
      showMessage('Waktu belum dapat disimpan: ' + (error.message || 'penyimpanan lokal gagal.'), true);
    } finally {
      busy = false;
      queueItems = db && typeof db.getQueue === 'function' ? db.getQueue() : [];
      render();
    }
    if (view.submitted || view.saved || view.queued || !localData.submittedByKey[team.key]) return;
    if (global.navigator.onLine === false) return;
    db.processQueue().then(function () {
      queueItems = db.getQueue();
      return refreshFromServer();
    }).catch(function (error) {
      queueItems = db && typeof db.getQueue === 'function' ? db.getQueue() : [];
      render();
      showMessage('Waktu tersimpan lokal; sinkronisasi tertunda: ' +
        (error.message || 'coba lagi saat tersambung.'), true);
    });
  }

  async function retrySync() {
    if (busy || !db || typeof db.retryFailed !== 'function') return;
    busy = true;
    render();
    try {
      await db.retryFailed();
      queueItems = db.getQueue();
      if (global.navigator.onLine !== false) await refreshFromServer();
      showMessage('Antrean Stopwatch diproses ulang.', false);
    } catch (error) {
      showMessage('Antrean belum dapat diproses: ' + (error.message || 'koneksi gagal.'), true);
    } finally {
      busy = false;
      queueItems = db.getQueue();
      render();
    }
  }

  function watchQueue() {
    if (!db || typeof db.getQueue !== 'function') return;
    const previous = queueItems;
    const current = db.getQueue();
    const currentIds = Object.create(null);
    current.forEach(function (item) { currentIds[item.transaction_id] = item; });
    const completed = previous.some(function (item) {
      return isOwnTimerQueue(item) && !currentIds[item.transaction_id];
    });
    const changed = completed || previous.some(function (item) {
      return isOwnTimerQueue(item) && currentIds[item.transaction_id] &&
        currentIds[item.transaction_id].status !== item.status;
    });
    queueItems = current;
    if (completed && global.navigator.onLine !== false) {
      refreshFromServer().catch(function (error) {
        showMessage('Catatan antrean terkirim, tetapi data server belum dapat diperbarui: ' +
          (error.message || 'koneksi gagal.'), true);
      });
    } else if (changed) {
      updateClockAndControls();
    }
  }

  async function initialize() {
    if (!eventCode) {
      showMessage('Sesi Stopwatch tidak memiliki Kode Event. Silakan masuk kembali.', true);
      return;
    }
    if (!db || typeof db.ready !== 'function') {
      showMessage('Penyimpanan luring belum tersedia.', true);
      return;
    }
    db.mountIndicator(elements.sync);
    await db.ready();
    const cachedState = await db.cacheGet(stateCacheKey);
    const cachedLocal = await db.cacheGet(localCacheKey);
    if (cachedState && cachedState.tabs) serverData = cachedState;
    localData = normalizeLocalData(cachedLocal);
    queueItems = db.getQueue();
    if (serverData) {
      reconcileLocal();
      render();
      showMessage('Menampilkan cache lokal; memperbarui data event...', false);
    }
    try {
      await refreshFromServer();
    } catch (error) {
      showMessage(serverData
        ? 'Luring: memakai cache terakhir. ' + (error.message || 'Pembaruan belum tersedia.')
        : (error.message || 'Data Stopwatch gagal dimuat.'), !serverData);
    }
    queueItems = db.getQueue();
    render();
    if (localData.running && document.visibilityState === 'visible') await requestWakeLock();
    if (global.navigator.onLine !== false) {
      db.processQueue().then(async function () {
        queueItems = db.getQueue();
        try {
          await refreshFromServer();
        } catch (error) {
          showMessage('Antrean diproses, tetapi data server belum dapat diperbarui: ' +
            (error.message || 'koneksi gagal.'), true);
        }
      }).catch(function (error) {
        showMessage('Antrean belum dapat diproses: ' + (error.message || 'sinkronisasi gagal.'), true);
      });
    }
  }

  elements.menuToggle.addEventListener('click', function () {
    elements.menu.hidden = !elements.menu.hidden;
    elements.menuToggle.setAttribute('aria-expanded', elements.menu.hidden ? 'false' : 'true');
  });
  elements.logout.addEventListener('click', function () { auth.logout(); });
  document.addEventListener('click', function (event) {
    if (!elements.menu.hidden && !event.target.closest('.stopwatch-menu-wrap')) {
      elements.menu.hidden = true;
      elements.menuToggle.setAttribute('aria-expanded', 'false');
    }
  });
  elements.list.addEventListener('change', function () {
    localData.selectedKey = elements.list.value;
    if (db && typeof db.cacheSet === 'function') {
      db.cacheSet(localCacheKey, localData).then(render).catch(function (error) {
        showMessage('Regu terpilih tidak dapat disimpan: ' + error.message, true);
      });
    } else {
      render();
    }
  });
  elements.start.addEventListener('click', startTimer);
  elements.stop.addEventListener('click', stopTimer);
  elements.reset.addEventListener('click', resetTimer);
  elements.save.addEventListener('click', saveTimer);
  elements.retry.addEventListener('click', retrySync);
  global.addEventListener('online', function () {
    if (!db) return;
    db.processQueue().then(async function () {
      queueItems = db.getQueue();
      try {
        await refreshFromServer();
      } catch (error) {
        showMessage('Koneksi kembali, tetapi data event belum dapat dimuat: ' +
          (error.message || 'coba lagi.'), true);
      }
    }).catch(function (error) {
      showMessage('Sinkronisasi gagal: ' + (error.message || 'antrean belum terkirim.'), true);
    });
  });
  document.addEventListener('visibilitychange', function () {
    updateClockAndControls();
    if (document.visibilityState === 'visible' && localData.running) requestWakeLock();
  });
  tickId = global.setInterval(updateClockAndControls, 50);
  queueWatchId = global.setInterval(watchQueue, 1000);
  global.addEventListener('beforeunload', function () {
    if (tickId !== null) global.clearInterval(tickId);
    if (queueWatchId !== null) global.clearInterval(queueWatchId);
  });
  initialize().catch(function (error) {
    showMessage('Layar Stopwatch gagal disiapkan: ' + (error.message || 'kesalahan tidak diketahui.'), true);
  });
})(window);

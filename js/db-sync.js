// Pengelola IndexedDB (drafts, queue, cache), antrean kirim idempotent non-blocking, dan indikator status sinkronisasi.
(function (global) {
  'use strict';

  const DB_NAME = 'rekap_andalan_db';
  const DB_VERSION = 1;
  const STORE_DRAFTS = 'drafts';
  const STORE_QUEUE = 'queue';
  const STORE_CACHE = 'cache';

  const MAX_RETRIES = 5;
  const BASE_BACKOFF_MS = 1000;
  const MAX_BACKOFF_MS = 30000;

  let dbPromise = null;
  let seqTick = 0;
  let lastSeq = 0;

  const memDrafts = new Map();
  const memCache = new Map();
  const memQueue = new Map();
  const mountedIndicators = new Set();

  let isFlushing = false;
  let rerunRequested = false;
  let retryTimerId = null;
  let backoffStep = 0;

  /** Membuat UUID v4 unik untuk transaction_id idempotent. */
  function generateUUID() {
    if (global.crypto && typeof global.crypto.randomUUID === 'function') {
      return global.crypto.randomUUID();
    }
    if (global.crypto && typeof global.crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      global.crypto.getRandomValues(bytes);
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      const hex = Array.from(bytes, function (b) { return b.toString(16).padStart(2, '0'); }).join('');
      return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20);
    }
    const ts = Date.now().toString(16);
    return 'tx-' + ts + '-' + Math.random().toString(16).slice(2, 10) + '-' + (++seqTick);
  }

  /** Menghasilkan nomor urut monotonik agar antrean FIFO terjaga meski dibuat dalam 1 ms yang sama. */
  function nextSeq() {
    const candidate = Date.now() * 1000 + (seqTick++ % 1000);
    lastSeq = candidate > lastSeq ? candidate : lastSeq + 1;
    return lastSeq;
  }

  /** Membuka koneksi tunggal IndexedDB dan membuat 3 object store bila belum ada. */
  function openDB() {
    if (dbPromise) return dbPromise;
    if (typeof indexedDB === 'undefined') {
      return Promise.reject(new Error('IndexedDB tidak didukung di peramban ini.'));
    }

    dbPromise = new Promise(function (resolve, reject) {
      const req = indexedDB.open(DB_NAME, DB_VERSION);

      req.onupgradeneeded = function (event) {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(STORE_DRAFTS)) {
          db.createObjectStore(STORE_DRAFTS, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_QUEUE)) {
          const qStore = db.createObjectStore(STORE_QUEUE, { keyPath: 'transaction_id' });
          qStore.createIndex('by_seq', 'seq', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_CACHE)) {
          db.createObjectStore(STORE_CACHE, { keyPath: 'key' });
        }
      };

      req.onsuccess = function (event) {
        resolve(event.target.result);
      };

      req.onerror = function (event) {
        dbPromise = null;
        reject(event.target.error || new Error('Gagal membuka IndexedDB.'));
      };
    });

    return dbPromise;
  }

  /** Menjalankan operasi baca/tulis pada satu object store IndexedDB. */
  function runStoreTx(storeName, mode, op) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        let result;
        const req = op(store);
        if (req) {
          req.onsuccess = function () { result = req.result; };
        }
        tx.oncomplete = function () { resolve(result); };
        tx.onerror = function () { reject(tx.error || new Error('Transaksi IndexedDB gagal.')); };
        tx.onabort = function () { reject(tx.error || new Error('Transaksi IndexedDB dibatalkan.')); };
      });
    });
  }

  function idbGet(storeName, key) {
    return runStoreTx(storeName, 'readonly', function (store) { return store.get(key); });
  }

  function idbPut(storeName, record) {
    return runStoreTx(storeName, 'readwrite', function (store) { return store.put(record); });
  }

  function idbDelete(storeName, key) {
    return runStoreTx(storeName, 'readwrite', function (store) { return store.delete(key); });
  }

  function idbGetAll(storeName) {
    return runStoreTx(storeName, 'readonly', function (store) { return store.getAll(); });
  }

  /** Menghitung ringkasan status sinkronisasi dari draf dan antrean saat ini. */
  function computeStatus() {
    const draftCount = memDrafts.size;
    let pendingCount = 0;
    let failedCount = 0;

    memQueue.forEach(function (item) {
      if (item.status === 'failed') failedCount++;
      else pendingCount++;
    });

    const totalPending = draftCount + pendingCount;

    if (failedCount > 0) {
      return {
        state: 'error',
        color: 'coral',
        badgeClass: 'badge-coral',
        label: pendingCount > 0
          ? 'Gagal (' + failedCount + ') • ' + pendingCount + ' tertunda'
          : 'Gagal (' + failedCount + ')',
        draftCount: draftCount,
        pendingCount: pendingCount,
        failedCount: failedCount,
        totalPending: totalPending
      };
    }

    if (totalPending > 0) {
      return {
        state: 'pending',
        color: 'amber',
        badgeClass: 'badge-amber',
        label: 'Tertunda (' + totalPending + ')',
        draftCount: draftCount,
        pendingCount: pendingCount,
        failedCount: 0,
        totalPending: totalPending
      };
    }

    return {
      state: 'synced',
      color: 'emerald',
      badgeClass: 'badge-emerald',
      label: 'Tersinkronisasi',
      draftCount: 0,
      pendingCount: 0,
      failedCount: 0,
      totalPending: 0
    };
  }

  /** Merender status sinkronisasi ke satu elemen indikator. */
  function renderIndicatorEl(el, status) {
    if (!el) return;
    el.innerHTML = '';
    const badge = document.createElement('span');
    badge.className = 'badge ' + status.badgeClass;
    badge.title = 'Antrean: ' + status.pendingCount + ', Draf: ' + status.draftCount + ', Gagal: ' + status.failedCount;
    badge.setAttribute('data-sync-state', status.state);

    const dot = document.createElement('span');
    dot.className = 'sync-dot';
    dot.setAttribute('aria-hidden', 'true');

    const text = document.createElement('span');
    text.textContent = status.label;

    badge.appendChild(dot);
    badge.appendChild(text);
    el.appendChild(badge);
  }

  /** Memperbarui seluruh indikator yang terpasang dan membersihkan elemen yang sudah lepas dari DOM. */
  function refreshIndicators() {
    const status = computeStatus();
    mountedIndicators.forEach(function (el) {
      if (!el || (typeof el.isConnected === 'boolean' && !el.isConnected)) {
        mountedIndicators.delete(el);
        return;
      }
      renderIndicatorEl(el, status);
    });
  }

  function isDeviceOffline() {
    return typeof navigator !== 'undefined' && navigator.onLine === false;
  }

  /** Menentukan apakah kegagalan API bersifat permanen (validasi/otorisasi/4xx) atau sementara. */
  function isPermanentResponse(res, attempts) {
    if (!res) return false;
    if (res.data && res.data.permanent === true) return true;
    const msg = String(res.error || '');
    if (/HTTP 40[0134]/i.test(msg)) return true;
    return attempts >= MAX_RETRIES;
  }

  function clearRetryTimer() {
    if (retryTimerId !== null) {
      clearTimeout(retryTimerId);
      retryTimerId = null;
    }
  }

  function scheduleFlush(delayMs) {
    clearRetryTimer();
    retryTimerId = setTimeout(function () {
      retryTimerId = null;
      flushQueue();
    }, Math.max(0, Number(delayMs) || 0));
  }

  /** Mengambil daftar item antrean tertunda secara berurutan FIFO (berdasarkan seq). */
  function getSortedPendingItems() {
    const list = [];
    const session = global.RekapAuth && typeof global.RekapAuth.getSession === 'function'
      ? global.RekapAuth.getSession()
      : null;
    memQueue.forEach(function (item) {
      if (item.status === 'failed') return;
      const payload = item.payload || {};
      if ((payload.clientRole === 'JURI' || payload.clientRole === 'STOPWATCH') &&
          (!session || session.peran !== payload.clientRole ||
            String(session.username || '').toLowerCase() !==
              String(payload.clientUsername || '').toLowerCase())) return;
      list.push(item);
    });
    list.sort(function (a, b) { return a.seq - b.seq; });
    return list;
  }

  /** Worker latar belakang non-blocking untuk mengirim antrean berurutan via RekapApi. */
  async function flushQueue() {
    if (isFlushing) {
      rerunRequested = true;
      return computeStatus();
    }
    if (isDeviceOffline()) return computeStatus();

    const api = global.RekapApi;
    if (!api || typeof api.post !== 'function') return computeStatus();

    isFlushing = true;
    clearRetryTimer();

    try {
      while (true) {
        if (isDeviceOffline()) break;
        const pending = getSortedPendingItems();
        if (!pending.length) break;

        const item = pending[0];
        const payloadToSend = Object.assign({}, item.payload || {}, {
          transaction_id: item.transaction_id
        });

        const res = await api.post(item.action, payloadToSend);

        if (res && res.ok) {
          memQueue.delete(item.transaction_id);
          backoffStep = 0;
          await idbDelete(STORE_QUEUE, item.transaction_id).catch(function () {});
          refreshIndicators();
          continue;
        }

        // Jika terputus di tengah jalan, tunggu event online tanpa menganggap gagal permanen
        if (isDeviceOffline()) break;

        const nextAttempts = (item.attempts || 0) + 1;
        const errMsg = (res && res.error) ? String(res.error) : 'Gagal mengirim antrean.';
        const permanent = isPermanentResponse(res, nextAttempts);

        const updated = Object.assign({}, item, {
          attempts: nextAttempts,
          status: permanent ? 'failed' : 'pending',
          lastError: errMsg,
          updatedAt: Date.now()
        });
        memQueue.set(item.transaction_id, updated);
        await idbPut(STORE_QUEUE, updated).catch(function () {});
        refreshIndicators();

        if (!permanent) {
          const waitMs = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, backoffStep));
          backoffStep++;
          scheduleFlush(waitMs);
          break;
        }
      }
    } finally {
      isFlushing = false;
      if (rerunRequested) {
        rerunRequested = false;
        if (!isDeviceOffline() && getSortedPendingItems().length > 0 && retryTimerId === null) {
          scheduleFlush(0);
        }
      }
    }

    return computeStatus();
  }

  /** Memuat data IndexedDB yang tersisa ke memori saat awal inisialisasi. */
  const initReady = (function hydrateFromIDB() {
    if (typeof indexedDB === 'undefined') return Promise.resolve();
    return openDB().then(function () {
      return Promise.all([
        idbGetAll(STORE_DRAFTS).catch(function () { return []; }),
        idbGetAll(STORE_QUEUE).catch(function () { return []; }),
        idbGetAll(STORE_CACHE).catch(function () { return []; })
      ]);
    }).then(function (results) {
      results[0].forEach(function (rec) {
        if (rec && rec.key !== undefined && !memDrafts.has(rec.key)) memDrafts.set(rec.key, rec);
      });
      results[1].forEach(function (item) {
        if (item && item.transaction_id && !memQueue.has(item.transaction_id)) {
          memQueue.set(item.transaction_id, item);
          if (item.seq > lastSeq) lastSeq = item.seq;
        }
      });
      results[2].forEach(function (rec) {
        if (rec && rec.key !== undefined && !memCache.has(rec.key)) memCache.set(rec.key, rec);
      });
      refreshIndicators();
      if (!isDeviceOffline() && getSortedPendingItems().length > 0) {
        scheduleFlush(50);
      }
    }).catch(function () {});
  })();

  if (typeof global.addEventListener === 'function') {
    global.addEventListener('online', function () {
      backoffStep = 0;
      clearRetryTimer();
      flushQueue();
    });
  }

  global.RekapDB = {
    ready: function () { return initReady; },

    /** Menyimpan auto-draft juri seketika di memori dan IndexedDB (<5ms per tap). */
    saveDraft: function (key, value) {
      const k = String(key);
      const record = { key: k, value: value, updatedAt: Date.now() };
      memDrafts.set(k, record);
      refreshIndicators();
      return idbPut(STORE_DRAFTS, record).then(function () { return record; });
    },

    /** Memuat draf lokal berdasarkan kunci. */
    loadDraft: function (key) {
      const k = String(key);
      if (memDrafts.has(k)) return Promise.resolve(memDrafts.get(k).value);
      return idbGet(STORE_DRAFTS, k).then(function (rec) {
        if (!rec) return null;
        memDrafts.set(k, rec);
        return rec.value;
      });
    },

    /** Menghapus draf lokal berdasarkan kunci. */
    clearDraft: function (key) {
      const k = String(key);
      memDrafts.delete(k);
      refreshIndicators();
      return idbDelete(STORE_DRAFTS, k);
    },

    /** Menyimpan state/rekaman lokal cepat (<10ms) ke cache dan opsional menghapus draf/mengantrekan aksi. */
    saveLocal: function (keyOrOpts, value, options) {
      let key, val, opts;
      if (keyOrOpts && typeof keyOrOpts === 'object' && keyOrOpts.key !== undefined) {
        key = String(keyOrOpts.key);
        val = keyOrOpts.value;
        opts = keyOrOpts;
      } else {
        key = String(keyOrOpts);
        val = value;
        opts = options || {};
      }

      const record = { key: key, value: val, updatedAt: Date.now() };
      if (opts.action) {
        const payload = opts.payload !== undefined ? opts.payload : val;
        const txId = generateUUID();
        const body = Object.assign({}, payload && typeof payload === 'object' ? payload : { data: payload }, {
          transaction_id: txId
        });
        const queueItem = {
          transaction_id: txId,
          seq: nextSeq(),
          action: String(opts.action),
          payload: body,
          status: 'pending',
          attempts: 0,
          lastError: null,
          createdAt: Date.now(),
          updatedAt: Date.now()
        };
        const clearDraftKey = opts.clearDraftKey ? String(opts.clearDraftKey) : '';
        return openDB().then(function (db) {
          return new Promise(function (resolve, reject) {
            const tx = db.transaction([STORE_CACHE, STORE_QUEUE, STORE_DRAFTS], 'readwrite');
            tx.objectStore(STORE_CACHE).put(record);
            tx.objectStore(STORE_QUEUE).put(queueItem);
            if (clearDraftKey) tx.objectStore(STORE_DRAFTS).delete(clearDraftKey);
            tx.oncomplete = function () {
              memCache.set(key, record);
              memQueue.set(txId, queueItem);
              if (clearDraftKey) memDrafts.delete(clearDraftKey);
              refreshIndicators();
              resolve({
                ok: true,
                key: key,
                queued: { transaction_id: txId, seq: queueItem.seq, status: queueItem.status }
              });
            };
            tx.onerror = function () {
              reject(tx.error || new Error('Draf dan antrean gagal disimpan secara lokal.'));
            };
            tx.onabort = function () {
              reject(tx.error || new Error('Transaksi draf dan antrean lokal dibatalkan.'));
            };
          });
        }).then(function (result) {
          if (!isDeviceOffline() && !isFlushing && retryTimerId === null) {
            scheduleFlush(0);
          }
          return result;
        });
      }

      memCache.set(key, record);
      const tasks = [idbPut(STORE_CACHE, record)];
      if (opts.clearDraftKey) {
        const draftKey = String(opts.clearDraftKey);
        memDrafts.delete(draftKey);
        tasks.push(idbDelete(STORE_DRAFTS, draftKey));
      } else {
        refreshIndicators();
      }
      return Promise.all(tasks).then(function () {
        return { ok: true, key: key, queued: null };
      });
    },

    /** Memasukkan aksi ke antrean kirim berurutan dengan transaction_id UUID unik. */
    enqueue: function (action, payload) {
      const txId = generateUUID();
      const body = Object.assign({}, payload && typeof payload === 'object' ? payload : { data: payload }, {
        transaction_id: txId
      });
      const item = {
        transaction_id: txId,
        seq: nextSeq(),
        action: String(action || ''),
        payload: body,
        status: 'pending',
        attempts: 0,
        lastError: null,
        createdAt: Date.now(),
        updatedAt: Date.now()
      };

      memQueue.set(txId, item);
      refreshIndicators();

      return idbPut(STORE_QUEUE, item).then(function () {
        if (!isDeviceOffline() && !isFlushing && retryTimerId === null) {
          scheduleFlush(0);
        }
        return { transaction_id: txId, seq: item.seq, status: item.status };
      });
    },

    /** Mengambil data cache lokal berdasarkan kunci. */
    cacheGet: function (key) {
      const k = String(key);
      if (memCache.has(k)) return Promise.resolve(memCache.get(k).value);
      return idbGet(STORE_CACHE, k).then(function (rec) {
        if (!rec) return null;
        memCache.set(k, rec);
        return rec.value;
      });
    },

    /** Menyimpan data ke cache lokal. */
    cacheSet: function (key, value) {
      const k = String(key);
      const record = { key: k, value: value, updatedAt: Date.now() };
      memCache.set(k, record);
      return idbPut(STORE_CACHE, record).then(function () { return value; });
    },

    /** Menghapus satu entri cache lokal. */
    cacheRemove: function (key) {
      const k = String(key);
      memCache.delete(k);
      return idbDelete(STORE_CACHE, k);
    },

    /** Memicu proses antrean latar belakang secara manual. */
    processQueue: function () {
      backoffStep = 0;
      return flushQueue();
    },

    /** Mengulang semua item yang berstatus gagal permanen. */
    retryFailed: function () {
      const updates = [];
      memQueue.forEach(function (item, txId) {
        if (item.status === 'failed') {
          const resetItem = Object.assign({}, item, {
            status: 'pending',
            attempts: 0,
            lastError: null,
            updatedAt: Date.now()
          });
          memQueue.set(txId, resetItem);
          updates.push(idbPut(STORE_QUEUE, resetItem));
        }
      });
      backoffStep = 0;
      refreshIndicators();
      return Promise.all(updates).then(function () {
        return flushQueue();
      });
    },

    /** Mengembalikan salinan daftar antrean saat ini (terurut FIFO). */
    getQueue: function () {
      return Array.from(memQueue.values()).sort(function (a, b) { return a.seq - b.seq; });
    },

    /** Mengembalikan ringkasan status sinkronisasi terkini. */
    getStatus: function () {
      return computeStatus();
    },

    /** Memasang indikator status sinkronisasi (Emerald/Amber/Coral) pada elemen DOM. */
    mountIndicator: function (target) {
      const el = typeof target === 'string' && typeof document !== 'undefined'
        ? document.querySelector(target)
        : target;
      if (!el) return function () {};
      mountedIndicators.add(el);
      renderIndicatorEl(el, computeStatus());
      return function unmount() {
        mountedIndicators.delete(el);
      };
    }
  };
})(window);

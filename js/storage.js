/**
 * XIFINANCE — Penyimpanan Lokal (IndexedDB Utama + LocalStorage Fallback)
 * Data keuangan pribadi selalu disimpan secara lokal di perangkat pengguna.
 */
(function (root) {
  'use strict';

  const Constants = root.XIF.Constants;
  const Utils = root.XIF.Utils;

  const STORE_NAME = 'app_state';
  const STATE_KEY = 'primary_state';

  let dbPromise = null;
  let storageMode = 'indexeddb'; // 'indexeddb' | 'localstorage'

  function hasIndexedDB() {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  }

  function openDB() {
    if (!hasIndexedDB()) {
      return Promise.reject(new Error('IndexedDB tidak tersedia pada browser ini.'));
    }
    if (dbPromise) return dbPromise;

    dbPromise = new Promise((resolve, reject) => {
      try {
        const req = indexedDB.open(Constants.DB_NAME, Constants.DB_VERSION);
        req.onupgradeneeded = function (e) {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
          }
        };
        req.onsuccess = function (e) {
          resolve(e.target.result);
        };
        req.onerror = function (e) {
          reject(e.target.error || new Error('Gagal membuka IndexedDB.'));
        };
      } catch (err) {
        reject(err);
      }
    });
    return dbPromise;
  }

  function normalizeState(raw) {
    const base = Utils.deepClone(Constants.DEFAULT_STATE);
    if (!raw || typeof raw !== 'object') return base;
    base.schemaVersion = raw.schemaVersion || Constants.SCHEMA_VERSION;
    base.settings = Object.assign(base.settings, raw.settings || {});
    if (Array.isArray(raw.categories) && raw.categories.length === 6) {
      base.categories = raw.categories.map(c => Object.assign({}, c));
    }
    base.transactions = Array.isArray(raw.transactions) ? raw.transactions : [];
    base.investments = Array.isArray(raw.investments) ? raw.investments : [];
    base.goals = Array.isArray(raw.goals) ? raw.goals : [];
    base.saleCards = Array.isArray(raw.saleCards) ? raw.saleCards : [];
    if (raw.marketCache && typeof raw.marketCache === 'object') {
      base.marketCache = Object.assign(base.marketCache, raw.marketCache);
      base.marketCache.usdIdr = Object.assign(
        Utils.deepClone(Constants.DEFAULT_STATE.marketCache.usdIdr),
        raw.marketCache.usdIdr || {}
      );
      base.marketCache.prices = raw.marketCache.prices && typeof raw.marketCache.prices === 'object'
        ? raw.marketCache.prices
        : {};
    }
    return base;
  }

  async function loadState() {
    try {
      const db = await openDB();
      const loaded = await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(STATE_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
      storageMode = 'indexeddb';
      if (loaded) {
        return { state: normalizeState(loaded), mode: storageMode };
      }
      // Cek fallback LocalStorage jika ada data lama
      const lsData = readLocalStorage();
      if (lsData) {
        const norm = normalizeState(lsData);
        await saveState(norm);
        return { state: norm, mode: storageMode };
      }
      return { state: Utils.deepClone(Constants.DEFAULT_STATE), mode: storageMode };
    } catch (_) {
      storageMode = 'localstorage';
      const lsData = readLocalStorage();
      return { state: normalizeState(lsData), mode: storageMode };
    }
  }

  function readLocalStorage() {
    try {
      const str = localStorage.getItem(Constants.LS_BACKUP_KEY);
      if (!str) return null;
      return JSON.parse(str);
    } catch (_) {
      return null;
    }
  }

  function writeLocalStorage(state) {
    try {
      localStorage.setItem(Constants.LS_BACKUP_KEY, JSON.stringify(state));
      return true;
    } catch (_) {
      return false;
    }
  }

  async function saveState(state) {
    const payload = Utils.deepClone(state);
    payload.settings = payload.settings || {};
    payload.settings.lastUpdatedAt = new Date().toISOString();

    // Selalu simpan salinan fallback ringan ke LocalStorage
    const lsOk = writeLocalStorage(payload);

    try {
      const db = await openDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.put(payload, STATE_KEY);
        req.onsuccess = () => resolve(true);
        req.onerror = () => reject(req.error);
      });
      storageMode = 'indexeddb';
      return { ok: true, mode: 'indexeddb', fallbackOk: lsOk };
    } catch (_) {
      storageMode = 'localstorage';
      return { ok: lsOk, mode: 'localstorage', fallbackOk: lsOk };
    }
  }

  function getStorageMode() {
    return storageMode;
  }

  function buildBackupJSON(state) {
    const copy = Utils.deepClone(state);
    copy.app = 'XIFINANCE';
    copy.schemaVersion = Constants.SCHEMA_VERSION;
    copy.exportedAt = new Date().toISOString();
    return JSON.stringify(copy, null, 2);
  }

  root.XIF = root.XIF || {};
  root.XIF.Storage = {
    loadState,
    saveState,
    getStorageMode,
    normalizeState,
    buildBackupJSON
  };
})(window);
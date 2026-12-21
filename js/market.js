/**
 * XIFINANCE — Modul Referensi Harga Pasar & Kurs
 *
 * Prinsip kejujuran data:
 * - Tidak pernah membuat atau mengarang harga pasar.
 * - Tidak mengekspos API key rahasia di JavaScript sisi klien.
 * - Menggunakan endpoint publik gratis tanpa API key untuk kurs USD/IDR:
 *   1) Frankfurter (https://api.frankfurter.app) — referensi harian ECB (status: delayed)
 *   2) Open ER API (https://open.er-api.com) — cadangan kurs harian (status: delayed)
 * - Logam mulia (XAU/XAG), saham Indonesia, saham global, ETF Indonesia, dan ETF global
 *   tidak memiliki API publik gratis tanpa key yang CORS-aman secara konsisten untuk browser,
 *   sehingga statusnya jujur ditampilkan "unavailable" kecuali pengguna memasukkan
 *   harga referensi secara manual (ditandai status "manual" beserta waktu pembaruan).
 * - Pembaruan otomatis hanya berjalan setiap 60 menit saat aplikasi terbuka dan online.
 */
(function (root) {
  'use strict';

  const Constants = root.XIF.Constants;

  async function fetchWithTimeout(url, timeoutMs) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs || 8000) : null;
    try {
      const resp = await fetch(url, {
        method: 'GET',
        signal: controller ? controller.signal : undefined,
        headers: { 'Accept': 'application/json' }
      });
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      return await resp.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function fetchUsdIdrRate() {
    // Sumber 1: Frankfurter (ECB daily reference, CORS-safe, tanpa API key)
    try {
      const data = await fetchWithTimeout('https://api.frankfurter.app/latest?from=USD&to=IDR', 8000);
      if (data && data.rates && Number(data.rates.IDR) > 0) {
        return {
          ok: true,
          rate: Number(data.rates.IDR),
          source: 'Frankfurter (ECB' + (data.date ? ' ' + data.date : '') + ')',
          status: 'delayed',
          updatedAt: new Date().toISOString(),
          message: 'Kurs referensi harian ECB diperoleh.'
        };
      }
    } catch (_) {
      // Lanjut ke sumber cadangan
    }

    // Sumber 2: Open ER API (CORS-safe, tanpa API key)
    try {
      const data = await fetchWithTimeout('https://open.er-api.com/v6/latest/USD', 8000);
      if (data && data.rates && Number(data.rates.IDR) > 0) {
        return {
          ok: true,
          rate: Number(data.rates.IDR),
          source: 'Open ER API',
          status: 'delayed',
          updatedAt: new Date().toISOString(),
          message: 'Kurs referensi harian diperoleh dari Open ER API.'
        };
      }
    } catch (_) {
      // Gagal keduanya
    }

    return {
      ok: false,
      error: 'API kurs USD/IDR tidak dapat dijangkau saat ini (offline atau dibatasi jaringan).'
    };
  }

  function isCacheStale(lastCheckAt) {
    if (!lastCheckAt) return true;
    const t = new Date(lastCheckAt).getTime();
    if (isNaN(t)) return true;
    return (Date.now() - t) >= Constants.MARKET_REFRESH_INTERVAL_MS;
  }

  async function refreshMarketPrices(marketCache, force) {
    const cache = marketCache || { usdIdr: { rate: null, status: 'unavailable' }, prices: {}, lastCheckAt: null };
    if (!force && !isCacheStale(cache.lastCheckAt)) {
      return { updated: false, skipped: true, cache };
    }

    const nowIso = new Date().toISOString();
    cache.lastCheckAt = nowIso;

    const online = (typeof navigator === 'undefined') ? true : navigator.onLine;
    if (!online) {
      if (cache.usdIdr && Number(cache.usdIdr.rate) > 0) {
        cache.usdIdr.status = 'cached';
        cache.usdIdr.message = 'Perangkat sedang offline. Menampilkan data terakhir tersimpan.';
      } else {
        cache.usdIdr = {
          rate: null,
          source: null,
          status: 'unavailable',
          updatedAt: null,
          message: 'Data belum tersedia (offline).'
        };
      }
      markPricesCachedIfPresent(cache);
      return { updated: false, offline: true, cache };
    }

    const fxRes = await fetchUsdIdrRate();
    if (fxRes.ok) {
      cache.usdIdr = {
        rate: fxRes.rate,
        source: fxRes.source,
        status: fxRes.status,
        updatedAt: fxRes.updatedAt,
        message: fxRes.message
      };
      // Simpan juga di prices map untuk tampilan terpadu
      cache.prices = cache.prices || {};
      cache.prices.USDIDR = {
        price: fxRes.rate,
        currency: 'IDR',
        unit: 'per 1 USD',
        source: fxRes.source,
        status: fxRes.status,
        updatedAt: fxRes.updatedAt,
        message: fxRes.message
      };
    } else if (cache.usdIdr && Number(cache.usdIdr.rate) > 0) {
      cache.usdIdr.status = 'cached';
      cache.usdIdr.message = 'Gagal memperbarui; menggunakan kurs terakhir tersimpan.';
    } else {
      cache.usdIdr = {
        rate: null,
        source: null,
        status: 'unavailable',
        updatedAt: null,
        message: 'Data kurs belum tersedia.'
      };
    }

    // Tidak ada API publik gratis tanpa key & CORS-aman untuk XAU/XAG/Saham/ETF;
    // pertahankan data manual/cached yang sudah ada, jangan mengarang harga.
    markPricesCachedIfPresent(cache);

    return {
      updated: fxRes.ok,
      offline: false,
      cache,
      fxError: fxRes.ok ? null : fxRes.error
    };
  }

  function markPricesCachedIfPresent(cache) {
    if (!cache || !cache.prices) return;
    Object.keys(cache.prices).forEach(key => {
      if (key === 'USDIDR') return;
      const entry = cache.prices[key];
      if (entry && entry.status === 'live') {
        entry.status = 'cached';
      }
    });
  }

  function setManualPrice(cache, symbolKey, price, currency, unit, note) {
    const num = Number(price);
    if (!Number.isFinite(num) || num <= 0) {
      throw new Error('Harga referensi harus berupa angka lebih besar dari 0.');
    }
    const key = String(symbolKey || '').trim().toUpperCase();
    if (!key) throw new Error('Simbol/ticker tidak valid.');

    cache.prices = cache.prices || {};
    const nowIso = new Date().toISOString();
    const entry = {
      price: num,
      currency: currency === 'USD' ? 'USD' : 'IDR',
      unit: unit || (currency === 'USD' ? 'per unit (USD)' : 'per unit (IDR)'),
      source: note ? ('Manual: ' + note) : 'Input manual pengguna',
      status: 'manual',
      updatedAt: nowIso,
      message: 'Harga referensi dimasukkan manual oleh pengguna.'
    };
    cache.prices[key] = entry;

    if (key === 'USDIDR') {
      cache.usdIdr = {
        rate: num,
        source: entry.source,
        status: 'manual',
        updatedAt: nowIso,
        message: entry.message
      };
    }
    return entry;
  }

  function statusBadgeLabel(status) {
    switch (status) {
      case 'live': return 'Live';
      case 'delayed': return 'Delayed';
      case 'cached': return 'Cached';
      case 'manual': return 'Manual';
      default: return 'Belum tersedia';
    }
  }

  root.XIF = root.XIF || {};
  root.XIF.Market = {
    refreshMarketPrices,
    fetchUsdIdrRate,
    setManualPrice,
    isCacheStale,
    statusBadgeLabel
  };
})(window);
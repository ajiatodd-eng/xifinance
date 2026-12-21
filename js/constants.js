/**
 * XIFINANCE — Konstanta & Konfigurasi Utama
 */
(function (root) {
  'use strict';

  const SCHEMA_VERSION = 1;
  const DB_NAME = 'xifinance_db';
  const DB_VERSION = 1;
  const LS_BACKUP_KEY = 'xifinance_fallback_state_v1';
  const MARKET_REFRESH_INTERVAL_MS = 60 * 60 * 1000; // 60 menit

  const DEFAULT_CATEGORIES = [
    { id: 'dana_darurat', name: 'Dana Darurat', percentage: 20, color: '#D8C28A', description: 'Cadangan likuid untuk kondisi tak terduga.' },
    { id: 'investasi', name: 'Investasi', percentage: 15, color: '#58C496', description: 'Modal untuk aset pertumbuhan & lindung nilai.' },
    { id: 'tabungan_pribadi', name: 'Tabungan Pribadi', percentage: 20, color: '#6FB4D4', description: 'Tabungan fleksibel untuk kebutuhan pribadi.' },
    { id: 'kebutuhan_bulanan', name: 'Kebutuhan Bulanan', percentage: 25, color: '#E0A96D', description: 'Pengeluaran rutin & biaya hidup sehari-hari.' },
    { id: 'tabungan_tujuan', name: 'Tabungan Tujuan', percentage: 10, color: '#A594D8', description: 'Dana yang disisihkan untuk target spesifik.' },
    { id: 'sosial_sedekah', name: 'Sosial / Sedekah', percentage: 10, color: '#E07A6F', description: 'Berbagi, donasi, zakat, dan kegiatan sosial.' }
  ];

  const ASSET_TYPES = [
    { id: 'emas', label: 'Emas', unit: 'gram', currency: 'IDR', global: false, marketSymbol: 'XAU' },
    { id: 'perak', label: 'Perak', unit: 'gram', currency: 'IDR', global: false, marketSymbol: 'XAG' },
    { id: 'saham_id', label: 'Saham Indonesia', unit: 'lembar', currency: 'IDR', global: false, marketSymbol: null },
    { id: 'saham_global', label: 'Saham Global', unit: 'share', currency: 'USD', global: true, marketSymbol: null },
    { id: 'etf_id', label: 'ETF Indonesia', unit: 'lembar', currency: 'IDR', global: false, marketSymbol: null },
    { id: 'etf_global', label: 'ETF Global', unit: 'share', currency: 'USD', global: true, marketSymbol: null }
  ];

  const ASSET_TYPE_MAP = {};
  ASSET_TYPES.forEach(t => { ASSET_TYPE_MAP[t.id] = t; });

  const MARKET_SYMBOLS_BASE = [
    { key: 'USDIDR', label: 'Kurs USD/IDR', group: 'Kurs', currency: 'IDR', unit: 'per 1 USD', note: 'Referensi kurs ECB (Frankfurter) / Open ER API' },
    { key: 'XAU', label: 'Emas Dunia (XAU)', group: 'Logam Mulia', currency: 'USD', unit: 'per troy oz', note: 'Belum ada API publik gratis tanpa key & CORS-aman' },
    { key: 'XAG', label: 'Perak Dunia (XAG)', group: 'Logam Mulia', currency: 'USD', unit: 'per troy oz', note: 'Belum ada API publik gratis tanpa key & CORS-aman' }
  ];

  const TROY_OZ_TO_GRAM = 31.1034768;

  const DEFAULT_STATE = {
    schemaVersion: SCHEMA_VERSION,
    settings: {
      currency: 'IDR',
      defaultInvestCategoryId: 'investasi',
      defaultGoalCategoryId: 'tabungan_tujuan',
      lastUpdatedAt: null
    },
    categories: DEFAULT_CATEGORIES.map(c => Object.assign({}, c)),
    // Transaksi keuangan: income, expense, transfer, goal_contribution, goal_withdraw
    transactions: [],
    // Transaksi investasi: buy, sell
    investments: [],
    // Tujuan tabungan
    goals: [],
    // Kartu digital penjualan investasi
    saleCards: [],
    // Cache harga pasar (tidak pernah diisi harga palsu)
    marketCache: {
      usdIdr: {
        rate: null,
        source: null,
        status: 'unavailable', // live | delayed | cached | manual | unavailable
        updatedAt: null,
        message: 'Belum diperbarui.'
      },
      prices: {
        // key -> { price, currency, unit, status, source, updatedAt, message }
      },
      lastCheckAt: null
    }
  };

  const exportsObj = {
    SCHEMA_VERSION,
    DB_NAME,
    DB_VERSION,
    LS_BACKUP_KEY,
    MARKET_REFRESH_INTERVAL_MS,
    DEFAULT_CATEGORIES,
    ASSET_TYPES,
    ASSET_TYPE_MAP,
    MARKET_SYMBOLS_BASE,
    TROY_OZ_TO_GRAM,
    DEFAULT_STATE
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObj;
  } else {
    root.XIF = root.XIF || {};
    root.XIF.Constants = exportsObj;
  }
})(typeof window !== 'undefined' ? window : globalThis);
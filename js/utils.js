/**
 * XIFINANCE — Utilitas Format, Validasi, Keamanan & Escape
 */
(function (root) {
  'use strict';

  function roundIDR(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return 0;
    return Math.round(num);
  }

  function formatIDR(value, opts) {
    const showSign = opts && opts.showSign;
    const rounded = roundIDR(value);
    const absStr = Math.abs(rounded).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    if (rounded < 0) return '-Rp' + absStr;
    if (showSign && rounded > 0) return '+Rp' + absStr;
    return 'Rp' + absStr;
  }

  function formatUSD(value, opts) {
    const num = Number(value);
    if (!Number.isFinite(num)) return '$0.00';
    const decimals = (opts && typeof opts.decimals === 'number') ? opts.decimals : 2;
    const showSign = opts && opts.showSign;
    const abs = Math.abs(num).toLocaleString('en-US', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    });
    if (num < 0) return '-$' + abs;
    if (showSign && num > 0) return '+$' + abs;
    return '$' + abs;
  }

  function formatNumber(value, maxDecimals) {
    const num = Number(value);
    if (!Number.isFinite(num)) return '0';
    const maxD = typeof maxDecimals === 'number' ? maxDecimals : 4;
    return num.toLocaleString('id-ID', {
      minimumFractionDigits: 0,
      maximumFractionDigits: maxD
    });
  }

  function formatPercent(value, opts) {
    const num = Number(value);
    if (!Number.isFinite(num)) return '0,00%';
    const showSign = opts && opts.showSign;
    const abs = Math.abs(num).toLocaleString('id-ID', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
    if (num < 0) return '-' + abs + '%';
    if (showSign && num > 0) return '+' + abs + '%';
    return abs + '%';
  }

  function todayISO() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function formatDateID(isoDate) {
    if (!isoDate) return '-';
    try {
      const d = isoDate.length === 10 ? new Date(isoDate + 'T00:00:00') : new Date(isoDate);
      if (isNaN(d.getTime())) return isoDate;
      return d.toLocaleDateString('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric'
      });
    } catch (_) {
      return isoDate;
    }
  }

  function formatDateTimeID(isoStr) {
    if (!isoStr) return '-';
    try {
      const d = new Date(isoStr);
      if (isNaN(d.getTime())) return isoStr;
      return d.toLocaleString('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch (_) {
      return isoStr;
    }
  }

  function generateId(prefix) {
    const p = prefix || 'ID';
    const d = new Date();
    const ymd = String(d.getFullYear()) +
      String(d.getMonth() + 1).padStart(2, '0') +
      String(d.getDate()).padStart(2, '0');
    const rand = Math.random().toString(36).substring(2, 6).toUpperCase() +
      Math.floor(10 + Math.random() * 89).toString();
    return p + '-' + ymd + '-' + rand;
  }

  function escapeHTML(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function escapeCSV(val) {
    const s = String(val == null ? '' : val);
    if (/[",\n\r;]/.test(s)) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function normalizeTicker(ticker) {
    return String(ticker || '').trim().toUpperCase().replace(/\s+/g, '');
  }

  function parsePositiveNumber(raw, label, opts) {
    const allowZero = opts && opts.allowZero;
    const n = Number(raw);
    if (!Number.isFinite(n)) {
      return { ok: false, error: (label || 'Nilai') + ' harus berupa angka yang valid.' };
    }
    if (allowZero ? n < 0 : n <= 0) {
      return {
        ok: false,
        error: (label || 'Nilai') + (allowZero ? ' tidak boleh negatif.' : ' harus lebih besar dari 0.')
      };
    }
    return { ok: true, value: n };
  }

  function parsePositiveIDR(raw, label, opts) {
    const res = parsePositiveNumber(raw, label, opts);
    if (!res.ok) return res;
    const rounded = Math.round(res.value);
    if (!(opts && opts.allowZero) && rounded <= 0) {
      return { ok: false, error: (label || 'Nominal') + ' minimal Rp1.' };
    }
    return { ok: true, value: rounded };
  }

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function holdingKey(assetType, ticker) {
    return String(assetType || '').toLowerCase() + '::' + normalizeTicker(ticker);
  }

  const exportsObj = {
    roundIDR,
    formatIDR,
    formatUSD,
    formatNumber,
    formatPercent,
    todayISO,
    formatDateID,
    formatDateTimeID,
    generateId,
    escapeHTML,
    escapeCSV,
    normalizeTicker,
    parsePositiveNumber,
    parsePositiveIDR,
    deepClone,
    holdingKey
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObj;
  } else {
    root.XIF = root.XIF || {};
    root.XIF.Utils = exportsObj;
  }
})(typeof window !== 'undefined' ? window : globalThis);
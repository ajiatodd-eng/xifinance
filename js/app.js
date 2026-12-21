/**
 * XIFINANCE — Kontroler Utama Aplikasi (Single Page Application)
 * Seluruh data tersimpan secara lokal di perangkat (IndexedDB + fallback LocalStorage).
 */
(function () {
  'use strict';

  const Constants = window.XIF.Constants;
  const Utils = window.XIF.Utils;
  const Calc = window.XIF.Calc;
  const Storage = window.XIF.Storage;
  const Market = window.XIF.Market;
  const Exports = window.XIF.Exports;
  const Charts = window.XIF.Charts;

  let state = null;
  let currentRoute = 'dashboard';
  let currentReportTab = 'income';
  let currentInvestTab = 'holdings';
  let isMutating = false; // Proteksi transaksi ganda akibat klik berulang
  let deferredInstallPrompt = null;
  let marketTimerId = null;

  // ==================== Helpers UI ====================

  function toast(msg, type) {
    const root = document.getElementById('toastRoot');
    if (!root) return;
    const el = document.createElement('div');
    el.className = 'toast ' + (type || 'info');
    el.textContent = msg;
    root.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateX(12px)';
      setTimeout(() => el.remove(), 220);
    }, 3400);
  }

  function closeModal() {
    const root = document.getElementById('modalRoot');
    if (root) root.innerHTML = '';
  }

  function openModal(title, bodyHtml, footerHtml) {
    const root = document.getElementById('modalRoot');
    if (!root) return;
    root.innerHTML =
      '<div class="modal-backdrop" id="modalBackdrop">' +
        '<div class="modal" role="dialog" aria-modal="true">' +
          '<div class="modal-header">' +
            '<h3>' + Utils.escapeHTML(title) + '</h3>' +
            '<button class="btn btn-ghost btn-sm" id="modalCloseBtn" aria-label="Tutup">✕</button>' +
          '</div>' +
          '<div class="modal-body">' + bodyHtml + '</div>' +
          (footerHtml ? '<div class="modal-footer">' + footerHtml + '</div>' : '') +
        '</div>' +
      '</div>';
    document.getElementById('modalCloseBtn').addEventListener('click', closeModal);
    document.getElementById('modalBackdrop').addEventListener('click', (e) => {
      if (e.target.id === 'modalBackdrop') closeModal();
    });
  }

  function confirmDialog(title, message, confirmLabel, onConfirm, isDanger) {
    openModal(
      title,
      '<p style="margin:0;color:var(--text);">' + Utils.escapeHTML(message) + '</p>',
      '<button class="btn" id="confirmCancelBtn">Batal</button>' +
      '<button class="btn ' + (isDanger ? 'btn-danger' : 'btn-primary') + '" id="confirmOkBtn">' +
        Utils.escapeHTML(confirmLabel || 'Lanjutkan') +
      '</button>'
    );
    document.getElementById('confirmCancelBtn').addEventListener('click', closeModal);
    document.getElementById('confirmOkBtn').addEventListener('click', async () => {
      closeModal();
      await onConfirm();
    });
  }

  async function withSubmitLock(btn, fn) {
    if (isMutating) return;
    isMutating = true;
    const oldDisabled = btn ? btn.disabled : false;
    if (btn) btn.disabled = true;
    try {
      await fn();
    } catch (err) {
      toast((err && err.message) ? err.message : 'Terjadi kesalahan.', 'error');
    } finally {
      isMutating = false;
      if (btn) btn.disabled = oldDisabled;
    }
  }

  async function persistAndRender() {
    const res = await Storage.saveState(state);
    updateStorageStatus(res.mode);
    render();
  }

  function updateStorageStatus(mode) {
    const badge = document.getElementById('storageBadge');
    const netText = document.getElementById('networkStatusText');
    const online = navigator.onLine;
    if (badge) {
      badge.textContent = mode === 'indexeddb' ? 'IndexedDB Aktif' : 'LocalStorage (Fallback)';
      badge.className = 'storage-pill' + (online ? '' : ' offline');
    }
    if (netText) {
      netText.textContent = (online ? 'Online' : 'Offline') + ' • Penyimpanan Lokal';
    }
  }

  function getCategoryName(catId) {
    const found = (state.categories || []).find(c => c.id === catId);
    return found ? found.name : (catId || '-');
  }

  function statusBadgeHTML(status) {
    const label = Market.statusBadgeLabel(status);
    const cls = ['live', 'delayed', 'cached', 'manual', 'unavailable'].indexOf(status) >= 0 ? status : 'unavailable';
    return '<span class="badge badge-' + cls + '">' + Utils.escapeHTML(label) + '</span>';
  }

  function navigate(route) {
    currentRoute = route;
    document.querySelectorAll('[data-route]').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-route') === route);
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
    render();
  }

  // ==================== Modals: Transaksi Keuangan ====================

  function openIncomeModal() {
    const body =
      '<form id="incomeForm">' +
        '<div class="form-grid">' +
          '<div class="form-group full">' +
            '<label for="incAmount">Nominal Pemasukan (IDR)</label>' +
            '<input class="input" id="incAmount" type="number" min="1" step="1" placeholder="Contoh: 10000000" required />' +
          '</div>' +
          '<div class="form-group">' +
            '<label for="incDate">Tanggal</label>' +
            '<input class="input" id="incDate" type="date" value="' + Utils.todayISO() + '" required />' +
          '</div>' +
          '<div class="form-group">' +
            '<label for="incTitle">Sumber / Keterangan</label>' +
            '<input class="input" id="incTitle" type="text" maxlength="100" placeholder="Contoh: Gaji Bulanan" required />' +
          '</div>' +
          '<div class="form-group full">' +
            '<label>Pratinjau Alokasi Otomatis (6 Kategori = 100%)</label>' +
            '<div class="preview-box" id="incAllocPreview">' +
              '<span class="text-muted">Masukkan nominal untuk melihat pembagian otomatis.</span>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</form>';

    const footer =
      '<button class="btn" id="incCancel">Batal</button>' +
      '<button class="btn btn-primary" id="incSave">Simpan Pemasukan</button>';

    openModal('Catat Pemasukan Baru', body, footer);

    const amtInput = document.getElementById('incAmount');
    const preview = document.getElementById('incAllocPreview');
    function updatePreview() {
      const val = Math.round(Number(amtInput.value));
      if (!Number.isFinite(val) || val <= 0) {
        preview.innerHTML = '<span class="text-muted">Masukkan nominal untuk melihat pembagian otomatis.</span>';
        return;
      }
      try {
        const allocs = Calc.allocateIncome(val, state.categories);
        const sum = allocs.reduce((s, a) => s + a.amount, 0);
        preview.innerHTML = allocs.map(a =>
          '<div class="preview-row"><span>' + Utils.escapeHTML(a.categoryName) + ' (' + a.percentage + '%)</span><strong>' + Utils.formatIDR(a.amount) + '</strong></div>'
        ).join('') +
        '<div class="preview-row" style="border-top:1px solid var(--border);margin-top:6px;padding-top:8px;color:var(--accent);">' +
          '<span>Total Ter-alokasi</span><strong>' + Utils.formatIDR(sum) + '</strong>' +
        '</div>';
      } catch (e) {
        preview.innerHTML = '<span class="text-loss">' + Utils.escapeHTML(e.message) + '</span>';
      }
    }
    amtInput.addEventListener('input', updatePreview);

    document.getElementById('incCancel').addEventListener('click', closeModal);
    document.getElementById('incSave').addEventListener('click', (e) => {
      withSubmitLock(e.currentTarget, async () => {
        const amtCheck = Utils.parsePositiveIDR(amtInput.value, 'Nominal pemasukan');
        if (!amtCheck.ok) throw new Error(amtCheck.error);
        const date = document.getElementById('incDate').value;
        const title = document.getElementById('incTitle').value.trim();
        if (!date) throw new Error('Tanggal wajib diisi.');
        if (!title) throw new Error('Sumber/keterangan wajib diisi.');

        const allocations = Calc.allocateIncome(amtCheck.value, state.categories);
        state.transactions.push({
          id: Utils.generateId('INC'),
          type: 'income',
          date,
          title,
          amount: amtCheck.value,
          allocations,
          createdAt: new Date().toISOString()
        });
        closeModal();
        await persistAndRender();
        toast('Pemasukan berhasil dicatat dan dialokasikan 100%.', 'success');
      });
    });
  }

  function openExpenseModal(defaultCatId) {
    const summary = Calc.computeFinancialSummary(state);
    const catOpts = state.categories.map(c => {
      const bal = summary.categoryBalanceMap[c.id] || 0;
      const sel = (defaultCatId || 'kebutuhan_bulanan') === c.id ? ' selected' : '';
      return '<option value="' + Utils.escapeHTML(c.id) + '"' + sel + '>' +
        Utils.escapeHTML(c.name) + ' (Saldo: ' + Utils.formatIDR(bal) + ')</option>';
    }).join('');

    const body =
      '<div class="form-grid">' +
        '<div class="form-group full">' +
          '<label for="expCat">Ambil dari Kategori</label>' +
          '<select class="input" id="expCat">' + catOpts + '</select>' +
        '</div>' +
        '<div class="form-group">' +
          '<label for="expAmount">Nominal Pengeluaran (IDR)</label>' +
          '<input class="input" id="expAmount" type="number" min="1" step="1" placeholder="Contoh: 250000" required />' +
        '</div>' +
        '<div class="form-group">' +
          '<label for="expDate">Tanggal</label>' +
          '<input class="input" id="expDate" type="date" value="' + Utils.todayISO() + '" required />' +
        '</div>' +
        '<div class="form-group full">' +
          '<label for="expTitle">Keterangan Pengeluaran</label>' +
          '<input class="input" id="expTitle" type="text" maxlength="100" placeholder="Contoh: Belanja bulanan" required />' +
        '</div>' +
      '</div>';

    openModal('Catat Pengeluaran', body,
      '<button class="btn" id="expCancel">Batal</button>' +
      '<button class="btn btn-primary" id="expSave">Simpan Pengeluaran</button>'
    );

    document.getElementById('expCancel').addEventListener('click', closeModal);
    document.getElementById('expSave').addEventListener('click', (e) => {
      withSubmitLock(e.currentTarget, async () => {
        const categoryId = document.getElementById('expCat').value;
        const amtCheck = Utils.parsePositiveIDR(document.getElementById('expAmount').value, 'Nominal pengeluaran');
        if (!amtCheck.ok) throw new Error(amtCheck.error);
        const date = document.getElementById('expDate').value;
        const title = document.getElementById('expTitle').value.trim();
        if (!date) throw new Error('Tanggal wajib diisi.');
        if (!title) throw new Error('Keterangan wajib diisi.');

        const curBal = summary.categoryBalanceMap[categoryId] || 0;
        if (amtCheck.value > curBal) {
          throw new Error('Saldo kategori "' + getCategoryName(categoryId) + '" tidak cukup (' + Utils.formatIDR(curBal) + ').');
        }

        state.transactions.push({
          id: Utils.generateId('EXP'),
          type: 'expense',
          date,
          title,
          categoryId,
          amount: amtCheck.value,
          createdAt: new Date().toISOString()
        });
        closeModal();
        await persistAndRender();
        toast('Pengeluaran berhasil dicatat.', 'success');
      });
    });
  }

  function openTransferModal() {
    const summary = Calc.computeFinancialSummary(state);
    const catOpts = (selId) => state.categories.map(c => {
      const bal = summary.categoryBalanceMap[c.id] || 0;
      return '<option value="' + Utils.escapeHTML(c.id) + '"' + (c.id === selId ? ' selected' : '') + '>' +
        Utils.escapeHTML(c.name) + ' (' + Utils.formatIDR(bal) + ')</option>';
    }).join('');

    const body =
      '<div class="form-grid">' +
        '<div class="form-group">' +
          '<label for="trFrom">Dari Kategori</label>' +
          '<select class="input" id="trFrom">' + catOpts('tabungan_pribadi') + '</select>' +
        '</div>' +
        '<div class="form-group">' +
          '<label for="trTo">Ke Kategori</label>' +
          '<select class="input" id="trTo">' + catOpts('investasi') + '</select>' +
        '</div>' +
        '<div class="form-group">' +
          '<label for="trAmount">Nominal Pindah (IDR)</label>' +
          '<input class="input" id="trAmount" type="number" min="1" step="1" placeholder="Contoh: 500000" required />' +
        '</div>' +
        '<div class="form-group">' +
          '<label for="trDate">Tanggal</label>' +
          '<input class="input" id="trDate" type="date" value="' + Utils.todayISO() + '" required />' +
        '</div>' +
        '<div class="form-group full">' +
          '<label for="trNote">Catatan (opsional)</label>' +
          '<input class="input" id="trNote" type="text" maxlength="100" placeholder="Contoh: Tambah modal investasi" />' +
        '</div>' +
      '</div>';

    openModal('Pindahkan Saldo Antar Kategori', body,
      '<button class="btn" id="trCancel">Batal</button>' +
      '<button class="btn btn-primary" id="trSave">Pindahkan Saldo</button>'
    );

    document.getElementById('trCancel').addEventListener('click', closeModal);
    document.getElementById('trSave').addEventListener('click', (e) => {
      withSubmitLock(e.currentTarget, async () => {
        const fromId = document.getElementById('trFrom').value;
        const toId = document.getElementById('trTo').value;
        if (fromId === toId) throw new Error('Kategori asal dan tujuan tidak boleh sama.');
        const amtCheck = Utils.parsePositiveIDR(document.getElementById('trAmount').value, 'Nominal pindah');
        if (!amtCheck.ok) throw new Error(amtCheck.error);
        const date = document.getElementById('trDate').value;
        if (!date) throw new Error('Tanggal wajib diisi.');

        const curBal = summary.categoryBalanceMap[fromId] || 0;
        if (amtCheck.value > curBal) {
          throw new Error('Saldo "' + getCategoryName(fromId) + '" tidak mencukupi (' + Utils.formatIDR(curBal) + ').');
        }

        const note = document.getElementById('trNote').value.trim();
        state.transactions.push({
          id: Utils.generateId('TRF'),
          type: 'transfer',
          date,
          title: note || ('Transfer: ' + getCategoryName(fromId) + ' → ' + getCategoryName(toId)),
          fromCategoryId: fromId,
          toCategoryId: toId,
          amount: amtCheck.value,
          createdAt: new Date().toISOString()
        });
        closeModal();
        await persistAndRender();
        toast('Saldo berhasil dipindahkan tanpa mengubah total kas.', 'success');
      });
    });
  }

  // ==================== Modals: Investasi ====================

  function openBuyModal() {
    const summary = Calc.computeFinancialSummary(state);
    const typeOpts = Constants.ASSET_TYPES.map(t =>
      '<option value="' + t.id + '">' + Utils.escapeHTML(t.label) + ' (' + t.currency + ' / ' + t.unit + ')</option>'
    ).join('');
    const catOpts = state.categories.map(c => {
      const bal = summary.categoryBalanceMap[c.id] || 0;
      const sel = c.id === 'investasi' ? ' selected' : '';
      return '<option value="' + c.id + '"' + sel + '>' + Utils.escapeHTML(c.name) + ' (' + Utils.formatIDR(bal) + ')</option>';
    }).join('');
    const latestFx = (state.marketCache && state.marketCache.usdIdr && state.marketCache.usdIdr.rate)
      ? Math.round(state.marketCache.usdIdr.rate)
      : '';

    const body =
      '<div class="form-grid">' +
        '<div class="form-group">' +
          '<label for="buyType">Jenis Aset</label>' +
          '<select class="input" id="buyType">' + typeOpts + '</select>' +
        '</div>' +
        '<div class="form-group">' +
          '<label for="buyTicker">Ticker / Simbol</label>' +
          '<input class="input" id="buyTicker" type="text" maxlength="20" placeholder="Contoh: ANTM / BBCA / VOO" required />' +
        '</div>' +
        '<div class="form-group full">' +
          '<label for="buyName">Nama Aset</label>' +
          '<input class="input" id="buyName" type="text" maxlength="60" placeholder="Contoh: Emas Batangan / Bank Central Asia" required />' +
        '</div>' +
        '<div class="form-group">' +
          '<label for="buyDate">Tanggal Pembelian</label>' +
          '<input class="input" id="buyDate" type="date" value="' + Utils.todayISO() + '" required />' +
        '</div>' +
        '<div class="form-group">' +
          '<label for="buyUnits">Jumlah (<span id="buyUnitLabel">gram</span>)</label>' +
          '<input class="input" id="buyUnits" type="number" min="0.000001" step="any" placeholder="Contoh: 5" required />' +
        '</div>' +
        '<div class="form-group">' +
          '<label for="buyPrice">Harga per Unit (<span id="buyCurrLabel">IDR</span>)</label>' +
          '<input class="input" id="buyPrice" type="number" min="0.000001" step="any" placeholder="Harga satuan" required />' +
        '</div>' +
        '<div class="form-group">' +
          '<label for="buyFee">Biaya Transaksi (<span id="buyFeeCurrLabel">IDR</span>)</label>' +
          '<input class="input" id="buyFee" type="number" min="0" step="any" value="0" />' +
        '</div>' +
        '<div class="form-group hidden" id="buyFxGroup">' +
          '<label for="buyFx">Kurs USD/IDR saat Transaksi</label>' +
          '<input class="input" id="buyFx" type="number" min="1" step="any" value="' + Utils.escapeHTML(latestFx) + '" placeholder="Contoh: 16200" />' +
          '<span class="form-hint">Kurs historis disimpan agar modal awal tetap konsisten.</span>' +
        '</div>' +
        '<div class="form-group full">' +
          '<label for="buyCat">Sumber Dana Kategori</label>' +
          '<select class="input" id="buyCat">' + catOpts + '</select>' +
          '<span class="form-hint">Saldo kas kategori ini akan otomatis berkurang sebesar total modal agar tidak terjadi penghitungan ganda.</span>' +
        '</div>' +
        '<div class="form-group full">' +
          '<div class="preview-box" id="buyPreview"><span class="text-muted">Total modal akan dihitung otomatis.</span></div>' +
        '</div>' +
      '</div>';

    openModal('Catat Pembelian Investasi', body,
      '<button class="btn" id="buyCancel">Batal</button>' +
      '<button class="btn btn-primary" id="buySave">Simpan Pembelian</button>'
    );

    const typeSel = document.getElementById('buyType');
    const unitLbl = document.getElementById('buyUnitLabel');
    const currLbl = document.getElementById('buyCurrLabel');
    const feeCurrLbl = document.getElementById('buyFeeCurrLabel');
    const fxGroup = document.getElementById('buyFxGroup');
    const preview = document.getElementById('buyPreview');

    function syncTypeUI() {
      const t = Constants.ASSET_TYPE_MAP[typeSel.value];
      unitLbl.textContent = t.unit;
      currLbl.textContent = t.currency;
      feeCurrLbl.textContent = t.currency;
      fxGroup.classList.toggle('hidden', !t.global);
      updateBuyPreview();
    }

    function updateBuyPreview() {
      const t = Constants.ASSET_TYPE_MAP[typeSel.value];
      const u = Number(document.getElementById('buyUnits').value) || 0;
      const p = Number(document.getElementById('buyPrice').value) || 0;
      const f = Number(document.getElementById('buyFee').value) || 0;
      const fx = t.global ? (Number(document.getElementById('buyFx').value) || 0) : 1;
      if (u <= 0 || p <= 0 || (t.global && fx <= 0)) {
        preview.innerHTML = '<span class="text-muted">Lengkapi jumlah, harga, dan kurs (untuk aset global) untuk melihat total modal.</span>';
        return;
      }
      if (t.global) {
        const grossUSD = u * p;
        const totalUSD = grossUSD + f;
        const totalIDR = Utils.roundIDR(grossUSD * fx) + Utils.roundIDR(f * fx);
        preview.innerHTML =
          '<div class="preview-row"><span>Total Modal (USD)</span><strong>' + Utils.formatUSD(totalUSD) + '</strong></div>' +
          '<div class="preview-row"><span>Total Modal (IDR @ ' + Utils.formatIDR(fx) + ')</span><strong class="text-accent">' + Utils.formatIDR(totalIDR) + '</strong></div>';
      } else {
        const grossIDR = Utils.roundIDR(u * p);
        const feeIDR = Utils.roundIDR(f);
        preview.innerHTML =
          '<div class="preview-row"><span>Nilai Pembelian</span><strong>' + Utils.formatIDR(grossIDR) + '</strong></div>' +
          '<div class="preview-row"><span>Biaya Transaksi</span><strong>' + Utils.formatIDR(feeIDR) + '</strong></div>' +
          '<div class="preview-row" style="border-top:1px solid var(--border);margin-top:4px;padding-top:6px;"><span>Total Modal</span><strong class="text-accent">' + Utils.formatIDR(grossIDR + feeIDR) + '</strong></div>';
      }
    }

    typeSel.addEventListener('change', syncTypeUI);
    ['buyUnits', 'buyPrice', 'buyFee', 'buyFx'].forEach(id => {
      document.getElementById(id).addEventListener('input', updateBuyPreview);
    });
    syncTypeUI();

    document.getElementById('buyCancel').addEventListener('click', closeModal);
    document.getElementById('buySave').addEventListener('click', (e) => {
      withSubmitLock(e.currentTarget, async () => {
        const assetType = typeSel.value;
        const t = Constants.ASSET_TYPE_MAP[assetType];
        const ticker = Utils.normalizeTicker(document.getElementById('buyTicker').value);
        const assetName = document.getElementById('buyName').value.trim();
        const date = document.getElementById('buyDate').value;
        if (!ticker) throw new Error('Ticker/simbol aset wajib diisi.');
        if (!assetName) throw new Error('Nama aset wajib diisi.');
        if (!date) throw new Error('Tanggal pembelian wajib diisi.');

        const uCheck = Utils.parsePositiveNumber(document.getElementById('buyUnits').value, 'Jumlah unit');
        if (!uCheck.ok) throw new Error(uCheck.error);
        const pCheck = Utils.parsePositiveNumber(document.getElementById('buyPrice').value, 'Harga per unit');
        if (!pCheck.ok) throw new Error(pCheck.error);
        const fCheck = Utils.parsePositiveNumber(document.getElementById('buyFee').value || 0, 'Biaya transaksi', { allowZero: true });
        if (!fCheck.ok) throw new Error(fCheck.error);

        let fxRateAtTx = 1;
        let totalCostIDR = 0;
        if (t.global) {
          const fxCheck = Utils.parsePositiveNumber(document.getElementById('buyFx').value, 'Kurs USD/IDR');
          if (!fxCheck.ok) throw new Error(fxCheck.error);
          fxRateAtTx = fxCheck.value;
          totalCostIDR = Utils.roundIDR(uCheck.value * pCheck.value * fxRateAtTx) + Utils.roundIDR(fCheck.value * fxRateAtTx);
        } else {
          totalCostIDR = Utils.roundIDR(uCheck.value * pCheck.value) + Utils.roundIDR(fCheck.value);
        }

        const fundingCategoryId = document.getElementById('buyCat').value;
        const catBal = summary.categoryBalanceMap[fundingCategoryId] || 0;
        if (totalCostIDR > catBal) {
          throw new Error('Saldo kategori "' + getCategoryName(fundingCategoryId) + '" (' + Utils.formatIDR(catBal) + ') tidak mencukupi untuk modal ' + Utils.formatIDR(totalCostIDR) + '. Tambahkan pemasukan atau pindahkan saldo terlebih dahulu.');
        }

        state.investments.push({
          id: Utils.generateId('BUY'),
          action: 'buy',
          assetType,
          ticker,
          assetName,
          date,
          units: uCheck.value,
          pricePerUnit: t.global ? Utils.roundIDR(pCheck.value * fxRateAtTx) : pCheck.value,
          pricePerUnitOriginal: pCheck.value,
          fee: t.global ? Utils.roundIDR(fCheck.value * fxRateAtTx) : Utils.roundIDR(fCheck.value),
          feeOriginal: fCheck.value,
          currency: t.currency,
          fxRateAtTx,
          fundingCategoryId,
          createdAt: new Date().toISOString()
        });

        closeModal();
        await persistAndRender();
        toast('Pembelian ' + ticker + ' berhasil dicatat.', 'success');
      });
    });
  }

  function openSellModal(holdingKey) {
    const summary = Calc.computeFinancialSummary(state);
    const active = summary.portfolio.activeHoldings;
    if (active.length === 0) {
      toast('Belum ada aset investasi aktif untuk dijual.', 'error');
      return;
    }

    const optHtml = active.map(h =>
      '<option value="' + Utils.escapeHTML(h.key) + '"' + (h.key === holdingKey ? ' selected' : '') + '>' +
        Utils.escapeHTML(h.ticker + ' — ' + h.name + ' (Sisa: ' + Utils.formatNumber(h.remainingUnits, 6) + ' ' + h.unitLabel + ')') +
      '</option>'
    ).join('');

    const catOpts = state.categories.map(c =>
      '<option value="' + c.id + '"' + (c.id === 'investasi' ? ' selected' : '') + '>' + Utils.escapeHTML(c.name) + '</option>'
    ).join('');

    const latestFx = (state.marketCache && state.marketCache.usdIdr && state.marketCache.usdIdr.rate)
      ? Math.round(state.marketCache.usdIdr.rate)
      : '';

    const body =
      '<div class="form-grid">' +
        '<div class="form-group full">' +
          '<label for="sellHolding">Pilih Aset yang Dijual</label>' +
          '<select class="input" id="sellHolding">' + optHtml + '</select>' +
        '</div>' +
        '<div class="form-group">' +
          '<label for="sellUnits">Jumlah Dijual (<span id="sellUnitLbl">unit</span>)</label>' +
          '<input class="input" id="sellUnits" type="number" min="0.000001" step="any" required />' +
          '<button type="button" class="btn btn-sm btn-ghost" id="sellAllBtn" style="align-self:flex-start;padding:2px 6px;">Jual seluruh sisa</button>' +
        '</div>' +
        '<div class="form-group">' +
          '<label for="sellDate">Tanggal Penjualan</label>' +
          '<input class="input" id="sellDate" type="date" value="' + Utils.todayISO() + '" required />' +
        '</div>' +
        '<div class="form-group">' +
          '<label for="sellPrice">Harga Jual Aktual (<span id="sellCurrLbl">IDR</span>)</label>' +
          '<input class="input" id="sellPrice" type="number" min="0.000001" step="any" placeholder="Masukkan harga jual manual" required />' +
        '</div>' +
        '<div class="form-group">' +
          '<label for="sellFee">Biaya Penjualan (<span id="sellFeeCurrLbl">IDR</span>)</label>' +
          '<input class="input" id="sellFee" type="number" min="0" step="any" value="0" />' +
        '</div>' +
        '<div class="form-group hidden" id="sellFxGroup">' +
          '<label for="sellFx">Kurs USD/IDR saat Penjualan</label>' +
          '<input class="input" id="sellFx" type="number" min="1" step="any" value="' + Utils.escapeHTML(latestFx) + '" />' +
        '</div>' +
        '<div class="form-group full">' +
          '<label for="sellDestCat">Masukkan Hasil Bersih ke Kategori</label>' +
          '<select class="input" id="sellDestCat">' + catOpts + '</select>' +
        '</div>' +
        '<div class="form-group full">' +
          '<div class="preview-box" id="sellPreview"></div>' +
        '</div>' +
      '</div>';

    openModal('Catat Penjualan Investasi (WAC)', body,
      '<button class="btn" id="sellCancel">Batal</button>' +
      '<button class="btn btn-primary" id="sellSave">Simpan &amp; Buat Kartu</button>'
    );

    const sel = document.getElementById('sellHolding');
    const getSelectedHolding = () => active.find(h => h.key === sel.value);

    function updateSellUI() {
      const h = getSelectedHolding();
      if (!h) return;
      document.getElementById('sellUnitLbl').textContent = h.unitLabel;
      document.getElementById('sellCurrLbl').textContent = h.currency;
      document.getElementById('sellFeeCurrLbl').textContent = h.currency;
      document.getElementById('sellFxGroup').classList.toggle('hidden', !h.isGlobal);
      updateSellPreview();
    }

    function updateSellPreview() {
      const h = getSelectedHolding();
      const box = document.getElementById('sellPreview');
      if (!h) return;
      const qty = Number(document.getElementById('sellUnits').value) || 0;
      const price = Number(document.getElementById('sellPrice').value) || 0;
      const fee = Number(document.getElementById('sellFee').value) || 0;
      const fx = h.isGlobal ? (Number(document.getElementById('sellFx').value) || 0) : 1;

      if (qty <= 0 || price <= 0 || (h.isGlobal && fx <= 0)) {
        box.innerHTML =
          '<div class="preview-row"><span>Sisa Kepemilikan Saat Ini</span><strong>' + Utils.formatNumber(h.remainingUnits, 6) + ' ' + h.unitLabel + '</strong></div>' +
          '<div class="preview-row"><span>Harga Rata-rata Beli (WAC)</span><strong>' + (h.isGlobal ? Utils.formatUSD(h.avgCostUSD) + ' / ' : '') + Utils.formatIDR(h.avgCostIDR) + '</strong></div>';
        return;
      }

      const isFull = Math.abs(h.remainingUnits - qty) <= 1e-9;
      const allocIDR = isFull ? Utils.roundIDR(h.remainingCostIDR) : Utils.roundIDR(h.avgCostIDR * qty);
      const grossIDR = h.isGlobal ? Utils.roundIDR(qty * price * fx) : Utils.roundIDR(qty * price);
      const feeIDR = h.isGlobal ? Utils.roundIDR(fee * fx) : Utils.roundIDR(fee);
      const netIDR = grossIDR - feeIDR;
      const plIDR = netIDR - allocIDR;
      const plPct = allocIDR > 0 ? (plIDR / allocIDR) * 100 : 0;

      box.innerHTML =
        '<div class="preview-row"><span>Modal Dialokasikan (WAC)</span><strong>' + Utils.formatIDR(allocIDR) + '</strong></div>' +
        '<div class="preview-row"><span>Nilai Penjualan Kotor</span><strong>' + Utils.formatIDR(grossIDR) + '</strong></div>' +
        '<div class="preview-row"><span>Biaya Transaksi</span><strong>' + Utils.formatIDR(feeIDR) + '</strong></div>' +
        '<div class="preview-row"><span>Hasil Penjualan Bersih</span><strong class="text-accent">' + Utils.formatIDR(netIDR) + '</strong></div>' +
        '<div class="preview-row" style="border-top:1px solid var(--border);margin-top:4px;padding-top:6px;">' +
          '<span>Estimasi P/L Terealisasi</span>' +
          '<strong class="' + (plIDR >= 0 ? 'text-profit' : 'text-loss') + '">' +
            Utils.formatIDR(plIDR, { showSign: true }) + ' (' + Utils.formatPercent(plPct, { showSign: true }) + ')' +
          '</strong>' +
        '</div>';
    }

    sel.addEventListener('change', updateSellUI);
    ['sellUnits', 'sellPrice', 'sellFee', 'sellFx'].forEach(id => {
      document.getElementById(id).addEventListener('input', updateSellPreview);
    });
    document.getElementById('sellAllBtn').addEventListener('click', () => {
      const h = getSelectedHolding();
      if (h) {
        document.getElementById('sellUnits').value = h.remainingUnits;
        updateSellPreview();
      }
    });
    updateSellUI();

    document.getElementById('sellCancel').addEventListener('click', closeModal);
    document.getElementById('sellSave').addEventListener('click', (e) => {
      withSubmitLock(e.currentTarget, async () => {
        const h = getSelectedHolding();
        if (!h) throw new Error('Pilih aset yang valid.');
        const uCheck = Utils.parsePositiveNumber(document.getElementById('sellUnits').value, 'Jumlah penjualan');
        if (!uCheck.ok) throw new Error(uCheck.error);
        if (uCheck.value > h.remainingUnits + 1e-9) {
          throw new Error('Jumlah jual melebihi sisa kepemilikan (' + Utils.formatNumber(h.remainingUnits, 6) + ' ' + h.unitLabel + ').');
        }
        const pCheck = Utils.parsePositiveNumber(document.getElementById('sellPrice').value, 'Harga jual aktual');
        if (!pCheck.ok) throw new Error(pCheck.error);
        const fCheck = Utils.parsePositiveNumber(document.getElementById('sellFee').value || 0, 'Biaya penjualan', { allowZero: true });
        if (!fCheck.ok) throw new Error(fCheck.error);
        const date = document.getElementById('sellDate').value;
        if (!date) throw new Error('Tanggal penjualan wajib diisi.');

        let fxRateAtTx = 1;
        if (h.isGlobal) {
          const fxCheck = Utils.parsePositiveNumber(document.getElementById('sellFx').value, 'Kurs USD/IDR');
          if (!fxCheck.ok) throw new Error(fxCheck.error);
          fxRateAtTx = fxCheck.value;
        }

        const txId = Utils.generateId('SELL');
        const destCat = document.getElementById('sellDestCat').value;

        state.investments.push({
          id: txId,
          action: 'sell',
          assetType: h.assetType,
          ticker: h.ticker,
          assetName: h.name,
          date,
          units: uCheck.value,
          pricePerUnit: h.isGlobal ? Utils.roundIDR(pCheck.value * fxRateAtTx) : pCheck.value,
          pricePerUnitOriginal: pCheck.value,
          fee: h.isGlobal ? Utils.roundIDR(fCheck.value * fxRateAtTx) : Utils.roundIDR(fCheck.value),
          feeOriginal: fCheck.value,
          currency: h.currency,
          fxRateAtTx,
          destinationCategoryId: destCat,
          createdAt: new Date().toISOString()
        });

        // Hitung ulang untuk menghasilkan Kartu Digital Transaksi Penjualan otomatis
        const recalc = Calc.computeInvestmentPortfolio(state.investments, state.marketCache);
        const matchedSale = recalc.sales.find(s => s.id === txId);
        let cardRecord = null;
        if (matchedSale) {
          cardRecord = {
            cardId: Utils.generateId('CARD'),
            txId: matchedSale.id,
            date: matchedSale.date,
            assetName: matchedSale.assetName,
            ticker: matchedSale.ticker,
            assetTypeLabel: h.assetTypeLabel,
            unitLabel: h.unitLabel,
            isGlobal: matchedSale.isGlobal,
            fxRateAtTx: matchedSale.fxRateAtTx,
            unitsSold: matchedSale.unitsSold,
            avgCostAtSaleIDR: matchedSale.avgCostAtSaleIDR,
            avgCostAtSaleUSD: matchedSale.avgCostAtSaleUSD,
            sellPriceIDR: matchedSale.isGlobal ? Utils.roundIDR(matchedSale.pricePerUnitOriginal * matchedSale.fxRateAtTx) : matchedSale.pricePerUnit,
            sellPriceOriginal: matchedSale.pricePerUnitOriginal,
            allocatedCostIDR: matchedSale.allocatedCostIDR,
            grossSaleIDR: matchedSale.grossSaleIDR,
            feeIDR: matchedSale.feeIDR,
            netProceedsIDR: matchedSale.netProceedsIDR,
            realizedPL_IDR: matchedSale.realizedPL_IDR,
            realizedPL_Pct: matchedSale.realizedPL_Pct,
            remainingUnitsAfter: matchedSale.remainingUnitsAfter,
            createdAt: new Date().toISOString()
          };
          state.saleCards.push(cardRecord);
        }

        closeModal();
        await persistAndRender();
        toast('Penjualan berhasil dicatat dan kartu transaksi telah dibuat.', 'success');
        if (cardRecord) {
          openSaleCardModal(cardRecord);
        }
      });
    });
  }

  function openSaleCardModal(card) {
    const body =
      '<div class="sale-card-preview-wrap" id="saleCardCanvasHost"></div>' +
      '<p class="form-hint" style="text-align:center;margin-top:10px;">Kartu tersimpan otomatis di riwayat dan dapat dibuka kapan saja.</p>';
    const footer =
      '<button class="btn" id="scClose">Tutup</button>' +
      '<button class="btn" id="scPNG">Simpan PNG</button>' +
      '<button class="btn btn-primary" id="scPDF">Ekspor PDF</button>';

    openModal('Kartu Transaksi Penjualan — ' + (card.ticker || ''), body, footer);
    const canvas = Exports.renderSaleCardCanvas(card);
    document.getElementById('saleCardCanvasHost').appendChild(canvas);

    document.getElementById('scClose').addEventListener('click', closeModal);
    document.getElementById('scPNG').addEventListener('click', () => {
      Exports.downloadSaleCardPNG(card);
      toast('Kartu PNG diunduh.', 'success');
    });
    document.getElementById('scPDF').addEventListener('click', () => {
      Exports.downloadSaleCardPDF(card);
      toast('Kartu PDF diunduh.', 'success');
    });
  }

  // ==================== Modals: Tabungan & Tujuan ====================

  function openCreateGoalModal() {
    const body =
      '<div class="form-grid">' +
        '<div class="form-group full">' +
          '<label for="gName">Nama Tujuan</label>' +
          '<input class="input" id="gName" type="text" maxlength="80" placeholder="Contoh: Dana Darurat 6 Bulan / Laptop Baru" required />' +
        '</div>' +
        '<div class="form-group">' +
          '<label for="gTarget">Target Nominal (IDR)</label>' +
          '<input class="input" id="gTarget" type="number" min="1" step="1" placeholder="Contoh: 15000000" required />' +
        '</div>' +
        '<div class="form-group">' +
          '<label for="gType">Jenis Tujuan</label>' +
          '<select class="input" id="gType">' +
            '<option value="Dana Darurat">Dana Darurat</option>' +
            '<option value="Tabungan Pribadi">Tabungan Pribadi</option>' +
            '<option value="Pembelian Barang">Pembelian Barang</option>' +
            '<option value="Lainnya">Tujuan Lainnya</option>' +
          '</select>' +
        '</div>' +
      '</div>';

    openModal('Buat Tujuan Tabungan Baru', body,
      '<button class="btn" id="gCancel">Batal</button>' +
      '<button class="btn btn-primary" id="gSave">Simpan Tujuan</button>'
    );

    document.getElementById('gCancel').addEventListener('click', closeModal);
    document.getElementById('gSave').addEventListener('click', (e) => {
      withSubmitLock(e.currentTarget, async () => {
        const name = document.getElementById('gName').value.trim();
        if (!name) throw new Error('Nama tujuan wajib diisi.');
        const tCheck = Utils.parsePositiveIDR(document.getElementById('gTarget').value, 'Target nominal');
        if (!tCheck.ok) throw new Error(tCheck.error);
        const category = document.getElementById('gType').value;

        state.goals.push({
          id: Utils.generateId('GOAL'),
          name,
          category,
          targetAmount: tCheck.value,
          createdAt: new Date().toISOString()
        });
        closeModal();
        await persistAndRender();
        toast('Tujuan tabungan "' + name + '" dibuat.', 'success');
      });
    });
  }

  function openGoalFundModal(goalId, mode) {
    const summary = Calc.computeFinancialSummary(state);
    const goal = summary.goals.find(g => g.id === goalId);
    if (!goal) return;

    const isDeposit = mode !== 'withdraw';
    const catOpts = state.categories.map(c => {
      const bal = summary.categoryBalanceMap[c.id] || 0;
      const sel = c.id === 'tabungan_tujuan' ? ' selected' : '';
      return '<option value="' + c.id + '"' + sel + '>' + Utils.escapeHTML(c.name) + ' (' + Utils.formatIDR(bal) + ')</option>';
    }).join('');

    const body =
      '<p style="margin-top:0;color:var(--text-muted);font-size:13px;">Tujuan: <strong style="color:var(--text);">' + Utils.escapeHTML(goal.name) + '</strong> • Saldo terkumpul: <strong style="color:var(--accent);">' + Utils.formatIDR(goal.savedAmount) + '</strong></p>' +
      '<div class="form-grid">' +
        '<div class="form-group full">' +
          '<label for="gfCat">' + (isDeposit ? 'Ambil Dana dari Kategori' : 'Kembalikan Dana ke Kategori') + '</label>' +
          '<select class="input" id="gfCat">' + catOpts + '</select>' +
        '</div>' +
        '<div class="form-group">' +
          '<label for="gfAmount">Nominal (IDR)</label>' +
          '<input class="input" id="gfAmount" type="number" min="1" step="1" required />' +
        '</div>' +
        '<div class="form-group">' +
          '<label for="gfDate">Tanggal</label>' +
          '<input class="input" id="gfDate" type="date" value="' + Utils.todayISO() + '" required />' +
        '</div>' +
        '<div class="form-group full">' +
          '<label for="gfNote">Catatan (opsional)</label>' +
          '<input class="input" id="gfNote" type="text" maxlength="100" placeholder="' + (isDeposit ? 'Setoran rutin' : 'Penarikan dana tujuan') + '" />' +
        '</div>' +
      '</div>';

    openModal(isDeposit ? 'Tambah Dana Tujuan' : 'Tarik Dana dari Tujuan', body,
      '<button class="btn" id="gfCancel">Batal</button>' +
      '<button class="btn btn-primary" id="gfSave">' + (isDeposit ? 'Tambahkan Dana' : 'Tarik Dana') + '</button>'
    );

    document.getElementById('gfCancel').addEventListener('click', closeModal);
    document.getElementById('gfSave').addEventListener('click', (e) => {
      withSubmitLock(e.currentTarget, async () => {
        const catId = document.getElementById('gfCat').value;
        const amtCheck = Utils.parsePositiveIDR(document.getElementById('gfAmount').value, 'Nominal');
        if (!amtCheck.ok) throw new Error(amtCheck.error);
        const date = document.getElementById('gfDate').value;
        if (!date) throw new Error('Tanggal wajib diisi.');
        const note = document.getElementById('gfNote').value.trim();

        if (isDeposit) {
          const curBal = summary.categoryBalanceMap[catId] || 0;
          if (amtCheck.value > curBal) {
            throw new Error('Saldo "' + getCategoryName(catId) + '" tidak cukup (' + Utils.formatIDR(curBal) + ').');
          }
          state.transactions.push({
            id: Utils.generateId('GDEP'),
            type: 'goal_contribution',
            date,
            goalId: goal.id,
            fromCategoryId: catId,
            title: 'Setor Tujuan: ' + goal.name + (note ? ' (' + note + ')' : ''),
            note: note || 'Penambahan dana',
            amount: amtCheck.value,
            createdAt: new Date().toISOString()
          });
        } else {
          if (amtCheck.value > goal.savedAmount) {
            throw new Error('Saldo tujuan hanya ' + Utils.formatIDR(goal.savedAmount) + '.');
          }
          state.transactions.push({
            id: Utils.generateId('GWDR'),
            type: 'goal_withdraw',
            date,
            goalId: goal.id,
            toCategoryId: catId,
            title: 'Tarik Tujuan: ' + goal.name + (note ? ' (' + note + ')' : ''),
            note: note || 'Penarikan ke kas kategori',
            amount: amtCheck.value,
            createdAt: new Date().toISOString()
          });
        }

        closeModal();
        await persistAndRender();
        toast(isDeposit ? 'Dana berhasil ditambahkan ke tujuan.' : 'Dana dikembalikan ke kas kategori.', 'success');
      });
    });
  }

  function openGoalHistoryModal(goalId) {
    const summary = Calc.computeFinancialSummary(state);
    const goal = summary.goals.find(g => g.id === goalId);
    if (!goal) return;

    const listHtml = goal.history.length === 0
      ? '<div class="empty-state">Belum ada riwayat penambahan dana.</div>'
      : '<div class="table-wrap"><table><thead><tr><th>Tanggal</th><th>Jenis</th><th>Catatan</th><th class="text-right">Nominal</th></tr></thead><tbody>' +
        goal.history.map(h =>
          '<tr><td>' + Utils.formatDateID(h.date) + '</td>' +
          '<td>' + (h.type === 'deposit' ? '<span class="badge badge-profit">Masuk</span>' : '<span class="badge badge-warn">Keluar</span>') + '</td>' +
          '<td>' + Utils.escapeHTML(h.note) + '</td>' +
          '<td class="text-right">' + Utils.formatIDR(h.amount) + '</td></tr>'
        ).join('') +
        '</tbody></table></div>';

    openModal('Riwayat Dana — ' + goal.name, listHtml, '<button class="btn" id="ghClose">Tutup</button>');
    document.getElementById('ghClose').addEventListener('click', closeModal);
  }

  // ==================== Modal: Harga Pasar Manual ====================

  function openManualPriceModal(defaultSymbol, defaultCurr) {
    const body =
      '<div class="notice">Masukkan harga referensi terverifikasi (misalnya dari broker, IDX, Yahoo Finance, atau Antam). Data akan ditandai status <strong>Manual</strong> beserta waktu pembaruan.</div>' +
      '<div class="form-grid">' +
        '<div class="form-group">' +
          '<label for="mpSymbol">Simbol / Ticker</label>' +
          '<input class="input" id="mpSymbol" type="text" value="' + Utils.escapeHTML(defaultSymbol || '') + '" placeholder="Contoh: XAU / BBCA / VOO / USDIDR" required />' +
        '</div>' +
        '<div class="form-group">' +
          '<label for="mpCurr">Mata Uang</label>' +
          '<select class="input" id="mpCurr">' +
            '<option value="IDR"' + (defaultCurr === 'USD' ? '' : ' selected') + '>IDR</option>' +
            '<option value="USD"' + (defaultCurr === 'USD' ? ' selected' : '') + '>USD</option>' +
          '</select>' +
        '</div>' +
        '<div class="form-group">' +
          '<label for="mpPrice">Harga Referensi</label>' +
          '<input class="input" id="mpPrice" type="number" min="0.000001" step="any" placeholder="Contoh: 9850" required />' +
        '</div>' +
        '<div class="form-group">' +
          '<label for="mpNote">Sumber Catatan (opsional)</label>' +
          '<input class="input" id="mpNote" type="text" maxlength="50" placeholder="Contoh: IDX / Broker" />' +
        '</div>' +
      '</div>';

    openModal('Input Harga Referensi Manual', body,
      '<button class="btn" id="mpCancel">Batal</button>' +
      '<button class="btn btn-primary" id="mpSave">Simpan Harga</button>'
    );

    document.getElementById('mpCancel').addEventListener('click', closeModal);
    document.getElementById('mpSave').addEventListener('click', (e) => {
      withSubmitLock(e.currentTarget, async () => {
        const sym = document.getElementById('mpSymbol').value.trim().toUpperCase();
        const curr = document.getElementById('mpCurr').value;
        const pCheck = Utils.parsePositiveNumber(document.getElementById('mpPrice').value, 'Harga referensi');
        if (!pCheck.ok) throw new Error(pCheck.error);
        const note = document.getElementById('mpNote').value.trim();

        Market.setManualPrice(state.marketCache, sym, pCheck.value, curr, 'per unit (' + curr + ')', note);
        closeModal();
        await persistAndRender();
        toast('Harga referensi ' + sym + ' diperbarui (status: Manual).', 'success');
      });
    });
  }

  // ==================== Views ====================

  function setHeader(title, subtitle, actionsHtml) {
    document.getElementById('pageTitle').textContent = title;
    document.getElementById('pageSubtitle').textContent = subtitle;
    document.getElementById('topbarActions').innerHTML = actionsHtml || '';
  }

  function renderDashboard(summary) {
    setHeader(
      'Dashboard',
      'Ringkasan saldo, enam kategori keuangan, tujuan tabungan, dan portofolio investasi Anda.',
      '<button class="btn" id="btnQuickExp">+ Pengeluaran</button>' +
      '<button class="btn btn-primary" id="btnQuickInc">+ Pemasukan</button>'
    );

    const pSum = summary.portfolio.summary;
    const marketValText = pSum.totalValuedMarketValueIDR != null
      ? Utils.formatIDR(pSum.totalValuedMarketValueIDR)
      : 'Belum tersedia';
    const unrealizedText = pSum.totalUnrealizedPL_IDR != null
      ? Utils.formatIDR(pSum.totalUnrealizedPL_IDR, { showSign: true })
      : 'Belum tersedia';
    const unrealizedClass = pSum.totalUnrealizedPL_IDR == null ? '' : (pSum.totalUnrealizedPL_IDR >= 0 ? 'profit' : 'loss');
    const realizedClass = pSum.totalRealizedPL_IDR >= 0 ? 'profit' : 'loss';

    const legendHtml = summary.categories.map(c =>
      '<div class="legend-item">' +
        '<div class="legend-left"><span class="legend-dot" style="background:' + Utils.escapeHTML(c.color) + '"></span><span>' + Utils.escapeHTML(c.name) + '</span></div>' +
        '<strong>' + Utils.formatIDR(c.balance) + '</strong>' +
      '</div>'
    ).join('');

    const catCardsHtml = summary.categories.map(c =>
      '<div class="cat-card" style="border-top-color:' + Utils.escapeHTML(c.color) + '">' +
        '<div class="cat-top">' +
          '<span class="cat-name">' + Utils.escapeHTML(c.name) + '</span>' +
          '<span class="cat-pct">' + c.percentage + '%</span>' +
        '</div>' +
        '<div class="cat-balance">' + Utils.formatIDR(c.balance) + '</div>' +
        '<div class="cat-meta">' +
          '<span>Masuk: ' + Charts.compactIDR(c.allocatedIn + c.investSellIn + c.transferIn + c.goalWithdrawn) + '</span>' +
          '<span>Keluar: ' + Charts.compactIDR(c.expenseOut + c.investBuyOut + c.transferOut + c.goalDeposited) + '</span>' +
        '</div>' +
      '</div>'
    ).join('');

    const goalsHtml = summary.goals.length === 0
      ? '<div class="empty-state">Belum ada tujuan tabungan. Buat tujuan pertama Anda di menu Tabungan &amp; Tujuan.</div>'
      : summary.goals.slice(0, 4).map(g =>
          '<div style="margin-bottom:14px;">' +
            '<div style="display:flex;justify-content:space-between;font-size:13.5px;">' +
              '<strong>' + Utils.escapeHTML(g.name) + '</strong>' +
              '<span class="text-accent">' + Utils.formatPercent(g.progressPct) + '</span>' +
            '</div>' +
            '<div class="progress-track"><div class="progress-fill" style="width:' + g.progressPct.toFixed(1) + '%"></div></div>' +
            '<div style="display:flex;justify-content:space-between;font-size:11.5px;color:var(--text-muted);">' +
              '<span>' + Utils.formatIDR(g.savedAmount) + ' / ' + Utils.formatIDR(g.targetAmount) + '</span>' +
              '<span>Sisa ' + Utils.formatIDR(g.remainingAmount) + '</span>' +
            '</div>' +
          '</div>'
        ).join('');

    const actHtml = summary.recentActivity.length === 0
      ? '<div class="empty-state">Belum ada aktivitas. Mulai dengan mencatat pemasukan pertama Anda.</div>'
      : '<div class="activity-list">' + summary.recentActivity.slice(0, 7).map(a => {
          let sym = '•', bg = 'rgba(216,194,138,0.16)', col = 'var(--accent)', valCls = '';
          if (a.subType === 'income') { sym = '↓'; bg = 'rgba(88,196,150,0.16)'; col = 'var(--profit)'; valCls = 'text-profit'; }
          else if (a.subType === 'expense') { sym = '↑'; bg = 'rgba(224,122,111,0.16)'; col = 'var(--loss)'; valCls = 'text-loss'; }
          else if (a.subType === 'buy') { sym = 'B'; bg = 'rgba(216,194,138,0.18)'; col = 'var(--accent)'; }
          else if (a.subType === 'sell') { sym = 'S'; bg = 'rgba(88,196,150,0.16)'; col = 'var(--profit)'; valCls = 'text-profit'; }
          else if (a.subType === 'transfer') { sym = '⇄'; bg = 'rgba(111,180,212,0.16)'; col = 'var(--info)'; }
          return '<div class="activity-item">' +
            '<div class="activity-left">' +
              '<div class="activity-icon" style="background:' + bg + ';color:' + col + '">' + sym + '</div>' +
              '<div style="min-width:0;">' +
                '<div class="activity-title">' + Utils.escapeHTML(a.title) + '</div>' +
                '<div class="activity-sub">' + Utils.formatDateID(a.date) + '</div>' +
              '</div>' +
            '</div>' +
            '<div class="' + valCls + '" style="font-weight:600;white-space:nowrap;">' + Utils.formatIDR(a.amount) + '</div>' +
          '</div>';
        }).join('') + '</div>';

    const unvaluedNote = pSum.activeCount > 0 && pSum.unvaluedHoldingsCount > 0
      ? '<div class="kpi-sub">' + pSum.unvaluedHoldingsCount + ' dari ' + pSum.activeCount + ' aset belum memiliki harga pasar</div>'
      : '<div class="kpi-sub">Berdasarkan harga referensi tersimpan</div>';

    const html =
      '<div class="grid-kpi">' +
        '<div class="kpi-card highlight">' +
          '<span class="kpi-label">Total Saldo Kas</span>' +
          '<div class="kpi-value accent">' + Utils.formatIDR(summary.totalCash) + '</div>' +
          '<span class="kpi-sub">Bebas: ' + Charts.compactIDR(summary.totalAvailableCash) + ' • Tujuan: ' + Charts.compactIDR(summary.totalGoalSaved) + '</span>' +
        '</div>' +
        '<div class="kpi-card">' +
          '<span class="kpi-label">Total Pemasukan</span>' +
          '<div class="kpi-value profit">' + Utils.formatIDR(summary.totalIncome) + '</div>' +
          '<span class="kpi-sub">Dialokasikan otomatis ke 6 kategori</span>' +
        '</div>' +
        '<div class="kpi-card">' +
          '<span class="kpi-label">Total Pengeluaran</span>' +
          '<div class="kpi-value loss">' + Utils.formatIDR(summary.totalExpense) + '</div>' +
          '<span class="kpi-sub">Arus kas bersih: ' + Utils.formatIDR(summary.netCashflow, { showSign: true }) + '</span>' +
        '</div>' +
        '<div class="kpi-card">' +
          '<span class="kpi-label">Total Modal Investasi Aktif</span>' +
          '<div class="kpi-value">' + Utils.formatIDR(pSum.totalActiveCostIDR) + '</div>' +
          '<span class="kpi-sub">' + pSum.activeCount + ' aset aktif (tanpa hitung ganda)</span>' +
        '</div>' +
      '</div>' +

      '<div class="grid-3">' +
        '<div class="kpi-card">' +
          '<span class="kpi-label">Nilai Pasar Investasi</span>' +
          '<div class="kpi-value">' + marketValText + '</div>' +
          unvaluedNote +
        '</div>' +
        '<div class="kpi-card">' +
          '<span class="kpi-label">Untung/Rugi Belum Terealisasi</span>' +
          '<div class="kpi-value ' + unrealizedClass + '">' + unrealizedText + '</div>' +
          '<span class="kpi-sub">' + (pSum.totalUnrealizedPL_Pct != null ? Utils.formatPercent(pSum.totalUnrealizedPL_Pct, { showSign: true }) : 'Perbarui harga pasar untuk valuasi') + '</span>' +
        '</div>' +
        '<div class="kpi-card">' +
          '<span class="kpi-label">Untung/Rugi Terealisasi</span>' +
          '<div class="kpi-value ' + realizedClass + '">' + Utils.formatIDR(pSum.totalRealizedPL_IDR, { showSign: true }) + '</div>' +
          '<span class="kpi-sub">' + summary.portfolio.sales.length + ' transaksi penjualan (WAC)</span>' +
        '</div>' +
      '</div>' +

      '<div class="card" style="margin-bottom:20px;">' +
        '<div class="card-header"><h2 class="card-title">Saldo Enam Kategori Keuangan</h2><button class="btn btn-sm" id="btnDashAllocSettings">Ubah Persentase</button></div>' +
        '<div class="grid-cats" style="margin-bottom:0;">' + catCardsHtml + '</div>' +
      '</div>' +

      '<div class="grid-2">' +
        '<div class="card">' +
          '<div class="card-header"><h2 class="card-title">Distribusi Saldo Bebas</h2></div>' +
          '<div class="donut-layout">' +
            Charts.renderCategoryDonutSVG(summary.categories) +
            '<div class="legend-list">' + legendHtml + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="card">' +
          '<div class="card-header"><h2 class="card-title">Perbandingan Arus Dana</h2></div>' +
          Charts.renderIncomeExpenseBarsSVG(summary.totalIncome, summary.totalExpense, pSum.totalActiveCostIDR) +
        '</div>' +
      '</div>' +

      '<div class="grid-2">' +
        '<div class="card">' +
          '<div class="card-header"><h2 class="card-title">Tujuan Keuangan</h2><button class="btn btn-sm" id="btnDashGoals">Kelola</button></div>' +
          goalsHtml +
        '</div>' +
        '<div class="card">' +
          '<div class="card-header"><h2 class="card-title">Aktivitas Terbaru</h2><button class="btn btn-sm" id="btnDashReports">Lihat Semua</button></div>' +
          actHtml +
        '</div>' +
      '</div>';

    document.getElementById('appView').innerHTML = html;
    document.getElementById('btnQuickInc').addEventListener('click', openIncomeModal);
    document.getElementById('btnQuickExp').addEventListener('click', () => openExpenseModal());
    document.getElementById('btnDashAllocSettings').addEventListener('click', () => navigate('settings'));
    document.getElementById('btnDashGoals').addEventListener('click', () => navigate('goals'));
    document.getElementById('btnDashReports').addEventListener('click', () => navigate('reports'));
  }

  function renderCashflow(summary) {
    setHeader(
      'Keuangan & Transaksi',
      'Catat pemasukan otomatis, pengeluaran, dan perpindahan saldo antar enam kategori.',
      '<button class="btn" id="btnTransfer">⇄ Pindah Saldo</button>' +
      '<button class="btn" id="btnAddExp">+ Pengeluaran</button>' +
      '<button class="btn btn-primary" id="btnAddInc">+ Pemasukan</button>'
    );

    const catCards = summary.categories.map(c =>
      '<div class="cat-card" style="border-top-color:' + Utils.escapeHTML(c.color) + '">' +
        '<div class="cat-top"><span class="cat-name">' + Utils.escapeHTML(c.name) + '</span><span class="cat-pct">' + c.percentage + '%</span></div>' +
        '<div class="cat-balance">' + Utils.formatIDR(c.balance) + '</div>' +
        '<div style="display:flex;gap:8px;margin-top:8px;">' +
          '<button class="btn btn-sm" data-exp-cat="' + Utils.escapeHTML(c.id) + '" style="flex:1;">Catat Keluar</button>' +
        '</div>' +
      '</div>'
    ).join('');

    const txList = (state.transactions || []).slice().reverse();
    const rowsHtml = txList.length === 0
      ? '<div class="empty-state">Belum ada transaksi keuangan tercatat.</div>'
      : '<div class="table-wrap"><table><thead><tr><th>ID</th><th>Tanggal</th><th>Jenis</th><th>Keterangan</th><th>Kategori</th><th class="text-right">Nominal</th></tr></thead><tbody>' +
        txList.map(tx => {
          let badge = '', catText = '-', amtCls = '';
          if (tx.type === 'income') { badge = '<span class="badge badge-profit">Pemasukan</span>'; catText = 'Alokasi 6 kategori'; amtCls = 'text-profit'; }
          else if (tx.type === 'expense') { badge = '<span class="badge badge-loss">Pengeluaran</span>'; catText = getCategoryName(tx.categoryId); amtCls = 'text-loss'; }
          else if (tx.type === 'transfer') { badge = '<span class="badge badge-info">Transfer</span>'; catText = getCategoryName(tx.fromCategoryId) + ' → ' + getCategoryName(tx.toCategoryId); }
          else if (tx.type === 'goal_contribution') { badge = '<span class="badge badge-manual">Setor Tujuan</span>'; catText = getCategoryName(tx.fromCategoryId); }
          else if (tx.type === 'goal_withdraw') { badge = '<span class="badge badge-warn">Tarik Tujuan</span>'; catText = getCategoryName(tx.toCategoryId); }
          return '<tr><td class="text-muted" style="font-size:12px;">' + Utils.escapeHTML(tx.id) + '</td>' +
            '<td>' + Utils.formatDateID(tx.date) + '</td>' +
            '<td>' + badge + '</td>' +
            '<td>' + Utils.escapeHTML(tx.title || tx.note || '-') + '</td>' +
            '<td>' + Utils.escapeHTML(catText) + '</td>' +
            '<td class="text-right ' + amtCls + '">' + Utils.formatIDR(tx.amount) + '</td></tr>';
        }).join('') +
        '</tbody></table></div>';

    document.getElementById('appView').innerHTML =
      '<div class="grid-cats">' + catCards + '</div>' +
      '<div class="card">' +
        '<div class="card-header"><h2 class="card-title">Riwayat Transaksi Keuangan (' + txList.length + ')</h2></div>' +
        rowsHtml +
      '</div>';

    document.getElementById('btnAddInc').addEventListener('click', openIncomeModal);
    document.getElementById('btnAddExp').addEventListener('click', () => openExpenseModal());
    document.getElementById('btnTransfer').addEventListener('click', openTransferModal);
    document.querySelectorAll('[data-exp-cat]').forEach(btn => {
      btn.addEventListener('click', () => openExpenseModal(btn.getAttribute('data-exp-cat')));
    });
  }

  function renderInvestments(summary) {
    setHeader(
      'Investment Tracker',
      'Pelacakan emas, perak, saham & ETF Indonesia/global dengan metode Weighted Average Cost.',
      '<button class="btn" id="btnSellInv">Jual Aset</button>' +
      '<button class="btn btn-primary" id="btnBuyInv">+ Beli Aset</button>'
    );

    const p = summary.portfolio;
    const ps = p.summary;

    const kpiHtml =
      '<div class="grid-kpi">' +
        '<div class="kpi-card highlight"><span class="kpi-label">Total Modal Aktif</span><div class="kpi-value accent">' + Utils.formatIDR(ps.totalActiveCostIDR) + '</div><span class="kpi-sub">' + ps.activeCount + ' posisi aktif</span></div>' +
        '<div class="kpi-card"><span class="kpi-label">Nilai Pasar (Tercatat)</span><div class="kpi-value">' + (ps.totalValuedMarketValueIDR != null ? Utils.formatIDR(ps.totalValuedMarketValueIDR) : 'Belum tersedia') + '</div><span class="kpi-sub">' + (ps.unvaluedHoldingsCount > 0 ? ps.unvaluedHoldingsCount + ' aset tanpa harga pasar' : 'Seluruh aset tervaluasi') + '</span></div>' +
        '<div class="kpi-card"><span class="kpi-label">P/L Belum Terealisasi</span><div class="kpi-value ' + (ps.totalUnrealizedPL_IDR == null ? '' : (ps.totalUnrealizedPL_IDR >= 0 ? 'profit' : 'loss')) + '">' + (ps.totalUnrealizedPL_IDR != null ? Utils.formatIDR(ps.totalUnrealizedPL_IDR, { showSign: true }) : 'Belum tersedia') + '</div><span class="kpi-sub">' + (ps.totalUnrealizedPL_Pct != null ? Utils.formatPercent(ps.totalUnrealizedPL_Pct, { showSign: true }) : 'Menunggu referensi pasar') + '</span></div>' +
        '<div class="kpi-card"><span class="kpi-label">P/L Terealisasi</span><div class="kpi-value ' + (ps.totalRealizedPL_IDR >= 0 ? 'profit' : 'loss') + '">' + Utils.formatIDR(ps.totalRealizedPL_IDR, { showSign: true }) + '</div><span class="kpi-sub">' + p.sales.length + ' penjualan tersimpan</span></div>' +
      '</div>';

    const tabsHtml =
      '<div class="tabs">' +
        '<button class="tab-btn ' + (currentInvestTab === 'holdings' ? 'active' : '') + '" data-itab="holdings">Kepemilikan Aktif (' + p.activeHoldings.length + ')</button>' +
        '<button class="tab-btn ' + (currentInvestTab === 'buys' ? 'active' : '') + '" data-itab="buys">Riwayat Pembelian (' + p.buys.length + ')</button>' +
        '<button class="tab-btn ' + (currentInvestTab === 'sales' ? 'active' : '') + '" data-itab="sales">Riwayat Penjualan (' + p.sales.length + ')</button>' +
        '<button class="tab-btn ' + (currentInvestTab === 'cards' ? 'active' : '') + '" data-itab="cards">Kartu Penjualan (' + state.saleCards.length + ')</button>' +
      '</div>';

    let contentHtml = '';
    if (currentInvestTab === 'holdings') {
      if (p.activeHoldings.length === 0) {
        contentHtml = '<div class="empty-state">Belum ada aset investasi aktif. Klik <strong>+ Beli Aset</strong> untuk mencatat pembelian pertama.</div>';
      } else {
        contentHtml = '<div class="table-wrap"><table><thead><tr>' +
          '<th>Aset</th><th>Jenis</th><th class="text-right">Sisa Unit</th><th class="text-right">Avg Cost (WAC)</th><th class="text-right">Modal (IDR)</th><th class="text-right">Nilai Pasar</th><th class="text-right">Unrealized P/L</th><th>Aksi</th>' +
          '</tr></thead><tbody>' +
          p.activeHoldings.map(h =>
            '<tr>' +
              '<td><strong>' + Utils.escapeHTML(h.ticker) + '</strong><br><span class="text-muted" style="font-size:12px;">' + Utils.escapeHTML(h.name) + '</span></td>' +
              '<td>' + Utils.escapeHTML(h.assetTypeLabel) + '</td>' +
              '<td class="text-right">' + Utils.formatNumber(h.remainingUnits, 6) + ' ' + h.unitLabel + '</td>' +
              '<td class="text-right">' + (h.isGlobal ? Utils.formatUSD(h.avgCostUSD) + '<br><span class="text-muted" style="font-size:11.5px;">' + Utils.formatIDR(h.avgCostIDR) + '</span>' : Utils.formatIDR(h.avgCostIDR)) + '</td>' +
              '<td class="text-right">' + Utils.formatIDR(h.remainingCostIDR) + '</td>' +
              '<td class="text-right">' + (h.marketValueIDR != null ? Utils.formatIDR(h.marketValueIDR) + '<br>' + statusBadgeHTML(h.marketStatus) : '<span class="text-muted">Belum tersedia</span>') + '</td>' +
              '<td class="text-right">' + (h.unrealizedPL_IDR != null ? '<span class="' + (h.unrealizedPL_IDR >= 0 ? 'text-profit' : 'text-loss') + '">' + Utils.formatIDR(h.unrealizedPL_IDR, { showSign: true }) + '<br><small>' + Utils.formatPercent(h.unrealizedPL_Pct, { showSign: true }) + '</small></span>' : '-') + '</td>' +
              '<td><button class="btn btn-sm" data-sell-key="' + Utils.escapeHTML(h.key) + '">Jual</button></td>' +
            '</tr>'
          ).join('') +
          '</tbody></table></div>';
      }
    } else if (currentInvestTab === 'buys') {
      if (p.buys.length === 0) {
        contentHtml = '<div class="empty-state">Belum ada riwayat pembelian investasi.</div>';
      } else {
        contentHtml = '<div class="table-wrap"><table><thead><tr>' +
          '<th>Tanggal</th><th>Aset</th><th class="text-right">Jumlah</th><th class="text-right">Harga Beli</th><th class="text-right">Biaya</th><th class="text-right">Total Modal (IDR)</th><th>Sumber</th>' +
          '</tr></thead><tbody>' +
          p.buys.slice().reverse().map(b =>
            '<tr><td>' + Utils.formatDateID(b.date) + '</td>' +
            '<td><strong>' + Utils.escapeHTML(b.ticker) + '</strong> <span class="text-muted">' + Utils.escapeHTML(b.assetName) + '</span></td>' +
            '<td class="text-right">' + Utils.formatNumber(b.units, 6) + '</td>' +
            '<td class="text-right">' + (b.isGlobal ? Utils.formatUSD(b.pricePerUnitOriginal) + ' @ ' + Utils.formatIDR(b.fxRateAtTx) : Utils.formatIDR(b.pricePerUnit)) + '</td>' +
            '<td class="text-right">' + Utils.formatIDR(b.feeIDR) + '</td>' +
            '<td class="text-right text-accent">' + Utils.formatIDR(b.totalCostIDR) + '</td>' +
            '<td>' + Utils.escapeHTML(getCategoryName(b.fundingCategoryId || 'investasi')) + '</td></tr>'
          ).join('') +
          '</tbody></table></div>';
      }
    } else if (currentInvestTab === 'sales') {
      if (p.sales.length === 0) {
        contentHtml = '<div class="empty-state">Belum ada riwayat penjualan investasi.</div>';
      } else {
        contentHtml = '<div class="table-wrap"><table><thead><tr>' +
          '<th>Tanggal</th><th>Aset</th><th class="text-right">Qty</th><th class="text-right">Modal Alokasi</th><th class="text-right">Hasil Bersih</th><th class="text-right">P/L Terealisasi</th><th>Kartu</th>' +
          '</tr></thead><tbody>' +
          p.sales.slice().reverse().map(s =>
            '<tr><td>' + Utils.formatDateID(s.date) + '</td>' +
            '<td><strong>' + Utils.escapeHTML(s.ticker) + '</strong></td>' +
            '<td class="text-right">' + Utils.formatNumber(s.unitsSold, 6) + '</td>' +
            '<td class="text-right">' + Utils.formatIDR(s.allocatedCostIDR) + '</td>' +
            '<td class="text-right">' + Utils.formatIDR(s.netProceedsIDR) + '</td>' +
            '<td class="text-right ' + (s.realizedPL_IDR >= 0 ? 'text-profit' : 'text-loss') + '">' + Utils.formatIDR(s.realizedPL_IDR, { showSign: true }) + ' (' + Utils.formatPercent(s.realizedPL_Pct, { showSign: true }) + ')</td>' +
            '<td><button class="btn btn-sm" data-open-card="' + Utils.escapeHTML(s.id) + '">Buka</button></td></tr>'
          ).join('') +
          '</tbody></table></div>';
      }
    } else if (currentInvestTab === 'cards') {
      if (state.saleCards.length === 0) {
        contentHtml = '<div class="empty-state">Kartu digital transaksi penjualan akan muncul otomatis di sini setiap kali Anda mencatat penjualan aset.</div>';
      } else {
        contentHtml = '<div class="grid-3">' + state.saleCards.slice().reverse().map(c =>
          '<div class="kpi-card" style="cursor:pointer;" data-card-id="' + Utils.escapeHTML(c.cardId) + '">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;">' +
              '<strong style="color:var(--accent);">' + Utils.escapeHTML(c.ticker) + '</strong>' +
              '<span class="badge ' + (c.realizedPL_IDR >= 0 ? 'badge-profit' : 'badge-loss') + '">' + Utils.formatPercent(c.realizedPL_Pct, { showSign: true }) + '</span>' +
            '</div>' +
            '<div class="kpi-value ' + (c.realizedPL_IDR >= 0 ? 'profit' : 'loss') + '" style="font-size:18px;">' + Utils.formatIDR(c.realizedPL_IDR, { showSign: true }) + '</div>' +
            '<span class="kpi-sub">' + Utils.formatDateID(c.date) + ' • ' + Utils.escapeHTML(c.cardId) + '</span>' +
            '<button class="btn btn-sm" style="margin-top:8px;">Lihat / PNG / PDF</button>' +
          '</div>'
        ).join('') + '</div>';
      }
    }

    document.getElementById('appView').innerHTML = kpiHtml + '<div class="card">' + tabsHtml + contentHtml + '</div>';

    document.getElementById('btnBuyInv').addEventListener('click', openBuyModal);
    document.getElementById('btnSellInv').addEventListener('click', () => openSellModal());
    document.querySelectorAll('[data-itab]').forEach(btn => {
      btn.addEventListener('click', () => {
        currentInvestTab = btn.getAttribute('data-itab');
        renderInvestments(summary);
      });
    });
    document.querySelectorAll('[data-sell-key]').forEach(btn => {
      btn.addEventListener('click', () => openSellModal(btn.getAttribute('data-sell-key')));
    });
    document.querySelectorAll('[data-open-card]').forEach(btn => {
      btn.addEventListener('click', () => {
        const txId = btn.getAttribute('data-open-card');
        const found = state.saleCards.find(c => c.txId === txId);
        if (found) openSaleCardModal(found);
        else toast('Kartu tidak ditemukan untuk transaksi ini.', 'error');
      });
    });
    document.querySelectorAll('[data-card-id]').forEach(el => {
      el.addEventListener('click', () => {
        const cid = el.getAttribute('data-card-id');
        const found = state.saleCards.find(c => c.cardId === cid);
        if (found) openSaleCardModal(found);
      });
    });
  }

  function renderGoals(summary) {
    setHeader(
      'Tabungan & Tujuan',
      'Pantau progres dana darurat, tabungan pribadi, pembelian barang, dan target lainnya.',
      '<button class="btn btn-primary" id="btnNewGoal">+ Buat Tujuan</button>'
    );

    const grid = summary.goals.length === 0
      ? '<div class="card"><div class="empty-state">Belum ada tujuan tabungan. Klik <strong>+ Buat Tujuan</strong> untuk mulai merencanakan target keuangan Anda.</div></div>'
      : '<div class="grid-2">' + summary.goals.map(g =>
          '<div class="card">' +
            '<div class="card-header">' +
              '<div>' +
                '<h2 class="card-title" style="font-size:17px;">' + Utils.escapeHTML(g.name) + '</h2>' +
                '<span class="text-muted" style="font-size:12px;">' + Utils.escapeHTML(g.category || 'Tujuan') + '</span>' +
              '</div>' +
              '<span class="badge badge-manual">' + Utils.formatPercent(g.progressPct) + '</span>' +
            '</div>' +
            '<div class="progress-track"><div class="progress-fill" style="width:' + g.progressPct.toFixed(1) + '%"></div></div>' +
            '<div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:14px;">' +
              '<div><span class="text-muted">Terkumpul</span><br><strong>' + Utils.formatIDR(g.savedAmount) + '</strong></div>' +
              '<div class="text-right"><span class="text-muted">Sisa Target</span><br><strong class="text-accent">' + Utils.formatIDR(g.remainingAmount) + '</strong></div>' +
            '</div>' +
            '<div style="font-size:12px;color:var(--text-muted);margin-bottom:12px;">Target nominal: ' + Utils.formatIDR(g.targetAmount) + '</div>' +
            '<div style="display:flex;gap:8px;flex-wrap:wrap;">' +
              '<button class="btn btn-primary btn-sm" data-gdep="' + Utils.escapeHTML(g.id) + '">+ Tambah Dana</button>' +
              '<button class="btn btn-sm" data-gwdr="' + Utils.escapeHTML(g.id) + '">Tarik</button>' +
              '<button class="btn btn-sm" data-ghist="' + Utils.escapeHTML(g.id) + '">Riwayat (' + g.history.length + ')</button>' +
            '</div>' +
          '</div>'
        ).join('') + '</div>';

    document.getElementById('appView').innerHTML =
      '<div class="notice"><strong>Tanpa penghitungan ganda:</strong> Menambahkan dana ke tujuan akan memindahkan saldo dari kategori sumber (default: Tabungan Tujuan) ke saldo tujuan. Total saldo kas Anda tetap konsisten.</div>' +
      grid;

    document.getElementById('btnNewGoal').addEventListener('click', openCreateGoalModal);
    document.querySelectorAll('[data-gdep]').forEach(b => b.addEventListener('click', () => openGoalFundModal(b.getAttribute('data-gdep'), 'deposit')));
    document.querySelectorAll('[data-gwdr]').forEach(b => b.addEventListener('click', () => openGoalFundModal(b.getAttribute('data-gwdr'), 'withdraw')));
    document.querySelectorAll('[data-ghist]').forEach(b => b.addEventListener('click', () => openGoalHistoryModal(b.getAttribute('data-ghist'))));
  }

  function renderMarket(summary) {
    setHeader(
      'Harga Pasar & Kurs',
      'Referensi valuasi otomatis setiap 60 menit saat aplikasi terbuka dan online (tanpa data palsu).',
      '<button class="btn" id="btnAddManualPrice">+ Harga Manual</button>' +
      '<button class="btn btn-primary" id="btnRefreshMarket">Perbarui Sekarang</button>'
    );

    const mc = state.marketCache || { usdIdr: {}, prices: {} };
    const fx = mc.usdIdr || {};
    const prices = mc.prices || {};

    const rows = Constants.MARKET_SYMBOLS_BASE.map(sym => {
      const entry = sym.key === 'USDIDR'
        ? (fx.rate ? { price: fx.rate, currency: 'IDR', unit: sym.unit, status: fx.status, source: fx.source, updatedAt: fx.updatedAt, message: fx.message } : null)
        : prices[sym.key];
      return '<tr>' +
        '<td><strong>' + Utils.escapeHTML(sym.label) + '</strong><br><span class="text-muted" style="font-size:11.5px;">' + Utils.escapeHTML(sym.group) + '</span></td>' +
        '<td class="text-right">' + (entry ? (entry.currency === 'USD' ? Utils.formatUSD(entry.price) : Utils.formatIDR(entry.price)) : '<span class="text-muted">Belum tersedia</span>') + '</td>' +
        '<td>' + statusBadgeHTML(entry ? entry.status : 'unavailable') + '</td>' +
        '<td>' + (entry && entry.updatedAt ? Utils.formatDateTimeID(entry.updatedAt) : '-') + '</td>' +
        '<td class="text-muted" style="font-size:12px;">' + Utils.escapeHTML(entry ? (entry.source || sym.note) : sym.note) + '</td>' +
        '<td><button class="btn btn-sm" data-mp="' + sym.key + '" data-mp-curr="' + sym.currency + '">Input Manual</button></td>' +
      '</tr>';
    }).join('');

    const assetTickers = [];
    summary.portfolio.activeHoldings.forEach(h => {
      if (['USDIDR', 'XAU', 'XAG'].indexOf(h.ticker) < 0) {
        assetTickers.push(h);
      }
    });
    const assetRows = assetTickers.length === 0
      ? '<div class="empty-state">Belum ada ticker saham/ETF aktif yang memerlukan referensi harga.</div>'
      : '<div class="table-wrap"><table><thead><tr><th>Ticker / Aset</th><th class="text-right">Harga Referensi</th><th>Status</th><th>Pembaruan</th><th>Aksi</th></tr></thead><tbody>' +
        assetTickers.map(h => {
          const entry = prices[h.ticker];
          return '<tr>' +
            '<td><strong>' + Utils.escapeHTML(h.ticker) + '</strong> — ' + Utils.escapeHTML(h.name) + '</td>' +
            '<td class="text-right">' + (entry ? (entry.currency === 'USD' ? Utils.formatUSD(entry.price) : Utils.formatIDR(entry.price)) : '<span class="text-muted">Belum tersedia</span>') + '</td>' +
            '<td>' + statusBadgeHTML(entry ? entry.status : 'unavailable') + '</td>' +
            '<td>' + (entry && entry.updatedAt ? Utils.formatDateTimeID(entry.updatedAt) : '-') + '</td>' +
            '<td><button class="btn btn-sm" data-mp="' + Utils.escapeHTML(h.ticker) + '" data-mp-curr="' + h.currency + '">Input Manual</button></td>' +
          '</tr>';
        }).join('') +
        '</tbody></table></div>';

    document.getElementById('appView').innerHTML =
      '<div class="notice"><strong>Transparansi API:</strong> XIFINANCE tidak pernah mengarang harga pasar dan tidak menyimpan API key rahasia di browser. Kurs <strong>USD/IDR</strong> diambil langsung dari API publik gratis <em>Frankfurter (ECB)</em> / <em>Open ER API</em> (status: Delayed). Logam mulia (XAU/XAG), saham, dan ETF tidak memiliki API publik gratis tanpa key yang CORS-aman secara konsisten untuk browser, sehingga hanya diperbarui melalui input referensi manual pengguna (status: Manual). Pembaruan otomatis hanya berjalan setiap 60 menit saat aplikasi terbuka dan online.</div>' +
      '<div class="card" style="margin-bottom:20px;">' +
        '<div class="card-header"><h2 class="card-title">Kurs &amp; Komoditas Global</h2><span class="text-muted" style="font-size:12px;">Cek terakhir: ' + (mc.lastCheckAt ? Utils.formatDateTimeID(mc.lastCheckAt) : 'Belum pernah') + '</span></div>' +
        '<div class="table-wrap"><table><thead><tr><th>Instrumen</th><th class="text-right">Harga / Kurs</th><th>Status</th><th>Terakhir Diperbarui</th><th>Sumber / Catatan</th><th>Aksi</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="card-header"><h2 class="card-title">Referensi Harga Aset Portofolio Anda</h2></div>' +
        assetRows +
      '</div>';

    document.getElementById('btnAddManualPrice').addEventListener('click', () => openManualPriceModal('', 'IDR'));
    document.getElementById('btnRefreshMarket').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Memeriksa...';
      const res = await Market.refreshMarketPrices(state.marketCache, true);
      await persistAndRender();
      if (res.updated) toast('Kurs USD/IDR berhasil diperbarui.', 'success');
      else if (res.offline) toast('Perangkat sedang offline. Menampilkan data terakhir tersimpan.', 'info');
      else toast(res.fxError || 'Data pasar terbaru tidak dapat dijangkau saat ini.', 'error');
    });
    document.querySelectorAll('[data-mp]').forEach(btn => {
      btn.addEventListener('click', () => openManualPriceModal(btn.getAttribute('data-mp'), btn.getAttribute('data-mp-curr')));
    });
  }

  function renderReports(summary) {
    setHeader(
      'Laporan & Data',
      'Riwayat lengkap, laporan laba/rugi, ekspor CSV/PDF, serta backup & restore JSON lokal.',
      '<button class="btn" id="btnExportCSV">Ekspor CSV</button>' +
      '<button class="btn btn-primary" id="btnExportPDF">Ekspor PDF</button>'
    );

    const tabs = [
      ['income', 'Pemasukan'],
      ['expense', 'Pengeluaran'],
      ['allocation', 'Alokasi'],
      ['buy', 'Pembelian'],
      ['sell', 'Penjualan'],
      ['pnl', 'Laba / Rugi']
    ];
    const tabsHtml = '<div class="tabs">' + tabs.map(t =>
      '<button class="tab-btn ' + (currentReportTab === t[0] ? 'active' : '') + '" data-rtab="' + t[0] + '">' + t[1] + '</button>'
    ).join('') + '</div>';

    let bodyHtml = '';
    const txs = state.transactions || [];
    if (currentReportTab === 'income') {
      const list = txs.filter(t => t.type === 'income').reverse();
      bodyHtml = list.length === 0 ? '<div class="empty-state">Belum ada riwayat pemasukan.</div>'
        : '<div class="table-wrap"><table><thead><tr><th>Tanggal</th><th>ID</th><th>Keterangan</th><th class="text-right">Nominal</th></tr></thead><tbody>' +
          list.map(t => '<tr><td>' + Utils.formatDateID(t.date) + '</td><td class="text-muted">' + Utils.escapeHTML(t.id) + '</td><td>' + Utils.escapeHTML(t.title) + '</td><td class="text-right text-profit">' + Utils.formatIDR(t.amount) + '</td></tr>').join('') + '</tbody></table></div>';
    } else if (currentReportTab === 'expense') {
      const list = txs.filter(t => t.type === 'expense').reverse();
      bodyHtml = list.length === 0 ? '<div class="empty-state">Belum ada riwayat pengeluaran.</div>'
        : '<div class="table-wrap"><table><thead><tr><th>Tanggal</th><th>ID</th><th>Kategori</th><th>Keterangan</th><th class="text-right">Nominal</th></tr></thead><tbody>' +
          list.map(t => '<tr><td>' + Utils.formatDateID(t.date) + '</td><td class="text-muted">' + Utils.escapeHTML(t.id) + '</td><td>' + Utils.escapeHTML(getCategoryName(t.categoryId)) + '</td><td>' + Utils.escapeHTML(t.title) + '</td><td class="text-right text-loss">' + Utils.formatIDR(t.amount) + '</td></tr>').join('') + '</tbody></table></div>';
    } else if (currentReportTab === 'allocation') {
      const rows = [];
      txs.filter(t => t.type === 'income').reverse().forEach(t => {
        (t.allocations || []).forEach(a => {
          rows.push('<tr><td>' + Utils.formatDateID(t.date) + '</td><td>' + Utils.escapeHTML(t.title) + '</td><td>' + Utils.escapeHTML(a.categoryName) + '</td><td class="text-right">' + a.percentage + '%</td><td class="text-right">' + Utils.formatIDR(a.amount) + '</td></tr>');
        });
      });
      bodyHtml = rows.length === 0 ? '<div class="empty-state">Belum ada riwayat alokasi pemasukan.</div>'
        : '<div class="table-wrap"><table><thead><tr><th>Tanggal</th><th>Sumber</th><th>Kategori</th><th class="text-right">Persen</th><th class="text-right">Dialokasikan</th></tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
    } else if (currentReportTab === 'buy') {
      const list = summary.portfolio.buys.slice().reverse();
      bodyHtml = list.length === 0 ? '<div class="empty-state">Belum ada pembelian investasi.</div>'
        : '<div class="table-wrap"><table><thead><tr><th>Tanggal</th><th>Aset</th><th class="text-right">Unit</th><th class="text-right">Harga</th><th class="text-right">Biaya</th><th class="text-right">Total Modal</th></tr></thead><tbody>' +
          list.map(b => '<tr><td>' + Utils.formatDateID(b.date) + '</td><td><strong>' + Utils.escapeHTML(b.ticker) + '</strong></td><td class="text-right">' + Utils.formatNumber(b.units, 6) + '</td><td class="text-right">' + (b.isGlobal ? Utils.formatUSD(b.pricePerUnitOriginal) : Utils.formatIDR(b.pricePerUnit)) + '</td><td class="text-right">' + Utils.formatIDR(b.feeIDR) + '</td><td class="text-right">' + Utils.formatIDR(b.totalCostIDR) + '</td></tr>').join('') + '</tbody></table></div>';
    } else if (currentReportTab === 'sell') {
      const list = summary.portfolio.sales.slice().reverse();
      bodyHtml = list.length === 0 ? '<div class="empty-state">Belum ada penjualan investasi.</div>'
        : '<div class="table-wrap"><table><thead><tr><th>Tanggal</th><th>Aset</th><th class="text-right">Qty</th><th class="text-right">Modal Alokasi</th><th class="text-right">Hasil Bersih</th><th class="text-right">P/L</th></tr></thead><tbody>' +
          list.map(s => '<tr><td>' + Utils.formatDateID(s.date) + '</td><td><strong>' + Utils.escapeHTML(s.ticker) + '</strong></td><td class="text-right">' + Utils.formatNumber(s.unitsSold, 6) + '</td><td class="text-right">' + Utils.formatIDR(s.allocatedCostIDR) + '</td><td class="text-right">' + Utils.formatIDR(s.netProceedsIDR) + '</td><td class="text-right ' + (s.realizedPL_IDR >= 0 ? 'text-profit' : 'text-loss') + '">' + Utils.formatIDR(s.realizedPL_IDR, { showSign: true }) + ' (' + Utils.formatPercent(s.realizedPL_Pct, { showSign: true }) + ')</td></tr>').join('') + '</tbody></table></div>';
    } else {
      const ps = summary.portfolio.summary;
      bodyHtml =
        '<div class="grid-3" style="margin-bottom:0;">' +
          '<div class="kpi-card"><span class="kpi-label">Arus Kas Bersih (Masuk − Keluar)</span><div class="kpi-value ' + (summary.netCashflow >= 0 ? 'profit' : 'loss') + '">' + Utils.formatIDR(summary.netCashflow, { showSign: true }) + '</div></div>' +
          '<div class="kpi-card"><span class="kpi-label">Laba/Rugi Investasi Terealisasi</span><div class="kpi-value ' + (ps.totalRealizedPL_IDR >= 0 ? 'profit' : 'loss') + '">' + Utils.formatIDR(ps.totalRealizedPL_IDR, { showSign: true }) + '</div><span class="kpi-sub">Total hasil bersih: ' + Utils.formatIDR(ps.totalNetSalesIDR) + '</span></div>' +
          '<div class="kpi-card"><span class="kpi-label">Laba/Rugi Belum Terealisasi</span><div class="kpi-value ' + (ps.totalUnrealizedPL_IDR == null ? '' : (ps.totalUnrealizedPL_IDR >= 0 ? 'profit' : 'loss')) + '">' + (ps.totalUnrealizedPL_IDR != null ? Utils.formatIDR(ps.totalUnrealizedPL_IDR, { showSign: true }) : 'Belum tersedia') + '</div></div>' +
        '</div>';
    }

    const backupCard =
      '<div class="card" style="margin-top:20px;">' +
        '<div class="card-header"><h2 class="card-title">Backup &amp; Restore Data (JSON Lokal)</h2></div>' +
        '<p class="text-muted" style="margin-top:0;font-size:13px;">Simpan cadangan seluruh transaksi, kategori, investasi, tujuan, kartu penjualan, dan cache harga ke file JSON di perangkat Anda.</p>' +
        '<div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;">' +
          '<button class="btn btn-primary" id="btnBackupJson">Unduh Backup JSON</button>' +
          '<label class="btn" style="cursor:pointer;">Pulihkan dari JSON<input type="file" id="inputRestoreJson" accept=".json,application/json" class="hidden" /></label>' +
        '</div>' +
      '</div>';

    document.getElementById('appView').innerHTML =
      '<div class="card">' + tabsHtml + bodyHtml + '</div>' + backupCard;

    document.querySelectorAll('[data-rtab]').forEach(btn => {
      btn.addEventListener('click', () => {
        currentReportTab = btn.getAttribute('data-rtab');
        renderReports(summary);
      });
    });
    document.getElementById('btnExportCSV').addEventListener('click', () => {
      Exports.downloadCSVReport(summary, state);
      toast('Laporan CSV diunduh.', 'success');
    });
    document.getElementById('btnExportPDF').addEventListener('click', () => {
      Exports.downloadFinancialReportPDF(summary, state);
      toast('Laporan PDF diunduh.', 'success');
    });
    document.getElementById('btnBackupJson').addEventListener('click', () => {
      const jsonStr = Storage.buildBackupJSON(state);
      Exports.downloadTextFile(jsonStr, 'XIFINANCE-Backup-' + Utils.todayISO() + '.json', 'application/json');
      toast('File backup JSON berhasil diunduh.', 'success');
    });
    document.getElementById('inputRestoreJson').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          const check = Calc.validateBackupPayload(parsed);
          if (!check.ok) throw new Error(check.error);
          const s = check.summary;
          confirmDialog(
            'Konfirmasi Restore Backup',
            'Backup tervalidasi (' + s.transactionsCount + ' transaksi, ' + s.investmentsCount + ' investasi, ' + s.goalsCount + ' tujuan, ' + s.saleCardsCount + ' kartu). Memulihkan akan mengganti data saat ini di perangkat. Lanjutkan?',
            'Ya, Pulihkan Data',
            async () => {
              state = Storage.normalizeState(parsed);
              await persistAndRender();
              toast('Data berhasil dipulihkan dari backup JSON.', 'success');
            },
            false
          );
        } catch (err) {
          toast('Gagal membaca backup: ' + err.message, 'error');
        } finally {
          e.target.value = '';
        }
      };
      reader.readAsText(file);
    });
  }

  function renderSettings() {
    setHeader(
      'Pengaturan',
      'Atur persentase alokasi otomatis 6 kategori dan pengelolaan penyimpanan lokal.',
      ''
    );

    const rowsHtml = state.categories.map((c, idx) =>
      '<div class="alloc-setting-row">' +
        '<div><strong>' + Utils.escapeHTML(c.name) + '</strong><div class="alloc-desc text-muted" style="font-size:12px;">' + Utils.escapeHTML(c.description || '') + '</div></div>' +
        '<div><input class="input alloc-pct-input" data-idx="' + idx + '" type="number" min="0" max="100" step="0.5" value="' + c.percentage + '" /></div>' +
        '<div class="text-muted alloc-desc" style="font-size:12px;">%</div>' +
      '</div>'
    ).join('');

    const html =
      '<div class="card" style="margin-bottom:20px;">' +
        '<div class="card-header"><h2 class="card-title">Alokasi Otomatis Enam Kategori (Wajib 100%)</h2><span id="allocTotalBadge" class="badge badge-profit">Total: 100%</span></div>' +
        '<div class="notice">Perubahan persentase hanya berlaku untuk <strong>pemasukan berikutnya</strong>. Riwayat pemasukan dan alokasi lama tidak akan berubah.</div>' +
        rowsHtml +
        '<div style="display:flex;justify-content:flex-end;gap:10px;margin-top:18px;flex-wrap:wrap;">' +
          '<button class="btn" id="btnResetPctDefault">Kembalikan Default</button>' +
          '<button class="btn btn-primary" id="btnSaveAllocPct">Simpan Persentase</button>' +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-header"><h2 class="card-title">Penyimpanan &amp; Reset Lokal</h2></div>' +
        '<p class="text-muted" style="font-size:13px;">Mode penyimpanan saat ini: <strong style="color:var(--text);">' + Utils.escapeHTML(Storage.getStorageMode().toUpperCase()) + '</strong>. XIFINANCE tidak mengirim data keuangan pribadi Anda ke server mana pun.</p>' +
        '<p class="text-muted" style="font-size:12.5px;">Aplikasi ini adalah alat pencatatan dan pemantauan keuangan pribadi, bukan penasihat keuangan dan bukan platform untuk mengeksekusi transaksi broker.</p>' +
        '<button class="btn btn-danger" id="btnResetAllData" style="margin-top:8px;">Hapus Semua Data Lokal</button>' +
      '</div>';

    document.getElementById('appView').innerHTML = html;

    const inputs = Array.from(document.querySelectorAll('.alloc-pct-input'));
    const badge = document.getElementById('allocTotalBadge');
    const saveBtn = document.getElementById('btnSaveAllocPct');

    function updateTotalBadge() {
      const sum = inputs.reduce((s, el) => s + (Number(el.value) || 0), 0);
      const rounded = Math.round(sum * 10000) / 10000;
      const ok = Math.abs(rounded - 100) <= 1e-6;
      badge.textContent = 'Total: ' + rounded + '%';
      badge.className = 'badge ' + (ok ? 'badge-profit' : 'badge-loss');
      saveBtn.disabled = !ok;
    }
    inputs.forEach(el => el.addEventListener('input', updateTotalBadge));
    updateTotalBadge();

    document.getElementById('btnResetPctDefault').addEventListener('click', () => {
      Constants.DEFAULT_CATEGORIES.forEach((c, idx) => {
        if (inputs[idx]) inputs[idx].value = c.percentage;
      });
      updateTotalBadge();
    });

    saveBtn.addEventListener('click', () => {
      const candidate = state.categories.map((c, idx) => Object.assign({}, c, {
        percentage: Number(inputs[idx].value)
      }));
      const check = Calc.validateCategoryPercentages(candidate);
      if (!check.ok) {
        toast(check.error, 'error');
        return;
      }
      confirmDialog(
        'Simpan Persentase Baru?',
        'Perubahan alokasi ini hanya berlaku untuk pemasukan berikutnya. Transaksi lama tetap menggunakan persentase saat dicatat.',
        'Simpan Perubahan',
        async () => {
          state.categories = candidate;
          await persistAndRender();
          toast('Persentase alokasi 6 kategori berhasil diperbarui.', 'success');
        },
        false
      );
    });

    document.getElementById('btnResetAllData').addEventListener('click', () => {
      confirmDialog(
        'Hapus Seluruh Data Lokal?',
        'Tindakan ini akan menghapus seluruh transaksi, investasi, tujuan, dan kartu penjualan di perangkat ini. Pastikan Anda sudah mengunduh Backup JSON terlebih dahulu.',
        'Hapus Permanen',
        async () => {
          state = Utils.deepClone(Constants.DEFAULT_STATE);
          await persistAndRender();
          toast('Seluruh data lokal telah direset.', 'info');
        },
        true
      );
    });
  }

  function render() {
    if (!state) return;
    const summary = Calc.computeFinancialSummary(state);
    switch (currentRoute) {
      case 'dashboard': renderDashboard(summary); break;
      case 'cashflow': renderCashflow(summary); break;
      case 'investments': renderInvestments(summary); break;
      case 'goals': renderGoals(summary); break;
      case 'market': renderMarket(summary); break;
      case 'reports': renderReports(summary); break;
      case 'settings': renderSettings(); break;
      default: renderDashboard(summary);
    }
  }

  // ==================== PWA & Lifecycle ====================

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  function setupPWAInstall() {
    const btn = document.getElementById('installPwaBtn');
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      if (btn) btn.classList.remove('hidden');
    });
    if (btn) {
      btn.addEventListener('click', async () => {
        if (!deferredInstallPrompt) return;
        deferredInstallPrompt.prompt();
        await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;
        btn.classList.add('hidden');
      });
    }
  }

  function startMarketAutoRefresh() {
    if (marketTimerId) clearInterval(marketTimerId);
    // Pembaruan setiap 60 menit hanya saat aplikasi terbuka dan online
    marketTimerId = setInterval(async () => {
      if (navigator.onLine && state) {
        const res = await Market.refreshMarketPrices(state.marketCache, false);
        if (res.updated) {
          await persistAndRender();
        }
      }
    }, Constants.MARKET_REFRESH_INTERVAL_MS);

    document.addEventListener('visibilitychange', async () => {
      if (document.visibilityState === 'visible' && navigator.onLine && state) {
        const res = await Market.refreshMarketPrices(state.marketCache, false);
        if (res.updated) {
          await persistAndRender();
        }
      }
    });
  }

  async function init() {
    const loaded = await Storage.loadState();
    state = loaded.state;
    updateStorageStatus(loaded.mode);

    document.querySelectorAll('[data-route]').forEach(btn => {
      btn.addEventListener('click', () => navigate(btn.getAttribute('data-route')));
    });

    window.addEventListener('online', () => updateStorageStatus(Storage.getStorageMode()));
    window.addEventListener('offline', () => updateStorageStatus(Storage.getStorageMode()));

    render();
    registerServiceWorker();
    setupPWAInstall();
    startMarketAutoRefresh();

    // Periksa harga kurs terbaru saat dibuka (jika cache sudah > 60 menit)
    if (navigator.onLine && Market.isCacheStale(state.marketCache.lastCheckAt)) {
      Market.refreshMarketPrices(state.marketCache, false).then(async (res) => {
        if (res.updated) {
          await persistAndRender();
        }
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
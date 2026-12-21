/**
 * XIFINANCE — Mesin Perhitungan Keuangan & Investasi (Pure Functions)
 *
 * Aturan utama:
 * 1. Total persentase 6 kategori wajib tepat 100%.
 * 2. Alokasi pemasukan menggunakan metode Largest Remainder (Hamilton)
 *    sehingga jumlah seluruh alokasi integer Rupiah === nominal pemasukan.
 * 3. Perubahan persentase hanya berlaku untuk pemasukan berikutnya.
 * 4. Tidak ada penghitungan ganda antara saldo kas kategori, tabungan tujuan,
 *    dan aset investasi.
 * 5. Penjualan investasi menggunakan metode Weighted Average Cost (WAC)
 *    secara kronologis tanpa menghapus riwayat pembelian.
 */
(function (root) {
  'use strict';

  const Utils = (typeof module !== 'undefined' && module.exports)
    ? require('./utils.js')
    : root.XIF.Utils;
  const Constants = (typeof module !== 'undefined' && module.exports)
    ? require('./constants.js')
    : root.XIF.Constants;

  /**
   * Validasi persentase 6 kategori keuangan.
   * Mendukung bilangan bulat maupun desimal kecil (toleransi floating-point 1e-6).
   */
  function validateCategoryPercentages(categories) {
    if (!Array.isArray(categories) || categories.length !== 6) {
      return { ok: false, total: 0, error: 'Sistem wajib memiliki tepat 6 kategori keuangan.' };
    }
    let total = 0;
    for (let i = 0; i < categories.length; i++) {
      const pct = Number(categories[i].percentage);
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
        return {
          ok: false,
          total: 0,
          error: 'Persentase untuk "' + (categories[i].name || ('Kategori ' + (i + 1))) + '" harus berada di antara 0% dan 100%.'
        };
      }
      total += pct;
    }
    const roundedTotal = Math.round(total * 10000) / 10000;
    if (Math.abs(roundedTotal - 100) > 1e-6) {
      return {
        ok: false,
        total: roundedTotal,
        error: 'Total persentase seluruh kategori wajib tepat 100% (saat ini ' + roundedTotal + '%).'
      };
    }
    return { ok: true, total: 100 };
  }

  /**
   * Bagi nominal pemasukan (integer IDR) ke 6 kategori dengan metode Largest Remainder.
   * Menjamin: sum(allocations.map(a => a.amount)) === incomeAmount EXACTLY.
   */
  function allocateIncome(incomeAmount, categories) {
    const amount = Utils.roundIDR(incomeAmount);
    if (amount <= 0) {
      throw new Error('Nominal pemasukan harus lebih besar dari Rp0.');
    }
    const valid = validateCategoryPercentages(categories);
    if (!valid.ok) {
      throw new Error(valid.error);
    }

    const working = categories.map((cat, index) => {
      const pct = Number(cat.percentage);
      const exact = (amount * pct) / 100;
      const floored = Math.floor(exact);
      const remainder = exact - floored;
      return {
        index,
        categoryId: cat.id,
        categoryName: cat.name,
        percentage: pct,
        amount: floored,
        remainder
      };
    });

    const sumFloored = working.reduce((s, item) => s + item.amount, 0);
    let leftover = amount - sumFloored;

    // Urutkan berdasarkan sisa terbesar; jika sama, pertahankan urutan asli
    const sortedIndices = working
      .map((item, i) => ({ i, remainder: item.remainder, index: item.index }))
      .sort((a, b) => {
        if (Math.abs(b.remainder - a.remainder) > 1e-12) {
          return b.remainder - a.remainder;
        }
        return a.index - b.index;
      });

    for (let k = 0; k < leftover; k++) {
      const targetIdx = sortedIndices[k % sortedIndices.length].i;
      working[targetIdx].amount += 1;
    }

    // Double-check invariant
    const finalSum = working.reduce((s, item) => s + item.amount, 0);
    if (finalSum !== amount) {
      throw new Error('Kesalahan internal pembulatan alokasi: total tidak sama dengan pemasukan.');
    }

    return working.map(w => ({
      categoryId: w.categoryId,
      categoryName: w.categoryName,
      percentage: w.percentage,
      amount: w.amount
    }));
  }

  /**
   * Urutkan transaksi secara kronologis (tanggal lalu createdAt lalu index).
   */
  function sortChronological(list) {
    return list
      .map((item, idx) => ({ item, idx }))
      .sort((a, b) => {
        const da = String(a.item.date || '');
        const db = String(b.item.date || '');
        if (da !== db) return da < db ? -1 : 1;
        const ca = String(a.item.createdAt || '');
        const cb = String(b.item.createdAt || '');
        if (ca !== cb) return ca < cb ? -1 : 1;
        return a.idx - b.idx;
      })
      .map(x => x.item);
  }

  /**
   * Hitung ulang seluruh posisi investasi (Weighted Average Cost),
   * keuntungan/kerugian terealisasi, serta valuasi pasar & unrealized P&L
   * tanpa menghapus riwayat pembelian.
   */
  function computeInvestmentPortfolio(investments, marketCache) {
    const sorted = sortChronological(Array.isArray(investments) ? investments : []);
    const holdingsMap = {};
    const enrichedSales = [];
    const enrichedBuys = [];

    let totalRealizedPL_IDR = 0;
    let totalBuyCapital_IDR = 0;
    let totalGrossSales_IDR = 0;
    let totalNetSales_IDR = 0;
    let totalSellFees_IDR = 0;
    let totalBuyFees_IDR = 0;

    for (const tx of sorted) {
      const typeInfo = Constants.ASSET_TYPE_MAP[tx.assetType] || {
        id: tx.assetType,
        label: tx.assetType,
        unit: 'unit',
        currency: 'IDR',
        global: false
      };
      const isGlobal = Boolean(typeInfo.global);
      const key = Utils.holdingKey(tx.assetType, tx.ticker);

      if (!holdingsMap[key]) {
        holdingsMap[key] = {
          key,
          assetType: tx.assetType,
          assetTypeLabel: typeInfo.label,
          unitLabel: typeInfo.unit,
          currency: typeInfo.currency,
          isGlobal,
          name: tx.assetName || tx.ticker,
          ticker: Utils.normalizeTicker(tx.ticker),
          remainingUnits: 0,
          remainingCostIDR: 0,
          remainingCostUSD: 0,
          avgCostIDR: 0,
          avgCostUSD: 0,
          totalBoughtUnits: 0,
          totalSoldUnits: 0,
          realizedPL_IDR: 0,
          realizedPL_USD: 0,
          buyCount: 0,
          sellCount: 0,
          lastTxDate: tx.date
        };
      }

      const h = holdingsMap[key];
      if (tx.assetName) h.name = tx.assetName;
      h.lastTxDate = tx.date;

      const units = Number(tx.units) || 0;
      const fxRate = isGlobal ? (Number(tx.fxRateAtTx) || 0) : 1;

      if (tx.action === 'buy') {
        let grossIDR, feeIDR, totalCostIDR;
        let grossUSD = 0, feeUSD = 0, totalCostUSD = 0;

        if (isGlobal) {
          const priceUSD = Number(tx.pricePerUnitOriginal != null ? tx.pricePerUnitOriginal : tx.pricePerUnit) || 0;
          feeUSD = Number(tx.feeOriginal != null ? tx.feeOriginal : tx.fee) || 0;
          grossUSD = units * priceUSD;
          totalCostUSD = grossUSD + feeUSD;
          grossIDR = Utils.roundIDR(grossUSD * fxRate);
          feeIDR = Utils.roundIDR(feeUSD * fxRate);
          totalCostIDR = grossIDR + feeIDR;
        } else {
          const priceIDR = Number(tx.pricePerUnit) || 0;
          feeIDR = Utils.roundIDR(tx.fee || 0);
          grossIDR = Utils.roundIDR(units * priceIDR);
          totalCostIDR = grossIDR + feeIDR;
        }

        h.remainingUnits += units;
        h.remainingCostIDR += totalCostIDR;
        h.totalBoughtUnits += units;
        h.buyCount += 1;
        h.avgCostIDR = h.remainingUnits > 0 ? h.remainingCostIDR / h.remainingUnits : 0;

        if (isGlobal) {
          h.remainingCostUSD += totalCostUSD;
          h.avgCostUSD = h.remainingUnits > 0 ? h.remainingCostUSD / h.remainingUnits : 0;
        }

        totalBuyCapital_IDR += totalCostIDR;
        totalBuyFees_IDR += feeIDR;

        enrichedBuys.push(Object.assign({}, tx, {
          isGlobal,
          grossIDR,
          feeIDR,
          totalCostIDR,
          grossUSD,
          feeUSD,
          totalCostUSD,
          avgCostAfterIDR: h.avgCostIDR,
          avgCostAfterUSD: h.avgCostUSD
        }));
      } else if (tx.action === 'sell') {
        const EPS = 1e-9;
        const sellQty = Math.min(units, h.remainingUnits > 0 ? h.remainingUnits : units);
        const isFullSale = Math.abs(h.remainingUnits - sellQty) <= EPS;

        const avgCostAtSaleIDR = h.remainingUnits > 0 ? (h.remainingCostIDR / h.remainingUnits) : 0;
        const avgCostAtSaleUSD = h.remainingUnits > 0 ? (h.remainingCostUSD / h.remainingUnits) : 0;

        // Jika penjualan seluruh sisa, pakai sisa modal eksak agar bebas selisih pembulatan
        const allocatedCostIDR = isFullSale
          ? Utils.roundIDR(h.remainingCostIDR)
          : Utils.roundIDR(avgCostAtSaleIDR * sellQty);
        const allocatedCostUSD = isGlobal
          ? (isFullSale ? h.remainingCostUSD : avgCostAtSaleUSD * sellQty)
          : 0;

        let grossSaleIDR, feeIDR, netProceedsIDR;
        let grossSaleUSD = 0, feeUSD = 0, netProceedsUSD = 0;

        if (isGlobal) {
          const sellPriceUSD = Number(tx.pricePerUnitOriginal != null ? tx.pricePerUnitOriginal : tx.pricePerUnit) || 0;
          feeUSD = Number(tx.feeOriginal != null ? tx.feeOriginal : tx.fee) || 0;
          grossSaleUSD = sellQty * sellPriceUSD;
          netProceedsUSD = grossSaleUSD - feeUSD;
          grossSaleIDR = Utils.roundIDR(grossSaleUSD * fxRate);
          feeIDR = Utils.roundIDR(feeUSD * fxRate);
          netProceedsIDR = grossSaleIDR - feeIDR;
        } else {
          const sellPriceIDR = Number(tx.pricePerUnit) || 0;
          feeIDR = Utils.roundIDR(tx.fee || 0);
          grossSaleIDR = Utils.roundIDR(sellQty * sellPriceIDR);
          netProceedsIDR = grossSaleIDR - feeIDR;
        }

        const realizedPL_IDR = netProceedsIDR - allocatedCostIDR;
        const realizedPL_Pct = allocatedCostIDR > 0 ? (realizedPL_IDR / allocatedCostIDR) * 100 : 0;
        const realizedPL_USD = isGlobal ? (netProceedsUSD - allocatedCostUSD) : 0;

        h.remainingUnits = isFullSale ? 0 : Math.max(0, h.remainingUnits - sellQty);
        h.remainingCostIDR = isFullSale ? 0 : Math.max(0, h.remainingCostIDR - allocatedCostIDR);
        h.remainingCostUSD = isGlobal ? (isFullSale ? 0 : Math.max(0, h.remainingCostUSD - allocatedCostUSD)) : 0;
        h.avgCostIDR = h.remainingUnits > 0 ? h.remainingCostIDR / h.remainingUnits : 0;
        h.avgCostUSD = isGlobal && h.remainingUnits > 0 ? h.remainingCostUSD / h.remainingUnits : 0;
        h.totalSoldUnits += sellQty;
        h.realizedPL_IDR += realizedPL_IDR;
        h.realizedPL_USD += realizedPL_USD;
        h.sellCount += 1;

        totalRealizedPL_IDR += realizedPL_IDR;
        totalGrossSales_IDR += grossSaleIDR;
        totalNetSales_IDR += netProceedsIDR;
        totalSellFees_IDR += feeIDR;

        enrichedSales.push(Object.assign({}, tx, {
          isGlobal,
          unitsSold: sellQty,
          avgCostAtSaleIDR,
          avgCostAtSaleUSD,
          allocatedCostIDR,
          allocatedCostUSD,
          grossSaleIDR,
          grossSaleUSD,
          feeIDR,
          feeUSD,
          netProceedsIDR,
          netProceedsUSD,
          realizedPL_IDR,
          realizedPL_USD,
          realizedPL_Pct,
          remainingUnitsAfter: h.remainingUnits
        }));
      }
    }

    // Valuasi pasar hanya jika harga referensi nyata tersedia (tanpa harga palsu)
    const latestFx = (marketCache && marketCache.usdIdr && Number(marketCache.usdIdr.rate) > 0)
      ? Number(marketCache.usdIdr.rate)
      : null;
    const priceMap = (marketCache && marketCache.prices) ? marketCache.prices : {};

    let totalActiveCostIDR = 0;
    let totalValuedMarketValueIDR = 0;
    let totalValuedCostIDR = 0;
    let totalUnrealizedPL_IDR = 0;
    let unvaluedHoldingsCount = 0;

    const holdings = Object.values(holdingsMap).map(h => {
      const active = h.remainingUnits > 1e-9;
      if (active) {
        totalActiveCostIDR += Utils.roundIDR(h.remainingCostIDR);
      }

      // Cari harga referensi berdasarkan ticker spesifik atau simbol pasar (XAU/XAG)
      let priceEntry = priceMap[h.ticker] || null;
      if (!priceEntry && h.assetType === 'emas' && priceMap.XAU && latestFx) {
        const pricePerGramIDR = (Number(priceMap.XAU.price) / Constants.TROY_OZ_TO_GRAM) * latestFx;
        priceEntry = {
          price: Utils.roundIDR(pricePerGramIDR),
          currency: 'IDR',
          unit: 'per gram (turunan XAU)',
          status: priceMap.XAU.status,
          source: priceMap.XAU.source + ' + USD/IDR',
          updatedAt: priceMap.XAU.updatedAt
        };
      }
      if (!priceEntry && h.assetType === 'perak' && priceMap.XAG && latestFx) {
        const pricePerGramIDR = (Number(priceMap.XAG.price) / Constants.TROY_OZ_TO_GRAM) * latestFx;
        priceEntry = {
          price: Utils.roundIDR(pricePerGramIDR),
          currency: 'IDR',
          unit: 'per gram (turunan XAG)',
          status: priceMap.XAG.status,
          source: priceMap.XAG.source + ' + USD/IDR',
          updatedAt: priceMap.XAG.updatedAt
        };
      }

      let marketPriceIDR = null;
      let marketPriceOriginal = null;
      let marketValueIDR = null;
      let unrealizedPL_IDR = null;
      let unrealizedPL_Pct = null;
      let marketStatus = 'unavailable';
      let marketUpdatedAt = null;
      let marketSource = null;

      if (active && priceEntry && Number(priceEntry.price) > 0) {
        marketStatus = priceEntry.status || 'cached';
        marketUpdatedAt = priceEntry.updatedAt || null;
        marketSource = priceEntry.source || null;

        if (h.isGlobal) {
          if (priceEntry.currency === 'USD' && latestFx) {
            marketPriceOriginal = Number(priceEntry.price);
            marketPriceIDR = marketPriceOriginal * latestFx;
            marketValueIDR = Utils.roundIDR(h.remainingUnits * marketPriceIDR);
          } else if (priceEntry.currency === 'IDR') {
            marketPriceIDR = Number(priceEntry.price);
            marketValueIDR = Utils.roundIDR(h.remainingUnits * marketPriceIDR);
          }
        } else {
          if (priceEntry.currency === 'IDR') {
            marketPriceIDR = Number(priceEntry.price);
            marketValueIDR = Utils.roundIDR(h.remainingUnits * marketPriceIDR);
          } else if (priceEntry.currency === 'USD' && latestFx) {
            marketPriceOriginal = Number(priceEntry.price);
            marketPriceIDR = marketPriceOriginal * latestFx;
            marketValueIDR = Utils.roundIDR(h.remainingUnits * marketPriceIDR);
          }
        }

        if (marketValueIDR != null) {
          unrealizedPL_IDR = marketValueIDR - Utils.roundIDR(h.remainingCostIDR);
          unrealizedPL_Pct = h.remainingCostIDR > 0 ? (unrealizedPL_IDR / h.remainingCostIDR) * 100 : 0;
          totalValuedMarketValueIDR += marketValueIDR;
          totalValuedCostIDR += Utils.roundIDR(h.remainingCostIDR);
          totalUnrealizedPL_IDR += unrealizedPL_IDR;
        } else {
          unvaluedHoldingsCount += 1;
        }
      } else if (active) {
        unvaluedHoldingsCount += 1;
      }

      return Object.assign({}, h, {
        active,
        remainingCostIDR: Utils.roundIDR(h.remainingCostIDR),
        realizedPL_IDR: Utils.roundIDR(h.realizedPL_IDR),
        marketPriceIDR,
        marketPriceOriginal,
        marketValueIDR,
        unrealizedPL_IDR,
        unrealizedPL_Pct,
        marketStatus,
        marketUpdatedAt,
        marketSource
      });
    });

    const activeHoldings = holdings.filter(h => h.active);
    const hasAnyValuation = activeHoldings.length > 0 && unvaluedHoldingsCount < activeHoldings.length;
    const isFullValuation = activeHoldings.length > 0 && unvaluedHoldingsCount === 0;

    return {
      holdings,
      activeHoldings,
      buys: enrichedBuys,
      sales: enrichedSales,
      summary: {
        totalActiveCostIDR,
        totalBuyCapitalIDR: totalBuyCapital_IDR,
        totalBuyFeesIDR: totalBuyFees_IDR,
        totalGrossSalesIDR: totalGrossSales_IDR,
        totalNetSalesIDR: totalNetSales_IDR,
        totalSellFeesIDR: totalSellFees_IDR,
        totalRealizedPL_IDR: Utils.roundIDR(totalRealizedPL_IDR),
        totalValuedMarketValueIDR: hasAnyValuation ? totalValuedMarketValueIDR : null,
        totalValuedCostIDR: totalValuedCostIDR,
        totalUnrealizedPL_IDR: hasAnyValuation ? totalUnrealizedPL_IDR : null,
        totalUnrealizedPL_Pct: (hasAnyValuation && totalValuedCostIDR > 0)
          ? (totalUnrealizedPL_IDR / totalValuedCostIDR) * 100
          : null,
        activeCount: activeHoldings.length,
        unvaluedHoldingsCount,
        isFullValuation,
        hasAnyValuation
      }
    };
  }

  /**
   * Hitung saldo tiap kategori, tujuan tabungan, dan ringkasan dashboard
   * secara konsisten tanpa penghitungan ganda.
   */
  function computeFinancialSummary(state) {
    const categories = state.categories || Constants.DEFAULT_CATEGORIES;
    const transactions = Array.isArray(state.transactions) ? state.transactions : [];
    const goals = Array.isArray(state.goals) ? state.goals : [];
    const portfolio = computeInvestmentPortfolio(state.investments, state.marketCache);

    const catBalances = {};
    const catStats = {};
    categories.forEach(c => {
      catBalances[c.id] = 0;
      catStats[c.id] = {
        id: c.id,
        name: c.name,
        percentage: c.percentage,
        color: c.color,
        allocatedIn: 0,
        expenseOut: 0,
        transferIn: 0,
        transferOut: 0,
        investBuyOut: 0,
        investSellIn: 0,
        goalDeposited: 0,
        goalWithdrawn: 0,
        balance: 0
      };
    });

    const goalBalances = {};
    const goalHistory = {};
    goals.forEach(g => {
      goalBalances[g.id] = 0;
      goalHistory[g.id] = [];
    });

    let totalIncome = 0;
    let totalExpense = 0;

    for (const tx of transactions) {
      const amount = Utils.roundIDR(tx.amount || 0);
      if (tx.type === 'income') {
        totalIncome += amount;
        if (Array.isArray(tx.allocations)) {
          tx.allocations.forEach(a => {
            const aAmt = Utils.roundIDR(a.amount || 0);
            if (catBalances[a.categoryId] !== undefined) {
              catBalances[a.categoryId] += aAmt;
              catStats[a.categoryId].allocatedIn += aAmt;
            }
          });
        }
      } else if (tx.type === 'expense') {
        totalExpense += amount;
        if (catBalances[tx.categoryId] !== undefined) {
          catBalances[tx.categoryId] -= amount;
          catStats[tx.categoryId].expenseOut += amount;
        }
      } else if (tx.type === 'transfer') {
        if (catBalances[tx.fromCategoryId] !== undefined) {
          catBalances[tx.fromCategoryId] -= amount;
          catStats[tx.fromCategoryId].transferOut += amount;
        }
        if (catBalances[tx.toCategoryId] !== undefined) {
          catBalances[tx.toCategoryId] += amount;
          catStats[tx.toCategoryId].transferIn += amount;
        }
      } else if (tx.type === 'goal_contribution') {
        // Memindahkan dana dari kas bebas kategori ke saldo tujuan tabungan
        if (catBalances[tx.fromCategoryId] !== undefined) {
          catBalances[tx.fromCategoryId] -= amount;
          catStats[tx.fromCategoryId].goalDeposited += amount;
        }
        if (goalBalances[tx.goalId] !== undefined) {
          goalBalances[tx.goalId] += amount;
          goalHistory[tx.goalId].push({
            id: tx.id,
            date: tx.date,
            type: 'deposit',
            amount,
            fromCategoryId: tx.fromCategoryId,
            note: tx.note || 'Penambahan dana'
          });
        }
      } else if (tx.type === 'goal_withdraw') {
        // Mengembalikan dana dari tujuan ke kas kategori
        if (goalBalances[tx.goalId] !== undefined) {
          goalBalances[tx.goalId] -= amount;
          goalHistory[tx.goalId].push({
            id: tx.id,
            date: tx.date,
            type: 'withdraw',
            amount,
            toCategoryId: tx.toCategoryId,
            note: tx.note || 'Penarikan ke kas kategori'
          });
        }
        if (catBalances[tx.toCategoryId] !== undefined) {
          catBalances[tx.toCategoryId] += amount;
          catStats[tx.toCategoryId].goalWithdrawn += amount;
        }
      }
    }

    // Dampak investasi terhadap kas kategori (mencegah penghitungan ganda)
    portfolio.buys.forEach(buy => {
      const catId = buy.fundingCategoryId || 'investasi';
      if (catBalances[catId] !== undefined) {
        catBalances[catId] -= buy.totalCostIDR;
        catStats[catId].investBuyOut += buy.totalCostIDR;
      }
    });

    portfolio.sales.forEach(sale => {
      const catId = sale.destinationCategoryId || 'investasi';
      if (catBalances[catId] !== undefined) {
        catBalances[catId] += sale.netProceedsIDR;
        catStats[catId].investSellIn += sale.netProceedsIDR;
      }
    });

    let totalAvailableCash = 0;
    const categoryList = categories.map(c => {
      const bal = Utils.roundIDR(catBalances[c.id]);
      catStats[c.id].balance = bal;
      totalAvailableCash += bal;
      return catStats[c.id];
    });

    let totalGoalSaved = 0;
    const enrichedGoals = goals.map(g => {
      const saved = Utils.roundIDR(goalBalances[g.id] || 0);
      const target = Utils.roundIDR(g.targetAmount || 0);
      const remaining = Math.max(0, target - saved);
      const progressPct = target > 0 ? Math.min(100, (saved / target) * 100) : 0;
      totalGoalSaved += saved;
      return Object.assign({}, g, {
        savedAmount: saved,
        targetAmount: target,
        remainingAmount: remaining,
        progressPct,
        rawProgressPct: target > 0 ? (saved / target) * 100 : 0,
        history: (goalHistory[g.id] || []).slice().sort((a, b) => (a.date < b.date ? 1 : -1))
      });
    });

    const totalCash = totalAvailableCash + totalGoalSaved;

    // Aktivitas terbaru gabungan (keuangan + investasi)
    const activity = [];
    transactions.forEach(tx => {
      activity.push({
        kind: 'cash',
        subType: tx.type,
        id: tx.id,
        date: tx.date,
        createdAt: tx.createdAt || tx.date,
        title: tx.title || tx.note || tx.type,
        amount: Utils.roundIDR(tx.amount || 0),
        categoryId: tx.categoryId || tx.fromCategoryId || null
      });
    });
    portfolio.buys.forEach(b => {
      activity.push({
        kind: 'invest',
        subType: 'buy',
        id: b.id,
        date: b.date,
        createdAt: b.createdAt || b.date,
        title: 'Beli ' + b.ticker + ' (' + Utils.formatNumber(b.units) + ')',
        amount: b.totalCostIDR,
        categoryId: b.fundingCategoryId || 'investasi'
      });
    });
    portfolio.sales.forEach(s => {
      activity.push({
        kind: 'invest',
        subType: 'sell',
        id: s.id,
        date: s.date,
        createdAt: s.createdAt || s.date,
        title: 'Jual ' + s.ticker + ' (' + Utils.formatNumber(s.unitsSold) + ')',
        amount: s.netProceedsIDR,
        realizedPL: s.realizedPL_IDR,
        categoryId: s.destinationCategoryId || 'investasi'
      });
    });
    activity.sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
      return 0;
    });

    return {
      totalCash,
      totalAvailableCash,
      totalGoalSaved,
      totalIncome,
      totalExpense,
      netCashflow: totalIncome - totalExpense,
      categories: categoryList,
      categoryBalanceMap: catBalances,
      goals: enrichedGoals,
      portfolio,
      recentActivity: activity.slice(0, 12),
      allActivity: activity
    };
  }

  /**
   * Validasi file backup JSON sebelum restore.
   */
  function validateBackupPayload(data) {
    if (!data || typeof data !== 'object') {
      return { ok: false, error: 'Format file backup tidak valid (bukan objek JSON).' };
    }
    if (!Array.isArray(data.categories)) {
      return { ok: false, error: 'Backup tidak memiliki data kategori.' };
    }
    const catCheck = validateCategoryPercentages(data.categories);
    if (!catCheck.ok) {
      return { ok: false, error: 'Kategori pada backup tidak valid: ' + catCheck.error };
    }
    if (!Array.isArray(data.transactions) || !Array.isArray(data.investments) || !Array.isArray(data.goals)) {
      return { ok: false, error: 'Struktur transaksi, investasi, atau tujuan tidak lengkap.' };
    }
    return {
      ok: true,
      summary: {
        schemaVersion: data.schemaVersion || 1,
        exportedAt: data.exportedAt || null,
        transactionsCount: data.transactions.length,
        investmentsCount: data.investments.length,
        goalsCount: data.goals.length,
        saleCardsCount: Array.isArray(data.saleCards) ? data.saleCards.length : 0
      }
    };
  }

  const exportsObj = {
    validateCategoryPercentages,
    allocateIncome,
    sortChronological,
    computeInvestmentPortfolio,
    computeFinancialSummary,
    validateBackupPayload
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObj;
  } else {
    root.XIF = root.XIF || {};
    root.XIF.Calc = exportsObj;
  }
})(typeof window !== 'undefined' ? window : globalThis);
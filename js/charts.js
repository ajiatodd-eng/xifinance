/**
 * XIFINANCE — Komponen Grafik SVG Ringan & Responsif
 */
(function (root) {
  'use strict';

  const Utils = root.XIF.Utils;

  function renderCategoryDonutSVG(categories) {
    const items = categories.filter(c => c.balance > 0);
    const total = items.reduce((s, c) => s + c.balance, 0);
    const size = 210;
    const stroke = 28;
    const r = (size - stroke) / 2;
    const cx = size / 2;
    const cy = size / 2;
    const circ = 2 * Math.PI * r;

    if (total <= 0) {
      return '<svg viewBox="0 0 ' + size + ' ' + size + '" class="chart-donut" role="img" aria-label="Belum ada saldo">' +
        '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="rgba(143,163,155,0.2)" stroke-width="' + stroke + '"/>' +
        '<text x="' + cx + '" y="' + (cy - 4) + '" text-anchor="middle" fill="#8FA39B" font-size="13">Belum ada saldo</text>' +
        '<text x="' + cx + '" y="' + (cy + 16) + '" text-anchor="middle" fill="#D8C28A" font-size="15" font-weight="600">Rp0</text>' +
        '</svg>';
    }

    let offset = 0;
    const slices = items.map(item => {
      const pct = item.balance / total;
      const len = pct * circ;
      const seg = '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none"' +
        ' stroke="' + Utils.escapeHTML(item.color) + '" stroke-width="' + stroke + '"' +
        ' stroke-dasharray="' + len.toFixed(2) + ' ' + circ.toFixed(2) + '"' +
        ' stroke-dashoffset="' + (-offset).toFixed(2) + '"' +
        ' transform="rotate(-90 ' + cx + ' ' + cy + ')">' +
        '<title>' + Utils.escapeHTML(item.name) + ': ' + Utils.formatIDR(item.balance) + ' (' + (pct * 100).toFixed(1) + '%)</title>' +
        '</circle>';
      offset += len;
      return seg;
    }).join('');

    return '<svg viewBox="0 0 ' + size + ' ' + size + '" class="chart-donut" role="img" aria-label="Distribusi saldo kategori">' +
      '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="rgba(143,163,155,0.12)" stroke-width="' + stroke + '"/>' +
      slices +
      '<text x="' + cx + '" y="' + (cy - 8) + '" text-anchor="middle" fill="#8FA39B" font-size="12">Saldo Bebas</text>' +
      '<text x="' + cx + '" y="' + (cy + 14) + '" text-anchor="middle" fill="#F2EEE3" font-size="14" font-weight="700">' + Utils.escapeHTML(compactIDR(total)) + '</text>' +
      '</svg>';
  }

  function compactIDR(val) {
    const abs = Math.abs(val);
    if (abs >= 1e9) return 'Rp' + (val / 1e9).toFixed(1).replace('.', ',') + ' M';
    if (abs >= 1e6) return 'Rp' + (val / 1e6).toFixed(1).replace('.', ',') + ' jt';
    if (abs >= 1e3) return 'Rp' + Math.round(val / 1e3) + ' rb';
    return Utils.formatIDR(val);
  }

  function renderIncomeExpenseBarsSVG(totalIncome, totalExpense, totalInvestCost) {
    const maxVal = Math.max(1, totalIncome, totalExpense, totalInvestCost);
    const bars = [
      { label: 'Pemasukan', val: totalIncome, color: '#58C496' },
      { label: 'Pengeluaran', val: totalExpense, color: '#E07A6F' },
      { label: 'Modal Investasi', val: totalInvestCost, color: '#D8C28A' }
    ];
    const rows = bars.map(b => {
      const pct = Math.max(0, Math.min(100, (b.val / maxVal) * 100));
      return '<div class="bar-row">' +
        '<div class="bar-meta"><span>' + Utils.escapeHTML(b.label) + '</span><strong>' + Utils.formatIDR(b.val) + '</strong></div>' +
        '<div class="bar-track"><div class="bar-fill" style="width:' + pct.toFixed(1) + '%;background:' + b.color + '"></div></div>' +
        '</div>';
    }).join('');
    return '<div class="bar-chart">' + rows + '</div>';
  }

  root.XIF = root.XIF || {};
  root.XIF.Charts = {
    renderCategoryDonutSVG,
    renderIncomeExpenseBarsSVG,
    compactIDR
  };
})(window);
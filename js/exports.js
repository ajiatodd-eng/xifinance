/**
 * XIFINANCE — Ekspor CSV, PNG (Kartu Penjualan), dan PDF (Pure JS Offline)
 * Seluruh proses ekspor berjalan 100% lokal di browser tanpa library eksternal.
 */
(function (root) {
  'use strict';

  const Utils = root.XIF.Utils;

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 1000);
  }

  function downloadTextFile(text, filename, mimeType) {
    const bom = (mimeType && mimeType.indexOf('csv') >= 0) ? '\uFEFF' : '';
    const blob = new Blob([bom + text], { type: mimeType || 'text/plain;charset=utf-8' });
    triggerDownload(blob, filename);
  }

  /**
   * Buat file PDF valid (1 halaman atau multi-halaman) dari array JPEG data URL
   * tanpa dependensi eksternal — bekerja 100% offline.
   */
  function dataURLToUint8Array(dataUrl) {
    const base64 = dataUrl.split(',')[1];
    const binary = atob(base64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  function buildPdfFromJpegs(pages) {
    // pages: [{ dataUrl, widthPx, heightPx, pageW, pageH }]
    // Standard PDF point sizes: A4 = 595 x 842 pt
    const enc = new TextEncoder();
    const chunks = [];
    let offset = 0;
    const offsets = [0]; // index 0 unused

    function pushBytes(arr) {
      chunks.push(arr);
      offset += arr.length;
    }
    function pushStr(str) {
      pushBytes(enc.encode(str));
    }

    pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

    // Object numbering:
    // 1 = Catalog, 2 = Pages
    // Per page i: imgObj = 3 + i*3, contentObj = 4 + i*3, pageObj = 5 + i*3
    const pageObjIds = pages.map((_, i) => 5 + i * 3);
    const totalObjs = 2 + pages.length * 3;

    function startObj(id) {
      offsets[id] = offset;
      pushStr(id + ' 0 obj\n');
    }
    function endObj() {
      pushStr('\nendobj\n');
    }

    startObj(1);
    pushStr('<< /Type /Catalog /Pages 2 0 R >>');
    endObj();

    startObj(2);
    pushStr('<< /Type /Pages /Kids [' + pageObjIds.map(id => id + ' 0 R').join(' ') + '] /Count ' + pages.length + ' >>');
    endObj();

    pages.forEach((p, i) => {
      const imgId = 3 + i * 3;
      const contentId = 4 + i * 3;
      const pageId = 5 + i * 3;
      const jpegBytes = dataURLToUint8Array(p.dataUrl);

      const pageW = p.pageW || 595;
      const pageH = p.pageH || 842;
      const margin = p.margin != null ? p.margin : 20;
      const availW = pageW - margin * 2;
      const availH = pageH - margin * 2;
      const scale = Math.min(availW / p.widthPx, availH / p.heightPx);
      const drawW = p.widthPx * scale;
      const drawH = p.heightPx * scale;
      const drawX = (pageW - drawW) / 2;
      const drawY = (pageH - drawH) / 2;

      startObj(imgId);
      pushStr(
        '<< /Type /XObject /Subtype /Image /Width ' + p.widthPx +
        ' /Height ' + p.heightPx +
        ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpegBytes.length + ' >>\nstream\n'
      );
      pushBytes(jpegBytes);
      pushStr('\nendstream');
      endObj();

      const streamCmd = 'q ' + drawW.toFixed(2) + ' 0 0 ' + drawH.toFixed(2) + ' ' +
        drawX.toFixed(2) + ' ' + drawY.toFixed(2) + ' cm /Im0 Do Q';
      const streamBytes = enc.encode(streamCmd);
      startObj(contentId);
      pushStr('<< /Length ' + streamBytes.length + ' >>\nstream\n');
      pushBytes(streamBytes);
      pushStr('\nendstream');
      endObj();

      startObj(pageId);
      pushStr(
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pageW + ' ' + pageH + ']' +
        ' /Resources << /XObject << /Im0 ' + imgId + ' 0 R >> >>' +
        ' /Contents ' + contentId + ' 0 R >>'
      );
      endObj();
    });

    const xrefOffset = offset;
    pushStr('xref\n0 ' + (totalObjs + 1) + '\n');
    pushStr('0000000000 65535 f \n');
    for (let id = 1; id <= totalObjs; id++) {
      const offStr = String(offsets[id]).padStart(10, '0');
      pushStr(offStr + ' 00000 n \n');
    }

    pushStr(
      'trailer\n<< /Size ' + (totalObjs + 1) + ' /Root 1 0 R >>\nstartxref\n' + xrefOffset + '\n%%EOF'
    );

    return new Blob(chunks, { type: 'application/pdf' });
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  /**
   * Render Kartu Transaksi Penjualan Investasi ke Canvas resolusi tinggi (1080 x 1420)
   */
  function renderSaleCardCanvas(card) {
    const W = 1080;
    const H = 1420;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    // Background utama #0F2A24
    ctx.fillStyle = '#0F2A24';
    ctx.fillRect(0, 0, W, H);

    // Subtle radial glow
    const grad = ctx.createRadialGradient(W * 0.85, H * 0.12, 40, W * 0.85, H * 0.12, 520);
    grad.addColorStop(0, 'rgba(216, 194, 138, 0.16)');
    grad.addColorStop(1, 'rgba(15, 42, 36, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Outer card surface #173B32
    roundRect(ctx, 56, 56, W - 112, H - 112, 36);
    ctx.fillStyle = '#173B32';
    ctx.fill();
    ctx.strokeStyle = 'rgba(216, 194, 138, 0.42)';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Header brand bar
    ctx.fillStyle = '#D8C28A';
    ctx.font = 'bold 34px "Segoe UI", system-ui, -apple-system, sans-serif';
    ctx.fillText('XIFINANCE', 110, 146);

    ctx.fillStyle = '#8FA39B';
    ctx.font = '24px "Segoe UI", system-ui, -apple-system, sans-serif';
    ctx.fillText('KARTU TRANSAKSI PENJUALAN INVESTASI', 110, 184);

    // Badge kanan atas
    const isProfit = Number(card.realizedPL_IDR) >= 0;
    const badgeText = isProfit ? 'PROFIT TEREALISASI' : 'RUGI TEREALISASI';
    ctx.font = 'bold 20px "Segoe UI", system-ui, -apple-system, sans-serif';
    const bw = ctx.measureText(badgeText).width + 44;
    roundRect(ctx, W - 110 - bw, 118, bw, 46, 23);
    ctx.fillStyle = isProfit ? 'rgba(88, 196, 150, 0.2)' : 'rgba(224, 122, 111, 0.2)';
    ctx.fill();
    ctx.strokeStyle = isProfit ? '#58C496' : '#E07A6F';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = isProfit ? '#58C496' : '#E07A6F';
    ctx.fillText(badgeText, W - 110 - bw + 22, 148);

    // Divider
    ctx.strokeStyle = 'rgba(216, 194, 138, 0.22)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(110, 224);
    ctx.lineTo(W - 110, 224);
    ctx.stroke();

    // Asset Name & Ticker
    ctx.fillStyle = '#F2EEE3';
    ctx.font = 'bold 48px "Segoe UI", system-ui, -apple-system, sans-serif';
    ctx.fillText(String(card.assetName || card.ticker).slice(0, 26), 110, 300);

    ctx.fillStyle = '#D8C28A';
    ctx.font = '600 28px "Segoe UI", system-ui, -apple-system, sans-serif';
    ctx.fillText(String(card.ticker || '') + '  •  ' + String(card.assetTypeLabel || ''), 110, 344);

    // Realized P&L Highlight Box
    roundRect(ctx, 110, 386, W - 220, 178, 24);
    ctx.fillStyle = '#0F2A24';
    ctx.fill();
    ctx.strokeStyle = isProfit ? 'rgba(88, 196, 150, 0.45)' : 'rgba(224, 122, 111, 0.45)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#8FA39B';
    ctx.font = '24px "Segoe UI", system-ui, -apple-system, sans-serif';
    ctx.fillText('KEUNTUNGAN / KERUGIAN TEREALISASI', 148, 438);

    ctx.fillStyle = isProfit ? '#58C496' : '#E07A6F';
    ctx.font = 'bold 58px "Segoe UI", system-ui, -apple-system, sans-serif';
    ctx.fillText(Utils.formatIDR(card.realizedPL_IDR, { showSign: true }), 148, 514);

    ctx.font = 'bold 34px "Segoe UI", system-ui, -apple-system, sans-serif';
    const pctStr = Utils.formatPercent(card.realizedPL_Pct, { showSign: true });
    const pctW = ctx.measureText(pctStr).width;
    ctx.fillText(pctStr, W - 148 - pctW, 508);

    // Rows of transaction details
    const unitLabel = card.unitLabel || 'unit';
    const rows = [
      ['ID Transaksi', card.cardId || card.id || '-'],
      ['Tanggal Transaksi', Utils.formatDateID(card.date)],
      ['Jumlah Unit Terjual', Utils.formatNumber(card.unitsSold, 6) + ' ' + unitLabel],
      ['Harga Rata-rata Beli (WAC)', card.isGlobal
        ? (Utils.formatUSD(card.avgCostAtSaleUSD) + ' (' + Utils.formatIDR(card.avgCostAtSaleIDR) + ')')
        : Utils.formatIDR(card.avgCostAtSaleIDR)],
      ['Harga Jual Aktual', card.isGlobal
        ? (Utils.formatUSD(card.sellPriceOriginal) + ' (' + Utils.formatIDR(card.sellPriceIDR) + ')')
        : Utils.formatIDR(card.sellPriceIDR)],
      ['Modal Dialokasikan', Utils.formatIDR(card.allocatedCostIDR)],
      ['Nilai Penjualan Kotor', Utils.formatIDR(card.grossSaleIDR)],
      ['Biaya Transaksi', Utils.formatIDR(card.feeIDR)],
      ['Hasil Penjualan Bersih', Utils.formatIDR(card.netProceedsIDR)],
      ['Sisa Kepemilikan', Utils.formatNumber(card.remainingUnitsAfter, 6) + ' ' + unitLabel]
    ];

    if (card.isGlobal && card.fxRateAtTx) {
      rows.splice(5, 0, ['Kurs USD/IDR Transaksi', Utils.formatIDR(card.fxRateAtTx)]);
    }

    let y = 632;
    const rowStep = card.isGlobal ? 54 : 58;
    rows.forEach((r, idx) => {
      if (idx > 0) {
        ctx.strokeStyle = 'rgba(143, 163, 155, 0.16)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(110, y - 34);
        ctx.lineTo(W - 110, y - 34);
        ctx.stroke();
      }
      ctx.fillStyle = '#8FA39B';
      ctx.font = '25px "Segoe UI", system-ui, -apple-system, sans-serif';
      ctx.fillText(r[0], 110, y);

      ctx.fillStyle = r[0] === 'Hasil Penjualan Bersih' ? '#D8C28A' : '#F2EEE3';
      ctx.font = (r[0] === 'Hasil Penjualan Bersih' || r[0] === 'ID Transaksi')
        ? 'bold 26px "Segoe UI", system-ui, -apple-system, sans-serif'
        : '600 25px "Segoe UI", system-ui, -apple-system, sans-serif';
      const valText = String(r[1]);
      const vw = ctx.measureText(valText).width;
      ctx.fillText(valText, W - 110 - vw, y);
      y += rowStep;
    });

    // Footer disclaimer
    roundRect(ctx, 110, H - 184, W - 220, 86, 18);
    ctx.fillStyle = 'rgba(216, 194, 138, 0.08)';
    ctx.fill();
    ctx.fillStyle = '#8FA39B';
    ctx.font = '21px "Segoe UI", system-ui, -apple-system, sans-serif';
    const d1 = 'Catatan pribadi yang dibuat oleh aplikasi XIFINANCE.';
    const d2 = 'Bukan bukti transaksi resmi atau pernyataan dari broker / sekuritas.';
    ctx.fillText(d1, 138, H - 148);
    ctx.fillText(d2, 138, H - 118);

    return canvas;
  }

  function downloadSaleCardPNG(card) {
    const canvas = renderSaleCardCanvas(card);
    const filename = 'XIFINANCE-SaleCard-' + (card.ticker || 'ASET') + '-' + (card.cardId || card.date || 'tx') + '.png';
    canvas.toBlob(blob => {
      if (blob) triggerDownload(blob, filename);
    }, 'image/png');
  }

  function downloadSaleCardPDF(card) {
    const canvas = renderSaleCardCanvas(card);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.94);
    const pdfBlob = buildPdfFromJpegs([{
      dataUrl,
      widthPx: canvas.width,
      heightPx: canvas.height,
      pageW: 595,
      pageH: 842,
      margin: 24
    }]);
    const filename = 'XIFINANCE-SaleCard-' + (card.ticker || 'ASET') + '-' + (card.cardId || card.date || 'tx') + '.pdf';
    triggerDownload(pdfBlob, filename);
  }

  /**
   * Ekspor Laporan Keuangan Ringkas ke PDF (multi-halaman offline canvas -> PDF)
   */
  function downloadFinancialReportPDF(summary, state) {
    const W = 1240;
    const H = 1754; // A4 ratio
    const pages = [];

    function newPage(title, subtitle) {
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#0F2A24';
      ctx.fillRect(0, 0, W, H);

      roundRect(ctx, 48, 48, W - 96, H - 96, 28);
      ctx.fillStyle = '#173B32';
      ctx.fill();
      ctx.strokeStyle = 'rgba(216, 194, 138, 0.35)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#D8C28A';
      ctx.font = 'bold 34px "Segoe UI", system-ui, sans-serif';
      ctx.fillText('XIFINANCE — ' + title, 92, 120);

      ctx.fillStyle = '#8FA39B';
      ctx.font = '22px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(subtitle, 92, 156);

      ctx.strokeStyle = 'rgba(216, 194, 138, 0.25)';
      ctx.beginPath();
      ctx.moveTo(92, 184);
      ctx.lineTo(W - 92, 184);
      ctx.stroke();

      return { c, ctx, y: 234 };
    }

    // Halaman 1: Ringkasan Keuangan & 6 Kategori
    const p1 = newPage('LAPORAN KEUANGAN', 'Dicetak pada ' + Utils.formatDateTimeID(new Date().toISOString()) + ' • Mata Uang Utama: IDR');
    const ctx = p1.ctx;
    let y = p1.y;

    const kpis = [
      ['Total Saldo Kas (Termasuk Tujuan)', Utils.formatIDR(summary.totalCash)],
      ['Saldo Kas Bebas', Utils.formatIDR(summary.totalAvailableCash)],
      ['Total Saldo Tujuan', Utils.formatIDR(summary.totalGoalSaved)],
      ['Total Pemasukan', Utils.formatIDR(summary.totalIncome)],
      ['Total Pengeluaran', Utils.formatIDR(summary.totalExpense)],
      ['Total Modal Investasi Aktif', Utils.formatIDR(summary.portfolio.summary.totalActiveCostIDR)],
      ['Nilai Pasar Investasi', summary.portfolio.summary.totalValuedMarketValueIDR != null
        ? Utils.formatIDR(summary.portfolio.summary.totalValuedMarketValueIDR)
        : 'Belum tersedia'],
      ['Profit/Rugi Terealisasi', Utils.formatIDR(summary.portfolio.summary.totalRealizedPL_IDR, { showSign: true })]
    ];

    ctx.fillStyle = '#D8C28A';
    ctx.font = 'bold 26px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('RINGKASAN POSISI KEUANGAN', 92, y);
    y += 30;

    kpis.forEach((k, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const bx = 92 + col * 540;
      const by = y + row * 108;
      roundRect(ctx, bx, by, 516, 92, 16);
      ctx.fillStyle = '#0F2A24';
      ctx.fill();
      ctx.fillStyle = '#8FA39B';
      ctx.font = '20px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(k[0], bx + 24, by + 34);
      ctx.fillStyle = '#F2EEE3';
      ctx.font = 'bold 28px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(k[1], bx + 24, by + 70);
    });

    y += 4 * 108 + 56;
    ctx.fillStyle = '#D8C28A';
    ctx.font = 'bold 26px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('SALDO ENAM KATEGORI KEUANGAN', 92, y);
    y += 44;

    ctx.fillStyle = '#8FA39B';
    ctx.font = 'bold 20px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('Kategori', 100, y);
    ctx.fillText('Target %', 460, y);
    ctx.fillText('Masuk', 620, y);
    ctx.fillText('Keluar', 800, y);
    ctx.fillText('Saldo', 1010, y);
    y += 18;
    ctx.strokeStyle = 'rgba(143,163,155,0.3)';
    ctx.beginPath(); ctx.moveTo(92, y); ctx.lineTo(W - 92, y); ctx.stroke();
    y += 34;

    summary.categories.forEach(cat => {
      const out = cat.expenseOut + cat.investBuyOut + cat.transferOut + cat.goalDeposited;
      const masuk = cat.allocatedIn + cat.investSellIn + cat.transferIn + cat.goalWithdrawn;
      ctx.fillStyle = '#F2EEE3';
      ctx.font = '21px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(cat.name, 100, y);
      ctx.fillText(cat.percentage + '%', 460, y);
      ctx.fillText(Utils.formatIDR(masuk), 620, y);
      ctx.fillText(Utils.formatIDR(out), 800, y);
      ctx.fillStyle = '#D8C28A';
      ctx.fillText(Utils.formatIDR(cat.balance), 1010, y);
      y += 44;
    });

    y += 48;
    ctx.fillStyle = '#D8C28A';
    ctx.font = 'bold 26px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('PORTOFOLIO INVESTASI AKTIF', 92, y);
    y += 42;

    if (summary.portfolio.activeHoldings.length === 0) {
      ctx.fillStyle = '#8FA39B';
      ctx.font = '22px "Segoe UI", system-ui, sans-serif';
      ctx.fillText('Belum ada kepemilikan investasi aktif.', 100, y);
    } else {
      ctx.fillStyle = '#8FA39B';
      ctx.font = 'bold 20px "Segoe UI", system-ui, sans-serif';
      ctx.fillText('Aset', 100, y);
      ctx.fillText('Unit', 380, y);
      ctx.fillText('Avg Cost', 540, y);
      ctx.fillText('Modal (IDR)', 740, y);
      ctx.fillText('P&L Terealisasi', 960, y);
      y += 18;
      ctx.strokeStyle = 'rgba(143,163,155,0.3)';
      ctx.beginPath(); ctx.moveTo(92, y); ctx.lineTo(W - 92, y); ctx.stroke();
      y += 34;

      summary.portfolio.activeHoldings.slice(0, 12).forEach(h => {
        ctx.fillStyle = '#F2EEE3';
        ctx.font = '20px "Segoe UI", system-ui, sans-serif';
        ctx.fillText(h.ticker + ' (' + h.assetTypeLabel + ')', 100, y);
        ctx.fillText(Utils.formatNumber(h.remainingUnits, 4), 380, y);
        ctx.fillText(Utils.formatIDR(h.avgCostIDR), 540, y);
        ctx.fillText(Utils.formatIDR(h.remainingCostIDR), 740, y);
        ctx.fillStyle = h.realizedPL_IDR >= 0 ? '#58C496' : '#E07A6F';
        ctx.fillText(Utils.formatIDR(h.realizedPL_IDR, { showSign: true }), 960, y);
        y += 40;
      });
    }

    ctx.fillStyle = '#8FA39B';
    ctx.font = '19px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('Catatan: XIFINANCE adalah alat pencatatan pribadi lokal, bukan penasihat keuangan atau broker resmi.', 92, H - 90);

    pages.push({
      dataUrl: p1.c.toDataURL('image/jpeg', 0.92),
      widthPx: W,
      heightPx: H,
      pageW: 595,
      pageH: 842,
      margin: 12
    });

    // Halaman 2: Riwayat Penjualan & Transaksi Terbaru
    const p2 = newPage('RIWAYAT TRANSAKSI & PENJUALAN', 'Ringkasan aktivitas terbaru dan catatan keuntungan/kerugian terealisasi.');
    const c2 = p2.ctx;
    let y2 = p2.y;

    c2.fillStyle = '#D8C28A';
    c2.font = 'bold 26px "Segoe UI", system-ui, sans-serif';
    c2.fillText('RIWAYAT PENJUALAN INVESTASI (' + summary.portfolio.sales.length + ')', 92, y2);
    y2 += 40;

    if (summary.portfolio.sales.length === 0) {
      c2.fillStyle = '#8FA39B';
      c2.font = '22px "Segoe UI", system-ui, sans-serif';
      c2.fillText('Belum ada transaksi penjualan investasi.', 100, y2);
      y2 += 50;
    } else {
      c2.fillStyle = '#8FA39B';
      c2.font = 'bold 19px "Segoe UI", system-ui, sans-serif';
      c2.fillText('Tanggal', 100, y2);
      c2.fillText('Aset', 260, y2);
      c2.fillText('Qty', 450, y2);
      c2.fillText('Modal Alokasi', 580, y2);
      c2.fillText('Hasil Bersih', 780, y2);
      c2.fillText('P/L (%)', 990, y2);
      y2 += 16;
      c2.strokeStyle = 'rgba(143,163,155,0.3)';
      c2.beginPath(); c2.moveTo(92, y2); c2.lineTo(W - 92, y2); c2.stroke();
      y2 += 32;

      summary.portfolio.sales.slice().reverse().slice(0, 14).forEach(s => {
        c2.fillStyle = '#F2EEE3';
        c2.font = '19px "Segoe UI", system-ui, sans-serif';
        c2.fillText(s.date, 100, y2);
        c2.fillText(s.ticker, 260, y2);
        c2.fillText(Utils.formatNumber(s.unitsSold, 4), 450, y2);
        c2.fillText(Utils.formatIDR(s.allocatedCostIDR), 580, y2);
        c2.fillText(Utils.formatIDR(s.netProceedsIDR), 780, y2);
        c2.fillStyle = s.realizedPL_IDR >= 0 ? '#58C496' : '#E07A6F';
        c2.fillText(Utils.formatPercent(s.realizedPL_Pct, { showSign: true }), 990, y2);
        y2 += 36;
      });
      y2 += 36;
    }

    c2.fillStyle = '#D8C28A';
    c2.font = 'bold 26px "Segoe UI", system-ui, sans-serif';
    c2.fillText('AKTIVITAS KEUANGAN TERBARU', 92, y2);
    y2 += 40;

    summary.allActivity.slice(0, 18).forEach(a => {
      c2.fillStyle = '#8FA39B';
      c2.font = '19px "Segoe UI", system-ui, sans-serif';
      c2.fillText(a.date, 100, y2);
      c2.fillStyle = '#F2EEE3';
      c2.fillText(String(a.title).slice(0, 44), 260, y2);
      c2.fillStyle = a.subType === 'income' || a.subType === 'sell' ? '#58C496' : '#E0A96D';
      c2.fillText(Utils.formatIDR(a.amount), 940, y2);
      y2 += 34;
    });

    c2.fillStyle = '#8FA39B';
    c2.font = '19px "Segoe UI", system-ui, sans-serif';
    c2.fillText('Total transaksi tersimpan: ' + (state.transactions.length + state.investments.length) + ' | XIFINANCE Local Report', 92, H - 90);

    pages.push({
      dataUrl: p2.c.toDataURL('image/jpeg', 0.92),
      widthPx: W,
      heightPx: H,
      pageW: 595,
      pageH: 842,
      margin: 12
    });

    const pdfBlob = buildPdfFromJpegs(pages);
    triggerDownload(pdfBlob, 'XIFINANCE-Laporan-Keuangan-' + Utils.todayISO() + '.pdf');
  }

  /**
   * Ekspor CSV lengkap
   */
  function downloadCSVReport(summary, state) {
    const lines = [];
    lines.push(['Bagian', 'ID', 'Tanggal', 'Jenis', 'Kategori/Aset', 'Deskripsi', 'Jumlah/Unit', 'Harga/Kurs', 'Biaya', 'Nominal_IDR', 'P_L_IDR', 'P_L_Pct'].map(Utils.escapeCSV).join(','));

    (state.transactions || []).forEach(tx => {
      lines.push([
        'Transaksi',
        tx.id,
        tx.date,
        tx.type,
        tx.categoryId || tx.fromCategoryId || tx.goalId || '-',
        tx.title || tx.note || '',
        '',
        '',
        '',
        Utils.roundIDR(tx.amount || 0),
        '',
        ''
      ].map(Utils.escapeCSV).join(','));
      if (tx.type === 'income' && Array.isArray(tx.allocations)) {
        tx.allocations.forEach(a => {
          lines.push([
            'Alokasi',
            tx.id,
            tx.date,
            'allocation',
            a.categoryName,
            a.percentage + '%',
            '',
            '',
            '',
            Utils.roundIDR(a.amount || 0),
            '',
            ''
          ].map(Utils.escapeCSV).join(','));
        });
      }
    });

    summary.portfolio.buys.forEach(b => {
      lines.push([
        'Investasi-Beli',
        b.id,
        b.date,
        'buy',
        b.ticker,
        b.assetName,
        b.units,
        b.isGlobal ? ('USD ' + b.pricePerUnitOriginal + ' @ ' + b.fxRateAtTx) : b.pricePerUnit,
        b.feeIDR,
        b.totalCostIDR,
        '',
        ''
      ].map(Utils.escapeCSV).join(','));
    });

    summary.portfolio.sales.forEach(s => {
      lines.push([
        'Investasi-Jual',
        s.id,
        s.date,
        'sell',
        s.ticker,
        s.assetName,
        s.unitsSold,
        s.isGlobal ? ('USD ' + s.pricePerUnitOriginal + ' @ ' + s.fxRateAtTx) : s.pricePerUnit,
        s.feeIDR,
        s.netProceedsIDR,
        s.realizedPL_IDR,
        Number(s.realizedPL_Pct || 0).toFixed(2)
      ].map(Utils.escapeCSV).join(','));
    });

    downloadTextFile(lines.join('\r\n'), 'XIFINANCE-Data-' + Utils.todayISO() + '.csv', 'text/csv;charset=utf-8');
  }

  root.XIF = root.XIF || {};
  root.XIF.Exports = {
    triggerDownload,
    downloadTextFile,
    renderSaleCardCanvas,
    downloadSaleCardPNG,
    downloadSaleCardPDF,
    downloadFinancialReportPDF,
    downloadCSVReport
  };
})(window);
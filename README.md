# XIFINANCE
## Menjalankan dan memasang
Di folder ini jalankan `python3 -m http.server 8000`, buka http://localhost:8000. Untuk HP, unggah folder ke hosting statis HTTPS, lalu pilih "Instal aplikasi" / "Tambahkan ke layar utama". Membuka file langsung tidak mengaktifkan PWA.
## Penggunaan
Transaksi: pemasukan (dibagi otomatis), pengeluaran, persentase. Investasi: beli, jual, harga referensi. Tujuan: menyisihkan saldo kategori. Laporan: riwayat, kartu, CSV, PDF (lewat dialog cetak), backup.
Aturan: pembulatan memakai sisa terbesar. Kas beli diambil dari Investasi dan hasil jual kembali ke Investasi. Biaya diisi dalam Rupiah. Satu ticker satu jenis dan mata uang.
## Backup dan restore
Laporan > Backup JSON. Restore: pilih file, konfirmasi; data lama diganti seluruhnya. File tidak terenkripsi. Menghapus data browser menghapus data aplikasi.
## API
Tidak ada API yang dipakai. Harga dan kurs diisi manual, berstatus cached beserta waktunya.
## Pengujian
Otomatis: `node tests/finance.test.js` (logika keuangan saja).
Belum diuji, mohon cek di perangkat: tampilan Android/tablet/desktop, IndexedDB dan fallback, klik ganda, PNG, PDF, CSV, restore dari antarmuka, instalasi dan offline.
## Sudah dibuat
Enam kategori, alokasi, pengeluaran, investasi WAC, kartu, tujuan, riwayat, CSV, backup/restore, PWA.
## Belum / terbatas
- Harga dan kurs otomatis tiap 60 menit, status live/delayed (butuh penyedia data dan proxy agar API key aman).
- Grafik.
- PDF hanya lewat cetak browser.
- Transaksi belum bisa diedit atau dibatalkan.
- Jangan dipakai di dua tab sekaligus (bisa saling menimpa).
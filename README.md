# XIFINANCE — Personal Finance Manager & Investment Tracker

**XIFINANCE** adalah aplikasi manajemen keuangan pribadi dan pelacak portofolio investasi berbasis **Progressive Web App (PWA)** yang menyimpan seluruh data keuangan pribadi **secara lokal di perangkat pengguna** menggunakan **IndexedDB** (dengan fallback **LocalStorage**).

> **Catatan:** XIFINANCE adalah alat pencatatan dan pemantauan keuangan pribadi, bukan penasihat keuangan dan bukan platform untuk mengeksekusi transaksi broker.

---

## Struktur File Proyek

```text
xifinance/
├── index.html                  # Shell utama aplikasi SPA & registrasi PWA
├── manifest.webmanifest        # Konfigurasi instalasi PWA (nama, tema, ikon)
├── sw.js                       # Service Worker untuk caching app shell & offline
├── README.md                   # Dokumentasi lengkap berbahasa Indonesia
├── css/
│   └── styles.css              # Desain responsif (#0F2A24, #173B32, #F2EEE3, #D8C28A, #8FA39B)
├── js/
│   ├── constants.js            # 6 kategori keuangan, jenis aset, skema default
│   ├── utils.js                # Format IDR/USD, validasi, escape HTML/CSV, ID unik
│   ├── calculations.js         # Mesin perhitungan murni (alokasi 100%, Hamilton, WAC, FX)
│   ├── storage.js              # IndexedDB utama + fallback LocalStorage + backup JSON
│   ├── market.js               # Kurs USD/IDR publik gratis, cache 60 menit & input manual
│   ├── exports.js              # Kartu penjualan PNG, generator PDF pure-JS offline, ekspor CSV
│   ├── charts.js               # Grafik SVG donat & batang perbandingan arus dana
│   └── app.js                  # Kontroler SPA, navigasi, modal, validasi & event handler
├── assets/
│   └── logo.svg                # Logo vektor XIFINANCE
└── icons/
    ├── icon-192.png
    ├── icon-512.png
    ├── icon-maskable-512.png
    └── apple-touch-icon.png
```

---

## Cara Menjalankan Aplikasi

Karena fitur **Service Worker / PWA** membutuhkan origin HTTP/HTTPS (`localhost` atau hosting HTTPS), jalankan folder `xifinance/` menggunakan server lokal sederhana:

### Menggunakan Python 3
```bash
cd xifinance
python3 -m http.server 8080
```
Buka `http://localhost:8080` di browser.

### Menggunakan Node.js
```bash
cd xifinance
npx serve .
```

*(Anda juga dapat meng-host seluruh folder statis ini ke layanan seperti GitHub Pages, Netlify, atau Cloudflare Pages — seluruh data pengguna tetap berada 100% lokal di perangkat masing-masing tanpa server backend.)*

---

## Petunjuk Instalasi PWA

- **Android (Chrome / Edge):** Buka URL aplikasi → ketuk tombol **"Pasang Aplikasi (PWA)"** di sidebar/menu atau ikon menu titik tiga → **"Tambahkan ke layar utama" / "Install app"**.
- **Desktop (Chrome / Edge):** Buka URL aplikasi → klik ikon **Install** di bilah alamat browser → konfirmasi pemasangan.
- **iOS / iPadOS (Safari):** Buka URL aplikasi → ketuk tombol **Share (Bagikan)** → **"Add to Home Screen" / "Tambahkan ke Layar Utama"**.

---

## Petunjuk Penggunaan Fitur Utama

1. **Dashboard:** Menampilkan total saldo kas (dipisah antara saldo bebas & saldo tujuan agar tidak terjadi penghitungan ganda), saldo 6 kategori, total pemasukan, total pengeluaran, modal investasi aktif, nilai pasar, P/L belum terealisasi & terealisasi, progres tujuan, grafik, dan aktivitas terbaru.
2. **Keuangan & Transaksi:**
   - **Pemasukan:** Setiap pemasukan baru otomatis dibagi ke 6 kategori sesuai persentase aktif menggunakan metode *Largest Remainder (Hamilton)* sehingga total pembagian **selalu tepat sama dengan nominal pemasukan** dalam bilangan bulat Rupiah.
   - **Pengeluaran:** Mengurangi saldo kategori yang dipilih dan menolak nominal jika melebihi saldo tersedia.
   - **Pindah Saldo:** Memindahkan dana antar kategori tanpa mengubah total saldo kas.
3. **Pengaturan Persentase (Wajib 100%):**
   - Persentase awal: Dana Darurat (20%), Investasi (15%), Tabungan Pribadi (20%), Kebutuhan Bulanan (25%), Tabungan Tujuan (10%), Sosial / Sedekah (10%).
   - Perubahan hanya berlaku untuk **pemasukan berikutnya**; riwayat pemasukan lama tetap menggunakan snapshot alokasi saat dicatat.
4. **Investment Tracker:**
   - Mendukung Emas, Perak, Saham Indonesia, Saham Global, ETF Indonesia, dan ETF Global.
   - Pembelian mengurangi saldo kas kategori sumber (default: **Investasi**) agar tidak terjadi penghitungan ganda.
   - Penjualan menggunakan metode **Weighted Average Cost (WAC)** secara kronologis, mendukung penjualan sebagian maupun seluruh kepemilikan, dan **tidak menghapus riwayat pembelian**.
   - Untuk aset global, kurs USD/IDR historis disimpan saat transaksi; valuasi pasar menggunakan kurs terbaru yang tersedia.
5. **Kartu Transaksi Penjualan (PNG & PDF):**
   - Setiap penjualan otomatis menghasilkan kartu digital bernomor unik berisi detail harga rata-rata beli, harga jual aktual, modal alokasi, nilai kotor, biaya, hasil bersih, P/L (IDR & %), dan sisa unit.
   - Tersimpan di tab **Kartu Penjualan** dan dapat diunduh sebagai **PNG** maupun **PDF** (berfungsi 100% offline).
6. **Tabungan & Tujuan:** Buat target keuangan, tambah/tarik dana dari kategori kas (tanpa hitung ganda), pantau progres %, sisa target, dan riwayat penambahan dana.

---

## Petunjuk Backup & Restore Data

1. Buka menu **Laporan & Data**.
2. Untuk mencadangkan: klik **Unduh Backup JSON** dan simpan file `XIFINANCE-Backup-YYYY-MM-DD.json` di tempat aman.
3. Untuk memulihkan: klik **Pulihkan dari JSON**, pilih file backup. Aplikasi akan memvalidasi struktur JSON dan total persentase kategori (wajib 100%), menampilkan ringkasan isi backup, lalu meminta konfirmasi pengguna sebelum menimpa data lokal.
4. Ekspor laporan juga tersedia dalam format **CSV** (UTF-8 BOM, siap dibuka di Excel) dan **PDF** (multi-halaman offline).

---

## Daftar API Harga Pasar & Batasannya

XIFINANCE **tidak pernah membuat harga pasar palsu** dan **tidak menyimpan API key rahasia** di sisi klien.

| Instrumen | Sumber | Status | Batasan |
|---|---|---|---|
| **USD/IDR** | [Frankfurter API](https://api.frankfurter.app/) (referensi harian ECB) dengan cadangan [Open ER API](https://open.er-api.com/) | `delayed` (atau `cached` saat offline) | Kurs referensi harian, bukan tick real-time detik ke detik. |
| **XAU / XAG** | Tidak tersedia API publik gratis tanpa key & CORS-aman di browser | `unavailable` / `manual` | Membutuhkan API berbayar atau backend proxy untuk otomatis. Pengguna dapat memasukkan harga referensi manual terverifikasi. |
| **Saham & ETF Indonesia / Global** | Tidak tersedia API publik gratis tanpa key & CORS-aman di browser | `unavailable` / `manual` | Sama seperti di atas; gunakan tombol **Input Manual** pada halaman Harga Pasar & Kurs untuk valuasi. |

Pembaruan otomatis kurs USD/IDR berjalan **setiap 60 menit saat aplikasi terbuka dan online**, serta memeriksa cache ketika aplikasi dibuka kembali. Aplikasi tidak mengklaim pembaruan berjalan di latar belakang ketika aplikasi ditutup.

---

## Catatan Pengujian

Seluruh pengujian otomatis berikut telah dijalankan dan **lulus 100%** menggunakan Node.js:

- Validasi 6 kategori keuangan tepat 100%, menolak total ≠ 100%, menolak nilai negatif, dan menolak jumlah kategori ≠ 6.
- Pembulatan alokasi pemasukan metode *Largest Remainder* pada nominal bulat maupun ganjil/kecil (`Rp1`, `Rp3`, `Rp7`, `Rp99`, `Rp999`, `Rp333.333`, `Rp1.000.001`, `Rp10.000.001`, `Rp123.456.789`) dengan persentase bulat maupun desimal — seluruhnya memenuhi `sum(alokasi) === pemasukan`.
- Immutability transaksi lama ketika persentase kategori diubah.
- Konsistensi saldo pada pemasukan, pengeluaran, transfer antar kategori, dan setor tujuan tabungan (tanpa penghitungan ganda).
- Investasi domestik: pembelian mengurangi kas Investasi, multi-pembelian menghitung Weighted Average Cost (WAC) secara akurat, penjualan sebagian & penjualan penuh menghasilkan P/L terealisasi & sisa modal eksak, dan riwayat pembelian tetap utuh.
- Investasi global: kurs historis tersimpan untuk modal awal, valuasi pasar menggunakan kurs terbaru, dan saat harga pasar belum tersedia valuasi bernilai `null` (`Belum tersedia`, tanpa harga palsu).
- Validasi payload Backup JSON menolak data rusak/tidak lengkap dan menerima file valid.
- Pengecekan sintaks (`node --check`) pada seluruh file JavaScript dan `sw.js`: **0 error**.
- Verifikasi manifest PWA & keberadaan seluruh 17 aset pada `sw.js APP_SHELL`, render grafik SVG (`charts.js`), serializer backup (`storage.js`), dan input harga manual (`market.js`): **lulus**.

### Keterbatasan yang Perlu Diketahui
- Pengujian visual/interaktif langsung di *headless Chromium* tidak diselesaikan di lingkungan build terisolasi karena pembatasan jaringan kontainer saat browser memuat halaman. Seluruh logika perhitungan, sintaks JS, manifest, Service Worker asset list, grafik SVG, dan struktur backup telah diverifikasi secara programatis.
- Otomatisasi harga pasar real-time untuk XAU, XAG, saham, dan ETF memerlukan integrasi API berbayar dengan server proxy (backend) agar API key tetap aman; pada versi client-side murni ini tersedia input referensi manual yang jujur berlabel `Manual`.

---

## Status Fitur

### Selesai
- Dashboard keuangan lengkap tanpa penghitungan ganda.
- Enam kategori keuangan wajib dengan alokasi otomatis 100% (Largest Remainder / Hamilton).
- Pemasukan, pengeluaran, transfer antar kategori, dan riwayat transaksi lengkap.
- Investment Tracker lengkap (Emas, Perak, Saham ID/Global, ETF ID/Global) dengan metode WAC & pencatatan kurs historis USD/IDR.
- Kartu digital transaksi penjualan otomatis dengan ekspor PNG & PDF offline.
- Tabungan & Tujuan dengan progres, sisa target, dan riwayat dana.
- Sistem harga pasar USD/IDR (Frankfurter/Open ER API), cache 60 menit, status jujur, dan input referensi manual.
- Laporan lengkap, ekspor CSV, ekspor PDF offline, backup JSON, dan restore JSON berkonfirmasi.
- PWA manifest, Service Worker offline, dan ikon aplikasi.
- Validasi input, proteksi klik ganda (`isMutating` lock), dan konfirmasi sebelum tindakan penting.

### Belum Otomatis / Di Luar Cakupan Client-Side Murni
- Feed harga live otomatis untuk XAU, XAG, saham IDX/global, dan ETF (memerlukan backend proxy & API key berbayar).
- Sinkronisasi cloud antar perangkat (sengaja tidak dibuat agar data pribadi tetap 100% lokal sesuai spesifikasi).
- Pembaruan harga di latar belakang saat aplikasi tertutup (tergantung batas platform browser/OS).
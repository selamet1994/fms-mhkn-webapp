# Laporan Audit Menyeluruh Web App FMS MHKN (`fms-mhkn-webapp`)

- **Tanggal Audit:** 10 Desember 2026
- **Target Live:** `https://fms.is-cool.dev` (Desktop `1440×900` & Simulasi Android Mobile WebView `390×844`)
- **Workspace Diaudit:** `fms-mhkn-webapp` (`index.html`, `src/`, `public/`, `backend/Code.gs`)
- **Status TypeScript (`tsc --noEmit`):** Lulus (`0` error kompilasi)
- **Status Konsol Browser (Non-Biomedis):** `0` JavaScript console error & `0` failed HTTP request pada seluruh modul selain Biomedis.

---

## 1. Ringkasan Status per Modul

| No | Modul / Fitur | URL / Area | Status | Ringkasan Temuan Utama |
| :-: | :--- | :--- | :---: | :--- |
| 1 | **Home / Dashboard** | `/` | **Perlu Peningkatan** | Data utilitas, BMKG Live, Akses Cepat, dan Shift tampil lengkap. Namun `#root` masih menyimpan inline `padding: 24px; text-align: center` dari splash screen sehingga teks kartu ikut rata tengah dan ruang mobile terpotong `48px`. |
| 2 | **Laporan Harian (CM)** | `?view=reports` | **Berfungsi Baik** | 53 laporan, filter, foto lampiran, dan timeline tampil baik di desktop & mobile. Teks daftar kegiatan ikut rata tengah akibat `text-align: center` pada `#root`. |
| 3 | **Ceklis Harian (Daily Checklist)** | `?view=daily-checklist` | **Perlu Peningkatan** | 20 sistem patroli cepat & 486 log tampil baik di mobile (kartu). Di desktop, judul/label terpotong elipsis, kolom `CATATAN / REMARKS` & `TTD PETUGAS` terpotong horizontal, serta inkonsistensi teks ("18 Sistem" vs "20 Sistem"). |
| 4 | **Utilitas: Air PDAM, KWH & Solar** | `?view=utilities` | **Berfungsi Baik** | Tab PDAM, KWH Utama, dan Tangki Solar rapi di desktop & mobile; proteksi Read-Only dan tombol `Login Petugas` berfungsi baik. |
| 5 | **Utilitas: KWH Panel** | `?view=panel-kwh` | **Ada Bug** | 65 panel tampil, namun dropdown Bulan default ke **Januari** (Rp 0) meski periode global **Desember 2026**, grafik tren biaya menampilkan anomali **Rp 33,25 Miliar** (indikasi mismatch satuan kWh/MWh), dan label filter lantai terpotong. |
| 6 | **Uji Fungsi Utilitas (GA & K3L)** | `?view=utility-test` | **Berfungsi Baik** | Modul Genset, UPS, Gas Medis, Fire Alarm, Pompa Pemadam, dan Air Bersih berjalan lancar tanpa error. |
| 7 | **Aset FMS & Jadwal PPM (PM)** | `?view=fms-assets`, `?view=ppm-hvac` | **Perlu Peningkatan** | 917 aset FMS (termasuk Fire Alarm) & 3 tab PPM termuat normal. Label sidebar `"Stok Mate..."` terpotong di sebelah badge `"Stok tipis 248"`. |
| 8 | **Biomedis (Aset Medis & Kalibrasi)** | `?view=biomedis` | **Ada Bug (Kritis)** | **Tab browser freeze/hang total** di Desktop maupun Mobile Android saat membuka menu Biomedis karena seluruh **1.222 baris aset** dirender serentak **2 kali** (tabel desktop + kartu mobile = 27.000+ DOM node) tanpa paginasi. |
| 9 | **Tiket Portal (CM / Helpdesk)** | `?view=portal-tickets` | **Ada Bug** | 20 tiket termuat, namun **Read-Only guard tidak aktif** (dropdown `Status Internal FMS` dan tombol `Edit`/`Hapus` masih bisa diklik saat belum login) serta sisi kanan tabel terpotong di desktop. |
| 10 | **SDM & SPO (GA & K3L)** | `?view=spo` | **Berfungsi Baik** | 37 dokumen SPO (18 MHG, 19 MHKN), pencarian, dan filter berjalan mulus. |
| 11 | **Navigasi Mobile & APK WebView** | Bottom Nav (`390×844`) | **Perlu Peningkatan** | Bottom bar 5 menu rapi tanpa tumpang tindih; namun bar periode global terpotong (`"Desember 202"`), beberapa tombol aksi tingginya `<44px`, dan token sesi disimpan di `sessionStorage` yang rawan terhapus saat APK WebView ditutup. |
| 12 | **Koneksi API GAS & Offline Sync** | `gasBridge.ts`, `sw.js`, `Code.gs` | **Perlu Peningkatan** | CORS aman (`text/plain`), namun `fetch()` belum memakai `AbortController` (risiko *double write* saat timeout di basement), upload foto menahan global `ScriptLock`, dan `localStorage` belum menangani `QuotaExceededError`. |

---

## 2. Daftar Bug & Kekurangan (Berdasarkan Prioritas)

### A. Prioritas KRITIS

1. **Halaman Biomedis Membuat Browser/APK Freeze Total (Hang Main Thread)**
   - **Lokasi:** `public/legacy/app.js` (sekitar offset `1952800` & `1956800`, komponen Biomedis `rF`)
   - **Penyebab:** Daftar 1.222 aset medis (`we.map(...)`) dan 1.154 data kalibrasi (`Te.map(...)`) dirender seluruhnya sekaligus **tanpa paginasi** (`.slice(0, 50)`), bahkan dirender **ganda** dalam satu waktu (tabel `<table>` desktop + daftar kartu `md:hidden` mobile = >27.000 DOM node). Diperberat oleh aturan CSS `#root main button` pada `src/style.css:1388-1399`.
   - **Dampak:** Teknisi di HP Android (APK WebView) maupun admin di desktop tidak dapat membuka tab Biomedis (`EVAL_ISOLATED_TIMEOUT` / aplikasi *Not Responding*).

2. **Celah Read-Only pada Modul Tiket Portal**
   - **Lokasi:** `public/legacy/app.js` (modul `portal-tickets`)
   - **Penyebab:** Dropdown `<select>` `"Status Internal FMS"` dan tombol aksi `"Edit Tiket Portal"` / `"Hapus Tiket"` tidak dinonaktifkan saat sesi belum login (berbeda dengan modul Utilitas/Ceklis yang memiliki penjaga *Read-Only*).
   - **Dampak:** Pengunjung publik tanpa login terlihat bisa mengubah status/menghapus tiket (baru tertolak di backend jika token tidak ada, menimbulkan pengalaman membingungkan atau error).

3. **Risiko *Double Submit* & Request Menggantung di Area Sinyal Lemah (Basement)**
   - **Lokasi:** `src/services/gasBridge.ts:38-90` (`callGas`) dan `src/config/api.ts:87-93` (`testGasApiHealth`)
   - **Penyebab:**
     - Pemanggilan `fetch()` tidak dilengkapi `AbortController` + timeout. Saat `Rb()` di `legacy/app.js` mencapai batas waktu 45 detik dan memicu antrean ulang (`fms_offline_mutation_queue_v1`), request `fetch()` lama tetap berjalan di background sehingga berisiko menulis ganda.
     - Tidak ada pengecekan `response.ok` maupun *in-flight deduplication* jika teknisi mengetuk tombol Simpan berkali-kali.

4. **Sesi Login Mudah Putus di Android APK WebView (`sessionStorage` vs `localStorage`)**
   - **Lokasi:** `src/services/gasBridge.ts:13-32` (`SESSION_TOKEN_STORAGE_KEY` di `sessionStorage`) vs `public/legacy/app.js` (`laporanTim_session` di `localStorage`)
   - **Penyebab:** Profil user disimpan di `localStorage` (persisten), sedangkan token autentikasi HMAC (`sessionToken`) disimpan di `sessionStorage`. Di Android WebView, saat aplikasi di-minimize lama atau ditutup paksa oleh OS, `sessionStorage` terhapus sementara `localStorage` tetap ada.
   - **Dampak:** Tampilan masih menunjukkan teknisi sudah login, tetapi seluruh aksi simpan data ditolak backend karena token kosong.

5. **Kebocoran Inline Style `#root` (`padding: 24px; text-align: center`) ke Seluruh Aplikasi**
   - **Lokasi:** `index.html:20` dan `src/main.ts:239-243` (`bootLegacyApp`)
   - **Penyebab:** Saat menampilkan splash `"Memuat FMS MHKN..."`, `#root` diberi `padding: 24px; text-align: center;` dan **tidak pernah di-reset** (`padding = ''`, `textAlign = ''`) setelah `./legacy/app.js` selesai dimuat.
   - **Dampak:** Mengurangi lebar layar mobile sebesar `48px` (memicu terpotongnya `"Desember 202"` pada bar periode di HP `390px`) dan membuat banyak judul serta daftar kegiatan di kartu laporan ikut rata tengah.

6. **Anomali Data & Default Bulan Salah di Modul KWH Panel**
   - **Lokasi:** `public/legacy/app.js` (modul `panel-kwh`)
   - **Penyebab:**
     - Dropdown Bulan di KWH Panel default ke `Januari` (menampilkan Rp 0 / 0 kWh) alih-alih mengikuti periode global `Desember 2026`.
     - Grafik `"Tren Biaya Listrik Bulanan (2026)"` menampilkan angka **Rp 33.257.792.308** (sumbu Y 40.000jt), indikasi ada baris data dengan satuan tidak konsisten atau angka salah ketik yang belum divalidasi/dibatasi.

---

### B. Prioritas SEDANG

7. **Keamanan: Override Endpoint API via Query String Tanpa Konfirmasi**
   - **Lokasi:** `src/config/api.ts:27-38` (`getGasApiUrl`)
   - **Penyebab:** Parameter URL `?gas_api=https://script.google.com/macros/s/.../exec` langsung disimpan permanen ke `localStorage` secara diam-diam.
   - **Dampak:** Jika teknisi membuka tautan berbahaya yang menyisipkan `?gas_api=...` milik pihak luar, data input berikutnya berisiko terkirim ke Apps Script lain.

8. **Keamanan: Akses Baca Publik & Dokumen Drive Publik Aktif Secara Default**
   - **Lokasi:** `backend/Code.gs:9` (`SENSITIVE_DOC_PRIVATE_MODE = false`) dan `backend/Code.gs:15` (`REQUIRE_LOGIN_FOR_READ = false`)
   - **Penyebab:** Siapa pun yang mengetahui URL web atau endpoint GAS dapat membaca data operasional, aset, dan tautan SPO/As-Built/BA Vendor tanpa login. Selain itu, daftar user fallback + hash SHA-256 PIN (`Pc=[...]`) masih tertanam di `public/legacy/app.js`.

9. **Upload Foto Menahan Global `ScriptLock` di Backend**
   - **Lokasi:** `backend/Code.gs:2649-2670` (`saveReport`) dan `backend/Code.gs:5148-5169` (`saveDailyChecklistRecord`)
   - **Penyebab:** Proses upload foto ke Google Drive (`ensureDrivePhotoUrl_`) dijalankan **di dalam** `LockService.getScriptLock()`.
   - **Dampak:** Saat 1 teknisi mengunggah beberapa foto dokumentasi, seluruh teknisi lain yang ingin menyimpan data harus mengantre dan rentan terkena timeout lock (25 detik).

10. **Validasi Input Server-Side Belum Lengkap pada Log Meter Utilitas**
    - **Lokasi:** `backend/Code.gs:3495-3515` (`savePdamLog`) dan `backend/Code.gs:3560-3581` (`saveKwhLog`)
    - **Penyebab:** Tidak ada validasi penolakan jika `obj.id` kosong (`String(obj.id)` akan tertulis `"undefined"`), atau nilai meteran negatif / lonjakan ekstrem.

11. **Kapasitas `localStorage` (~5 MB) Tanpa Penanganan `QuotaExceededError`**
    - **Lokasi:** `public/legacy/app.js` (30+ panggilan `localStorage.setItem`, `0` handler `QuotaExceededError`)
    - **Penyebab:** Cache seluruh dataset (917 Aset FMS + 1.222 Biomedis + 486 Ceklis + antrean offline) disimpan di `localStorage`. Jika penuh di HP teknisi saat berada di basement, penyimpanan gagal diam-diam.

12. **Ergonomi Mobile Lapangan (Target Sentuh `<44px` & Teks Terpotong di `390px`)**
    - **Lokasi:** `public/legacy/app.js` & `src/style.css`
    - **Temuan pada viewport `390×844`:**
      - Tombol terlalu kecil untuk jari teknisi di lapangan: `Input Meter` (`34px`), `Stasiun` (`36px`), `Refresh Cuaca BMKG` (`36×36px`), ikon bar atas (`38px`).
      - Teks terpotong: bar periode `"Desember 202"`, hero `"Mode Lihat Saja"` terhimpit 1 kata per baris, serta teks `"+115 alat medis lainnya terjadwal"` berdempetan dengan tombol `"Lihat Semua (120)"`.

---

### C. Prioritas MINOR

13. **Dead Code & Dependensi Tidak Terpakai (1.280+ Baris Kode Mati)**
    - **Lokasi:**
      - `src/modules/SmartCommandHub.tsx` (535 baris — tidak diimpor di mana pun)
      - `src/modules/QrScannerModal.tsx` (181 baris — tidak diimpor di mana pun)
      - `src/utils/fmsDataReader.ts` (564 baris — tidak diimpor di mana pun)
      - `src/style.css` (~700 baris CSS `.fms-smart-dock`, `.fms-hub-*`, `.fms-tv-*`, `.fms-qr-*` yang tidak lagi digunakan)
      - `package.json`: dependensi `"jsqr"` tidak lagi dipakai di bundle aktif.
    - **Dampak:** Menambah ukuran CSS produksi (`~26 KB`), memperlambat audit/perawatan kode, dan membebani `node_modules`.

14. **Ketidakkonsistenan Teks & UI Minor**
    - **Lokasi:**
      - `public/legacy/app.js`: Ceklis Harian menyebut `"18 Sistem"` di beberapa teks padahal judul dan daftar Patrol Cepat memiliki **20 sistem**; kolom tabel Ceklis Harian (`CATATAN / REMARKS`) dan Tiket Portal terpotong di sisi kanan desktop; label sidebar `"Stok Mate..."` terpotong.
      - `src/config/api.ts:100` & `src/services/gasBridge.ts:65`: Pesan error masih menyebut `Code.gs Rev.23` padahal backend sudah `Rev.24`.
      - `public/legacy/app.js` berukuran **2,5 MB** dalam 1 file minified, memperlambat *cold-start parse* pada HP Android kelas menengah.

---

## 3. Rekomendasi Perbaikan Konkret

Berikut langkah perbaikan yang disarankan sesuai urutan prioritas (belum dieksekusi — menunggu persetujuan Anda):

### Tahap 1 — Perbaikan Kritis (Stabilitas & APK Lapangan)
1. **Atasi Freeze Biomedis (`public/legacy/app.js`):**
   - Tambahkan paginasi (mis. 50 baris per halaman / tombol *"Muat Lebih Banyak"*) pada tab **Aset Medis** (`we`) dan **Kalibrasi** (`Te`), serta render hanya tampilan yang sesuai viewport (tidak merender tabel desktop + kartu mobile bersamaan).
2. **Reset Style `#root` Setelah App Mount (`index.html`, `src/main.ts`):**
   - Pindahkan styling splash ke elemen anak sementara di dalam `#root` (atau reset `root.style.padding = ''; root.style.textAlign = '';` saat `./legacy/app.js` selesai dimuat). Ini sekaligus memperbaiki rata tengah yang bocor dan terpotongnya `"Desember 202"` di mobile.
3. **Perbaiki Guard Read-Only Tiket Portal & Default Bulan KWH Panel (`public/legacy/app.js`):**
   - Nonaktifkan `<select>` status & tombol Edit/Hapus di Tiket Portal saat user belum login.
   - Sinkronkan default bulan KWH Panel dengan periode global aktif, serta tambahkan validasi batas wajar input kWh agar grafik biaya tidak melonjak ke puluhan miliar.
4. **Hardening `gasBridge.ts` & Ketahanan Sesi APK (`src/services/gasBridge.ts`, `src/config/api.ts`):**
   - Tambahkan `AbortController` (timeout 45s / 90s untuk batch), cek `response.ok`, *in-flight lock* per aksi tulis untuk mencegah *double submit*, dan pertimbangkan opsi penyimpanan token sesi yang lebih tahan restart WebView (dengan masa berlaku HMAC yang terukur) atau deteksi otomatis saat `sessionStorage` kosong agar langsung meminta login ulang secara ramah.

### Tahap 2 — Keamanan, Backend & Ergonomi Mobile
5. **Pindahkan Upload Foto Drive ke Luar `ScriptLock` & Tambah Validasi Input (`backend/Code.gs`):**
   - Jalankan `ensureDrivePhotoUrl_` sebelum `lock.waitLock(...)` agar antrean tulis antar teknisi jauh lebih cepat, serta validasi `obj.id` wajib ada dan nilai meteran `>= 0`.
   - Batasi `?gas_api=` agar hanya berlaku setelah konfirmasi admin (bukan auto-overwrite diam-diam).
   - Evaluasi pengaktifan `REQUIRE_LOGIN_FOR_READ = true` dan `SENSITIVE_DOC_PRIVATE_MODE = true` jika data operasional RS bersifat internal.
6. **Perbaikan Ergonomi Mobile (`src/style.css`, `public/legacy/app.js`):**
   - Naikkan `min-height` tombol aksi lapangan (`Input Meter`, `Stasiun`, `Refresh`) minimal `44px`, rapikan layout hero mobile `"Mode Lihat Saja"`, dan perbaiki label `"Stok Material"` di sidebar agar tidak terpotong.

### Tahap 3 — Kebersihan Kode & Performa
7. **Bersihkan Dead Code:**
   - Hapus `SmartCommandHub.tsx`, `QrScannerModal.tsx`, `fmsDataReader.ts`, CSS yang tidak terpakai di `src/style.css`, serta hapus `jsqr` dari `package.json`.
   - Perbarui pesan versi `Rev.23` → `Rev.24` dan samakan teks `"18 Sistem"` → `"20 Sistem"` di Ceklis Harian.

---

> **Catatan:** Sesuai instruksi Anda, **belum ada satu pun file kode yang diubah**. Silakan tinjau laporan di atas dan beri tahu bagian mana (atau seluruh tahap) yang ingin Anda setujui untuk saya eksekusi.

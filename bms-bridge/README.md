# Panduan Step-by-Step Integrasi BMS EcoStruxure 2.0 (100% Read-Only)

Paket ini menghubungkan **Schneider Electric EcoStruxure Building Operation (EBO) 2.0** di PC BMS ke **Sistem Pelaporan Terpadu FMS MHKN** secara **100% Read-Only** tanpa alat tambahan dan tanpa `pip install`.

---

## Tahap 1 — Buat Akun Khusus Read-Only di EBO WorkStation (Wajib untuk Keamanan)
1. Buka **Building Operation WorkStation 2.0** di PC BMS (`MHKN - localhost`).
2. Klik menu atas **Window → Workspace → Engineering** (atau **View → System Tree**) agar daftar folder kiri muncul.
3. Buka **System → Domains → Local** (atau **Users**).
4. Buat user baru:
   - **Username:** `fms_readonly`
   - **Password:** buat password kuat (simpan di catatan Anda).
5. Beri hak akses **Read-Only** (hanya centang *Read*, **JANGAN** centang *Write / Force / Command / Delete*) pada root folder `MHKN`.
6. Uji login cepat: buka browser di PC BMS → `http://localhost/EcoStruxure/DataExchange` → masukkan `fms_readonly` dan password-nya. Jika tidak ditolak (tidak muncul prompt login ulang), berarti akun EWS siap dipakai.

---

## Tahap 2 — Buat Token BMS di Webapp FMS MHKN
1. Buka `https://fms.is-cool.dev` → login sebagai **Admin**.
2. Klik tombol **Admin Ops** (pojok kanan bawah).
3. Gulir ke bagian **Integrasi BMS EcoStruxure 2.0 (100% Read-Only)**.
4. Klik **Buat Token BMS Bridge**, lalu klik **Salin Token**.
5. Catat juga **URL Backend Google Apps Script (`/exec`)** yang tampil di bagian bawah panel **Admin Ops**.

---

## Tahap 3 — Pasang Folder `bms-bridge` di PC BMS Windows
1. Pastikan **Python 3** terpasang di PC BMS (cek lewat Command Prompt: ketik `python --version`). Jika belum ada, install dari `https://www.python.org/downloads/` dan centang **"Add python.exe to PATH"**.
2. Salin folder `bms-bridge` ini ke PC BMS, misalnya ke `C:\FMS-BMS-Bridge\`.
3. Di dalam folder `C:\FMS-BMS-Bridge\`, salin file `config.example.json` lalu ganti namanya menjadi **`config.json`**.
4. Buka `config.json` dengan Notepad dan isi 4 baris utama:
   - `ewsUsername`: `"fms_readonly"`
   - `ewsPassword`: password akun EBO read-only Anda
   - `gasApiUrl`: URL `/exec` Apps Script Anda
   - `bmsToken`: token yang disalin dari **Admin Ops**
   *(Jika `http://localhost/EcoStruxure/DataExchange` memakai HTTPS, ubah `ewsUrl` menjadi `https://localhost/EcoStruxure/DataExchange`.)*

---

## Tahap 4 — Scan Semua Sistem & Uji Kirim
1. Klik dua kali **`1-scan-semua-point.bat`**:
   - Skrip akan memindai seluruh sistem EBO secara read-only dan menyimpan daftar point ke `bms_points.json` (otomatis dikelompokkan: *Electrical / PM2200*, *Chiller*, *HVAC / AHU*, *Pompa & Tangki*, *Fire Alarm*, *MEP & Gas Medis*).
2. Klik dua kali **`2-tes-kirim-sekali.bat`**:
   - Jika muncul `[SUKSES] Terkirim ke Webapp FMS! ... point`, berarti koneksi berhasil!
3. Buka `https://fms.is-cool.dev` → klik tombol **`● Live BMS`** (pojok kiri atas) → seluruh data sistem BMS Anda akan tampil live!

---

## Tahap 5 — Jalankan Otomatis 24 Jam (Autostart Windows)
- Untuk tes langsung: klik dua kali **`3-jalankan-bridge.bat`** (kirim data otomatis tiap 2 menit).
- Agar otomatis jalan di background setiap PC BMS menyala tanpa perlu buka jendela CMD: klik dua kali **`4-pasang-autostart-windows.bat`**.
- Untuk menghapus autostart kapan saja, buka CMD lalu ketik: `schtasks /delete /tn "FMS_MHKN_BMS_Bridge" /f`.

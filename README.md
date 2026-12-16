# FMS Mayapada Hospital Kuningan (FMS MHKN) — Hybrid Web App

Arsitektur **Hybrid** untuk membebaskan aplikasi FMS MHKN dari batas ukuran file **550 KB Google Apps Script** sambil mempertahankan **100% database lama di Google Drive & 5 Google Sheets (`Database_FMS_MHKN`)** tanpa migrasi data.

## Arsitektur
- **Frontend (GitHub Pages — Bebas Limit 550 KB):** Vite + React + TypeScript (`src/` + `public/`), ringan tanpa kompresi LZMA, mendukung PWA di HP teknisi, dan siap dikembangkan per modul di `src/modules/`.
- **Backend API (`backend/Code.gs` Rev.32 di Google Apps Script):** JSON-RPC Gateway aman (`doPost`) dengan verifikasi HMAC `sessionToken`, perbaikan celah keamanan, dan optimasi performa (tanpa 27 panggilan `getAllData()` di dalam lock).
- **Database (100% Tetap di Google Drive):** Tetap membaca dan menulis ke 5 file Spreadsheet (`DB_Inti_User_Audit`, `DB_Operasional`, `DB_Utilitas_Energi`, `DB_Aset_PPM`, `DB_Biomedis_SDM_SPO`) dan seluruh folder lampiran Google Drive yang sudah ada.

---

## Panduan Deployment Aman (Zero Data Loss)

### Langkah 1 — Backup Database (Pencegahan)
Buka folder Google Drive **`Database_FMS_MHKN`**, lalu buat salinan (*Make a copy*) dari 5 file Spreadsheet Anda sebelum update script.

### Langkah 2 — Update `Code.gs` di Proyek Apps Script yang Lama
> **Penting:** Gunakan **proyek Apps Script yang lama** (jangan buat proyek baru) agar `ScriptProperties` yang menyimpan ID 5 Spreadsheet tetap utuh!

1. Buka editor Google Apps Script proyek FMS MHKN Anda.
2. Ganti seluruh isi `Code.gs` dengan isi file [`backend/Code.gs`](./backend/Code.gs).
3. *(Opsional untuk AI OCR kWh)*: Buka **Project Settings → Script Properties** lalu tambahkan `GEMINI_API_KEY`.
4. Klik **Deploy → Manage deployments → ikon Pensil (Edit) → Version: New version → Deploy**.
5. Pastikan pengaturan Web App:
   - **Execute as:** `Me` (akun pemilik Google Drive)
   - **Who has access:** `Anyone`
6. Salin **Web app URL** yang berakhiran `/exec`.
7. Uji kesehatan API dengan membuka `<URL_WEB_APP>?api=health` di browser — pastikan muncul JSON `"ok": true, "version": "Rev.32"`.

### Langkah 3 — Aktifkan GitHub Pages
1. Buka repositori GitHub Anda → **Settings → Secrets and variables → Actions → tab Variables**.
2. Klik **New repository variable**:
   - Name: `VITE_GAS_API_URL`
   - Value: tempel URL Web App Apps Script Anda (berakhiran `/exec`)
3. Buka **Settings → Pages → Build and deployment → Source: GitHub Actions**.
4. Push perubahan (atau jalankan workflow **Deploy FMS MHKN to GitHub Pages** di tab **Actions**).
5. Webapp baru Anda akan tayang di `https://<username>.github.io/<nama-repo>/`!

> **Tip:** Jika `VITE_GAS_API_URL` belum diset di GitHub Variables, saat halaman dibuka akan muncul layar konfigurasi visual untuk menempel URL Web App + tombol **Tes Koneksi API**.

---

## Pengembangan Lokal

```bash
npm install
cp .env.example .env
# Isi VITE_GAS_API_URL di .env
npm run dev
```

Build produksi:
```bash
npm run build
```

## Hak Cipta

© 2026 Selamet Efendi MHKN. Hak cipta dilindungi. Dilarang menghapus, mengubah, atau mengklaim kepemilikan tanpa izin pembuat. Pembuat: Selamet Efendi MHKN.

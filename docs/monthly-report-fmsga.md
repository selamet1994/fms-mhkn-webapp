# Laporan Bulanan FMSGA (MVP)

Menu **Laporan Bulanan FMSGA** membantu admin menyusun laporan bulanan 53 slide dari satu form, bukan mengedit PowerPoint satu per satu.

## Cara akses

- Login sebagai **admin**.
- Buka menu **Laporan**; tombol **Laporan Bulanan FMSGA** muncul di konteks laporan.
- Cadangan akses: tombol **Laporan PDF** → **Buka Laporan Bulanan FMSGA**.
- User biasa/tamu tidak melihat tombol ini. Kontribusi user biasa adalah tahap berikutnya bila dibutuhkan.

## Cara pakai bulanan

1. Pilih periode bulan/tahun.
2. Muat contoh November 2026 untuk melihat alur, duplikat bulan sebelumnya, atau kosongkan periode.
3. Isi bagian 1–8: ringkasan/ketenagaan, PE, PM/portal/top 3, breakdown/pekerjaan, facility tour/foto, utilitas, indikator/KPI/PDP, master/perizinan.
4. Buka **Cek Data**. Betulkan status `PERIKSA` atau jelaskan definisi angkanya.
5. Ekspor paket JSON untuk generator PPTX tahap berikut, CSV massal semua bagian, atau cetak ringkasan A4/PDF.
6. Simpan draft ke backend bila `backend/Code.gs` versi baru sudah dideploy.

## Draft lokal vs backend

- Draft **autosave per periode di localStorage browser** admin.
- Foto facility tour dikompresi untuk pratinjau lokal. Penyimpanan pratinjau dibatasi; bila penuh, nama file tetap tersimpan dan UI memberi peringatan.
- Backend Apps Script menyimpan draft ke sheet `MonthlyReports` di grup database Operasional dengan kolom `period`, `status`, `payloadGzipBase64`, `updatedAt`, `updatedBy`, `createdAt`.
- Payload backend **tanpa dataURL foto**; hanya metadata dan nama file baku seperti `FT-01-before.jpg`. Upload foto ke Drive adalah tahap berikutnya.
- Semua action backend laporan bulanan (`listMonthlyReportDrafts`, `getMonthlyReportDraft`, `saveMonthlyReportDraft`) **admin-only** memakai sesi HMAC yang sudah ada.

## Deploy backend setelah review

1. Review MVP lokal dulu; jangan deploy sebelum tampilan/alur disetujui.
2. Salin `backend/Code.gs` terbaru ke proyek Apps Script yang sama.
3. Deploy → Manage deployments → edit deployment aktif → **New version** → Deploy.
4. Login admin di web, buka Laporan Bulanan FMSGA, klik **Simpan Draft ke Backend**.
5. Verifikasi sheet `MonthlyReports` terbentuk dan tombol **Muat Daftar Backend** menampilkan periode tersebut.

## Batas MVP

- Generator PPTX 53 slide belum berjalan di browser. Paket JSON adalah input resmi untuk generator tahap berikut.
- Data web yang terdeteksi (laporan, portal, aset, ceklis, utilitas) ditampilkan sebagai petunjuk snapshot dan belum menimpa form otomatis, karena definisi angka laporan bulanan harus disamakan dulu.
- Akar masalah, action plan, dan catatan eksekutif tetap penilaian manusia.

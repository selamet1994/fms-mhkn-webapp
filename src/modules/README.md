# Folder Modul React + TypeScript (`src/modules/`)

Folder ini disiapkan untuk **pengembangan fitur baru** maupun **pembangunan ulang bertahap** (Strangler Fig Pattern) dari modul-modul lama di `public/legacy/app.js` tanpa lagi dibatasi limit 550 KB Google Apps Script.

## Cara Memanggil Backend Google Drive / Sheets dari Modul Baru

Gunakan helper `callGas` dari `src/services/gasBridge.ts`:

```ts
import { callGas } from '../services/gasBridge';

// Contoh membaca modul Aset / PPM
const data = await callGas<{ ok: boolean; fmsAssets: unknown[] }>('getModuleData', 'aset');

// Contoh menyimpan laporan (sessionToken otomatis dikirim oleh gasBridge)
await callGas('saveReport', reportPayload);
```

## Urutan Migrasi Modul yang Disarankan (Tahap Berikutnya)
1. **Gelombang 1:** Auth, Layout Shell, Dashboard & Mode TV, Laporan Harian, Tiket Portal
2. **Gelombang 2:** Inventory & Stok, Utilitas Energi (PDAM/kWh/Solar/Panel/Limbah), Ceklis Harian, Roster
3. **Gelombang 3:** PPM HVAC/MEP/PANEL, Aset FMS, As-Built Drawing, Berita Acara Vendor, Uji Fungsi & Histori Alat
4. **Gelombang 4:** Biomedis, SPO, Training, Technical Meeting, Kuis Mingguan, Admin & Audit Log

## Laporan Bulanan FMSGA

`MonthlyReportModal.tsx` adalah modul lazy khusus admin untuk menyusun laporan bulanan FMSGA: draft lokal per periode, cek data, ekspor JSON/CSV, cetak ringkasan A4, dan sinkronisasi draft ke sheet `MonthlyReports` melalui Apps Script. Panduan lengkap: `docs/monthly-report-fmsga.md`.

## KPI Keandalan Alat Utilitas Gedung

`KpiKeandalanModal.tsx` adalah modul lazy dengan item menu sidebar tersendiri
"KPI Keandalan Utilitas" di grup Utilitas & Energi (sejajar Air & KWH/KWH
Panel/Uji Fungsi/Tools IKE, hanya tampil untuk pengguna login; item legacy
menavigasi ke view `kpi-keandalan-utilitas` dan isinya tampil sebagai halaman
menu biasa penuh di area konten utama, bukan pop-up).
Metodenya sama persis dengan KPI Keandalan biomedis web IPM/PPM v2.1.1: log
downtime Unplanned/Planned dua tahap (BERLANGSUNG -> Selesai Sekarang,
estimasi elapsed hidup + proyeksi, log berlangsung tidak masuk angka final),
rekap uptime target 98%, cetak A4 landscape, unduh Excel/CSV. Bedanya alatnya
utilitas gedung: daftar bawaan contoh (Genset, Chiller, AHU, Boiler, Lift,
UPS, Pompa Air, STP/WTP, Panel Distribusi, Fire Alarm) bisa diubah admin,
alat tambahan dipilih dari data Aset FMS (referensi id aset, tanpa duplikasi
master) atau ditambah manual bila belum terdaftar. Data tersimpan di sheet
`KPI_Downtime_Logs` + `KPI_Keandalan_Config` (DB_Biomedis_SDM_SPO) lewat RPC
`getKpiKeandalanData`/`saveKpiDowntimeLog`/`deleteKpiDowntimeLog` (USER/ADMIN)
dan `saveKpiDeviceConfig` (khusus ADMIN). Data awal kosong + tepat 1 contoh
terhapus permanen. Cache + antrean mutasi offline di localStorage.

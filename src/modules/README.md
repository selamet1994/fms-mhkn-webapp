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

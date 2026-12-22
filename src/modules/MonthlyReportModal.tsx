import React, { useEffect, useMemo, useRef, useState } from 'react';
import { callGas } from '../services/gasBridge';

export interface MonthlyReportSnapshotHint {
  month: string;
  reportsThisMonth: number;
  portalTotal: number;
  portalOpen: number;
  fmsAssets: number;
  biomedisAssets: number;
  checklistRecords: number;
  utilityLogs: number;
}

interface Props {
  open: boolean;
  userName?: string;
  snapshotHint?: MonthlyReportSnapshotHint;
  onClose: () => void;
}

type Status = 'Draft' | 'Siap Review' | 'Final';
type Row = Record<string, string | number | null>;

interface MonthlyDraft {
  schemaVersion: 1;
  period: string;
  status: Status;
  isExample: boolean;
  updatedAt: string;
  title: string;
  preparedBy: string;
  executiveNotes: string;
  staffing: Row[];
  pe: { complaints: number; percent: number; chartValue: number; rows: Row[]; previousOpen: Row[] };
  pm: { reportedCompliance: number; rows: Row[] };
  portal: {
    total: number; release: number; inProgress: number; completed: number; closed: number;
    ytdTotal: number; ytdRelease: number; ytdInProgress: number; ytdCompleted: number; ytdClosed: number;
    responseTime: string; completedTime: string; responseYtd: string; completedYtd: string; procurementNotes: string;
  };
  top3: Row[];
  breakdown: Row[];
  breakdownRates: Row[];
  selfAssessment: Row[];
  works: Row[];
  asBuilt: Row[];
  facilityTour: Row[];
  utilities: {
    areaM2: number;
    electricity: Row; electricityPrevTotal: number;
    tenant: Row; tenantPrevKwh: number;
    water: Row; waterPrevCost: number;
    solar: Row;
    gas: Row[];
  };
  indicators: Row[];
  kpi: {
    ikeReported: number; bastPercent: number; bastReportedRating: number;
    infraredDone: number; infraredTotal: number; codeRed: number | null;
    temperatureRating: number; budgetPercent: number | null;
  };
  calibration: { required: number; done: number; note: string };
  equipmentDamage: Row[];
  master: { organization: string; targets: string; grounding: string; permits: Row[] };
}

const MONTHS = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
const STORAGE_PREFIX = 'fms_monthly_report_draft_v1_';
const LAST_PERIOD_KEY = 'fms_monthly_report_last_period_v1';
const MAX_PHOTO_DATA_CHARS = 240000;
const MAX_LOCAL_PHOTO_CHARS = 2600000;

const uid = () => Math.random().toString(36).slice(2, 10);
const num = (v: unknown) => {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};
const fmt = (v: number, digits = 0) => v.toLocaleString('id-ID', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const pct = (v: number, digits = 2) => `${fmt(v * 100, digits)}%`;
const periodLabel = (period: string) => {
  const [y, m] = period.split('-').map(Number);
  return `${MONTHS[(m || 1) - 1] || ''} ${y || ''}`.trim();
};
const daysInPeriod = (period: string) => {
  const [y, m] = period.split('-').map(Number);
  return y && m ? new Date(y, m, 0).getDate() : 30;
};
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const row = (values: Record<string, string | number | null>): Row => ({ id: uid(), ...values });

const permitSample: Array<[string, string, string]> = [
  ['Izin Mendirikan Bangunan','Seumur hidup','Masih aktif'],['Izin Mendirikan Rumah Sakit Umum','Seumur hidup','Masih aktif'],
  ['Izin operasional RS umum kelas C','9 Apr 2030','Masih aktif'],['Izin Pembuangan Limbah Cair (IPLC)','Seumur hidup','Masih aktif'],
  ['Izin Genset 1 (SDM)','5 Des 2029','Masih aktif'],['Izin Genset 2 (SDM)','5 Des 2029','Masih aktif'],
  ['Izin Genset 1 (Disnaker)','23 Mei 2030','Masih aktif'],['Izin Genset 2 (Disnaker)','23 Mei 2030','Masih aktif'],
  ['Izin Instalasi Pemadam Kebakaran / Hydrant','31 Jan 2027','Menunggu jadwal pengecekan'],['Izin Fire Alarm Kebakaran','31 Jan 2027','Menunggu jadwal pengecekan'],
  ['Sertifikat Laik Operasi (Listrik)','6 Sep 2029','Masih aktif'],['Izin Operasional Penyediaan Tenaga Listrik','23 Mei 2030','Masih aktif'],
  ['Izin Lift Bed 1','7 Jan 2027','Menunggu jadwal pengecekan'],['Izin Lift Bed 2','7 Jan 2027','Menunggu jadwal pengecekan'],
  ['Izin Elevator Passenger 1','7 Jan 2027','Menunggu jadwal pengecekan'],['Izin Elevator Passenger 2','7 Jan 2027','Menunggu jadwal pengecekan'],
  ['Izin Elevator Passenger 3','7 Jan 2027','Menunggu jadwal pengecekan'],['Izin Elevator Service 1','7 Jan 2027','Menunggu jadwal pengecekan'],
  ['Izin Elevator Service 2','7 Jan 2027','Menunggu jadwal pengecekan'],['Izin Elevator Passenger 1 (baru)','24 Okt 2027','Masih aktif'],
  ['Izin Elevator Passenger 2 (baru)','22 Okt 2027','Masih aktif'],['Izin Penyalur Petir','Agu 2027','Masih aktif'],
  ['Izin Penyimpanan Sementara Limbah B3','Seumur hidup','Masih aktif'],['Izin Lingkungan','Seumur hidup','Masih aktif'],
  ['Izin radiologi densitas tulang / gigi intra oral','4 Apr 2028','Masih aktif'],['Izin radiologi diagnostik/intervensional','9 Nov 2027','Masih aktif'],
  ['Perizinan Rintek','Seumur hidup','Masih aktif'],['Perizinan Ambulance B 1792 SIX','12 Des 2028','Masih aktif'],
  ['Perizinan Ambulance B 1794 SIX','20 Mei 2028','Masih aktif'],['SKK','Mei 2027','Masih aktif'],
  ['Izin Dumbwaiter 1','Agu 2027','Masih aktif'],['Izin Dumbwaiter 2','Agu 2027','Masih aktif'],
  ['Izin Bejana Tekan 1','25 Jan 2027','Menunggu jadwal pengecekan'],['Izin Bejana Tekan 2','25 Jan 2027','Menunggu jadwal pengecekan'],
  ['Izin Gondola 1','27 Jan 2027','Menunggu jadwal pengecekan'],['Izin Gondola 2','20 Mei 2027','Masih aktif'],
  ['IMB Reklame Logo depan pagar 12 m²','27 Mei 2027','Masih aktif'],['IMB Reklame Logo depan gedung 33 m²','12 Jun 2027','Masih aktif'],
  ['IMB Reklame Logo samping gedung 42,90 m²','27 Mei 2027','Masih aktif'],['IMB Reklame Pylon 22 m²','27 Mei 2030','Masih aktif'],
  ['Pulsa ambulance GPS B 1792 SIX','1 Mar 2027','Masih aktif'],['Pulsa ambulance GPS B 1794 SIX','1 Sep 2027','Masih aktif'],
];

const facilitySample: Array<[string, string, string]> = [
  ['Radiologi Lantai 2','2026-11-26','Dinding lift biru lt.2 gompal'],['Radiologi Lantai 2','2026-11-26','Pintu masuk lift bed lt.2 list pintu retak'],
  ['Radiologi Lantai 2','2026-11-26','Sealant retak pintu Doctor Room Lantai 2'],['Radiologi Lantai 2','2026-11-26','Noda plafond di depan doctor room'],
  ['Radiologi Lantai 2','2026-11-26','Dinding pintu X-Ray retak'],['Radiologi Lantai 2','2026-11-26','Dinding pintu ruang ganti gompal'],
  ['Radiologi Lantai 2','2026-11-26','Cat dinding ruang ganti radiologi bernoda'],['Radiologi Lantai 2','2026-11-26','Dinding dekat pintu X-Ray retak'],
  ['Radiologi Lantai 2','2026-11-26','Dinding/gypsum di R. X-Ray tidak rata'],['Radiologi Lantai 2','2026-11-26','Dinding R. Tunggu gompal'],
  ['Radiologi Lantai 2','2026-11-26','Dinding samping toilet pria retak/pecah'],['Radiologi Lantai 2','2026-11-26','Plafon kondensasi dan cat plafon tidak rata'],
  ['Radiologi Lantai 2','2026-11-26','Dinding kotor di ruang operator fluoroskopi lt.2'],['Radiologi Lantai 2','2026-11-26','Dinding belang pintu koridor timur lantai 2'],
  ['Radiologi Lantai 2','2026-11-26','Dinding retak di koridor lantai 2 ke radiologi'],['Lantai 3','2026-11-20','Vinyl retak di room 10 poli lt.3'],
  ['Lantai 3','2026-11-20','Sealant ulang pinggiran wastafel sink pantry lab (rembes ke bawah)'],['Lantai 3','2026-11-20','Dinding terkelupas di Ns Poli Obgyn Lt.3'],
  ['Lantai 3','2026-11-20','Cat belang di dekat wastafel lab'],['Lantai 3','2026-11-20','Cat ulang tembok setengah di lab'],
  ['Lantai 3','2026-11-20','Cat belang ruang Kanit lab lt.3'],['Lantai 3','2026-11-20','Dinding pembatas waiting room gompal'],
  ['Lantai 3','2026-11-20','Pintu tidak bisa tertutup'],['Lantai 3','2026-11-20','Cover stopkontak di ruang panel lt.3'],
];

function masterDefaults(): MonthlyDraft['master'] {
  return {
    organization: 'Kadep FMS-GA Suwari, S.T; Kanit FMS Selamet Efendi; Kanit GA Uly Puspita Sari; Kanit K3L Dedi Handoko; teknisi MEP/HVAC/Sipil/Biomedis; housekeeping, gardener/driver, security, cleaning/pest control, kesling, admin.',
    targets: 'Peralihan daya darurat ≤20 detik target 100%. IPM Biomedis target 90%. Kalibrasi target 90%, pelaksanaan 1×/tahun. IKE standar 380 kWh/m²/tahun (±32 kWh/m²/bulan).',
    grounding: 'Area kritis <0,2 Ω; instalasi penting <1 Ω; instalasi umum <2 Ω; peralatan medis <0,1 Ω (leakage <0,5 mA); penangkal petir <5 Ω; area sensitif <1 Ω.',
    permits: permitSample.map(([name, expiry, status], i) => row({ no: i + 1, name, expiry, status })),
  };
}

function blankDraft(period: string): MonthlyDraft {
  return {
    schemaVersion: 1, period, status: 'Draft', isExample: false, updatedAt: new Date().toISOString(),
    title: 'Laporan FMSGA — Mayapada Hospital Kuningan', preparedBy: 'Selamet Efendi (Kanit FMS)', executiveNotes: '',
    staffing: ['Sipil','Elektrik/Elektronik','HVAC','Biomedis','Daily Worker'].map((category) => row({ category, inhouse: 0, outsource: 0, note: '' })),
    pe: { complaints: 0, percent: 0, chartValue: 0, rows: [], previousOpen: [] },
    pm: { reportedCompliance: 0, rows: ['MEP','HVAC','LIFT'].map((category) => row({ category, scheduled: 0, done: 0, note: '' })) },
    portal: { total: 0, release: 0, inProgress: 0, completed: 0, closed: 0, ytdTotal: 0, ytdRelease: 0, ytdInProgress: 0, ytdCompleted: 0, ytdClosed: 0, responseTime: '', completedTime: '', responseYtd: '', completedYtd: '', procurementNotes: '' },
    top3: [1,2,3].map((rank) => row({ rank, category: '', tickets: 0, dominant: '', rootCause: '', actionPlan: '' })),
    breakdown: ['GENSET','CHILLER','AHU/FCU','LIFT','POMPA','MCFA','UPS','ESKALATOR','BOILER','HEAT PUMP'].map((equipment) => row({ equipment, startDate: '', cause: '', action: '', status: '' })),
    breakdownRates: [['Genset',2],['Chiller',4],['AHU/FCU',105],['AC Split',24],['Lift',9],['Pompa',89],['MCFA',2],['UPS Sentral',7],['Heat Pump',3]].map(([category,total]) => row({ category, total, damaged: 0, note: '' })),
    selfAssessment: [['Chiller',4],['CCTV',178],['Elektronik',4],['Trafo & Cubicle',2],['Alarm',3],['Pompa',56],['Genset',2],['UPS',7],['Panel Listrik',92],['Gondola',2],['Lift',9],['Exhaust Fan',5],['HVAC',130]].map(([category,total]) => row({ category, total, prevGood: 0, prevBad: 0, good: 0, bad: 0, note: '' })),
    works: [], asBuilt: [], facilityTour: [],
    utilities: {
      areaM2: 16091.43,
      electricity: row({ wbp: 0, lwbp: 0, cost: 0, bor: 0 }), electricityPrevTotal: 0,
      tenant: row({ kwh: 0, cost: 0 }), tenantPrevKwh: 0,
      water: row({ volume: 0, tariff: 17500, billedCost: 0 }), waterPrevCost: 0,
      solar: row({ recordedStock: 0, added: 0, used: 0, cost: 0, note: '' }),
      gas: [['Oksigen liquid (m³)',0],['Oksigen tabung 6 m³',0],['Oksigen tabung 1 m³',0],['Oksigen tabung 0,5 m³',0],['Oksigen tabung 0,25 m³',0],['CO₂ (20 kg)',0],['N₂O (20 kg)',0],['N₂ 6 m³',0]].map(([name,previousYtd]) => row({ name, current: 0, previousYtd })),
    },
    indicators: [
      row({ name: 'FMS — Keberhasilan peralihan daya listrik darurat ≤20 detik', target: 100, achievement: 0, followUp: '' }),
      row({ name: 'Biomedis — Kepatuhan inspeksi & pemeliharaan preventif (IPM)', target: 90, achievement: 0, followUp: '' }),
      row({ name: 'Biomedis — Kepatuhan kalibrasi alat medis', target: 90, achievement: null, followUp: '' }),
    ],
    kpi: { ikeReported: 0, bastPercent: 0, bastReportedRating: 0, infraredDone: 0, infraredTotal: 99, codeRed: null, temperatureRating: 0, budgetPercent: null },
    calibration: { required: 0, done: 0, note: '' }, equipmentDamage: [], master: masterDefaults(),
  };
}

function sampleDraft(): MonthlyDraft {
  const d = blankDraft('2026-11');
  d.isExample = true;
  d.executiveNotes = 'Breakdown kritis: 1 kompresor chiller mati sejak 7 Agustus 2026, downtime 116 hari, menunggu kompresor tiba akhir Desember 2026.\nPM compliance November 58,24% (riwayat slide); perlu perhatian karena turun dari Oktober 76,04%.\nFacility tour November: 24 temuan di Radiologi Lantai 2 dan Lantai 3, seluruhnya tercatat Done.';
  d.staffing = [['Sipil',2,7],['Elektrik/Elektronik',1,1],['HVAC',1,1],['Biomedis',3,0],['Daily Worker',0,0]].map(([category,inhouse,outsource]) => row({ category, inhouse, outsource, note: '' }));
  d.pe = {
    complaints: 9, percent: 0.3, chartValue: 0,
    rows: [
      row({ month: 'NOV', area: 'IPD', complaint: 'Pasien mengeluhkan fitur bell pemanggil perawat tidak berfungsi dengan baik', rootCause: '', action: 'Sudah dilakukan pengecekan', status: 'Done' }),
      row({ month: 'NOV', area: 'IPD', complaint: 'Refill tissue kamar perawatan lama, pasien menunggu lebih dari 1 jam', rootCause: 'Saat permintaan, HCA sedang di luar area IPD', action: 'Edukasi ulang petugas', status: 'Done' }),
      row({ month: 'NOV', area: 'OPD', complaint: 'Lahan parkir belakang kurang proper dan bau sampah', rootCause: '', action: 'Koordinasi pembuangan sampah area belakang', status: 'Done' }),
    ],
    previousOpen: [row({ month: 'OKT', area: '-', complaint: '-', rootCause: '-', action: '-', status: 'Done' })],
  };
  d.pm = { reportedCompliance: 58.24, rows: [
    row({ category: 'MEP', scheduled: 121, done: 66, note: '' }), row({ category: 'HVAC', scheduled: 54, done: 34, note: '' }),
    row({ category: 'LIFT', scheduled: 9, done: 9, note: 'Slide menulis selesai 100%; jumlah diisi 9.' }),
  ]};
  d.portal = { total: 565, release: 0, inProgress: 5, completed: 3, closed: 551, ytdTotal: 5507, ytdRelease: 0, ytdInProgress: 10, ytdCompleted: 3, ytdClosed: 5466, responseTime: '6:47:00', completedTime: '14:20:00', responseYtd: '5:28:55', completedYtd: '25:41:21', procurementNotes: 'Pengadaan bel pasien 8005, 8002 (perbaikan); kaca box hidran pecah; washer bocor; sink rembes.' };
  d.top3 = [
    row({ rank: 1, category: 'Sipil', tickets: 185, dominant: 'Dinding retak/gompal dan cat belang/terkelupas; lonjakan perapihan ruangan', rootCause: 'Okupasi tinggi dan kebutuhan akreditasi/relokasi area', actionPlan: 'Inspeksi preventif mingguan per lantai; pelumasan engsel; touch-up dinding/koridor' }),
    row({ rank: 2, category: 'Electrical', tickets: 78, dominant: 'Penambahan titik stop kontak dan perapihan kabel', rootCause: 'Penambahan perangkat kerja dan kebutuhan akreditasi', actionPlan: 'Asesmen daya & jalur kabel; checklist PM electrical; cek terminal stop kontak' }),
    row({ rank: 3, category: 'Plumbing', tickets: 62, dominant: 'Wastafel/sink/keran dan bak mandi bayi rembes, bocor, mampet, atau mati', rootCause: 'Keausan seal, valve, selang jet shower, dan mekanisme flusher', actionPlan: 'Stok seal, jet shower, cartridge, valve, kit flusher; flushing/cleanout' }),
  ];
  d.breakdown = d.breakdown.map((r) => String(r.equipment) === 'CHILLER'
    ? { ...r, startDate: '2026-08-07', cause: 'Satu kompresor mati', action: 'Penggantian kompresor baru', status: 'Menunggu kompresor indent (PT JTI), tiba akhir Desember 2026' }
    : { ...r, cause: '-', action: '-', status: '-' });
  d.breakdownRates = d.breakdownRates.map((r) => ({ ...r, damaged: String(r.category) === 'Chiller' ? 1 : 0, note: String(r.category) === 'Pompa' ? 'Self assessment menulis 56.' : '' }));
  d.selfAssessment = [
    ['Chiller',4,3,1,3,1,'Kompresor mati 1 unit'],['CCTV',178,173,6,172,5,'Passenger E dan C mati, pengadaan part oleh IT'],
    ['Elektronik',4,4,0,4,0,''],['Trafo & Cubicle',2,2,0,2,0,''],['Alarm',3,1,0,4,0,''],['Pompa',56,56,0,56,0,''],
    ['Genset',2,2,0,2,0,''],['UPS',7,7,0,7,0,''],['Panel Listrik',92,92,0,92,0,''],['Gondola',2,2,0,2,0,''],
    ['Lift',9,9,0,9,0,''],['Exhaust Fan',5,5,0,5,0,''],['HVAC',130,130,0,130,0,''],
  ].map(([category,total,prevGood,prevBad,good,bad,note]) => row({ category,total,prevGood,prevBad,good,bad,note }));
  d.works = [
    row({ status: 'Completed', description: 'Investigasi teknis ATS & event log trip MicroLogic ACB Panel PUTR 2 bersama vendor', done: 'Uji fungsi ATS Tes 1 & Tes 2; trip terkonfirmasi proteksi Instantaneous Overcurrent (Ii)', targetDate: '', plan: 'Dokumentasi hasil investigasi', note: '' }),
    row({ status: 'On progress', description: 'Perbaikan vinyl Lt. 7, 8 IGD', done: 'Perencanaan budget', targetDate: '', plan: 'Pemasangan vinyl baru dan perataan welding sambungan', note: '' }),
    row({ status: 'On progress', description: 'Penambahan smoke detector', done: 'Perencanaan budget', targetDate: '', plan: 'Masuk project renovasi', note: '' }),
    row({ status: 'On progress', description: 'Penuangan chemical untuk chiller', done: 'Proses blowdown', targetDate: '2026-12-30', plan: 'On progress blowdown (chemical dari Navto)', note: '' }),
    row({ status: 'On progress', description: 'Gangguan flicker jalur transmisi PLN memicu trip', done: 'Inspeksi ACB dan thermography Panel PUTR 2', targetDate: '2026-11-12', plan: 'Koordinasi PLN; monitoring panel utama; evaluasi mitigasi', note: 'Di luar kendali langsung RS' }),
  ];
  d.asBuilt = [
    row({ project: 'ICCU & IGD', location: 'Lt. 1', contractor: 'PT. KANAKA', bastDate: '2026-07-03', document: 'Sipil: Ya, Sesuai', note: 'Sipil dan arsitek' }),
    row({ project: 'ICCU & IGD', location: 'Lt. 1', contractor: 'PT. Lunto', bastDate: '2026-07-20', document: 'MEP: Ya, Sesuai', note: 'MEP' }),
    row({ project: 'ICCU & IGD', location: 'Lt. 1', contractor: 'PT. Ayari', bastDate: '2026-08-04', document: '-', note: 'Gas medis' }),
    row({ project: 'ICCU & IGD', location: 'Lt. 1', contractor: 'PT. Limas', bastDate: '2026-10-08', document: '-', note: 'Pintu' }),
  ];
  d.facilityTour = facilitySample.map(([location,date,finding], i) => row({
    no: i + 1, location, date, finding, status: 'Done', note: '',
    beforeName: `FT-${String(i + 1).padStart(2,'0')}-before.jpg`, afterName: `FT-${String(i + 1).padStart(2,'0')}-after.jpg`,
    beforeDataUrl: '', afterDataUrl: '',
  }));
  d.utilities.electricity = row({ wbp: 75814, lwbp: 364276, cost: 467687561, bor: 50 });
  d.utilities.electricityPrevTotal = 462484;
  d.utilities.tenant = row({ kwh: 12190.1, cost: 13018277 }); d.utilities.tenantPrevKwh = 11033;
  d.utilities.water = row({ volume: 2642, tariff: 17500, billedCost: 46235000 }); d.utilities.waterPrevCost = 50487500;
  d.utilities.solar = row({ recordedStock: 3580, added: 0, used: 320, cost: 2352160, note: 'Pemanasan genset tanpa beban ≤30 menit, 2 unit' });
  d.utilities.gas = [
    ['Oksigen liquid (m³)',1601,13403],['Oksigen tabung 6 m³',3,7],['Oksigen tabung 1 m³',8,161],['Oksigen tabung 0,5 m³',0,0],
    ['Oksigen tabung 0,25 m³',0,0],['CO₂ (20 kg)',3,18],['N₂O (20 kg)',0,9],['N₂ 6 m³',0,1],
  ].map(([name,current,previousYtd]) => row({ name, current, previousYtd }));
  d.indicators = [
    row({ name: 'FMS — Keberhasilan peralihan daya listrik darurat ≤20 detik', target: 100, achievement: 100, followUp: 'Training, praktik, instruksi kerja, dan uji fungsi mingguan 30 menit.' }),
    row({ name: 'Biomedis — Kepatuhan inspeksi & pemeliharaan preventif (IPM)', target: 90, achievement: 90, followUp: 'Semua preventif alat terlaksana sesuai schedule.' }),
    row({ name: 'Biomedis — Kepatuhan kalibrasi alat medis', target: 90, achievement: null, followUp: 'Kalibrasi tahunan selesai September 2026; slide menyebut 450 alat, laporan kalibrasi 420.' }),
  ];
  d.kpi = { ikeReported: 26.13, bastPercent: 80, bastReportedRating: 4, infraredDone: 98, infraredTotal: 99, codeRed: null, temperatureRating: 5, budgetPercent: null };
  d.calibration = { required: 450, done: 420, note: 'Kalibrasi tahunan September 2026. Selisih 30 alat perlu dijelaskan definisinya.' };
  d.equipmentDamage = [
    row({ type: 'Medis', name: 'VO2MAX', damage: 'Hasil analisa tidak sesuai; tube sampling line bengkok', damagedDate: '2026-11-17', doneDate: '2026-12-30', status: 'Progress', note: 'BA kerusakan diserahkan ke unit MMCK untuk pengajuan' }),
    row({ type: 'Medis', name: 'Lympastym', damage: 'Chamber tidak terdeteksi', damagedDate: '2026-11-04', doneDate: '2026-11-04', status: 'Done', note: 'File system formatting + restart' }),
    row({ type: 'Medis', name: 'Infrared', damage: 'Lampu putus', damagedDate: '2026-11-06', doneDate: '2026-11-06', status: 'Done', note: 'Ganti lampu infrared baru' }),
    row({ type: 'Medis', name: 'USG', damage: 'Blue screen', damagedDate: '2026-11-24', doneDate: '2026-11-25', status: 'Done', note: 'Re-instal ulang' }),
  ];
  return d;
}

function normalizeDraft(raw: unknown, fallbackPeriod: string): MonthlyDraft {
  const base = blankDraft(fallbackPeriod);
  if (!raw || typeof raw !== 'object') return base;
  const incoming = raw as Partial<MonthlyDraft>;
  const merged = { ...base, ...incoming } as MonthlyDraft;
  merged.pe = { ...base.pe, ...(incoming.pe || {}) };
  merged.pm = { ...base.pm, ...(incoming.pm || {}) };
  merged.portal = { ...base.portal, ...(incoming.portal || {}) };
  merged.utilities = { ...base.utilities, ...(incoming.utilities || {}) };
  merged.kpi = { ...base.kpi, ...(incoming.kpi || {}) };
  merged.calibration = { ...base.calibration, ...(incoming.calibration || {}) };
  merged.master = { ...base.master, ...(incoming.master || {}) };
  return merged;
}

function stripPhotoData(draft: MonthlyDraft): MonthlyDraft {
  const copy = clone(draft);
  copy.facilityTour = copy.facilityTour.map((r) => ({ ...r, beforeDataUrl: '', afterDataUrl: '' }));
  return copy;
}

function localDraftForStorage(draft: MonthlyDraft): { draft: MonthlyDraft; photosTrimmed: boolean } {
  let total = 0;
  let trimmed = false;
  const copy = clone(draft);
  copy.facilityTour = copy.facilityTour.map((r) => {
    const next = { ...r };
    (['beforeDataUrl','afterDataUrl'] as const).forEach((key) => {
      const value = String(next[key] || '');
      if (!value) return;
      if (total + value.length > MAX_LOCAL_PHOTO_CHARS) {
        next[key] = '';
        trimmed = true;
      } else {
        total += value.length;
      }
    });
    return next;
  });
  return { draft: copy, photosTrimmed: trimmed };
}

function downloadText(filename: string, content: string, type: string) {
  const blob = new Blob(['\ufeff' + content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

const csvCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const csvRows = (rows: unknown[][]) => rows.map((r) => r.map(csvCell).join(',')).join('\n');

async function compressPhoto(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const maxSide = 1000;
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Browser tidak mendukung pratinjau foto.');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  let quality = 0.74;
  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  while (dataUrl.length > MAX_PHOTO_DATA_CHARS && quality > 0.42) {
    quality -= 0.08;
    dataUrl = canvas.toDataURL('image/jpeg', quality);
  }
  if (dataUrl.length > MAX_PHOTO_DATA_CHARS) {
    throw new Error('Foto masih terlalu besar setelah dikompresi. Gunakan foto yang lebih kecil.');
  }
  return dataUrl;
}

const Field: React.FC<{
  label: string; value: string | number | null; type?: string; step?: string; min?: string;
  placeholder?: string; onChange: (value: string) => void;
}> = ({ label, value, type = 'text', step, min, placeholder, onChange }) => (
  <label className="fms-monthly-field">
    <span>{label}</span>
    <input type={type} step={step} min={min} placeholder={placeholder} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
  </label>
);

const TextField: React.FC<{ label: string; value: string; rows?: number; onChange: (value: string) => void }> = ({ label, value, rows = 3, onChange }) => (
  <label className="fms-monthly-field fms-monthly-field-wide">
    <span>{label}</span>
    <textarea rows={rows} value={value} onChange={(e) => onChange(e.target.value)} />
  </label>
);

const Metric: React.FC<{ label: string; value: string; hint?: string }> = ({ label, value, hint }) => (
  <div className="fms-monthly-metric"><span>{label}</span><strong>{value}</strong>{hint && <small>{hint}</small>}</div>
);

interface CheckItem { area: string; label: string; a: string; b: string; ok: boolean; action: string }

function ratingIke(v: number) { return v <= 15 ? 5 : v <= 18 ? 4 : v <= 20 ? 3 : v <= 25 ? 2 : 1; }
function ratingPercent(v: number, cutoffs: [number, number, number, number]) {
  return v >= cutoffs[0] ? 5 : v >= cutoffs[1] ? 4 : v >= cutoffs[2] ? 3 : v >= cutoffs[3] ? 2 : 1;
}

const SECTIONS = [
  ['ringkasan','1 · Ringkasan'],['pe','2 · PE Keluhan'],['pm','3 · PM & Portal'],['breakdown','4 · Breakdown'],
  ['tour','5 · Facility Tour'],['utilitas','6 · Utilitas'],['kpi','7 · Indikator & KPI'],['master','8 · Master'],
  ['cek','9 · Cek Data'],['ekspor','10 · Ekspor'],
] as const;
type SectionId = typeof SECTIONS[number][0];

export const MonthlyReportModal: React.FC<Props> = ({ open, userName = '', snapshotHint, onClose }) => {
  const [section, setSection] = useState<SectionId>('ringkasan');
  const [draft, setDraft] = useState<MonthlyDraft>(() => sampleDraft());
  const [notice, setNotice] = useState('Contoh November 2026 dimuat untuk review. Draft tersimpan otomatis di browser ini.');
  const [syncState, setSyncState] = useState<'lokal' | 'menyimpan' | 'tersinkron' | 'backend-belum'>('lokal');
  const [backendPeriods, setBackendPeriods] = useState<Array<{ period: string; status: string; updatedAt: string; updatedBy: string }>>([]);
  const [busy, setBusy] = useState(false);
  const loadedRef = useRef(false);

  useEffect(() => {
    if (!open || loadedRef.current) return;
    loadedRef.current = true;
    try {
      const lastPeriod = localStorage.getItem(LAST_PERIOD_KEY) || '2026-11';
      const raw = localStorage.getItem(STORAGE_PREFIX + lastPeriod);
      if (raw) {
        setDraft(normalizeDraft(JSON.parse(raw), lastPeriod));
        setNotice(`Draft lokal ${periodLabel(lastPeriod)} dimuat dari browser ini.`);
      }
    } catch {
      setNotice('Draft lokal tidak terbaca; contoh November 2026 ditampilkan.');
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      try {
        const prepared = localDraftForStorage({ ...draft, updatedAt: new Date().toISOString() });
        localStorage.setItem(STORAGE_PREFIX + draft.period, JSON.stringify(prepared.draft));
        localStorage.setItem(LAST_PERIOD_KEY, draft.period);
        if (prepared.photosTrimmed) {
          setNotice('Draft tersimpan lokal. Sebagian pratinjau foto tidak ikut disimpan karena batas browser; nama file foto tetap tersimpan.');
        }
      } catch {
        setNotice('Draft belum bisa disimpan di browser (penyimpanan penuh). Ekspor JSON sebagai cadangan.');
      }
    }, 450);
    return () => window.clearTimeout(timer);
  }, [draft, open]);

  useEffect(() => {
    if (!open) return;
    document.body.classList.add('fms-monthly-open');
    return () => document.body.classList.remove('fms-monthly-open');
  }, [open]);

  const calc = useMemo(() => {
    const staffingIn = draft.staffing.reduce((s, r) => s + num(r.inhouse), 0);
    const staffingOut = draft.staffing.reduce((s, r) => s + num(r.outsource), 0);
    const pmScheduled = draft.pm.rows.reduce((s, r) => s + num(r.scheduled), 0);
    const pmDone = draft.pm.rows.reduce((s, r) => s + num(r.done), 0);
    const pmCompliance = pmScheduled ? pmDone / pmScheduled : 0;
    const portalStatusTotal = draft.portal.release + draft.portal.inProgress + draft.portal.completed + draft.portal.closed;
    const portalYtdStatusTotal = draft.portal.ytdRelease + draft.portal.ytdInProgress + draft.portal.ytdCompleted + draft.portal.ytdClosed;
    const electricityTotal = num(draft.utilities.electricity.wbp) + num(draft.utilities.electricity.lwbp);
    const electricityAvg = electricityTotal / Math.max(1, daysInPeriod(draft.period));
    const electricityChange = draft.utilities.electricityPrevTotal ? electricityTotal / draft.utilities.electricityPrevTotal - 1 : 0;
    const ike = draft.utilities.areaM2 ? electricityTotal / draft.utilities.areaM2 : 0;
    const tenantChange = draft.utilities.tenantPrevKwh ? num(draft.utilities.tenant.kwh) / draft.utilities.tenantPrevKwh - 1 : 0;
    const waterCost = num(draft.utilities.water.volume) * num(draft.utilities.water.tariff);
    const waterChange = draft.utilities.waterPrevCost ? num(draft.utilities.water.billedCost) / draft.utilities.waterPrevCost - 1 : 0;
    const solarEnd = num(draft.utilities.solar.recordedStock) + num(draft.utilities.solar.added) - num(draft.utilities.solar.used);
    const gasTotal = draft.utilities.gas.reduce((s, r) => s + num(r.current) + num(r.previousYtd), 0);
    const tourDone = draft.facilityTour.filter((r) => String(r.status).toLowerCase() === 'done').length;
    const ratings = [
      draft.kpi.ikeReported ? ratingIke(draft.kpi.ikeReported) : 0,
      draft.kpi.bastPercent ? ratingPercent(draft.kpi.bastPercent, [95,90,80,75]) : 0,
      draft.kpi.infraredTotal ? ratingPercent((draft.kpi.infraredDone / draft.kpi.infraredTotal) * 100, [95,90,80,75]) : 0,
      draft.kpi.codeRed === null ? 0 : draft.kpi.codeRed === 0 ? 5 : 1,
      ratingPercent(100 - Math.min(100, draft.pe.complaints * 5), [75,50,25,0]) && (draft.pe.complaints <= 5 ? 5 : draft.pe.complaints <= 10 ? 4 : draft.pe.complaints <= 15 ? 3 : draft.pe.complaints <= 20 ? 2 : 1),
      draft.kpi.temperatureRating || 0,
      draft.kpi.budgetPercent === null ? 0 : ratingPercent(draft.kpi.budgetPercent, [95,90,85,80]),
    ];
    const filledRatings = ratings.filter(Boolean);
    return {
      staffingIn, staffingOut, staffingTotal: staffingIn + staffingOut,
      pmScheduled, pmDone, pmCompliance,
      portalStatusTotal, portalDiff: draft.portal.total - portalStatusTotal,
      portalYtdStatusTotal, portalYtdDiff: draft.portal.ytdTotal - portalYtdStatusTotal,
      electricityTotal, electricityAvg, electricityChange, ike, tenantChange,
      waterCost, waterDiff: num(draft.utilities.water.billedCost) - waterCost, waterChange,
      solarEnd, gasTotal, tourDone, ratings,
      ratingAverage: filledRatings.length ? filledRatings.reduce((a,b) => a+b,0) / filledRatings.length : 0,
      calibrationPercent: draft.calibration.required ? draft.calibration.done / draft.calibration.required : 0,
    };
  }, [draft]);

  const checks = useMemo<CheckItem[]>(() => {
    const findSelf = (name: string) => draft.selfAssessment.find((r) => String(r.category).toLowerCase() === name.toLowerCase());
    const findRate = (name: string) => draft.breakdownRates.find((r) => String(r.category).toLowerCase() === name.toLowerCase());
    const cctv = findSelf('CCTV'); const alarm = findSelf('Alarm'); const pumpSelf = findSelf('Pompa');
    const panelSelf = findSelf('Panel Listrik'); const pumpRate = findRate('Pompa');
    const bastRating = draft.kpi.bastPercent ? ratingPercent(draft.kpi.bastPercent, [95,90,80,75]) : 0;
    const item = (area: string, label: string, a: number | string, b: number | string, ok: boolean, action: string): CheckItem => ({ area, label, a: String(a), b: String(b), ok, action });
    return [
      item('PE','Nilai chart sama dengan jumlah komplain resmi', draft.pe.chartValue, draft.pe.complaints, draft.pe.chartValue === draft.pe.complaints, 'Samakan chart dengan jumlah resmi atau tulis definisi chart.'),
      item('PE','Baris tabel keluhan sama dengan jumlah komplain', draft.pe.rows.length, draft.pe.complaints, draft.pe.rows.length === draft.pe.complaints, 'Lengkapi tabel atau beri keterangan keluhan terpilih.'),
      item('Portal','Total bulan berjalan sama dengan jumlah status', draft.portal.total, calc.portalStatusTotal, calc.portalDiff === 0, `Selisih ${fmt(calc.portalDiff)} tiket perlu status/penjelasan.`),
      item('Portal','Total YTD sama dengan jumlah status YTD', draft.portal.ytdTotal, calc.portalYtdStatusTotal, calc.portalYtdDiff === 0, `Selisih ${fmt(calc.portalYtdDiff)} tiket YTD perlu diperiksa.`),
      item('PM','Compliance riwayat sama dengan hitungan tabel PM', `${fmt(draft.pm.reportedCompliance,2)}%`, pct(calc.pmCompliance), Math.abs(draft.pm.reportedCompliance / 100 - calc.pmCompliance) < 0.0005, 'Samakan definisi selesai vs selesai tepat waktu.'),
      item('Self assessment','CCTV total sama dengan baik + tidak baik', num(cctv?.total), num(cctv?.good) + num(cctv?.bad), num(cctv?.total) === num(cctv?.good) + num(cctv?.bad), 'Periksa total/kondisi CCTV.'),
      item('Self assessment','Alarm total sama dengan baik + tidak baik', num(alarm?.total), num(alarm?.good) + num(alarm?.bad), num(alarm?.total) === num(alarm?.good) + num(alarm?.bad), 'Samakan total alarm dengan daftar inventaris.'),
      item('Pompa','Total pompa breakdown sama dengan self assessment', num(pumpRate?.total), num(pumpSelf?.total), num(pumpRate?.total) === num(pumpSelf?.total), 'Tentukan definisi pompa yang dihitung.'),
      item('Panel','Panel self assessment sama dengan total infrared', num(panelSelf?.total), draft.kpi.infraredTotal, num(panelSelf?.total) === draft.kpi.infraredTotal, 'Samakan daftar panel atau jelaskan cakupan infrared.'),
      item('Kalibrasi','Alat wajib sama dengan sudah kalibrasi / terjelaskan', draft.calibration.required, draft.calibration.done, draft.calibration.required === draft.calibration.done, 'Jelaskan selisih alat belum/tidak wajib/beda cakupan.'),
      item('IKE','IKE tertulis sama dengan listrik utama ÷ luas RS', fmt(draft.kpi.ikeReported,2), fmt(calc.ike,2), Math.abs(draft.kpi.ikeReported - calc.ike) < 0.05, 'Samakan pembilang IKE.'),
      item('KPI BAST','Rating BAST mengikuti skala tertulis', draft.kpi.bastReportedRating, bastRating, draft.kpi.bastReportedRating === bastRating, 'Ikuti skala atau ubah skala secara resmi.'),
      item('Code Red','Result Code Red sudah terisi', draft.kpi.codeRed === null ? '?' : draft.kpi.codeRed, '0 bila tidak ada kejadian', draft.kpi.codeRed !== null, 'Isi 0 bila tidak ada kejadian.'),
      item('Air','Biaya air hitung sama dengan tagihan', fmt(calc.waterCost), fmt(num(draft.utilities.water.billedCost)), Math.abs(calc.waterDiff) < 1, 'Periksa tarif efektif/biaya lain.'),
      item('Facility tour','Semua temuan Done memiliki nama foto before & after', draft.facilityTour.filter((r) => String(r.status).toLowerCase() === 'done' && (!r.beforeName || !r.afterName)).length, 0, draft.facilityTour.every((r) => String(r.status).toLowerCase() !== 'done' || (r.beforeName && r.afterName)), 'Lengkapi nama file foto atau ubah status.'),
    ];
  }, [draft, calc]);
  const checkIssues = checks.filter((c) => !c.ok).length;

  const update = (mutator: (next: MonthlyDraft) => void) => {
    setDraft((prev) => {
      const next = clone(prev);
      mutator(next);
      next.updatedAt = new Date().toISOString();
      return next;
    });
    setSyncState('lokal');
  };
  const updateRow = (key: 'staffing'|'top3'|'breakdown'|'breakdownRates'|'selfAssessment'|'works'|'asBuilt'|'facilityTour'|'indicators'|'equipmentDamage', index: number, field: string, value: string | number | null) => {
    update((next) => { next[key][index] = { ...next[key][index], [field]: value }; });
  };
  const addRow = (key: 'staffing'|'top3'|'breakdown'|'breakdownRates'|'selfAssessment'|'works'|'asBuilt'|'facilityTour'|'indicators'|'equipmentDamage', values: Record<string,string|number|null>) => {
    update((next) => { next[key].push(row(values)); });
  };
  const removeRow = (key: 'staffing'|'top3'|'breakdown'|'breakdownRates'|'selfAssessment'|'works'|'asBuilt'|'facilityTour'|'indicators'|'equipmentDamage', index: number) => {
    update((next) => { next[key].splice(index, 1); });
  };

  const changePeriod = (period: string) => {
    if (!/^\d{4}-\d{2}$/.test(period)) return;
    try {
      const raw = localStorage.getItem(STORAGE_PREFIX + period);
      if (raw) {
        setDraft(normalizeDraft(JSON.parse(raw), period));
        setNotice(`Draft lokal ${periodLabel(period)} dimuat.`);
        return;
      }
    } catch { /* lanjut draft kosong */ }
    const next = blankDraft(period);
    next.master = clone(draft.master);
    next.staffing = clone(draft.staffing);
    setDraft(next);
    setNotice(`Periode ${periodLabel(period)} belum punya draft lokal; form kosong dibuat, master dan ketenagaan dibawa.`);
  };

  const duplicatePrevious = () => {
    const [y,m] = draft.period.split('-').map(Number);
    const prevDate = new Date(y, (m || 1) - 2, 1);
    const prevPeriod = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2,'0')}`;
    try {
      const raw = localStorage.getItem(STORAGE_PREFIX + prevPeriod);
      if (!raw) { setNotice(`Draft ${periodLabel(prevPeriod)} tidak ditemukan di browser ini.`); return; }
      const next = normalizeDraft(JSON.parse(raw), draft.period);
      next.period = draft.period; next.status = 'Draft'; next.isExample = false; next.updatedAt = new Date().toISOString();
      setDraft(next);
      setNotice(`Draft ${periodLabel(prevPeriod)} diduplikat ke ${periodLabel(draft.period)}. Periksa angka bulan berjalan sebelum dipakai.`);
    } catch { setNotice('Duplikat bulan sebelumnya gagal dibaca.'); }
  };

  const saveBackend = async () => {
    setBusy(true); setSyncState('menyimpan');
    try {
      const result = await callGas<{ ok: boolean; period: string; updatedAt: string }>('saveMonthlyReportDraft', stripPhotoData(draft));
      setSyncState('tersinkron');
      setNotice(`Draft ${periodLabel(result.period)} tersimpan ke backend pada ${result.updatedAt}. Foto pratinjau tidak dikirim; hanya nama file.`);
      await listBackend(false);
    } catch (err) {
      setSyncState('backend-belum');
      setNotice(`Backend belum bisa menyimpan (${err instanceof Error ? err.message : String(err)}). Draft lokal tetap aman; Code.gs baru perlu dideploy setelah review.`);
    } finally { setBusy(false); }
  };

  const listBackend = async (announce = true) => {
    try {
      const result = await callGas<{ ok: boolean; reports: typeof backendPeriods }>('listMonthlyReportDrafts');
      setBackendPeriods(result.reports || []);
      if (announce) setNotice(`${result.reports?.length || 0} draft laporan ditemukan di backend.`);
    } catch (err) {
      setSyncState('backend-belum');
      if (announce) setNotice(`Daftar backend belum tersedia (${err instanceof Error ? err.message : String(err)}).`);
    }
  };

  const loadBackend = async (period: string) => {
    setBusy(true);
    try {
      const result = await callGas<{ ok: boolean; draft: MonthlyDraft }>('getMonthlyReportDraft', period);
      setDraft(normalizeDraft(result.draft, period));
      setSyncState('tersinkron');
      setNotice(`Draft backend ${periodLabel(period)} dimuat. Foto hanya metadata nama file; unggah ulang pratinjau bila perlu.`);
    } catch (err) {
      setNotice(`Gagal memuat draft backend: ${err instanceof Error ? err.message : String(err)}`);
    } finally { setBusy(false); }
  };

  const exportJson = () => {
    const payload = {
      packageType: 'FMSGA_MONTHLY_REPORT_INPUT', schemaVersion: 1, exportedAt: new Date().toISOString(),
      period: draft.period, periodLabel: periodLabel(draft.period), status: draft.status, isExample: draft.isExample,
      note: 'Paket input generator PPTX tahap berikut. Foto before/after berupa nama file dan dataUrl pratinjau terkompresi bila tersedia.',
      calculations: calc, checks, draft,
    };
    downloadText(`Laporan-Bulanan-FMSGA-${draft.period}.json`, JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
  };

  const exportCsv = () => {
    const parts: string[] = [];
    const add = (title: string, rows: unknown[][]) => parts.push(`\n=== ${title} ===\n${csvRows(rows)}`);
    add('Ringkasan', [['Periode',draft.period],['Status',draft.status],['Komplain PE',draft.pe.complaints],['PM compliance',pct(calc.pmCompliance)],['Portal',draft.portal.total],['Listrik kWh',calc.electricityTotal],['IKE',calc.ike],['Cek PERIKSA',checkIssues]]);
    add('Ketenagaan', [['Kategori','Inhouse','Outsource','Total'], ...draft.staffing.map((r) => [r.category,r.inhouse,r.outsource,num(r.inhouse)+num(r.outsource)])]);
    add('PE Keluhan', [['Bulan','Area','Keluhan','Akar masalah','Tindakan','Status'], ...draft.pe.rows.map((r) => [r.month,r.area,r.complaint,r.rootCause,r.action,r.status])]);
    add('PM', [['Kategori','Jadwal','Selesai','Tidak selesai','Compliance'], ...draft.pm.rows.map((r) => [r.category,r.scheduled,r.done,num(r.scheduled)-num(r.done),num(r.scheduled)?pct(num(r.done)/num(r.scheduled)):''])]);
    add('Portal', [['Periode','Total','Release','In progress','Completed','Closed'],['Bulan berjalan',draft.portal.total,draft.portal.release,draft.portal.inProgress,draft.portal.completed,draft.portal.closed],['YTD',draft.portal.ytdTotal,draft.portal.ytdRelease,draft.portal.ytdInProgress,draft.portal.ytdCompleted,draft.portal.ytdClosed]]);
    add('Top 3', [['Peringkat','Kategori','Tiket','Dominan','Akar penyebab','Action plan'], ...draft.top3.map((r) => [r.rank,r.category,r.tickets,r.dominant,r.rootCause,r.actionPlan])]);
    add('Breakdown', [['Peralatan','Mulai','Penyebab','Tindakan','Status'], ...draft.breakdown.map((r) => [r.equipment,r.startDate,r.cause,r.action,r.status])]);
    add('Facility Tour', [['No','Lokasi','Tanggal','Temuan','Foto before','Foto after','Status'], ...draft.facilityTour.map((r) => [r.no,r.location,r.date,r.finding,r.beforeName,r.afterName,r.status])]);
    add('Utilitas', [['Item','Nilai'],['Listrik total kWh',calc.electricityTotal],['Listrik avg/hari',calc.electricityAvg],['IKE',calc.ike],['Tenant kWh',draft.utilities.tenant.kwh],['Air m3',draft.utilities.water.volume],['Solar stok akhir L',calc.solarEnd],['Gas total YTD',calc.gasTotal]]);
    add('Cek Data', [['Area','Pemeriksaan','Nilai A','Nilai B','Status','Tindakan'], ...checks.map((c) => [c.area,c.label,c.a,c.b,c.ok?'OK':'PERIKSA',c.action])]);
    downloadText(`Laporan-Bulanan-FMSGA-${draft.period}-massal.csv`, parts.join('\n'), 'text/csv;charset=utf-8');
  };

  const printSummary = () => {
    document.body.classList.add('fms-printing-monthly-report');
    const cleanup = () => document.body.classList.remove('fms-printing-monthly-report');
    window.addEventListener('afterprint', cleanup, { once: true });
    window.setTimeout(() => window.print(), 60);
    window.setTimeout(cleanup, 1500);
  };

  if (!open) return null;

  const numberField = (label: string, value: number, onChange: (v: number) => void, step = '1') => (
    <Field label={label} type="number" step={step} value={value} onChange={(v) => onChange(num(v))} />
  );

  return (
    <div className="fms-monthly-backdrop" role="dialog" aria-modal="true" aria-label="Laporan Bulanan FMSGA">
      <div className="fms-monthly-shell">
        <header className="fms-monthly-header">
          <div>
            <div className="fms-monthly-kicker">Khusus Admin · Menu Laporan</div>
            <h2>Laporan Bulanan FMSGA</h2>
            <p>{periodLabel(draft.period)} · {draft.status}{draft.isExample ? ' · Contoh November 2026' : ''} · {syncState === 'tersinkron' ? 'Tersinkron backend' : syncState === 'menyimpan' ? 'Menyimpan…' : syncState === 'backend-belum' ? 'Backend belum terdeploy, draft lokal' : 'Draft lokal browser'}</p>
          </div>
          <button type="button" className="fms-ops-close" onClick={onClose} aria-label="Tutup">✕</button>
        </header>

        <div className="fms-monthly-toolbar">
          <label>Periode <input type="month" value={draft.period} onChange={(e) => changePeriod(e.target.value)} /></label>
          <label>Status
            <select value={draft.status} onChange={(e) => update((n) => { n.status = e.target.value as Status; })}>
              <option>Draft</option><option>Siap Review</option><option>Final</option>
            </select>
          </label>
          <button type="button" onClick={() => { setDraft(sampleDraft()); setNotice('Contoh November 2026 dimuat ulang. Ini data contoh untuk review alur.'); }}>Muat Contoh Nov 2026</button>
          <button type="button" onClick={duplicatePrevious}>Duplikat Bulan Sebelumnya</button>
          <button type="button" onClick={() => { if (window.confirm(`Kosongkan draft ${periodLabel(draft.period)}? Master tetap dipertahankan.`)) { const next = blankDraft(draft.period); next.master = clone(draft.master); setDraft(next); setNotice('Periode dikosongkan. Master tetap dipertahankan.'); } }}>Kosongkan Periode</button>
          <button type="button" className="primary" disabled={busy} onClick={saveBackend}>Simpan ke Backend</button>
        </div>

        <div className="fms-monthly-notice" role="status">{notice}</div>
        {snapshotHint && (
          <div className="fms-monthly-detected">
            <strong>Data web terdeteksi ({snapshotHint.month})</strong>
            <span>Laporan harian bulan ini {fmt(snapshotHint.reportsThisMonth)} · Portal tercatat {fmt(snapshotHint.portalTotal)} ({fmt(snapshotHint.portalOpen)} aktif) · Inventaris FMS {fmt(snapshotHint.fmsAssets)} · Alat medis {fmt(snapshotHint.biomedisAssets)} · Ceklis {fmt(snapshotHint.checklistRecords)} · Log utilitas {fmt(snapshotHint.utilityLogs)}. Angka ini hanya petunjuk snapshot, belum otomatis menimpa form karena definisi laporan bulanan perlu disamakan.</span>
          </div>
        )}

        <nav className="fms-monthly-tabs" aria-label="Bagian laporan bulanan">
          {SECTIONS.map(([id,label]) => (
            <button key={id} type="button" className={section === id ? 'active' : ''} onClick={() => setSection(id)}>
              {label}{id === 'cek' && checkIssues ? ` (${checkIssues})` : ''}
            </button>
          ))}
        </nav>

        <main className="fms-monthly-main">
          {section === 'ringkasan' && (
            <section>
              <h3>Ringkasan & Ketenagaan</h3>
              <div className="fms-monthly-grid">
                <Field label="Nama laporan" value={draft.title} onChange={(v) => update((n) => { n.title = v; })} />
                <Field label="Disusun oleh" value={draft.preparedBy} onChange={(v) => update((n) => { n.preparedBy = v; })} />
              </div>
              <TextField label="Catatan eksekutif bulan berjalan" rows={5} value={draft.executiveNotes} onChange={(v) => update((n) => { n.executiveNotes = v; })} />
              <div className="fms-monthly-metrics">
                <Metric label="Komplain PE" value={fmt(draft.pe.complaints)} hint="Target KPI <5/bulan" />
                <Metric label="PM compliance hitung" value={pct(calc.pmCompliance)} hint={`${fmt(calc.pmDone)}/${fmt(calc.pmScheduled)} selesai`} />
                <Metric label="Portal bulan ini" value={fmt(draft.portal.total)} hint={`Selisih status ${fmt(calc.portalDiff)}`} />
                <Metric label="Facility tour" value={`${fmt(calc.tourDone)}/${fmt(draft.facilityTour.length)} Done`} />
                <Metric label="Listrik" value={`${fmt(calc.electricityTotal)} kWh`} hint={`IKE ${fmt(calc.ike,2)}`} />
                <Metric label="Cek data" value={`${checkIssues} PERIKSA`} hint="Target 0 / terjelaskan" />
              </div>
              <h4>Ketenagaan teknisi</h4>
              <div className="fms-monthly-table-wrap"><table className="fms-monthly-table"><thead><tr><th>Kategori</th><th>Inhouse</th><th>Outsource</th><th>Total</th><th>Keterangan</th><th /></tr></thead><tbody>
                {draft.staffing.map((r,i) => <tr key={String(r.id)}>
                  <td><input value={String(r.category || '')} onChange={(e) => updateRow('staffing',i,'category',e.target.value)} /></td>
                  <td><input type="number" value={num(r.inhouse)} onChange={(e) => updateRow('staffing',i,'inhouse',num(e.target.value))} /></td>
                  <td><input type="number" value={num(r.outsource)} onChange={(e) => updateRow('staffing',i,'outsource',num(e.target.value))} /></td>
                  <td><strong>{fmt(num(r.inhouse)+num(r.outsource))}</strong></td>
                  <td><input value={String(r.note || '')} onChange={(e) => updateRow('staffing',i,'note',e.target.value)} /></td>
                  <td><button type="button" onClick={() => removeRow('staffing',i)}>Hapus</button></td>
                </tr>)}
              </tbody></table></div>
              <p><strong>Total: {fmt(calc.staffingIn)} inhouse + {fmt(calc.staffingOut)} outsource = {fmt(calc.staffingTotal)} orang.</strong></p>
              <button type="button" onClick={() => addRow('staffing',{category:'',inhouse:0,outsource:0,note:''})}>+ Tambah kategori</button>
            </section>
          )}

          {section === 'pe' && (
            <section>
              <h3>PE — Rekap Keluhan & Tindak Lanjut</h3>
              <div className="fms-monthly-grid">
                {numberField('Jumlah komplain resmi', draft.pe.complaints, (v) => update((n) => { n.pe.complaints = v; }))}
                {numberField('Persentase komplain (%)', draft.pe.percent, (v) => update((n) => { n.pe.percent = v; }), '0.01')}
                {numberField('Nilai pada chart', draft.pe.chartValue, (v) => update((n) => { n.pe.chartValue = v; }))}
                <Metric label="Baris tabel" value={fmt(draft.pe.rows.length)} hint="Dihitung otomatis" />
              </div>
              <h4>Tabel keluhan bulan berjalan</h4>
              {draft.pe.rows.map((r,i) => (
                <div className="fms-monthly-card" key={String(r.id)}>
                  <div className="fms-monthly-grid">
                    <Field label="Bulan" value={String(r.month || '')} onChange={(v) => update((n) => { n.pe.rows[i].month = v; })} />
                    <Field label="Area" value={String(r.area || '')} onChange={(v) => update((n) => { n.pe.rows[i].area = v; })} />
                    <Field label="Status" value={String(r.status || '')} onChange={(v) => update((n) => { n.pe.rows[i].status = v; })} />
                  </div>
                  <TextField label="Keluhan" value={String(r.complaint || '')} onChange={(v) => update((n) => { n.pe.rows[i].complaint = v; })} />
                  <TextField label="Akar masalah" value={String(r.rootCause || '')} onChange={(v) => update((n) => { n.pe.rows[i].rootCause = v; })} />
                  <TextField label="Tindakan" value={String(r.action || '')} onChange={(v) => update((n) => { n.pe.rows[i].action = v; })} />
                  <button type="button" onClick={() => update((n) => { n.pe.rows.splice(i,1); })}>Hapus keluhan</button>
                </div>
              ))}
              <button type="button" onClick={() => update((n) => { n.pe.rows.push(row({month:periodLabel(n.period).slice(0,3).toUpperCase(),area:'',complaint:'',rootCause:'',action:'',status:'Progress'})); })}>+ Tambah keluhan</button>
              <h4>Keluhan bulan sebelumnya belum Done</h4>
              <p className="fms-monthly-help">{draft.pe.previousOpen.length ? draft.pe.previousOpen.map((r) => `${r.month} · ${r.area} · ${r.complaint} · ${r.status}`).join(' | ') : 'Tidak ada.'}</p>
            </section>
          )}

          {section === 'pm' && (
            <section>
              <h3>PM Maintenance, Portal & Top 3</h3>
              <div className="fms-monthly-table-wrap"><table className="fms-monthly-table"><thead><tr><th>Kategori PM</th><th>Jadwal</th><th>Selesai</th><th>Tidak selesai</th><th>Compliance</th><th>Keterangan</th></tr></thead><tbody>
                {draft.pm.rows.map((r,i) => <tr key={String(r.id)}>
                  <td><input value={String(r.category || '')} onChange={(e) => update((n) => { n.pm.rows[i].category = e.target.value; })} /></td>
                  <td><input type="number" value={num(r.scheduled)} onChange={(e) => update((n) => { n.pm.rows[i].scheduled = num(e.target.value); })} /></td>
                  <td><input type="number" value={num(r.done)} onChange={(e) => update((n) => { n.pm.rows[i].done = num(e.target.value); })} /></td>
                  <td>{fmt(num(r.scheduled)-num(r.done))}</td><td>{num(r.scheduled) ? pct(num(r.done)/num(r.scheduled)) : '-'}</td>
                  <td><input value={String(r.note || '')} onChange={(e) => update((n) => { n.pm.rows[i].note = e.target.value; })} /></td>
                </tr>)}
              </tbody></table></div>
              <div className="fms-monthly-grid">
                {numberField('PM compliance riwayat tertulis (%)', draft.pm.reportedCompliance, (v) => update((n) => { n.pm.reportedCompliance = v; }), '0.01')}
                <Metric label="PM compliance hitung" value={pct(calc.pmCompliance)} hint={`${fmt(calc.pmDone)}/${fmt(calc.pmScheduled)}`} />
              </div>
              <h4>Corrective maintenance / portal</h4>
              <div className="fms-monthly-grid">
                {numberField('Total bulan berjalan', draft.portal.total, (v) => update((n) => { n.portal.total = v; }))}
                {numberField('Release to technician', draft.portal.release, (v) => update((n) => { n.portal.release = v; }))}
                {numberField('In progress pengadaan', draft.portal.inProgress, (v) => update((n) => { n.portal.inProgress = v; }))}
                {numberField('Completed', draft.portal.completed, (v) => update((n) => { n.portal.completed = v; }))}
                {numberField('Closed', draft.portal.closed, (v) => update((n) => { n.portal.closed = v; }))}
                <Metric label="Selisih status" value={fmt(calc.portalDiff)} hint={`Jumlah status ${fmt(calc.portalStatusTotal)}`} />
                {numberField('Total YTD', draft.portal.ytdTotal, (v) => update((n) => { n.portal.ytdTotal = v; }))}
                {numberField('YTD release', draft.portal.ytdRelease, (v) => update((n) => { n.portal.ytdRelease = v; }))}
                {numberField('YTD in progress', draft.portal.ytdInProgress, (v) => update((n) => { n.portal.ytdInProgress = v; }))}
                {numberField('YTD completed', draft.portal.ytdCompleted, (v) => update((n) => { n.portal.ytdCompleted = v; }))}
                {numberField('YTD closed', draft.portal.ytdClosed, (v) => update((n) => { n.portal.ytdClosed = v; }))}
                <Metric label="Selisih YTD" value={fmt(calc.portalYtdDiff)} hint={`Jumlah status ${fmt(calc.portalYtdStatusTotal)}`} />
                <Field label="Response time" value={draft.portal.responseTime} onChange={(v) => update((n) => { n.portal.responseTime = v; })} />
                <Field label="Completed time" value={draft.portal.completedTime} onChange={(v) => update((n) => { n.portal.completedTime = v; })} />
                <Field label="Response YTD" value={draft.portal.responseYtd} onChange={(v) => update((n) => { n.portal.responseYtd = v; })} />
                <Field label="Completed YTD" value={draft.portal.completedYtd} onChange={(v) => update((n) => { n.portal.completedYtd = v; })} />
              </div>
              <TextField label="Status in progress pengadaan" value={draft.portal.procurementNotes} onChange={(v) => update((n) => { n.portal.procurementNotes = v; })} />
              <h4>Top 3 kerusakan terbanyak</h4>
              {draft.top3.map((r,i) => (
                <div className="fms-monthly-card" key={String(r.id)}>
                  <div className="fms-monthly-grid">
                    <Field label="Peringkat" type="number" value={num(r.rank)} onChange={(v) => updateRow('top3',i,'rank',num(v))} />
                    <Field label="Kategori" value={String(r.category || '')} onChange={(v) => updateRow('top3',i,'category',v)} />
                    <Field label="Jumlah tiket" type="number" value={num(r.tickets)} onChange={(v) => updateRow('top3',i,'tickets',num(v))} />
                  </div>
                  <TextField label="Jenis gangguan dominan" value={String(r.dominant || '')} onChange={(v) => updateRow('top3',i,'dominant',v)} />
                  <TextField label="Akar penyebab" value={String(r.rootCause || '')} onChange={(v) => updateRow('top3',i,'rootCause',v)} />
                  <TextField label="Action plan" value={String(r.actionPlan || '')} onChange={(v) => updateRow('top3',i,'actionPlan',v)} />
                  <button type="button" onClick={() => removeRow('top3',i)}>Hapus</button>
                </div>
              ))}
              <button type="button" onClick={() => addRow('top3',{rank:draft.top3.length+1,category:'',tickets:0,dominant:'',rootCause:'',actionPlan:''})}>+ Tambah peringkat</button>
            </section>
          )}

          {section === 'breakdown' && (
            <section>
              <h3>Breakdown, Self Assessment & Pekerjaan</h3>
              <h4>Peralatan kritis</h4>
              {draft.breakdown.map((r,i) => {
                const start = String(r.startDate || '');
                const end = new Date(`${draft.period}-${String(daysInPeriod(draft.period)).padStart(2,'0')}T00:00:00`);
                const downtime = start ? Math.max(0, Math.floor((end.getTime() - new Date(`${start}T00:00:00`).getTime()) / 86400000) + 1) : 0;
                return <div className="fms-monthly-card" key={String(r.id)}>
                  <div className="fms-monthly-grid">
                    <Field label="Peralatan" value={String(r.equipment || '')} onChange={(v) => updateRow('breakdown',i,'equipment',v)} />
                    <Field label="Tanggal mulai" type="date" value={start} onChange={(v) => updateRow('breakdown',i,'startDate',v)} />
                    <Metric label="Downtime s.d. akhir bulan" value={start ? `${fmt(downtime)} hari` : '-'} />
                    <Field label="Status" value={String(r.status || '')} onChange={(v) => updateRow('breakdown',i,'status',v)} />
                  </div>
                  <TextField label="Penyebab" rows={2} value={String(r.cause || '')} onChange={(v) => updateRow('breakdown',i,'cause',v)} />
                  <TextField label="Tindakan" rows={2} value={String(r.action || '')} onChange={(v) => updateRow('breakdown',i,'action',v)} />
                  <button type="button" onClick={() => removeRow('breakdown',i)}>Hapus</button>
                </div>;
              })}
              <button type="button" onClick={() => addRow('breakdown',{equipment:'',startDate:'',cause:'',action:'',status:''})}>+ Tambah peralatan kritis</button>

              <h4>Breakdown rate bulan berjalan</h4>
              <div className="fms-monthly-table-wrap"><table className="fms-monthly-table"><thead><tr><th>Kategori</th><th>Total alat</th><th>Kerusakan</th><th>Rate</th><th>Keterangan</th></tr></thead><tbody>
                {draft.breakdownRates.map((r,i) => <tr key={String(r.id)}>
                  <td><input value={String(r.category || '')} onChange={(e) => updateRow('breakdownRates',i,'category',e.target.value)} /></td>
                  <td><input type="number" value={num(r.total)} onChange={(e) => updateRow('breakdownRates',i,'total',num(e.target.value))} /></td>
                  <td><input type="number" value={num(r.damaged)} onChange={(e) => updateRow('breakdownRates',i,'damaged',num(e.target.value))} /></td>
                  <td>{num(r.total) ? pct(num(r.damaged)/num(r.total)) : '-'}</td>
                  <td><input value={String(r.note || '')} onChange={(e) => updateRow('breakdownRates',i,'note',e.target.value)} /></td>
                </tr>)}
              </tbody></table></div>

              <h4>Self assessment kondisi peralatan</h4>
              <div className="fms-monthly-table-wrap"><table className="fms-monthly-table"><thead><tr><th>Kategori</th><th>Total</th><th>Baik lalu</th><th>Tidak baik lalu</th><th>Baik ini</th><th>Tidak baik ini</th><th>Cek</th><th>Keterangan</th></tr></thead><tbody>
                {draft.selfAssessment.map((r,i) => <tr key={String(r.id)}>
                  <td><input value={String(r.category || '')} onChange={(e) => updateRow('selfAssessment',i,'category',e.target.value)} /></td>
                  {(['total','prevGood','prevBad','good','bad'] as const).map((field) => <td key={field}><input type="number" value={num(r[field])} onChange={(e) => updateRow('selfAssessment',i,field,num(e.target.value))} /></td>)}
                  <td>{num(r.total) === num(r.good)+num(r.bad) ? 'OK' : 'PERIKSA'}</td>
                  <td><input value={String(r.note || '')} onChange={(e) => updateRow('selfAssessment',i,'note',e.target.value)} /></td>
                </tr>)}
              </tbody></table></div>
              <button type="button" onClick={() => addRow('selfAssessment',{category:'',total:0,prevGood:0,prevBad:0,good:0,bad:0,note:''})}>+ Tambah kategori self assessment</button>

              <h4>Pekerjaan completed & on progress</h4>
              {draft.works.map((r,i) => <div className="fms-monthly-card" key={String(r.id)}>
                <div className="fms-monthly-grid">
                  <Field label="Status" value={String(r.status || '')} onChange={(v) => updateRow('works',i,'status',v)} />
                  <Field label="Target date" type="date" value={String(r.targetDate || '')} onChange={(v) => updateRow('works',i,'targetDate',v)} />
                </div>
                <TextField label="Deskripsi" value={String(r.description || '')} onChange={(v) => updateRow('works',i,'description',v)} />
                <TextField label="Pengerjaan yang sudah dilakukan" value={String(r.done || '')} onChange={(v) => updateRow('works',i,'done',v)} />
                <TextField label="Rencana kerja" value={String(r.plan || '')} onChange={(v) => updateRow('works',i,'plan',v)} />
                <button type="button" onClick={() => removeRow('works',i)}>Hapus pekerjaan</button>
              </div>)}
              <button type="button" onClick={() => addRow('works',{status:'On progress',description:'',done:'',targetDate:'',plan:'',note:''})}>+ Tambah pekerjaan</button>

              <h4>Update as-built proyek</h4>
              {draft.asBuilt.map((r,i) => <div className="fms-monthly-card" key={String(r.id)}>
                <div className="fms-monthly-grid">
                  <Field label="Proyek" value={String(r.project || '')} onChange={(v) => updateRow('asBuilt',i,'project',v)} />
                  <Field label="Lokasi" value={String(r.location || '')} onChange={(v) => updateRow('asBuilt',i,'location',v)} />
                  <Field label="Kontraktor" value={String(r.contractor || '')} onChange={(v) => updateRow('asBuilt',i,'contractor',v)} />
                  <Field label="Tanggal BAST 1" type="date" value={String(r.bastDate || '')} onChange={(v) => updateRow('asBuilt',i,'bastDate',v)} />
                  <Field label="Dokumen as-built" value={String(r.document || '')} onChange={(v) => updateRow('asBuilt',i,'document',v)} />
                  <Field label="Keterangan" value={String(r.note || '')} onChange={(v) => updateRow('asBuilt',i,'note',v)} />
                </div>
                <button type="button" onClick={() => removeRow('asBuilt',i)}>Hapus as-built</button>
              </div>)}
              <button type="button" onClick={() => addRow('asBuilt',{project:'',location:'',contractor:'',bastDate:'',document:'',note:''})}>+ Tambah as-built</button>
            </section>
          )}

          {section === 'tour' && (
            <section>
              <h3>Facility Tour & Foto</h3>
              <p className="fms-monthly-help">Satu baris = satu temuan. Foto dikompresi untuk pratinjau lokal (maks. ±180 KB/foto). Draft lokal menyimpan pratinjau terbatas; backend hanya menyimpan nama file sampai upload Drive diaktifkan. Nama baku: FT-01-before.jpg / FT-01-after.jpg.</p>
              <div className="fms-monthly-metrics">
                <Metric label="Total temuan" value={fmt(draft.facilityTour.length)} />
                <Metric label="Done" value={fmt(calc.tourDone)} />
                <Metric label="Belum Done" value={fmt(draft.facilityTour.length - calc.tourDone)} />
                <Metric label="Perkiraan slide foto" value={fmt(Math.ceil(draft.facilityTour.length / 3))} hint="3 temuan per slide" />
              </div>
              {draft.facilityTour.map((r,i) => (
                <div className="fms-monthly-card" key={String(r.id)}>
                  <div className="fms-monthly-grid">
                    <Field label="No" type="number" value={num(r.no)} onChange={(v) => updateRow('facilityTour',i,'no',num(v))} />
                    <Field label="Lokasi" value={String(r.location || '')} onChange={(v) => updateRow('facilityTour',i,'location',v)} />
                    <Field label="Tanggal" type="date" value={String(r.date || '')} onChange={(v) => updateRow('facilityTour',i,'date',v)} />
                    <label className="fms-monthly-field"><span>Status</span><select value={String(r.status || 'Progress')} onChange={(e) => updateRow('facilityTour',i,'status',e.target.value)}><option>Done</option><option>Progress</option><option>Belum</option></select></label>
                  </div>
                  <TextField label="Temuan" rows={2} value={String(r.finding || '')} onChange={(v) => updateRow('facilityTour',i,'finding',v)} />
                  <div className="fms-monthly-photo-grid">
                    {(['before','after'] as const).map((kind) => {
                      const nameKey = kind === 'before' ? 'beforeName' : 'afterName';
                      const dataKey = kind === 'before' ? 'beforeDataUrl' : 'afterDataUrl';
                      const expected = `FT-${String(num(r.no) || i + 1).padStart(2,'0')}-${kind}.jpg`;
                      return <div className="fms-monthly-photo" key={kind}>
                        <strong>Foto {kind}</strong>
                        {r[dataKey] ? <img src={String(r[dataKey])} alt={`Foto ${kind} temuan ${r.no}`} /> : <div className="fms-monthly-photo-empty">Belum ada pratinjau</div>}
                        <Field label="Nama file" value={String(r[nameKey] || expected)} onChange={(v) => updateRow('facilityTour',i,nameKey,v)} />
                        <label className="fms-monthly-upload">Unggah foto
                          <input type="file" accept="image/*" onChange={async (e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (!file) return;
                            try {
                              const dataUrl = await compressPhoto(file);
                              update((n) => { n.facilityTour[i][dataKey] = dataUrl; n.facilityTour[i][nameKey] = expected; });
                              setNotice(`Foto ${expected} terkompresi dan tampil sebagai pratinjau lokal.`);
                            } catch (err) { setNotice(err instanceof Error ? err.message : String(err)); }
                          }} />
                        </label>
                      </div>;
                    })}
                  </div>
                  <button type="button" onClick={() => removeRow('facilityTour',i)}>Hapus temuan</button>
                </div>
              ))}
              <button type="button" onClick={() => {
                const no = draft.facilityTour.length + 1;
                addRow('facilityTour',{no,location:'',date:`${draft.period}-01`,finding:'',status:'Progress',note:'',beforeName:`FT-${String(no).padStart(2,'0')}-before.jpg`,afterName:`FT-${String(no).padStart(2,'0')}-after.jpg`,beforeDataUrl:'',afterDataUrl:''});
              }}>+ Tambah temuan facility tour</button>
            </section>
          )}

          {section === 'utilitas' && (
            <section>
              <h3>Utilitas — Listrik, Tenant, Air, Solar, Gas Medis</h3>
              <div className="fms-monthly-grid">
                {numberField('Luas RS (m²)', draft.utilities.areaM2, (v) => update((n) => { n.utilities.areaM2 = v; }), '0.01')}
                <Metric label="IKE hitung" value={fmt(calc.ike,2)} hint="kWh/m²/bulan" />
              </div>
              <h4>Listrik utama</h4>
              <div className="fms-monthly-grid">
                {numberField('WBP (kWh)', num(draft.utilities.electricity.wbp), (v) => update((n) => { n.utilities.electricity.wbp = v; }))}
                {numberField('LWBP (kWh)', num(draft.utilities.electricity.lwbp), (v) => update((n) => { n.utilities.electricity.lwbp = v; }))}
                {numberField('Total biaya (Rp)', num(draft.utilities.electricity.cost), (v) => update((n) => { n.utilities.electricity.cost = v; }))}
                {numberField('BOR (%)', num(draft.utilities.electricity.bor), (v) => update((n) => { n.utilities.electricity.bor = v; }), '0.01')}
                {numberField('Total bulan lalu (kWh)', draft.utilities.electricityPrevTotal, (v) => update((n) => { n.utilities.electricityPrevTotal = v; }))}
                <Metric label="Total pemakaian" value={`${fmt(calc.electricityTotal)} kWh`} />
                <Metric label="Rata-rata/hari" value={`${fmt(calc.electricityAvg,2)} kWh`} hint={`${daysInPeriod(draft.period)} hari`} />
                <Metric label="Perubahan vs bulan lalu" value={pct(calc.electricityChange)} />
              </div>
              <h4>Listrik tenant</h4>
              <div className="fms-monthly-grid">
                {numberField('Tenant (kWh)', num(draft.utilities.tenant.kwh), (v) => update((n) => { n.utilities.tenant.kwh = v; }), '0.01')}
                {numberField('Biaya tenant (Rp)', num(draft.utilities.tenant.cost), (v) => update((n) => { n.utilities.tenant.cost = v; }))}
                {numberField('Tenant bulan lalu (kWh)', draft.utilities.tenantPrevKwh, (v) => update((n) => { n.utilities.tenantPrevKwh = v; }), '0.01')}
                <Metric label="Perubahan tenant" value={pct(calc.tenantChange)} />
              </div>
              <h4>Air PDAM</h4>
              <div className="fms-monthly-grid">
                {numberField('Volume (m³)', num(draft.utilities.water.volume), (v) => update((n) => { n.utilities.water.volume = v; }), '0.01')}
                {numberField('Tarif (Rp/m³)', num(draft.utilities.water.tariff), (v) => update((n) => { n.utilities.water.tariff = v; }))}
                {numberField('Biaya tagihan (Rp)', num(draft.utilities.water.billedCost), (v) => update((n) => { n.utilities.water.billedCost = v; }))}
                {numberField('Biaya bulan lalu (Rp)', draft.utilities.waterPrevCost, (v) => update((n) => { n.utilities.waterPrevCost = v; }))}
                <Metric label="Biaya hitung" value={`Rp ${fmt(calc.waterCost)}`} hint={`Selisih Rp ${fmt(calc.waterDiff)}`} />
                <Metric label="Perubahan biaya" value={pct(calc.waterChange)} />
              </div>
              <h4>Solar genset</h4>
              <div className="fms-monthly-grid">
                {numberField('Stok tercatat (L)', num(draft.utilities.solar.recordedStock), (v) => update((n) => { n.utilities.solar.recordedStock = v; }))}
                {numberField('Tambah stok (L)', num(draft.utilities.solar.added), (v) => update((n) => { n.utilities.solar.added = v; }))}
                {numberField('Jumlah pakai (L)', num(draft.utilities.solar.used), (v) => update((n) => { n.utilities.solar.used = v; }))}
                {numberField('Rupiah', num(draft.utilities.solar.cost), (v) => update((n) => { n.utilities.solar.cost = v; }))}
                <Metric label="Stok akhir hitung" value={`${fmt(calc.solarEnd)} L`} />
              </div>
              <TextField label="Keterangan solar" rows={2} value={String(draft.utilities.solar.note || '')} onChange={(v) => update((n) => { n.utilities.solar.note = v; })} />
              <h4>Gas medis</h4>
              <div className="fms-monthly-table-wrap"><table className="fms-monthly-table"><thead><tr><th>Jenis</th><th>Bulan ini</th><th>YTD sebelum bulan ini</th><th>Total YTD</th></tr></thead><tbody>
                {draft.utilities.gas.map((r,i) => <tr key={String(r.id)}>
                  <td><input value={String(r.name || '')} onChange={(e) => update((n) => { n.utilities.gas[i].name = e.target.value; })} /></td>
                  <td><input type="number" step="0.01" value={num(r.current)} onChange={(e) => update((n) => { n.utilities.gas[i].current = num(e.target.value); })} /></td>
                  <td><input type="number" step="0.01" value={num(r.previousYtd)} onChange={(e) => update((n) => { n.utilities.gas[i].previousYtd = num(e.target.value); })} /></td>
                  <td>{fmt(num(r.current)+num(r.previousYtd),2)}</td>
                </tr>)}
              </tbody></table></div>
              <p><strong>Total semua gas YTD: {fmt(calc.gasTotal,2)}</strong> (satuan campuran sesuai jenis).</p>
            </section>
          )}

          {section === 'kpi' && (
            <section>
              <h3>Indikator Mutu, KPI PDP, Kalibrasi & Kerusakan Alat</h3>
              <h4>Indikator mutu</h4>
              {draft.indicators.map((r,i) => <div className="fms-monthly-card" key={String(r.id)}>
                <TextField label="Indikator" rows={2} value={String(r.name || '')} onChange={(v) => updateRow('indicators',i,'name',v)} />
                <div className="fms-monthly-grid">
                  <Field label="Target (%)" type="number" step="0.01" value={num(r.target)} onChange={(v) => updateRow('indicators',i,'target',num(v))} />
                  <Field label="Pencapaian (%) — kosong bila belum ada" type="number" step="0.01" value={r.achievement === null ? '' : num(r.achievement)} onChange={(v) => updateRow('indicators',i,'achievement',v === '' ? null : num(v))} />
                  <Metric label="Status" value={r.achievement === null ? 'Belum diisi' : num(r.achievement) >= num(r.target) ? 'Tercapai' : 'Belum tercapai'} />
                </div>
                <TextField label="Rencana tindak lanjut" value={String(r.followUp || '')} onChange={(v) => updateRow('indicators',i,'followUp',v)} />
                <button type="button" onClick={() => removeRow('indicators',i)}>Hapus indikator</button>
              </div>)}
              <button type="button" onClick={() => addRow('indicators',{name:'',target:90,achievement:null,followUp:''})}>+ Tambah indikator</button>

              <h4>KPI PDP bulan berjalan</h4>
              <div className="fms-monthly-grid">
                {numberField('KPI 1 IKE tertulis', draft.kpi.ikeReported, (v) => update((n) => { n.kpi.ikeReported = v; }), '0.01')}
                <Metric label="Rating IKE" value={String(calc.ratings[0] || '-')} hint={`IKE hitung ${fmt(calc.ike,2)}`} />
                {numberField('KPI 2 BAST vs as-built (%)', draft.kpi.bastPercent, (v) => update((n) => { n.kpi.bastPercent = v; }), '0.01')}
                {numberField('Rating BAST tertulis', draft.kpi.bastReportedRating, (v) => update((n) => { n.kpi.bastReportedRating = v; }))}
                <Metric label="Rating BAST skala" value={String(calc.ratings[1] || '-')} />
                {numberField('KPI 3 panel infrared dicek', draft.kpi.infraredDone, (v) => update((n) => { n.kpi.infraredDone = v; }))}
                {numberField('Total panel infrared', draft.kpi.infraredTotal, (v) => update((n) => { n.kpi.infraredTotal = v; }))}
                <Metric label="Rating infrared" value={String(calc.ratings[2] || '-')} hint={draft.kpi.infraredTotal ? pct(draft.kpi.infraredDone/draft.kpi.infraredTotal) : ''} />
                <Field label="KPI 4 Code Red (kejadian, kosong = belum diisi)" type="number" value={draft.kpi.codeRed ?? ''} onChange={(v) => update((n) => { n.kpi.codeRed = v === '' ? null : num(v); })} />
                <Metric label="Rating Code Red" value={String(calc.ratings[3] || '-')} />
                <Metric label="KPI 5 keluhan" value={fmt(draft.pe.complaints)} hint={`Rating ${calc.ratings[4]}`} />
                {numberField('KPI 6 rating suhu/kelembaban manual', draft.kpi.temperatureRating, (v) => update((n) => { n.kpi.temperatureRating = v; }))}
                <Field label="Self assessment budget (%)" type="number" step="0.01" value={draft.kpi.budgetPercent ?? ''} onChange={(v) => update((n) => { n.kpi.budgetPercent = v === '' ? null : num(v); })} />
                <Metric label="Rating budget" value={String(calc.ratings[6] || '-')} />
                <Metric label="Rata-rata rating terisi" value={fmt(calc.ratingAverage,2)} />
              </div>

              <h4>Kalibrasi alat medis</h4>
              <div className="fms-monthly-grid">
                {numberField('Alat wajib kalibrasi', draft.calibration.required, (v) => update((n) => { n.calibration.required = v; }))}
                {numberField('Sudah kalibrasi', draft.calibration.done, (v) => update((n) => { n.calibration.done = v; }))}
                <Metric label="Belum" value={fmt(Math.max(0,draft.calibration.required-draft.calibration.done))} />
                <Metric label="% sudah" value={pct(calc.calibrationPercent)} />
              </div>
              <TextField label="Keterangan kalibrasi" value={draft.calibration.note} onChange={(v) => update((n) => { n.calibration.note = v; })} />

              <h4>Kerusakan alat medis & non medis</h4>
              {draft.equipmentDamage.map((r,i) => <div className="fms-monthly-card" key={String(r.id)}>
                <div className="fms-monthly-grid">
                  <Field label="Jenis" value={String(r.type || '')} onChange={(v) => updateRow('equipmentDamage',i,'type',v)} />
                  <Field label="Nama alat" value={String(r.name || '')} onChange={(v) => updateRow('equipmentDamage',i,'name',v)} />
                  <Field label="Tanggal rusak" type="date" value={String(r.damagedDate || '')} onChange={(v) => updateRow('equipmentDamage',i,'damagedDate',v)} />
                  <Field label="Tanggal selesai" type="date" value={String(r.doneDate || '')} onChange={(v) => updateRow('equipmentDamage',i,'doneDate',v)} />
                  <Field label="Status" value={String(r.status || '')} onChange={(v) => updateRow('equipmentDamage',i,'status',v)} />
                </div>
                <TextField label="Jenis kerusakan" value={String(r.damage || '')} onChange={(v) => updateRow('equipmentDamage',i,'damage',v)} />
                <TextField label="Keterangan" value={String(r.note || '')} onChange={(v) => updateRow('equipmentDamage',i,'note',v)} />
                <button type="button" onClick={() => removeRow('equipmentDamage',i)}>Hapus kerusakan</button>
              </div>)}
              <button type="button" onClick={() => addRow('equipmentDamage',{type:'Medis',name:'',damage:'',damagedDate:'',doneDate:'',status:'Progress',note:''})}>+ Tambah kerusakan alat</button>
            </section>
          )}

          {section === 'master' && (
            <section>
              <h3>Master Tetap & Perizinan Ringkas</h3>
              <p className="fms-monthly-help">Bagian ini tidak diisi ulang tiap bulan. Ubah hanya bila ada perubahan resmi. Nomor izin lengkap tidak ditampilkan di MVP ini; daftar ringkas berisi nama, kedaluwarsa, dan status.</p>
              <TextField label="Struktur organisasi" rows={4} value={draft.master.organization} onChange={(v) => update((n) => { n.master.organization = v; })} />
              <TextField label="Target indikator & standar" rows={4} value={draft.master.targets} onChange={(v) => update((n) => { n.master.targets = v; })} />
              <TextField label="Standar grounding" rows={3} value={draft.master.grounding} onChange={(v) => update((n) => { n.master.grounding = v; })} />
              <h4>42 perizinan</h4>
              <div className="fms-monthly-table-wrap"><table className="fms-monthly-table"><thead><tr><th>No</th><th>Nama izin</th><th>Kedaluwarsa</th><th>Status</th><th /></tr></thead><tbody>
                {draft.master.permits.map((r,i) => <tr key={String(r.id)}>
                  <td>{num(r.no) || i+1}</td>
                  <td><input value={String(r.name || '')} onChange={(e) => update((n) => { n.master.permits[i].name = e.target.value; })} /></td>
                  <td><input value={String(r.expiry || '')} onChange={(e) => update((n) => { n.master.permits[i].expiry = e.target.value; })} /></td>
                  <td><input value={String(r.status || '')} onChange={(e) => update((n) => { n.master.permits[i].status = e.target.value; })} /></td>
                  <td><button type="button" onClick={() => update((n) => { n.master.permits.splice(i,1); })}>Hapus</button></td>
                </tr>)}
              </tbody></table></div>
              <button type="button" onClick={() => update((n) => { n.master.permits.push(row({no:n.master.permits.length+1,name:'',expiry:'',status:'Masih aktif'})); })}>+ Tambah perizinan</button>
            </section>
          )}

          {section === 'cek' && (
            <section>
              <h3>Cek Data Sebelum Laporan Dikirim</h3>
              <div className="fms-monthly-metrics">
                <Metric label="OK" value={fmt(checks.length-checkIssues)} />
                <Metric label="PERIKSA" value={fmt(checkIssues)} hint="Betulkan atau jelaskan definisinya" />
              </div>
              <div className="fms-monthly-table-wrap"><table className="fms-monthly-table"><thead><tr><th>Area</th><th>Pemeriksaan</th><th>Nilai A</th><th>Nilai B</th><th>Status</th><th>Tindakan</th></tr></thead><tbody>
                {checks.map((c) => <tr key={`${c.area}-${c.label}`} className={c.ok ? '' : 'fms-monthly-check-bad'}>
                  <td>{c.area}</td><td>{c.label}</td><td>{c.a}</td><td>{c.b}</td>
                  <td><strong>{c.ok ? 'OK' : 'PERIKSA'}</strong></td><td>{c.ok ? '-' : c.action}</td>
                </tr>)}
              </tbody></table></div>
            </section>
          )}

          {section === 'ekspor' && (
            <section>
              <h3>Ekspor & Sinkronisasi</h3>
              <div className="fms-monthly-alert">
                <strong>PowerPoint belum digenerate langsung di browser pada MVP ini.</strong>
                <span>Unduh paket JSON sebagai input generator PPTX tahap berikut. CSV massal dan ringkasan cetak A4 sudah bisa dipakai sekarang.</span>
              </div>
              <div className="fms-monthly-actions">
                <button type="button" className="primary" onClick={exportJson}>Unduh Paket JSON Generator PPTX</button>
                <button type="button" onClick={exportCsv}>Unduh CSV Massal Semua Bagian</button>
                <button type="button" onClick={printSummary}>Cetak / Simpan PDF Ringkasan A4</button>
                <button type="button" disabled={busy} onClick={saveBackend}>Simpan Draft ke Backend</button>
                <button type="button" disabled={busy} onClick={() => void listBackend(true)}>Muat Daftar Backend</button>
              </div>
              <p className="fms-monthly-help">Draft lokal tersimpan otomatis per periode di browser ini{userName ? ` untuk ${userName}` : ''}. Backend menyimpan payload tanpa data foto; foto facility tour hanya nama file sampai upload Drive diaktifkan. Bila Code.gs baru belum dideploy, tombol backend akan gagal dengan jujur dan draft lokal tetap aman.</p>
              {backendPeriods.length > 0 && (
                <div className="fms-monthly-table-wrap"><table className="fms-monthly-table"><thead><tr><th>Periode</th><th>Status</th><th>Diperbarui</th><th>Oleh</th><th /></tr></thead><tbody>
                  {backendPeriods.map((r) => <tr key={r.period}><td>{periodLabel(r.period)}</td><td>{r.status}</td><td>{r.updatedAt}</td><td>{r.updatedBy}</td><td><button type="button" disabled={busy} onClick={() => void loadBackend(r.period)}>Muat</button></td></tr>)}
                </tbody></table></div>
              )}
            </section>
          )}
        </main>

        <section className="fms-monthly-print" aria-hidden="true">
          <h1>{draft.title}</h1>
          <p>Periode {periodLabel(draft.period)} · Status {draft.status} · Disusun oleh {draft.preparedBy}</p>
          <h2>Ringkasan Eksekutif</h2>
          <pre>{draft.executiveNotes || '-'}</pre>
          <table><tbody>
            <tr><th>Komplain PE</th><td>{fmt(draft.pe.complaints)} ({fmt(draft.pe.percent,2)}%)</td><th>Ketenagaan</th><td>{fmt(calc.staffingTotal)} orang</td></tr>
            <tr><th>PM compliance</th><td>{pct(calc.pmCompliance)} ({fmt(calc.pmDone)}/{fmt(calc.pmScheduled)})</td><th>Portal</th><td>{fmt(draft.portal.total)} tiket, selisih status {fmt(calc.portalDiff)}</td></tr>
            <tr><th>Facility tour</th><td>{fmt(calc.tourDone)}/{fmt(draft.facilityTour.length)} Done</td><th>Listrik / IKE</th><td>{fmt(calc.electricityTotal)} kWh / {fmt(calc.ike,2)}</td></tr>
            <tr><th>Air</th><td>{fmt(num(draft.utilities.water.volume))} m³</td><th>Solar stok akhir</th><td>{fmt(calc.solarEnd)} L</td></tr>
            <tr><th>Rating PDP rata-rata</th><td>{fmt(calc.ratingAverage,2)}</td><th>Cek data</th><td>{checkIssues} PERIKSA</td></tr>
          </tbody></table>
          <h2>Top 3 Kerusakan</h2>
          <table><thead><tr><th>#</th><th>Kategori</th><th>Tiket</th><th>Action plan</th></tr></thead><tbody>
            {draft.top3.map((r) => <tr key={String(r.id)}><td>{r.rank}</td><td>{r.category}</td><td>{r.tickets}</td><td>{r.actionPlan}</td></tr>)}
          </tbody></table>
          <h2>Cek Data yang Perlu Perhatian</h2>
          {checkIssues === 0 ? <p>Semua pemeriksaan OK.</p> : <ul>{checks.filter((c) => !c.ok).map((c) => <li key={c.label}><strong>{c.area}:</strong> {c.label} ({c.a} vs {c.b}). {c.action}</li>)}</ul>}
        </section>
      </div>
    </div>
  );
};

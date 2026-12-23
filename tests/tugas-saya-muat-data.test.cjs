// Uji pemuatan data halaman Tugas Saya: snapshot kosong saat dibuka
// (PPM + tiket portal belum sinkron), data datang belakangan harus
// memperbarui angka tanpa reload; kosong yang sah tidak memuat selamanya.
// Jalankan: node tests/tugas-saya-muat-data.test.cjs
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const quick = fs.readFileSync(path.join(__dirname, '..', 'src/modules/QuickToolsModal.tsx'), 'utf8');
const legacy = fs.readFileSync(path.join(__dirname, '..', 'public/legacy/app.js'), 'utf8');

// Ambil helper murni pemuatan Tugas Saya dari sumber TSX.
const start = quick.indexOf('export const TUGAS_POLL_MS');
const end = quick.indexOf('function triggerLazyHydrationIfNeeded');
assert.ok(start >= 0 && end > start, 'helper pemuatan Tugas Saya tidak ditemukan (snapshot hanya diambil sekali?)');
const code = quick.slice(start, end)
  .replace(/export (const|function)/g, '$1')
  .replace(/: FmsSnapshot\['\w+'\]/g, '')
  .replace(/: FmsSnapshot/g, '')
  .replace(/: boolean/g, '')
  .replace(/: string/g, '')
  .replace(/: number/g, '')
  .replace(/: \{[^}]+\}/g, '');
const helpers = new Function(
  `${code}; return { TUGAS_POLL_MS, TUGAS_LOADING_MAX_POLLS, ppmPlansEmpty, snapshotNeedsHydration, tugasSnapshotHasData, tugasSnapshotSignature, shouldShowTugasLoading };`
)();
const {
  TUGAS_POLL_MS, TUGAS_LOADING_MAX_POLLS, snapshotNeedsHydration,
  tugasSnapshotHasData, tugasSnapshotSignature, shouldShowTugasLoading,
} = helpers;

let passed = 0;
function check(name, fn) { fn(); passed += 1; console.log(`ok - ${name}`); }

const ppmPlan = (units) => ({ '2026': { rows: [{ target: units, achievement: 0, monthIndex: 11, units: Array.from({ length: units }, (_, i) => ({ id: `u${i}` })) }] } });
const emptySnap = { portalTickets: [], ppmHvacPlans: {}, ppmMepPlans: {}, ppmPanelPlans: {}, ppmSipilPlans: {} };
const fullSnap = {
  portalTickets: Array.from({ length: 10 }, (_, i) => ({ noTiket: `T-${i}`, statusPortal: 'Open' })),
  ppmHvacPlans: ppmPlan(70), ppmMepPlans: {}, ppmPanelPlans: {}, ppmSipilPlans: {},
  fmsAssets: [{}], biomedisData: { assets: [] }, spoDocuments: [{}], dailyChecklistRecords: [{}],
};

check('reproduksi: snapshot awal kosong -> indikator memuat, bukan angka 0 final', () => {
  assert.equal(tugasSnapshotHasData(emptySnap), false);
  assert.equal(shouldShowTugasLoading({ hasData: false, pollsElapsed: 0 }), true);
});

check('data datang belakangan (PPM 70 + Tiket 10) -> terdeteksi tanpa reload, indikator hilang', () => {
  assert.equal(tugasSnapshotHasData(fullSnap), true);
  assert.equal(shouldShowTugasLoading({ hasData: true, pollsElapsed: 1 }), false);
  assert.notEqual(tugasSnapshotSignature(emptySnap), tugasSnapshotSignature(fullSnap),
    'tanda tangan snapshot harus berubah agar halaman menggambar ulang angka');
});

check('kosong yang sah setelah sinkron: indikator berhenti, tidak selamanya', () => {
  assert.equal(shouldShowTugasLoading({ hasData: false, pollsElapsed: TUGAS_LOADING_MAX_POLLS }), false);
  assert.ok(TUGAS_LOADING_MAX_POLLS * TUGAS_POLL_MS <= 30000, 'batas memuat harus wajar (<=30 detik)');
});

check('pemicu lazy hydration mencakup rencana PPM dan tiket portal kosong', () => {
  const base = { fmsAssets: [{}], biomedisData: { assets: [] }, spoDocuments: [{}], dailyChecklistRecords: [{}] };
  assert.equal(snapshotNeedsHydration({ ...base, portalTickets: [], ppmHvacPlans: ppmPlan(1) }), true, 'tiket kosong harus memicu');
  assert.equal(snapshotNeedsHydration({ ...base, portalTickets: [{}], ppmHvacPlans: {}, ppmMepPlans: {}, ppmPanelPlans: {}, ppmSipilPlans: {} }), true, 'PPM kosong harus memicu');
  assert.equal(snapshotNeedsHydration(fullSnap), false, 'data lengkap tidak perlu hydration ulang');
});

check('polling berkala selama halaman terbuka dan berhenti saat ditutup (tanpa bocor interval)', () => {
  assert.equal(TUGAS_POLL_MS, 3000);
  const tugasEffect = quick.slice(quick.indexOf('if (!tugasPageOpen)'), quick.indexOf('const kpiPageOpen'));
  assert.ok(tugasEffect.includes('window.setInterval'), 'halaman Tugas Saya harus memperbarui snapshot berkala');
  assert.ok(tugasEffect.includes('TUGAS_POLL_MS'), 'interval harus memakai konstanta polling Tugas Saya');
  assert.ok(tugasEffect.includes('getSnapshot()'), 'polling harus membaca snapshot terbaru');
  assert.ok((tugasEffect.match(/window\.clearInterval/g) || []).length >= 2,
    'interval polling + host harus dibersihkan saat halaman ditutup/unmount');
});

check('indikator "Memuat data" tampil di halaman Tugas Saya', () => {
  const page = quick.slice(quick.indexOf('aria-label="Tugas Saya"'), quick.indexOf('monthlyReportOpen && isAdmin'));
  assert.ok(page.includes('Memuat data'), 'indikator memuat harus terlihat di halaman');
  assert.ok(page.includes('tugasLoading'), 'indikator harus dikendalikan state memuat');
});

check('legacy: view tugas-saya memicu hydration modul aset (PPM) dari halamannya sendiri', () => {
  assert.ok(
    legacy.includes('case`tugas-saya`:case`ppm-hvac`:'),
    'Y_ harus memetakan tugas-saya ke modul aset, kalau tidak PPM tidak pernah di-hydrate dari halaman Tugas Saya'
  );
});

console.log(`\n${passed} test pemuatan Tugas Saya lulus.`);

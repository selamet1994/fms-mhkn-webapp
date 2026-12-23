// Uji kartu ceklis Tugas Saya: nama sistem sudah/belum diceklis hari ini.
// Jalankan: node tests/kartu-ceklis-sudah-belum.test.cjs
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const quick = fs.readFileSync(path.join(__dirname, '..', 'src/modules/QuickToolsModal.tsx'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'src/style.css'), 'utf8');

const start = quick.indexOf('export const CEKLIS_20_SISTEM');
const end = quick.indexOf('export const QuickToolsOverlay');
assert.ok(start >= 0 && end > start, 'helper status ceklis 20 sistem tidak ditemukan');
const code = quick.slice(start, end)
  .replace(/export (const|function)/g, '$1')
  .replace(/: Array<\{[^}]+\}>/g, '')
  .replace(/: Record<string, string>/g, '')
  .replace(/: unknown/g, '')
  .replace(/: string\[\]/g, '')
  .replace(/: string/g, '')
  .replace(/: Date/g, '')
  .replace(/\): \{[^}]+\}/g, ')')
  .replace(/records: Array<Record<string, unknown>> \| undefined,/g, 'records,');
const helpers = new Function(
  `${code}; return { CEKLIS_20_SISTEM, normalizeCeklisKategori, checklistSystemStatus, weekRangeYmd };`
)();
const { CEKLIS_20_SISTEM, checklistSystemStatus, weekRangeYmd } = helpers;

let passed = 0;
function check(name, fn) { fn(); passed += 1; console.log(`ok - ${name}`); }
const TODAY = '2026-12-23';
const rec = (kategori, tanggal = TODAY, extra = {}) => ({ kategori, tanggal, ...extra });

check('daftar tepat 20 sistem, kode unik', () => {
  assert.equal(CEKLIS_20_SISTEM.length, 20);
  assert.equal(new Set(CEKLIS_20_SISTEM.map((s) => s.kode)).size, 20);
});

check('19/20: yang belum disebut namanya, sudah 19 nama', () => {
  const records = CEKLIS_20_SISTEM.filter((s) => s.kode !== 'AEROCOM').map((s) => rec(s.kode));
  const st = checklistSystemStatus(records, TODAY);
  assert.equal(st.done.length, 19);
  assert.deepEqual(st.pending, ['AEROCOM']);
});

check('shift pagi+siang sistem sama tidak dobel; contoh & hari lain diabaikan', () => {
  const st = checklistSystemStatus([
    rec('GENSET'), rec('GENSET'), rec('CHILLER', TODAY, { isExample: true }),
    rec('PUTM', '2026-12-22'), rec('PUTR', `${TODAY}T08:05:00+07:00`),
  ], TODAY);
  assert.deepEqual(st.done, ['GENSET', 'PUTR']);
  assert.equal(st.pending.length, 18);
});

check('nama tampilan/alias kategori lama tetap dikenali', () => {
  const st = checklistSystemStatus([
    rec('PLN METER'), rec('NETRALISIR'), rec('ROOF WATER TANK'),
    rec('AHU OT 1 & 2'), rec('UPS Lt. 6'), rec('SISTEM RO (LT.10 & B1)'),
  ], TODAY);
  assert.deepEqual(st.done, ['PLN METER', 'AHU OT 1 & 2', 'SISTEM RO (LT.10 & B1)', 'UPS Lt. 6', 'ROOF WATER TANK', 'NETRALISIR']);
});

check('kosong: semua 20 belum; lengkap: pending kosong', () => {
  assert.equal(checklistSystemStatus([], TODAY).pending.length, 20);
  assert.equal(checklistSystemStatus(undefined, TODAY).pending.length, 20);
  const full = checklistSystemStatus(CEKLIS_20_SISTEM.map((s) => rec(s.kode)), TODAY);
  assert.equal(full.done.length, 20);
  assert.equal(full.pending.length, 0);
});

check('UI kartu: belum menonjol, sudah bisa dilipat, tombol Isi Ceklis tetap', () => {
  const page = quick.slice(quick.indexOf('aria-label="Tugas Saya"'), quick.indexOf('monthlyReportOpen && isAdmin'));
  assert.ok(page.includes('Belum diceklis'), 'label belum harus tampil');
  assert.ok(page.includes('chkPendingNames.map'), 'nama sistem belum harus dirender');
  assert.ok(page.includes('Sudah diceklis'), 'label sudah harus tampil');
  assert.ok(page.includes('chkDoneNames.map'), 'nama sistem sudah harus dirender');
  assert.ok(page.includes('<details className="fms-ceklis-sudah"'), 'daftar sudah bisa dilipat');
  assert.ok(page.includes('Isi Ceklis'), 'tombol Isi Ceklis harus tetap');
  assert.ok(page.indexOf('Belum diceklis') < page.indexOf('Sudah diceklis'), 'belum tampil sebelum sudah');
  assert.ok(css.includes('.fms-ceklis-chip.belum') && css.includes('.fms-ceklis-chip.sudah'), 'gaya chip belum/sudah harus ada');
  assert.ok(css.includes('html.dark .fms-ceklis-chip.belum'), 'mode gelap harus terbaca');
});

check('UPS Cathlab mingguan: diisi Senin, dicek Rabu = terpenuhi 20/20', () => {
  // 2026-12-21 Senin, 2026-12-23 Rabu (minggu yang sama)
  assert.deepEqual(weekRangeYmd('2026-12-23'), { monday: '2026-12-21', sunday: '2026-12-27' });
  const records = CEKLIS_20_SISTEM.filter((x) => x.kode !== 'UPS_CATHLAB').map((x) => rec(x.kode));
  records.push(rec('UPS Cathlab (1×/Mgg)', '2026-12-21'));
  const st = checklistSystemStatus(records, TODAY);
  assert.equal(st.done.length, 20);
  assert.equal(st.pending.length, 0);
  assert.equal(st.cathlabWeekly, true);
  assert.equal(st.cathlabDate, '2026-12-21');
});

check('UPS Cathlab belum diisi minggu ini = tetap Belum', () => {
  const records = CEKLIS_20_SISTEM.filter((x) => x.kode !== 'UPS_CATHLAB').map((x) => rec(x.kode));
  const st = checklistSystemStatus(records, TODAY);
  assert.equal(st.done.length, 19);
  assert.deepEqual(st.pending, ['UPS Cathlab (1×/Mgg)']);
  assert.equal(st.cathlabWeekly, false);
});

check('UPS Cathlab diisi minggu lalu = Belum minggu ini; Minggu masih minggu sama', () => {
  const lalu = checklistSystemStatus([rec('UPS_CATHLAB', '2026-12-20')], TODAY); // Minggu lalu
  assert.ok(lalu.pending.includes('UPS Cathlab (1×/Mgg)'));
  assert.equal(lalu.cathlabWeekly, false);
  const minggu = checklistSystemStatus([rec('UPS_CATHLAB', '2026-12-21')], '2026-12-27'); // Senin -> Minggu
  assert.ok(minggu.done.includes('UPS Cathlab (1×/Mgg)'));
  assert.equal(minggu.cathlabWeekly, true);
  const hariIni = checklistSystemStatus([rec('UPS_CATHLAB', TODAY)], TODAY);
  assert.equal(hariIni.cathlabWeekly, false); // diisi hari ini = harian biasa
});

check('UI: tanda mingguan + 100% tampil di kartu', () => {
  assert.ok(quick.includes('UPS Cathlab mingguan sudah diisi minggu ini'));
  assert.ok(quick.includes('✓ minggu ini'));
  assert.ok(quick.includes("chkCount === 20 ? ' · 100%'"));
});

console.log(`\n${passed} test kartu ceklis sudah/belum lulus.`);

// Uji regresi urutan kelompok menu web FMS (pratinjau disetujui 2026-12-22).
// Jalankan: npm run test:menu
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const legacy = fs.readFileSync(path.join(__dirname, '..', 'public', 'legacy', 'app.js'), 'utf8');

// Segmen definisi menu utama (array `fe` di komponen header $p).
const menuStart = legacy.indexOf('fe=(0,N.useMemo)(()=>[{id:`home`');
assert.ok(menuStart >= 0, 'definisi menu utama fe tidak ditemukan');
const menuEnd = legacy.indexOf('],[e,r,h,i,o,s,a,c,l,u,d,f,p,m])', menuStart);
assert.ok(menuEnd > menuStart, 'akhir definisi menu fe tidak ditemukan');
const menu = legacy.slice(menuStart, menuEnd);

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log(`PASS ${name}`);
}

function groupIndex(id, label) {
  const idx = menu.indexOf(`{id:\`${id}\`,label:\`${label}\``);
  assert.ok(idx >= 0, `kelompok ${label} (${id}) tidak ditemukan`);
  return idx;
}

check('urutan menu utama: Home, SDM & SPO, Tugas Saya, Operasional, Utilitas & Energi, Inventaris & PPM, Biomedis, Tiket Portal', () => {
  const groups = [
    ['home', 'Home'],
    ['sdm-spo', 'SDM & SPO'],
    ['tugas-saya', 'Tugas Saya'],
    ['operasional', 'Operasional'],
    ['utilitas', 'Utilitas & Energi'],
    ['aset-ppm', 'Inventaris & PPM'],
    ['biomedis', 'Biomedis'],
    ['portal-tickets', 'Tiket Portal'],
  ];
  const positions = groups.map(([id, label]) => groupIndex(id, label));
  const sorted = [...positions].sort((a, b) => a - b);
  assert.deepEqual(positions, sorted, `urutan kelompok salah: ${groups.map((g, i) => `${g[1]}@${positions[i]}`).join(', ')}`);
});

check('Tugas Saya menu utama berdiri sendiri di bawah SDM & SPO, bukan sub', () => {
  const start = groupIndex('sdm-spo', 'SDM & SPO');
  const tugas = groupIndex('tugas-saya', 'Tugas Saya');
  const end = groupIndex('operasional', 'Operasional');
  const seg = menu.slice(start, tugas);
  const items = ['spo', 'training', 'weekly-quiz'].map((id) => seg.indexOf(`{id:\`${id}\``));
  assert.ok(items.every((i) => i >= 0), 'item SDM & SPO hilang');
  assert.deepEqual(items, [...items].sort((a, b) => a - b));
  assert.ok(!seg.includes('tugas-saya'), 'Tugas Saya tidak boleh jadi item/sub di dalam SDM & SPO');
  assert.ok(menu.includes('...(e?[{id:`tugas-saya`,label:`Tugas Saya`'), 'Tugas Saya hanya tampil saat login');
  assert.ok(menu.includes('directView:`tugas-saya`'), 'Tugas Saya harus menu utama directView sejajar Home/Tiket Portal');
  assert.ok(tugas < end, 'Tugas Saya harus sebelum Operasional');
});

check('urutan item Operasional, Utilitas & Energi, Biomedis sesuai pratinjau', () => {
  const order = [
    'reports', 'technical-meeting', 'roster', 'daily-checklist',
    'utilities', 'panel-kwh', 'utility-test', 'tools-ike-sni', 'kpi-keandalan-utilitas',
    'biomedis:aset', 'biomedis:kalibrasi', 'biomedis:penjadwalan-ppm',
    'biomedis:uji-fungsi', 'biomedis:mutasi', 'biomedis:repair',
  ];
  const positions = order.map((id) => {
    const idx = menu.indexOf(`{id:\`${id}\``);
    assert.ok(idx >= 0, `item ${id} hilang`);
    return idx;
  });
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b));
});

check('semua menu lama tetap ada (tidak ada yang dihapus)', () => {
  const ids = [
    'home', 'sdm-spo', 'operasional', 'utilitas', 'aset-ppm', 'biomedis', 'portal-tickets',
    'spo', 'training', 'weekly-quiz', 'tugas-saya',
    'reports', 'technical-meeting', 'roster', 'daily-checklist',
    'utilities', 'panel-kwh', 'utility-test', 'tools-ike-sni', 'kpi-keandalan-utilitas',
    'fms-assets', 'ppm-hvac', 'equipment-history', 'inventory', 'permintaan-part',
    'as-built-drawing', 'vendor-ba',
    'biomedis:aset', 'biomedis:kalibrasi', 'biomedis:penjadwalan-ppm',
    'biomedis:uji-fungsi', 'biomedis:mutasi', 'biomedis:repair',
  ];
  for (const id of ids) assert.ok(menu.includes(`{id:\`${id}\``), `menu ${id} hilang`);
});

check('badge angka tetap dari data (bukan angka pratinjau statis)', () => {
  assert.ok(menu.includes('label:`Perpustakaan SPO`') && /Perpustakaan SPO`.{0,220}?badge:a/.test(menu), 'badge SPO harus dari spoCount (a)');
  assert.ok(/Training FMS`.{0,220}?badge:c/.test(menu), 'badge Training harus dari trainingCount (c)');
  assert.ok(/Laporan Harian`.{0,220}?badge:r/.test(menu), 'badge Laporan Harian harus dari reportsCount (r)');
  assert.ok(/Tiket Portal`.{0,220}?badge:p/.test(menu), 'badge Tiket Portal harus dari portalTicketsCount (p)');
  assert.ok(/Inventaris Medis`.{0,220}?badge:o/.test(menu), 'badge Inventaris Medis harus dari biomedisCount (o)');
  assert.ok(/Complain & Repair`.{0,220}?badge:s/.test(menu), 'badge Complain & Repair harus dari biomedisOpenRepairs (s)');
});

check('desktop dan drawer HP memakai array urutan yang sama', () => {
  assert.ok(legacy.includes('children:fe.map(e=>'), 'navigasi desktop harus memetakan fe langsung');
  assert.ok(legacy.includes('children:fe.filter(e=>e.id!==`home`).map(e=>'), 'drawer HP harus memetakan fe tanpa Home (SDM & SPO paling atas)');
});

check('buka-tutup kelompok tidak mengacak urutan (satu dropdown terbuka, awal tertutup)', () => {
  assert.ok(legacy.includes('[ae,D]=(0,N.useState)(()=>({}))'), 'status awal kelompok harus tertutup semua');
  assert.ok(legacy.includes('D(t=>({[e.id]:!t?.[e.id]}))'), 'toggle harus membuka satu kelompok saja');
  assert.ok(!legacy.includes('D(t=>({...t,[e.id]:!t?.[e.id]}))'), 'toggle lama multi-terbuka harus hilang');
});


check('Tugas Saya halaman biasa view tugas-saya, bukan pop-up, chip lama hilang', () => {
  assert.ok(menu.includes('label:`Tugas Saya`'), 'label Tugas Saya harus ada di menu');
  assert.ok(!legacy.includes('if(e===`tugas-saya`)'), 'klik Tugas Saya tidak boleh dicegat jadi pop-up; harus navigasi view biasa');
  const quick = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', 'QuickToolsModal.tsx'), 'utf8');
  assert.ok(quick.includes("currentView === 'tugas-saya'"), 'halaman Tugas Saya harus dari view tugas-saya');
  assert.ok(quick.includes('fms-tugas-page-host') && quick.includes('createPortal('), 'isi Tugas Saya dirender penuh di area konten utama');
  assert.ok(!quick.includes('aria-label="Tugas Saya Hari Ini"'), 'popup Tugas Saya lama harus hilang');
  assert.ok(quick.includes('<PpmTugasSection') && quick.includes('Ceklis 20 Sistem Hari Ini') && quick.includes('Operan Shift Sebelumnya'), 'isi PPM/ceklis/tiket/operan harus tetap');
  assert.ok(!quick.includes('title="Tugas Saya Hari Ini'), 'chip melayang Tugas Saya lama harus hilang (pindah, bukan dobel)');
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'style.css'), 'utf8');
  assert.ok(css.includes('body.fms-tugas-page-open #root main > *:not(.fms-tugas-page-host)'), 'CSS halaman Tugas Saya harus menyembunyikan konten legacy lain');
});

check('navigasi bawah: Home, Ceklis, Laporan, Tugas Saya, Menu (Biomedis hanya di sidebar)', () => {
  const start = legacy.indexOf('_e=[{id:`dashboard`,label:`Home`');
  assert.ok(start >= 0, 'definisi navigasi bawah _e tidak ditemukan');
  const seg = legacy.slice(start, legacy.indexOf('],ve=', start));
  const ids = ['dashboard', 'daily-checklist', 'reports', 'tugas-saya'].map((id) => seg.indexOf(`{id:\`${id}\``));
  assert.ok(ids.every((i) => i >= 0), 'item navigasi bawah hilang');
  assert.deepEqual(ids, [...ids].sort((a, b) => a - b), 'urutan navigasi bawah salah');
  assert.ok(seg.includes('label:`Tugas Saya`'), 'label Tugas Saya harus ada di navigasi bawah');
  assert.ok(!seg.includes('`biomedis`') && !seg.includes('label:`Biomedis`'), 'Biomedis tidak boleh lagi di navigasi bawah');
  assert.ok(menu.includes('{id:`biomedis`,label:`Biomedis`'), 'kelompok Biomedis sidebar harus tetap ada');
  assert.ok(legacy.includes('onClick:()=>he(e.id)'), 'klik navigasi bawah harus lewat handler he (tugas-saya navigasi halaman)');
});

check('pilihan kategori PPM: Semua, HVAC, SIPIL, MEP, ELECTRICAL=PANEL tanpa dobel', () => {
  const ppm = fs.readFileSync(path.join(__dirname, '..', 'src', 'modules', 'PpmTugasSection.tsx'), 'utf8');
  const ids = ["'Semua'", "'HVAC'", "'SIPIL'", "'MEP'", "'ELECTRICAL'"].map((x) => ppm.indexOf(`id: ${x}`));
  assert.ok(ids.every((i) => i >= 0), 'pilihan kategori PPM hilang');
  assert.deepEqual(ids, [...ids].sort((a, b) => a - b), 'urutan pilihan kategori salah');
  assert.ok(ppm.includes("{ id: 'ELECTRICAL', label: 'ELECTRICAL', source: 'PANEL' }"), 'ELECTRICAL harus PANEL saja agar tidak dobel dengan MEP');
  assert.ok(ppm.includes('aria-label="Pilihan kategori PPM"') && ppm.includes('aria-selected={active}'), 'chip kategori harus terlihat dan aktif ter-highlight');
  assert.ok(ppm.includes('categoryCounts[c.id]'), 'chip harus menampilkan jumlah per kategori');
  assert.ok(ppm.includes("Semua: weekTasks.length"), 'total Semua harus dari seluruh tugas minggu ini');
  assert.ok(ppm.includes('setCategoryFilter(c.id); setSelected(new Set())'), 'ganti kategori harus membersihkan pilihan bagi tugas');
});

console.log(`\n${passed} test lulus.`);


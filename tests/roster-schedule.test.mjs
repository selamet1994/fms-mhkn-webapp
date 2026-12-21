// Uji parser/generator Excel Jadwal Tim format HC.
// Jalankan: npm run test:roster
// File contoh asli (opsional): ROSTER_SAMPLE_XLSX=/path/JANUARI_2027.xlsx npm run test:roster
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  buildRosterScheduleXlsx,
  parseRosterScheduleXlsx,
} from '../src/modules/rosterScheduleXlsx.ts';

let passed = 0;
async function check(name, fn) {
  await fn();
  passed++;
  console.log(`PASS ${name}`);
}

function person(nama, shifts, nik = '1234567', jabatan = 'Teknisi') {
  return { nama, nik, jabatan, shifts };
}

await check('round-trip Januari 31 hari', async () => {
  const people = [
    person('Andi Contoh', Array.from({ length: 31 }, (_, i) => (i % 7 === 0 ? 'WO' : 'PA'))),
    person('Budi Contoh', Array.from({ length: 31 }, (_, i) => (i === 0 ? 'SI-H' : i % 7 === 6 ? 'WO' : 'MA')), '7654321'),
  ];
  const blob = buildRosterScheduleXlsx('2027-01', people);
  const parsed = await parseRosterScheduleXlsx(await blob.arrayBuffer());
  assert.equal(parsed.month, '2027-01');
  assert.equal(parsed.daysInMonth, 31);
  assert.equal(parsed.people.length, 2);
  assert.deepEqual(parsed.people.map((p) => p.shifts), people.map((p) => p.shifts));
  assert.equal(parsed.issues.filter((i) => i.kind === 'error').length, 0);
});

await check('Februari 28 hari dan April 30 hari', async () => {
  for (const [month, days] of [['2027-02', 28], ['2027-04', 30]]) {
    const blob = buildRosterScheduleXlsx(month, [
      person('Andi Contoh', Array.from({ length: days }, () => 'PO1')),
    ]);
    const parsed = await parseRosterScheduleXlsx(await blob.arrayBuffer());
    assert.equal(parsed.month, month);
    assert.equal(parsed.daysInMonth, days);
    assert.equal(parsed.people[0].hariKerja, days);
    assert.equal(parsed.issues.filter((i) => i.kind === 'error').length, 0);
  }
});

await check('kode tidak dikenal menjadi error pemblokir', async () => {
  const shifts = Array.from({ length: 31 }, () => 'PA');
  shifts[4] = 'XX';
  const blob = buildRosterScheduleXlsx('2027-01', [person('Andi Contoh', shifts)]);
  const parsed = await parseRosterScheduleXlsx(await blob.arrayBuffer());
  const errors = parsed.issues.filter((i) => i.kind === 'error');
  assert.equal(errors.length, 1);
  assert.match(errors[0].message, /XX/);
  assert.match(errors[0].message, /tanggal 5/);
});

await check('nama dobel menjadi error', async () => {
  const shifts = Array.from({ length: 31 }, () => 'WO');
  const blob = buildRosterScheduleXlsx('2027-01', [
    person('Andi Contoh', shifts),
    person('andi  contoh', shifts, '9999999'),
  ]);
  const parsed = await parseRosterScheduleXlsx(await blob.arrayBuffer());
  assert.ok(parsed.issues.some((i) => i.kind === 'error' && /dobel/.test(i.message)));
});

await check('NIK kosong/dobel hanya peringatan', async () => {
  const shifts = Array.from({ length: 31 }, () => 'PA');
  const blob = buildRosterScheduleXlsx('2027-01', [
    person('Andi Contoh', shifts, ''),
    person('Budi Contoh', shifts, '111'),
    person('Citra Contoh', shifts, '111'),
  ]);
  const parsed = await parseRosterScheduleXlsx(await blob.arrayBuffer());
  assert.equal(parsed.issues.filter((i) => i.kind === 'error').length, 0);
  assert.ok(parsed.issues.some((i) => i.kind === 'warning' && /NIK kosong/.test(i.message)));
  assert.ok(parsed.issues.some((i) => i.kind === 'warning' && /NIK tidak unik/.test(i.message)));
});

await check('sheet Template hilang ditolak', async () => {
  const blob = buildRosterScheduleXlsx('2027-01', [
    person('Andi Contoh', Array.from({ length: 31 }, () => 'PA')),
  ]);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const needle = new TextEncoder().encode('name="Template"');
  outer: for (let i = 0; i + needle.length <= bytes.length; i++) {
    for (let j = 0; j < needle.length; j++) if (bytes[i + j] !== needle[j]) continue outer;
    bytes[i + needle.length - 2] = 'X'.charCodeAt(0);
    break;
  }
  await assert.rejects(
    () => parseRosterScheduleXlsx(bytes),
    /Sheet "Template" tidak ditemukan/
  );
});

await check('file rusak ditolak', async () => {
  await assert.rejects(
    () => parseRosterScheduleXlsx(new TextEncoder().encode('bukan excel')),
    /bukan .xlsx/
  );
});

if (process.env.ROSTER_SAMPLE_XLSX) {
  await check('file contoh asli JANUARI_2027.xlsx', async () => {
    const parsed = await parseRosterScheduleXlsx(
      fs.readFileSync(process.env.ROSTER_SAMPLE_XLSX)
    );
    assert.equal(parsed.month, '2027-01');
    assert.equal(parsed.daysInMonth, 31);
    assert.equal(parsed.people.length, 17);
    assert.equal(parsed.totalHariKerja, 397);
    assert.equal(parsed.totalHariWo, 130);
    assert.equal(parsed.issues.filter((i) => i.kind === 'error').length, 0);
    const blob = buildRosterScheduleXlsx(parsed.month, parsed.people);
    const again = await parseRosterScheduleXlsx(await blob.arrayBuffer());
    assert.deepEqual(
      again.people.map((p) => [p.nama, p.jabatan, p.shifts]),
      parsed.people.map((p) => [p.nama, p.jabatan, p.shifts])
    );
    assert.equal(
      again.people.filter((p, i) => p.nik === parsed.people[i].nik).length,
      17
    );
  });
}


// --- Perbaikan 2026-12-21: WO/-H tampil+terhitung, NIK tersembunyi,
// --- duplikat nama terpotong terdeteksi.
import {
  countRosterShiftCodes,
  detectSimilarNamePairs,
  findSimilarMemberNames,
} from '../src/modules/rosterScheduleXlsx.ts';

await check('hitungan Januari 397 kerja + 130 WO dan Desember 416 + 111 OFF', async () => {
  const jan = [
    ...Array(82).fill('PA'), ...Array(4).fill('PA-H'),
    ...Array(82).fill('SI'), ...Array(4).fill('SI-H'),
    ...Array(58).fill('MA'), ...Array(4).fill('MA-H'),
    ...Array(19).fill('PO'), ...Array(114).fill('PO1'), ...Array(30).fill('PO2'),
    ...Array(130).fill('WO'),
  ];
  assert.deepEqual(countRosterShiftCodes(jan), { hariKerja: 397, hariLibur: 130 });
  const dec = [...Array(416).fill('PA'), ...Array(111).fill('OFF')];
  assert.deepEqual(countRosterShiftCodes(dec), { hariKerja: 416, hariLibur: 111 });
  assert.deepEqual(countRosterShiftCodes(['PO-H', 'PO1-H', 'PO2-H', 'WO', 'OFF', '']),
    { hariKerja: 3, hariLibur: 2 });
});

await check('nama terpotong/mirip terdeteksi, nama beda tidak', async () => {
  const pairs = [
    ['SETIYABUDI TRI INI', 'SETIYABUDI TRI INDARJATI'],
    ['Julianda Bagus Erap', 'Julianda Bagus Erapta'],
    ['Ery Putra', 'Ery Putra Ramadhan'],
    ['Ashraf Faridhal Abdi', 'Ashraf Faridhal Abdillah'],
  ];
  for (const [lama, baru] of pairs) {
    const found = findSimilarMemberNames(baru, [lama, 'Andi Contoh', 'Budi Lain']);
    assert.equal(found.length, 1, `${baru} harus mirip ${lama}`);
    assert.equal(found[0].candidate, lama);
  }
  assert.equal(findSimilarMemberNames('Andi Contoh', ['Andi Contoh']).length, 0);
  assert.equal(findSimilarMemberNames('Andi Contoh', ['Budi Contoh', 'Citra Lain']).length, 0);
  const detected = detectSimilarNamePairs([
    ...pairs.flat(), 'Andi Contoh', 'Budi Lain',
  ]);
  assert.equal(detected.length, 4);
});

await check('legacy: WO/-H tidak dibuang sanitasi, NIK tidak tampil di roster', async () => {
  const legacy = fs.readFileSync(new URL('../public/legacy/app.js', import.meta.url), 'utf8');
  const whitelist = legacy.match(/YC=new Set\(\[([^\]]+)\]\)/);
  assert.ok(whitelist, 'whitelist kode roster YC ditemukan');
  for (const code of ['WO', 'PA-H', 'SI-H', 'MA-H', 'PO-H', 'PO1-H', 'PO2-H', 'OFF']) {
    assert.ok(whitelist[1].includes('`' + code + '`'), `YC memuat ${code}`);
  }
  const rosterStart = legacy.indexOf('DutyRosterView');
  const rosterEnd = legacy.indexOf('EquipmentHistoryView', rosterStart);
  const rosterSegment = legacy.slice(rosterStart, rosterEnd);
  assert.ok(!rosterSegment.includes('.nik'), 'segmen Jadwal Dinas tidak menampilkan/mencari NIK');
  assert.ok(rosterSegment.includes('terjadwalBulanIni'),
    'tabel hanya menampilkan anggota terjadwal bulan itu');
});

await check('backend: NIK termasking non-admin dan merge duplikat berbackup', async () => {
  const backend = fs.readFileSync(new URL('../backend/Code.gs', import.meta.url), 'utf8');
  assert.match(backend, /nik: maskPii \? '' :/);
  assert.match(backend, /function mergeRosterMembers\(/);
  assert.match(backend, /RBakFull_/);
  assert.match(backend, /MBak_/);
  assert.match(backend, /nameMappings/);
  assert.match(backend, /rosterNamesSimilar_/);
});

await check('merge backend: 4 duplikat menyatu, total Des/Jan tetap', async () => {
  const backend = fs.readFileSync(new URL('../backend/Code.gs', import.meta.url), 'utf8');
  const start = backend.indexOf('function rosterCodeTotalsByMonth_');
  const end = backend.indexOf('function backupRosterAndMembersFull_');
  assert.ok(start > 0 && end > start);
  const factory = new Function(
    'formatSheetMonth_', 'sanitizeSheetText_',
    backend.slice(start, end) + '\nreturn { mergeRosterMemberData_, rosterCodeTotalsByMonth_ };'
  );
  const { mergeRosterMemberData_, rosterCodeTotalsByMonth_ } = factory(
    (v) => String(v || '').replace(/^'/, '').slice(0, 7),
    (v) => String(v || '').trim()
  );
  const common = Array.from({ length: 13 }, (_, i) => `Teknisi Umum ${i + 1}`);
  const oldNames = ['SETIYABUDI TRI INI', 'Julianda Bagus Erap', 'Ery Putra Ramadhan', 'Ashraf Faridhal Abdi'];
  const newNames = ['SETIYABUDI TRI INDARJATI', 'Julianda Bagus Erapta', 'Ery Putra', 'Ashraf Faridhal Abdillah'];
  const decCodes = [...Array(416).fill('PA'), ...Array(111).fill('OFF')];
  const janCodes = [
    ...Array(82).fill('PA'), ...Array(4).fill('PA-H'), ...Array(82).fill('SI'),
    ...Array(4).fill('SI-H'), ...Array(58).fill('MA'), ...Array(4).fill('MA-H'),
    ...Array(19).fill('PO'), ...Array(114).fill('PO1'), ...Array(30).fill('PO2'),
    ...Array(130).fill('WO'),
  ];
  const makeRows = (month, names, codes) => names.map((nama, idx) => {
    const row = [`'${month}`, nama, 'SHIFT', ...codes.slice(idx * 31, idx * 31 + 31)];
    while (row.length < 38) row.push('');
    row[35] = 'nik-contoh'; row[36] = 'Teknisi'; row[37] = idx + 1;
    return row;
  });
  const rosterRows = [
    ...makeRows('2026-12', [...common, ...oldNames], decCodes),
    ...makeRows('2027-01', [...common, ...newNames], janCodes),
  ];
  const membersData = [['Nama', 'NIK', 'Tim'],
    ...[...common, ...oldNames, ...newNames].map((n) => [n, 'nik-contoh', 'SHIFT'])];
  const pairs = oldNames.map((from, i) => ({ from, to: newNames[i] }));
  const plan = mergeRosterMemberData_(rosterRows, membersData, pairs, 38);
  assert.equal(plan.membersData.length - 1, 17);
  assert.equal(plan.rosterRows.length, 34);
  const totals = rosterCodeTotalsByMonth_(plan.rosterRows);
  assert.deepEqual(
    [totals['2026-12'].kerja, totals['2026-12'].libur, totals['2026-12'].baris],
    [416, 111, 17]);
  assert.deepEqual(
    [totals['2027-01'].kerja, totals['2027-01'].libur, totals['2027-01'].baris],
    [397, 130, 17]);
  const decNames = plan.rosterRows.filter((r) => String(r[0]).includes('2026-12')).map((r) => r[1]);
  for (const n of newNames) assert.ok(decNames.includes(n), `Desember memakai nama kanonis ${n}`);
  // Konflik kode sebulan yang sama harus membatalkan.
  const conflictRows = [
    ...makeRows('2027-01', [oldNames[0]], Array(31).fill('PA')),
    ...makeRows('2027-01', [newNames[0]], Array(31).fill('SI')),
  ];
  assert.throws(
    () => mergeRosterMemberData_(conflictRows, membersData, [pairs[0]], 38),
    /dibatalkan/);
});

await check('urutan baris stabil mengikuti file dan panel tidak melompat', async () => {
  const legacy = fs.readFileSync(new URL('../public/legacy/app.js', import.meta.url), 'utf8');
  assert.ok(legacy.includes('urutanTerjadwal'), 'tabel mengurutkan dari urutan rosterEntries');
  const panel = fs.readFileSync(
    new URL('../src/modules/RosterScheduleImport.tsx', import.meta.url), 'utf8');
  assert.ok(panel.includes('lastRosterMonthRef'),
    'interval tidak menimpa pilihan bulan download');
  assert.ok(panel.includes("document.body.style.overflow = 'hidden'"),
    'scroll latar dikunci saat preview terbuka');
  assert.ok(panel.includes('overscroll-contain'), 'scroll modal tidak merembet ke latar');
  // Urutan nama file contoh harus sama setelah round-trip download.
  if (process.env.ROSTER_SAMPLE_XLSX) {
    const parsed = await parseRosterScheduleXlsx(
      fs.readFileSync(process.env.ROSTER_SAMPLE_XLSX));
    const again = await parseRosterScheduleXlsx(
      await buildRosterScheduleXlsx(parsed.month, parsed.people).arrayBuffer());
    assert.deepEqual(again.people.map((x) => x.nama), parsed.people.map((x) => x.nama));
    assert.deepEqual(again.people.map((x) => x.shifts), parsed.people.map((x) => x.shifts));
  }
});

await check('urutan eksplisit Januari persis file, Desember tetap, filter/cari stabil', async () => {
  const backend = fs.readFileSync(new URL('../backend/Code.gs', import.meta.url), 'utf8');
  const start = backend.indexOf('function buildRosterByMonth_');
  const end = backend.indexOf('function readCoreOperationalData_', start);
  assert.ok(start > 0 && end > start, 'backend membangun rosterByMonth + urutan eksplisit');
  const factory = new Function(
    'formatSheetMonth_',
    backend.slice(start, end) + '\nreturn { buildRosterByMonth_ };'
  );
  const { buildRosterByMonth_ } = factory(
    (v) => String(v || '').replace(/^'/, '').slice(0, 7)
  );

  // Urutan persis JANUARI_2027.xlsx asli (Eky/Rio/Helen di baris pertama).
  const fileOrder = [
    'Eky Juniarzon', 'Rio Permadi', 'Helen Distiana Fitri', 'Selamet Efendi',
    'Muhlisin', 'Hilman Sholeh', 'Astria Febri Abdillah',
    'SETIYABUDI TRI INDARJATI', 'Muchlis Aulia', 'Chairil Kemal Pasha',
    'Julianda Bagus Erapta', 'Ashraf Faridhal Abdillah', 'Imam Wahyudi',
    'Ery Putra', 'Hirfan Rahmansyah', 'Seam Firdaus', 'Arief Suryanto',
  ];
  if (process.env.ROSTER_SAMPLE_XLSX) {
    const parsed = await parseRosterScheduleXlsx(
      fs.readFileSync(process.env.ROSTER_SAMPLE_XLSX));
    assert.deepEqual(parsed.people.map((p) => p.nama), fileOrder,
      'urutan nama file asli 17/17');
  }
  // Urutan fisik sheet Januari diacak dari file (pola Desember), tetapi
  // kolom Urutan tetap nomor baris file. Desember urutan fisiknya persis
  // baris lama dengan nama terpotong dan tanpa kolom Urutan.
  const liveOrder = [
    'Selamet Efendi', 'Muchlis Aulia', 'SETIYABUDI TRI INDARJATI',
    'Astria Febri Abdillah', 'Hilman Sholeh', 'Muhlisin',
    'Julianda Bagus Erapta', 'Chairil Kemal Pasha', 'Hirfan Rahmansyah',
    'Ery Putra', 'Ashraf Faridhal Abdillah', 'Imam Wahyudi',
    'Arief Suryanto', 'Seam Firdaus', 'Eky Juniarzon', 'Rio Permadi',
    'Helen Distiana Fitri',
  ];
  const decOrder = [
    'Selamet Efendi', 'Muchlis Aulia', 'SETIYABUDI TRI INI',
    'Astria Febri Abdillah', 'Hilman Sholeh', 'Muhlisin',
    'Julianda Bagus Erap', 'Chairil Kemal Pasha', 'Hirfan Rahmansyah',
    'Ery Putra Ramadhan', 'Ashraf Faridhal Abdi', 'Imam Wahyudi',
    'Arief Suryanto', 'Seam Firdaus', 'Eky Juniarzon', 'Rio Permadi',
    'Helen Distiana Fitri',
  ];
  const makeRow = (month, nama, urutan) => {
    const row = [`'${month}`, nama, 'SHIFT', ...Array(31).fill('PA')];
    while (row.length < 38) row.push('');
    row[35] = 'nik-contoh'; row[36] = 'Teknisi'; row[37] = urutan;
    return row;
  };
  const rows = [
    ['Bulan', 'Nama Teknisi', 'Tim'],
    ...decOrder.map((nama) => makeRow('2026-12', nama, '')),
    ...liveOrder.map((nama) => makeRow('2027-01', nama, fileOrder.indexOf(nama) + 1)),
  ];
  const built = buildRosterByMonth_(rows);
  assert.deepEqual(built.rosterOrderByMonth['2027-01'], fileOrder,
    'urutan Januari harus persis file Excel 17/17');
  assert.deepEqual(built.rosterOrderByMonth['2026-12'], decOrder,
    'urutan Desember tidak berubah');
  assert.equal(Object.keys(built.rosterByMonth['2027-01']).length, 17 * 31);
  assert.equal(Object.keys(built.rosterByMonth['2026-12']).length, 17 * 31);
  // Kunci entries Januari juga dibangun mengikuti urutan file.
  const janNamesFromKeys = [...new Set(
    Object.keys(built.rosterByMonth['2027-01'])
      .map((k) => k.slice(0, k.lastIndexOf('_'))))];
  assert.deepEqual(janNamesFromKeys, fileOrder);

  // Simulasi logika tabel/kartu: filter tim + pencarian mempertahankan
  // urutan relatif file; anggota tak terjadwal (duplikat lama) tidak ikut
  // pada tampilan bulan terjadwal.
  const members = [
    ...liveOrder.map((nama) => ({
      nama,
      tim: ['Eky Juniarzon', 'Rio Permadi', 'Helen Distiana Fitri'].includes(nama)
        ? 'BIOMEDIS' : 'SHIFT',
    })),
    { nama: 'SETIYABUDI TRI INI', tim: 'SHIFT' },
    { nama: 'Julianda Bagus Erap', tim: 'SHIFT' },
    { nama: 'Ery Putra Ramadhan', tim: 'SHIFT' },
    { nama: 'Ashraf Faridhal Abdi', tim: 'SHIFT' },
  ];
  const orderMap = new Map(fileOrder.map((nama, i) => [nama, i]));
  const scheduled = new Set(fileOrder);
  const render = (tim, cari) => members
    .filter((m) => (!tim || m.tim === tim)
      && (!cari ? scheduled.has(m.nama)
        : m.nama.toLowerCase().includes(cari.toLowerCase())))
    .sort((a, b) => (orderMap.get(a.nama) ?? 999) - (orderMap.get(b.nama) ?? 999))
    .map((m) => m.nama);
  assert.deepEqual(render('', ''), fileOrder);
  assert.deepEqual(render('BIOMEDIS', ''),
    ['Eky Juniarzon', 'Rio Permadi', 'Helen Distiana Fitri']);
  assert.deepEqual(render('SHIFT', ''), fileOrder.slice(3));
  assert.deepEqual(render('', 'putra'), ['Ery Putra', 'Ery Putra Ramadhan']);

  // Legacy harus memakai urutan eksplisit, bukan hanya urutan kunci objek.
  const legacy = fs.readFileSync(new URL('../public/legacy/app.js', import.meta.url), 'utf8');
  assert.ok(legacy.includes('rosterOrder'), 'DutyRosterView menerima rosterOrder');
  assert.ok(legacy.includes('rosterOrderByMonth'),
    'root legacy membaca rosterOrderByMonth dari sync backend');
  assert.ok(legacy.includes('laporanTim_roster_order_v1_'),
    'urutan roster tersimpan di cache lokal per bulan');
});

console.log(`\n${passed} test lulus.`);

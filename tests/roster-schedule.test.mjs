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

console.log(`\n${passed} test lulus.`);

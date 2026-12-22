const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const legacy = fs.readFileSync(path.join(root, 'public/legacy/app.js'), 'utf8');
const qr = fs.readFileSync(path.join(root, 'src/modules/AssetQrModal.tsx'), 'utf8');
const backend = fs.readFileSync(path.join(root, 'backend/Code.gs'), 'utf8');

// Label menu baru
for (const label of ['Inventaris & PPM', 'Inventaris FMS', 'Inventaris Medis', 'Kode Inventaris', 'KODE INVENTARIS', 'INVENTARIS ALAT MEDIS', 'Total Inventaris']) {
  assert.ok(legacy.includes(label), `label hilang: ${label}`);
}
assert.ok(qr.includes('Cetak Stiker QR Inventaris FMS'));
assert.ok(backend.includes('Data Inventaris FMS tidak valid.'));
// Tidak ada frasa dobel / label lama berdiri sendiri di legacy
assert.ok(!legacy.includes('Inventaris Inventaris'));
assert.ok(!/\bAset\b/.test(legacy), 'masih ada label Aset berdiri sendiri');
// Satu-satunya ASET tersisa: kunci pemetaan header import lama KODE ASET (alias KODE INVENTARIS juga diterima)
assert.strictEqual((legacy.match(/\bASET\b/g) || []).length, 1);
assert.ok(legacy.includes('f.set(`KODE ASET`,`kodeUnit`),f.set(`KODE INVENTARIS`,`kodeUnit`)'));
// ID/kunci lama tetap
for (const id of ['aset-ppm', 'fms-assets', 'biomedis:aset', 'kodeAset', 'assetId']) {
  assert.ok(legacy.includes(id), `ID/kunci berubah: ${id}`);
}
assert.ok(backend.includes("'DB_Aset_PPM'") && backend.includes("'Aset_FMS'"), 'nama database/sheet berubah');
assert.ok(qr.includes("searchParams.set('aset'"), 'parameter QR berubah');
console.log('label-inventaris: PASS');

// Regresi jam Ceklis Harian: jam mengikuti waktu ceklis dibuat/diisi,
// bukan waktu submit berhasil, antre offline selesai, atau sinkron ke server.
// Jam dibuat ini dasar penilaian teknisi tepat waktu atau tidak (penegasan
// Selamet Efendi 2026-12-21 16.20 WIB), konsisten di tampilan, riwayat,
// unduhan/cetakan, dan laporan terkait. Waktu berhasil simpan/sync tetap
// dicatat terpisah di updatedAt untuk audit, tidak menggantikan jam dibuat.
// Mock/sintetis saja; data produksi tidak disentuh.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

let pass = 0;
const ok = (name, fn) => { fn(); pass++; console.log('PASS', name); };
const root = path.join(__dirname, '..');
const backend = fs.readFileSync(path.join(root, 'backend', 'Code.gs'), 'utf8');
const legacy = fs.readFileSync(path.join(root, 'public', 'legacy', 'app.js'), 'utf8');

function extractFunction(code, name) {
  const start = code.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `function ${name} ditemukan`);
  let depth = 0;
  for (let i = code.indexOf('{', start); i < code.length; i++) {
    if (code[i] === '{') depth++;
    else if (code[i] === '}') {
      depth--;
      if (depth === 0) return code.slice(start, i + 1);
    }
  }
  throw new Error(`unterminated ${name}`);
}

// 21 Des 2026 08:05 WIB = 01:05 UTC; berhasil tersimpan/sync 09:40 WIB = 02:40 UTC.
const DIBUAT = Date.UTC(2026, 11, 21, 1, 5, 0);
const BERHASIL = Date.UTC(2026, 11, 21, 2, 40, 0);

const ctx = {
  console,
  APP_TIMEZONE_: 'Asia/Jakarta',
  Utilities: {
    formatDate: (date, tz, fmt) => {
      assert.strictEqual(tz, 'Asia/Jakarta');
      assert.strictEqual(fmt, 'HH:mm');
      return new Intl.DateTimeFormat('en-GB', {
        timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      }).format(date);
    },
  },
};
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext([
  "const APP_TIMEZONE_ = 'Asia/Jakarta';",
  extractFunction(backend, 'checklistCreatedAtGas_'),
  extractFunction(backend, 'checklistJamGas_'),
].join('\n'), ctx, { filename: 'checklist-time-segment.gs' });

ok('dibuat 08.05, berhasil sync 09.40 -> jam tetap 08.05', () => {
  const effective = ctx.checklistCreatedAtGas_({ createdAt: DIBUAT, updatedAt: BERHASIL }, 0, BERHASIL);
  assert.strictEqual(effective, DIBUAT);
  assert.strictEqual(ctx.checklistJamGas_({ createdAt: effective, updatedAt: BERHASIL, jam: '09:40' }), '08:05');
});

ok('edit/retry baris lama tidak mengubah waktu dibuat awal', () => {
  const effective = ctx.checklistCreatedAtGas_({ createdAt: BERHASIL, updatedAt: BERHASIL }, DIBUAT, BERHASIL);
  assert.strictEqual(effective, DIBUAT);
});

ok('timestamp tidak valid ditolak, tidak diganti waktu berhasil', () => {
  assert.throws(
    () => ctx.checklistCreatedAtGas_({ createdAt: 'bukan-angka' }, 0, BERHASIL),
    /waktu dibuat ceklis/i,
  );
  assert.throws(
    () => ctx.checklistCreatedAtGas_({}, 0, BERHASIL),
    /waktu dibuat ceklis/i,
  );
});

ok('timestamp masa depan berlebihan ditolak; selisih jam perangkat kecil diterima', () => {
  assert.throws(
    () => ctx.checklistCreatedAtGas_({ createdAt: BERHASIL + 60 * 60 * 1000 }, 0, BERHASIL),
    /masa depan/i,
  );
  assert.strictEqual(
    ctx.checklistCreatedAtGas_({ createdAt: BERHASIL + 5 * 60 * 1000 }, 0, BERHASIL),
    BERHASIL + 5 * 60 * 1000,
  );
});

ok('antre offline lama tetap diterima (dibuat kemarin, sync hari ini)', () => {
  const kemarin = DIBUAT - 24 * 60 * 60 * 1000;
  assert.strictEqual(ctx.checklistCreatedAtGas_({ createdAt: kemarin }, 0, BERHASIL), kemarin);
});

ok('lintas tengah malam WIB tidak bergeser tanggal/jam', () => {
  // 21 Des 2026 23:55 WIB = 16:55 UTC; sync 22 Des 00:20 WIB.
  const dibuat = Date.UTC(2026, 11, 21, 16, 55, 0);
  const sync = Date.UTC(2026, 11, 21, 17, 20, 0);
  assert.strictEqual(ctx.checklistJamGas_({ createdAt: dibuat, updatedAt: sync }), '23:55');
});

ok('data lama tanpa createdAt memakai jam tersimpan apa adanya', () => {
  assert.strictEqual(ctx.checklistJamGas_({ createdAt: 0, jam: '7.05' }), '07:05');
  assert.strictEqual(ctx.checklistJamGas_({ createdAt: 0, detail: { jam_pencatatan: '06:30' } }), '06:30');
});

ok('submit form baru tidak mencap ulang createdAt ke waktu simpan', () => {
  assert.ok(!legacy.includes('createdAt:we?Date.now():(j.createdAt||Date.now())'),
    'submit tidak boleh reset createdAt form baru');
  assert.ok(legacy.includes('createdAt:j.createdAt||Date.now()'),
    'submit mempertahankan createdAt saat form dibuat');
});

ok('normalisasi lokal menurunkan jam dari createdAt, bukan jam salinan lama', () => {
  const normalizer = extractFunction(legacy, 'i_');
  assert.ok(normalizer.includes('jam:Number(e.createdAt)>0?'),
    'i_ menurunkan jam WIB dari createdAt');
});

ok('tampilan/unduhan memakai __jamWib_ dari createdAt', () => {
  const jamFn = extractFunction(legacy, '__jamWib_');
  const local = {};
  vm.createContext(local);
  vm.runInContext(jamFn, local);
  assert.strictEqual(local.__jamWib_({ createdAt: DIBUAT, updatedAt: BERHASIL }), '08:05');
  assert.ok((legacy.match(/__jamWib_\(e\)/g) || []).length >= 4,
    'daftar/kartu/Excel memakai __jamWib_');
});

ok('KWH auto memakai jam dibuat, bukan updatedAt', () => {
  const dcJam = extractFunction(legacy, '_dcJam');
  const local = {};
  vm.createContext(local);
  vm.runInContext(dcJam, local);
  assert.strictEqual(local._dcJam({ createdAt: DIBUAT, updatedAt: BERHASIL, jam: '09:40' }), '08:05');
  assert.strictEqual(local._dcJam({ createdAt: 0, jam: '07:05' }), '07:05');
});

ok('backend simpan memakai helper waktu dibuat dan jam turunannya', () => {
  const save = extractFunction(backend, 'saveDailyChecklistRecord');
  assert.ok(save.includes('checklistCreatedAtGas_(obj, matchedIdx > -1 ? data[matchedIdx][14] : 0, Date.now())'));
  assert.ok(save.includes('checklistJamGas_({ createdAt: effectiveCreatedAt })'));
  assert.ok(save.includes('keepLegacyJamOnly'), 'data lama jam-saja dipertahankan');
  assert.ok(!save.includes('(Number(obj.createdAt) || Date.now())'),
    'backend tidak fallback diam-diam ke waktu berhasil');
});

ok('waktu berhasil simpan/sync tetap terpisah di updatedAt untuk audit', () => {
  const save = extractFunction(backend, 'saveDailyChecklistRecord');
  assert.ok(save.includes('obj.updatedAt || Date.now()'),
    'updatedAt backend tetap dicatat terpisah dari createdAt');
  assert.ok(legacy.includes('createdAt:j.createdAt||Date.now(),updatedAt:Date.now()'),
    'submit: createdAt dibekukan, updatedAt waktu simpan');
});

console.log(`\n${pass} PASS, 0 gagal`);

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ppm = fs.readFileSync(path.join(__dirname, '..', 'src/modules/PpmTugasSection.tsx'), 'utf8');
const gas = fs.readFileSync(path.join(__dirname, '..', 'backend/Code.gs'), 'utf8');

// Ambil fungsi murni formatDurasi + timerDetik dari sumber TSX.
const start = ppm.indexOf('export function formatDurasi');
const end = ppm.indexOf('const STATUS_STYLE:');
assert.ok(start >= 0 && end > start, 'fungsi timer tidak ditemukan');
const code = ppm.slice(start, end)
  .replace(/export function/g, 'function')
  .replace(/: (number|string)/g, '')
  .replace(/: \{[^}]+\}/g, '');
const { formatDurasi, timerDetik } = new Function(`${code}; return { formatDurasi, timerDetik };`)();

let passed = 0;
function check(name, fn) { fn(); passed += 1; console.log(`ok - ${name}`); }

check('format HH:MM:SS', () => {
  assert.equal(formatDurasi(0), '00:00:00');
  assert.equal(formatDurasi(65), '00:01:05');
  assert.equal(formatDurasi(5025), '01:23:45');
  assert.equal(formatDurasi(90061), '25:01:01');
});

check('timer berjalan dari waktu mulai server (tahan reload)', () => {
  const mulai = 1_700_000_000_000;
  // Reload 10 menit kemudian: durasi dihitung dari waktuMulai tersimpan.
  assert.equal(timerDetik({ waktuMulai: mulai, waktuSelesai: 0, durasiDetik: 0 }, mulai + 600_000), 600);
});

check('timer selesai memakai durasi tercatat, tidak jalan lagi', () => {
  const mulai = 1_700_000_000_000;
  assert.equal(timerDetik({ waktuMulai: mulai, waktuSelesai: mulai + 5025_000, durasiDetik: 5025 }, mulai + 999_000_000), 5025);
  assert.equal(timerDetik({ waktuMulai: mulai, waktuSelesai: mulai + 120_000, durasiDetik: 0 }, mulai + 999_000), 120);
});

check('belum mulai = 0, tidak negatif', () => {
  assert.equal(timerDetik({ waktuMulai: 0, waktuSelesai: 0, durasiDetik: 0 }, Date.now()), 0);
  assert.equal(timerDetik({ waktuMulai: 2000, waktuSelesai: 0, durasiDetik: 0 }, 1000), 0);
});

check('UI: Mulai -> timer berjalan -> Selesai berdurasi, batal dengan konfirmasi', () => {
  assert.ok(ppm.includes("timerAction(t, 'start')") && ppm.includes('Mulai Dikerjakan'));
  assert.ok(ppm.includes("timerAction(t, 'finish')") && ppm.includes('✓ Selesai'));
  assert.ok(ppm.includes('Timer berjalan') && ppm.includes('Selesai dalam'));
  assert.ok(ppm.includes('window.confirm') && ppm.includes("timerAction(t, 'cancel')"));
  assert.ok(ppm.includes('setInterval') && ppm.includes('1000'), 'timer harus berdetak tiap detik');
});

check('backend: kolom timer 4 kategori + cap server idempoten', () => {
  assert.ok((gas.match(/'WAKTU MULAI'/g) || []).length >= 4, 'header WAKTU MULAI harus ada di 4 kategori');
  assert.ok((gas.match(/'waktuMulai'/g) || []).length >= 4, 'key waktuMulai harus ada di 4 kategori');
  assert.ok(gas.includes("if (!mulaiMs) { mulaiMs = nowMs;"), 'start dobel tidak boleh reset');
  assert.ok(gas.includes("if (!selesaiMs) {"), 'finish dobel tidak boleh reset');
  assert.ok(gas.includes("throw new Error('Timer belum dimulai."), 'finish tanpa mulai harus ditolak');
  assert.ok(gas.includes('oldTimerById'), 'timer lama harus dipertahankan saat form disimpan klien lama');
});

console.log(`\n${passed} test timer PPM lulus.`);

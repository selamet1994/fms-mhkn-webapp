// Regresi: dari Tugas Saya tidak bisa pindah menu (2026-12-23).
// Akar: daftar view sah legacy (Vw) tidak memuat 'tugas-saya' dan
// 'portal-tickets', sehingga Uw() membaca ?view=tugas-saya sebagai null
// (= dashboard) dan Gw('dashboard') berhenti dini tanpa mengubah URL.
// Halaman Tugas Saya (membaca URL mentah) tetap terbuka menutupi konten.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'legacy', 'app.js'), 'utf8');
const vwMatch = appJs.match(/Vw=new Set\(\[([^\]]+)\]\)/);
assert.ok(vwMatch, 'daftar view sah Vw ditemukan');
const Vw = new Set([...vwMatch[1].matchAll(/`([^`]+)`/g)].map((m) => m[1]));

// Salinan logika Hw/Uw/Ww/Gw legacy untuk simulasi navigasi URL.
function Hw(e) {
  const t = String(e || '').trim().toLowerCase();
  return t ? (t === 'ups-test' ? 'utility-test' : t === 'home' ? 'dashboard' : Vw.has(t) ? t : null) : null;
}
function Uw(search) {
  const r = Hw(new URLSearchParams(search || '').get('view'));
  return r || null;
}
function Ww(href, t) {
  const n = new URL(href, 'http://localhost');
  if (t === 'dashboard') n.searchParams.delete('view');
  else n.searchParams.set('view', t);
  const r = n.searchParams.toString();
  return `${n.pathname}${r ? `?${r}` : ''}`;
}
function navigate(currentUrl, target) {
  const n = Uw(new URL(currentUrl, 'http://localhost').search);
  if ((n || 'dashboard') === target) return currentUrl; // Gw berhenti dini
  return Ww(currentUrl, target);
}

let pass = 0;
function check(name, fn) {
  fn();
  pass += 1;
  console.log('PASS', name);
}

check('tugas-saya dan portal-tickets adalah view sah', () => {
  assert.ok(Vw.has('tugas-saya'), 'tugas-saya ada di Vw');
  assert.ok(Vw.has('portal-tickets'), 'portal-tickets ada di Vw');
});

check('dari Tugas Saya klik Home mengubah URL (tidak menempel)', () => {
  assert.strictEqual(navigate('/?view=tugas-saya', 'dashboard'), '/');
});

check('dari Tugas Saya klik sub menu Utilitas/Operasional berpindah', () => {
  assert.strictEqual(navigate('/?view=tugas-saya', 'utilities'), '/?view=utilities');
  assert.strictEqual(navigate('/?view=tugas-saya', 'reports'), '/?view=reports');
  assert.strictEqual(navigate('/?view=tugas-saya', 'daily-checklist'), '/?view=daily-checklist');
});

check('dari Tugas Saya klik Tiket Portal lalu Home berpindah', () => {
  const keTiket = navigate('/?view=tugas-saya', 'portal-tickets');
  assert.strictEqual(keTiket, '/?view=portal-tickets');
  assert.strictEqual(navigate(keTiket, 'dashboard'), '/');
});

check('masuk Tugas Saya dari Home dan kembali lagi', () => {
  const keTugas = navigate('/', 'tugas-saya');
  assert.strictEqual(keTugas, '/?view=tugas-saya');
  assert.strictEqual(Uw('?view=tugas-saya'), 'tugas-saya');
  assert.strictEqual(navigate(keTugas, 'dashboard'), '/');
});

check('back/forward: URL tugas-saya terbaca sebagai view itu', () => {
  assert.strictEqual(Uw('?view=tugas-saya'), 'tugas-saya');
  assert.strictEqual(Uw('?view=portal-tickets'), 'portal-tickets');
});

console.log(`\n${pass}/6 PASS`);

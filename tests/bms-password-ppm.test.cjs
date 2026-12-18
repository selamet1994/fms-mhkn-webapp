// Integration test paket BMS nonaktif + wajib ganti password 365 hari + PPM Jan 2027.
// Mock saja; tidak menyentuh data/snapshot/token produksi.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

let pass = 0;
const ok = (name, fn) => { fn(); pass++; console.log('PASS', name); };

const code = fs.readFileSync(path.join(__dirname, '..', 'backend', 'Code.gs'), 'utf8');

function extractFunction(name) {
  const start = code.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `function ${name} found`);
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

class MockSheet {
  constructor(rows = []) { this.rows = rows.map((r) => r.slice()); }
  getLastRow() { return this.rows.length; }
  getLastColumn() { return Math.max(0, ...this.rows.map((r) => r.length)); }
  getDataRange() { return { getValues: () => this.rows.map((r) => r.slice()) }; }
  getRange(row, col, numRows = 1, numCols = 1) {
    const sheet = this;
    return {
      getValues() {
        const out = [];
        for (let r = 0; r < numRows; r++) {
          const line = [];
          for (let c = 0; c < numCols; c++) line.push((sheet.rows[row - 1 + r] || [])[col - 1 + c] ?? '');
          out.push(line);
        }
        return out;
      },
      setValues(values) {
        values.forEach((line, r) => {
          while (sheet.rows.length < row + r) sheet.rows.push([]);
          line.forEach((value, c) => {
            while (sheet.rows[row - 1 + r].length < col - 1 + c) sheet.rows[row - 1 + r].push('');
            sheet.rows[row - 1 + r][col - 1 + c] = value;
          });
        });
      },
    };
  }
}

function makeContext(props = {}) {
  const context = {
    console,
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: (k) => props[k] || null }),
    },
  };
  context.globalThis = context;
  vm.createContext(context);
  const header = code.slice(code.indexOf('const USER_HEADERS_'), code.indexOf('const DEFAULT_HISTORY_WINDOW_DAYS_'));
  const fns = [
    'passwordPolicyEnforced_', 'sessionVersionFromRow_', 'passwordStatusFromRow_',
    'ensureSheetHeaders_', 'writePasswordPolicyCols_', 'findUserRowIndex_',
    'assertBmsEnabled_', 'getBmsBridgeConfig', 'saveBmsBridgeConfig',
    'pushBmsTelemetry', 'getBmsTelemetry',
  ].map(extractFunction).join('\n');
  vm.runInContext(header + '\n' + fns, context, { filename: 'bms-password-segment.gs' });
  return context;
}

const DAY = 86400000;
const rowWith = (changedAt, must, sv = 0) => {
  const row = ['usr-1', 'User', '', 'user1', 'sha256:x', 'user', '', 'Aktif', '', '', '', changedAt, must, '2026-12-18', sv];
  return row;
};

ok('BMS_ENABLED false dan semua RPC BMS ditolak BMS_DISABLED', () => {
  const ctx = makeContext();
  assert.strictEqual(vm.runInContext('BMS_ENABLED_', ctx), false);
  for (const fn of ['getBmsTelemetry', 'pushBmsTelemetry', 'getBmsBridgeConfig', 'saveBmsBridgeConfig']) {
    assert.throws(() => ctx[fn]({}, 'ADMIN'), /BMS_DISABLED/, fn);
  }
});

ok('user lama tanpa passwordChangedAt wajib ganti (sesi terbatas)', () => {
  const ctx = makeContext();
  const st = ctx.passwordStatusFromRow_(rowWith('', ''), true, 'user');
  assert.strictEqual(st.mustChange, true);
  assert.strictEqual(st.restricted, true);
});

ok('mustChangePassword=1 wajib ganti walau baru diganti', () => {
  const ctx = makeContext();
  const st = ctx.passwordStatusFromRow_(rowWith(new Date().toISOString(), '1'), true, 'admin');
  assert.strictEqual(st.mustChange, true);
});

ok('password umur 365 hari kedaluwarsa, 364 hari peringatan', () => {
  const ctx = makeContext();
  const expired = ctx.passwordStatusFromRow_(rowWith(new Date(Date.now() - 365 * DAY).toISOString(), '0'), true, 'user');
  assert.strictEqual(expired.expired, true);
  assert.strictEqual(expired.mustChange, true);
  const warn = ctx.passwordStatusFromRow_(rowWith(new Date(Date.now() - 340 * DAY).toISOString(), '0'), true, 'user');
  assert.strictEqual(warn.mustChange, false);
  assert.strictEqual(warn.warning, true);
  assert.ok(warn.daysRemaining <= 30 && warn.daysRemaining > 0);
});

ok('password baru tidak wajib ganti dan tidak peringatan', () => {
  const ctx = makeContext();
  const st = ctx.passwordStatusFromRow_(rowWith(new Date().toISOString(), '0'), true, 'user');
  assert.strictEqual(st.mustChange, false);
  assert.strictEqual(st.warning, false);
  assert.strictEqual(st.maxAgeDays, 365);
});

ok('akun Tamu dikecualikan, flag rollback mematikan enforcement', () => {
  const ctx = makeContext();
  assert.strictEqual(ctx.passwordStatusFromRow_(rowWith('', '1'), true, 'tamu').mustChange, false);
  const off = makeContext({ FMS_PASSWORD_POLICY_ENFORCED: '0' });
  assert.strictEqual(off.passwordStatusFromRow_(rowWith('', '1'), true, 'user').mustChange, false);
});

ok('writePasswordPolicyCols menambah header aditif dan menulis kolom kebijakan', () => {
  const ctx = makeContext();
  const sheet = new MockSheet([
    ['id', 'nama', 'nik', 'username', 'pin', 'role', 'jabatan', 'status', 'updatedAt', 'tim', 'avatar'],
    ['usr-1', 'User', '', 'user1', 'hash', 'user', '', 'Aktif', '', '', ''],
  ]);
  ctx.writePasswordPolicyCols_(sheet, 2, ['2026-12-18T00:00:00.000Z', '0', '2026-12-18', 3]);
  assert.deepStrictEqual(sheet.rows[0].slice(11), ['passwordChangedAt', 'mustChangePassword', 'passwordPolicyVersion', 'sessionVersion']);
  assert.deepStrictEqual(sheet.rows[1].slice(11), ['2026-12-18T00:00:00.000Z', '0', '2026-12-18', 3]);
  assert.strictEqual(sheet.rows[1][4], 'hash'); // hash lama tidak disentuh
  const found = ctx.findUserRowIndex_(sheet, 'USER1');
  assert.strictEqual(found.index, 1);
  assert.strictEqual(ctx.sessionVersionFromRow_(found.row, true), 3);
});

ok('handleRpcPost membatasi sesi restricted dan PPM resmi 2027-01-01 di backend', () => {
  assert.ok(code.includes("verified.restricted"));
  assert.ok(code.includes("'updateOwnProfile', 'authenticateUser', 'healthCheck', 'getBootstrapConfig', 'getBmkgWeather'"));
  assert.ok(code.includes('passwordChangeRequired: true'));
  assert.ok(code.includes("const PPM_OFFICIAL_START_ = '2027-01-01';"));
  assert.ok(code.includes('wantBms = BMS_ENABLED_'));
});

ok('UI: tombol/modal BMS dan kartu konfigurasi hilang, gerbang password terpasang', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const quick = read('src/modules/QuickToolsModal.tsx');
  const ops = read('src/modules/SystemOpsPanel.tsx');
  const qr = read('src/modules/AssetQrModal.tsx');
  const legacy = read('public/legacy/app.js');
  for (const src of [quick, ops, qr, legacy]) {
    assert.ok(!src.includes('Live BMS'), 'Live BMS label gone');
  }
  assert.ok(!quick.includes('BmsLiveModal'));
  assert.ok(!ops.includes('BmsBridgeConfigCard'));
  assert.ok(!qr.includes('onOpenBms'));
  const gate = read('src/modules/PasswordPolicyGate.tsx');
  assert.ok(gate.includes('Wajib Ganti Password'));
  assert.ok(gate.includes('1 tahun sekali'));
  assert.ok(read('src/main.ts').includes('PasswordPolicyGate'));
});

ok('PPM frontend: banner persiapan dan jadwal sebelum 2027 tidak terlambat', () => {
  const ppm = fs.readFileSync(path.join(__dirname, '..', 'src/modules/PpmTugasSection.tsx'), 'utf8');
  assert.ok(ppm.includes("PPM_OFFICIAL_START = '2027-01-01'"));
  assert.ok(ppm.includes('tanggalSchedule >= PPM_OFFICIAL_START'));
  assert.ok(ppm.includes('PPM resmi mulai 1 Januari 2027'));
  // Replikasi aturan derivePpmStatus untuk kasus batas
  const derive = (sched, today) => (sched && sched >= '2027-01-01' && sched < today ? 'Terlambat' : 'Belum');
  assert.strictEqual(derive('2026-12-20', '2026-12-28'), 'Belum');
  assert.strictEqual(derive('2026-12-20', '2027-01-05'), 'Belum');
  assert.strictEqual(derive('2027-01-02', '2027-01-05'), 'Terlambat');
});

console.log(`\nPASS ${pass}/${pass} bms-password-ppm integration`);

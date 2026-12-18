// Integration test paket nonaktifkan akun Tamu bersama. Mock saja; produksi tidak disentuh.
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
    else if (code[i] === '}') { depth--; if (depth === 0) return code.slice(start, i + 1); }
  }
  throw new Error(`unterminated ${name}`);
}

const HEADER = ['id','nama_lengkap','nik','username','password','role','jabatan','status','updatedAt','tim','avatar','passwordChangedAt','mustChangePassword','passwordPolicyVersion','sessionVersion'];
const nowIso = new Date().toISOString();
function usersRows() {
  return [
    HEADER.slice(),
    ['usr-admin','Admin','1','admin1','sha256:x','admin','Kepala Unit FMS','Aktif','','','',''+nowIso,'','2026-12-18',0],
    ['usr-tv','Petugas TV','2','tvshift','sha256:x','user','Teknisi Shift','Aktif','','','',''+nowIso,'','2026-12-18',0],
    ['usr-tamu','Tamu','3','tamu','sha256:x','tamu','Tamu / Viewer','Aktif','','','','','', '',0],
  ];
}

function makeContext() {
  const props = {};
  const cache = new Map();
  const audit = [];
  const rows = usersRows();
  const sheet = {
    getLastRow: () => rows.length,
    getDataRange: () => ({ getValues: () => rows.map((r) => r.slice()) }),
  };
  const context = {
    console,
    __currentRpcSession_: null,
    __isHttpCall_: true,
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k) => (k in props ? props[k] : null),
      setProperty: (k, v) => { props[k] = String(v); },
    }) },
    CacheService: { getScriptCache: () => ({
      get: (k) => (cache.has(k) ? cache.get(k) : null),
      put: (k, v) => cache.set(k, v),
      remove: (k) => cache.delete(k),
    }) },
    Logger: { log: () => {} },
    getSpreadsheet_: () => ({ getSheetByName: (n) => (n === 'Users' ? sheet : null) }),
    appendAuditLog_: (entry) => audit.push(entry),
    verifySessionToken_: () => null,
    isScriptOwnerInteractiveRun_: () => false,
  };
  context.globalThis = context;
  vm.createContext(context);
  const consts = [
    "const ACCESS_DENIED_ERR_ = 'Akses Ditolak';",
    "const PASSWORD_POLICY_VERSION_ = '2026-12-18';",
    'const PASSWORD_MAX_AGE_DAYS_ = 365;',
    'const PASSWORD_WARN_DAYS_ = 30;',
    "const SHEET_USERS = 'Users';",
    'var __currentRpcSession_ = null;',
    'var __isHttpCall_ = true;',
  ].join('\n');
  const fns = [
    'normalizeKnownUserRole_', 'passwordPolicyEnforced_', 'guestLoginEnabled_',
    'sessionVersionFromRow_', 'passwordStatusFromRow_', 'invalidateUserAuthCache_',
    'normalizeUserStatus_', 'getLiveUserAuthState_', 'requireVerifiedSession_',
    'assertAdminActorRole_', 'setGuestLoginEnabled',
  ].map(extractFunction).join('\n');
  // guestLoginEnabled_ memakai var GUEST_LOGIN_PROP_KEY_ di baris sebelum fungsi
  const propVar = "var GUEST_LOGIN_PROP_KEY_ = 'FMS_GUEST_LOGIN_ENABLED';";
  vm.runInContext(consts + '\n' + propVar + '\n' + fns, context, { filename: 'guest-segment.gs' });
  return { context, props, cache, audit, rows };
}

const { context: ctx, props, cache, audit, rows } = makeContext();

ok('bawaan login Tamu NONAKTIF (flag belum diset)', () => {
  assert.strictEqual(ctx.guestLoginEnabled_(), false);
});
ok('sesi lama Tamu ditolak saat nonaktif', () => {
  assert.strictEqual(ctx.getLiveUserAuthState_('tamu').ok, false);
});
ok('cache lama v3 tidak menghidupkan sesi Tamu (kunci v4)', () => {
  cache.set('fms_usr_auth_v3_tamu', JSON.stringify({ ok: true, role: 'TAMU', sessionVersion: 0, passwordStatus: null }));
  assert.strictEqual(ctx.getLiveUserAuthState_('tamu').ok, false);
});
ok('user petugas/TV tetap bisa sesi (Mode TV satu login petugas)', () => {
  const st = ctx.getLiveUserAuthState_('tvshift');
  assert.strictEqual(st.ok, true);
  assert.strictEqual(st.role, 'USER');
});
ok('admin tetap bisa sesi', () => {
  assert.strictEqual(ctx.getLiveUserAuthState_('admin1').role, 'ADMIN');
});
ok('non-admin tidak bisa mengubah toggle', () => {
  ctx.__currentRpcSession_ = { username: 'tvshift', role: 'USER' };
  assert.throws(() => ctx.setGuestLoginEnabled(true), /Akses Ditolak/);
  assert.strictEqual(ctx.guestLoginEnabled_(), false);
});
ok('admin mengaktifkan kembali + audit tercatat', () => {
  ctx.__currentRpcSession_ = { username: 'admin1', role: 'ADMIN' };
  const res = ctx.setGuestLoginEnabled(true);
  assert.strictEqual(res.guestLoginEnabled, true);
  assert.strictEqual(props.FMS_GUEST_LOGIN_ENABLED, '1');
  assert.strictEqual(ctx.getLiveUserAuthState_('tamu').ok, true);
  assert.ok(audit.some((a) => a.action === 'GUEST_LOGIN_ENABLED'));
});
ok('admin menonaktifkan lagi, sesi Tamu langsung gugur + audit', () => {
  const res = ctx.setGuestLoginEnabled(false);
  assert.strictEqual(res.guestLoginEnabled, false);
  assert.strictEqual(ctx.getLiveUserAuthState_('tamu').ok, false);
  assert.ok(audit.some((a) => a.action === 'GUEST_LOGIN_DISABLED'));
});
ok('baris akun Tamu & data historis utuh (tidak dihapus)', () => {
  assert.strictEqual(rows.length, 4);
  assert.strictEqual(rows[3][3], 'tamu');
  assert.strictEqual(rows[3][7], 'Aktif');
});
ok('gerbang login authenticateUser + RPC allowlist terpasang di kode', () => {
  assert.ok(code.includes("knownRole === 'tamu' && !guestLoginEnabled_()"));
  assert.ok(code.includes('setGuestLoginEnabled: setGuestLoginEnabled'));
  assert.ok(code.includes('guestLoginEnabled: guestLoginEnabled_()'));
  assert.ok(!code.includes('fms_usr_auth_v3_'));
});

console.log(`\n${pass} PASS, 0 gagal`);

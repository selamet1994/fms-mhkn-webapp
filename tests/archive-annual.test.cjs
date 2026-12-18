// Integration test for the annual archive segment in backend/Code.gs.
// Uses in-memory Sheets/Drive mocks only; never touches production data.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

let pass = 0;
const ok = (name, fn) => { fn(); pass++; console.log('PASS', name); };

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
          line.forEach((value, c) => { sheet.rows[row - 1 + r][col - 1 + c] = value; });
        });
      },
    };
  }
  setFrozenRows() {}
  deleteRow(rowIndex) { this.rows.splice(rowIndex - 1, 1); }
}

class MockSpreadsheet {
  constructor(sheets = {}) { this.sheets = sheets; }
  getSheetByName(name) { return this.sheets[name] || null; }
  insertSheet(name) { this.sheets[name] = new MockSheet(); return this.sheets[name]; }
  getUrl() { return 'https://example.invalid/archive'; }
}

const headers = {
  Reports: ['id', 'nama', 'rekan', 'tim', 'tanggal', 'kegiatan'],
  Ceklis_Harian: ['id', 'bulan', 'tahun', 'tanggal', 'shift'],
  Listrik_KWH: ['id', 'tanggal', 'jam', 'pic', 'kwhWbp'],
  KPI_Downtime_Logs: ['id', 'unitId', 'unitNama', 'tanggal', 'kategori', 'gejala', 'tindakan', 'jamMulai', 'tanggalSelesai', 'jamSelesai', 'durasiJam', 'status'],
  Tiket_Portal: ['No_Tiket', 'Tanggal_Laporan', 'Status_Portal', 'Unit_RS', 'Tipe', 'Kategori_Isu', 'Keluhan', 'Lokasi', 'Ruangan', 'Nama_Pelapor', 'No_HP', 'Email_Pelapor', 'Divisi', 'Catatan_Portal', 'Teknisi_Assign', 'Status_Internal_FMS'],
  PPM_HVAC_Units: ['Tahun', 'BulanKe', 'Bulan', 'Id', 'LOKASI'],
  PPM_MEP_Units: ['Tahun', 'BulanKe', 'Bulan', 'Id', 'NO'],
  PPM_PANEL_Units: ['Tahun', 'BulanKe', 'Bulan', 'Id', 'LANTAI'],
  PPM_SIPIL_Units: ['Tahun', 'BulanKe', 'Bulan', 'Id', 'NO'],
};

function makeContext() {
  const active = new MockSpreadsheet(Object.fromEntries(
    Object.entries(headers).map(([name, h]) => [name, new MockSheet([h])])
  ));
  active.sheets.Reports.rows.push(
    ['R-2026-1', 'A', '', 'HVAC', '2026-12-31', 'Selesai'],
    ['R-2027-1', 'B', '', 'HVAC', '2027-01-01', 'Baru']
  );
  active.sheets.Ceklis_Harian.rows.push(['C-2026-1', 12, 2026, '2026-12-31', 'Malam']);
  active.sheets.Listrik_KWH.rows.push(['K-2026-1', '2026-12-31', '08:00', 'PIC', 123]);
  active.sheets.KPI_Downtime_Logs.rows.push(
    ['KPI-DONE', 'U1', 'Genset', '2026-12-01', 'Unplanned', 'x', 'y', '08:00', '2026-12-01', '09:00', 1, 'selesai'],
    ['KPI-ONGOING', 'U1', 'Genset', '2026-12-02', 'Unplanned', 'berlangsung di gejala', 'y', '08:00', '', '', '', 'berlangsung']
  );
  active.sheets.Tiket_Portal.rows.push(
    ['T-DONE', '2026-12-01', 'Completed', '', '', '', 'Bocor selesai', '', '', '', '', '', '', '', '', 'Selesai'],
    ['T-OPEN', '2026-12-02', 'In Progress', '', '', '', 'Masih proses', '', '', '', '', '', '', '', '', 'Proses']
  );
  active.sheets.PPM_HVAC_Units.rows.push(
    [2026, 12, 'Desember', 'AHU-01', 'L3'],
    [2026, 11, 'November', 'AHU-01', 'L3'],
    [2027, 1, 'Januari', 'AHU-01', 'L3']
  );

  const archives = {};
  const audit = [];
  const props = { FMS_LAST_BACKUP_AT: new Date().toISOString() };
  const context = {
    console,
    SHEET_REPORTS: 'Reports',
    SHEET_DAILY_CHECKLIST: 'Ceklis_Harian',
    SHEET_KWH: 'Listrik_KWH',
    SHEET_KPI_DOWNTIME_LOGS: 'KPI_Downtime_Logs',
    SHEET_TIKET_PORTAL: 'Tiket_Portal',
    SHEET_PPM_HVAC_UNITS: 'PPM_HVAC_Units',
    SHEET_PPM_MEP_UNITS: 'PPM_MEP_Units',
    SHEET_PPM_PANEL_UNITS: 'PPM_PANEL_Units',
    SHEET_PPM_SIPIL_UNITS: 'PPM_SIPIL_Units',
    ARCHIVE_DRIVE_ROOT_NAME: 'Arsip_FMS_MHKN',
    APP_TIMEZONE_: 'Asia/Jakarta',
    MimeType: { GOOGLE_SHEETS: 'application/vnd.google-apps.spreadsheet' },
    Utilities: {
      formatDate(date, _tz, pattern) {
        const d = new Date(date);
        const yyyy = d.getUTCFullYear();
        const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
        const dd = String(d.getUTCDate()).padStart(2, '0');
        if (pattern === 'yyyy') return String(yyyy);
        if (pattern === 'yyyy-MM-dd') return `${yyyy}-${mm}-${dd}`;
        return `${yyyy}-${mm}-${dd}T00:00:00`;
      },
    },
    DriveApp: {
      getRootFolder() {
        return {
          getFoldersByName() {
            const years = Object.keys(archives);
            let used = false;
            return {
              hasNext: () => !used && years.length > 0,
              next: () => {
                used = true;
                return {
                  isTrashed: () => false,
                  getFilesByName(name) {
                    const year = name.replace('Arsip_FMS_MHKN_', '');
                    let fileUsed = false;
                    return {
                      hasNext: () => !fileUsed && Boolean(archives[year]),
                      next: () => {
                        fileUsed = true;
                        return {
                          isTrashed: () => false,
                          getMimeType: () => context.MimeType.GOOGLE_SHEETS,
                          getId: () => year,
                        };
                      },
                    };
                  },
                  getFiles() {
                    let i = 0;
                    return {
                      hasNext: () => i < years.length,
                      next: () => ({ isTrashed: () => false, getName: () => `Arsip_FMS_MHKN_${years[i++]}` }),
                    };
                  },
                };
              },
            };
          },
        };
      },
    },
    SpreadsheetApp: {
      openById: (year) => archives[year],
      flush() {},
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || '' }) },
    assertAdminActorRole_(role) {
      if (role !== 'ADMIN') throw new Error('Akses Ditolak: Hanya Admin');
      return { username: 'admin-test', role: 'ADMIN' };
    },
    stripLeadingQuote_: (v) => String(v ?? '').replace(/^'/, '').trim(),
    normalizeDateKey_: (v) => {
      const s = String(v || '').slice(0, 10);
      return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
    },
    currentWibYear_: () => 2027,
    getSpreadsheet_: () => active,
    setupSheets_() {},
    insertSheetCleanlyIntoTarget_: (ss, name) => ss.insertSheet(name),
    getOrCreateArchiveSpreadsheet_: (year) => {
      if (!archives[year]) archives[year] = new MockSpreadsheet();
      return archives[year];
    },
    appendAuditLog_: (entry) => audit.push(entry),
  };
  context.globalThis = context;
  vm.createContext(context);

  const code = fs.readFileSync(path.join(__dirname, '..', 'backend', 'Code.gs'), 'utf8');
  const start = code.indexOf('// ============================================================================\n// ARSIP TAHUNAN FMS MHKN');
  const end = code.indexOf('function getSystemOpsStatus', start);
  assert.ok(start >= 0 && end > start, 'archive segment found');
  vm.runInContext(code.slice(start, end), context, { filename: 'archive-segment.gs' });
  return { context, active, archives, audit, props };
}

ok('preview tahun selesai tidak menyalin/menghapus dan hanya kandidat selesai', () => {
  const { context, active, archives } = makeContext();
  const before = JSON.stringify(active.sheets.Reports.rows);
  const preview = context.previewArchiveOldRows({ year: '2026' }, 'ADMIN');
  assert.strictEqual(preview.totalCandidates, 7); // laporan, ceklis, KWH, KPI selesai, tiket selesai, 2 PPM
  assert.strictEqual(JSON.stringify(active.sheets.Reports.rows), before);
  assert.deepStrictEqual(Object.keys(archives), []);
});

ok('salin+verifikasi semua modul, aktif tidak berubah, tahun berjalan tidak ikut', () => {
  const { context, active, archives } = makeContext();
  const activeBefore = JSON.stringify(Object.fromEntries(Object.entries(active.sheets).map(([k, v]) => [k, v.rows])));
  const res = context.copyArchiveOldRowsVerified({ year: '2026' }, 'ADMIN');
  assert.strictEqual(res.activeDatabaseChanged, false);
  assert.strictEqual(JSON.stringify(Object.fromEntries(Object.entries(active.sheets).map(([k, v]) => [k, v.rows]))), activeBefore);
  assert.strictEqual(archives['2026'].sheets.Reports.rows.length, 2);
  assert.strictEqual(archives['2026'].sheets.PPM_HVAC_Units.rows.length, 3); // header + Nov + Dec, kunci komposit
  assert.strictEqual(archives['2026'].sheets.KPI_Downtime_Logs.rows.length, 2);
  assert.strictEqual(archives['2026'].sheets.Tiket_Portal.rows.length, 2);
});

ok('salin ulang idempotent: duplikat sama dilewati', () => {
  const { context, archives } = makeContext();
  context.copyArchiveOldRowsVerified({ year: '2026', module: 'laporan' }, 'ADMIN');
  const again = context.copyArchiveOldRowsVerified({ year: '2026', module: 'laporan' }, 'ADMIN');
  assert.strictEqual(again.results[0].copied, 0);
  assert.strictEqual(again.results[0].skippedDuplicate, 1);
  assert.strictEqual(archives['2026'].sheets.Reports.rows.length, 2);
});

ok('buka arsip read-only, cari + paginasi, non-admin ditolak', () => {
  const { context } = makeContext();
  context.copyArchiveOldRowsVerified({ year: '2026', module: 'ppm-hvac' }, 'ADMIN');
  const data = context.getArchiveData({ year: '2026', module: 'ppm-hvac', search: 'AHU-01', limit: 1, offset: 1 }, 'ADMIN');
  assert.strictEqual(data.readOnly, true);
  assert.strictEqual(data.total, 2);
  assert.strictEqual(data.rows.length, 1);
  assert.throws(() => context.getArchiveData({ year: '2026', module: 'ppm-hvac' }, 'USER'), /Hanya Admin/);
  assert.strictEqual(context.listArchiveYears('ADMIN').years.join(','), '2026');
});

ok('purge terpisah: frasa + backup + isi sama persis', () => {
  const { context, active, props } = makeContext();
  context.copyArchiveOldRowsVerified({ year: '2026', module: 'laporan' }, 'ADMIN');
  assert.throws(
    () => context.purgeArchivedActiveRows({ year: '2026', module: 'laporan', confirmation: 'hapus' }, 'ADMIN'),
    /Konfirmasi tidak cocok/
  );
  props.FMS_LAST_BACKUP_AT = new Date(Date.now() - 25 * 3600000).toISOString();
  assert.throws(
    () => context.purgeArchivedActiveRows({ year: '2026', module: 'laporan', confirmation: 'HAPUS AKTIF 2026' }, 'ADMIN'),
    /Backup database/
  );
  props.FMS_LAST_BACKUP_AT = new Date().toISOString();
  const res = context.purgeArchivedActiveRows({ year: '2026', module: 'laporan', confirmation: 'HAPUS AKTIF 2026' }, 'ADMIN');
  assert.strictEqual(res.deleted, 1);
  assert.deepStrictEqual(active.sheets.Reports.rows.map((r) => r[0]), ['id', 'R-2027-1']);
});

ok('purge dibatalkan bila isi aktif berubah setelah arsip', () => {
  const { context, active } = makeContext();
  context.copyArchiveOldRowsVerified({ year: '2026', module: 'laporan' }, 'ADMIN');
  active.sheets.Reports.rows[1][5] = 'Diubah setelah arsip';
  assert.throws(
    () => context.purgeArchivedActiveRows({ year: '2026', module: 'laporan', confirmation: 'HAPUS AKTIF 2026' }, 'ADMIN'),
    /berbeda dari arsip/
  );
  assert.strictEqual(active.sheets.Reports.rows.length, 3);
});

ok('header arsip berbeda membatalkan salin', () => {
  const { context, archives } = makeContext();
  archives['2026'] = new MockSpreadsheet({ Reports: new MockSheet([['id', 'salah']]) });
  assert.throws(
    () => context.copyArchiveOldRowsVerified({ year: '2026', module: 'laporan' }, 'ADMIN'),
    /Header arsip/
  );
});

ok('RPC lama copy-only dan tidak ada RPC edit/hapus arsip', () => {
  const { context, active } = makeContext();
  const before = active.sheets.Reports.rows.length;
  const res = context.archiveOldOperationalRows(365, 'ADMIN');
  assert.strictEqual(res.activeDatabaseChanged, false);
  assert.strictEqual(active.sheets.Reports.rows.length, before);
  const code = fs.readFileSync(path.join(__dirname, '..', 'backend', 'Code.gs'), 'utf8');
  for (const fn of ['listArchiveYears', 'getArchiveData', 'previewArchiveOldRows', 'copyArchiveOldRowsVerified', 'purgeArchivedActiveRows']) {
    assert.ok(code.includes(`${fn}: ${fn}`), `${fn} in allowlist`);
  }
  assert.ok(!/deleteArchive|editArchive|updateArchive/.test(code));
});

console.log(`\n${pass}/8 PASS`);

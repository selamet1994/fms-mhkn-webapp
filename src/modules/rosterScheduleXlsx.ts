/**
 * Parser + generator Excel Jadwal Tim FMS format HC (sheet Template).
 * Tanpa library eksternal: membaca zip OOXML (stored/deflate) dan menulis
 * zip stored, pola yang sama dengan permintaanPartXlsx.ts.
 */

export interface RosterSchedulePerson {
  no: number;
  nama: string;
  nik: string;
  jabatan: string;
  shifts: string[]; // indeks 0 = tanggal 1, panjang = jumlah hari bulan tsb
  hariKerja: number;
  hariWo: number;
}

export interface RosterScheduleIssue {
  kind: 'error' | 'warning';
  message: string;
}

export interface ParsedRosterSchedule {
  month: string; // yyyy-mm
  monthLabel: string; // mis. Januari 2027
  daysInMonth: number;
  people: RosterSchedulePerson[];
  issues: RosterScheduleIssue[];
  totalHariKerja: number;
  totalHariWo: number;
}

export const ROSTER_MONTH_NAMES = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

const DAY_ABBR = ['MG', 'SN', 'SL', 'RB', 'KM', 'JM', 'SB']; // getDay(): 0=Minggu

// Kode yang dikenal: dari file contoh JANUARI_2027.xlsx + seluruh kode pada
// rumus rekap sheet Template file tersebut + OFF (kode lama web FMS).
const KNOWN_BASE_CODES = new Set([
  'PA', 'SI', 'MA', 'PO', 'PO1', 'PO2', 'WO', 'OFF',
  'PA1', 'SI1', 'MA1', 'DU1', 'DU2', 'DU3', 'DU4',
  'SO1', 'SO2', 'T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7',
  'DM1', 'DM2', 'O', 'OL',
  'PA/SI', 'PA/MA', 'SI/PA', 'SI/MA',
  'PA1/SI', 'PA1/MA', 'PA/SI1', 'SI1/MA', 'MA1/SI',
]);

export function isKnownShiftCode(code: string): boolean {
  const c = String(code || '').trim().toUpperCase();
  if (!c) return true;
  if (KNOWN_BASE_CODES.has(c)) return true;
  // Varian libur nasional: kode dasar dikenal + akhiran -H (mis. PA-H, SI-H).
  if (c.endsWith('-H')) return KNOWN_BASE_CODES.has(c.slice(0, -2));
  return false;
}

export function daysInMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

export function monthLabelOf(month: string): string {
  const [y, m] = month.split('-').map((v) => parseInt(v, 10));
  return `${ROSTER_MONTH_NAMES[(m || 1) - 1]} ${y}`;
}


/** Hitung hari kerja vs libur: WO dan OFF libur; varian -H tetap hari kerja. */
export function countRosterShiftCodes(shifts: string[]): { hariKerja: number; hariLibur: number } {
  let hariKerja = 0;
  let hariLibur = 0;
  for (const raw of shifts) {
    const code = String(raw || '').trim().toUpperCase();
    if (!code) continue;
    if (code === 'WO' || code === 'OFF') hariLibur++;
    else hariKerja++;
  }
  return { hariKerja, hariLibur };
}

export interface SimilarNameMatch {
  nama: string;
  candidate: string;
  reason: string;
}

function compactName(name: string): string {
  return String(name || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function commonPrefixLength(a: string, b: string): number {
  const max = Math.min(a.length, b.length);
  let i = 0;
  while (i < max && a[i] === b[i]) i++;
  return i;
}

/**
 * Deteksi nama yang kemungkinan orang yang sama tetapi terpotong/bervariasi,
 * mis. "Ery Putra" vs "Ery Putra Ramadhan" atau "...TRI INI" vs
 * "...TRI INDARJATI". Hanya untuk ditandai ke admin, tidak pernah digabung
 * otomatis: NIK file tidak unik sehingga bukti nama saja tidak cukup.
 */
export function findSimilarMemberNames(nama: string, candidates: string[]): SimilarNameMatch[] {
  const target = compactName(nama);
  if (target.length < 7) return [];
  const targetFirst = String(nama || '').trim().split(/\s+/)[0]?.toUpperCase() || '';
  const matches: SimilarNameMatch[] = [];
  for (const candidate of candidates) {
    const other = compactName(candidate);
    if (!other || other === target) continue;
    const otherFirst = String(candidate || '').trim().split(/\s+/)[0]?.toUpperCase() || '';
    if (!targetFirst || targetFirst !== otherFirst) continue;
    const shorter = Math.min(target.length, other.length);
    const common = commonPrefixLength(target, other);
    // Nama terpotong: hampir seluruh nama pendek menjadi awalan nama panjang.
    if (shorter >= 7 && common / shorter >= 0.85) {
      matches.push({
        nama,
        candidate,
        reason: 'nama sangat mirip/terpotong',
      });
    }
  }
  return matches;
}

export interface SimilarNamePair {
  a: string;
  b: string;
  reason: string;
}

/** Semua pasangan nama mirip di dalam satu daftar anggota. */
export function detectSimilarNamePairs(names: string[]): SimilarNamePair[] {
  const pairs: SimilarNamePair[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < names.length; i++) {
    for (const match of findSimilarMemberNames(names[i], names.slice(i + 1))) {
      const key = [names[i], match.candidate].sort().join('|').toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      pairs.push({ a: names[i], b: match.candidate, reason: match.reason });
    }
  }
  return pairs;
}

function normalizeNameKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

// ---------------------------------------------------------------- zip baca

interface ZipEntryInfo {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
}

function readZipDirectory(buf: Uint8Array): ZipEntryInfo[] {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  // Cari End Of Central Directory dari belakang.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65536); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('File bukan .xlsx yang valid (struktur zip tidak ditemukan).');
  const count = view.getUint16(eocd + 10, true);
  if (count > 300) throw new Error('File .xlsx memiliki terlalu banyak bagian.');
  let off = view.getUint32(eocd + 16, true);
  const entries: ZipEntryInfo[] = [];
  const dec = new TextDecoder();
  let totalUncompressed = 0;
  for (let i = 0; i < count; i++) {
    if (off + 46 > buf.length || view.getUint32(off, true) !== 0x02014b50) {
      throw new Error('Struktur zip .xlsx rusak.');
    }
    const method = view.getUint16(off + 10, true);
    const compressedSize = view.getUint32(off + 20, true);
    const uncompressedSize = view.getUint32(off + 24, true);
    const nameLen = view.getUint16(off + 28, true);
    const extraLen = view.getUint16(off + 30, true);
    const commentLen = view.getUint16(off + 32, true);
    const localOffset = view.getUint32(off + 42, true);
    const name = dec.decode(buf.subarray(off + 46, off + 46 + nameLen));
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > 30 * 1024 * 1024) {
      throw new Error('Isi file .xlsx terlalu besar setelah dibuka.');
    }
    entries.push({ name, method, compressedSize, uncompressedSize, localOffset });
    off += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function extractZipEntry(buf: Uint8Array, entry: ZipEntryInfo): Promise<Uint8Array> {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const off = entry.localOffset;
  if (off + 30 > buf.length || view.getUint32(off, true) !== 0x04034b50) {
    throw new Error('Struktur zip .xlsx rusak.');
  }
  const nameLen = view.getUint16(off + 26, true);
  const extraLen = view.getUint16(off + 28, true);
  const start = off + 30 + nameLen + extraLen;
  if (start + entry.compressedSize > buf.length) throw new Error('Struktur zip .xlsx rusak.');
  const data = buf.subarray(start, start + entry.compressedSize);
  if (entry.method === 0) return new Uint8Array(data);
  if (entry.method === 8) {
    const DS = (globalThis as { DecompressionStream?: typeof DecompressionStream }).DecompressionStream;
    if (!DS) throw new Error('Browser ini tidak mendukung pembacaan .xlsx terkompresi.');
    const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DS('deflate-raw'));
    const out = new Uint8Array(await new Response(stream).arrayBuffer());
    if (out.length !== entry.uncompressedSize) {
      // Sebagian penulis zip menulis ukuran 0 di header lokal; percaya hasil inflate bila masuk akal.
      if (entry.uncompressedSize !== 0 && out.length > 30 * 1024 * 1024) {
        throw new Error('Isi file .xlsx tidak sesuai ukuran yang dinyatakan.');
      }
    }
    return out;
  }
  throw new Error('Metode kompresi .xlsx tidak didukung.');
}

// ---------------------------------------------------------------- XML bantu

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&amp;/g, '&');
}

function xmlAttr(tag: string, attr: string): string {
  const m = tag.match(new RegExp(`\\b${attr}="([^"]*)"`));
  return m ? decodeXmlEntities(m[1]) : '';
}

function parseSharedStrings(xml: string): string[] {
  const out: string[] = [];
  const siRe = /<si>([\s\S]*?)<\/si>/g;
  let m: RegExpExecArray | null;
  while ((m = siRe.exec(xml))) {
    const parts: string[] = [];
    const tRe = /<t[^>]*>([\s\S]*?)<\/t>/g;
    let t: RegExpExecArray | null;
    while ((t = tRe.exec(m[1]))) parts.push(decodeXmlEntities(t[1]));
    out.push(parts.join(''));
  }
  return out;
}

type CellMap = Map<string, string>; // "B7" -> teks nilai

function indexToColLetters(index: number): string {
  let s = '';
  let n = index;
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function parseSheetCells(xml: string, shared: string[]): CellMap {
  const cells: CellMap = new Map();
  const cellRe = /<c\s+([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  let m: RegExpExecArray | null;
  while ((m = cellRe.exec(xml))) {
    const attrs = m[1];
    const ref = xmlAttr(attrs, 'r');
    if (!ref) continue;
    const type = xmlAttr(attrs, 't');
    const inner = m[2] || '';
    let value = '';
    if (type === 'inlineStr') {
      const parts: string[] = [];
      const tRe = /<t[^>]*>([\s\S]*?)<\/t>/g;
      let t: RegExpExecArray | null;
      while ((t = tRe.exec(inner))) parts.push(decodeXmlEntities(t[1]));
      value = parts.join('');
    } else {
      const vMatch = inner.match(/<v>([\s\S]*?)<\/v>/);
      const raw = vMatch ? decodeXmlEntities(vMatch[1]) : '';
      if (type === 's') {
        const idx = parseInt(raw, 10);
        value = Number.isFinite(idx) && shared[idx] !== undefined ? shared[idx] : '';
      } else {
        value = raw;
      }
    }
    cells.set(ref.toUpperCase(), value);
  }
  return cells;
}

function sheetCellText(cells: CellMap, col: number, row: number): string {
  return String(cells.get(`${indexToColLetters(col)}${row}`) ?? '').trim();
}

// ---------------------------------------------------------------- parser

export async function parseRosterScheduleXlsx(
  data: ArrayBuffer | Uint8Array
): Promise<ParsedRosterSchedule> {
  const buf = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (buf.length < 4 || buf[0] !== 0x50 || buf[1] !== 0x4b) {
    throw new Error('File bukan .xlsx yang valid. Gunakan file Excel format jadwal HC (.xlsx).');
  }
  const entries = readZipDirectory(buf);
  const byName = new Map(entries.map((e) => [e.name.replace(/^\//, ''), e]));
  const dec = new TextDecoder();
  const readText = async (name: string): Promise<string> => {
    const entry = byName.get(name);
    if (!entry) return '';
    return dec.decode(await extractZipEntry(buf, entry));
  };

  const workbookXml = await readText('xl/workbook.xml');
  if (!workbookXml) throw new Error('File .xlsx tidak memiliki workbook.');
  const relsXml = await readText('xl/_rels/workbook.xml.rels');
  const relTargets = new Map<string, string>();
  for (const m of relsXml.matchAll(/<Relationship\s+([^>]*?)\/>/g)) {
    relTargets.set(xmlAttr(m[1], 'Id'), xmlAttr(m[1], 'Target'));
  }
  let templateTarget = '';
  const sheetNames: string[] = [];
  for (const m of workbookXml.matchAll(/<sheet\s+([^>]*?)\/>/g)) {
    const name = xmlAttr(m[1], 'name');
    sheetNames.push(name);
    if (name.trim().toLowerCase() === 'template') {
      const rid = xmlAttr(m[1], 'r:id') || xmlAttr(m[1], 'id');
      templateTarget = relTargets.get(rid) || '';
    }
  }
  if (!templateTarget) {
    throw new Error(
      `Sheet "Template" tidak ditemukan (sheet di file: ${sheetNames.join(', ') || '-'}). ` +
      'Gunakan format jadwal HC yang sama seperti file contoh.'
    );
  }
  const sheetPath = templateTarget.startsWith('/')
    ? templateTarget.slice(1)
    : `xl/${templateTarget.replace(/^\.\//, '')}`;
  const shared = parseSharedStrings(await readText('xl/sharedStrings.xml'));
  const cells = parseSheetCells(await readText(sheetPath), shared);
  if (cells.size === 0) throw new Error('Sheet Template kosong atau tidak terbaca.');

  const issues: RosterScheduleIssue[] = [];
  const err = (message: string) => issues.push({ kind: 'error', message });
  const warn = (message: string) => issues.push({ kind: 'warning', message });

  // Header kolom A-D baris 4
  const expectedHeaders = ['NO', 'NAMA', 'NIK', 'JABATAN'];
  expectedHeaders.forEach((h, i) => {
    const got = sheetCellText(cells, i + 1, 4).toUpperCase();
    if (got !== h) {
      err(`Kolom ${indexToColLetters(i + 1)}4 harus "${h}", terbaca "${got || '(kosong)'}".`);
    }
  });

  // Bulan/tahun dari E4, mis. ".Januari 2027"
  const titleRaw = sheetCellText(cells, 5, 4);
  const titleMatch = titleRaw.match(/([A-Za-z]+)\s+(\d{4})/);
  let year = 0;
  let month1 = 0;
  if (titleMatch) {
    const idx = ROSTER_MONTH_NAMES.findIndex(
      (n) => n.toLowerCase() === titleMatch[1].toLowerCase()
    );
    if (idx >= 0) {
      month1 = idx + 1;
      year = parseInt(titleMatch[2], 10);
    }
  }
  if (!year || year < 2020 || year > 2100 || !month1) {
    err(`Bulan/tahun di sel E4 tidak terbaca ("${titleRaw || '(kosong)'}"). Contoh yang benar: .Januari 2027`);
    throw new Error(issues.map((i) => i.message).join(' '));
  }
  const month = `${year}-${String(month1).padStart(2, '0')}`;
  const dim = daysInMonth(year, month1);

  // Nama hari baris 5 + tanggal baris 6, kolom E (5) s.d. AI (35)
  for (let day = 1; day <= 31; day++) {
    const col = 4 + day;
    const dateVal = sheetCellText(cells, col, 6);
    const dayVal = sheetCellText(cells, col, 5).toUpperCase();
    if (day <= dim) {
      if (parseInt(dateVal, 10) !== day) {
        err(`Tanggal di ${indexToColLetters(col)}6 harus ${day}, terbaca "${dateVal || '(kosong)'}".`);
      }
      const expectedDay = DAY_ABBR[new Date(Date.UTC(year, month1 - 1, day)).getUTCDay()];
      if (dayVal && dayVal !== expectedDay) {
        err(
          `Nama hari tanggal ${day} ${monthLabelOf(month)} harus ${expectedDay}, ` +
          `terbaca "${dayVal}" di ${indexToColLetters(col)}5.`
        );
      }
    } else if (dateVal && parseInt(dateVal, 10) === day) {
      err(`${monthLabelOf(month)} hanya ${dim} hari, tetapi file memuat tanggal ${day}.`);
    }
  }
  const recapHeader = sheetCellText(cells, 36, 4).toUpperCase(); // AJ4
  if (recapHeader && !recapHeader.includes('JUMLAH')) {
    warn(`Header rekap AJ4 terbaca "${recapHeader}", biasanya "JUMLAH HARI".`);
  }

  // Baris orang mulai baris 7, berurutan dengan NO angka
  const people: RosterSchedulePerson[] = [];
  const seenNames = new Map<string, number>();
  const seenNik = new Map<string, string>();
  const duplicateNikNames: string[] = [];
  let recapMismatchCount = 0;
  let row = 7;
  for (; row <= 300; row++) {
    const noRaw = sheetCellText(cells, 1, row);
    const nama = sheetCellText(cells, 2, row).replace(/\s+/g, ' ');
    if (!noRaw && !nama) break;
    const no = parseInt(noRaw, 10);
    if (!Number.isFinite(no) || String(no) !== noRaw.replace(/^0+(?=\d)/, '')) {
      err(`Baris ${row}: NO harus angka, terbaca "${noRaw || '(kosong)'}".`);
      continue;
    }
    if (!nama) {
      err(`Baris ${row} (NO ${no}): NAMA kosong.`);
      continue;
    }
    const nameKey = normalizeNameKey(nama);
    if (seenNames.has(nameKey)) {
      err(`Nama "${nama}" dobel (baris ${seenNames.get(nameKey)} dan ${row}). Nama harus unik.`);
    } else {
      seenNames.set(nameKey, row);
    }
    let nik = sheetCellText(cells, 3, row);
    if (/^\d+\.0+$/.test(nik)) nik = nik.replace(/\.0+$/, '');
    if (!nik) {
      warn(`Baris ${row} (${nama}): NIK kosong.`);
    } else if (seenNik.has(nik)) {
      duplicateNikNames.push(`${nama} (baris ${row}, sama dengan ${seenNik.get(nik)})`);
    } else {
      seenNik.set(nik, nama);
    }
    const jabatan = sheetCellText(cells, 4, row).replace(/\s+/g, ' ');
    if (!jabatan) warn(`Baris ${row} (${nama}): JABATAN kosong.`);

    const shifts: string[] = [];
    let hariKerja = 0;
    let hariWo = 0;
    for (let day = 1; day <= dim; day++) {
      const code = sheetCellText(cells, 4 + day, row).toUpperCase().replace(/\s+/g, '');
      shifts.push(code);
      if (!code) {
        warn(`Baris ${row} (${nama}) tanggal ${day}: kode shift kosong.`);
      } else if (!isKnownShiftCode(code)) {
        err(`Kode shift tidak dikenal "${code}" — ${nama}, tanggal ${day} ${monthLabelOf(month)} (baris ${row}).`);
      } else if (code === 'WO' || code === 'OFF') {
        hariWo++;
      } else {
        hariKerja++;
      }
    }
    // Kode di kolom tanggal melebihi jumlah hari bulan
    for (let day = dim + 1; day <= 31; day++) {
      const code = sheetCellText(cells, 4 + day, row);
      if (code) err(`Baris ${row} (${nama}): ada kode "${code}" pada tanggal ${day}, padahal ${monthLabelOf(month)} hanya ${dim} hari.`);
    }
    // Cocokkan rekap file (AW=kerja, AX=WO, AY=total) bila nilainya ada
    const fileKerja = parseInt(sheetCellText(cells, 49, row), 10);
    const fileWo = parseInt(sheetCellText(cells, 50, row), 10);
    const fileTotal = parseInt(sheetCellText(cells, 51, row), 10);
    if (Number.isFinite(fileTotal) && fileTotal > 0 && fileTotal !== hariKerja + hariWo) {
      recapMismatchCount++;
      void fileKerja; void fileWo;
    }
    people.push({ no, nama, nik, jabatan, shifts, hariKerja, hariWo });
  }
  // Baris bernomor setelah baris kosong = format tidak berurutan
  for (let r = row + 1; r <= Math.min(row + 40, 300); r++) {
    const noRaw = sheetCellText(cells, 1, r);
    const nama = sheetCellText(cells, 2, r);
    if (/^\d+$/.test(noRaw) && nama && sheetCellText(cells, 5, r)) {
      err(`Ada baris jadwal lagi di baris ${r} setelah baris kosong. Baris orang harus berurutan mulai baris 7.`);
      break;
    }
  }
  if (duplicateNikNames.length > 0) {
    warn(`NIK tidak unik pada ${duplicateNikNames.length} baris: ${duplicateNikNames.join('; ')}. Periksa kembali sebelum simpan.`);
  }
  if (recapMismatchCount > 0) {
    warn(`Rekap bawaan file berbeda dari hitung ulang sebulan penuh pada ${recapMismatchCount} orang (rumus file contoh hanya menghitung tanggal 1-30). Preview memakai hitungan sebulan penuh.`);
  }
  if (people.length === 0) err('Tidak ada baris orang yang terbaca mulai baris 7.');
  if (people.length > 100) err(`Jumlah orang ${people.length} melebihi batas 100 per import.`);

  return {
    month,
    monthLabel: monthLabelOf(month),
    daysInMonth: dim,
    people,
    issues,
    totalHariKerja: people.reduce((s, p) => s + p.hariKerja, 0),
    totalHariWo: people.reduce((s, p) => s + p.hariWo, 0),
  };
}

// ---------------------------------------------------------------- generator

function escXml(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function zipStore(entries: Array<{ name: string; data: Uint8Array }>): Blob {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const now = new Date();
  const dosTime = ((now.getHours() & 31) << 11) | ((now.getMinutes() & 63) << 5) | ((now.getSeconds() >> 1) & 31);
  const dosDate = (((now.getFullYear() - 1980) & 127) << 9) | (((now.getMonth() + 1) & 15) << 5) | (now.getDate() & 31);
  for (const entry of entries) {
    const nameBytes = enc.encode(entry.name);
    const crc = crc32(entry.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(8, 0, true);
    local.setUint16(10, dosTime, true);
    local.setUint16(12, dosDate, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, entry.data.length, true);
    local.setUint32(22, entry.data.length, true);
    local.setUint16(26, nameBytes.length, true);
    chunks.push(new Uint8Array(local.buffer), nameBytes, entry.data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, 20, true);
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true);
    cen.setUint16(10, 0, true);
    cen.setUint16(12, dosTime, true);
    cen.setUint16(14, dosDate, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, entry.data.length, true);
    cen.setUint32(24, entry.data.length, true);
    cen.setUint16(28, nameBytes.length, true);
    cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), nameBytes);
    offset += 30 + nameBytes.length + entry.data.length;
  }
  const centralSize = central.reduce((s, c) => s + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  return new Blob(
    [...chunks, ...central, new Uint8Array(end.buffer)] as BlobPart[],
    { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }
  );
}

// Indeks gaya (cellXfs) meniru file contoh: header abu-abu, Minggu/libur merah muda.
const S = {
  title: 1, head: 2, monthTitle: 3, dayHead: 4, dateHead: 5, dateHeadSun: 6,
  no: 7, text: 8, center: 9, code: 10, codeSun: 11, recap: 12, recapTotal: 13,
  note: 14, sign: 15,
};

function stylesXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="5">
<font><sz val="8"/><color rgb="FF003300"/><name val="Calibri"/></font>
<font><b/><sz val="14"/><color rgb="FF003300"/><name val="Calibri"/></font>
<font><b/><sz val="8"/><color rgb="FF003300"/><name val="Calibri"/></font>
<font><b/><sz val="12"/><color rgb="FF003300"/><name val="Calibri"/></font>
<font><b/><sz val="8"/><name val="Calibri"/></font>
</fonts>
<fills count="5">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFC0C0C0"/><bgColor rgb="FFC0C0C0"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFD8D8D8"/><bgColor rgb="FFD8D8D8"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFFC7CE"/><bgColor rgb="FFFFC7CE"/></patternFill></fill>
</fills>
<borders count="2">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border><left style="thin"><color rgb="FF808080"/></left><right style="thin"><color rgb="FF808080"/></right><top style="thin"><color rgb="FF808080"/></top><bottom style="thin"><color rgb="FF808080"/></bottom><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="16">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="4" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="4" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="4" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
}

function cellText(ref: string, style: number, value: string): string {
  if (!value) return `<c r="${ref}" s="${style}"/>`;
  return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escXml(value)}</t></is></c>`;
}
function cellNum(ref: string, style: number, value: number): string {
  return `<c r="${ref}" s="${style}"><v>${Number.isFinite(value) ? value : 0}</v></c>`;
}
function cellFormula(ref: string, style: number, formula: string, cached: number): string {
  return `<c r="${ref}" s="${style}"><f>${escXml(formula)}</f><v>${Number.isFinite(cached) ? cached : 0}</v></c>`;
}

const RECAP_GROUPS: Array<{ codes: string[] }> = [
  { codes: ['PO', 'PO-H', 'PO1', 'PO1-H', 'PO2', 'PO2-H', 'PA', 'PA-H', 'DU1', 'DU1-H', 'DU2', 'DU2-H', 'DU4', 'DU4-H', 'PA/SI', 'PA/MA'] }, // AJ P
  { codes: ['T1', 'T1-H', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T2-H', 'T3-H', 'T4-H', 'T5-H', 'T6-H', 'T7-H'] }, // AK T
  { codes: ['SI', 'SI-H', 'SO1', 'SO1-H', 'SO2', 'SO2-H', 'DU3', 'DU3-H', 'SI/PA', 'SI/MA'] }, // AL S
  { codes: ['MA', 'MA-H', 'DU4'] }, // AM M (DU4 memang dobel di file contoh)
  { codes: ['WO', 'OFF'] }, // AN WO
  { codes: ['PA1', 'PA1-H', 'PA1/SI', 'PA1/MA'] }, // AO PJ P
  { codes: ['SI1', 'SI1-H', 'PA/SI1', 'SI1/MA'] }, // AP PJ S
  { codes: ['MA1', 'MA1-H', 'MA1/SI'] }, // AQ PJ M
  { codes: ['O', 'O-H'] }, // AR On Call B
  { codes: ['OL', 'OL-H'] }, // AS On Call L
  { codes: ['DM1', 'DM1-H'] }, // AT Duty Nurse pagi
  { codes: ['DM2'] }, // AU sore
  { codes: ['DM2-H'] }, // AV sore-H
];

export function buildRosterScheduleXlsx(
  month: string,
  people: Array<{ nama: string; nik: string; jabatan: string; shifts: string[] }>
): Blob {
  const [year, month1] = month.split('-').map((v) => parseInt(v, 10));
  const dim = daysInMonth(year, month1);
  const label = monthLabelOf(month);
  const rows: string[] = [];
  const merges: string[] = ['A1:AV3', 'A4:A6', 'B4:B6', 'C4:C6', 'D4:D6', 'E4:AI4',
    'AJ4:AN5', 'AO4:AQ5', 'AR4:AR6', 'AS4:AS6', 'AT4:AV4', 'AW4:AW5', 'AX4:AX5', 'AY4:AY6'];

  rows.push(`<row r="1" ht="21" customHeight="1">${cellText('A1', S.title, 'MAYAPADA HOSPITAL KUNINGAN\nUNIT FMS')}</row>`);
  rows.push('<row r="2" ht="13.5" customHeight="1"/><row r="3" ht="13.5" customHeight="1"/>');

  // Baris 4: header utama
  let r4 = cellText('A4', S.head, 'NO') + cellText('B4', S.head, 'NAMA ') +
    cellText('C4', S.head, 'NIK') + cellText('D4', S.head, 'JABATAN ') +
    cellText('E4', S.monthTitle, `.${label}`);
  for (let col = 6; col <= 35; col++) r4 += cellText(`${indexToColLetters(col)}4`, S.head, '');
  r4 += cellText('AJ4', S.head, 'JUMLAH HARI');
  for (let col = 37; col <= 40; col++) r4 += cellText(`${indexToColLetters(col)}4`, S.head, '');
  r4 += cellText('AO4', S.head, 'JUMLAH PJ SHIFT');
  r4 += cellText('AP4', S.head, '') + cellText('AQ4', S.head, '');
  r4 += cellText('AR4', S.head, 'ON\nCALL (B)') + cellText('AS4', S.head, 'ON\nCALL (L)');
  r4 += cellText('AT4', S.head, 'Duty Nurse') + cellText('AU4', S.head, '') + cellText('AV4', S.head, '');
  r4 += cellText('AW4', S.head, 'JUMLAH \nHARI') + cellText('AX4', S.head, 'JUMLAH \nWO') +
    cellText('AY4', S.head, 'TOTAL HARI');
  rows.push(`<row r="4" ht="24" customHeight="1">${r4}</row>`);

  // Baris 5: nama hari
  let r5 = '';
  for (let col = 1; col <= 4; col++) r5 += cellText(`${indexToColLetters(col)}5`, S.head, '');
  for (let day = 1; day <= 31; day++) {
    const col = indexToColLetters(4 + day);
    if (day <= dim) {
      const dow = new Date(Date.UTC(year, month1 - 1, day)).getUTCDay();
      r5 += cellText(`${col}5`, dow === 0 ? S.dateHeadSun : S.dayHead, DAY_ABBR[dow]);
    } else {
      r5 += cellText(`${col}5`, S.dayHead, '');
    }
  }
  for (let col = 36; col <= 51; col++) {
    const v = col === 46 ? 'PAGI' : col === 47 || col === 48 ? 'SORE' : '';
    r5 += cellText(`${indexToColLetters(col)}5`, S.head, v);
  }
  rows.push(`<row r="5" ht="13.5" customHeight="1">${r5}</row>`);

  // Baris 6: tanggal + subheader rekap
  const recapSub = ['P', 'T', 'S', 'M', 'WO', 'P', 'S', 'M', '', '', 'DM1', 'DM2', 'DM2-H', 'Kerja', 'Kerja', ''];
  let r6 = '';
  for (let col = 1; col <= 4; col++) r6 += cellText(`${indexToColLetters(col)}6`, S.head, '');
  for (let day = 1; day <= 31; day++) {
    const col = indexToColLetters(4 + day);
    if (day <= dim) {
      const dow = new Date(Date.UTC(year, month1 - 1, day)).getUTCDay();
      r6 += cellNum(`${col}6`, dow === 0 ? S.dateHeadSun : S.dateHead, day);
    } else {
      r6 += cellText(`${col}6`, S.dateHead, '');
    }
  }
  recapSub.forEach((v, i) => {
    r6 += cellText(`${indexToColLetters(36 + i)}6`, S.head, v);
  });
  rows.push(`<row r="6" ht="13.5" customHeight="1">${r6}</row>`);

  people.forEach((person, idx) => {
    const r = 7 + idx;
    const shifts = person.shifts.slice(0, dim);
    let cellsXml = cellNum(`A${r}`, S.no, idx + 1) +
      cellText(`B${r}`, S.text, person.nama) +
      cellText(`C${r}`, S.center, person.nik) +
      cellText(`D${r}`, S.text, person.jabatan);
    for (let day = 1; day <= 31; day++) {
      const col = indexToColLetters(4 + day);
      const code = day <= dim ? String(shifts[day - 1] || '').toUpperCase() : '';
      const dow = day <= dim ? new Date(Date.UTC(year, month1 - 1, day)).getUTCDay() : -1;
      cellsXml += cellText(`${col}${r}`, dow === 0 ? S.codeSun : S.code, code);
    }
    const lastCol = indexToColLetters(4 + dim); // rumus sebulan penuh, mis. AI untuk 31 hari
    RECAP_GROUPS.forEach((group, gi) => {
      const col = indexToColLetters(36 + gi);
      const formula = group.codes
        .map((c) => `COUNTIF($E${r}:$${lastCol}${r},"${c}")`)
        .join('+');
      const cached = shifts.filter((c) => group.codes.includes(String(c).toUpperCase())).length;
      cellsXml += cellFormula(`${col}${r}`, S.recap, formula, cached);
    });
    const hariKerja = shifts.filter((c) => c && !['WO', 'OFF'].includes(String(c).toUpperCase())).length;
    const hariWo = shifts.filter((c) => ['WO', 'OFF'].includes(String(c).toUpperCase())).length;
    cellsXml += cellFormula(`AW${r}`, S.recapTotal,
      `AJ${r}+AK${r}+AL${r}+AM${r}+AO${r}+AP${r}+AQ${r}+AT${r}+AU${r}+AV${r}`, hariKerja);
    cellsXml += cellFormula(`AX${r}`, S.recapTotal, `AN${r}`, hariWo);
    cellsXml += cellFormula(`AY${r}`, S.recapTotal, `AW${r}+AX${r}`, hariKerja + hariWo);
    rows.push(`<row r="${r}" ht="15.75" customHeight="1">${cellsXml}</row>`);
  });

  const footRow = 7 + people.length + 2;
  const notes = [
    'PA : Pagi (07.00 - 14.30)    SI : Siang (14.00 - 21.00)    MA : Malam (21.00 - 07.00)',
    'PO : Non Shift (08.00 - 17.00)    PO1 : Non Shift (08.00 - 16.00)    PO2 : Non Shift (08.00 - 14.00)',
    'WO : Libur    (H) : Libur Nasional',
  ];
  notes.forEach((note, i) => {
    rows.push(`<row r="${footRow + i}" ht="13.5" customHeight="1">${cellText(`B${footRow + i}`, S.note, note)}</row>`);
  });
  const signRow = footRow + notes.length + 2;
  rows.push(`<row r="${signRow}" ht="13.5" customHeight="1">${cellText(`B${signRow}`, S.sign, 'Dibuat,')}${cellText(`J${signRow}`, S.sign, 'Disetujui,')}${cellText(`R${signRow}`, S.sign, 'Diketahui,')}</row>`);
  rows.push(`<row r="${signRow + 1}" ht="13.5" customHeight="1">${cellText(`B${signRow + 1}`, S.sign, 'PJ FMS')}${cellText(`J${signRow + 1}`, S.sign, 'Ka.Dep.FMSGA')}${cellText(`R${signRow + 1}`, S.sign, 'Ka. Dep. Human Capital')}</row>`);
  rows.push(`<row r="${signRow + 5}" ht="13.5" customHeight="1">${cellText(`B${signRow + 5}`, S.sign, '(......................................)')}${cellText(`J${signRow + 5}`, S.sign, '(......................................)')}${cellText(`R${signRow + 5}`, S.sign, '................................')}</row>`);

  const cols: string[] = [
    '<col min="1" max="1" width="3" customWidth="1"/>',
    '<col min="2" max="2" width="19.84" customWidth="1"/>',
    '<col min="3" max="3" width="10.16" customWidth="1"/>',
    '<col min="4" max="4" width="20.26" customWidth="1"/>',
    '<col min="5" max="35" width="4.67" customWidth="1"/>',
    '<col min="36" max="48" width="4.2" customWidth="1"/>',
    '<col min="49" max="51" width="6.2" customWidth="1"/>',
  ];
  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<dimension ref="A1:AY${signRow + 5}"/>
<sheetViews><sheetView workbookViewId="0"><pane xSplit="4" ySplit="6" topLeftCell="E7" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols>${cols.join('')}</cols>
<sheetData>${rows.join('')}</sheetData>
<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>
<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
<pageMargins left="0.25" right="0.25" top="0.4" bottom="0.4" header="0.2" footer="0.2"/>
</worksheet>`;

  const enc = new TextEncoder();
  return zipStore([
    { name: '[Content_Types].xml', data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`) },
    { name: '_rels/.rels', data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`) },
    { name: 'xl/workbook.xml', data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Template" sheetId="1" r:id="rId1"/></sheets></workbook>`) },
    { name: 'xl/_rels/workbook.xml.rels', data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`) },
    { name: 'xl/styles.xml', data: enc.encode(stylesXml()) },
    { name: 'xl/worksheets/sheet1.xml', data: enc.encode(sheetXml) },
  ]);
}

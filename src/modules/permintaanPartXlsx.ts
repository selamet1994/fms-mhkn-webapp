/**
 * Generator .xlsx format PENGAJUAN permintaan barang MHKN (tanpa library):
 * OOXML minimal (zip stored + CRC32) dengan sheet PENGAJUAN, judul MHKN,
 * Periode, Unit FMS - Maintenance, kolom NO/NAMA BARANG/SPESIFIKASI/GAMBAR/
 * KETERANGAN/ESTIMASI RAB (QTY, SAT., HARGA SAT., TOTAL), rumus TOTAL per
 * baris + TOTAL ESTIMASI RAB, tanda tangan Diajukan Oleh, dan gambar foto
 * part tertanam di kolom GAMBAR bila fotonya dapat diambil.
 */

export interface PengajuanRow {
  namaPart: string;
  spesifikasi: string;
  keterangan: string;
  jumlah: number;
  satuan: string;
  hargaSatuan: number;
  fotoUrl: string;
}

function escXml(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;')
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

interface ZipEntry { name: string; data: Uint8Array }

function zipStore(entries: ZipEntry[]): Blob {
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
    local.setUint16(6, 0x0800, true); // UTF-8
    local.setUint16(8, 0, true); // stored
    local.setUint16(10, dosTime, true);
    local.setUint16(12, dosDate, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, entry.data.length, true);
    local.setUint32(22, entry.data.length, true);
    local.setUint16(26, nameBytes.length, true);
    local.setUint16(28, 0, true);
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

async function fetchImage(url: string): Promise<{ data: Uint8Array; ext: 'jpeg' | 'png' } | null> {
  if (!url) return null;
  try {
    if (url.startsWith('data:')) {
      const m = url.match(/^data:image\/(jpeg|jpg|png);base64,(.+)$/);
      if (!m) return null;
      const bin = atob(m[2]);
      const data = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
      return { data, ext: m[1] === 'png' ? 'png' : 'jpeg' };
    }
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) return null;
    const type = res.headers.get('content-type') || '';
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length < 100) return null;
    if (type.includes('png') || (buf[0] === 0x89 && buf[1] === 0x50)) return { data: buf, ext: 'png' };
    if (type.includes('jpeg') || type.includes('jpg') || (buf[0] === 0xff && buf[1] === 0xd8)) return { data: buf, ext: 'jpeg' };
    return null;
  } catch {
    return null;
  }
}

// Indeks gaya sel (cellXfs) — lihat stylesXml di bawah.
const S = {
  title: 1, period: 2, unit: 3, head: 4, headWrap: 5,
  no: 6, text: 7, textWrap: 8, center: 9, qty: 10, money: 11,
  totalLabel: 12, totalMoney: 13, sign: 14, signBold: 15,
};

function stylesXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0"/></numFmts>
<fonts count="5">
<font><sz val="11"/><name val="Calibri"/></font>
<font><b/><sz val="16"/><name val="Calibri"/></font>
<font><b/><sz val="12"/><name val="Calibri"/></font>
<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
<font><b/><sz val="11"/><name val="Calibri"/></font>
</fonts>
<fills count="3">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF0B6E8C"/><bgColor rgb="FF0B6E8C"/></patternFill></fill>
</fills>
<borders count="2">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border><left style="thin"><color rgb="FF94A3B8"/></left><right style="thin"><color rgb="FF94A3B8"/></right><top style="thin"><color rgb="FF94A3B8"/></top><bottom style="thin"><color rgb="FF94A3B8"/></bottom><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="16">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="0" fontId="4" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="164" fontId="4" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"><alignment vertical="center"/></xf>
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

export async function buildPengajuanXlsx(
  rows: PengajuanRow[],
  periode: string,
  tanggalTandaTangan: string
): Promise<Blob> {
  const images: { rowIdx: number; data: Uint8Array; ext: 'jpeg' | 'png' }[] = [];
  for (let i = 0; i < rows.length; i++) {
    const img = await fetchImage(rows[i].fotoUrl);
    if (img) images.push({ rowIdx: i, data: img.data, ext: img.ext });
  }
  const imageRows = new Set(images.map((im) => im.rowIdx));

  const firstData = 7;
  const lastData = firstData + Math.max(rows.length, 1) - 1;
  const totalRow = lastData + 1;

  const sheetRows: string[] = [];
  sheetRows.push(`<row r="1" ht="6" customHeight="1"/>`);
  sheetRows.push(`<row r="2" ht="26" customHeight="1">${cellText('A2', S.title, 'MAYAPADA HOSPITAL KUNINGAN (MHKN)')}</row>`);
  sheetRows.push(`<row r="3" ht="20" customHeight="1">${cellText('A3', S.period, `Periode : ${periode}`)}</row>`);
  sheetRows.push(`<row r="4" ht="20" customHeight="1">${cellText('A4', S.unit, 'Unit : FMS - Maintenance')}</row>`);
  sheetRows.push(
    `<row r="5" ht="22" customHeight="1">` +
    cellText('A5', S.head, 'NO') + cellText('B5', S.head, 'NAMA BARANG') +
    cellText('C5', S.head, 'SPESIFIKASI') + cellText('D5', S.head, 'GAMBAR') +
    cellText('E5', S.head, 'KETERANGAN') + cellText('F5', S.head, 'ESTIMASI RAB') +
    cellText('G5', S.head, '') + cellText('H5', S.head, '') + cellText('I5', S.head, '') +
    `</row>`
  );
  sheetRows.push(
    `<row r="6" ht="20" customHeight="1">` +
    cellText('A6', S.head, '') + cellText('B6', S.head, '') + cellText('C6', S.head, '') +
    cellText('D6', S.head, '') + cellText('E6', S.head, '') +
    cellText('F6', S.head, 'QTY') + cellText('G6', S.head, 'SAT.') +
    cellText('H6', S.head, 'HARGA SAT.') + cellText('I6', S.head, 'TOTAL') +
    `</row>`
  );

  rows.forEach((r, idx) => {
    const row = firstData + idx;
    const hasImg = imageRows.has(idx);
    const gambarText = hasImg ? '' : (r.fotoUrl ? 'Lihat foto di web' : '-');
    sheetRows.push(
      `<row r="${row}" ht="${hasImg ? 78 : 42}" customHeight="1">` +
      cellNum(`A${row}`, S.no, idx + 1) +
      cellText(`B${row}`, S.textWrap, r.namaPart) +
      cellText(`C${row}`, S.textWrap, r.spesifikasi) +
      cellText(`D${row}`, S.center, gambarText) +
      cellText(`E${row}`, S.textWrap, r.keterangan) +
      cellNum(`F${row}`, S.qty, r.jumlah) +
      cellText(`G${row}`, S.center, r.satuan) +
      cellNum(`H${row}`, S.money, r.hargaSatuan) +
      cellFormula(`I${row}`, S.money, `F${row}*H${row}`, r.jumlah * r.hargaSatuan) +
      `</row>`
    );
  });
  if (rows.length === 0) {
    sheetRows.push(`<row r="${firstData}" ht="42" customHeight="1">${cellText(`B${firstData}`, S.textWrap, 'Belum ada permintaan part.')}` +
      ['A', 'C', 'D', 'E', 'F', 'G', 'H', 'I'].map((c) => cellText(`${c}${firstData}`, S.text, '')).join('') + `</row>`);
  }

  const grand = rows.reduce((s, r) => s + r.jumlah * r.hargaSatuan, 0);
  sheetRows.push(
    `<row r="${totalRow}" ht="22" customHeight="1">` +
    cellText(`A${totalRow}`, S.totalLabel, 'TOTAL ESTIMASI RAB =') +
    cellFormula(`I${totalRow}`, S.totalMoney, `SUM(I${firstData}:I${lastData})`, grand) +
    `</row>`
  );
  const signRow = totalRow + 2;
  sheetRows.push(`<row r="${signRow}" ht="20" customHeight="1">${cellText(`B${signRow}`, S.sign, `Kuningan, ${tanggalTandaTangan}`)}</row>`);
  sheetRows.push(`<row r="${signRow + 1}" ht="20" customHeight="1">${cellText(`B${signRow + 1}`, S.sign, 'Diajukan Oleh,')}</row>`);
  sheetRows.push(`<row r="${signRow + 4}" ht="20" customHeight="1">${cellText(`B${signRow + 4}`, S.signBold, 'Selamet Efendi')}</row>`);
  sheetRows.push(`<row r="${signRow + 5}" ht="20" customHeight="1">${cellText(`B${signRow + 5}`, S.sign, 'Kepala Unit FMS')}</row>`);

  const merges = [
    'A2:I2', 'A3:I3', 'A4:I4',
    'A5:A6', 'B5:B6', 'C5:C6', 'D5:D6', 'E5:E6', 'F5:I5',
    `A${totalRow}:H${totalRow}`,
  ];

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<dimension ref="A1:I${signRow + 5}"/>
<sheetViews><sheetView workbookViewId="0"/></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols>
<col min="1" max="1" width="6" customWidth="1"/>
<col min="2" max="2" width="34" customWidth="1"/>
<col min="3" max="3" width="42" customWidth="1"/>
<col min="4" max="4" width="24" customWidth="1"/>
<col min="5" max="5" width="26" customWidth="1"/>
<col min="6" max="6" width="9" customWidth="1"/>
<col min="7" max="7" width="10" customWidth="1"/>
<col min="8" max="8" width="16" customWidth="1"/>
<col min="9" max="9" width="18" customWidth="1"/>
</cols>
<sheetData>${sheetRows.join('')}</sheetData>
<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>
<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
<pageMargins left="0.35" right="0.35" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>
${images.length ? '<drawing r:id="rId1"/>' : ''}
</worksheet>`;

  const enc = new TextEncoder();
  const entries: ZipEntry[] = [
    {
      name: '[Content_Types].xml',
      data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
${images.some((i) => i.ext === 'jpeg') ? '<Default Extension="jpeg" ContentType="image/jpeg"/>' : ''}
${images.some((i) => i.ext === 'png') ? '<Default Extension="png" ContentType="image/png"/>' : ''}
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
${images.length ? '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>' : ''}
</Types>`),
    },
    {
      name: '_rels/.rels',
      data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`),
    },
    {
      name: 'xl/workbook.xml',
      data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="PENGAJUAN" sheetId="1" r:id="rId1"/></sheets>
</workbook>`),
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`),
    },
    { name: 'xl/styles.xml', data: enc.encode(stylesXml()) },
    { name: 'xl/worksheets/sheet1.xml', data: enc.encode(sheetXml) },
  ];

  if (images.length) {
    entries.push({
      name: 'xl/worksheets/_rels/sheet1.xml.rels',
      data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/>
</Relationships>`),
    });
    const anchors = images.map((im, k) => {
      const row = firstData + im.rowIdx - 1; // 0-based
      return `<xdr:oneCellAnchor><xdr:from><xdr:col>3</xdr:col><xdr:colOff>95250</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>47625</xdr:rowOff></xdr:from><xdr:ext cx="1524000" cy="990600"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${k + 2}" name="Foto part ${k + 1}"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId${k + 1}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1524000" cy="990600"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`;
    }).join('');
    entries.push({
      name: 'xl/drawings/drawing1.xml',
      data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${anchors}</xdr:wsDr>`),
    });
    entries.push({
      name: 'xl/drawings/_rels/drawing1.xml.rels',
      data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${images.map((im, k) => `<Relationship Id="rId${k + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image${k + 1}.${im.ext}"/>`).join('')}
</Relationships>`),
    });
    images.forEach((im, k) => entries.push({ name: `xl/media/image${k + 1}.${im.ext}`, data: im.data }));
  }

  return zipStore(entries);
}

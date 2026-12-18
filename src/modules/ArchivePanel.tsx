// Panel Arsip Tahunan — khusus Admin (dipasang di SystemOpsPanel).
// Read-only: tidak ada tombol edit/hapus data arsip di komponen ini.
// Hapus baris aktif hanya lewat dialog konfirmasi frasa + backup <24 jam.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { callGas } from '../services/gasBridge';

interface ArchiveModule { key: string; label: string }
interface ArchiveMeta { ok: boolean; readOnly: boolean; years: string[]; currentYear: number; modules: ArchiveModule[] }
interface ArchiveData {
  ok: boolean; readOnly: boolean; year: string; module: string; label: string;
  headers: string[]; rows: unknown[][]; total: number; offset: number; limit: number;
}
interface ArchivePreview {
  ok: boolean; year: string; totalCandidates: number;
  summary: Array<{ module: string; label: string; total: number; noKey: number; byYear: Record<string, number> }>;
  note: string;
}
interface ArchiveCopyResult {
  ok: boolean; totalCopied: number; activeDatabaseChanged: boolean;
  results: Array<{ module: string; label: string; year: string; candidates: number; copied: number; skippedDuplicate: number; skippedNoKey: number }>;
}

const PAGE_SIZE = 100;
const EXPORT_MAX_ROWS = 10000;
const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

export const ArchivePanel: React.FC = () => {
  const fallbackCurrentYear = new Date().getFullYear();
  const [meta, setMeta] = useState<ArchiveMeta | null>(null);
  const [browseYear, setBrowseYear] = useState('');
  const [targetYear, setTargetYear] = useState(String(fallbackCurrentYear - 1));
  const [moduleKey, setModuleKey] = useState('laporan');
  const [copyModuleKey, setCopyModuleKey] = useState('');
  const [search, setSearch] = useState('');
  const [data, setData] = useState<ArchiveData | null>(null);
  const [preview, setPreview] = useState<ArchivePreview | null>(null);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');

  const loadMeta = useCallback(async () => {
    const m = await callGas<ArchiveMeta>('listArchiveYears');
    setMeta(m);
    setBrowseYear((prev) => prev || m.years[0] || String((m.currentYear || fallbackCurrentYear) - 1));
    return m;
  }, [fallbackCurrentYear]);

  useEffect(() => {
    loadMeta().catch((e) => setNotice(e instanceof Error ? e.message : 'Gagal memuat daftar arsip.'));
  }, [loadMeta]);

  const completedYears = useMemo(() => {
    const currentYear = meta?.currentYear || fallbackCurrentYear;
    return Array.from({ length: 8 }, (_, i) => String(currentYear - 1 - i));
  }, [fallbackCurrentYear, meta?.currentYear]);

  const browseYears = useMemo(
    () => Array.from(new Set([...(meta?.years || []), ...completedYears])).sort().reverse(),
    [completedYears, meta?.years]
  );

  const openArchive = async (offset = 0) => {
    if (!browseYear) return;
    setBusy('open'); setNotice('');
    try {
      setData(await callGas<ArchiveData>('getArchiveData', {
        year: browseYear, module: moduleKey, search, limit: PAGE_SIZE, offset,
      }));
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Gagal membuka arsip.');
    } finally { setBusy(''); }
  };

  const previewCopy = async () => {
    setBusy('preview'); setNotice('');
    try {
      const res = await callGas<ArchivePreview>('previewArchiveOldRows', {
        year: targetYear, module: copyModuleKey || undefined,
      });
      setPreview(res);
      setNotice(res.totalCandidates
        ? `Pratinjau arsip ${targetYear}: ${res.totalCandidates} baris kandidat. Belum ada data disalin atau dihapus.`
        : `Tidak ada kandidat arsip tahun ${targetYear} untuk pilihan ini.`);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Pratinjau arsip gagal.');
    } finally { setBusy(''); }
  };

  const copyVerified = async () => {
    const scope = copyModuleKey
      ? meta?.modules.find((m) => m.key === copyModuleKey)?.label || copyModuleKey
      : 'semua modul';
    if (!window.confirm(
      `Salin arsip tahun ${targetYear} (${scope}) dan verifikasi baca ulang?\n\nDatabase aktif TIDAK dihapus pada langkah ini.`
    )) return;
    setBusy('copy'); setNotice('');
    try {
      const res = await callGas<ArchiveCopyResult>('copyArchiveOldRowsVerified', {
        year: targetYear, module: copyModuleKey || undefined,
      });
      setNotice(res.results.length
        ? 'Salin + verifikasi selesai: ' + res.results.map((r) =>
            `${r.label} ${r.year}: ${r.copied} baru, ${r.skippedDuplicate} duplikat dilewati` +
            (r.skippedNoKey ? `, ${r.skippedNoKey} tanpa kunci dilewati` : '')
          ).join('; ') + '. Database aktif tidak diubah.'
        : `Tidak ada data tahun ${targetYear} yang memenuhi syarat arsip.`);
      setPreview(null);
      await loadMeta();
      setBrowseYear(targetYear);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Salin arsip gagal.');
    } finally { setBusy(''); }
  };

  const purgeActive = async () => {
    if (!data) return;
    const phrase = window.prompt(
      `Hapus baris AKTIF ${data.label} tahun ${data.year} yang sudah terbukti sama persis di arsip?\n` +
      `Syarat: backup 5 DB <24 jam.\nKetik persis: HAPUS AKTIF ${data.year}`
    );
    if (!phrase) return;
    setBusy('purge'); setNotice('');
    try {
      const res = await callGas<{ deleted: number }>('purgeArchivedActiveRows', {
        year: data.year, module: data.module, confirmation: phrase,
      });
      setNotice(`Selesai: ${res.deleted} baris aktif ${data.label} ${data.year} dihapus setelah verifikasi arsip + backup.`);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Penghapusan dibatalkan.');
    } finally { setBusy(''); }
  };

  const fetchAllRows = async (): Promise<ArchiveData> => {
    if (!data) throw new Error('Buka arsip dulu.');
    if (data.total > EXPORT_MAX_ROWS) {
      throw new Error(`Arsip berisi ${data.total} baris. Persempit pencarian sebelum cetak/export (maks ${EXPORT_MAX_ROWS} baris).`);
    }
    const rows: unknown[][] = [];
    let offset = 0;
    let latest = data;
    while (offset < data.total) {
      latest = await callGas<ArchiveData>('getArchiveData', {
        year: data.year, module: data.module, search, limit: 500, offset,
      });
      rows.push(...latest.rows);
      if (!latest.rows.length) break;
      offset += latest.rows.length;
    }
    return { ...latest, rows, offset: 0, limit: rows.length };
  };

  const printArchive = async () => {
    if (!data) return;
    setBusy('print');
    try {
      const all = await fetchAllRows();
      const head = all.headers.map((h) => `<th>${esc(h)}</th>`).join('');
      const body = all.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('');
      const w = window.open('', '_blank');
      if (!w) throw new Error('Popup cetak diblokir browser.');
      w.document.write(`<!doctype html><html><head><title>Arsip ${esc(all.label)} ${esc(all.year)}</title>
        <style>@page{size:A4 landscape;margin:12mm}body{font-family:Arial,sans-serif;font-size:11px}
        table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:4px;text-align:left;vertical-align:top}
        thead{display:table-header-group}footer{position:fixed;bottom:0;font-size:10px}</style></head><body>
        <h2>Mayapada Hospital Kuningan — FMS MHKN</h2>
        <h3>Arsip Tahunan (Read-Only): ${esc(all.label)} — Tahun ${esc(all.year)}</h3>
        <p>Total ${all.total} baris · Dicetak ${new Date().toLocaleString('id-ID')}</p>
        <table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
        <footer>Arsip FMS MHKN ${esc(all.year)} · ${esc(all.label)} · Read-only</footer>
        <script>window.onload=()=>window.print()<\/script></body></html>`);
      w.document.close();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Cetak arsip gagal.');
    } finally { setBusy(''); }
  };

  const exportCsv = async () => {
    if (!data) return;
    setBusy('export');
    try {
      const all = await fetchAllRows();
      const csv = [all.headers, ...all.rows]
        .map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' }));
      a.download = `Arsip-${all.label.replace(/\s+/g, '-')}-${all.year}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Export arsip gagal.');
    } finally { setBusy(''); }
  };

  const pageStart = data && data.total ? data.offset + 1 : 0;
  const pageEnd = data ? Math.min(data.total, data.offset + data.rows.length) : 0;

  return (
    <div className="fms-ops-email-card">
      <div className="fms-ops-email-head">
        <div>
          <h3>🗄️ Arsip Tahunan (Khusus Admin · Read-Only)</h3>
          <p>
            Arsip tetap terhubung ke web FMS: bisa dibuka, dicari, dicetak, dan diexport.
            Termasuk Admin tidak bisa mengubah data arsip dari web.
          </p>
        </div>
        <span className="fms-ops-pill on">🔒 Read-Only</span>
      </div>

      <div className="fms-ops-email-inputs">
        <div>
          <label className="fms-setup-label" htmlFor="archive-target-year">Tahun yang Diarsipkan</label>
          <select id="archive-target-year" className="fms-setup-input" value={targetYear}
            onChange={(e) => { setTargetYear(e.target.value); setPreview(null); }}>
            {completedYears.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
        <div>
          <label className="fms-setup-label" htmlFor="archive-copy-module">Modul yang Disalin</label>
          <select id="archive-copy-module" className="fms-setup-input" value={copyModuleKey}
            onChange={(e) => { setCopyModuleKey(e.target.value); setPreview(null); }}>
            <option value="">Semua modul</option>
            {(meta?.modules || []).map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
          </select>
        </div>
      </div>
      <p className="fms-ops-email-meta">
        Contoh: setelah Januari stabil, arsipkan tahun sebelumnya. Salin + verifikasi dulu;
        database aktif tidak dihapus tanpa konfirmasi terpisah dan backup &lt;24 jam.
        KPI hanya yang selesai dan tiket hanya Completed/Selesai.
      </p>
      <div className="fms-ops-actions-row">
        <button type="button" className="fms-btn-secondary" disabled={Boolean(busy)} onClick={previewCopy}>
          {busy === 'preview' ? 'Memeriksa...' : 'Pratinjau Kandidat'}
        </button>
        <button type="button" className="fms-btn-primary" disabled={Boolean(busy)} onClick={copyVerified}>
          {busy === 'copy' ? 'Menyalin + Verifikasi...' : `Salin + Verifikasi Arsip ${targetYear}`}
        </button>
      </div>

      {preview && preview.summary.length > 0 && (
        <div className="fms-ops-email-meta" style={{ marginTop: 10 }}>
          {preview.summary.map((s) => (
            <div key={s.module}>{s.label}: {s.total} baris{s.noKey ? ` (${s.noKey} tanpa kunci, akan dilewati)` : ''}</div>
          ))}
        </div>
      )}

      <div className="fms-ops-divider" />

      <div className="fms-ops-email-inputs">
        <div>
          <label className="fms-setup-label" htmlFor="archive-browse-year">Buka Tahun Arsip</label>
          <select id="archive-browse-year" className="fms-setup-input" value={browseYear}
            onChange={(e) => setBrowseYear(e.target.value)}>
            {browseYears.map((y) => (
              <option key={y} value={y}>{y}{(meta?.years || []).includes(y) ? '' : ' (belum ada file)'}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="fms-setup-label" htmlFor="archive-browse-module">Modul Arsip</label>
          <select id="archive-browse-module" className="fms-setup-input" value={moduleKey}
            onChange={(e) => setModuleKey(e.target.value)}>
            {(meta?.modules || []).map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
          </select>
        </div>
      </div>
      <div className="fms-ops-url-row" style={{ marginTop: 10 }}>
        <input className="fms-setup-input" placeholder="Cari di arsip…" value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void openArchive(0); }} />
        <button type="button" className="fms-btn-secondary" disabled={Boolean(busy)} onClick={() => void openArchive(0)}>
          {busy === 'open' ? 'Membuka...' : 'Buka Arsip'}
        </button>
      </div>

      {notice && <p role="status" className="fms-ops-email-meta">{notice}</p>}

      {data && (
        <div style={{ marginTop: 12 }}>
          <p>
            <strong>{data.label} {data.year}</strong> — {data.total} baris · 🔒 Read-only
            {data.total > 0 ? ` · tampil ${pageStart}–${pageEnd}` : ''}
          </p>
          <div className="fms-ops-actions-row">
            <button type="button" className="fms-btn-secondary" disabled={Boolean(busy) || !data.total} onClick={printArchive}>
              {busy === 'print' ? 'Menyiapkan Cetak...' : 'Cetak A4 Semua Hasil'}
            </button>
            <button type="button" className="fms-btn-secondary" disabled={Boolean(busy) || !data.total} onClick={exportCsv}>
              {busy === 'export' ? 'Menyiapkan CSV...' : 'Export CSV Semua Hasil'}
            </button>
            <button type="button" className="fms-btn-secondary" disabled={Boolean(busy) || data.offset <= 0}
              onClick={() => void openArchive(Math.max(0, data.offset - PAGE_SIZE))}>← Sebelumnya</button>
            <button type="button" className="fms-btn-secondary" disabled={Boolean(busy) || pageEnd >= data.total}
              onClick={() => void openArchive(data.offset + PAGE_SIZE)}>Berikutnya →</button>
            <button type="button" className="fms-btn-secondary" disabled={Boolean(busy) || !data.total} onClick={purgeActive}>
              Hapus Baris Aktif Tahun Ini…
            </button>
          </div>
          <div style={{ overflowX: 'auto', maxHeight: 420, marginTop: 10 }}>
            <table>
              <thead><tr>{data.headers.map((h, i) => <th key={`${h}-${i}`}>{h}</th>)}</tr></thead>
              <tbody>
                {data.rows.map((r, i) => (
                  <tr key={i}>{r.map((c, j) => <td key={j}>{String(c ?? '')}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

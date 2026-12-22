import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { callGas } from '../services/gasBridge';
import { buildPengajuanXlsx } from './permintaanPartXlsx';

/**
 * Permintaan Part / Barang — halaman menu biasa di grup Inventaris & PPM
 * (view permintaan-part), gaya C terang + A gelap seperti menu lain.
 * Alur: Menunggu Persetujuan -> Disetujui -> Dipesan -> Datang -> Selesai
 * (atau Ditolak). Persetujuan & perubahan status khusus admin/Kanit.
 * Data di Spreadsheet backend (sheet Permintaan_Part, DB_Aset_PPM) lewat RPC,
 * cache lokal + antrean mutasi offline di localStorage.
 */

interface PartItem {
  id: string;
  nomor: string;
  namaPart: string;
  spesifikasi: string;
  jumlah: number;
  satuan: string;
  alatRuangan: string;
  urgensi: string;
  tanggalDibutuhkan: string;
  peminta: string;
  fotoUrl: string;
  catatan: string;
  hargaSatuan: number;
  status: string;
  disetujuiOleh: string;
  alasanTolak: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

interface QueueItem {
  id: string;
  fn: string;
  args: unknown[];
  label: string;
  createdAt: number;
}

interface Props {
  open: boolean;
  isAdmin?: boolean;
  canWrite?: boolean;
  userName?: string;
  page?: boolean;
}

const STATUS = ['Menunggu Persetujuan', 'Disetujui', 'Ditolak', 'Dipesan', 'Datang', 'Selesai'];
const URGENSI = ['Rendah', 'Sedang', 'Tinggi', 'Darurat'];
const SATUAN = ['pcs', 'set', 'unit', 'liter', 'kg', 'meter', 'roll', 'box', 'pasang', 'buah'];
const CACHE_KEY = 'fms_permintaan_part_cache_v1';
const QUEUE_KEY = 'fms_permintaan_part_queue_v1';
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

function todayWib(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  } catch {
    return new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
  }
}
function fmtDateId(ymd: string): string {
  const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${Number(m[3])} ${BULAN[Number(m[2]) - 1]} ${m[1]}` : ymd || '-';
}
function escHtml(v: unknown): string {
  return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function downloadFile(name: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
function fmtRupiah(n: number): string {
  return `Rp ${(Number(n) || 0).toLocaleString('id-ID')}`;
}
function statusClass(status: string): string {
  return `fms-part-status st-${status.toLowerCase().replace(/[^a-z]+/g, '-')}`;
}
function nextStatus(status: string): string {
  const flow = ['Disetujui', 'Dipesan', 'Datang', 'Selesai'];
  const i = flow.indexOf(status);
  return i >= 0 && i < flow.length - 1 ? flow[i + 1] : '';
}

async function compressPhoto(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Foto tidak dapat dibaca.'));
    reader.readAsDataURL(file);
  });
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Foto tidak valid.'));
      el.src = dataUrl;
    });
    const max = 900;
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return dataUrl;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.72);
  } catch {
    return dataUrl;
  }
}

export const PermintaanPartModal: React.FC<Props> = ({ open, isAdmin = false, canWrite = false, userName = '' }) => {
  const [items, setItems] = useState<PartItem[]>([]);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState('semua');
  const [bulanPengajuan, setBulanPengajuan] = useState(() => todayWib().slice(0, 7)); // YYYY-MM
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<PartItem | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState({
    namaPart: '', spesifikasi: '', jumlah: '1', satuan: 'pcs', alatRuangan: '',
    urgensi: 'Sedang', tanggalDibutuhkan: todayWib(), peminta: userName, fotoUrl: '', catatan: '', hargaSatuan: '',
  });
  const flushing = useRef(false);

  useEffect(() => {
    try {
      const cache = JSON.parse(localStorage.getItem(CACHE_KEY) || '[]') as PartItem[];
      if (Array.isArray(cache)) setItems(cache);
      const q = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]') as QueueItem[];
      if (Array.isArray(q)) setQueue(q);
    } catch { /* cache rusak diabaikan */ }
  }, []);

  useEffect(() => {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(items)); } catch { /* penuh */ }
  }, [items]);
  useEffect(() => {
    try { localStorage.setItem(QUEUE_KEY, JSON.stringify(queue)); } catch { /* penuh */ }
  }, [queue]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await callGas<{ ok: boolean; items: PartItem[] }>('getPermintaanPartData');
      setItems(Array.isArray(res.items) ? res.items : []);
      setError('');
    } catch (e) {
      setError(`Data terbaru belum dapat dimuat (${e instanceof Error ? e.message : String(e)}). Menampilkan data terakhir di perangkat ini.`);
    } finally {
      setLoading(false);
    }
  }, []);

  const flushQueue = useCallback(async (current: QueueItem[]) => {
    if (flushing.current || current.length === 0 || navigator.onLine === false) return;
    flushing.current = true;
    const remaining: QueueItem[] = [];
    for (const item of current) {
      try {
        await callGas(item.fn, ...item.args);
      } catch {
        remaining.push(item);
      }
    }
    flushing.current = false;
    setQueue(remaining);
    if (remaining.length < current.length) {
      setNotice(`${current.length - remaining.length} catatan antrean offline berhasil tersinkron ke Spreadsheet.`);
      void load();
    }
  }, [load]);

  useEffect(() => {
    if (!open) return;
    void load();
    try {
      const q = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]') as QueueItem[];
      if (Array.isArray(q) && q.length) void flushQueue(q);
    } catch { /* abaikan */ }
    const onOnline = () => {
      try {
        const q = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]') as QueueItem[];
        if (Array.isArray(q)) void flushQueue(q);
      } catch { /* abaikan */ }
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [open, load, flushQueue]);

  const mutate = useCallback(async (fn: string, args: unknown[], label: string, optimistic?: () => void) => {
    optimistic?.();
    try {
      await callGas(fn, ...args);
      setNotice(`${label} tersimpan ke Spreadsheet.`);
      void load();
    } catch (e) {
      const item: QueueItem = {
        id: `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
        fn, args, label, createdAt: Date.now(),
      };
      setQueue((prev) => [...prev, item]);
      setNotice(`Belum tersinkron (${e instanceof Error ? e.message : String(e)}). ${label} disimpan di antrean offline perangkat ini dan dikirim ulang otomatis saat koneksi kembali.`);
    }
  }, [load]);

  const itemMonth = (i: PartItem): string => {
    const c = String(i.createdAt || '').match(/^(\d{4})-(\d{2})/);
    if (c) return `${c[1]}-${c[2]}`;
    const n = String(i.nomor || '').match(/PP-(\d{4})(\d{2})-/);
    return n ? `${n[1]}-${n[2]}` : '';
  };
  const monthItems = useMemo(
    () => items.filter((i) => itemMonth(i) === bulanPengajuan),
    [items, bulanPengajuan]
  );
  const counts = useMemo(() => {
    const map: Record<string, number> = {};
    STATUS.forEach((s) => { map[s] = monthItems.filter((i) => i.status === s).length; });
    return map;
  }, [monthItems]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return monthItems.filter((i) =>
      (statusFilter === 'semua' || i.status === statusFilter) &&
      (!q || [i.nomor, i.namaPart, i.spesifikasi, i.alatRuangan, i.peminta, i.status, i.urgensi]
        .join(' ').toLowerCase().includes(q))
    );
  }, [monthItems, statusFilter, query]);

  const openForm = (item?: PartItem) => {
    setEditing(item || null);
    setForm(item ? {
      namaPart: item.namaPart, spesifikasi: item.spesifikasi, jumlah: String(item.jumlah || 1),
      satuan: item.satuan || 'pcs', alatRuangan: item.alatRuangan, urgensi: item.urgensi || 'Sedang',
      tanggalDibutuhkan: item.tanggalDibutuhkan || todayWib(), peminta: item.peminta || userName,
      fotoUrl: item.fotoUrl || '', catatan: item.catatan || '', hargaSatuan: item.hargaSatuan ? String(item.hargaSatuan) : '',
    } : {
      namaPart: '', spesifikasi: '', jumlah: '1', satuan: 'pcs', alatRuangan: '',
      urgensi: 'Sedang', tanggalDibutuhkan: todayWib(), peminta: userName, fotoUrl: '', catatan: '', hargaSatuan: '',
    });
    setFormOpen(true);
  };

  const submitForm = async () => {
    if (!form.namaPart.trim()) { setError('Nama part / barang wajib diisi.'); return; }
    const jumlah = Number(String(form.jumlah).replace(',', '.'));
    if (!(jumlah > 0)) { setError('Jumlah harus lebih dari 0.'); return; }
    if (!form.tanggalDibutuhkan) { setError('Tanggal dibutuhkan wajib diisi.'); return; }
    const hargaSatuan = Number(String(form.hargaSatuan || '0').replace(/[^0-9.,]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')) || 0;
    if (hargaSatuan < 0) { setError('Estimasi harga satuan tidak boleh negatif.'); return; }
    setError('');
    const id = editing?.id || `part${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    const payload = { ...form, id, jumlah, hargaSatuan };
    const optimisticItem: PartItem = {
      id, nomor: editing?.nomor || '(menunggu nomor)', namaPart: form.namaPart.trim(),
      spesifikasi: form.spesifikasi, jumlah, satuan: form.satuan, alatRuangan: form.alatRuangan,
      urgensi: form.urgensi, tanggalDibutuhkan: form.tanggalDibutuhkan,
      peminta: form.peminta || userName, fotoUrl: form.fotoUrl.startsWith('data:') ? '' : form.fotoUrl,
      catatan: form.catatan, hargaSatuan, status: editing?.status || 'Menunggu Persetujuan',
      disetujuiOleh: editing?.disetujuiOleh || '', alasanTolak: editing?.alasanTolak || '',
      createdBy: editing?.createdBy || userName, createdAt: editing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setFormOpen(false);
    await mutate('savePermintaanPart', [payload], `Permintaan ${form.namaPart.trim()}`, () => {
      setItems((prev) => editing ? prev.map((i) => (i.id === id ? optimisticItem : i)) : [optimisticItem, ...prev]);
    });
  };

  const changeStatus = async (item: PartItem, status: string) => {
    let alasanTolak = '';
    if (status === 'Ditolak') {
      alasanTolak = window.prompt(`Alasan menolak permintaan ${item.nomor} — ${item.namaPart}:`, '') || '';
    }
    await mutate('updatePermintaanPartStatus', [{ id: item.id, status, alasanTolak }],
      `Status ${item.nomor} menjadi ${status}`,
      () => setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, status, alasanTolak } : i))));
  };

  const removeItem = async (item: PartItem) => {
    if (!window.confirm(`Hapus permintaan ${item.nomor} — ${item.namaPart}?`)) return;
    await mutate('deletePermintaanPart', [item.id], `Penghapusan ${item.nomor}`,
      () => setItems((prev) => prev.filter((i) => i.id !== item.id)));
  };

  const tableRows = (list: PartItem[]) => list.map((i, idx) => [
    String(idx + 1), i.nomor, i.namaPart, i.spesifikasi, `${i.jumlah} ${i.satuan}`,
    i.alatRuangan, i.urgensi, fmtDateId(i.tanggalDibutuhkan), i.peminta, i.status, i.catatan,
    String(i.hargaSatuan || 0), String(i.jumlah * (i.hargaSatuan || 0)),
  ]);

  const periodeLabel = () => `${BULAN[Number(bulanPengajuan.slice(5, 7)) - 1]} ${bulanPengajuan.slice(0, 4)}`;
  const periodeFile = () => `${BULAN[Number(bulanPengajuan.slice(5, 7)) - 1]}-${bulanPengajuan.slice(0, 4)}`;

  const printA4 = () => {
    const rows = shown.map((i, idx) => `<tr>
      <td class="c">${idx + 1}</td><td>${escHtml(i.namaPart)}</td><td>${escHtml(i.spesifikasi)}</td>
      <td class="c">${i.fotoUrl ? `<img src="${escHtml(i.fotoUrl)}" alt="">` : '-'}</td>
      <td>${escHtml([i.alatRuangan, i.catatan].filter(Boolean).join(' — '))}</td>
      <td class="c">${i.jumlah}</td><td class="c">${escHtml(i.satuan)}</td>
      <td class="r">${(i.hargaSatuan || 0).toLocaleString('id-ID')}</td>
      <td class="r">${(i.jumlah * (i.hargaSatuan || 0)).toLocaleString('id-ID')}</td></tr>`).join('');
    const grand = shown.reduce((sum, i) => sum + i.jumlah * (i.hargaSatuan || 0), 0);
    const html = `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><title>PENGAJUAN Permintaan Barang FMS MHKN</title><style>@page{size:A4 landscape;margin:12mm}body{font-family:Calibri,Arial,sans-serif;color:#0f172a;font-size:10.5pt;margin:0}h1{font-size:16pt;margin:0 0 6px;text-align:center}.meta{font-size:12pt;font-weight:700;margin:2px 0}table{width:100%;border-collapse:collapse;margin:10px 0;font-size:9.5pt}th,td{border:1px solid #94a3b8;padding:5px 6px;text-align:left;vertical-align:middle}th{background:#0b6e8c;color:#fff;text-align:center}td.c{text-align:center}td.r{text-align:right}td img{max-width:110px;max-height:72px;object-fit:contain}.total td{font-weight:700}.sign{margin-top:28px;margin-left:55%}.sign .name{margin-top:64px;font-weight:700}</style></head><body>
      <h1>MAYAPADA HOSPITAL KUNINGAN (MHKN)</h1>
      <p class="meta">Periode : ${periodeLabel()}</p>
      <p class="meta">Unit : FMS - Maintenance</p>
      <table><thead>
      <tr><th rowspan="2">NO</th><th rowspan="2">NAMA BARANG</th><th rowspan="2">SPESIFIKASI</th><th rowspan="2">GAMBAR</th><th rowspan="2">KETERANGAN</th><th colspan="4">ESTIMASI RAB</th></tr>
      <tr><th>QTY</th><th>SAT.</th><th>HARGA SAT.</th><th>TOTAL</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="9">Belum ada permintaan.</td></tr>'}
      <tr class="total"><td colspan="8" style="text-align:right">TOTAL ESTIMASI RAB =</td><td class="r">${grand.toLocaleString('id-ID')}</td></tr>
      </tbody></table>
      <div class="sign">Kuningan, ${fmtDateId(todayWib())}<br>Diajukan Oleh,<div class="name">Selamet Efendi<br><span style="font-weight:400">Kepala Unit FMS</span></div></div>
      </body></html>`;
    const win = window.open('', '_blank');
    if (!win) { setError('Jendela cetak diblokir browser. Izinkan pop-up lalu coba lagi.'); return; }
    win.document.write(html);
    win.document.close();
    win.focus();
    window.setTimeout(() => win.print(), 600);
  };

  const downloadExcel = async () => {
    try {
      setNotice('Menyiapkan file Excel format PENGAJUAN…');
      const blob = await buildPengajuanXlsx(
        shown.map((i) => ({
          namaPart: i.namaPart, spesifikasi: i.spesifikasi,
          keterangan: [i.alatRuangan, i.catatan].filter(Boolean).join(' — '),
          jumlah: i.jumlah, satuan: i.satuan, hargaSatuan: i.hargaSatuan || 0, fotoUrl: i.fotoUrl || '',
        })),
        periodeLabel(), fmtDateId(todayWib())
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `PENGAJUAN-Permintaan-Barang-FMS-MHKN-${periodeFile()}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      setNotice(`File Excel PENGAJUAN periode ${periodeLabel()} diunduh (${shown.length} baris).`);
    } catch (e) {
      setError(`Download Excel gagal (${e instanceof Error ? e.message : String(e)}). Coba lagi atau gunakan Cetak A4.`);
    }
  };

  const downloadCsv = () => {
    const q = (v: string) => `"${String(v).replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"`;
    const head = ['No', 'Nomor', 'Nama Part', 'Spesifikasi / Merk', 'Jumlah', 'Alat / Ruangan', 'Urgensi', 'Tanggal Dibutuhkan', 'Peminta', 'Status', 'Catatan', 'Harga Satuan', 'Total Estimasi'];
    const rows = [head, ...tableRows(shown)];
    downloadFile(`Permintaan-Part-FMS-MHKN-${periodeFile()}.csv`,
      `﻿${rows.map((r) => r.map(q).join(';')).join('\r\n')}`, 'text/csv;charset=utf-8');
    setNotice(`CSV permintaan part periode ${periodeLabel()} diunduh (${shown.length} baris).`);
  };

  if (!open) return null;

  return (
    <div className="fms-kpi-page fms-part-page" aria-label="Permintaan Part / Barang">
      <div className="fms-monthly-shell fms-kpi-page-shell">
        <div className="fms-monthly-header">
          <div>
            <span className="fms-monthly-kicker">Inventaris &amp; PPM · Mayapada Hospital Kuningan</span>
            <h2>Permintaan Part / Barang</h2>
            <p>Menunggu Persetujuan → Disetujui → Dipesan → Datang → Selesai. Persetujuan oleh admin/Kanit FMS.</p>
          </div>
        </div>

        <div className="fms-monthly-toolbar">
          {canWrite && <button type="button" className="primary" onClick={() => openForm()}>＋ Buat Permintaan</button>}
          <label>
            Bulan pengajuan
            <input type="month" value={bulanPengajuan} onChange={(e) => setBulanPengajuan(e.target.value || todayWib().slice(0, 7))} />
          </label>
          <label>
            Status
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="semua">Semua status</option>
              {STATUS.map((s) => <option key={s} value={s}>{s} ({counts[s] || 0})</option>)}
            </select>
          </label>
          <label>
            Cari
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Nama part, nomor, ruangan…" />
          </label>
          <button type="button" onClick={printA4}>Cetak A4 PENGAJUAN</button>
          <button type="button" onClick={() => void downloadExcel()}>Unduh Excel PENGAJUAN (.xlsx)</button>
          <button type="button" onClick={downloadCsv}>Unduh CSV</button>
          <button type="button" onClick={() => void load()} disabled={loading}>{loading ? 'Memuat…' : '↻ Muat Ulang'}</button>
        </div>

        {notice && <div className="fms-monthly-notice">{notice}</div>}
        {error && (
          <div className="fms-monthly-alert">
            <strong>Perlu perhatian</strong>
            <span>{error}</span>
          </div>
        )}
        {queue.length > 0 && (
          <div className="fms-monthly-alert">
            <strong>⏳ {queue.length} catatan antrean offline belum tersinkron</strong>
            <span>{queue.map((q) => q.label).join(' · ')} — dikirim ulang otomatis saat koneksi kembali / menu dibuka lagi. Jangan hapus data browser sebelum antrean habis.</span>
          </div>
        )}

        <div className="fms-monthly-main">
          <div className="fms-monthly-metrics">
            {STATUS.map((s) => (
              <button key={s} type="button" className="fms-monthly-metric fms-part-metric" onClick={() => setStatusFilter(s)}>
                <span>{s}</span>
                <strong>{counts[s] || 0}</strong>
                <small>permintaan</small>
              </button>
            ))}
          </div>

          {formOpen && (
            <section className="fms-monthly-card" aria-label="Form permintaan part">
              <h3>{editing ? `Edit Permintaan ${editing.nomor}` : 'Buat Permintaan Part / Barang'}</h3>
              <div className="fms-monthly-grid">
                <label className="fms-monthly-field">Nama part / barang *
                  <input value={form.namaPart} onChange={(e) => setForm({ ...form, namaPart: e.target.value })} placeholder="mis. Bearing 6205" />
                </label>
                <label className="fms-monthly-field">Spesifikasi / merk
                  <input value={form.spesifikasi} onChange={(e) => setForm({ ...form, spesifikasi: e.target.value })} placeholder="Merk, tipe, ukuran" />
                </label>
                <label className="fms-monthly-field">Jumlah *
                  <input type="number" min="0" step="any" value={form.jumlah} onChange={(e) => setForm({ ...form, jumlah: e.target.value })} />
                </label>
                <label className="fms-monthly-field">Estimasi harga satuan (Rp)
                  <input type="number" min="0" step="any" inputMode="numeric" value={form.hargaSatuan}
                    onChange={(e) => setForm({ ...form, hargaSatuan: e.target.value })} placeholder="mis. 150000" />
                  <small>Total estimasi: {fmtRupiah((Number(String(form.jumlah).replace(',', '.')) || 0) * (Number(form.hargaSatuan) || 0))}</small>
                </label>
                <label className="fms-monthly-field">Satuan *
                  <input list="fms-part-satuan" value={form.satuan} onChange={(e) => setForm({ ...form, satuan: e.target.value })} />
                  <datalist id="fms-part-satuan">{SATUAN.map((s) => <option key={s} value={s} />)}</datalist>
                </label>
                <label className="fms-monthly-field">Untuk alat / ruangan
                  <input value={form.alatRuangan} onChange={(e) => setForm({ ...form, alatRuangan: e.target.value })} placeholder="mis. AHU Lantai 3 / Ruang Genset" />
                </label>
                <label className="fms-monthly-field">Urgensi
                  <select value={form.urgensi} onChange={(e) => setForm({ ...form, urgensi: e.target.value })}>
                    {URGENSI.map((u) => <option key={u} value={u}>{u}</option>)}
                  </select>
                </label>
                <label className="fms-monthly-field">Tanggal dibutuhkan *
                  <input type="date" value={form.tanggalDibutuhkan} onChange={(e) => setForm({ ...form, tanggalDibutuhkan: e.target.value })} />
                </label>
                <label className="fms-monthly-field">Peminta
                  <input value={form.peminta} onChange={(e) => setForm({ ...form, peminta: e.target.value })} />
                </label>
                <label className="fms-monthly-field">Foto part (opsional)
                  <input type="file" accept="image/*" onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void compressPhoto(file).then((url) => setForm((f) => ({ ...f, fotoUrl: url })))
                      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
                  }} />
                </label>
              </div>
              {form.fotoUrl && <img className="fms-part-photo-preview" src={form.fotoUrl} alt="Foto part" />}
              <label className="fms-monthly-field fms-monthly-field-wide">Catatan
                <textarea rows={3} value={form.catatan} onChange={(e) => setForm({ ...form, catatan: e.target.value })} placeholder="Alasan kebutuhan, kondisi part lama, dll." />
              </label>
              <div className="fms-monthly-actions">
                <button type="button" className="primary" onClick={() => void submitForm()}>Simpan Permintaan</button>
                <button type="button" onClick={() => setFormOpen(false)}>Batal</button>
              </div>
            </section>
          )}

          <section className="fms-monthly-card" aria-label="Daftar permintaan part">
            <h3>Daftar Permintaan {periodeLabel()} ({shown.length}) · Total Estimasi RAB {fmtRupiah(shown.reduce((sum, i) => sum + i.jumlah * (i.hargaSatuan || 0), 0))}</h3>
            {shown.length === 0 && (
              <p className="fms-monthly-help">Belum ada permintaan pada {periodeLabel()}{statusFilter !== 'semua' ? ` berstatus ${statusFilter}` : ''}. {canWrite ? 'Klik ＋ Buat Permintaan untuk membuat yang pertama.' : ''}</p>
            )}
            <div className="fms-part-list">
              {shown.map((item) => {
                const mine = item.createdBy && userName && item.createdBy === userName;
                const canEdit = canWrite && (isAdmin || (mine && item.status === 'Menunggu Persetujuan'));
                const next = nextStatus(item.status);
                return (
                  <article key={item.id} className="fms-part-item">
                    {item.fotoUrl && <img className="fms-part-thumb" src={item.fotoUrl} alt={item.namaPart} loading="lazy" />}
                    <div className="fms-part-body">
                      <div className="fms-part-title">
                        <b>{item.namaPart}</b>
                        <span className={statusClass(item.status)}>{item.status}</span>
                        <span className={`fms-part-urgensi urg-${item.urgensi.toLowerCase()}`}>{item.urgensi}</span>
                      </div>
                      <div className="fms-monthly-help">
                        {item.nomor} · {item.jumlah} {item.satuan}
                        {item.hargaSatuan ? ` · ${fmtRupiah(item.hargaSatuan)}/${item.satuan} · Total ${fmtRupiah(item.jumlah * item.hargaSatuan)}` : ''}
                        {item.spesifikasi ? ` · ${item.spesifikasi}` : ''}
                        {item.alatRuangan ? ` · ${item.alatRuangan}` : ''}
                        <br />Dibutuhkan {fmtDateId(item.tanggalDibutuhkan)} · Peminta: {item.peminta || '-'}
                        {item.disetujuiOleh ? ` · Diproses oleh ${item.disetujuiOleh}` : ''}
                        {item.status === 'Ditolak' && item.alasanTolak ? <><br />Alasan ditolak: {item.alasanTolak}</> : null}
                        {item.catatan ? <><br />Catatan: {item.catatan}</> : null}
                      </div>
                      <div className="fms-monthly-actions">
                        {isAdmin && item.status === 'Menunggu Persetujuan' && (
                          <>
                            <button type="button" className="primary" onClick={() => void changeStatus(item, 'Disetujui')}>✓ Setujui</button>
                            <button type="button" onClick={() => void changeStatus(item, 'Ditolak')}>✕ Tolak</button>
                          </>
                        )}
                        {isAdmin && next && (
                          <button type="button" className="primary" onClick={() => void changeStatus(item, next)}>
                            Tandai {next}
                          </button>
                        )}
                        {canEdit && <button type="button" onClick={() => openForm(item)}>Edit</button>}
                        {canEdit && <button type="button" onClick={() => void removeItem(item)}>Hapus</button>}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
            <p className="fms-monthly-help">
              Data tersimpan di Spreadsheet FMS MHKN (sheet Permintaan_Part). Bila offline, permintaan masuk antrean
              perangkat ini dan terkirim otomatis saat koneksi kembali.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
};

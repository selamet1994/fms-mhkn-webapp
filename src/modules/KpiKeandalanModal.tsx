import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { callGas } from '../services/gasBridge';

/**
 * KPI Keandalan Alat Utilitas Gedung — metode sama persis dengan KPI
 * Keandalan biomedis di web IPM/PPM v2.1.1, bedanya alatnya utilitas gedung
 * (Genset, Chiller, AHU, dst) dan menunya di Utilitas & Energi.
 *
 * Alur dua tahap: catat jam mulai (status BERLANGSUNG, estimasi elapsed hidup
 * tiap menit + proyeksi keandalan), lalu tombol "Selesai Sekarang" mengisi
 * jam selesai. Log berlangsung TIDAK masuk angka final rekap/cetak.
 * Keandalan = (jam terjadwal - unplanned) / jam terjadwal; Planned
 * Maintenance dicatat tetapi tidak mengurangi keandalan. Target bawaan 98%.
 *
 * Data tersimpan di Spreadsheet backend (sheet KPI_Downtime_Logs +
 * KPI_Keandalan_Config di DB_Biomedis_SDM_SPO) lewat RPC. Cache lokal +
 * antrean mutasi offline di localStorage agar catatan tidak hilang saat
 * sinyal lemah; antrean dikirim ulang saat menu dibuka / kembali online.
 */

interface KpiLog {
  id: string;
  unitId: string;
  unitNama: string;
  tanggal: string;
  kategori: string;
  gejala: string;
  tindakan: string;
  jamMulai: string;
  tanggalSelesai: string;
  jamSelesai: string;
  durasiJam: number | null;
  status: string;
  penanganan: string;
  teknisi: string;
  contoh?: boolean;
  createdBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

interface KpiConfig {
  unitId: string;
  nama: string;
  merk: string;
  serial: string;
  ruangan: string;
  hariKerja: number;
  jamPerHari: number;
  target: number;
  removed?: boolean;
}

interface KpiDevice extends KpiConfig {
  bawaan: boolean;
}

interface KpiQueueItem {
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
  fmsAssets?: Array<Record<string, unknown>>;
  onClose?: () => void;
  page?: boolean;
}

const KATEGORI = ['Unplanned Downtime', 'Planned Maintenance'];
const PENANGANAN = ['Mandiri Teknisi FMS', 'Eskalasi Vendor', 'Kolaborasi Teknisi FMS & Vendor'];
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const BULAN_SINGKAT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const CACHE_KEY = 'fms_kpi_keandalan_cache_v1';
const QUEUE_KEY = 'fms_kpi_keandalan_queue_v1';

// Contoh bawaan alat utilitas gedung — admin bisa mengubah/menghapus/menambah.
const DEFAULT_DEVICES: KpiConfig[] = [
  { unitId: 'kpi-genset', nama: 'Genset', merk: '', serial: '', ruangan: 'Ruang Genset', hariKerja: 30, jamPerHari: 24, target: 98 },
  { unitId: 'kpi-chiller', nama: 'Chiller', merk: '', serial: '', ruangan: 'Ruang Chiller', hariKerja: 30, jamPerHari: 24, target: 98 },
  { unitId: 'kpi-ahu', nama: 'AHU', merk: '', serial: '', ruangan: '', hariKerja: 26, jamPerHari: 12, target: 98 },
  { unitId: 'kpi-boiler', nama: 'Boiler', merk: '', serial: '', ruangan: '', hariKerja: 26, jamPerHari: 12, target: 98 },
  { unitId: 'kpi-lift', nama: 'Lift', merk: '', serial: '', ruangan: '', hariKerja: 30, jamPerHari: 24, target: 98 },
  { unitId: 'kpi-ups', nama: 'UPS', merk: '', serial: '', ruangan: '', hariKerja: 30, jamPerHari: 24, target: 98 },
  { unitId: 'kpi-pompa-air', nama: 'Pompa Air', merk: '', serial: '', ruangan: '', hariKerja: 30, jamPerHari: 24, target: 98 },
  { unitId: 'kpi-stp-wtp', nama: 'STP/WTP', merk: '', serial: '', ruangan: '', hariKerja: 30, jamPerHari: 24, target: 98 },
  { unitId: 'kpi-panel-distribusi', nama: 'Panel Distribusi', merk: '', serial: '', ruangan: '', hariKerja: 30, jamPerHari: 24, target: 98 },
  { unitId: 'kpi-fire-alarm', nama: 'Fire Alarm', merk: '', serial: '', ruangan: '', hariKerja: 30, jamPerHari: 24, target: 98 },
];

function str(v: unknown): string {
  return v === null || v === undefined ? '' : String(v).trim();
}
function num(v: unknown, d: number): number {
  const n = Number(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : d;
}
function fmt(n: number, dec = 0): string {
  return Number(n || 0).toLocaleString('id-ID', { minimumFractionDigits: dec, maximumFractionDigits: dec });
}
function pct(n: number): string {
  return `${fmt(n, 2)}%`;
}
function todayWib(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  } catch {
    return new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
  }
}
function clockNow(): string {
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
  } catch {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
}
function fmtDateId(ymd: string): string {
  const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return ymd || '-';
  return `${Number(m[3])} ${BULAN[Number(m[2]) - 1]} ${m[1]}`;
}
function isOngoing(l: KpiLog): boolean {
  return l.status === 'berlangsung' || (!l.status && !l.jamSelesai);
}
// Jam dari Spreadsheet bisa datang sebagai 'HH:mm', 'HH:mm:ss', ISO datetime,
// atau pecahan hari (sel waktu Sheets). Normalisasi semuanya ke 'HH:mm'.
function normJam(jam: unknown): string {
  if (typeof jam === 'number' && jam >= 0 && jam < 1) {
    const totalMin = Math.round(jam * 24 * 60) % (24 * 60);
    return `${String(Math.floor(totalMin / 60)).padStart(2, '0')}:${String(totalMin % 60).padStart(2, '0')}`;
  }
  const t = String(jam || '').match(/(\d{1,2}):(\d{2})/);
  if (!t) return '';
  const h = Number(t[1]);
  const m = Number(t[2]);
  if (h > 23 || m > 59) return '';
  return `${String(h).padStart(2, '0')}:${t[2]}`;
}
function normLog(l: KpiLog): KpiLog {
  return { ...l, jamMulai: normJam(l.jamMulai), jamSelesai: normJam(l.jamSelesai) };
}
function dateTime(tanggal: string, jam: string): Date | null {
  const d = String(tanggal || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  const t = normJam(jam).match(/^(\d{2}):(\d{2})$/);
  if (!d || !t) return null;
  // Tanggal/jam KPI selalu WIB (Asia/Jakarta), apa pun zona waktu perangkat.
  return new Date(Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]) - 7, Number(t[2])));
}
function elapsedJam(l: Pick<KpiLog, 'tanggal' | 'jamMulai'>, nowMs: number): number {
  const start = dateTime(l.tanggal, l.jamMulai);
  if (!start) return 0;
  return Math.round((Math.max(0, nowMs - start.getTime()) / 3600000) * 100) / 100;
}
function elapsedText(l: Pick<KpiLog, 'tanggal' | 'jamMulai'>, nowMs: number): string {
  const jam = elapsedJam(l, nowMs);
  const totalMenit = Math.round(jam * 60);
  const h = Math.floor(totalMenit / 60);
  const m = totalMenit % 60;
  const teks = h > 0 ? `${h} jam${m ? ` ${m} menit` : ''}` : `${m} menit`;
  return `${teks} (${fmt(jam, 2)} jam)`;
}
function durasiFull(tanggalMulai: string, jamMulai: string, tanggalSelesai: string, jamSelesai: string): number {
  const a = dateTime(tanggalMulai, jamMulai);
  let b = dateTime(tanggalSelesai || tanggalMulai, jamSelesai);
  if (!a || !b) return 0;
  if (b < a && (!tanggalSelesai || tanggalSelesai === tanggalMulai)) b = new Date(b.getTime() + 86400000);
  return Math.round((Math.max(0, b.getTime() - a.getTime()) / 3600000) * 100) / 100;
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

function buildDevices(config: KpiConfig[]): KpiDevice[] {
  const byId = new Map<string, KpiConfig>();
  config.forEach((c) => byId.set(c.unitId, c));
  const out: KpiDevice[] = [];
  const seen = new Set<string>();
  DEFAULT_DEVICES.forEach((d) => {
    seen.add(d.unitId);
    const c = byId.get(d.unitId);
    if (c?.removed) return;
    out.push({ ...d, ...(c || {}), bawaan: true });
  });
  config.forEach((c) => {
    if (seen.has(c.unitId) || c.removed) return;
    out.push({ ...c, bawaan: false });
  });
  return out;
}

interface RecapRow extends KpiDevice {
  terjadwal: number;
  unplanned: number;
  planned: number;
  kejadian: number;
  berlangsung: number;
  estimasiUnplanned: number;
  estimasiPlanned: number;
  uptime: number;
  pct: number;
  status: string;
  proyeksiPct: number;
  proyeksiStatus: string;
}

function recap(logs: KpiLog[], devices: KpiDevice[], year: number, month: number, nowMs: number) {
  const key = `${year}-${String(month).padStart(2, '0')}`;
  const monthLogs = logs
    .filter((l) => String(l.tanggal || '').slice(0, 7) === key)
    .sort((a, b) => `${a.tanggal} ${a.jamMulai}`.localeCompare(`${b.tanggal} ${b.jamMulai}`));
  const finalLogs = monthLogs.filter((l) => !isOngoing(l));
  const ongoingLogs = monthLogs.filter(isOngoing);
  const durFinal = (l: KpiLog) => (l.durasiJam === null || l.durasiJam === undefined || !Number.isFinite(Number(l.durasiJam)) ? durasiFull(l.tanggal, l.jamMulai, l.tanggalSelesai, l.jamSelesai) : Number(l.durasiJam));
  const rows: RecapRow[] = devices.map((d) => {
    const mine = finalLogs.filter((l) => l.unitId === d.unitId);
    const mineOn = ongoingLogs.filter((l) => l.unitId === d.unitId);
    const unplanned = mine.filter((l) => l.kategori === 'Unplanned Downtime').reduce((a, l) => a + durFinal(l), 0);
    const planned = mine.filter((l) => l.kategori === 'Planned Maintenance').reduce((a, l) => a + durFinal(l), 0);
    const estimasiUnplanned = mineOn.filter((l) => l.kategori === 'Unplanned Downtime').reduce((a, l) => a + elapsedJam(l, nowMs), 0);
    const estimasiPlanned = mineOn.filter((l) => l.kategori === 'Planned Maintenance').reduce((a, l) => a + elapsedJam(l, nowMs), 0);
    const terjadwal = Math.round(d.hariKerja * d.jamPerHari * 100) / 100;
    const uptime = Math.round((terjadwal - unplanned) * 100) / 100;
    const p = terjadwal > 0 ? (uptime / terjadwal) * 100 : 0;
    const proyeksiPct = terjadwal > 0 ? ((terjadwal - unplanned - estimasiUnplanned) / terjadwal) * 100 : 0;
    return {
      ...d,
      terjadwal,
      unplanned: Math.round(unplanned * 100) / 100,
      planned: Math.round(planned * 100) / 100,
      kejadian: mine.length,
      berlangsung: mineOn.length,
      estimasiUnplanned: Math.round(estimasiUnplanned * 100) / 100,
      estimasiPlanned: Math.round(estimasiPlanned * 100) / 100,
      uptime,
      pct: p,
      status: p >= d.target ? 'TERCAPAI' : 'TIDAK TERCAPAI',
      proyeksiPct,
      proyeksiStatus: proyeksiPct >= d.target ? 'TERCAPAI' : 'TIDAK TERCAPAI',
    };
  });
  const tot = rows.reduce(
    (a, r) => ({
      terjadwal: a.terjadwal + r.terjadwal,
      unplanned: a.unplanned + r.unplanned,
      planned: a.planned + r.planned,
      kejadian: a.kejadian + r.kejadian,
      uptime: a.uptime + r.uptime,
      berlangsung: a.berlangsung + r.berlangsung,
      estimasiUnplanned: Math.round((a.estimasiUnplanned + r.estimasiUnplanned) * 100) / 100,
      estimasiPlanned: Math.round((a.estimasiPlanned + r.estimasiPlanned) * 100) / 100,
    }),
    { terjadwal: 0, unplanned: 0, planned: 0, kejadian: 0, uptime: 0, berlangsung: 0, estimasiUnplanned: 0, estimasiPlanned: 0 }
  );
  const totPct = tot.terjadwal > 0 ? (tot.uptime / tot.terjadwal) * 100 : 0;
  const totProyeksi = tot.terjadwal > 0 ? ((tot.uptime - tot.estimasiUnplanned) / tot.terjadwal) * 100 : 0;
  const target = tot.terjadwal > 0 ? Math.round((rows.reduce((a, r) => a + r.target * r.terjadwal, 0) / tot.terjadwal) * 10) / 10 : 98;
  return {
    rows,
    logs: monthLogs,
    finalLogs,
    ongoingLogs,
    total: {
      ...tot,
      pct: totPct,
      proyeksiPct: totProyeksi,
      target,
      status: totPct >= target ? 'TERCAPAI' : 'TIDAK TERCAPAI',
      proyeksiStatus: totProyeksi >= target ? 'TERCAPAI' : 'TIDAK TERCAPAI',
    },
  };
}


// Rekap 1 tahun penuh: jumlahkan rekap 12 bulan dari seluruh log backend.
// Bulan yang belum berjalan (tahun berjalan, bulan > bulan ini) ditandai dan
// tidak masuk total jam terjadwal tahunan agar persen tidak menggelembung.
function recapYear(logs: KpiLog[], devices: KpiDevice[], year: number, nowMs: number) {
  const today = todayWib();
  const curYear = Number(today.slice(0, 4));
  const curMonth = Number(today.slice(5, 7));
  const months = BULAN.map((nama, i) => {
    const r = recap(logs, devices, year, i + 1, nowMs);
    const berjalan = year < curYear || (year === curYear && i + 1 <= curMonth);
    return { bulan: i + 1, nama, berjalan, adaData: r.logs.length > 0, ...r };
  });
  const active = months.filter((m) => m.berjalan);
  const rows = devices.map((d) => {
    const per = active.map((m) => m.rows.find((r) => r.unitId === d.unitId)).filter(Boolean) as RecapRow[];
    const terjadwal = per.reduce((a, r) => a + r.terjadwal, 0);
    const unplanned = Math.round(per.reduce((a, r) => a + r.unplanned, 0) * 100) / 100;
    const planned = Math.round(per.reduce((a, r) => a + r.planned, 0) * 100) / 100;
    const kejadian = per.reduce((a, r) => a + r.kejadian, 0);
    const uptime = Math.round((terjadwal - unplanned) * 100) / 100;
    const p = terjadwal > 0 ? (uptime / terjadwal) * 100 : 0;
    return { ...d, terjadwal, unplanned, planned, kejadian, uptime, pct: p, status: p >= d.target ? 'TERCAPAI' : 'TIDAK TERCAPAI' };
  });
  const totTerjadwal = rows.reduce((a, r) => a + r.terjadwal, 0);
  const totUnplanned = Math.round(rows.reduce((a, r) => a + r.unplanned, 0) * 100) / 100;
  const totPlanned = Math.round(rows.reduce((a, r) => a + r.planned, 0) * 100) / 100;
  const totUptime = Math.round((totTerjadwal - totUnplanned) * 100) / 100;
  const totPct = totTerjadwal > 0 ? (totUptime / totTerjadwal) * 100 : 0;
  const target = totTerjadwal > 0 ? Math.round((rows.reduce((a, r) => a + r.target * r.terjadwal, 0) / totTerjadwal) * 10) / 10 : 98;
  const yearLogs = logs.filter((l) => String(l.tanggal || '').slice(0, 4) === String(year))
    .sort((a, b) => `${a.tanggal} ${a.jamMulai}`.localeCompare(`${b.tanggal} ${b.jamMulai}`));
  return {
    months, rows, logs: yearLogs,
    finalLogs: yearLogs.filter((l) => !isOngoing(l)),
    ongoingLogs: yearLogs.filter(isOngoing),
    bulanBerjalan: active.length,
    total: { terjadwal: totTerjadwal, unplanned: totUnplanned, planned: totPlanned,
      kejadian: rows.reduce((a, r) => a + r.kejadian, 0), uptime: totUptime, pct: totPct,
      target, status: totPct >= target ? 'TERCAPAI' : 'TIDAK TERCAPAI' },
  };
}

function readCache(): { logs: KpiLog[]; config: KpiConfig[] } {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { logs?: KpiLog[]; config?: KpiConfig[] };
      return { logs: Array.isArray(parsed.logs) ? parsed.logs.map(normLog) : [], config: Array.isArray(parsed.config) ? parsed.config : [] };
    }
  } catch {
    // abaikan cache rusak
  }
  return { logs: [], config: [] };
}
function readQueue(): KpiQueueItem[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    const parsed = raw ? (JSON.parse(raw) as KpiQueueItem[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

interface LogForm {
  id: string;
  status: string;
  tanggal: string;
  unitId: string;
  kategori: string;
  gejala: string;
  tindakan: string;
  jamMulai: string;
  tanggalSelesai: string;
  jamSelesai: string;
  penanganan: string;
  teknisi: string;
  contoh?: boolean;
}

export const KpiKeandalanModal: React.FC<Props> = ({ open, isAdmin = false, canWrite = false, userName = '', fmsAssets = [], onClose, page = false }) => {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [mode, setMode] = useState<'bulan' | 'tahun'>('bulan');
  const [logs, setLogs] = useState<KpiLog[]>(() => readCache().logs);
  const [config, setConfig] = useState<KpiConfig[]>(() => readCache().config);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [queue, setQueue] = useState<KpiQueueItem[]>(() => readQueue());
  const [form, setForm] = useState<LogForm | null>(null);
  const [finish, setFinish] = useState<{ log: KpiLog; tanggal: string; jam: string; penanganan: string; teknisi: string } | null>(null);
  const [undoLog, setUndoLog] = useState<KpiLog | null>(null);
  const [unitFilter, setUnitFilter] = useState('semua');
  const [catFilter, setCatFilter] = useState('semua');
  const [addAssetCode, setAddAssetCode] = useState('');
  const [assetSearch, setAssetSearch] = useState('');
  const [utilityOnly, setUtilityOnly] = useState(true);
  const [manual, setManual] = useState({ nama: '', merk: '', serial: '', ruangan: '', hariKerja: '26', jamPerHari: '12', target: '98' });
  const [cfgDraft, setCfgDraft] = useState<Record<string, { hariKerja: string; jamPerHari: string; target: string }>>({});
  const [nowMs, setNowMs] = useState(Date.now());
  const replaying = useRef(false);

  const devices = useMemo(() => buildDevices(config), [config]);
  const rec = useMemo(() => recap(logs, devices, year, month, nowMs), [logs, devices, year, month, nowMs]);
  const recYear = useMemo(() => recapYear(logs, devices, year, nowMs), [logs, devices, year, nowMs]);
  const ongoingAll = useMemo(
    () => logs.filter(isOngoing).sort((a, b) => `${a.tanggal} ${a.jamMulai}`.localeCompare(`${b.tanggal} ${b.jamMulai}`)),
    [logs]
  );

  // Estimasi elapsed hidup: perbarui tiap menit selama ada downtime berlangsung.
  useEffect(() => {
    if (!open || (ongoingAll.length === 0 && !form && !finish)) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, [open, ongoingAll.length, form, finish]);

  useEffect(() => {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ logs, config }));
    } catch {
      // cache penuh: abaikan
    }
  }, [logs, config]);

  useEffect(() => {
    try {
      localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
    } catch {
      // abaikan
    }
  }, [queue]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await callGas<{ ok: boolean; logs: KpiLog[]; config: KpiConfig[] }>('getKpiKeandalanData');
      if (res?.ok) {
        setLogs(Array.isArray(res.logs) ? res.logs.map(normLog) : []);
        setNowMs(Date.now());
        setConfig(Array.isArray(res.config) ? res.config : []);
        setError('');
      }
    } catch (e) {
      setError(`Data KPI belum bisa ditarik dari Spreadsheet (${e instanceof Error ? e.message : String(e)}). Menampilkan cache lokal perangkat ini.`);
    } finally {
      setLoading(false);
    }
  }, []);

  const replayQueue = useCallback(async () => {
    if (replaying.current) return;
    const items = readQueue();
    if (!items.length || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
    replaying.current = true;
    try {
      const remaining: KpiQueueItem[] = [];
      for (const item of items) {
        try {
          await callGas(item.fn, ...item.args);
        } catch {
          remaining.push(item);
        }
      }
      setQueue((cur) => [...remaining, ...cur.filter((q) => !items.some((i) => i.id === q.id))]);
      if (remaining.length < items.length) {
        setNotice(`${items.length - remaining.length} catatan antrean offline berhasil tersinkron ke Spreadsheet.`);
        await load();
      }
    } finally {
      replaying.current = false;
    }
  }, [load]);

  useEffect(() => {
    if (!open) return;
    if (!page) document.body.classList.add('fms-monthly-open');
    void (async () => {
      await replayQueue();
      await load();
    })();
    const onOnline = () => void replayQueue();
    window.addEventListener('online', onOnline);
    return () => {
      document.body.classList.remove('fms-monthly-open');
      window.removeEventListener('online', onOnline);
    };
  }, [open, page, load, replayQueue]);

  if (!open) return null;

  const enqueue = (fn: string, args: unknown[], label: string) => {
    setQueue((q) => [...q, { id: `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, fn, args, label, createdAt: Date.now() }]);
  };

  const mutate = async (fn: string, args: unknown[], label: string): Promise<boolean> => {
    try {
      await callGas(fn, ...args);
      return true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // Penolakan permanen (role/validasi) tidak akan berhasil dikirim ulang:
      // jangan masuk antrean, segarkan data dari server agar tampilan jujur.
      if (/akses ditolak|tidak valid|wajib diisi|harus|hanya admin|tamu|kedaluwarsa|tidak ditemukan/i.test(msg)) {
        setError(`Ditolak server: ${msg} Perubahan tidak tersimpan; data disegarkan dari Spreadsheet.`);
        void load();
        return false;
      }
      enqueue(fn, args, label);
      setNotice(`Belum tersinkron (${e instanceof Error ? e.message : String(e)}). ${label} disimpan di antrean offline perangkat ini dan dikirim ulang otomatis saat koneksi kembali.`);
      return false;
    }
  };

  const deviceName = (unitId: string) => devices.find((d) => d.unitId === unitId)?.nama || unitId;

  const openLogForm = (log?: KpiLog) => {
    const today = todayWib();
    setForm({
      id: log?.id || '',
      status: log ? (isOngoing(log) ? 'berlangsung' : 'selesai') : 'berlangsung',
      tanggal: log?.tanggal || today,
      unitId: log?.unitId || devices[0]?.unitId || '',
      kategori: log?.kategori || KATEGORI[0],
      gejala: log?.gejala || '',
      tindakan: log?.tindakan || '',
      jamMulai: log?.jamMulai || clockNow(),
      tanggalSelesai: log?.tanggalSelesai || log?.tanggal || today,
      jamSelesai: log?.jamSelesai || clockNow(),
      penanganan: log?.penanganan || PENANGANAN[0],
      teknisi: log?.teknisi || '',
      contoh: log?.contoh,
    });
    setError('');
  };

  const saveLog = async () => {
    if (!form) return;
    const dev = devices.find((d) => d.unitId === form.unitId);
    if (!dev) return setError('Pilih alat utilitas gedung dulu.');
    if (!form.tanggal) return setError('Tanggal mulai wajib diisi.');
    if (!form.gejala.trim()) return setError('Gejala / kode error wajib diisi.');
    if (!form.jamMulai) return setError('Jam mulai berhenti wajib diisi.');
    const ongoing = form.status === 'berlangsung';
    if (!ongoing && !form.jamSelesai) return setError('Jam kembali normal wajib diisi untuk status Sudah normal.');
    if (!ongoing && !form.teknisi.trim()) return setError('Nama teknisi / vendor wajib diisi.');
    if (!ongoing && form.tanggalSelesai && form.tanggalSelesai < form.tanggal) return setError('Tanggal kembali normal tidak boleh sebelum tanggal mulai.');
    if (ongoing && form.tanggal > todayWib()) return setError('Tanggal mulai downtime berlangsung tidak boleh di masa depan.');
    const id = form.id || `dt${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    const payload: KpiLog = {
      id,
      unitId: dev.unitId,
      unitNama: dev.nama,
      tanggal: form.tanggal,
      kategori: form.kategori,
      gejala: form.gejala.trim(),
      tindakan: form.tindakan.trim(),
      jamMulai: form.jamMulai,
      tanggalSelesai: ongoing ? '' : form.tanggalSelesai || form.tanggal,
      jamSelesai: ongoing ? '' : form.jamSelesai,
      durasiJam: ongoing ? null : durasiFull(form.tanggal, form.jamMulai, form.tanggalSelesai || form.tanggal, form.jamSelesai),
      status: form.status,
      penanganan: form.penanganan,
      teknisi: form.teknisi.trim(),
      contoh: form.contoh,
      updatedAt: new Date().toISOString(),
    };
    setLogs((prev) => {
      const i = prev.findIndex((l) => l.id === id);
      if (i >= 0) {
        const next = [...prev];
        next[i] = { ...prev[i], ...payload };
        return next;
      }
      return [...prev, payload];
    });
    setUndoLog(null);
    setForm(null);
    const synced = await mutate('saveKpiDowntimeLog', [payload], `Log downtime ${dev.nama}`);
    if (synced) {
      setNotice(
        ongoing
          ? `⏳ Downtime ${dev.nama} BERLANGSUNG tersimpan — mulai ${fmtDateId(payload.tanggal)} ${payload.jamMulai}, ESTIMASI berjalan ${elapsedText(payload, Date.now())}. Tekan "Alat Sudah Normal — Selesai Sekarang" setelah alat pulih.`
          : `Log downtime ${dev.nama} tersimpan (${fmt(payload.durasiJam || 0, 2)} jam, ${payload.kategori}).`
      );
      void load();
    }
  };

  const saveFinish = async () => {
    if (!finish) return;
    if (!finish.tanggal || !finish.jam) return setError('Tanggal dan jam kembali normal wajib diisi.');
    if (!finish.teknisi.trim()) return setError('Nama teknisi / vendor wajib diisi.');
    if (finish.tanggal < finish.log.tanggal) return setError('Tanggal kembali normal tidak boleh sebelum tanggal mulai.');
    const durasi = durasiFull(finish.log.tanggal, finish.log.jamMulai, finish.tanggal, finish.jam);
    const payload: KpiLog = {
      ...finish.log,
      status: 'selesai',
      tanggalSelesai: finish.tanggal,
      jamSelesai: finish.jam,
      durasiJam: durasi,
      penanganan: finish.penanganan,
      teknisi: finish.teknisi.trim(),
      updatedAt: new Date().toISOString(),
    };
    setLogs((prev) => prev.map((l) => (l.id === payload.id ? payload : l)));
    setFinish(null);
    const synced = await mutate('saveKpiDowntimeLog', [payload], `Penyelesaian downtime ${payload.unitNama}`);
    if (synced) {
      setNotice(`✔ ${payload.unitNama} sudah normal — durasi final ${fmt(durasi, 2)} jam tersimpan dan masuk rekap KPI.`);
      void load();
    }
  };

  const deleteLog = async (log: KpiLog) => {
    const label = `${log.unitNama || deviceName(log.unitId)} · ${fmtDateId(log.tanggal)} · ${log.kategori} · ${
      isOngoing(log) ? `BERLANGSUNG, ESTIMASI ${elapsedText(log, nowMs)}` : `${fmt(log.durasiJam || 0, 2)} jam`
    }`;
    if (!window.confirm(`Hapus catatan downtime ini? ${label}. Catatan hilang dari rekap KPI setelah sinkron. Masih ada tombol Urungkan sesaat setelah terhapus.`)) return;
    setUndoLog(log);
    setLogs((prev) => prev.filter((l) => l.id !== log.id));
    const synced = await mutate('deleteKpiDowntimeLog', [log.id], `Penghapusan log ${log.unitNama}`);
    if (synced) setNotice('Catatan downtime terhapus. Tekan Urungkan bila salah hapus.');
  };

  const undoDelete = async () => {
    if (!undoLog) return;
    const log = undoLog;
    setUndoLog(null);
    setLogs((prev) => (prev.some((l) => l.id === log.id) ? prev : [...prev, log]));
    const synced = await mutate('saveKpiDowntimeLog', [log], `Pemulihan log ${log.unitNama}`);
    if (synced) setNotice('Penghapusan dibatalkan — catatan downtime kembali.');
  };

  const saveConfig = async (cfg: KpiConfig) => {
    setConfig((prev) => {
      const i = prev.findIndex((c) => c.unitId === cfg.unitId);
      if (i >= 0) {
        const next = [...prev];
        next[i] = cfg;
        return next;
      }
      return [...prev, cfg];
    });
    setCfgDraft((prev) => { const next = { ...prev }; delete next[cfg.unitId]; return next; });
    const synced = await mutate('saveKpiDeviceConfig', [cfg], `Pengaturan alat ${cfg.nama}`);
    if (synced) setNotice(`Pengaturan ${cfg.nama} tersimpan dan tersinkron.`);
  };

  const saveDeviceSettings = (d: KpiDevice) => {
    const draft = cfgDraft[d.unitId] || { hariKerja: String(d.hariKerja), jamPerHari: String(d.jamPerHari), target: String(d.target) };
    const hariKerja = num(draft.hariKerja, 0);
    const jamPerHari = num(draft.jamPerHari, 0);
    const target = num(draft.target, 0);
    if (hariKerja < 1 || hariKerja > 31 || jamPerHari <= 0 || jamPerHari > 24 || target <= 0 || target > 100) {
      setError('Periksa lagi: hari kerja 1–31, jam operasional 1–24, target 1–100%.');
      return;
    }
    void saveConfig({ unitId: d.unitId, nama: d.nama, merk: d.merk, serial: d.serial, ruangan: d.ruangan, hariKerja, jamPerHari, target, removed: false });
  };

  const removeDevice = (d: KpiDevice) => {
    if (!window.confirm(`Hapus ${d.nama} dari daftar pantau KPI Keandalan? Log downtime alat ini tetap tersimpan, tetapi alatnya tidak lagi tampil di rekap sampai ditambahkan lagi oleh admin.`)) return;
    void saveConfig({ unitId: d.unitId, nama: d.nama, merk: d.merk, serial: d.serial, ruangan: d.ruangan, hariKerja: d.hariKerja, jamPerHari: d.jamPerHari, target: d.target, removed: true });
  };

  // Sumber alat: data Inventaris FMS yang sudah ada di web (tanpa duplikasi master
  // inventaris; konfigurasi KPI hanya menyimpan referensi id/kode inventaris + snapshot
  // nama/merk/serial/ruangan untuk laporan).
  const UTILITY_RE = /(genset|chiller|ahu|fcu|boiler|lift|elevator|ups|pompa|stp|wtp|panel|fire|hvac|elektrikal|mep|plumbing|utilitas|trafo|kompresor|cooling|tower|water|air bersih|air kotor|gas medis|vakum|vacuum)/i;
  const allAssetOptions = fmsAssets
    .map((a) => ({
      code: str(a.id) || str(a.kodeAset) || (a.no ? `FMS-${a.no}` : ''),
      nama: str(a.namaItem),
      merk: [str(a.merk), str(a.typeSpec)].filter(Boolean).join(' '),
      serial: str(a.serialNumber),
      ruangan: str(a.lokasi),
      kategori: str(a.kategori),
    }))
    .filter((a, i, arr) => a.code && a.nama && arr.findIndex((x) => x.code === a.code) === i && !devices.some((d) => d.unitId === `kpi-asset-${a.code}`))
    .sort((a, b) => a.nama.localeCompare(b.nama));
  const assetQuery = assetSearch.trim().toLowerCase();
  const assetOptions = allAssetOptions.filter((a) => {
    const hay = `${a.nama} ${a.kategori} ${a.merk} ${a.serial} ${a.ruangan}`.toLowerCase();
    if (assetQuery) return hay.includes(assetQuery);
    return !utilityOnly || UTILITY_RE.test(hay);
  });

  const addFromAsset = () => {
    const a = assetOptions.find((x) => x.code === addAssetCode);
    if (!a) return setError('Pilih inventaris FMS dulu sebelum menambahkannya ke daftar pantau.');
    void saveConfig({ unitId: `kpi-asset-${a.code}`, nama: a.nama, merk: a.merk, serial: a.serial, ruangan: a.ruangan, hariKerja: 26, jamPerHari: 12, target: 98, removed: false });
    setAddAssetCode('');
  };

  const addManualDevice = () => {
    const nama = manual.nama.trim();
    if (!nama) return setError('Isi nama alat utilitas gedung dulu.');
    const hariKerja = num(manual.hariKerja, 0);
    const jamPerHari = num(manual.jamPerHari, 0);
    const target = num(manual.target, 0);
    if (hariKerja < 1 || hariKerja > 31 || jamPerHari <= 0 || jamPerHari > 24 || target <= 0 || target > 100) {
      setError('Periksa lagi: hari kerja 1–31, jam operasional 1–24, target 1–100%.');
      return;
    }
    if (devices.some((d) => d.nama.trim().toLowerCase() === nama.toLowerCase())) return setError(`Alat "${nama}" sudah ada di daftar pantau. Gunakan nama pembeda, mis. "${nama} 2".`);
    const slug = nama.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'alat';
    void saveConfig({
      unitId: `kpi-manual-${slug}-${Date.now().toString(36)}`,
      nama,
      merk: manual.merk.trim(),
      serial: manual.serial.trim(),
      ruangan: manual.ruangan.trim(),
      hariKerja,
      jamPerHari,
      target,
      removed: false,
    });
    setManual({ nama: '', merk: '', serial: '', ruangan: '', hariKerja: '26', jamPerHari: '12', target: '98' });
  };

  const printA4 = () => {
    // Jendela cetak mandiri: CSS print halaman utama (layout legacy + sidebar)
    // terbukti bisa menghasilkan pratinjau kosong di sebagian browser/PC.
    // Dokumen cetak dibangun langsung dari data rekap+log yang sedang tampil.
    const totP = rec.total;
    const rowsHtml = rec.rows.map((r, i) => `<tr><td>${i + 1}</td><td><b>${escHtml(r.nama)}</b>${r.ruangan ? `<br>${escHtml(r.ruangan)}` : ''}</td><td>${escHtml(r.merk || '-')}${r.serial ? `<br>${escHtml(r.serial)}` : ''}</td><td>${fmt(r.hariKerja)}</td><td>${fmt(r.jamPerHari)}</td><td>${fmt(r.terjadwal, 2)}</td><td>${fmt(r.unplanned, 2)}</td><td>${fmt(r.planned, 2)}</td><td>${r.kejadian}</td><td>${fmt(r.uptime, 2)}</td><td><b>${pct(r.pct)}</b></td><td>${fmt(r.target, 1)}%</td><td><b>${r.status}</b></td></tr>`).join('');
    const logsHtml = rec.logs.length ? rec.logs.map((l, i) => {
      const on = isOngoing(l);
      return `<tr><td>${i + 1}</td><td>${escHtml(fmtDateId(l.tanggal))}</td><td><b>${escHtml(l.unitNama || deviceName(l.unitId))}</b></td><td>${escHtml(l.kategori)}${on ? '<br><b>BERLANGSUNG (estimasi)</b>' : ''}</td><td>${escHtml(l.gejala || '-')}</td><td>${escHtml(l.tindakan || '-')}</td><td>${escHtml(l.jamMulai || '-')}</td><td>${on ? '<b>BERLANGSUNG</b>' : `${escHtml(l.jamSelesai || '-')}${l.tanggalSelesai && l.tanggalSelesai !== l.tanggal ? `<br>${escHtml(fmtDateId(l.tanggalSelesai))}` : ''}`}</td><td>${on ? `ESTIMASI ${fmt(elapsedJam(l, nowMs), 2)}` : fmt(l.durasiJam || 0, 2)}</td><td>${escHtml(l.penanganan || '-')}</td><td>${escHtml(l.teknisi || '-')}</td></tr>`;
    }).join('') : '<tr><td colspan="11">Tidak ada catatan downtime pada periode ini.</td></tr>';
    const html = `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><title>Rekap KPI Keandalan Utilitas Gedung ${BULAN[month - 1]} ${year}</title><style>
      @page{size:A4 landscape;margin:12mm}
      body{font-family:Calibri,Arial,sans-serif;color:#0f172a;font-size:10.5pt;margin:0}
      h1{font-size:16pt;margin:0 0 4px}h2{font-size:12.5pt;margin:16px 0 6px}
      table{width:100%;border-collapse:collapse;margin:8px 0;font-size:9pt}
      th,td{border:1px solid #cbd5e1;padding:5px 6px;text-align:left;vertical-align:top}
      th{background:#ecfdf5}
    </style></head><body>
      <h1>Rekapitulasi Persentase Keandalan Alat Utilitas Gedung (KPI ${year})</h1>
      <p>Mayapada Hospital Kuningan · Periode ${BULAN[month - 1]} ${year} · Target minimal keandalan (uptime) ${fmt(totP.target, 1)}%<br>Dicetak: ${escHtml(fmtDateId(todayWib()))} oleh ${escHtml(userName || '-')}</p>
      <p>Keandalan rata-rata unit RS periode <b>${BULAN[month - 1]} ${year}</b>: <b>${pct(totP.pct)}</b> — status <b>${totP.status}</b> terhadap target ${fmt(totP.target, 1)}%. Total unplanned downtime <b>${fmt(totP.unplanned, 2)} jam</b> dari ${fmt(totP.terjadwal, 2)} jam terjadwal; planned maintenance ${fmt(totP.planned, 2)} jam tidak mengurangi keandalan.${rec.ongoingLogs.length > 0 ? ` ${rec.ongoingLogs.length} downtime masih BERLANGSUNG (ESTIMASI unplanned +${fmt(totP.estimasiUnplanned, 2)} jam) dan belum dihitung di angka final; bila selesai sekarang keandalan rata-rata menjadi ${pct(totP.proyeksiPct)} (${totP.proyeksiStatus}).` : ''}</p>
      <h2>1. Rekap keandalan per alat</h2>
      <table><thead><tr><th>No</th><th>Nama Alat</th><th>Merk / Tipe &amp; No. Seri</th><th>Hari Kerja / Bulan</th><th>Jam Operasional / Hari</th><th>Total Jam Terjadwal</th><th>Unplanned (Jam)</th><th>Planned (Jam)</th><th>Kejadian</th><th>Uptime (Jam)</th><th>Keandalan</th><th>Target</th><th>Status KPI</th></tr></thead>
      <tbody>${rowsHtml}<tr><td></td><td colspan="4"><b>TOTAL / RATA-RATA UNIT RS</b></td><td><b>${fmt(totP.terjadwal, 2)}</b></td><td><b>${fmt(totP.unplanned, 2)}</b></td><td><b>${fmt(totP.planned, 2)}</b></td><td><b>${totP.kejadian}</b></td><td><b>${fmt(totP.uptime, 2)}</b></td><td><b>${pct(totP.pct)}</b></td><td>${fmt(totP.target, 1)}%</td><td><b>${totP.status}</b></td></tr></tbody></table>
      <h2>2. Log downtime harian ${BULAN[month - 1]} ${year}</h2>
      <table><thead><tr><th>No</th><th>Tanggal</th><th>Nama Alat</th><th>Kategori</th><th>Gejala / Kode Error</th><th>Tindakan Awal</th><th>Mulai</th><th>Normal</th><th>Durasi (Jam)</th><th>Penanganan Akhir</th><th>Teknisi / Vendor</th></tr></thead><tbody>${logsHtml}</tbody></table>
      <p><b>Catatan perhitungan:</b> Keandalan (Uptime %) = (Total Jam Terjadwal − Total Unplanned Downtime) / Total Jam Terjadwal × 100%. Planned Maintenance tetap dicatat di logbook tetapi tidak mengurangi persentase keandalan. Durasi lintas tengah malam dihitung sampai hari berikutnya. Catatan <b>BERLANGSUNG (estimasi)</b> belum masuk total final dan baru masuk rekap setelah jam selesai diisi.</p>
      <h2>Pengesahan laporan</h2>
      <table><tbody><tr><td>Penanggung jawab Utilitas Gedung<br><br><br>( ______________________ )</td><td>Mengetahui — Kepala Unit FMS<br><br><br>Selamet Efendi<br>Kepala Unit FMS</td></tr></tbody></table>
      <p><b>Sumber data:</b> log downtime KPI Keandalan pada Spreadsheet FMS MHKN.</p>
    </body></html>`;
    const win = window.open('', '_blank');
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
      win.focus();
      window.setTimeout(() => win.print(), 250);
      return;
    }
    // Popup diblokir browser: fallback cetak halaman ini.
    document.body.classList.add('fms-printing-kpi');
    const cleanup = () => document.body.classList.remove('fms-printing-kpi');
    window.addEventListener('afterprint', cleanup, { once: true });
    window.setTimeout(() => window.print(), 60);
    setNotice('Jendela cetak diblokir browser, memakai cetak halaman ini. Izinkan pop-up untuk fmsmhkn.my.id agar Cetak Rekap A4 tampil penuh.');
  };

  const excelTable = (title: string, headers: string[], rows: Array<Array<string | number>>) =>
    `<h2>${escHtml(title)}</h2><table><thead><tr>${headers.map((h) => `<th>${escHtml(h)}</th>`).join('')}</tr></thead><tbody>${rows
      .map((r) => `<tr>${r.map((c) => `<td>${escHtml(c)}</td>`).join('')}</tr>`)
      .join('')}</tbody></table>`;

  const downloadExcel = () => {
  
  const tot = rec.total;
    const title = `Rekap KPI Keandalan Alat Utilitas Gedung ${BULAN[month - 1]} ${year}`;
    const body =
      `<h1>${escHtml(title)}</h1><p><b>Mayapada Hospital Kuningan</b> — FMS / Utilitas Gedung<br>Periode ${BULAN[month - 1]} ${year}` +
      `<br>Dicetak: ${escHtml(fmtDateId(todayWib()))} oleh ${escHtml(userName || '-')}` +
      `<br>Sumber: log downtime KPI Keandalan pada Spreadsheet FMS MHKN.</p>` +
      excelTable(
        `Rekapitulasi Persentase Keandalan Alat Utilitas Gedung — ${BULAN[month - 1]} ${year}`,
        ['No', 'Nama Alat', 'Merk / Tipe & No. Seri', 'Ruangan', 'Hari Kerja / Bulan', 'Jam Operasional / Hari', 'Total Jam Terjadwal (Jam)', 'Total Unplanned Downtime (Jam)', 'Planned Maintenance (Jam)', 'Jumlah Kejadian', 'Total Jam Siap Pakai / Uptime (Jam)', 'Persentase Keandalan (%)', 'Target KPI (%)', 'Status KPI'],
        rec.rows
          .map((r, i) => [i + 1, r.nama, `${r.merk} / ${r.serial}`, r.ruangan, r.hariKerja, r.jamPerHari, fmt(r.terjadwal, 2), fmt(r.unplanned, 2), fmt(r.planned, 2), r.kejadian, fmt(r.uptime, 2), pct(r.pct), `${fmt(r.target, 1)}%`, r.status])
          .concat([['', 'TOTAL / RATA-RATA UNIT RS', '', '', '', '', fmt(tot.terjadwal, 2), fmt(tot.unplanned, 2), fmt(tot.planned, 2), tot.kejadian, fmt(tot.uptime, 2), pct(tot.pct), `${fmt(tot.target, 1)}%`, tot.status]])
      ) +
      excelTable(
        `Log Downtime Harian — ${BULAN[month - 1]} ${year}`,
        ['No', 'Tanggal', 'Nama Alat', 'Kategori Kejadian', 'Status', 'Gejala / Kode Error', 'Tindakan Awal Teknisi FMS', 'Jam Mulai Berhenti', 'Tanggal Kembali Normal', 'Jam Kembali Normal', 'Durasi Downtime (Jam)', 'Penanganan Akhir', 'Nama Teknisi / Vendor'],
        rec.logs.map((l, i) => {
          const on = isOngoing(l);
          return [i + 1, fmtDateId(l.tanggal), l.unitNama || deviceName(l.unitId), l.kategori, on ? 'BERLANGSUNG (estimasi)' : 'Selesai', l.gejala || '', l.tindakan || '', l.jamMulai || '', on ? 'BERLANGSUNG' : fmtDateId(l.tanggalSelesai || l.tanggal), on ? 'BERLANGSUNG' : l.jamSelesai || '', on ? `ESTIMASI ${fmt(elapsedJam(l, nowMs), 2)}` : fmt(l.durasiJam || 0, 2), l.penanganan || '', l.teknisi || ''];
        })
      ) +
      '<p>Catatan: Keandalan = (Jam Terjadwal - Unplanned Downtime) / Jam Terjadwal x 100%. Planned Maintenance tidak mengurangi keandalan. Log BERLANGSUNG (estimasi) belum masuk angka final.</p>';
    const html = `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><title>${escHtml(title)}</title><style>body{font-family:Arial,Helvetica,sans-serif}table{border-collapse:collapse}th,td{border:1px solid #999;padding:4px 6px}</style></head><body>${body}</body></html>`;
    downloadFile(`KPI-Keandalan-Utilitas-Gedung-MHKN-${BULAN[month - 1]}-${year}.xls`, html, 'application/vnd.ms-excel;charset=utf-8');
    setNotice('File Excel KPI Keandalan diunduh.');
  };

  const downloadCsv = () => {
    const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""').replace(/^([=+\-@\t\r])/, "'$1")}"`;
    const rows: string[][] = [['No', 'Tanggal', 'Nama Alat', 'Kategori Kejadian', 'Status', 'Gejala / Kode Error', 'Tindakan Awal Teknisi FMS', 'Jam Mulai Berhenti', 'Tanggal Kembali Normal', 'Jam Kembali Normal', 'Durasi Downtime (Jam)', 'Penanganan Akhir', 'Nama Teknisi / Vendor']];
    rec.logs.forEach((l, i) => {
      const on = isOngoing(l);
      rows.push([
        String(i + 1), l.tanggal, l.unitNama || deviceName(l.unitId), l.kategori, on ? 'BERLANGSUNG (estimasi)' : 'Selesai',
        l.gejala || '', l.tindakan || '', l.jamMulai || '', on ? 'BERLANGSUNG' : l.tanggalSelesai || l.tanggal,
        on ? 'BERLANGSUNG' : l.jamSelesai || '',
        on ? `ESTIMASI ${String(elapsedJam(l, nowMs)).replace('.', ',')}` : String(l.durasiJam ?? '').replace('.', ','),
        l.penanganan || '', l.teknisi || '',
      ]);
    });
    downloadFile(`Log-Downtime-KPI-Keandalan-Utilitas-MHKN-${BULAN[month - 1]}-${year}.csv`, `﻿${rows.map((r) => r.map(q).join(';')).join('\r\n')}`, 'text/csv;charset=utf-8');
    setNotice(`CSV log downtime diunduh (${rec.logs.length} catatan).`);
  };

  const ambilDataSetahun = async () => {
    setMode('tahun');
    await load();
    setNotice(`Data KPI 1 tahun ${year} diambil dari Spreadsheet (seluruh log tahun ${year}).`);
  };

  const printYearA4 = () => {
    const t = recYear.total;
    const rowsHtml = recYear.rows.map((r, i) => `<tr><td>${i + 1}</td><td><b>${escHtml(r.nama)}</b>${r.ruangan ? `<br>${escHtml(r.ruangan)}` : ''}</td><td>${escHtml(r.merk || '-')}${r.serial ? `<br>${escHtml(r.serial)}` : ''}</td><td>${fmt(r.hariKerja)} x ${fmt(r.jamPerHari)}</td><td>${fmt(r.terjadwal, 2)}</td><td>${fmt(r.unplanned, 2)}</td><td>${fmt(r.planned, 2)}</td><td>${r.kejadian}</td><td>${fmt(r.uptime, 2)}</td><td><b>${pct(r.pct)}</b></td><td>${fmt(r.target, 1)}%</td><td><b>${r.status}</b></td></tr>`).join('');
    const monthsHtml = recYear.months.map((m) => m.berjalan
      ? `<tr><td>${escHtml(m.nama)} ${year}</td><td>${fmt(m.total.terjadwal, 2)}</td><td>${fmt(m.total.unplanned, 2)}</td><td>${fmt(m.total.planned, 2)}</td><td>${m.total.kejadian}</td><td>${fmt(m.total.uptime, 2)}</td><td><b>${pct(m.total.pct)}</b></td><td>${m.adaData ? '' : 'Tidak ada catatan downtime'}</td></tr>`
      : `<tr><td>${escHtml(m.nama)} ${year}</td><td colspan="6">Belum berjalan — tidak masuk total tahunan</td><td></td></tr>`).join('');
    const logsHtml = recYear.logs.length ? recYear.logs.map((l, i) => {
      const on = isOngoing(l);
      return `<tr><td>${i + 1}</td><td>${escHtml(fmtDateId(l.tanggal))}</td><td><b>${escHtml(l.unitNama || deviceName(l.unitId))}</b></td><td>${escHtml(l.kategori)}${on ? '<br><b>BERLANGSUNG (estimasi)</b>' : ''}</td><td>${escHtml(l.gejala || '-')}</td><td>${escHtml(l.tindakan || '-')}</td><td>${escHtml(l.jamMulai || '-')}</td><td>${on ? '<b>BERLANGSUNG</b>' : escHtml(l.jamSelesai || '-')}</td><td>${on ? `ESTIMASI ${fmt(elapsedJam(l, nowMs), 2)}` : fmt(l.durasiJam || 0, 2)}</td><td>${escHtml(l.penanganan || '-')}</td><td>${escHtml(l.teknisi || '-')}</td></tr>`;
    }).join('') : `<tr><td colspan="11">Tidak ada catatan downtime sepanjang tahun ${year}.</td></tr>`;
    const html = `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><title>Rekap KPI Keandalan Utilitas Gedung Tahun ${year}</title><style>@page{size:A4 landscape;margin:12mm}body{font-family:Calibri,Arial,sans-serif;color:#0f172a;font-size:10.5pt;margin:0}h1{font-size:16pt;margin:0 0 4px}h2{font-size:12.5pt;margin:16px 0 6px}table{width:100%;border-collapse:collapse;margin:8px 0;font-size:9pt}th,td{border:1px solid #cbd5e1;padding:5px 6px;text-align:left;vertical-align:top}th{background:#ecfdf5}</style></head><body>
      <h1>Rekapitulasi Persentase Keandalan Alat Utilitas Gedung — Tahun ${year}</h1>
      <p>Mayapada Hospital Kuningan · Periode 1 tahun ${year} (${recYear.bulanBerjalan} bulan berjalan) · Target minimal keandalan ${fmt(t.target, 1)}%<br>Dicetak: ${escHtml(fmtDateId(todayWib()))} oleh ${escHtml(userName || '-')}</p>
      <p>Keandalan rata-rata unit RS tahun <b>${year}</b>: <b>${pct(t.pct)}</b> — status <b>${t.status}</b>. Total unplanned downtime <b>${fmt(t.unplanned, 2)} jam</b> dari ${fmt(t.terjadwal, 2)} jam terjadwal; planned maintenance ${fmt(t.planned, 2)} jam tidak mengurangi keandalan.</p>
      <h2>1. Rekap keandalan tahunan per alat</h2>
      <table><thead><tr><th>No</th><th>Nama Alat</th><th>Merk / Tipe &amp; No. Seri</th><th>Hari/Bulan x Jam/Hari</th><th>Total Jam Terjadwal Setahun</th><th>Unplanned (Jam)</th><th>Planned (Jam)</th><th>Kejadian</th><th>Uptime (Jam)</th><th>Keandalan</th><th>Target</th><th>Status KPI</th></tr></thead>
      <tbody>${rowsHtml}<tr><td></td><td colspan="3"><b>TOTAL / RATA-RATA UNIT RS</b></td><td><b>${fmt(t.terjadwal, 2)}</b></td><td><b>${fmt(t.unplanned, 2)}</b></td><td><b>${fmt(t.planned, 2)}</b></td><td><b>${t.kejadian}</b></td><td><b>${fmt(t.uptime, 2)}</b></td><td><b>${pct(t.pct)}</b></td><td>${fmt(t.target, 1)}%</td><td><b>${t.status}</b></td></tr></tbody></table>
      <h2>2. Rincian per bulan tahun ${year}</h2>
      <table><thead><tr><th>Bulan</th><th>Jam Terjadwal</th><th>Unplanned (Jam)</th><th>Planned (Jam)</th><th>Kejadian</th><th>Uptime (Jam)</th><th>Keandalan</th><th>Catatan</th></tr></thead><tbody>${monthsHtml}</tbody></table>
      <h2>3. Log downtime sepanjang tahun ${year}</h2>
      <table><thead><tr><th>No</th><th>Tanggal</th><th>Nama Alat</th><th>Kategori</th><th>Gejala / Kode Error</th><th>Tindakan Awal</th><th>Mulai</th><th>Normal</th><th>Durasi (Jam)</th><th>Penanganan Akhir</th><th>Teknisi / Vendor</th></tr></thead><tbody>${logsHtml}</tbody></table>
      <p><b>Catatan perhitungan:</b> Keandalan (Uptime %) = (Total Jam Terjadwal − Total Unplanned Downtime) / Total Jam Terjadwal × 100%. Planned Maintenance tidak mengurangi keandalan. Bulan tanpa catatan downtime tampil 0 jam downtime. Bulan yang belum berjalan tidak masuk total tahunan. Catatan BERLANGSUNG (estimasi) belum masuk total final.</p>
      <h2>Pengesahan laporan</h2>
      <table><tbody><tr><td>Penanggung jawab Utilitas Gedung<br><br><br>( ______________________ )</td><td>Mengetahui — Kepala Unit FMS<br><br><br>Selamet Efendi<br>Kepala Unit FMS</td></tr></tbody></table>
      <p><b>Sumber data:</b> log downtime KPI Keandalan pada Spreadsheet FMS MHKN, diambil untuk rentang 1 tahun ${year}.</p>
    </body></html>`;
    const win = window.open('', '_blank');
    if (win) { win.document.open(); win.document.write(html); win.document.close(); win.focus(); window.setTimeout(() => win.print(), 250); return; }
    setNotice('Jendela cetak diblokir browser. Izinkan pop-up untuk fmsmhkn.my.id agar Cetak A4 Tahunan tampil penuh.');
  };

  const downloadExcelYear = () => {
    const t = recYear.total;
    const title = `Rekap KPI Keandalan Alat Utilitas Gedung Tahun ${year}`;
    const body = `<h1>${escHtml(title)}</h1><p><b>Mayapada Hospital Kuningan</b> — FMS / Utilitas Gedung<br>Periode 1 tahun ${year} (${recYear.bulanBerjalan} bulan berjalan)<br>Dicetak: ${escHtml(fmtDateId(todayWib()))} oleh ${escHtml(userName || '-')}</p>` +
      excelTable(`Rekap Tahunan per Alat — ${year}`,
        ['No','Nama Alat','Merk / Tipe & No. Seri','Ruangan','Hari/Bulan','Jam/Hari','Total Jam Terjadwal Setahun','Unplanned (Jam)','Planned (Jam)','Kejadian','Uptime (Jam)','Keandalan (%)','Target (%)','Status KPI'],
        recYear.rows.map((r, i) => [i + 1, r.nama, `${r.merk} / ${r.serial}`, r.ruangan, r.hariKerja, r.jamPerHari, fmt(r.terjadwal, 2), fmt(r.unplanned, 2), fmt(r.planned, 2), r.kejadian, fmt(r.uptime, 2), pct(r.pct), `${fmt(r.target, 1)}%`, r.status])
          .concat([['','TOTAL / RATA-RATA UNIT RS','','','','', fmt(t.terjadwal, 2), fmt(t.unplanned, 2), fmt(t.planned, 2), t.kejadian, fmt(t.uptime, 2), pct(t.pct), `${fmt(t.target, 1)}%`, t.status]])) +
      excelTable(`Rincian per Bulan — ${year}`,
        ['Bulan','Jam Terjadwal','Unplanned (Jam)','Planned (Jam)','Kejadian','Uptime (Jam)','Keandalan (%)','Catatan'],
        recYear.months.map((m) => m.berjalan
          ? [`${m.nama} ${year}`, fmt(m.total.terjadwal, 2), fmt(m.total.unplanned, 2), fmt(m.total.planned, 2), m.total.kejadian, fmt(m.total.uptime, 2), pct(m.total.pct), m.adaData ? '' : 'Tidak ada catatan downtime']
          : [`${m.nama} ${year}`, '', '', '', '', '', '', 'Belum berjalan'])) +
      excelTable(`Log Downtime Setahun — ${year}`,
        ['No','Tanggal','Nama Alat','Kategori Kejadian','Status','Gejala / Kode Error','Tindakan Awal','Jam Mulai','Tanggal Normal','Jam Normal','Durasi (Jam)','Penanganan Akhir','Teknisi / Vendor'],
        recYear.logs.map((l, i) => { const on = isOngoing(l); return [i + 1, fmtDateId(l.tanggal), l.unitNama || deviceName(l.unitId), l.kategori, on ? 'BERLANGSUNG (estimasi)' : 'Selesai', l.gejala || '', l.tindakan || '', l.jamMulai || '', on ? 'BERLANGSUNG' : fmtDateId(l.tanggalSelesai || l.tanggal), on ? 'BERLANGSUNG' : l.jamSelesai || '', on ? `ESTIMASI ${fmt(elapsedJam(l, nowMs), 2)}` : fmt(l.durasiJam || 0, 2), l.penanganan || '', l.teknisi || '']; })) +
      '<p>Catatan: Keandalan = (Jam Terjadwal - Unplanned) / Jam Terjadwal x 100%. Planned tidak mengurangi keandalan. Bulan belum berjalan tidak masuk total tahunan.</p>';
    const html = `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><title>${escHtml(title)}</title><style>body{font-family:Arial,Helvetica,sans-serif}table{border-collapse:collapse}th,td{border:1px solid #999;padding:4px 6px}</style></head><body>${body}</body></html>`;
    downloadFile(`KPI-Keandalan-Utilitas-Gedung-MHKN-Tahun-${year}.xls`, html, 'application/vnd.ms-excel;charset=utf-8');
    setNotice(`File Excel KPI tahunan ${year} diunduh.`);
  };

  const downloadCsvYear = () => {
    const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""').replace(/^([=+\-@\t\r])/, "'$1")}"`;
    const rows: string[][] = [['No','Tanggal','Nama Alat','Kategori Kejadian','Status','Gejala / Kode Error','Tindakan Awal','Jam Mulai','Tanggal Normal','Jam Normal','Durasi (Jam)','Penanganan Akhir','Teknisi / Vendor']];
    recYear.logs.forEach((l, i) => {
      const on = isOngoing(l);
      rows.push([String(i + 1), l.tanggal, l.unitNama || deviceName(l.unitId), l.kategori, on ? 'BERLANGSUNG (estimasi)' : 'Selesai', l.gejala || '', l.tindakan || '', l.jamMulai || '', on ? 'BERLANGSUNG' : l.tanggalSelesai || l.tanggal, on ? 'BERLANGSUNG' : l.jamSelesai || '', on ? `ESTIMASI ${String(elapsedJam(l, nowMs)).replace('.', ',')}` : String(l.durasiJam ?? '').replace('.', ','), l.penanganan || '', l.teknisi || '']);
    });
    downloadFile(`Log-Downtime-KPI-Keandalan-Utilitas-MHKN-Tahun-${year}.csv`, `﻿${rows.map((r) => r.map(q).join(';')).join('\r\n')}`, 'text/csv;charset=utf-8');
    setNotice(`CSV log downtime tahunan diunduh (${recYear.logs.length} catatan tahun ${year}).`);
  };

  const tot = rec.total;
  const trend = BULAN.map((_, i) => recap(logs, devices, year, i + 1, nowMs).total.pct);
  const isFutureMonth = (i: number) => year > Number(todayWib().slice(0, 4)) || (year === Number(todayWib().slice(0, 4)) && i + 1 > Number(todayWib().slice(5, 7)));
  const shownLogs = rec.logs.filter(
    (l) => (unitFilter === 'semua' || l.unitId === unitFilter) && (catFilter === 'semua' || l.kategori === catFilter)
  );

  return (
    <div className={page ? 'fms-kpi-page' : 'fms-monthly-backdrop'} {...(page ? {} : { role: 'dialog', 'aria-modal': true })} aria-label="KPI Keandalan Alat Utilitas Gedung">
      <div className={`fms-monthly-shell${page ? ' fms-kpi-page-shell' : ''}`}>
        <div className="fms-monthly-header">
          <div>
            <span className="fms-monthly-kicker">Utilitas &amp; Energi · Mayapada Hospital Kuningan</span>
            <h2>KPI Keandalan Alat Utilitas Gedung</h2>
            <p>Log downtime dua tahap + rekap uptime target {fmt(tot.target, 1)}% — metode sama dengan KPI biomedis web IPM/PPM.</p>
          </div>
          {!page && onClose && <button type="button" onClick={onClose} aria-label="Tutup KPI Keandalan">✕ Tutup</button>}
        </div>

        <div className="fms-monthly-toolbar">
          <label>
            Bulan
            <select value={month} onChange={(e) => setMonth(Number(e.target.value))}>
              {BULAN.map((n, i) => (
                <option key={n} value={i + 1}>{n}</option>
              ))}
            </select>
          </label>
          <label>
            Tahun
            <input type="number" min={2024} max={2035} value={year} style={{ width: 96 }} onChange={(e) => setYear(Number(e.target.value) || year)} />
          </label>
          {canWrite && (
            <button type="button" className="primary" onClick={() => openLogForm()}>＋ Catat Downtime</button>
          )}
          <button type="button" className={mode === 'bulan' ? 'primary' : ''} onClick={() => setMode('bulan')}>Periode Bulanan</button>
          <button type="button" className={mode === 'tahun' ? 'primary' : ''} onClick={() => void ambilDataSetahun()}>📅 Ambil Data 1 Tahun</button>
          <button type="button" onClick={mode === 'tahun' ? printYearA4 : printA4}>{mode === 'tahun' ? `Cetak Rekap A4 Tahunan ${year}` : 'Cetak Rekap A4'}</button>
          <button type="button" onClick={mode === 'tahun' ? downloadExcelYear : downloadExcel}>{mode === 'tahun' ? 'Unduh Excel Tahunan (.xls)' : 'Unduh Excel (.xls)'}</button>
          <button type="button" onClick={mode === 'tahun' ? downloadCsvYear : downloadCsv}>{mode === 'tahun' ? 'Unduh CSV Log Setahun' : 'Unduh CSV Log'}</button>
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
            <span>{queue.map((q) => q.label).join(' · ')} — dikirim ulang otomatis saat koneksi kembali / menu dibuka lagi. Jangan hapus data browser sebelum antrean habis.{' '}
            <button type="button" onClick={() => { if (window.confirm('Buang antrean offline ini? Catatan di antrean TIDAK akan tersimpan ke Spreadsheet. Hanya lakukan bila antrean memang salah/tertahan permanen.')) { setQueue([]); void load(); } }}>Buang antrean</button></span>
          </div>
        )}
        {!canWrite && <div className="fms-monthly-notice">Mode lihat saja: Anda bisa membaca rekap dan log, tetapi tidak bisa menambah/mengubah catatan.</div>}
        {undoLog && (
          <div className="fms-monthly-notice">
            Log downtime <b>{undoLog.unitNama}</b> {fmtDateId(undoLog.tanggal)} terhapus.{' '}
            <button type="button" onClick={() => void undoDelete()}>Urungkan penghapusan</button>
          </div>
        )}

        <div className="fms-monthly-main">
          {ongoingAll.length > 0 && (
            <section className="fms-monthly-card fms-kpi-ongoing">
              <h3>🔴 Downtime Berlangsung ({ongoingAll.length} alat) <span className="fms-kpi-ongoing-badge">BERLANGSUNG</span></h3>
              <p className="fms-monthly-help">Jam mulai sudah dicatat; jam selesai diisi setelah alat normal. Angka di bawah ESTIMASI berjalan dan belum masuk rekap final.</p>
              {ongoingAll.map((l) => (
                <div key={l.id} className="fms-monthly-card fms-kpi-ongoing-item">
                  <b>{l.unitNama || deviceName(l.unitId)} — {l.kategori}</b> <span className="fms-kpi-ongoing-badge">● BERLANGSUNG</span>
                  <div className="fms-monthly-help">
                    Mulai {fmtDateId(l.tanggal)} pukul {l.jamMulai || '-'} · <b>ESTIMASI berjalan: {elapsedText(l, nowMs)}</b>
                    <br />Gejala: {l.gejala || '-'}{l.teknisi ? ` · ${l.teknisi}` : ''}
                  </div>
                  {canWrite && (
                    <div className="fms-monthly-actions">
                      <button type="button" className="primary" onClick={() => setFinish({ log: l, tanggal: todayWib(), jam: clockNow(), penanganan: l.penanganan || PENANGANAN[0], teknisi: l.teknisi || '' })}>
                        ✔ Alat Sudah Normal — Selesai Sekarang
                      </button>
                      <button type="button" onClick={() => openLogForm(l)}>Edit</button>
                    </div>
                  )}
                </div>
              ))}
            </section>
          )}

          <div className="fms-monthly-metrics">
            <div className="fms-monthly-metric">
              <span>Keandalan rata-rata unit RS</span>
              <strong>{pct(tot.pct)}</strong>
              <small>{BULAN[month - 1]} {year} · target {fmt(tot.target, 1)}% · <b>{tot.status}</b></small>
            </div>
            <div className="fms-monthly-metric">
              <span>Jam unplanned downtime (final)</span>
              <strong>{fmt(tot.unplanned, 2)}</strong>
              <small>
                {rec.finalLogs.filter((l) => l.kategori === 'Unplanned Downtime').length} kejadian selesai bulan ini
                {tot.berlangsung ? ` · ⏳ ${tot.berlangsung} berlangsung, ESTIMASI +${fmt(tot.estimasiUnplanned, 2)} jam` : ''}
              </small>
            </div>
            <div className="fms-monthly-metric">
              <span>Jam planned maintenance</span>
              <strong>{fmt(tot.planned, 2)}</strong>
              <small>tidak mengurangi keandalan</small>
            </div>
            <div className="fms-monthly-metric">
              <span>Alat utilitas dipantau</span>
              <strong>{rec.rows.length}</strong>
              <small>{rec.rows.map((r) => r.nama).join(', ')}</small>
            </div>
          </div>

          <section className="fms-monthly-card" aria-label="Cara membaca KPI ini">
            <h3>💡 Cara membaca KPI ini</h3>
            <div className="fms-monthly-help">
              <p><b>Hari/bulan</b> = jumlah hari alat dijadwalkan beroperasi dalam sebulan. <b>Jam/hari</b> = jumlah jam alat dijadwalkan beroperasi setiap hari. <b>Target %</b> = batas minimal keandalan yang harus dicapai (bawaan 98%).</p>
              <p><b>Total jam terjadwal = Hari/bulan × Jam/hari</b><br />
              <b>Keandalan % = (Total jam terjadwal − Jam unplanned downtime) ÷ Total jam terjadwal × 100%</b></p>
              <p>Contoh Genset: 30 hari × 24 jam = <b>720 jam terjadwal</b> sebulan. Kalau unplanned downtime-nya 2 jam, keandalannya (720 − 2) ÷ 720 = <b>99,72%</b> — status <b>TERCAPAI</b> karena di atas target 98%.</p>
              <ul>
                <li>Alat 24 jam (Genset, Chiller, Lift, UPS, dll.) diisi <b>30 × 24</b>; sesuaikan hari/bulan untuk bulan 31 hari atau Februari. Alat jam kerja diisi sesuai jadwal operasinya, misalnya <b>26 × 12</b>.</li>
                <li><b>Unplanned downtime</b> (alat rusak/berhenti mendadak) <b>mengurangi</b> keandalan. <b>Planned maintenance</b> (perawatan terjadwal) <b>tidak mengurangi</b> keandalan.</li>
                <li>Log yang masih <b>BERLANGSUNG</b> belum masuk angka final rekap/cetak; baru dihitung setelah tombol <b>Selesai Sekarang</b> ditekan saat alat sudah normal.</li>
                <li>Batas unplanned downtime agar tetap mencapai target 98%: alat 720 jam/bulan maksimal <b>14,4 jam</b>; alat 312 jam/bulan maksimal <b>6,24 jam</b>.</li>
              </ul>
            </div>
          </section>

          {mode === 'tahun' && (
            <>
              <h3>Rekap keandalan 1 tahun {year} ({recYear.bulanBerjalan} bulan berjalan)</h3>
              <div className="fms-monthly-metrics">
                <div className="fms-monthly-metric"><span>Keandalan rata-rata tahun {year}</span><strong>{pct(recYear.total.pct)}</strong><small>target {fmt(recYear.total.target, 1)}% · <b>{recYear.total.status}</b></small></div>
                <div className="fms-monthly-metric"><span>Unplanned downtime setahun</span><strong>{fmt(recYear.total.unplanned, 2)} jam</strong><small>{recYear.total.kejadian} kejadian selesai</small></div>
                <div className="fms-monthly-metric"><span>Planned maintenance setahun</span><strong>{fmt(recYear.total.planned, 2)} jam</strong><small>tidak mengurangi keandalan</small></div>
                <div className="fms-monthly-metric"><span>Log downtime setahun</span><strong>{recYear.logs.length}</strong><small>{recYear.ongoingLogs.length} masih berlangsung (estimasi)</small></div>
              </div>
              <div className="fms-monthly-table-wrap">
                <table className="fms-monthly-table">
                  <thead><tr><th>No</th><th>Nama Alat</th><th>Hari/Bulan × Jam/Hari</th><th>Jam Terjadwal Setahun</th><th>Unplanned (Jam)</th><th>Planned (Jam)</th><th>Kejadian</th><th>Uptime (Jam)</th><th>Keandalan</th><th>Target</th><th>Status KPI</th></tr></thead>
                  <tbody>
                    {recYear.rows.map((r, i) => (
                      <tr key={r.unitId}><td>{i + 1}</td><td><b>{r.nama}</b>{r.ruangan ? <><br /><small>{r.ruangan}</small></> : null}</td><td>{fmt(r.hariKerja)} × {fmt(r.jamPerHari)}</td><td>{fmt(r.terjadwal, 2)}</td><td>{fmt(r.unplanned, 2)}</td><td>{fmt(r.planned, 2)}</td><td>{r.kejadian}</td><td>{fmt(r.uptime, 2)}</td><td><b>{pct(r.pct)}</b></td><td>{fmt(r.target, 1)}%</td><td><b>{r.status}</b></td></tr>
                    ))}
                    <tr><td></td><td colSpan={2}><b>TOTAL / RATA-RATA UNIT RS</b></td><td><b>{fmt(recYear.total.terjadwal, 2)}</b></td><td><b>{fmt(recYear.total.unplanned, 2)}</b></td><td><b>{fmt(recYear.total.planned, 2)}</b></td><td><b>{recYear.total.kejadian}</b></td><td><b>{fmt(recYear.total.uptime, 2)}</b></td><td><b>{pct(recYear.total.pct)}</b></td><td>{fmt(recYear.total.target, 1)}%</td><td><b>{recYear.total.status}</b></td></tr>
                  </tbody>
                </table>
              </div>
              <h3>Rincian per bulan tahun {year}</h3>
              <div className="fms-monthly-table-wrap">
                <table className="fms-monthly-table">
                  <thead><tr><th>Bulan</th><th>Jam Terjadwal</th><th>Unplanned (Jam)</th><th>Planned (Jam)</th><th>Kejadian</th><th>Uptime (Jam)</th><th>Keandalan</th><th>Catatan</th></tr></thead>
                  <tbody>
                    {recYear.months.map((m) => m.berjalan ? (
                      <tr key={m.bulan}><td>{m.nama} {year}</td><td>{fmt(m.total.terjadwal, 2)}</td><td>{fmt(m.total.unplanned, 2)}</td><td>{fmt(m.total.planned, 2)}</td><td>{m.total.kejadian}</td><td>{fmt(m.total.uptime, 2)}</td><td><b>{pct(m.total.pct)}</b></td><td>{m.adaData ? '' : 'Tidak ada catatan downtime'}</td></tr>
                    ) : (
                      <tr key={m.bulan}><td>{m.nama} {year}</td><td colSpan={6}>Belum berjalan — tidak masuk total tahunan</td><td></td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="fms-monthly-help">Data tahunan diambil dari seluruh log KPI di Spreadsheet untuk tahun {year}, bukan hanya bulan yang tampil. Bulan tanpa catatan downtime tampil 0 jam downtime; bulan yang belum berjalan tidak masuk total tahunan. Log BERLANGSUNG belum masuk angka final.</p>
            </>
          )}

          <h3>Rekap keandalan {BULAN[month - 1]} {year}</h3>
          <div className="fms-monthly-table-wrap">
            <table className="fms-monthly-table">
              <thead>
                <tr>
                  <th>No</th><th>Nama Alat</th><th>Merk / Tipe &amp; No. Seri</th><th>Hari Kerja / Bulan</th>
                  <th>Jam Operasional / Hari</th><th>Total Jam Terjadwal</th><th>Unplanned Downtime (Jam)</th>
                  <th>Planned Maintenance (Jam)</th><th>Jumlah Kejadian</th><th>Total Jam Siap Pakai / Uptime</th>
                  <th>Persentase Keandalan</th><th>Target KPI</th><th>Status KPI</th>
                </tr>
              </thead>
              <tbody>
                {rec.rows.map((r, i) => (
                  <tr key={r.unitId}>
                    <td>{i + 1}</td>
                    <td><b>{r.nama}</b>{r.ruangan ? <><br /><small>{r.ruangan}</small></> : null}</td>
                    <td>{r.merk || '-'}{r.serial ? <><br /><small>{r.serial}</small></> : null}</td>
                    <td>{fmt(r.hariKerja)}</td><td>{fmt(r.jamPerHari)}</td><td>{fmt(r.terjadwal, 2)}</td>
                    <td>{fmt(r.unplanned, 2)}</td><td>{fmt(r.planned, 2)}</td><td>{r.kejadian}</td>
                    <td>{fmt(r.uptime, 2)}</td><td><b>{pct(r.pct)}</b></td><td>{fmt(r.target, 1)}%</td>
                    <td><b>{r.status}</b></td>
                  </tr>
                ))}
                <tr>
                  <td></td><td colSpan={4}><b>TOTAL / RATA-RATA UNIT RS</b></td><td><b>{fmt(tot.terjadwal, 2)}</b></td>
                  <td><b>{fmt(tot.unplanned, 2)}</b></td><td><b>{fmt(tot.planned, 2)}</b></td><td><b>{tot.kejadian}</b></td>
                  <td><b>{fmt(tot.uptime, 2)}</b></td><td><b>{pct(tot.pct)}</b></td><td>{fmt(tot.target, 1)}%</td>
                  <td><b>{tot.status}</b></td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="fms-monthly-help">
            Rumus: Keandalan (Uptime %) = (Total Jam Terjadwal − Total Unplanned Downtime) / Total Jam Terjadwal × 100%.
            Planned Maintenance tetap dicatat di logbook tetapi tidak mengurangi persentase keandalan.
            Angka rekap di atas hanya dari log yang sudah selesai (final).
          </p>
          {rec.ongoingLogs.length > 0 && (
            <div className="fms-monthly-alert">
              <span>
                ⏳ <b>Estimasi berjalan bulan ini:</b> {rec.ongoingLogs.length} downtime masih berlangsung (ESTIMASI unplanned +{fmt(tot.estimasiUnplanned, 2)} jam
                {tot.estimasiPlanned ? `, planned +${fmt(tot.estimasiPlanned, 2)} jam` : ''}).{' '}
                {rec.rows.filter((r) => r.berlangsung).map((r) => `${r.nama}: bila selesai sekarang, keandalan menjadi ${pct(r.proyeksiPct)} (${r.proyeksiStatus})`).join(' · ')}.
                Rata-rata unit RS bila selesai sekarang: <b>{pct(tot.proyeksiPct)}</b> ({tot.proyeksiStatus}). Proyeksi ini belum masuk angka final di atas.
              </span>
            </div>
          )}

          <h3>Tren keandalan 12 bulan {year} (rata-rata unit RS)</h3>
          <div style={{ display: 'flex', gap: 6, alignItems: 'flex-end', height: 142, padding: '22px 2px 0' }}>
            {trend.map((p, i) => (
              <div key={BULAN[i]} style={{ flex: 1, textAlign: 'center' }}>
                <div style={{ fontSize: 10.5, color: '#64748b' }}>{isFutureMonth(i) ? '—' : `${fmt(p, 1)}%`}</div>
                <div
                  title={`${BULAN[i]} ${year}: ${pct(p)}`}
                  style={{ height: isFutureMonth(i) ? 3 : Math.max(3, Math.min(100, p)), borderRadius: '6px 6px 0 0', background: isFutureMonth(i) ? '#cbd5e1' : p >= tot.target ? '#0f766e' : '#dc2626', opacity: i + 1 === month ? 1 : 0.55 }}
                />
                <div style={{ fontSize: 11, marginTop: 3, color: '#64748b' }}>{BULAN_SINGKAT[i]}</div>
              </div>
            ))}
          </div>
          <p className="fms-monthly-help">Batang merah = di bawah target {fmt(tot.target, 1)}%. Bulan tanpa downtime tercatat tampil 100%; bulan yang belum berjalan tampil —.</p>

          <h3>Alat utilitas gedung &amp; pengaturan jam operasional</h3>
          {isAdmin ? (
            <>
              <p className="fms-monthly-help">
                Daftar bawaan (Genset, Chiller, AHU, Boiler, Lift, UPS, Pompa Air, STP/WTP, Panel Distribusi, Fire Alarm) adalah
                contoh yang bisa diubah admin. Admin dapat menambah alat dari Inventaris FMS atau manual, menghapusnya dari daftar pantau,
                dan mengatur hari kerja/bulan, jam operasional/hari, serta target KPI per alat. Perubahan tersinkron ke Spreadsheet.
              </p>
              {devices.map((d) => {
                const draft = cfgDraft[d.unitId] || { hariKerja: String(d.hariKerja), jamPerHari: String(d.jamPerHari), target: String(d.target) };
                const setDraft = (patch: Partial<typeof draft>) =>
                  setCfgDraft((prev) => ({ ...prev, [d.unitId]: { ...draft, ...patch } }));
                return (
                  <div key={d.unitId} className="fms-monthly-card">
                    <b>{d.nama}</b>
                    <div className="fms-monthly-help">
                      {[d.merk, d.serial ? `Serial ${d.serial}` : '', d.ruangan, d.bawaan ? 'contoh bawaan — bisa diubah admin' : 'tambahan admin'].filter(Boolean).join(' · ')}
                    </div>
                    <div className="fms-monthly-actions" style={{ alignItems: 'end' }}>
                      <label className="fms-monthly-field">Hari/bulan
                        <input type="number" min={1} max={31} value={draft.hariKerja} style={{ width: 84 }} onChange={(e) => setDraft({ hariKerja: e.target.value })} />
                      </label>
                      <label className="fms-monthly-field">Jam/hari
                        <input type="number" min={1} max={24} step={0.5} value={draft.jamPerHari} style={{ width: 84 }} onChange={(e) => setDraft({ jamPerHari: e.target.value })} />
                      </label>
                      <label className="fms-monthly-field">Target %
                        <input type="number" min={1} max={100} step={0.1} value={draft.target} style={{ width: 92 }} onChange={(e) => setDraft({ target: e.target.value })} />
                      </label>
                      <button type="button" onClick={() => saveDeviceSettings(d)}>Simpan</button>
                      <button type="button" onClick={() => removeDevice(d)}>Hapus dari daftar</button>
                    </div>
                  </div>
                );
              })}
              <div className="fms-monthly-card">
                <b>Tambah alat dari Inventaris FMS</b>
                <p className="fms-monthly-help">
                  Daftar alat diambil dari data Inventaris FMS yang sudah ada di web — tidak menduplikasi master inventaris;
                  konfigurasi KPI hanya menyimpan referensi asetnya. {allAssetOptions.length} inventaris belum dipantau
                  {utilityOnly && !assetQuery ? `, ${assetOptions.length} di antaranya terdeteksi utilitas gedung` : ''}.
                  {fmsAssets.length === 0 ? ' Data Inventaris FMS belum termuat di perangkat ini — buka menu Inventaris FMS sekali atau tekan Muat Ulang.' : ''}
                </p>
                <div className="fms-monthly-actions" style={{ alignItems: 'end' }}>
                  <label className="fms-monthly-field" style={{ flex: '1 1 220px' }}>
                    Cari inventaris (nama/kategori/merk/serial/ruangan)
                    <input value={assetSearch} placeholder="mis. genset, chiller, AHU lantai 5" onChange={(e) => setAssetSearch(e.target.value)} />
                  </label>
                  <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12.5 }}>
                    <input type="checkbox" checked={utilityOnly} onChange={(e) => setUtilityOnly(e.target.checked)} />
                    Hanya utilitas gedung
                  </label>
                </div>
                <div className="fms-monthly-actions" style={{ alignItems: 'end' }}>
                  <label className="fms-monthly-field" style={{ flex: '1 1 300px' }}>
                    Pilih inventaris untuk dipantau KPI
                    <select value={addAssetCode} onChange={(e) => setAddAssetCode(e.target.value)}>
                      <option value="">— pilih inventaris ({assetOptions.length}) —</option>
                      {assetOptions.slice(0, 300).map((a) => (
                        <option key={a.code} value={a.code}>{a.nama} — {a.kategori || 'Inventaris FMS'}{a.ruangan ? ` · ${a.ruangan}` : ''}{a.serial ? ` · Serial ${a.serial}` : ''}</option>
                      ))}
                    </select>
                  </label>
                  <button type="button" className="primary" onClick={addFromAsset} disabled={assetOptions.length === 0}>＋ Tambah ke daftar pantau</button>
                </div>
                <p className="fms-monthly-help">Setelah ditambahkan, atur hari kerja, jam operasional/hari, dan targetnya pada kartu alat di atas.</p>
              </div>
              <div className="fms-monthly-card">
                <b>Tambah manual — item belum terdaftar di Inventaris FMS</b>
                <div className="fms-monthly-grid">
                  <label className="fms-monthly-field">Nama alat *
                    <input value={manual.nama} placeholder="mis. Genset 2, Chiller 2, AHU Lantai 5" onChange={(e) => setManual({ ...manual, nama: e.target.value })} />
                  </label>
                  <label className="fms-monthly-field">Merk / tipe
                    <input value={manual.merk} placeholder="bila ada" onChange={(e) => setManual({ ...manual, merk: e.target.value })} />
                  </label>
                  <label className="fms-monthly-field">No. seri
                    <input value={manual.serial} placeholder="bila ada" onChange={(e) => setManual({ ...manual, serial: e.target.value })} />
                  </label>
                  <label className="fms-monthly-field">Ruangan / lokasi
                    <input value={manual.ruangan} placeholder="bila ada" onChange={(e) => setManual({ ...manual, ruangan: e.target.value })} />
                  </label>
                  <label className="fms-monthly-field">Hari kerja / bulan
                    <input type="number" min={1} max={31} value={manual.hariKerja} onChange={(e) => setManual({ ...manual, hariKerja: e.target.value })} />
                  </label>
                  <label className="fms-monthly-field">Jam operasional / hari
                    <input type="number" min={1} max={24} step={0.5} value={manual.jamPerHari} onChange={(e) => setManual({ ...manual, jamPerHari: e.target.value })} />
                  </label>
                  <label className="fms-monthly-field">Target KPI %
                    <input type="number" min={1} max={100} step={0.1} value={manual.target} onChange={(e) => setManual({ ...manual, target: e.target.value })} />
                  </label>
                </div>
                <div className="fms-monthly-actions">
                  <button type="button" className="primary" onClick={addManualDevice}>＋ Tambah manual ke daftar pantau</button>
                </div>
              </div>
            </>
          ) : (
            <p className="fms-monthly-help">
              Daftar alat dan jam operasional diatur admin. Saat ini:{' '}
              {devices.map((d) => `${d.nama} (${fmt(d.hariKerja)} hari × ${fmt(d.jamPerHari)} jam, target ${fmt(d.target, 1)}%)`).join(' · ')}.
            </p>
          )}

          <h3>Log downtime {BULAN[month - 1]} {year} ({shownLogs.length} dari {rec.logs.length} catatan)</h3>
          <div className="fms-monthly-actions" style={{ alignItems: 'end' }}>
            <label className="fms-monthly-field">Alat
              <select value={unitFilter} onChange={(e) => setUnitFilter(e.target.value)}>
                <option value="semua">Semua alat utilitas</option>
                {devices.map((d) => (
                  <option key={d.unitId} value={d.unitId}>{d.nama}</option>
                ))}
              </select>
            </label>
            <label className="fms-monthly-field">Kategori
              <select value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
                <option value="semua">Semua kategori</option>
                {KATEGORI.map((k) => (
                  <option key={k} value={k}>{k}</option>
                ))}
              </select>
            </label>
          </div>
          {shownLogs.length === 0 && (
            <div className="fms-monthly-notice">
              Belum ada catatan downtime pada filter ini.
              {canWrite ? ' Tekan ＋ Catat Downtime setiap kali alat utilitas gedung berhenti (unplanned) atau menjalani pemeliharaan terjadwal (planned).' : ''}
            </div>
          )}
          {shownLogs.map((l) => {
            const on = isOngoing(l);
            return (
              <div key={l.id} className="fms-monthly-card">
                <b>{l.unitNama || deviceName(l.unitId)} — {l.kategori}</b>
                {on ? ' · BERLANGSUNG' : ''}{l.contoh ? ' · CONTOH' : ''}
                <div className="fms-monthly-help">
                  {on ? (
                    <>Mulai {fmtDateId(l.tanggal)} pukul {l.jamMulai || '-'} · <b>ESTIMASI berjalan: {elapsedText(l, nowMs)}</b> · belum masuk rekap final · {l.penanganan || '-'} · {l.teknisi || '-'}</>
                  ) : (
                    <>{fmtDateId(l.tanggal)} · {l.jamMulai || '-'}–{l.jamSelesai || '-'}
                      {l.tanggalSelesai && l.tanggalSelesai !== l.tanggal ? ` (${fmtDateId(l.tanggalSelesai)})` : ''}
                      {' '}· durasi <b>{fmt(l.durasiJam || 0, 2)} jam</b> · {l.penanganan || '-'} · {l.teknisi || '-'}</>
                  )}
                  <br />Gejala: {l.gejala || '-'}
                  <br />Tindakan awal: {l.tindakan || '-'}
                </div>
                {canWrite && (
                  <div className="fms-monthly-actions">
                    {on && (
                      <button type="button" className="primary" onClick={() => setFinish({ log: l, tanggal: todayWib(), jam: clockNow(), penanganan: l.penanganan || PENANGANAN[0], teknisi: l.teknisi || '' })}>
                        ✔ Alat Sudah Normal — Selesai Sekarang
                      </button>
                    )}
                    <button type="button" onClick={() => openLogForm(l)}>Edit</button>
                    <button type="button" onClick={() => void deleteLog(l)}>Hapus</button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {form && (
          <div className="fms-monthly-backdrop" role="dialog" aria-modal="true" aria-label="Form log downtime" style={{ zIndex: 13000 }}>
            <div className="fms-monthly-shell" style={{ maxWidth: 720 }}>
              <div className="fms-monthly-header">
                <div>
                  <span className="fms-monthly-kicker">KPI Keandalan Utilitas Gedung</span>
                  <h2>{form.id ? 'Edit' : 'Catat'} Downtime Alat Utilitas Gedung</h2>
                  <p>Alur dua tahap: isi jam mulai saat alat berhenti; jam selesai diisi setelah alat normal.</p>
                </div>
                <button type="button" onClick={() => setForm(null)}>✕ Batal</button>
              </div>
              <div className="fms-monthly-main">
                {error && <div className="fms-monthly-alert"><strong>Perlu perhatian</strong><span>{error}</span></div>}
                <div className="fms-monthly-field fms-monthly-field-wide">
                  <span>Status alat</span>
                  <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontWeight: 400 }}>
                    <input type="radio" name="kpi-status" checked={form.status === 'berlangsung'} onChange={() => setForm({ ...form, status: 'berlangsung' })} />
                    <span><b>⏳ Alat masih berhenti (belum normal)</b> — simpan jam mulai dulu, selesaikan nanti</span>
                  </label>
                  <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontWeight: 400 }}>
                    <input type="radio" name="kpi-status" checked={form.status === 'selesai'} onChange={() => setForm({ ...form, status: 'selesai' })} />
                    <span><b>✔ Sudah normal</b> — isi jam mulai dan jam selesai sekaligus</span>
                  </label>
                </div>
                <div className="fms-monthly-grid">
                  <label className="fms-monthly-field">Tanggal Mulai
                    <input type="date" value={form.tanggal} onChange={(e) => setForm({ ...form, tanggal: e.target.value })} />
                  </label>
                  <label className="fms-monthly-field">Nama Alat
                    <select value={form.unitId} onChange={(e) => setForm({ ...form, unitId: e.target.value })}>
                      {devices.map((d) => (
                        <option key={d.unitId} value={d.unitId}>{d.nama}{d.ruangan ? ` — ${d.ruangan}` : ''}{d.serial ? ` · Serial ${d.serial}` : ''}</option>
                      ))}
                    </select>
                  </label>
                  <label className="fms-monthly-field">Kategori Kejadian
                    <select value={form.kategori} onChange={(e) => setForm({ ...form, kategori: e.target.value })}>
                      {KATEGORI.map((k) => (
                        <option key={k} value={k}>{k}</option>
                      ))}
                    </select>
                  </label>
                  <label className="fms-monthly-field">Jam Mulai Berhenti
                    <input type="time" value={form.jamMulai} onChange={(e) => setForm({ ...form, jamMulai: e.target.value })} />
                  </label>
                  {form.status === 'selesai' && (
                    <>
                      <label className="fms-monthly-field">Tanggal Kembali Normal
                        <input type="date" value={form.tanggalSelesai} onChange={(e) => setForm({ ...form, tanggalSelesai: e.target.value })} />
                      </label>
                      <label className="fms-monthly-field">Jam Kembali Normal
                        <input type="time" value={form.jamSelesai} onChange={(e) => setForm({ ...form, jamSelesai: e.target.value })} />
                      </label>
                    </>
                  )}
                </div>
                <p className="fms-monthly-help">
                  {form.status === 'berlangsung'
                    ? `⏳ BERLANGSUNG — ESTIMASI lama downtime sampai sekarang: ${elapsedText(form, nowMs)}. Jam selesai diisi nanti setelah alat normal; selama berlangsung catatan ini belum masuk angka final rekap.`
                    : `Durasi downtime final: ${fmt(durasiFull(form.tanggal, form.jamMulai, form.tanggalSelesai, form.jamSelesai), 2)} jam${
                        form.jamSelesai && form.jamMulai && form.jamSelesai < form.jamMulai && (!form.tanggalSelesai || form.tanggalSelesai === form.tanggal)
                          ? ' (lintas tengah malam — jam kembali normal dihitung hari berikutnya)'
                          : ''
                      }`}
                </p>
                <label className="fms-monthly-field fms-monthly-field-wide">Gejala / Kode Error
                  <textarea rows={2} value={form.gejala} placeholder="mis. Genset gagal start otomatis, alarm low battery" onChange={(e) => setForm({ ...form, gejala: e.target.value })} />
                </label>
                <label className="fms-monthly-field fms-monthly-field-wide">Tindakan Awal Teknisi FMS
                  <textarea rows={2} value={form.tindakan} placeholder="mis. Cek baterai starter & panel AMF, alihkan beban sementara" onChange={(e) => setForm({ ...form, tindakan: e.target.value })} />
                </label>
                <div className="fms-monthly-grid">
                  <label className="fms-monthly-field">Penanganan Akhir
                    <select value={form.penanganan} onChange={(e) => setForm({ ...form, penanganan: e.target.value })}>
                      {PENANGANAN.map((k) => (
                        <option key={k} value={k}>{k}</option>
                      ))}
                    </select>
                  </label>
                  <label className="fms-monthly-field">Nama Teknisi / Vendor
                    <input value={form.teknisi} placeholder="Nama teknisi FMS atau vendor" onChange={(e) => setForm({ ...form, teknisi: e.target.value })} />
                  </label>
                </div>
                <div className="fms-monthly-actions">
                  <button type="button" onClick={() => setForm(null)}>Batal</button>
                  <button type="button" className="primary" onClick={() => void saveLog()}>
                    {form.status === 'berlangsung' ? 'Simpan — alat masih berhenti' : 'Simpan catatan'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {finish && (
          <div className="fms-monthly-backdrop" role="dialog" aria-modal="true" aria-label="Alat sudah normal" style={{ zIndex: 13000 }}>
            <div className="fms-monthly-shell" style={{ maxWidth: 640 }}>
              <div className="fms-monthly-header">
                <div>
                  <span className="fms-monthly-kicker">KPI Keandalan Utilitas Gedung</span>
                  <h2>✔ Alat Sudah Normal — {finish.log.unitNama}</h2>
                  <p>
                    {finish.log.kategori} mulai {fmtDateId(finish.log.tanggal)} pukul {finish.log.jamMulai} · ESTIMASI berjalan sekarang {elapsedText(finish.log, nowMs)}.
                  </p>
                </div>
                <button type="button" onClick={() => setFinish(null)}>✕ Batal</button>
              </div>
              <div className="fms-monthly-main">
                {error && <div className="fms-monthly-alert"><strong>Perlu perhatian</strong><span>{error}</span></div>}
                <div className="fms-monthly-grid">
                  <label className="fms-monthly-field">Tanggal Kembali Normal
                    <input type="date" value={finish.tanggal} onChange={(e) => setFinish({ ...finish, tanggal: e.target.value })} />
                  </label>
                  <label className="fms-monthly-field">Jam Kembali Normal
                    <input type="time" value={finish.jam} onChange={(e) => setFinish({ ...finish, jam: e.target.value })} />
                  </label>
                  <label className="fms-monthly-field">Penanganan Akhir
                    <select value={finish.penanganan} onChange={(e) => setFinish({ ...finish, penanganan: e.target.value })}>
                      {PENANGANAN.map((k) => (
                        <option key={k} value={k}>{k}</option>
                      ))}
                    </select>
                  </label>
                  <label className="fms-monthly-field">Nama Teknisi / Vendor
                    <input value={finish.teknisi} placeholder="Nama teknisi FMS atau vendor" onChange={(e) => setFinish({ ...finish, teknisi: e.target.value })} />
                  </label>
                </div>
                <p className="fms-monthly-help">
                  Durasi downtime final yang akan tersimpan: <b>{fmt(durasiFull(finish.log.tanggal, finish.log.jamMulai, finish.tanggal, finish.jam), 2)} jam</b>{' '}
                  (mulai {fmtDateId(finish.log.tanggal)} {finish.log.jamMulai} → normal {fmtDateId(finish.tanggal || finish.log.tanggal)} {finish.jam || '-'}).
                  Setelah tersimpan, catatan masuk angka final rekap dan tetap bisa diedit manual.
                </p>
                <div className="fms-monthly-actions">
                  <button type="button" onClick={() => setFinish(null)}>Belum, batal</button>
                  <button type="button" className="primary" onClick={() => void saveFinish()}>Simpan — alat sudah normal</button>
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="fms-kpi-print">
          <h1>Rekapitulasi Persentase Keandalan Alat Utilitas Gedung (KPI {year})</h1>
          <p>
            Mayapada Hospital Kuningan · Periode {BULAN[month - 1]} {year} · Target minimal keandalan (uptime) {fmt(tot.target, 1)}%
            <br />Dicetak: {fmtDateId(todayWib())} oleh {userName || '-'}
          </p>
          <p>
            Keandalan rata-rata unit RS periode <b>{BULAN[month - 1]} {year}</b>: <b>{pct(tot.pct)}</b> — status <b>{tot.status}</b> terhadap target {fmt(tot.target, 1)}%.
            Total unplanned downtime <b>{fmt(tot.unplanned, 2)} jam</b> dari {fmt(tot.terjadwal, 2)} jam terjadwal; planned maintenance {fmt(tot.planned, 2)} jam tidak mengurangi keandalan.
            {rec.ongoingLogs.length > 0
              ? ` ${rec.ongoingLogs.length} downtime masih BERLANGSUNG (ESTIMASI unplanned +${fmt(tot.estimasiUnplanned, 2)} jam) dan belum dihitung di angka final; bila selesai sekarang keandalan rata-rata menjadi ${pct(tot.proyeksiPct)} (${tot.proyeksiStatus}).`
              : ''}
          </p>
          <h2>1. Rekap keandalan per alat</h2>
          <table>
            <thead>
              <tr>
                <th>No</th><th>Nama Alat</th><th>Merk / Tipe &amp; No. Seri</th><th>Hari Kerja / Bulan</th>
                <th>Jam Operasional / Hari</th><th>Total Jam Terjadwal</th><th>Unplanned (Jam)</th><th>Planned (Jam)</th>
                <th>Kejadian</th><th>Uptime (Jam)</th><th>Keandalan</th><th>Target</th><th>Status KPI</th>
              </tr>
            </thead>
            <tbody>
              {rec.rows.map((r, i) => (
                <tr key={r.unitId}>
                  <td>{i + 1}</td><td><b>{r.nama}</b>{r.ruangan ? <><br />{r.ruangan}</> : null}</td>
                  <td>{r.merk || '-'}{r.serial ? <><br />{r.serial}</> : null}</td>
                  <td>{fmt(r.hariKerja)}</td><td>{fmt(r.jamPerHari)}</td><td>{fmt(r.terjadwal, 2)}</td>
                  <td>{fmt(r.unplanned, 2)}</td><td>{fmt(r.planned, 2)}</td><td>{r.kejadian}</td>
                  <td>{fmt(r.uptime, 2)}</td><td><b>{pct(r.pct)}</b></td><td>{fmt(r.target, 1)}%</td><td><b>{r.status}</b></td>
                </tr>
              ))}
              <tr>
                <td></td><td colSpan={4}><b>TOTAL / RATA-RATA UNIT RS</b></td><td><b>{fmt(tot.terjadwal, 2)}</b></td>
                <td><b>{fmt(tot.unplanned, 2)}</b></td><td><b>{fmt(tot.planned, 2)}</b></td><td><b>{tot.kejadian}</b></td>
                <td><b>{fmt(tot.uptime, 2)}</b></td><td><b>{pct(tot.pct)}</b></td><td>{fmt(tot.target, 1)}%</td><td><b>{tot.status}</b></td>
              </tr>
            </tbody>
          </table>
          <h2>2. Log downtime harian {BULAN[month - 1]} {year}</h2>
          {rec.logs.length > 0 ? (
            <table>
              <thead>
                <tr>
                  <th>No</th><th>Tanggal</th><th>Nama Alat</th><th>Kategori</th><th>Gejala / Kode Error</th>
                  <th>Tindakan Awal</th><th>Mulai</th><th>Normal</th><th>Durasi (Jam)</th><th>Penanganan Akhir</th><th>Teknisi / Vendor</th>
                </tr>
              </thead>
              <tbody>
                {rec.logs.map((l, i) => {
                  const on = isOngoing(l);
                  return (
                    <tr key={l.id}>
                      <td>{i + 1}</td><td>{fmtDateId(l.tanggal)}</td><td><b>{l.unitNama || deviceName(l.unitId)}</b></td>
                      <td>{l.kategori}{on ? <><br /><b>BERLANGSUNG (estimasi)</b></> : null}</td>
                      <td>{l.gejala || '-'}</td><td>{l.tindakan || '-'}</td><td>{l.jamMulai || '-'}</td>
                      <td>{on ? <b>BERLANGSUNG</b> : <>{l.jamSelesai || '-'}{l.tanggalSelesai && l.tanggalSelesai !== l.tanggal ? <><br />{fmtDateId(l.tanggalSelesai)}</> : null}</>}</td>
                      <td>{on ? `ESTIMASI ${fmt(elapsedJam(l, nowMs), 2)}` : fmt(l.durasiJam || 0, 2)}</td>
                      <td>{l.penanganan || '-'}</td><td>{l.teknisi || '-'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <p>Tidak ada catatan downtime pada periode ini.</p>
          )}
          <p>
            <b>Catatan perhitungan:</b> Keandalan (Uptime %) = (Total Jam Terjadwal − Total Unplanned Downtime) / Total Jam Terjadwal × 100%.
            Planned Maintenance tetap dicatat di logbook tetapi tidak mengurangi persentase keandalan. Durasi lintas tengah malam dihitung sampai hari berikutnya.
            Catatan <b>BERLANGSUNG (estimasi)</b> adalah downtime yang jam mulainya sudah dicatat tetapi alat belum normal; estimasi lamanya tidak dihitung di total final
            dan baru masuk rekap setelah jam selesai diisi.
          </p>
          <h2>Pengesahan laporan</h2>
          <table>
            <tbody>
              <tr><td>Penanggung jawab Utilitas Gedung<br /><br /><br />( ______________________ )</td>
              <td>Mengetahui — Kepala Unit FMS<br /><br /><br />Selamet Efendi<br />Kepala Unit FMS</td></tr>
            </tbody>
          </table>
          <p>
            <b>Sumber data:</b> log downtime KPI Keandalan pada Spreadsheet FMS MHKN. <b>Keterangan istilah:</b>{' '}
            <b>Unplanned Downtime</b> = alat berhenti di luar rencana; <b>Planned Maintenance</b> = pemeliharaan terjadwal;{' '}
            <b>Uptime</b> = jam siap pakai; <b>Keandalan</b> = persentase jam siap pakai terhadap jam terjadwal.
          </p>
        </div>
      </div>
    </div>
  );
};

// Diekspor untuk uji mock logika KPI (rekap dua tahap).
export const __kpiTest = { buildDevices, recap, durasiFull, elapsedJam, elapsedText, normJam, normLog, isOngoing, DEFAULT_DEVICES };

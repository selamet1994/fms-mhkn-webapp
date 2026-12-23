import React, { useEffect, useMemo, useState } from 'react';
import { callGas } from '../services/gasBridge';

/**
 * PPM di Tugas Saya — pembagian tugas PPM ke tim HVAC, Electrical & Sipil.
 * Sumber data: master PPM existing (HVAC / MEP / PANEL / SIPIL) dari snapshot,
 * tanpa duplikasi. Penugasan menulis teknisi + tanggal schedule langsung
 * ke unit PPM yang sama lewat RPC assignPpmTask, sehingga realisasi di
 * form PPM otomatis sinkron dengan status di sini.
 * Pemetaan tim: HVAC -> HVAC, PANEL & MEP -> Electrical, SIPIL -> Sipil.
 * Pilihan kategori: HVAC=PPM HVAC, SIPIL=PPM SIPIL, MEP=PPM MEP,
 * ELECTRICAL=PPM PANEL saja (MEP terpisah) agar jumlah tidak dobel.
 */

type PpmCategory = 'HVAC' | 'MEP' | 'PANEL' | 'SIPIL';
type PpmTeam = 'HVAC' | 'Electrical' | 'Sipil';
// ELECTRICAL = kategori PANEL saja; MEP pilihan tersendiri, tanpa dobel hitung.
type PpmCategoryChoice = 'Semua' | 'HVAC' | 'SIPIL' | 'MEP' | 'ELECTRICAL';
const CATEGORY_CHOICES: Array<{ id: PpmCategoryChoice; label: string; source: PpmCategory | null }> = [
  { id: 'Semua', label: 'Semua', source: null },
  { id: 'HVAC', label: 'HVAC', source: 'HVAC' },
  { id: 'SIPIL', label: 'SIPIL', source: 'SIPIL' },
  { id: 'MEP', label: 'MEP', source: 'MEP' },
  { id: 'ELECTRICAL', label: 'ELECTRICAL', source: 'PANEL' },
];
type PpmStatus = 'Belum' | 'Dikerjakan' | 'Selesai' | 'Terlambat';

interface PpmUnit extends Record<string, unknown> {
  id?: string;
  monthIndex?: number;
}

interface PpmPlanYear {
  rows?: Array<{ monthIndex?: number; units?: PpmUnit[] }>;
}

export interface PpmTugasSnapshot {
  ppmHvacPlans?: Record<string, PpmPlanYear>;
  ppmMepPlans?: Record<string, PpmPlanYear>;
  ppmPanelPlans?: Record<string, PpmPlanYear>;
  ppmSipilPlans?: Record<string, PpmPlanYear>;
  reports?: Array<Record<string, unknown>>;
  portalTickets?: Array<Record<string, unknown>>;
}

interface PpmTask {
  key: string;
  category: PpmCategory;
  team: PpmTeam;
  year: number;
  monthIndex: number;
  unitId: string;
  nama: string;
  kode: string;
  lokasi: string;
  periode: string;
  tanggalSchedule: string;
  tanggalRealisasi: string;
  statusPreventive: string;
  teknisi1: string;
  teknisi2: string;
  waktuMulai: number;
  waktuSelesai: number;
  durasiDetik: number;
  status: PpmStatus;
  view: string;
}

const CATEGORY_VIEW: Record<PpmCategory, string> = {
  HVAC: 'ppm-hvac:HVAC',
  MEP: 'ppm-hvac:MEP',
  PANEL: 'ppm-hvac:PANEL',
  SIPIL: 'ppm-hvac:SIPIL',
};

function teamOf(category: PpmCategory): PpmTeam {
  return category === 'HVAC' ? 'HVAC' : category === 'SIPIL' ? 'Sipil' : 'Electrical';
}

function str(v: unknown): string {
  return v === undefined || v === null ? '' : String(v).trim();
}

function ymd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function todayWib(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return ymd(new Date(Date.now() + 7 * 3600 * 1000));
  }
}

function parseYmd(s: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || '');
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function addDays(d: Date, n: number): Date {
  const c = new Date(d);
  c.setDate(c.getDate() + n);
  return c;
}

function mondayOf(d: Date): Date {
  const c = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = (c.getDay() + 6) % 7; // Senin = 0
  return addDays(c, -dow);
}

function fmtTanggal(s: string): string {
  const d = parseYmd(s);
  if (!d) return '-';
  return d.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

export const PPM_OFFICIAL_START = '2027-01-01';

export function derivePpmStatus(
  statusPreventive: string,
  tanggalSchedule: string,
  tanggalRealisasi: string,
  today: string
): PpmStatus {
  const sp = statusPreventive.trim().toLowerCase();
  if (sp === 'selesai' || sp === 'done' || sp === 'completed' || tanggalRealisasi) return 'Selesai';
  // PPM resmi mulai 1 Januari 2027: jadwal sebelum itu masa persiapan,
  // tidak dihitung terlambat/kepatuhan resmi.
  if (tanggalSchedule && tanggalSchedule >= PPM_OFFICIAL_START && tanggalSchedule < today) return 'Terlambat';
  if (sp === 'dikerjakan' || sp === 'proses' || sp === 'in progress') return 'Dikerjakan';
  return 'Belum';
}

export function collectPpmTasks(snap: PpmTugasSnapshot, today: string): PpmTask[] {
  const sources: Array<[PpmCategory, Record<string, PpmPlanYear> | undefined]> = [
    ['HVAC', snap.ppmHvacPlans],
    ['MEP', snap.ppmMepPlans],
    ['PANEL', snap.ppmPanelPlans],
    ['SIPIL', snap.ppmSipilPlans],
  ];
  const tasks: PpmTask[] = [];
  sources.forEach(([category, plans]) => {
    if (!plans) return;
    Object.keys(plans).forEach((yearKey) => {
      const year = Number(yearKey);
      if (!year) return;
      (plans[yearKey]?.rows || []).forEach((row) => {
        (row.units || []).forEach((u) => {
          const unitId = str(u.id);
          if (!unitId) return;
          const monthIndex = Number(u.monthIndex || row.monthIndex) || 0;
          const tanggalSchedule = str(u.tanggalSchedule).slice(0, 10);
          const tanggalRealisasi = str(u.tanggalRealisasi).slice(0, 10);
          const statusPreventive = str(u.statusPreventive) || 'Terjadwal';
          tasks.push({
            key: `${category}-${year}-${monthIndex}-${unitId}`,
            category,
            team: teamOf(category),
            year,
            monthIndex,
            unitId,
            nama: str(u.namaAlat) || str(u.jenisAc) || str(u.kodeUnit) || `Unit PPM ${category}`,
            kode: str(u.kodeUnit),
            lokasi: [str(u.lokasi), str(u.ruangan)].filter(Boolean).join(' · '),
            periode: str(u.periodeService),
            tanggalSchedule,
            tanggalRealisasi,
            statusPreventive,
            teknisi1: str(u.teknisi1),
            teknisi2: str(u.teknisi2),
            waktuMulai: Number(u.waktuMulai) || 0,
            waktuSelesai: Number(u.waktuSelesai) || 0,
            durasiDetik: Number(u.durasiDetik) || 0,
            status: derivePpmStatus(statusPreventive, tanggalSchedule, tanggalRealisasi, today),
            view: CATEGORY_VIEW[category],
          });
        });
      });
    });
  });
  return tasks;
}

export function formatDurasi(totalDetik: number): string {
  const d = Math.max(0, Math.floor(totalDetik || 0));
  const h = String(Math.floor(d / 3600)).padStart(2, '0');
  const m = String(Math.floor((d % 3600) / 60)).padStart(2, '0');
  const sec = String(d % 60).padStart(2, '0');
  return `${h}:${m}:${sec}`;
}

export function timerDetik(t: { waktuMulai: number; waktuSelesai: number; durasiDetik: number }, nowMs: number): number {
  if (t.durasiDetik > 0) return t.durasiDetik;
  if (t.waktuMulai && t.waktuSelesai) return Math.max(0, Math.round((t.waktuSelesai - t.waktuMulai) / 1000));
  if (t.waktuMulai) return Math.max(0, Math.floor((nowMs - t.waktuMulai) / 1000));
  return 0;
}

const STATUS_STYLE: Record<PpmStatus, React.CSSProperties> = {
  Belum: { background: 'rgba(100,116,139,0.16)', color: '#475569' },
  Dikerjakan: { background: 'rgba(245,158,11,0.18)', color: '#b45309' },
  Selesai: { background: 'rgba(16,185,129,0.16)', color: '#047857' },
  Terlambat: { background: 'rgba(220,38,38,0.14)', color: '#b91c1c' },
};

interface Props {
  snap: PpmTugasSnapshot;
  isAdmin: boolean;
  userName: string;
  onNavigate: (view: string) => void;
  onRefresh: () => void;
}

export const PpmTugasSection: React.FC<Props> = ({ snap, isAdmin, userName, onNavigate, onRefresh }) => {
  const today = todayWib();
  const [weekOffset, setWeekOffset] = useState(0);
  const [categoryFilter, setCategoryFilter] = useState<PpmCategoryChoice>('Semua');
  const [teamFilter, setTeamFilter] = useState<'Semua' | PpmTeam>('Semua');
  const [statusFilter, setStatusFilter] = useState<'Semua' | PpmStatus>('Semua');
  const [teknisiFilter, setTeknisiFilter] = useState('');
  const [mineOnly, setMineOnly] = useState(!isAdmin);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [assignTeknisi1, setAssignTeknisi1] = useState('');
  const [assignTeknisi2, setAssignTeknisi2] = useState('');
  const [assignDate, setAssignDate] = useState(today);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [overrides, setOverrides] = useState<Record<string, Partial<PpmTask>>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());
  const hasRunningTimer = useMemo(
    () => collectPpmTasks(snap, today).some((t) => t.waktuMulai && !t.waktuSelesai) ||
      Object.values(overrides).some((o) => o.waktuMulai && !o.waktuSelesai),
    [snap, today, overrides]
  );
  useEffect(() => {
    if (!hasRunningTimer) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasRunningTimer]);

  const weekStart = useMemo(() => {
    const base = parseYmd(today) || new Date();
    return addDays(mondayOf(base), weekOffset * 7);
  }, [today, weekOffset]);
  const weekEnd = addDays(weekStart, 6);
  const weekStartYmd = ymd(weekStart);
  const weekEndYmd = ymd(weekEnd);

  const allTasks = useMemo(() => {
    const base = collectPpmTasks(snap, today);
    return base.map((t) => {
      const o = overrides[t.key];
      if (!o) return t;
      const merged = { ...t, ...o };
      merged.status = derivePpmStatus(merged.statusPreventive, merged.tanggalSchedule, merged.tanggalRealisasi, today);
      return merged;
    });
  }, [snap, today, overrides]);

  const technicianNames = useMemo(() => {
    const names = new Set<string>();
    allTasks.forEach((t) => {
      if (t.teknisi1) names.add(t.teknisi1);
      if (t.teknisi2) names.add(t.teknisi2);
    });
    (snap.portalTickets || []).forEach((t) => {
      const n = str(t.teknisiAssign);
      if (n) names.add(n);
    });
    (snap.reports || []).forEach((r) => {
      const n = str(r.nama);
      if (n) names.add(n);
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'id'));
  }, [allTasks, snap]);

  const weekTasks = useMemo(() => {
    const monthsInWeek = new Set<string>();
    for (let i = 0; i < 7; i++) {
      const d = addDays(weekStart, i);
      monthsInWeek.add(`${d.getFullYear()}-${d.getMonth() + 1}`);
    }
    return allTasks.filter((t) => {
      if (t.tanggalSchedule) {
        if (t.tanggalSchedule >= weekStartYmd && t.tanggalSchedule <= weekEndYmd) return true;
        // Terlambat dari minggu sebelumnya tetap tampil sampai selesai.
        if (weekOffset === 0 && t.status === 'Terlambat') return true;
        return false;
      }
      // Belum dijadwalkan harinya: tampil bila bulan PPM-nya masuk minggu ini,
      // supaya Kanit bisa membagi hari dan teknisi.
      return monthsInWeek.has(`${t.year}-${t.monthIndex}`) && t.status !== 'Selesai';
    });
  }, [allTasks, weekStart, weekStartYmd, weekEndYmd, weekOffset]);

  const categoryCounts = useMemo(() => {
    const c: Record<PpmCategoryChoice, number> = { Semua: weekTasks.length, HVAC: 0, SIPIL: 0, MEP: 0, ELECTRICAL: 0 };
    weekTasks.forEach((t) => {
      if (t.category === 'PANEL') c.ELECTRICAL += 1;
      else c[t.category] += 1;
    });
    return c;
  }, [weekTasks]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const me = userName.trim().toLowerCase();
    return weekTasks
      .filter((t) => categoryFilter === 'Semua' || t.category === CATEGORY_CHOICES.find((c) => c.id === categoryFilter)?.source)
      .filter((t) => teamFilter === 'Semua' || t.team === teamFilter)
      .filter((t) => statusFilter === 'Semua' || t.status === statusFilter)
      .filter((t) => !teknisiFilter || t.teknisi1 === teknisiFilter || t.teknisi2 === teknisiFilter)
      .filter(
        (t) =>
          !mineOnly ||
          !me ||
          t.teknisi1.toLowerCase().includes(me) ||
          t.teknisi2.toLowerCase().includes(me) ||
          me.includes(t.teknisi1.toLowerCase()) && t.teknisi1 !== ''
      )
      .filter(
        (t) =>
          !q ||
          `${t.nama} ${t.kode} ${t.lokasi} ${t.category} ${t.teknisi1} ${t.teknisi2}`.toLowerCase().includes(q)
      )
      .sort((a, b) => {
        const da = a.tanggalSchedule || '9999-12-31';
        const db = b.tanggalSchedule || '9999-12-31';
        if (da !== db) return da.localeCompare(db);
        return a.team.localeCompare(b.team) || a.nama.localeCompare(b.nama, 'id');
      });
  }, [weekTasks, categoryFilter, teamFilter, statusFilter, teknisiFilter, mineOnly, search, userName]);

  const counts = useMemo(() => {
    const c: Record<PpmStatus, number> = { Belum: 0, Dikerjakan: 0, Selesai: 0, Terlambat: 0 };
    weekTasks.forEach((t) => {
      c[t.status] += 1;
    });
    return c;
  }, [weekTasks]);

  const toggleSelect = (key: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const applyAssign = async () => {
    const targets = visible.filter((t) => selected.has(t.key));
    if (targets.length === 0) {
      setMessage('Pilih dulu tugas PPM yang mau dibagi (centang di kiri).');
      return;
    }
    if (!assignTeknisi1.trim() && !assignDate) {
      setMessage('Isi teknisi dan/atau tanggal hari tugasnya.');
      return;
    }
    setBusy(true);
    setMessage('');
    let ok = 0;
    const failed: string[] = [];
    for (const t of targets) {
      try {
        await callGas('assignPpmTask', {
          category: t.category,
          year: t.year,
          monthIndex: t.monthIndex,
          unitId: t.unitId,
          teknisi1: assignTeknisi1.trim() || t.teknisi1,
          teknisi2: assignTeknisi2.trim() || t.teknisi2,
          tanggalSchedule: assignDate || t.tanggalSchedule,
        });
        ok += 1;
        setOverrides((prev) => ({
          ...prev,
          [t.key]: {
            teknisi1: assignTeknisi1.trim() || t.teknisi1,
            teknisi2: assignTeknisi2.trim() || t.teknisi2,
            tanggalSchedule: assignDate || t.tanggalSchedule,
          },
        }));
      } catch (e) {
        failed.push(`${t.nama}: ${e instanceof Error ? e.message : 'gagal'}`);
      }
    }
    setBusy(false);
    setSelected(new Set());
    setMessage(
      failed.length === 0
        ? `${ok} tugas PPM berhasil dibagi${assignTeknisi1.trim() ? ` ke ${assignTeknisi1.trim()}` : ''}${assignDate ? ` hari ${fmtTanggal(assignDate)}` : ''}.`
        : `${ok} berhasil, ${failed.length} gagal. ${failed[0]}`
    );
    onRefresh();
  };

  const timerAction = async (t: PpmTask, action: 'start' | 'finish' | 'cancel') => {
    if (action === 'cancel' && !window.confirm(`Batalkan timer PPM ${t.nama}? Waktu mulai akan dihapus.`)) return;
    setBusy(true);
    setMessage('');
    try {
      const res = await callGas<{ timer?: { waktuMulai?: number | string; waktuSelesai?: number | string; durasiDetik?: number | string } }>('assignPpmTask', {
        category: t.category,
        year: t.year,
        monthIndex: t.monthIndex,
        unitId: t.unitId,
        timerAction: action,
      });
      const timer = res?.timer || {};
      const waktuMulai = Number(timer.waktuMulai) || (action === 'start' ? t.waktuMulai || Date.now() : 0);
      const waktuSelesai = Number(timer.waktuSelesai) || (action === 'finish' ? Date.now() : 0);
      const durasiDetik = Number(timer.durasiDetik) || (waktuMulai && waktuSelesai ? Math.round((waktuSelesai - waktuMulai) / 1000) : 0);
      setOverrides((prev) => ({
        ...prev,
        [t.key]: {
          ...prev[t.key],
          waktuMulai: action === 'cancel' ? 0 : waktuMulai,
          waktuSelesai: action === 'cancel' ? 0 : waktuSelesai,
          durasiDetik: action === 'cancel' ? 0 : durasiDetik,
          statusPreventive: action === 'start' ? 'Dikerjakan' : action === 'finish' ? 'Selesai' : 'Terjadwal',
          tanggalRealisasi: action === 'finish' ? today : t.tanggalRealisasi,
        },
      }));
      setNowMs(Date.now());
      setMessage(
        action === 'start'
          ? `Timer PPM ${t.nama} berjalan.`
          : action === 'finish'
            ? `PPM ${t.nama} selesai dalam ${formatDurasi(durasiDetik)}. Lengkapi form PPM bila belum.`
            : `Timer PPM ${t.nama} dibatalkan.`
      );
      onRefresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Gagal mengubah timer PPM.');
    } finally {
      setBusy(false);
    }
  };

  const downloadCsv = () => {
    const head = ['Hari/Tanggal', 'Tim', 'Kategori PPM', 'Peralatan', 'Kode Unit', 'Lokasi', 'Periode', 'Teknisi 1', 'Teknisi 2', 'Status', 'Tanggal Realisasi', 'Durasi (HH:MM:SS)'];
    const esc = (v: string) => `"${String(v || '').replace(/"/g, '""')}"`;
    const lines = [head.map(esc).join(';')].concat(
      visible.map((t) =>
        [t.tanggalSchedule, t.team, t.category, t.nama, t.kode, t.lokasi, t.periode, t.teknisi1, t.teknisi2, t.status, t.tanggalRealisasi, t.waktuMulai ? formatDurasi(timerDetik(t, Date.now())) : '']
          .map(esc)
          .join(';')
      )
    );
    const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Penugasan-PPM-${weekStartYmd}-sd-${weekEndYmd}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const printRekap = () => {
    const esc = (v: string) =>
      String(v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const rows = visible
      .map(
        (t, i) =>
          `<tr><td>${i + 1}</td><td>${esc(fmtTanggal(t.tanggalSchedule))}</td><td>${esc(t.team)}</td><td>${esc(t.category)}</td><td>${esc(t.nama)}${t.kode ? ` (${esc(t.kode)})` : ''}</td><td>${esc(t.lokasi)}</td><td>${esc(t.teknisi1)}${t.teknisi2 ? ` / ${esc(t.teknisi2)}` : ''}</td><td>${esc(t.status)}</td></tr>`
      )
      .join('');
    const html = `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><title>Penugasan PPM ${weekStartYmd}</title><style>@page{size:A4 landscape;margin:12mm}body{font-family:Arial,sans-serif;color:#0f172a;font-size:11px}h1{font-size:16px;margin:0 0 2px}p{margin:0 0 10px;color:#475569}table{width:100%;border-collapse:collapse}th,td{border:1px solid #cbd5e1;padding:5px 7px;text-align:left;vertical-align:top}th{background:#e0f2fe}.ttd{margin-top:26px;display:flex;gap:60px}.ttd div{min-width:180px}.ttd .nama{margin-top:52px;font-weight:700;text-decoration:underline}</style></head><body><h1>PENUGASAN PPM — TIM HVAC, ELECTRICAL &amp; SIPIL</h1><p>Mayapada Hospital Kuningan · Minggu ${esc(fmtTanggal(weekStartYmd))} s.d. ${esc(fmtTanggal(weekEndYmd))} · ${visible.length} tugas</p><table><thead><tr><th>No</th><th>Hari/Tanggal</th><th>Tim</th><th>Kategori</th><th>Peralatan</th><th>Lokasi</th><th>Teknisi</th><th>Status</th></tr></thead><tbody>${rows || '<tr><td colspan="8">Tidak ada tugas PPM pada filter ini.</td></tr>'}</tbody></table><div class="ttd"><div>Dibagi oleh,<div class="nama">Selamet Efendi</div>Kepala Unit FMS</div></div><script>window.onload=function(){window.print()}<\/script></body></html>`;
    const win = window.open('', '_blank');
    if (!win) {
      setMessage('Pop-up cetak terblokir browser. Izinkan pop-up lalu coba lagi.');
      return;
    }
    win.document.write(html);
    win.document.close();
  };

  const inputStyle: React.CSSProperties = {
    padding: '6px 9px',
    borderRadius: 9,
    border: '1px solid rgba(148,163,184,0.45)',
    background: 'transparent',
    color: 'inherit',
    fontSize: 12,
  };

  return (
    <div className="fms-ops-box" style={{ gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <span className="fms-ops-kicker">
          PPM Minggu Ini — Tim HVAC, Electrical &amp; Sipil ({weekTasks.length})
        </span>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button type="button" className="fms-btn-secondary" onClick={() => setWeekOffset((w) => w - 1)}>
            ← Minggu lalu
          </button>
          <button type="button" className="fms-btn-secondary" onClick={() => setWeekOffset(0)} disabled={weekOffset === 0}>
            Minggu ini
          </button>
          <button type="button" className="fms-btn-secondary" onClick={() => setWeekOffset((w) => w + 1)}>
            Minggu depan →
          </button>
        </div>
      </div>
      {today < PPM_OFFICIAL_START && (
        <div
          role="note"
          style={{
            background: 'rgba(245,158,11,0.14)', border: '1px solid rgba(245,158,11,0.55)',
            color: '#92400e', borderRadius: 10, padding: '8px 12px', fontSize: 12.5, fontWeight: 700,
          }}
        >
          PPM resmi mulai 1 Januari 2027 — Desember 2026 masa persiapan (pembagian jadwal tetap boleh,
          belum dihitung terlambat/kepatuhan resmi).
        </div>
      )}
      <small>
        {fmtTanggal(weekStartYmd)} s.d. {fmtTanggal(weekEndYmd)} · Belum {counts.Belum} · Dikerjakan {counts.Dikerjakan} ·
        Selesai {counts.Selesai} · <span style={{ color: '#b91c1c', fontWeight: 700 }}>Terlambat {counts.Terlambat}</span>
      </small>

      <div role="tablist" aria-label="Pilihan kategori PPM" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {CATEGORY_CHOICES.map((c) => {
          const active = categoryFilter === c.id;
          return (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => { setCategoryFilter(c.id); setSelected(new Set()); }}
              style={{
                padding: '7px 14px', borderRadius: 999, fontSize: 12, fontWeight: 800, cursor: 'pointer',
                border: `1px solid ${active ? '#0284c7' : 'rgba(148,163,184,0.45)'}`,
                background: active ? '#0284c7' : 'transparent',
                color: active ? '#ffffff' : 'inherit',
              }}
            >
              {c.label} ({categoryCounts[c.id]})
            </button>
          );
        })}
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <select style={inputStyle} value={teamFilter} onChange={(e) => setTeamFilter(e.target.value as 'Semua' | PpmTeam)} aria-label="Filter tim">
          <option value="Semua">Semua Tim</option>
          <option value="HVAC">Tim HVAC</option>
          <option value="Electrical">Tim Electrical</option>
          <option value="Sipil">Tim Sipil</option>
        </select>
        <select style={inputStyle} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as 'Semua' | PpmStatus)} aria-label="Filter status">
          <option value="Semua">Semua Status</option>
          <option value="Belum">Belum</option>
          <option value="Dikerjakan">Dikerjakan</option>
          <option value="Selesai">Selesai</option>
          <option value="Terlambat">Terlambat</option>
        </select>
        <select style={inputStyle} value={teknisiFilter} onChange={(e) => setTeknisiFilter(e.target.value)} aria-label="Filter teknisi">
          <option value="">Semua Teknisi</option>
          {technicianNames.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        <input
          style={{ ...inputStyle, flex: '1 1 160px' }}
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari peralatan / lokasi / teknisi…"
          aria-label="Cari tugas PPM"
        />
        <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12 }}>
          <input type="checkbox" checked={mineOnly} onChange={(e) => setMineOnly(e.target.checked)} />
          Tugas saya saja
        </label>
      </div>

      {isAdmin && (
        <div
          style={{
            display: 'flex',
            gap: 6,
            flexWrap: 'wrap',
            alignItems: 'center',
            padding: '8px 10px',
            borderRadius: 10,
            border: '1px dashed rgba(56,189,248,0.55)',
          }}
        >
          <strong style={{ fontSize: 12 }}>Bagi tugas ({selected.size} dipilih):</strong>
          <input
            style={{ ...inputStyle, flex: '1 1 150px' }}
            list="ppm-teknisi-list"
            value={assignTeknisi1}
            onChange={(e) => setAssignTeknisi1(e.target.value)}
            placeholder="Teknisi 1"
            aria-label="Teknisi 1"
          />
          <input
            style={{ ...inputStyle, flex: '1 1 130px' }}
            list="ppm-teknisi-list"
            value={assignTeknisi2}
            onChange={(e) => setAssignTeknisi2(e.target.value)}
            placeholder="Teknisi 2 (opsional)"
            aria-label="Teknisi 2"
          />
          <datalist id="ppm-teknisi-list">
            {technicianNames.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
          <input
            style={inputStyle}
            type="date"
            value={assignDate}
            onChange={(e) => setAssignDate(e.target.value)}
            aria-label="Hari/tanggal tugas"
          />
          <button type="button" className="fms-btn-primary" onClick={applyAssign} disabled={busy}>
            {busy ? 'Menyimpan…' : 'Terapkan Pembagian'}
          </button>
        </div>
      )}

      {message && <small style={{ fontWeight: 600 }}>{message}</small>}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 380, overflowY: 'auto' }}>
        {visible.length === 0 ? (
          <small>
            Tidak ada tugas PPM pada minggu/filter ini. PPM bulan berjalan yang belum dijadwalkan harinya akan tampil di
            sini untuk dibagi Kanit ke tim HVAC/Electrical/Sipil.
          </small>
        ) : (
          visible.map((t) => (
            <div
              key={t.key}
              style={{
                display: 'flex',
                gap: 8,
                alignItems: 'flex-start',
                padding: '8px 10px',
                borderRadius: 10,
                border: `1px solid ${t.status === 'Terlambat' ? 'rgba(220,38,38,0.55)' : 'rgba(148,163,184,0.3)'}`,
                fontSize: 12,
              }}
            >
              {isAdmin && (
                <input
                  type="checkbox"
                  checked={selected.has(t.key)}
                  onChange={() => toggleSelect(t.key)}
                  aria-label={`Pilih PPM ${t.nama}`}
                  style={{ marginTop: 3 }}
                />
              )}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <strong>{t.nama}</strong>
                  {t.kode && <span>({t.kode})</span>}
                  <span
                    style={{
                      fontSize: 10,
                      fontWeight: 800,
                      padding: '2px 8px',
                      borderRadius: 999,
                      background: t.team === 'HVAC' ? 'rgba(14,165,233,0.16)' : t.team === 'Sipil' ? 'rgba(234,88,12,0.16)' : 'rgba(245,158,11,0.18)',
                      color: t.team === 'HVAC' ? '#0369a1' : t.team === 'Sipil' ? '#c2410c' : '#b45309',
                    }}
                  >
                    {t.team} · {t.category}
                  </span>
                  <span style={{ fontSize: 10, fontWeight: 800, padding: '2px 8px', borderRadius: 999, ...STATUS_STYLE[t.status] }}>
                    {t.status.toUpperCase()}
                  </span>
                </div>
                <div style={{ opacity: 0.8, marginTop: 2 }}>
                  {t.lokasi || '-'}
                  {t.periode ? ` · Periode ${t.periode}` : ''} · Hari: {fmtTanggal(t.tanggalSchedule)}
                  {t.tanggalRealisasi ? ` · Realisasi ${fmtTanggal(t.tanggalRealisasi)}` : ''}
                </div>
                <div style={{ opacity: 0.8 }}>
                  Teknisi: {t.teknisi1 || 'belum dibagi'}
                  {t.teknisi2 ? ` / ${t.teknisi2}` : ''}
                </div>
                {t.waktuMulai > 0 && (
                  <div
                    aria-live="off"
                    style={{
                      marginTop: 5, display: 'inline-flex', alignItems: 'center', gap: 7,
                      padding: '4px 10px', borderRadius: 999, fontWeight: 800, fontVariantNumeric: 'tabular-nums',
                      background: t.waktuSelesai ? 'rgba(16,185,129,0.16)' : 'rgba(245,158,11,0.18)',
                      color: t.waktuSelesai ? '#047857' : '#b45309',
                    }}
                  >
                    <span>{t.waktuSelesai ? '✓ Selesai dalam' : '⏱ Timer berjalan'}</span>
                    <span style={{ fontSize: 14 }}>{formatDurasi(timerDetik(t, nowMs))}</span>
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <button type="button" className="fms-btn-secondary" onClick={() => onNavigate(t.view)}>
                  Buka Form PPM →
                </button>
                {t.status === 'Belum' || t.status === 'Terlambat' ? (
                  <button type="button" className="fms-btn-secondary" disabled={busy} onClick={() => timerAction(t, 'start')}>
                    ▶ Mulai Dikerjakan
                  </button>
                ) : t.status === 'Dikerjakan' ? (
                  <>
                    <button type="button" className="fms-btn-primary" disabled={busy} onClick={() => timerAction(t, 'finish')}>
                      ✓ Selesai
                    </button>
                    <button type="button" className="fms-btn-secondary" disabled={busy} onClick={() => timerAction(t, 'cancel')}>
                      Batalkan Timer
                    </button>
                  </>
                ) : null}
              </div>
            </div>
          ))
        )}
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <button type="button" className="fms-btn-secondary" onClick={downloadCsv}>
          Unduh Rekap CSV
        </button>
        <button type="button" className="fms-btn-secondary" onClick={printRekap}>
          Cetak Rekap A4
        </button>
        <small style={{ alignSelf: 'center' }}>
          Status Selesai otomatis dari realisasi form PPM. Pilihan kategori: HVAC = PPM HVAC, SIPIL = PPM SIPIL, MEP = PPM MEP, ELECTRICAL = PPM PANEL (tim Electrical menangani MEP + PANEL).
        </small>
      </div>
    </div>
  );
};

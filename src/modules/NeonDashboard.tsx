import React, { useEffect, useMemo, useState } from 'react';

const MODE_STORAGE_KEY = 'fms_dashboard_style_v1';

interface LegacySnapshot {
  month?: string;
  activeTab?: string;
  isSyncing?: boolean;
  session?: { username?: string; nama_lengkap?: string; role?: string } | null;
  reports?: Array<{
    id?: string;
    tim?: string;
    tanggal?: string;
    status?: string;
    prioritas?: string;
    nama?: string;
    kegiatan?: string;
  }>;
  teams?: Array<{ id?: string; label?: string }>;
  portalTickets?: Array<{ id?: string; statusInternalFms?: string }>;
  fmsAssets?: Array<{ id?: string; kondisi?: string }>;
  dailyChecklistRecords?: Array<{
    id?: string;
    kategori?: string;
    tanggal?: string;
    data?: Record<string, unknown>;
  }>;
  kwhLogs?: Array<{
    id?: string;
    tanggal?: string;
    wbp?: number;
    lwbp?: number;
    totalKwh?: number;
    pemakaianKwh?: number;
    kwh?: number;
  }>;
  pdamLogs?: Array<{
    id?: string;
    tanggal?: string;
    standMeter?: number;
    waterMeter?: number;
    pemakaianM3?: number;
  }>;
  solarLogs?: Array<{
    id?: string;
    tanggal?: string;
    levelLiter?: number;
    persentase?: number;
  }>;
}

interface FmsWindow extends Window {
  __FMS_GET_SNAPSHOT__?: () => LegacySnapshot;
  __FMS_NAVIGATE__?: (tab: string) => void;
  __FMS_SYNC__?: (opts?: { hydrateModules?: boolean; forceModules?: boolean }) => void;
}

function getWin(): FmsWindow {
  return window as unknown as FmsWindow;
}

function readMode(): 'neon' | 'classic' {
  try {
    return localStorage.getItem(MODE_STORAGE_KEY) === 'classic' ? 'classic' : 'neon';
  } catch {
    return 'neon';
  }
}

function smoothSpline(pts: Array<[number, number]>): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  let d = `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) {
    const cx = ((pts[i - 1][0] + pts[i][0]) / 2).toFixed(1);
    d += ` C ${cx} ${pts[i - 1][1].toFixed(1)}, ${cx} ${pts[i][1].toFixed(1)}, ${pts[i][0].toFixed(1)} ${pts[i][1].toFixed(1)}`;
  }
  return d;
}

function fmtShortDate(iso: string): string {
  if (!iso || iso.length < 10) return iso || '-';
  const parts = iso.slice(0, 10).split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}`;
}

export const NeonDashboard: React.FC = () => {
  const [mode, setMode] = useState<'neon' | 'classic'>(readMode);
  const [snap, setSnap] = useState<LegacySnapshot | null>(null);
  const [selectedBarIdx, setSelectedBarIdx] = useState<number | null>(null);

  useEffect(() => {
    const pull = () => {
      const fn = getWin().__FMS_GET_SNAPSHOT__;
      if (typeof fn === 'function') {
        try {
          setSnap(fn());
        } catch {
          // ignore snapshot read errors
        }
      }
    };
    pull();
    const timer = window.setInterval(pull, 900);
    return () => window.clearInterval(timer);
  }, []);

  // Toggle visibility of classic dashboard element cleanly without deleting it
  useEffect(() => {
    const classicEl = document.querySelector<HTMLElement>('[data-fms-classic-dashboard="1"]');
    if (!classicEl) return;
    const isDashboard = !snap?.activeTab || snap.activeTab === 'dashboard';
    const isLoggedIn = Boolean(snap?.session);
    if (isLoggedIn && isDashboard && mode === 'neon') {
      classicEl.style.display = 'none';
    } else {
      classicEl.style.display = '';
    }
    return () => {
      classicEl.style.display = '';
    };
  }, [mode, snap?.activeTab, snap?.session]);

  const toggleMode = (next: 'neon' | 'classic') => {
    setMode(next);
    try {
      localStorage.setItem(MODE_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  };

  const nav = (tab: string) => {
    try {
      getWin().__FMS_NAVIGATE__?.(tab);
    } catch {
      // ignore
    }
  };

  const syncNow = () => {
    try {
      getWin().__FMS_SYNC__?.({ hydrateModules: true, forceModules: true });
    } catch {
      // ignore
    }
  };

  const metrics = useMemo(() => {
    const month = snap?.month || new Date().toISOString().slice(0, 7);
    const allReports = Array.isArray(snap?.reports) ? snap.reports : [];
    const monthReports = allReports.filter((r) => !month || String(r.tanggal || '').startsWith(month));
    const reports = monthReports.length > 0 ? monthReports : allReports;

    const totalReports = reports.length;
    const doneReports = reports.filter((r) => String(r.status || '').toLowerCase() === 'selesai').length;
    const activeReports = Math.max(0, totalReports - doneReports);
    const slaPct = totalReports > 0 ? (doneReports / totalReports) * 100 : 100;

    // Team distribution
    const teamCounts = new Map<string, number>();
    for (const r of reports) {
      const k = String(r.tim || 'Lainnya').trim() || 'Lainnya';
      teamCounts.set(k, (teamCounts.get(k) || 0) + 1);
    }
    const teamEntries = Array.from(teamCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);
    const donutColors = ['#0ea5e9', '#14f1d9', '#3b82f6', '#0d9488'];
    const teamDist = teamEntries.map(([name, count], idx) => ({
      name,
      count,
      pct: totalReports > 0 ? Math.round((count / totalReports) * 100) : 0,
      color: donutColors[idx % donutColors.length],
    }));

    // Daily trend (last 7 dates with reports)
    const dayMap = new Map<string, { total: number; done: number }>();
    for (const r of reports) {
      const d = String(r.tanggal || '').slice(0, 10);
      if (!d) continue;
      const cur = dayMap.get(d) || { total: 0, done: 0 };
      cur.total += 1;
      if (String(r.status || '').toLowerCase() === 'selesai') cur.done += 1;
      dayMap.set(d, cur);
    }
    const sortedDays = Array.from(dayMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(-7);
    const waveDays =
      sortedDays.length >= 2
        ? sortedDays.map(([d, v]) => ({ label: fmtShortDate(d), total: v.total, done: v.done }))
        : [
            { label: 'H-6', total: 0, done: 0 },
            { label: 'H-5', total: 0, done: 0 },
            { label: 'H-4', total: 0, done: 0 },
            { label: 'H-3', total: 0, done: 0 },
            { label: 'H-2', total: 0, done: 0 },
            { label: 'H-1', total: 0, done: 0 },
            { label: 'Hari Ini', total: totalReports, done: doneReports },
          ];

    // Energy (kWh logs)
    const kwhLogs = Array.isArray(snap?.kwhLogs) ? snap.kwhLogs : [];
    const monthKwh = kwhLogs
      .filter((k) => !month || String(k.tanggal || '').startsWith(month))
      .sort((a, b) => String(a.tanggal || '').localeCompare(String(b.tanggal || '')));

    const kwhDaily: Array<{ label: string; value: number }> = [];
    for (let i = 0; i < monthKwh.length; i++) {
      const cur = monthKwh[i];
      const explicitUse = Number(cur.pemakaianKwh || cur.kwh || 0);
      let val = explicitUse;
      if (!val && i > 0) {
        const prevTot = Number(monthKwh[i - 1].totalKwh || (Number(monthKwh[i - 1].wbp || 0) + Number(monthKwh[i - 1].lwbp || 0)));
        const curTot = Number(cur.totalKwh || (Number(cur.wbp || 0) + Number(cur.lwbp || 0)));
        if (curTot > prevTot) val = Math.round(curTot - prevTot);
      }
      if (val > 0) {
        kwhDaily.push({ label: fmtShortDate(String(cur.tanggal || '')), value: Math.round(val) });
      }
    }
    const totalKwhMonth = kwhDaily.reduce((acc, x) => acc + x.value, 0);
    const barSeries =
      kwhDaily.length >= 2
        ? kwhDaily.slice(-6)
        : waveDays.slice(-6).map((d) => ({ label: d.label, value: d.total }));
    const barUnit = kwhDaily.length >= 2 ? 'kWh' : 'laporan';

    // Solar latest
    const solarLogs = Array.isArray(snap?.solarLogs) ? snap.solarLogs : [];
    const latestSolar = [...solarLogs].sort((a, b) => String(b.tanggal || '').localeCompare(String(a.tanggal || '')))[0];
    const solarPct =
      latestSolar && typeof latestSolar.persentase === 'number'
        ? `${Math.round(latestSolar.persentase)}%`
        : latestSolar && typeof latestSolar.levelLiter === 'number'
          ? `${Math.round((latestSolar.levelLiter / 5000) * 100)}%`
          : '—';

    // Chiller / Daily Checklist latest
    const checklists = Array.isArray(snap?.dailyChecklistRecords) ? snap.dailyChecklistRecords : [];
    const chillerLogs = checklists.filter((c) => /chiller/i.test(String(c.kategori || '')));
    const latestChiller = [...chillerLogs].sort((a, b) => String(b.tanggal || '').localeCompare(String(a.tanggal || '')))[0];
    let chillerBadge = `${chillerLogs.length} Log`;
    if (latestChiller?.data && typeof latestChiller.data === 'object') {
      const vals = Object.entries(latestChiller.data);
      const supplyEntry = vals.find(([k]) => /supply|chws|out/i.test(k) && Number(latestChiller.data?.[k]) > 0);
      if (supplyEntry) {
        const num = Number(supplyEntry[1]);
        const cVal = num > 30 ? ((num - 32) * 5) / 9 : num;
        chillerBadge = `${cVal.toFixed(1).replace('.', ',')}°C`;
      }
    }

    const totalAssets = Array.isArray(snap?.fmsAssets) ? snap.fmsAssets.length : 0;
    const openTickets = (Array.isArray(snap?.portalTickets) ? snap.portalTickets : []).filter(
      (t) => String(t.statusInternalFms || '').toLowerCase() !== 'selesai'
    ).length;

    return {
      month,
      totalReports,
      doneReports,
      activeReports,
      slaPct,
      teamDist,
      waveDays,
      totalKwhMonth,
      barSeries,
      barUnit,
      solarPct,
      chillerBadge,
      totalAssets,
      openTickets,
    };
  }, [snap]);

  // Only render when logged in & on Home dashboard tab
  if (!snap?.session) return null;
  if (snap.activeTab && snap.activeTab !== 'dashboard') return null;

  if (mode === 'classic') {
    return (
      <div className="mb-3 flex items-center justify-end">
        <button
          type="button"
          onClick={() => toggleMode('neon')}
          className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-extrabold text-white shadow-lg cursor-pointer transition hover:brightness-110"
          style={{ background: 'linear-gradient(90deg, #ef5ef2 0%, #6366f1 100%)' }}
        >
          <span>✦</span>
          <span>Aktifkan Dashboard Neon</span>
        </button>
      </div>
    );
  }

  // Wave chart SVG math
  const waveW = 620;
  const waveH = 190;
  const padL = 34;
  const padR = 18;
  const padT = 30;
  const padB = 26;
  const maxY = Math.max(5, ...metrics.waveDays.map((d) => Math.max(d.total, d.done))) * 1.25;
  const toWavePts = (vals: number[]): Array<[number, number]> =>
    vals.map((v, i) => [
      padL + (i / Math.max(1, vals.length - 1)) * (waveW - padL - padR),
      padT + (1 - v / maxY) * (waveH - padT - padB),
    ]);
  const donePts = toWavePts(metrics.waveDays.map((d) => d.done));
  const totalPts = toWavePts(metrics.waveDays.map((d) => d.total));
  const peakIdx = metrics.waveDays.reduce(
    (best, d, i, arr) => (d.done >= arr[best].done ? i : best),
    0
  );
  const peakPt = donePts[peakIdx] || [waveW / 2, waveH / 2];
  const peakVal = metrics.waveDays[peakIdx]?.done ?? 0;

  // Bar chart SVG math
  const barWTotal = 310;
  const barHTotal = 215;
  const bPadL = 14;
  const bPadR = 14;
  const bPadT = 14;
  const bPadB = 28;
  const bPlotW = barWTotal - bPadL - bPadR;
  const bPlotH = barHTotal - bPadT - bPadB;
  const barMax = Math.max(1, ...metrics.barSeries.map((b) => b.value)) * 1.15;
  const barStep = bPlotW / Math.max(1, metrics.barSeries.length);
  const activeBar =
    selectedBarIdx !== null && metrics.barSeries[selectedBarIdx]
      ? metrics.barSeries[selectedBarIdx]
      : metrics.barSeries[metrics.barSeries.length - 1];

  // Donut arcs
  const circ = 2 * Math.PI * 56; // 351.86
  let donutOffset = 0;

  return (
    <section
      className="fms-neon-shell rounded-3xl p-4 sm:p-5 mb-5 text-[#eef2ff]"
      style={{
        background: '#121526',
        border: '1px solid rgba(148, 163, 184, 0.14)',
        boxShadow: '0 24px 60px rgba(8, 10, 24, 0.5)',
      }}
    >
      {/* TOP BAR WITH QUICK NAV + CLASSIC TOGGLE */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-4 border-b border-white/10">
        <div className="flex items-center gap-3">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center text-xs font-extrabold text-white shadow-lg"
            style={{ background: 'linear-gradient(135deg, #f362f5 0%, #6366f1 100%)' }}
          >
            FMS
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-white">
                FMS MHKN Command Center
              </h2>
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-400/25">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                Live · {metrics.month}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              {metrics.totalAssets} Aset FMS · {metrics.openTickets} Tiket Portal Aktif
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => nav('reports')}
            className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#1b2038] hover:bg-[#242b4a] text-slate-200 border border-white/10 cursor-pointer"
          >
            Laporan
          </button>
          <button
            type="button"
            onClick={() => nav('daily-checklist')}
            className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#1b2038] hover:bg-[#242b4a] text-slate-200 border border-white/10 cursor-pointer"
          >
            Ceklis Harian
          </button>
          <button
            type="button"
            onClick={() => nav('utilities')}
            className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#1b2038] hover:bg-[#242b4a] text-slate-200 border border-white/10 cursor-pointer"
          >
            Utilitas
          </button>
          <button
            type="button"
            onClick={syncNow}
            className="px-3 py-1.5 rounded-xl text-xs font-bold text-white cursor-pointer hover:brightness-110"
            style={{ background: 'linear-gradient(90deg, #1af2d9 0%, #5c83ff 100%)' }}
          >
            {snap?.isSyncing ? 'Menyinkronkan...' : '↻ Sync'}
          </button>
          <button
            type="button"
            onClick={() => toggleMode('classic')}
            className="px-3 py-1.5 rounded-xl text-xs font-bold bg-white/10 hover:bg-white/15 text-fuchsia-200 border border-fuchsia-400/30 cursor-pointer"
            title="Kembali ke tampilan dashboard klasik"
          >
            ⇄ Mode Klasik
          </button>
        </div>
      </div>

      {/* MAIN BENTO GRID (8 + 4 COLS) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* LEFT + CENTER (8 COLS) */}
        <div className="xl:col-span-8 flex flex-col gap-4">
          {/* TOP KPI ROW */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            {/* Gradient Card 1: Magenta -> Purple */}
            <button
              type="button"
              onClick={() => nav('reports')}
              className="md:col-span-4 text-left rounded-2xl p-5 flex flex-col justify-between min-h-[126px] text-white cursor-pointer transition-transform hover:-translate-y-0.5"
              style={{
                background: 'linear-gradient(125deg, #f362f5 0%, #c66cf9 45%, #8f6bff 100%)',
                boxShadow: '0 14px 32px rgba(198, 108, 249, 0.28)',
              }}
            >
              <div className="text-xs font-semibold text-white/90">SLA Laporan Selesai</div>
              <div className="text-3xl font-extrabold font-mono-tabular tracking-tight mt-1">
                {metrics.slaPct.toFixed(1).replace('.', ',')}%
              </div>
              <div className="text-xs text-white/90 mt-1 font-medium">
                {metrics.doneReports} dari {metrics.totalReports} tugas tuntas
              </div>
            </button>

            {/* Gradient Card 2: Cyan -> Electric Blue */}
            <button
              type="button"
              onClick={() => nav('utilities')}
              className="md:col-span-4 text-left rounded-2xl p-5 flex flex-col justify-between min-h-[126px] text-white cursor-pointer transition-transform hover:-translate-y-0.5"
              style={{
                background: 'linear-gradient(125deg, #1af2d9 0%, #2fd0f5 50%, #5c83ff 100%)',
                boxShadow: '0 14px 32px rgba(47, 208, 245, 0.25)',
              }}
            >
              <div className="text-xs font-semibold text-white/95">
                {metrics.totalKwhMonth > 0 ? 'Konsumsi Listrik Bulan Ini' : 'Total Aset FMS Terdata'}
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold font-mono-tabular tracking-tight mt-1">
                {metrics.totalKwhMonth > 0
                  ? `${metrics.totalKwhMonth.toLocaleString('id-ID')}`
                  : `${metrics.totalAssets}`}
                <span className="text-xs font-semibold text-white/90 ml-1">
                  {metrics.totalKwhMonth > 0 ? 'kWh' : 'Unit'}
                </span>
              </div>
              <div className="text-xs text-white/90 mt-1 font-medium">
                {metrics.totalKwhMonth > 0 ? 'Rekap Meter PLN Aktif' : 'Klik untuk buka Utilitas'}
              </div>
            </button>

            {/* Stacked 2 Mini Dark Pills */}
            <div className="md:col-span-4 flex flex-col justify-between gap-3">
              <button
                type="button"
                onClick={() => nav('daily-checklist')}
                className="flex-1 rounded-2xl px-4 py-3 flex items-center justify-between gap-3 bg-[#181c32] border border-white/10 hover:border-fuchsia-400/40 cursor-pointer transition"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className="w-9 h-9 rounded-full flex items-center justify-center text-white text-xs font-extrabold shrink-0"
                    style={{ background: 'linear-gradient(135deg, #f05cf3, #9b6bff)' }}
                  >
                    ❄
                  </span>
                  <span className="text-xs font-bold text-slate-200 truncate">Chiller Plant</span>
                </div>
                <span className="text-xs font-extrabold font-mono-tabular px-2.5 py-1 rounded-full bg-fuchsia-500/20 text-fuchsia-300">
                  {metrics.chillerBadge}
                </span>
              </button>

              <button
                type="button"
                onClick={() => nav('utilities')}
                className="flex-1 rounded-2xl px-4 py-3 flex items-center justify-between gap-3 bg-[#181c32] border border-white/10 hover:border-cyan-400/40 cursor-pointer transition"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className="w-9 h-9 rounded-full flex items-center justify-center text-white text-xs font-extrabold shrink-0"
                    style={{ background: 'linear-gradient(135deg, #1af2d9, #4c86ff)' }}
                  >
                    ⛽
                  </span>
                  <span className="text-xs font-bold text-slate-200 truncate">Tangki Solar</span>
                </div>
                <span className="text-xs font-extrabold font-mono-tabular px-2.5 py-1 rounded-full bg-cyan-500/20 text-cyan-300">
                  {metrics.solarPct}
                </span>
              </button>
            </div>
          </div>

          {/* MIDDLE WIDE CARD: DUAL GLOWING SMOOTH WAVE LINE CHART */}
          <div className="rounded-2xl p-5 bg-[#181c32] border border-white/10 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-white">Laporan Masuk vs Laporan Selesai</h3>
              <div className="flex items-center gap-4 text-xs text-slate-400">
                <span className="inline-flex items-center gap-2">
                  <span className="w-4 h-0.5 bg-cyan-400 inline-block" />
                  Selesai
                </span>
                <span className="inline-flex items-center gap-2">
                  <span className="w-4 border-t-2 border-dotted border-fuchsia-400 inline-block" />
                  Total Masuk
                </span>
              </div>
            </div>

            <div className="w-full overflow-x-auto">
              <svg viewBox={`0 0 ${waveW} ${waveH}`} className="w-full min-w-[440px] h-auto overflow-visible">
                {[0.25, 0.5, 0.75, 1].map((f) => {
                  const y = padT + (1 - f) * (waveH - padT - padB);
                  const lbl = Math.round(maxY * f);
                  return (
                    <g key={f}>
                      <line
                        x1={padL}
                        y1={y}
                        x2={waveW - padR}
                        y2={y}
                        stroke="rgba(148,163,184,0.10)"
                        strokeWidth="1"
                      />
                      <text x={padL - 8} y={y + 4} textAnchor="end" fontSize="11" fill="#64748b">
                        {lbl}
                      </text>
                    </g>
                  );
                })}
                <path
                  d={smoothSpline(totalPts)}
                  fill="none"
                  stroke="#c084fc"
                  strokeWidth="2"
                  strokeDasharray="3 4"
                  opacity="0.85"
                />
                <path
                  d={smoothSpline(donePts)}
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth="2.8"
                  style={{ filter: 'drop-shadow(0 0 8px rgba(56,189,248,0.55))' }}
                />
                <circle cx={peakPt[0]} cy={peakPt[1]} r="10" fill="#22d3ee" opacity="0.26" />
                <circle cx={peakPt[0]} cy={peakPt[1]} r="4.5" fill="#67e8f9" stroke="#ffffff" strokeWidth="1.5" />
                <g transform={`translate(${Math.min(waveW - 96, Math.max(padL, peakPt[0] - 42))}, ${Math.max(2, peakPt[1] - 36)})`}>
                  <rect
                    width="84"
                    height="24"
                    rx="7"
                    fill="#d946ef"
                    style={{ filter: 'drop-shadow(0 0 10px rgba(217,70,239,0.55))' }}
                  />
                  <text x="42" y="16" textAnchor="middle" fontSize="11" fontWeight="800" fill="#ffffff">
                    Max = {peakVal}
                  </text>
                </g>
                {donePts.map((pt, i) => (
                  <text key={i} x={pt[0]} y={waveH - 6} textAnchor="middle" fontSize="11" fill="#64748b">
                    {metrics.waveDays[i]?.label}
                  </text>
                ))}
              </svg>
            </div>
          </div>

          {/* BOTTOM ROW: 2 GLOWING DONUTS */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Left Donut: Distribusi Laporan per Tim */}
            <div className="rounded-2xl p-5 bg-[#181c32] border border-white/10 flex flex-col justify-between gap-4">
              <h3 className="text-sm font-extrabold text-white">Distribusi Laporan per Tim</h3>
              <div className="flex items-center justify-between gap-4 flex-wrap sm:flex-nowrap">
                <div className="relative w-36 h-36 shrink-0 mx-auto sm:mx-0">
                  <svg
                    viewBox="0 0 160 160"
                    className="w-full h-full -rotate-90"
                    style={{ filter: 'drop-shadow(0 0 8px rgba(45,212,191,0.35))' }}
                  >
                    <circle cx="80" cy="80" r="56" fill="none" stroke="#242b48" strokeWidth="20" />
                    {metrics.teamDist.map((seg) => {
                      const len = (seg.pct / 100) * circ;
                      const curOff = donutOffset;
                      donutOffset += len;
                      return (
                        <circle
                          key={seg.name}
                          cx="80"
                          cy="80"
                          r="56"
                          fill="none"
                          stroke={seg.color}
                          strokeWidth="20"
                          strokeDasharray={`${len.toFixed(1)} ${circ.toFixed(1)}`}
                          strokeDashoffset={(-curOff).toFixed(1)}
                        />
                      );
                    })}
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-xl font-extrabold text-white font-mono-tabular">
                      {metrics.totalReports}
                    </span>
                    <span className="text-[11px] text-slate-400">Laporan</span>
                  </div>
                </div>

                <div className="space-y-2 text-xs flex-1 min-w-[120px]">
                  {metrics.teamDist.length > 0 ? (
                    metrics.teamDist.map((seg) => (
                      <div key={seg.name} className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 text-slate-200 truncate">
                          <span
                            className="w-3 h-3 rounded-full border-[3px] shrink-0"
                            style={{ borderColor: seg.color }}
                          />
                          <span className="truncate">{seg.name}</span>
                        </span>
                        <strong className="font-mono-tabular text-slate-300">{seg.pct}%</strong>
                      </div>
                    ))
                  ) : (
                    <div className="text-slate-400">Belum ada laporan bulan ini.</div>
                  )}
                </div>
              </div>
            </div>

            {/* Right Thick-Ring Neon Magenta Gauge: SLA Tuntas vs Proses */}
            <div className="rounded-2xl p-5 bg-[#181c32] border border-white/10 flex flex-col justify-between gap-4">
              <h3 className="text-sm font-extrabold text-white">SLA Tuntas vs Proses</h3>
              <div className="flex items-center justify-between gap-4 flex-wrap sm:flex-nowrap">
                <div className="relative w-36 h-36 shrink-0 mx-auto sm:mx-0">
                  <svg
                    viewBox="0 0 160 160"
                    className="w-full h-full -rotate-90"
                    style={{ filter: 'drop-shadow(0 0 10px rgba(232,121,249,0.5))' }}
                  >
                    <defs>
                      <linearGradient id="fmsNeonMag" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="#f042ff" />
                        <stop offset="100%" stopColor="#8b5cf6" />
                      </linearGradient>
                    </defs>
                    <circle cx="80" cy="80" r="56" fill="none" stroke="#a855f7" strokeWidth="7" opacity="0.4" />
                    <circle
                      cx="80"
                      cy="80"
                      r="56"
                      fill="none"
                      stroke="url(#fmsNeonMag)"
                      strokeWidth="19"
                      strokeDasharray={circ.toFixed(1)}
                      strokeDashoffset={(circ * (1 - metrics.slaPct / 100)).toFixed(1)}
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-[11px] text-slate-400">Selesai</span>
                    <span className="text-xl font-extrabold text-white font-mono-tabular">
                      {metrics.doneReports}
                    </span>
                  </div>
                </div>

                <div className="space-y-3 text-xs flex-1 min-w-[120px]">
                  <div className="flex items-center gap-2.5">
                    <span className="w-3.5 h-3.5 rounded-full border-[3px] border-fuchsia-400 shrink-0" />
                    <div>
                      <div className="font-extrabold text-white font-mono-tabular">
                        {metrics.slaPct.toFixed(1).replace('.', ',')}%
                      </div>
                      <div className="text-slate-400">Tuntas ({metrics.doneReports})</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="w-3.5 h-3.5 rounded-full border-[3px] border-purple-500 shrink-0" />
                    <div>
                      <div className="font-extrabold text-white font-mono-tabular">
                        {(100 - metrics.slaPct).toFixed(1).replace('.', ',')}%
                      </div>
                      <div className="text-slate-400">Proses / Oper ({metrics.activeReports})</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN (4 COLS): OVERLAPPING MOUNTAIN WAVE + VERTICAL GRADIENT BAR CHART */}
        <div className="xl:col-span-4 flex flex-col gap-4">
          {/* Top Right: Overlapping Mountain Wave */}
          <div className="rounded-2xl p-5 bg-[#181c32] border border-white/10 flex flex-col justify-between gap-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-white">Beban Chiller &amp; Utilitas</h3>
              <span className="text-xs font-bold text-cyan-300">{metrics.chillerBadge}</span>
            </div>

            <svg viewBox="0 0 320 146" className="w-full h-auto overflow-visible">
              <defs>
                <linearGradient id="fmsMtnViolet" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#8b5cf6" stopOpacity="0.72" />
                  <stop offset="100%" stopColor="#8b5cf6" stopOpacity="0.02" />
                </linearGradient>
                <linearGradient id="fmsMtnCyan" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.78" />
                  <stop offset="100%" stopColor="#22d3ee" stopOpacity="0.03" />
                </linearGradient>
              </defs>
              <path
                d="M 0 132 L 0 84 C 35 58, 55 108, 95 90 C 135 72, 155 106, 195 70 C 235 40, 265 96, 320 60 L 320 132 Z"
                fill="url(#fmsMtnViolet)"
              />
              <path
                d="M 0 84 C 35 58, 55 108, 95 90 C 135 72, 155 106, 195 70 C 235 40, 265 96, 320 60"
                fill="none"
                stroke="#a78bfa"
                strokeWidth="2"
              />
              <path
                d="M 0 132 L 0 106 C 45 94, 85 116, 130 76 C 160 42, 195 46, 228 94 C 260 118, 290 76, 320 52 L 320 132 Z"
                fill="url(#fmsMtnCyan)"
              />
              <path
                d="M 0 106 C 45 94, 85 116, 130 76 C 160 42, 195 46, 228 94 C 260 118, 290 76, 320 52"
                fill="none"
                stroke="#22d3ee"
                strokeWidth="2.4"
                style={{ filter: 'drop-shadow(0 0 8px rgba(34,211,238,0.55))' }}
              />
              <circle cx="170" cy="52" r="10" fill="#22d3ee" opacity="0.25" />
              <circle cx="170" cy="52" r="4.5" fill="#67e8f9" stroke="#ffffff" strokeWidth="1.5" />
              <g transform="translate(102, 6)">
                <rect width="134" height="34" rx="8" fill="url(#fmsMtnCyan)" stroke="#67e8f9" strokeWidth="1" />
                <text x="67" y="14" textAnchor="middle" fontSize="10" fill="#e0f2fe" fontWeight="600">
                  Solar · Chiller
                </text>
                <text x="67" y="28" textAnchor="middle" fontSize="12" fill="#ffffff" fontWeight="800">
                  {metrics.solarPct} · {metrics.chillerBadge}
                </text>
              </g>
            </svg>

            <button
              type="button"
              onClick={() => nav('daily-checklist')}
              className="w-full py-2.5 px-4 rounded-xl bg-[#222845] hover:bg-[#2a3154] text-xs font-semibold text-slate-200 flex items-center justify-between cursor-pointer transition-colors"
            >
              <span>Lihat Detail Chiller &amp; Ceklis</span>
              <span className="text-cyan-400 font-extrabold tracking-widest">···</span>
            </button>
          </div>

          {/* Bottom Right: Vertical Cyan -> Violet Gradient Bar Chart */}
          <div className="rounded-2xl p-5 bg-[#181c32] border border-white/10 flex flex-col justify-between gap-3 flex-1">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-white">
                {metrics.barUnit === 'kWh' ? 'Konsumsi Listrik / Hari' : 'Volume Laporan / Hari'}
              </h3>
              <span className="text-xs font-extrabold font-mono-tabular text-cyan-300">
                {activeBar ? `${activeBar.label}: ${activeBar.value.toLocaleString('id-ID')} ${metrics.barUnit}` : '—'}
              </span>
            </div>

            <svg viewBox={`0 0 ${barWTotal} ${barHTotal}`} className="w-full h-auto">
              <defs>
                <linearGradient id="fmsBarGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#19f3d8" />
                  <stop offset="55%" stopColor="#38bdf8" />
                  <stop offset="100%" stopColor="#6d5dfc" />
                </linearGradient>
              </defs>
              {[0.25, 0.5, 0.75, 1].map((f) => {
                const y = bPadT + bPlotH * (1 - f);
                return (
                  <line
                    key={f}
                    x1={bPadL}
                    y1={y}
                    x2={barWTotal - bPadR}
                    y2={y}
                    stroke="rgba(148,163,184,0.09)"
                    strokeWidth="1"
                  />
                );
              })}
              {metrics.barSeries.map((b, i) => {
                const bh = Math.max(8, (b.value / barMax) * bPlotH);
                const x = bPadL + i * barStep + (barStep - 18) / 2;
                const y = bPadT + bPlotH - bh;
                const isSel = selectedBarIdx === i;
                return (
                  <g
                    key={`${b.label}-${i}`}
                    onClick={() => setSelectedBarIdx(i)}
                    style={{ cursor: 'pointer' }}
                  >
                    <rect
                      x={x}
                      y={y}
                      width="18"
                      height={bh}
                      rx="6"
                      fill="url(#fmsBarGrad)"
                      opacity={selectedBarIdx === null || isSel ? 1 : 0.55}
                    />
                    <text
                      x={x + 9}
                      y={barHTotal - 8}
                      textAnchor="middle"
                      fontSize="11"
                      fill={isSel ? '#67e8f9' : '#94a3b8'}
                      fontWeight={isSel ? '700' : '500'}
                    >
                      {b.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      </div>
    </section>
  );
};

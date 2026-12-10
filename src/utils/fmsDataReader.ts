import { callGas, getStoredSessionToken } from '../services/gasBridge';

export interface AssetRecord {
  id: string;
  no?: number;
  kategori: string;
  namaItem: string;
  serialNumber: string;
  merk: string;
  typeSpec: string;
  lokasi: string;
  moveableType: string;
  picture?: string;
}

export interface ReportRecord {
  id: string;
  tanggal: string;
  nama: string;
  tim: string;
  status: string;
  judul?: string;
  deskripsi?: string;
}

export interface UtilityLog {
  tanggal: string;
  pemakaian?: number;
  pemakaianKwh?: number;
  totalKwh?: number;
  pemakaianM3?: number;
  volumeLiter?: number;
  levelPersen?: number;
  biaya?: number;
}

export interface BiomedisSummary {
  total: number;
  aktif: number;
  perbaikan: number;
}

export interface QuizSubmission {
  nama: string;
  tim?: string;
  team?: string;
  score?: number;
  skor?: number;
  total?: number;
  weekKey?: string;
}

export interface UtilityAnomaly {
  id: string;
  metric: 'Listrik KWH' | 'Air PDAM' | 'Tangki Solar';
  severity: 'critical' | 'warning' | 'ok';
  title: string;
  detail: string;
  deltaPercent: number;
}

export interface FloorSummary {
  floorKey: string;
  floorLabel: string;
  order: number;
  assets: AssetRecord[];
  categoryCounts: Record<string, number>;
  openReports: number;
  urgentReports: number;
  status: 'normal' | 'attention' | 'alert';
}

export interface SmartDashboardSnapshot {
  healthScore: number;
  totalAssets: number;
  totalBiomedis: BiomedisSummary;
  totalReports: number;
  doneReports: number;
  processReports: number;
  urgentReports: number;
  kwhSeries: Array<{ label: string; value: number }>;
  pdamSeries: Array<{ label: string; value: number }>;
  solarSeries: Array<{ label: string; value: number }>;
  kwhDeltaPct: number | null;
  pdamDeltaPct: number | null;
  latestSolarPct: number | null;
  anomalies: UtilityAnomaly[];
  floors: FloorSummary[];
  teamLeaderboard: Array<{ team: string; done: number; total: number; rate: number }>;
  memberLeaderboard: Array<{ name: string; team: string; done: number }>;
  quizStats: {
    participants: number;
    avgScore: number;
    topScorers: Array<{ name: string; team: string; score: number }>;
  };
  offlineQueueCount: number;
}

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function normalizeFloor(lokasiRaw: string): { key: string; label: string; order: number } {
  const s = (lokasiRaw || '').trim().toLowerCase();
  if (!s) return { key: 'OTHER', label: 'Area Umum / Lainnya', order: -10 };
  if (s.includes('atap') || s.includes('roof')) {
    return { key: 'ROOF', label: 'Rooftop / Lt. Atap', order: 110 };
  }
  if (s.includes('basement') || s.includes('b2') || s.includes('b1') || s.includes('bsm')) {
    if (s.includes('2')) return { key: 'B2', label: 'Basement B2', order: -2 };
    return { key: 'B1', label: 'Basement B1', order: -1 };
  }
  const ltMatch = s.match(/(?:lantai|lt\.?|floor|fl\.?)\s*(\d{1,2})/i);
  if (ltMatch) {
    const num = parseInt(ltMatch[1], 10);
    if (Number.isFinite(num) && num >= 1 && num <= 20) {
      return { key: `LT${num}`, label: `Lantai ${num}`, order: num };
    }
  }
  if (s.includes('ground') || s.includes('lobby') || s.includes('igd') || s.includes('ugd')) {
    return { key: 'LT1', label: 'Lantai 1', order: 1 };
  }
  if (s.includes('genset') || s.includes('chiller') || s.includes('pompa') || s.includes('stp') || s.includes('wwtp')) {
    return { key: 'UTILITY', label: 'Ruang Utilitas / MEP', order: 0 };
  }
  return { key: 'OTHER', label: 'Area Umum / Lainnya', order: -10 };
}

function extractNumericValue(item: Record<string, unknown>, keys: string[]): number {
  for (const k of keys) {
    const val = Number(item[k]);
    if (Number.isFinite(val) && val > 0) return val;
  }
  return 0;
}

function computeSeriesAndAnomaly(
  logs: Array<Record<string, unknown>>,
  valueKeys: string[],
  metric: 'Listrik KWH' | 'Air PDAM' | 'Tangki Solar',
  unit: string
): {
  series: Array<{ label: string; value: number }>;
  deltaPct: number | null;
  anomaly: UtilityAnomaly;
} {
  const sorted = [...logs]
    .filter((x) => x && typeof x.tanggal === 'string')
    .sort((a, b) => String(a.tanggal).localeCompare(String(b.tanggal)));

  const recent = sorted.slice(-14);
  const series = recent.map((item) => ({
    label: String(item.tanggal || '').slice(5),
    value: extractNumericValue(item, valueKeys),
  }));

  const nonZero = series.filter((s) => s.value > 0);
  if (nonZero.length < 4) {
    return {
      series,
      deltaPct: null,
      anomaly: {
        id: metric,
        metric,
        severity: 'ok',
        title: `${metric}: Data pemantauan aktif`,
        detail: `Tercatat ${nonZero.length} hari data terakhir. Belum ada indikasi anomali.`,
        deltaPercent: 0,
      },
    };
  }

  const latest = nonZero[nonZero.length - 1];
  const prevWindow = nonZero.slice(0, -1);
  const avg = prevWindow.reduce((acc, s) => acc + s.value, 0) / prevWindow.length;
  const deltaPct = avg > 0 ? Math.round(((latest.value - avg) / avg) * 100) : 0;

  if (metric === 'Tangki Solar') {
    const pct = Number(sorted[sorted.length - 1]?.levelPersen ?? 0);
    if (pct > 0 && pct < 30) {
      return {
        series,
        deltaPct,
        anomaly: {
          id: metric,
          metric,
          severity: 'critical',
          title: `Stok Solar Menipis (${pct.toFixed(1)}%)`,
          detail: 'Level tangki di bawah 30%. Segera jadwalkan pengisian ulang solar genset.',
          deltaPercent: deltaPct,
        },
      };
    }
    return {
      series,
      deltaPct,
      anomaly: {
        id: metric,
        metric,
        severity: 'ok',
        title: `Tangki Solar Aman (${pct > 0 ? `${pct.toFixed(1)}%` : 'Terpantau'})`,
        detail: 'Kapasitas cadangan bahan bakar genset dalam kondisi normal.',
        deltaPercent: deltaPct,
      },
    };
  }

  if (deltaPct >= 30) {
    return {
      series,
      deltaPct,
      anomaly: {
        id: metric,
        metric,
        severity: 'critical',
        title: `Lonjakan ${metric} +${deltaPct}%`,
        detail: `Pemakaian terakhir (${latest.value.toLocaleString('id-ID')} ${unit}) jauh di atas rata-rata ${Math.round(avg).toLocaleString('id-ID')} ${unit}. Cek beban atau potensi kebocoran.`,
        deltaPercent: deltaPct,
      },
    };
  }
  if (deltaPct >= 15) {
    return {
      series,
      deltaPct,
      anomaly: {
        id: metric,
        metric,
        severity: 'warning',
        title: `Kenaikan ${metric} +${deltaPct}%`,
        detail: `Pemakaian (${latest.value.toLocaleString('id-ID')} ${unit}) sedikit meningkat dibanding rata-rata (${Math.round(avg).toLocaleString('id-ID')} ${unit}).`,
        deltaPercent: deltaPct,
      },
    };
  }
  return {
    series,
    deltaPct,
    anomaly: {
      id: metric,
      metric,
      severity: 'ok',
      title: `${metric} Stabil (${deltaPct >= 0 ? `+${deltaPct}%` : `${deltaPct}%`})`,
      detail: `Pemakaian terakhir ${latest.value.toLocaleString('id-ID')} ${unit} sesuai pola harian normal.`,
      deltaPercent: deltaPct,
    },
  };
}

export function getSmartDashboardSnapshot(): SmartDashboardSnapshot {
  const assets = safeReadJson<AssetRecord[]>('fms_mhkn_assets_v1', []);
  const reports = safeReadJson<ReportRecord[]>('laporanTim_v7', []);
  const kwhLogs = safeReadJson<Array<Record<string, unknown>>>('laporanTim_kwh_v1', []);
  const pdamLogs = safeReadJson<Array<Record<string, unknown>>>('laporanTim_pdam_v1', []);
  const solarLogs = safeReadJson<Array<Record<string, unknown>>>('laporanTim_solar_v1', []);
  const quizSubs = safeReadJson<QuizSubmission[]>('laporanTim_weekly_quiz_submissions_v1', []);
  const offlineQueue = safeReadJson<unknown[]>('fms_offline_mutation_queue_v1', []);

  const bioRaw = safeReadJson<{ assets?: Array<{ status?: string }> }>('fms_mhkn_biomedis_v1', {});
  const bioList = Array.isArray(bioRaw?.assets) ? bioRaw.assets : [];
  const bioAktif = bioList.filter((a) => String(a?.status || '').toLowerCase() !== 'perbaikan').length;
  const bioPerbaikan = bioList.length - bioAktif;

  const doneReports = reports.filter((r) => String(r?.status || '').toLowerCase() === 'selesai').length;
  const processReports = reports.filter((r) => String(r?.status || '').toLowerCase() === 'proses').length;
  const urgentReports = reports.filter((r) => {
    const s = String(r?.status || '').toLowerCase();
    return s !== 'selesai' && s !== 'proses';
  }).length;

  const kwhStats = computeSeriesAndAnomaly(kwhLogs, ['totalKwh', 'pemakaianKwh', 'pemakaian', 'kwh'], 'Listrik KWH', 'kWh');
  const pdamStats = computeSeriesAndAnomaly(pdamLogs, ['pemakaianM3', 'pemakaian', 'm3'], 'Air PDAM', 'm³');
  const solarStats = computeSeriesAndAnomaly(solarLogs, ['volumeLiter', 'levelPersen', 'stokLiter'], 'Tangki Solar', 'L');

  const sortedSolar = [...solarLogs]
    .filter((x) => x && typeof x.tanggal === 'string')
    .sort((a, b) => String(a.tanggal).localeCompare(String(b.tanggal)));
  const latestSolarPct =
    sortedSolar.length > 0 && Number.isFinite(Number(sortedSolar[sortedSolar.length - 1]?.levelPersen))
      ? Number(sortedSolar[sortedSolar.length - 1].levelPersen)
      : null;

  // Floor aggregation
  const floorMap = new Map<string, FloorSummary>();
  for (const asset of assets) {
    const f = normalizeFloor(asset.lokasi || '');
    let entry = floorMap.get(f.key);
    if (!entry) {
      entry = {
        floorKey: f.key,
        floorLabel: f.label,
        order: f.order,
        assets: [],
        categoryCounts: {},
        openReports: 0,
        urgentReports: 0,
        status: 'normal',
      };
      floorMap.set(f.key, entry);
    }
    entry.assets.push(asset);
    const cat = asset.kategori || 'Lainnya';
    entry.categoryCounts[cat] = (entry.categoryCounts[cat] || 0) + 1;
  }

  for (const rep of reports) {
    const st = String(rep.status || '').toLowerCase();
    if (st === 'selesai') continue;
    const text = `${rep.judul || ''} ${rep.deskripsi || ''}`;
    const f = normalizeFloor(text);
    const entry = floorMap.get(f.key);
    if (entry) {
      entry.openReports += 1;
      if (st !== 'proses') entry.urgentReports += 1;
    }
  }

  const floors = Array.from(floorMap.values())
    .map((f) => ({
      ...f,
      status: (f.urgentReports > 0 ? 'alert' : f.openReports > 0 ? 'attention' : 'normal') as
        | 'normal'
        | 'attention'
        | 'alert',
    }))
    .sort((a, b) => b.order - a.order);

  // Team & Member Leaderboard
  const teamMap = new Map<string, { total: number; done: number }>();
  const memberMap = new Map<string, { team: string; done: number }>();
  for (const r of reports) {
    const team = (r.tim || 'FMS').trim();
    const tEntry = teamMap.get(team) || { total: 0, done: 0 };
    tEntry.total += 1;
    const isDone = String(r.status || '').toLowerCase() === 'selesai';
    if (isDone) {
      tEntry.done += 1;
      const name = (r.nama || '').trim();
      if (name) {
        const mEntry = memberMap.get(name) || { team, done: 0 };
        mEntry.done += 1;
        memberMap.set(name, mEntry);
      }
    }
    teamMap.set(team, tEntry);
  }

  const teamLeaderboard = Array.from(teamMap.entries())
    .map(([team, v]) => ({
      team,
      done: v.done,
      total: v.total,
      rate: v.total > 0 ? Math.round((v.done / v.total) * 100) : 0,
    }))
    .sort((a, b) => b.done - a.done || b.rate - a.rate)
    .slice(0, 6);

  const memberLeaderboard = Array.from(memberMap.entries())
    .map(([name, v]) => ({ name, team: v.team, done: v.done }))
    .sort((a, b) => b.done - a.done)
    .slice(0, 6);

  const validQuiz = quizSubs.filter((q) => q && q.nama);
  const scores = validQuiz.map((q) => {
    const s = Number(q.score ?? q.skor ?? 0);
    return Number.isFinite(s) ? s : 0;
  });
  const avgScore = scores.length > 0 ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0;
  const topScorers = validQuiz
    .map((q) => ({
      name: q.nama,
      team: q.tim || q.team || 'FMS',
      score: Number(q.score ?? q.skor ?? 0) || 0,
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  // Building Health Score (0-100)
  const reportScore = reports.length > 0 ? (doneReports / reports.length) * 100 : 100;
  const bioScore = bioList.length > 0 ? (bioAktif / bioList.length) * 100 : 100;
  const anomalyPenalty =
    [kwhStats.anomaly, pdamStats.anomaly, solarStats.anomaly].filter((a) => a.severity === 'critical').length * 7 +
    [kwhStats.anomaly, pdamStats.anomaly, solarStats.anomaly].filter((a) => a.severity === 'warning').length * 3;
  const healthScore = Math.max(55, Math.min(100, Math.round(reportScore * 0.5 + bioScore * 0.5 - anomalyPenalty)));

  return {
    healthScore,
    totalAssets: assets.length,
    totalBiomedis: { total: bioList.length, aktif: bioAktif, perbaikan: bioPerbaikan },
    totalReports: reports.length,
    doneReports,
    processReports,
    urgentReports,
    kwhSeries: kwhStats.series,
    pdamSeries: pdamStats.series,
    solarSeries: solarStats.series,
    kwhDeltaPct: kwhStats.deltaPct,
    pdamDeltaPct: pdamStats.deltaPct,
    latestSolarPct,
    anomalies: [kwhStats.anomaly, pdamStats.anomaly, solarStats.anomaly],
    floors,
    teamLeaderboard,
    memberLeaderboard,
    quizStats: {
      participants: validQuiz.length,
      avgScore,
      topScorers,
    },
    offlineQueueCount: Array.isArray(offlineQueue) ? offlineQueue.length : 0,
  };
}

export function lookupQrTarget(rawCode: string): {
  kind: 'url' | 'ppm' | 'asset' | 'biomedis' | 'unknown';
  title: string;
  subtitle: string;
  targetUrl?: string;
  matchedAsset?: AssetRecord;
} {
  const code = (rawCode || '').trim();
  if (!code) {
    return { kind: 'unknown', title: 'Kode kosong', subtitle: 'Arahkan kamera ke stiker QR aset.' };
  }

  // 1. Direct URL with query params
  if (/^https?:\/\//i.test(code)) {
    try {
      const parsed = new URL(code);
      if (parsed.searchParams.get('ppm_qr') || parsed.searchParams.get('view')) {
        return {
          kind: 'url',
          title: 'Tautan QR FMS Terdeteksi',
          subtitle: `Membuka ${parsed.search || parsed.pathname}`,
          targetUrl: `${window.location.pathname}${parsed.search}${parsed.hash}`,
        };
      }
    } catch {
      // ignore
    }
  }

  // 2. FMS-MHKN-* Daily Checklist or FMS-PPM* Panel/HVAC QR
  if (/^FMS-MHKN-/i.test(code) || /^FMS-PPM[\|\-]/i.test(code)) {
    return {
      kind: 'ppm',
      title: `QR Unit / Checklist: ${code.split('\n')[0]}`,
      subtitle: 'Langsung membuka detail unit atau formulir inspeksi sistem terkait.',
      targetUrl: `${window.location.pathname}?ppm_qr=${encodeURIComponent(code.split('\n')[0])}`,
    };
  }

  // 3. Match against Master Aset FMS
  const assets = safeReadJson<AssetRecord[]>('fms_mhkn_assets_v1', []);
  const norm = code.toLowerCase();
  const matchedAsset = assets.find(
    (a) =>
      a.id.toLowerCase() === norm ||
      (a.serialNumber && a.serialNumber.toLowerCase() === norm) ||
      a.namaItem.toLowerCase() === norm
  );
  if (matchedAsset) {
    return {
      kind: 'asset',
      title: matchedAsset.namaItem,
      subtitle: `${matchedAsset.kategori} · ${matchedAsset.lokasi || 'Lokasi belum diisi'} · SN: ${matchedAsset.serialNumber || '-'}`,
      targetUrl: `${window.location.pathname}?view=fms-assets`,
      matchedAsset,
    };
  }

  // 4. Match against Biomedis assets
  const bioRaw = safeReadJson<{ assets?: Array<{ id?: string; namaAlat?: string; kodeInventaris?: string; ruangan?: string }> }>(
    'fms_mhkn_biomedis_v1',
    {}
  );
  const bioMatch = (bioRaw?.assets || []).find(
    (b) =>
      String(b.id || '').toLowerCase() === norm ||
      String(b.kodeInventaris || '').toLowerCase() === norm
  );
  if (bioMatch) {
    return {
      kind: 'biomedis',
      title: bioMatch.namaAlat || 'Alat Biomedis',
      subtitle: `Ruangan: ${bioMatch.ruangan || '-'} · Kode: ${bioMatch.kodeInventaris || bioMatch.id || '-'}`,
      targetUrl: `${window.location.pathname}?view=biomedis`,
    };
  }

  return {
    kind: 'unknown',
    title: `Kode terbaca: ${code}`,
    subtitle: 'Belum cocok dengan ID/SN lokal. Anda dapat membuka Daftar Aset atau Biomedis untuk mencarinya.',
    targetUrl: `${window.location.pathname}?view=fms-assets`,
  };
}

function safeWriteJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore QuotaExceededError gracefully
  }
}

export async function hydrateMissingSmartData(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  const token = getStoredSessionToken();
  let updated = false;
  const tasks: Array<Promise<void>> = [];

  const hasAssets = safeReadJson<unknown[]>('fms_mhkn_assets_v1', []).length > 0;
  if (!hasAssets) {
    tasks.push(
      callGas<{ fmsAssets?: unknown[] }>('getModuleData', 'aset', token || undefined)
        .then((res) => {
          if (Array.isArray(res?.fmsAssets) && res.fmsAssets.length > 0) {
            safeWriteJson('fms_mhkn_assets_v1', res.fmsAssets);
            updated = true;
          }
        })
        .catch(() => {})
    );
  }

  const bioRaw = safeReadJson<{ assets?: unknown[] }>('fms_mhkn_biomedis_v1', {});
  if (!Array.isArray(bioRaw?.assets) || bioRaw.assets.length === 0) {
    tasks.push(
      callGas<{ biomedisData?: unknown }>('getModuleData', 'biomedis', token || undefined)
        .then((res) => {
          if (res?.biomedisData) {
            safeWriteJson('fms_mhkn_biomedis_v1', res.biomedisData);
            updated = true;
          }
        })
        .catch(() => {})
    );
  }

  const hasQuiz = safeReadJson<unknown[]>('laporanTim_weekly_quiz_submissions_v1', []).length > 0;
  if (!hasQuiz) {
    tasks.push(
      callGas<{ weeklyQuizSubmissions?: unknown[] }>('getModuleData', 'sdm', token || undefined)
        .then((res) => {
          if (Array.isArray(res?.weeklyQuizSubmissions) && res.weeklyQuizSubmissions.length > 0) {
            safeWriteJson('laporanTim_weekly_quiz_submissions_v1', res.weeklyQuizSubmissions);
            updated = true;
          }
        })
        .catch(() => {})
    );
  }

  if (tasks.length > 0) {
    await Promise.allSettled(tasks);
  }
  return updated;
}

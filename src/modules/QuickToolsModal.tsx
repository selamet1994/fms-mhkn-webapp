import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
const EnergyToolsModal = React.lazy(() =>
  import('./EnergyToolsModal').then((m) => ({ default: m.EnergyToolsModal }))
);
const AssetQrModal = React.lazy(() =>
  import('./AssetQrModal').then((m) => ({ default: m.AssetQrModal }))
);
const MonthlyReportModal = React.lazy(() =>
  import('./MonthlyReportModal').then((m) => ({ default: m.MonthlyReportModal }))
);
const KpiKeandalanModal = React.lazy(() =>
  import('./KpiKeandalanModal').then((m) => ({ default: m.KpiKeandalanModal }))
);
const PermintaanPartModal = React.lazy(() =>
  import('./PermintaanPartModal').then((m) => ({ default: m.PermintaanPartModal }))
);
const PpmTugasSection = React.lazy(() =>
  import('./PpmTugasSection').then((m) => ({ default: m.PpmTugasSection }))
);

interface FmsSnapshot {
  month?: string;
  reports?: Array<Record<string, unknown>>;
  portalTickets?: Array<Record<string, unknown>>;
  inventory?: Array<Record<string, unknown>>;
  fmsAssets?: Array<Record<string, unknown>>;
  biomedisData?: { assets?: Array<Record<string, unknown>>; repairs?: Array<Record<string, unknown>> } | null;
  spoDocuments?: Array<Record<string, unknown>>;
  dailyChecklistRecords?: Array<Record<string, unknown>>;
  pdamLogs?: Array<Record<string, unknown>>;
  kwhLogs?: Array<Record<string, unknown>>;
  solarLogs?: Array<Record<string, unknown>>;
  ppmHvacPlans?: Record<string, { rows?: Array<{ target?: number; achievement?: number; monthIndex?: number; units?: Array<Record<string, unknown>> }> }>;
  ppmMepPlans?: Record<string, { rows?: Array<{ target?: number; achievement?: number; monthIndex?: number; units?: Array<Record<string, unknown>> }> }>;
  ppmPanelPlans?: Record<string, { rows?: Array<{ target?: number; achievement?: number; monthIndex?: number; units?: Array<Record<string, unknown>> }> }>;
  ppmSipilPlans?: Record<string, { rows?: Array<{ target?: number; achievement?: number; monthIndex?: number; units?: Array<Record<string, unknown>> }> }>;
}

interface SearchHit {
  id: string;
  category: string;
  title: string;
  subtitle: string;
  view: string;
}

function getTodayWibYmd(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    const now = new Date(Date.now() + 7 * 3600 * 1000);
    return now.toISOString().slice(0, 10);
  }
}

function getCurrentWibMonth(): string {
  return getTodayWibYmd().slice(0, 7);
}

function getSnapshot(): FmsSnapshot {
  try {
    const fn = (window as unknown as { __FMS_GET_SNAPSHOT__?: () => FmsSnapshot }).__FMS_GET_SNAPSHOT__;
    return typeof fn === 'function' ? fn() || {} : {};
  } catch {
    return {};
  }
}

// Halaman Tugas Saya membaca snapshot legacy yang bisa masih kosong bila
// dibuka sebelum sinkron modul PPM/tiket selesai. Snapshot tidak membawa
// penanda sinkron, jadi halaman memperbaruinya berkala selama terbuka
// (pola polling yang sama dengan QR aset) dan indikator memuat dibatasi
// waktu agar keadaan kosong yang sah tidak tampil memuat selamanya.
export const TUGAS_POLL_MS = 3000;
export const TUGAS_LOADING_MAX_POLLS = 5;

export function ppmPlansEmpty(plans: FmsSnapshot['ppmHvacPlans']): boolean {
  if (!plans) return true;
  return !Object.values(plans).some((plan) => (plan?.rows || []).length > 0);
}

export function snapshotNeedsHydration(snap: FmsSnapshot): boolean {
  return (
    !snap.fmsAssets?.length ||
    !snap.biomedisData ||
    !snap.spoDocuments?.length ||
    !snap.dailyChecklistRecords?.length ||
    !snap.portalTickets?.length ||
    (ppmPlansEmpty(snap.ppmHvacPlans) &&
      ppmPlansEmpty(snap.ppmMepPlans) &&
      ppmPlansEmpty(snap.ppmPanelPlans) &&
      ppmPlansEmpty(snap.ppmSipilPlans))
  );
}

export function tugasSnapshotHasData(snap: FmsSnapshot): boolean {
  return Boolean(
    snap.portalTickets?.length ||
      !ppmPlansEmpty(snap.ppmHvacPlans) ||
      !ppmPlansEmpty(snap.ppmMepPlans) ||
      !ppmPlansEmpty(snap.ppmPanelPlans) ||
      !ppmPlansEmpty(snap.ppmSipilPlans)
  );
}

export function tugasSnapshotSignature(snap: FmsSnapshot): string {
  let ppmUnits = 0;
  let ppmDone = 0;
  [snap.ppmHvacPlans, snap.ppmMepPlans, snap.ppmPanelPlans, snap.ppmSipilPlans].forEach((plans) => {
    Object.values(plans || {}).forEach((plan) => {
      (plan?.rows || []).forEach((row) => {
        (row.units || []).forEach((unit) => {
          ppmUnits += 1;
          if (unit.waktuSelesai || unit.tanggalRealisasi) ppmDone += 1;
        });
      });
    });
  });
  const portalOpen = (snap.portalTickets || []).filter((ticket) => {
    const status = `${ticket.statusInternalFms || ''} ${ticket.statusPortal || ''}`.toLowerCase();
    return !status.includes('selesai') && !status.includes('closed') && !status.includes('done');
  }).length;
  return [
    snap.portalTickets?.length || 0,
    portalOpen,
    snap.reports?.length || 0,
    snap.dailyChecklistRecords?.length || 0,
    snap.fmsAssets?.length || 0,
    ppmUnits,
    ppmDone,
  ].join(':');
}

export function shouldShowTugasLoading(state: { hasData: boolean; pollsElapsed: number }): boolean {
  return !state.hasData && state.pollsElapsed < TUGAS_LOADING_MAX_POLLS;
}

function triggerLazyHydrationIfNeeded(snap: FmsSnapshot, onUpdated: (next: FmsSnapshot) => void): void {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  if (!snapshotNeedsHydration(snap)) return;
  const syncFn = (window as unknown as { __FMS_SYNC__?: (opts?: unknown) => Promise<unknown> | void }).__FMS_SYNC__;
  if (typeof syncFn !== 'function') return;
  Promise.resolve(syncFn({ hydrateModules: true, forceModules: false }))
    .then(() => {
      onUpdated(getSnapshot());
    })
    .catch(() => {
      // ignore background hydration failure
    });
}

function navigateToView(view: string): void {
  try {
    const fn = (window as unknown as { __FMS_NAVIGATE__?: (v: string) => void }).__FMS_NAVIGATE__;
    if (typeof fn === 'function') {
      fn(view);
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.set('view', view);
    window.location.href = url.toString();
  } catch {
    // ignore
  }
}

// 20 sistem ceklis harian (kode + nama pendek sama dengan menu Ceklis
// Harian legacy) agar kartu Tugas Saya bisa menyebut nama sistem yang
// sudah dan belum diceklis hari ini, bukan hanya angka 19/20.
export const CEKLIS_20_SISTEM: Array<{ kode: string; nama: string }> = [
  { kode: 'GENSET', nama: 'GENSET' },
  { kode: 'PUTM', nama: 'PUTM' },
  { kode: 'PUTR', nama: 'PUTR' },
  { kode: 'PLN_METER', nama: 'PLN METER' },
  { kode: 'POMPA_SUMPIT', nama: 'POMPA SUMPIT' },
  { kode: 'FIRE_PUMP', nama: 'FIRE PUMP' },
  { kode: 'CHILLER', nama: 'CHILLER' },
  { kode: 'AHU_OT', nama: 'AHU OT 1 & 2' },
  { kode: 'GWT_PUMP', nama: 'GWT PUMP' },
  { kode: 'SISTEM_RO', nama: 'SISTEM RO (LT.10 & B1)' },
  { kode: 'HEAT_PUMP', nama: 'HEAT PUMP' },
  { kode: 'GAS_MEDIS', nama: 'GAS MEDIS' },
  { kode: 'UPS_OT', nama: 'UPS OT' },
  { kode: 'UPS_LT6', nama: 'UPS Lt. 6' },
  { kode: 'UPS_CATHLAB', nama: 'UPS Cathlab (1×/Mgg)' },
  { kode: 'ROOFTANK', nama: 'ROOF WATER TANK' },
  { kode: 'IPAL', nama: 'NETRALISIR' },
  { kode: 'DEBIT_LIMBAH', nama: 'DEBIT LIMBAH' },
  { kode: 'GAS_LPG', nama: 'GAS LPG' },
  { kode: 'AEROCOM', nama: 'AEROCOM' },
];

const CEKLIS_KATEGORI_ALIAS: Record<string, string> = {
  NETRALISIR: 'IPAL',
  ROOF_WATER_TANK: 'ROOFTANK',
  AHU_OT_1_2: 'AHU_OT',
  SISTEM_RO_LT_10_B1: 'SISTEM_RO',
  UPS_LT_6: 'UPS_LT6',
  UPS_CATHLAB_1_MGG: 'UPS_CATHLAB',
};

export function normalizeCeklisKategori(raw: unknown): string {
  const key = String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return CEKLIS_KATEGORI_ALIAS[key] || key;
}

// UPS Cathlab diceklis 1x seminggu: bila sudah diisi dalam minggu berjalan
// (Senin-Minggu, tanggal WIB pada record), ia terpenuhi untuk minggu itu —
// tidak tampil "Belum diceklis" di hari lain dan capaian bisa 20/20 (100%).
export const CEKLIS_MINGGUAN_KODE = 'UPS_CATHLAB';

export function weekRangeYmd(today: string): { monday: string; sunday: string } {
  const d = new Date(`${today}T00:00:00Z`);
  const dow = d.getUTCDay(); // 0=Minggu
  const monday = new Date(d.getTime() - ((dow + 6) % 7) * 86400000);
  const sunday = new Date(monday.getTime() + 6 * 86400000);
  const ymd = (x: Date) => x.toISOString().slice(0, 10);
  return { monday: ymd(monday), sunday: ymd(sunday) };
}

export function checklistSystemStatus(
  records: Array<Record<string, unknown>> | undefined,
  today: string
): { done: string[]; pending: string[]; cathlabWeekly: boolean; cathlabDate: string } {
  const clean = (records || []).filter((c) => !c.isExample);
  const doneKode = new Set(
    clean
      .filter((c) => String(c.tanggal || '').slice(0, 10) === today)
      .map((c) => normalizeCeklisKategori(c.kategori))
  );
  const { monday, sunday } = weekRangeYmd(today);
  const cathlabDates = clean
    .filter((c) => normalizeCeklisKategori(c.kategori) === CEKLIS_MINGGUAN_KODE)
    .map((c) => String(c.tanggal || '').slice(0, 10))
    .filter((t) => t >= monday && t <= sunday)
    .sort();
  const cathlabDate = cathlabDates.length > 0 ? cathlabDates[cathlabDates.length - 1] : '';
  const cathlabWeekly = cathlabDate !== '' && !doneKode.has(CEKLIS_MINGGUAN_KODE);
  if (cathlabDate !== '') doneKode.add(CEKLIS_MINGGUAN_KODE);
  const done: string[] = [];
  const pending: string[] = [];
  CEKLIS_20_SISTEM.forEach((s) => {
    if (doneKode.has(s.kode)) done.push(s.nama);
    else pending.push(s.nama);
  });
  return { done, pending, cathlabWeekly, cathlabDate };
}

export const QuickToolsOverlay: React.FC<{ tvMode: boolean; loggedIn?: boolean; isAdmin?: boolean; userName?: string }> = ({
  tvMode,
  loggedIn = false,
  isAdmin = false,
  userName = '',
}) => {
  const [searchOpen, setSearchOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [energyToolsOpen, setEnergyToolsOpen] = useState(false);
  const [energyEverOpened, setEnergyEverOpened] = useState(false);

  useEffect(() => {
    if (energyToolsOpen) setEnergyEverOpened(true);
  }, [energyToolsOpen]);
  const [tugasHost, setTugasHost] = useState<HTMLElement | null>(null);
  const [assetQrOpen, setAssetQrOpen] = useState(false);
  const [monthlyReportOpen, setMonthlyReportOpen] = useState(false);
  const [kpiHost, setKpiHost] = useState<HTMLElement | null>(null);
  const [partHost, setPartHost] = useState<HTMLElement | null>(null);
  const [assetQrCode, setAssetQrCode] = useState('');
  const [currentView, setCurrentView] = useState('');

  useEffect(() => {
    const read = () => {
      try {
        setCurrentView(new URLSearchParams(window.location.search).get('view') || '');
      } catch {
        setCurrentView('');
      }
    };
    read();
    const timer = window.setInterval(read, 800);
    window.addEventListener('popstate', read);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('popstate', read);
    };
  }, []);
  const [query, setQuery] = useState('');
  const [snap, setSnap] = useState<FmsSnapshot>({});
  const [tugasLoading, setTugasLoading] = useState(false);

  useEffect(() => {
    document.body.classList.toggle('fms-printing-exec-report', reportOpen);
    return () => {
      document.body.classList.remove('fms-printing-exec-report');
    };
  }, [reportOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isAdmin && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        const cur = getSnapshot();
        setSnap(cur);
        setSearchOpen((prev) => {
          const next = !prev;
          if (next) triggerLazyHydrationIfNeeded(cur, setSnap);
          return next;
        });
      }
      if (e.key === 'Escape') {
        setSearchOpen(false);
        setReportOpen(false);
        setMonthlyReportOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isAdmin]);

  useEffect(() => {
    const win = window as unknown as { __FMS_OPEN_ENERGY_TOOLS__?: () => void };
    win.__FMS_OPEN_ENERGY_TOOLS__ = () => setEnergyToolsOpen(true);
    try {
      const toolParam = new URLSearchParams(window.location.search).get('tool');
      if (toolParam && /^(ike|plts|karbon)$/i.test(toolParam)) {
        setEnergyToolsOpen(true);
      }
    } catch {
      // ignore
    }
    return () => {
      delete win.__FMS_OPEN_ENERGY_TOOLS__;
    };
  }, []);

  // Tugas Saya: halaman menu biasa (view tugas-saya), bukan pop-up.
  // Klik menu utama/navigasi bawah menavigasi ke view ini; isinya dirender
  // penuh di area konten utama seperti KPI/Permintaan Part.
  const tugasPageOpen = loggedIn && currentView === 'tugas-saya';
  useEffect(() => {
    const win = window as unknown as { __FMS_OPEN_TUGAS_SAYA__?: () => void };
    win.__FMS_OPEN_TUGAS_SAYA__ = () => {
      if (loggedIn) navigateToView('tugas-saya');
    };
    return () => {
      delete win.__FMS_OPEN_TUGAS_SAYA__;
    };
  }, [loggedIn]);

  useEffect(() => {
    if (!tugasPageOpen) {
      setTugasHost(null);
      document.body.classList.remove('fms-tugas-page-open');
      return;
    }
    const cur = getSnapshot();
    setSnap(cur);
    setTugasLoading(shouldShowTugasLoading({ hasData: tugasSnapshotHasData(cur), pollsElapsed: 0 }));
    triggerLazyHydrationIfNeeded(cur, (next) => {
      setSnap(next);
      if (tugasSnapshotHasData(next)) setTugasLoading(false);
    });
    document.body.classList.add('fms-tugas-page-open');
    let host: HTMLElement | null = null;
    const ensureHost = () => {
      const main = document.querySelector('#root main');
      if (!main) return;
      if (!host) {
        host = document.createElement('div');
        host.className = 'fms-tugas-page-host';
      }
      if (host.parentElement !== main) main.appendChild(host);
      setTugasHost((prev) => (prev === host ? prev : host));
    };
    ensureHost();
    const timer = window.setInterval(ensureHost, 600);
    // Snapshot bisa masih kosong saat halaman dibuka (modul PPM/tiket belum
    // sinkron) dan hydration modul selesai belakangan tanpa event. Baca
    // ulang berkala selama halaman terbuka agar angka terisi sendiri tanpa
    // reload; berhenti total saat halaman ditutup/unmount.
    let polls = 0;
    let lastSignature = tugasSnapshotSignature(cur);
    const pollTimer = window.setInterval(() => {
      polls += 1;
      const next = getSnapshot();
      const signature = tugasSnapshotSignature(next);
      if (signature !== lastSignature) {
        lastSignature = signature;
        setSnap(next);
      }
      if (!shouldShowTugasLoading({ hasData: tugasSnapshotHasData(next), pollsElapsed: polls })) {
        setTugasLoading(false);
      }
    }, TUGAS_POLL_MS);
    return () => {
      window.clearInterval(timer);
      window.clearInterval(pollTimer);
      document.body.classList.remove('fms-tugas-page-open');
      host?.remove();
      setTugasHost(null);
      setTugasLoading(false);
    };
  }, [tugasPageOpen]);

  // KPI Keandalan Utilitas adalah halaman menu biasa (view
  // kpi-keandalan-utilitas): isi KPI dirender penuh di area konten utama
  // legacy (<main>), sidebar tetap tampil, tanpa pop-up/overlay.
  const kpiPageOpen = loggedIn && currentView === 'kpi-keandalan-utilitas';
  useEffect(() => {
    const win = window as unknown as { __FMS_OPEN_KPI_KEANDALAN__?: () => void };
    win.__FMS_OPEN_KPI_KEANDALAN__ = () => {
      if (loggedIn) navigateToView('kpi-keandalan-utilitas');
    };
    return () => {
      delete win.__FMS_OPEN_KPI_KEANDALAN__;
    };
  }, [loggedIn]);

  useEffect(() => {
    if (!kpiPageOpen) {
      setKpiHost(null);
      document.body.classList.remove('fms-kpi-page-open');
      return;
    }
    const cur = getSnapshot();
    setSnap(cur);
    triggerLazyHydrationIfNeeded(cur, setSnap);
    document.body.classList.add('fms-kpi-page-open');
    let host: HTMLElement | null = null;
    const ensureHost = () => {
      const main = document.querySelector('#root main');
      if (!main) return;
      if (!host) {
        host = document.createElement('div');
        host.className = 'fms-kpi-page-host';
      }
      if (host.parentElement !== main) main.appendChild(host);
      setKpiHost((prev) => (prev === host ? prev : host));
    };
    ensureHost();
    const timer = window.setInterval(ensureHost, 600);
    return () => {
      window.clearInterval(timer);
      document.body.classList.remove('fms-kpi-page-open');
      host?.remove();
      setKpiHost(null);
    };
  }, [kpiPageOpen]);

  // Permintaan Part / Barang: halaman menu biasa (view permintaan-part)
  // di grup Inventaris & PPM, dirender penuh di area konten utama seperti KPI.
  const partPageOpen = loggedIn && currentView === 'permintaan-part';
  useEffect(() => {
    if (!partPageOpen) {
      setPartHost(null);
      document.body.classList.remove('fms-part-page-open');
      return;
    }
    document.body.classList.add('fms-part-page-open');
    let host: HTMLElement | null = null;
    const ensureHost = () => {
      const main = document.querySelector('#root main');
      if (!main) return;
      if (!host) {
        host = document.createElement('div');
        host.className = 'fms-part-page-host';
      }
      if (host.parentElement !== main) main.appendChild(host);
      setPartHost((prev) => (prev === host ? prev : host));
    };
    ensureHost();
    const timer = window.setInterval(ensureHost, 600);
    return () => {
      window.clearInterval(timer);
      document.body.classList.remove('fms-part-page-open');
      host?.remove();
      setPartHost(null);
    };
  }, [partPageOpen]);

  useEffect(() => {
    if (!loggedIn) return;
    try {
      const code = new URLSearchParams(window.location.search).get('aset')?.trim();
      if (!code) return;
      setAssetQrCode(code);
      const cur = getSnapshot();
      setSnap(cur);
      setAssetQrOpen(true);
      triggerLazyHydrationIfNeeded(cur, setSnap);
      let tries = 0;
      const timer = window.setInterval(() => {
        tries++;
        const next = getSnapshot();
        if (next.fmsAssets?.length || next.biomedisData?.assets?.length || tries >= 15) {
          setSnap(next);
          window.clearInterval(timer);
        }
      }, 1000);
      return () => window.clearInterval(timer);
    } catch {
      // abaikan parameter tidak valid
    }
  }, [loggedIn]);

  const openAssetQr = () => {
    const cur = getSnapshot();
    setSnap(cur);
    setAssetQrCode('');
    setAssetQrOpen(true);
    triggerLazyHydrationIfNeeded(cur, setSnap);
  };

  const openSearch = () => {
    const cur = getSnapshot();
    setSnap(cur);
    setSearchOpen(true);
    triggerLazyHydrationIfNeeded(cur, setSnap);
  };

  const openReport = () => {
    const cur = getSnapshot();
    setSnap(cur);
    setReportOpen(true);
    triggerLazyHydrationIfNeeded(cur, setSnap);
  };

  const openMonthlyReport = () => {
    const cur = getSnapshot();
    setSnap(cur);
    setReportOpen(false);
    setMonthlyReportOpen(true);
    triggerLazyHydrationIfNeeded(cur, setSnap);
  };

  const results = useMemo<SearchHit[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q || q.length < 2) return [];
    const hits: SearchHit[] = [];

    (snap.fmsAssets || []).forEach((a, i) => {
      if (hits.length >= 30) return;
      const noLabel = a.no ? `#${a.no}` : '';
      const text = `${a.kodeAset || ''} ${noLabel} ${a.namaItem || ''} ${a.merk || ''} ${a.typeSpec || ''} ${a.serialNumber || ''} ${a.lokasi || ''} ${a.kategori || ''}`.toLowerCase();
      if (text.includes(q)) {
        hits.push({
          id: `fa-${i}`,
          category: 'Inventaris FMS',
          title: String(a.namaItem || a.kodeAset || 'Inventaris'),
          subtitle: `${a.serialNumber || a.merk || (a.no ? `No.${a.no}` : '-')} · ${a.lokasi || '-'}`,
          view: 'fms-assets',
        });
      }
    });

    (snap.biomedisData?.assets || []).forEach((a, i) => {
      if (hits.length >= 30) return;
      const text = `${a.kodeAset || ''} ${a.namaAlat || ''} ${a.merk || ''} ${a.unitRuangan || ''}`.toLowerCase();
      if (text.includes(q)) {
        hits.push({
          id: `bm-${i}`,
          category: 'Alat Medis',
          title: String(a.namaAlat || a.kodeAset || 'Alat Medis'),
          subtitle: `${a.kodeAset || '-'} · ${a.unitRuangan || '-'}`,
          view: 'biomedis',
        });
      }
    });

    (snap.inventory || []).forEach((it, i) => {
      if (hits.length >= 30) return;
      const text = `${it.kode || ''} ${it.nama || ''} ${it.kategori || ''} ${it.lokasi || ''}`.toLowerCase();
      if (text.includes(q)) {
        hits.push({
          id: `inv-${i}`,
          category: 'Sparepart',
          title: String(it.nama || it.kode || 'Item'),
          subtitle: `Stok: ${it.stokSaatIni ?? 0} ${it.satuan || ''} · ${it.lokasi || '-'}`,
          view: 'inventory',
        });
      }
    });

    (snap.portalTickets || []).forEach((t, i) => {
      if (hits.length >= 30) return;
      const text = `${t.noTiket || ''} ${t.keluhan || ''} ${t.lokasi || ''} ${t.ruangan || ''}`.toLowerCase();
      if (text.includes(q)) {
        hits.push({
          id: `pt-${i}`,
          category: 'Tiket Portal',
          title: `${t.noTiket || '-'} · ${String(t.keluhan || '-').slice(0, 55)}`,
          subtitle: `${t.lokasi || '-'} / ${t.ruangan || '-'} · ${t.statusInternalFms || t.statusPortal || 'Open'}`,
          view: 'portal-tickets',
        });
      }
    });

    (snap.spoDocuments || []).forEach((s, i) => {
      if (hits.length >= 30) return;
      const text = `${s.nomorSpo || ''} ${s.judul || ''} ${s.unitTerkait || ''}`.toLowerCase();
      if (text.includes(q)) {
        hits.push({
          id: `spo-${i}`,
          category: 'SPO',
          title: String(s.judul || s.nomorSpo || 'SPO'),
          subtitle: `${s.nomorSpo || '-'} · ${s.unitTerkait || '-'}`,
          view: 'spo',
        });
      }
    });

    (snap.reports || []).forEach((r, i) => {
      if (hits.length >= 30) return;
      const text = `${r.kegiatan || ''} ${r.nama || ''} ${r.tim || ''} ${r.tanggal || ''}`.toLowerCase();
      if (text.includes(q)) {
        hits.push({
          id: `rep-${i}`,
          category: 'Laporan',
          title: String(r.kegiatan || '-').slice(0, 65),
          subtitle: `${r.tanggal || '-'} · ${r.nama || '-'} (${r.status || 'proses'})`,
          view: 'reports',
        });
      }
    });

    return hits;
  }, [query, snap]);

  const summary = useMemo(() => {
    const month = snap.month || getCurrentWibMonth();
    const year = month.slice(0, 4);
    const monthReps = (snap.reports || []).filter((r) => String(r.tanggal || '').startsWith(month));
    const repDone = monthReps.filter((r) => String(r.status || '').toLowerCase() === 'selesai').length;

    const monthChk = (snap.dailyChecklistRecords || []).filter(
      (c) => !c.isExample && String(c.tanggal || '').startsWith(month)
    );
    const chkAbn = monthChk.filter((c) => String(c.statusKondisi || 'Normal').toLowerCase() !== 'normal').length;

    const openPortal = (snap.portalTickets || []).filter((t) => {
      const s = `${t.statusInternalFms || ''} ${t.statusPortal || ''}`.toLowerCase();
      return !s.includes('selesai') && !s.includes('closed') && !s.includes('done');
    }).length;

    let chillerKwh = 0;
    let chillerRp = 0;
    monthChk.forEach((c) => {
      if (c.kategori === 'CHILLER' && c.detail && typeof c.detail === 'object') {
        const d = c.detail as Record<string, unknown>;
        const k = Number(d.selisih_kwh);
        const rp = Number(d.tot_biaya);
        if (Number.isFinite(k) && k > 0) chillerKwh += k;
        if (Number.isFinite(rp) && rp > 0) chillerRp += rp;
      }
    });

    const calcPpm = (plans?: Record<string, { rows?: Array<{ target?: number; achievement?: number }> }>) => {
      const rows = plans?.[year]?.rows || [];
      let t = 0;
      let a = 0;
      rows.forEach((r) => {
        t += Number(r.target) || 0;
        a += Number(r.achievement) || 0;
      });
      return { target: t, ach: a, pct: t > 0 ? Math.round((a / t) * 100) : 0 };
    };

    const solarRows = snap.solarLogs || [];
    const lastSolar = solarRows.length > 0 ? solarRows[solarRows.length - 1] : null;
    const solarLit = lastSolar ? Number(lastSolar.levelLiter) || 0 : 0;
    const solarCap = lastSolar ? Number(lastSolar.kapasitasMax) || 5000 : 5000;

    return {
      month,
      repTotal: monthReps.length,
      repDone,
      chkTotal: monthChk.length,
      chkAbn,
      openPortal,
      totalPortal: (snap.portalTickets || []).length,
      chillerKwh: Math.round(chillerKwh),
      chillerRp: Math.round(chillerRp),
      ppmHvac: calcPpm(snap.ppmHvacPlans),
      ppmMep: calcPpm(snap.ppmMepPlans),
      ppmPanel: calcPpm(snap.ppmPanelPlans),
      ppmSipil: calcPpm(snap.ppmSipilPlans),
      solarLit,
      solarPct: Math.round((solarLit / solarCap) * 100),
      bioAssets: (snap.biomedisData?.assets || []).length,
      lowStock: (snap.inventory || []).filter((i) => Number(i.stokSaatIni) <= Number(i.stokMinimum)).length,
    };
  }, [snap]);

  const myTasks = useMemo(() => {
    const today = getTodayWibYmd();
    const chkStatus = checklistSystemStatus(snap.dailyChecklistRecords, today);
    const openTickets = (snap.portalTickets || []).filter((t) => {
      const s = `${t.statusInternalFms || ''} ${t.statusPortal || ''}`.toLowerCase();
      return !s.includes('selesai') && !s.includes('closed') && !s.includes('done');
    });
    const nameLower = userName.trim().toLowerCase();
    const myTickets = nameLower
      ? openTickets.filter((t) => String(t.teknisiAssign || '').toLowerCase().includes(nameLower))
      : [];
    const operReports = (snap.reports || []).filter((r) => String(r.status || '').toLowerCase() === 'oper');
    return {
      today,
      chkCount: chkStatus.done.length,
      chkDoneNames: chkStatus.done,
      chkPendingNames: chkStatus.pending,
      chkCathlabWeekly: chkStatus.cathlabWeekly,
      chkCathlabDate: chkStatus.cathlabDate,
      myTickets: (myTickets.length > 0 ? myTickets : openTickets).slice(0, 5),
      isPersonalMatch: myTickets.length > 0,
      openPortalCount: openTickets.length,
      operReports: operReports.slice(0, 5),
    };
  }, [snap, userName]);

  if (tvMode) return null;

  return (
    <>
      {(loggedIn || isAdmin) && (
      <div
        style={{
          position: 'fixed',
          top: 12,
          right: 14,
          zIndex: 35,
          display: 'flex',
          gap: 6,
        }}
        className="fms-quick-tools-bar"
      >
        {loggedIn && currentView === 'fms-assets' && (
          <button
            type="button"
            onClick={openAssetQr}
            title="Cetak Stiker QR Inventaris FMS — tempel di peralatan, scan untuk riwayat & status"
            style={{
              border: '1px solid rgba(45,212,191,0.5)',
              background: 'rgba(19,78,74,0.88)',
              color: '#ccfbf1',
              borderRadius: 999,
              padding: '5px 11px',
              fontSize: 11.5,
              fontWeight: 700,
              cursor: 'pointer',
              backdropFilter: 'blur(8px)',
            }}
          >
            ▦ Cetak Stiker QR
          </button>
        )}
        {isAdmin && (
          <>
            <button
              type="button"
              onClick={() => window.open('https://muse.ai', '_blank', 'noopener,noreferrer')}
              title="Muse — asisten AI personal Admin FMS (khusus admin, membuka muse.ai)"
              style={{
                border: '1px solid rgba(167,139,250,0.6)',
                background: 'rgba(76,29,149,0.9)',
                color: '#ede9fe',
                borderRadius: 999,
                padding: '5px 11px',
                fontSize: 11.5,
                fontWeight: 800,
                cursor: 'pointer',
                backdropFilter: 'blur(8px)',
              }}
            >
              ✨ Muse
            </button>
            <button
              type="button"
              onClick={openSearch}
              title="Pencarian Cepat Lintas Modul (Ctrl+K)"
              style={{
                border: '1px solid rgba(148,163,184,0.38)',
                background: 'rgba(15,23,42,0.78)',
                color: '#f8fafc',
                borderRadius: 999,
                padding: '5px 11px',
                fontSize: 11.5,
                fontWeight: 700,
                cursor: 'pointer',
                backdropFilter: 'blur(8px)',
              }}
            >
              Cari Cepat
            </button>
            <button
              type="button"
              onClick={() => setEnergyToolsOpen(true)}
              title="Kalkulator IKE Gedung (SNI / Permen ESDM 13/2012 & PP 33/2023), ROI PLTS Atap & Emisi Karbon PROPER"
              style={{
                border: '1px solid rgba(245,158,11,0.55)',
                background: 'rgba(120,53,15,0.88)',
                color: '#fef3c7',
                borderRadius: 999,
                padding: '5px 11px',
                fontSize: 11.5,
                fontWeight: 700,
                cursor: 'pointer',
                backdropFilter: 'blur(8px)',
              }}
            >
              ⚡ Tools IKE • SNI
            </button>
            {loggedIn && currentView === 'reports' && (
              <button
                type="button"
                onClick={openMonthlyReport}
                title="Laporan Bulanan FMSGA — khusus admin, di menu Laporan"
                style={{
                  border: '1px solid rgba(45,212,191,0.55)',
                  background: 'rgba(19,78,74,0.92)',
                  color: '#ccfbf1',
                  borderRadius: 999,
                  padding: '5px 11px',
                  fontSize: 11.5,
                  fontWeight: 800,
                  cursor: 'pointer',
                  backdropFilter: 'blur(8px)',
                }}
              >
                Laporan Bulanan FMSGA
              </button>
            )}
            {loggedIn && (
              <button
                type="button"
                onClick={openReport}
                title="Ringkasan Laporan Bulanan Manajemen (Siap Cetak / PDF)"
                style={{
                  border: '1px solid rgba(16,185,129,0.45)',
                  background: 'rgba(6,78,59,0.85)',
                  color: '#ecfdf5',
                  borderRadius: 999,
                  padding: '5px 11px',
                  fontSize: 11.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                  backdropFilter: 'blur(8px)',
                }}
              >
                Laporan PDF
              </button>
            )}
          </>
        )}
      </div>
      )}

      {searchOpen && (
        <div className="fms-ops-backdrop" role="dialog" aria-modal="true" aria-label="Pencarian Cepat FMS">
          <div className="fms-ops-modal" style={{ maxWidth: 560 }}>
            <div className="fms-ops-header">
              <div>
                <h2>Pencarian Cepat FMS</h2>
                <p>Cari Inventaris FMS, Alat Medis, Sparepart, Tiket Portal, SPO &amp; Laporan (Ctrl+K)</p>
              </div>
              <button type="button" className="fms-ops-close" onClick={() => setSearchOpen(false)}>
                ✕
              </button>
            </div>
            <input
              type="search"
              autoFocus
              className="fms-setup-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ketik minimal 2 huruf: misal chiller, mcb, ventilator, lantai 5..."
              style={{ marginBottom: 10 }}
            />
            <div style={{ maxHeight: 320, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {query.trim().length < 2 ? (
                <div style={{ fontSize: 12, color: '#64748b', padding: 12, textAlign: 'center' }}>
                  Ketik kata kunci untuk langsung mencari di semua modul.
                </div>
              ) : results.length === 0 ? (
                <div style={{ fontSize: 12, color: '#64748b', padding: 12, textAlign: 'center' }}>
                  Tidak ada hasil untuk &ldquo;{query}&rdquo;.
                </div>
              ) : (
                results.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      setSearchOpen(false);
                      navigateToView(r.view);
                    }}
                    style={{
                      textAlign: 'left',
                      padding: '9px 12px',
                      borderRadius: 10,
                      border: '1px solid rgba(148,163,184,0.3)',
                      background: 'transparent',
                      color: 'inherit',
                      cursor: 'pointer',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 12.5 }}>{r.title}</div>
                      <div style={{ fontSize: 11, opacity: 0.75 }}>{r.subtitle}</div>
                    </div>
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 700,
                        padding: '2px 8px',
                        borderRadius: 999,
                        background: 'rgba(16,185,129,0.16)',
                        color: '#047857',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {r.category}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {loggedIn && reportOpen && (
        <div
          className="fms-ops-backdrop fms-exec-report-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Laporan Bulanan Manajemen"
        >
          <div className="fms-ops-modal fms-exec-report-sheet" style={{ maxWidth: 640 }}>
            <div className="fms-ops-header">
              <div>
                <h2>Ringkasan Eksekutif FMS ({summary.month})</h2>
                <p>Mayapada Hospital Kuningan · Siap Cetak / Simpan PDF</p>
              </div>
              <button type="button" className="fms-ops-close" onClick={() => setReportOpen(false)}>
                ✕
              </button>
            </div>
            <div className="fms-ops-grid" style={{ marginBottom: 12 }}>
              <div className="fms-ops-box">
                <span className="fms-ops-kicker">Laporan Harian</span>
                <strong>{summary.repDone} / {summary.repTotal} Selesai</strong>
                <small>Bulan {summary.month}</small>
              </div>
              <div className="fms-ops-box">
                <span className="fms-ops-kicker">Tiket Portal Aktif</span>
                <strong>{summary.openPortal} Open</strong>
                <small>Total tercatat: {summary.totalPortal}</small>
              </div>
              <div className="fms-ops-box">
                <span className="fms-ops-kicker">Ceklis 20 Sistem</span>
                <strong>{summary.chkTotal} Catatan</strong>
                <small>{summary.chkAbn} temuan abnormal</small>
              </div>
              <div className="fms-ops-box">
                <span className="fms-ops-kicker">Listrik Chiller</span>
                <strong>{summary.chillerKwh.toLocaleString('id-ID')} kWh</strong>
                <small>Est. Rp {summary.chillerRp.toLocaleString('id-ID')}</small>
              </div>
              <div className="fms-ops-box">
                <span className="fms-ops-kicker">Tangki Solar</span>
                <strong>{summary.solarPct}% ({summary.solarLit.toLocaleString('id-ID')} L)</strong>
                <small>Est. backup ± {(summary.solarLit / 210).toFixed(1)} jam</small>
              </div>
              <div className="fms-ops-box">
                <span className="fms-ops-kicker">PPM Gedung (YTD)</span>
                <strong>HVAC {summary.ppmHvac.pct}% · MEP {summary.ppmMep.pct}%</strong>
                <small>Panel {summary.ppmPanel.pct}% · Sipil {summary.ppmSipil.pct}%</small>
              </div>
              <div className="fms-ops-box">
                <span className="fms-ops-kicker">Biomedis &amp; Gudang</span>
                <strong>{summary.bioAssets} Alat Medis</strong>
                <small>{summary.lowStock} sparepart menipis</small>
              </div>
            </div>
            <div className="fms-ops-actions-row">
              <button type="button" className="fms-btn-primary" onClick={openMonthlyReport}>
                Buka Laporan Bulanan FMSGA
              </button>
              <button
                type="button"
                className="fms-word-btn"
                onClick={() => {
                  const html = `<!DOCTYPE html><html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>Ringkasan Eksekutif FMS ${summary.month}</title><!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]--><style>@page WordSection1{size:21.0cm 29.7cm;margin:1.5cm;}div.WordSection1{page:WordSection1;}body{font-family:Calibri,Arial,sans-serif;font-size:10pt;color:#0f172a;}h1{font-size:14pt;margin:0 0 4px;}p{margin:0 0 10px;color:#475569;}table{width:100%;border-collapse:collapse;}th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left;}th{background:#f1f5f9;width:36%;}</style></head><body><div class="WordSection1"><h1>RINGKASAN EKSEKUTIF FMS — MAYAPADA HOSPITAL KUNINGAN</h1><p>Periode: ${summary.month} · Dicetak: ${new Date().toLocaleDateString('id-ID')}</p><table><tr><th>Laporan Harian</th><td><strong>${summary.repDone} / ${summary.repTotal} Selesai</strong></td></tr><tr><th>Tiket Portal Aktif</th><td><strong>${summary.openPortal} Open</strong> (Total tercatat: ${summary.totalPortal})</td></tr><tr><th>Ceklis 20 Sistem</th><td><strong>${summary.chkTotal} Catatan</strong> (${summary.chkAbn} temuan abnormal)</td></tr><tr><th>Listrik Chiller</th><td><strong>${summary.chillerKwh.toLocaleString('id-ID')} kWh</strong> (Est. Rp ${summary.chillerRp.toLocaleString('id-ID')})</td></tr><tr><th>Tangki Solar</th><td><strong>${summary.solarPct}% (${summary.solarLit.toLocaleString('id-ID')} L)</strong> · Est. backup ± ${(summary.solarLit / 210).toFixed(1)} jam</td></tr><tr><th>PPM Gedung (YTD)</th><td><strong>HVAC ${summary.ppmHvac.pct}% · MEP ${summary.ppmMep.pct}% · Panel ${summary.ppmPanel.pct}%</strong></td></tr><tr><th>Biomedis &amp; Gudang</th><td><strong>${summary.bioAssets} Alat Medis</strong> · ${summary.lowStock} sparepart menipis</td></tr></table></div></body></html>`;
                  const blob = new Blob(['\ufeff' + html], { type: 'application/msword;charset=utf-8' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `Ringkasan_Eksekutif_FMS_${summary.month}.doc`;
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
                }}
              >
                📄 Download Word (.doc)
              </button>
              <button type="button" className="fms-btn-primary" onClick={() => window.print()}>
                Cetak / Simpan PDF
              </button>
              <button type="button" className="fms-btn-secondary" onClick={() => setReportOpen(false)}>
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {tugasPageOpen && tugasHost &&
        createPortal(
          <section className="fms-tugas-page" aria-label="Tugas Saya">
            <div className="fms-tugas-page-shell">
              <div className="fms-tugas-page-header">
                <div>
                  <h2>Tugas Saya</h2>
                  <p>Tugas Hari Ini ({myTasks.today}){userName ? ` · Teknisi: ${userName}` : ''} · PPM tim HVAC, Electrical &amp; Sipil, ceklis, tiket, operan</p>
                </div>
                <button type="button" className="fms-btn-secondary" onClick={() => navigateToView('dashboard')}>
                  ← Home
                </button>
              </div>
              {tugasLoading && (
                <div
                  className="fms-ops-box"
                  role="status"
                  aria-live="polite"
                  style={{ marginBottom: 14, border: '1px solid rgba(14,165,233,0.45)', background: 'rgba(14,165,233,0.10)' }}
                >
                  <strong>⏳ Memuat data…</strong>
                  <small>Angka PPM &amp; tiket portal akan terisi otomatis begitu sinkron selesai — tidak perlu reload, dan angka 0 saat ini bukan berarti tidak connect.</small>
                </div>
              )}
              <div className="fms-tugas-summary">
                <div className="fms-ops-box">
                  <span className="fms-ops-kicker">Ceklis 20 Sistem Hari Ini</span>
                  <strong>{myTasks.chkCount} / 20 sistem terisi{myTasks.chkCount === 20 ? ' · 100%' : ''}</strong>
                </div>
                <div className="fms-ops-box">
                  <span className="fms-ops-kicker">Tiket Portal Aktif</span>
                  <strong>{myTasks.openPortalCount} tiket</strong>
                </div>
                <div className="fms-ops-box">
                  <span className="fms-ops-kicker">Operan Shift</span>
                  <strong>{myTasks.operReports.length} operan aktif</strong>
                </div>
              </div>
              <div className="fms-tugas-page-body">
            <React.Suspense fallback={<div className="fms-ops-box"><small>Memuat tugas PPM…</small></div>}>
              <PpmTugasSection
                snap={snap}
                isAdmin={isAdmin}
                userName={userName}
                onNavigate={(view) => {
                              navigateToView(view);
                }}
                onRefresh={() => {
                  const syncFn = (window as unknown as { __FMS_SYNC__?: (opts?: unknown) => Promise<unknown> | void }).__FMS_SYNC__;
                  if (typeof syncFn === 'function') {
                    Promise.resolve(syncFn({ hydrateModules: true, forceModules: true }))
                      .then(() => setSnap(getSnapshot()))
                      .catch(() => setSnap(getSnapshot()));
                  } else {
                    setSnap(getSnapshot());
                  }
                }}
              />
            </React.Suspense>
            <div className="fms-ops-box">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span className="fms-ops-kicker">Ceklis 20 Sistem Hari Ini</span>
                  <strong>{myTasks.chkCount} / 20 sistem terisi{myTasks.chkCount === 20 ? ' · 100%' : ''}</strong>
                </div>
                <button
                  type="button"
                  className="fms-btn-secondary"
                  onClick={() => {
                                navigateToView('daily-checklist');
                  }}
                >
                  Isi Ceklis →
                </button>
              </div>
              {myTasks.chkPendingNames.length > 0 ? (
                <div className="fms-ceklis-status fms-ceklis-belum" role="status">
                  <span className="fms-ceklis-status-label">
                    ⚠ Belum diceklis ({myTasks.chkPendingNames.length}):
                  </span>
                  <span className="fms-ceklis-chips">
                    {myTasks.chkPendingNames.map((nama) => (
                      <span key={nama} className="fms-ceklis-chip belum">{nama}</span>
                    ))}
                  </span>
                </div>
              ) : (
                <div className="fms-ceklis-status fms-ceklis-lengkap" role="status">
                  <span className="fms-ceklis-status-label">{myTasks.chkCathlabWeekly ? '✓ Semua 20 sistem terpenuhi (100%) — UPS Cathlab mingguan sudah diisi minggu ini.' : '✓ Semua 20 sistem sudah diceklis hari ini.'}</span>
                </div>
              )}
              {myTasks.chkDoneNames.length > 0 && (
                <details className="fms-ceklis-sudah" open>
                  <summary>✓ Sudah diceklis ({myTasks.chkDoneNames.length})</summary>
                  <span className="fms-ceklis-chips">
                    {myTasks.chkDoneNames.map((nama) => (
                      <span key={nama} className="fms-ceklis-chip sudah">{nama}{myTasks.chkCathlabWeekly && nama.startsWith('UPS Cathlab') ? ` ✓ minggu ini (${myTasks.chkCathlabDate})` : ''}</span>
                    ))}
                  </span>
                </details>
              )}
            </div>

            <div className="fms-ops-box">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <span className="fms-ops-kicker">
                  {myTasks.isPersonalMatch ? 'Tiket Portal Ditugaskan ke Saya' : `Tiket Portal Aktif (${myTasks.openPortalCount})`}
                </span>
                <button
                  type="button"
                  className="fms-btn-secondary"
                  onClick={() => {
                                  navigateToView('portal-tickets');
                  }}
                >
                  Buka Portal →
                </button>
              </div>
              {myTasks.myTickets.length === 0 ? (
                <small>Tidak ada tiket portal aktif.</small>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                  {myTasks.myTickets.map((t, idx) => (
                    <div key={idx} style={{ padding: '4px 0', borderBottom: '1px dashed rgba(148,163,184,0.25)' }}>
                      <strong>{String(t.noTiket || '-')}</strong> · {String(t.lokasi || '-')} — {String(t.keluhan || '-').slice(0, 55)}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="fms-ops-box">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <span className="fms-ops-kicker">Operan Shift Sebelumnya ({myTasks.operReports.length})</span>
                <button
                  type="button"
                  className="fms-btn-secondary"
                  onClick={() => {
                                  navigateToView('reports');
                  }}
                >
                  Buka Laporan →
                </button>
              </div>
              {myTasks.operReports.length === 0 ? (
                <small>Tidak ada operan shift aktif.</small>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                  {myTasks.operReports.map((r, idx) => (
                    <div key={idx} style={{ padding: '4px 0', borderBottom: '1px dashed rgba(148,163,184,0.25)' }}>
                      <strong>{String(r.tanggal || '-')}</strong> ({String(r.tim || '-')}) — {String(r.kegiatan || '-').slice(0, 60)}
                    </div>
                  ))}
                </div>
              )}
            </div>
              </div>
            </div>
          </section>,
          tugasHost
        )}

      {monthlyReportOpen && isAdmin && (
        <React.Suspense fallback={null}>
          <MonthlyReportModal
            open={monthlyReportOpen}
            userName={userName}
            snapshotHint={{
              month: summary.month,
              reportsThisMonth: summary.repTotal,
              portalTotal: summary.totalPortal,
              portalOpen: summary.openPortal,
              fmsAssets: (snap.fmsAssets || []).length,
              biomedisAssets: summary.bioAssets,
              checklistRecords: summary.chkTotal,
              utilityLogs: (snap.kwhLogs || []).length + (snap.pdamLogs || []).length + (snap.solarLogs || []).length,
            }}
            onClose={() => setMonthlyReportOpen(false)}
          />
        </React.Suspense>
      )}
      {kpiPageOpen && kpiHost &&
        createPortal(
          <React.Suspense fallback={<div className="fms-monthly-notice">Memuat KPI Keandalan Utilitas…</div>}>
            <KpiKeandalanModal
              open
              page
              isAdmin={isAdmin}
              canWrite={loggedIn}
              userName={userName}
              fmsAssets={snap.fmsAssets}
            />
          </React.Suspense>,
          kpiHost
        )}
      {partPageOpen && partHost &&
        createPortal(
          <React.Suspense fallback={<div className="fms-monthly-notice">Memuat Permintaan Part…</div>}>
            <PermintaanPartModal open page isAdmin={isAdmin} canWrite={loggedIn} userName={userName} />
          </React.Suspense>,
          partHost
        )}
      {assetQrOpen && (
        <React.Suspense fallback={null}>
          <AssetQrModal
        open={assetQrOpen}
        initialCode={assetQrCode}
        fmsAssets={snap.fmsAssets}
        biomedisAssets={snap.biomedisData?.assets}
        reports={snap.reports}
        portalTickets={snap.portalTickets}
        onClose={() => setAssetQrOpen(false)}
        onNavigate={navigateToView}
          />
        </React.Suspense>
      )}
      {(energyToolsOpen || energyEverOpened) && (
        <React.Suspense fallback={null}>
          <EnergyToolsModal open={energyToolsOpen} loggedIn={loggedIn} onClose={() => setEnergyToolsOpen(false)} />
        </React.Suspense>
      )}
    </>
  );
};

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { callGas } from '../services/gasBridge';
import type { BmsPoint, BmsTelemetrySnapshot } from '../types/fms';

interface BmsLiveModalProps {
  open: boolean;
  onClose: () => void;
}

interface EquipmentItem {
  id: string;
  label: string;
  rawValue: string;
  numValue: number | null;
  valueText: string;
  unit: string;
  status: string;
  barPct: number | null;
  barColor: string;
}

interface EquipmentCard {
  key: string;
  title: string;
  system: string;
  floor: string;
  hasAlarm: boolean;
  allOffline: boolean;
  items: EquipmentItem[];
}

const SYSTEM_META: Record<string, { color: string; bg: string; icon: string }> = {
  'Electrical / PM2200': { color: '#0284c7', bg: 'rgba(2,132,199,0.10)', icon: '⚡' },
  Chiller: { color: '#0d9488', bg: 'rgba(13,148,136,0.10)', icon: '❄️' },
  'HVAC / AHU': { color: '#4f46e5', bg: 'rgba(79,70,229,0.10)', icon: '🌀' },
  'Pompa & Tangki': { color: '#059669', bg: 'rgba(5,150,105,0.10)', icon: '💧' },
  'Fire Alarm': { color: '#dc2626', bg: 'rgba(220,38,38,0.10)', icon: '🔥' },
  'MEP & Gas Medis': { color: '#7c3aed', bg: 'rgba(124,58,237,0.10)', icon: '🏥' },
  Lainnya: { color: '#475569', bg: 'rgba(71,85,105,0.10)', icon: '📟' },
};

// Filter out EBO internal server & BACnet/Modbus protocol metadata (not operational readings)
const INTERNAL_NOISE_RE =
  /(configdbsize|filedbsize|fbpengine|ipdnsaddress|ipaddress|ipgateway|ipsubnet|hostname|macaddress|datetime|localtime|localdate|utctime|utcoffset|daylightsavings|timezone|uptime|cpu|memory|ram|disk|flash|license|buildnumber|serialnumber|watchdog|dayofweek|weekday|polling|pollrate|heartbeat|commstatus|scanrate|archive|trendlog|maxapdulength|applicationrevision|applicationversion|databaserevision|devicechanged|firmwarerevision|protocolversion|protocolrevision|protocolservices|objectlist|vendoridentifier|vendorname|modelname|segmentationsupported|apdutimeout|numberofapduretries|maxsegments|reliability$|eventstate|outofservice|statusflags|covincrement|notifytype|timedelay|notificationclass|activecovsubscriptions|restartnotification|lastrestartreason|systemstatus|backupfailure|configurationfiles|structuredobjectlist|modbusaddress|slaveid|baudrate|parity|stopbits|ip network-online|-online$|hour$|minute$|second$|day$|month$|year$)/i;

function isInternalNoise(pt: BmsPoint): boolean {
  const txt = `${pt.name} ${pt.path}`.trim();
  return INTERNAL_NOISE_RE.test(txt) || /\/system\//i.test(pt.path);
}

function cleanUnit(raw: string): string {
  const u = String(raw || '').trim();
  if (!u || /^(none|no-units|null|n\/a|-)$/i.test(u)) return '';
  if (/^degc|degrees-celsius|celsius$/i.test(u)) return '°C';
  if (/^degf|degrees-fahrenheit$/i.test(u)) return '°F';
  if (/^percent|pct$/i.test(u)) return '%';
  if (/^kilowatts$/i.test(u)) return 'kW';
  if (/^kilowatt-hours$/i.test(u)) return 'kWh';
  if (/^megawatt-hours$/i.test(u)) return 'MWh';
  if (/^gigawatt-hours$/i.test(u)) return 'GWh';
  if (/^volts$/i.test(u)) return 'V';
  if (/^amperes$/i.test(u)) return 'A';
  if (/^hertz$/i.test(u)) return 'Hz';
  if (/^bars$/i.test(u)) return 'bar';
  return u;
}

function parseNum(raw: string): number | null {
  const v = String(raw ?? '').trim();
  if (!v || !/^-?\d+([.,]\d+)?$/.test(v)) return null;
  const n = Number(v.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function normalizeTempToC(
  label: string,
  num: number,
  unit: string
): { value: number; unit: string; convertedFromF: number | null } {
  const lowLbl = label.toLowerCase();
  if (unit === '°F') {
    return { value: ((num - 32) * 5) / 9, unit: '°C', convertedFromF: num };
  }
  if (unit === '°C') {
    const isAmbient = /ambient|outdoor|udara\s*luar/i.test(lowLbl);
    const isChilledLiquid = /entering|leaving|chws|chwr|chilled|evap|liquid\s*temp/i.test(lowLbl);
    if ((isAmbient && num >= 55 && num <= 140) || (isChilledLiquid && num >= 35 && num <= 120)) {
      return { value: ((num - 32) * 5) / 9, unit: '°C', convertedFromF: num };
    }
  }
  return { value: num, unit, convertedFromF: null };
}

function formatValueAndGauge(
  label: string,
  raw: string,
  unit: string,
  accentColor: string
): {
  valueText: string;
  numValue: number | null;
  unitOut: string;
  convertedFromF: number | null;
  barPct: number | null;
  barColor: string;
} {
  const v = String(raw ?? '').trim();
  if (!v) {
    return { valueText: '-', numValue: null, unitOut: unit, convertedFromF: null, barPct: null, barColor: accentColor };
  }

  // ISO timestamp -> readable local time
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) {
    const d = new Date(v);
    if (!Number.isNaN(d.getTime())) {
      return {
        valueText: d.toLocaleString('id-ID', {
          day: '2-digit',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
        }),
        numValue: null,
        unitOut: unit,
        convertedFromF: null,
        barPct: null,
        barColor: accentColor,
      };
    }
  }

  const rawNum = parseNum(v);
  const lowLbl = label.toLowerCase();

  // Humanize binary 0/1 status points (no unit)
  if (!unit && (v === '0' || v === '1' || /^(true|false)$/i.test(v))) {
    const on = v === '1' || /^true$/i.test(v);
    if (/trip|fault|alarm|error/i.test(lowLbl)) {
      return {
        valueText: on ? '⚠ ALARM' : 'NORMAL',
        numValue: rawNum,
        unitOut: '',
        convertedFromF: null,
        barPct: null,
        barColor: on ? '#dc2626' : '#059669',
      };
    }
    if (/run|status|pump|chiller|fan|ahu|fcu|start|cmd|enable|open|on/i.test(lowLbl)) {
      return {
        valueText: on ? '● ON / RUN' : '○ OFF / STOP',
        numValue: rawNum,
        unitOut: '',
        convertedFromF: null,
        barPct: null,
        barColor: on ? '#059669' : '#64748b',
      };
    }
  }

  if (rawNum !== null) {
    const norm = normalizeTempToC(label, rawNum, unit);
    const num = norm.value;
    const unitOut = norm.unit;
    const isEnergy = /^(mwh|gwh|kwh)$/i.test(unitOut);
    const maxFrac = isEnergy ? 3 : unitOut === '°C' ? 1 : Math.abs(num) >= 100 ? 1 : 2;
    const valueText = num.toLocaleString('id-ID', { maximumFractionDigits: maxFrac });

    let barPct: number | null = null;
    let barColor = accentColor;
    if (unitOut === '%' || /persen|level|load|valve|rh|humid/i.test(lowLbl)) {
      barPct = Math.max(0, Math.min(100, num));
      barColor = num >= 85 ? '#d97706' : accentColor;
    } else if (unitOut === '°C' || /temp|suhu|chw|evap|cond/i.test(lowLbl)) {
      barPct = Math.max(4, Math.min(100, ((num - 0) / 50) * 100));
      barColor = num <= 12 ? '#0284c7' : num <= 28 ? '#059669' : num <= 38 ? '#d97706' : '#dc2626';
    } else if (unitOut === 'Hz') {
      barPct = Math.max(0, Math.min(100, (num / 55) * 100));
    } else if (unitOut === 'V') {
      barPct = Math.max(0, Math.min(100, (num / 440) * 100));
    } else if (unitOut === 'bar') {
      barPct = Math.max(0, Math.min(100, (num / 12) * 100));
    }
    return {
      valueText,
      numValue: num,
      unitOut,
      convertedFromF: norm.convertedFromF,
      barPct,
      barColor,
    };
  }

  return { valueText: v, numValue: null, unitOut: unit, convertedFromF: null, barPct: null, barColor: accentColor };
}

function deriveDeviceAndLabel(pt: BmsPoint): { device: string; label: string } {
  const parts = String(pt.path || '')
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length >= 2) {
    const leaf = parts[parts.length - 1];
    const parent = parts[parts.length - 2];
    if (!/^(mhkn|servers|graphic|system|application|modbus|bacnet|bacnet interface|ip network|io bus)$/i.test(parent)) {
      return { device: parent.replace(/_/g, ' '), label: leaf.replace(/_/g, ' ') };
    }
  }
  const name = String(pt.name || pt.id || '-').trim();
  const dashIdx = name.lastIndexOf('-');
  if (dashIdx > 1 && dashIdx < name.length - 2) {
    return {
      device: name.slice(0, dashIdx).replace(/_/g, ' ').trim(),
      label: name.slice(dashIdx + 1).replace(/_/g, ' ').trim(),
    };
  }
  return { device: pt.system || 'Perangkat BMS', label: name.replace(/_/g, ' ') };
}

function formatAge(staleMinutes: number | null, updatedAt: string): string {
  if (!updatedAt) return 'Belum ada data dari PC BMS';
  if (staleMinutes === null) return updatedAt;
  if (staleMinutes < 1) return 'Baru saja';
  if (staleMinutes < 60) return `${staleMinutes} menit lalu`;
  const hrs = Math.floor(staleMinutes / 60);
  const mins = staleMinutes % 60;
  return `${hrs} jam ${mins} mnt lalu`;
}

export const BmsLiveModal: React.FC<BmsLiveModalProps> = ({ open, onClose }) => {
  const [data, setData] = useState<BmsTelemetrySnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [selectedSystem, setSelectedSystem] = useState('ALL');
  const [query, setQuery] = useState('');
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [showSystemNoise, setShowSystemNoise] = useState(false);
  const [hideOffline, setHideOffline] = useState(true);

  const fetchLive = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const res = await callGas<BmsTelemetrySnapshot>('getBmsTelemetry');
      setData(res);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Gagal memuat data Live BMS.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void fetchLive();
    const timer = window.setInterval(() => {
      void fetchLive();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [open, fetchLive]);

  const { visiblePoints, noiseCount, offlineCount, systemCounts, healthStats, chartBars } = useMemo(() => {
    const all = data?.points || [];
    let noise = 0;
    let offline = 0;
    const base: BmsPoint[] = [];

    for (const pt of all) {
      if (isInternalNoise(pt)) {
        noise++;
        if (!showSystemNoise) continue;
      }
      const isOff = /^offline$/i.test(String(pt.status || ''));
      if (isOff) {
        offline++;
        if (hideOffline) continue;
      }
      base.push(pt);
    }

    let okCount = 0;
    let checkCount = 0;
    let alarmPts = 0;
    const sc: Record<string, number> = {};
    for (const pt of base) {
      const k = pt.system || 'Lainnya';
      sc[k] = (sc[k] || 0) + 1;
      const st = String(pt.status || 'OK').toUpperCase();
      if (/ALARM|FAULT|TRIP|ERROR/.test(st)) alarmPts++;
      else if (st === 'OK') okCount++;
      else checkCount++;
    }

    const q = query.trim().toLowerCase();
    const filtered = base.filter((pt) => {
      if (selectedSystem !== 'ALL' && pt.system !== selectedSystem) return false;
      if (!q) return true;
      return (
        pt.name.toLowerCase().includes(q) ||
        pt.path.toLowerCase().includes(q) ||
        pt.system.toLowerCase().includes(q) ||
        pt.floor.toLowerCase().includes(q) ||
        pt.value.toLowerCase().includes(q) ||
        pt.unit.toLowerCase().includes(q)
      );
    });

    // Build top live numeric chart bars (preferring kW, °C, %, bar, A, V, MWh/kWh)
    const numericCandidates: Array<{
      id: string;
      label: string;
      value: number;
      unit: string;
      color: string;
      priority: number;
    }> = [];
    for (const pt of filtered) {
      const rawUnit = cleanUnit(pt.unit);
      const rawNum = parseNum(pt.value);
      if (rawNum === null || rawNum === 0) continue;
      const { device, label } = deriveDeviceAndLabel(pt);
      const norm = normalizeTempToC(label, rawNum, rawUnit);
      const num = norm.value;
      const unit = norm.unit;
      const shortLbl = `${device} · ${label}`.slice(0, 38);
      let priority = 0;
      let color = '#0284c7';
      if (unit === 'kW') {
        priority = 5;
        color = '#0284c7';
      } else if (unit === '°C') {
        priority = 4;
        color = num <= 12 ? '#0284c7' : num <= 28 ? '#0d9488' : '#d97706';
      } else if (unit === '%') {
        priority = 3;
        color = '#4f46e5';
      } else if (/^(kWh|MWh|GWh|bar|A|V|Hz)$/i.test(unit)) {
        priority = 2;
        color = '#059669';
      } else if (Math.abs(num) > 0 && Math.abs(num) < 100000) {
        priority = 1;
        color = '#64748b';
      }
      if (priority > 0) {
        numericCandidates.push({ id: pt.id, label: shortLbl, value: num, unit, color, priority });
      }
    }
    numericCandidates.sort((a, b) => b.priority - a.priority || Math.abs(b.value) - Math.abs(a.value));
    const topBars = numericCandidates.slice(0, 8);
    const maxVal = topBars.reduce((m, x) => Math.max(m, Math.abs(x.value)), 1);

    return {
      visiblePoints: filtered,
      noiseCount: noise,
      offlineCount: offline,
      systemCounts: Object.entries(sc).sort((a, b) => b[1] - a[1]),
      healthStats: { ok: okCount, check: checkCount, alarm: alarmPts, total: base.length },
      chartBars: topBars.map((b) => ({
        ...b,
        pct: Math.max(6, Math.min(100, (Math.abs(b.value) / maxVal) * 100)),
      })),
    };
  }, [data, selectedSystem, query, showSystemNoise, hideOffline]);

  const cards = useMemo<EquipmentCard[]>(() => {
    const map = new Map<string, EquipmentCard>();
    for (const pt of visiblePoints) {
      const { device, label } = deriveDeviceAndLabel(pt);
      const sys = pt.system || 'Lainnya';
      const meta = SYSTEM_META[sys] || SYSTEM_META.Lainnya;
      const key = `${sys}::${device}::${pt.floor || ''}`;
      let card = map.get(key);
      if (!card) {
        card = {
          key,
          title: device,
          system: sys,
          floor: pt.floor || '',
          hasAlarm: false,
          allOffline: true,
          items: [],
        };
        map.set(key, card);
      }
      const isAl = /alarm|fault|trip|error/i.test(pt.status);
      const isOff = /^offline$/i.test(pt.status);
      if (isAl) card.hasAlarm = true;
      if (!isOff) card.allOffline = false;
      const unit = cleanUnit(pt.unit);
      const fmt = formatValueAndGauge(label, pt.value, unit, meta.color);
      card.items.push({
        id: pt.id,
        label,
        rawValue: pt.value,
        numValue: fmt.numValue,
        valueText: fmt.valueText,
        unit: fmt.unitOut,
        status: pt.status || 'OK',
        barPct: fmt.barPct,
        barColor: fmt.barColor,
      });
    }
    return Array.from(map.values()).slice(0, 120);
  }, [visiblePoints]);

  if (!open) return null;

  const online = Boolean(data?.online);
  const fireNorm = !data?.summary?.fireAlarm || /normal|ok|off|0/i.test(data.summary.fireAlarm);
  const alarmCount = data?.summary?.activeAlarms || 0;
  const okPct = healthStats.total > 0 ? Math.round((healthStats.ok / healthStats.total) * 100) : 100;

  return (
    <div
      className="fms-ops-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Live BMS EcoStruxure Monitor (Read-Only)"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="fms-ops-modal" style={{ maxWidth: 1040, width: '96vw' }}>
        <div className="fms-ops-header">
          <div>
            <h2>Live BMS EcoStruxure — Semua Sistem (Read-Only)</h2>
            <p>
              {data?.host ? `${data.host} · ` : ''}
              Update: <strong>{formatAge(data?.staleMinutes ?? null, data?.updatedAt || '')}</strong>
              {' · '}
              <span style={{ color: online ? '#059669' : '#d97706', fontWeight: 700 }}>
                {online ? '● LIVE' : data?.updatedAt ? '● STALE (>15 mnt)' : '● MENUNGGU BRIDGE'}
              </span>
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button
              type="button"
              className="fms-btn-secondary"
              disabled={loading}
              onClick={() => void fetchLive()}
            >
              {loading ? 'Memuat...' : 'Refresh'}
            </button>
            <button type="button" className="fms-ops-close" onClick={onClose} aria-label="Tutup">
              ✕
            </button>
          </div>
        </div>

        {err && <div className="fms-setup-status error" style={{ marginBottom: 10 }}>{err}</div>}

        {/* KPI Summary Row */}
        <div className="fms-ops-grid" style={{ marginBottom: 12 }}>
          <div className="fms-ops-box">
            <span className="fms-ops-kicker">Fire Alarm</span>
            <strong style={{ color: fireNorm ? '#059669' : '#dc2626' }}>
              {data?.summary?.fireAlarm || 'NORMAL'}
            </strong>
            <small>Pantauan 100% Read-Only</small>
          </div>
          <div className="fms-ops-box">
            <span className="fms-ops-kicker">Alarm BMS Aktif</span>
            <strong style={{ color: alarmCount > 0 ? '#dc2626' : '#059669' }}>
              {alarmCount} Alarm
            </strong>
            <small>{alarmCount > 0 ? 'Perlu pengecekan teknisi' : 'Semua sistem normal'}</small>
          </div>
          <div className="fms-ops-box">
            <span className="fms-ops-kicker">Kesehatan Point Aktif</span>
            <strong style={{ color: okPct >= 90 ? '#059669' : '#d97706' }}>
              {okPct}% Normal
            </strong>
            <small>{cards.length} perangkat · {visiblePoints.length} sensor aktif</small>
          </div>
          <div className="fms-ops-box">
            <span className="fms-ops-kicker">Total Daya Terukur</span>
            <strong>{(data?.summary?.totalPowerKw || 0).toLocaleString('id-ID')} kW</strong>
            <small>Akumulasi meter kW aktif</small>
          </div>
        </div>

        {/* Visual Live Chart Strip */}
        {Boolean(data?.updatedAt) && chartBars.length > 0 && (
          <div
            style={{
              marginBottom: 12,
              padding: '10px 12px',
              borderRadius: 12,
              border: '1px solid rgba(148,163,184,0.28)',
              background: 'rgba(148,163,184,0.06)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <span style={{ fontSize: 12, fontWeight: 700 }}>📊 Grafik Parameter Utama (Live)</span>
              <span style={{ fontSize: 11, opacity: 0.7 }}>{chartBars.length} pembacaan tertinggi</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 8 }}>
              {chartBars.map((b) => (
                <div key={b.id} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, fontSize: 11 }}>
                    <span
                      style={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        opacity: 0.85,
                      }}
                      title={b.label}
                    >
                      {b.label}
                    </span>
                    <strong style={{ fontFamily: 'monospace', whiteSpace: 'nowrap' }}>
                      {b.value.toLocaleString('id-ID', { maximumFractionDigits: 2 })}
                      {b.unit ? ` ${b.unit}` : ''}
                    </strong>
                  </div>
                  <div
                    style={{
                      height: 7,
                      borderRadius: 999,
                      background: 'rgba(148,163,184,0.22)',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        width: `${b.pct}%`,
                        height: '100%',
                        borderRadius: 999,
                        background: b.color,
                        transition: 'width 0.3s ease',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {alarmCount > 0 && (
          <div
            style={{
              marginBottom: 12,
              padding: '10px 12px',
              borderRadius: 12,
              border: '1px solid rgba(220,38,38,0.35)',
              background: 'rgba(220,38,38,0.08)',
            }}
          >
            <div style={{ fontWeight: 700, fontSize: 12, color: '#dc2626', marginBottom: 6 }}>
              🚨 Daftar Alarm Aktif ({alarmCount})
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 110, overflowY: 'auto' }}>
              {(data?.alarms || []).map((al) => (
                <div key={al.id} style={{ fontSize: 12 }}>
                  <strong>{al.source}</strong> — {al.message}{' '}
                  <span style={{ opacity: 0.7 }}>({al.state})</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {!data?.updatedAt ? (
          <div
            style={{
              padding: '22px 16px',
              borderRadius: 12,
              border: '1px dashed rgba(148,163,184,0.5)',
              textAlign: 'center',
              fontSize: 12.5,
              lineHeight: 1.6,
            }}
          >
            <strong>Bridge BMS PC EcoStruxure belum mengirim data.</strong>
            <p style={{ marginTop: 6, opacity: 0.8 }}>
              Jalankan <code>1-scan-semua-point.bat</code> lalu <code>3-jalankan-bridge.bat</code> di PC BMS.
            </p>
          </div>
        ) : (
          <>
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 6,
                marginBottom: 8,
                alignItems: 'center',
              }}
            >
              <button
                type="button"
                className={selectedSystem === 'ALL' ? 'fms-btn-primary' : 'fms-btn-secondary'}
                onClick={() => setSelectedSystem('ALL')}
                style={{ padding: '5px 10px', fontSize: 11.5 }}
              >
                Semua ({visiblePoints.length})
              </button>
              {systemCounts.map(([sysName, cnt]) => {
                const meta = SYSTEM_META[sysName] || SYSTEM_META.Lainnya;
                return (
                  <button
                    key={sysName}
                    type="button"
                    className={selectedSystem === sysName ? 'fms-btn-primary' : 'fms-btn-secondary'}
                    onClick={() => setSelectedSystem(sysName)}
                    style={{ padding: '5px 10px', fontSize: 11.5 }}
                  >
                    {meta.icon} {sysName} ({cnt})
                  </button>
                );
              })}
              <input
                type="search"
                className="fms-setup-input"
                placeholder="Cari panel, PM2200, Chiller, suhu..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                style={{ flex: '1 1 180px', marginBottom: 0, padding: '6px 10px', fontSize: 12 }}
              />
              <div style={{ display: 'inline-flex', gap: 4 }}>
                <button
                  type="button"
                  className={viewMode === 'cards' ? 'fms-btn-primary' : 'fms-btn-secondary'}
                  onClick={() => setViewMode('cards')}
                  style={{ padding: '5px 10px', fontSize: 11.5 }}
                >
                  Kartu
                </button>
                <button
                  type="button"
                  className={viewMode === 'table' ? 'fms-btn-primary' : 'fms-btn-secondary'}
                  onClick={() => setViewMode('table')}
                  style={{ padding: '5px 10px', fontSize: 11.5 }}
                >
                  Tabel
                </button>
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 14,
                marginBottom: 10,
                fontSize: 11.5,
                opacity: 0.85,
              }}
            >
              {offlineCount > 0 && (
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={hideOffline}
                    onChange={(e) => setHideOffline(e.target.checked)}
                  />
                  <span>Sembunyikan point OFFLINE ({offlineCount})</span>
                </label>
              )}
              {noiseCount > 0 && (
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={showSystemNoise}
                    onChange={(e) => setShowSystemNoise(e.target.checked)}
                  />
                  <span>Tampilkan metadata controller/BACnet ({noiseCount})</span>
                </label>
              )}
            </div>

            {viewMode === 'cards' ? (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
                  gap: 10,
                  maxHeight: 390,
                  overflowY: 'auto',
                  paddingRight: 2,
                }}
              >
                {cards.length === 0 ? (
                  <div style={{ gridColumn: '1 / -1', padding: 20, textAlign: 'center', opacity: 0.75, fontSize: 12.5 }}>
                    Tidak ada sensor aktif yang cocok. Coba matikan centang <em>Sembunyikan point OFFLINE</em> atau pilih kategori lain.
                  </div>
                ) : (
                  cards.map((card) => {
                    const meta = SYSTEM_META[card.system] || SYSTEM_META.Lainnya;
                    return (
                      <div
                        key={card.key}
                        style={{
                          border: `1px solid ${card.hasAlarm ? 'rgba(220,38,38,0.45)' : 'rgba(148,163,184,0.32)'}`,
                          borderTop: `3px solid ${card.hasAlarm ? '#dc2626' : meta.color}`,
                          borderRadius: 12,
                          padding: '10px 12px',
                          background: 'rgba(255,255,255,0.03)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6 }}>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 700, fontSize: 13, lineHeight: 1.25, wordBreak: 'break-word' }}>
                              {meta.icon} {card.title}
                            </div>
                            <div style={{ fontSize: 11, opacity: 0.7, marginTop: 2 }}>
                              {card.system}
                              {card.floor ? ` · ${card.floor}` : ''}
                            </div>
                          </div>
                          <span
                            style={{
                              padding: '2px 7px',
                              borderRadius: 999,
                              fontSize: 10,
                              fontWeight: 700,
                              flexShrink: 0,
                              background: card.hasAlarm
                                ? 'rgba(220,38,38,0.14)'
                                : card.allOffline
                                  ? 'rgba(100,116,139,0.16)'
                                  : meta.bg,
                              color: card.hasAlarm ? '#dc2626' : card.allOffline ? '#64748b' : meta.color,
                            }}
                          >
                            {card.hasAlarm ? 'ALARM' : card.allOffline ? 'OFFLINE' : 'LIVE'}
                          </span>
                        </div>

                        <div
                          style={{
                            display: 'grid',
                            gridTemplateColumns: card.items.length === 1 ? '1fr' : 'repeat(2, minmax(0, 1fr))',
                            gap: 6,
                          }}
                        >
                          {card.items.slice(0, 12).map((it) => {
                            const isAl = /alarm|fault|trip|error/i.test(it.status);
                            return (
                              <div
                                key={it.id}
                                style={{
                                  padding: '6px 8px',
                                  borderRadius: 8,
                                  background: isAl ? 'rgba(220,38,38,0.08)' : 'rgba(148,163,184,0.09)',
                                  border: isAl ? '1px solid rgba(220,38,38,0.28)' : '1px solid transparent',
                                }}
                              >
                                <div
                                  style={{
                                    fontSize: 10.5,
                                    opacity: 0.78,
                                    whiteSpace: 'nowrap',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                  }}
                                  title={it.label}
                                >
                                  {it.label}
                                </div>
                                <div
                                  style={{
                                    fontSize: 13,
                                    fontWeight: 800,
                                    fontFamily: 'monospace',
                                    marginTop: 2,
                                    color: isAl ? '#dc2626' : it.barColor === '#059669' || it.barColor === '#dc2626' ? it.barColor : 'inherit',
                                    wordBreak: 'break-word',
                                  }}
                                >
                                  {it.valueText}
                                  {it.unit ? (
                                    <span style={{ fontSize: 10.5, fontWeight: 600, opacity: 0.8, marginLeft: 3 }}>
                                      {it.unit}
                                    </span>
                                  ) : null}
                                </div>
                                {it.barPct !== null && (
                                  <div
                                    style={{
                                      marginTop: 4,
                                      height: 4,
                                      borderRadius: 999,
                                      background: 'rgba(148,163,184,0.24)',
                                      overflow: 'hidden',
                                    }}
                                  >
                                    <div
                                      style={{
                                        width: `${it.barPct}%`,
                                        height: '100%',
                                        borderRadius: 999,
                                        background: it.barColor,
                                      }}
                                    />
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                        {card.items.length > 12 && (
                          <div style={{ fontSize: 10.5, opacity: 0.65 }}>
                            +{card.items.length - 12} parameter lainnya (klik Tabel untuk lihat semua)
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            ) : (
              <div style={{ maxHeight: 360, overflowY: 'auto', border: '1px solid rgba(148,163,184,0.28)', borderRadius: 10 }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead>
                    <tr style={{ background: 'rgba(148,163,184,0.12)', textAlign: 'left' }}>
                      <th style={{ padding: '7px 8px' }}>Sistem</th>
                      <th style={{ padding: '7px 8px' }}>Perangkat &amp; Parameter</th>
                      <th style={{ padding: '7px 8px' }}>Lokasi</th>
                      <th style={{ padding: '7px 8px', textAlign: 'right' }}>Nilai Live</th>
                      <th style={{ padding: '7px 8px', textAlign: 'center' }}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visiblePoints.slice(0, 300).map((pt) => {
                      const isAl = /alarm|fault|trip|error/i.test(pt.status);
                      const unit = cleanUnit(pt.unit);
                      const { device, label } = deriveDeviceAndLabel(pt);
                      const meta = SYSTEM_META[pt.system] || SYSTEM_META.Lainnya;
                      const fmt = formatValueAndGauge(label, pt.value, unit, meta.color);
                      return (
                        <tr key={pt.id} style={{ borderTop: '1px solid rgba(148,163,184,0.18)' }}>
                          <td style={{ padding: '6px 8px', fontWeight: 600, whiteSpace: 'nowrap' }}>{pt.system}</td>
                          <td style={{ padding: '6px 8px' }}>
                            <div style={{ fontWeight: 700 }}>{device}</div>
                            <div style={{ fontSize: 11, opacity: 0.72 }}>{label}</div>
                          </td>
                          <td style={{ padding: '6px 8px', whiteSpace: 'nowrap' }}>{pt.floor || '-'}</td>
                          <td
                            style={{
                              padding: '6px 8px',
                              textAlign: 'right',
                              fontFamily: 'monospace',
                              fontWeight: 700,
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {fmt.valueText}
                            {fmt.unitOut ? ` ${fmt.unitOut}` : ''}
                          </td>
                          <td style={{ padding: '6px 8px', textAlign: 'center' }}>
                            <span
                              style={{
                                display: 'inline-block',
                                padding: '2px 7px',
                                borderRadius: 999,
                                fontSize: 10.5,
                                fontWeight: 700,
                                background: isAl ? 'rgba(220,38,38,0.15)' : 'rgba(5,150,105,0.14)',
                                color: isAl ? '#dc2626' : '#059669',
                              }}
                            >
                              {pt.status || 'OK'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

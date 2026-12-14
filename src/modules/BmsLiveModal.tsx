import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { callGas } from '../services/gasBridge';
import type { BmsTelemetrySnapshot } from '../types/fms';

interface BmsLiveModalProps {
  open: boolean;
  onClose: () => void;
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

  const filteredPoints = useMemo(() => {
    const pts = data?.points || [];
    const q = query.trim().toLowerCase();
    return pts
      .filter((pt) => {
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
      })
      .slice(0, 300);
  }, [data, selectedSystem, query]);

  if (!open) return null;

  const online = Boolean(data?.online);
  const fireNorm = !data?.summary?.fireAlarm || /normal|ok|off|0/i.test(data.summary.fireAlarm);
  const alarmCount = data?.summary?.activeAlarms || 0;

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
      <div className="fms-ops-modal" style={{ maxWidth: 960, width: '96vw' }}>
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
            <span className="fms-ops-kicker">Total Point Terpantau</span>
            <strong>{(data?.summary?.totalPoints || 0).toLocaleString('id-ID')} Point</strong>
            <small>{data?.summary?.systemsCount || 0} kategori sistem</small>
          </div>
          <div className="fms-ops-box">
            <span className="fms-ops-kicker">Total Daya Terukur</span>
            <strong>{(data?.summary?.totalPowerKw || 0).toLocaleString('id-ID')} kW</strong>
            <small>Akumulasi meter kW aktif</small>
          </div>
        </div>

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
              Daftar Alarm Aktif ({alarmCount})
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 120, overflowY: 'auto' }}>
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
              1. Login sebagai <strong>Admin</strong> → buka <strong>Admin Ops → Integrasi BMS EcoStruxure</strong> lalu klik <em>Buat Token Baru</em>.<br />
              2. Jalankan folder <code>bms-bridge/</code> di PC EcoStruxure Building Operation (<code>1-scan-semua-point.bat</code> → <code>3-jalankan-bridge.bat</code>).<br />
              3. Data seluruh sistem akan otomatis muncul di sini setiap 1–5 menit.
            </p>
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10, alignItems: 'center' }}>
              <button
                type="button"
                className={selectedSystem === 'ALL' ? 'fms-btn-primary' : 'fms-btn-secondary'}
                onClick={() => setSelectedSystem('ALL')}
                style={{ padding: '5px 10px', fontSize: 11.5 }}
              >
                Semua ({data.points.length})
              </button>
              {(data.systems || []).map((sys) => (
                <button
                  key={sys.name}
                  type="button"
                  className={selectedSystem === sys.name ? 'fms-btn-primary' : 'fms-btn-secondary'}
                  onClick={() => setSelectedSystem(sys.name)}
                  style={{ padding: '5px 10px', fontSize: 11.5 }}
                >
                  {sys.name} ({sys.count})
                </button>
              ))}
              <input
                type="search"
                className="fms-setup-input"
                placeholder="Cari panel, lantai, E Del, Chiller, suhu..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                style={{ flex: '1 1 200px', marginBottom: 0, padding: '6px 10px', fontSize: 12 }}
              />
            </div>

            <div style={{ maxHeight: 360, overflowY: 'auto', border: '1px solid rgba(148,163,184,0.28)', borderRadius: 10 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ background: 'rgba(148,163,184,0.12)', textAlign: 'left' }}>
                    <th style={{ padding: '7px 8px' }}>Sistem</th>
                    <th style={{ padding: '7px 8px' }}>Point / Peralatan</th>
                    <th style={{ padding: '7px 8px' }}>Lokasi / Lantai</th>
                    <th style={{ padding: '7px 8px', textAlign: 'right' }}>Nilai Live</th>
                    <th style={{ padding: '7px 8px', textAlign: 'center' }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPoints.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ padding: 16, textAlign: 'center', opacity: 0.7 }}>
                        Tidak ada point yang cocok dengan filter.
                      </td>
                    </tr>
                  ) : (
                    filteredPoints.map((pt) => {
                      const isAl = /alarm|fault|trip|error/i.test(pt.status);
                      return (
                        <tr key={pt.id} style={{ borderTop: '1px solid rgba(148,163,184,0.18)' }}>
                          <td style={{ padding: '6px 8px', fontWeight: 600, whiteSpace: 'nowrap' }}>{pt.system}</td>
                          <td style={{ padding: '6px 8px' }}>
                            <div style={{ fontWeight: 600 }}>{pt.name}</div>
                            {pt.path && (
                              <div style={{ fontSize: 10.5, opacity: 0.65, wordBreak: 'break-all' }}>{pt.path}</div>
                            )}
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
                            {pt.value !== '' ? `${pt.value}${pt.unit ? ` ${pt.unit}` : ''}` : '-'}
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
                    })
                  )}
                </tbody>
              </table>
            </div>
            {(data.points.length > 300 && filteredPoints.length === 300) && (
              <div style={{ fontSize: 11, opacity: 0.7, marginTop: 6 }}>
                Menampilkan 300 point pertama — gunakan filter sistem atau kotak pencarian untuk menyaring lebih spesifik.
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

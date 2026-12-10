import React, { useEffect, useMemo, useState } from 'react';
import {
  getSmartDashboardSnapshot,
  hydrateMissingSmartData,
  type SmartDashboardSnapshot,
} from '../utils/fmsDataReader';

export type SmartHubTab = 'executive' | 'floorplan' | 'leaderboard' | 'tv';

interface SmartCommandHubProps {
  initialTab?: SmartHubTab;
  onClose: () => void;
  onOpenQr: () => void;
}

const Sparkline: React.FC<{ data: Array<{ label: string; value: number }>; color: string }> = ({ data, color }) => {
  const vals = data.map((d) => d.value);
  if (vals.length < 2 || vals.every((v) => v === 0)) {
    return <div className="fms-spark-empty">Menunggu data tren</div>;
  }
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const w = 140;
  const h = 36;
  const points = vals
    .map((v, i) => {
      const x = (i / (vals.length - 1)) * w;
      const y = h - 4 - ((v - min) / span) * (h - 8);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="fms-spark-svg" aria-hidden="true">
      <polyline fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" points={points} />
    </svg>
  );
};

export const SmartCommandHub: React.FC<SmartCommandHubProps> = ({ initialTab = 'executive', onClose, onOpenQr }) => {
  const [tab, setTab] = useState<SmartHubTab>(initialTab);
  const [snapshot, setSnapshot] = useState<SmartDashboardSnapshot>(() => getSmartDashboardSnapshot());
  const [selectedFloorKey, setSelectedFloorKey] = useState<string>('');
  const [floorSearch, setFloorSearch] = useState('');
  const [tvSlide, setTvSlide] = useState(0);
  const [tvPaused, setTvPaused] = useState(false);

  useEffect(() => {
    const refresh = () => setSnapshot(getSmartDashboardSnapshot());
    void hydrateMissingSmartData().then((updated) => {
      if (updated) refresh();
    });
    const timer = window.setInterval(refresh, 5000);
    window.addEventListener('storage', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  useEffect(() => {
    if (!selectedFloorKey && snapshot.floors.length > 0) {
      setSelectedFloorKey(snapshot.floors[0].floorKey);
    }
  }, [snapshot.floors, selectedFloorKey]);

  useEffect(() => {
    if (tab !== 'tv' || tvPaused) return;
    const id = window.setInterval(() => {
      setTvSlide((prev) => (prev + 1) % 4);
    }, 15000);
    return () => window.clearInterval(id);
  }, [tab, tvPaused]);

  const activeFloor = useMemo(
    () => snapshot.floors.find((f) => f.floorKey === selectedFloorKey) || snapshot.floors[0] || null,
    [snapshot.floors, selectedFloorKey]
  );

  const filteredFloorAssets = useMemo(() => {
    if (!activeFloor) return [];
    const q = floorSearch.trim().toLowerCase();
    if (!q) return activeFloor.assets.slice(0, 60);
    return activeFloor.assets
      .filter((a) =>
        `${a.kategori} ${a.namaItem} ${a.serialNumber} ${a.merk} ${a.lokasi}`.toLowerCase().includes(q)
      )
      .slice(0, 60);
  }, [activeFloor, floorSearch]);

  const reportRate =
    snapshot.totalReports > 0 ? Math.round((snapshot.doneReports / snapshot.totalReports) * 100) : 100;

  if (tab === 'tv') {
    const slideTitles = [
      'Ringkasan Eksekutif & Kesehatan Gedung',
      'Tren Utilitas & Deteksi Anomali',
      'Peta Status Lantai & Aset Kritis',
      'Performa Tim & Kuis Mingguan',
    ];
    return (
      <div className="fms-tv-overlay" role="dialog" aria-modal="true" aria-label="Mode TV Command Center">
        <header className="fms-tv-topbar">
          <div className="fms-tv-brand">
            <img src="./logo.png" alt="MHKN" />
            <div>
              <strong>FMS COMMAND CENTER — MAYAPADA HOSPITAL KUNINGAN</strong>
              <span>
                Slide {tvSlide + 1}/4: {slideTitles[tvSlide]}
              </span>
            </div>
          </div>
          <div className="fms-tv-controls">
            <button type="button" onClick={() => setTvSlide((s) => (s + 3) % 4)}>
              ◀ Prev
            </button>
            <button type="button" onClick={() => setTvPaused((p) => !p)}>
              {tvPaused ? '▶ Lanjut Auto' : '⏸ Jeda Auto'}
            </button>
            <button type="button" onClick={() => setTvSlide((s) => (s + 1) % 4)}>
              Next ▶
            </button>
            <button type="button" className="fms-tv-exit" onClick={() => setTab('executive')}>
              Keluar Mode TV
            </button>
          </div>
        </header>

        <main className="fms-tv-stage">
          {tvSlide === 0 && (
            <div className="fms-tv-grid">
              <div className="fms-tv-hero-card">
                <span className="fms-tv-kicker">BUILDING HEALTH SCORE</span>
                <div className="fms-tv-big-score">{snapshot.healthScore}%</div>
                <p>
                  {snapshot.healthScore >= 90
                    ? 'Operasional Gedung Optimal'
                    : snapshot.healthScore >= 75
                      ? 'Perlu Perhatian Beberapa Titik'
                      : 'Butuh Tindak Lanjut Segera'}
                </p>
              </div>
              <div className="fms-tv-stat-card">
                <span>Master Aset FMS</span>
                <strong>{snapshot.totalAssets.toLocaleString('id-ID')}</strong>
                <small>Unit terdaftar lintas lantai</small>
              </div>
              <div className="fms-tv-stat-card">
                <span>Alat Biomedis</span>
                <strong>{snapshot.totalBiomedis.total.toLocaleString('id-ID')}</strong>
                <small>
                  {snapshot.totalBiomedis.aktif} aktif · {snapshot.totalBiomedis.perbaikan} perbaikan
                </small>
              </div>
              <div className="fms-tv-stat-card">
                <span>Penyelesaian Laporan</span>
                <strong>{reportRate}%</strong>
                <small>
                  {snapshot.doneReports} selesai dari {snapshot.totalReports} laporan
                </small>
              </div>
            </div>
          )}

          {tvSlide === 1 && (
            <div className="fms-tv-grid-2">
              {snapshot.anomalies.map((a) => (
                <div key={a.id} className={`fms-tv-anomaly ${a.severity}`}>
                  <span className="fms-tv-kicker">{a.metric}</span>
                  <strong>{a.title}</strong>
                  <p>{a.detail}</p>
                </div>
              ))}
              <div className="fms-tv-anomaly ok">
                <span className="fms-tv-kicker">TREN KWH &amp; PDAM (14 HARI)</span>
                <div style={{ display: 'flex', gap: 24, marginTop: 10, alignItems: 'center' }}>
                  <div>
                    <small>Listrik KWH</small>
                    <Sparkline data={snapshot.kwhSeries} color="#34d399" />
                  </div>
                  <div>
                    <small>Air PDAM</small>
                    <Sparkline data={snapshot.pdamSeries} color="#38bdf8" />
                  </div>
                </div>
              </div>
            </div>
          )}

          {tvSlide === 2 && (
            <div className="fms-tv-floors">
              {snapshot.floors.slice(0, 12).map((fl) => (
                <div key={fl.floorKey} className={`fms-tv-floor-tile ${fl.status}`}>
                  <div className="fms-tv-floor-head">
                    <strong>{fl.floorLabel}</strong>
                    <span>{fl.assets.length} aset</span>
                  </div>
                  <small>
                    {Object.entries(fl.categoryCounts)
                      .sort((a, b) => b[1] - a[1])
                      .slice(0, 3)
                      .map(([k, v]) => `${k} (${v})`)
                      .join(' · ')}
                  </small>
                </div>
              ))}
            </div>
          )}

          {tvSlide === 3 && (
            <div className="fms-tv-grid-2">
              <div className="fms-tv-anomaly ok">
                <span className="fms-tv-kicker">TOP TIM PENYELESAIAN LAPORAN</span>
                <div className="fms-tv-list">
                  {snapshot.teamLeaderboard.map((t, i) => (
                    <div key={t.team} className="fms-tv-list-row">
                      <span>
                        #{i + 1} {t.team}
                      </span>
                      <strong>
                        {t.done}/{t.total} ({t.rate}%)
                      </strong>
                    </div>
                  ))}
                </div>
              </div>
              <div className="fms-tv-anomaly ok">
                <span className="fms-tv-kicker">KUIS MINGGUAN &amp; KONTRIBUTOR</span>
                <p style={{ margin: '6px 0 12px' }}>
                  Partisipasi: <strong>{snapshot.quizStats.participants}</strong> peserta · Rata-rata skor:{' '}
                  <strong>{snapshot.quizStats.avgScore}</strong>
                </p>
                <div className="fms-tv-list">
                  {snapshot.memberLeaderboard.slice(0, 5).map((m, i) => (
                    <div key={m.name} className="fms-tv-list-row">
                      <span>
                        #{i + 1} {m.name} ({m.team})
                      </span>
                      <strong>{m.done} selesai</strong>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </main>

        <footer className="fms-tv-dots">
          {slideTitles.map((title, idx) => (
            <button
              key={title}
              type="button"
              className={idx === tvSlide ? 'active' : ''}
              onClick={() => setTvSlide(idx)}
              title={title}
            />
          ))}
        </footer>
      </div>
    );
  }

  return (
    <div className="fms-ops-backdrop" role="dialog" aria-modal="true" aria-label="FMS Smart Command Hub">
      <div className="fms-ops-modal fms-hub-modal">
        <div className="fms-ops-header">
          <div>
            <h2>FMS Smart Command Hub</h2>
            <p>Ringkasan Eksekutif, Deteksi Anomali Utilitas, Peta Lantai &amp; Apresiasi Tim</p>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button type="button" className="fms-btn-secondary" onClick={onOpenQr}>
              Scan QR
            </button>
            <button type="button" className="fms-ops-close" onClick={onClose} aria-label="Tutup">
              ✕
            </button>
          </div>
        </div>

        <div className="fms-hub-tabs" role="tablist">
          <button
            type="button"
            className={tab === 'executive' ? 'active' : ''}
            onClick={() => setTab('executive')}
          >
            Executive KPI &amp; Anomali
          </button>
          <button
            type="button"
            className={tab === 'floorplan' ? 'active' : ''}
            onClick={() => setTab('floorplan')}
          >
            Peta Lantai ({snapshot.floors.length})
          </button>
          <button
            type="button"
            className={tab === 'leaderboard' ? 'active' : ''}
            onClick={() => setTab('leaderboard')}
          >
            Leaderboard &amp; Kuis
          </button>
          <button type="button" onClick={() => setTab('tv')}>
            Mode TV Auto-Carousel
          </button>
        </div>

        {tab === 'executive' && (
          <div className="fms-hub-body">
            <div className="fms-hub-hero">
              <div className="fms-hub-score-ring">
                <strong>{snapshot.healthScore}%</strong>
                <span>Health Score</span>
              </div>
              <div className="fms-hub-hero-text">
                <h3>Status Operasional Gedung Mayapada Hospital Kuningan</h3>
                <p>
                  {snapshot.totalAssets.toLocaleString('id-ID')} Aset FMS ·{' '}
                  {snapshot.totalBiomedis.total.toLocaleString('id-ID')} Alat Biomedis ({snapshot.totalBiomedis.aktif}{' '}
                  aktif) · {snapshot.doneReports}/{snapshot.totalReports} Laporan Selesai ({reportRate}%)
                </p>
              </div>
            </div>

            <div className="fms-hub-kpi-grid">
              <div className="fms-hub-kpi-card">
                <div className="fms-hub-kpi-top">
                  <span>Tren Listrik KWH (14 Hari)</span>
                  {snapshot.kwhDeltaPct !== null && (
                    <em className={snapshot.kwhDeltaPct > 15 ? 'warn' : 'ok'}>
                      {snapshot.kwhDeltaPct >= 0 ? `+${snapshot.kwhDeltaPct}%` : `${snapshot.kwhDeltaPct}%`} vs rata2
                    </em>
                  )}
                </div>
                <Sparkline data={snapshot.kwhSeries} color="#059669" />
              </div>

              <div className="fms-hub-kpi-card">
                <div className="fms-hub-kpi-top">
                  <span>Tren Air PDAM (14 Hari)</span>
                  {snapshot.pdamDeltaPct !== null && (
                    <em className={snapshot.pdamDeltaPct > 15 ? 'warn' : 'ok'}>
                      {snapshot.pdamDeltaPct >= 0 ? `+${snapshot.pdamDeltaPct}%` : `${snapshot.pdamDeltaPct}%`} vs rata2
                    </em>
                  )}
                </div>
                <Sparkline data={snapshot.pdamSeries} color="#0284c7" />
              </div>

              <div className="fms-hub-kpi-card">
                <div className="fms-hub-kpi-top">
                  <span>Level Tangki Solar</span>
                  <em className={snapshot.latestSolarPct !== null && snapshot.latestSolarPct < 30 ? 'warn' : 'ok'}>
                    {snapshot.latestSolarPct !== null ? `${snapshot.latestSolarPct.toFixed(1)}%` : 'Terpantau'}
                  </em>
                </div>
                <Sparkline data={snapshot.solarSeries} color="#d97706" />
              </div>
            </div>

            <h4 className="fms-hub-section-title">Deteksi Anomali Utilitas Otomatis</h4>
            <div className="fms-hub-anomaly-list">
              {snapshot.anomalies.map((item) => (
                <div key={item.id} className={`fms-hub-anomaly-item ${item.severity}`}>
                  <div>
                    <strong>{item.title}</strong>
                    <p>{item.detail}</p>
                  </div>
                  <span className={`fms-hub-badge ${item.severity}`}>
                    {item.severity === 'critical' ? 'Peringatan' : item.severity === 'warning' ? 'Pantau' : 'Normal'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'floorplan' && (
          <div className="fms-hub-body">
            {snapshot.floors.length === 0 ? (
              <div className="fms-setup-status">
                Belum ada data aset tersimpan di browser ini. Buka menu <strong>Daftar Aset FMS</strong> terlebih dahulu
                untuk menyinkronkan data aset.
              </div>
            ) : (
              <div className="fms-floor-layout">
                <div className="fms-floor-stack">
                  {snapshot.floors.map((fl) => (
                    <button
                      key={fl.floorKey}
                      type="button"
                      className={`fms-floor-btn ${fl.floorKey === activeFloor?.floorKey ? 'active' : ''} ${fl.status}`}
                      onClick={() => setSelectedFloorKey(fl.floorKey)}
                    >
                      <span>{fl.floorLabel}</span>
                      <small>{fl.assets.length} aset</small>
                    </button>
                  ))}
                </div>

                {activeFloor && (
                  <div className="fms-floor-detail">
                    <div className="fms-floor-detail-head">
                      <div>
                        <h3>{activeFloor.floorLabel}</h3>
                        <p>
                          Total {activeFloor.assets.length} aset terdaftar ·{' '}
                          {activeFloor.openReports > 0
                            ? `${activeFloor.openReports} laporan aktif`
                            : 'Tidak ada laporan tertunda'}
                        </p>
                      </div>
                      <span className={`fms-hub-badge ${activeFloor.status === 'alert' ? 'critical' : activeFloor.status === 'attention' ? 'warning' : 'ok'}`}>
                        {activeFloor.status === 'alert'
                          ? 'Perlu Tindakan'
                          : activeFloor.status === 'attention'
                            ? 'Dalam Proses'
                            : 'Normal'}
                      </span>
                    </div>

                    <div className="fms-floor-chips">
                      {Object.entries(activeFloor.categoryCounts)
                        .sort((a, b) => b[1] - a[1])
                        .map(([cat, count]) => (
                          <span key={cat} className="fms-floor-chip">
                            {cat}: <strong>{count}</strong>
                          </span>
                        ))}
                    </div>

                    <input
                      type="text"
                      className="fms-setup-input"
                      placeholder={`Cari aset di ${activeFloor.floorLabel} (contoh: Fire Alarm, AHU, Address)...`}
                      value={floorSearch}
                      onChange={(e) => setFloorSearch(e.target.value)}
                      style={{ marginBottom: 10 }}
                    />

                    <div className="fms-floor-asset-list">
                      {filteredFloorAssets.map((asset) => (
                        <div key={asset.id} className="fms-floor-asset-row">
                          <div>
                            <strong>{asset.namaItem}</strong>
                            <small>
                              {asset.kategori} · {asset.lokasi || '-'}
                              {asset.serialNumber ? ` · SN/Addr: ${asset.serialNumber}` : ''}
                            </small>
                          </div>
                          <span>{asset.merk || '-'}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {tab === 'leaderboard' && (
          <div className="fms-hub-body">
            <div className="fms-hub-leader-grid">
              <div className="fms-ops-box">
                <span className="fms-ops-kicker">Performa Penyelesaian Laporan per Tim</span>
                <div className="fms-leader-list">
                  {snapshot.teamLeaderboard.length === 0 ? (
                    <small>Belum ada data laporan bulan ini.</small>
                  ) : (
                    snapshot.teamLeaderboard.map((t, i) => (
                      <div key={t.team} className="fms-leader-row">
                        <div className="fms-leader-label">
                          <span>
                            #{i + 1} {t.team}
                          </span>
                          <strong>
                            {t.done}/{t.total} ({t.rate}%)
                          </strong>
                        </div>
                        <div className="fms-leader-bar">
                          <div style={{ width: `${t.rate}%` }} />
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="fms-ops-box">
                <span className="fms-ops-kicker">Teknisi Paling Aktif (Laporan Selesai)</span>
                <div className="fms-leader-list">
                  {snapshot.memberLeaderboard.length === 0 ? (
                    <small>Belum ada data penyelesaian laporan.</small>
                  ) : (
                    snapshot.memberLeaderboard.map((m, i) => (
                      <div key={m.name} className="fms-leader-row">
                        <div className="fms-leader-label">
                          <span>
                            #{i + 1} {m.name} <small>({m.team})</small>
                          </span>
                          <strong>{m.done} selesai</strong>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            <div className="fms-ops-box" style={{ marginTop: 12 }}>
              <span className="fms-ops-kicker">Ringkasan Kuis Mingguan Tim</span>
              <p style={{ margin: '4px 0 8px', fontSize: 13 }}>
                Total Partisipasi: <strong>{snapshot.quizStats.participants}</strong> · Rata-rata Skor:{' '}
                <strong>{snapshot.quizStats.avgScore}</strong>
              </p>
              {snapshot.quizStats.topScorers.length > 0 ? (
                <div className="fms-floor-chips">
                  {snapshot.quizStats.topScorers.map((q, i) => (
                    <span key={`${q.name}-${i}`} className="fms-floor-chip">
                      #{i + 1} {q.name} ({q.team}): <strong>{q.score}</strong>
                    </span>
                  ))}
                </div>
              ) : (
                <small>Login untuk melihat data skor kuis mingguan tim Anda.</small>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import { callGas } from '../services/gasBridge';
import type { BmsTelemetrySnapshot } from '../types/fms';

interface DashboardAuroraProps {
  onEnter: () => void;
}

const SYSTEM_ICON: Record<string, string> = {
  'Fire Alarm': '🔥',
  Chiller: '❄️',
  'Electrical / PM2200': '⚡',
  'HVAC / AHU': '🌀',
  'Pompa & Tangki': '🚰',
  'MEP & Gas Medis': '🏥',
  'Lift / Elevator': '🛗',
  Lainnya: '📟',
};
const SYSTEM_LABEL: Record<string, string> = {
  'Electrical / PM2200': 'Elektrikal',
  'HVAC / AHU': 'AHU / FCU',
  'Lift / Elevator': 'Lift',
};

function readProfile(): { name: string; isAdmin: boolean } {
  try {
    for (const key of ['laporanTim_session', 'fms_mhkn_session_v1']) {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const p = JSON.parse(raw) as Record<string, unknown>;
      const name = String(p.nama_lengkap || p.nama || p.name || p.username || '').trim();
      if (name) return { name: name.split(' ')[0], isAdmin: String(p.role || '').toLowerCase() === 'admin' };
    }
  } catch {
    // abaikan
  }
  return { name: 'Tim FMS', isAdmin: false };
}

export const DashboardAurora: React.FC<DashboardAuroraProps> = ({ onEnter }) => {
  const [data, setData] = useState<BmsTelemetrySnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const profile = useMemo(readProfile, []);
  const hour = new Date().getHours();
  const greeting = hour < 11 ? 'Selamat pagi' : hour < 15 ? 'Selamat siang' : hour < 19 ? 'Selamat sore' : 'Selamat malam';

  useEffect(() => {
    let alive = true;
    callGas<BmsTelemetrySnapshot>('getBmsTelemetry')
      .then((res) => {
        if (alive) setData(res);
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const alarms = data?.summary?.activeAlarms ?? data?.alarms?.length ?? 0;
  const totalPoints = data?.summary?.totalPoints ?? data?.points?.length ?? 0;
  const powerKw = data?.summary?.totalPowerKw ?? 0;
  const online = Boolean(data?.online);
  const score = !data ? 0 : Math.max(40, Math.min(100, 100 - alarms * 4 - (online ? 0 : 18)));
  const systems = (data?.systems || []).filter((s) => s.count > 0).slice(0, 6);

  const tickerItems = systems.length
    ? systems.map(
        (s) => `${SYSTEM_ICON[s.name] || '📟'} ${(SYSTEM_LABEL[s.name] || s.name).toUpperCase()} · ${s.count} POINT`
      )
    : ['📡 MENUNGGU DATA LIVE BMS', '🏥 FMS MAYAPADA HOSPITAL KUNINGAN'];
  if (powerKw > 0) tickerItems.push(`⚡ BEBAN ${powerKw.toLocaleString('id-ID', { maximumFractionDigits: 0 })} kW`);
  tickerItems.push(alarms > 0 ? `🔴 ALARM AKTIF ${alarms}` : '✅ TIDAK ADA ALARM AKTIF');

  const menu: Array<[string, string]> = [
    ['🏠 Dashboard', ''],
    ['📡 Live BMS', alarms ? String(alarms) : ''],
    ['🛠️ PPM', ''],
    ['🎫 Tiket', ''],
    ['🏥 Biomedis', ''],
    ['▦ Aset & QR', ''],
    ['⚡ Energi & IKE', ''],
    ...(profile.isAdmin ? [['✨ Muse', ''] as [string, string]] : []),
  ];

  return (
    <div className="fms-aurora">
      <style>{`
        .fms-aurora{position:relative;overflow:hidden;min-height:100dvh;color:#e2e8f0;background:linear-gradient(160deg,#010409,#082f49 52%,#042f2e);font-family:'Plus Jakarta Sans',Inter,system-ui,sans-serif}
        .fms-aurora .orb{position:absolute;border-radius:50%;filter:blur(46px);opacity:.75;animation:fmsFloat 7s ease-in-out infinite;pointer-events:none}
        @keyframes fmsFloat{0%,100%{transform:translateY(0)}50%{transform:translateY(-14px)}}
        @keyframes fmsPulse{0%{box-shadow:0 0 0 0 rgba(45,212,191,.55)}100%{box-shadow:0 0 0 14px rgba(45,212,191,0)}}
        @keyframes fmsTicker{from{transform:translateX(0)}to{transform:translateX(-50%)}}
        @keyframes fmsShine{from{background-position:0% 50%}to{background-position:200% 50%}}
        .fms-aurora .inner{position:relative;z-index:1;display:grid;grid-template-columns:204px 1fr;min-height:calc(100dvh - 42px)}
        .fms-aurora .side{padding:22px 15px;background:rgba(2,6,23,.42);backdrop-filter:blur(18px);border-right:1px solid rgba(125,211,252,.18)}
        .fms-aurora .menu{display:grid;gap:5px;margin-top:14px}
        .fms-aurora .menu button{border:1px solid transparent;background:transparent;color:#bae6fd;text-align:left;padding:11px 12px;border-radius:13px;font-size:13px;font-weight:800;cursor:pointer;display:flex;justify-content:space-between;font-family:inherit}
        .fms-aurora .menu button:hover{background:rgba(56,189,248,.13)}
        .fms-aurora .menu button.on{background:linear-gradient(135deg,rgba(20,184,166,.9),rgba(37,99,235,.9));color:#fff;box-shadow:0 12px 28px rgba(14,165,233,.4)}
        .fms-aurora .badge{background:#f43f5e;color:#fff;font-size:10.5px;font-weight:900;border-radius:999px;padding:2px 7px}
        .fms-aurora .main{padding:26px;min-width:0}
        .fms-aurora h1{font-size:38px;line-height:1.05;margin:8px 0 7px;letter-spacing:-.035em;color:#f8fafc}
        .fms-aurora h1 em{font-style:normal;background:linear-gradient(90deg,#5eead4,#38bdf8,#a78bfa,#5eead4);background-size:200% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:fmsShine 5s linear infinite}
        .fms-aurora .kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-top:22px;perspective:900px}
        .fms-aurora .kpi{border:1px solid rgba(125,211,252,.26);background:linear-gradient(160deg,rgba(15,23,42,.72),rgba(8,47,73,.55));border-radius:20px;padding:17px;backdrop-filter:blur(16px);transition:transform .25s,box-shadow .25s}
        .fms-aurora .kpi:hover{transform:rotateX(5deg) rotateY(-6deg) translateY(-4px);box-shadow:0 24px 44px rgba(2,6,23,.5),0 0 26px rgba(45,212,191,.22)}
        .fms-aurora .grid{display:grid;grid-template-columns:1.35fr 1fr;gap:12px;margin-top:12px}
        .fms-aurora .panel{border:1px solid rgba(125,211,252,.26);background:rgba(15,23,42,.62);border-radius:21px;padding:19px;backdrop-filter:blur(16px)}
        .fms-aurora .sys{border:1px solid rgba(125,211,252,.22);background:rgba(2,6,23,.5);border-radius:16px;padding:14px;color:inherit;text-align:left;cursor:pointer;width:100%;font-family:inherit;transition:all .2s}
        .fms-aurora .sys:hover{border-color:rgba(94,234,212,.7);box-shadow:0 0 24px rgba(45,212,191,.25);transform:translateY(-2px)}
        .fms-aurora .ticker{position:relative;z-index:1;overflow:hidden;border-top:1px solid rgba(94,234,212,.3);background:rgba(2,6,23,.65);padding:11px 0;height:42px;box-sizing:border-box}
        .fms-aurora .ticker>div{display:flex;gap:44px;width:max-content;animation:fmsTicker 26s linear infinite;font-size:12px;font-weight:800;color:#99f6e4;white-space:nowrap}
        @media(max-width:780px){.fms-aurora .inner{grid-template-columns:1fr}.fms-aurora .side{display:none}.fms-aurora .kpis{grid-template-columns:1fr 1fr}.fms-aurora .grid{grid-template-columns:1fr}.fms-aurora h1{font-size:30px}.fms-aurora .main{padding:19px}}
      `}</style>
      <div className="orb" style={{ width: 340, height: 340, background: '#0d9488', right: -90, top: -120 }} />
      <div className="orb" style={{ width: 300, height: 300, background: '#2563eb', left: -100, bottom: -110, animationDelay: '-2s' }} />
      <div className="orb" style={{ width: 190, height: 190, background: '#9333ea', left: '44%', top: '58%', opacity: 0.45, animationDelay: '-4s' }} />
      <div className="inner">
        <aside className="side">
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '2px 6px 4px' }}>
            <img src="./logo.png" alt="Logo Mayapada" style={{ width: 44, height: 44, borderRadius: 14, background: '#fff', objectFit: 'contain', padding: 4, boxSizing: 'border-box', boxShadow: '0 0 30px rgba(45,212,191,.65)' }} />
            <div>
              <b style={{ display: 'block', fontSize: 15, color: '#f0fdfa' }}>FMS MHKN</b>
              <span style={{ fontSize: 10.5, color: '#7dd3fc' }}>COMMAND CENTER</span>
            </div>
          </div>
          <nav className="menu">
            {menu.map(([label, badge], i) => (
              <button key={label} type="button" className={i === 0 ? 'on' : ''} onClick={onEnter}>
                <span>{label}</span>
                {badge ? <span className="badge">{badge}</span> : null}
              </button>
            ))}
          </nav>
          <div style={{ marginTop: 22, textAlign: 'center', border: '1px solid rgba(94,234,212,.32)', background: 'rgba(20,184,166,.09)', borderRadius: 19, padding: '17px 10px' }}>
            <div style={{ width: 104, height: 104, margin: '0 auto 10px', borderRadius: '50%', background: `conic-gradient(#2dd4bf 0 ${score}%, rgba(148,163,184,.22) ${score}% 100%)`, display: 'grid', placeItems: 'center', boxShadow: '0 0 34px rgba(45,212,191,.35)' }}>
              <div style={{ width: 82, height: 82, borderRadius: '50%', background: '#06202b', display: 'grid', placeItems: 'center', fontSize: 30, fontWeight: 900, color: '#5eead4' }}>
                {loading ? '…' : score}
              </div>
            </div>
            <span style={{ fontSize: 10, fontWeight: 900, letterSpacing: '.09em', color: '#99f6e4' }}>SKOR KESEHATAN GEDUNG</span>
          </div>
        </aside>
        <section className="main">
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 14, flexWrap: 'wrap', alignItems: 'end' }}>
            <div>
              <div style={{ color: '#5eead4', fontSize: 11, fontWeight: 900, letterSpacing: '.16em', textTransform: 'uppercase' }}>
                Mayapada Hospital Kuningan
              </div>
              <h1>
                Gedung <em>terkendali.</em>
              </h1>
              <p style={{ margin: 0, color: '#94a3b8', fontSize: 13.5 }}>
                {greeting}, {profile.name}
                {data ? ` · ${totalPoints.toLocaleString('id-ID')} point BMS terpantau` : loading ? ' · memuat data BMS…' : ' · data BMS belum tersedia'}
              </p>
            </div>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', gap: 9, alignItems: 'center', border: '1px solid rgba(94,234,212,.45)', background: 'rgba(20,184,166,.13)', color: '#5eead4', borderRadius: 999, padding: '10px 15px', fontSize: 12, fontWeight: 900 }}>
                <i style={{ width: 9, height: 9, borderRadius: '50%', background: online ? '#2dd4bf' : '#f59e0b', animation: 'fmsPulse 1.6s ease-out infinite' }} />
                {online ? 'BMS LIVE' : 'BMS BELUM UPDATE'}
              </div>
              <button
                type="button"
                onClick={onEnter}
                style={{ border: 0, borderRadius: 999, padding: '12px 20px', background: 'linear-gradient(135deg,#0d9488,#0284c7)', color: '#fff', fontWeight: 900, fontSize: 13.5, cursor: 'pointer', boxShadow: '0 12px 28px rgba(2,132,199,.4)', fontFamily: 'inherit' }}
              >
                Masuk ke Aplikasi →
              </button>
            </div>
          </div>

          <section className="kpis">
            {[
              ['Point BMS Terpantau', loading ? '…' : totalPoints.toLocaleString('id-ID'), online ? 'Bridge aktif' : 'Cek bridge BMS', false],
              ['Alarm Aktif', loading ? '…' : String(alarms), alarms ? 'Perlu perhatian' : 'Semua aman', alarms > 0],
              ['Beban Listrik', powerKw > 0 ? `${powerKw.toLocaleString('id-ID', { maximumFractionDigits: 0 })} kW` : '—', 'Dari panel PM2200', false],
              ['Sistem Terhubung', loading ? '…' : String(systems.length), 'Kelompok peralatan', false],
            ].map(([label, value, sub, warn]) => (
              <div className="kpi" key={String(label)}>
                <span style={{ fontSize: 10.5, color: '#7dd3fc', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '.08em' }}>{label}</span>
                <b style={{ fontSize: 30, display: 'block', margin: '7px 0 3px', color: '#f8fafc' }}>{value}</b>
                <small style={{ color: warn ? '#fbbf24' : '#5eead4', fontWeight: 800 }}>{sub}</small>
              </div>
            ))}
          </section>

          <section className="grid">
            <div className="panel">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                <h3 style={{ margin: 0, fontSize: 15.5, color: '#f0fdfa' }}>Status Sistem</h3>
                <span style={{ color: '#5eead4', fontSize: 11, fontWeight: 900, letterSpacing: '.08em' }}>REAL-TIME</span>
              </div>
              {systems.length ? (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  {systems.map((s) => (
                    <button key={s.name} type="button" className="sys" onClick={onEnter}>
                      <b style={{ fontSize: 13.5, display: 'flex', justifyContent: 'space-between', color: '#f8fafc' }}>
                        {SYSTEM_ICON[s.name] || '📟'} {SYSTEM_LABEL[s.name] || s.name}
                        <span style={{ width: 9, height: 9, borderRadius: '50%', background: online ? '#22c55e' : '#f59e0b', boxShadow: `0 0 13px ${online ? '#22c55e' : '#f59e0b'}` }} />
                      </b>
                      <p style={{ margin: '7px 0 0', color: '#94a3b8', fontSize: 12 }}>{s.count.toLocaleString('id-ID')} point terpantau</p>
                    </button>
                  ))}
                </div>
              ) : (
                <p style={{ color: '#94a3b8', fontSize: 13, lineHeight: 1.6, margin: 0 }}>
                  {loading ? 'Memuat status sistem dari Live BMS…' : 'Belum ada data sistem. Pastikan bridge di PC BMS berjalan dan sudah scan semua sistem.'}
                </p>
              )}
            </div>
            <div className="panel">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                <h3 style={{ margin: 0, fontSize: 15.5, color: '#f0fdfa' }}>Alarm Terkini</h3>
                <span style={{ color: alarms ? '#fda4af' : '#5eead4', fontSize: 11, fontWeight: 900 }}>{alarms} AKTIF</span>
              </div>
              {data?.alarms?.length ? (
                data.alarms.slice(0, 4).map((al) => (
                  <div key={al.id} style={{ padding: '10px 0', borderBottom: '1px solid rgba(148,163,184,.16)' }}>
                    <b style={{ fontSize: 13, color: '#fecdd3', display: 'block' }}>🔴 {al.source || 'Alarm BMS'}</b>
                    <span style={{ fontSize: 12, color: '#94a3b8' }}>{al.message || al.state}</span>
                  </div>
                ))
              ) : (
                <p style={{ color: '#94a3b8', fontSize: 13, lineHeight: 1.6, margin: 0 }}>
                  {loading ? 'Memeriksa alarm…' : '✅ Tidak ada alarm aktif. Gedung dalam kondisi aman.'}
                </p>
              )}
              <button
                type="button"
                onClick={onEnter}
                style={{ width: '100%', marginTop: 16, border: '1px solid rgba(94,234,212,.45)', borderRadius: 14, padding: 13, background: 'rgba(20,184,166,.12)', color: '#99f6e4', fontWeight: 900, fontSize: 13.5, cursor: 'pointer', fontFamily: 'inherit' }}
              >
                Buka Aplikasi FMS →
              </button>
            </div>
          </section>
        </section>
      </div>
      <div className="ticker">
        <div>
          {[...tickerItems, ...tickerItems].map((t, i) => (
            <span key={i}>{t}</span>
          ))}
        </div>
      </div>
    </div>
  );
};

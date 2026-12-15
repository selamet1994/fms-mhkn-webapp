import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';

interface AssetItem {
  code: string;
  name: string;
  location: string;
  category: string;
  merk: string;
  serial: string;
  view: string;
  raw: Record<string, unknown>;
}

interface AssetQrModalProps {
  open: boolean;
  initialCode?: string;
  fmsAssets?: Array<Record<string, unknown>>;
  biomedisAssets?: Array<Record<string, unknown>>;
  reports?: Array<Record<string, unknown>>;
  portalTickets?: Array<Record<string, unknown>>;
  onClose: () => void;
  onNavigate: (view: string) => void;
  onOpenBms: () => void;
}

function str(v: unknown): string {
  return v === null || v === undefined ? '' : String(v).trim();
}

function normalizeAssets(
  fmsAssets: Array<Record<string, unknown>> = [],
  biomedisAssets: Array<Record<string, unknown>> = []
): AssetItem[] {
  const out: AssetItem[] = [];
  for (const a of fmsAssets) {
    const code = str(a.kodeAset) || (a.no ? `FMS-${a.no}` : '');
    if (!code) continue;
    out.push({
      code,
      name: str(a.namaItem) || code,
      location: str(a.lokasi),
      category: str(a.kategori) || 'Aset FMS',
      merk: str(a.merk),
      serial: str(a.serialNumber),
      view: 'fms-assets',
      raw: a,
    });
  }
  for (const a of biomedisAssets) {
    const code = str(a.kodeAset);
    if (!code) continue;
    out.push({
      code,
      name: str(a.namaAlat) || code,
      location: str(a.unitRuangan),
      category: 'Alat Medis',
      merk: str(a.merk),
      serial: str(a.serialNumber) || str(a.noSeri),
      view: 'biomedis',
      raw: a,
    });
  }
  return out;
}

export function assetDeepLink(code: string): string {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('aset', code);
  return url.toString();
}

export const AssetQrModal: React.FC<AssetQrModalProps> = ({
  open,
  initialCode = '',
  fmsAssets,
  biomedisAssets,
  reports,
  portalTickets,
  onClose,
  onNavigate,
  onOpenBms,
}) => {
  const assets = useMemo(() => normalizeAssets(fmsAssets, biomedisAssets), [fmsAssets, biomedisAssets]);
  const [query, setQuery] = useState('');
  const [selectedCode, setSelectedCode] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');

  useEffect(() => {
    if (open && initialCode) setSelectedCode(initialCode);
  }, [open, initialCode]);

  const selected = useMemo(
    () => assets.find((a) => a.code.toLowerCase() === selectedCode.toLowerCase()) || null,
    [assets, selectedCode]
  );

  useEffect(() => {
    let cancelled = false;
    if (!selected) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(assetDeepLink(selected.code), { width: 420, margin: 2 })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [selected]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? assets.filter((a) =>
          `${a.code} ${a.name} ${a.location} ${a.category} ${a.merk} ${a.serial}`.toLowerCase().includes(q)
        )
      : assets;
    return list.slice(0, 60);
  }, [assets, query]);

  const related = useMemo(() => {
    if (!selected) return { reports: [] as Array<Record<string, unknown>>, tickets: [] as Array<Record<string, unknown>> };
    const needles = [selected.code, selected.name].map((s) => s.toLowerCase()).filter((s) => s.length >= 3);
    const match = (obj: Record<string, unknown>) => {
      const text = Object.values(obj).map((v) => str(v)).join(' ').toLowerCase();
      return needles.some((n) => text.includes(n));
    };
    return {
      reports: (reports || []).filter(match).slice(0, 5),
      tickets: (portalTickets || []).filter(match).slice(0, 5),
    };
  }, [selected, reports, portalTickets]);

  if (!open) return null;

  const downloadLabel = async () => {
    if (!selected || !qrDataUrl) return;
    const canvas = document.createElement('canvas');
    canvas.width = 900;
    canvas.height = 520;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#0f766e';
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);
    const img = new Image();
    await new Promise<void>((resolve) => {
      img.onload = () => resolve();
      img.src = qrDataUrl;
    });
    ctx.drawImage(img, 35, 55, 410, 410);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 34px Arial';
    ctx.fillText('FMS MHKN', 480, 95);
    ctx.font = '24px Arial';
    ctx.fillStyle = '#475569';
    ctx.fillText('Mayapada Hospital Kuningan', 480, 130);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 40px Arial';
    const name = selected.name.length > 24 ? `${selected.name.slice(0, 24)}…` : selected.name;
    ctx.fillText(name, 480, 205);
    ctx.font = 'bold 34px monospace';
    ctx.fillStyle = '#0f766e';
    ctx.fillText(selected.code, 480, 260);
    ctx.font = '26px Arial';
    ctx.fillStyle = '#334155';
    if (selected.location) ctx.fillText(`Lokasi: ${selected.location}`.slice(0, 34), 480, 315);
    if (selected.merk) ctx.fillText(`Merk: ${selected.merk}`.slice(0, 34), 480, 355);
    if (selected.serial) ctx.fillText(`S/N: ${selected.serial}`.slice(0, 34), 480, 395);
    ctx.font = '22px Arial';
    ctx.fillStyle = '#64748b';
    ctx.fillText('Scan untuk riwayat, PPM & status', 480, 455);
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `label-qr-${selected.code}.png`;
    a.click();
  };

  const detailRows = selected
    ? Object.entries(selected.raw)
        .map(([k, v]) => [k, str(v)] as const)
        .filter(([, v]) => v && v.length <= 120)
        .slice(0, 14)
    : [];

  return (
    <div
      className="fms-ops-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="QR Label Aset"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="fms-ops-modal" style={{ maxWidth: 760, width: '96vw' }}>
        <div className="fms-ops-header">
          <div>
            <h2>🏷️ QR Label Aset</h2>
            <p>
              Cetak label, tempel di peralatan. Scan QR membuka halaman aset ini: riwayat laporan, tiket, dan akses
              status BMS.
            </p>
          </div>
          <button type="button" className="fms-ops-close" onClick={onClose} aria-label="Tutup">
            ✕
          </button>
        </div>

        <input
          type="search"
          className="fms-setup-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari kode aset, nama peralatan, lokasi, merk..."
          style={{ marginBottom: 10 }}
        />

        {assets.length === 0 ? (
          <div style={{ padding: 18, textAlign: 'center', fontSize: 12.5, opacity: 0.8 }}>
            Data aset belum termuat. Tunggu sinkronisasi selesai, lalu buka lagi menu ini.
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
            <div style={{ maxHeight: 380, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {filtered.map((a) => (
                <button
                  key={`${a.view}-${a.code}`}
                  type="button"
                  onClick={() => setSelectedCode(a.code)}
                  style={{
                    textAlign: 'left',
                    padding: '8px 11px',
                    borderRadius: 10,
                    border: `1px solid ${selected?.code === a.code ? '#0f766e' : 'rgba(148,163,184,0.3)'}`,
                    background: selected?.code === a.code ? 'rgba(15,118,110,0.10)' : 'transparent',
                    color: 'inherit',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: 12.5 }}>{a.name}</div>
                  <div style={{ fontSize: 11, opacity: 0.75 }}>
                    {a.code} · {a.category}
                    {a.location ? ` · ${a.location}` : ''}
                  </div>
                </button>
              ))}
              {filtered.length === 0 && (
                <div style={{ fontSize: 12, opacity: 0.75, padding: 12, textAlign: 'center' }}>
                  Tidak ada aset yang cocok.
                </div>
              )}
            </div>

            <div>
              {!selected ? (
                <div style={{ padding: 18, textAlign: 'center', fontSize: 12.5, opacity: 0.8 }}>
                  Pilih aset di sebelah kiri untuk membuat label QR-nya.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div
                    style={{
                      border: '2px solid #0f766e',
                      borderRadius: 14,
                      padding: 14,
                      display: 'flex',
                      gap: 14,
                      alignItems: 'center',
                      background: '#ffffff',
                      color: '#0f172a',
                    }}
                  >
                    {qrDataUrl ? (
                      <img src={qrDataUrl} alt={`QR ${selected.code}`} style={{ width: 150, height: 150 }} />
                    ) : (
                      <div style={{ width: 150, height: 150, display: 'grid', placeItems: 'center' }}>Memuat QR…</div>
                    )}
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 800, fontSize: 13 }}>FMS MHKN</div>
                      <div style={{ fontSize: 11, color: '#64748b', marginBottom: 8 }}>Mayapada Hospital Kuningan</div>
                      <div style={{ fontWeight: 800, fontSize: 17, lineHeight: 1.25 }}>{selected.name}</div>
                      <div style={{ fontFamily: 'monospace', fontWeight: 800, color: '#0f766e', fontSize: 15 }}>
                        {selected.code}
                      </div>
                      {selected.location && <div style={{ fontSize: 12 }}>📍 {selected.location}</div>}
                      {selected.merk && <div style={{ fontSize: 12 }}>Merk: {selected.merk}</div>}
                      {selected.serial && <div style={{ fontSize: 12 }}>S/N: {selected.serial}</div>}
                      <div style={{ fontSize: 11, color: '#64748b', marginTop: 8 }}>
                        Scan untuk riwayat, PPM &amp; status
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    <button type="button" className="fms-btn-primary" onClick={() => void downloadLabel()}>
                      ⬇ Unduh Label PNG
                    </button>
                    <button
                      type="button"
                      className="fms-btn-secondary"
                      onClick={() => {
                        onClose();
                        onNavigate(selected.view);
                      }}
                    >
                      Buka Data Aset
                    </button>
                    <button
                      type="button"
                      className="fms-btn-secondary"
                      onClick={() => {
                        onClose();
                        onOpenBms();
                      }}
                    >
                      ● Status Live BMS
                    </button>
                  </div>

                  {(related.reports.length > 0 || related.tickets.length > 0) && (
                    <div style={{ fontSize: 12 }}>
                      <strong>Riwayat terkait</strong>
                      {related.tickets.map((t, i) => (
                        <div key={`t-${i}`} style={{ padding: '5px 0', borderBottom: '1px solid rgba(148,163,184,0.2)' }}>
                          🎫 {str(t.noTiket) || 'Tiket'} — {str(t.keluhan).slice(0, 70)} ({str(t.statusInternalFms) || str(t.statusPortal) || 'Open'})
                        </div>
                      ))}
                      {related.reports.map((r, i) => (
                        <div key={`r-${i}`} style={{ padding: '5px 0', borderBottom: '1px solid rgba(148,163,184,0.2)' }}>
                          📋 {str(r.tanggal)} — {str(r.kegiatan).slice(0, 70)} ({str(r.status) || 'proses'})
                        </div>
                      ))}
                    </div>
                  )}

                  {detailRows.length > 0 && (
                    <details style={{ fontSize: 12 }}>
                      <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Detail data aset</summary>
                      <div style={{ marginTop: 8, display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 12px' }}>
                        {detailRows.map(([k, v]) => (
                          <React.Fragment key={k}>
                            <span style={{ opacity: 0.7 }}>{k}</span>
                            <span style={{ wordBreak: 'break-word' }}>{v}</span>
                          </React.Fragment>
                        ))}
                      </div>
                    </details>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

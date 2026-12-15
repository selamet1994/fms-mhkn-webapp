import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [massBusy, setMassBusy] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [scanMsg, setScanMsg] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);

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
    return list.slice(0, 200);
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


  const toggleChecked = (code: string) => {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  };

  // Unduh massal: satu lembar PNG berisi banyak label (3 kolom), siap cetak A4.
  const downloadMassSheet = async () => {
    const chosen = assets.filter((a) => checked.has(a.code));
    if (chosen.length === 0 || massBusy) return;
    setMassBusy(true);
    try {
      const cols = 3;
      const labelW = 560;
      const labelH = 330;
      const rows = Math.ceil(chosen.length / cols);
      const canvas = document.createElement('canvas');
      canvas.width = cols * labelW;
      canvas.height = rows * labelH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < chosen.length; i++) {
        const a = chosen[i];
        const x = (i % cols) * labelW;
        const y = Math.floor(i / cols) * labelH;
        const qr = await QRCode.toDataURL(assetDeepLink(a.code), { width: 300, margin: 1 });
        const img = new Image();
        await new Promise<void>((resolve) => {
          img.onload = () => resolve();
          img.src = qr;
        });
        ctx.strokeStyle = '#0f766e';
        ctx.lineWidth = 4;
        ctx.strokeRect(x + 6, y + 6, labelW - 12, labelH - 12);
        ctx.drawImage(img, x + 18, y + 28, 270, 270);
        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 24px Arial';
        ctx.fillText('FMS MHKN', x + 305, y + 60);
        ctx.font = 'bold 27px Arial';
        const nm = a.name.length > 18 ? `${a.name.slice(0, 18)}…` : a.name;
        ctx.fillText(nm, x + 305, y + 110);
        ctx.font = 'bold 25px monospace';
        ctx.fillStyle = '#0f766e';
        ctx.fillText(a.code.slice(0, 20), x + 305, y + 150);
        ctx.font = '21px Arial';
        ctx.fillStyle = '#334155';
        if (a.location) ctx.fillText(a.location.slice(0, 24), x + 305, y + 190);
        if (a.merk) ctx.fillText(`Merk: ${a.merk}`.slice(0, 24), x + 305, y + 222);
        if (a.serial) ctx.fillText(`S/N: ${a.serial}`.slice(0, 24), x + 305, y + 254);
        ctx.font = '18px Arial';
        ctx.fillStyle = '#64748b';
        ctx.fillText('Scan: riwayat & status', x + 305, y + 295);
      }
      const link = document.createElement('a');
      link.href = canvas.toDataURL('image/png');
      link.download = `label-qr-aset-massal-${chosen.length}.png`;
      link.click();
    } finally {
      setMassBusy(false);
    }
  };


  // Scan QR pakai kamera (BarcodeDetector bawaan Chrome Android).
  useEffect(() => {
    if (!scanOpen) return;
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    const Detector = (window as unknown as { BarcodeDetector?: new (o: object) => { detect: (v: HTMLVideoElement) => Promise<Array<{ rawValue: string }>> } }).BarcodeDetector;
    if (!Detector || !navigator.mediaDevices?.getUserMedia) {
      setScanMsg('Scanner kamera tidak didukung browser ini. Ketik kode aset di pencarian, atau scan label pakai kamera HP biasa.');
      return;
    }
    const detector = new Detector({ formats: ['qr_code'] });
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'environment' } })
      .then((st) => {
        stream = st;
        if (videoRef.current) {
          videoRef.current.srcObject = st;
          void videoRef.current.play();
        }
        const tick = async () => {
          if (stopped || !videoRef.current) return;
          try {
            const codes = await detector.detect(videoRef.current);
            if (codes.length > 0) {
              const raw = codes[0].rawValue || '';
              let code = raw.trim();
              try {
                code = new URL(raw).searchParams.get('aset') || code;
              } catch {
                // QR berisi kode mentah
              }
              setSelectedCode(code);
              setScanOpen(false);
              setScanMsg(`QR terbaca: ${code}`);
              return;
            }
          } catch {
            // frame belum siap
          }
          raf = window.requestAnimationFrame(() => void tick());
        };
        void tick();
      })
      .catch(() => setScanMsg('Izin kamera ditolak. Aktifkan izin kamera, atau ketik kode aset manual.'));
    return () => {
      stopped = true;
      window.cancelAnimationFrame(raf);
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, [scanOpen]);

  // Cetak lembar A4 berisi stiker terpilih (seperti menu Cetak Stiker QR bawaan).
  const printSheetA4 = async () => {
    const chosen = assets.filter((a) => checked.has(a.code));
    const list = chosen.length > 0 ? chosen : selected ? [selected] : [];
    if (list.length === 0) return;
    const cards: string[] = [];
    for (const a of list) {
      const qr = await QRCode.toDataURL(assetDeepLink(a.code), { width: 320, margin: 1 });
      cards.push(
        `<div class="card"><img src="${qr}"/><div class="txt"><div class="brand">FMS MHKN</div>` +
          `<div class="name">${a.name}</div><div class="code">${a.code}</div>` +
          (a.location ? `<div>${a.location}</div>` : '') +
          (a.merk ? `<div>Merk: ${a.merk}</div>` : '') +
          (a.serial ? `<div>S/N: ${a.serial}</div>` : '') +
          `<div class="hint">Scan: riwayat &amp; status</div></div></div>`
      );
    }
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.write(
      `<!doctype html><html><head><meta charset="utf-8"><title>Cetak Stiker QR Aset FMS</title>` +
        `<style>@page{size:A4 portrait;margin:8mm}*{box-sizing:border-box;font-family:Arial,sans-serif}` +
        `body{margin:0}.grid{display:grid;grid-template-columns:repeat(2,1fr);gap:6mm}` +
        `.card{border:2px solid #0f766e;border-radius:4mm;padding:4mm;display:flex;gap:4mm;align-items:center;page-break-inside:avoid}` +
        `.card img{width:32mm;height:32mm}.brand{font-weight:800;font-size:11pt}` +
        `.name{font-weight:800;font-size:14pt;line-height:1.2}.code{font-family:monospace;font-weight:800;color:#0f766e;font-size:13pt}` +
        `.txt div{font-size:10pt}.hint{color:#64748b;font-size:8.5pt;margin-top:2mm}</style></head>` +
        `<body><div class="grid">${cards.join('')}</div><script>window.onload=()=>window.print()<\/script></body></html>`
    );
    w.document.close();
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
            <h2>▦ Cetak Stiker QR Aset FMS</h2>
            <p>
              Tempel di fisik peralatan · Scan lewat tombol “Scan QR Aset” atau kamera HP untuk membuka riwayat,
              tiket, dan status BMS peralatan tersebut.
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

        {scanOpen && (
          <div style={{ marginBottom: 12, textAlign: 'center' }}>
            <video
              ref={videoRef}
              playsInline
              muted
              style={{ width: '100%', maxWidth: 420, borderRadius: 14, background: '#0f172a' }}
            />
            <div style={{ fontSize: 12, marginTop: 6, opacity: 0.85 }}>
              {scanMsg || 'Arahkan kamera ke stiker QR peralatan…'}
            </div>
          </div>
        )}
        {!scanOpen && scanMsg && <div style={{ fontSize: 12, marginBottom: 10 }}>{scanMsg}</div>}

        {assets.length === 0 ? (
          <div style={{ padding: 18, textAlign: 'center', fontSize: 12.5, opacity: 0.8 }}>
            Data aset belum termuat. Tunggu sinkronisasi selesai, lalu buka lagi menu ini.
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                <button
                  type="button"
                  className="fms-btn-secondary"
                  onClick={() => setChecked(new Set(filtered.map((a) => a.code)))}
                >
                  Pilih Semua ({filtered.length})
                </button>
                <button type="button" className="fms-btn-secondary" onClick={() => setChecked(new Set())}>
                  Kosongkan
                </button>
                <button
                  type="button"
                  className="fms-btn-primary"
                  disabled={checked.size === 0 || massBusy}
                  onClick={() => void downloadMassSheet()}
                >
                  {massBusy ? 'Menyiapkan…' : `⬇ Unduh Massal (${checked.size} label)`}
                </button>
                <button
                  type="button"
                  className="fms-btn-secondary"
                  disabled={checked.size === 0 && !selected}
                  onClick={() => void printSheetA4()}
                >
                  🖨 Cetak A4 ({checked.size > 0 ? checked.size : selected ? 1 : 0})
                </button>
                <button type="button" className="fms-btn-secondary" onClick={() => setScanOpen((v) => !v)}>
                  📷 Scan QR Aset
                </button>
              </div>
              <div style={{ maxHeight: 340, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {filtered.map((a) => (
                <div
                  key={`${a.view}-${a.code}`}
                  style={{ display: 'flex', gap: 8, alignItems: 'stretch' }}
                >
                  <label
                    style={{ display: 'flex', alignItems: 'center', padding: '0 2px', cursor: 'pointer' }}
                    title="Pilih untuk unduh massal"
                  >
                    <input
                      type="checkbox"
                      checked={checked.has(a.code)}
                      onChange={() => toggleChecked(a.code)}
                      style={{ width: 18, height: 18 }}
                    />
                  </label>
                <button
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
                </div>
              ))}
              {filtered.length === 0 && (
                <div style={{ fontSize: 12, opacity: 0.75, padding: 12, textAlign: 'center' }}>
                  Tidak ada aset yang cocok.
                </div>
              )}
              </div>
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

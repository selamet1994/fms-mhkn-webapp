import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { lookupQrTarget } from '../utils/fmsDataReader';

interface QrScannerModalProps {
  onClose: () => void;
}

interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<Array<{ rawValue?: string }>>;
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({ onClose }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [manualCode, setManualCode] = useState('');
  const [cameraError, setCameraError] = useState('');
  const [cameraReady, setCameraReady] = useState(false);
  const [detected, setDetected] = useState<ReturnType<typeof lookupQrTarget> | null>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timerId = 0;
    let stopped = false;

    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Browser tidak mendukung akses kamera langsung. Gunakan input manual di bawah.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          setCameraReady(true);
        }

        const BarcodeCtor = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike })
          .BarcodeDetector;
        const detector = BarcodeCtor ? new BarcodeCtor({ formats: ['qr_code', 'code_128', 'code_39'] }) : null;

        const scanLoop = async () => {
          if (stopped) return;
          try {
            const video = videoRef.current;
            if (video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
              let foundValue = '';
              if (detector) {
                const codes = await detector.detect(video);
                foundValue = codes.find((c) => c.rawValue && c.rawValue.trim())?.rawValue || '';
              } else {
                const canvas = canvasRef.current || document.createElement('canvas');
                canvasRef.current = canvas;
                const scale = Math.min(1, 520 / Math.max(video.videoWidth, video.videoHeight));
                canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
                canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
                const ctx = canvas.getContext('2d', { willReadFrequently: true });
                if (ctx) {
                  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
                  const qr = jsQR(imgData.data, imgData.width, imgData.height, { inversionAttempts: 'dontInvert' });
                  if (qr?.data) foundValue = qr.data;
                }
              }

              if (foundValue.trim()) {
                const res = lookupQrTarget(foundValue);
                setDetected(res);
                setManualCode(foundValue);
                return;
              }
            }
          } catch {
            // ignore transient frame errors
          }
          timerId = window.setTimeout(() => {
            void scanLoop();
          }, 220);
        };
        void scanLoop();
      } catch (err) {
        setCameraError(
          err instanceof Error
            ? `Kamera tidak dapat dibuka (${err.message}). Gunakan input manual di bawah.`
            : 'Kamera tidak dapat dibuka. Gunakan input manual di bawah.'
        );
      }
    };

    void startCamera();
    return () => {
      stopped = true;
      if (timerId) window.clearTimeout(timerId);
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const handleLookupManual = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    setDetected(lookupQrTarget(manualCode));
  };

  const handleOpenTarget = () => {
    if (!detected?.targetUrl) return;
    window.location.href = detected.targetUrl;
  };

  return (
    <div className="fms-ops-backdrop" role="dialog" aria-modal="true" aria-label="Scan QR Aset FMS">
      <div className="fms-ops-modal fms-hub-modal-sm">
        <div className="fms-ops-header">
          <div>
            <h2>Scan QR Aset &amp; Checklist</h2>
            <p>Arahkan kamera HP ke stiker QR Chiller, AHU, Panel, Biomedis, atau Fire Alarm</p>
          </div>
          <button type="button" className="fms-ops-close" onClick={onClose} aria-label="Tutup">
            ✕
          </button>
        </div>

        <div className="fms-qr-viewport">
          <video ref={videoRef} playsInline muted className="fms-qr-video" />
          <div className="fms-qr-reticle" />
          {!cameraReady && !cameraError && (
            <div className="fms-qr-overlay-msg">Membuka kamera belakang...</div>
          )}
        </div>

        {cameraError && <div className="fms-setup-status">{cameraError}</div>}

        <form onSubmit={handleLookupManual} className="fms-ops-url-row" style={{ marginTop: 12 }}>
          <input
            type="text"
            className="fms-setup-input"
            placeholder="Contoh: FMS-MHKN-FIRE-PUMP atau Serial Number aset..."
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
          />
          <button type="submit" className="fms-btn-primary">
            Cari Kode
          </button>
        </form>

        {detected && (
          <div className="fms-qr-result">
            <strong>{detected.title}</strong>
            <p>{detected.subtitle}</p>
            {detected.matchedAsset && (
              <div className="fms-qr-meta">
                <span>Merk: {detected.matchedAsset.merk || '-'}</span>
                <span>Tipe: {detected.matchedAsset.typeSpec || '-'}</span>
                <span>Mobilitas: {detected.matchedAsset.moveableType}</span>
              </div>
            )}
            {detected.targetUrl && (
              <div style={{ marginTop: 10, display: 'flex', gap: 8 }}>
                <button type="button" className="fms-btn-primary" onClick={handleOpenTarget}>
                  Buka Modul Terkait
                </button>
                <button type="button" className="fms-btn-secondary" onClick={() => setDetected(null)}>
                  Scan Lagi
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

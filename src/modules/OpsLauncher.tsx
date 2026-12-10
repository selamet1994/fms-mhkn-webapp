import React, { Suspense, lazy, useEffect, useState } from 'react';
import type { BmkgWeather } from '../types/fms';
import type { SmartHubTab } from './SmartCommandHub';

const SystemOpsPanel = lazy(() => import('./SystemOpsPanel'));
const SmartCommandHub = lazy(() =>
  import('./SmartCommandHub').then((m) => ({ default: m.SmartCommandHub }))
);
const QrScannerModal = lazy(() =>
  import('./QrScannerModal').then((m) => ({ default: m.QrScannerModal }))
);

interface OpsLauncherProps {
  onRefreshBmkg: (force?: boolean) => Promise<BmkgWeather | null>;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function isAdminSessionActive(): boolean {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('ops') === '1' || params.get('setup') === '1') return true;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      const val = localStorage.getItem(k);
      if (!val || !val.includes('"role"')) continue;
      try {
        const parsed = JSON.parse(val) as { role?: string; username?: string };
        if (parsed && parsed.username && String(parsed.role || '').toLowerCase() === 'admin') {
          return true;
        }
      } catch {
        // ignore non-JSON entries
      }
    }
  } catch {
    // ignore storage errors
  }
  return false;
}

function readOfflineQueueCount(): number {
  try {
    const raw = localStorage.getItem('fms_offline_mutation_queue_v1');
    if (!raw) return 0;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}

export const OpsLauncher: React.FC<OpsLauncherProps> = ({ onRefreshBmkg }) => {
  const [open, setOpen] = useState<boolean>(() => {
    try {
      return new URLSearchParams(window.location.search).get('ops') === '1';
    } catch {
      return false;
    }
  });
  const [visible, setVisible] = useState<boolean>(() => isAdminSessionActive());
  const [hubTab, setHubTab] = useState<SmartHubTab | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );
  const [queueCount, setQueueCount] = useState<number>(() => readOfflineQueueCount());
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1280 : false
  );
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installDismissed, setInstallDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('fms_pwa_install_dismissed_v1') === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const syncVisibility = () => {
      setVisible(isAdminSessionActive());
      setQueueCount(readOfflineQueueCount());
    };
    const interval = window.setInterval(syncVisibility, 4000);
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    const onQueueChange = () => setQueueCount(readOfflineQueueCount());
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        setVisible(true);
        setOpen((prev) => !prev);
      }
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setHubTab((prev) => (prev ? null : 'executive'));
      }
    };

    window.addEventListener('storage', syncVisibility);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('fms-offline-queue-change', onQueueChange);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('storage', syncVisibility);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('fms-offline-queue-change', onQueueChange);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setInstallPrompt(null);
    }
  };

  const dismissInstall = () => {
    setInstallDismissed(true);
    try {
      localStorage.setItem('fms_pwa_install_dismissed_v1', '1');
    } catch {
      // ignore
    }
  };

  const clearOfflineQueue = () => {
    try {
      localStorage.setItem('fms_offline_mutation_queue_v1', '[]');
      window.dispatchEvent(new CustomEvent('fms-offline-queue-change', { detail: 0 }));
      setQueueCount(0);
    } catch {
      // ignore
    }
  };

  return (
    <>
      {(!isOnline || queueCount > 0) && (
        <div className={`fms-sync-pill ${!isOnline ? 'offline' : 'pending'}`} role="status">
          <span className="fms-sync-dot" />
          <span>
            {!isOnline
              ? `Mode Offline (Basement)${queueCount > 0 ? ` · ${queueCount} data menunggu sinyal` : ''}`
              : `${queueCount} data antrean siap disinkronkan`}
          </span>
          {queueCount > 0 && (
            <button
              type="button"
              onClick={clearOfflineQueue}
              title="Bersihkan antrean lokal yang macet"
              style={{
                border: 'none',
                background: 'rgba(255,255,255,0.2)',
                color: 'inherit',
                borderRadius: 999,
                padding: '1px 7px',
                fontSize: 10.5,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Bersihkan
            </button>
          )}
        </div>
      )}

      {installPrompt && !installDismissed && (
        <div className="fms-pwa-banner" role="region" aria-label="Install Aplikasi FMS">
          <span>Install Aplikasi FMS MHKN di HP untuk akses cepat &amp; mode offline</span>
          <div className="fms-pwa-actions">
            <button type="button" className="fms-btn-primary" onClick={() => void handleInstallPwa()}>
              Install
            </button>
            <button type="button" className="fms-btn-secondary" onClick={dismissInstall}>
              Nanti
            </button>
          </div>
        </div>
      )}

      <div className={`fms-smart-dock ${dockCollapsed ? 'collapsed' : ''}`} aria-label="Akses Cepat FMS">
        {dockCollapsed ? (
          <button
            type="button"
            className="fms-dock-btn primary"
            title="Buka Akses Cepat: Command Hub, Scan QR & TV Live"
            onClick={() => setDockCollapsed(false)}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="3" width="7" height="9" rx="1.5" />
              <rect x="14" y="3" width="7" height="5" rx="1.5" />
              <rect x="14" y="12" width="7" height="9" rx="1.5" />
              <rect x="3" y="16" width="7" height="5" rx="1.5" />
            </svg>
            <span>Hub</span>
          </button>
        ) : (
          <>
            <button
              type="button"
              className="fms-dock-btn primary"
              title="FMS Smart Command Hub: KPI, Anomali, Peta Lantai & Leaderboard (Ctrl+Shift+K)"
              onClick={() => setHubTab('executive')}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="3" width="7" height="9" rx="1.5" />
                <rect x="14" y="3" width="7" height="5" rx="1.5" />
                <rect x="14" y="12" width="7" height="9" rx="1.5" />
                <rect x="3" y="16" width="7" height="5" rx="1.5" />
              </svg>
              <span>Command Hub</span>
            </button>
            <button
              type="button"
              className="fms-dock-btn"
              title="Scan QR Stiker Aset / Checklist"
              onClick={() => setQrOpen(true)}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 7V5a2 2 0 0 1 2-2h2" />
                <path d="M17 3h2a2 2 0 0 1 2 2v2" />
                <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
                <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
                <rect x="7" y="7" width="4" height="4" />
                <rect x="13" y="7" width="4" height="4" />
                <rect x="7" y="13" width="4" height="4" />
                <path d="M13 13h4v4" />
              </svg>
              <span>Scan QR</span>
            </button>
            <button
              type="button"
              className="fms-dock-btn"
              title="Mode TV Command Center (Auto-Carousel)"
              onClick={() => setHubTab('tv')}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="2" y="4" width="20" height="14" rx="2" />
                <path d="M8 21h8" />
                <path d="M12 18v3" />
              </svg>
              <span>TV Live</span>
            </button>
            <button
              type="button"
              className="fms-dock-btn fms-dock-collapse"
              title="Kecilkan Akses Cepat"
              aria-label="Kecilkan Akses Cepat"
              onClick={() => setDockCollapsed(true)}
            >
              ✕
            </button>
          </>
        )}
      </div>

      {visible && (
        <button
          id="fms-ops-fab"
          type="button"
          title="Panel Sistem, Backup 5 DB & Pemeliharaan (Ctrl+Shift+M)"
          onClick={() => setOpen(true)}
        >
          Ops
        </button>
      )}

      {open && (
        <Suspense
          fallback={
            <div className="fms-ops-backdrop">
              <div className="fms-ops-loading">Memuat Panel Sistem...</div>
            </div>
          }
        >
          <SystemOpsPanel onClose={() => setOpen(false)} onRefreshBmkg={onRefreshBmkg} />
        </Suspense>
      )}

      {hubTab && (
        <Suspense
          fallback={
            <div className="fms-ops-backdrop">
              <div className="fms-ops-loading">Memuat FMS Command Hub...</div>
            </div>
          }
        >
          <SmartCommandHub
            initialTab={hubTab}
            onClose={() => setHubTab(null)}
            onOpenQr={() => {
              setHubTab(null);
              setQrOpen(true);
            }}
          />
        </Suspense>
      )}

      {qrOpen && (
        <Suspense
          fallback={
            <div className="fms-ops-backdrop">
              <div className="fms-ops-loading">Menyiapkan Scanner QR...</div>
            </div>
          }
        >
          <QrScannerModal onClose={() => setQrOpen(false)} />
        </Suspense>
      )}
    </>
  );
};

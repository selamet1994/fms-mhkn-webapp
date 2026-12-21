import React, { Suspense, lazy, useEffect, useState } from 'react';
import { getStoredSessionToken } from '../services/gasBridge';
import { QuickToolsOverlay } from './QuickToolsModal';
import type { BmkgWeather } from '../types/fms';

const SystemOpsPanel = lazy(() => import('./SystemOpsPanel'));
const AiAgentWidget = lazy(() => import('./AiAgentWidget'));
const RosterScheduleImport = lazy(() =>
  import('./RosterScheduleImport').then((m) => ({ default: m.RosterScheduleImport }))
);

interface OpsLauncherProps {
  onRefreshBmkg: (force?: boolean) => Promise<BmkgWeather | null>;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface ActiveSessionInfo {
  loggedIn: boolean;
  isAdmin: boolean;
  displayName: string;
}

function readActiveSessionInfo(): ActiveSessionInfo {
  const empty: ActiveSessionInfo = { loggedIn: false, isAdmin: false, displayName: '' };
  try {
    const token = getStoredSessionToken();

    let foundRole = '';
    let foundName = '';
    const candidates = [
      localStorage.getItem('laporanTim_session'),
      localStorage.getItem('fms_mhkn_session_v1'),
    ];

    for (const raw of candidates) {
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as {
          role?: string;
          username?: string;
          nama_lengkap?: string;
          nama?: string;
          name?: string;
        };
        const role = String(parsed?.role || '').trim().toLowerCase();
        if (parsed?.username && (role === 'admin' || role === 'user')) {
          foundRole = role;
          foundName = String(parsed.nama_lengkap || parsed.nama || parsed.name || parsed.username).trim();
          break;
        }
      } catch {
        // ignore non-JSON entries
      }
    }

    const hasValidAccount = Boolean(foundRole && token);
    return {
      loggedIn: hasValidAccount,
      // URL parameters (?ops=1 / ?setup=1) never grant admin access.
      isAdmin: hasValidAccount && foundRole === 'admin',
      displayName: hasValidAccount ? foundName : '',
    };
  } catch {
    return empty;
  }
}

function isTvModeView(): boolean {
  try {
    return new URLSearchParams(window.location.search).get('view') === 'tv-mode';
  } catch {
    return false;
  }
}

interface FailedQueueItem {
  id: string;
  kind: string;
  label?: string;
  lastError?: string;
  createdAt?: number;
  failedAt?: number;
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

function readFailedQueue(): FailedQueueItem[] {
  try {
    const raw = localStorage.getItem('fms_offline_failed_queue_v1');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export const OpsLauncher: React.FC<OpsLauncherProps> = ({ onRefreshBmkg }) => {
  const [open, setOpen] = useState<boolean>(() => {
    try {
      return (
        new URLSearchParams(window.location.search).get('ops') === '1' &&
        readActiveSessionInfo().isAdmin
      );
    } catch {
      return false;
    }
  });
  const [sessionInfo, setSessionInfo] = useState<ActiveSessionInfo>(() => readActiveSessionInfo());
  const [tvMode, setTvMode] = useState<boolean>(() => isTvModeView());
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );
  const [queueCount, setQueueCount] = useState<number>(() => readOfflineQueueCount());
  const [failedItems, setFailedItems] = useState<FailedQueueItem[]>(() => readFailedQueue());
  const [failedModalOpen, setFailedModalOpen] = useState<boolean>(false);
  const [retryingFailed, setRetryingFailed] = useState<boolean>(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installDismissed, setInstallDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('fms_pwa_install_dismissed_v1') === '1';
    } catch {
      return false;
    }
  });
  const visible = sessionInfo.isAdmin;

  const openAdminOps = () => {
    const next = readActiveSessionInfo();
    setSessionInfo(next);
    if (next.isAdmin) {
      setOpen(true);
    } else {
      setOpen(false);
    }
  };

  useEffect(() => {
    const syncVisibility = () => {
      const next = readActiveSessionInfo();
      if (!next.isAdmin) {
        setOpen(false);
      }
      setSessionInfo((prev) => {
        if (prev.loggedIn && !next.loggedIn) {
          try {
            sessionStorage.removeItem('fms_ai_chat_history_v1');
          } catch {
            // ignore
          }
        }
        return prev.loggedIn === next.loggedIn &&
          prev.isAdmin === next.isAdmin &&
          prev.displayName === next.displayName
          ? prev
          : next;
      });
      setTvMode(isTvModeView());
      setQueueCount(readOfflineQueueCount());
      setFailedItems(readFailedQueue());
    };
    const interval = window.setInterval(syncVisibility, 2500);
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    const onQueueChange = () => {
      setQueueCount(readOfflineQueueCount());
      setFailedItems(readFailedQueue());
    };
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        const next = readActiveSessionInfo();
        setSessionInfo(next);
        if (!next.isAdmin) {
          setOpen(false);
          return;
        }
        setOpen((prev) => !prev);
      }
    };

    window.addEventListener('storage', syncVisibility);
    window.addEventListener('popstate', syncVisibility);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('fms-offline-queue-change', onQueueChange);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('storage', syncVisibility);
      window.removeEventListener('popstate', syncVisibility);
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
    if (!visible) return;
    if (!window.confirm('Bersihkan antrean lokal yang tertunda di perangkat ini? (Data di Google Sheets tetap aman)')) {
      return;
    }
    try {
      localStorage.setItem('fms_offline_mutation_queue_v1', '[]');
      window.dispatchEvent(new CustomEvent('fms-offline-queue-change', { detail: 0 }));
      setQueueCount(0);
    } catch {
      // ignore
    }
  };

  const handleRetryFailed = async () => {
    const fn = (window as unknown as { __FMS_RETRY_OFFLINE_QUEUE__?: () => Promise<unknown> }).__FMS_RETRY_OFFLINE_QUEUE__;
    setRetryingFailed(true);
    try {
      if (typeof fn === 'function') {
        await fn();
      }
      setQueueCount(readOfflineQueueCount());
      const remaining = readFailedQueue();
      setFailedItems(remaining);
      if (remaining.length === 0) {
        setFailedModalOpen(false);
      }
    } finally {
      setRetryingFailed(false);
    }
  };

  const handleDownloadFailed = () => {
    try {
      const raw = localStorage.getItem('fms_offline_failed_queue_v1') || '[]';
      const blob = new Blob([raw], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      let dateStamp = new Date().toISOString().slice(0, 10);
      try {
        dateStamp = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Jakarta',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(new Date());
      } catch {
        // fallback ISO date
      }
      a.download = `fms-cadangan-antrean-${dateStamp}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  };

  const handleClearFailed = () => {
    if (!window.confirm('Hapus daftar arsip data gagal di perangkat ini? Pastikan Anda sudah mengunduh cadangan atau data sudah masuk di Google Sheets.')) {
      return;
    }
    try {
      localStorage.removeItem('fms_offline_failed_queue_v1');
      setFailedItems([]);
      setFailedModalOpen(false);
    } catch {
      // ignore
    }
  };

  return (
    <>
      {(!isOnline || queueCount > 0 || failedItems.length > 0) && (
        <div className={`fms-sync-pill ${!isOnline ? 'offline' : 'pending'}`} role="status">
          <span className="fms-sync-dot" />
          <span>
            {!isOnline
              ? `Mode Offline (Basement)${queueCount > 0 ? ` · ${queueCount} menunggu sinyal` : ''}`
              : queueCount > 0
                ? `${queueCount} data antrean siap disinkronkan`
                : `${failedItems.length} data gagal terkirim (tersimpan aman)`}
          </span>
          {failedItems.length > 0 && (
            <button
              type="button"
              onClick={() => setFailedModalOpen(true)}
              style={{
                border: 'none',
                background: 'rgba(255,255,255,0.22)',
                color: 'inherit',
                borderRadius: 999,
                padding: '1px 8px',
                fontSize: 10.5,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Lihat / Kirim Ulang ({failedItems.length})
            </button>
          )}
          {visible && queueCount > 0 && (
            <button
              type="button"
              onClick={clearOfflineQueue}
              title="Khusus Admin: Bersihkan antrean lokal yang macet"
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

      {failedModalOpen && (
        <div className="fms-ops-backdrop" role="dialog" aria-modal="true" aria-label="Arsip Data Gagal Terkirim">
          <div className="fms-ops-modal" style={{ maxWidth: 520 }}>
            <div className="fms-ops-header">
              <div>
                <h2>Arsip Data Gagal Terkirim ({failedItems.length})</h2>
                <p>Data tetap aman tersimpan di HP agar tidak hilang saat sinyal lemah</p>
              </div>
              <button
                type="button"
                className="fms-ops-close"
                onClick={() => setFailedModalOpen(false)}
                aria-label="Tutup"
              >
                ✕
              </button>
            </div>
            <div style={{ maxHeight: 280, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
              {failedItems.map((it) => (
                <div
                  key={it.id}
                  style={{
                    padding: '9px 11px',
                    borderRadius: 10,
                    border: '1px solid rgba(148,163,184,0.3)',
                    fontSize: 12,
                  }}
                >
                  <div style={{ fontWeight: 700 }}>{it.label || it.kind}</div>
                  {it.lastError && (
                    <div style={{ color: '#dc2626', fontSize: 11, marginTop: 2 }}>{it.lastError}</div>
                  )}
                </div>
              ))}
            </div>
            <div className="fms-ops-actions-row">
              <button
                type="button"
                className="fms-btn-primary"
                disabled={retryingFailed || !isOnline}
                onClick={() => void handleRetryFailed()}
              >
                {retryingFailed ? 'Mengirim ulang...' : 'Kirim Ulang Semua'}
              </button>
              {sessionInfo.loggedIn && (
                <button type="button" className="fms-btn-secondary" onClick={handleDownloadFailed}>
                  Unduh Cadangan (.json)
                </button>
              )}
              <button type="button" className="fms-btn-secondary" onClick={handleClearFailed}>
                Hapus Daftar
              </button>
            </div>
          </div>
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

      {sessionInfo.loggedIn && !tvMode && (
        <Suspense fallback={null}>
          <AiAgentWidget
            isAdmin={visible}
            userName={sessionInfo.displayName}
            onOpenAdminOps={openAdminOps}
          />
        </Suspense>
      )}

      {visible && (
        <button
          id="fms-ops-fab"
          type="button"
          title="Panel Admin: Asisten AI Gemini, Telegram Bot, Backup 5 DB & Sistem (Ctrl+Shift+M)"
          onClick={openAdminOps}
        >
          Admin Ops
        </button>
      )}

      {open && visible && (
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

      {sessionInfo.isAdmin && !tvMode && (
        <Suspense fallback={null}>
          <RosterScheduleImport />
        </Suspense>
      )}

      <QuickToolsOverlay
        tvMode={tvMode}
        loggedIn={sessionInfo.loggedIn}
        isAdmin={visible}
        userName={sessionInfo.displayName}
      />
    </>
  );
};

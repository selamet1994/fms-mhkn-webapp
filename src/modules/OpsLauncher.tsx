import React, { Suspense, lazy, useEffect, useState } from 'react';
import { getStoredSessionToken } from '../services/gasBridge';
import type { BmkgWeather } from '../types/fms';

const SystemOpsPanel = lazy(() => import('./SystemOpsPanel'));
const AiAgentWidget = lazy(() => import('./AiAgentWidget'));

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
    const params = new URLSearchParams(window.location.search);
    const opsParam = params.get('ops') === '1' || params.get('setup') === '1';

    let foundRole = '';
    let foundName = '';
    const directRaw = localStorage.getItem('fms_mhkn_session_v1');
    const candidates: string[] = directRaw ? [directRaw] : [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || k === 'fms_mhkn_session_v1') continue;
      const val = localStorage.getItem(k);
      if (val && val.includes('"role"') && val.includes('"username"')) {
        candidates.push(val);
      }
    }

    for (const raw of candidates) {
      try {
        const parsed = JSON.parse(raw) as { role?: string; username?: string; nama_lengkap?: string; name?: string };
        const role = String(parsed?.role || '').trim().toLowerCase();
        if (parsed?.username && (role === 'admin' || role === 'user')) {
          foundRole = role;
          foundName = String(parsed.nama_lengkap || parsed.name || parsed.username).trim();
          break;
        }
      } catch {
        // ignore non-JSON entries
      }
    }

    const hasValidAccount = Boolean(foundRole && token);
    return {
      loggedIn: hasValidAccount,
      isAdmin: foundRole === 'admin' || opsParam,
      displayName: foundName,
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
  const [sessionInfo, setSessionInfo] = useState<ActiveSessionInfo>(() => readActiveSessionInfo());
  const [tvMode, setTvMode] = useState<boolean>(() => isTvModeView());
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );
  const [queueCount, setQueueCount] = useState<number>(() => readOfflineQueueCount());
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installDismissed, setInstallDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('fms_pwa_install_dismissed_v1') === '1';
    } catch {
      return false;
    }
  });
  const visible = sessionInfo.isAdmin;

  useEffect(() => {
    const syncVisibility = () => {
      const next = readActiveSessionInfo();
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
    };
    const interval = window.setInterval(syncVisibility, 2500);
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
        setSessionInfo((prev) => ({ ...prev, isAdmin: true }));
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
            onOpenAdminOps={() => setOpen(true)}
          />
        </Suspense>
      )}

      {visible && (
        <button
          id="fms-ops-fab"
          type="button"
          title="Panel Admin: Asisten AI Gemini, Telegram Bot, Backup 5 DB & Sistem (Ctrl+Shift+M)"
          onClick={() => setOpen(true)}
        >
          Admin Ops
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
    </>
  );
};

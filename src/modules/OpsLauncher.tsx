import React, { Suspense, lazy, useEffect, useState } from 'react';
import type { BmkgWeather } from '../types/fms';

const SystemOpsPanel = lazy(() => import('./SystemOpsPanel'));

interface OpsLauncherProps {
  onRefreshBmkg: (force?: boolean) => Promise<BmkgWeather | null>;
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

export const OpsLauncher: React.FC<OpsLauncherProps> = ({ onRefreshBmkg }) => {
  const [open, setOpen] = useState<boolean>(() => {
    try {
      return new URLSearchParams(window.location.search).get('ops') === '1';
    } catch {
      return false;
    }
  });
  const [visible, setVisible] = useState<boolean>(() => isAdminSessionActive());

  useEffect(() => {
    const syncVisibility = () => setVisible(isAdminSessionActive());
    const interval = window.setInterval(syncVisibility, 4000);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        setVisible(true);
        setOpen((prev) => !prev);
      }
    };
    window.addEventListener('storage', syncVisibility);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('storage', syncVisibility);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  if (!visible && !open) return null;

  return (
    <>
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
        <Suspense fallback={<div className="fms-ops-backdrop"><div className="fms-ops-loading">Memuat Panel Sistem...</div></div>}>
          <SystemOpsPanel onClose={() => setOpen(false)} onRefreshBmkg={onRefreshBmkg} />
        </Suspense>
      )}
    </>
  );
};

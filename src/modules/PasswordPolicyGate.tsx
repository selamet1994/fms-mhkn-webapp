import React, { useCallback, useEffect, useState } from 'react';
import {
  callGas,
  getStoredPasswordStatus,
  getStoredSessionToken,
  storePasswordStatus,
  type PasswordStatus,
} from '../services/gasBridge';

/**
 * Gerbang kebijakan password (paket 18 Des 2026):
 * - Semua user wajib mengganti password pada login berikutnya.
 * - Password berlaku maksimal 365 hari; peringatan mulai 30 hari sebelumnya.
 * - Selama wajib ganti, sesi terbatas di server (RPC data ditolak) dan
 *   modal ini menutup layar sampai password berhasil diganti.
 */
function currentUsername(): string {
  try {
    for (const key of ['laporanTim_session', 'fms_mhkn_session_v1']) {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as { username?: string } | null;
      if (parsed?.username) return String(parsed.username);
    }
  } catch {
    // ignore
  }
  return '';
}

export const PasswordPolicyGate: React.FC = () => {
  const [status, setStatus] = useState<PasswordStatus | null>(() => getStoredPasswordStatus());
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [warnDismissed, setWarnDismissed] = useState(false);

  const refreshFromServer = useCallback(async () => {
    if (!getStoredSessionToken()) return;
    try {
      const res = await callGas<{ passwordStatus?: PasswordStatus | null }>('getBootstrapConfig');
      if (res && 'passwordStatus' in res) {
        storePasswordStatus(res.passwordStatus);
        setStatus(res.passwordStatus || null);
      }
    } catch {
      // Bootstrap gagal tidak boleh mengunci layar; status tersimpan tetap dipakai.
    }
  }, []);

  useEffect(() => {
    const onStatus = (e: Event) => {
      const detail = (e as CustomEvent<PasswordStatus | null>).detail;
      setStatus(detail || getStoredPasswordStatus());
    };
    window.addEventListener('fms:password-status', onStatus);
    void refreshFromServer();
    const timer = window.setInterval(() => {
      setStatus((prev) => {
        const stored = getStoredPasswordStatus();
        return JSON.stringify(prev) === JSON.stringify(stored) ? prev : stored;
      });
    }, 2000);
    return () => {
      window.removeEventListener('fms:password-status', onStatus);
      window.clearInterval(timer);
    };
  }, [refreshFromServer]);

  if (!status) return null;

  if (!status.mustChange) {
    if (!status.warning || warnDismissed) return null;
    return (
      <div
        role="alert"
        style={{
          position: 'fixed', left: 12, right: 12, bottom: 12, zIndex: 2147483000,
          maxWidth: 560, margin: '0 auto', background: '#78350f', color: '#fef3c7',
          border: '1px solid #f59e0b', borderRadius: 12, padding: '10px 14px',
          fontSize: 13, fontWeight: 600, display: 'flex', gap: 10, alignItems: 'center',
          boxShadow: '0 12px 32px rgba(0,0,0,0.35)',
        }}
      >
        <span style={{ flex: 1 }}>
          Password Anda kedaluwarsa dalam {status.daysRemaining ?? '-'} hari
          {status.expiresAt ? ` (${new Date(status.expiresAt).toLocaleDateString('id-ID')})` : ''}.
          Segera ganti password lewat menu profil (maksimal 1 tahun sekali).
        </span>
        <button
          type="button"
          onClick={() => setWarnDismissed(true)}
          style={{ background: 'transparent', border: '1px solid #f59e0b', color: '#fef3c7', borderRadius: 8, padding: '4px 10px', cursor: 'pointer', fontWeight: 700 }}
        >
          Nanti
        </button>
      </div>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const username = currentUsername();
    if (!username) {
      setError('Sesi login tidak terbaca. Silakan muat ulang halaman dan login kembali.');
      return;
    }
    if (!current.trim() || !next.trim() || !confirm.trim()) {
      setError('Semua kolom wajib diisi.');
      return;
    }
    if (next.trim().length < 8) {
      setError('Password baru minimal 8 karakter.');
      return;
    }
    if (next.trim() === current.trim()) {
      setError('Password baru tidak boleh sama dengan password lama.');
      return;
    }
    if (next.trim().toLowerCase() === username.trim().toLowerCase()) {
      setError('Password baru tidak boleh sama dengan username.');
      return;
    }
    if (next.trim() !== confirm.trim()) {
      setError('Konfirmasi password baru tidak cocok.');
      return;
    }
    setBusy(true);
    try {
      const res = await callGas<{ ok?: boolean; passwordStatus?: PasswordStatus }>('updateOwnProfile', {
        username,
        currentPassword: current.trim(),
        newPassword: next.trim(),
        password: next.trim(),
      });
      if (res?.passwordStatus) storePasswordStatus(res.passwordStatus);
      setStatus(res?.passwordStatus || null);
      // Muat ulang agar data dimuat dengan sesi penuh yang baru.
      window.location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengganti password.');
      setBusy(false);
    }
  };

  const inputStyle: React.CSSProperties = {
    width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 10,
    border: '1px solid #cbd5e1', fontSize: 14, marginTop: 4,
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Wajib ganti password"
      style={{
        position: 'fixed', inset: 0, zIndex: 2147483001, background: 'rgba(2,6,23,0.78)',
        display: 'grid', placeItems: 'center', padding: 16,
      }}
    >
      <form
        onSubmit={submit}
        style={{
          background: '#ffffff', color: '#0f172a', borderRadius: 16, maxWidth: 420, width: '100%',
          padding: 22, boxShadow: '0 24px 64px rgba(0,0,0,0.45)',
        }}
      >
        <h2 style={{ margin: '0 0 6px', fontSize: 18 }}>🔐 Wajib Ganti Password</h2>
        <p style={{ margin: '0 0 14px', fontSize: 13, lineHeight: 1.55, color: '#475569' }}>
          Demi keamanan, semua pengguna wajib mengganti password dan memperbaruinya
          maksimal <strong>1 tahun sekali</strong>. Password baru minimal 8 karakter,
          tidak boleh sama dengan password lama atau username.
        </p>
        <label style={{ fontSize: 13, fontWeight: 700 }}>
          Password lama
          <input style={inputStyle} type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
        </label>
        <label style={{ fontSize: 13, fontWeight: 700, display: 'block', marginTop: 10 }}>
          Password baru
          <input style={inputStyle} type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
        </label>
        <label style={{ fontSize: 13, fontWeight: 700, display: 'block', marginTop: 10 }}>
          Ulangi password baru
          <input style={inputStyle} type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </label>
        {error && (
          <div role="alert" style={{ marginTop: 12, background: '#fff1f2', color: '#be123c', border: '1px solid #fecdd3', borderRadius: 10, padding: '8px 12px', fontSize: 13, fontWeight: 600 }}>
            {error}
          </div>
        )}
        <button
          type="submit"
          disabled={busy}
          style={{
            marginTop: 16, width: '100%', padding: '11px 14px', borderRadius: 10, border: 'none',
            background: busy ? '#94a3b8' : '#047857', color: '#ffffff', fontWeight: 800, fontSize: 14,
            cursor: busy ? 'wait' : 'pointer',
          }}
        >
          {busy ? 'Menyimpan…' : 'Ganti Password & Lanjut'}
        </button>
      </form>
    </div>
  );
};

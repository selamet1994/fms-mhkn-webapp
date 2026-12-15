import React, { useState } from 'react';
import { callGas } from '../services/gasBridge';
import { EnergyToolsModal } from './EnergyToolsModal';

interface LoginResult {
  ok: boolean;
  error?: string;
  sessionToken?: string;
  user?: Record<string, unknown>;
}

interface LoginGateProps {
  onSuccess: () => void;
  onSkip: () => void;
}

export const LoginGate: React.FC<LoginGateProps> = ({ onSuccess, onSkip }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ikeOpen, setIkeOpen] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await callGas<LoginResult>('authenticateUser', username.trim(), password);
      if (!res?.ok || !res.user) {
        setError(res?.error || 'Username atau password salah.');
        return;
      }
      try {
        const profile = JSON.stringify(res.user);
        localStorage.setItem('laporanTim_session', profile);
        localStorage.setItem('fms_mhkn_session_v1', profile);
      } catch {
        // token sesi tetap tersimpan lewat gasBridge
      }
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login gagal. Periksa koneksi lalu coba lagi.');
    } finally {
      setBusy(false);
    }
  };

  const fieldStyle: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: 9,
    border: '1.5px solid #e2e8f0',
    borderRadius: 16,
    padding: '0 14px',
    background: '#f8fafc',
  };
  const inputStyle: React.CSSProperties = {
    flex: 1,
    border: 0,
    outline: 0,
    background: 'transparent',
    color: '#0f172a',
    padding: '15px 0',
    fontSize: 16,
    minWidth: 0,
  };
  const labelStyle: React.CSSProperties = {
    fontSize: 12,
    fontWeight: 800,
    color: '#475569',
    display: 'block',
    margin: '14px 0 7px',
    letterSpacing: '0.04em',
  };

  return (
    <div
      style={{
        minHeight: '100dvh',
        padding: '34px 20px 28px',
        textAlign: 'center',
        color: '#134e4a',
        fontFamily: 'Inter, system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif',
        background: 'linear-gradient(170deg,#ecfdf5,#f0fdfa 55%,#e0f2fe)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        boxSizing: 'border-box',
      }}
    >
      <form
        onSubmit={submit}
        style={{
          width: 'min(360px, 100%)',
          background: '#fff',
          borderRadius: 34,
          padding: '34px 28px 28px',
          boxShadow: '0 24px 55px rgba(15,118,110,0.20)',
          border: '1px solid #d1fae5',
          textAlign: 'left',
          boxSizing: 'border-box',
        }}
      >
        <div
          style={{
            width: 78,
            height: 78,
            borderRadius: 26,
            margin: '0 auto 18px',
            background: '#fff',
            display: 'grid',
            placeItems: 'center',
            boxShadow: '0 14px 28px rgba(20,184,166,0.35)',
            overflow: 'hidden',
          }}
        >
          <img
            src="./logo.png"
            alt="Logo Mayapada Hospital"
            style={{ width: '88%', height: '88%', objectFit: 'contain' }}
          />
        </div>
        <h2 style={{ fontSize: 24, margin: '0 0 6px', textAlign: 'center', color: '#0f172a' }}>
          Halo, Tim FMS 👋
        </h2>
        <div style={{ textAlign: 'center', color: '#64748b', fontSize: 13, lineHeight: 1.55, marginBottom: 24 }}>
          Masuk untuk mulai shift dan memantau kondisi gedung hari ini.
        </div>

        <label style={labelStyle}>USERNAME</label>
        <div style={fieldStyle}>
          <span>👤</span>
          <input
            style={inputStyle}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="cth. selamet"
            autoComplete="username"
            autoFocus
          />
        </div>

        <label style={labelStyle}>PASSWORD</label>
        <div style={fieldStyle}>
          <span>🔒</span>
          <input
            style={inputStyle}
            type={showPassword ? 'text' : 'password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            autoComplete="current-password"
          />
          <button
            type="button"
            aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
            onClick={() => setShowPassword((v) => !v)}
            style={{ border: 0, background: 'none', cursor: 'pointer', fontSize: 17, padding: 4 }}
          >
            {showPassword ? '🙈' : '👁'}
          </button>
        </div>

        {error && (
          <div
            role="alert"
            style={{
              marginTop: 16,
              padding: '11px 13px',
              borderRadius: 12,
              background: '#fef2f2',
              border: '1px solid #fecaca',
              color: '#b91c1c',
              fontSize: 12.5,
              fontWeight: 650,
              textAlign: 'center',
            }}
          >
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={busy || !username.trim() || !password}
          style={{
            width: '100%',
            border: 0,
            borderRadius: 16,
            padding: 16,
            marginTop: 24,
            background: 'linear-gradient(135deg,#14b8a6,#0284c7)',
            color: '#fff',
            fontWeight: 900,
            fontSize: 15.5,
            cursor: busy ? 'wait' : 'pointer',
            opacity: busy || !username.trim() || !password ? 0.65 : 1,
            boxShadow: '0 12px 24px rgba(2,132,199,0.28)',
          }}
        >
          {busy ? 'Memeriksa…' : 'Masuk'}
        </button>

        <button
          type="button"
          onClick={onSkip}
          style={{
            width: '100%',
            border: 0,
            background: 'none',
            color: '#94a3b8',
            fontSize: 12.5,
            marginTop: 14,
            cursor: 'pointer',
            textDecoration: 'underline',
          }}
        >
          Lanjut ke aplikasi tanpa login di layar ini
        </button>

        <button
          type="button"
          onClick={() => setIkeOpen(true)}
          style={{
            width: '100%',
            border: '1.5px solid #99f6e4',
            borderRadius: 16,
            padding: 14,
            marginTop: 18,
            background: '#f0fdfa',
            color: '#115e59',
            fontWeight: 900,
            fontSize: 14.5,
            cursor: 'pointer',
          }}
        >
          ⚡ Kalkulator IKE & Energi
        </button>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, 1fr)',
            gap: 8,
            marginTop: 24,
            textAlign: 'center',
          }}
        >
          {[
            ['❄️', 'Chiller'],
            ['⚡', 'Listrik'],
            ['🌀', 'AHU'],
            ['🏥', 'MEP'],
          ].map(([icon, label]) => (
            <div
              key={label}
              style={{
                background: '#f0fdfa',
                border: '1px solid #ccfbf1',
                borderRadius: 14,
                padding: '10px 4px',
                fontSize: 10.5,
                fontWeight: 800,
                color: '#115e59',
              }}
            >
              <span style={{ display: 'block', fontSize: 19, marginBottom: 4 }}>{icon}</span>
              {label}
            </div>
          ))}
        </div>
      </form>
      <div style={{ marginTop: 22, color: '#5f7a76', fontSize: 11.5, fontWeight: 650 }}>
        FMS · Mayapada Hospital Kuningan
      </div>
      <EnergyToolsModal open={ikeOpen} loggedIn={false} onClose={() => setIkeOpen(false)} />
    </div>
  );
};

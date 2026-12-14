import React, { useCallback, useEffect, useState } from 'react';
import { getGasApiUrl } from '../config/api';
import { callGas } from '../services/gasBridge';
import type { BmsBridgeConfig } from '../types/fms';

export const BmsBridgeConfigCard: React.FC = () => {
  const [cfg, setCfg] = useState<BmsBridgeConfig | null>(null);
  const [busy, setBusy] = useState(false);
  const [newToken, setNewToken] = useState('');
  const [eboWebUrl, setEboWebUrl] = useState('');
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await callGas<BmsBridgeConfig>('getBmsBridgeConfig', 'ADMIN');
      if (res && res.ok) {
        setCfg(res);
        setEboWebUrl(res.eboWebUrl || '');
      }
    } catch {
      // ignore on initial load if backend not yet deployed
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleGenerateToken = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await callGas<BmsBridgeConfig>(
        'saveBmsBridgeConfig',
        { regenerateToken: true, telegramAlerts: cfg?.telegramAlerts ?? true },
        'ADMIN'
      );
      setCfg(res);
      if (res.generatedToken) setNewToken(res.generatedToken);
      setMsg({ kind: 'ok', text: res.message || 'Token BMS Bridge berhasil dibuat.' });
    } catch (e) {
      setMsg({ kind: 'error', text: e instanceof Error ? e.message : 'Gagal membuat token.' });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleTelegram = async (checked: boolean) => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await callGas<BmsBridgeConfig>(
        'saveBmsBridgeConfig',
        { telegramAlerts: checked },
        'ADMIN'
      );
      setCfg(res);
      setMsg({ kind: 'ok', text: 'Pengaturan alert Telegram BMS disimpan.' });
    } catch (e) {
      setMsg({ kind: 'error', text: e instanceof Error ? e.message : 'Gagal menyimpan pengaturan.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEboUrl = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await callGas<BmsBridgeConfig>(
        'saveBmsBridgeConfig',
        { eboWebUrl: eboWebUrl.trim() },
        'ADMIN'
      );
      setCfg(res);
      setEboWebUrl(res.eboWebUrl || '');
      setMsg({
        kind: 'ok',
        text: res.eboWebUrl
          ? 'Link EBO 2.0 WebStation tersimpan. Tombol buka EBO kini aktif di menu Live BMS (khusus staf login).'
          : 'Link EBO WebStation dihapus.',
      });
    } catch (e) {
      setMsg({ kind: 'error', text: e instanceof Error ? e.message : 'Gagal menyimpan link EBO.' });
    } finally {
      setBusy(false);
    }
  };

  const gasUrl = getGasApiUrl() || 'https://script.google.com/macros/s/.../exec';
  const sampleConfig = JSON.stringify(
    {
      ewsUrl: 'http://localhost/EcoStruxure/DataExchange',
      ewsUsername: 'fms_readonly',
      ewsPassword: 'ISI_PASSWORD_EBO_READONLY',
      gasApiUrl: gasUrl,
      bmsToken: newToken || '<SALIN_TOKEN_BMS_DARI_TOMBOL_BUAT_TOKEN>',
      hostLabel: 'MHKN-EBO-localhost',
      intervalSeconds: 120,
      maxPoints: 20000,
    },
    null,
    2
  );

  return (
    <div style={{ marginTop: 4 }}>
      <div className="fms-ops-tg-box">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div>
            <strong style={{ fontSize: 13 }}>Integrasi BMS EcoStruxure 2.0 (100% Read-Only)</strong>
            <p style={{ fontSize: 11.5, margin: '2px 0 0', opacity: 0.8 }}>
              Terima data live semua sistem (PM2200, Chiller, Lift, AHU, Pompa, Fire Alarm) dari PC BMS via EWS API.
            </p>
          </div>
          <span className={`fms-ops-pill ${cfg?.hasToken ? 'on' : 'off'}`}>
            {cfg?.lastUpdatedAt
              ? `${cfg.pointCount} pt · ${cfg.alarmCount} alarm`
              : cfg?.hasToken
                ? 'Token Siap'
                : 'Belum Diatur'}
          </span>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginTop: 10 }}>
          <button
            type="button"
            className="fms-btn-primary"
            disabled={busy}
            onClick={() => void handleGenerateToken()}
          >
            {busy ? 'Memproses...' : cfg?.hasToken ? 'Buat Ulang Token BMS' : 'Buat Token BMS Bridge'}
          </button>
          <label className="fms-ops-check-main" style={{ fontSize: 12 }}>
            <input
              type="checkbox"
              checked={cfg?.telegramAlerts ?? true}
              disabled={busy}
              onChange={(e) => void handleToggleTelegram(e.target.checked)}
            />
            <span>Kirim Alert Telegram saat ada Alarm BMS aktif</span>
          </label>
        </div>

        <div style={{ marginTop: 10 }}>
          <label className="fms-setup-label" htmlFor="bms-ebo-web-url" style={{ marginBottom: 4 }}>
            LINK EBO 2.0 WEBSTATION (CLOUDFLARE TUNNEL / VPN — KHUSUS STAF LOGIN)
          </label>
          <div className="fms-ops-url-row">
            <input
              id="bms-ebo-web-url"
              type="url"
              className="fms-setup-input"
              placeholder="https://ebo-mhkn.domainanda.com atau http://100.x.x.x"
              value={eboWebUrl}
              onChange={(e) => setEboWebUrl(e.target.value)}
            />
            <button
              type="button"
              className="fms-btn-secondary"
              disabled={busy}
              onClick={() => void handleSaveEboUrl()}
            >
              Simpan Link
            </button>
          </div>
        </div>

        {cfg?.tokenPreview && !newToken && (
          <div style={{ fontSize: 11.5, marginTop: 8, opacity: 0.85 }}>
            Token aktif: <code>{cfg.tokenPreview}</code>
            {cfg.lastUpdatedAt && (
              <span>
                {' · '}Update terakhir: <strong>{new Date(cfg.lastUpdatedAt).toLocaleString('id-ID')}</strong> ({cfg.lastHost})
              </span>
            )}
          </div>
        )}

        {newToken && (
          <div style={{ marginTop: 10 }}>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: '#059669', marginBottom: 4 }}>
              Token Baru (salin sekarang ke <code>bms-bridge/config.json</code> di PC BMS):
            </div>
            <div className="fms-ops-url-row">
              <input
                type="text"
                readOnly
                className="fms-setup-input"
                value={newToken}
                onFocus={(e) => e.currentTarget.select()}
              />
              <button
                type="button"
                className="fms-btn-secondary"
                onClick={() => {
                  void navigator.clipboard?.writeText(newToken);
                  setMsg({ kind: 'ok', text: 'Token disalin ke clipboard.' });
                }}
              >
                Salin Token
              </button>
            </div>
          </div>
        )}

        <details style={{ marginTop: 10, fontSize: 11.5 }}>
          <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
            Lihat contoh isi file <code>bms-bridge/config.json</code>
          </summary>
          <pre
            style={{
              marginTop: 6,
              padding: 8,
              borderRadius: 8,
              background: 'rgba(15,23,42,0.08)',
              overflowX: 'auto',
              fontSize: 11,
            }}
          >
            {sampleConfig}
          </pre>
        </details>

        {msg && (
          <div className={`fms-setup-status ${msg.kind}`} style={{ marginTop: 8 }}>
            {msg.text}
          </div>
        )}
      </div>
    </div>
  );
};

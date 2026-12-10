import React, { useEffect, useState } from 'react';
import { getGasApiUrl, setGasApiUrl, testGasApiHealth } from '../config/api';
import { callGas } from '../services/gasBridge';
import type {
  ArchiveOperationalResult,
  BackupDatabaseResult,
  BmkgWeather,
  SystemOpsStatus,
} from '../types/fms';

interface SystemOpsPanelProps {
  onClose: () => void;
  onRefreshBmkg: (force?: boolean) => Promise<BmkgWeather | null>;
}

const SystemOpsPanel: React.FC<SystemOpsPanelProps> = ({ onClose, onRefreshBmkg }) => {
  const [status, setStatus] = useState<SystemOpsStatus | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [busyAction, setBusyAction] = useState<string>('');
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [apiUrlInput, setApiUrlInput] = useState<string>(getGasApiUrl());

  const loadStatus = async () => {
    setLoading(true);
    try {
      const res = await callGas<SystemOpsStatus>('getSystemOpsStatus');
      setStatus(res);
    } catch (err) {
      setNotice({
        kind: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal memuat status sistem. Pastikan Anda login sebagai Admin dan Code.gs Rev.24 sudah di-deploy.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStatus();
  }, []);

  const handleBackupNow = async () => {
    setBusyAction('backup');
    setNotice({ kind: 'info', text: 'Menyalin 5 file Spreadsheet ke folder Backup_FMS_MHKN di Google Drive...' });
    try {
      const res = await callGas<BackupDatabaseResult>('backupAllDatabasesToDrive');
      setNotice({
        kind: 'ok',
        text: `Backup selesai! ${res.backedUpCount} database tersimpan di ${res.folderName}${res.prunedCount ? ` (rotasi ${res.prunedCount} backup lama)` : ''}.`,
      });
      await loadStatus();
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Backup gagal.' });
    } finally {
      setBusyAction('');
    }
  };

  const handleToggleWeeklyBackup = async () => {
    const enabled = Boolean(status?.triggers.weeklyBackup);
    setBusyAction('trigger');
    try {
      const res = await callGas<{ ok: boolean; message: string }>(
        enabled ? 'removeWeeklyBackupTrigger' : 'setupWeeklyBackupTrigger'
      );
      setNotice({ kind: 'ok', text: res.message || 'Status trigger backup diperbarui.' });
      await loadStatus();
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Gagal mengubah trigger.' });
    } finally {
      setBusyAction('');
    }
  };

  const handleArchiveOldRows = async () => {
    const ok = window.confirm(
      'Arsipkan baris Laporan Harian & Ceklis Harian yang lebih tua dari 365 hari ke Spreadsheet Arsip_FMS_MHKN di Google Drive?\n\nData TIDAK dihapus, melainkan dipindahkan rapi ke file Arsip tahunan.'
    );
    if (!ok) return;
    setBusyAction('archive');
    setNotice({ kind: 'info', text: 'Mengarsipkan baris operasional > 365 hari ke Google Drive...' });
    try {
      const res = await callGas<ArchiveOperationalResult>('archiveOldOperationalRows', 365);
      setNotice({
        kind: 'ok',
        text:
          res.totalArchived > 0
            ? `Berhasil mengarsipkan ${res.totalArchived} baris (Laporan: ${res.reportsArchived}, Ceklis: ${res.checklistsArchived}) sebelum ${res.cutoffDate}.`
            : `Tidak ada data operasional yang lebih tua dari ${res.cutoffDate}. Database sudah ramping.`,
      });
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Arsip gagal.' });
    } finally {
      setBusyAction('');
    }
  };

  const handleRefreshBmkg = async () => {
    setBusyAction('bmkg');
    setNotice({ kind: 'info', text: 'Mengambil data cuaca terbaru dari API resmi BMKG...' });
    try {
      const w = await onRefreshBmkg(true);
      if (w && w.live) {
        setNotice({
          kind: 'ok',
          text: `Cuaca BMKG Live diperbarui: ${w.condition} ${w.temp}°C, Kelembapan ${w.humidity}% (${w.updatedAt}).`,
        });
      } else {
        setNotice({ kind: 'error', text: w?.error || 'API BMKG belum merespons (pakai estimasi lokal).' });
      }
    } finally {
      setBusyAction('');
    }
  };

  const handleSaveApiUrl = async () => {
    setBusyAction('api');
    const health = await testGasApiHealth(apiUrlInput);
    if (!health.ok) {
      setNotice({ kind: 'error', text: health.error || 'Tes koneksi API gagal.' });
      setBusyAction('');
      return;
    }
    try {
      setGasApiUrl(apiUrlInput);
      setNotice({
        kind: 'ok',
        text: `URL Backend tersimpan (${health.version || 'OK'}). Memuat ulang aplikasi...`,
      });
      setTimeout(() => window.location.reload(), 700);
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'URL tidak valid.' });
      setBusyAction('');
    }
  };

  return (
    <div className="fms-ops-backdrop" role="dialog" aria-modal="true" aria-label="Panel Sistem & Pemeliharaan FMS">
      <div className="fms-ops-modal">
        <div className="fms-ops-header">
          <div>
            <h2>Sistem, Backup &amp; Pemeliharaan FMS</h2>
            <p>Modul React + TypeScript (Lazy-Loaded) · Backend Google Drive</p>
          </div>
          <button type="button" className="fms-ops-close" onClick={onClose} aria-label="Tutup panel">
            ✕
          </button>
        </div>

        {notice && <div className={`fms-setup-status ${notice.kind}`}>{notice.text}</div>}

        <div className="fms-ops-grid">
          <div className="fms-ops-box">
            <span className="fms-ops-kicker">Versi Backend API</span>
            <strong>{loading ? 'Memuat...' : status?.version || 'Belum Rev.24'}</strong>
            <small>Split 5 DB: {status?.splitDb ? 'Aktif' : '—'}</small>
          </div>
          <div className="fms-ops-box">
            <span className="fms-ops-kicker">AI OCR Meter kWh</span>
            <strong>{status?.geminiOcrConfigured ? 'Aktif (Gemini)' : 'Belum Dikonfigurasi'}</strong>
            <small>Script Property: GEMINI_API_KEY</small>
          </div>
          <div className="fms-ops-box">
            <span className="fms-ops-kicker">Backup Terakhir</span>
            <strong>{status?.lastBackupAt ? status.lastBackupAt.slice(0, 16).replace('T', ' ') : 'Belum Pernah'}</strong>
            {status?.lastBackupUrl ? (
              <a href={status.lastBackupUrl} target="_blank" rel="noreferrer">
                Buka Folder Backup Drive ↗
              </a>
            ) : (
              <small>Folder: Backup_FMS_MHKN</small>
            )}
          </div>
          <div className="fms-ops-box">
            <span className="fms-ops-kicker">Trigger Otomatis</span>
            <div className="fms-ops-badges">
              <span className={status?.triggers.weeklyBackup ? 'on' : 'off'}>Backup Mingguan</span>
              <span className={status?.triggers.gmailSync ? 'on' : 'off'}>Gmail Portal</span>
              <span className={status?.triggers.dailyReminder ? 'on' : 'off'}>Email 07:00</span>
              <span className={status?.triggers.yearlyPpm ? 'on' : 'off'}>PPM Tahunan</span>
            </div>
          </div>
        </div>

        <div className="fms-ops-actions-row">
          <button
            type="button"
            className="fms-btn-primary"
            disabled={Boolean(busyAction)}
            onClick={handleBackupNow}
          >
            {busyAction === 'backup' ? 'Membackup...' : 'Backup 5 DB Sekarang'}
          </button>
          <button
            type="button"
            className="fms-btn-secondary"
            disabled={Boolean(busyAction)}
            onClick={handleToggleWeeklyBackup}
          >
            {status?.triggers.weeklyBackup ? 'Matikan Backup Mingguan' : 'Aktifkan Backup Mingguan'}
          </button>
          <button
            type="button"
            className="fms-btn-secondary"
            disabled={Boolean(busyAction)}
            onClick={handleArchiveOldRows}
          >
            {busyAction === 'archive' ? 'Mengarsipkan...' : 'Arsipkan Data > 365 Hari'}
          </button>
          <button
            type="button"
            className="fms-btn-secondary"
            disabled={Boolean(busyAction)}
            onClick={handleRefreshBmkg}
          >
            {busyAction === 'bmkg' ? 'Mengambil...' : 'Refresh BMKG Live'}
          </button>
        </div>

        <div className="fms-ops-divider" />

        <div>
          <label className="fms-setup-label" htmlFor="ops-gas-url">
            URL Backend Google Apps Script (/exec)
          </label>
          <div className="fms-ops-url-row">
            <input
              id="ops-gas-url"
              type="url"
              className="fms-setup-input"
              value={apiUrlInput}
              onChange={(e) => setApiUrlInput(e.target.value)}
              placeholder="https://script.google.com/macros/s/.../exec"
            />
            <button
              type="button"
              className="fms-btn-secondary"
              disabled={Boolean(busyAction)}
              onClick={handleSaveApiUrl}
            >
              Tes &amp; Simpan
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SystemOpsPanel;

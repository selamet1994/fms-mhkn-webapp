import React, { useEffect, useState } from 'react';
import { getGasApiUrl, setGasApiUrl, testGasApiHealth } from '../config/api';
import { callGas } from '../services/gasBridge';
import type {
  ArchiveOperationalResult,
  BackupDatabaseResult,
  BmkgWeather,
  DailyEmailConfig,
  DailyEmailSendResult,
  SystemOpsStatus,
} from '../types/fms';

interface SystemOpsPanelProps {
  onClose: () => void;
  onRefreshBmkg: (force?: boolean) => Promise<BmkgWeather | null>;
}

const DEFAULT_EMAIL_CFG: DailyEmailConfig = {
  enabled: false,
  triggerActive: false,
  hourWib: 7,
  recipients: '',
  cc: '',
  includeDailyReports: true,
  includeDailyChecklist: true,
  includePortalTickets: true,
  includeChillerEnergy: true,
  includeBiomedisCalibration: true,
  lastSentAt: '',
  lastSentDate: '',
  lastSentRecipient: '',
};

const SystemOpsPanel: React.FC<SystemOpsPanelProps> = ({ onClose, onRefreshBmkg }) => {
  const [status, setStatus] = useState<SystemOpsStatus | null>(null);
  const [emailCfg, setEmailCfg] = useState<DailyEmailConfig>(DEFAULT_EMAIL_CFG);
  const [loading, setLoading] = useState<boolean>(true);
  const [busyAction, setBusyAction] = useState<string>('');
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [apiUrlInput, setApiUrlInput] = useState<string>(getGasApiUrl());

  const loadStatus = async () => {
    setLoading(true);
    try {
      const res = await callGas<SystemOpsStatus>('getSystemOpsStatus');
      setStatus(res);
      if (res?.dailyEmail) {
        setEmailCfg({
          ...DEFAULT_EMAIL_CFG,
          ...res.dailyEmail,
        });
      }
    } catch (err) {
      setNotice({
        kind: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal memuat status sistem. Pastikan Anda login sebagai Admin dan Code.gs Rev.25 sudah di-deploy.',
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

  const handleSaveEmailConfig = async () => {
    if (emailCfg.enabled && !emailCfg.recipients.trim()) {
      setNotice({ kind: 'error', text: 'Isi minimal 1 alamat email penerima terlebih dahulu.' });
      return;
    }
    setBusyAction('email-save');
    setNotice({ kind: 'info', text: 'Menyimpan pengaturan email & menyinkronkan jadwal otomatis di Google Apps Script...' });
    try {
      const res = await callGas<{ ok: boolean; config: DailyEmailConfig; message: string }>(
        'saveDailyEmailConfig',
        emailCfg
      );
      if (res?.config) {
        setEmailCfg({ ...DEFAULT_EMAIL_CFG, ...res.config });
      }
      setNotice({ kind: 'ok', text: res?.message || 'Pengaturan email rangkuman harian tersimpan.' });
      await loadStatus();
    } catch (err) {
      setNotice({
        kind: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal menyimpan pengaturan email. Pastikan Code.gs Rev.25 sudah di-deploy ulang.',
      });
    } finally {
      setBusyAction('');
    }
  };

  const handleSendTestEmail = async () => {
    if (!emailCfg.recipients.trim()) {
      setNotice({ kind: 'error', text: 'Isi alamat email penerima terlebih dahulu untuk mengirim tes.' });
      return;
    }
    setBusyAction('email-test');
    setNotice({ kind: 'info', text: `Mengirim email rangkuman pekerjaan kemarin ke ${emailCfg.recipients.trim()}...` });
    try {
      const res = await callGas<DailyEmailSendResult>('sendDailyFmsReminderEmail', emailCfg.recipients.trim());
      setNotice({
        kind: 'ok',
        text:
          res?.message ||
          `Email rangkuman berhasil dikirim (${res?.reportsCount ?? 0} laporan, ${res?.openPortalCount ?? 0} portal aktif).`,
      });
      await loadStatus();
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengirim tes email rangkuman.',
      });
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
            <h2>Sistem, Email Harian &amp; Pemeliharaan FMS</h2>
            <p>Khusus Admin · Backend Google Apps Script &amp; Google Drive</p>
          </div>
          <button type="button" className="fms-ops-close" onClick={onClose} aria-label="Tutup panel">
            ✕
          </button>
        </div>

        {notice && <div className={`fms-setup-status ${notice.kind}`}>{notice.text}</div>}

        <div className="fms-ops-grid">
          <div className="fms-ops-box">
            <span className="fms-ops-kicker">Versi Backend API</span>
            <strong>{loading ? 'Memuat...' : status?.version || 'Belum Rev.25'}</strong>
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
              <span className={status?.triggers.dailyReminder ? 'on' : 'off'}>
                Email {String(emailCfg.hourWib ?? 7).padStart(2, '0')}:00
              </span>
              <span className={status?.triggers.yearlyPpm ? 'on' : 'off'}>PPM Tahunan</span>
            </div>
          </div>
        </div>

        <div className="fms-ops-email-card">
          <div className="fms-ops-email-head">
            <div>
              <h3>Email Rangkuman Pagi Otomatis (Khusus Admin)</h3>
              <p>Merangkum pekerjaan hari kemarin &amp; daftar tiket portal yang masih diproses setiap pagi.</p>
            </div>
            <span className={`fms-ops-pill ${status?.triggers.dailyReminder ? 'on' : 'off'}`}>
              {status?.triggers.dailyReminder
                ? `Aktif · ${String(emailCfg.hourWib ?? 7).padStart(2, '0')}:00 WIB`
                : 'Belum Aktif'}
            </span>
          </div>

          <div className="fms-ops-email-row">
            <label className="fms-ops-check-main">
              <input
                type="checkbox"
                checked={emailCfg.enabled}
                onChange={(e) => setEmailCfg((prev) => ({ ...prev, enabled: e.target.checked }))}
              />
              <span>Aktifkan pengiriman otomatis setiap hari (Senin–Minggu)</span>
            </label>
            <label className="fms-ops-hour-wrap">
              <span>Jam Kirim (WIB):</span>
              <select
                value={emailCfg.hourWib}
                onChange={(e) => setEmailCfg((prev) => ({ ...prev, hourWib: Number(e.target.value) }))}
                aria-label="Jam kirim email harian WIB"
              >
                {[5, 6, 7, 8, 9, 10, 12, 16, 18, 20].map((hr) => (
                  <option key={hr} value={hr}>
                    {String(hr).padStart(2, '0')}:00 WIB
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="fms-ops-email-inputs">
            <div>
              <label className="fms-setup-label" htmlFor="ops-email-to">
                Email Penerima Utama (pisahkan koma jika lebih dari 1)
              </label>
              <input
                id="ops-email-to"
                type="text"
                className="fms-setup-input"
                value={emailCfg.recipients}
                onChange={(e) => setEmailCfg((prev) => ({ ...prev, recipients: e.target.value }))}
                placeholder="contoh: manager.fms@mayapadahospital.com, spv@..."
              />
            </div>
            <div>
              <label className="fms-setup-label" htmlFor="ops-email-cc">
                Email CC (Opsional)
              </label>
              <input
                id="ops-email-cc"
                type="text"
                className="fms-setup-input"
                value={emailCfg.cc}
                onChange={(e) => setEmailCfg((prev) => ({ ...prev, cc: e.target.value }))}
                placeholder="opsional: tim.fms@..."
              />
            </div>
          </div>

          <div className="fms-ops-email-checks">
            <label>
              <input
                type="checkbox"
                checked={emailCfg.includePortalTickets}
                onChange={(e) => setEmailCfg((prev) => ({ ...prev, includePortalTickets: e.target.checked }))}
              />
              <span>Tiket Portal Aktif &amp; Masalahnya</span>
            </label>
            <label>
              <input
                type="checkbox"
                checked={emailCfg.includeDailyReports}
                onChange={(e) => setEmailCfg((prev) => ({ ...prev, includeDailyReports: e.target.checked }))}
              />
              <span>Laporan Harian Tim (Kemarin)</span>
            </label>
            <label>
              <input
                type="checkbox"
                checked={emailCfg.includeDailyChecklist}
                onChange={(e) => setEmailCfg((prev) => ({ ...prev, includeDailyChecklist: e.target.checked }))}
              />
              <span>Ceklis Harian 20 Sistem (Kemarin)</span>
            </label>
            <label>
              <input
                type="checkbox"
                checked={emailCfg.includeChillerEnergy}
                onChange={(e) => setEmailCfg((prev) => ({ ...prev, includeChillerEnergy: e.target.checked }))}
              />
              <span>Pemakaian Listrik Chiller (kWh &amp; Rp)</span>
            </label>
            <label>
              <input
                type="checkbox"
                checked={emailCfg.includeBiomedisCalibration}
                onChange={(e) => setEmailCfg((prev) => ({ ...prev, includeBiomedisCalibration: e.target.checked }))}
              />
              <span>Radar Kalibrasi Biomedis (&le;30 Hari)</span>
            </label>
          </div>

          {emailCfg.lastSentAt && (
            <div className="fms-ops-email-meta">
              Terakhir terkirim: <strong>{emailCfg.lastSentAt.slice(0, 16).replace('T', ' ')} WIB</strong> (data{' '}
              {emailCfg.lastSentDate || '-'}) ke {emailCfg.lastSentRecipient || '-'}
            </div>
          )}

          <div className="fms-ops-actions-row">
            <button
              type="button"
              className="fms-btn-primary"
              disabled={Boolean(busyAction)}
              onClick={handleSaveEmailConfig}
            >
              {busyAction === 'email-save'
                ? 'Menyimpan...'
                : emailCfg.enabled
                  ? `Simpan & Aktifkan (${String(emailCfg.hourWib ?? 7).padStart(2, '0')}:00 WIB)`
                  : 'Simpan Pengaturan Email'}
            </button>
            <button
              type="button"
              className="fms-btn-secondary"
              disabled={Boolean(busyAction)}
              onClick={handleSendTestEmail}
            >
              {busyAction === 'email-test' ? 'Mengirim Tes...' : 'Kirim Tes Email Sekarang'}
            </button>
          </div>
        </div>

        <div className="fms-ops-divider" />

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


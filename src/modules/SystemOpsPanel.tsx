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
  telegramEnabled: false,
  telegramBotToken: '',
  telegramChatId: '',
  tgNotifyNewPortal: true,
  tgNotifyAbnormal: true,
  tgNotifyLowStock: true,
  tgNotifyShiftReminder: true,
  tgWebhookActive: false,
  lastTelegramSentAt: '',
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
            : 'Gagal memuat status sistem. Pastikan Anda login sebagai Admin dan Code.gs Rev.26 sudah di-deploy.',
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
    if (emailCfg.telegramEnabled && (!emailCfg.telegramBotToken.trim() || !emailCfg.telegramChatId.trim())) {
      setNotice({ kind: 'error', text: 'Isi Bot Token dan Chat ID Telegram terlebih dahulu sebelum mengaktifkan jadwal Telegram.' });
      return;
    }
    setBusyAction('email-save');
    setNotice({ kind: 'info', text: 'Menyimpan pengaturan notifikasi & menyinkronkan jadwal otomatis di Google Apps Script...' });
    try {
      const res = await callGas<{ ok: boolean; config: DailyEmailConfig; message: string }>(
        'saveDailyEmailConfig',
        emailCfg
      );
      if (res?.config) {
        setEmailCfg({ ...DEFAULT_EMAIL_CFG, ...res.config });
      }
      setNotice({ kind: 'ok', text: res?.message || 'Pengaturan rangkuman harian tersimpan.' });
      await loadStatus();
    } catch (err) {
      setNotice({
        kind: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal menyimpan pengaturan. Pastikan Code.gs Rev.26 sudah di-deploy ulang.',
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

  const handleDetectTelegramChatId = async () => {
    if (!emailCfg.telegramBotToken.trim()) {
      setNotice({ kind: 'error', text: 'Masukkan Bot Token dari @BotFather terlebih dahulu.' });
      return;
    }
    setBusyAction('tg-detect');
    setNotice({ kind: 'info', text: 'Mendeteksi Chat ID dari pesan terakhir ke bot Telegram Anda...' });
    try {
      const res = await callGas<{ ok: boolean; chatId: string; message: string }>(
        'detectTelegramChatId',
        emailCfg.telegramBotToken.trim()
      );
      if (res?.chatId) {
        setEmailCfg((prev) => ({ ...prev, telegramChatId: res.chatId }));
      }
      setNotice({ kind: 'ok', text: res?.message || `Chat ID ditemukan: ${res?.chatId}` });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Gagal mendeteksi Chat ID Telegram.',
      });
    } finally {
      setBusyAction('');
    }
  };

  const handleSendTestTelegram = async () => {
    if (!emailCfg.telegramBotToken.trim() || !emailCfg.telegramChatId.trim()) {
      setNotice({ kind: 'error', text: 'Isi Bot Token dan Chat ID Telegram terlebih dahulu.' });
      return;
    }
    setBusyAction('tg-test');
    setNotice({ kind: 'info', text: 'Mengirim rangkuman pekerjaan kemarin ke Telegram...' });
    try {
      const res = await callGas<{ ok: boolean; message: string }>(
        'sendDailyTelegramDigest',
        emailCfg.telegramBotToken.trim(),
        emailCfg.telegramChatId.trim()
      );
      setNotice({ kind: 'ok', text: res?.message || 'Rangkuman berhasil dikirim ke Telegram!' });
      await loadStatus();
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengirim tes Telegram.',
      });
    } finally {
      setBusyAction('');
    }
  };

  const handleToggleTelegramWebhook = async () => {
    const isActive = Boolean(emailCfg.tgWebhookActive);
    if (!isActive && (!emailCfg.telegramBotToken.trim() || !emailCfg.telegramChatId.trim())) {
      setNotice({ kind: 'error', text: 'Isi & simpan Bot Token + Chat ID Telegram terlebih dahulu.' });
      return;
    }
    setBusyAction('tg-webhook');
    setNotice({
      kind: 'info',
      text: isActive
        ? 'Menonaktifkan Webhook Bot Interaktif 2-Arah...'
        : 'Mendaftarkan Webhook Bot 2-Arah & menu perintah (/portal, /chiller, /ceklis, /stok, /kalibrasi, /ringkasan)...',
    });
    try {
      if (!isActive) {
        // Pastikan token & chatId terbaru tersimpan dulu sebelum setWebhook
        await callGas('saveDailyEmailConfig', emailCfg);
        const res = await callGas<{ ok: boolean; config?: DailyEmailConfig; message: string }>(
          'setupTelegramWebhook',
          getGasApiUrl()
        );
        if (res?.config) setEmailCfg({ ...DEFAULT_EMAIL_CFG, ...res.config });
        setNotice({ kind: 'ok', text: res?.message || 'Bot Telegram 2-Arah aktif!' });
      } else {
        const res = await callGas<{ ok: boolean; config?: DailyEmailConfig; message: string }>('removeTelegramWebhook');
        if (res?.config) setEmailCfg({ ...DEFAULT_EMAIL_CFG, ...res.config });
        setNotice({ kind: 'ok', text: res?.message || 'Bot Telegram 2-Arah dinonaktifkan.' });
      }
      await loadStatus();
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengatur Webhook Bot Telegram. Pastikan Code.gs Rev.27 sudah di-deploy.',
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

  const anyDigestEnabled = emailCfg.enabled || emailCfg.telegramEnabled;

  return (
    <div className="fms-ops-backdrop" role="dialog" aria-modal="true" aria-label="Panel Sistem & Pemeliharaan FMS">
      <div className="fms-ops-modal">
        <div className="fms-ops-header">
          <div>
            <h2>Sistem, Rangkuman Pagi &amp; Pemeliharaan FMS</h2>
            <p>Khusus Admin · Telegram Bot (Gratis), Email &amp; Google Drive</p>
          </div>
          <button type="button" className="fms-ops-close" onClick={onClose} aria-label="Tutup panel">
            ✕
          </button>
        </div>

        {notice && <div className={`fms-setup-status ${notice.kind}`}>{notice.text}</div>}

        <div className="fms-ops-grid">
          <div className="fms-ops-box">
            <span className="fms-ops-kicker">Versi Backend API</span>
            <strong>{loading ? 'Memuat...' : status?.version || 'Belum Rev.26'}</strong>
            <small>Split 5 DB: {status?.splitDb ? 'Aktif' : '—'}</small>
          </div>
          <div className="fms-ops-box">
            <span className="fms-ops-kicker">Kuota Email Google</span>
            <strong>
              {typeof status?.remainingEmailQuota === 'number' && status.remainingEmailQuota >= 0
                ? `${status.remainingEmailQuota} / hari`
                : '—'}
            </strong>
            <small>Telegram Bot: 100% Gratis &amp; Tanpa Limit</small>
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
                Rangkuman {String(emailCfg.hourWib ?? 7).padStart(2, '0')}:00
              </span>
              <span className={status?.triggers.yearlyPpm ? 'on' : 'off'}>PPM Tahunan</span>
            </div>
          </div>
        </div>

        <div className="fms-ops-email-card">
          <div className="fms-ops-email-head">
            <div>
              <h3>Rangkuman Pagi Otomatis — Telegram Bot &amp; Email (Khusus Admin)</h3>
              <p>Merangkum pekerjaan hari kemarin &amp; daftar tiket portal yang masih diproses setiap pagi.</p>
            </div>
            <span className={`fms-ops-pill ${status?.triggers.dailyReminder ? 'on' : 'off'}`}>
              {status?.triggers.dailyReminder
                ? `Aktif · ${String(emailCfg.hourWib ?? 7).padStart(2, '0')}:00 WIB`
                : 'Belum Aktif'}
            </span>
          </div>

          <div className="fms-ops-tg-box">
            <div className="fms-ops-email-row">
              <label className="fms-ops-check-main">
                <input
                  type="checkbox"
                  checked={emailCfg.telegramEnabled}
                  onChange={(e) => setEmailCfg((prev) => ({ ...prev, telegramEnabled: e.target.checked }))}
                />
                <span>Aktifkan Telegram Bot Otomatis (100% Gratis · Tanpa Limit)</span>
              </label>
              <label className="fms-ops-hour-wrap">
                <span>Jam Kirim (WIB):</span>
                <select
                  value={emailCfg.hourWib}
                  onChange={(e) => setEmailCfg((prev) => ({ ...prev, hourWib: Number(e.target.value) }))}
                  aria-label="Jam kirim rangkuman harian WIB"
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
                <label className="fms-setup-label" htmlFor="ops-tg-token">
                  Bot Token Telegram (dari @BotFather)
                </label>
                <input
                  id="ops-tg-token"
                  type="password"
                  className="fms-setup-input"
                  value={emailCfg.telegramBotToken}
                  onChange={(e) => setEmailCfg((prev) => ({ ...prev, telegramBotToken: e.target.value }))}
                  placeholder="contoh: 7123456789:AAHxxx..."
                />
              </div>
              <div>
                <label className="fms-setup-label" htmlFor="ops-tg-chat">
                  Chat ID Tujuan (Pribadi / Grup, pisahkan koma)
                </label>
                <div className="fms-ops-url-row">
                  <input
                    id="ops-tg-chat"
                    type="text"
                    className="fms-setup-input"
                    value={emailCfg.telegramChatId}
                    onChange={(e) => setEmailCfg((prev) => ({ ...prev, telegramChatId: e.target.value }))}
                    placeholder="contoh: 123456789"
                  />
                  <button
                    type="button"
                    className="fms-btn-secondary"
                    disabled={Boolean(busyAction)}
                    onClick={handleDetectTelegramChatId}
                    title="Kirim pesan 'halo' ke bot Anda lalu klik tombol ini"
                  >
                    {busyAction === 'tg-detect' ? 'Mencari...' : 'Deteksi ID'}
                  </button>
                </div>
              </div>
            </div>

            <div className="fms-ops-email-checks" style={{ marginTop: 8 }}>
              <label>
                <input
                  type="checkbox"
                  checked={emailCfg.tgNotifyNewPortal}
                  onChange={(e) => setEmailCfg((prev) => ({ ...prev, tgNotifyNewPortal: e.target.checked }))}
                />
                <span>Notif Tiket Portal Baru (Real-Time)</span>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={emailCfg.tgNotifyAbnormal}
                  onChange={(e) => setEmailCfg((prev) => ({ ...prev, tgNotifyAbnormal: e.target.checked }))}
                />
                <span>Alert Ceklis Abnormal &amp; Laporan Urgent</span>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={emailCfg.tgNotifyLowStock}
                  onChange={(e) => setEmailCfg((prev) => ({ ...prev, tgNotifyLowStock: e.target.checked }))}
                />
                <span>Alert Stok Sparepart Menipis</span>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={emailCfg.tgNotifyShiftReminder}
                  onChange={(e) => setEmailCfg((prev) => ({ ...prev, tgNotifyShiftReminder: e.target.checked }))}
                />
                <span>Pengingat Ceklis Shift (06/13/20 WIB)</span>
              </label>
            </div>

            <div className="fms-ops-actions-row" style={{ marginTop: 10 }}>
              <button
                type="button"
                className="fms-btn-secondary"
                disabled={Boolean(busyAction)}
                onClick={handleToggleTelegramWebhook}
              >
                {busyAction === 'tg-webhook'
                  ? 'Menghubungkan...'
                  : emailCfg.tgWebhookActive
                    ? 'Matikan Bot 2-Arah (/portal, /chiller, /stok)'
                    : 'Aktifkan Bot 2-Arah (/portal, /chiller, /stok)'}
              </button>
              <span className={`fms-ops-pill ${emailCfg.tgWebhookActive ? 'on' : 'off'}`} style={{ alignSelf: 'center' }}>
                {emailCfg.tgWebhookActive ? 'Bot 2-Arah Aktif' : 'Bot 2-Arah Nonaktif'}
              </span>
            </div>

            {emailCfg.lastTelegramSentAt && (
              <div className="fms-ops-email-meta">
                Telegram terakhir terkirim: <strong>{emailCfg.lastTelegramSentAt.slice(0, 16).replace('T', ' ')} WIB</strong>
              </div>
            )}
          </div>

          <div className="fms-ops-email-subbox">
            <label className="fms-ops-check-main" style={{ marginBottom: 10 }}>
              <input
                type="checkbox"
                checked={emailCfg.enabled}
                onChange={(e) => setEmailCfg((prev) => ({ ...prev, enabled: e.target.checked }))}
              />
              <span>Aktifkan juga pengiriman ke Email (Opsional · ikuti kuota Gmail)</span>
            </label>

            <div className="fms-ops-email-inputs">
              <div>
                <label className="fms-setup-label" htmlFor="ops-email-to">
                  Email Penerima Utama (pisahkan koma)
                </label>
                <input
                  id="ops-email-to"
                  type="text"
                  className="fms-setup-input"
                  value={emailCfg.recipients}
                  onChange={(e) => setEmailCfg((prev) => ({ ...prev, recipients: e.target.value }))}
                  placeholder="contoh: selamet2424@gmail.com"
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

            {emailCfg.lastSentAt && (
              <div className="fms-ops-email-meta">
                Email terakhir terkirim: <strong>{emailCfg.lastSentAt.slice(0, 16).replace('T', ' ')} WIB</strong> (data{' '}
                {emailCfg.lastSentDate || '-'}) ke {emailCfg.lastSentRecipient || '-'}
              </div>
            )}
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

          <div className="fms-ops-actions-row">
            <button
              type="button"
              className="fms-btn-primary"
              disabled={Boolean(busyAction)}
              onClick={handleSaveEmailConfig}
            >
              {busyAction === 'email-save'
                ? 'Menyimpan...'
                : anyDigestEnabled
                  ? `Simpan & Aktifkan (${String(emailCfg.hourWib ?? 7).padStart(2, '0')}:00 WIB)`
                  : 'Simpan Pengaturan'}
            </button>
            <button
              type="button"
              className="fms-btn-secondary"
              disabled={Boolean(busyAction)}
              onClick={handleSendTestTelegram}
            >
              {busyAction === 'tg-test' ? 'Mengirim Telegram...' : 'Kirim Tes Telegram Sekarang'}
            </button>
            <button
              type="button"
              className="fms-btn-secondary"
              disabled={Boolean(busyAction)}
              onClick={handleSendTestEmail}
            >
              {busyAction === 'email-test' ? 'Mengirim Email...' : 'Kirim Tes Email'}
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


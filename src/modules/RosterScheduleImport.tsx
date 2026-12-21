import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { callGas, getStoredSessionToken } from '../services/gasBridge';
import {
  buildRosterScheduleXlsx,
  monthLabelOf,
  parseRosterScheduleXlsx,
  type ParsedRosterSchedule,
} from './rosterScheduleXlsx';

interface ExistingMonthInfo {
  peopleCount: number;
  memberNames: string[];
}

interface ImportResult {
  ok: boolean;
  month: string;
  savedPeople: number;
  previousPeople: number;
  backupSheet: string;
  backupRows: number;
  addedMembers: string[];
  rosterEntries: Record<string, string>;
}

function isAdminSession(): boolean {
  try {
    if (!getStoredSessionToken()) return false;
    for (const key of ['laporanTim_session', 'fms_mhkn_session_v1']) {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as { username?: string; role?: string } | null;
        const role = String(parsed?.role || '').trim().toLowerCase();
        if (parsed?.username && (role === 'admin' || role === 'user')) return role === 'admin';
      } catch {
        // abaikan entri bukan JSON
      }
    }
  } catch {
    // sesi tidak terbaca = bukan admin
  }
  return false;
}

function currentMonthValue(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function findRosterHost(): HTMLElement | null {
  const headings = document.querySelectorAll('h1');
  for (let i = 0; i < headings.length; i++) {
    if ((headings[i].textContent || '').includes('Jadwal Dinas & Roster Shift')) {
      const section = headings[i].closest('section');
      if (!section) return null;
      let host = section.querySelector<HTMLElement>(':scope > [data-fms-roster-import-host]');
      if (!host) {
        host = document.createElement('div');
        host.setAttribute('data-fms-roster-import-host', '1');
        const first = section.firstElementChild;
        if (first && first.nextSibling) section.insertBefore(host, first.nextSibling);
        else section.appendChild(host);
      }
      return host;
    }
  }
  return null;
}

const btnBase: React.CSSProperties = {
  minHeight: 40,
  padding: '8px 14px',
  borderRadius: 12,
  fontSize: 12,
  fontWeight: 700,
  cursor: 'pointer',
  border: '1px solid transparent',
};

export const RosterScheduleImport: React.FC = () => {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [admin, setAdmin] = useState<boolean>(() => isAdminSession());
  const [downloadMonth, setDownloadMonth] = useState<string>(currentMonthValue());
  const [busy, setBusy] = useState<string>('');
  const [message, setMessage] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [preview, setPreview] = useState<ParsedRosterSchedule | null>(null);
  const [existing, setExisting] = useState<ExistingMonthInfo | null>(null);
  const [warningsConfirmed, setWarningsConfirmed] = useState(false);
  const [saved, setSaved] = useState<ImportResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const sync = () => {
      const nextAdmin = isAdminSession();
      setAdmin(nextAdmin);
      setHost(nextAdmin ? findRosterHost() : null);
      const monthInput = document.getElementById('rosterMonth') as HTMLInputElement | null;
      if (monthInput && /^\d{4}-\d{2}$/.test(monthInput.value)) {
        setDownloadMonth((prev) => (prev === monthInput.value ? prev : monthInput.value));
      }
    };
    sync();
    const interval = window.setInterval(sync, 900);
    return () => window.clearInterval(interval);
  }, []);

  const handleFile = useCallback(async (file: File) => {
    setMessage(null);
    setSaved(null);
    setWarningsConfirmed(false);
    if (!/\.xlsx$/i.test(file.name)) {
      setMessage({ kind: 'error', text: 'File harus berformat .xlsx (Excel jadwal HC).' });
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setMessage({ kind: 'error', text: 'Ukuran file melebihi 2 MB.' });
      return;
    }
    setBusy('Membaca file Excel...');
    try {
      const parsed = await parseRosterScheduleXlsx(await file.arrayBuffer());
      setPreview(parsed);
      setExisting(null);
      try {
        const res = await callGas<{ people: unknown[]; memberNames: string[] }>(
          'getRosterScheduleAdmin',
          parsed.month
        );
        setExisting({
          peopleCount: Array.isArray(res.people) ? res.people.length : 0,
          memberNames: Array.isArray(res.memberNames) ? res.memberNames : [],
        });
      } catch {
        setExisting(null);
      }
    } catch (err) {
      setPreview(null);
      setMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'File Excel tidak dapat dibaca.',
      });
    } finally {
      setBusy('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }, []);

  const handleSave = useCallback(async () => {
    if (!preview) return;
    setBusy('Menyimpan jadwal (backup dibuat dulu di server)...');
    setMessage(null);
    try {
      const res = await callGas<ImportResult>('uploadRosterScheduleImport', {
        month: preview.month,
        people: preview.people.map((p) => ({
          nama: p.nama,
          nik: p.nik,
          jabatan: p.jabatan,
          shifts: p.shifts,
        })),
      });
      setSaved(res);
      // Segarkan cache roster legacy agar tabel langsung menampilkan data baru.
      try {
        const key = `laporanTim_roster_v1_${res.month}`;
        localStorage.setItem(key, JSON.stringify(res.rosterEntries || {}));
        window.dispatchEvent(
          new StorageEvent('storage', { key, newValue: JSON.stringify(res.rosterEntries || {}) })
        );
      } catch {
        // cache gagal tidak membatalkan simpan di server
      }
    } catch (err) {
      setMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan jadwal.',
      });
    } finally {
      setBusy('');
    }
  }, [preview]);

  const handleDownload = useCallback(async () => {
    if (!/^\d{4}-\d{2}$/.test(downloadMonth)) {
      setMessage({ kind: 'error', text: 'Pilih bulan download terlebih dahulu.' });
      return;
    }
    setBusy('Menyiapkan file Excel format HC...');
    setMessage(null);
    try {
      const res = await callGas<{
        month: string;
        people: Array<{ nama: string; nik: string; jabatan: string; shifts: string[] }>;
      }>('getRosterScheduleAdmin', downloadMonth);
      if (!res.people || res.people.length === 0) {
        setMessage({
          kind: 'info',
          text: `Belum ada jadwal tersimpan untuk ${monthLabelOf(downloadMonth)}.`,
        });
        return;
      }
      const blob = buildRosterScheduleXlsx(res.month, res.people);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `JADWAL-${monthLabelOf(res.month).toUpperCase().replace(/\s+/g, '-')}-HC.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      setMessage({
        kind: 'ok',
        text: `File jadwal ${monthLabelOf(res.month)} (${res.people.length} orang) berhasil diunduh.`,
      });
    } catch (err) {
      setMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengunduh jadwal.',
      });
    } finally {
      setBusy('');
    }
  }, [downloadMonth]);

  if (!admin || !host) return null;

  const errors = preview ? preview.issues.filter((i) => i.kind === 'error') : [];
  const warnings = preview ? preview.issues.filter((i) => i.kind === 'warning') : [];
  const newNames = preview && existing
    ? preview.people
        .map((p) => p.nama)
        .filter(
          (nama) =>
            !existing.memberNames.some(
              (m) => m.trim().toLowerCase() === nama.trim().toLowerCase()
            )
        )
    : [];
  const canSave =
    Boolean(preview) &&
    errors.length === 0 &&
    (warnings.length === 0 || warningsConfirmed) &&
    !busy &&
    !saved;

  const panel = (
    <div
      data-fms-roster-import-panel
      className="bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 rounded-2xl p-4 sm:p-5"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Import Jadwal Tim dari Excel (Khusus Admin)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Upload file .xlsx format HC (sheet Template). Bulan terbaca otomatis, ada preview
            sebelum simpan, jadwal bulan itu saja yang diganti dan data lama dibackup dulu di
            server. Download format HC memuat NIK, khusus admin.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            style={{ display: 'none' }}
            aria-label="Pilih file Excel jadwal tim"
            onChange={(e) => {
              const file = e.target.files && e.target.files[0];
              if (file) void handleFile(file);
            }}
          />
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() => fileInputRef.current?.click()}
            style={{ ...btnBase, background: '#047857', color: '#fff', opacity: busy ? 0.6 : 1 }}
          >
            Import Excel Jadwal
          </button>
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
            Bulan download
            <input
              type="month"
              value={downloadMonth}
              onChange={(e) => setDownloadMonth(e.target.value)}
              className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-2 py-2 text-xs font-bold text-slate-900 dark:text-slate-100"
            />
          </label>
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() => void handleDownload()}
            style={{
              ...btnBase,
              background: 'transparent',
              color: '#047857',
              borderColor: '#6ee7b7',
              opacity: busy ? 0.6 : 1,
            }}
          >
            Download Format HC
          </button>
        </div>
      </div>
      {busy && (
        <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 mt-3" role="status">
          {busy}
        </p>
      )}
      {message && (
        <p
          className={`text-xs font-semibold mt-3 ${
            message.kind === 'error'
              ? 'text-rose-700 dark:text-rose-300'
              : message.kind === 'ok'
                ? 'text-emerald-700 dark:text-emerald-300'
                : 'text-slate-600 dark:text-slate-300'
          }`}
          role={message.kind === 'error' ? 'alert' : 'status'}
        >
          {message.text}
        </p>
      )}

      {preview && (
        <div
          className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center p-0 sm:p-4"
          style={{ background: 'rgba(2,6,23,0.55)' }}
          role="dialog"
          aria-modal="true"
          aria-label={`Preview import jadwal ${preview.monthLabel}`}
        >
          <div className="bg-white dark:bg-slate-900 w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-700 p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Preview Import Jadwal — {preview.monthLabel}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {preview.people.length} orang · {preview.daysInMonth} hari · total{' '}
                  {preview.totalHariKerja} hari kerja · {preview.totalHariWo} WO
                  {existing
                    ? ` · jadwal ${preview.monthLabel} saat ini ${existing.peopleCount} orang (akan diganti, backup dibuat dulu)`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup preview"
                disabled={Boolean(busy)}
                onClick={() => {
                  setPreview(null);
                  setSaved(null);
                }}
                className="text-slate-500 dark:text-slate-300 font-bold px-2"
              >
                ✕
              </button>
            </div>

            {errors.length > 0 && (
              <div className="mt-3 rounded-xl border border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/50 p-3">
                <p className="text-xs font-bold text-rose-800 dark:text-rose-200">
                  Tidak bisa disimpan — perbaiki dulu di file Excel:
                </p>
                <ul className="text-xs text-rose-700 dark:text-rose-300 mt-1 list-disc pl-4 space-y-1">
                  {errors.map((issue, i) => (
                    <li key={i}>{issue.message}</li>
                  ))}
                </ul>
              </div>
            )}
            {warnings.length > 0 && (
              <div className="mt-3 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 p-3">
                <p className="text-xs font-bold text-amber-800 dark:text-amber-200">Peringatan:</p>
                <ul className="text-xs text-amber-700 dark:text-amber-300 mt-1 list-disc pl-4 space-y-1">
                  {warnings.map((issue, i) => (
                    <li key={i}>{issue.message}</li>
                  ))}
                </ul>
                {!saved && (
                  <label className="flex items-start gap-2 mt-2 text-xs font-semibold text-amber-900 dark:text-amber-100">
                    <input
                      type="checkbox"
                      checked={warningsConfirmed}
                      onChange={(e) => setWarningsConfirmed(e.target.checked)}
                      className="mt-0.5"
                    />
                    Saya sudah memeriksa peringatan di atas dan tetap simpan jadwal ini.
                  </label>
                )}
              </div>
            )}
            {newNames.length > 0 && !saved && (
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-3">
                Nama baru yang akan ditambahkan ke daftar anggota: {newNames.join(', ')}.
              </p>
            )}

            <div className="mt-3 overflow-x-auto border border-slate-200 dark:border-slate-700 rounded-xl">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                    <th className="p-2 font-bold">No</th>
                    <th className="p-2 font-bold">Nama</th>
                    <th className="p-2 font-bold">Jabatan</th>
                    <th className="p-2 font-bold text-center">Hari Kerja</th>
                    <th className="p-2 font-bold text-center">WO</th>
                    <th className="p-2 font-bold text-center">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.people.map((person) => (
                    <tr
                      key={`${person.no}-${person.nama}`}
                      className="border-t border-slate-100 dark:border-slate-800 text-slate-800 dark:text-slate-100"
                    >
                      <td className="p-2">{person.no}</td>
                      <td className="p-2 font-semibold">{person.nama}</td>
                      <td className="p-2">{person.jabatan || '-'}</td>
                      <td className="p-2 text-center">{person.hariKerja}</td>
                      <td className="p-2 text-center">{person.hariWo}</td>
                      <td className="p-2 text-center font-bold">
                        {person.hariKerja + person.hariWo}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2">
              NIK tidak ditampilkan di preview ini; NIK hanya tersimpan untuk download format HC
              khusus admin.
            </p>

            {saved ? (
              <div className="mt-4 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/50 p-3 text-xs text-emerald-900 dark:text-emerald-100">
                <p className="font-bold">
                  Jadwal {monthLabelOf(saved.month)} tersimpan: {saved.savedPeople} orang.
                </p>
                <p className="mt-1">
                  Backup jadwal lama: sheet {saved.backupSheet} ({saved.backupRows} baris lama)
                  {saved.addedMembers.length > 0
                    ? ` · anggota baru ditambahkan: ${saved.addedMembers.join(', ')}`
                    : ''}
                  . Bulan lain tidak diubah.
                </p>
                <div className="flex gap-2 mt-3 flex-wrap">
                  <button
                    type="button"
                    style={{ ...btnBase, background: '#047857', color: '#fff' }}
                    onClick={() => {
                      const monthInput = document.getElementById(
                        'rosterMonth'
                      ) as HTMLInputElement | null;
                      if (monthInput) {
                        const setter = Object.getOwnPropertyDescriptor(
                          window.HTMLInputElement.prototype,
                          'value'
                        )?.set;
                        setter?.call(monthInput, saved.month);
                        monthInput.dispatchEvent(new Event('input', { bubbles: true }));
                        monthInput.dispatchEvent(new Event('change', { bubbles: true }));
                      }
                      setPreview(null);
                      setSaved(null);
                    }}
                  >
                    Lihat Jadwal {monthLabelOf(saved.month)}
                  </button>
                  <button
                    type="button"
                    style={{
                      ...btnBase,
                      background: 'transparent',
                      color: '#047857',
                      borderColor: '#6ee7b7',
                    }}
                    onClick={() => {
                      setDownloadMonth(saved.month);
                      setPreview(null);
                      setSaved(null);
                    }}
                  >
                    Tutup
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex justify-end gap-2 mt-4 flex-wrap">
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => setPreview(null)}
                  style={{
                    ...btnBase,
                    background: 'transparent',
                    color: '#475569',
                    borderColor: '#cbd5e1',
                  }}
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={!canSave}
                  onClick={() => void handleSave()}
                  style={{
                    ...btnBase,
                    background: '#047857',
                    color: '#fff',
                    opacity: canSave ? 1 : 0.5,
                    cursor: canSave ? 'pointer' : 'not-allowed',
                  }}
                >
                  {busy ? 'Menyimpan...' : `Simpan Jadwal ${preview.monthLabel}`}
                </button>
              </div>
            )}
            {busy && (
              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 mt-3" role="status">
                {busy}
              </p>
            )}
            {message && message.kind === 'error' && (
              <p className="text-xs font-semibold text-rose-700 dark:text-rose-300 mt-3" role="alert">
                {message.text}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );

  return createPortal(panel, host);
};

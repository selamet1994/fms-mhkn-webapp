import './style.css';
import { getGasApiUrl, setGasApiUrl, testGasApiHealth } from './config/api';
import { installGasBridge } from './services/gasBridge';

interface FmsWindow extends Window {
  __FMS_LOGO__?: string;
  __FMS_BUILTIN_QUIZ__?: unknown[];
  __FMS_PPM_QR__?: string;
  __FMS_OPEN_API_CONFIG__?: () => void;
}

const fmsWin = window as unknown as FmsWindow;

function renderApiSetupScreen(initialError?: string): void {
  const root = document.getElementById('root');
  if (!root) return;
  const currentUrl = getGasApiUrl();

  root.style.padding = '0';
  root.style.textAlign = 'left';
  root.innerHTML = `
    <div class="fms-setup-shell">
      <div class="fms-setup-card">
        <div class="fms-setup-brand">
          <img src="./logo.png" alt="FMS MHKN" class="fms-setup-logo" />
          <div>
            <h1>FMS Mayapada Hospital Kuningan</h1>
            <p>Konfigurasi Koneksi Backend Google Apps Script &amp; Google Drive</p>
          </div>
        </div>

        <div class="fms-setup-info">
          <strong>Database 100% Tetap di Google Drive Anda</strong>
          <p>
            Masukkan URL Web App hasil <em>Deploy → Manage deployments</em> dari file
            <code>backend/Code.gs</code> (Rev.23) pada proyek Apps Script lama Anda agar seluruh
            5 Spreadsheet &amp; folder Google Drive langsung terhubung tanpa migrasi data.
          </p>
        </div>

        <label class="fms-setup-label" for="gas-url-input">URL Web App Apps Script (berakhiran /exec)</label>
        <input
          id="gas-url-input"
          class="fms-setup-input"
          type="url"
          placeholder="https://script.google.com/macros/s/AKfycb.../exec"
          value="${currentUrl.replace(/"/g, '&quot;')}"
        />

        <div id="gas-status-box" class="fms-setup-status ${initialError ? 'error' : ''}">
          ${initialError || 'Tip: Anda juga dapat menanam URL permanen lewat GitHub Repository Variable <code>VITE_GAS_API_URL</code>.'}
        </div>

        <div class="fms-setup-actions">
          <button id="gas-test-btn" type="button" class="fms-btn-secondary">Tes Koneksi API</button>
          <button id="gas-save-btn" type="button" class="fms-btn-primary">Simpan &amp; Buka Aplikasi</button>
        </div>
      </div>
    </div>
  `;

  const input = document.getElementById('gas-url-input') as HTMLInputElement | null;
  const statusBox = document.getElementById('gas-status-box');
  const testBtn = document.getElementById('gas-test-btn') as HTMLButtonElement | null;
  const saveBtn = document.getElementById('gas-save-btn') as HTMLButtonElement | null;

  const setStatus = (msg: string, kind: 'info' | 'ok' | 'error') => {
    if (!statusBox) return;
    statusBox.className = `fms-setup-status ${kind}`;
    statusBox.textContent = msg;
  };

  testBtn?.addEventListener('click', async () => {
    const candidate = input?.value.trim() || '';
    if (!candidate) {
      setStatus('Silakan tempel URL Web App Apps Script terlebih dahulu.', 'error');
      return;
    }
    testBtn.disabled = true;
    setStatus('Menguji koneksi ke Google Apps Script...', 'info');
    const res = await testGasApiHealth(candidate);
    testBtn.disabled = false;
    if (res.ok) {
      setStatus(
        `Terhubung! Backend aktif (${res.version || 'Rev.23'}, Split 5 DB: ${res.splitDb ? 'Aktif' : 'Nonaktif'}). Klik "Simpan & Buka Aplikasi".`,
        'ok'
      );
    } else {
      setStatus(res.error || 'Koneksi gagal.', 'error');
    }
  });

  saveBtn?.addEventListener('click', async () => {
    const candidate = input?.value.trim() || '';
    try {
      setGasApiUrl(candidate);
      saveBtn.disabled = true;
      setStatus('Menyimpan konfigurasi dan memuat aplikasi FMS MHKN...', 'ok');
      await bootLegacyApp();
    } catch (err) {
      saveBtn.disabled = false;
      setStatus(err instanceof Error ? err.message : String(err), 'error');
    }
  });
}

function mountFloatingConfigButton(): void {
  if (document.getElementById('fms-api-gear-btn')) return;
  const btn = document.createElement('button');
  btn.id = 'fms-api-gear-btn';
  btn.type = 'button';
  btn.title = 'Pengaturan Koneksi Backend Google Apps Script';
  btn.textContent = 'API';
  btn.addEventListener('click', () => {
    const current = getGasApiUrl();
    const next = window.prompt(
      'URL Web App Google Apps Script (berakhiran /exec).\nKosongkan untuk reset ke pengaturan bawaan:',
      current
    );
    if (next === null) return;
    try {
      setGasApiUrl(next);
      window.location.reload();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : String(err));
    }
  });
  document.body.appendChild(btn);
}

async function hydrateBootstrapGlobals(): Promise<void> {
  // 1. Support ?ppm_qr=... deep-link QR code parameter (mirrors Code.gs doGet behavior)
  try {
    const ppmQr = new URLSearchParams(window.location.search).get('ppm_qr')?.trim();
    if (ppmQr) {
      fmsWin.__FMS_PPM_QR__ = ppmQr;
    }
  } catch {
    // ignore
  }

  // 2. Load logo data URL & builtin quiz bank in parallel (fast local static assets, zero GAS latency)
  const [logoRes, quizRes] = await Promise.allSettled([
    fetch('./legacy/logo-data-url.json').then((r) => (r.ok ? r.json() : null)),
    fetch('./legacy/builtin-quiz.json').then((r) => (r.ok ? r.json() : null)),
  ]);

  if (logoRes.status === 'fulfilled' && logoRes.value?.logo) {
    fmsWin.__FMS_LOGO__ = logoRes.value.logo;
  } else {
    fmsWin.__FMS_LOGO__ = './logo.png';
  }

  if (quizRes.status === 'fulfilled' && Array.isArray(quizRes.value)) {
    fmsWin.__FMS_BUILTIN_QUIZ__ = quizRes.value;
  } else {
    fmsWin.__FMS_BUILTIN_QUIZ__ = [];
  }
}

async function bootLegacyApp(): Promise<void> {
  const root = document.getElementById('root');
  if (root) {
    root.style.padding = '24px';
    root.style.textAlign = 'center';
    root.textContent = 'Memuat FMS MHKN...';
  }

  installGasBridge();
  await hydrateBootstrapGlobals();
  mountFloatingConfigButton();

  await new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = './legacy/app.js';
    script.async = false;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Gagal memuat ./legacy/app.js'));
    document.body.appendChild(script);
  });
}

fmsWin.__FMS_OPEN_API_CONFIG__ = () => renderApiSetupScreen();

async function start(): Promise<void> {
  const apiUrl = getGasApiUrl();
  const isNativeGas = Boolean(
    (window as unknown as { google?: { script?: { run?: unknown } } }).google?.script?.run
  );

  if (!apiUrl && !isNativeGas) {
    renderApiSetupScreen();
    return;
  }

  try {
    await bootLegacyApp();
  } catch (err) {
    renderApiSetupScreen(err instanceof Error ? err.message : String(err));
  }
}

void start();

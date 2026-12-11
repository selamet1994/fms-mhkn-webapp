import React from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import { getGasApiUrl, setGasApiUrl, testGasApiHealth } from './config/api';
import { callGas, installGasBridge } from './services/gasBridge';
import { OpsLauncher } from './modules/OpsLauncher';
import type { BmkgWeather } from './types/fms';

interface FmsWindow extends Window {
  __FMS_LOGO__?: string;
  __FMS_BUILTIN_QUIZ__?: unknown[];
  __FMS_PPM_QR__?: string;
  __FMS_LIVE_BMKG__?: BmkgWeather | null;
  __FMS_REFRESH_BMKG__?: (force?: boolean) => Promise<BmkgWeather | null>;
  __FMS_OPEN_API_CONFIG__?: () => void;
}

const fmsWin = window as unknown as FmsWindow;
let bmkgInFlight: Promise<BmkgWeather | null> | null = null;

function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Non-blocking if SW unavailable (e.g. insecure origin)
    });
  });
}

async function fetchLiveBmkgWeather(force = false): Promise<BmkgWeather | null> {
  if (!force && bmkgInFlight) return bmkgInFlight;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return fmsWin.__FMS_LIVE_BMKG__ || null;
  }
  const task = (async () => {
    try {
      const res = await callGas<BmkgWeather>('getBmkgWeather', Boolean(force));
      if (res && res.live) {
        fmsWin.__FMS_LIVE_BMKG__ = res;
        window.dispatchEvent(new CustomEvent('fms:bmkg-updated', { detail: res }));
        return res;
      }
      return res || null;
    } catch {
      return null;
    } finally {
      bmkgInFlight = null;
    }
  })();
  bmkgInFlight = task;
  return task;
}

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
            <code>backend/Code.gs</code> (Rev.24) pada proyek Apps Script lama Anda agar seluruh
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
        `Terhubung! Backend aktif (${res.version || 'Rev.24'}, Split 5 DB: ${res.splitDb ? 'Aktif' : 'Nonaktif'}). Klik "Simpan & Buka Aplikasi".`,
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

function mountOpsOverlay(): void {
  if (document.getElementById('fms-ops-root')) return;
  const host = document.createElement('div');
  host.id = 'fms-ops-root';
  document.body.appendChild(host);
  createRoot(host).render(React.createElement(OpsLauncher, { onRefreshBmkg: fetchLiveBmkgWeather }));
}

async function hydrateBootstrapGlobals(): Promise<void> {
  try {
    const ppmQr = new URLSearchParams(window.location.search).get('ppm_qr')?.trim();
    if (ppmQr) {
      fmsWin.__FMS_PPM_QR__ = ppmQr;
    }
  } catch {
    // ignore
  }

  fmsWin.__FMS_REFRESH_BMKG__ = fetchLiveBmkgWeather;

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

function installMenuTransitionEffects(): void {
  const win = window as unknown as { __FMS_TRANSITION_INSTALLED__?: boolean };
  if (win.__FMS_TRANSITION_INSTALLED__) return;
  win.__FMS_TRANSITION_INSTALLED__ = true;

  let lastTriggerAt = 0;
  const scrollToTop = () => {
    try {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    } catch {
      window.scrollTo(0, 0);
    }
  };

  const triggerTransition = (shouldScrollTop = true) => {
    if (shouldScrollTop) scrollToTop();
    const now = Date.now();
    if (now - lastTriggerAt < 180) return;
    lastTriggerAt = now;
    const main = document.querySelector('#root main');
    if (!main) return;
    main.classList.remove('fms-view-transition');
    void (main as HTMLElement).offsetWidth;
    main.classList.add('fms-view-transition');
  };

  document.addEventListener(
    'click',
    (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const navItem = target.closest(
        'header nav button, header a, nav button, [role="menuitem"], [data-nav-item]'
      ) as HTMLElement | null;
      if (!navItem) return;
      // Don't scroll when merely toggling a sidebar accordion parent (aria-haspopup="menu")
      const isAccordionToggle = navItem.getAttribute('aria-haspopup') === 'menu';
      if (isAccordionToggle) return;

      scrollToTop();
      window.requestAnimationFrame(() => {
        triggerTransition(true);
        window.setTimeout(scrollToTop, 60);
      });
    },
    true
  );

  window.addEventListener('popstate', () => {
    window.requestAnimationFrame(() => triggerTransition(true));
  });
}

async function bootLegacyApp(): Promise<void> {
  const root = document.getElementById('root');
  if (root) {
    root.style.padding = '';
    root.style.textAlign = '';
    root.innerHTML = '<div style="padding: 24px; text-align: center">Memuat FMS MHKN...</div>';
  }

  installGasBridge();
  await hydrateBootstrapGlobals();
  mountOpsOverlay();
  installMenuTransitionEffects();
  // Mulai fetch cuaca BMKG resmi secara non-blocking di background
  void fetchLiveBmkgWeather(false);

  await new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = './legacy/app.js?v=20261210-r14';
    script.async = false;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Gagal memuat ./legacy/app.js'));
    document.body.appendChild(script);
  });
}

fmsWin.__FMS_OPEN_API_CONFIG__ = () => renderApiSetupScreen();

async function start(): Promise<void> {
  registerServiceWorker();
  const forceSetup = new URLSearchParams(window.location.search).get('setup') === '1';
  const apiUrl = getGasApiUrl();
  const isNativeGas = Boolean(
    (window as unknown as { google?: { script?: { run?: unknown } } }).google?.script?.run
  );

  if (forceSetup || (!apiUrl && !isNativeGas)) {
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

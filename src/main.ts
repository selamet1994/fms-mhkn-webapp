import React from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import { getGasApiUrl, setGasApiUrl, testGasApiHealth } from './config/api';
import { callGas, getStoredSessionToken, installGasBridge } from './services/gasBridge';
import { LoginGate } from './modules/LoginGate';
import { DashboardAurora } from './modules/DashboardAurora';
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
            <code>backend/Code.gs</code> (Rev.32) pada proyek Apps Script lama Anda agar seluruh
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
        `Terhubung! Backend aktif (${res.version || 'Rev.32'}, Split 5 DB: ${res.splitDb ? 'Aktif' : 'Nonaktif'}). Klik "Simpan & Buka Aplikasi".`,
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

function isVisitorSession(): boolean {
  try {
    const keys = ['laporanTim_session', 'fms_mhkn_session_v1'];
    for (const key of keys) {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as { username?: string; role?: string } | null;
      const role = String(parsed?.role || '').trim().toLowerCase();
      if (parsed?.username && (role === 'admin' || role === 'user')) {
        return false;
      }
    }
  } catch {
    // treat unreadable session as visitor
  }
  return true;
}

const VISITOR_FORBIDDEN_RE =
  /(unduh|download|export|ekspor|excel\b|\.xlsx|\.csv|\.doc\b|\bword\b|cetak\s*(pdf|data|laporan|rekap|jadwal|mom|berita|form|spo|stiker|qr|\/|lembar|semua|terpilih)|simpan\s*pdf|stiker\s*qr|laporan\s*pdf)/i;
const VISITOR_IMPORT_RE = /\b(impor|import)\b/i;

function tagVisitorDownloadControls(root: ParentNode): void {
  const nodes = root.querySelectorAll<HTMLElement>('button, a');
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    if (el.getAttribute('role') === 'tab' || el.closest('nav')) continue;
    if (
      el.hasAttribute('download') ||
      el.classList.contains('fms-word-btn') ||
      el.classList.contains('fms-word-btn-soft') ||
      el.classList.contains('fms-word-btn-icon')
    ) {
      el.setAttribute('data-fms-no-visitor', '1');
      continue;
    }
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
    const title = (el.getAttribute('title') || '').trim();
    const aria = (el.getAttribute('aria-label') || '').trim();
    // Skip long multi-line nav/card descriptions; match action controls
    const candidate = `${text.length <= 55 ? text : ''} ${title} ${aria}`.trim();
    if (!candidate) continue;
    if (VISITOR_IMPORT_RE.test(candidate) && !/template/i.test(candidate)) continue;
    if (VISITOR_FORBIDDEN_RE.test(candidate)) {
      el.setAttribute('data-fms-no-visitor', '1');
    }
  }
}

function installVisitorDownloadGuard(): void {
  const syncState = () => {
    const visitor = isVisitorSession();
    document.documentElement.setAttribute('data-fms-visitor', visitor ? '1' : '0');
    if (visitor && document.body) {
      tagVisitorDownloadControls(document.body);
    }
  };

  syncState();

  // Block programmatic <a download>.click() for visitors/guests
  const origAnchorClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function patchedClick(this: HTMLAnchorElement) {
    if (isVisitorSession() && this.hasAttribute('download')) {
      return;
    }
    return origAnchorClick.call(this);
  };

  // Observe DOM updates so any newly rendered download/export/print button is immediately hidden for visitors
  let rafId = 0;
  const scheduleTag = () => {
    if (rafId || !isVisitorSession()) return;
    rafId = window.requestAnimationFrame(() => {
      rafId = 0;
      if (isVisitorSession() && document.body) {
        tagVisitorDownloadControls(document.body);
      }
    });
  };

  const observer = new MutationObserver(scheduleTag);
  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true });
  }

  window.addEventListener('storage', syncState);
  window.setInterval(syncState, 800);
}


function hasActiveSession(): boolean {
  try {
    if (!getStoredSessionToken()) return false;
    for (const key of ['laporanTim_session', 'fms_mhkn_session_v1']) {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as { username?: string; role?: string };
      const role = String(parsed?.role || '').trim().toLowerCase();
      if (parsed?.username && (role === 'admin' || role === 'user' || role === 'tamu')) return true;
    }
    return false;
  } catch {
    return false;
  }
}

function renderLoginGate(): Promise<void> {
  return new Promise((resolve) => {
    const root = document.getElementById('root');
    if (!root) {
      resolve();
      return;
    }
    root.style.padding = '0';
    root.style.textAlign = 'left';
    const reactRoot = createRoot(root);
    const done = () => {
      reactRoot.unmount();
      resolve();
    };
    reactRoot.render(React.createElement(LoginGate, { onSuccess: done, onSkip: done }));
  });
}


function renderDashboardAurora(): Promise<void> {
  return new Promise((resolve) => {
    const root = document.getElementById('root');
    if (!root) { resolve(); return; }
    root.style.padding = '0';
    root.style.textAlign = 'left';
    const reactRoot = createRoot(root);
    const done = () => {
      try { sessionStorage.setItem('fms_aurora_seen', '1'); } catch {}
      reactRoot.unmount();
      resolve();
    };
    reactRoot.render(React.createElement(DashboardAurora, { onEnter: done }));
  });
}

async function bootLegacyApp(): Promise<void> {
  const root = document.getElementById('root');
  if (root) {
    root.style.padding = '';
    root.style.textAlign = '';
    root.innerHTML = '<div style="padding: 24px; text-align: center">Memuat FMS MHKN...</div>';
  }

  installVisitorDownloadGuard();
  installGasBridge();
  await hydrateBootstrapGlobals();
  mountOpsOverlay();
  installMenuTransitionEffects();
  // Mulai fetch cuaca BMKG resmi secara non-blocking di background
  void fetchLiveBmkgWeather(false);

  await new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = __LEGACY_APP_JS__;
    script.async = false;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Gagal memuat ${__LEGACY_APP_JS__}`));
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
    const view = new URLSearchParams(window.location.search).get('view') || '';
    if (view !== 'tv-mode' && !hasActiveSession()) {
      installGasBridge();
      await renderLoginGate();
    }
    const forceDashboard = new URLSearchParams(window.location.search).get('dashboard') === '1';
    let auroraSeen = false;
    try { auroraSeen = sessionStorage.getItem('fms_aurora_seen') === '1'; } catch {}
    if (view !== 'tv-mode' && hasActiveSession() && (forceDashboard || !auroraSeen)) {
      installGasBridge();
      await renderDashboardAurora();
    }
    await bootLegacyApp();
  } catch (err) {
    renderApiSetupScreen(err instanceof Error ? err.message : String(err));
  }
}

void start();

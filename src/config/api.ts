export const GAS_API_STORAGE_KEY = 'fms_mhkn_gas_api_url_v1';
export const SESSION_TOKEN_STORAGE_KEY = 'fms_mhkn_session_token_v1';

const GAS_WEB_APP_PATH_RE = /^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/;

export function isValidGasWebAppUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'script.google.com' &&
      !parsed.username &&
      !parsed.password &&
      !parsed.port &&
      !parsed.search &&
      !parsed.hash &&
      GAS_WEB_APP_PATH_RE.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

function getOfficialGasApiUrl(): string {
  const fromEnv = (import.meta.env.VITE_GAS_API_URL || '').trim();
  return isValidGasWebAppUrl(fromEnv) ? fromEnv : '';
}

export function hasOfficialGasApiUrl(): boolean {
  return Boolean(getOfficialGasApiUrl());
}

function removeStoredGasApiUrl(): void {
  try {
    if (localStorage.getItem(GAS_API_STORAGE_KEY) !== null) {
      localStorage.removeItem(GAS_API_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function stripGasApiQueryParam(): void {
  try {
    const params = new URLSearchParams(window.location.search);
    if (!params.has('gas_api')) return;
    params.delete('gas_api');
    const nextSearch = params.toString();
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', nextUrl);
  } catch {
    // ignore history errors
  }
}

/**
 * Resolves the configured Google Apps Script Web App URL.
 * Priority:
 *  1) Build-time Vite env variable VITE_GAS_API_URL (official URL; any
 *     localStorage/query override is removed or ignored)
 *  2) Runtime override in localStorage (bootstrap only, when no valid env URL)
 *  3) Query string ?gas_api=... (bootstrap only, when neither env nor a valid
 *     saved URL exists)
 */
export function getGasApiUrl(): string {
  const officialUrl = getOfficialGasApiUrl();
  if (officialUrl) {
    removeStoredGasApiUrl();
    stripGasApiQueryParam();
    return officialUrl;
  }

  let saved = '';
  try {
    saved = localStorage.getItem(GAS_API_STORAGE_KEY)?.trim() || '';
  } catch {
    // ignore storage errors
  }

  if (isValidGasWebAppUrl(saved)) {
    stripGasApiQueryParam();
    return saved;
  }

  try {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get('gas_api')?.trim() || '';
    if (isValidGasWebAppUrl(fromQuery)) {
      localStorage.setItem(GAS_API_STORAGE_KEY, fromQuery);
      stripGasApiQueryParam();
      return fromQuery;
    }
  } catch {
    // ignore storage/history errors
  }

  stripGasApiQueryParam();
  return '';
}

export function setGasApiUrl(url: string): void {
  const cleaned = url.trim();
  const officialUrl = getOfficialGasApiUrl();
  if (officialUrl) {
    removeStoredGasApiUrl();
    if (!cleaned || cleaned === officialUrl) {
      return;
    }
    throw new Error(
      'URL backend resmi dari konfigurasi env sedang aktif. Override URL lokal diabaikan.'
    );
  }
  if (!cleaned) {
    localStorage.removeItem(GAS_API_STORAGE_KEY);
    return;
  }
  if (!isValidGasWebAppUrl(cleaned)) {
    throw new Error(
      'URL Web App Apps Script harus berupa https://script.google.com/macros/s/.../exec'
    );
  }
  localStorage.setItem(GAS_API_STORAGE_KEY, cleaned);
}

export async function testGasApiHealth(apiUrl: string): Promise<{
  ok: boolean;
  version?: string;
  splitDb?: boolean;
  error?: string;
}> {
  const cleaned = apiUrl.trim();
  if (!isValidGasWebAppUrl(cleaned)) {
    return {
      ok: false,
      error: 'Format URL tidak valid. Pastikan diawali https://script.google.com/macros/s/ dan diakhiri /exec',
    };
  }
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? window.setTimeout(() => controller.abort(), 20000) : 0;
  try {
    const sep = cleaned.includes('?') ? '&' : '?';
    const resp = await fetch(`${cleaned}${sep}api=health`, {
      method: 'GET',
      redirect: 'follow',
      signal: controller?.signal,
    });
    const text = await resp.text();
    const json = JSON.parse(text) as { ok?: boolean; version?: string; splitDb?: boolean; error?: string };
    if (json && json.ok) {
      return { ok: true, version: json.version, splitDb: json.splitDb };
    }
    return {
      ok: false,
      error: json?.error || 'Backend merespons tetapi belum menggunakan Code.gs Rev.32.',
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { ok: false, error: 'Tes koneksi timeout (20 dtk). Periksa jaringan atau URL Apps Script.' };
    }
    return {
      ok: false,
      error:
        err instanceof Error
          ? `Gagal terhubung ke Apps Script (${err.message}). Pastikan Deploy -> Web app diatur "Who has access: Anyone".`
          : 'Gagal terhubung ke Apps Script.',
    };
  } finally {
    if (timer) window.clearTimeout(timer);
  }
}

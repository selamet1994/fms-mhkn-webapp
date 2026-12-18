import { getGasApiUrl, SESSION_TOKEN_STORAGE_KEY } from '../config/api';

interface RpcResponse<T = unknown> {
  ok: boolean;
  result?: T;
  error?: string;
  authError?: boolean;
  passwordChangeRequired?: boolean;
  passwordStatus?: unknown;
}

export interface PasswordStatus {
  mustChange: boolean;
  restricted: boolean;
  expired: boolean;
  expiresAt: string;
  daysRemaining: number | null;
  warning: boolean;
  maxAgeDays: number;
  policyVersion: string;
}

export const PASSWORD_STATUS_STORAGE_KEY = 'fms_password_status_v1';

export function storePasswordStatus(status: unknown): void {
  try {
    if (status && typeof status === 'object') {
      localStorage.setItem(PASSWORD_STATUS_STORAGE_KEY, JSON.stringify(status));
    } else {
      localStorage.removeItem(PASSWORD_STATUS_STORAGE_KEY);
    }
    window.dispatchEvent(new CustomEvent('fms:password-status', { detail: status || null }));
  } catch {
    // ignore storage errors
  }
}

export function getStoredPasswordStatus(): PasswordStatus | null {
  try {
    const raw = localStorage.getItem(PASSWORD_STATUS_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as PasswordStatus) : null;
  } catch {
    return null;
  }
}

type SuccessCallback = (result: unknown, userObject?: unknown) => void;
type FailureCallback = (error: Error, userObject?: unknown) => void;

const inFlightWrites = new Map<string, Promise<unknown>>();

export function getStoredSessionToken(): string {
  try {
    const fromSession = (sessionStorage.getItem(SESSION_TOKEN_STORAGE_KEY) || '').trim();
    if (fromSession) return fromSession;
    const fromLocal = (localStorage.getItem(SESSION_TOKEN_STORAGE_KEY) || '').trim();
    if (fromLocal) {
      sessionStorage.setItem(SESSION_TOKEN_STORAGE_KEY, fromLocal);
      return fromLocal;
    }
    return '';
  } catch {
    return '';
  }
}

export function setStoredSessionToken(token: string): void {
  try {
    const cleaned = token.trim();
    if (cleaned) {
      sessionStorage.setItem(SESSION_TOKEN_STORAGE_KEY, cleaned);
      localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, cleaned);
    } else {
      sessionStorage.removeItem(SESSION_TOKEN_STORAGE_KEY);
      localStorage.removeItem(SESSION_TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function isWriteRpc(fn: string): boolean {
  return /^(save|delete|update|import|upload|create|add|remove|migrate|backup|archive|copyArchive|purgeArchived)/i.test(fn);
}

/**
 * Clean typed RPC client for React + TypeScript modules.
 * Uses Content-Type: text/plain so Google Apps Script does not fail CORS preflight (OPTIONS),
 * with AbortController timeout and in-flight write deduplication to prevent double submits.
 */
export async function callGas<T = unknown>(fn: string, ...args: unknown[]): Promise<T> {
  const apiUrl = getGasApiUrl();
  if (!apiUrl) {
    throw new Error('URL Backend Google Apps Script belum dikonfigurasi.');
  }

  let dedupeKey = '';
  if (isWriteRpc(fn)) {
    try {
      dedupeKey = `${fn}:${JSON.stringify(args)}`;
    } catch {
      dedupeKey = '';
    }
    if (dedupeKey && inFlightWrites.has(dedupeKey)) {
      return inFlightWrites.get(dedupeKey) as Promise<T>;
    }
  }

  const timeoutMs = /batch|backup|archive|copyArchive|purgeArchived|migrate|upload/i.test(fn) ? 90000 : 45000;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : 0;

  const task = (async (): Promise<T> => {
    try {
      const sessionToken = getStoredSessionToken();
      const response = await fetch(apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8',
        },
        body: JSON.stringify({
          rpc: true,
          fn,
          args,
          sessionToken,
        }),
        redirect: 'follow',
        signal: controller?.signal,
      });

      const rawText = await response.text();
      if (!response.ok) {
        throw new Error(`Server Apps Script merespons HTTP ${response.status}. Silakan coba lagi.`);
      }

      let parsed: RpcResponse<T>;
      try {
        parsed = JSON.parse(rawText) as RpcResponse<T>;
      } catch {
        throw new Error(
          `Respon server Apps Script tidak berupa JSON (HTTP ${response.status}). Pastikan Code.gs Rev.32 sudah di-Deploy -> New version dan akses Web App diset "Anyone".`
        );
      }

      if (!parsed || parsed.ok !== true) {
        if (parsed?.passwordChangeRequired) {
          // Sesi terbatas: token TIDAK dihapus, gerbang ganti password ditampilkan.
          storePasswordStatus(parsed.passwordStatus || { mustChange: true, restricted: true });
        }
        if (parsed?.authError) {
          // Only clear stored token if THIS request actually sent a token AND it still matches
          // the currently stored token (prevents a stale pre-login call from wiping a fresh login token).
          if (sessionToken && getStoredSessionToken() === sessionToken) {
            setStoredSessionToken('');
            try {
              window.dispatchEvent(
                new CustomEvent('fms:auth-expired', {
                  detail: { fn, error: parsed?.error || 'Sesi login berakhir.' },
                })
              );
            } catch {
              // ignore event errors
            }
          }
        }
        throw new Error(parsed?.error || `Panggilan server ${fn} gagal.`);
      }

      // Capture password policy status (login, bootstrap sesi lama, ganti password)
      if (
        parsed.result &&
        typeof parsed.result === 'object' &&
        'passwordStatus' in parsed.result
      ) {
        storePasswordStatus((parsed.result as { passwordStatus?: unknown }).passwordStatus);
      }

      // Capture fresh HMAC sessionToken upon login / password change
      if (
        (fn === 'authenticateUser' || fn === 'updateOwnProfile') &&
        parsed.result &&
        typeof parsed.result === 'object' &&
        'sessionToken' in parsed.result
      ) {
        const maybeToken = (parsed.result as { sessionToken?: unknown }).sessionToken;
        if (typeof maybeToken === 'string' && maybeToken.trim()) {
          setStoredSessionToken(maybeToken);
        }
      }

      return parsed.result as T;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new Error(`Koneksi ke Google Apps Script timeout (${Math.round(timeoutMs / 1000)} dtk). Periksa sinyal internet Anda.`);
      }
      throw err;
    } finally {
      if (timer) window.clearTimeout(timer);
      if (dedupeKey) inFlightWrites.delete(dedupeKey);
    }
  })();

  if (dedupeKey) {
    inFlightWrites.set(dedupeKey, task);
  }
  return task;
}

function createRunnerProxy(
  onSuccess?: SuccessCallback,
  onFailure?: FailureCallback,
  userObject?: unknown
): Record<string, unknown> {
  return new Proxy(
    {},
    {
      get(_target, prop: string | symbol) {
        if (typeof prop !== 'string') return undefined;
        if (prop === 'withSuccessHandler') {
          return (cb: SuccessCallback) => createRunnerProxy(cb, onFailure, userObject);
        }
        if (prop === 'withFailureHandler') {
          return (cb: FailureCallback) => createRunnerProxy(onSuccess, cb, userObject);
        }
        if (prop === 'withUserObject') {
          return (obj: unknown) => createRunnerProxy(onSuccess, onFailure, obj);
        }
        return (...args: unknown[]) => {
          callGas(prop, ...args)
            .then((res) => {
              if (onSuccess) onSuccess(res, userObject);
            })
            .catch((err) => {
              const errorObj = err instanceof Error ? err : new Error(String(err));
              if (onFailure) {
                onFailure(errorObj, userObject);
              } else {
                console.error(`[FMS GAS Bridge] ${prop} error:`, errorObj);
              }
            });
        };
      },
    }
  );
}

/**
 * Installs a transparent `window.google.script.run` bridge and intercepts
 * legacy `/api/gemini/ocr-meter` fetch calls so all 20 modules work natively
 * on GitHub Pages while reading/writing directly to Google Drive & 5 Sheets.
 */
export function installGasBridge(): void {
  const win = window as unknown as {
    google?: { script?: { run?: unknown } };
    __FMS_GAS_BRIDGE_INSTALLED__?: boolean;
  };

  if (win.__FMS_GAS_BRIDGE_INSTALLED__) return;

  // Only install shim when running outside native Google Apps Script HtmlService
  if (!win.google?.script?.run) {
    win.google = win.google || {};
    win.google.script = win.google.script || {};
    win.google.script.run = createRunnerProxy();
  }

  // Intercept legacy /api/gemini/ocr-meter -> forward to Code.gs ocrMeterWithGemini RPC
  const nativeFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (urlStr === '/api/gemini/ocr-meter' || urlStr.endsWith('/api/gemini/ocr-meter')) {
      try {
        const bodyObj = init?.body ? JSON.parse(String(init.body)) : {};
        const ocrRes = await callGas('ocrMeterWithGemini', bodyObj);
        return new Response(JSON.stringify(ocrRes), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      } catch (err) {
        return new Response(
          JSON.stringify({
            success: false,
            error: err instanceof Error ? err.message : String(err),
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }
        );
      }
    }
    return nativeFetch(input, init);
  };

  win.__FMS_GAS_BRIDGE_INSTALLED__ = true;
}

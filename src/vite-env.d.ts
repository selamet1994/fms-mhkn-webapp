/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_GAS_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

// Diisi vite.config.ts: path legacy app.js ber-hash saat build,
// './legacy/app.js' saat dev.
declare const __LEGACY_APP_JS__: string;

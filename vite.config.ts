import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Tahap 1 optimasi: legacy app.js/app.css diberi nama ber-hash dari isinya
// (mis. legacy/app.1a2b3c4d.js) supaya service worker bisa cache-first dengan
// aman — nama berubah hanya bila isi berubah. Menggantikan query string versi
// manual (?v=...) yang harus diubah di dua tempat dan rawan terlupa.
function legacyHash(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 8);
}

const legacyJsHash = legacyHash(resolve('public/legacy/app.js'));
const legacyCssHash = legacyHash(resolve('public/legacy/app.css'));
const legacyJsName = `app.${legacyJsHash}.js`;
const legacyCssName = `app.${legacyCssHash}.css`;

function legacyHashedAssets(): Plugin {
  let outDir = 'dist';
  return {
    name: 'legacy-hashed-assets',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    transformIndexHtml(html) {
      return html
        .replace(/\.\/legacy\/app\.css(\?[^"']*)?/, `./legacy/${legacyCssName}`)
        .replace(
          '</head>',
          `    <link rel="preload" as="script" href="./legacy/${legacyJsName}" />\n  </head>`,
        );
    },
    closeBundle() {
      const legacyOut = join(outDir, 'legacy');
      copyFileSync(resolve('public/legacy/app.js'), join(legacyOut, legacyJsName));
      copyFileSync(resolve('public/legacy/app.css'), join(legacyOut, legacyCssName));
      // Hapus salinan tanpa hash dari public/ agar hanya ada satu versi di deploy.
      rmSync(join(legacyOut, 'app.js'), { force: true });
      rmSync(join(legacyOut, 'app.css'), { force: true });

      // Arahkan precache service worker ke nama ber-hash.
      const swPath = join(outDir, 'sw.js');
      if (existsSync(swPath)) {
        const sw = readFileSync(swPath, 'utf8')
          .replaceAll('./legacy/app.js', `./legacy/${legacyJsName}`)
          .replaceAll('./legacy/app.css', `./legacy/${legacyCssName}`);
        writeFileSync(swPath, sw);
      }
    },
  };
}

// Base path './' agar berjalan mulus di GitHub Pages (baik repo subpath maupun custom domain)
export default defineConfig(({ command }) => ({
  base: './',
  plugins: [react(), legacyHashedAssets()],
  define: {
    // Saat dev (vite serve) file ber-hash tidak ada; pakai nama asli dari public/.
    __LEGACY_APP_JS__: JSON.stringify(
      command === 'build' ? `./legacy/${legacyJsName}` : './legacy/app.js',
    ),
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
}));

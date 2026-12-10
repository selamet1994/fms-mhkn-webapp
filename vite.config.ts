import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Base path './' agar berjalan mulus di GitHub Pages (baik repo subpath maupun custom domain)
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});

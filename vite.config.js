import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Note:
// - We keep this config simple so Vite copies everything under `public/` to `dist/` as static assets
//   (background.js, bridge.js, offscreen.html).
// - The content script build remains handled by `vite.content.config.js` (IIFE format),
//   and our package scripts run both builds.

export default defineConfig({
  plugins: [react()],
  define: {
    'process.env.NODE_ENV': '"production"',
    'process.env': '{}',
    global: 'window',
  },
  server: {
    port: 3000,
    open: '/editor/index.html',
  },
  build: {
    outDir: 'dist',
    emptyOutDir: false,
  },
});

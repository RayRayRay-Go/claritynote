import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  define: {
    'process.env.NODE_ENV': '"production"',
    'process.env': '{}',
    global: 'window',
  },
  plugins: [react()],
  build: {
    emptyOutDir: false,
    outDir: 'dist',
    lib: {
      entry: 'src/extension/content.jsx',
      formats: ['iife'],
      name: 'content',
      fileName: () => 'content.js',
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
});

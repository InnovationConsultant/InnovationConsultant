import { defineConfig } from 'vite';

// One JS bundle plus one CSS file. The PDF code is split out and lazy-loaded on Download;
// jsPDF itself is fetched from the CDN (with SRI) at that point.
export default defineConfig({
  base: './',
  build: {
    target: 'es2019',
    cssCodeSplit: false,
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        entryFileNames: 'ric-calculator.js',
        chunkFileNames: 'ric-[name].js',
        assetFileNames: 'ric-calculator[extname]',
      },
    },
  },
  test: { include: ['tests/**/*.test.ts'] },
} as any);

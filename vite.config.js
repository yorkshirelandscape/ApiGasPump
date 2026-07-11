import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vite';
import { viteStaticCopy } from 'vite-plugin-static-copy';

import viteExposeGasFunctions from './vite-plugins/gas-expose.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const targets = [
  { src: 'appsscript.json', dest: '.', rename: { stripBase: true } },
  // HtmlService requires sidebar templates as standalone .html files at
  // the dist root (referenced by basename), not bundled into code.js.
  { src: 'src/sidebar/connections.html', dest: '.', rename: { stripBase: true } },
  { src: 'src/sidebar/queries.html', dest: '.', rename: { stripBase: true } },
];

export default defineConfig(() => ({
  plugins: [viteExposeGasFunctions(), viteStaticCopy({ targets })],
  resolve: {
    alias: {
      '@': resolve(__dirname, './src'),
    },
  },
  build: {
    target: 'es2020',
    // Deployed code runs server-side in Apps Script and is viewed
    // directly in the online editor / Stackdriver logs - no source
    // maps to unminify a stack trace, so minifying only makes
    // debugging harder for zero real benefit (no network download to
    // shrink, nowhere near Apps Script's size quota).
    minify: false,
    outDir: resolve(__dirname, 'dist'),
    emptyOutDir: true,
    lib: {
      entry: resolve(__dirname, 'src/index.js'),
      name: 'app',
      formats: ['iife'],
    },
    rollupOptions: {
      output: {
        entryFileNames: 'code.js',
      },
    },
  },
}));

/**
 * Library build for the npm package `dental-cbct-viewer`.
 *
 * Two ESM entries — `.` (the React component) and `./core` (React-free
 * functions/types). React/React-DOM and the heavy imaging libs (Cornerstone,
 * vtk.js, jsPDF, dicom-parser) stay EXTERNAL — the consumer installs them
 * (peer/deps) so there is a single Cornerstone instance and a small bundle.
 * The DICOM decode worker and its WASM codecs are bundled into self-contained
 * worker/asset chunks so the published package needs no extra wiring.
 */

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import dts from 'vite-plugin-dts';
import path from 'path';
import { fileURLToPath } from 'url';

// ESM config: no CommonJS __dirname (Vite's native config loader rejects it).
const root = path.dirname(fileURLToPath(import.meta.url));

// Bare imports that must NOT be bundled (resolved from the consumer's deps).
const externalRe: RegExp[] = [
  /^react($|\/)/,
  /^react-dom($|\/)/,
  /^@cornerstonejs\//,
  // One shared copy with @cornerstonejs/metadata (see src/core/dicomCharset.ts).
  /^@dcmjs-org\//,
  /^@kitware\/vtk\.js($|\/)/,
  /^jspdf($|\/)/,
  /^dicom-parser($|\/)/,
];

export default defineConfig({
  plugins: [
    react(),
    dts({ entryRoot: 'src', include: ['src'], outDir: 'dist', insertTypesEntry: true }),
  ],
  resolve: {
    alias: { '@': path.resolve(root, './src') },
  },
  worker: {
    format: 'es',
    rolldownOptions: { external: ['@icr/polyseg-wasm'] },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // Do not copy public/ (the ~16 MB demo sample + hero icon) into the package.
    copyPublicDir: false,
    target: 'es2020',
    sourcemap: true,
    lib: {
      entry: {
        index: path.resolve(root, 'src/index.ts'),
        core: path.resolve(root, 'src/core.ts'),
      },
      formats: ['es'],
    },
    rolldownOptions: {
      external: (id) => externalRe.some((re) => re.test(id)),
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: 'chunks/[name]-[hash].js',
        assetFileNames: (info) =>
          (info.name ?? '').endsWith('.css') ? 'style.css' : 'assets/[name]-[hash][extname]',
      },
    },
  },
});

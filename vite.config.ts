import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from 'url';

// ESM config: no CommonJS __dirname (Vite's native config loader rejects it).
const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(root, './src'),
    },
  },
  server: {
    port: 3340,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
  preview: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
  worker: {
    format: 'es',
    rolldownOptions: {
      // Optional Cornerstone Tools peer dep (polymorphic segmentation) — not
      // installed and not used by this app, but its polySeg worker imports it
      external: ['@icr/polyseg-wasm'],
    },
  },
  build: {
    // The demo/dev app builds here; the npm library build (vite.lib.config.ts)
    // owns dist/ exclusively so the published package never includes the demo
    // sample or index.html.
    outDir: 'demo-dist',
    rolldownOptions: {
      external: ['@icr/polyseg-wasm'],
      output: {
        // Split the heavy imaging/render/report vendors into their own chunks so
        // they load in parallel and stay cached across app-code changes, instead
        // of one ~2.8 MB monolith. (The npm library build externalises these, so
        // this only shapes the demo/deployed app bundle.)
        //
        // A Rolldown group also captures the dependencies of the modules it
        // matches, and the group with the higher priority wins a shared module.
        // So the small groups that others depend on must rank highest:
        // - Vite's runtime helpers (the dynamic-import preload helper) are
        //   shared by the entry AND every lazy chunk. Captured by the
        //   cornerstone group they made the entry import that chunk
        //   statically, so the landing page preloaded ~1.8 MB of imaging code.
        // - vtk.js (and gl-matrix) is imported by Cornerstone; ranked below it,
        //   it would be folded into the cornerstone chunk.
        codeSplitting: {
          groups: [
            { name: 'vite-runtime', priority: 50, test: /vite\/(preload-helper|modulepreload-polyfill|dynamic-import-helper)|commonjsHelpers/ },
            { name: 'react', priority: 40, test: /node_modules\/(react|react-dom|scheduler)\// },
            { name: 'vtk', priority: 30, test: /node_modules\/(@kitware\/vtk\.js|gl-matrix)\// },
            { name: 'pdf', priority: 20, test: /node_modules\/(jspdf|html2canvas)/ },
            { name: 'cornerstone', priority: 10, test: /node_modules\/(@cornerstonejs|dicom-parser)/ },
          ],
        },
      },
    },
  },
  optimizeDeps: {
    include: [
      '@cornerstonejs/core',
      '@cornerstonejs/tools',
      '@cornerstonejs/dicom-image-loader',
      '@cornerstonejs/metadata',
      // Optimised in the same pass as @cornerstonejs/metadata so both share
      // one copy: src/core/dicomCharset.ts registers into its module state.
      '@dcmjs-org/core',
      'dicom-parser',
      // Pulled in lazily by the dicom-image-loader's worker bridge. Without it
      // a cold dev server discovers it on the first scan load, re-optimizes
      // and reloads the page mid-load (the first e2e test then fails).
      'comlink',
      // The WASM codec loaders are CommonJS. The decode worker imports them
      // lazily for compressed series (JPEG-LS, JPEG 2000, HTJ2K, JPEG 8-bit);
      // unoptimised, a module worker cannot import them and such a series
      // fails to load in the dev server (the production build bundles them).
      '@cornerstonejs/codec-charls/decodewasmjs',
      '@cornerstonejs/codec-openjpeg/decodewasmjs',
      '@cornerstonejs/codec-openjph/wasmjs',
      '@cornerstonejs/codec-libjpeg-turbo-8bit/decodewasmjs',
    ],
  },
});

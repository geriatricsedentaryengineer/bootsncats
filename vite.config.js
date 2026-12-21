import { defineConfig } from 'vite';

// Asset base path.
//  - Local dev / `npm run build`: './' (relative), so `dist/` works from any folder.
//  - GitHub Pages project site (https://<user>.github.io/<repo>/): build with
//    `npm run build:pages` (or `vite build --base=/<repo>/`); the deploy workflow
//    passes the repository name automatically, so renaming the repo still works.
export default defineConfig({
  base: './',
  server: {
    port: 3000,
    host: '0.0.0.0',
    // HMR is disabled in AI Studio via DISABLE_HMR env var.
    hmr: process.env.DISABLE_HMR !== 'true',
    watch: process.env.DISABLE_HMR === 'true' ? null : {},
  },
  preview: {
    port: 4173,
    host: '0.0.0.0',
  },
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
  },
});

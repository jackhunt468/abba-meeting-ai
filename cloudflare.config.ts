import { defineConfig } from 'cf/config';

// Konfigurasi deploy Cloudflare untuk aplikasi SPA (Vite -> dist).
// File ini menggantikan wrangler.jsonc/wrangler.toml yang tidak lagi dibaca
// oleh Cloudflare Vite plugin / cf.
export default defineConfig({
  worker: {
    name: 'abba-meeting-ai',
    compatibilityDate: '2026-12-10',
    assets: {
      notFoundHandling: 'single-page-application',
    },
  },
});

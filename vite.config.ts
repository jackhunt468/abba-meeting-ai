import { cloudflare } from '@cloudflare/vite-plugin'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
// cloudflare() diperlukan agar build menghasilkan Build Output Cloudflare
// (.cloudflare/output) dan konfigurasi dibaca dari cloudflare.config.ts.
export default defineConfig({
  plugins: [react(), cloudflare()],
})

import { cloudflare } from '@cloudflare/vite-plugin'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
// cloudflare() diperlukan agar build menghasilkan Build Output Cloudflare
// (.cloudflare/output) dan konfigurasi dibaca dari cloudflare.config.ts.
export default defineConfig({
  plugins: [react(), cloudflare()],
  // Penanda versi/build pendek yang ditampilkan di UI agar mudah
  // memastikan perangkat membuka build terbaru (mis. "v2026.12.11-1430").
  define: {
    __APP_VERSION__: JSON.stringify(
      'v' + new Date().toISOString().slice(0, 10) + '-' + new Date().toISOString().slice(11, 16).replace(':', '')
    )
  }
})

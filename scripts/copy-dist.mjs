// Menyalin hasil build SPA dari Build Output Cloudflare ke `dist`.
// Cloudflare Vite plugin v2 hanya menulis ke `.cloudflare/output`, sedangkan
// Capacitor (`webDir: 'dist'`) dan tooling lain masih memakai `dist`.
import { cp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

const source = path.join('.cloudflare', 'output', 'v1', 'workers', 'default', 'assets');
const target = 'dist';

if (!existsSync(source)) {
  console.error(`[copy-dist] Folder build Cloudflare tidak ditemukan: ${source}`);
  process.exit(1);
}

await rm(target, { recursive: true, force: true });
await cp(source, target, { recursive: true });
console.log(`[copy-dist] ${source} -> ${target}`);

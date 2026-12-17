import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env ?? {};

// Fallback kredensial Supabase lintas perangkat agar aplikasi otomatis terhubung
// ke database cloud yang sama tanpa setup ulang manual di perangkat baru.
const FALLBACK_SUPABASE_URL = 'https://inllfxmehroccalacuxjs.supabase.co';
const FALLBACK_SUPABASE_KEY = 'sb_publishable_09ye48jmjZRy6LOYjbkG7Q_0J4GG3hu';

const rawEnvUrl = (env.VITE_SUPABASE_URL ?? '').trim();
const rawEnvKey = (env.VITE_SUPABASE_PUBLISHABLE_KEY ?? env.VITE_SUPABASE_ANON_KEY ?? '').trim();

/** URL env hanya dipakai jika benar-benar http(s) dan punya hostname. */
const isValidSupabaseUrl = (value: string): boolean => {
  if (!/^https?:\/\//i.test(value)) return false;
  try {
    const parsed = new URL(value);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && Boolean(parsed.hostname);
  } catch {
    return false;
  }
};

export type SupabaseCredentialsSource = 'env' | 'fallback';

// Prioritas: VITE_SUPABASE_URL valid -> fallback. URL env yang kosong atau
// rusak tidak pernah dipakai apa adanya agar aplikasi tidak gagal total.
export const supabaseUrlSource: SupabaseCredentialsSource =
  isValidSupabaseUrl(rawEnvUrl) ? 'env' : 'fallback';
export const supabaseKeySource: SupabaseCredentialsSource =
  rawEnvKey ? 'env' : 'fallback';

export const supabaseUrl: string = supabaseUrlSource === 'env' ? rawEnvUrl : FALLBACK_SUPABASE_URL;
export const supabasePublishableKey: string = supabaseKeySource === 'env' ? rawEnvKey : FALLBACK_SUPABASE_KEY;

export const supabaseHost = (() => {
  try { return new URL(supabaseUrl).host; } catch { return supabaseUrl; }
})();

export const isSupabaseConfigured = Boolean(
  supabaseUrl && supabasePublishableKey && isValidSupabaseUrl(supabaseUrl)
);

/** Peringatan konfigurasi yang perlu ditampilkan jelas di Panel Log Error. */
export const getSupabaseConfigWarnings = (): string[] => {
  const warnings: string[] = [];
  if (rawEnvUrl && !isValidSupabaseUrl(rawEnvUrl)) {
    warnings.push('VITE_SUPABASE_URL tidak valid; aplikasi memakai URL fallback (host=' + supabaseHost + '). '
      + 'Perbaiki nilainya (harus diawali https://) di .env.local lalu build ulang.');
  } else if (supabaseUrlSource === 'fallback') {
    warnings.push('VITE_SUPABASE_URL kosong saat build; aplikasi memakai URL fallback (host=' + supabaseHost + '). '
      + 'Isi VITE_SUPABASE_URL valid di .env.local lalu build ulang.');
  }
  if (supabaseKeySource === 'fallback') {
    warnings.push('VITE_SUPABASE_PUBLISHABLE_KEY kosong saat build; aplikasi memakai anon key fallback.');
  }
  return warnings;
};

/** Ringkasan konfigurasi Supabase tanpa membocorkan kunci, untuk diagnostik. */
export const describeSupabaseConfig = (): string => {
  const urlState = !isSupabaseConfigured
    ? 'tidak valid'
    : supabaseUrlSource === 'env'
      ? 'env (host=' + supabaseHost + ')'
      : 'fallback (host=' + supabaseHost + ')'
        + (rawEnvUrl ? ' [VITE_SUPABASE_URL tidak valid]' : ' [VITE_SUPABASE_URL kosong saat build]');
  const keyState = supabaseKeySource === 'env' ? 'env' : 'fallback';
  return 'URL Supabase: ' + urlState + ' · anon key: ' + keyState;
};

const clients = new Map<string, SupabaseClient>();

/**
 * Klien Supabase per namespace sesi. Namespace dikirim sebagai header
 * `x-abba-namespace` agar policy RLS dapat mengisolasi data antar token.
 */
export const getSupabaseClient = (namespace?: string): SupabaseClient | null => {
  if (!isSupabaseConfigured) return null;
  const cacheKey = namespace ?? '__public__';
  const cached = clients.get(cacheKey);
  if (cached) return cached;
  const client = createClient(supabaseUrl, supabasePublishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: namespace
      ? { headers: { 'x-abba-namespace': namespace } }
      : undefined
  });
  clients.set(cacheKey, client);
  return client;
};

/** Klien tanpa namespace: hanya dipakai untuk RPC viewer (security definer). */
export const supabase = getSupabaseClient();

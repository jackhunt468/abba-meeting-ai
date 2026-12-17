import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env ?? {};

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

export type SupabaseCredentialsSource = 'env' | 'none';

// Tidak ada fallback: jika env kosong/tidak valid, Supabase dianggap tidak
// dikonfigurasi agar aplikasi tidak mencoba fetch ke URL yang tidak dapat dijangkau.
export const supabaseUrlSource: SupabaseCredentialsSource =
  isValidSupabaseUrl(rawEnvUrl) ? 'env' : 'none';
export const supabaseKeySource: SupabaseCredentialsSource =
  rawEnvKey ? 'env' : 'none';

export const supabaseUrl: string = supabaseUrlSource === 'env' ? rawEnvUrl : '';
export const supabasePublishableKey: string = supabaseKeySource === 'env' ? rawEnvKey : '';

export const supabaseEnvIsEmpty = !rawEnvUrl && !rawEnvKey;

export const supabaseHost = (() => {
  if (!supabaseUrl) return 'lokal';
  try { return new URL(supabaseUrl).host; } catch { return supabaseUrl; }
})();

export const isSupabaseConfigured = Boolean(
  supabaseUrl && supabasePublishableKey && isValidSupabaseUrl(supabaseUrl)
);

/** Peringatan konfigurasi yang perlu ditampilkan jelas di Panel Log Error. */
export const getSupabaseConfigWarnings = (): string[] => {
  const warnings: string[] = [];
  if (rawEnvUrl && !isValidSupabaseUrl(rawEnvUrl)) {
    warnings.push('VITE_SUPABASE_URL tidak valid; cloud sync nonaktif. Perbaiki nilainya (harus diawali https://) di .env.local lalu build ulang.');
  } else if (supabaseUrlSource === 'none') {
    warnings.push('VITE_SUPABASE_URL kosong saat build; cloud sync nonaktif (mode lokal). Isi VITE_SUPABASE_URL valid di .env.local lalu build ulang jika ingin sync.');
  }
  if (supabaseKeySource === 'none') {
    warnings.push('VITE_SUPABASE_PUBLISHABLE_KEY kosong saat build; cloud sync nonaktif.');
  }
  return warnings;
};

/** Ringkasan konfigurasi Supabase tanpa membocorkan kunci, untuk diagnostik. */
export const describeSupabaseConfig = (): string => {
  const urlState = !isSupabaseConfigured
    ? 'tidak dikonfigurasi (mode lokal)'
    : 'env (host=' + supabaseHost + ')';
  const keyState = supabaseKeySource === 'env' ? 'env' : 'none';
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

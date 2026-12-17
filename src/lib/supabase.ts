import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env ?? {};

// Fallback kredensial Supabase lintas perangkat agar aplikasi otomatis terhubung
// ke database cloud yang sama tanpa setup ulang manual di perangkat baru.
const FALLBACK_SUPABASE_URL = 'https://inllfxmehroccalacuxjs.supabase.co';
const FALLBACK_SUPABASE_KEY = 'sb_publishable_09ye48jmjZRy6LOYjbkG7Q_0J4GG3hu';

export const supabaseUrl = (
  (env.VITE_SUPABASE_URL ?? '').trim() || FALLBACK_SUPABASE_URL
).trim();
export const supabasePublishableKey = (
  (env.VITE_SUPABASE_PUBLISHABLE_KEY ?? env.VITE_SUPABASE_ANON_KEY ?? '').trim() || FALLBACK_SUPABASE_KEY
).trim();

export const isSupabaseConfigured = Boolean(
  supabaseUrl && supabasePublishableKey && /^https?:\/\//i.test(supabaseUrl)
);

/** Ringkasan konfigurasi Supabase tanpa membocorkan kunci, untuk diagnostik. */
export const describeSupabaseConfig = (): string => {
  const envUrl = (env.VITE_SUPABASE_URL ?? '').trim();
  const envKey = (env.VITE_SUPABASE_PUBLISHABLE_KEY ?? env.VITE_SUPABASE_ANON_KEY ?? '').trim();
  const urlValid = /^https?:\/\//i.test(supabaseUrl);
  let host = supabaseUrl;
  if (urlValid) {
    try { host = new URL(supabaseUrl).host; } catch { host = supabaseUrl; }
  }
  const urlState = !urlValid
    ? 'tidak valid'
    : envUrl ? 'terkonfigurasi (env, host=' + host + ')' : 'terkonfigurasi (fallback, host=' + host + ')';
  const keyState = envKey ? 'tersedia (env)' : supabasePublishableKey ? 'tersedia (fallback)' : 'tidak ada';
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
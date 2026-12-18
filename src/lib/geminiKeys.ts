// Pengelolaan daftar Gemini API Key per perangkat (localStorage) plus
// ekspor/impor token & sinkron cloud opsional saat Cloud Sync aktif.
// Key disimpan terenkripsi ringan agar tidak tampak polos di storage.
import { getSupabaseClient, isSupabaseConfigured } from './supabase';

export type GeminiKeyTestStatus = 'untested' | 'ok' | 'quota' | 'invalid' | 'error';

export interface GeminiKeyEntry {
  id: string;
  label: string;
  key: string;
  createdAt: number;
  lastTestedAt?: number;
  lastTestStatus?: GeminiKeyTestStatus;
  lastTestMessage?: string;
}

export interface GeminiKeyTestResult {
  status: 'ok' | 'quota' | 'invalid' | 'error';
  message: string;
}

const STORAGE_PREFIX = 'abba_gemini_keys_v1_';
const ACTIVE_PREFIX = 'abba_gemini_active_key_';

const encodeValue = (value: string): string => {
  if (!value) return '';
  const bytes = new TextEncoder().encode(value);
  let xor = '';
  for (let index = 0; index < bytes.length; index += 1) {
    xor += String.fromCharCode(bytes[index] ^ ((index * 31 + 7) & 255));
  }
  return btoa(xor);
};

const decodeValue = (value: string): string => {
  if (!value) return '';
  try {
    const decoded = atob(value);
    const bytes = new Uint8Array(decoded.length);
    for (let index = 0; index < decoded.length; index += 1) {
      bytes[index] = decoded.charCodeAt(index) ^ ((index * 31 + 7) & 255);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return '';
  }
};

const storageKey = (namespace: string) => STORAGE_PREFIX + namespace;
const activeStorageKey = (namespace: string) => ACTIVE_PREFIX + namespace;

export const maskGeminiKey = (key: string): string => {
  const clean = (key || '').trim();
  if (clean.length <= 10) return clean ? '••••••••' : '';
  return clean.slice(0, 6) + '••••' + clean.slice(-4);
};

export const loadGeminiKeys = (
  namespace: string,
  legacyKey = ''
): { entries: GeminiKeyEntry[]; activeId: string } => {
  const result: { entries: GeminiKeyEntry[]; activeId: string } = { entries: [], activeId: '' };
  if (typeof localStorage === 'undefined') return result;
  try {
    const raw = localStorage.getItem(storageKey(namespace));
    if (raw) {
      const parsed = JSON.parse(raw) as { entries?: unknown; activeId?: unknown };
      const entries = Array.isArray(parsed?.entries)
        ? parsed.entries
            .map((item) => {
              if (!item || typeof item !== 'object') return null;
              const record = item as Partial<GeminiKeyEntry> & { encodedKey?: string };
              const key = typeof record.key === 'string'
                ? record.key
                : typeof record.encodedKey === 'string'
                  ? decodeValue(record.encodedKey)
                  : '';
              if (typeof record.id !== 'string' || !key) return null;
              return {
                id: record.id,
                label: typeof record.label === 'string' && record.label.trim() ? record.label : 'API Key',
                key,
                createdAt: typeof record.createdAt === 'number' ? record.createdAt : Date.now(),
                lastTestedAt: typeof record.lastTestedAt === 'number' ? record.lastTestedAt : undefined,
                lastTestStatus: typeof record.lastTestStatus === 'string' ? (record.lastTestStatus as GeminiKeyTestStatus) : undefined,
                lastTestMessage: typeof record.lastTestMessage === 'string' ? record.lastTestMessage : undefined
              } as GeminiKeyEntry;
            })
            .filter((item): item is GeminiKeyEntry => item !== null)
        : [];
      result.entries = entries;
      result.activeId = typeof parsed?.activeId === 'string' ? parsed.activeId : '';
      if (result.activeId && !entries.some((entry) => entry.id === result.activeId)) result.activeId = '';
      return result;
    }
  } catch {
    // Abaikan data rusak; coba migrasi key lama di bawah.
  }

  // Migrasi key tunggal lama ke daftar baru.
  const legacy = (legacyKey || '').trim();
  if (legacy) {
    const entry: GeminiKeyEntry = {
      id: crypto.randomUUID(),
      label: 'API Key Utama',
      key: legacy,
      createdAt: Date.now(),
      lastTestStatus: 'untested'
    };
    result.entries = [entry];
    result.activeId = entry.id;
    try {
      saveGeminiKeys(namespace, result.entries, result.activeId);
    } catch {
      // Penyimpanan gagal tidak boleh memblokir penggunaan key.
    }
  }
  return result;
};

export const saveGeminiKeys = (namespace: string, entries: GeminiKeyEntry[], activeId: string): void => {
  if (typeof localStorage === 'undefined') return;
  const payload = {
    entries: entries.map((entry) => ({
      id: entry.id,
      label: entry.label,
      encodedKey: encodeValue(entry.key),
      createdAt: entry.createdAt,
      lastTestedAt: entry.lastTestedAt,
      lastTestStatus: entry.lastTestStatus,
      lastTestMessage: entry.lastTestMessage
    })),
    activeId
  };
  localStorage.setItem(storageKey(namespace), JSON.stringify(payload));
  localStorage.setItem(activeStorageKey(namespace), activeId);
};

// ---------------------------------------------------------------------------
// Ekspor / impor token konfigurasi API key (pindah desktop -> Android sekali tempel).
// ---------------------------------------------------------------------------
const KEY_TOKEN_PREFIX = 'ABBA-KEYS-1.';
const CLOUD_SETTINGS_TABLE = 'app_settings';
const CLOUD_KEYS_SETTING = 'gemini_keys';

export interface GeminiKeyTransferPayload {
  entries: GeminiKeyEntry[];
  activeKey: string;
}

interface RawTransferPayload {
  v?: unknown;
  entries?: unknown;
  activeKey?: unknown;
}

const VALID_GEMINI_KEY_STATUSES = new Set<GeminiKeyTestStatus>(['untested', 'ok', 'quota', 'invalid', 'error']);

const parseTransferPayload = (value: string): GeminiKeyTransferPayload | null => {
  try {
    const parsed = JSON.parse(value) as RawTransferPayload;
    const list = Array.isArray(parsed?.entries) ? parsed.entries : [];
    const entries: GeminiKeyEntry[] = [];
    const seenKeys = new Set<string>();
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const record = item as {
        label?: unknown;
        key?: unknown;
        createdAt?: unknown;
        lastTestedAt?: unknown;
        lastTestStatus?: unknown;
        lastTestMessage?: unknown;
      };
      const key = typeof record.key === 'string' ? record.key.trim() : '';
      if (!key || seenKeys.has(key)) continue;
      seenKeys.add(key);
      const status = typeof record.lastTestStatus === 'string'
        && VALID_GEMINI_KEY_STATUSES.has(record.lastTestStatus as GeminiKeyTestStatus)
        ? (record.lastTestStatus as GeminiKeyTestStatus)
        : 'untested';
      entries.push({
        id: crypto.randomUUID(),
        label: typeof record.label === 'string' && record.label.trim() ? record.label.trim() : 'API Key',
        key,
        createdAt: typeof record.createdAt === 'number' && Number.isFinite(record.createdAt)
          ? record.createdAt
          : Date.now(),
        lastTestedAt: typeof record.lastTestedAt === 'number' && Number.isFinite(record.lastTestedAt)
          ? record.lastTestedAt
          : undefined,
        lastTestStatus: status,
        lastTestMessage: typeof record.lastTestMessage === 'string' ? record.lastTestMessage : undefined
      });
    }
    if (!entries.length) return null;
    const activeKey = typeof parsed?.activeKey === 'string' ? parsed.activeKey.trim() : '';
    return { entries, activeKey };
  } catch {
    return null;
  }
};

export const exportGeminiKeysToken = (entries: GeminiKeyEntry[], activeId: string): string => {
  const activeKey = entries.find((entry) => entry.id === activeId)?.key ?? '';
  const payload = JSON.stringify({
    v: 2,
    entries: entries.map((entry) => ({
      label: entry.label,
      key: entry.key,
      createdAt: entry.createdAt,
      lastTestedAt: entry.lastTestedAt,
      lastTestStatus: entry.lastTestStatus,
      lastTestMessage: entry.lastTestMessage
    })),
    activeKey
  });
  return KEY_TOKEN_PREFIX + encodeValue(payload);
};


export const importGeminiKeysToken = (token: string): GeminiKeyTransferPayload | null => {
  const clean = (token || '').trim();
  if (!clean) return null;
  if (clean.startsWith(KEY_TOKEN_PREFIX)) {
    return parseTransferPayload(decodeValue(clean.slice(KEY_TOKEN_PREFIX.length)));
  }
  // Terima juga token mentah (tanpa prefix) agar tempelan tetap berhasil.
  const decoded = decodeValue(clean);
  return decoded ? parseTransferPayload(decoded) : null;
};


// ---------------------------------------------------------------------------
// Sinkron cloud daftar key (opsional, hanya saat Cloud Sync / Supabase aktif).
// Nilai disimpan terenkode di tabel app_settings per namespace token.
// ---------------------------------------------------------------------------
export interface GeminiKeyCloudResult {
  ok: boolean;
  skipped?: boolean;
  message?: string;
}

export const pushGeminiKeysToCloud = async (
  namespace: string,
  entries: GeminiKeyEntry[],
  activeId: string
): Promise<GeminiKeyCloudResult> => {
  if (!isSupabaseConfigured || !namespace) {
    return { ok: false, skipped: true, message: 'Cloud Sync belum aktif.' };
  }
  const client = getSupabaseClient(namespace);
  if (!client) return { ok: false, skipped: true, message: 'Klien Supabase tidak tersedia.' };
  const activeKey = entries.find((entry) => entry.id === activeId)?.key ?? '';
  const value = encodeValue(JSON.stringify({
    v: 2,
    entries: entries.map((entry) => ({
      label: entry.label,
      key: entry.key,
      createdAt: entry.createdAt,
      lastTestedAt: entry.lastTestedAt,
      lastTestStatus: entry.lastTestStatus,
      lastTestMessage: entry.lastTestMessage
    })),
    activeKey
  }));
  try {
    const { error } = await client.from(CLOUD_SETTINGS_TABLE).upsert({
      namespace,
      key: CLOUD_KEYS_SETTING,
      value,
      updated_at: new Date().toISOString()
    }, { onConflict: 'namespace,key' });
    if (error) return { ok: false, message: error.message };
    return { ok: true };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : 'kesalahan jaringan' };
  }
};

export const pullGeminiKeysFromCloud = async (namespace: string): Promise<GeminiKeyTransferPayload | null> => {
  if (!isSupabaseConfigured || !namespace) return null;
  const client = getSupabaseClient(namespace);
  if (!client) return null;
  try {
    const { data, error } = await client.from(CLOUD_SETTINGS_TABLE)
      .select('value')
      .eq('namespace', namespace)
      .eq('key', CLOUD_KEYS_SETTING)
      .maybeSingle();
    if (error || !data || typeof (data as { value?: unknown }).value !== 'string') return null;
    return parseTransferPayload(decodeValue((data as { value: string }).value));
  } catch {
    return null;
  }
};

export const testGeminiApiKey = async (key: string): Promise<GeminiKeyTestResult> => {
  const clean = (key || '').trim();
  if (!clean) {
    return { status: 'invalid', message: 'API Key kosong. Tempel key terlebih dahulu.' };
  }
  const url = 'https://generativelanguage.googleapis.com/v1beta/models?key=' + encodeURIComponent(clean);
  try {
    const response = await fetch(url, { method: 'GET' });
    if (response.ok) {
      return { status: 'ok', message: 'API Key aktif dan dapat dipakai.' };
    }
    const body = await response.text();
    if (response.status === 429) {
      return { status: 'quota', message: 'API Key ini sedang dibatasi kuota (HTTP 429). Sistem akan mencoba key cadangan.' };
    }
    if (response.status === 400 || response.status === 401 || response.status === 403) {
      return { status: 'invalid', message: 'API Key ditolak. Periksa kembali key di Pengaturan.' };
    }
    return { status: 'error', message: 'Gemini gagal diuji (HTTP ' + response.status + '): ' + body.slice(0, 120) };
  } catch (error) {
    return {
      status: 'error',
      message: 'Koneksi ke Gemini gagal: ' + (error instanceof Error ? error.message : 'kesalahan jaringan')
    };
  }
};

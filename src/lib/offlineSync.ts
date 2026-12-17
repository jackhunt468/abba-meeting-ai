import { describeSupabaseConfig, getSupabaseClient, isSupabaseConfigured, supabaseHost } from './supabase';

export const OFFLINE_SYNC_QUEUE_STORAGE = 'abba_offline_sync_queue';
export const OFFLINE_SYNC_ERROR_STORAGE = 'abba_offline_sync_error';
export const SYNC_QUEUE_EVENT = 'abba-sync-queue';
export const SYNC_ERROR_EVENT = 'abba-sync-error';

const MAX_QUEUE_ENTRIES = 200;
const MAX_SYNC_ATTEMPTS = 3;
const MEETINGS_TABLE = 'meetings';
// Backoff untuk kegagalan jaringan (mis. TypeError: Failed to fetch) supaya
// antrean tidak menembak Supabase berulang kali dengan jeda terlalu rapat.
const NETWORK_BACKOFF_BASE_MS = 30_000;
const NETWORK_BACKOFF_MAX_MS = 300_000;
let networkFailureCount = 0;
let retryNotBefore = 0;
let reportedNetworkMessage = '';

const isNetworkSyncError = (message: string): boolean =>
  /failed to fetch|networkerror|network request failed|load failed|fetch failed|econnrefused|enotfound|err_internet_disconnected|socket hang up/i.test(message);

const browserNetworkState = (): string => {
  if (typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean') return 'tidak diketahui';
  return navigator.onLine ? 'online' : 'offline';
};

// Ringkas pesan error menjadi satu baris: buang stack trace / baris teknis panjang.
const compactOneLine = (value: string, max = 240): string => {
  const line = (value || '').split(/\r?\n/).find((part) => part.trim()) ?? '';
  return line.trim().slice(0, max);
};

export const getSyncRetryDelayMs = (): number => Math.max(0, retryNotBefore - Date.now());

/** Izinkan percobaan segera (mis. saat koneksi online kembali atau coba ulang manual). */
export const resetSyncBackoff = () => {
  networkFailureCount = 0;
  retryNotBefore = 0;
  reportedNetworkMessage = '';
};

/**
 * Kolom yang benar-benar ada pada tabel `public.meetings` (lihat
 * supabase/schema.sql). Payload dibersihkan ke daftar ini supaya upsert tidak
 * pernah ditolak karena kolom asing yang membuat antrean menumpuk.
 */
const MEETING_UPSERT_COLUMNS = new Set([
  'id',
  'namespace',
  'title',
  'description',
  'meeting_date',
  'status',
  'transcript',
  'executive_summary',
  'key_points',
  'action_items',
  'speakers',
  'viewer_code',
  'audio_file_name',
  'audio_mime_type',
  'updated_at'
]);

export interface SyncErrorInfo {
  message: string;
  at: number;
  dropped: number;
  table?: string;
  operation?: string;
  attempts?: number;
  meetingId?: string;
}

/** Detail satu kegagalan sinkronisasi, dikirim ke Panel Log Error (modul Cloud Sync). */
export interface SyncFailureDetail {
  detail: string;
  table: string;
  operation: string;
  meetingId: string;
  attempts: number;
  dropped: boolean;
  at: number;
}

const readSyncError = (): SyncErrorInfo | null => {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(OFFLINE_SYNC_ERROR_STORAGE);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SyncErrorInfo>;
    if (!parsed || typeof parsed.message !== 'string') return null;
    return {
      message: parsed.message,
      at: typeof parsed.at === 'number' ? parsed.at : Date.now(),
      dropped: typeof parsed.dropped === 'number' ? parsed.dropped : 0,
      table: typeof parsed.table === 'string' ? parsed.table : undefined,
      operation: typeof parsed.operation === 'string' ? parsed.operation : undefined,
      attempts: typeof parsed.attempts === 'number' ? parsed.attempts : undefined,
      meetingId: typeof parsed.meetingId === 'string' ? parsed.meetingId : undefined
    };
  } catch {
    return null;
  }
};

const writeSyncError = (error: SyncErrorInfo | null) => {
  if (typeof localStorage === 'undefined') return;
  try {
    if (error) localStorage.setItem(OFFLINE_SYNC_ERROR_STORAGE, JSON.stringify(error));
    else localStorage.removeItem(OFFLINE_SYNC_ERROR_STORAGE);
  } catch (caught) {
    console.warn('Status error sinkronisasi gagal disimpan:', caught);
  }
};

/**
 * Laporkan kegagalan sinkronisasi ke pendengar (Panel Log Error modul
 * "Cloud Sync") dengan error asli: tabel, operasi, meetingId, percobaan,
 * dan status/code Supabase bila ada. Detail tetap disimpan agar badge
 * SYNC bisa menampilkannya setelah aplikasi dimuat ulang.
 */
const reportSyncFailure = (detail: SyncFailureDetail) => {
  writeSyncError({
    message: detail.detail,
    table: detail.table,
    operation: detail.operation,
    attempts: detail.attempts,
    meetingId: detail.meetingId,
    at: detail.at,
    dropped: readSyncError()?.dropped ?? 0
  });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<SyncFailureDetail>(SYNC_ERROR_EVENT, { detail }));
  }
};

/** Format satu kegagalan Supabase menjadi teks detail teknis yang utuh. */
const describeSupabaseFailure = (context: string, error: unknown): string => {
  if (error && typeof error === 'object') {
    const record = error as Record<string, unknown>;
    const parts = [context];
    const status = record.status ?? record.statusCode;
    if (typeof status === 'number' || (typeof status === 'string' && status)) parts.push('HTTP ' + String(status));
    const code = record.code;
    if (typeof code === 'string' && code) parts.push('code=' + code);
    const message = typeof record.message === 'string' && record.message
      ? record.message
      : error instanceof Error ? error.message : '';
    if (message) parts.push(compactOneLine(message));
    const hint = [record.details, record.hint].filter(
      (value): value is string => typeof value === 'string' && Boolean(value)
    );
    if (hint.length) parts.push(compactOneLine(hint.join(' · ')));
    if (parts.length > 1) return parts.join(' · ');
  }
  return context + ' · ' + compactOneLine(error instanceof Error ? error.message : String(error ?? 'tanpa detail'));
};

const isPermanentSyncError = (message: string): boolean =>
  /permission denied|violates row-level security|does not exist|invalid input|violates (?:unique|check|not-null|foreign-key) constraint|duplicate key|payload too large|request entity too large|invalid.*(?:payload|json)/i.test(message);

/** Reset hitungan percobaan seluruh antrean (tombol Coba Lagi di Panel Log). */
export const retrySyncQueue = () => {
  resetSyncBackoff();
  const reset = readQueue().map((entry) => ({ ...entry, attempts: 0 }));
  writeQueue(reset);
  return reset.length;
};

/** Buang seluruh antrean yang gagal (tombol Bersihkan Antrean di Panel Log). */
export const clearSyncQueue = (reason = 'dibersihkan pengguna dari Panel Log Error') => {
  resetSyncBackoff();
  const removed = readQueue().length;
  writeQueue([]);
  writeSyncError(removed > 0 ? { message: reason, at: Date.now(), dropped: removed } : null);
  return removed;
};

export const getSyncError = (): SyncErrorInfo | null => readSyncError();

export const clearSyncError = () => writeSyncError(null);

/** Pesan error terakhir yang bisa ditampilkan saat badge SYNC diklik. */
export const getSyncErrorDetail = (): string | null => {
  const error = readSyncError();
  if (!error) return null;
  const when = new Date(error.at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  const dropped = error.dropped > 0 ? ` • ${error.dropped} item tidak valid dibuang` : '';
  return `${error.message} (${when})${dropped}`;
};

const isUnknownColumnError = (message: string): boolean =>
  /could not find the '[^']+' column|column "?[\w]+"? (?:of relation "?\w+"? )?does not exist|schema cache/i.test(message);

const extractUnknownColumn = (message: string): string | null => {
  const match = message.match(/could not find the '([^']+)' column/i)
    ?? message.match(/column "?([\w]+)"? of relation/i)
    ?? message.match(/column "?([\w]+)"? does not exist/i);
  return match ? match[1] : null;
};

export interface SyncableMeeting {
  id: string;
  title: string;
  description?: string | null;
  meeting_date: string;
  status: string;
  transcript?: string;
  executive_summary?: string;
  key_points?: string[];
  action_items?: { task: string; done: boolean }[];
  speakers?: string[];
  viewer_code?: string;
  audio_file_name?: string;
  audio_mime_type?: string;
}

interface SyncPayload {
  id: string;
  namespace: string;
  title: string;
  description: string | null;
  meeting_date: string;
  status: string;
  transcript: string | null;
  executive_summary: string | null;
  key_points: string[];
  action_items: { task: string; done: boolean }[];
  speakers: string[];
  viewer_code: string | null;
  audio_file_name: string | null;
  audio_mime_type: string | null;
  updated_at: string;
}

export interface OfflineSyncEntry {
  id: string;
  meetingId: string;
  namespace: string;
  action: 'upsert' | 'delete';
  payload?: SyncPayload;
  attempts: number;
  queuedAt: number;
}

const pickUpsertPayload = (payload: SyncPayload): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(payload).filter(([column]) => MEETING_UPSERT_COLUMNS.has(column))
  );

const readQueue = (): OfflineSyncEntry[] => {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(OFFLINE_SYNC_QUEUE_STORAGE);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter((entry): entry is OfflineSyncEntry => Boolean(
      entry
      && typeof entry === 'object'
      && typeof (entry as OfflineSyncEntry).meetingId === 'string'
      && typeof (entry as OfflineSyncEntry).namespace === 'string'
      && ((entry as OfflineSyncEntry).action === 'upsert' || (entry as OfflineSyncEntry).action === 'delete')
    ));
    // Cegah duplikat item sync queue untuk rapat yang sama: simpan entry terakhir.
    const byMeeting = new Map<string, OfflineSyncEntry>();
    for (const entry of valid) byMeeting.set(entry.namespace + ':' + entry.meetingId, entry);
    return [...byMeeting.values()];
  } catch (error) {
    console.warn('Antrean sinkronisasi offline tidak dapat dibaca:', error);
    return [];
  }
};

const writeQueue = (entries: OfflineSyncEntry[]) => {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(OFFLINE_SYNC_QUEUE_STORAGE, JSON.stringify(entries));
  } catch (error) {
    console.warn('Antrean sinkronisasi offline gagal disimpan:', error);
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SYNC_QUEUE_EVENT));
  }
};

export const getSyncQueueLength = (): number => readQueue().length;

export const getSyncQueue = (): OfflineSyncEntry[] => readQueue();

const toPayload = (namespace: string, meeting: SyncableMeeting): SyncPayload => ({
  id: meeting.id,
  namespace,
  title: meeting.title,
  description: meeting.description ?? null,
  meeting_date: meeting.meeting_date,
  status: meeting.status,
  transcript: meeting.transcript ?? null,
  executive_summary: meeting.executive_summary ?? null,
  key_points: meeting.key_points ?? [],
  action_items: meeting.action_items ?? [],
  speakers: meeting.speakers ?? [],
  viewer_code: meeting.viewer_code ?? null,
  audio_file_name: meeting.audio_file_name ?? null,
  audio_mime_type: meeting.audio_mime_type ?? null,
  updated_at: new Date().toISOString()
});

const enqueue = (entry: OfflineSyncEntry) => {
  const queue = readQueue().filter((item) => item.meetingId !== entry.meetingId);
  queue.push(entry);
  writeQueue(queue.slice(-MAX_QUEUE_ENTRIES));
};

/** Simpan perubahan teks rapat ke buffer antrean sebelum dikirim ke Supabase. */
export const enqueueMeetingSync = (namespace: string, meeting: SyncableMeeting) => {
  if (!isSupabaseConfigured || !namespace) return;
  enqueue({
    id: `${meeting.id}-${Date.now()}`,
    meetingId: meeting.id,
    namespace,
    action: 'upsert',
    payload: toPayload(namespace, meeting),
    attempts: 0,
    queuedAt: Date.now()
  });
};

export const enqueueMeetingDelete = (namespace: string, meetingId: string) => {
  if (!isSupabaseConfigured || !namespace) return;
  enqueue({
    id: `${meetingId}-${Date.now()}`,
    meetingId,
    namespace,
    action: 'delete',
    attempts: 0,
    queuedAt: Date.now()
  });
};

let flushing = false;

/**
 * Kirim antrean ke Supabase. Aman dipanggil berkali-kali: offline, belum
 * terkonfigurasi, atau sedang berjalan hanya mengembalikan sisa antrean.
 */
export const flushSyncQueue = async (): Promise<number> => {
  if (!isSupabaseConfigured) {
    // Cloud Sync nonaktif: jangan kirim antrean lama ke host yang tidak aktif.
    // Bersihkan antrean sync (metadata saja) agar badge/error lama hilang;
    // data rapat tetap tersimpan lokal.
    const stale = readQueue();
    resetSyncBackoff();
    if (stale.length > 0) writeQueue([]);
    writeSyncError(null);
    return 0;
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) return getSyncQueueLength();
  if (flushing) return getSyncQueueLength();
  if (Date.now() < retryNotBefore) return getSyncQueueLength();
  flushing = true;
  try {
    const queue = readQueue();
    if (!queue.length) return 0;
    const remaining: OfflineSyncEntry[] = [];
    let droppedCount = readSyncError()?.dropped ?? 0;
    let networkFailureMessage: string | null = null;
    for (let index = 0; index < queue.length; index += 1) {
      const entry = queue[index];
      const client = getSupabaseClient(entry.namespace);
      if (!client) {
        remaining.push(entry);
        continue;
      }
      try {
        if (entry.action === 'delete') {
          const result = await client.from(MEETINGS_TABLE)
            .delete()
            .eq('id', entry.meetingId)
            .eq('namespace', entry.namespace);
          if (result.error) {
            throw new Error(describeSupabaseFailure(
              `Supabase ${MEETINGS_TABLE} delete id=${entry.meetingId}`,
              result.error
            ));
          }
        } else {
          if (!entry.payload) {
            const detail = `Payload kosong untuk ${MEETINGS_TABLE} upsert meetingId=${entry.meetingId} (entry=${entry.id})`;
            droppedCount += 1;
            reportSyncFailure({
              detail,
              table: MEETINGS_TABLE,
              operation: 'upsert',
              meetingId: entry.meetingId,
              attempts: entry.attempts + 1,
              dropped: true,
              at: Date.now()
            });
            writeSyncError({ message: detail, table: MEETINGS_TABLE, operation: 'upsert', attempts: entry.attempts + 1, meetingId: entry.meetingId, at: Date.now(), dropped: droppedCount });
            continue;
          }
          // Hanya kirim kolom yang valid; buang kunci asing agar upsert diterima.
          let payload: Record<string, unknown> = pickUpsertPayload(entry.payload);
          let result = await client.from(MEETINGS_TABLE)
            .upsert(payload, { onConflict: 'id' });
          // Skema cloud bisa berbeda dari schema.sql: buang setiap kolom yang
          // dilaporkan tidak ada (bisa lebih dari satu) lalu kirim ulang, supaya
          // antrean tidak menggantung dengan status SYNC 1 selamanya.
          let retryMessage = result.error?.message ?? '';
          let guard = 0;
          while (result.error && guard < 8 && isUnknownColumnError(retryMessage)) {
            const unknownColumn = extractUnknownColumn(retryMessage);
            if (!unknownColumn || !(unknownColumn in payload)) break;
            const { [unknownColumn]: _removed, ...rest } = payload;
            void _removed;
            payload = rest;
            guard += 1;
            result = await client.from(MEETINGS_TABLE)
              .upsert(payload, { onConflict: 'id' });
            retryMessage = result.error?.message ?? '';
          }
          if (result.error) {
            throw new Error(describeSupabaseFailure(
              `Supabase ${MEETINGS_TABLE} upsert id=${entry.meetingId}`,
              result.error
            ));
          }
        }
      } catch (error) {
        const message = compactOneLine(error instanceof Error ? error.message : String(error));
        const operation = entry.action === 'delete' ? 'delete' : 'upsert';
        // Gangguan jaringan bukan error permanen: jangan buang data antrean dan
        // jangan menambah hitungan percobaan; cukup beri jeda backoff.
        if (isNetworkSyncError(message)) {
          if (!networkFailureMessage) networkFailureMessage = message;
          remaining.push(entry);
          continue;
        }
        const attempts = entry.attempts + 1;
        const permanent = isPermanentSyncError(message);
        if (permanent || attempts >= MAX_SYNC_ATTEMPTS) {
          droppedCount += 1;
          reportSyncFailure({
            detail: message,
            table: MEETINGS_TABLE,
            operation,
            meetingId: entry.meetingId,
            attempts,
            dropped: true,
            at: Date.now()
          });
          writeSyncError({ message, table: MEETINGS_TABLE, operation, attempts, meetingId: entry.meetingId, at: Date.now(), dropped: droppedCount });
          console.warn('Item antrean sinkronisasi dibuang (' + (permanent ? 'error permanen' : 'percobaan habis') + '):', entry.meetingId, message);
          continue;
        }
        reportSyncFailure({
          detail: message,
          table: MEETINGS_TABLE,
          operation,
          meetingId: entry.meetingId,
          attempts,
          dropped: false,
          at: Date.now()
        });
        console.warn('Sinkronisasi Supabase tertunda (' + attempts + '/' + MAX_SYNC_ATTEMPTS + '):', MEETINGS_TABLE, operation, entry.meetingId, message);
        remaining.push({ ...entry, attempts });
      }
    }
    writeQueue(remaining);
    if (networkFailureMessage) {
      networkFailureCount += 1;
      const delay = Math.min(
        NETWORK_BACKOFF_MAX_MS,
        NETWORK_BACKOFF_BASE_MS * Math.pow(2, Math.min(networkFailureCount - 1, 4))
      );
      retryNotBefore = Date.now() + delay;
      const retrySeconds = Math.ceil(delay / 1000);
      const first = remaining[0];
      const connection = browserNetworkState();
      const detail = compactOneLine(networkFailureMessage)
        + ' · host=' + supabaseHost
        + ' · koneksi: ' + connection
        + (connection === 'online' ? ' · host tidak dapat dijangkau' : '')
        + ' · ' + describeSupabaseConfig()
        + ' · antrean tetap aman di perangkat, coba ulang otomatis dalam ' + retrySeconds + ' dtk';
      if (reportedNetworkMessage !== networkFailureMessage) {
        reportedNetworkMessage = networkFailureMessage;
        reportSyncFailure({
          detail,
          table: MEETINGS_TABLE,
          operation: first?.action === 'delete' ? 'delete' : 'upsert',
          meetingId: first?.meetingId ?? '-',
          attempts: first?.attempts ?? 0,
          dropped: false,
          at: Date.now()
        });
      } else {
        // Pesan sama: perbarui detail tersimpan tanpa menambah log berulang.
        writeSyncError({
          message: detail,
          table: MEETINGS_TABLE,
          operation: first?.action === 'delete' ? 'delete' : 'upsert',
          attempts: first?.attempts ?? 0,
          meetingId: first?.meetingId ?? '-',
          at: Date.now(),
          dropped: droppedCount
        });
      }
      console.warn('Sinkronisasi Supabase dijeda sementara (jaringan):', detail);
    } else {
      // Tidak ada kegagalan jaringan pada putaran ini: reset backoff.
      networkFailureCount = 0;
      retryNotBefore = 0;
      reportedNetworkMessage = '';
      // Bersihkan error lama bila seluruh antrean sudah terkirim.
      if (!remaining.length) writeSyncError(null);
    }
    return remaining.length;
  } finally {
    flushing = false;
  }
};

import { getSupabaseClient, isSupabaseConfigured } from './supabase';

export const OFFLINE_SYNC_QUEUE_STORAGE = 'abba_offline_sync_queue';
export const OFFLINE_SYNC_ERROR_STORAGE = 'abba_offline_sync_error';
export const SYNC_QUEUE_EVENT = 'abba-sync-queue';

const MAX_QUEUE_ENTRIES = 200;
const MAX_SYNC_ATTEMPTS = 3;
const MEETINGS_TABLE = 'meetings';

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
      dropped: typeof parsed.dropped === 'number' ? parsed.dropped : 0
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
    return parsed.filter((entry): entry is OfflineSyncEntry => Boolean(
      entry
      && typeof entry === 'object'
      && typeof (entry as OfflineSyncEntry).meetingId === 'string'
      && typeof (entry as OfflineSyncEntry).namespace === 'string'
      && ((entry as OfflineSyncEntry).action === 'upsert' || (entry as OfflineSyncEntry).action === 'delete')
    ));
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
  if (!isSupabaseConfigured) return getSyncQueueLength();
  if (typeof navigator !== 'undefined' && !navigator.onLine) return getSyncQueueLength();
  if (flushing) return getSyncQueueLength();
  flushing = true;
  try {
    const queue = readQueue();
    if (!queue.length) return 0;
    const remaining: OfflineSyncEntry[] = [];
    let droppedCount = readSyncError()?.dropped ?? 0;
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
          if (result.error) throw result.error;
        } else {
          if (!entry.payload) continue;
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
          if (result.error) throw new Error(retryMessage || 'Upsert ditolak Supabase.');
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const attempts = entry.attempts + 1;
        if (attempts >= MAX_SYNC_ATTEMPTS) {
          // Item yang tetap gagal setelah 3 percobaan dibuang agar tidak stuck.
          droppedCount += 1;
          writeSyncError({ message, at: Date.now(), dropped: droppedCount });
          console.warn('Item antrean sinkronisasi dibuang setelah 3 percobaan:', entry.meetingId, message);
          continue;
        }
        writeSyncError({ message, at: Date.now(), dropped: droppedCount });
        console.warn('Sinkronisasi Supabase tertunda (' + attempts + '/' + MAX_SYNC_ATTEMPTS + '):', entry.meetingId, message);
        remaining.push({ ...entry, attempts });
        if (isUnknownColumnError(message) || /permission denied|violates row-level security/i.test(message)) {
          // Konfigurasi/skema belum siap: hentikan percobaan beruntun pada batch ini.
          remaining.push(...queue.slice(index + 1).map((item) => ({ ...item, attempts: item.attempts + 1 })));
          break;
        }
      }
    }
    writeQueue(remaining);
    // Bersihkan error lama bila seluruh antrean sudah terkirim.
    if (!remaining.length) writeSyncError(null);
    return remaining.length;
  } finally {
    flushing = false;
  }
};

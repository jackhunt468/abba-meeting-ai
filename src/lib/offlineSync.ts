import { getSupabaseClient, isSupabaseConfigured } from './supabase';

export const OFFLINE_SYNC_QUEUE_STORAGE = 'abba_offline_sync_queue';
export const SYNC_QUEUE_EVENT = 'abba-sync-queue';

const MAX_QUEUE_ENTRIES = 200;
const MEETINGS_TABLE = 'meetings';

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
          const result = await client.from(MEETINGS_TABLE)
            .upsert(entry.payload, { onConflict: 'id' });
          if (result.error) throw result.error;
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.warn('Sinkronisasi Supabase tertunda:', entry.meetingId, message);
        remaining.push({ ...entry, attempts: entry.attempts + 1 });
        if (/does not exist|schema cache|permission denied|violates row-level security/i.test(message)) {
          // Konfigurasi/skema belum siap: hentikan percobaan beruntun.
          remaining.push(...queue.slice(index + 1).map((item) => ({ ...item, attempts: item.attempts + 1 })));
          break;
        }
      }
    }
    writeQueue(remaining);
    return remaining.length;
  } finally {
    flushing = false;
  }
};

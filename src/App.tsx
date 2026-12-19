import React, { useState, useRef, useEffect, useCallback, useSyncExternalStore } from 'react';
import { 
  Mic, Plus, Calendar, Clock, Sparkles, ArrowLeft, Square, 
  FileText, CheckCircle2, Circle, Copy, Check, 
  Share2, Download, Trash2, Search, Volume2, Tag, X, Send,
  Upload, Printer, ArchiveRestore, Archive, FileAudio, Settings as SettingsIcon,
  ChevronDown, ChevronUp, ArrowDown, AlertTriangle,
  RefreshCw, LogOut, KeyRound, Star
} from 'lucide-react';
import './App.css';
import {
  enqueueMeetingSync,
  enqueueMeetingDelete,
  flushSyncQueue,
  getSyncQueueLength,
  getSyncErrorDetail,
  retrySyncQueue,
  resetSyncBackoff,
  getSyncRetryDelayMs,
  clearSyncQueue,
  clearSyncError,
  SYNC_QUEUE_EVENT,
  SYNC_ERROR_EVENT,
  type SyncFailureDetail
} from './lib/offlineSync';
import {
  loadGeminiKeys, saveGeminiKeys, testGeminiApiKey, maskGeminiKey,
  exportGeminiKeysToken, importGeminiKeysToken, pushGeminiKeysToCloud, pullGeminiKeysFromCloud,
  type GeminiKeyEntry
} from './lib/geminiKeys';

// Penanda versi/build singkat (disuntikkan vite.config.ts saat build).
const APP_BUILD_VERSION: string = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev';
import { supabase, isSupabaseConfigured, getSupabaseClient, describeSupabaseConfig, getSupabaseConfigWarnings, supabaseHost, supabaseEnvIsEmpty } from './lib/supabase';
import { Mp3Encoder } from '@breezystack/lamejs';

interface ActionItem {
  task: string;
  done: boolean;
}

interface TranscriptSegment {
  id: string;
  timestamp: string;
  text: string;
  confidence: number;
  isAmbiguous: boolean;
  speaker?: string;
  pinned?: boolean;
  isHighlight?: boolean;
}

interface AuditFinding {
  segmentId: string;
  timestamp: string;
  text: string;
  reasons: string[];
  suggestion: string;
}

type AppLanguage = 'id' | 'en';
type TranslationKey = keyof typeof translations.id;

interface WritableFileStream {
  write: (data: Blob | string) => Promise<void>;
  close: () => Promise<void>;
}

interface OutputFileHandle {
  createWritable: () => Promise<WritableFileStream>;
  getFile: () => Promise<{ size: number; name?: string }>;
}

interface OutputDirectoryHandle {
  name: string;
  getFileHandle: (name: string, options?: { create?: boolean }) => Promise<OutputFileHandle>;
  queryPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
}

interface WindowWithFileSystemAccess extends Window {
  showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<OutputDirectoryHandle>;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionResultListLike {
  length: number;
  [index: number]: SpeechRecognitionResultLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: SpeechRecognitionResultListLike;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

interface WindowWithRecognition extends Window {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
}

interface BeforeInstallPromptEventLike extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const translations = {
  id: {
    settings: 'Pengaturan',
    logout: 'Keluar',
    language: 'Bahasa Aplikasi',
    indonesian: 'Bahasa Indonesia',
    english: 'English',
    geminiKey: 'Gemini API Key',
    keyActive: 'Aktif',
    keyInactive: 'Mode Mandiri',
    networkOnline: 'ONLINE',
    networkOffline: 'OFFLINE_READY',
    olderTranscript: 'bagian lama disembunyikan saat merekam',
    keyPlaceholderSet: 'Kunci tersimpan — masukkan untuk mengganti',
    keyPlaceholderEmpty: 'Tempel API key',
    saveKey: 'Simpan Kunci',
    removeKey: 'Hapus Kunci',
    backup: 'Backup Data (JSON)',
    restore: 'Restore Data (JSON)',
    close: 'Tutup',
    appSubtitle: 'NEURAL VOICE & INTEL ENGINE',
    meetingList: 'COMMAND CENTER',
    meetingArchive: 'Arsip Intelijen Rapat & Rekaman Suara',
    searchMeeting: 'Cari rapat...',
    newMeeting: '+ Inisiasi Sesi',
    noMeetings: 'Belum ada sesi rapat.',
    loadingMeetings: 'Memuat rapat...',
    back: 'Kembali',
    draft: 'NODE AKTIF',
    completed: 'TERKOMPILASI',
    recorder: 'VOICE STREAM',
    startRecording: 'Tangkap Suara',
    stopRecording: 'Hentikan Stream',
    syncAudio: 'Sync Audio Akurat',
    syncingAudio: 'Menyinkronkan Audio...',
    syncComplete: 'Transkrip audio akurat berhasil disinkronkan.',
    upload: 'Data Ingest',
    uploadPanelTitle: 'DATA INGEST • Impor Materi',
    dropFiles: 'Seret file ke sini',
    chooseFiles: 'Pilih File',
    fileQueue: 'Antrean',
    processFiles: 'Ingest File',
    processFilesCta: '✨ Generate Audio ke Transkrip',
    processingTranscript: 'Memproses Transkrip...',
    dropzoneHint: 'Seret file audio/dokumen atau klik di sini (MP3, M4A, AAC, OGG, WAV, WEBM, OPUS, AMR, 3GP, FLAC, PDF, DOCX)',
    processing: 'Memproses...',
    waiting: 'Menunggu',
    transcript: 'NEURAL TRANSCRIPT',
    reviewMode: 'Transkrip',
    editMode: 'Editor Manual',
    verifyTranscript: '✓ Sinyal Terverifikasi',
    ambiguousParts: 'Anomali Teks',
    ambiguousList: 'Daftar Bagian Ambigu',
    pendingTranscript: 'Menunggu Transkrip',
    correctText: 'Kalibrasi AI',
    correcting: 'Mengoreksi...',
    summarize: 'Sintesis Intel',
    analyzing: 'Menganalisis...',
    summaryStyle: 'Gaya ringkasan',
    executiveStyle: 'Standar Eksekutif',
    detailedStyle: 'Risalah Detail',
    tasksStyle: 'Fokus Tugas & PIC',
    emptyTranscript: 'Transkrip final muncul di sini.',
    activeSpeech: 'LIVE TELEMETRY',
    waitingSpeech: 'Menunggu sinyal frekuensi suara...',
    latestTranscript: 'Terbaru',
    editTranscriptPlaceholder: 'Edit transkrip di sini...',
    correctionLabel: 'Koreksi bagian',
    saveCorrection: 'Simpan Koreksi',
    markValid: 'Tandai Valid',
    notes: 'INTELLIGENCE BRIEF',
    printPdf: 'Ekspor PDF',
    share: 'Distribusi',
    executiveSummary: 'Ringkasan Eksekutif',
    keyPoints: 'Poin Pembahasan',
    actionItems: 'Tindak Lanjut',
    noNotes: 'Menunggu sinyal suara atau transkrip untuk kompilasi intelijen...',
    presets: 'Pilih isi',
    all: 'Semua',
    summaryOnly: 'Ringkasan',
    pointsOnly: 'Poin',
    actionsOnly: 'Tindak lanjut',
    transcriptFull: 'Transkrip penuh',
    preview: 'Pratinjau',
    copyText: 'Salin Teks',
    copied: 'Tersalin',
    sendWhatsApp: 'Kirim WA',
    downloadText: 'Unduh TXT',
    openMeeting: 'Buka',
    deleteMeeting: 'Hapus',
    status: 'Status',
    date: 'Tanggal',
    createMeeting: 'Buat Sesi Rapat',
    meetingTitle: 'Judul Rapat',
    agenda: 'Agenda',
    cancel: 'Batal',
    create: 'Buat',
    save: 'Simpan',
    keyHelp: 'Kunci tersimpan di browser ini dan digunakan untuk mengirim file serta teks ke Google Gemini.',
    clearOldAudio: 'Bersihkan Audio Lama',
    storageFullToast: 'Memori browser penuh — rekaman mungkin tidak tersimpan otomatis. Segera ekspor manual.',
    storagePanel: 'Storage & Output Manager',
    storageUsed: 'Terpakai',
    storageQuota: 'Kuota',
    storageNoAudio: 'Belum ada rekaman audio disimpan di browser.',
    colTitle: 'Judul Sesi',
    colSize: 'Ukuran',
    colAction: 'Aksi',
    btnDownloadAudio: 'Unduh',
    btnDeleteAudio: 'Hapus Audio',
    btnPickFolder: 'Pilih Folder Output PC',
    btnPickFolderNotSupported: 'Fitur folder output tidak didukung di browser ini',
    folderSelected: 'Folder output aktif:',
    folderDefault: 'Menggunakan folder Downloads bawaan browser',
    outputHistoryTitle: 'Riwayat File Output / Auto-Save',
    outputHistoryEmpty: 'Belum ada file yang diekspor atau di auto-save.',
    colFileName: 'Nama File',
    colFileTime: 'Waktu',
    colFileSize: 'Ukuran',
    confirmDeleteAudio: 'Hapus audio dari sesi "{title}"? Transkrip dan notula akan tetap tersimpan.',
    audioDeleted: 'Audio sesi berhasil dihapus dari penyimpanan browser.',
    downloadStarted: 'Unduhan audio dimulai.',
    deleteError: 'Gagal menghapus audio sesi.',
    downloadError: 'Gagal mengunduh audio sesi.',
    addSpeaker: '+ Pembicara',
    speakerChip: 'Pembicara',
    pinPoint: '📌 Tandai Poin',
    pinnedPoint: 'Poin Terdicatat',
    speakerLabel: 'Pembicara',
    applyToAll: 'Terapkan ke semua segmen dengan nama yang sama',
    renameSpeaker: 'Ganti nama pembicara',
    importantPoint: '⭐ PENTING',
    pinnedBadge: 'Terdicatat',
    createdWith: 'Dokumen dibuat dengan ABBA Smart Meeting',
    viewerMode: 'Mode Viewer',
    viewerOnlyRead: 'Hanya baca',
    viewerExit: 'Keluar Mode Viewer',
    viewerCodeLabel: 'Kode Viewer',
    viewerCodeHelp: 'Bagikan kode ini agar penerima hanya bisa membaca rapat ini, tanpa bisa mengubah apa pun.',
    viewerAuthTitle: 'Mode Viewer',
    viewerAuthHelp: 'Hanya baca. Masukkan kode viewer yang diberikan pemilik rapat.',
    viewerEnter: 'Buka Mode Viewer',
    viewerInvalid: 'Kode viewer tidak ditemukan. Periksa kembali kode dari pemilik rapat.',
    localSaveTitle: 'SAVE PENYIMPANAN LOKAL',
    localSaveSub: 'Tujuan simpan otomatis rekaman & notula \u2014 tanpa dialog Save As',
    localSaveActivate: 'Aktifkan Folder Simpan Lokal',
    localSaveDescPending: 'Aktifkan folder lokal agar file .mp3 dan catatan rapat (.abba.json) langsung ditulis diam-diam ke folder tersebut setiap rekaman berhenti.',
    localSaveDescAuto: 'Browser ini tidak mendukung pemilih folder \u2014 gunakan mode penyimpanan lokal otomatis (arsip browser + unduhan perangkat).',
    localSaveDescReady: 'Siap merekam: saat rekaman berhenti, file .mp3 dan catatan .abba.json langsung ditulis ke lokasi ini di latar belakang.',
    localSaveRequired: 'Wajib Diaktifkan Sebelum Merekam',
    localSaveAutoName: 'Penyimpanan Lokal Otomatis',
    localSaveAutoToast: 'Penyimpanan lokal otomatis aktif. Rekaman tersimpan di arsip browser dan dapat diekspor kapan saja.',
    recorderSub: 'Mikrofon diperkuat + suara sistem keluar dicampur jadi satu file .mp3',
    transcriptSub: 'Segmen terbaru selalu terlihat \u2014 auto-scroll halus saat merekam',
    notesSub: 'Ringkasan eksekutif, poin pembahasan, dan tindak lanjut',
    recordSystemAudio: 'Rekam Suara Sistem / Speaker Keluar',
    latestBadge: 'TERBARU',
    localSaveBadgePending: 'Aktifkan Folder Simpan (Wajib)',
    localSaveBadgeReady: 'Simpan Lokal',
    recentMeetings: 'RIWAYAT RAPAT TERKINI',
    recentMeetingsEmpty: 'Belum ada rapat lain.',
    segmentUnit: 'segmen',
    intelPreviewPending: 'Belum dikompilasi — hasil sintesis akan tampil di sini.',
    viewerCardTitle: 'Mode Viewer',
    viewerCardReady: 'Siap salin',
    viewerCardCreate: 'Buat Kode Viewer'
  },
  en: {
    settings: 'Settings',
    logout: 'Logout',
    language: 'App language',
    indonesian: 'Bahasa Indonesia',
    english: 'English',
    geminiKey: 'Gemini API Key',
    keyActive: 'Active',
    keyInactive: 'Standalone Mode',
    networkOnline: 'ONLINE',
    networkOffline: 'OFFLINE_READY',
    olderTranscript: 'older segments hidden while recording',
    keyPlaceholderSet: 'Key saved — enter a new key to replace',
    keyPlaceholderEmpty: 'Paste API key',
    saveKey: 'Save Key',
    removeKey: 'Remove Key',
    backup: 'Back Up Data (JSON)',
    restore: 'Restore Data (JSON)',
    close: 'Close',
    appSubtitle: 'NEURAL VOICE & INTEL ENGINE',
    meetingList: 'COMMAND_CENTER',
    meetingArchive: 'Meeting and notes archive',
    searchMeeting: 'Search meetings...',
    newMeeting: '+ INIT_SESSION',
    noMeetings: 'No meetings yet.',
    loadingMeetings: 'Loading meetings...',
    back: 'Back',
    draft: 'ACTIVE_NODE',
    completed: 'COMPILED',
    recorder: 'VOICE_STREAM',
    startRecording: 'CAPTURE_AUDIO',
    stopRecording: 'TERMINATE_STREAM',
    syncAudio: 'SYNC_ACCURATE_AUDIO',
    syncingAudio: 'SYNCING_AUDIO...',
    syncComplete: 'Accurate audio transcript synchronized.',
    upload: 'DATA_INGEST',
    uploadPanelTitle: 'DATA_INGEST • IMPORT',
    dropFiles: 'Drop files here',
    chooseFiles: 'Choose Files',
    fileQueue: 'Queue',
    processFiles: 'INGEST_FILES',
    processFilesCta: '✨ Generate Audio to Transcript',
    processingTranscript: 'Processing transcript...',
    dropzoneHint: 'Drag audio/document files or click here (MP3, M4A, AAC, OGG, WAV, WEBM, OPUS, AMR, 3GP, FLAC, PDF, DOCX)',
    processing: 'Processing...',
    waiting: 'Waiting',
    transcript: 'NEURAL_DECODE',
    reviewMode: 'TRANSCRIPT',
    editMode: 'RAW_EDITOR',
    verifyTranscript: '✓ VERIFIED',
    ambiguousParts: 'ANOMALIES',
    ambiguousList: 'Ambiguous Segments',
    pendingTranscript: 'Waiting for Transcript',
    correctText: 'CALIBRATE_AI',
    correcting: 'Correcting...',
    summarize: 'SYNTHESIZE',
    analyzing: 'Analyzing...',
    summaryStyle: 'Summary style',
    executiveStyle: 'Executive Summary',
    detailedStyle: 'Detailed Minutes',
    tasksStyle: 'Tasks & Owners',
    emptyTranscript: 'Final transcript appears here.',
    activeSpeech: 'LIVE_TELEMETRY',
    waitingSpeech: 'Awaiting vocal frequency...',
    latestTranscript: 'Latest',
    editTranscriptPlaceholder: 'Edit transcript here...',
    correctionLabel: 'Correct this segment',
    saveCorrection: 'Save Correction',
    markValid: 'Mark as Valid',
    notes: 'INTEL_SYNTHESIS',
    printPdf: 'EXPORT_PDF',
    share: 'DISPATCH',
    executiveSummary: 'Executive Summary',
    keyPoints: 'Key Points',
    actionItems: 'Action Items',
    noNotes: 'Awaiting telemetry stream for executive compilation...',
    presets: 'Share sections',
    all: 'All',
    summaryOnly: 'Summary',
    pointsOnly: 'Key points',
    actionsOnly: 'Action items',
    transcriptFull: 'Full transcript',
    preview: 'Preview',
    copyText: 'Copy Text',
    copied: 'Copied',
    sendWhatsApp: 'Send via WhatsApp',
    downloadText: 'Download TXT',
    openMeeting: 'Open',
    deleteMeeting: 'Delete',
    status: 'Status',
    date: 'Date',
    createMeeting: 'Create Meeting',
    meetingTitle: 'Meeting Title',
    agenda: 'Agenda',
    cancel: 'Cancel',
    create: 'Create',
    save: 'Save',
    keyHelp: 'The key is stored in this browser and used to send files and text to Google Gemini.',
    clearOldAudio: 'Clear Old Audio',
    storageFullToast: 'Browser storage full — audio auto-saved to Downloads folder, recording continues',
    storagePanel: 'Storage & Output Manager',
    storageUsed: 'Used',
    storageQuota: 'Quota',
    storageNoAudio: 'No audio recordings stored in browser.',
    colTitle: 'Session Title',
    colSize: 'Size',
    colAction: 'Action',
    btnDownloadAudio: 'Download',
    btnDeleteAudio: 'Delete Audio',
    btnPickFolder: 'Choose Output Folder PC',
    btnPickFolderNotSupported: 'Output folder feature not supported in this browser',
    folderSelected: 'Active output folder:',
    folderDefault: 'Using browser default Downloads folder',
    outputHistoryTitle: 'Output History / Auto-Save',
    outputHistoryEmpty: 'No files exported or auto-saved yet.',
    colFileName: 'File Name',
    colFileTime: 'Time',
    colFileSize: 'Size',
    confirmDeleteAudio: 'Delete audio from session "{title}"? Transcript and notes will remain.',
    audioDeleted: 'Session audio deleted from browser storage.',
    downloadStarted: 'Audio download started.',
    deleteError: 'Failed to delete session audio.',
    downloadError: 'Failed to download session audio.',
    addSpeaker: '+ Speaker',
    speakerChip: 'Speaker',
    pinPoint: '📌 Pin Point',
    pinnedPoint: 'Point Pinned',
    speakerLabel: 'Speaker',
    applyToAll: 'Apply to all segments with same name',
    renameSpeaker: 'Rename Speaker',
    importantPoint: '⭐ IMPORTANT',
    pinnedBadge: 'Pinned',
    createdWith: 'Document created with ABBA Smart Meeting',
    viewerMode: 'Viewer Mode',
    viewerOnlyRead: 'Read only',
    viewerExit: 'Exit Viewer Mode',
    viewerCodeLabel: 'Viewer Code',
    viewerCodeHelp: 'Share this code so the recipient can only read this meeting, without editing anything.',
    viewerAuthTitle: 'Viewer Mode',
    viewerAuthHelp: 'Read only. Enter the viewer code from the meeting owner.',
    viewerEnter: 'Open Viewer Mode',
    viewerInvalid: 'Viewer code not found. Check the code from the meeting owner.',
    localSaveTitle: 'LOCAL SAVE STORAGE',
    localSaveSub: 'Automatic destination for recordings & notes \u2014 no Save As dialog',
    localSaveActivate: 'Activate Local Save Folder',
    localSaveDescPending: 'Activate a local folder so .mp3 files and meeting notes (.abba.json) are silently written there whenever recording stops.',
    localSaveDescAuto: 'This browser does not support a folder picker \u2014 use automatic local storage mode (browser archive + device downloads).',
    localSaveDescReady: 'Ready to record: when recording stops, the .mp3 file and .abba.json notes are written to this location in the background.',
    localSaveRequired: 'Must Be Enabled Before Recording',
    localSaveAutoName: 'Automatic Local Storage',
    localSaveAutoToast: 'Automatic local storage enabled. Recordings are kept in the browser archive and can be exported anytime.',
    recorderSub: 'Boosted microphone + system output mixed into a single .mp3 file',
    transcriptSub: 'Newest segments always visible \u2014 smooth auto-scroll while recording',
    notesSub: 'Executive summary, key points, and action items',
    recordSystemAudio: 'Record System / Speaker Output',
    latestBadge: 'LATEST',
    localSaveBadgePending: 'Activate Save Folder (Required)',
    localSaveBadgeReady: 'Local Save',
    recentMeetings: 'RECENT MEETINGS',
    recentMeetingsEmpty: 'No other meetings yet.',
    segmentUnit: 'segments',
    intelPreviewPending: 'Not compiled yet — synthesis will appear here.',
    viewerCardTitle: 'Viewer Mode',
    viewerCardReady: 'Ready to copy',
    viewerCardCreate: 'Create Viewer Code'
  }
} as const;

type CaptureFileStatus = 'queued' | 'processing' | 'done' | 'error';

interface CaptureFile {
  id: string;
  meetingId: string;
  file: File;
  previewUrl: string | null;
  status: CaptureFileStatus;
  progress: number;
  statusMessage?: string;
  durationLabel?: string;
  completedChunks?: number[];
  error?: string;
}

type SummaryStyle = 'executive' | 'detailed' | 'tasks';

interface GeneratedNotes {
  executive_summary: string;
  key_points: string[];
  action_items: ActionItem[];
}

interface Meeting {
  id: string;
  title: string;
  description: string | null;
  meeting_date: string;
  createdAt?: string;
  updatedAt?: string;
  status: string;
  transcript?: string;
  executive_summary?: string;
  key_points?: string[];
  action_items?: ActionItem[];
  audio_file_name?: string;
  audio_mime_type?: string;
  viewer_code?: string;
  speakers?: string[];
}

type TokenRole = 'MASTER' | 'OPERATOR';

interface TokenRecord {
  id: string;
  hash: string;
  label: string;
  role: TokenRole;
  expiresAt: number | null;
  active: boolean;
}

interface AuthSession {
  id: string;
  hash: string;
  role: TokenRole;
  expiresAt: number | null;
}

const MEETING_DATABASE = 'abba_smart_meeting_db';
const SESSIONS_STORE = 'sessions_store';
const LEGACY_AUDIO_DATABASE = 'abba_meeting_audio';
const LEGACY_AUDIO_STORE = 'meeting_audio';
const TOKEN_REGISTRY_STORAGE = 'abba_token_registry';
const AUTH_SESSION_STORAGE = 'abba_auth_session';
const LOGIN_GUARD_STORAGE = 'abba_login_guard';
const LAST_BACKUP_STORAGE = 'abba_last_backup_at';
const BACKUP_FORMAT = 'abba-meeting-ai-backup';
const LEGACY_GEMINI_API_KEY_STORAGE = 'abba_gemini_api_key';
const LEGACY_MEETINGS_STORAGE_KEY = 'abba_local_meetings';
const LEGACY_MEETINGS_STORAGE_KEYS = ['meetings', 'abba_meetings'];
const DEFAULT_MASTER_TOKEN_HASH = '3a3840e77ffb5f0996c9e3f6c7d57251e3ac671adfef7cd51d9049ac41bcef2e';
const MAX_GEMINI_INLINE_FILE_SIZE = 20 * 1024 * 1024;
const LARGE_AUDIO_THRESHOLD = 14 * 1024 * 1024;
const AUDIO_SAMPLE_RATE = 16000;
const AUDIO_CHUNK_SECONDS = 600;
const AUDIO_CHUNK_OVERLAP_SECONDS = 2;
const AUDIO_CHUNK_STEP_SECONDS = AUDIO_CHUNK_SECONDS - AUDIO_CHUNK_OVERLAP_SECONDS;
const AUDIO_BITRATE_BPS = 32000;
const MP3_SAMPLE_RATE = 22050;
const MP3_BITRATE_KBPS = 32;
const MP3_BLOCK_SIZE = 1152;
const SPECTRUM_BAR_COUNT = 20;
type GuideStep = { title: string; text: string; target: string };
const HOME_GUIDE_STEPS: GuideStep[] = [
  { title: '1. Inisiasi Sesi Baru', target: 'home-new', text: "Klik tombol biru '+ Inisiasi Sesi' di kanan atas untuk membuat ruang rapat baru, lalu masuk ke Command Center rekaman." },
  { title: '2. Cari Rapat di Judul & Isi', target: 'home-search', text: "Ketik di kotak 'Cari rapat...'. Pencarian mencakup judul, deskripsi, seluruh isi transkrip, ringkasan eksekutif, poin pembahasan, dan daftar tindak lanjut." },
  { title: '3. Sinkronkan Cloud & Status Sync', target: 'home-sync', text: "Klik 'Sinkronkan Cloud' untuk memuat riwayat dari perangkat lain. Badge SYNC X bisa diklik untuk melihat penyebab kegagalan dan mencoba ulang; perubahan yang tetap gagal 3 kali otomatis dibuang agar antrean tidak macet." },
  { title: '4. Pengaturan & Instal Aplikasi', target: 'home-settings', text: "Buka 'Pengaturan' untuk bahasa, Gemini API Key, backup/restore, dan penyimpanan. Tombol 'Instal Aplikasi' memasang ABBA Smart Meeting sebagai PWA di perangkat Anda." }
];
const MEETING_GUIDE_STEPS: GuideStep[] = [
  { title: '1. Simpan Lokal Folder Tujuan', target: 'meeting-save', text: 'Klik tombol folder hijau satu kali untuk memilih folder di komputer Anda agar file rekaman suara otomatis tersimpan aman tanpa dialog berulang.' },
  { title: '2. Tangkap Suara & Rekam Suara Sistem', target: 'meeting-record', text: "Klik 'Tangkap Suara' untuk mulai merekam dari mikrofon. Centang '🔊 Rekam Suara Sistem / Speaker Keluar' agar suara peserta Zoom/Google Meet/YouTube ikut terekam dan dicampur dengan mikrofon." },
  { title: '3. Auto-Split 15 Menit & Wake Lock', target: 'meeting-autosplit', text: 'Timer dan spektrum menunjukkan durasi rekaman. Rekaman otomatis dipecah tiap 15 menit (Part 1, Part 2, …) dan layar dijaga tetap aktif (Wake Lock) agar rekaman panjang tidak terputus.' },
  { title: '4. ⭐ Tandai Momen Penting', target: 'meeting-moment', text: "Saat merekam, klik '⭐ Tandai Momen' untuk menandai segmen terbaru (isHighlight). Momen bertanda bintang emas didahulukan saat menyusun Intelligence Brief." },
  { title: '5. Impor Materi & Audio', target: 'meeting-upload', text: 'Seret atau pilih file MP3, M4A, AAC, OGG, WAV, WEBM, OPUS, AMR, 3GP, FLAC, PDF, atau DOCX. Isi dokumen dan audio otomatis diubah menjadi segmen transkrip.' },
  { title: '6. Neural Transcript & Label Pembicara', target: 'meeting-transcript', text: "Ucapan langsung menjadi teks di sini. Klik label waktu/pembicara pada baris segmen untuk memberi atau mengganti nama pembicara; label ikut tercetak di Ekspor PDF." },
  { title: '7. Sync Akurat & Lengkapi dari Audio', target: 'meeting-sync', text: "Klik 'Sync Audio Akurat' untuk membuat ulang transkrip dari rekaman suara memakai AI, merapikan kata yang salah, dan melengkapi bagian yang belum terbaca." },
  { title: '8. Intelligence Brief, Ekspor PDF & Mode Viewer', target: 'meeting-brief', text: "Klik 'Sintesis Intel' untuk Ringkasan Eksekutif, Poin Pembahasan, dan Tindak Lanjut. Gunakan 'Ekspor PDF' untuk mencetak, lalu bagikan kode Mode Viewer agar peserta hanya bisa membaca." }
];
const AUDIO_ARCHIVE_DB_NAME = 'abba_audio_store';
const AUDIO_ARCHIVE_STORE = 'recordings';
const STORAGE_SAFE_PERCENT = 80;
const VIEWER_CODE_LENGTH = 8;
const VIEWER_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const VIEWER_CODE_PATTERN = /^[A-Z0-9]{6,8}$/;
const VIEWER_SESSION_STORAGE = 'abba_viewer_session';
const RECOVERY_KEY_STORAGE = 'abba_master_recovery_hash';
const LIVE_FALLBACK_DELAY_MS = 10_000;
const LIVE_FALLBACK_CHUNK_MS = 10_000;
// Kotak LIVE SPEECH hanya menampilkan ekor kalimat yang sedang diucapkan.
const LIVE_INTERIM_MAX_CHARS = 180;
// Auto-chunking: kalimat interim sepanjang ini langsung dikunci jadi segmen.
const LIVE_INTERIM_MAX_WORDS = 18;
const LIVE_SILENCE_COMMIT_MS = 1100;
const LIVE_CONTINUOUS_COMMIT_MS = 12000;
// Tulis riwayat teks (localStorage + IndexedDB) setelah jeda singkat ini.
const PERSIST_DEBOUNCE_MS = 1500;
// Batas arsip audio di IndexedDB: hanya sesi terbaru agar kuota browser aman.
const MAX_STORED_AUDIO_SESSIONS = 6;
const MIN_DECODE_MEMORY_BUDGET_BYTES = 256 * 1024 * 1024;
const MAX_DECODE_MEMORY_BUDGET_BYTES = 1536 * 1024 * 1024;
const MAX_GEMINI_CHUNK_BYTES = 15 * 1024 * 1024;
// Rantai model Gemini: terbaru lebih dulu, model stabil terakhir sebagai jaring
// pengaman. Model eksperimental (computer-use) tidak pernah dicoba. Model yang
// menjawab 404 diingat lalu dilewati agar tidak menambah delay di panggilan lain.
// Model stabil yang terverifikasi dipakai lebih dulu agar tidak ada panggilan
// yang pasti berakhir 404; model lain hanya jaring pengaman.
const GEMINI_MODEL_CHAIN = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];
const GEMINI_TRANSCRIBE_MODEL = 'gemini-3.5-flash-lite';
const GEMINI_FALLBACK_MODELS = GEMINI_MODEL_CHAIN.slice(1);
const geminiUnavailableModels = new Set<string>();
const GEMINI_UNSUPPORTED_MODEL_PATTERN = /computer[-_]?use|computeruse/i;
const GEMINI_KEY_MISSING_MESSAGE = 'Gemini API Key belum tersedia. Buka Pengaturan -> Gemini API Key, tempel kunci, lalu simpan.';
const ENV_GEMINI_API_KEY = (() => {
  const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env ?? {};
  return (env.VITE_GEMINI_API_KEY ?? '').trim();
})();

const hashTokenSHA256 = async (rawToken: string): Promise<string> => {
  const digest = await window.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(rawToken.trim().toUpperCase())
  );
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
};

interface StoredSessionRecord {
  key: string;
  namespace: string;
  meeting: Meeting;
  audioBlob?: Blob;
}

const getSessionNamespace = (auth: AuthSession) => auth.hash.slice(0, 16);
const getLegacyMeetingsStorageKey = (auth: AuthSession) => `abba_sessions_${getSessionNamespace(auth)}`;
const getApiKeyStorageKey = (auth: AuthSession) => `abba_api_key_${getSessionNamespace(auth)}`;

const createTranscriptSegment = (
  text: string,
  timestamp = '00:00',
  confidence = 1,
  isAmbiguous = false,
  speaker?: string,
  pinned = false,
  isHighlight = false
): TranscriptSegment => {
  const normalizedText = text.trim();
  const repeatedWord = /\b([\p{L}\p{N}]+)(?:\s+\1){1,}\b/iu.test(normalizedText);
  const incompleteEnding = /\b(?:dan|atau|yang|untuk|dengan|karena|sehingga|tetapi|namun|di|ke|dari|pada|adalah|akan|sudah|belum)$/i.test(normalizedText);
  const uncertainPhrase = /\b(?:kurang jelas|tidak jelas|nggak jelas|tidak terdengar|kurang terdengar|mungkin|sepertinya|saya tidak yakin|angka(?:nya)? tidak pasti)\b/i.test(normalizedText);
  const uncertainNumber = /\b(?:sekitar|kurang lebih|kira-kira|mungkin)\s+(?:Rp\s*)?\d[\d.,]*/i.test(normalizedText)
    || /\b(?:Rp\.?\s*)?\d[\d.,]*\s*(?:\?|atau\s+\d|kurang lebih|kira-kira)\b/i.test(normalizedText);

  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    timestamp,
    text: normalizedText,
    confidence,
    isAmbiguous: isAmbiguous || confidence < 0.78 || repeatedWord || incompleteEnding || uncertainPhrase || uncertainNumber,
    ...(speaker ? { speaker } : {}),
    ...(pinned ? { pinned } : {}),
    ...(isHighlight ? { isHighlight } : {})
  };
};

// ── Audit Sinyal (lokal, tanpa API key) ─────────────────────────────────────
const AUDIT_FILLERS = /\b(?:eee+|emm+|hmmm+|eh|anu|apa\s+namanya|gitu(?:nya)?)\b/gi;
const AUDIT_INCOMPLETE_ENDING = /\b(?:dan|atau|yang|untuk|dengan|karena|sehingga|tetapi|namun|di|ke|dari|pada|adalah|akan|sudah|belum)$/i;

// Temukan alasan sebuah kalimat sulit dipahami + usulkan versi yang lebih rapi.
const auditSegmentText = (
  text: string,
  confidence: number
): { reasons: string[]; suggestion: string } | null => {
  const reasons: string[] = [];
  let suggestion = text.replace(AUDIT_FILLERS, ' ').replace(/\s{2,}/g, ' ').trim();
  const repeated = /\b([\p{L}\p{N}]+)(?:\s+\1)+\b/giu.exec(text);
  if (repeated) {
    reasons.push('kata terulang "' + repeated[1] + '"');
    suggestion = suggestion.replace(/\b([\p{L}\p{N}]+)(?:\s+\1)+\b/giu, '$1');
  }
  if (AUDIT_FILLERS.test(text)) reasons.push('filler percakapan (eee/emm/anu)');
  AUDIT_FILLERS.lastIndex = 0;
  if (AUDIT_INCOMPLETE_ENDING.test(text)) {
    reasons.push('kalimat terpotong sebelum jeda');
    suggestion = suggestion.replace(/[\s,;:]+$/, '') + '…';
  }
  if (confidence < 0.78) reasons.push('keyakinan model rendah (' + Math.round(confidence * 100) + '%)');
  if (/\b(?:sekitar|kurang lebih|kira-kira|mungkin|tidak jelas|kurang jelas|tidak terdengar)\b/i.test(text)) {
    reasons.push('keterangan tidak pasti');
  }
  if (!reasons.length) return null;
  const normalized = suggestion.charAt(0).toUpperCase() + suggestion.slice(1);
  return { reasons, suggestion: normalized || text };
};

// Segmen hasil Live Caption dikenali dari teksnya, karena transkrip tersimpan
// selalu di-parse ulang menjadi segmen baru setiap kali dibaca.
const collectLiveTextKeys = (segments: TranscriptSegment[]): Set<string> =>
  new Set(segments.map((segment) => segment.text.trim().toLowerCase()));

const transcriptToSegments = (value: string): TranscriptSegment[] => value
  .split(/\n/)
  .map((line) => {
    const timestampMatch = line.match(/^\[(\d{2,}:\d{2}(?::\d{2})?)\]\s*(.*)$/);
    let text = (timestampMatch ? timestampMatch[2] : line.trim()).trim();
    let isHighlight = false;
    if (text.startsWith('⭐')) {
      isHighlight = true;
      text = text.replace(/^⭐\s*/, '').trim();
    }
    // Label pembicara disimpan sebagai [Nama] di awal baris.
    let speaker: string | undefined;
    const speakerMatch = text.match(/^\[([^\[\]]{1,40})\]\s*(.*)$/);
    if (speakerMatch) {
      speaker = speakerMatch[1].trim();
      text = speakerMatch[2].trim();
    }
    if (!text) return null;
    return createTranscriptSegment(text, timestampMatch?.[1] || '00:00', 1, false, speaker, false, isHighlight);
  })
  .filter((segment): segment is TranscriptSegment => segment !== null);

const segmentsToTranscript = (segments: TranscriptSegment[]): string => segments
  .map((segment) => `[${segment.timestamp}] ${segment.isHighlight ? '⭐ ' : ''}${segment.speaker ? `[${segment.speaker}] ` : ''}${segment.text}`)
  .join('\n');

const transcriptCorrectionToSegments = (value: string): TranscriptSegment[] => {
  const ambiguousMarker = /\[\[AMBIGU:\s*(.*?)\s*\|\s*(.*?)\]\]/g;
  const segments: TranscriptSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ambiguousMarker.exec(value)) !== null) {
    const before = value.slice(lastIndex, match.index).trim();
    if (before) segments.push(...transcriptToSegments(before));
    const lineStart = value.lastIndexOf('\n', match.index) + 1;
    const linePrefix = value.slice(lineStart, match.index);
    const timestamp = linePrefix.match(/^\[(\d{2,}:\d{2}(?::\d{2})?)\]/)?.[1] || '00:00';
    const original = match[1].trim();
    const suggestion = match[2].trim();
    segments.push(createTranscriptSegment(
      suggestion ? `${original} (saran: ${suggestion})` : original,
      timestamp,
      0,
      true
    ));
    lastIndex = match.index + match[0].length;
  }
  const remainder = value.slice(lastIndex).trim();
  if (remainder) segments.push(...transcriptToSegments(remainder));
  return segments;
};

// ============================================================
// Log diagnostik terpusat — dipakai semua modul aplikasi.
// Disimpan di level modul agar fungsi di luar komponen React
// (panggilan Gemini, sinkronisasi, penulisan file) tetap bisa mencatat.
// ============================================================
type DiagnosticLevel = 'error' | 'warning' | 'info';
type DiagnosticModule = 'AI / Gemini' | 'Cloud Sync' | 'Audio & Lokal' | 'Impor & Ekspor' | 'UI / Runtime';

interface DiagnosticLogEntry {
  id: string;
  timestamp: number;
  level: DiagnosticLevel;
  module: DiagnosticModule;
  action: string;
  message: string;
  detail?: string;
}

interface DiagnosticLogInput {
  level: DiagnosticLevel;
  module: DiagnosticModule;
  action: string;
  message: string;
  detail?: string;
}

const DIAGNOSTIC_MODULES: DiagnosticModule[] = [
  'AI / Gemini',
  'Cloud Sync',
  'Audio & Lokal',
  'Impor & Ekspor',
  'UI / Runtime'
];

const DIAGNOSTIC_LOG_LIMIT = 80;
const DIAGNOSTIC_DEDUPE_MS = 5_000;

let diagnosticLogEntries: DiagnosticLogEntry[] = [];
const diagnosticLogListeners = new Set<() => void>();
const diagnosticDedupeAt = new Map<string, number>();

const notifyDiagnosticLogListeners = () => {
  for (const listener of diagnosticLogListeners) listener();
};

const appendDiagnosticLog = (input: DiagnosticLogInput): void => {
  const message = input.message.trim() || 'Tanpa pesan';
  const dedupeKey = input.module + '|' + message;
  const now = Date.now();
  // Deduplikasi singkat: error identik dalam 5 detik tidak ditambahkan lagi.
  if (now - (diagnosticDedupeAt.get(dedupeKey) ?? 0) < DIAGNOSTIC_DEDUPE_MS) return;
  diagnosticDedupeAt.set(dedupeKey, now);
  diagnosticLogEntries = [{
    id: now + '-' + Math.random().toString(36).slice(2, 7),
    timestamp: now,
    level: input.level,
    module: input.module,
    action: input.action,
    message,
    ...(input.detail ? { detail: input.detail.slice(0, 800) } : {})
  }, ...diagnosticLogEntries].slice(0, DIAGNOSTIC_LOG_LIMIT);
  notifyDiagnosticLogListeners();
};

const subscribeDiagnosticLogs = (listener: () => void) => {
  diagnosticLogListeners.add(listener);
  return () => { diagnosticLogListeners.delete(listener); };
};

const getDiagnosticLogSnapshot = () => diagnosticLogEntries;

const clearDiagnosticLogs = () => {
  diagnosticLogEntries = [];
  diagnosticDedupeAt.clear();
  notifyDiagnosticLogListeners();
};

class GeminiHttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'GeminiHttpError';
    this.status = status;
  }
}

class GeminiKeyMissingError extends Error {
  constructor(message = GEMINI_KEY_MISSING_MESSAGE) {
    super(message);
    this.name = 'GeminiKeyMissingError';
  }
}

const AUDIO_INVALID_MESSAGE = 'Data audio tidak valid atau kosong sehingga tidak dapat diproses. Rekaman asli tetap tersimpan bila tersedia.';

// Data audio kosong, rusak, atau gagal didekode sebelum dikonversi/dikirim.
class AudioValidationError extends Error {
  constructor(message = AUDIO_INVALID_MESSAGE) {
    super(message);
    this.name = 'AudioValidationError';
  }
}

const GEMINI_INVALID_MEDIA_PATTERN = /Unable to process input|media data is empty|corrupted, or malformed|inline[_ ]?data|invalid media|file or media/i;

// Deteksi HTTP 400 yang menandakan media/input tidak valid (bukan masalah API key).
const isGeminiInvalidMediaText = (text: string): boolean => {
  if (!text || /api[\s_-]?key/i.test(text)) return false;
  if (GEMINI_INVALID_MEDIA_PATTERN.test(text)) return true;
  return /INVALID_ARGUMENT/i.test(text) && /\b(media|audio|file|input)\b/i.test(text);
};

const isGeminiMediaInputError = (error: unknown): boolean =>
  error instanceof GeminiHttpError && error.status === 400 && isGeminiInvalidMediaText(error.message);

let geminiInvalidMediaLogAt = 0;
const GEMINI_INVALID_MEDIA_LOG_DEDUP_MS = 60_000;
const logGeminiInvalidMediaOnce = () => {
  const now = Date.now();
  if (now - geminiInvalidMediaLogAt < GEMINI_INVALID_MEDIA_LOG_DEDUP_MS) return;
  geminiInvalidMediaLogAt = now;
  console.warn('[ABBA] Gemini menolak media kosong/rusak (HTTP 400 INVALID_ARGUMENT); fallback dihentikan.');
  appendDiagnosticLog({
    level: 'warning',
    module: 'AI / Gemini',
    action: 'Input media tidak valid (HTTP 400)',
    message: 'Gemini menolak media kosong atau rusak; permintaan tidak diulang ke model lain.',
    detail: 'HTTP 400 · INVALID_ARGUMENT · data audio/media kosong, rusak, atau tidak valid.'
  });
};

// Permintaan yang dilewati karena cooldown 429 masih berjalan. Error ini
// dilempar tanpa menyentuh API sehingga tidak menambah hitungan rate limit.
class GeminiCooldownError extends Error {
  readonly remainingMs: number;

  constructor(remainingMs: number) {
    super(`Gemini dijeda sementara akibat HTTP 429 (sisa ${Math.ceil(remainingMs / 1000)} detik).`);
    this.name = 'GeminiCooldownError';
    this.remainingMs = remainingMs;
  }
}

// 429 bisa datang sebagai GeminiCooldownError (cooldown sudah aktif) atau
// GeminiHttpError 429 (respons pertama). Keduanya diperlakukan sama: antrean
// dijeda dan data lokal tetap aman, bukan dianggap error permanen.
const isGeminiRateLimitError = (error: unknown): boolean =>
  error instanceof GeminiCooldownError
  || (error instanceof GeminiHttpError && error.status === 429);

type TranscriptStatusHandler = (message: string, progress?: number) => void;

const GEMINI_QUOTA_MESSAGE = 'Kuota Gemini API habis atau permintaan terlalu sering (HTTP 429). Tunggu beberapa saat, lalu coba lagi atau gunakan API Key lain di Pengaturan.';
const GEMINI_KEY_INVALID_MESSAGE = 'Gemini API Key ditolak. Periksa kembali kunci di Pengaturan -> Gemini API Key.';

// Ubah badan error Gemini (raw JSON) menjadi satu kalimat yang layak ditampilkan
// ke pengguna. Tampilan tidak boleh memuat JSON mentah atau nama field internal.
const humanizeGeminiErrorBody = (message: string): string => {
  const jsonStart = message.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(message.slice(jsonStart)) as { error?: { message?: unknown } };
      const detail = parsed?.error?.message;
      if (typeof detail === 'string' && detail.trim()) return detail.trim();
    } catch {
      // Badan bukan JSON valid — lanjut ke pembersihan di bawah.
    }
  }
  const cleaned = message.replace(/\s*\{[\s\S]*$/, '').trim();
  return cleaned || 'tanpa detail';
};

const describeGeminiError = (error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error ?? '');
  if (error instanceof AudioValidationError) {
    return error.message;
  }
  if (isGeminiMediaInputError(error)) {
    return 'Data audio/media tidak valid atau kosong sehingga Gemini menolaknya (HTTP 400). Rekaman asli tetap tersimpan bila tersedia.';
  }
  if (error instanceof GeminiCooldownError) {
    return 'Kuota Gemini sedang dibatasi (HTTP 429). Permintaan AI dijeda otomatis sekitar '
      + Math.ceil(error.remainingMs / 1000) + ' detik; rekaman audio & transkrip live tetap berjalan.';
  }
  if (error instanceof GeminiHttpError) {
    if (error.status === 429) return GEMINI_QUOTA_MESSAGE;
    if (error.status === 401 || error.status === 403) return GEMINI_KEY_INVALID_MESSAGE;
    if (error.status === 400 && /api[\s_-]?key/i.test(message)) return GEMINI_KEY_INVALID_MESSAGE;
  }
  if (/api[\s_-]?key not valid|API_KEY_INVALID|permission_denied|unauthenticated/i.test(message)) {
    return GEMINI_KEY_INVALID_MESSAGE;
  }
  if (/quota|rate limit|resource_exhausted|HTTP 429/i.test(message)) return GEMINI_QUOTA_MESSAGE;
  if (/failed to fetch|networkerror|network request failed|load failed/i.test(message)) {
    return 'Koneksi ke Gemini gagal. Periksa jaringan lalu coba lagi.';
  }
  if (error instanceof GeminiHttpError && error.status) {
    return `Gemini gagal (HTTP ${error.status}): ${humanizeGeminiErrorBody(message)}`;
  }
  return humanizeGeminiErrorBody(message) || 'Gemini tidak merespons. Coba lagi beberapa saat lagi.';
};

// Ringkasan teknis singkat untuk bagian "detail" pada Panel Log Error.
const describeDiagnosticError = (error: unknown): string => {
  if (error instanceof GeminiHttpError) {
    return 'HTTP ' + error.status + ' · ' + describeGeminiError(error);
  }
  if (error instanceof Error) {
    return error.name + ': ' + error.message;
  }
  return String(error ?? 'tanpa detail');
};

// Error Supabase berbentuk objek PostgrestError (bukan Error), jadi ambil field
// message/code/status secara eksplisit untuk diagnostik Cloud Sync.
const describeCloudError = (error: unknown): string => {
  if (error instanceof Error) return error.name + ': ' + error.message;
  if (error && typeof error === 'object') {
    const record = error as Record<string, unknown>;
    const parts = [
      typeof record.message === 'string' ? record.message : '',
      typeof record.code === 'string' && record.code ? 'code=' + record.code : '',
      (typeof record.status === 'number' || typeof record.statusCode === 'number')
        ? 'HTTP ' + String(record.status ?? record.statusCode) : ''
    ].filter(Boolean);
    if (parts.length) return parts.join(' · ');
    try { return JSON.stringify(record).slice(0, 300); } catch { return 'error objek'; }
  }
  return String(error ?? 'tanpa detail');
};

const NETWORK_ERROR_PATTERN = /failed to fetch|networkerror|network request failed|load failed|fetch failed|econnrefused|enotfound|err_internet_disconnected|socket hang up/i;

const isNetworkErrorMessage = (message: string): boolean => NETWORK_ERROR_PATTERN.test(message);

const firstLineSummary = (value: string, max = 240): string => {
  const line = (value || '').split(/\r?\n/).find((part) => part.trim()) ?? '';
  return line.trim().slice(0, max);
};

// Ringkasan satu baris untuk log Cloud Sync: tanpa stack trace panjang.
// Error jaringan menampilkan ringkasan + host + status koneksi browser.
const formatConciseCloudError = (error: unknown): string => {
  const raw = error instanceof Error
    ? (error.name && error.name !== 'Error' ? error.name + ': ' : '') + error.message
    : describeCloudError(error);
  const summary = firstLineSummary(raw) || 'tanpa detail';
  if (!isNetworkErrorMessage(raw) && !isNetworkErrorMessage(summary)) return summary;
  const online = typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean'
    ? navigator.onLine : true;
  return summary
    + ' · host=' + supabaseHost
    + ' · koneksi: ' + (online ? 'online' : 'offline')
    + (online ? ' · host tidak dapat dijangkau' : '');
};

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';

interface GeminiCallOptions {
  json?: boolean;
  onStatus?: (message: string) => void;
  signal?: AbortSignal;
}

const createAbortError = () => new DOMException('Proses dibatalkan oleh pengguna.', 'AbortError');

const throwIfAborted = (signal?: AbortSignal) => {
  if (signal?.aborted) throw createAbortError();
};

const isAbortError = (error: unknown): boolean =>
  error instanceof DOMException ? error.name === 'AbortError' : false;

const readGeminiErrorBody = async (response: Response): Promise<string> => {
  try {
    const body = await response.text();
    return (body || response.statusText || 'tanpa detail').slice(0, 600);
  } catch {
    return response.statusText || 'tanpa detail';
  }
};

// 429 sengaja tidak di-retry otomatis: langsung memicu cooldown agar tidak
// menembak API berulang kali dan memunculkan banner merah berturut-turut.
const isRetryableGeminiStatus = (status: number) =>
  status === 0 || status === 408 || status >= 500;

// Cooldown global setelah HTTP 429. Semua panggilan Gemini berikutnya
// (transkrip, kalibrasi, sintesis, live caption) menunggu selama ini.
const GEMINI_RATE_LIMIT_COOLDOWN_MS = 45_000;
const GEMINI_HIGH_DEMAND_COOLDOWN_MS = 10_000;
const GEMINI_HIGH_DEMAND_BACKOFF_MS = 1_500;
// Global deduplication for 503 high-demand warnings: only one warning per 3-minute window.
const GEMINI_503_DEDUP_MS = 3 * 60_000; // 3 menit global
let geminiHighDemandLastLogTime = 0;
let geminiHighDemandAttemptCount = 0;
const logGeminiHighDemandOnce = () => {
  const now = Date.now();
  // Hitung setiap percobaan 503 untuk tracking.
  geminiHighDemandAttemptCount += 1;

  // Jika pertama kali atau sudah >= 180 detik sejak log terakhir, mulai jendela baru.
  if (geminiHighDemandLastLogTime === 0 || (now - geminiHighDemandLastLogTime) >= GEMINI_503_DEDUP_MS) {
    const suppressedCount = geminiHighDemandAttemptCount - 1;
    geminiHighDemandLastLogTime = now;
    geminiHighDemandAttemptCount = 1; // reset counter untuk jendela baru
    const attemptInfo = suppressedCount > 0 ? ` (${suppressedCount} percobaan tertahan)` : '';
    console.warn('[ABBA] Gemini high demand (HTTP 503); mencoba key/model lain...');
    appendDiagnosticLog({
      level: 'warning',
      module: 'AI / Gemini',
      action: 'High demand (HTTP 503)',
      message: 'Gemini sedang high demand; mencoba key/model alternatif.' + attemptInfo,
      detail: 'Permintaan AI dijeda 3 menit; sistem beralih otomatis bila key/model cadangan tersedia, rekaman & transkrip live tetap berjalan.'
    });
    return;
  }

  // Dalam jendela 3 menit: tahan log baru (counter sudah di-increment di atas).
};
const geminiKeyCooldownUntil = new Map<string, number>();
let geminiCooldownLogged = false;
let geminiCooldownToastShown = false;
let geminiCooldownWasActive = false;

// Pool key yang siap dipakai saat ini (diisi dari Pengaturan).
let geminiRuntimePool: Array<{ id: string; label: string; key: string }> = [];

const configureGeminiRuntimePool = (
  entries: GeminiKeyEntry[],
  activeId: string,
  envKey = ''
) => {
  const byKey = new Map<string, { id: string; label: string; key: string }>();
  const append = (entry: { id: string; label: string; key: string }) => {
    const key = (entry.key || '').trim();
    if (!key || byKey.has(key)) return;
    byKey.set(key, { id: entry.id, label: entry.label, key });
  };
  const active = entries.find((entry) => entry.id === activeId);
  if (active) append(active);
  for (const entry of entries) {
    if (entry.id !== activeId) append(entry);
  }
  if (envKey.trim() && !byKey.has(envKey.trim())) {
    append({ id: 'env-build', label: 'Kunci build (ENV)', key: envKey.trim() });
  }
  geminiRuntimePool = [...byKey.values()];
};

const getGeminiRuntimePool = () => geminiRuntimePool;

const markGeminiKeyRateLimited = (apiKey: string, ms = GEMINI_RATE_LIMIT_COOLDOWN_MS) => {
  const key = (apiKey || '').trim();
  if (!key) return;
  geminiKeyCooldownUntil.set(key, Math.max(geminiKeyCooldownUntil.get(key) ?? 0, Date.now() + ms));
};

const geminiCooldownRemainingMs = () => {
  const pool = getGeminiRuntimePool();
  if (!pool.length) return 0;
  const now = Date.now();
  const remainders = pool.map((entry) => Math.max(0, (geminiKeyCooldownUntil.get(entry.key) ?? 0) - now));
  // Bila masih ada key yang tidak cooldown, belum perlu jeda global.
  if (remainders.some((value) => value === 0)) {
    if (geminiCooldownWasActive) {
      geminiCooldownLogged = false;
      geminiCooldownToastShown = false;
      geminiCooldownWasActive = false;
    }
    return 0;
  }
  const remaining = Math.min(...remainders);
  if (remaining > 0 && !geminiCooldownWasActive) {
    geminiCooldownWasActive = true;
  }
  if (remaining > 0 && !geminiCooldownLogged) {
    geminiCooldownLogged = true;
    appendDiagnosticLog({
      level: 'warning',
      module: 'AI / Gemini',
      action: 'Guard kuota Gemini',
      message: 'Semua Gemini API Key sedang dibatasi (HTTP 429).',
      detail: 'Permintaan AI dijeda ' + Math.ceil(remaining / 1000) + ' detik; sistem beralih otomatis bila key cadangan tersedia, rekaman & transkrip live tetap berjalan.'
    });
  }
  if (remaining <= 0 && geminiCooldownWasActive) {
    geminiCooldownLogged = false;
    geminiCooldownToastShown = false;
    geminiCooldownWasActive = false;
  }
  return remaining;
};

const extractGeminiText = (result: unknown, modelName: string): string => {
  if (!result || typeof result !== 'object' || !('candidates' in result) || !Array.isArray(result.candidates)) {
    throw new Error(`Model ${modelName} mengembalikan respons Gemini yang tidak valid.`);
  }
  const candidate = result.candidates[0];
  if (!candidate) {
    const blocked = (result as { promptFeedback?: { blockReason?: string } }).promptFeedback?.blockReason;
    throw new Error(blocked
      ? `Gemini menolak memproses berkas ini (${blocked}).`
      : `Model ${modelName} tidak menghasilkan kandidat teks.`);
  }
  const content = (candidate as { content?: { parts?: unknown[] } }).content;
  const responseParts = content && Array.isArray(content.parts) ? content.parts : [];
  const text = responseParts
    .filter((part): part is { text: string } =>
      Boolean(part && typeof part === 'object' && 'text' in part && typeof (part as { text?: unknown }).text === 'string'))
    .map((part) => part.text)
    .join('\n')
    .trim();
  if (!text) throw new Error(`Model ${modelName} tidak mengembalikan teks.`);
  return text;
};

// Satu permintaan Gemini dengan retry otomatis 1x untuk gangguan jaringan,
// rate limit sementara, dan error 5xx.
const requestGeminiModel = async (
  apiKey: string,
  modelName: string,
  body: unknown,
  onStatus?: (message: string) => void,
  signal?: AbortSignal
): Promise<string> => {
  const url = `${GEMINI_API_BASE}/models/${modelName}:generateContent?key=${encodeURIComponent(apiKey)}`;
  let lastError: Error = new Error(`Gemini ${modelName} tidak merespons.`);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    throwIfAborted(signal);
    if (attempt > 0) {
      onStatus?.(`Koneksi terganggu, mencoba ulang ${modelName}...`);
      await wait(1500);
      throwIfAborted(signal);
    }
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        ...(signal ? { signal } : {})
      });
    } catch (error) {
      if (isAbortError(error)) throw createAbortError();
      lastError = new GeminiHttpError(0, `Gagal terhubung ke Gemini (${modelName}): ${error instanceof Error ? error.message : 'kesalahan jaringan'}`);
      continue;
    }
    if (response.ok) return extractGeminiText(await response.json(), modelName);
    const errorBody = await readGeminiErrorBody(response);
    if (response.status === 400 && isGeminiInvalidMediaText(errorBody)) {
      lastError = new GeminiHttpError(
        response.status,
        `Gemini ${modelName} HTTP 400: input media kosong, rusak, atau tidak valid (INVALID_ARGUMENT).`
      );
      logGeminiInvalidMediaOnce();
      break;
    }
    lastError = new GeminiHttpError(response.status, `Gemini ${modelName} HTTP ${response.status}: ${errorBody}`);
    if (response.status === 429) {
      // 429 dicatat saat rotasi key di callGeminiV1Beta; hindari log berulang di sini.
      console.warn(`[ABBA] Gemini ${modelName} kena HTTP 429; mencoba key cadangan bila tersedia.`);
    } else if (response.status === 503) {
      // 503 high demand ditangani saat rotasi key/model; hindari spam log di sini.
    } else {
      console.error(`[ABBA] Gemini ${modelName} gagal (HTTP ${response.status}):`, errorBody);
      appendDiagnosticLog({
        level: 'error',
        module: 'AI / Gemini',
        action: 'Panggilan Gemini (' + modelName + ')',
        message: 'Permintaan Gemini gagal (HTTP ' + response.status + ').',
        detail: 'HTTP ' + response.status + ' · ' + humanizeGeminiErrorBody(errorBody)
      });
    }
    if (response.status === 503) break;
    if (!isRetryableGeminiStatus(response.status)) break;
  }
  throw lastError;
};

const callGeminiV1Beta = async (
  preferredKey: string,
  parts: any[],
  options: GeminiCallOptions = {}
): Promise<string> => {
  const pool = getGeminiRuntimePool();
  const orderedPool = preferredKey
    ? [
        ...pool.filter((entry) => entry.key === preferredKey.trim()),
        ...pool.filter((entry) => entry.key !== preferredKey.trim())
      ]
    : pool;
  const candidates = orderedPool.length
    ? orderedPool
    : preferredKey
      ? [{ id: 'preferred', label: 'API Key', key: preferredKey.trim() }]
      : [];
  if (!candidates.length) throw new GeminiKeyMissingError();

  // Bila semua key sedang cooldown, hentikan otomatis tanpa menyentuh API.
  const globalCooldown = geminiCooldownRemainingMs();
  if (globalCooldown > 0 && candidates.every((entry) => (geminiKeyCooldownUntil.get(entry.key) ?? 0) > Date.now())) {
    throw new GeminiCooldownError(globalCooldown);
  }

  const body = {
    contents: [{ role: 'user', parts }],
    ...(options.json ? { generationConfig: { responseMimeType: 'application/json' } } : {})
  };
  const chain = [GEMINI_TRANSCRIBE_MODEL, ...GEMINI_FALLBACK_MODELS]
    .filter((name) => !GEMINI_UNSUPPORTED_MODEL_PATTERN.test(name));
  const allFailures: string[] = [];
  let lastRateLimitError: Error | null = null;

  for (const keyEntry of candidates) {
    const key = (keyEntry.key || '').trim();
    if (!key) continue;
    if ((geminiKeyCooldownUntil.get(key) ?? 0) > Date.now()) continue;

    const failures: string[] = [];
    let rateLimited = false;
    let keyRejected = false;
    let highDemandCount = 0;
    let modelAttemptCount = 0;
    for (const modelName of chain) {
      throwIfAborted(options.signal);
      if (geminiUnavailableModels.has(modelName)) continue;
      modelAttemptCount += 1;
      try {
        options.onStatus?.('Memproses dengan ' + modelName + '...');
        return await requestGeminiModel(key, modelName, body, options.onStatus, options.signal);
      } catch (error) {
        if (isAbortError(error)) throw createAbortError();
        if (isGeminiMediaInputError(error)) throw error;
        const message = error instanceof Error ? error.message : String(error);
        const status = error instanceof GeminiHttpError ? error.status : 0;
        const rejected = status === 401 || status === 403
          || /api key not valid|api_key_invalid|permission_denied|unauthenticated|API key expired/i.test(message);
        if (rejected) {
          keyRejected = true;
          break;
        }
        if (status === 429 || error instanceof GeminiCooldownError) {
          markGeminiKeyRateLimited(key);
          rateLimited = true;
          lastRateLimitError = error instanceof Error ? error : new GeminiHttpError(429, message);
          break;
        }
        if (status === 503 || /high demand|overloaded|service unavailable|temporarily unavailable/i.test(message)) {
          highDemandCount += 1;
          logGeminiHighDemandOnce();
          failures.push(modelName + ': high demand (HTTP 503)');
          await wait(GEMINI_HIGH_DEMAND_BACKOFF_MS);
          continue;
        }
        if (status === 404 || /not found|not supported|does not exist|unknown model/i.test(message)) {
          geminiUnavailableModels.add(modelName);
          console.warn(`[ABBA] Model ${modelName} tidak tersedia; dilewati pada panggilan berikutnya.`);
          continue;
        }
        console.error(`[ABBA] Model ${modelName} gagal (status ${status}):`, message);
        failures.push(modelName + ': ' + message);
      }
    }

    if (modelAttemptCount > 0 && highDemandCount === modelAttemptCount) {
      // Semua model pada key ini high demand: jeda singkat, lalu coba key cadangan.
      markGeminiKeyRateLimited(key, GEMINI_HIGH_DEMAND_COOLDOWN_MS);
      lastRateLimitError = new GeminiHttpError(503, 'Gemini high demand (HTTP 503)');
      continue;
    }

    if (rateLimited) {
      // Coba key cadangan berikutnya (jika ada) sebelum menyerah.
      continue;
    }
    if (keyRejected) {
      continue;
    }
    allFailures.push(...failures);
  }

  const cooldownRemaining = geminiCooldownRemainingMs();
  if (cooldownRemaining > 0) {
    throw new GeminiCooldownError(cooldownRemaining);
  }
  if (lastRateLimitError) throw lastRateLimitError;
  const summary = allFailures.join(' | ') || 'Tidak ada model yang tersedia.';
  appendDiagnosticLog({
    level: 'error',
    module: 'AI / Gemini',
    action: 'Rantai fallback model Gemini',
    message: 'Semua model Gemini gagal memproses permintaan.',
    detail: summary
  });
  throw new Error(`Gemini tidak dapat memproses permintaan. ${summary}`);
};

type FileKind = 'audio' | 'image' | 'pdf' | 'text' | 'office';

const getFileExtension = (file: File) => file.name.split('.').pop()?.toLowerCase() || '';

const AUDIO_EXTENSIONS = ['mp3', 'm4a', 'wav', 'ogg', 'webm', 'aac', 'opus', 'amr', '3gp', 'flac'];

const getFileKind = (file: File): FileKind | null => {
  const extension = getFileExtension(file);
  if (AUDIO_EXTENSIONS.includes(extension)) return 'audio';
  if (['jpg', 'jpeg', 'png', 'webp'].includes(extension || '')) return 'image';
  if (extension === 'pdf') return 'pdf';
  if (['txt', 'csv'].includes(extension)) return 'text';
  if (['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'].includes(extension)) return 'office';
  return null;
};

const getInlineMimeType = (file: File) => {
  if (file.type) return file.type;
  const extension = file.name.split('.').pop()?.toLowerCase();
  const mimeTypes: Record<string, string> = {
    mp3: 'audio/mpeg',
    m4a: 'audio/mp4',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    webm: 'audio/webm',
    aac: 'audio/aac',
    opus: 'audio/opus',
    amr: 'audio/amr',
    '3gp': 'audio/3gpp',
    flac: 'audio/flac',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    pdf: 'application/pdf',
    txt: 'text/plain',
    csv: 'text/csv',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ppt: 'application/vnd.ms-powerpoint',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  };
  return mimeTypes[extension || ''] || 'application/octet-stream';
};

// Tipe audio yang diterima Gemini API secara langsung.
const GEMINI_NATIVE_AUDIO_MIME: Record<string, string> = {
  mp3: 'audio/mp3',
  wav: 'audio/wav',
  aac: 'audio/aac',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  opus: 'audio/ogg'
};

// Format WhatsApp/kontainer lain: MIME asli hanya dipakai bila konversi WAV gagal.
const GEMINI_FALLBACK_AUDIO_MIME: Record<string, string> = {
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  webm: 'audio/webm',
  '3gp': 'audio/3gpp',
  amr: 'audio/amr'
};

const isGeminiNativeAudioFile = (file: File) =>
  Boolean(GEMINI_NATIVE_AUDIO_MIME[getFileExtension(file)]);

const resolveGeminiAudioMimeType = (file: File): string => {
  const extension = getFileExtension(file);
  if (GEMINI_NATIVE_AUDIO_MIME[extension]) return GEMINI_NATIVE_AUDIO_MIME[extension];
  if (GEMINI_FALLBACK_AUDIO_MIME[extension]) return GEMINI_FALLBACK_AUDIO_MIME[extension];
  const declared = getInlineMimeType(file).toLowerCase();
  if (declared.includes('aac')) return 'audio/aac';
  if (declared.includes('mpeg') || declared.includes('mp3')) return 'audio/mp3';
  if (declared.includes('mp4') || declared.includes('m4a')) return 'audio/mp4';
  if (declared.includes('opus') || declared.includes('ogg')) return 'audio/ogg';
  if (declared.includes('flac')) return 'audio/flac';
  if (declared.includes('wav')) return 'audio/wav';
  if (declared.includes('webm')) return 'audio/webm';
  if (declared.includes('amr')) return 'audio/amr';
  if (declared.includes('3gpp')) return 'audio/3gpp';
  return 'audio/aac';
};

// Validasi Blob audio sebelum decode/kirim ke Gemini: ukuran > 0, Blob valid,
// dan MIME type audio. Melempar AudioValidationError dengan pesan jelas.
const validateAudioBlob = (blob: Blob | null | undefined, label = 'audio'): void => {
  if (!blob || typeof blob !== 'object' || typeof blob.size !== 'number' || typeof blob.slice !== 'function') {
    throw new AudioValidationError('Data ' + label + ' tidak valid atau kosong. Rekaman asli tetap tersimpan bila tersedia.');
  }
  if (blob.size <= 0) {
    throw new AudioValidationError('Data ' + label + ' kosong (0 byte) sehingga tidak dapat diproses. Rekaman asli tetap tersimpan bila tersedia.');
  }
  const mime = (blob.type || '').split(';')[0].trim().toLowerCase();
  const extension = blob instanceof File ? getFileExtension(blob) : '';
  const audioMime = mime.startsWith('audio/') || mime === 'application/ogg' || mime === 'video/webm';
  if (audioMime) return;
  const genericMime = !mime || mime === 'application/octet-stream';
  if (genericMime && extension && AUDIO_EXTENSIONS.includes(extension)) return;
  throw new AudioValidationError('MIME type ' + label + ' tidak dikenali sebagai audio ("' + (mime || 'kosong') + '"). Rekaman asli tetap tersimpan bila tersedia.');
};

// Dekode audio ke PCM. Safari/beberapa WebView menolak opsi sampleRate pada
// AudioContext, jadi selalu ada fallback ke AudioContext biasa.
const decodeAudioBlob = async (blob: Blob): Promise<AudioBuffer> => {
  validateAudioBlob(blob);
  if (typeof AudioContext === 'undefined') {
    throw new Error('Browser ini tidak mendukung Web Audio API untuk membaca audio.');
  }
  let data: ArrayBuffer;
  try {
    data = await blob.arrayBuffer();
  } catch (error) {
    throw new AudioValidationError('Data audio tidak valid atau kosong dan tidak dapat dibaca. '
      + (error instanceof Error ? error.message : String(error)));
  }
  if (!data || data.byteLength <= 0) {
    throw new AudioValidationError('Data audio kosong (0 byte) sehingga tidak dapat diproses. Rekaman asli tetap tersimpan bila tersedia.');
  }
  let buffer: AudioBuffer | null = null;
  try {
    const preferred = new AudioContext({ sampleRate: AUDIO_SAMPLE_RATE });
    try {
      buffer = await preferred.decodeAudioData(data.slice(0));
    } finally {
      void preferred.close().catch(() => undefined);
    }
  } catch (error) {
    console.warn('[ABBA] Dekode 16 kHz gagal, memakai sample rate bawaan perangkat:', error instanceof Error ? error.name : 'Error');
  }
  if (buffer) return buffer;
  const fallback = new AudioContext();
  try {
    return await fallback.decodeAudioData(data);
  } catch (error) {
    const reason = error instanceof Error ? (error.name || 'EncodingError') : 'EncodingError';
    throw new AudioValidationError('Data audio rusak atau tidak dapat didekode (' + reason + '). '
      + 'Transkripsi otomatis dihentikan; rekaman asli tetap tersimpan bila tersedia.');
  } finally {
    void fallback.close().catch(() => undefined);
  }
};

const parseXml = (xml: string, fileName: string) => {
  const document = new DOMParser().parseFromString(xml, 'application/xml');
  if (document.querySelector('parsererror')) throw new Error(`${fileName} berisi XML yang tidak valid.`);
  return document;
};

const getXmlTextNodes = (document: Document | Element, tagName: string) =>
  Array.from(document.getElementsByTagNameNS('*', tagName)).map((node) => node.textContent || '');

const extractOfficeText = async (file: File): Promise<string> => {
  const extension = getFileExtension(file);
  if (extension === 'xlsx' || extension === 'docx' || extension === 'pptx') {
    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(file);

    if (extension === 'docx') {
      const documentXml = zip.file('word/document.xml');
      if (!documentXml) throw new Error('Dokumen Word tidak memiliki isi yang dapat dibaca.');
      const xml = parseXml(await documentXml.async('text'), file.name);
      return Array.from(xml.getElementsByTagNameNS('*', 'p'))
        .map((paragraph) => getXmlTextNodes(paragraph, 't').join(''))
        .filter(Boolean)
        .join('\n')
        .trim();
    }

    if (extension === 'pptx') {
      const slideFiles = Object.keys(zip.files)
        .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
        .sort((left, right) => Number(left.match(/slide(\d+)/)?.[1]) - Number(right.match(/slide(\d+)/)?.[1]));
      const slideTexts = await Promise.all(slideFiles.map(async (name, index) => {
        const slide = zip.file(name);
        if (!slide) return '';
        const xml = parseXml(await slide.async('text'), file.name);
        const paragraphs = Array.from(xml.getElementsByTagNameNS('*', 'p'))
          .map((paragraph) => getXmlTextNodes(paragraph, 't').join(''))
          .filter(Boolean);
        return `Slide ${index + 1}: ${paragraphs.join('\n')}`;
      }));
      return slideTexts.filter(Boolean).join('\n');
    }

    const workbookXml = zip.file('xl/workbook.xml');
    const sharedStringsXml = zip.file('xl/sharedStrings.xml');
    if (!workbookXml) throw new Error('Workbook Excel tidak memiliki struktur yang dapat dibaca.');
    const sharedStrings = sharedStringsXml
      ? Array.from(parseXml(await sharedStringsXml.async('text'), file.name).getElementsByTagNameNS('*', 'si'))
        .map((item) => getXmlTextNodes(item, 't').join(''))
      : [];
    const sheetFiles = Object.keys(zip.files)
      .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
      .sort((left, right) => Number(left.match(/sheet(\d+)/)?.[1]) - Number(right.match(/sheet(\d+)/)?.[1]));
    const sheets = await Promise.all(sheetFiles.map(async (name, index) => {
      const sheetFile = zip.file(name);
      if (!sheetFile) return '';
      const sheet = parseXml(await sheetFile.async('text'), file.name);
      const rows = Array.from(sheet.getElementsByTagNameNS('*', 'row')).map((row) =>
        Array.from(row.getElementsByTagNameNS('*', 'c')).map((cell) => {
          const value = cell.getElementsByTagNameNS('*', 'v').item(0)?.textContent || '';
          const inlineText = getXmlTextNodes(cell, 't').join('');
          return cell.getAttribute('t') === 's' ? sharedStrings[Number(value)] || '' : inlineText || value;
        }).filter(Boolean).join(' | ')
      ).filter(Boolean);
      return rows.length ? `Sheet ${index + 1}:\n${rows.join('\n')}` : '';
    }));
    return sheets.filter(Boolean).join('\n\n');
  }

  if (extension === 'xls') {
    const XLSX = await import('@e965/xlsx');
    const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const sheets = workbook.SheetNames.map((name) => {
      const sheet = workbook.Sheets[name];
      return sheet ? `${name}:\n${XLSX.utils.sheet_to_csv(sheet)}` : '';
    }).filter(Boolean);
    if (!sheets.length) throw new Error('Workbook Excel tidak memiliki sheet yang dapat dibaca.');
    return sheets.join('\n\n');
  }
  if (extension === 'doc' || extension === 'ppt') {
    throw new Error(`Format Office .${extension} lama memerlukan Kunci AI. Simpan ulang sebagai .${extension}x untuk ekstraksi lokal.`);
  }
  throw new Error(`Ekstraksi lokal untuk .${extension} belum tersedia.`);
};

const extractPdfText = async (file: File): Promise<string> => {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  const document = await pdfjs.getDocument({
    data: await file.arrayBuffer(),
  }).promise;
  const pageTexts: string[] = [];
  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber);
    const content = await page.getTextContent();
    const text = content.items
      .map((item) => 'str' in item ? item.str : '')
      .filter(Boolean)
      .join(' ');
    if (text.trim()) pageTexts.push(`Halaman ${pageNumber}:\n${text.trim()}`);
  }
  return pageTexts.join('\n\n');
};

const formatFileSize = (bytes: number) => {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const readFileAsBase64 = (file: File): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => {
    if (typeof reader.result !== 'string') {
      reject(new Error(`File ${file.name} tidak dapat dibaca.`));
      return;
    }
    const base64 = reader.result.split(',')[1];
    if (!base64) {
      reject(new Error(`Data file ${file.name} tidak valid.`));
      return;
    }
    resolve(base64);
  };
  reader.onerror = () => reject(reader.error || new Error(`File ${file.name} tidak dapat dibaca.`));
  reader.readAsDataURL(file);
});

const readBlobAsBase64 = (blob: Blob, fileName: string): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => {
    if (typeof reader.result !== 'string') {
      reject(new Error(`File ${fileName} tidak dapat dibaca.`));
      return;
    }
    const base64 = reader.result.split(',')[1];
    if (!base64) {
      reject(new Error(`Data file ${fileName} tidak valid.`));
      return;
    }
    resolve(base64);
  };
  reader.onerror = () => reject(reader.error || new Error(`File ${fileName} tidak dapat dibaca.`));
  reader.readAsDataURL(blob);
});

const getAudioDuration = (file: File): Promise<number> => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(file);
  const audio = new Audio();
  const timeout = window.setTimeout(() => {
    audio.src = '';
    URL.revokeObjectURL(url);
    reject(new Error(`Durasi audio ${file.name} tidak dapat dibaca.`));
  }, 30000);
  const cleanup = () => {
    window.clearTimeout(timeout);
    audio.removeAttribute('src');
    audio.load();
    URL.revokeObjectURL(url);
  };
  audio.preload = 'metadata';
  audio.onloadedmetadata = () => {
    const duration = audio.duration;
    cleanup();
    if (Number.isFinite(duration) && duration > 0) resolve(duration);
    else reject(new Error(`Durasi audio ${file.name} tidak valid.`));
  };
  audio.onerror = () => {
    cleanup();
    reject(new Error(`Browser tidak dapat membaca metadata audio ${file.name}.`));
  };
  audio.src = url;
});

// Baca durasi audio dengan aman (tidak melempar error) untuk memperkirakan
// kebutuhan memori sebelum dekode penuh file rapat panjang.
const getAudioDurationSafe = (blob: Blob, timeoutMs = 8000): Promise<number> => new Promise((resolve) => {
  let objectUrl = '';
  const audio = new Audio();
  let settled = false;
  const finish = (value: number) => {
    if (settled) return;
    settled = true;
    window.clearTimeout(timer);
    audio.onloadedmetadata = null;
    audio.onerror = null;
    audio.removeAttribute('src');
    try { audio.load(); } catch { /* abaikan */ }
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    resolve(value);
  };
  const timer = window.setTimeout(() => finish(Number.NaN), timeoutMs);
  try { objectUrl = URL.createObjectURL(blob); } catch { finish(Number.NaN); return; }
  audio.preload = 'metadata';
  audio.onloadedmetadata = () => {
    const duration = audio.duration;
    finish(Number.isFinite(duration) && duration > 0 ? duration : Number.NaN);
  };
  audio.onerror = () => finish(Number.NaN);
  audio.src = objectUrl;
});

// Menulis WAV mono 16-bit langsung dari view sampel supaya pemrosesan chunk
// tidak menggandakan memori (tanpa AudioBuffer tambahan per potongan).
const encodeMonoPcmWavFromSamples = (samples: Float32Array, sampleRate: number): Blob => {
  const wavBuffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(wavBuffer);
  const writeString = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index));
  };
  writeString(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let index = 0; index < samples.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, samples[index]));
    view.setInt16(44 + index * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
  }
  return new Blob([wavBuffer], { type: 'audio/wav' });
};

const encodeMonoPcmWav = (audioBuffer: AudioBuffer): Blob =>
  encodeMonoPcmWavFromSamples(audioBuffer.getChannelData(0), audioBuffer.sampleRate);

const formatAudioTimestamp = (seconds: number) => {
  const wholeSeconds = Math.floor(seconds);
  const hours = Math.floor(wholeSeconds / 3600);
  const minutes = Math.floor((wholeSeconds % 3600) / 60);
  const remainingSeconds = wholeSeconds % 60;
  return [hours, minutes, remainingSeconds].map((part) => part.toString().padStart(2, '0')).join(':');
};

const wait = (milliseconds: number) => new Promise((resolve) => window.setTimeout(resolve, milliseconds));

const timestampToSeconds = (timestamp: string): number => {
  const parts = timestamp.split(':').map((part) => Number(part));
  let total = 0;
  for (const part of parts) total = total * 60 + (Number.isFinite(part) ? part : 0);
  return total;
};

const normalizeTranscriptKey = (text: string): string =>
  text.toLowerCase().replace(/\s+/g, ' ').replace(/[^\p{L}\p{N} ]/gu, '').trim();

// Gabungkan transkrip lama + baru tanpa duplikat. Teks yang sama dalam jarak
// 12 detik dianggap tumpang-tindih antar-potongan audio (overlap 2 detik)
// sehingga kalimat batas bagian tidak muncul dua kali.
const mergeTranscriptSegments = (
  existing: TranscriptSegment[],
  incoming: TranscriptSegment[]
): TranscriptSegment[] => {
  const merged: TranscriptSegment[] = [];
  const seenByText = new Map<string, number[]>();
  for (const segment of [...existing, ...incoming]) {
    const text = segment.text.trim();
    if (!text) continue;
    const key = normalizeTranscriptKey(text);
    const seconds = timestampToSeconds(segment.timestamp);
    const times = seenByText.get(key) ?? [];
    if (times.some((value) => Math.abs(value - seconds) <= 12)) continue;
    times.push(seconds);
    seenByText.set(key, times);
    merged.push({ ...segment, text });
  }
  return merged.sort((left, right) => timestampToSeconds(left.timestamp) - timestampToSeconds(right.timestamp));
};

const captureFileSignature = (file: File): string =>
  [file.name, file.size, file.lastModified].join('|');


// Ekstensi nama file mengikuti MIME blob agar Gemini menerima mimeType yang benar.
const getAudioExtensionFromBlob = (blob: Blob): string => {
  const type = (blob.type || '').toLowerCase();
  if (type.includes('mp4') || type.includes('m4a')) return 'm4a';
  if (type.includes('mpeg') || type.includes('mp3')) return 'mp3';
  if (type.includes('aac')) return 'aac';
  if (type.includes('ogg') || type.includes('opus')) return 'ogg';
  if (type.includes('wav')) return 'wav';
  if (type.includes('amr')) return 'amr';
  if (type.includes('3gpp')) return '3gp';
  return 'webm';
};

interface AudioArchiveRecord {
  key: string;
  namespace: string;
  meetingId: string;
  fileName: string;
  mimeType: string;
  size: number;
  savedAt: number;
  blob: Blob;
}

const getAudioArchiveKey = (namespace: string, meetingId: string) => namespace + ':' + meetingId;

// IndexedDB khusus audio ('abba_audio_store'): rekaman tetap awet setelah refresh.
const openAudioArchiveDatabase = (): Promise<IDBDatabase> => new Promise((resolve, reject) => {
  if (typeof indexedDB === 'undefined') {
    reject(new Error('IndexedDB tidak tersedia di browser ini.'));
    return;
  }
  const request = indexedDB.open(AUDIO_ARCHIVE_DB_NAME, 1);
  request.onupgradeneeded = () => {
    const database = request.result;
    if (!database.objectStoreNames.contains(AUDIO_ARCHIVE_STORE)) {
      database.createObjectStore(AUDIO_ARCHIVE_STORE, { keyPath: 'key' });
    }
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error || new Error('Arsip audio tidak dapat dibuka.'));
});

const saveRecordingArchive = async (record: AudioArchiveRecord): Promise<void> => {
  const database = await openAudioArchiveDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(AUDIO_ARCHIVE_STORE, 'readwrite');
      transaction.objectStore(AUDIO_ARCHIVE_STORE).put(record);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error('Arsip audio gagal disimpan.'));
      transaction.onabort = () => reject(transaction.error || new Error('Penyimpanan arsip audio dibatalkan.'));
    });
  } finally {
    database.close();
  }
};

const loadRecordingArchive = async (namespace: string, meetingId: string): Promise<Blob | null> => {
  try {
    const database = await openAudioArchiveDatabase();
    try {
      return await new Promise<Blob | null>((resolve, reject) => {
        const request = database.transaction(AUDIO_ARCHIVE_STORE, 'readonly')
          .objectStore(AUDIO_ARCHIVE_STORE)
          .get(getAudioArchiveKey(namespace, meetingId));
        request.onsuccess = () => {
          const record = request.result as AudioArchiveRecord | undefined;
          resolve(record?.blob && record.blob.size > 0 ? record.blob : null);
        };
        request.onerror = () => reject(request.error || new Error('Arsip audio tidak dapat dibaca.'));
      });
    } finally {
      database.close();
    }
  } catch (error) {
    console.warn('[ABBA] Arsip audio tidak dapat dibaca:', error);
    return null;
  }
};

const deleteRecordingArchive = async (namespace: string, meetingId: string): Promise<void> => {
  try {
    const database = await openAudioArchiveDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction(AUDIO_ARCHIVE_STORE, 'readwrite');
        transaction.objectStore(AUDIO_ARCHIVE_STORE).delete(getAudioArchiveKey(namespace, meetingId));
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error || new Error('Arsip audio gagal dihapus.'));
      });
    } finally {
      database.close();
    }
  } catch (error) {
    console.warn('[ABBA] Arsip audio gagal dihapus:', error);
  }
};

// Jaga kuota browser: arsip audio lama dipangkas otomatis sehingga hanya sesi
// terbaru yang tersimpan. Metadata rapat tidak pernah dihapus di sini.
const pruneRecordingArchives = async (namespace: string, keepMeetingIds: string[]): Promise<void> => {
  try {
    const database = await openAudioArchiveDatabase();
    try {
      const records = await new Promise<AudioArchiveRecord[]>((resolve, reject) => {
        const request = database.transaction(AUDIO_ARCHIVE_STORE, 'readonly')
          .objectStore(AUDIO_ARCHIVE_STORE)
          .getAll();
        request.onsuccess = () => resolve((request.result as AudioArchiveRecord[]) ?? []);
        request.onerror = () => reject(request.error || new Error('Arsip audio tidak dapat dibaca.'));
      });
      const keep = new Set(keepMeetingIds.map((meetingId) => getAudioArchiveKey(namespace, meetingId)));
      const stale = records
        .filter((record) => record.namespace === namespace && !keep.has(record.key))
        .sort((left, right) => right.savedAt - left.savedAt)
        .slice(Math.max(0, MAX_STORED_AUDIO_SESSIONS - keep.size));
      if (!stale.length) return;
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction(AUDIO_ARCHIVE_STORE, 'readwrite');
        const store = transaction.objectStore(AUDIO_ARCHIVE_STORE);
        for (const record of stale) store.delete(record.key);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error || new Error('Arsip audio lama gagal dipangkas.'));
      });
    } finally {
      database.close();
    }
  } catch (error) {
    console.warn('[ABBA] Pemangkasan arsip audio dilewati:', error);
  }
};

// Konversi rekaman ke MP3 mono 32 kbps / 22.05 kHz (±240 KB per menit) memakai lamejs.
// Resampling lewat OfflineAudioContext agar hasilnya konstan di semua perangkat.
let lastMp3ConvertWarningAt = 0;
const MP3_CONVERT_WARNING_DEDUP_MS = 60_000;
const logMp3ConvertFailure = (error: unknown) => {
  const now = Date.now();
  if (now - lastMp3ConvertWarningAt < MP3_CONVERT_WARNING_DEDUP_MS) return;
  lastMp3ConvertWarningAt = now;
  const detail = firstLineSummary(describeDiagnosticError(error), 200);
  console.warn('[ABBA] Konversi MP3 gagal; rekaman asli disimpan sebagai fallback:', detail);
  appendDiagnosticLog({
    level: 'warning',
    module: 'Audio & Lokal',
    action: 'Konversi audio ke MP3',
    message: 'Konversi MP3 gagal; rekaman asli disimpan sebagai fallback.',
    detail
  });
};

const encodeBlobToMp3 = async (source: Blob): Promise<Blob> => {
  validateAudioBlob(source);
  const buffer = await decodeAudioBlob(source);
  if (!buffer.length) throw new AudioValidationError('Data audio kosong sehingga tidak dapat dikonversi ke MP3. Rekaman asli tetap tersimpan bila tersedia.');
  const OfflineContext = window.OfflineAudioContext
    || (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  if (!OfflineContext) throw new Error('Browser ini tidak mendukung konversi MP3.');
  const frameCount = Math.max(1, Math.ceil(buffer.duration * MP3_SAMPLE_RATE));
  const offline = new OfflineContext(1, frameCount, MP3_SAMPLE_RATE);
  const node = offline.createBufferSource();
  node.buffer = buffer;
  node.connect(offline.destination);
  node.start(0);
  const rendered = await offline.startRendering();
  const samples = rendered.getChannelData(0);
  const encoder = new Mp3Encoder(1, MP3_SAMPLE_RATE, MP3_BITRATE_KBPS);
  const parts: Uint8Array[] = [];
  let block = 0;
  for (let offset = 0; offset < samples.length; offset += MP3_BLOCK_SIZE) {
    const end = Math.min(offset + MP3_BLOCK_SIZE, samples.length);
    const pcm = new Int16Array(end - offset);
    for (let index = offset; index < end; index += 1) {
      const value = Math.max(-1, Math.min(1, samples[index]));
      pcm[index - offset] = value < 0 ? value * 0x8000 : value * 0x7fff;
    }
    const chunk = encoder.encodeBuffer(pcm);
    if (chunk.length > 0) parts.push(new Uint8Array(chunk));
    block += 1;
    // Beri napas ke UI tiap 64 blok agar halaman tidak membeku saat encoding lama.
    if (block % 64 === 0) await new Promise((resolve) => window.setTimeout(resolve, 0));
  }
  const tail = encoder.flush();
  if (tail.length > 0) parts.push(new Uint8Array(tail));
  return new Blob(parts as BlobPart[], { type: 'audio/mpeg' });
};

const readFileAsText = (file: File): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
  reader.onerror = () => reject(reader.error || new Error(`File ${file.name} tidak dapat dibaca.`));
  reader.readAsText(file);
});

const parseJsonObject = (text: string): Record<string, unknown> => {
  const json = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const start = json.indexOf('{');
  const end = json.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('Respons Gemini tidak berisi JSON yang valid.');
  const parsed: unknown = JSON.parse(json.slice(start, end + 1));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Format respons Gemini tidak valid.');
  }
  return parsed as Record<string, unknown>;
};

const LIST_MARKER_PATTERN = /^\s*(?:[-*\u2022\u00b7\u2013\u2014]+|\d{1,2}[.)]|\(\d{1,2}\)|[a-zA-Z][.)])\s+/;

const cleanKeyPoint = (value: string): string =>
  value.replace(LIST_MARKER_PATTERN, '').replace(/\s+/g, ' ').trim();

const normalizeGeneratedNotes = (value: Record<string, unknown>): GeneratedNotes => {
  const actionItems = Array.isArray(value.action_items)
    ? value.action_items
      .map((item): ActionItem | null => {
        if (typeof item === 'string') return { task: item, done: false };
        if (!item || typeof item !== 'object') return null;
        const action = item as { task?: unknown; done?: unknown };
        return typeof action.task === 'string'
          ? { task: action.task, done: typeof action.done === 'boolean' ? action.done : false }
          : null;
      })
      .filter((item): item is ActionItem => item !== null)
    : [];
  return {
    executive_summary: typeof value.executive_summary === 'string' ? value.executive_summary : '',
    key_points: Array.isArray(value.key_points)
      ? value.key_points
        .filter((point): point is string => typeof point === 'string')
        .map(cleanKeyPoint)
        .filter(Boolean)
      : [],
    action_items: actionItems,
  };
};

const compressImageFile = async (file: File): Promise<File> => {
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const imageUrl = URL.createObjectURL(file);
    const imageElement = new window.Image();
    imageElement.onload = () => {
      URL.revokeObjectURL(imageUrl);
      resolve(imageElement);
    };
    imageElement.onerror = () => {
      URL.revokeObjectURL(imageUrl);
      reject(new Error(`Gambar ${file.name} tidak dapat dibuka.`));
    };
    imageElement.src = imageUrl;
  });
  const scale = Math.min(1, 1600 / image.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas tidak tersedia untuk kompresi gambar.');
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => result ? resolve(result) : reject(new Error(`Gambar ${file.name} gagal dikompres.`)),
      'image/jpeg',
      0.8
    );
  });
  const jpegName = file.name.replace(/\.[^.]+$/, '.jpg');
  return new File([blob], jpegName, { type: 'image/jpeg', lastModified: file.lastModified });
};

const normalizeStoredMeeting = (value: unknown): Meeting | null => {
  if (!value || typeof value !== 'object') return null;
  const meeting = value as Partial<Meeting>;
  if (typeof meeting.id !== 'string' || typeof meeting.title !== 'string') return null;

  return {
    id: meeting.id,
    title: meeting.title,
    description: typeof meeting.description === 'string' ? meeting.description : null,
    meeting_date: typeof meeting.meeting_date === 'string' ? meeting.meeting_date : new Date().toISOString(),
    createdAt: typeof meeting.createdAt === 'string' && meeting.createdAt
      ? meeting.createdAt
      : (typeof meeting.meeting_date === 'string' && meeting.meeting_date ? meeting.meeting_date : new Date().toISOString()),
    updatedAt: typeof meeting.updatedAt === 'string' && meeting.updatedAt
      ? meeting.updatedAt
      : (typeof meeting.meeting_date === 'string' && meeting.meeting_date ? meeting.meeting_date : new Date().toISOString()),
    status: typeof meeting.status === 'string' ? meeting.status : 'draft',
    ...(typeof meeting.transcript === 'string' ? { transcript: meeting.transcript } : {}),
    ...(typeof meeting.executive_summary === 'string' ? { executive_summary: meeting.executive_summary } : {}),
    ...(Array.isArray(meeting.key_points) ? { key_points: meeting.key_points.filter((point): point is string => typeof point === 'string') } : {}),
    ...(Array.isArray(meeting.action_items) ? {
      action_items: meeting.action_items.filter((item): item is ActionItem =>
        Boolean(item && typeof item.task === 'string' && typeof item.done === 'boolean')
      )
    } : {}),
    ...(typeof meeting.audio_file_name === 'string' ? { audio_file_name: meeting.audio_file_name } : {}),
    ...(typeof meeting.audio_mime_type === 'string' ? { audio_mime_type: meeting.audio_mime_type } : {}),
    ...(typeof meeting.viewer_code === 'string' ? { viewer_code: meeting.viewer_code } : {}),
    ...(Array.isArray(meeting.speakers) ? { speakers: meeting.speakers.filter((s): s is string => typeof s === 'string') } : {})
  };
};

const openMeetingDatabase = (): Promise<IDBDatabase> => new Promise((resolve, reject) => {
  const request = window.indexedDB.open(MEETING_DATABASE, 4);
  request.onupgradeneeded = () => {
    const database = request.result;
    if (!database.objectStoreNames.contains(SESSIONS_STORE)) {
      const store = database.createObjectStore(SESSIONS_STORE, { keyPath: 'key' });
      store.createIndex('namespace', 'namespace', { unique: false });
    }
    if (!database.objectStoreNames.contains('app_meta_store')) {
      database.createObjectStore('app_meta_store', { keyPath: 'key' });
    }
    if (database.objectStoreNames.contains('invitation_keys_store')) {
      database.deleteObjectStore('invitation_keys_store');
    }
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error || new Error('Database sesi tidak dapat dibuka.'));
});

const openLegacyAudioDatabase = (): Promise<IDBDatabase> => new Promise((resolve, reject) => {
  const request = window.indexedDB.open(LEGACY_AUDIO_DATABASE, 1);
  request.onupgradeneeded = () => {
    if (!request.result.objectStoreNames.contains(LEGACY_AUDIO_STORE)) {
      request.result.createObjectStore(LEGACY_AUDIO_STORE);
    }
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error || new Error('Database audio lama tidak dapat dibuka.'));
});

const loadStoredSessions = async (namespace: string): Promise<StoredSessionRecord[]> => {
  const database = await openMeetingDatabase();
  try {
    return await new Promise<StoredSessionRecord[]>((resolve, reject) => {
      const request = database.transaction(SESSIONS_STORE, 'readonly')
        .objectStore(SESSIONS_STORE)
        .index('namespace')
        .getAll(namespace);
      request.onsuccess = () => resolve(request.result as StoredSessionRecord[]);
      request.onerror = () => reject(request.error || new Error('Data sesi tidak dapat dibaca.'));
    });
  } finally {
    database.close();
  }
};

const saveMeetingsToIndexedDB = async (
  namespace: string,
  meetings: Meeting[],
  importedAudio = new Map<string, Blob>()
) => {
  const database = await openMeetingDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(SESSIONS_STORE, 'readwrite');
      const store = transaction.objectStore(SESSIONS_STORE);
      const request = store.index('namespace').getAll(namespace);
      request.onsuccess = () => {
        const existingById = new Map(
          (request.result as StoredSessionRecord[]).map((record) => [record.meeting.id, record])
        );
        const nextIds = new Set(meetings.map((meeting) => meeting.id));
        for (const meeting of meetings) {
          const previous = existingById.get(meeting.id);
          if (previous
            && !importedAudio.has(meeting.id)
            && JSON.stringify(previous.meeting) === JSON.stringify(meeting)) continue;
          const audioBlob = importedAudio.get(meeting.id) || previous?.audioBlob;
          const record: StoredSessionRecord = {
            key: `${namespace}:${meeting.id}`,
            namespace,
            meeting,
            ...(audioBlob ? { audioBlob } : {})
          };
          store.put(record);
        }
        for (const previous of existingById.values()) {
          if (!nextIds.has(previous.meeting.id)) store.delete(previous.key);
        }
      };
      request.onerror = () => reject(request.error || new Error('Data sesi gagal disiapkan untuk disimpan.'));
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error('Data sesi gagal disimpan.'));
      transaction.onabort = () => reject(transaction.error || new Error('Penyimpanan data sesi dibatalkan.'));
    });
  } finally {
    database.close();
  }
};

const migrateLegacyAudio = async (
  namespace: string,
  meetingIds: string[],
  includeUnscoped: boolean
): Promise<{ audio: Map<string, Blob>; migratedKeys: string[] }> => {
  const audio = new Map<string, Blob>();
  const migratedKeys: string[] = [];
  if (!meetingIds.length) return { audio, migratedKeys };
  const database = await openLegacyAudioDatabase();
  try {
    await Promise.all(meetingIds.map(async (meetingId) => {
      const keys = [`${namespace}:${meetingId}`, ...(includeUnscoped ? [meetingId] : [])];
      for (const key of keys) {
        const blob = await new Promise<Blob | null>((resolve, reject) => {
          const request = database.transaction(LEGACY_AUDIO_STORE, 'readonly')
            .objectStore(LEGACY_AUDIO_STORE)
            .get(key);
          request.onsuccess = () => resolve(request.result instanceof Blob ? request.result : null);
          request.onerror = () => reject(request.error || new Error('Audio lama tidak dapat dibaca.'));
        });
        if (blob) {
          audio.set(meetingId, blob);
          migratedKeys.push(key);
          break;
        }
      }
    }));
    return { audio, migratedKeys };
  } finally {
    database.close();
  }
};

const removeLegacyAudio = async (keys: string[]) => {
  if (!keys.length) return;
  const database = await openLegacyAudioDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(LEGACY_AUDIO_STORE, 'readwrite');
      const store = transaction.objectStore(LEGACY_AUDIO_STORE);
      keys.forEach((key) => store.delete(key));
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error('Audio lama tidak dapat dibersihkan.'));
      transaction.onabort = () => reject(transaction.error || new Error('Pembersihan audio lama dibatalkan.'));
    });
  } finally {
    database.close();
  }
};

const migrateLegacySessions = async (
  namespace: string,
  namespaceStorageKey: string,
  includeGlobalLegacy: boolean
): Promise<Meeting[]> => {
  const sourceKeys = [
    namespaceStorageKey,
    ...(includeGlobalLegacy ? [LEGACY_MEETINGS_STORAGE_KEY, ...LEGACY_MEETINGS_STORAGE_KEYS] : [])
  ];
  const legacyMeetings = new Map<string, Meeting>();
  const keysToRemove: string[] = [];
  for (const key of sourceKeys) {
    const saved = localStorage.getItem(key);
    if (saved === null) continue;
    const parsed: unknown = JSON.parse(saved);
    if (!Array.isArray(parsed)) {
      throw new Error(`Data sesi pada "${key}" tidak valid.`);
    }
    parsed
      .map(normalizeStoredMeeting)
      .filter((meeting): meeting is Meeting => meeting !== null)
      .forEach((meeting) => {
        if (!legacyMeetings.has(meeting.id)) legacyMeetings.set(meeting.id, meeting);
      });
    keysToRemove.push(key);
  }

  const existingRecords = await loadStoredSessions(namespace);
  const meetingsById = new Map(existingRecords.map((record) => [record.meeting.id,
    record.audioBlob && !record.meeting.audio_file_name
      ? {
        ...record.meeting,
        audio_file_name: `rekaman.${record.audioBlob.type.includes('mp4') ? 'm4a' : 'webm'}`,
        audio_mime_type: record.audioBlob.type
      }
      : record.meeting
  ]));
  for (const meeting of legacyMeetings.values()) {
    if (!meetingsById.has(meeting.id)) meetingsById.set(meeting.id, meeting);
  }
  const meetings = [...meetingsById.values()]
    .sort((left, right) => meetingTimestamp(right) - meetingTimestamp(left));
  if (keysToRemove.length) {
    const meetingIdsWithoutAudio = [...legacyMeetings.keys()].filter((id) =>
      !existingRecords.some((record) => record.meeting.id === id && record.audioBlob)
    );
    const migrated = await migrateLegacyAudio(namespace, meetingIdsWithoutAudio, includeGlobalLegacy);
    const meetingsWithAudioMetadata = meetings.map((meeting) => {
      const audio = migrated.audio.get(meeting.id);
      return audio && !meeting.audio_file_name
        ? {
          ...meeting,
          audio_file_name: `rekaman.${audio.type.includes('mp4') ? 'm4a' : 'webm'}`,
          audio_mime_type: audio.type
        }
        : meeting;
    });
    await saveMeetingsToIndexedDB(namespace, meetingsWithAudioMetadata, migrated.audio);
    await removeLegacyAudio(migrated.migratedKeys);
    keysToRemove.forEach((key) => localStorage.removeItem(key));
    return meetingsWithAudioMetadata.sort(
      (left, right) => meetingTimestamp(right) - meetingTimestamp(left)
    );
  }
  return meetings;
};

const storeMeetingAudio = async (namespace: string, meetingId: string, audioBlob: Blob): Promise<boolean> => {
  const database = await openMeetingDatabase();
  try {
    // Cek kuota penyimpanan sebelum menyimpan (proaktif)
    if (navigator.storage && navigator.storage.estimate) {
      const estimate = await navigator.storage.estimate();
      const usagePercent = estimate.quota
        ? Math.round(((estimate.usage || 0) / estimate.quota) * 100)
        : 0;
      if (usagePercent >= STORAGE_SAFE_PERCENT) {
        return false;
      }
    }

    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(SESSIONS_STORE, 'readwrite');
      const store = transaction.objectStore(SESSIONS_STORE);
      const key = `${namespace}:${meetingId}`;
      const request = store.get(key);
      request.onsuccess = () => {
        const record = request.result as StoredSessionRecord | undefined;
        if (!record) {
          transaction.abort();
          reject(new Error('Sesi rapat tidak ditemukan untuk menyimpan audio.'));
          return;
        }
        record.audioBlob = audioBlob;
        store.put(record);
      };
      request.onerror = () => reject(request.error || new Error('Data sesi audio tidak dapat dibaca.'));
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error('Audio gagal disimpan.'));
      transaction.onabort = () => reject(transaction.error || new Error('Penyimpanan audio dibatalkan.'));
    });
    return true;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'QuotaExceededError') {
      return false;
    }
    throw err;
  } finally {
    database.close();
  }
};

const clearCompletedAudioBlobs = async (namespace: string): Promise<number> => {
  const database = await openMeetingDatabase();
  let cleared = 0;
  try {
    const records = await new Promise<StoredSessionRecord[]>((resolve, reject) => {
      const request = database.transaction(SESSIONS_STORE, 'readonly')
        .objectStore(SESSIONS_STORE)
        .index('namespace')
        .getAll(namespace);
      request.onsuccess = () => resolve(request.result as StoredSessionRecord[]);
      request.onerror = () => reject(request.error || new Error('Gagal membaca data sesi.'));
    });
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(SESSIONS_STORE, 'readwrite');
      const store = transaction.objectStore(SESSIONS_STORE);
      for (const record of records) {
        if (record.meeting.status === 'completed' && record.audioBlob) {
          const updatedRecord: StoredSessionRecord = {
            key: record.key,
            namespace: record.namespace,
            meeting: record.meeting,
          };
          store.put(updatedRecord);
          cleared += 1;
        }
      }
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error('Gagal membersihkan audio lama.'));
      transaction.onabort = () => reject(transaction.error || new Error('Pembersihan audio lama dibatalkan.'));
    });
    return cleared;
  } finally {
    database.close();
  }
};

const getMeetingAudio = async (namespace: string, meetingId: string): Promise<Blob | null> => {
  const database = await openMeetingDatabase();
  try {
    return await new Promise<Blob | null>((resolve, reject) => {
      const request = database.transaction(SESSIONS_STORE, 'readonly')
        .objectStore(SESSIONS_STORE)
        .get(`${namespace}:${meetingId}`);
      request.onsuccess = () => {
        const record = request.result as StoredSessionRecord | undefined;
        resolve(record?.audioBlob instanceof Blob ? record.audioBlob : null);
      };
      request.onerror = () => reject(request.error || new Error('Audio tidak dapat dibaca.'));
    });
  } finally {
    database.close();
  }
};

const migrateSessionNamespace = async (fromNamespace: string, toNamespace: string) => {
  const database = await openMeetingDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(SESSIONS_STORE, 'readwrite');
      const store = transaction.objectStore(SESSIONS_STORE);
      const index = store.index('namespace');
      const sourceRequest = index.getAll(fromNamespace);
      const destinationRequest = index.getAll(toNamespace);
      let sourceRecords: StoredSessionRecord[] | null = null;
      let destinationRecords: StoredSessionRecord[] | null = null;
      const migrate = () => {
        if (!sourceRecords || !destinationRecords) return;
        const destinationById = new Map(destinationRecords.map((record) => [record.meeting.id, record]));
        for (const source of sourceRecords) {
          const destination = destinationById.get(source.meeting.id);
          store.put({
            key: `${toNamespace}:${source.meeting.id}`,
            namespace: toNamespace,
            meeting: destination?.meeting || source.meeting,
            ...(destination?.audioBlob || source.audioBlob
              ? { audioBlob: destination?.audioBlob || source.audioBlob }
              : {})
          } satisfies StoredSessionRecord);
          store.delete(source.key);
        }
      };
      sourceRequest.onsuccess = () => {
        sourceRecords = sourceRequest.result as StoredSessionRecord[];
        migrate();
      };
      destinationRequest.onsuccess = () => {
        destinationRecords = destinationRequest.result as StoredSessionRecord[];
        migrate();
      };
      sourceRequest.onerror = () => reject(sourceRequest.error || new Error('Namespace sesi lama tidak dapat dibaca.'));
      destinationRequest.onerror = () => reject(destinationRequest.error || new Error('Namespace sesi baru tidak dapat dibaca.'));
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error('Namespace sesi gagal dipindahkan.'));
      transaction.onabort = () => reject(transaction.error || new Error('Pemindahan namespace sesi dibatalkan.'));
    });
  } finally {
    database.close();
  }
};

const blobToDataUrl = (blob: Blob): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => typeof reader.result === 'string'
    ? resolve(reader.result)
    : reject(new Error('Audio tidak dapat disiapkan untuk backup.'));
  reader.onerror = () => reject(reader.error || new Error('Audio tidak dapat dibaca.'));
  reader.readAsDataURL(blob);
});

const dataUrlToBlob = (dataUrl: string): Blob => {
  const match = dataUrl.match(/^data:([^;,]+)?;base64,([\s\S]*)$/);
  if (!match) throw new Error('Format data audio di backup tidak valid.');
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type: match[1] || 'application/octet-stream' });
};

const isBackupMeeting = (value: unknown): value is Meeting & { audio_data?: string } => {
  if (!value || typeof value !== 'object') return false;
  const meeting = value as Partial<Meeting> & { audio_data?: unknown };
  return typeof meeting.id === 'string'
    && typeof meeting.title === 'string'
    && (typeof meeting.description === 'string' || meeting.description === null)
    && typeof meeting.meeting_date === 'string'
    && typeof meeting.status === 'string'
    && (meeting.transcript === undefined || typeof meeting.transcript === 'string')
    && (meeting.executive_summary === undefined || typeof meeting.executive_summary === 'string')
    && (meeting.key_points === undefined || (Array.isArray(meeting.key_points) && meeting.key_points.every((point) => typeof point === 'string')))
    && (meeting.action_items === undefined || (Array.isArray(meeting.action_items) && meeting.action_items.every((item) =>
      item && typeof item.task === 'string' && typeof item.done === 'boolean'
    )))
    && (meeting.audio_file_name === undefined || typeof meeting.audio_file_name === 'string')
    && (meeting.audio_mime_type === undefined || typeof meeting.audio_mime_type === 'string')
    && (meeting.viewer_code === undefined || typeof meeting.viewer_code === 'string')
    && (meeting.audio_data === undefined || typeof meeting.audio_data === 'string');
};

const isTokenRecord = (value: unknown): value is TokenRecord => {
  if (!value || typeof value !== 'object') return false;
  const record = value as Partial<TokenRecord>;
  return typeof record.id === 'string'
    && typeof record.hash === 'string'
    && /^[a-f0-9]{64}$/.test(record.hash)
    && typeof record.label === 'string'
    && (record.role === 'MASTER' || record.role === 'OPERATOR')
    && (record.expiresAt === null || typeof record.expiresAt === 'number')
    && typeof record.active === 'boolean';
};

const isAuthSession = (value: unknown): value is AuthSession => {
  if (!value || typeof value !== 'object') return false;
  const session = value as Partial<AuthSession>;
  return typeof session.id === 'string'
    && typeof session.hash === 'string'
    && /^[a-f0-9]{64}$/.test(session.hash)
    && (session.role === 'MASTER' || session.role === 'OPERATOR')
    && (session.expiresAt === null || typeof session.expiresAt === 'number');
};

type ToastKind = 'success' | 'info' | 'warning' | 'error';

interface ToastEntry {
  id: string;
  message: string;
  type: ToastKind;
}

interface OutputHistoryEntry {
  id: string;
  fileName: string;
  time: string;
  size: string;
}

interface AppMetaRecord {
  key: string;
  selectedMeetingId: string | null;
  updatedAt: number;
}

const APP_META_STORE = 'app_meta_store';
const MEETINGS_SNAPSHOT_PREFIX = 'abba_meetings_state_';
const SELECTED_MEETING_PREFIX = 'abba_selected_meeting_';
const OUTPUT_HISTORY_STORAGE = 'abba_output_history';
const LANGUAGE_STORAGE = 'abba_app_language';
// Kunci kanonik lintas perangkat: metadata rapat & sesi aktif selalu tercermin
// di sini agar tidak hilang saat refresh (sinkron juga ke Supabase).
const MEETINGS_STORAGE_V1 = 'abba_meetings_v1';
const SELECTED_MEETING_STORAGE_V1 = 'abba_selected_meeting_id';
// DirectoryHandle disimpan di IndexedDB supaya izin folder tetap dikenali
// setelah aplikasi ditutup dan dibuka kembali (auto-save senyap).
const DIRECTORY_HANDLE_DB = 'abba_directory_store';
const DIRECTORY_HANDLE_STORE = 'handles';
const DIRECTORY_HANDLE_KEY = 'output_folder';
const LIVE_CAPTION_STORAGE = 'abba_live_caption_enabled';
const ACCEPTED_INGEST_EXTENSIONS = [
  '.mp3', '.m4a', '.wav', '.ogg', '.webm', '.aac', '.opus', '.amr', '.3gp', '.flac',
  '.jpg', '.jpeg', '.png', '.webp', '.pdf', '.txt', '.csv', '.docx', '.xlsx', '.pptx'
];

const tailText = (value: string, max = LIVE_INTERIM_MAX_CHARS): string => {
  const clean = value.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return '…' + clean.slice(clean.length - max).replace(/^\s+/, '');
};

const countWords = (value: string): number =>
  value.trim().split(/\s+/).filter(Boolean).length;

// Urutan COMMAND CENTER: rapat dengan aktivitas terbaru selalu paling atas.
const meetingTimestamp = (meeting: Meeting): number => {
  const parsed = Date.parse(meeting.updatedAt ?? '') || Date.parse(meeting.meeting_date) || 0;
  return Number.isFinite(parsed) ? parsed : 0;
};

const sortMeetingsDesc = (list: Meeting[]): Meeting[] =>
  [...list].sort((left, right) => meetingTimestamp(right) - meetingTimestamp(left));

const formatRelativeTime = (iso: string, lang: AppLanguage): string => {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return '';
  const diffMs = Math.max(0, Date.now() - then);
  const minutes = Math.floor(diffMs / 60000);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (minutes < 1) return lang === 'id' ? 'baru saja' : 'just now';
  if (minutes < 60) return lang === 'id' ? minutes + ' menit lalu' : minutes + ' min ago';
  if (hours < 24) return lang === 'id' ? hours + ' jam lalu' : hours + ' h ago';
  if (days < 7) return lang === 'id' ? days + ' hari lalu' : days + ' d ago';
  if (days < 30) return lang === 'id' ? Math.floor(days / 7) + ' minggu lalu' : Math.floor(days / 7) + ' w ago';
  return lang === 'id' ? Math.floor(days / 30) + ' bulan lalu' : Math.floor(days / 30) + ' mo ago';
};

// Hanya kolom teks yang boleh masuk localStorage: audio mentah tidak pernah
// diserialisasi sehingga kuota teks tetap kecil (< 500 KB untuk ratusan rapat).
const serializeMeetingsSnapshot = (meetings: Meeting[]): string => JSON.stringify(
  meetings.map((meeting) => ({
    id: meeting.id,
    title: meeting.title,
    description: meeting.description,
    meeting_date: meeting.meeting_date,
    createdAt: meeting.createdAt,
    updatedAt: meeting.updatedAt,
    status: meeting.status,
    transcript: meeting.transcript,
    executive_summary: meeting.executive_summary,
    key_points: meeting.key_points,
    action_items: meeting.action_items,
    audio_file_name: meeting.audio_file_name,
    audio_mime_type: meeting.audio_mime_type,
    viewer_code: meeting.viewer_code,
    speakers: meeting.speakers
  }))
);

const shiftTimestamp = (timestamp: string, offsetSeconds: number) => {
  const parts = timestamp.split(':').map((part) => Number(part));
  let total = 0;
  for (const part of parts) total = total * 60 + (Number.isFinite(part) ? part : 0);
  return formatAudioTimestamp(total + offsetSeconds);
};

const createViewerCode = (): string => {
  const bytes = new Uint8Array(VIEWER_CODE_LENGTH);
  window.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => VIEWER_CODE_ALPHABET[byte % VIEWER_CODE_ALPHABET.length]).join('');
};

const normalizeViewerCode = (value: string) =>
  value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, VIEWER_CODE_LENGTH);

const generateRecoveryKey = (): string => {
  const block = () => Math.random().toString(36).slice(2, 6).toUpperCase().padEnd(4, 'X');
  return 'RECOVERY-' + block() + '-' + block() + '-' + block();
};

const getDecodeMemoryBudgetBytes = (): number => {
  const deviceMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  const gigabytes = typeof deviceMemory === 'number' && deviceMemory > 0 ? deviceMemory : 4;
  return Math.min(
    MAX_DECODE_MEMORY_BUDGET_BYTES,
    Math.max(MIN_DECODE_MEMORY_BUDGET_BYTES, gigabytes * 1024 * 1024 * 1024 * 0.25)
  );
};

const findLocalViewerMeeting = (code: string): Meeting | null => {
  const candidateKeys = [MEETINGS_STORAGE_V1, ...Object.keys(localStorage).filter((key) => key.startsWith(MEETINGS_SNAPSHOT_PREFIX))];
  for (const key of candidateKeys) {
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
      if (!Array.isArray(parsed)) continue;
      for (const item of parsed) {
        const meeting = normalizeStoredMeeting(item);
        if (meeting?.viewer_code && normalizeViewerCode(meeting.viewer_code) === code) return meeting;
      }
    } catch {
      // snapshot rusak diabaikan
    }
  }
  return null;
};

const fetchMeetingByViewerCode = async (rawCode: string): Promise<Meeting | null> => {
  const code = normalizeViewerCode(rawCode);
  if (!VIEWER_CODE_PATTERN.test(code)) return null;
  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase.rpc('get_meeting_by_viewer_code', { p_code: code });
      if (error) console.warn('Kode viewer tidak dapat diverifikasi lewat Supabase:', error.message);
      const row: unknown = Array.isArray(data) ? data[0] : data;
      const meeting = row ? normalizeStoredMeeting(row) : null;
      if (meeting) return meeting;
    } catch (error) {
      console.warn('Permintaan viewer Supabase gagal, memakai arsip lokal:', error);
    }
  }
  return findLocalViewerMeeting(code);
};

const SMART_TITLE_MAX_WORDS = 6;

// Judul dianggap belum layak bila kosong, terlalu pendek, atau hanya kode/angka.
const needsSmartMeetingTitle = (title: string): boolean => {
  const trimmed = (title ?? '').trim();
  if (!trimmed) return true;
  if (trimmed.length <= 4) return true;
  return /^[\d\W_]+$/.test(trimmed);
};

// Ambil maksimal 6 kata pertama dari kalimat pembuka ringkasan eksekutif.
const buildSmartMeetingTitle = (summary: string): string => {
  const clean = (summary ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const firstSentence = clean.split(/[.!?]/)[0] ?? clean;
  const words = firstSentence
    .replace(/["'“”‘’()\[\]]/g, '')
    .split(' ')
    .filter(Boolean)
    .slice(0, SMART_TITLE_MAX_WORDS);
  let title = words.join(' ').replace(/[,;:\-–—]+$/, '').trim();
  if (title.length > 70) title = title.slice(0, 70).trim();
  if (!title) return '';
  return title.charAt(0).toUpperCase() + title.slice(1);
};

const sanitizeFileName = (value: string) =>
  value.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '_').replace(/_+/g, '_').slice(0, 60) || 'Sesi';

const fileStamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');

const meetingFileStamp = (date: Date = new Date()): string => {
  const pad = (part: number) => String(part).padStart(2, '0');
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + '_' + pad(date.getHours()) + '-' + pad(date.getMinutes());
};

const downloadBlobFile = (data: Blob | string, fileName: string) => {
  const blob = typeof data === 'string' ? new Blob([data], { type: 'application/json' }) : data;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
};

const isDirectoryPickerSupported = () => {
  const picker = (window as unknown as WindowWithFileSystemAccess).showDirectoryPicker;
  return 'showDirectoryPicker' in window && typeof picker === 'function';
};

const ensureDirectoryPermission = async (handle: OutputDirectoryHandle): Promise<boolean> => {
  if (!handle.queryPermission) return true;
  const current = await handle.queryPermission({ mode: 'readwrite' });
  if (current === 'granted') return true;
  if (!handle.requestPermission) return false;
  return (await handle.requestPermission({ mode: 'readwrite' })) === 'granted';
};

const writeFileToDirectory = async (
  handle: OutputDirectoryHandle,
  fileName: string,
  data: Blob | string
) => {
  const fileHandle = await handle.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(data);
  await writable.close();
};

const openDirectoryHandleDatabase = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(DIRECTORY_HANDLE_DB, 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(DIRECTORY_HANDLE_STORE)) {
        database.createObjectStore(DIRECTORY_HANDLE_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Database folder lokal tidak dapat dibuka.'));
  });

const saveDirectoryHandle = async (handle: OutputDirectoryHandle): Promise<void> => {
  const database = await openDirectoryHandleDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(DIRECTORY_HANDLE_STORE, 'readwrite');
      transaction.objectStore(DIRECTORY_HANDLE_STORE).put(handle, DIRECTORY_HANDLE_KEY);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error('Folder lokal gagal disimpan.'));
      transaction.onabort = () => reject(transaction.error || new Error('Penyimpanan folder lokal dibatalkan.'));
    });
  } finally {
    database.close();
  }
};

const loadDirectoryHandle = async (): Promise<OutputDirectoryHandle | null> => {
  if (typeof indexedDB === 'undefined') return null;
  const database = await openDirectoryHandleDatabase();
  try {
    return await new Promise<OutputDirectoryHandle | null>((resolve, reject) => {
      const request = database.transaction(DIRECTORY_HANDLE_STORE, 'readonly')
        .objectStore(DIRECTORY_HANDLE_STORE)
        .get(DIRECTORY_HANDLE_KEY);
      request.onsuccess = () => resolve((request.result as OutputDirectoryHandle | undefined) ?? null);
      request.onerror = () => reject(request.error || new Error('Folder lokal tidak dapat dibaca.'));
    });
  } finally {
    database.close();
  }
};

const LIVE_SPEECH_SUPPORTED = typeof window !== 'undefined'
  && Boolean(
    (window as WindowWithRecognition).SpeechRecognition
    || (window as WindowWithRecognition).webkitSpeechRecognition
  );

const loadAppMeta = async (namespace: string): Promise<AppMetaRecord | null> => {
  const database = await openMeetingDatabase();
  try {
    if (!database.objectStoreNames.contains(APP_META_STORE)) return null;
    return await new Promise<AppMetaRecord | null>((resolve, reject) => {
      const request = database.transaction(APP_META_STORE, 'readonly')
        .objectStore(APP_META_STORE)
        .get(namespace);
      request.onsuccess = () => resolve((request.result as AppMetaRecord | undefined) ?? null);
      request.onerror = () => reject(request.error || new Error('Meta aplikasi tidak dapat dibaca.'));
    });
  } finally {
    database.close();
  }
};

const saveAppMeta = async (record: AppMetaRecord): Promise<void> => {
  const database = await openMeetingDatabase();
  try {
    if (!database.objectStoreNames.contains(APP_META_STORE)) return;
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(APP_META_STORE, 'readwrite');
      transaction.objectStore(APP_META_STORE).put(record);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error('Meta aplikasi gagal disimpan.'));
      transaction.onabort = () => reject(transaction.error || new Error('Penyimpanan meta dibatalkan.'));
    });
  } finally {
    database.close();
  }
};

const deleteStoredAudio = async (namespace: string, meetingId: string): Promise<void> => {
  const database = await openMeetingDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(SESSIONS_STORE, 'readwrite');
      const store = transaction.objectStore(SESSIONS_STORE);
      const key = `${namespace}:${meetingId}`;
      const request = store.get(key);
      request.onsuccess = () => {
        const record = request.result as StoredSessionRecord | undefined;
        if (!record) return;
        const { audioBlob: _discarded, ...rest } = record;
        void _discarded;
        store.put(rest);
      };
      request.onerror = () => reject(request.error || new Error('Audio sesi tidak dapat dibaca.'));
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error('Audio sesi gagal dihapus.'));
      transaction.onabort = () => reject(transaction.error || new Error('Penghapusan audio dibatalkan.'));
    });
  } finally {
    database.close();
  }
};


const loggedSupabaseConfigWarnings = new Set<string>();

export default function App() {
  const [registry, setRegistry] = useState<TokenRecord[]>([]);
  const [auth, setAuth] = useState<AuthSession | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState('');
  const [loginMessage, setLoginMessage] = useState('');
  const [loginToken, setLoginToken] = useState('');
  const [loginAttempts, setLoginAttempts] = useState(0);
  const [lockedUntil, setLockedUntil] = useState(0);
  const [clockNow, setClockNow] = useState(0);
  const lockSeconds = clockNow > 0
    ? Math.max(0, Math.ceil((lockedUntil - clockNow) / 1000))
    : lockedUntil > 0 ? 60 : 0;

  const [language, setLanguage] = useState<AppLanguage>(() =>
    localStorage.getItem(LANGUAGE_STORAGE) === 'en' ? 'en' : 'id'
  );
  const t = useCallback((key: TranslationKey): string => translations[language][key], [language]);

  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [meetingsLoaded, setMeetingsLoaded] = useState(false);
  const [selectedMeetingId, setSelectedMeetingId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [toasts, setToasts] = useState<ToastEntry[]>([]);
  const [showLogPanel, setShowLogPanel] = useState(false);
  const [logFilter, setLogFilter] = useState<'all' | DiagnosticModule>('all');
  const diagnosticLogs = useSyncExternalStore(subscribeDiagnosticLogs, getDiagnosticLogSnapshot);
  const shouldAutoScrollTranscriptRef = useRef(true);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [openSettingsAccordion, setOpenSettingsAccordion] = useState<string | null>(null);
  const [guideMode, setGuideMode] = useState(false);
  const [guideStep, setGuideStep] = useState<number | null>(null);
  const [guideListOpen, setGuideListOpen] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [createLoading, setCreateLoading] = useState(false);

  const [geminiKeys, setGeminiKeys] = useState<GeminiKeyEntry[]>([]);
  const [geminiActiveId, setGeminiActiveId] = useState('');
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [apiKeyLabelDraft, setApiKeyLabelDraft] = useState('');
  const [testingGeminiKeyId, setTestingGeminiKeyId] = useState<string | null>(null);
  const [newTokenCode, setNewTokenCode] = useState('');
  const [newTokenDuration, setNewTokenDuration] = useState<'never' | '7' | '30'>('never');
  const [generatedToken, setGeneratedToken] = useState('');
  const [rotatedMasterToken, setRotatedMasterToken] = useState('');
  const [masterTokenDraft, setMasterTokenDraft] = useState('');
  const [tokenManagerError, setTokenManagerError] = useState('');

  const [isRecording, setIsRecording] = useState(false);
  const [mobileFocusState, setMobileFocusState] = useState<'idle' | 'recording_focus' | 'flushing_stop'>('idle');
  const [recordingPart, setRecordingPart] = useState(1);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recordingError, setRecordingError] = useState('');
  const [isSyncingAudio, setIsSyncingAudio] = useState(false);
  const [transcriptStatus, setTranscriptStatus] = useState('');
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioPlaybackError, setAudioPlaybackError] = useState('');
  const [audioVersion, setAudioVersion] = useState(0);
  const [audioBlobSizes, setAudioBlobSizes] = useState<Record<string, number>>({});

  const [storageUsageBytes, setStorageUsageBytes] = useState<number | null>(null);
  const [storageQuotaBytes, setStorageQuotaBytes] = useState<number | null>(null);
  const [storageEstimateUnavailable, setStorageEstimateUnavailable] = useState(false);
  const [outputFolderHandle, setOutputFolderHandle] = useState<OutputDirectoryHandle | null>(null);
  const [autoLocalSaveEnabled, setAutoLocalSaveEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('abba_local_save_auto') === '1';
    } catch {
      return false;
    }
  });
  const [recordSystemAudio, setRecordSystemAudio] = useState(false);
  const [outputHistory, setOutputHistory] = useState<OutputHistoryEntry[]>(() => {
    try {
      const saved = localStorage.getItem(OUTPUT_HISTORY_STORAGE);
      const parsed: unknown = saved ? JSON.parse(saved) : null;
      return Array.isArray(parsed)
        ? parsed.filter((entry): entry is OutputHistoryEntry =>
          Boolean(entry && typeof entry === 'object'
            && typeof (entry as OutputHistoryEntry).id === 'string'
            && typeof (entry as OutputHistoryEntry).fileName === 'string'))
        : [];
    } catch {
      return [];
    }
  });
  const [lastBackupAt, setLastBackupAt] = useState<number | null>(() => {
    const saved = localStorage.getItem(LAST_BACKUP_STORAGE);
    const parsed = saved === null ? NaN : Number(saved);
    return Number.isFinite(parsed) ? parsed : null;
  });

  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const [transcriptRenderLimit, setTranscriptRenderLimit] = useState(250);
  const [transcriptDraft, setTranscriptDraft] = useState('');
  const [transcriptMode, setTranscriptMode] = useState<'review' | 'edit'>('review');
  const [momentsOpen, setMomentsOpen] = useState(() => (typeof window !== 'undefined' && window.innerWidth <= 640 ? false : true));
  const [flashSegmentId, setFlashSegmentId] = useState<string | null>(null);
  const [pendingJumpSegmentId, setPendingJumpSegmentId] = useState<string | null>(null);
  const [correctionSegmentId, setCorrectionSegmentId] = useState<string | null>(null);
  const [correctionDraft, setCorrectionDraft] = useState('');
  const [isCorrecting, setIsCorrecting] = useState(false);
  const [summaryStyle, setSummaryStyle] = useState<SummaryStyle>('executive');
  const [isGeneratingNotes, setIsGeneratingNotes] = useState(false);
  const [copied, setCopied] = useState(false);
  const [sharePreset, setSharePreset] = useState<'all' | 'summary' | 'points' | 'actions'>('all');
  const [shareConfig, setShareConfig] = useState({ summary: true, points: true, actions: true, transcript: false });

  const [captureFiles, setCaptureFiles] = useState<CaptureFile[]>([]);
  const [isIngesting, setIsIngesting] = useState(false);
  const [ingestProgress, setIngestProgress] = useState(0);
  const [syncProgress, setSyncProgress] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isUploadOpen, setIsUploadOpen] = useState(() => typeof window === 'undefined' || window.innerWidth > 640);
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [viewerMeeting, setViewerMeeting] = useState<Meeting | null>(null);
  const [viewerCodeInput, setViewerCodeInput] = useState('');
  const [viewerError, setViewerError] = useState('');
  const [viewerLoading, setViewerLoading] = useState(false);
  const [syncQueueCount, setSyncQueueCount] = useState(0);
  // Panel hemat tampilan: kunci 'brief' | 'viewer' | 'recent'.
  // Di Android <=640px tertutup default agar layar bersih; desktop terbuka.
  const [compactPanels, setCompactPanels] = useState<Record<string, boolean>>(() =>
    typeof window !== 'undefined' && window.innerWidth <= 640
      ? ({ brief: true, viewer: true, recent: true } as Record<string, boolean>)
      : ({} as Record<string, boolean>));
  const toggleCompactPanel = (key: string) =>
    setCompactPanels((prev) => ({ ...prev, [key]: !prev[key] }));
  const isCompactCollapsed = (key: string) => Boolean(compactPanels[key]);
  // Panel khusus Android (<=768px): 'none' = fokus Live Transcript; panel lain dibuka satu per satu.
  const [androidPanel, setAndroidPanel] = useState<'none' | 'recorder' | 'upload' | 'brief' | 'recent'>('none');
  const [isAndroidPanelSheetOpen, setIsAndroidPanelSheetOpen] = useState(false);
  const openAndroidPanel = (panel: 'none' | 'recorder' | 'upload' | 'brief' | 'recent') => {
    setAndroidPanel(panel);
    setIsAndroidPanelSheetOpen(false);
    if (panel === 'none') return;
    if (panel === 'upload') {
      setIsUploadOpen(true);
      return;
    }
    setCompactPanels((prev) => ({ ...prev, [panel]: false }));
  };
  const [keyTransferToken, setKeyTransferToken] = useState('');
  const [keyCloudReady, setKeyCloudReady] = useState(false);
  const geminiKeysRef = useRef<GeminiKeyEntry[]>([]);
  const [syncErrorDetail, setSyncErrorDetail] = useState<string | null>(() => getSyncErrorDetail());
  const [liveInterim, setLiveInterim] = useState('');
  const [liveFinalPreview, setLiveFinalPreview] = useState('');
  const [isLiveListening, setIsLiveListening] = useState(false);
  const [installAvailable, setInstallAvailable] = useState(false);
  const [liveCaptionEnabled, setLiveCaptionEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(LIVE_CAPTION_STORAGE);
      if (saved === '1') return LIVE_SPEECH_SUPPORTED;
      if (saved === '0') return false;
    } catch {
      // preferensi tidak tersedia (mode privat)
    }
    // Default aktif: transkrip real-time berjalan setiap kali merekam.
    return LIVE_SPEECH_SUPPORTED;
  });
  const [micPermission, setMicPermission] = useState<'unknown' | 'granted' | 'denied' | 'prompt'>('unknown');
  const [liveSpeechNotice, setLiveSpeechNotice] = useState('');
  const [auditFindings, setAuditFindings] = useState<AuditFinding[]>([]);
  const [authTab, setAuthTab] = useState<'token' | 'email' | 'recovery'>('token');
  const [emailDraft, setEmailDraft] = useState('');
  const [passwordDraft, setPasswordDraft] = useState('');
  const [emailLoading, setEmailLoading] = useState(false);
  const [authNotice, setAuthNotice] = useState('');
  const [recoveryDraft, setRecoveryDraft] = useState('');
  const [recoveryKeyPreview, setRecoveryKeyPreview] = useState('');

  const backupRestoreRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const systemStreamRef = useRef<MediaStream | null>(null);
  const mixerContextRef = useRef<AudioContext | null>(null);
  const recordSystemAudioRef = useRef(false);
  const audioChunksRef = useRef<Blob[]>([]);
  // Blob rekaman terakhir disimpan di memori: sumber utama tombol "Sync Audio Akurat"
  // ketika IndexedDB/penyimpanan browser gagal menulis audio.
  const activeAudioBlobRef = useRef<{ meetingId: string; blob: Blob } | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserFrameRef = useRef<number | null>(null);
  const spectrumRef = useRef<HTMLDivElement | null>(null);
  const recordingIntervalRef = useRef<number | null>(null);
  const reviewListRef = useRef<HTMLDivElement | null>(null);
  const correctionInputRef = useRef<HTMLInputElement | null>(null);
  const mobileHistoryCorrectionInputRef = useRef<HTMLInputElement | null>(null);
  const resumeAutoScrollAfterCorrectionRef = useRef(true);
  const segmentRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const flashTimerRef = useRef<number | null>(null);
  // AbortController aktif untuk proses DATA INGEST agar tombol "Batal"
  // bisa menghentikan permintaan Gemini yang sedang berjalan.
  const ingestAbortRef = useRef<AbortController | null>(null);
  const meetingsRef = useRef<Meeting[]>([]);
  const selectedMeetingIdRef = useRef<string | null>(null);
  const captureFilesRef = useRef<CaptureFile[]>([]);
  const outputFolderRef = useRef<OutputDirectoryHandle | null>(null);
  // Handle folder yang langsung dipegang di memori agar penulisan file tetap
  // berjalan meski permission dari IndexedDB kadaluarsa.
  const activeDirHandleRef = useRef<OutputDirectoryHandle | null>(null);
  const recordingFileStampRef = useRef<string>('');
  const recordingPartRef = useRef<number>(1);
  const partRotationTimerRef = useRef<number | null>(null);
  const wakeLockRef = useRef<any>(null);
  const transcriptAutoSaveTimerRef = useRef<number | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const recordingStartingRef = useRef(false);
  const mobileFocusStateRef = useRef<'idle' | 'recording_focus' | 'flushing_stop'>('idle');
  const stopFlushLockRef = useRef(false);
  const micPermissionRef = useRef<'unknown' | 'granted' | 'denied' | 'prompt'>('unknown');
  const liveCaptionEnabledRef = useRef(false);
  const recordingBaselineRef = useRef<TranscriptSegment[]>([]);
  // Segmen Live Caption yang sudah dikunci & tersimpan selama rekaman berjalan.
  const liveSegmentsRef = useRef<TranscriptSegment[]>([]);
  const liveFinalRef = useRef('');
  const recordingMeetingIdRef = useRef<string | null>(null);
  const recordingStartedAtRef = useRef(0);
  const liveUtteranceStartRef = useRef<number | null>(null);
  const liveInterimRef = useRef('');
  const flushInterimToHistoryRef = useRef<() => boolean>(() => false);
  const liveContinuousTimerRef = useRef<number | null>(null);
  const lastFlushedTextRef = useRef('');
  const liveChunkPrefixRef = useRef('');
  const liveSilenceTimerRef = useRef<number | null>(null);
  const persistMeetingsRef = useRef<() => void>(() => undefined);
  const liveFallbackTimerRef = useRef<number | null>(null);
  const liveFallbackActiveRef = useRef(false);
  const liveFallbackRunIdRef = useRef(0);
  // Ingat error AI terakhir agar banner yang sama tidak muncul berulang kali.
  const lastAiErrorRef = useRef<{ message: string; at: number }>({ message: '', at: 0 });
  const installPromptRef = useRef<BeforeInstallPromptEventLike | null>(null);
  const syncSnapshotRef = useRef<Map<string, string>>(new Map());
  useEffect(() => {
    meetingsRef.current = meetings;
  }, [meetings]);

  useEffect(() => {
    selectedMeetingIdRef.current = selectedMeetingId;
  }, [selectedMeetingId]);

  useEffect(() => {
    captureFilesRef.current = captureFiles;
  }, [captureFiles]);

  useEffect(() => {
    outputFolderRef.current = outputFolderHandle;
    if (outputFolderHandle) activeDirHandleRef.current = outputFolderHandle;
  }, [outputFolderHandle]);

  useEffect(() => {
    activeDirHandleRef.current = outputFolderRef.current;
  }, []);

  // Pulihkan DirectoryHandle dari IndexedDB: izin yang sudah pernah diberikan
  // tetap berlaku sehingga rekaman berikutnya tersimpan tanpa dialog apa pun.
  useEffect(() => {
    let active = true;
    void loadDirectoryHandle()
      .then((handle) => {
        if (!active || !handle) return;
        outputFolderRef.current = handle;
        activeDirHandleRef.current = handle;
        setOutputFolderHandle(handle);
      })
      .catch((error) => console.warn('Folder lokal tersimpan tidak dapat dipulihkan:', error));
    return () => { active = false; };
  }, []);

  // Tombol "Instal Aplikasi" muncul saat browser menyiapkan PWA (Windows/Mac/Android).
  useEffect(() => {
    const handlePrompt = (event: Event) => {
      event.preventDefault();
      installPromptRef.current = event as BeforeInstallPromptEventLike;
      setInstallAvailable(true);
    };
    const handleInstalled = () => {
      installPromptRef.current = null;
      setInstallAvailable(false);
    };
    const standalone = window.matchMedia?.('(display-mode: standalone)').matches
      || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (standalone) setInstallAvailable(false);
    window.addEventListener('beforeinstallprompt', handlePrompt);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handlePrompt);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  // Status izin mikrofon disimpan di state: SpeechRecognition hanya dijalankan
  // bila izin sudah 'granted', sehingga tidak pernah memunculkan dialog baru.
  useEffect(() => {
    const apply = (state: PermissionState) => {
      const next = state === 'granted' || state === 'denied' ? state : 'prompt';
      micPermissionRef.current = next;
      setMicPermission(next);
    };
    const permissions = navigator.permissions;
    if (!permissions?.query) return;
    let status: PermissionStatus | null = null;
    let active = true;
    void permissions.query({ name: 'microphone' as PermissionName })
      .then((result) => {
        if (!active) return;
        status = result;
        apply(result.state);
        result.onchange = () => apply(result.state);
      })
      .catch(() => undefined);
    return () => {
      active = false;
      if (status) status.onchange = null;
    };
  }, []);

  useEffect(() => {
    recordSystemAudioRef.current = recordSystemAudio;
  }, [recordSystemAudio]);

  useEffect(() => {
    liveCaptionEnabledRef.current = liveCaptionEnabled;
    try {
      localStorage.setItem(LIVE_CAPTION_STORAGE, liveCaptionEnabled ? '1' : '0');
    } catch (error) {
      console.warn('Preferensi Live Caption gagal disimpan:', error);
    }
  }, [liveCaptionEnabled]);

  const pushToast = useCallback((message: string, type: ToastKind = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const isMobileViewport = typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches;
    // <=640px: toast melayang tepat di bawah capsule-nav sticky (tingginya
    // membungkus di mobile) agar tidak menimpa header; CSS memakai variabel
    // ini sebagai `top` stack (fallback 132px bila header belum ter-render).
    if (isMobileViewport) {
      const nav = document.querySelector('.capsule-nav');
      const navBottom = nav ? nav.getBoundingClientRect().bottom : 0;
      if (navBottom > 0) {
        document.documentElement.style.setProperty('--toast-top', `${Math.round(navBottom + 8)}px`);
      }
    }
    const durationMs = isMobileViewport
      ? (type === 'error' || type === 'warning' ? 3000 : 2500)
      : 4500;
    setToasts((previous) => {
      const next = [...previous, { id, message, type }];
      // Di Android batasi tumpukan agar tidak memenuhi layar; teks penuh tetap di Panel Log / title toast.
      return isMobileViewport ? next.slice(-2) : next.slice(-4);
    });
    window.setTimeout(() => {
      setToasts((previous) => previous.filter((toast) => toast.id !== id));
    }, durationMs);
  }, []);

  // Error runtime yang tidak tertangkap (render/handler async) tetap tercatat
  // di Panel Log Error agar mudah ditelusuri.
  useEffect(() => {
    const handleWindowError = (event: ErrorEvent) => {
      const networkError = isNetworkErrorMessage(event.message || '')
        || (event.error instanceof Error && isNetworkErrorMessage(event.error.message));
      appendDiagnosticLog({
        level: 'error',
        module: 'UI / Runtime',
        action: 'window.onerror',
        message: event.message || 'Kesalahan runtime tidak dikenal.',
        detail: networkError
          ? formatConciseCloudError(event.error instanceof Error ? event.error : event.message)
          : [event.filename, event.lineno ? 'baris ' + event.lineno : '', event.error instanceof Error ? event.error.stack ?? '' : '']
            .filter(Boolean).join(' · ')
      });
    };
    const handleRejection = (event: PromiseRejectionEvent) => {
      const reasonMessage = event.reason instanceof Error ? event.reason.message : String(event.reason ?? '');
      appendDiagnosticLog({
        level: 'error',
        module: 'UI / Runtime',
        action: 'unhandledrejection',
        message: 'Promise ditolak tanpa penanganan.',
        detail: isNetworkErrorMessage(reasonMessage)
          ? formatConciseCloudError(event.reason)
          : describeDiagnosticError(event.reason)
      });
    };
    window.addEventListener('error', handleWindowError);
    window.addEventListener('unhandledrejection', handleRejection);
    return () => {
      window.removeEventListener('error', handleWindowError);
      window.removeEventListener('unhandledrejection', handleRejection);
    };
  }, []);

  const initialSyncErrorLoggedRef = useRef(false);

  // Catat status konfigurasi Supabase sekali. Dalam mode lokal yang sengaja
  // (URL/key kosong) gunakan level info agar Panel Log Error tetap bersih.
  useEffect(() => {
    for (const warning of getSupabaseConfigWarnings()) {
      if (loggedSupabaseConfigWarnings.has(warning)) continue;
      loggedSupabaseConfigWarnings.add(warning);
      if (supabaseEnvIsEmpty) {
        console.info('[ABBA] ' + warning);
        appendDiagnosticLog({
          level: 'info',
          module: 'Cloud Sync',
          action: 'Konfigurasi Supabase',
          message: warning
        });
      } else {
        console.warn('[ABBA] ' + warning);
        appendDiagnosticLog({
          level: 'warning',
          module: 'Cloud Sync',
          action: 'Konfigurasi Supabase',
          message: warning
        });
      }
    }
  }, []);

  // Setiap kegagalan sinkronisasi dari lib offlineSync dicatat ke Panel Log
  // Error (modul "Cloud Sync") dengan error asli: tabel, operasi, meeting,
  // percobaan, status/code Supabase, dan keterangan dibuang/dicoba lagi.
  useEffect(() => {
    const handleSyncFailure = (event: Event) => {
      const detail = (event as CustomEvent<SyncFailureDetail>).detail;
      if (!detail) return;
      appendDiagnosticLog({
        level: detail.dropped ? 'error' : 'warning',
        module: 'Cloud Sync',
        action: 'Sinkronisasi ' + detail.table + ' · ' + detail.operation,
        message: detail.dropped
          ? 'Item antrean sync dibuang agar antrean tidak macet: ' + detail.meetingId
          : 'Sinkronisasi cloud tertunda (percobaan ' + detail.attempts + '), perubahan tetap tersimpan lokal.',
        detail: detail.detail
          + ' · tabel=' + detail.table
          + ' · operasi=' + detail.operation
          + ' · meetingId=' + detail.meetingId
          + ' · percobaan=' + detail.attempts
          + (detail.dropped ? ' · dibuang=dropped' : ' · akan dicoba ulang otomatis')
      });
      setSyncQueueCount(getSyncQueueLength());
      setSyncErrorDetail(getSyncErrorDetail());
    };
    window.addEventListener(SYNC_ERROR_EVENT, handleSyncFailure);
    return () => window.removeEventListener(SYNC_ERROR_EVENT, handleSyncFailure);
  }, []);

  // Status error antrean tersimpan (mis. setelah aplikasi dimuat ulang)
  // dicatat SEKALI saat aplikasi mulai, bukan setiap kali detail berubah.
  useEffect(() => {
    if (initialSyncErrorLoggedRef.current || !syncErrorDetail) return;
    initialSyncErrorLoggedRef.current = true;
    appendDiagnosticLog({
      level: 'error',
      module: 'Cloud Sync',
      action: 'Antrean sinkronisasi Supabase',
      message: 'Sinkronisasi cloud gagal; perubahan tetap tersimpan lokal.',
      detail: syncErrorDetail
    });
  }, [syncErrorDetail]);

  useEffect(() => {
    if (!authError) return;
    appendDiagnosticLog({
      level: 'error',
      module: 'UI / Runtime',
      action: 'Gerbang akses',
      message: 'Gerbang akses gagal dimuat.',
      detail: authError
    });
  }, [authError]);

  const localSaveReady = Boolean(outputFolderHandle) || autoLocalSaveEnabled;
  const errorLogCount = diagnosticLogs.filter((entry) => entry.level !== 'info').length;
  const filteredDiagnosticLogs = logFilter === 'all'
    ? diagnosticLogs
    : diagnosticLogs.filter((entry) => entry.module === logFilter);
  const selectedMeeting = meetings.find((meeting) => meeting.id === selectedMeetingId) ?? null;
  // Antrean impor dipisah per rapat agar file tidak terbawa ke rapat lain.
  const meetingCaptureFiles = captureFiles.filter((item) => item.meetingId === selectedMeetingId);
  const executiveSummary = selectedMeeting?.executive_summary ?? '';
  const keyPoints = selectedMeeting?.key_points ?? [];
  const actionItems = selectedMeeting?.action_items ?? [];
  const filteredMeetings = sortMeetingsDesc(meetings).filter((meeting) => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return true;
    // Cari di judul, deskripsi, isi transkrip, ringkasan, poin, dan tindak lanjut.
    return meeting.title.toLowerCase().includes(query)
      || (meeting.description ?? '').toLowerCase().includes(query)
      || (meeting.transcript ?? '').toLowerCase().includes(query)
      || (meeting.executive_summary ?? '').toLowerCase().includes(query)
      || (meeting.key_points ?? []).some((point) => point.toLowerCase().includes(query))
      || (meeting.action_items ?? []).some((item) => item.task.toLowerCase().includes(query));
  });
  const activeMasterCount = registry.filter((record) => record.role === 'MASTER' && record.active).length;
  const ambiguousSegments = segments.filter((segment) => segment.isAmbiguous);
  const backupReminder = lastBackupAt !== null && Date.now() - lastBackupAt > 7 * 24 * 60 * 60 * 1000;
  // clockNow berdetak tiap detik sehingga hitungan cooldown & backoff ikut segar.
  const aiCooldownSeconds = clockNow >= 0 ? Math.ceil(geminiCooldownRemainingMs() / 1000) : 0;
  const syncRetrySeconds = clockNow >= 0 ? Math.ceil(getSyncRetryDelayMs() / 1000) : 0;

  // Tulis snapshot metadata + transkrip ke localStorage secara sinkron agar
  // segmen terbaru langsung aman meski tab ditutup atau koneksi putus.
  const persistMeetingsSnapshotNow = useCallback((next: Meeting[]) => {
    meetingsRef.current = next;
    if (!auth) return;
    const space = getSessionNamespace(auth);
    try {
      const serialized = serializeMeetingsSnapshot(next);
      localStorage.setItem(`${MEETINGS_SNAPSHOT_PREFIX}${space}`, serialized);
      localStorage.setItem(MEETINGS_STORAGE_V1, serialized);
    } catch (error) {
      console.warn('Snapshot rapat gagal disimpan segera:', error);
    }
  }, [auth]);

  const updateMeeting = useCallback((meetingId: string, patch: Partial<Meeting>) => {
    const nowIso = new Date().toISOString();
    const next = meetingsRef.current.map((meeting) =>
      meeting.id === meetingId
        ? { ...meeting, ...patch, updatedAt: patch.updatedAt ?? nowIso }
        : meeting);
    setMeetings(next);
    persistMeetingsSnapshotNow(next);
  }, [persistMeetingsSnapshotNow]);

  useEffect(() => {
    localStorage.setItem(LANGUAGE_STORAGE, language);
  }, [language]);

  useEffect(() => {
    const update = () => setIsOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  useEffect(() => {
    const saved = localStorage.getItem(VIEWER_SESSION_STORAGE);
    if (!saved) return;
    try {
      const meeting = normalizeStoredMeeting(JSON.parse(saved));
      if (meeting) setViewerMeeting(meeting);
    } catch (error) {
      console.error('Sesi viewer tersimpan tidak valid:', error);
      localStorage.removeItem(VIEWER_SESSION_STORAGE);
    }
  }, []);

  useEffect(() => {
    const updateSyncCount = () => {
      setSyncQueueCount(getSyncQueueLength());
      setSyncErrorDetail(getSyncErrorDetail());
    };
    updateSyncCount();
    // Bersihkan antrean cloud lama dengan aman saat Cloud Sync nonaktif,
    // tanpa menghapus data rapat lokal.
    void flushSyncQueue().then(updateSyncCount);
    const handleOnline = () => {
      pushToast('Koneksi pulih — mengirim antrean sinkronisasi ke Supabase...', 'info');
      resetSyncBackoff();
      void flushSyncQueue().then(updateSyncCount);
    };
    window.addEventListener(SYNC_QUEUE_EVENT, updateSyncCount);
    window.addEventListener('online', handleOnline);
    const interval = window.setInterval(() => {
      void flushSyncQueue().then(updateSyncCount);
    }, 20000);
    return () => {
      window.removeEventListener(SYNC_QUEUE_EVENT, updateSyncCount);
      window.removeEventListener('online', handleOnline);
      window.clearInterval(interval);
    };
  }, [pushToast]);

  useEffect(() => {
    localStorage.setItem(OUTPUT_HISTORY_STORAGE, JSON.stringify(outputHistory.slice(0, 40)));
  }, [outputHistory]);

  // Cegah tab tertutup/refresh tidak sengaja saat rekaman masih berjalan.
  useEffect(() => {
    if (!isRecording) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Sebagian browser lama tetap membutuhkan returnValue terisi.
      event.returnValue = '';
      return '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isRecording]);

  const scrollTranscriptToLatest = (behavior: ScrollBehavior = 'smooth') => {
    const list = reviewListRef.current;
    shouldAutoScrollTranscriptRef.current = true;
    if (list) list.scrollTo({ top: list.scrollHeight, behavior });
  };
  const handleTranscriptListScroll = (event: React.UIEvent<HTMLDivElement>) => {
    const list = event.currentTarget;
    shouldAutoScrollTranscriptRef.current = list.scrollHeight - list.scrollTop - list.clientHeight <= 48;
  };

  useEffect(() => {
    shouldAutoScrollTranscriptRef.current = true;
  }, [selectedMeetingId]);

  useEffect(() => {
    if (!isRecording || transcriptMode !== 'review') return;
    const list = reviewListRef.current;
    if (!list || !shouldAutoScrollTranscriptRef.current) return;
    const frame = window.requestAnimationFrame(() => {
      if (shouldAutoScrollTranscriptRef.current) list.scrollTo({ top: list.scrollHeight, behavior: 'auto' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [segments, liveInterim, isRecording, transcriptMode]);

  useEffect(() => {
    let active = true;
    const initializeAuth = async () => {
      try {
        const savedRegistry = localStorage.getItem(TOKEN_REGISTRY_STORAGE);
        let tokenRegistry: TokenRecord[];
        if (savedRegistry === null) {
          tokenRegistry = [{
            id: crypto.randomUUID(),
            hash: DEFAULT_MASTER_TOKEN_HASH,
            label: 'Master',
            role: 'MASTER',
            expiresAt: null,
            active: true
          }];
          localStorage.setItem(TOKEN_REGISTRY_STORAGE, JSON.stringify(tokenRegistry));
        } else {
          const parsed: unknown = JSON.parse(savedRegistry);
          if (!Array.isArray(parsed) || !parsed.every(isTokenRecord)) {
            throw new Error('Daftar token tersimpan tidak valid.');
          }
          tokenRegistry = parsed;
          if (tokenRegistry.length === 0) {
            tokenRegistry = [{
              id: crypto.randomUUID(),
              hash: DEFAULT_MASTER_TOKEN_HASH,
              label: 'Master',
              role: 'MASTER',
              expiresAt: null,
              active: true
            }];
            localStorage.setItem(TOKEN_REGISTRY_STORAGE, JSON.stringify(tokenRegistry));
          }
        }
        const guardValue = localStorage.getItem(LOGIN_GUARD_STORAGE);
        if (guardValue) {
          const guard: unknown = JSON.parse(guardValue);
          if (guard && typeof guard === 'object') {
            const value = guard as { attempts?: unknown; lockedUntil?: unknown };
            if (typeof value.attempts === 'number' && Number.isFinite(value.attempts)) {
              setLoginAttempts(Math.max(0, value.attempts));
            }
            if (typeof value.lockedUntil === 'number' && Number.isFinite(value.lockedUntil)) {
              setLockedUntil(value.lockedUntil);
              setClockNow(Date.now());
            }
          }
        }
        if (!active) return;
        setRegistry(tokenRegistry);
        localStorage.removeItem('abba_trusted_invitation_key');
        const inviteUrl = new URL(window.location.href);
        if (inviteUrl.searchParams.has('token')) {
          inviteUrl.searchParams.delete('token');
          window.history.replaceState(null, '', `${inviteUrl.pathname}${inviteUrl.search}${inviteUrl.hash}`);
          setLoginMessage('Tautan undangan tidak lagi didukung. Masukkan kode token secara manual.');
        }
        const savedSession = localStorage.getItem(AUTH_SESSION_STORAGE);
        if (savedSession) {
          const parsedSession: unknown = JSON.parse(savedSession);
          const sessionRecord = isAuthSession(parsedSession)
            ? tokenRegistry.find((record) => record.id === parsedSession.id
              && record.hash === parsedSession.hash
              && record.role === parsedSession.role
              && record.active)
            : undefined;
          if (sessionRecord && (!sessionRecord.expiresAt || sessionRecord.expiresAt > Date.now())) {
            const validSession: AuthSession = {
              id: sessionRecord.id,
              hash: sessionRecord.hash,
              role: sessionRecord.role,
              expiresAt: sessionRecord.expiresAt
            };
            setAuth(validSession);
            localStorage.setItem(AUTH_SESSION_STORAGE, JSON.stringify(validSession));
          } else {
            localStorage.removeItem(AUTH_SESSION_STORAGE);
            if (sessionRecord?.expiresAt && sessionRecord.expiresAt <= Date.now()) {
              setLoginMessage('Token akses telah kedaluwarsa');
            }
          }
        }
      } catch (error) {
        console.error('Gagal menginisialisasi gerbang akses:', error);
        if (active) setAuthError(error instanceof Error ? error.message : 'Gerbang akses gagal dimuat.');
      } finally {
        if (active) setAuthReady(true);
      }
    };
    void initializeAuth();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const interval = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!auth?.expiresAt) return undefined;
    const expireSession = () => {
      localStorage.removeItem(AUTH_SESSION_STORAGE);
      setAuth(null);
      setLoginMessage('Token akses telah kedaluwarsa');
    };
    const timeout = window.setTimeout(expireSession, Math.max(0, auth.expiresAt - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [auth]);

  useEffect(() => {
    if (!auth) {
      setMeetings([]);
      setSelectedMeetingId(null);
      setMeetingsLoaded(false);
      return;
    }
    let active = true;
    const space = getSessionNamespace(auth);
    const snapshotKey = `${MEETINGS_SNAPSHOT_PREFIX}${space}`;
    const selectedKey = `${SELECTED_MEETING_PREFIX}${space}`;
    const load = async () => {
      let stored: Meeting[] = [];
      try {
        stored = await migrateLegacySessions(space, getLegacyMeetingsStorageKey(auth), true);
      } catch (error) {
        console.error('Migrasi sesi lama gagal:', error);
        try {
          stored = (await loadStoredSessions(space)).map((record) => record.meeting);
        } catch (fallbackError) {
          console.error('Data IndexedDB tidak dapat dibaca:', fallbackError);
        }
      }
      const byId = new Map(stored.map((meeting) => [meeting.id, meeting]));
      // Cloud sync: tarik riwayat rapat terbaru dari Supabase (lintas perangkat).
      if (isSupabaseConfigured) {
        try {
          const client = getSupabaseClient(space);
          if (client) {
            const { data, error } = await client.from('meetings').select('*').eq('namespace', space).order('meeting_date', { ascending: false });
            if (error) {
              appendDiagnosticLog({
                level: 'warning',
                module: 'Cloud Sync',
                action: 'Sinkronisasi meetings · select',
                message: 'Gagal memuat riwayat rapat dari Supabase saat mulai.',
                detail: 'Tabel meetings · operasi select · ' + formatConciseCloudError(error)
                  + ' · ' + describeSupabaseConfig()
              });
            } else if (Array.isArray(data)) {
              for (const row of data as any[]) {
                const meeting = normalizeStoredMeeting({
                  id: row.id,
                  title: row.title,
                  description: row.description,
                  meeting_date: row.meeting_date,
                  createdAt: row.created_at,
                  updatedAt: row.updated_at,
                  status: row.status,
                  transcript: row.transcript ?? undefined,
                  executive_summary: row.executive_summary ?? undefined,
                  key_points: row.key_points ?? [],
                  action_items: row.action_items ?? [],
                  speakers: row.speakers ?? [],
                  viewer_code: row.viewer_code,
                  audio_file_name: row.audio_file_name,
                  audio_mime_type: row.audio_mime_type
                });
                if (meeting && !byId.has(meeting.id)) byId.set(meeting.id, meeting);
                else if (meeting && byId.has(meeting.id)) {
                  // Merge: cloud yang lebih baru menang
                  const local = byId.get(meeting.id)!;
                  const localTs = meetingTimestamp(local);
                  const cloudTs = meetingTimestamp(meeting);
                  if (cloudTs >= localTs) byId.set(meeting.id, meeting);
                }
              }
            }
          }
        } catch (cloudError) {
          console.warn('Sinkronisasi cloud gagal:', cloudError);
          appendDiagnosticLog({
            level: 'warning',
            module: 'Cloud Sync',
            action: 'Sinkronisasi meetings · select',
            message: 'Gagal memuat riwayat rapat dari Supabase saat mulai.',
            detail: 'Tabel meetings · operasi select · ' + formatConciseCloudError(cloudError)
              + ' · ' + describeSupabaseConfig()
          });
        }
      }
      const snapshot = localStorage.getItem(snapshotKey) ?? localStorage.getItem(MEETINGS_STORAGE_V1);
      if (snapshot) {
        try {
          const parsed: unknown = JSON.parse(snapshot);
          if (Array.isArray(parsed)) {
            parsed.forEach((item) => {
              const meeting = normalizeStoredMeeting(item);
              if (!meeting) return;
              const existing = byId.get(meeting.id);
              // Snapshot lokal yang lebih baru menang agar teks rapat panjang tidak hilang.
              if (!existing || meetingTimestamp(meeting) >= meetingTimestamp(existing)) {
                byId.set(meeting.id, existing
                  ? {
                      ...existing,
                      ...meeting,
                      audio_file_name: meeting.audio_file_name ?? existing.audio_file_name,
                      audio_mime_type: meeting.audio_mime_type ?? existing.audio_mime_type
                    }
                  : meeting);
              }
            });
          }
        } catch (error) {
          console.error('Snapshot rapat di localStorage tidak valid:', error);
        }
      }
      const next = [...byId.values()].sort(
        (left, right) => meetingTimestamp(right) - meetingTimestamp(left)
      );
      let restoreId: string | null = localStorage.getItem(selectedKey)
        ?? localStorage.getItem(SELECTED_MEETING_STORAGE_V1);
      if (!restoreId) {
        try {
          const meta = await loadAppMeta(space);
          restoreId = meta?.selectedMeetingId ?? null;
        } catch (error) {
          console.error('Meta sesi aktif tidak dapat dibaca:', error);
        }
      }
      if (!active) return;
      setMeetings(next);
      setSelectedMeetingId(restoreId && next.some((meeting) => meeting.id === restoreId) ? restoreId : null);
      setMeetingsLoaded(true);
    };
    void load();
    return () => { active = false; };
  }, [auth]);

  // Riwayat permanen: metadata + segmen teks ditulis ke localStorage & IndexedDB
  // secara debounced (1.5 detik) setiap ada perubahan, lalu dipaksa flush saat
  // tab ditutup/disembunyikan agar tidak ada satu segmen pun yang hilang.
  useEffect(() => {
    if (!auth || !meetingsLoaded) return;
    const space = getSessionNamespace(auth);
    const writeTextSnapshot = () => {
      const latest = meetingsRef.current;
      try {
        localStorage.setItem(`${MEETINGS_SNAPSHOT_PREFIX}${space}`, serializeMeetingsSnapshot(latest));
        localStorage.setItem(MEETINGS_STORAGE_V1, serializeMeetingsSnapshot(latest));
      } catch (error) {
        console.error('Snapshot rapat gagal disimpan ke localStorage:', error);
      }
      void saveMeetingsToIndexedDB(space, latest)
        .catch((error) => console.error('Sinkronisasi rapat ke IndexedDB gagal:', error));
    };
    persistMeetingsRef.current = writeTextSnapshot;
    const debounceTimer = window.setTimeout(writeTextSnapshot, PERSIST_DEBOUNCE_MS);

    const previousSnapshot = syncSnapshotRef.current;
    const nextSnapshot = new Map<string, string>();
    for (const meeting of meetings) {
      const signature = JSON.stringify(meeting);
      nextSnapshot.set(meeting.id, signature);
      if (previousSnapshot.get(meeting.id) !== signature) {
        enqueueMeetingSync(auth.hash, meeting);
      }
    }
    for (const meetingId of previousSnapshot.keys()) {
      if (!nextSnapshot.has(meetingId)) enqueueMeetingDelete(auth.hash, meetingId);
    }
    syncSnapshotRef.current = nextSnapshot;
    void flushSyncQueue().then(() => setSyncQueueCount(getSyncQueueLength()));
    return () => window.clearTimeout(debounceTimer);
  }, [auth, meetings, meetingsLoaded]);

  // beforeunload tidak menunggu async: localStorage ditulis sinkron, IndexedDB
  // tetap dicoba. pagehide/visibilitychange menangani PWA & Android.
  useEffect(() => {
    const flush = () => persistMeetingsRef.current();
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('beforeunload', flush);
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('beforeunload', flush);
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  useEffect(() => {
    if (!auth) return;
    const space = getSessionNamespace(auth);
    const selectedKey = `${SELECTED_MEETING_PREFIX}${space}`;
    if (selectedMeetingId) {
      localStorage.setItem(selectedKey, selectedMeetingId);
      localStorage.setItem(SELECTED_MEETING_STORAGE_V1, selectedMeetingId);
    } else {
      localStorage.removeItem(selectedKey);
      localStorage.removeItem(SELECTED_MEETING_STORAGE_V1);
    }
    void saveAppMeta({ key: space, selectedMeetingId, updatedAt: Date.now() })
      .catch((error) => console.error('Sesi aktif gagal disimpan:', error));
  }, [auth, selectedMeetingId]);

  useEffect(() => {
    if (!auth) {
      setGeminiKeys([]);
      setGeminiActiveId('');
      setApiKeyDraft('');
      setApiKeyLabelDraft('');
      return;
    }
    const loaded = loadGeminiKeys(
      getSessionNamespace(auth),
      localStorage.getItem(getApiKeyStorageKey(auth)) ?? localStorage.getItem(LEGACY_GEMINI_API_KEY_STORAGE) ?? ''
    );
    setGeminiKeys(loaded.entries);
    setGeminiActiveId(loaded.activeId);
    setApiKeyDraft('');
    setApiKeyLabelDraft('');
  }, [auth]);

  useEffect(() => {
    geminiKeysRef.current = geminiKeys;
    if (!auth) return;
    saveGeminiKeys(getSessionNamespace(auth), geminiKeys, geminiActiveId);
    configureGeminiRuntimePool(geminiKeys, geminiActiveId, ENV_GEMINI_API_KEY);
  }, [auth, geminiKeys, geminiActiveId]);

  // Tarik daftar Gemini API Key dari cloud saat login/online (Android tidak perlu ketik ulang).
  useEffect(() => {
    if (!auth) {
      setKeyCloudReady(false);
      return;
    }
    let active = true;
    setKeyCloudReady(false);
    const pull = async () => {
      if (isSupabaseConfigured && (typeof navigator === 'undefined' || navigator.onLine)) {
        try {
          const cloud = await pullGeminiKeysFromCloud(getSessionNamespace(auth));
          if (active && cloud && cloud.entries.length) {
            const current = geminiKeysRef.current;
            const known = new Set(current.map((entry) => entry.key));
            const additions = cloud.entries.filter((entry) => !known.has(entry.key));
            if (additions.length) {
              setGeminiKeys((previous) => {
                const prevKeys = new Set(previous.map((entry) => entry.key));
                const fresh = additions.filter((entry) => !prevKeys.has(entry.key));
                return fresh.length ? [...previous, ...fresh] : previous;
              });
            }
            if (cloud.activeKey) {
              const match = [...current, ...additions].find((entry) => entry.key === cloud.activeKey);
              if (match) setGeminiActiveId((previous) => previous || match.id);
            }
          }
        } catch (error) {
          console.warn('Sinkronisasi API key dari cloud dilewati:', error instanceof Error ? error.message : error);
        }
      }
      if (active) setKeyCloudReady(true);
    };
    void pull();
    return () => { active = false; };
  }, [auth, isOnline]);

  // Simpan otomatis daftar key ke cloud saat Cloud Sync aktif (debounced, tanpa log isi key).
  useEffect(() => {
    if (!auth || !keyCloudReady || !isSupabaseConfigured) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const space = getSessionNamespace(auth);
    const timer = window.setTimeout(() => {
      void pushGeminiKeysToCloud(space, geminiKeys, geminiActiveId)
        .then((result) => {
          if (!result.ok && !result.skipped) {
            console.warn('Sinkronisasi API key ke cloud tertunda:', result.message);
          }
        })
        .catch((error) => console.warn('Sinkronisasi API key ke cloud gagal:', error instanceof Error ? error.message : error));
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [auth, keyCloudReady, geminiKeys, geminiActiveId, isOnline]);

  useEffect(() => {
    if (!auth) return;
    let active = true;
    const load = async () => {
      const sizes: Record<string, number> = {};
      for (const meeting of meetingsRef.current) {
        try {
          const namespace = getSessionNamespace(auth);
          const blob = await loadRecordingArchive(namespace, meeting.id)
            ?? await getMeetingAudio(namespace, meeting.id);
          if (blob) sizes[meeting.id] = blob.size;
        } catch (error) {
          console.error('Ukuran audio sesi tidak dapat dibaca:', error);
        }
      }
      if (active) setAudioBlobSizes(sizes);
    };
    void load();
    return () => { active = false; };
  }, [auth, meetings, audioVersion]);

  const refreshStorageEstimate = useCallback(async () => {
    if (!navigator.storage || typeof navigator.storage.estimate !== 'function') {
      setStorageEstimateUnavailable(true);
      return;
    }
    try {
      const estimate = await navigator.storage.estimate();
      setStorageUsageBytes(estimate.usage ?? 0);
      setStorageQuotaBytes(estimate.quota ?? null);
      setStorageEstimateUnavailable(false);
    } catch (error) {
      console.error('Estimasi penyimpanan tidak tersedia:', error);
      setStorageEstimateUnavailable(true);
    }
  }, []);

  useEffect(() => {
    void refreshStorageEstimate();
  }, [refreshStorageEstimate, audioVersion]);

  useEffect(() => {
    if (!selectedMeetingId) {
      setSegments([]);
      setTranscriptDraft('');
      setCorrectionSegmentId(null);
      return;
    }
    const meeting = meetingsRef.current.find((item) => item.id === selectedMeetingId);
    const text = meeting?.transcript ?? '';
    setSegments(text ? transcriptToSegments(text) : []);
    setTranscriptDraft(text);
    setTranscriptRenderLimit(250);
    setCorrectionSegmentId(null);
  }, [selectedMeetingId]);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setAudioUrl(null);
    setAudioPlaybackError('');
    if (!auth || !selectedMeetingId) return undefined;
    const load = async () => {
      try {
        const namespace = getSessionNamespace(auth);
        // Sumber audio: salinan memori -> IndexedDB sesi -> arsip audio.
        const memoryBlob = activeAudioBlobRef.current?.meetingId === selectedMeetingId
          ? activeAudioBlobRef.current.blob
          : null;
        const blob = memoryBlob
          ?? await loadRecordingArchive(namespace, selectedMeetingId)
          ?? await getMeetingAudio(namespace, selectedMeetingId);
        if (!active || !blob || blob.size === 0) return;
        objectUrl = URL.createObjectURL(blob);
        setAudioUrl(objectUrl);
      } catch (error) {
        console.error('Audio sesi tidak dapat dimuat:', error);
        if (active) setAudioPlaybackError('Audio sesi gagal dimuat dari penyimpanan lokal. Klik "Muat Ulang Audio".');
      }
    };
    void load();
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [auth, selectedMeetingId, audioVersion]);

  useEffect(() => () => {
    if (recordingIntervalRef.current !== null) window.clearInterval(recordingIntervalRef.current);
    if (analyserFrameRef.current !== null) window.cancelAnimationFrame(analyserFrameRef.current);
    mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    void audioContextRef.current?.close();
  }, []);

  const handleLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    if (lockedUntil > Date.now()) return;
    try {
      const rawToken = loginToken.trim();
      const tokenHash = await hashTokenSHA256(rawToken);
      const record = registry.find((item) => item.hash === tokenHash);
      if (record?.active && (!record.expiresAt || record.expiresAt > Date.now())) {
        const session: AuthSession = {
          id: record.id,
          hash: record.hash,
          role: record.role,
          expiresAt: record.expiresAt
        };
        localStorage.removeItem(LOGIN_GUARD_STORAGE);
        localStorage.setItem(AUTH_SESSION_STORAGE, JSON.stringify(session));
        setLoginAttempts(0);
        setLockedUntil(0);
        setLoginMessage('');
        setLoginToken('');
        setAuth(session);
        return;
      }
      const nextAttempts = loginAttempts + 1;
      const currentTime = Date.now();
      const nextLockedUntil = nextAttempts >= 5 ? currentTime + 60_000 : 0;
      setLoginAttempts(nextLockedUntil ? 0 : nextAttempts);
      setLockedUntil(nextLockedUntil);
      if (nextLockedUntil) setClockNow(currentTime);
      localStorage.setItem(LOGIN_GUARD_STORAGE, JSON.stringify({
        attempts: nextLockedUntil ? 0 : nextAttempts,
        lockedUntil: nextLockedUntil
      }));
      setLoginMessage(record?.expiresAt && record.expiresAt <= Date.now()
        ? 'Token akses telah kedaluwarsa'
        : 'Token akses tidak valid.');
    } catch (error) {
      console.error('Gagal memverifikasi token akses:', error);
      setLoginMessage('Token tidak dapat diverifikasi. Periksa dukungan Web Crypto browser.');
    }
  };

  // Login Admin/Host via Supabase Auth. Sesi direduksi menjadi hash namespace
  // lokal agar RLS Supabase tetap mengisolasi data per akun.
  const handleEmailLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    if (lockedUntil > Date.now()) return;
    const email = emailDraft.trim().toLowerCase();
    if (!email || !passwordDraft.trim()) {
      setLoginMessage('Email dan sandi wajib diisi.');
      return;
    }
    if (!isSupabaseConfigured || !supabase) {
      setLoginMessage('Login email memerlukan Supabase Auth. Isi VITE_SUPABASE_URL dan VITE_SUPABASE_PUBLISHABLE_KEY lalu build ulang.');
      return;
    }
    setEmailLoading(true);
    setLoginMessage('');
    setAuthNotice('');
    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password: passwordDraft });
      if (error || !data?.user) throw new Error(error?.message ?? 'Email atau sandi tidak valid.');
      const hash = await hashTokenSHA256('abba-email:' + email);
      const existing = registry.find((record) => record.hash === hash);
      const record: TokenRecord = existing ?? {
        id: crypto.randomUUID(),
        hash,
        label: email.toUpperCase(),
        role: 'MASTER',
        expiresAt: null,
        active: true
      };
      if (!existing) saveRegistry([...registry, record]);
      const session: AuthSession = { id: record.id, hash: record.hash, role: record.role, expiresAt: record.expiresAt };
      localStorage.setItem(AUTH_SESSION_STORAGE, JSON.stringify(session));
      setPasswordDraft('');
      setAuth(session);
    } catch (error) {
      console.error('Login email Supabase gagal:', error);
      setLoginMessage(error instanceof Error ? error.message : 'Email atau sandi tidak valid.');
    } finally {
      setEmailLoading(false);
    }
  };

  const handlePasswordReset = async () => {
    const email = emailDraft.trim().toLowerCase();
    setLoginMessage('');
    if (!email) {
      setAuthNotice('Isi kolom email terlebih dahulu, lalu kirim tautan reset.');
      return;
    }
    if (!isSupabaseConfigured || !supabase) {
      setAuthNotice('Reset sandi memerlukan Supabase Auth (VITE_SUPABASE_URL & VITE_SUPABASE_PUBLISHABLE_KEY).');
      return;
    }
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
      if (error) throw error;
      setAuthNotice('Tautan reset sandi dikirim ke ' + email + '. Periksa kotak masuk dan folder spam.');
    } catch (error) {
      console.error('Pengiriman tautan reset sandi gagal:', error);
      setAuthNotice(error instanceof Error ? error.message : 'Tautan reset sandi gagal dikirim.');
    }
  };

  const createRecoveryKey = async () => {
    try {
      const key = generateRecoveryKey();
      localStorage.setItem(RECOVERY_KEY_STORAGE, await hashTokenSHA256(key));
      setRecoveryKeyPreview(key);
      pushToast('Master Recovery Key baru dibuat. Simpan sekarang — hanya hash yang tersimpan.', 'success');
    } catch (error) {
      console.error('Master Recovery Key gagal dibuat:', error);
      pushToast('Master Recovery Key gagal dibuat.', 'error');
    }
  };

  // Pemulihan darurat: Recovery Key mengembalikan akses ke akun Master aktif.
  const handleRecoveryLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoginMessage('');
    const stored = localStorage.getItem(RECOVERY_KEY_STORAGE);
    if (!stored) {
      setLoginMessage('Master Recovery Key belum dibuat. Masuk dengan token, lalu buat di Pengaturan.');
      return;
    }
    if (!recoveryDraft.trim()) {
      setLoginMessage('Masukkan Master Recovery Key.');
      return;
    }
    try {
      const hash = await hashTokenSHA256(recoveryDraft.trim());
      if (hash !== stored) {
        setLoginMessage('Master Recovery Key tidak valid.');
        return;
      }
      const master = registry.find((record) => record.role === 'MASTER' && record.active)
        ?? registry.find((record) => record.role === 'MASTER');
      if (!master) {
        setLoginMessage('Tidak ada akun Master yang dapat dipulihkan.');
        return;
      }
      const session: AuthSession = { id: master.id, hash: master.hash, role: master.role, expiresAt: master.expiresAt };
      localStorage.setItem(AUTH_SESSION_STORAGE, JSON.stringify(session));
      setRecoveryDraft('');
      setRecoveryKeyPreview('');
      setAuth(session);
    } catch (error) {
      console.error('Pemulihan Master Recovery Key gagal:', error);
      setLoginMessage('Master Recovery Key tidak dapat diverifikasi.');
    }
  };

  const handleViewerLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    const code = normalizeViewerCode(viewerCodeInput);
    if (!VIEWER_CODE_PATTERN.test(code)) {
      setViewerError('Kode viewer harus 6–8 karakter alfanumerik.');
      return;
    }
    setViewerLoading(true);
    setViewerError('');
    try {
      const meeting = await fetchMeetingByViewerCode(code);
      if (!meeting) {
        setViewerError(t('viewerInvalid'));
        return;
      }
      setViewerMeeting(meeting);
      localStorage.setItem(VIEWER_SESSION_STORAGE, JSON.stringify(meeting));
      setViewerCodeInput('');
    } catch (error) {
      console.error('Mode viewer gagal dibuka:', error);
      setViewerError('Mode viewer tidak dapat dibuka. Coba lagi.');
    } finally {
      setViewerLoading(false);
    }
  };

  const exitViewerMode = () => {
    setViewerMeeting(null);
    setViewerError('');
    localStorage.removeItem(VIEWER_SESSION_STORAGE);
  };

  const ensureViewerCode = () => {
    if (!selectedMeeting || selectedMeeting.viewer_code) return;
    updateMeeting(selectedMeeting.id, { viewer_code: createViewerCode() });
  };

  const logout = (message = '') => {
    localStorage.removeItem(AUTH_SESSION_STORAGE);
    setAuth(null);
    setLoginToken('');
    setLoginMessage(message);
    setSelectedMeetingId(null);
  };

  const saveRegistry = (nextRegistry: TokenRecord[]) => {
    localStorage.setItem(TOKEN_REGISTRY_STORAGE, JSON.stringify(nextRegistry));
    setRegistry(nextRegistry);
  };

  const rotateMasterToken = async (newHash: string) => {
    if (!auth || auth.role !== 'MASTER') return;
    const oldNamespace = getSessionNamespace(auth);
    const updatedRegistry = registry.map((record) => record.id === auth.id
      ? { ...record, hash: newHash }
      : record);
    const updatedRecord = updatedRegistry.find((record) => record.id === auth.id);
    if (!updatedRecord) throw new Error('Token Master aktif tidak ditemukan.');
    const newAuth: AuthSession = { ...auth, hash: newHash };
    const oldMeetingsKey = getLegacyMeetingsStorageKey(auth);
    const newMeetingsKey = getLegacyMeetingsStorageKey(newAuth);
    const oldApiKey = `abba_api_key_${oldNamespace}`;
    const newApiKey = getApiKeyStorageKey(newAuth);
    const previousApiKey = localStorage.getItem(oldApiKey);
    if (previousApiKey !== null && localStorage.getItem(newApiKey) === null) {
      localStorage.setItem(newApiKey, previousApiKey);
    }
    await migrateLegacySessions(getSessionNamespace(newAuth), newMeetingsKey, false);
    await migrateSessionNamespace(oldNamespace, getSessionNamespace(newAuth));
    localStorage.removeItem(oldMeetingsKey);
    localStorage.removeItem(oldApiKey);
    saveRegistry(updatedRegistry);
    localStorage.setItem(AUTH_SESSION_STORAGE, JSON.stringify(newAuth));
    setAuth(newAuth);
  };

  const generateRandomAccessToken = () => {
    const block = () => Math.random().toString(36).slice(2, 6).toUpperCase();
    return `ABBA-${block()}-${block()}`;
  };

  const createAccessToken = async () => {
    const code = newTokenCode.trim();
    setTokenManagerError('');
    if (code.length < 4) {
      setTokenManagerError('Kode token minimal 4 karakter.');
      return;
    }
    try {
      const hash = await hashTokenSHA256(code);
      if (registry.some((record) => record.hash === hash)) {
        setTokenManagerError('Kode token sudah terdaftar.');
        return;
      }
      const durationMs = newTokenDuration === 'never' ? null : Number(newTokenDuration) * 24 * 60 * 60 * 1000;
      const nextRegistry: TokenRecord[] = [...registry, {
        id: crypto.randomUUID(),
        hash,
        label: code.toUpperCase(),
        role: 'OPERATOR',
        expiresAt: durationMs === null ? null : Date.now() + durationMs,
        active: true
      }];
      saveRegistry(nextRegistry);
      setGeneratedToken(code.toUpperCase());
      setNewTokenCode('');
      pushToast('Token akses berhasil dibuat.', 'success');
    } catch (error) {
      setTokenManagerError(error instanceof Error ? error.message : 'Token gagal dibuat.');
    }
  };

  const toggleAccessToken = (recordId: string) => {
    saveRegistry(registry.map((record) => record.id === recordId
      ? { ...record, active: !record.active }
      : record));
  };

  const removeAccessToken = (recordId: string) => {
    saveRegistry(registry.filter((record) => record.id !== recordId));
  };

  const rotateCurrentMasterToken = async () => {
    const code = masterTokenDraft.trim();
    setTokenManagerError('');
    if (code.length < 4) {
      setTokenManagerError('Kode token Master minimal 4 karakter.');
      return;
    }
    try {
      const hash = await hashTokenSHA256(code);
      await rotateMasterToken(hash);
      setRotatedMasterToken(code.toUpperCase());
      setMasterTokenDraft('');
    } catch (error) {
      setTokenManagerError(error instanceof Error ? error.message : 'Token Master gagal diubah.');
    }
  };

  const copyGeneratedToken = async (token: string) => {
    try {
      await navigator.clipboard.writeText(token);
      pushToast(t('copied'), 'success');
    } catch (error) {
      console.error('Token gagal disalin:', error);
      pushToast('Token gagal disalin ke clipboard.', 'error');
    }
  };

  const addGeminiApiKey = () => {
    if (!auth) return;
    const key = apiKeyDraft.trim();
    if (!key) {
      pushToast('Tempel Gemini API Key terlebih dahulu.', 'warning');
      return;
    }
    if (geminiKeys.some((entry) => entry.key === key)) {
      pushToast('API Key ini sudah ada di daftar.', 'info');
      return;
    }
    const entry: GeminiKeyEntry = {
      id: crypto.randomUUID(),
      label: apiKeyLabelDraft.trim() || ('API Key ' + (geminiKeys.length + 1)),
      key,
      createdAt: Date.now(),
      lastTestStatus: 'untested'
    };
    setGeminiKeys((previous) => [...previous, entry]);
    setGeminiActiveId(entry.id);
    setApiKeyDraft('');
    setApiKeyLabelDraft('');
    pushToast('API Key ditambahkan dan dipilih sebagai aktif.', 'success');
  };

  const removeGeminiApiKey = (id: string) => {
    setGeminiKeys((previous) => previous.filter((entry) => entry.id !== id));
    if (geminiActiveId === id) {
      const remaining = geminiKeys.filter((entry) => entry.id !== id);
      setGeminiActiveId(remaining.length ? remaining[0].id : '');
    }
    pushToast('API Key dihapus dari perangkat ini.', 'info');
  };

  const setActiveGeminiKey = (id: string) => {
    setGeminiActiveId(id);
    pushToast('API Key aktif diperbarui.', 'success');
  };

  const testGeminiApiKeyEntry = async (id: string) => {
    const entry = id === 'env'
      ? { key: ENV_GEMINI_API_KEY, label: 'Kunci build (ENV)' }
      : geminiKeys.find((item) => item.id === id);
    if (!entry?.key) {
      pushToast('API Key tidak tersedia.', 'warning');
      return;
    }
    setTestingGeminiKeyId(id);
    const result = await testGeminiApiKey(entry.key);
    if (id !== 'env') {
      setGeminiKeys((previous) => previous.map((item) =>
        item.id === id
          ? { ...item, lastTestedAt: Date.now(), lastTestStatus: result.status, lastTestMessage: result.message }
          : item));
    }
    if (result.status === 'quota') markGeminiKeyRateLimited(entry.key);
    setTestingGeminiKeyId(null);
    pushToast(result.message, result.status === 'ok' ? 'success' : 'warning');
  };

  const exportGeminiKeys = async () => {
    if (!geminiKeys.length) {
      pushToast('Belum ada API Key untuk diekspor.', 'warning');
      return;
    }
    const token = exportGeminiKeysToken(geminiKeys, geminiActiveId);
    setKeyTransferToken(token);
    try {
      await navigator.clipboard.writeText(token);
      pushToast('Token konfigurasi disalin. Tempel sekali di Android -> Impor Key.', 'success');
    } catch {
      pushToast('Token konfigurasi siap. Salin manual dari kolom token.', 'info');
    }
  };

  const pasteGeminiKeysClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        pushToast('Clipboard kosong.', 'warning');
        return;
      }
      setKeyTransferToken(text.trim());
      pushToast('Token ditempel dari clipboard. Klik Impor Key.', 'success');
    } catch {
      pushToast('Izinkan akses clipboard atau tempel token manual di kolom.', 'warning');
    }
  };

  const importGeminiKeys = () => {
    const payload = importGeminiKeysToken(keyTransferToken);
    if (!payload) {
      pushToast('Token konfigurasi tidak valid.', 'warning');
      return;
    }
    const known = new Set(geminiKeys.map((entry) => entry.key));
    const seen = new Set(known);
    const additions: GeminiKeyEntry[] = [];
    for (const entry of payload.entries) {
      const key = (entry.key || '').trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      additions.push({
        ...entry,
        id: crypto.randomUUID(),
        key,
        label: (entry.label || '').trim() || 'API Key',
        lastTestStatus: entry.lastTestStatus || 'untested'
      });
    }
    const duplicateCount = payload.entries.length - additions.length;
    if (!additions.length) {
      pushToast('Semua API Key di token sudah ada di perangkat ini.', 'info');
      setKeyTransferToken('');
      return;
    }
    const merged = [...geminiKeys, ...additions];
    setGeminiKeys(merged);
    const activeMatch = payload.activeKey
      ? merged.find((entry) => entry.key === payload.activeKey)
      : undefined;
    if (activeMatch) setGeminiActiveId(activeMatch.id);
    setKeyTransferToken('');
    pushToast(
      additions.length + ' API Key diimpor dari token konfigurasi.'
      + (duplicateCount > 0 ? ' ' + duplicateCount + ' duplikat dilewati.' : ''),
      'success'
    );
  };

  const copyLiveTranscript = async () => {
    const text = segments.length
      ? segments.map((segment) =>
        '[' + segment.timestamp + ']' + (segment.speaker ? ' ' + segment.speaker : '') + '\n' + segment.text
      ).join('\n\n')
      : transcriptDraft.trim();
    if (!text) {
      pushToast('Transkrip masih kosong.', 'warning');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      pushToast('Transkrip disalin ke clipboard.', 'success');
    } catch (error) {
      console.error('Transkrip gagal disalin:', error);
      pushToast('Transkrip gagal disalin ke clipboard.', 'error');
    }
  };

  const openCreateMeetingModal = () => {
    setNewTitle('');
    setNewDesc('');
    setShowCreateModal(true);
  };

  const handleCreateMeeting = (event: React.FormEvent) => {
    event.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    setCreateLoading(true);
    const nowIso = new Date().toISOString();
    const meeting: Meeting = {
      id: crypto.randomUUID(),
      title,
      description: newDesc.trim() || null,
      meeting_date: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
      status: 'draft',
      transcript: '',
      executive_summary: '',
      key_points: [],
      action_items: [],
      viewer_code: createViewerCode(),
      speakers: []
    };
    setMeetings((previous) => [meeting, ...previous]);
    setSelectedMeetingId(meeting.id);
    setShowCreateModal(false);
    setNewTitle('');
    setNewDesc('');
    setCreateLoading(false);
    pushToast(t('createMeeting'), 'success');
  };

  const deleteMeeting = (meetingId: string) => {
    const meeting = meetings.find((item) => item.id === meetingId);
    if (!meeting) return;
    if (isRecording && recordingMeetingIdRef.current === meetingId) {
      pushToast('Hentikan rekaman terlebih dahulu sebelum menghapus rapat ini.', 'warning');
      return;
    }
    if (!window.confirm(`${t('deleteMeeting')} "${meeting.title}"?`)) return;
    setMeetings((previous) => previous.filter((item) => item.id !== meetingId));
    setCaptureFiles((previous) => {
      const removed = previous.filter((item) => item.meetingId === meetingId);
      removed.forEach((item) => { if (item.previewUrl) URL.revokeObjectURL(item.previewUrl); });
      const remaining = previous.filter((item) => item.meetingId !== meetingId);
      captureFilesRef.current = remaining;
      return remaining;
    });
    if (auth) {
      // Bersihkan audio lokal rapat yang dihapus agar kuota tidak terpakai sia-sia.
      const namespace = getSessionNamespace(auth);
      void deleteStoredAudio(namespace, meetingId).catch((error) => console.warn('Audio sesi gagal dihapus:', error));
      void deleteRecordingArchive(namespace, meetingId);
      if (activeAudioBlobRef.current?.meetingId === meetingId) activeAudioBlobRef.current = null;
      setAudioVersion((version) => version + 1);
    }
    if (selectedMeetingId === meetingId) setSelectedMeetingId(null);
    pushToast(`${t('deleteMeeting')}: ${meeting.title}`, 'info');
  };

  const openMeetingDetail = (meeting: Meeting) => {
    setAndroidPanel('none');
    setSelectedMeetingId(meeting.id);
  };

  const toggleTaskDone = (index: number) => {
    if (!selectedMeeting) return;
    const nextItems = (selectedMeeting.action_items ?? []).map((item, itemIndex) =>
      itemIndex === index ? { ...item, done: !item.done } : item);
    updateMeeting(selectedMeeting.id, { action_items: nextItems });
  };

  // Urutan kunci Gemini: Pengaturan lokal -> state -> env build.
  const getGeminiKey = useCallback((): string => {
    const pool = getGeminiRuntimePool();
    return pool.length ? pool[0].key : (ENV_GEMINI_API_KEY || '');
  }, []);

  const ensureGeminiKey = useCallback((action: string): string | null => {
    const key = getGeminiKey();
    if (key) return key;
    console.warn(`[ABBA] ${action} dibatalkan: Gemini API Key belum tersedia.`);
    pushToast('Gemini API Key belum tersedia. Panel Pengaturan dibuka — tempel kunci pada Gemini API Key lalu simpan.', 'warning');
    setShowSettingsModal(true);
    return null;
  }, [getGeminiKey, pushToast]);

  const reportAIError = useCallback((context: string, error: unknown) => {
    console.error(`[ABBA] ${context} gagal:`, error);
    if (error instanceof GeminiKeyMissingError || /kunci gemini/i.test(error instanceof Error ? error.message : '')) {
      appendDiagnosticLog({
        level: 'warning',
        module: 'AI / Gemini',
        action: context,
        message: 'Gemini API Key belum tersedia.',
        detail: describeDiagnosticError(error)
      });
      pushToast(GEMINI_KEY_MISSING_MESSAGE, 'warning');
      setShowSettingsModal(true);
      return;
    }
    // Gemini menolak media (HTTP 400): sudah dicatat 1x ringkas saat respons;
    // cukup tampilkan peringatan tanpa menambah log ganda.
    if (isGeminiMediaInputError(error)) {
      const message = describeGeminiError(error);
      const now = Date.now();
      if (lastAiErrorRef.current.message === message && now - lastAiErrorRef.current.at < 60_000) return;
      lastAiErrorRef.current = { message, at: now };
      pushToast(message, 'warning');
      return;
    }
    if (error instanceof AudioValidationError) {
      const message = error.message;
      appendDiagnosticLog({
        level: 'warning',
        module: 'Audio & Lokal',
        action: context,
        message,
        detail: describeDiagnosticError(error)
      });
      const now = Date.now();
      if (lastAiErrorRef.current.message === message && now - lastAiErrorRef.current.at < 60_000) return;
      lastAiErrorRef.current = { message, at: now };
      pushToast(message, 'warning');
      return;
    }
    // Cooldown 429 bukan kegagalan baru: cukup satu toast per siklus cooldown,
    // tanpa menambah log berulang di Panel Log Error (status tampil di UI).
    if (isGeminiRateLimitError(error)) {
      if (geminiCooldownToastShown) return;
      geminiCooldownToastShown = true;
      pushToast(describeGeminiError(error), 'warning');
      return;
    }
    const message = describeGeminiError(error);
    appendDiagnosticLog({
      level: 'error',
      module: 'AI / Gemini',
      action: context,
      message,
      detail: describeDiagnosticError(error)
    });
    const now = Date.now();
    // Banner identik dalam 60 detik terakhir ditekan agar tidak menumpuk.
    if (lastAiErrorRef.current.message === message && now - lastAiErrorRef.current.at < 60_000) {
      return;
    }
    lastAiErrorRef.current = { message, at: now };
    pushToast(message, 'error');
  }, [pushToast]);

  const persistTranscript = (nextSegments: TranscriptSegment[], meetingId: string | null = selectedMeetingId) => {
    const text = segmentsToTranscript(nextSegments);
    // Jangan menimpa tampilan rapat lain saat transkripsi berjalan di latar.
    if (!meetingId || meetingId === selectedMeetingIdRef.current) {
      setSegments(nextSegments);
      setTranscriptDraft(text);
    }
    if (!meetingId) return;
    const nowIso = new Date().toISOString();
    const currentList = meetingsRef.current;
    const updatedList = currentList.map((meeting) =>
      meeting.id === meetingId ? { ...meeting, transcript: text, updatedAt: nowIso } : meeting);
    // Local-first: simpan langsung ke localStorage sebelum menyentuh cloud.
    persistMeetingsSnapshotNow(updatedList);
    updateMeeting(meetingId, { transcript: text });
    const current = updatedList.find((meeting) => meeting.id === meetingId);
    if (auth && current) {
      enqueueMeetingSync(auth.hash, current);
      void flushSyncQueue().then(() => setSyncQueueCount(getSyncQueueLength()));
    }
  };

  const highlightedSegments = segments.filter((segment) => segment.isHighlight);
  const latestLiveSegment = liveSegmentsRef.current[liveSegmentsRef.current.length - 1]?.text ?? '';
  const liveTranscriptPreview = liveInterim || liveFinalPreview || latestLiveSegment;
  // Transkrip panjang dirender bertahap (250 segmen terakhir) agar UI tetap ringan.
  const visibleTranscriptSegments = segments.length > transcriptRenderLimit
    ? segments.slice(segments.length - transcriptRenderLimit)
    : segments;
  const hiddenTranscriptCount = segments.length - visibleTranscriptSegments.length;

  // Panel Momen: lompat langsung ke segmen ⭐ tanpa scroll seluruh transkrip.
  const jumpToSegment = (segmentId: string) => {
    setTranscriptMode('review');
    setPendingJumpSegmentId(segmentId);
    // Pastikan segmen target (bisa jauh di awal transkrip panjang) ikut dirender.
    const targetIndex = segments.findIndex((segment) => segment.id === segmentId);
    if (targetIndex >= 0) {
      const needed = segments.length - targetIndex;
      setTranscriptRenderLimit((limit) => Math.max(limit, needed));
    }
  };

  useEffect(() => {
    if (!pendingJumpSegmentId || transcriptMode !== 'review') return;
    const node = segmentRefs.current[pendingJumpSegmentId];
    if (!node) return;
    node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setFlashSegmentId(pendingJumpSegmentId);
    if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => setFlashSegmentId(null), 2000);
    setPendingJumpSegmentId(null);
  }, [pendingJumpSegmentId, transcriptMode, segments, transcriptRenderLimit]);

  // ⭐ Tandai momen penting pada segmen terbaru agar diprioritaskan di brief.
  const markMoment = () => {
    if (!segments.length) {
      pushToast('Belum ada segmen transkrip. Tunggu satu kalimat terbaca, lalu tandai momennya.', 'warning');
      return;
    }
    const latest = segments[segments.length - 1];
    const nextHighlight = !latest.isHighlight;
    persistTranscript(segments.map((segment) =>
      segment.id === latest.id ? { ...segment, isHighlight: nextHighlight || undefined } : segment));
    pushToast(
      nextHighlight
        ? '⭐ Momen ' + latest.timestamp + ' ditandai dan akan diprioritaskan saat menyusun Intelligence Brief.'
        : 'Penanda ⭐ pada segmen ' + latest.timestamp + ' dilepas.',
      nextHighlight ? 'success' : 'info'
    );
  };

  // Klik label waktu/pembicara pada baris transkrip untuk memberi nama pembicara.
  const renameSpeaker = (segment: TranscriptSegment) => {
    const input = window.prompt(
      'Nama pembicara untuk segmen ' + segment.timestamp + ' (kosongkan untuk menghapus label):',
      segment.speaker ?? ''
    );
    if (input === null) return;
    const name = input.trim().slice(0, 40);
    persistTranscript(segments.map((item) =>
      item.id === segment.id ? { ...item, speaker: name || undefined } : item));
    pushToast(name ? 'Pembicara "' + name + '" disimpan pada segmen ' + segment.timestamp + '.' : 'Label pembicara dihapus.', 'success');
  };

  const closeCorrectionEditor = () => {
    setCorrectionSegmentId(null);
    setCorrectionDraft('');
    if (resumeAutoScrollAfterCorrectionRef.current) {
      window.setTimeout(() => scrollTranscriptToLatest(), 120);
    } else {
      shouldAutoScrollTranscriptRef.current = false;
    }
  };

  const openCorrectionEditor = (segment: TranscriptSegment, inMobileHistory = false) => {
    if (!correctionSegmentId) {
      resumeAutoScrollAfterCorrectionRef.current = shouldAutoScrollTranscriptRef.current;
    }
    shouldAutoScrollTranscriptRef.current = false;
    setCorrectionSegmentId(segment.id);
    setCorrectionDraft(segment.text);
    window.setTimeout(() => {
      const input = inMobileHistory
        ? mobileHistoryCorrectionInputRef.current
        : correctionInputRef.current;
      if (!input) return;
      input.focus({ preventScroll: true });
      input.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 120);
  };

  const saveCorrection = () => {
    if (!correctionSegmentId) return;
    const nextSegments = segments.map((segment) => segment.id === correctionSegmentId
      ? { ...segment, text: correctionDraft.trim() || segment.text, isAmbiguous: false, confidence: 1 }
      : segment);
    persistTranscript(nextSegments);
    closeCorrectionEditor();
  };

  const markSegmentValid = () => {
    if (!correctionSegmentId) return;
    persistTranscript(segments.map((segment) => segment.id === correctionSegmentId
      ? { ...segment, isAmbiguous: false, confidence: 1 }
      : segment));
    closeCorrectionEditor();
  };

  // AnalyserNode -> 20 batang equalizer (requestAnimationFrame, tanpa re-render React).
  const startMeter = (stream: MediaStream) => {
    if (analyserFrameRef.current !== null) window.cancelAnimationFrame(analyserFrameRef.current);
    try {
      const context = new AudioContext();
      audioContextRef.current = context;
      if (context.state === 'suspended') void context.resume().catch(() => undefined);
      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.75;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const levels = new Array<number>(SPECTRUM_BAR_COUNT).fill(0);
      const tick = () => {
        analyser.getByteFrequencyData(data);
        const bars = spectrumRef.current?.children;
        const binCount = data.length;
        // Fokuskan rentang suara manusia (kira-kira 60 Hz - 8 kHz) ke 20 batang.
        const usable = Math.max(SPECTRUM_BAR_COUNT, Math.floor(binCount * 0.62));
        const step = usable / SPECTRUM_BAR_COUNT;
        for (let index = 0; index < SPECTRUM_BAR_COUNT; index += 1) {
          const start = Math.floor(index * step);
          const end = Math.max(start + 1, Math.floor((index + 1) * step));
          let sum = 0;
          for (let bin = start; bin < end && bin < binCount; bin += 1) sum += data[bin];
          const average = sum / Math.max(1, end - start) / 255;
          const target = Math.min(1, Math.pow(average, 0.75) * 1.45);
          levels[index] = Math.max(target, levels[index] * 0.82);
          const bar = bars?.[index] as HTMLElement | undefined;
          if (bar) bar.style.transform = 'scaleY(' + Math.max(0.06, levels[index]).toFixed(3) + ')';
        }
        analyserFrameRef.current = window.requestAnimationFrame(tick);
      };
      analyserFrameRef.current = window.requestAnimationFrame(tick);
    } catch (error) {
              console.error('Audio meter tidak tersedia:', error);
        appendDiagnosticLog({
          level: 'warning',
          module: 'Audio & Lokal',
          action: 'Audio meter',
          message: 'Visualisasi spektrum mikrofon tidak tersedia.',
          detail: describeDiagnosticError(error)
        });
      }
  };

  const stopMeter = () => {
    if (analyserFrameRef.current !== null) {
      window.cancelAnimationFrame(analyserFrameRef.current);
      analyserFrameRef.current = null;
    }
    // Kembalikan batang ke posisi istirahat supaya tidak terlihat "membeku" aktif.
    const bars = spectrumRef.current?.children;
    if (bars) {
      for (const bar of Array.from(bars)) (bar as HTMLElement).style.transform = 'scaleY(0.08)';
    }
    const context = audioContextRef.current;
    audioContextRef.current = null;
    if (context) void context.close().catch(() => undefined);
  };

  // Tulis ke folder PC terpilih bila browser mendukung; jika tidak (HP/Android/iOS
  // atau browser tanpa File System Access API) otomatis unduh ke Downloads.
  const saveSessionFiles = async (files: { name: string; data: Blob | string }[]): Promise<string | null> => {
    const folderHandle = outputFolderRef.current;
    if (folderHandle && isDirectoryPickerSupported()) {
      try {
        if (await ensureDirectoryPermission(folderHandle)) {
          for (const file of files) await writeFileToDirectory(folderHandle, file.name, file.data);
          return folderHandle.name;
        }
      } catch (error) {
        console.error('Penulisan ke folder output gagal, beralih ke unduhan:', error);
        appendDiagnosticLog({
          level: 'warning',
          module: 'Audio & Lokal',
          action: 'Simpan ke folder output',
          message: 'Penulisan file ke folder lokal gagal; beralih ke unduhan.',
          detail: describeDiagnosticError(error)
        });
      }
    }
    for (const file of files) {
      try {
        downloadBlobFile(file.data, file.name);
      } catch (error) {
        console.error('Unduhan file gagal:', error);
        appendDiagnosticLog({
          level: 'error',
          module: 'Audio & Lokal',
          action: 'Unduh file',
          message: 'Berkas gagal diunduh ke perangkat.',
          detail: file.name + ' · ' + describeDiagnosticError(error)
        });
      }
    }
    return null;
  };

  // Auto-save senyap: menulis ke folder terpilih TANPA meminta izin ulang (sudah
  // diberikan saat klik "Tangkap Suara"). Tidak pernah memicu dialog Save As.
  const saveRecordingSilently = async (
    handle: OutputDirectoryHandle | null,
    audioBlob: Blob,
    fileName: string,
    meetingSnapshot?: unknown
  ): Promise<string | null> => {
    const targetHandle = handle ?? activeDirHandleRef.current ?? outputFolderRef.current;
    if (!targetHandle || !isDirectoryPickerSupported()) {
      // Tidak ada folder aktif / tidak didukung (mis. Android): biarkan pemanggil
      // memicu fallback unduhan langsung tanpa toast peringatan ganda.
      return null;
    }
    try {
      // JANGAN panggil requestPermission() di sini — sudah tidak ada user gesture.
      // Tulis audio: createWritable -> write -> wajib close.
      const audioFileHandle = await targetHandle.getFileHandle(fileName, { create: true });
      const audioWritable = await audioFileHandle.createWritable();
      await audioWritable.write(audioBlob);
      await audioWritable.close();
      if (meetingSnapshot !== undefined) {
        const sidecarName = fileName.replace(/\.[^.]+$/, '') + '.abba.json';
        const jsonFileHandle = await targetHandle.getFileHandle(sidecarName, { create: true });
        const jsonWritable = await jsonFileHandle.createWritable();
        await jsonWritable.write(JSON.stringify(meetingSnapshot, null, 2));
        await jsonWritable.close();
      }
      // Verifikasi fisik: baca ulang ukuran file dari folder setelah close().
      const savedFile = await audioFileHandle.getFile();
      const sizeLabel = savedFile.size < 1024 * 1024
        ? `${Math.max(1, Math.round(savedFile.size / 1024))} KB`
        : `${(savedFile.size / (1024 * 1024)).toFixed(1)} MB`;
      pushToast('✅ Tersimpan ke ' + targetHandle.name + ': ' + fileName + ' (' + sizeLabel + ')', 'success');
      return targetHandle.name;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error ?? 'gagal menulis file');
      console.error('Auto-save rekaman ke folder gagal:', error);
      appendDiagnosticLog({
        level: 'error',
        module: 'Audio & Lokal',
        action: 'Auto-save rekaman (.mp3)',
        message: 'Rekaman gagal ditulis ke folder lokal.',
        detail: fileName + ' · ' + message
      });
      pushToast('⚠️ Gagal menyimpan ke folder lokal: ' + message + '. Klik badge "Simpan Lokal" untuk menyegarkan izin folder.', 'warning');
      return null;
    }
  };

  const finishRecording = async (chunks: Blob[], space: string, meetingId: string, partNumber = 1, isFinal = true) => {
    const rawBlob = new Blob(chunks, { type: chunks[0]?.type || 'audio/webm' });
    if (!rawBlob.size) {
      pushToast('Rekaman kosong: mikrofon tidak mengirim audio. Periksa izin mikrofon lalu coba lagi.', 'warning');
      return;
    }
    // 1) Format utama MP3 mono 32 kbps (±240 KB/menit): ringan, mudah dibuka
    // di Windows/Android, dan dikenali Gemini. Bila encoder MP3 gagal di
    // browser/perangkat tertentu, rekaman asli (webm/m4a) dipakai sebagai fallback.
    setTranscriptStatus('Menyiapkan berkas rekaman (MP3)...');
    let blob = rawBlob;
    try {
      const mp3 = await encodeBlobToMp3(rawBlob);
      if (mp3 && mp3.size >= 100) blob = mp3;
    } catch (error) {
      logMp3ConvertFailure(error);
      blob = rawBlob;
    }
    // Validasi ukuran: jika hasil transkode kosong/tidak valid, pakai Blob asli.
    if (!blob || blob.size < 100) {
      blob = rawBlob;
    }
    if (!blob || blob.size < 100) {
      pushToast('Rekaman kosong: mikrofon tidak mengirim audio. Periksa izin mikrofon lalu coba lagi.', 'warning');
      return;
    }
    const extension = getAudioExtensionFromBlob(blob);
    const stamp = recordingFileStampRef.current || meetingFileStamp();
    const fileName = 'ABBA_Meeting_' + stamp + '_Part' + partNumber + '.' + extension;
    // Snapshot catatan untuk file pendamping .abba.json.
    const recordingMeeting = meetingsRef.current.find((item) => item.id === meetingId);
    const meetingSnapshot = {
      format: 'abba-meeting-recording',
      version: 1,
      meetingId,
      title: recordingMeeting?.title ?? '',
      description: recordingMeeting?.description ?? '',
      meeting_date: recordingMeeting?.meeting_date ?? new Date().toISOString(),
      status: recordingMeeting?.status ?? 'draft',
      viewer_code: recordingMeeting?.viewer_code ?? null,
      transcript: recordingMeeting?.transcript ?? '',
      executive_summary: recordingMeeting?.executive_summary ?? '',
      key_points: recordingMeeting?.key_points ?? [],
      action_items: recordingMeeting?.action_items ?? [],
      audio_file_name: fileName,
      audio_mime_type: blob.type,
      live_caption: (liveFinalRef.current ?? '').trim(),
      saved_at: new Date().toISOString()
    };
    // Tulis ke folder lokal SEGERA, sebelum proses async lain yang berisiko error.
    const savedFolderName = await saveRecordingSilently(activeDirHandleRef.current, blob, fileName, meetingSnapshot);
    // JAMINAN ANTI-GAGAL: jika folder lokal tidak aktif / penulisan gagal /
    // berjalan di Android tanpa directory picker, picu unduhan langsung.
    if (!savedFolderName) {
      triggerBrowserDownload(blob, fileName);
    }
    // Rotasi per jam: bagian antara (Part 1..N-1) hanya disimpan ke disk, tanpa
    // transkripsi/arsip browser, agar memori tetap rendah.
    if (!isFinal) {
      updateMeeting(meetingId, { audio_file_name: fileName, audio_mime_type: blob.type });
      return;
    }
    // Simpan ke ref lebih dulu supaya transkripsi tetap bisa berjalan meski
    // penulisan IndexedDB gagal (mode privat, kuota penuh, WebView ketat).
    activeAudioBlobRef.current = { meetingId, blob };
    let storedInBrowser = false;
    try {
      await saveMeetingsToIndexedDB(space, meetingsRef.current);
      storedInBrowser = await storeMeetingAudio(space, meetingId, blob);
    } catch (error) {
      console.error('Audio rekaman gagal disimpan di IndexedDB:', error);
    }
    // 2) Arsip audio terpisah ('abba_audio_store') agar bertahan setelah refresh.
    try {
      await saveRecordingArchive({
        key: getAudioArchiveKey(space, meetingId),
        namespace: space,
        meetingId,
        fileName,
        mimeType: blob.type,
        size: blob.size,
        savedAt: Date.now(),
        blob
      });
    } catch (error) {
      console.error('Arsip audio gagal disimpan:', error);
    }
    // Autosave senyap + pangkas arsip lama agar kuota tidak menumpuk.
    void pruneRecordingArchives(space, [
      meetingId,
      ...meetingsRef.current
        .filter((meeting) => meeting.id !== meetingId)
        .sort((left, right) => meetingTimestamp(right) - meetingTimestamp(left))
        .slice(0, MAX_STORED_AUDIO_SESSIONS - 1)
        .map((meeting) => meeting.id)
    ]);
    updateMeeting(meetingId, { audio_file_name: fileName, audio_mime_type: blob.type });
    setAudioVersion((version) => version + 1);
    void refreshStorageEstimate();
    // 3) Auto-save ke folder lokal sudah dijalankan lebih awal. Di sini hanya
    //    beri info cadangan bila tidak ada folder aktif.
    if (!activeDirHandleRef.current && storedInBrowser) {
      pushToast('Rekaman tersimpan di arsip browser (MP3). Ekspor manual lewat "Ekspor Audio (MP3)".', 'success');
    } else if (!activeDirHandleRef.current && !storedInBrowser) {
      pushToast(t('storageFullToast'), 'warning');
    }

    // Auto-transkrip setelah rekaman berhenti bila kunci Gemini tersedia.
    const apiKey = getGeminiKey();
    // Cooldown 429: lewati transkripsi otomatis (tanpa memanggil API) agar
    // banner error tidak berulang. Rekaman MP3 & transkrip live tetap utuh.
    const autoCooldownRemaining = apiKey ? geminiCooldownRemainingMs() : 0;
    if (autoCooldownRemaining > 0) {
      setTranscriptStatus('Kuota Gemini sedang dibatasi. Transkripsi otomatis dijeda '
        + Math.ceil(autoCooldownRemaining / 1000) + ' detik — rekaman & transkrip live tetap tersimpan. Klik "Sync Audio Akurat" setelah cooldown.');
      return;
    }
    if (!apiKey) {
      const liveText = (liveFinalRef.current ?? '').trim();
      if (liveSegmentsRef.current.length || liveText) {
        // Segmen live sudah tersimpan selama rekaman; di sini hanya dipastikan
        // seluruh hasil final ikut tersimpan permanen tanpa API key.
        const liveKeys = collectLiveTextKeys(liveSegmentsRef.current);
        const baseSegments = (recordingBaselineRef.current.length
          ? recordingBaselineRef.current
          : transcriptToSegments(meetingsRef.current.find((item) => item.id === meetingId)?.transcript ?? ''))
          .filter((segment) => !liveKeys.has(segment.text.trim().toLowerCase()));
        const liveSegments = liveSegmentsRef.current.length
          ? liveSegmentsRef.current
          : transcriptToSegments(liveText);
        const mergedLive = mergeTranscriptSegments(baseSegments, liveSegments);
        persistTranscript(mergedLive, meetingId);
        setLiveInterim('');
        setTranscriptStatus('Transkrip live tersimpan · ' + mergedLive.length + ' segmen. Tambahkan Gemini API Key untuk transkrip akurat.');
      } else {
        setTranscriptStatus('Rekaman siap. Isi Gemini API Key di Pengaturan, lalu klik "Sync Audio Akurat".');
      }
      return;
    }
    setIsSyncingAudio(true);
    setSyncProgress(0);
    setTranscriptStatus('Menyiapkan transkrip otomatis...');
    try {
      const liveKeys = collectLiveTextKeys(liveSegmentsRef.current);
      const baseSegments = recordingBaselineRef.current
        .filter((segment) => !liveKeys.has(segment.text.trim().toLowerCase()));
      const streamedSegments: TranscriptSegment[] = [];
      const nextSegments = await transcribeAudioSource(
        blob,
        fileName,
        apiKey,
        (message, progress) => {
          if (typeof progress === 'number') setSyncProgress(progress);
          setTranscriptStatus(message + (typeof progress === 'number' ? ' · ' + progress + '%' : ''));
        },
        (chunkSegments) => {
          streamedSegments.push(...chunkSegments);
          const mergedSoFar = mergeTranscriptSegments(baseSegments, streamedSegments);
          // Simpan tiap bagian ke lokal segera: bila bagian berikutnya gagal/429,
          // segmen yang sudah berhasil tidak hilang.
          persistTranscript(mergedSoFar, meetingId);
        }
      );
      // Teks Live Caption bersifat sementara: hasil Gemini menggantikan seluruh
      // teks yang muncul selama rekaman, bukan digabung sehingga tidak ganda.
      const merged = mergeTranscriptSegments(baseSegments, nextSegments);
      persistTranscript(merged, meetingId);
      liveSegmentsRef.current = [];
      liveFinalRef.current = '';
      recordingBaselineRef.current = [];
      setLiveInterim('');
      setSyncProgress(100);
      setTranscriptStatus('Transkrip otomatis selesai · ' + nextSegments.length + ' segmen');
      pushToast('Transkrip rekaman selesai (' + nextSegments.length + ' segmen). Lanjutkan dengan "Sintesis Intel".', 'success');
    } catch (error) {
      if (error instanceof AudioValidationError) {
        setTranscriptStatus('Transkripsi dilewati: data audio tidak valid atau kosong. Rekaman asli tetap tersimpan.');
      } else if (isGeminiMediaInputError(error)) {
        setTranscriptStatus('Transkripsi dilewati: Gemini menolak data audio (tidak valid/kosong). Rekaman asli tetap tersimpan.');
      } else {
        setTranscriptStatus('');
      }
      reportAIError('Transkripsi otomatis rekaman', error);
    } finally {
      setIsSyncingAudio(false);
    }
  };

  const stopLiveRecognition = (finalize = false) => {
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    if (liveSilenceTimerRef.current !== null) {
      window.clearTimeout(liveSilenceTimerRef.current);
      liveSilenceTimerRef.current = null;
    }
    if (liveContinuousTimerRef.current !== null) {
      window.clearInterval(liveContinuousTimerRef.current);
      liveContinuousTimerRef.current = null;
    }
    liveInterimRef.current = '';
    liveChunkPrefixRef.current = '';
    setIsLiveListening(false);
    setLiveInterim('');
    if (!recognition) return;
    try {
      if (finalize) recognition.stop();
      else recognition.abort();
    } catch (error) {
      console.warn('Penghentian transkrip live gagal:', error);
    }
  };

  const recordingElapsedSeconds = () =>
    (recordingStartedAtRef.current ? Math.max(0, Math.floor((Date.now() - recordingStartedAtRef.current) / 1000)) : 0);

  const stripTranscriptOverlap = (previousText: string, nextText: string): string => {
    const previousTokens = Array.from(previousText.matchAll(/[\p{L}\p{N}]+/gu), (match) => ({
      value: match[0].normalize('NFKC').toLocaleLowerCase(),
      end: (match.index ?? 0) + match[0].length
    }));
    const nextTokens = Array.from(nextText.matchAll(/[\p{L}\p{N}]+/gu), (match) => ({
      value: match[0].normalize('NFKC').toLocaleLowerCase(),
      end: (match.index ?? 0) + match[0].length
    }));
    const maxOverlap = Math.min(previousTokens.length, nextTokens.length, 20);
    for (let overlap = maxOverlap; overlap > 0; overlap -= 1) {
      const previousStart = previousTokens.length - overlap;
      const matches = previousTokens.slice(previousStart).every((token, index) =>
        token.value === nextTokens[index]?.value);
      if (!matches) continue;
      if (overlap === 1 && nextTokens[0].value.length < 4) continue;
      return nextText.slice(nextTokens[overlap - 1].end).replace(/^[\s,;:.!?…—-]+/u, '').trim();
    }
    return nextText.trim();
  };

  // Kunci satu kalimat Live Caption menjadi segmen ber-timestamp dan simpan
  // permanen (localStorage + IndexedDB + antrean Supabase) tanpa API key.
  const commitLiveSegment = (text: string, startSeconds: number, fromInterim = false): boolean => {
    const meetingId = recordingMeetingIdRef.current;
    const raw = text.trim().replace(/^[.,;:!?…\s]+/, '');
    const recentFinalText = liveSegmentsRef.current.slice(-5).map((item) => item.text).join(' ');
    const clean = stripTranscriptOverlap(recentFinalText, raw);
    if (!meetingId || !clean || !/[\p{L}\p{N}]/u.test(clean)) return false;
    const last = liveSegmentsRef.current[liveSegmentsRef.current.length - 1];
    const seconds = Math.max(startSeconds, last ? timestampToSeconds(last.timestamp) : 0);
    const segment = createTranscriptSegment(clean, formatAudioTimestamp(seconds), 0.92);
    liveSegmentsRef.current = [...liveSegmentsRef.current, segment];
    liveFinalRef.current = liveSegmentsRef.current.map((item) => item.text).join(' ').trim();
    setLiveFinalPreview(clean);
    if (fromInterim) liveChunkPrefixRef.current = segment.text;
    persistTranscript(
      mergeTranscriptSegments(recordingBaselineRef.current, liveSegmentsRef.current),
      meetingId
    );
    return true;
  };

  // Zero-gap: pindahkan sisa teks interim menjadi segmen permanen SEBELUM
  // recognition berhenti/restart, agar tidak ada kata yang hilang.
  const flushInterimToHistory = (): boolean => {
    if (liveSilenceTimerRef.current !== null) {
      window.clearTimeout(liveSilenceTimerRef.current);
      liveSilenceTimerRef.current = null;
    }
    const tail = liveInterimRef.current.trim();
    if (!tail) {
      liveInterimRef.current = '';
      return false;
    }
    const normalized = tail.toLowerCase();
    liveInterimRef.current = '';
    setLiveInterim('');
    if (normalized === lastFlushedTextRef.current.trim().toLowerCase()) {
      liveUtteranceStartRef.current = null;
      return false;
    }
    const committed = commitLiveSegment(
      tail,
      liveUtteranceStartRef.current ?? recordingElapsedSeconds(),
      true
    );
    liveUtteranceStartRef.current = null;
    if (committed) lastFlushedTextRef.current = tail;
    return committed;
  };

  useEffect(() => {
    flushInterimToHistoryRef.current = flushInterimToHistory;
  });

  useEffect(() => {
    if (!isRecording || selectedMeetingId === recordingMeetingIdRef.current) return;
    flushInterimToHistoryRef.current();
  }, [selectedMeetingId, isRecording]);

  const startLiveRecognition = () => {
    if (!liveCaptionEnabledRef.current && mobileFocusStateRef.current !== 'recording_focus') return;
    // Web Speech API meminta izin mikrofonnya sendiri. Jalankan hanya setelah
    // izin benar-benar 'granted' oleh satu getUserMedia sesi ini (tanpa dialog baru).
    if (micPermissionRef.current !== 'granted') {
      setLiveSpeechNotice('Live Caption menunggu izin mikrofon. Transkrip Gemini tetap dibuat otomatis dari rekaman setelah stop.');
      return;
    }
    const Constructor = (window as WindowWithRecognition).SpeechRecognition
      ?? (window as WindowWithRecognition).webkitSpeechRecognition;
    if (!Constructor) return;
    try {
      recognitionRef.current?.abort();
    } catch {
      // abaikan penghentian instance lama
    }
    liveFinalRef.current = liveSegmentsRef.current.map((segment) => segment.text).join(' ').trim();
    liveUtteranceStartRef.current = null;
    liveInterimRef.current = '';
    liveChunkPrefixRef.current = '';
    if (liveSilenceTimerRef.current !== null) {
      window.clearTimeout(liveSilenceTimerRef.current);
      liveSilenceTimerRef.current = null;
    }
    setLiveInterim('');
    setLiveSpeechNotice('');
    const recognition = new Constructor();
    recognition.lang = 'id-ID';
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    const clearSilenceTimer = () => {
      if (liveSilenceTimerRef.current !== null) {
        window.clearTimeout(liveSilenceTimerRef.current);
        liveSilenceTimerRef.current = null;
      }
    };
    // Potongan interim yang sudah dikunci tidak boleh masuk lagi saat Web Speech
    // mengirim ulang seluruh kalimat pada event berikutnya.
    const stripCommittedChunk = (value: string): string =>
      stripTranscriptOverlap(
        [...liveSegmentsRef.current.slice(-5).map((segment) => segment.text), liveChunkPrefixRef.current].join(' '),
        value
      );
    recognition.onresult = (event) => {
      let interim = '';
      let finalText = '';
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        const text = result?.[0]?.transcript ?? '';
        if (result?.isFinal) finalText += ' ' + text;
        else interim += text;
      }
      if (interim.trim()) {
        if (liveUtteranceStartRef.current === null) {
          liveUtteranceStartRef.current = recordingElapsedSeconds();
        }
        const pending = stripCommittedChunk(interim);
        liveInterimRef.current = pending;
        setLiveInterim(pending);
        clearSilenceTimer();
        if (countWords(pending) >= LIVE_INTERIM_MAX_WORDS) {
          // Auto-chunking: kalimat panjang dikunci segera agar buffer tetap ringan.
          const committed = commitLiveSegment(pending, liveUtteranceStartRef.current, true);
          if (committed) {
            liveInterimRef.current = '';
            liveUtteranceStartRef.current = null;
            setLiveInterim('');
          }
        } else if (pending) {
          // Jeda bicara 1.5 detik menutup kalimat menjadi satu segmen permanen.
          liveSilenceTimerRef.current = window.setTimeout(() => {
            liveSilenceTimerRef.current = null;
            const tail = liveInterimRef.current.trim();
            if (!tail) return;
            const committed = commitLiveSegment(tail, liveUtteranceStartRef.current ?? recordingElapsedSeconds(), true);
            if (committed) lastFlushedTextRef.current = tail;
            liveInterimRef.current = '';
            liveUtteranceStartRef.current = null;
            setLiveInterim('');
          }, LIVE_SILENCE_COMMIT_MS);
        }
      }
      if (finalText.trim()) {
        clearSilenceTimer();
        const startedAt = liveUtteranceStartRef.current ?? recordingElapsedSeconds();
        const clean = stripCommittedChunk(finalText);
        liveChunkPrefixRef.current = '';
        liveUtteranceStartRef.current = null;
        if (clean) {
          commitLiveSegment(clean, startedAt);
        }
        liveInterimRef.current = '';
        setLiveInterim('');
      }
    };
    recognition.onerror = (event) => {
      const error = event.error;
      if (error === 'no-speech' || error === 'aborted') return;
      if (error === 'not-allowed' || error === 'service-not-allowed') {
        // Jangan pernah mengulang: setiap pengulangan dapat memunculkan dialog izin.
        recognitionRef.current = null;
        setIsLiveListening(false);
        setLiveCaptionEnabled(false);
        setLiveSpeechNotice('Izin mikrofon untuk Live Caption ditolak. Transkrip akurat tetap dibuat dari rekaman Gemini setelah stop.');
        return;
      }
      console.warn('Transkrip live Web Speech API:', error);
    };
    recognition.onend = () => {
      if (recognitionRef.current !== recognition) return;
      recognitionRef.current = null;
      clearSilenceTimer();
      // Zero-gap: simpan sisa kata sebelum sesi berakhir.
      flushInterimToHistory();
      liveChunkPrefixRef.current = '';
      if (liveContinuousTimerRef.current !== null) {
        window.clearInterval(liveContinuousTimerRef.current);
        liveContinuousTimerRef.current = null;
      }
      setIsLiveListening(false);
      // Browser memutus sesi secara berkala; restart cepat agar caption tidak bolong.
      if (mediaRecorderRef.current?.state === 'recording'
        && (liveCaptionEnabledRef.current || mobileFocusStateRef.current === 'recording_focus')
        && micPermissionRef.current === 'granted') {
        window.setTimeout(() => {
          if (mediaRecorderRef.current?.state === 'recording'
            && (liveCaptionEnabledRef.current || mobileFocusStateRef.current === 'recording_focus')
            && !recognitionRef.current) {
            startLiveRecognition();
          }
        }, 50);
      }
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
      setIsLiveListening(true);
      if (liveContinuousTimerRef.current !== null) {
        window.clearInterval(liveContinuousTimerRef.current);
      }
      // Bicara terus-menerus > 12 detik: commit berkala agar buffer browser
      // tidak memotong kalimat panjang.
      liveContinuousTimerRef.current = window.setInterval(() => {
        if (liveInterimRef.current.trim()) flushInterimToHistory();
      }, LIVE_CONTINUOUS_COMMIT_MS);
    } catch (error) {
      console.warn('Transkrip live tidak dapat dimulai:', error);
      recognitionRef.current = null;
      setIsLiveListening(false);
      setLiveSpeechNotice('Live Caption tidak dapat dimulai di browser ini. Transkrip akurat tetap dibuat dari rekaman setelah stop.');
    }
  };

  const stopLiveFallback = () => {
    liveFallbackActiveRef.current = false;
    liveFallbackRunIdRef.current += 1;
    if (liveFallbackTimerRef.current !== null) {
      window.clearTimeout(liveFallbackTimerRef.current);
      liveFallbackTimerRef.current = null;
    }
  };

  // Satu potongan audio mandiri (10 detik) yang bisa dikirim ke Gemini tanpa
  // menunggu rekaman selesai — dipakai saat Web Speech tidak tersedia.
  const captureLiveChunk = (stream: MediaStream, durationMs: number): Promise<Blob | null> => new Promise((resolve) => {
    try {
      const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']
        .find((candidate) => MediaRecorder.isTypeSupported(candidate));
      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: AUDIO_BITRATE_BPS
      });
      const chunks: Blob[] = [];
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        resolve(chunks.length ? new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }) : null);
      };
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onstop = finish;
      recorder.start();
      window.setTimeout(() => {
        try {
          if (recorder.state !== 'inactive') recorder.stop();
          else finish();
        } catch (error) {
          console.warn('Potongan audio live tidak dapat dihentikan:', error);
          finish();
        }
      }, durationMs);
    } catch (error) {
      console.warn('Fallback transkrip live tidak tersedia:', error);
      resolve(null);
    }
  });

  // Fallback hybrid: bila Web Speech tidak menghasilkan teks, potongan audio
  // dikirim ke Gemini tiap 10 detik sehingga transkrip tetap mengalir live.
  const runLiveFallback = async (stream: MediaStream, meetingId: string) => {
    const apiKey = getGeminiKey();
    if (!apiKey) {
      setLiveSpeechNotice('Live Caption tidak tersedia di browser ini. Transkrip akurat dibuat dari rekaman setelah stop.');
      return;
    }
    liveFallbackActiveRef.current = true;
    const runId = ++liveFallbackRunIdRef.current;
    const isCurrentRun = () =>
      liveFallbackActiveRef.current
      && liveFallbackRunIdRef.current === runId
      && recordingMeetingIdRef.current === meetingId;
    setLiveSpeechNotice('Transkrip Gemini live aktif (potongan audio).');
    let pendingChunk: { blob: Blob; startedAt: number } | null = null;
    let processing = false;
    const processPendingChunk = async () => {
      if (processing || !pendingChunk || !isCurrentRun()) return;
      if (geminiCooldownRemainingMs() > 0) return;
      processing = true;
      const currentChunk = pendingChunk;
      pendingChunk = null;
      try {
        const segments = await transcribeInlineAudio(
          apiKey,
          await readBlobAsBase64(currentChunk.blob, 'live-' + meetingId + '-' + currentChunk.startedAt + '.webm'),
          currentChunk.blob.type || 'audio/webm',
          currentChunk.startedAt
        );
        if (!isCurrentRun() || !segments.length) return;
        const recentText = () => liveSegmentsRef.current.slice(-5).map((segment) => segment.text).join(' ');
        let overlapSource = recentText();
        const fresh: TranscriptSegment[] = [];
        for (const segment of segments) {
          const text = stripTranscriptOverlap(overlapSource, segment.text);
          if (!text) continue;
          fresh.push({ ...segment, text });
          overlapSource = `${overlapSource} ${text}`.trim();
        }
        if (!fresh.length) return;
        liveSegmentsRef.current = [...liveSegmentsRef.current, ...fresh];
        liveFinalRef.current = liveSegmentsRef.current.map((segment) => segment.text).join(' ').trim();
        setLiveFinalPreview(fresh.map((segment) => segment.text).join(' '));
        persistTranscript(
          mergeTranscriptSegments(recordingBaselineRef.current, liveSegmentsRef.current),
          meetingId
        );
      } catch (error) {
        if (error instanceof GeminiCooldownError || (error instanceof GeminiHttpError && error.status === 429)) {
          setLiveSpeechNotice('Kuota Gemini dibatasi — transkrip live AI dijeda sementara, rekaman tetap berjalan.');
        } else {
          console.warn('[ABBA] Potongan transkrip live Gemini gagal:', error instanceof Error ? error.name : 'Error');
          if (isGeminiMediaInputError(error)
            || (error instanceof GeminiHttpError && (error.status === 401 || error.status === 403 || error.status === 400))) {
            liveFallbackActiveRef.current = false;
          }
        }
      } finally {
        processing = false;
        if (pendingChunk && isCurrentRun() && geminiCooldownRemainingMs() <= 0) {
          void processPendingChunk();
        }
      }
    };
    while (isCurrentRun()) {
      // Saat cooldown 429, tunggu sampai cooldown berakhir tanpa memanggil API
      // dan tanpa memperbarui status berulang setiap beberapa detik.
      const cooldownRemaining = geminiCooldownRemainingMs();
      if (cooldownRemaining > 0) {
        setLiveSpeechNotice('Kuota Gemini dibatasi — transkrip live AI dijeda sementara, rekaman tetap berjalan.');
        await wait(cooldownRemaining);
        continue;
      }
      setLiveSpeechNotice('Transkrip Gemini live aktif (potongan audio).');
      const startedAt = recordingElapsedSeconds();
      const chunk = await captureLiveChunk(stream, LIVE_FALLBACK_CHUNK_MS);
      if (!isCurrentRun()) break;
      if (!chunk || chunk.size < 2000) {
        await wait(300);
        continue;
      }
      // Batasi antrean preview; audio utama tetap utuh di MediaRecorder rekaman.
      pendingChunk = { blob: chunk, startedAt };
      void processPendingChunk();
    }
  };

  const stopRecording = () => {
    if (stopFlushLockRef.current) return;
    stopFlushLockRef.current = true;
    mobileFocusStateRef.current = 'flushing_stop';
    setMobileFocusState('flushing_stop');
    setIsAndroidPanelSheetOpen(false);
    try {
      stopLiveFallback();
      // Zero-gap: commit sisa ucapan sebelum mikrofon dimatikan.
      try {
        flushInterimToHistory();
      } catch (error) {
        console.error('Sisa transkrip gagal disimpan saat menghentikan rekaman:', error);
        pushToast('Sisa transkrip gagal disimpan. Periksa Panel Log sebelum meninggalkan rapat.', 'warning');
      }
      stopLiveRecognition(true);
      if (partRotationTimerRef.current !== null) {
        window.clearTimeout(partRotationTimerRef.current);
        partRotationTimerRef.current = null;
      }
      const recorder = mediaRecorderRef.current;
      mediaRecorderRef.current = null;
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch (error) {
          console.error('Perekam audio gagal dihentikan dengan normal:', error);
          pushToast('Perekam audio mengalami kendala saat berhenti. Periksa Panel Log.', 'warning');
        }
      }
      systemStreamRef.current?.getTracks().forEach((track) => track.stop());
      systemStreamRef.current = null;
      if (mixerContextRef.current) {
        const ctx = mixerContextRef.current;
        mixerContextRef.current = null;
        void ctx.close().catch(() => undefined);
      }
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
      stopMeter();
      if (recordingIntervalRef.current !== null) {
        window.clearInterval(recordingIntervalRef.current);
        recordingIntervalRef.current = null;
      }
      if (transcriptAutoSaveTimerRef.current !== null) {
        window.clearInterval(transcriptAutoSaveTimerRef.current);
        transcriptAutoSaveTimerRef.current = null;
      }
      // Lepas wake lock.
      try { wakeLockRef.current?.release?.(); } catch { /* ignore */ }
      wakeLockRef.current = null;
    } finally {
      setIsRecording(false);
      window.setTimeout(() => {
        mobileFocusStateRef.current = 'idle';
        setMobileFocusState('idle');
        stopFlushLockRef.current = false;
      }, 0);
    }
  };

  const startRecording = async () => {
    const reportRecordingIssue = (message: string) => {
      setRecordingError(message);
      if (window.innerWidth <= 768) pushToast(message, 'warning');
    };
    if (stopFlushLockRef.current || mobileFocusStateRef.current === 'flushing_stop') {
      pushToast('Transkrip sedang disimpan. Tunggu sebentar sebelum mulai merekam lagi.', 'info');
      return;
    }
    if (!selectedMeeting) {
      reportRecordingIssue('Pilih rapat terlebih dahulu sebelum mulai merekam.');
      return;
    }
    if (!auth) {
      reportRecordingIssue('Sesi akses belum siap. Muat ulang rapat lalu coba Rekam lagi.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      reportRecordingIssue(window.isSecureContext
        ? 'Browser ini tidak mendukung akses mikrofon.'
        : 'Akses mikrofon memerlukan koneksi aman (HTTPS). Buka aplikasi melalui HTTPS lalu coba lagi.');
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      reportRecordingIssue('Browser ini tidak mendukung perekaman audio. Perbarui Chrome/Android System WebView lalu coba lagi.');
      return;
    }
    // Klik ganda / sesi ganda tidak boleh meminta izin mikrofon dua kali.
    if (recordingStartingRef.current || isRecording) {
      if (!isRecording) pushToast('Permintaan mulai rekaman sedang diproses.', 'info');
      return;
    }
    recordingStartingRef.current = true;
    setRecordingError('');
    let acquiredMicStream: MediaStream | null = null;
    try {
      const currentStream = mediaStreamRef.current;
      const reusableStream = currentStream && currentStream.getAudioTracks().some((track) => track.readyState === 'live')
        ? currentStream
        : null;
      if (!localSaveReady) {
        if (isDirectoryPickerSupported()) {
          reportRecordingIssue('Penyimpanan lokal belum disiapkan. Pilih folder output lalu tekan Rekam lagi.');
          return;
        }
        setAutoLocalSaveEnabled(true);
        try {
          localStorage.setItem('abba_local_save_auto', '1');
        } catch (error) {
          console.warn('Preferensi penyimpanan lokal otomatis gagal disimpan:', error);
        }
      }
      // Pastikan izin tulis folder benar-benar aktif dalam event klik user (sinkron).
      const folderHandle = activeDirHandleRef.current ?? outputFolderHandle;
      if (folderHandle) {
        activeDirHandleRef.current = folderHandle;
        outputFolderRef.current = folderHandle;
        if (folderHandle.requestPermission) {
          try {
            const permission = await folderHandle.requestPermission({ mode: 'readwrite' });
            if (permission !== 'granted') {
              reportRecordingIssue('Izin tulis folder lokal tidak diberikan. Periksa izin folder lalu coba Rekam lagi.');
              return;
            }
            activeDirHandleRef.current = folderHandle;
          } catch (error) {
            console.warn('Permintaan izin folder lokal gagal:', error);
            reportRecordingIssue('Izin tulis folder lokal gagal. Periksa izin folder lalu coba Rekam lagi.');
            return;
          }
        }
      } else if (isDirectoryPickerSupported()) {
        reportRecordingIssue('Pilih folder output lokal sebelum mulai merekam.');
        return;
      }
      // Satu-satunya pemanggilan getUserMedia per sesi rekaman: mikrofon diperkuat.
      const micStream = reusableStream ?? await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      acquiredMicStream = micStream;
      micPermissionRef.current = 'granted';
      setMicPermission('granted');
      const space = getSessionNamespace(auth);
      const meetingId = selectedMeeting.id;
      // Snapshot transkrip sebelum rekaman: hasil Gemini nanti menggantikan
      // seluruh teks live, bukan menambah di atasnya.
      recordingBaselineRef.current = segments;
      liveSegmentsRef.current = [];
      liveFinalRef.current = '';
      setLiveFinalPreview('');
      setLiveInterim('');
      setLiveSpeechNotice('');
      liveUtteranceStartRef.current = null;
      lastFlushedTextRef.current = '';
      liveInterimRef.current = '';
      recordingMeetingIdRef.current = meetingId;
      recordingStartedAtRef.current = Date.now();
      recordingFileStampRef.current = meetingFileStamp();
      recordingPartRef.current = 1;
      setRecordingPart(1);
      setAuditFindings([]);
      let stream: MediaStream = micStream;
      let systemStream: MediaStream | null = null;
      if (recordSystemAudioRef.current && typeof navigator.mediaDevices.getDisplayMedia === 'function') {
        try {
          systemStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
          systemStream.getVideoTracks().forEach((track) => track.stop());
          if (!systemStream.getAudioTracks().length) {
            systemStream.getTracks().forEach((track) => track.stop());
            systemStream = null;
          }
        } catch (error) {
          console.warn('[ABBA] Suara sistem tidak dipilih, hanya mikrofon yang direkam:', error);
          systemStream = null;
        }
      }
      systemStreamRef.current = systemStream;
      try {
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (Ctx) {
          const mixer = new Ctx();
          mixerContextRef.current = mixer;
          if (mixer.state === 'suspended') void mixer.resume().catch(() => undefined);
          const dest = mixer.createMediaStreamDestination();
          const micSource = mixer.createMediaStreamSource(micStream);
          const micGain = mixer.createGain();
          micGain.gain.value = 1.8;
          const compressor = mixer.createDynamicsCompressor();
          compressor.threshold.value = -24;
          compressor.knee.value = 30;
          compressor.ratio.value = 12;
          compressor.attack.value = 0.003;
          compressor.release.value = 0.25;
          micSource.connect(micGain);
          micGain.connect(compressor);
          compressor.connect(dest);
          if (systemStream) {
            const sysSource = mixer.createMediaStreamSource(systemStream);
            const sysGain = mixer.createGain();
            sysGain.gain.value = 1.0;
            sysSource.connect(sysGain);
            sysGain.connect(dest);
          }
          stream = dest.stream;
        }
      } catch (error) {
        console.warn('[ABBA] Mixer audio tidak tersedia, memakai mikrofon langsung:', error);
        stream = micStream;
      }
      const mimeType = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus']
        .find((candidate) => MediaRecorder.isTypeSupported(candidate));
      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: 128000
      });
      audioChunksRef.current = [];
      mediaStreamRef.current = stream;
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) audioChunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const chunks = audioChunksRef.current;
        audioChunksRef.current = [];
        void finishRecording(chunks, space, meetingId, recordingPartRef.current, true);
      };
      const rotatePart = () => {
        if (recordingMeetingIdRef.current !== meetingId) return;
        // Zero-gap: jangan biarkan kata terakhir hilang saat rotasi part.
        flushInterimToHistory();
        const oldRecorder = mediaRecorderRef.current;
        const oldChunks = audioChunksRef.current;
        const oldPart = recordingPartRef.current;
        const nextPart = oldPart + 1;
        if (!oldRecorder || oldRecorder.state === 'inactive') return;
        // Buat MediaRecorder baru di atas stream yang sama, langsung start.
        const nextRecorder = new MediaRecorder(stream, {
          ...(mimeType ? { mimeType } : {}),
          audioBitsPerSecond: 128000
        });
        audioChunksRef.current = [];
        recordingPartRef.current = nextPart;
        setRecordingPart(nextPart);
        mediaRecorderRef.current = nextRecorder;
        nextRecorder.ondataavailable = (event) => {
          if (event.data.size > 0) audioChunksRef.current.push(event.data);
        };
        nextRecorder.onstop = () => {
          const chunks = audioChunksRef.current;
          audioChunksRef.current = [];
          void finishRecording(chunks, space, meetingId, nextPart, true);
        };
        nextRecorder.start(1000);
        // Hentikan recorder lama -> simpan Part lama secara diam-diam.
        oldRecorder.onstop = () => {
          void finishRecording(oldChunks, space, meetingId, oldPart, false);
        };
        try { oldRecorder.stop(); } catch (error) { console.warn('Rotasi recorder gagal:', error); }
        // Jadwalkan rotasi berikutnya.
        if (partRotationTimerRef.current !== null) window.clearTimeout(partRotationTimerRef.current);
        partRotationTimerRef.current = window.setTimeout(rotatePart, 900000);
      };
      if (partRotationTimerRef.current !== null) window.clearTimeout(partRotationTimerRef.current);
      partRotationTimerRef.current = window.setTimeout(rotatePart, 900000);
      recorder.start(1000);
      setRecordingError('');
      setRecordingSeconds(0);
      setIsRecording(true);
      mobileFocusStateRef.current = 'recording_focus';
      setMobileFocusState('recording_focus');
      setIsAndroidPanelSheetOpen(false);
      pushToast('Rekaman dimulai. Pastikan mikrofon aktif.', 'success');
      // Screen Wake Lock: cegah layar sleep saat rapat panjang.
      void (async () => {
        try {
          if ('wakeLock' in navigator) {
            wakeLockRef.current = await (navigator as any).wakeLock.request('screen');
          }
        } catch (error) {
          console.warn('Wake lock tidak tersedia:', error);
        }
      })();
      // Auto-save transkrip incremental tiap 120 detik.
      if (transcriptAutoSaveTimerRef.current !== null) window.clearInterval(transcriptAutoSaveTimerRef.current);
      transcriptAutoSaveTimerRef.current = window.setInterval(() => {
        try {
          const space = getSessionNamespace(auth);
          const latest = meetingsRef.current;
          localStorage.setItem(`${MEETINGS_SNAPSHOT_PREFIX}${space}`, serializeMeetingsSnapshot(latest));
          void saveMeetingsToIndexedDB(space, latest).catch(() => undefined);
          if (isSupabaseConfigured) {
            const meeting = latest.find((m) => m.id === meetingId);
            if (meeting) enqueueMeetingSync(auth.hash, meeting);
            void flushSyncQueue().then(() => setSyncQueueCount(getSyncQueueLength()));
          }
        } catch (error) {
          console.warn('Auto-save transkrip gagal:', error);
        }
      }, 120000);
      startMeter(stream);
      startLiveRecognition();
      // WebView tanpa SpeechRecognition langsung memakai potongan Gemini live;
      // browser lain menunggu watchdog agar tidak menggandakan transkripsi.
      stopLiveFallback();
      liveFallbackTimerRef.current = window.setTimeout(() => {
        liveFallbackTimerRef.current = null;
        if (recordingMeetingIdRef.current !== meetingId) return;
        if (liveFinalRef.current.trim()) return;
        void runLiveFallback(stream, meetingId);
      }, LIVE_SPEECH_SUPPORTED ? LIVE_FALLBACK_DELAY_MS : 0);
      recordingIntervalRef.current = window.setInterval(
        () => setRecordingSeconds((seconds) => seconds + 1),
        1000
      );
    } catch (error) {
      console.error('Perekaman gagal dimulai:', error);
      const errorName = error && typeof error === 'object' && 'name' in error
        ? String(error.name)
        : '';
      if (errorName === 'NotAllowedError' || errorName === 'PermissionDeniedError') {
        micPermissionRef.current = 'denied';
        setMicPermission('denied');
      }
      const message = errorName === 'NotAllowedError' || errorName === 'PermissionDeniedError'
        ? 'Izin mikrofon ditolak. Izinkan mikrofon untuk ABBA di pengaturan Android/browser, lalu tekan Rekam lagi.'
        : errorName === 'NotFoundError'
          ? 'Mikrofon tidak ditemukan. Sambungkan atau pilih mikrofon yang tersedia lalu coba lagi.'
          : errorName === 'NotReadableError'
            ? 'Mikrofon sedang digunakan atau tidak dapat dibuka. Tutup aplikasi lain yang memakai mikrofon lalu coba lagi.'
            : errorName === 'SecurityError'
              ? 'Browser memblokir akses mikrofon. Pastikan aplikasi dibuka melalui HTTPS dan izinkan mikrofon.'
              : 'Mikrofon gagal dibuka. Periksa izin dan koneksi mikrofon, lalu coba lagi.';
      mediaRecorderRef.current = null;
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
      acquiredMicStream?.getTracks().forEach((track) => track.stop());
      systemStreamRef.current?.getTracks().forEach((track) => track.stop());
      systemStreamRef.current = null;
      if (mixerContextRef.current) {
        void mixerContextRef.current.close().catch((closeError) => console.warn('Audio mixer gagal ditutup:', closeError));
        mixerContextRef.current = null;
      }
      reportRecordingIssue(message);
      appendDiagnosticLog({
        level: 'error',
        module: 'Audio & Lokal',
        action: 'Mulai rekaman',
        message: 'Perekaman tidak dapat dimulai.',
        detail: describeDiagnosticError(error)
      });
    } finally {
      recordingStartingRef.current = false;
    }
  };

  const transcribeInlineAudio = async (
    apiKey: string,
    base64: string,
    mimeType: string,
    offsetSeconds = 0,
    onStatus?: TranscriptStatusHandler,
    signal?: AbortSignal
  ): Promise<TranscriptSegment[]> => {
    throwIfAborted(signal);
    if (!base64 || !base64.trim()) {
      throw new AudioValidationError('Data audio kosong sehingga tidak dapat dikirim ke Gemini. Rekaman asli tetap tersimpan bila tersedia.');
    }
    if (!/^audio\//i.test((mimeType || '').split(';')[0].trim())) {
      throw new AudioValidationError('MIME type audio tidak valid ("' + (mimeType || 'kosong') + '"). Rekaman asli tetap tersimpan bila tersedia.');
    }
    const response = await callGeminiV1Beta(apiKey, [
      {
        text: 'Transkripsikan rekaman rapat berikut dalam bahasa aslinya. Balas hanya JSON: '
          + '{"segments":[{"timestamp":"MM:SS","text":"...","confidence":0.95}]}. '
          + 'Pecah per kalimat/paragraf pembicara, timestamp format MM:SS.'
      },
      { inlineData: { mimeType, data: base64 } }
    ], {
      json: true,
      onStatus: (message) => onStatus?.(message),
      ...(signal ? { signal } : {})
    });
    const parsed = parseJsonObject(response);
    const parsedSegments = parsed.segments;
    if (!Array.isArray(parsedSegments)) {
      return typeof parsed.transcript === 'string' ? transcriptToSegments(parsed.transcript) : [];
    }
    return parsedSegments
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const segment = item as { timestamp?: unknown; text?: unknown; confidence?: unknown };
        if (typeof segment.text !== 'string' || !segment.text.trim()) return null;
        const rawTimestamp = typeof segment.timestamp === 'string' ? segment.timestamp : '00:00';
        return createTranscriptSegment(
          segment.text,
          offsetSeconds > 0 ? shiftTimestamp(rawTimestamp, offsetSeconds) : rawTimestamp,
          typeof segment.confidence === 'number' ? segment.confidence : 0.9
        );
      })
      .filter((segment): segment is TranscriptSegment => segment !== null);
  };

  const transcribeAudioSource = async (
    source: Blob,
    fileName: string,
    apiKey: string,
    onStatus?: TranscriptStatusHandler,
    onSegments?: (segments: TranscriptSegment[]) => void,
    signal?: AbortSignal
  ): Promise<TranscriptSegment[]> => {
    if (!apiKey) throw new GeminiKeyMissingError();
    throwIfAborted(signal);
    const inlineLimit = Math.min(LARGE_AUDIO_THRESHOLD, MAX_GEMINI_INLINE_FILE_SIZE);
    validateAudioBlob(source, fileName);
    const sourceFile = source instanceof File ? source : new File([source], fileName, { type: source.type });

    // Fast path: berkas audio native Gemini (mis. MP3 hasil rekaman) yang muat
    // batas inline langsung dikirim tanpa didekode ke memori. Rapat panjang
    // tetap ringan karena tidak perlu AudioBuffer raksasa.
    if (isGeminiNativeAudioFile(sourceFile) && source.size <= inlineLimit) {
      onStatus?.('Mengirim ke Gemini (Bagian 1/1)...', 45);
      const result = mergeTranscriptSegments([], await transcribeInlineAudio(
        apiKey,
        await readBlobAsBase64(source, fileName),
        resolveGeminiAudioMimeType(sourceFile),
        0,
        onStatus,
        signal
      ));
      onSegments?.(result);
      onStatus?.('Menyimpan transkrip & sinkronisasi ke riwayat rapat...', 95);
      await wait(50);
      return result;
    }

    // Perkirakan memori sebelum dekode penuh: rapat sangat panjang di perangkat
    // terbatas dihentikan lebih awal dengan panduan memotong file, bukan crash.
    const estimatedDuration = await getAudioDurationSafe(source);
    if (Number.isFinite(estimatedDuration)) {
      const estimatedDecodeBytes = Math.ceil(estimatedDuration * AUDIO_SAMPLE_RATE * 4 * 1.5);
      if (estimatedDecodeBytes > getDecodeMemoryBudgetBytes()) {
        throw new Error('Rekaman ' + formatAudioTimestamp(estimatedDuration)
          + ' terlalu panjang untuk diproses sekaligus di perangkat ini. Potong menjadi 2-3 file berdurasi 45-90 menit, lalu unggah terpisah.');
      }
    }

    let readingProgress = 0;
    onStatus?.('Membaca & memvalidasi berkas audio...', 0);
    const readingTimer = window.setInterval(() => {
      readingProgress = Math.min(15, readingProgress + 1);
      onStatus?.('Membaca & memvalidasi berkas audio...', readingProgress);
    }, 100);
    let buffer: AudioBuffer;
    try {
      buffer = await decodeAudioBlob(source);
    } catch (error) {
      console.warn('[ABBA] Audio tidak dapat didekode di browser; transkripsi dihentikan:', fileName, error instanceof Error ? error.name : 'EncodingError');
      if (error instanceof AudioValidationError) throw error;
      throw new AudioValidationError('Data audio rusak atau tidak dapat didekode. Transkripsi otomatis dihentikan; rekaman asli tetap tersimpan bila tersedia.');
    } finally {
      window.clearInterval(readingTimer);
    }
    throwIfAborted(signal);
    onStatus?.('Membaca & memvalidasi berkas audio...', 15);
    await wait(50);

    const normalizedBytes = buffer.length * 2 + 44;
    if (normalizedBytes <= inlineLimit) {
      onStatus?.('Mengompresi & memecah audio menjadi bagian ringan...', 15);
      await wait(50);
      const wav = encodeMonoPcmWav(buffer);
      onStatus?.('Mengompresi & memecah audio menjadi bagian ringan...', 30);
      await wait(50);
      onStatus?.('Mengirim ke Gemini (Bagian 1/1)...', 45);
      const result = await transcribeInlineAudio(apiKey, await readBlobAsBase64(wav, fileName + '.wav'), 'audio/wav', 0, onStatus, signal);
      onSegments?.(result);
      onStatus?.('Menyimpan transkrip & sinkronisasi ke riwayat rapat...', 95);
      await wait(50);
      return result;
    }

    const memoryBudget = getDecodeMemoryBudgetBytes();
    if (buffer.length * 4 > memoryBudget) {
      throw new Error('Rekaman ' + formatAudioTimestamp(buffer.duration)
        + ' terlalu besar untuk diproses sekaligus di perangkat ini. Potong menjadi 2-3 file berdurasi 45-90 menit, lalu unggah terpisah.');
    }

    onStatus?.('Mengompresi & memecah audio menjadi bagian ringan...', 15);
    await wait(50);
    const samples = buffer.getChannelData(0);
    const sampleRate = buffer.sampleRate || AUDIO_SAMPLE_RATE;
    const bytesPerSecond = Math.max(1, sampleRate * 2);
    const maxChunkSeconds = Math.max(30, Math.floor(MAX_GEMINI_CHUNK_BYTES / bytesPerSecond));
    const chunkSeconds = Math.min(AUDIO_CHUNK_SECONDS, maxChunkSeconds);
    const chunkStep = Math.max(10, Math.min(chunkSeconds - AUDIO_CHUNK_OVERLAP_SECONDS, AUDIO_CHUNK_STEP_SECONDS));
    const totalChunks = Math.max(1, Math.ceil((buffer.duration - AUDIO_CHUNK_OVERLAP_SECONDS) / chunkStep));

    onStatus?.('Mengompresi & memecah audio menjadi bagian ringan...', 30);
    await wait(50);

    const segments: TranscriptSegment[] = [];
    const failedChunks: number[] = [];
    let processedUntil = 0;
    for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex += 1) {
      throwIfAborted(signal);
      if (processedUntil >= buffer.duration) break;
      const start = chunkIndex * chunkStep;
      const chunkLength = Math.min(chunkSeconds, buffer.duration - start);
      const sampleOffset = Math.floor(start * sampleRate);
      const chunkSamples = Math.min(Math.ceil(chunkLength * sampleRate), samples.length - sampleOffset);
      if (chunkSamples <= 0) break;
      const chunkView = samples.subarray(sampleOffset, sampleOffset + chunkSamples);

      const startProgress = 30 + Math.round((chunkIndex / totalChunks) * 65);
      onStatus?.('Mengirim & mentranskrip ke Gemini (Bagian ' + (chunkIndex + 1) + '/' + totalChunks + ')...', startProgress);
      await wait(50);
      try {
        const chunkBlob = encodeMonoPcmWavFromSamples(chunkView, sampleRate);
        await wait(50);
        const chunkSegments = await transcribeInlineAudio(
          apiKey,
          await readBlobAsBase64(chunkBlob, fileName + '-bagian-' + (chunkIndex + 1) + '.wav'),
          'audio/wav',
          start,
          onStatus,
          signal
        );
        segments.push(...chunkSegments);
        onSegments?.(chunkSegments);
        const completedProgress = 30 + Math.round(((chunkIndex + 1) / totalChunks) * 65);
        onStatus?.('Mengirim & mentranskrip ke Gemini (Bagian ' + (chunkIndex + 1) + '/' + totalChunks + ')...', completedProgress);
      } catch (error) {
        if (isAbortError(error)) throw createAbortError();
        // Cooldown 429 aktif: hentikan proses, jangan ulangi panggilan untuk
        // setiap bagian audio berikutnya (mencegah spam log & respons).
        if (error instanceof GeminiCooldownError) throw error;
        // Media ditolak (HTTP 400 INVALID_ARGUMENT): hentikan seluruh bagian.
        if (isGeminiMediaInputError(error)) throw error;
        console.error('[ABBA] Transkrip bagian ' + (chunkIndex + 1) + '/' + totalChunks + ' gagal:', error);
        failedChunks.push(chunkIndex + 1);
        if (error instanceof GeminiHttpError && (error.status === 401 || error.status === 403 || error.status === 429)) {
          throw error;
        }
      }
      processedUntil = start + chunkLength;
      await wait(50);
    }

    onStatus?.('Menyimpan transkrip & sinkronisasi ke riwayat rapat...', 95);
    await wait(50);
    if (!segments.length) {
      throw new Error(failedChunks.length
        ? 'Transkripsi gagal pada ' + failedChunks.length + ' bagian audio. Periksa koneksi lalu coba lagi.'
        : 'Transkripsi tidak menghasilkan teks. Pastikan audio berisi suara yang jelas.');
    }
    if (failedChunks.length) {
      console.warn('[ABBA] Bagian audio yang gagal ditranskrip:', failedChunks.join(', '));
    }
    // Rapikan batas potongan: buang duplikat akibat overlap 2 detik, lalu urutkan.
    return mergeTranscriptSegments([], segments);
  };

  const syncAudioTranscript = async () => {
    if (!selectedMeeting || !auth) return;
    const meetingId = selectedMeeting.id;
    const apiKey = ensureGeminiKey('Transkripsi audio');
    if (!apiKey) return;
    setIsSyncingAudio(true);
    setSyncProgress(0);
    setTranscriptStatus('Menyiapkan audio...');
    try {
      const cached = activeAudioBlobRef.current?.meetingId === meetingId ? activeAudioBlobRef.current.blob : null;
      const blob = cached ?? await getMeetingAudio(getSessionNamespace(auth), meetingId);
      if (!blob) {
        throw new Error('Belum ada audio untuk sesi ini. Rekam ulang atau unggah file audio lewat panel Data Ingest.');
      }
      const extension = getAudioExtensionFromBlob(blob);
      const liveKeys = collectLiveTextKeys(liveSegmentsRef.current);
      const baseSegments = transcriptToSegments(selectedMeeting.transcript ?? '')
        .filter((segment) => !liveKeys.has(segment.text.trim().toLowerCase()));
      const streamedSegments: TranscriptSegment[] = [];
      const nextSegments = await transcribeAudioSource(
        blob,
        'rekaman-' + meetingId + '.' + extension,
        apiKey,
        (message, progress) => {
          if (typeof progress === 'number') setSyncProgress(progress);
          setTranscriptStatus(message + (typeof progress === 'number' ? ' · ' + progress + '%' : ''));
        },
        (chunkSegments) => {
          streamedSegments.push(...chunkSegments);
          const mergedSoFar = mergeTranscriptSegments(
            baseSegments.length ? baseSegments : recordingBaselineRef.current,
            streamedSegments
          );
          persistTranscript(mergedSoFar, meetingId);
        }
      );
      if (!nextSegments.length) throw new Error('Transkripsi tidak menghasilkan teks.');
      const merged = mergeTranscriptSegments(
        baseSegments.length ? baseSegments : recordingBaselineRef.current,
        nextSegments
      );
      liveSegmentsRef.current = [];
      liveFinalRef.current = '';
      recordingBaselineRef.current = [];
      setLiveInterim('');
      persistTranscript(merged, meetingId);
      setSyncProgress(100);
      setTranscriptStatus('Transkrip sinkron · ' + nextSegments.length + ' segmen baru');
      pushToast(t('syncComplete') + ' (' + nextSegments.length + ' segmen).', 'success');
    } catch (error) {
      if (error instanceof AudioValidationError) {
        setTranscriptStatus('Transkripsi dilewati: data audio tidak valid atau kosong. Rekaman asli tetap tersimpan.');
      } else if (isGeminiMediaInputError(error)) {
        setTranscriptStatus('Transkripsi dilewati: Gemini menolak data audio (tidak valid/kosong). Rekaman asli tetap tersimpan.');
      } else {
        setTranscriptStatus('');
      }
      reportAIError('Sinkronisasi audio', error);
    } finally {
      setIsSyncingAudio(false);
    }
  };

  // Audit Sinyal: sorot kalimat ambigu + beri saran perbaikan tanpa API key.
  const runSignalAudit = () => {
    if (!segments.length) {
      pushToast('Audit Sinyal membutuhkan transkrip. Rekam suara atau impor file terlebih dahulu.', 'warning');
      return;
    }
    const findings: AuditFinding[] = [];
    const nextSegments = segments.map((segment) => {
      const audit = auditSegmentText(segment.text, segment.confidence);
      if (!audit) return segment.isAmbiguous ? { ...segment, isAmbiguous: false } : segment;
      findings.push({
        segmentId: segment.id,
        timestamp: segment.timestamp,
        text: segment.text,
        reasons: audit.reasons,
        suggestion: audit.suggestion
      });
      return { ...segment, isAmbiguous: true };
    });
    setSegments(nextSegments);
    setAuditFindings(findings);
    setTranscriptMode('review');
    pushToast(
      findings.length
        ? 'Audit Sinyal: ' + findings.length + ' bagian ambigu disorot. Terapkan saran pada panel di bawah transkrip.'
        : 'Audit Sinyal bersih: semua kalimat terbaca jelas.',
      findings.length ? 'warning' : 'success'
    );
  };

  const applyAuditSuggestion = (finding: AuditFinding) => {
    const nextSegments = segments.map((segment) => (
      segment.timestamp === finding.timestamp && segment.text === finding.text
        ? { ...segment, text: finding.suggestion, isAmbiguous: false, confidence: 1 }
        : segment
    ));
    persistTranscript(nextSegments);
    setAuditFindings((previous) => previous.filter((item) => item !== finding));
    pushToast('Saran audit diterapkan pada segmen ' + finding.timestamp + '.', 'success');
  };

  const correctTranscriptWithAI = async () => {
    if (!segments.length || !selectedMeetingId) return;
    const apiKey = ensureGeminiKey('Kalibrasi transkrip');
    if (!apiKey) return;
    setIsCorrecting(true);
    try {
      const response = await callGeminiV1Beta(apiKey, [{
        text: 'Perbaiki transkrip rapat berikut tanpa mengubah makna. Pertahankan format "[MM:SS] teks". '
          + 'Untuk bagian yang masih tidak jelas, tulis [[AMBIG: teks asli | saran]]. Kembalikan transkrip saja.\n\n'
          + segmentsToTranscript(segments)
      }]);
      const nextSegments = transcriptCorrectionToSegments(response);
      if (!nextSegments.length) throw new Error('Koreksi tidak menghasilkan teks.');
      persistTranscript(nextSegments);
      pushToast(t('syncComplete'), 'success');
    } catch (error) {
      reportAIError('Kalibrasi transkrip', error);
    } finally {
      setIsCorrecting(false);
    }
  };

  const generateNotes = async () => {
    if (!selectedMeetingId) return;
    const storedTranscript = meetingsRef.current
      .find((meeting) => meeting.id === selectedMeetingId)?.transcript?.trim();
    const transcript = storedTranscript || (segments.length ? segmentsToTranscript(segments) : transcriptDraft);
    if (!transcript.trim()) {
      pushToast(t('emptyTranscript'), 'warning');
      return;
    }
    const apiKey = ensureGeminiKey('Sintesis intel');
    if (!apiKey) return;
    setIsGeneratingNotes(true);
    try {
      const highlightedMoment = segments.filter((segment) => segment.isHighlight);
    const highlightBlock = highlightedMoment.length
      ? '\n\nMomen penting yang ditandai ⭐ (WAJIB diprioritaskan pada ringkasan dan tindak lanjut):\n'
        + highlightedMoment.map((segment) =>
          '- [' + segment.timestamp + '] ' + (segment.speaker ? segment.speaker + ': ' : '') + segment.text
        ).join('\n')
      : '';
    const styleInstruction = summaryStyle === 'detailed'
        ? 'Risalah detail dengan konteks lengkap per topik.'
        : summaryStyle === 'tasks'
          ? 'Fokus pada tugas, penanggung jawab, dan tenggat.'
          : 'Ringkasan eksekutif padat dan berorientasi keputusan.';
      const response = await callGeminiV1Beta(apiKey, [{
        text: 'Anda notulis rapat profesional. Gaya: ' + styleInstruction + ' '
          + 'Balas hanya JSON: {"executive_summary":"...","key_points":["..."],'
          + '"action_items":[{"task":"...","done":false}]}. Gunakan bahasa yang sama dengan transkrip. '
          + 'key_points berisi 4-7 poin pembahasan sebagai kalimat utuh dan bersih: tanpa nomor, tanpa awalan angka, tanpa tanda hubung, tanpa simbol bullet. '
          + 'action_items berupa tindak lanjut konkret beserta penanggung jawab dan tenggat bila disebutkan.'
          + highlightBlock + '\n\n' + transcript
      }], { json: true });
      const notes = normalizeGeneratedNotes(parseJsonObject(response));
      const currentTitle = meetingsRef.current.find((meeting) => meeting.id === selectedMeetingId)?.title ?? '';
      const smartTitle = needsSmartMeetingTitle(currentTitle)
        ? buildSmartMeetingTitle(notes.executive_summary)
        : '';
      const nowIso = new Date().toISOString();
      const patch = {
        executive_summary: notes.executive_summary,
        key_points: notes.key_points,
        action_items: notes.action_items,
        status: 'completed',
        ...(smartTitle ? { title: smartTitle } : {})
      };
      // Local-first: ringkasan langsung ditulis ke snapshot lokal sebelum UI/sync.
      persistMeetingsSnapshotNow(meetingsRef.current.map((meeting) =>
        meeting.id === selectedMeetingId ? { ...meeting, ...patch, updatedAt: nowIso } : meeting));
      updateMeeting(selectedMeetingId, patch);
      pushToast('Sintesis intel selesai: ringkasan eksekutif, poin pembahasan, dan tindak lanjut diperbarui.', 'success');
      if (smartTitle) {
        pushToast('Judul rapat otomatis diperbarui: "' + smartTitle + '"', 'info');
      }
    } catch (error) {
      reportAIError('Sintesis notula', error);
    } finally {
      setIsGeneratingNotes(false);
    }
  };

  const addCaptureFiles = async (incoming: FileList | File[]) => {
    const targetMeetingId = selectedMeetingId;
    if (!targetMeetingId) return;
    const next: CaptureFile[] = [];
    const existingKeys = new Set(
      captureFilesRef.current
        .filter((item) => item.meetingId === targetMeetingId)
        .map((item) => captureFileSignature(item.file))
    );
    let duplicateCount = 0;
    for (const file of Array.from(incoming)) {
      const kind = getFileKind(file);
      if (!kind) {
        pushToast(`${file.name}: format tidak didukung.`, 'error');
        continue;
      }
      // Cegah berkas yang sama masuk ganda ke antrean (nama + ukuran + waktu ubah).
      const key = captureFileSignature(file);
      if (existingKeys.has(key)) {
        duplicateCount += 1;
        continue;
      }
      existingKeys.add(key);
      let statusMessage: string | undefined;
      if (kind === 'audio') {
        try {
          statusMessage = formatAudioTimestamp(await getAudioDuration(file));
        } catch (error) {
          console.error('Durasi audio tidak terbaca:', file.name, error);
        }
      }
      next.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        meetingId: targetMeetingId,
        file,
        previewUrl: kind === 'image' ? URL.createObjectURL(file) : null,
        status: 'queued',
        progress: 0,
        ...(statusMessage ? { durationLabel: statusMessage } : {})
      });
    }
    if (duplicateCount > 0) {
      pushToast(`${duplicateCount} file yang sama sudah ada di antrean — dilewati agar tidak ganda.`, 'info');
    }
    if (next.length) {
      captureFilesRef.current = [...captureFilesRef.current, ...next];
      setCaptureFiles((previous) => [...previous, ...next]);
    }
  };

  const removeCaptureFile = (fileId: string) => {
    captureFilesRef.current = captureFilesRef.current.filter((item) => {
      if (item.id !== fileId) return true;
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      return false;
    });
    setCaptureFiles((previous) => previous.filter((item) => {
      if (item.id !== fileId) return true;
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      return false;
    }));
  };

  const cancelIngest = () => {
    const controller = ingestAbortRef.current;
    if (!controller) return;
    controller.abort();
    setCaptureFiles((previous) => previous.map((entry) =>
      entry.status === 'processing'
        ? { ...entry, status: 'queued', progress: 0, statusMessage: 'Menghentikan proses...' }
        : entry));
  };

  const processCaptureFiles = async () => {
    if (!selectedMeetingId) return;
    // Cegah klik ganda memulai dua proses ingest bersamaan pada antrean yang sama.
    if (isIngesting || ingestAbortRef.current) return;
    const meetingForIngest = selectedMeetingId;
    let queued = captureFiles.filter((item) =>
      item.meetingId === meetingForIngest && (item.status === 'queued' || item.status === 'error'));
    if (!queued.length) return;
    const needsAi = queued.some((item) => {
      const kind = getFileKind(item.file);
      return kind === 'audio' || kind === 'image';
    });
    let apiKey = '';
    if (needsAi) {
      const resolved = ensureGeminiKey('Transkrip file');
      if (!resolved) {
        setCaptureFiles((previous) => previous.map((entry) => {
          if (!queued.some((item) => item.id === entry.id)) return entry;
          const kind = getFileKind(entry.file);
          if (kind !== 'audio' && kind !== 'image') return entry;
          return { ...entry, status: 'error', progress: 100, error: GEMINI_KEY_MISSING_MESSAGE };
        }));
        // File catatan/materi (PDF, DOCX, TXT) tetap diproses tanpa API key
        // agar antrean tidak ikut terkunci gara-gara item audio/gambar.
        queued = queued.filter((entry) => {
          const kind = getFileKind(entry.file);
          return kind !== 'audio' && kind !== 'image';
        });
        if (!queued.length) return;
      } else {
        apiKey = resolved;
      }
    }
    const controller = new AbortController();
    ingestAbortRef.current = controller;
    const { signal } = controller;
    setIsIngesting(true);
    setIngestProgress(0);
    let completedCount = 0;
    let failedCount = 0;
    let aborted = false;
    let cooldownPaused = false;
    for (const [queueIndex, item] of queued.entries()) {
      if (signal.aborted) { aborted = true; break; }
      const update = (patch: Partial<CaptureFile>) => {
        setCaptureFiles((previous) => previous.map((entry) =>
          entry.id === item.id ? { ...entry, ...patch } : entry));
        if (typeof patch.progress === 'number') {
          setIngestProgress(Math.min(100, Math.round(((queueIndex + patch.progress / 100) / queued.length) * 100)));
        }
      };
      const kind = getFileKind(item.file);
      const baseSegments = transcriptToSegments(
        meetingsRef.current.find((meeting) => meeting.id === meetingForIngest)?.transcript ?? ''
      );
      update({
        status: 'processing',
        progress: 0,
        ...(kind === 'audio' ? { statusMessage: 'Membaca & memvalidasi berkas audio...' } : {})
      });
      const streamedSegments: TranscriptSegment[] = [];
      try {
        if (kind === 'audio') {
          // Simpan file audio unggahan ke arsip lokal lebih dulu agar bisa
          // diputar/diekspor ulang meski transkripsi AI gagal atau kena 429.
          if (auth) {
            const localSpace = getSessionNamespace(auth);
            activeAudioBlobRef.current = { meetingId: meetingForIngest, blob: item.file };
            try {
              await saveRecordingArchive({
                key: getAudioArchiveKey(localSpace, meetingForIngest),
                namespace: localSpace,
                meetingId: meetingForIngest,
                fileName: item.file.name,
                mimeType: resolveGeminiAudioMimeType(item.file),
                size: item.file.size,
                savedAt: Date.now(),
                blob: item.file
              });
            } catch (archiveError) {
              console.warn('[ABBA] Audio unggahan gagal masuk arsip lokal:', archiveError);
            }
            await storeMeetingAudio(localSpace, meetingForIngest, item.file).catch((storeError) => {
              console.warn('[ABBA] Audio unggahan gagal masuk IndexedDB sesi:', storeError);
            });
            updateMeeting(meetingForIngest, {
              audio_file_name: item.file.name,
              audio_mime_type: resolveGeminiAudioMimeType(item.file)
            });
            setAudioVersion((version) => version + 1);
          }
          const nextSegments = await transcribeAudioSource(item.file, item.file.name, apiKey, (message, progress) =>
            update({
              ...(typeof progress === 'number' ? { progress } : {}),
              statusMessage: message
            }), (chunkSegments) => {
            streamedSegments.push(...chunkSegments);
            const mergedSoFar = mergeTranscriptSegments(baseSegments, streamedSegments);
            // Simpan tiap potongan ke penyimpanan lokal segera.
            persistTranscript(mergedSoFar, meetingForIngest);
          }, signal);
          if (!nextSegments.length) throw new Error('Tidak ada teks yang terdeteksi.');
          update({ progress: 95, statusMessage: 'Menyimpan transkrip & sinkronisasi ke riwayat rapat...' });
          const merged = mergeTranscriptSegments(baseSegments, nextSegments);
          persistTranscript(merged, meetingForIngest);
          completedCount += 1;
          update({ status: 'done', progress: 100, statusMessage: `${nextSegments.length} segmen transkrip` });
        } else if (kind === 'text') {
          update({ progress: 30, statusMessage: 'Membaca berkas teks...' });
          const text = await readFileAsText(item.file);
          const nextSegments = transcriptToSegments(text);
          const current = meetingsRef.current.find((meeting) => meeting.id === meetingForIngest);
          persistTranscript(
            mergeTranscriptSegments(transcriptToSegments(current?.transcript ?? ''), nextSegments),
            meetingForIngest
          );
          completedCount += 1;
          update({ status: 'done', progress: 100, statusMessage: `${text.length} karakter` });
        } else if (kind === 'pdf') {
          update({ progress: 30, statusMessage: 'Membaca PDF...' });
          const text = await extractPdfText(item.file);
          const current = meetingsRef.current.find((meeting) => meeting.id === meetingForIngest);
          persistTranscript(
            mergeTranscriptSegments(transcriptToSegments(current?.transcript ?? ''), transcriptToSegments(text)),
            meetingForIngest
          );
          completedCount += 1;
          update({ status: 'done', progress: 100, statusMessage: 'PDF terbaca' });
        } else if (kind === 'office') {
          update({ progress: 30, statusMessage: 'Membaca dokumen...' });
          const text = await extractOfficeText(item.file);
          const current = meetingsRef.current.find((meeting) => meeting.id === meetingForIngest);
          persistTranscript(
            mergeTranscriptSegments(transcriptToSegments(current?.transcript ?? ''), transcriptToSegments(text)),
            meetingForIngest
          );
          completedCount += 1;
          update({ status: 'done', progress: 100, statusMessage: 'Dokumen terbaca' });
        } else if (kind === 'image') {
          update({ progress: 30, statusMessage: 'Menganalisis gambar...' });
          const compressed = await compressImageFile(item.file);
          const base64 = await readFileAsBase64(compressed);
          const text = await callGeminiV1Beta(apiKey, [
            { text: 'Ekstrak seluruh teks dan poin penting dari gambar materi rapat ini. Kembalikan teks biasa.' },
            { inlineData: { mimeType: 'image/jpeg', data: base64 } }
          ]);
          const current = meetingsRef.current.find((meeting) => meeting.id === meetingForIngest);
          persistTranscript(
            mergeTranscriptSegments(transcriptToSegments(current?.transcript ?? ''), transcriptToSegments(text)),
            meetingForIngest
          );
          completedCount += 1;
          update({ status: 'done', progress: 100, statusMessage: 'Gambar terbaca' });
        } else {
          update({ status: 'error', progress: 100, error: 'Format file tidak dikenali.' });
        }
      } catch (error) {
        // Segmen yang sudah diterima selalu disimpan ke lokal agar kerja tidak hilang.
        const partial = mergeTranscriptSegments(baseSegments, streamedSegments);
        if (streamedSegments.length) persistTranscript(partial, meetingForIngest);
        if (isAbortError(error) || signal.aborted) {
          aborted = true;
          update({
            status: 'queued',
            progress: 0,
            statusMessage: streamedSegments.length
              ? `${streamedSegments.length} segmen tersimpan sebelum dibatalkan`
              : 'Dibatalkan — file kembali ke antrean',
            error: undefined
          });
          break;
        }
        // Kuota 429: jangan tandai item gagal permanen dan jangan lanjut ke file
        // berikutnya. Item kembali ke antrean; data lokal tetap utuh.
        if (isGeminiRateLimitError(error)) {
          cooldownPaused = true;
          const waitSeconds = Math.max(1, Math.ceil(geminiCooldownRemainingMs() / 1000));
          update({
            status: 'queued',
            progress: 0,
            statusMessage: streamedSegments.length
              ? `${streamedSegments.length} segmen tersimpan · kuota AI dijeda ${waitSeconds} dtk`
              : `Kuota AI dijeda ${waitSeconds} dtk — file tetap di antrean`,
            error: undefined
          });
          break;
        }
        console.error('Ingest file gagal:', item.file.name, error);
        appendDiagnosticLog({
          level: 'error',
          module: 'Impor & Ekspor',
          action: 'Impor file: ' + item.file.name,
          message: 'Berkas gagal diproses menjadi transkrip.',
          detail: describeDiagnosticError(error)
        });
        failedCount += 1;
        update({
          status: 'error',
          progress: 100,
          error: describeGeminiError(error)
        });
      }
    }
    ingestAbortRef.current = null;
    setIsIngesting(false);
    setIngestProgress(100);
    if (cooldownPaused) {
      const waitSeconds = Math.max(1, Math.ceil(geminiCooldownRemainingMs() / 1000));
      pushToast(`Kuota Gemini dibatasi. Antrean file dijeda ${waitSeconds} dtk; data lokal tetap aman dan antrean bisa dilanjutkan setelah cooldown.`, 'warning');
      return;
    }
    if (aborted) {
      pushToast('Proses ingest dihentikan. File yang belum selesai dikembalikan ke antrean.', 'info');
      return;
    }
    if (failedCount && !completedCount) {
      pushToast('Tidak ada file yang berhasil diproses. Periksa pesan error pada antrean file.', 'error');
    } else if (failedCount) {
      pushToast(`${completedCount} file berhasil, ${failedCount} file gagal. Periksa detail pada antrean.`, 'warning');
    } else {
      pushToast('Transkrip siap. Klik "Sintesis Intel" pada panel catatan untuk membuat ringkasan eksekutif, poin pembahasan, dan tindak lanjut.', 'success');
    }
  };

  const handleRetrySyncQueue = async () => {
    if (!auth) { pushToast('Login terlebih dahulu untuk sinkronisasi cloud.', 'warning'); return; }
    const reset = retrySyncQueue();
    clearSyncError();
    appendDiagnosticLog({
      level: 'info',
      module: 'Cloud Sync',
      action: 'Coba ulang antrean sync',
      message: 'Percobaan ulang manual: ' + reset + ' item antrean direset.',
      detail: 'Antrean SYNC ' + reset + ' item · versi ' + APP_BUILD_VERSION
    });
    pushToast('Mencoba ulang ' + reset + ' perubahan…', 'info');
    await flushSyncQueue().catch((error) => {
      appendDiagnosticLog({
        level: 'warning',
        module: 'Cloud Sync',
        action: 'Kirim ulang antrean sync',
        message: 'Percobaan sinkronisasi ulang manual gagal.',
        detail: describeDiagnosticError(error)
      });
    });
    setSyncQueueCount(getSyncQueueLength());
    setSyncErrorDetail(getSyncErrorDetail());
    pushToast(getSyncQueueLength() > 0 ? 'Masih ada antrean tertunda — lihat Panel Log Error (Cloud Sync).' : 'Antrean sinkronisasi berhasil dikirim.', getSyncQueueLength() > 0 ? 'warning' : 'success');
  };

  const handleClearSyncQueue = () => {
    const removed = clearSyncQueue();
    appendDiagnosticLog({
      level: 'warning',
      module: 'Cloud Sync',
      action: 'Bersihkan antrean sync',
      message: removed > 0 ? removed + ' item antrean sync dibersihkan pengguna.' : 'Antrean sync sudah kosong.',
      detail: 'Item yang dibersihkan tidak akan dikirim ke Supabase; data lokal tetap utuh · versi ' + APP_BUILD_VERSION
    });
    setSyncQueueCount(0);
    setSyncErrorDetail(getSyncErrorDetail());
    pushToast(removed > 0 ? removed + ' item antrean dibersihkan. Data lokal tetap utuh.' : 'Antrean sync sudah kosong.', removed > 0 ? 'warning' : 'info');
  };

  // Klik badge SYNC: tampilkan penyebab spesifik, lalu coba kirim ulang antrean.
  const handleSyncBadgeClick = async () => {
    if (!auth) {
      pushToast('Login terlebih dahulu untuk sinkronisasi cloud.', 'warning');
      return;
    }
    if (syncQueueCount === 0) {
      pushToast(syncErrorDetail ? 'Sinkronisasi bermasalah: ' + syncErrorDetail : 'Tidak ada perubahan yang menunggu sinkronisasi.', syncErrorDetail ? 'warning' : 'info');
      return;
    }
    pushToast(
      syncErrorDetail
        ? '⏳ ' + syncQueueCount + ' perubahan tertunda — penyebab: ' + syncErrorDetail
        : '⏳ ' + syncQueueCount + ' perubahan menunggu. Mencoba sinkronisasi ulang...',
      syncErrorDetail ? 'error' : 'info'
    );
    await flushSyncQueue().catch((error) => {
      console.warn('Percobaan sinkronisasi ulang gagal:', error);
      appendDiagnosticLog({
        level: 'warning',
        module: 'Cloud Sync',
        action: 'Kirim ulang antrean sync',
        message: 'Percobaan sinkronisasi ulang gagal.',
        detail: describeDiagnosticError(error)
      });
    });
    setSyncQueueCount(getSyncQueueLength());
    setSyncErrorDetail(getSyncErrorDetail());
  };

  const handleSyncCloud = async () => {
    if (!auth) { pushToast('Login terlebih dahulu.', 'warning'); return; }
    if (!isSupabaseConfigured) { pushToast('Supabase belum dikonfigurasi.', 'warning'); return; }
    try {
      const space = getSessionNamespace(auth);
      const client = getSupabaseClient(space);
      if (!client) { pushToast('Klien Supabase tidak tersedia.', 'warning'); return; }
      const { data, error } = await client.from('meetings').select('*').eq('namespace', space);
      if (error) throw error;
      if (!Array.isArray(data)) { pushToast('Tidak ada data cloud.', 'info'); return; }
      setMeetings((prev) => {
        const byId = new Map(prev.map((m) => [m.id, m]));
        for (const row of data as any[]) {
          const meeting = normalizeStoredMeeting({
            id: row.id, title: row.title, description: row.description,
            meeting_date: row.meeting_date, createdAt: row.created_at, updatedAt: row.updated_at,
            status: row.status, transcript: row.transcript ?? undefined,
            executive_summary: row.executive_summary ?? undefined,
            key_points: row.key_points ?? [], action_items: row.action_items ?? [],
            speakers: row.speakers ?? [], viewer_code: row.viewer_code,
            audio_file_name: row.audio_file_name, audio_mime_type: row.audio_mime_type
          });
          if (!meeting) continue;
          const local = byId.get(meeting.id);
          if (!local || meetingTimestamp(meeting) >= meetingTimestamp(local)) byId.set(meeting.id, meeting);
        }
        return [...byId.values()].sort((a, b) => meetingTimestamp(b) - meetingTimestamp(a));
      });
      void flushSyncQueue().then(() => setSyncQueueCount(getSyncQueueLength()));
      pushToast('☁️ Tersinkron — riwayat cloud dimuat.', 'success');
    } catch (error) {
      console.error('Sinkronisasi cloud gagal:', error);
      appendDiagnosticLog({
        level: 'error',
        module: 'Cloud Sync',
        action: 'Sinkronisasi ' + 'meetings' + ' · select',
        message: 'Gagal memuat riwayat rapat dari Supabase.',
        detail: 'Tabel meetings · operasi select · ' + formatConciseCloudError(error)
          + ' · ' + describeSupabaseConfig()
          + ' · versi ' + APP_BUILD_VERSION
      });
      pushToast('Gagal sinkronisasi cloud.', 'error');
    }
  };

  const triggerBrowserDownload = (blob: Blob, fileName: string) => {
    try {
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = fileName;
      anchor.rel = 'noopener';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      pushToast('Unduhan ' + fileName + ' dimulai ke folder Downloads.', 'success');
    } catch (error) {
      console.error('Fallback download gagal:', error);
      pushToast('Gagal mengunduh rekaman. Silakan ekspor manual.', 'error');
    }
  };

  const handlePickOutputFolder = async () => {
    if (!isDirectoryPickerSupported()) {
      setAutoLocalSaveEnabled(true);
      try { localStorage.setItem('abba_local_save_auto', '1'); } catch { /* mode privat */ }
      pushToast(t('localSaveAutoToast'), 'success');
      return;
    }
    const picker = (window as unknown as WindowWithFileSystemAccess).showDirectoryPicker;
    if (!picker) {
      setAutoLocalSaveEnabled(true);
      try { localStorage.setItem('abba_local_save_auto', '1'); } catch { /* mode privat */ }
      pushToast(t('localSaveAutoToast'), 'success');
      return;
    }
    try {
      const handle = await picker({ mode: 'readwrite' });
      if (!(await ensureDirectoryPermission(handle))) {
        pushToast('Izin folder lokal tidak diberikan. Aktifkan kembali izin tulis folder lalu coba lagi.', 'warning');
        return;
      }
      outputFolderRef.current = handle;
      activeDirHandleRef.current = handle;
      setOutputFolderHandle(handle);
      await saveDirectoryHandle(handle).catch((error) => {
        console.warn('Folder lokal tidak dapat dipersistenkan:', error);
      });
      pushToast(`${t('folderSelected')} ${handle.name} · auto-save senyap aktif`, 'success');
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      console.error('Pemilihan folder output gagal:', error);
      pushToast('Folder output tidak dapat dipilih.', 'error');
    }
  };

  const getSessionsWithAudio = () => meetings.filter((meeting) => (audioBlobSizes[meeting.id] ?? 0) > 0);

  // Satu-satunya jalur ekspor audio: hanya saat tombol "Ekspor Audio (MP3)" diklik.
  const handleDownloadAudio = async (meeting: Meeting) => {
    if (!auth) return;
    const namespace = getSessionNamespace(auth);
    try {
      const blob = (activeAudioBlobRef.current?.meetingId === meeting.id
        ? activeAudioBlobRef.current.blob
        : null)
        ?? await loadRecordingArchive(namespace, meeting.id)
        ?? await getMeetingAudio(namespace, meeting.id);
      if (!blob) throw new Error(t('storageNoAudio'));
      // Rekaman lama (m4a/webm) dikonversi ke MP3 saat ekspor; bila encoder
      // tidak tersedia, file asli tetap diekspor dengan ekstensi yang aman.
      let exportBlob = blob;
      const alreadyMp3 = (blob.type || '').toLowerCase().includes('mpeg') || (blob.type || '').toLowerCase().includes('mp3');
      if (!alreadyMp3) {
        try {
          const mp3 = await encodeBlobToMp3(blob);
          if (mp3 && mp3.size >= 100) exportBlob = mp3;
        } catch (error) {
          console.warn('[ABBA] Ekspor MP3 gagal, file asli dipakai:', error);
        }
      }
      const extension = getAudioExtensionFromBlob(exportBlob);
      const fileName = 'ABBA_' + sanitizeFileName(meeting.title) + '_' + fileStamp() + '.' + extension;
      const folderName = await saveSessionFiles([{ name: fileName, data: exportBlob }]);
      setOutputHistory((previous) => [{
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        fileName,
        time: new Date().toLocaleTimeString(language === 'id' ? 'id-ID' : 'en-US'),
        size: formatFileSize(exportBlob.size)
      }, ...previous].slice(0, 40));
      pushToast(fileName + (folderName ? ' diekspor ke folder ' + folderName : ' diekspor ke folder Downloads') + '.', 'success');
    } catch (error) {
      console.error('Ekspor audio gagal:', error);
      pushToast(t('downloadError'), 'error');
    }
  };

  const handleDeleteAudioSession = async (meeting: Meeting) => {
    if (!auth) return;
    if (!window.confirm(t('confirmDeleteAudio').replace('{title}', meeting.title))) return;
    try {
      await deleteStoredAudio(getSessionNamespace(auth), meeting.id);
      await deleteRecordingArchive(getSessionNamespace(auth), meeting.id);
      if (activeAudioBlobRef.current?.meetingId === meeting.id) activeAudioBlobRef.current = null;
      updateMeeting(meeting.id, { audio_file_name: undefined, audio_mime_type: undefined });
      setAudioVersion((version) => version + 1);
      void refreshStorageEstimate();
      pushToast(t('audioDeleted'), 'success');
    } catch (error) {
      console.error('Penghapusan audio gagal:', error);
      pushToast(t('deleteError'), 'error');
    }
  };

  const handleClearCompletedAudio = async () => {
    if (!auth) return;
    try {
      const cleared = await clearCompletedAudioBlobs(getSessionNamespace(auth));
      setAudioVersion((version) => version + 1);
      void refreshStorageEstimate();
      pushToast(cleared > 0 ? `${cleared} audio lama dibersihkan.` : t('storageNoAudio'), 'info');
    } catch (error) {
      console.error('Pembersihan audio lama gagal:', error);
      appendDiagnosticLog({
        level: 'warning',
        module: 'Audio & Lokal',
        action: 'Bersihkan audio lama',
        message: 'Audio lama gagal dibersihkan dari penyimpanan lokal.',
        detail: describeDiagnosticError(error)
      });
      pushToast('Audio lama gagal dibersihkan.', 'error');
    }
  };

  const backupMeetings = async () => {
    if (!auth) return;
    try {
      const payload = {
        format: BACKUP_FORMAT,
        version: 1,
        exported_at: new Date().toISOString(),
        meetings: await Promise.all(meetings.map(async (meeting) => {
          const blob = await getMeetingAudio(getSessionNamespace(auth), meeting.id).catch(() => null);
          return {
            ...meeting,
            ...(blob ? { audio_data: await blobToDataUrl(blob) } : {})
          };
        }))
      };
      const folderName = await saveSessionFiles([
        { name: 'ABBA_Backup_' + fileStamp() + '.json', data: JSON.stringify(payload, null, 2) }
      ]);
      const now = Date.now();
      localStorage.setItem(LAST_BACKUP_STORAGE, String(now));
      setLastBackupAt(now);
      pushToast(folderName ? t('folderSelected') + ' ' + folderName : t('backup'), 'success');
    } catch (error) {
      console.error('Backup gagal:', error);
      appendDiagnosticLog({
        level: 'error',
        module: 'Impor & Ekspor',
        action: 'Backup rapat',
        message: 'Berkas backup gagal dibuat.',
        detail: describeDiagnosticError(error)
      });
      pushToast('Backup gagal dibuat.', 'error');
    }
  };

  const restoreFromBackup = async (file: File) => {
    if (!auth) return;
    try {
      const parsed: unknown = JSON.parse(await readFileAsText(file));
      if (!parsed || typeof parsed !== 'object' || !('meetings' in parsed)) {
        throw new Error('Berkas backup tidak valid.');
      }
      const rawMeetings = (parsed as { meetings?: unknown }).meetings;
      if (!Array.isArray(rawMeetings)) throw new Error('Berkas backup tidak berisi daftar rapat.');
      const restored = rawMeetings.filter(isBackupMeeting);
      if (!restored.length) throw new Error('Tidak ada sesi yang dapat dipulihkan.');
      const importedAudio = new Map<string, Blob>();
      for (const item of restored) {
        if (item.audio_data) importedAudio.set(item.id, dataUrlToBlob(item.audio_data));
      }
      const cleanMeetings = restored.map((item) => {
        const { audio_data: _audioData, ...meeting } = item;
        void _audioData;
        return normalizeStoredMeeting(meeting) ?? meeting;
      });
      const merged = new Map(meetings.map((meeting) => [meeting.id, meeting]));
      cleanMeetings.forEach((meeting) => merged.set(meeting.id, meeting));
      const next = [...merged.values()].sort(
        (left, right) => meetingTimestamp(right) - meetingTimestamp(left)
      );
      setMeetings(next);
      await saveMeetingsToIndexedDB(getSessionNamespace(auth), next, importedAudio);
      setAudioVersion((version) => version + 1);
      pushToast(t('restore'), 'success');
    } catch (error) {
      console.error('Restore gagal:', error);
      appendDiagnosticLog({
        level: 'error',
        module: 'Impor & Ekspor',
        action: 'Restore backup',
        message: 'Berkas backup gagal dipulihkan.',
        detail: describeDiagnosticError(error)
      });
      pushToast(error instanceof Error ? error.message : 'Restore gagal.', 'error');
    }
  };

  const buildCustomShareText = () => {
    if (!selectedMeeting) return '';
    const lines: string[] = [`*${selectedMeeting.title.toUpperCase()}*`];
    if (selectedMeeting.description) lines.push(`_${selectedMeeting.description}_`);
    const dateLabel = new Date(selectedMeeting.meeting_date).toLocaleDateString(
      language === 'id' ? 'id-ID' : 'en-US',
      { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }
    );
    lines.push(`_${dateLabel}_`, '');
    if (shareConfig.summary && executiveSummary) {
      lines.push(`*${t('executiveSummary').toUpperCase()}*`, executiveSummary, '');
    }
    if (shareConfig.points && keyPoints.length) {
      lines.push(`*${t('keyPoints').toUpperCase()}*`, ...keyPoints.map((point) => `• ${point}`), '');
    }
    if (shareConfig.actions && actionItems.length) {
      lines.push(`*${t('actionItems').toUpperCase()}*`, ...actionItems.map((item) => `${item.done ? '☑' : '☐'} ${item.task}`), '');
    }
    if (shareConfig.transcript) {
      lines.push(`*${t('transcriptFull').toUpperCase()}*`, segmentsToTranscript(segments), '');
    }
    lines.push(`— ${t('createdWith')}`);
    return lines.join('\n').trim();
  };

  const copyCustomNotes = async () => {
    try {
      await navigator.clipboard.writeText(buildCustomShareText());
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch (error) {
      console.error('Notula gagal disalin:', error);
      pushToast('Notula gagal disalin.', 'error');
    }
  };

  const sendCustomToWhatsApp = () => {
    window.open(`https://wa.me/?text=${encodeURIComponent(buildCustomShareText())}`, '_blank', 'noopener');
  };

  const downloadCustomTextFile = () => {
    if (!selectedMeeting) return;
    downloadBlobFile(buildCustomShareText(), `Notula_${sanitizeFileName(selectedMeeting.title)}.txt`);
  };

  const printMeetingNotes = () => {
    try {
      window.print();
    } catch (error) {
      console.error('Ekspor PDF gagal:', error);
      appendDiagnosticLog({
        level: 'error',
        module: 'Impor & Ekspor',
        action: 'Ekspor PDF',
        message: 'Dialog cetak/Ekspor PDF gagal dibuka.',
        detail: describeDiagnosticError(error)
      });
      pushToast('Ekspor PDF gagal dibuka pada perangkat ini.', 'error');
    }
  };

  // Format teks rapi untuk ditempel ke laporan bug / chat dukungan.
  const copyAllDiagnosticLogs = async () => {
    if (!diagnosticLogs.length) {
      pushToast('Belum ada log untuk disalin.', 'info');
      return;
    }
    const header = [
      '=== ABBA Smart Meeting — Panel Log Error ===',
      'Diekspor: ' + new Date().toLocaleString('id-ID'),
      'Total: ' + diagnosticLogs.length + ' log (' + errorLogCount + ' error/peringatan)',
      ''
    ].join('\n');
    const body = diagnosticLogs.map((entry) => {
      const time = new Date(entry.timestamp).toLocaleString('id-ID');
      return '[' + time + '] [' + entry.level.toUpperCase() + '] [' + entry.module + '] ' + entry.action
        + '\n  ' + entry.message
        + (entry.detail ? '\n  Detail: ' + entry.detail : '');
    }).join('\n\n');
    try {
      await navigator.clipboard.writeText(header + body);
      pushToast('Semua log disalin ke clipboard.', 'success');
    } catch (error) {
      console.error('Log gagal disalin:', error);
      pushToast('Log gagal disalin ke clipboard.', 'error');
    }
  };

  if (!authReady) {
    return <main className="auth-screen"><p>Memuat gerbang akses...</p></main>;
  }
  if (authError) {
    return <main className="auth-screen"><section className="auth-card"><h1>Gerbang akses gagal dimuat</h1><p role="alert">{authError}</p></section></main>;
  }
  if (viewerMeeting) {
    const viewerSegments = transcriptToSegments(viewerMeeting.transcript ?? '');
    const viewerSummary = viewerMeeting.executive_summary ?? '';
    const viewerPoints = viewerMeeting.key_points ?? [];
    const viewerActions = viewerMeeting.action_items ?? [];
    const viewerStatusClass = viewerMeeting.status === 'completed' ? 'status-capsule capsule-success' : 'status-capsule capsule-draft';
    const viewerTaskClass = (done: boolean) => done ? 'task-capsule task-done' : 'task-capsule';
    return (
      <div className="modern-root app-shell">
        <div className="glow-mesh" aria-hidden="true" />

        <nav className="capsule-nav no-print">
          <div className="brand-group">
            <div className="brand-icon"><img src="/logo-abba.png" alt="" /></div>
            <div>
              <div className="brand-title">ABBA Smart Meeting</div>
              <div className="brand-sub app-version-sub">{t('appSubtitle')} · {APP_BUILD_VERSION}</div>
            </div>
          </div>
          <div className="nav-actions">
            <span className="viewer-badge"><FileText size={13} /> {t('viewerMode')} · {t('viewerOnlyRead')}</span>
            <button type="button" className="action-pill pill-secondary" onClick={exitViewerMode}>
              {t('viewerExit')}
            </button>
          </div>
        </nav>

        <div className={'content-container' + (selectedMeeting ? ' meeting-content-container' : '')}>
          <div className="detail-view">
            <div className="hero-session">
              <div className="hero-text">
                <div className="hero-capsules">
                  <span className={viewerStatusClass}>
                    {viewerMeeting.status === 'completed' ? t('completed') : t('draft')}
                  </span>
                  <span className="date-capsule">
                    <Calendar size={12} />
                    {new Date(viewerMeeting.meeting_date).toLocaleDateString(language === 'id' ? 'id-ID' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </span>
                  <span className="viewer-code-chip">{t('viewerCodeLabel')}: {viewerMeeting.viewer_code}</span>
                </div>
                <h2>{viewerMeeting.title}</h2>
                <p>{viewerMeeting.description || t('meetingArchive')}</p>
              </div>
            </div>

            <div className="grid-workspace">
              <div className="workspace-column">
                <div className="transcript-box">
                  <div className="transcript-header">
                    <div className="transcript-heading">
                      <span className="panel-head-icon" aria-hidden="true"><FileText size={15} /></span>
                      <div className="panel-head-text">
                        <span className="transcript-label">{t('transcript')}</span>
                        <p>{t('transcriptSub')}</p>
                      </div>
                      <span className="transcript-verification">{t('viewerOnlyRead')}</span>
                    </div>
                  </div>
                  <div className="transcript-review-list">
                    {viewerSegments.length === 0 ? (
                      <div className="transcript-empty-state">{t('emptyTranscript')}</div>
                    ) : viewerSegments.map((segment) => (
                      <div key={segment.id} className="transcript-segment">
                        <span className="transcript-segment-time">{segment.timestamp}</span>
                        <span className="transcript-segment-text">{segment.text}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="workspace-column ws-col-right ws-detail-stack">
                <div className="notula-box ws-intel-panel">
                  <div className="notula-header">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <FileText size={16} color="#38bdf8" />
                      <h3>{t('notes')}</h3>
                    </div>
                  </div>
                  {viewerSummary ? (
                    <div className="notula-content">
                      <div className="notula-section">
                        <div className="section-tag"><Tag size={12} /> {t('executiveSummary').toUpperCase()}</div>
                        <div className="summary-bubble">{viewerSummary}</div>
                      </div>
                      {viewerPoints.length > 0 && (
                        <div className="notula-section">
                          <div className="section-tag"><Tag size={12} /> {t('keyPoints').toUpperCase()}</div>
                          <div className="points-list">
                            {viewerPoints.map((point, index) => (
                              <div key={index} className="point-item">
                                <span className="point-bullet" aria-hidden="true" />
                                <span>{point}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                      {viewerActions.length > 0 && (
                        <div className="notula-section">
                          <div className="section-tag"><Tag size={12} /> {t('actionItems').toUpperCase()}</div>
                          <div className="task-capsule-list">
                            {viewerActions.map((item, index) => (
                              <div key={index} className={viewerTaskClass(item.done)}>
                                {item.done
                                  ? <CheckCircle2 size={18} color="#10b981" />
                                  : <Circle size={18} color="#64748b" />}
                                <span>{item.task}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="empty-notula">
                      <div className="empty-icon-circle"><Sparkles size={28} color="#38bdf8" /></div>
                      <h5>{t('noNotes')}</h5>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!auth) {
    const locked = lockSeconds > 0;
    return (
      <main className="auth-screen">
        <div className="auth-panel">
          <div className="auth-tabs" role="tablist" aria-label="Metode masuk">
            <button
              type="button"
              role="tab"
              aria-selected={authTab === 'token'}
              className={authTab === 'token' ? 'active' : ''}
              onClick={() => { setAuthTab('token'); setLoginMessage(''); setAuthNotice(''); }}
            >
              Token
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={authTab === 'email'}
              className={authTab === 'email' ? 'active' : ''}
              onClick={() => { setAuthTab('email'); setLoginMessage(''); setAuthNotice(''); }}
            >
              Email &amp; Sandi
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={authTab === 'recovery'}
              className={authTab === 'recovery' ? 'active' : ''}
              onClick={() => { setAuthTab('recovery'); setLoginMessage(''); setAuthNotice(''); }}
            >
              Pemulihan
            </button>
          </div>

          {authTab === 'token' && (
            <form className="auth-card" onSubmit={(event) => void handleLogin(event)}>
              <img src="/logo-abba.png" alt="" />
              <h1>ABBA Smart Meeting</h1>
              <p>Masukkan kode token untuk melanjutkan.</p>
              <input
                id="access-token"
                type="password"
                autoComplete="current-password"
                value={loginToken}
                onChange={(event) => setLoginToken(event.target.value)}
                placeholder="Masukkan Kode Token..."
                aria-label="Masukkan Kode Token"
                disabled={locked}
                autoFocus
              />
              <button type="submit" className="btn-modal-save" disabled={locked}>Masuk</button>
            </form>
          )}

          {authTab === 'email' && (
            <form className="auth-card" onSubmit={(event) => void handleEmailLogin(event)}>
              <img src="/logo-abba.png" alt="" />
              <h1>Masuk Admin / Host</h1>
              <p>Gunakan email dan sandi akun Supabase Anda.</p>
              <input
                type="email"
                autoComplete="email"
                value={emailDraft}
                onChange={(event) => setEmailDraft(event.target.value)}
                placeholder="nama@perusahaan.com"
                aria-label="Email"
              />
              <input
                type="password"
                autoComplete="current-password"
                value={passwordDraft}
                onChange={(event) => setPasswordDraft(event.target.value)}
                placeholder="Sandi"
                aria-label="Sandi"
              />
              <button type="submit" className="btn-modal-save" disabled={emailLoading}>
                {emailLoading ? t('processing') : 'Masuk'}
              </button>
              <button
                type="button"
                className="auth-link-button"
                onClick={() => void handlePasswordReset()}
              >
                Lupa sandi? Kirim tautan reset ke email
              </button>
            </form>
          )}

          {authTab === 'recovery' && (
            <form className="auth-card" onSubmit={(event) => void handleRecoveryLogin(event)}>
              <img src="/logo-abba.png" alt="" />
              <h1>Pemulihan Akses</h1>
              <p>Masukkan Master Recovery Key yang dibuat dari Pengaturan.</p>
              <input
                type="password"
                autoComplete="off"
                value={recoveryDraft}
                onChange={(event) => setRecoveryDraft(event.target.value)}
                placeholder="RECOVERY-XXXX-XXXX-XXXX"
                aria-label="Master Recovery Key"
              />
              <button type="submit" className="btn-modal-save">Pulihkan Akses</button>
            </form>
          )}

          {loginMessage && <p className="auth-message" role="alert">{loginMessage}</p>}
          {authNotice && <p className="auth-message" role="status">{authNotice}</p>}
          {locked && <p className="auth-message" role="status">Terlalu banyak percobaan. Coba lagi dalam {lockSeconds} detik.</p>}
        </div>

        <form className="auth-viewer-card" onSubmit={(event) => void handleViewerLogin(event)}>
          <h2>{t('viewerAuthTitle')}</h2>
          <p>{t('viewerAuthHelp')}</p>
          <input
            id="viewer-code"
            type="text"
            autoComplete="off"
            maxLength={8}
            value={viewerCodeInput}
            onChange={(event) => setViewerCodeInput(event.target.value.toUpperCase())}
            placeholder="Contoh: K7M2QX9P"
            aria-label={t('viewerCodeLabel')}
          />
          {viewerError && <p className="auth-message" role="alert">{viewerError}</p>}
          <button type="submit" className="btn-modal-save" disabled={viewerLoading}>
            {viewerLoading ? t('processing') : t('viewerEnter')}
          </button>
        </form>
      </main>
    );
  }

  const guideSteps = selectedMeeting ? MEETING_GUIDE_STEPS : HOME_GUIDE_STEPS;
  const activeGuideStep = guideMode && guideStep !== null ? guideSteps[guideStep - 1] : undefined;
  const guideTargetClass = (target: string) =>
    activeGuideStep?.target === target ? ' guide-highlight' : '';

  return (
    <div className={`modern-root app-shell mobile-focus-${mobileFocusState}`}>
      <div className="glow-mesh" aria-hidden="true" />

      <nav className="capsule-nav no-print">
        <div className="brand-group">
          <div className="brand-icon"><img src="/logo-abba.png" alt="" /></div>
          <span
            className={'brand-status-dot ' + (isOnline ? 'is-online' : 'is-offline')}
            role="status"
            aria-label={isOnline ? t('networkOnline') : t('networkOffline')}
            title={isOnline ? t('networkOnline') : t('networkOffline')}
          />
          <div>
            <div className="brand-title">ABBA Smart Meeting</div>
            <div className="brand-sub app-version-sub">{t('appSubtitle')} · {APP_BUILD_VERSION}</div>
          </div>
        </div>
        <div className="nav-actions">
          {aiCooldownSeconds > 0 && (
            <span
              className="ai-cooldown-badge"
              role="status"
              title="Gemini API dibatasi (HTTP 429). Permintaan AI dijeda sementara; rekaman dan data lokal tetap aman."
            >
              ⏸ AI Cooldown {aiCooldownSeconds}s
            </span>
          )}
          <span className={`network-status ${isOnline ? '' : 'is-offline'}`}>
            <i /> {isOnline ? t('networkOnline') : t('networkOffline')}
          </span>
          {syncQueueCount > 0 && (
            <>
              <button
                type="button"
                className="sync-queue-badge"
                onClick={() => void handleSyncBadgeClick()}
                title={syncErrorDetail
                  ? 'Sinkronisasi tertunda — klik untuk detail: ' + syncErrorDetail
                  : 'Perubahan menunggu dikirim ke Supabase — klik untuk mencoba ulang'}
              >
                SYNC {syncQueueCount}
              </button>
              <button
                type="button"
                className="action-pill pill-secondary sync-queue-retry"
                onClick={() => void handleRetrySyncQueue()}
                title="Reset percobaan lalu kirim ulang antrean SYNC ke Supabase"
              >
                Coba Lagi Sync
              </button>
            </>
          )}
          <button
            type="button"
            className={'action-pill pill-secondary mac-dup-nav mobile-nav-btn' + guideTargetClass('home-sync')}
            onClick={() => void handleSyncCloud()}
            title="Sinkronkan Cloud"
            aria-label="Sinkronkan Cloud"
          >
            <RefreshCw size={16} className="mobile-only-icon" aria-hidden="true" />
            <span className="nav-btn-label">🔄 Sinkronkan Cloud</span>
          </button>
          <span
            className={'sync-status-badge' + (syncQueueCount > 0 ? ' is-pending' : !isOnline ? ' is-offline' : '')}
            title={syncQueueCount > 0
              ? (syncErrorDetail ? 'Penyebab: ' + syncErrorDetail : 'Status sinkronisasi cloud')
                + (syncRetrySeconds > 0 ? ' · coba ulang otomatis dalam ' + syncRetrySeconds + ' dtk' : '')
              : 'Status sinkronisasi cloud'}
          >
            {syncQueueCount > 0
              ? `⏳ Menunggu Sync (${syncQueueCount})`
              : !isOnline
                ? '📴 Offline — tersimpan lokal'
                : '☁️ Tersinkron'}
          </span>
          {installAvailable && (
            <button
              type="button"
              className="action-pill pill-install android-secondary-nav"
              onClick={() => {
                const prompt = installPromptRef.current;
                if (!prompt) return;
                void prompt.prompt().then(() => prompt.userChoice).then((choice) => {
                  if (choice.outcome === 'accepted') {
                    installPromptRef.current = null;
                    setInstallAvailable(false);
                    pushToast('Aplikasi ABBA Smart Meeting dipasang di perangkat ini.', 'success');
                  }
                }).catch((error) => console.warn('Instalasi aplikasi dibatalkan:', error));
              }}
            >
              <Download size={14} /> Instal Aplikasi
            </button>
          )}
          <button
            type="button"
            className="action-pill pill-secondary android-secondary-nav"
            onClick={() => { setGuideMode(true); setGuideStep(1); setGuideListOpen(false); }}
            title="Panduan interaktif penggunaan aplikasi"
          >
            ? Panduan
          </button>
          <button
            type="button"
            className={'action-pill mac-dup-nav log-badge-btn mobile-nav-btn' + (errorLogCount > 0 ? ' has-alerts' : '')}
            onClick={() => setShowLogPanel(true)}
            title="Buka Panel Log Error terpusat"
            aria-label="Buka Panel Log Error terpusat"
            aria-haspopup="dialog"
          >
            <AlertTriangle size={14} aria-hidden="true" /> <span className="nav-btn-label">Log Error ({errorLogCount})</span>
          </button>
          <button
            type="button"
            className={'action-pill pill-secondary mobile-nav-btn' + guideTargetClass('home-settings')}
            title={t('settings')}
            aria-label={t('settings')}
            onClick={() => {
              setShowSettingsModal(true);
              void refreshStorageEstimate();
            }}
          >
            <SettingsIcon size={14} aria-hidden="true" /> <span className="nav-btn-label">{t('settings')}</span>
          </button>
          <button
            type="button"
            className="action-pill pill-secondary mobile-nav-btn"
            title={t('logout')}
            aria-label={t('logout')}
            onClick={() => logout()}
          >
            <LogOut size={16} className="mobile-only-icon" aria-hidden="true" />
            <span className="nav-btn-label">{t('logout')}</span>
          </button>
        </div>
      </nav>

      {guideMode && (
        <div className="guide-banner">
          <span>💡 Mode Panduan Aktif: Ikuti kartu panduan dan area yang disorot cyan untuk melihat fungsi & tips</span>
          <button type="button" className="guide-banner-close" onClick={() => { setGuideMode(false); setGuideStep(null); setGuideListOpen(false); }}>Selesai</button>
        </div>
      )}

      {guideMode && activeGuideStep && (
        <div className="guide-tooltip" role="dialog" aria-label={activeGuideStep.title}>
          <h4>{activeGuideStep.title}</h4>
          <p>{activeGuideStep.text}</p>
          <div className="guide-tooltip-nav">
            <button
              type="button"
              className="guide-prev"
              disabled={guideStep === 1}
              onClick={() => setGuideStep(Math.max(1, (guideStep ?? 1) - 1))}
            >
              ← Sebelumnya
            </button>
            <span className="guide-counter">Langkah {guideStep} dari {guideSteps.length}</span>
            <button
              type="button"
              className="guide-next"
              disabled={guideStep === guideSteps.length}
              onClick={() => setGuideStep(Math.min(guideSteps.length, (guideStep ?? 1) + 1))}
            >
              Lanjut →
            </button>
          </div>
          <button
            type="button"
            className="guide-list-toggle"
            aria-expanded={guideListOpen}
            onClick={() => setGuideListOpen((open) => !open)}
          >
            ☰ Daftar Semua Fungsi ({guideSteps.length} langkah)
          </button>
          {guideListOpen && (
            <ol className="guide-step-list">
              {guideSteps.map((step, index) => (
                <li key={step.title}>
                  <button
                    type="button"
                    className={'guide-step-link' + (guideStep === index + 1 ? ' is-active' : '')}
                    onClick={() => { setGuideStep(index + 1); setGuideListOpen(false); }}
                  >
                    {step.title}
                  </button>
                </li>
              ))}
            </ol>
          )}
          <button type="button" className="guide-done" onClick={() => { setGuideMode(false); setGuideStep(null); setGuideListOpen(false); }}>
            Selesai
          </button>
        </div>
      )}

      <div className="content-container">
        {selectedMeeting ? (
          <div className={`detail-view android-panel-${androidPanel} mobile-focus-${mobileFocusState} ${correctionSegmentId ? 'has-mobile-focus-correction' : ''} ${!isOnline ? 'has-offline-banner' : ''}`}>
            {!isOnline && (
              <div className="offline-recording-banner" role="status" aria-live="polite">
                {language === 'id'
                  ? '⚠️ Koneksi internet terputus — Rekaman audio lokal (MP3) tetap aman berjalan dan catatan akan otomatis tersinkron ke Cloud saat online kembali.'
                  : '⚠️ Internet connection lost — Local audio recording (MP3) keeps running safely and notes will sync to the Cloud automatically once you are back online.'}
              </div>
            )}
            <header className="meeting-top-header">
              <div className="detail-topbar">
                <button type="button" className="back-capsule" onClick={() => setSelectedMeetingId(null)}>
                  <ArrowLeft size={14} /> {t('back')}
                </button>
              </div>

              <div className="hero-session">
                <div className="hero-text">
                  <div className="hero-capsules">
                    <span className={`status-capsule ${selectedMeeting.status === 'completed' ? 'capsule-success' : 'capsule-draft'}`}>
                      {selectedMeeting.status === 'completed' ? t('completed') : t('draft')}
                    </span>
                    <span className="date-capsule">
                      <Calendar size={12} />
                      {new Date(selectedMeeting.meeting_date).toLocaleDateString(language === 'id' ? 'id-ID' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </span>
                  </div>
                  <h2>{selectedMeeting.title}</h2>
                  <p>{selectedMeeting.description || t('meetingArchive')}</p>
                </div>
              </div>

              <div className="meeting-top-status" aria-label={language === 'id' ? 'Ringkasan status sesi' : 'Session status summary'}>
                <span className={'top-status-chip top-status-timer' + (isRecording ? ' is-live' : '')}>
                  <Clock size={12} aria-hidden="true" /> {formatAudioTimestamp(recordingSeconds)}
                </span>
                <button
                  type="button"
                  className="android-panel-trigger"
                  aria-expanded={isAndroidPanelSheetOpen}
                  aria-controls="mobile-panel-sheet"
                  onClick={() => setIsAndroidPanelSheetOpen((open) => !open)}
                >
                  Panel
                </button>
                <span className="top-status-chip">
                  Part {recordingPart} • Auto-save 15 mnt
                </span>
                <span className={'top-status-chip ' + (localSaveReady ? 'is-ok' : 'is-warn')}>
                  {localSaveReady ? '✅ ' + t('localSaveBadgeReady') : '⚠️ ' + t('localSaveBadgePending')}
                </span>
                <span className={'top-status-chip ' + (isOnline ? 'is-ok' : 'is-warn')}>
                  {isOnline ? t('networkOnline') : t('networkOffline')}
                </span>
              </div>
            </header>

            <div className={`mobile-panel-sheet no-print${isAndroidPanelSheetOpen ? ' is-open' : ''}`} aria-hidden={!isAndroidPanelSheetOpen}>
              <button
                type="button"
                className="mobile-panel-backdrop"
                tabIndex={isAndroidPanelSheetOpen ? 0 : -1}
                aria-label="Tutup Panel"
                onClick={() => setIsAndroidPanelSheetOpen(false)}
              />
              <section id="mobile-panel-sheet" className="mobile-panel-sheet-content" role="dialog" aria-modal="true" aria-label="Panel">
                <div className="mobile-panel-sheet-head">
                  <strong>Panel</strong>
                  <button type="button" className="mobile-panel-sheet-close" onClick={() => setIsAndroidPanelSheetOpen(false)} aria-label="Tutup Panel">
                    ×
                  </button>
                </div>
                <div className="mobile-panel-sheet-actions">
                  <button type="button" onClick={() => openAndroidPanel('upload')}><Upload size={17} aria-hidden="true" /> Upload</button>
                  <button type="button" onClick={() => openAndroidPanel('brief')}><Sparkles size={17} aria-hidden="true" /> Brief</button>
                  <button type="button" onClick={() => openAndroidPanel('recent')}><Archive size={17} aria-hidden="true" /> Riwayat</button>
                  <button
                    type="button"
                    onClick={() => { setIsAndroidPanelSheetOpen(false); void handleSyncCloud(); }}
                  >
                    <RefreshCw size={17} aria-hidden="true" /> Sync
                  </button>
                </div>
              </section>
            </div>

            <div className="grid-workspace workspace-grid-2col">
              <div className="workspace-column ws-col-left">
                <div className="recorder-box">
                  <div className="recorder-header panel-head">
                    <span className="panel-head-icon" aria-hidden="true"><Mic size={15} /></span>
                    <div className="panel-head-text">
                      <span className={`live-dot ${isRecording ? 'is-active' : ''}`} />
                      <h4>{t('recorder')}</h4>
                    </div>
                    <button
                      type="button"
                      className={'local-save-badge-btn ' + (localSaveReady ? 'is-ready' : 'is-pending') + guideTargetClass('meeting-save')}
                      onClick={() => void handlePickOutputFolder()}
                      disabled={isRecording}
                      title={localSaveReady
                        ? (t('localSaveDescReady') + (outputFolderHandle ? ' (' + outputFolderHandle.name + ')' : ''))
                        : !isDirectoryPickerSupported()
                          ? t('localSaveDescAuto')
                          : t('localSaveDescPending')}
                      aria-label={(localSaveReady ? t('localSaveBadgeReady') : t('localSaveBadgePending')) + (outputFolderHandle ? ': ' + outputFolderHandle.name : '')}
                    >
                      {localSaveReady
                        ? '✅ ' + t('localSaveBadgeReady') + ': ' + (outputFolderHandle ? outputFolderHandle.name : t('localSaveAutoName'))
                        : '⚠️ ' + t('localSaveBadgePending')}
                    </button>
                    <div className={'timer-row' + guideTargetClass('meeting-autosplit')}>
                      <div className={`timer-display ${isRecording ? 'pulse-timer' : ''}`}>
                        {formatAudioTimestamp(recordingSeconds)}
                      </div>
                      {isRecording && (
                        <>
                          <span className="recording-part-badge">Part {recordingPart} • Auto-save tiap 15 mnt</span>
                        </>
                      )}
                      <div
                        className={`spectrum-bars ${isRecording ? 'is-live' : ''}`}
                        ref={spectrumRef}
                        role="img"
                        aria-label={isRecording ? 'Spektrum suara mikrofon aktif' : 'Spektrum suara siaga'}
                      >
                        {Array.from({ length: SPECTRUM_BAR_COUNT }, (_, index) => (
                          <i key={index} />
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="recorder-controls">
                    {isRecording ? (
                      <button type="button" className="btn-rec-start" onClick={stopRecording}>
                        <Square size={15} /> {t('stopRecording')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className={'btn-rec-start' + guideTargetClass('meeting-record')}
                        onClick={() => void startRecording()}
                        title={t('startRecording')}
                      >
                        <Mic size={15} /> {t('startRecording')}
                      </button>
                    )}
                    <button
                      type="button"
                      className={'mark-moment-button' + (segments.some((segment) => segment.isHighlight) ? ' has-mark' : '') + guideTargetClass('meeting-moment')}
                      onClick={markMoment}
                      disabled={!segments.length}
                      title="Tandai segmen terbaru sebagai momen penting (⭐) agar diprioritaskan di Intelligence Brief"
                    >
                      ⭐ {language === 'id' ? 'Tandai Momen' : 'Mark Moment'}
                    </button>
                    <button
                      type="button"
                      className={'sync-audio-button' + guideTargetClass('meeting-sync')}
                      disabled={isSyncingAudio || (!audioUrl && activeAudioBlobRef.current?.meetingId !== selectedMeeting.id)}
                      onClick={() => void syncAudioTranscript()}
                    >
                      <Volume2 size={14} /> {isSyncingAudio ? `Memproses Transkrip • ${syncProgress}%` : t('syncAudio')}
                    </button>
                    <label
                      className={`live-caption-toggle ${liveCaptionEnabled ? 'is-on' : ''}`}
                      title={`Transkrip real-time Web Speech API (izin mikrofon: ${micPermission}). Aktif otomatis setiap merekam, tanpa API key.`}
                    >
                      <input
                        type="checkbox"
                        checked={liveCaptionEnabled}
                        disabled={!LIVE_SPEECH_SUPPORTED}
                        onChange={(event) => {
                          const next = event.target.checked;
                          liveCaptionEnabledRef.current = next;
                          setLiveCaptionEnabled(next);
                          setLiveSpeechNotice('');
                          if (!next) stopLiveRecognition();
                          else if (isRecording) startLiveRecognition();
                        }}
                      />
                      <span>Live Caption</span>
                    </label>
                    <label
                      className={`live-caption-toggle ${recordSystemAudio ? 'is-on' : ''} android-secondary-control` + guideTargetClass('meeting-record')}
                      title="Tangkap suara Zoom/Meet/YouTube dari tab atau layar (getDisplayMedia) lalu campur dengan mikrofon."
                    >
                      <input
                        type="checkbox"
                        checked={recordSystemAudio}
                        disabled={isRecording || typeof navigator.mediaDevices?.getDisplayMedia !== 'function'}
                        onChange={(event) => {
                          const next = event.target.checked;
                          recordSystemAudioRef.current = next;
                          setRecordSystemAudio(next);
                        }}
                      />
                      <span>🔊 {t('recordSystemAudio')}</span>
                    </label>
                  </div>
                  {audioUrl && (
                    <div className="audio-player-wrap">
                      <audio
                        key={audioUrl}
                        className="custom-audio"
                        controls
                        preload="metadata"
                        src={audioUrl}
                        onError={() => setAudioPlaybackError('Pemutar audio gagal membaca berkas. Klik "Muat Ulang Audio".')}
                      />
                      <button
                        type="button"
                        className="audio-download-button"
                        onClick={() => void handleDownloadAudio(selectedMeeting)}
                      >
                        <Download size={13} /> Ekspor Audio (MP3)
                      </button>
                    </div>
                  )}
                  {audioPlaybackError && (
                    <p className="capture-file-error audio-playback-error" role="alert">
                      {audioPlaybackError}{' '}
                      <button
                        type="button"
                        className="audio-reload-button"
                        onClick={() => { setAudioPlaybackError(''); setAudioVersion((version) => version + 1); }}
                      >
                        Muat Ulang Audio
                      </button>
                    </p>
                  )}
                  {recordingError && <p className="capture-file-error" role="alert">{recordingError}</p>}
                  {transcriptStatus && <p className="transcript-status-line" role="status">{transcriptStatus}</p>}
                </div>

                <div className={'upload-material-box' + guideTargetClass('meeting-upload') + (isUploadOpen ? '' : ' compact-collapsed')}>
                  <div className="upload-material-header">
                    <Upload size={15} />
                    <div>
                      <h4>{t('uploadPanelTitle')}</h4>
                      <p>{t('dropFiles')} · auto-save aktif</p>
                      <span className="compact-summary">
                        {meetingCaptureFiles.length
                          ? meetingCaptureFiles.length + (language === 'id' ? ' file di antrean impor' : ' files in import queue')
                          : (language === 'id' ? 'MP3 / M4A / PDF / DOCX siap diimpor' : 'MP3 / M4A / PDF / DOCX ready to import')}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="upload-material-toggle"
                      onClick={() => setIsUploadOpen((open) => !open)}
                      aria-expanded={isUploadOpen}
                    >
                      {isUploadOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    </button>
                  </div>
                  <div className={`upload-material-content ${isUploadOpen ? 'is-open' : ''}`}>
                    <div className="upload-material-content-inner">
                      <div
                        className={`capture-dropzone ${isDragging ? 'capture-dropzone-active' : ''}`}
                        role="button"
                        tabIndex={0}
                        aria-label={t('dropzoneHint')}
                        onClick={() => fileInputRef.current?.click()}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            fileInputRef.current?.click();
                          }
                        }}
                        onDragOver={(event) => {
                          event.preventDefault();
                          setIsDragging(true);
                        }}
                        onDragLeave={() => setIsDragging(false)}
                        onDrop={(event) => {
                          event.preventDefault();
                          setIsDragging(false);
                          void addCaptureFiles(event.dataTransfer.files);
                        }}
                      >
                        <input
                          ref={fileInputRef}
                          className="capture-dropzone-input"
                          type="file"
                          multiple
                          accept={ACCEPTED_INGEST_EXTENSIONS.join(',')}
                          onClick={(event) => event.stopPropagation()}
                          onChange={(event) => {
                            if (event.target.files) void addCaptureFiles(event.target.files);
                            event.target.value = '';
                          }}
                        />
                        <Upload size={16} className="capture-dropzone-icon" />
                        <span className="capture-dropzone-text">
                          Impor Materi &amp; Audio (MP3, M4A, AAC, OGG, WAV, PDF, DOCX)
                        </span>
                        <span className="capture-dropzone-add" aria-hidden="true">+ Pilih File</span>
                      </div>

                      {meetingCaptureFiles.length > 0 && (
                        <div className="capture-queue">
                          <div className="capture-queue-header">
                            <span>{t('fileQueue')}</span>
                            <span className="upload-queue-count">{meetingCaptureFiles.length}</span>
                          </div>
                          {meetingCaptureFiles.map((item) => {
                            const kind = getFileKind(item.file);
                            return (
                              <div key={item.id} className="capture-file-card">
                                <div className="capture-file-preview" aria-hidden="true">
                                  {kind === 'image' && item.previewUrl
                                    ? <img src={item.previewUrl} alt="" />
                                    : kind === 'audio' ? <FileAudio size={16} /> : <FileText size={16} />}
                                </div>
                                <div className="capture-file-info">
                                  <strong title={item.file.name}>{item.file.name}</strong>
                                  <div className="capture-file-meta">
                                    <span>{formatFileSize(item.file.size)}</span>
                                    {item.durationLabel && <span>{item.durationLabel}</span>}
                                    <span className="capture-file-percent">{item.progress}%</span>
                                    <span className={`capture-file-status capture-status-${item.status}`}>
                                      {item.status === 'queued' ? t('waiting')
                                        : item.status === 'processing' ? t('processing')
                                          : item.status === 'done' ? '✓' : '!'}
                                    </span>
                                  </div>
                                  <progress value={item.progress} max={100} aria-label={`${item.file.name} ${item.progress}%`} />
                                  {item.statusMessage && <span role="status">{item.statusMessage}</span>}
                                  {item.error && <span className="capture-file-error" role="alert">{item.error}</span>}
                                </div>
                                <button
                                  type="button"
                                  className="capture-file-remove"
                                  onClick={() => removeCaptureFile(item.id)}
                                  aria-label={`${t('deleteMeeting')}: ${item.file.name}`}
                                  title={t('deleteMeeting')}
                                >
                                  <X size={13} />
                                </button>
                              </div>
                            );
                          })}
                          {isIngesting && (
                            <div className="ingest-progress-row">
                              <div className="ingest-progress-label">
                                <span>{t('processingTranscript')}</span>
                                <span className="ingest-progress-value">{ingestProgress}%</span>
                              </div>
                              <div
                                className="ingest-progress-bar"
                                role="progressbar"
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuenow={ingestProgress}
                                aria-label={t('processingTranscript')}
                              >
                                <span className="ingest-progress-fill" style={{ width: `${ingestProgress}%` }} />
                              </div>
                            </div>
                          )}
                          <div className="capture-queue-actions">
                            <button
                              type="button"
                              className="action-pill pill-primary"
                              disabled={isIngesting || !meetingCaptureFiles.some((item) => item.status === 'queued' || item.status === 'error')}
                              aria-busy={isIngesting}
                              onClick={() => void processCaptureFiles()}
                            >
                              <Sparkles size={13} /> {isIngesting ? t('processingTranscript') : t('processFilesCta')}
                            </button>
                            {isIngesting && (
                              <button
                                type="button"
                                className="action-pill pill-secondary"
                                onClick={cancelIngest}
                              >
                                <Square size={12} /> {t('cancel')}
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className={'transcript-box ws-transcript-fill' + guideTargetClass('meeting-transcript')}>
                  <div className="transcript-header">
                    <div className="transcript-heading">
                      <span className="transcript-label">
                        <FileText size={15} />
                        <span className="transcript-label-default">{t('transcript')}</span>
                        <span className="transcript-label-live">Live Transcript</span>
                      </span>
                      <span className={`transcript-verification ${ambiguousSegments.length ? 'has-ambiguity' : segments.length ? '' : 'is-pending'}`}>
                        {segments.length ? t('verifyTranscript') : t('pendingTranscript')}
                      </span>
                      </div>
                    <div className="transcript-actions">
                      <div className="transcript-mode-toggle">
                        <button
                          type="button"
                          className={transcriptMode === 'review' ? 'active' : ''}
                          onClick={() => setTranscriptMode('review')}
                        >
                          {t('reviewMode')}
                        </button>
                        <button
                          type="button"
                          className={transcriptMode === 'edit' ? 'active' : ''}
                          onClick={() => setTranscriptMode('edit')}
                        >
                          {t('editMode')}
                        </button>
                      </div>
                      <button
                        type="button"
                        className="btn-complete-audio"
                        disabled={isSyncingAudio || (!audioUrl && activeAudioBlobRef.current?.meetingId !== selectedMeeting.id)}
                        onClick={() => void syncAudioTranscript()}
                        title="Isi penuh transkrip dari rekaman audio sesi ini memakai Gemini 2.5 Flash"
                      >
                        🪄 {isSyncingAudio ? `Melengkapi • ${syncProgress}%` : 'Lengkapi dari Audio'}
                      </button>
                      <button
                        type="button"
                        className="btn-correct-transcript"
                        disabled={isCorrecting || !segments.length}
                        onClick={() => void correctTranscriptWithAI()}
                      >
                        <Sparkles size={13} /> {isCorrecting ? t('correcting') : t('correctText')}
                      </button>
                      <button
                        type="button"
                        className="btn-audit-signal"
                        disabled={!segments.length}
                        onClick={runSignalAudit}
                        title="Sorot kalimat ambigu dan berikan saran perbaikannya (tanpa API key)"
                      >
                        <Search size={13} /> Audit Sinyal
                      </button>
                      <button
                        type="button"
                        className="btn-sparkle"
                        onClick={() => scrollTranscriptToLatest()}
                        title={t('latestTranscript')}
                      >
                        <ArrowDown size={13} />
                      </button>
                    </div>
                  </div>

                  <div className="android-transcript-quick no-print" role="toolbar" aria-label="Aksi cepat transkrip">
                    <button
                      type="button"
                      onClick={() => void copyLiveTranscript()}
                      title="Salin transkrip"
                      aria-label="Salin transkrip"
                    >
                      <Copy size={16} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={markMoment}
                      disabled={!segments.length}
                      title="Tandai momen terbaru"
                      aria-label="Tandai momen terbaru"
                    >
                      <Star size={16} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => scrollTranscriptToLatest()}
                      title="Ke transkrip terbaru"
                      aria-label="Ke transkrip terbaru"
                    >
                      <ArrowDown size={16} aria-hidden="true" />
                    </button>
                  </div>

                  <div className="transcript-live-status-strip" role="status" aria-live="polite">
                    <span className={'live-dot' + (isRecording || isLiveListening ? ' is-active' : '')} aria-hidden="true" />
                    <span className="transcript-live-status-main">
                      {mobileFocusState === 'flushing_stop'
                        ? 'MENYIMPAN TRANSKRIP'
                        : isRecording
                          ? (isLiveListening
                            ? 'LIVE — mendengarkan dan mengejar suara'
                            : liveSpeechNotice.startsWith('Transkrip Gemini live aktif')
                              ? 'LIVE — Gemini mengejar rekaman'
                              : liveTranscriptPreview
                                ? 'LIVE — segmen transkrip terbaru'
                                : 'LIVE — merekam audio, menunggu transkrip')
                          : segments.length
                            ? segments.length + ' segmen · ' + highlightedSegments.length + ' ⭐ momen'
                            : 'Siaga — tekan Rekam di dock bawah'}
                    </span>
                    {liveTranscriptPreview && (
                      <span className="transcript-live-status-caption">
                        {tailText(liveTranscriptPreview)}
                      </span>
                    )}
                  </div>

                  {highlightedSegments.length > 0 && (
                    <div className={'moments-panel' + (momentsOpen ? ' is-open' : '')}>
                      <div className="moments-panel-head">
                        <span className="moments-panel-title">
                          ⭐ Panel Momen
                          <span className="moments-count">{highlightedSegments.length}</span>
                        </span>
                        <button
                          type="button"
                          className="moments-panel-toggle"
                          onClick={() => setMomentsOpen((open) => !open)}
                          aria-expanded={momentsOpen}
                        >
                          {momentsOpen ? 'Sembunyikan' : 'Tampilkan'}
                        </button>
                      </div>
                      {momentsOpen && (
                        <ul className="moments-list">
                          {highlightedSegments.map((segment) => (
                            <li key={segment.id}>
                              <button
                                type="button"
                                className="moments-item"
                                onClick={() => jumpToSegment(segment.id)}
                                title="Lompat ke bagian ini di transkrip"
                              >
                                <span className="moments-item-time">{segment.timestamp}</span>
                                <span className="moments-item-body">
                                  {segment.speaker && <span className="moments-item-speaker">{segment.speaker}</span>}
                                  <span className="moments-item-text">{segment.text}</span>
                                </span>
                                <span className="moments-item-jump" aria-hidden="true">↓</span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}

                  {isRecording && (
                    <div className={`transcript-live-dock ${liveCaptionEnabled && LIVE_SPEECH_SUPPORTED ? 'is-live-speech' : ''}`}>
                      <span className="transcript-live-dock-label">
                        <span className="live-dot is-active" />
                        {liveCaptionEnabled && LIVE_SPEECH_SUPPORTED
                          ? (isLiveListening
                            ? 'LIVE CAPTION · MENGIKUTI SUARA'
                            : 'LIVE CAPTION · MENUNGGU SUARA')
                          : liveSpeechNotice.startsWith('Transkrip Gemini live aktif')
                            ? 'GEMINI LIVE · MEMPROSES AUDIO'
                            : 'LIVE AUDIO · STATUS TRANSKRIP DI BAWAH'}
                      </span>
                      <p
                        className={`transcript-live-text ${liveTranscriptPreview.trim() ? 'has-live-speech' : ''}`}
                        title={liveTranscriptPreview}
                        aria-live="polite"
                      >
                        {liveInterim
                          ? <span className="transcript-live-interim">{liveInterim}</span>
                          : liveTranscriptPreview
                            ? <span className="transcript-live-final">{tailText(liveTranscriptPreview)}</span>
                            : liveCaptionEnabled && LIVE_SPEECH_SUPPORTED
                              ? <span>{t('waitingSpeech')}</span>
                              : <span>{liveSpeechNotice || 'Merekam audio · menunggu segmen transkrip live.'}</span>}
                      </p>
                      {/* Jangan tampilkan peringatan merah saat Web Speech benar-benar mendengarkan. */}
                      {liveSpeechNotice && !isLiveListening && <span className="transcript-live-hint">{liveSpeechNotice}</span>}
                      {liveCaptionEnabled && !LIVE_SPEECH_SUPPORTED && (
                        <span className="transcript-live-hint">
                          Browser ini belum mendukung transkrip live. Transkrip akurat tetap dibuat dari rekaman MP3 setelah stop.
                        </span>
                      )}
                    </div>
                  )}

                  {transcriptMode === 'review' ? (
                    <div className="transcript-review-list" ref={reviewListRef} onScroll={handleTranscriptListScroll}>
                      {segments.length === 0 ? (
                        <div className="transcript-empty-state">{t('emptyTranscript')}</div>
                      ) : (
                        <>
                          {hiddenTranscriptCount > 0 && (
                            <button
                              type="button"
                              className="transcript-load-more"
                              onClick={() => setTranscriptRenderLimit((limit) => limit + 250)}
                            >
                              Muat {Math.min(250, hiddenTranscriptCount)} segmen sebelumnya ({hiddenTranscriptCount} tersembunyi dari {segments.length} segmen)
                            </button>
                          )}
                          {visibleTranscriptSegments.map((segment) => (
                        <div
                          key={segment.id}
                          ref={(node) => { segmentRefs.current[segment.id] = node; }}
                          className={`transcript-segment ${segment.isAmbiguous ? 'transcript-segment-ambiguous' : ''} ${segment.isHighlight ? 'transcript-segment-highlight' : ''} ${flashSegmentId === segment.id ? 'is-jump-target' : ''}`}
                        >
                          <button
                            type="button"
                            className="transcript-segment-time transcript-speaker-trigger"
                            onClick={() => renameSpeaker(segment)}
                            title="Klik untuk memberi atau mengubah nama pembicara"
                          >
                            {segment.timestamp}
                            {segment.speaker ? ' · ' + segment.speaker : ' · + Pembicara'}
                          </button>
                          {segment.isHighlight && (
                            <span className="transcript-highlight-badge" title="Momen penting — diprioritaskan di Intelligence Brief">⭐ Momen</span>
                          )}
                          <span className="transcript-segment-text">{segment.text}</span>
                          {segment.isAmbiguous && (
                            <span className="transcript-confidence">{Math.round(segment.confidence * 100)}%</span>
                          )}
                          <button
                            type="button"
                            className="transcript-save-correction transcript-edit-trigger"
                            aria-label={t('correctionLabel')}
                            title={t('correctionLabel')}
                            onClick={() => openCorrectionEditor(segment)}
                          >
                            <span className="transcript-edit-trigger-label">{t('correctionLabel')}</span>
                          </button>
                        </div>
                          ))}
                        </>
                      )}

                      {correctionSegmentId && (
                        <div className="transcript-correction-panel">
                          <label htmlFor="segment-correction">{t('correctionLabel')}</label>
                          <input
                            ref={correctionInputRef}
                            id="segment-correction"
                            value={correctionDraft}
                            onChange={(event) => setCorrectionDraft(event.target.value)}
                            onFocus={() => {
                              shouldAutoScrollTranscriptRef.current = false;
                              window.setTimeout(() => correctionInputRef.current?.scrollIntoView({
                                block: 'center',
                                behavior: 'smooth'
                              }), 120);
                            }}
                          />
                          <div className="transcript-correction-actions">
                            <button type="button" className="transcript-save-correction" onClick={saveCorrection}>
                              {t('saveCorrection')}
                            </button>
                            <button type="button" className="transcript-mark-valid" onClick={markSegmentValid}>
                              {t('markValid')}
                            </button>
                            <button type="button" onClick={closeCorrectionEditor}>{t('cancel')}</button>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="transcript-edit-wrap">
                      <textarea
                        className="modern-textarea"
                        rows={12}
                        value={transcriptDraft}
                        placeholder={t('editTranscriptPlaceholder')}
                        onChange={(event) => setTranscriptDraft(event.target.value)}
                        onBlur={() => persistTranscript(transcriptToSegments(transcriptDraft))}
                      />
                    </div>
                  )}

                  {auditFindings.length > 0 && (
                    <div className="transcript-audit-panel">
                      <div className="transcript-audit-head">
                        <strong>Audit Sinyal · {auditFindings.length} bagian ambigu</strong>
                        <button type="button" onClick={() => setAuditFindings([])}>Tutup</button>
                      </div>
                      {auditFindings.map((finding) => (
                        <div key={finding.segmentId + finding.timestamp} className="transcript-audit-item">
                          <div className="transcript-audit-line">
                            <span className="transcript-audit-time">{finding.timestamp}</span>
                            <span className="transcript-audit-original">{finding.text}</span>
                          </div>
                          <p className="transcript-audit-reason">{finding.reasons.join(' · ')}</p>
                          <div className="transcript-audit-suggestion">
                            <span>{finding.suggestion}</span>
                            <button type="button" onClick={() => applyAuditSuggestion(finding)}>Terapkan</button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                </div>
              </div>

              <div className="workspace-column ws-col-right ws-detail-stack">
                <section className="mobile-focus-history-panel" aria-label="Riwayat transkrip terbaru">
                  <header className="mobile-focus-history-head">
                    <h3>Riwayat</h3>
                    <span>{Math.min(3, segments.length)} / 3</span>
                  </header>
                  <div className="mobile-focus-history-list">
                    {segments.length === 0 ? (
                      <p className="mobile-focus-history-empty">
                        {mobileFocusState === 'flushing_stop'
                          ? 'Menyimpan sisa ucapan…'
                          : isRecording
                            ? 'Segmen tersimpan setelah jeda bicara.'
                            : t('emptyTranscript')}
                      </p>
                    ) : segments.slice(-3).map((segment) => (
                      <article className="mobile-focus-history-entry" key={segment.id}>
                        <span className="transcript-segment-time">{segment.timestamp}</span>
                        <span className="transcript-segment-text">{segment.text}</span>
                        <button
                          type="button"
                          className="transcript-save-correction transcript-edit-trigger"
                          aria-label={`${t('correctionLabel')} ${segment.timestamp}`}
                          title={t('correctionLabel')}
                          onClick={() => openCorrectionEditor(segment, true)}
                        >
                          <span className="transcript-edit-trigger-label">{t('correctionLabel')}</span>
                        </button>
                      </article>
                    ))}
                  </div>
                  {correctionSegmentId && segments.slice(-3).some((segment) => segment.id === correctionSegmentId) && (
                    <div className="transcript-correction-panel mobile-focus-correction-panel">
                      <label htmlFor="mobile-segment-correction">{t('correctionLabel')}</label>
                      <input
                        ref={mobileHistoryCorrectionInputRef}
                        id="mobile-segment-correction"
                        value={correctionDraft}
                        onChange={(event) => setCorrectionDraft(event.target.value)}
                        onFocus={() => {
                          shouldAutoScrollTranscriptRef.current = false;
                          window.setTimeout(() => mobileHistoryCorrectionInputRef.current?.scrollIntoView({
                            block: 'center',
                            behavior: 'smooth'
                          }), 120);
                        }}
                      />
                      <div className="transcript-correction-actions">
                        <button type="button" className="transcript-save-correction" onClick={saveCorrection}>
                          {t('saveCorrection')}
                        </button>
                        <button type="button" className="transcript-mark-valid" onClick={markSegmentValid}>
                          {t('markValid')}
                        </button>
                        <button type="button" onClick={closeCorrectionEditor}>{t('cancel')}</button>
                      </div>
                    </div>
                  )}
                </section>
                <div className={'notula-box' + guideTargetClass('meeting-brief') + (isCompactCollapsed('brief') ? ' compact-collapsed' : '')}>
                  <div className="notula-header panel-head">
                    <span className="panel-head-icon is-green" aria-hidden="true"><FileText size={16} /></span>
                    <div className="panel-head-text">
                      <h3>{t('notes')}</h3>
                      <p>{t('notesSub')}</p>
                      <span className="compact-summary">
                        {executiveSummary
                          ? keyPoints.length + ' poin pembahasan · ' + actionItems.length + ' tindak lanjut'
                          : 'Belum ada ringkasan eksekutif'}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="compact-toggle"
                      aria-expanded={!isCompactCollapsed('brief')}
                      aria-label={isCompactCollapsed('brief') ? 'Tampilkan Intelligence Brief' : 'Ringkas Intelligence Brief'}
                      onClick={() => toggleCompactPanel('brief')}
                    >
                      <ChevronDown size={14} aria-hidden="true" />
                      {isCompactCollapsed('brief') ? (language === 'id' ? 'Tampilkan' : 'Show') : (language === 'id' ? 'Ringkas' : 'Hide')}
                    </button>
                    <div className="action-capsule-group">
                      <select
                        className="summary-style-select"
                        value={summaryStyle}
                        onChange={(event) => setSummaryStyle(event.target.value as SummaryStyle)}
                        aria-label={t('summaryStyle')}
                      >
                        <option value="executive">{t('executiveStyle')}</option>
                        <option value="detailed">{t('detailedStyle')}</option>
                        <option value="tasks">{t('tasksStyle')}</option>
                      </select>
                      <button
                        type="button"
                        className={'btn-sparkle' + guideTargetClass('meeting-summary')}
                        disabled={isGeneratingNotes || segments.length === 0}
                        onClick={() => void generateNotes()}
                        title={segments.length === 0 ? 'Perlu minimal 1 segmen transkrip' : undefined}
                      >
                        <Sparkles size={13} /> {isGeneratingNotes ? t('analyzing') : t('summarize')}
                      </button>
                      <button type="button" onClick={printMeetingNotes} className="action-pill pill-secondary" style={{ padding: '6px 12px', fontSize: '0.775rem' }}>
                        <Printer size={12} /> {t('printPdf')}
                      </button>
                      <button type="button" onClick={() => { ensureViewerCode(); setShowShareModal(true); }} className="action-pill pill-secondary" style={{ padding: '6px 12px', fontSize: '0.775rem' }}>
                        <Share2 size={12} /> {t('share')}
                      </button>
                    </div>
                  </div>

                  {executiveSummary ? (
                    <div className="notula-content">
                      <div className="notula-section">
                        <div className="section-tag">
                          <Tag size={12} /> {t('executiveSummary').toUpperCase()}
                        </div>
                        <div className="summary-bubble">{executiveSummary}</div>
                      </div>

                      {keyPoints.length > 0 && (
                        <div className="notula-section">
                          <div className="section-tag">
                            <Tag size={12} /> {t('keyPoints').toUpperCase()}
                          </div>
                          <div className="points-list">
                            {keyPoints.map((point, index) => (
                              <div key={index} className="point-item">
                                <span className="point-bullet" aria-hidden="true" />
                                <span>{point}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {actionItems.length > 0 && (
                        <div className="notula-section">
                          <div className="section-tag">
                            <Tag size={12} /> {t('actionItems').toUpperCase()}
                          </div>
                          <div className="task-capsule-list">
                            {actionItems.map((item, index) => (
                              <button
                                type="button"
                                key={index}
                                onClick={() => toggleTaskDone(index)}
                                aria-pressed={item.done}
                                className={`task-capsule ${item.done ? 'task-done' : ''}`}
                              >
                                {item.done
                                  ? <CheckCircle2 size={18} color="#10b981" />
                                  : <Circle size={18} color="#64748b" />}
                                <span>{item.task}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="empty-notula ws-intel-preview">
                      <div className="ws-intel-preview-head">
                        <Sparkles size={16} color="#38bdf8" aria-hidden="true" />
                        <h5>{t('noNotes')}</h5>
                      </div>
                      <p className="ws-intel-preview-hint">{t('intelPreviewPending')}</p>
                      <div className="ws-intel-preview-grid" aria-hidden="true">
                        <span>{t('executiveSummary')}</span>
                        <span>{t('keyPoints')}</span>
                        <span>{t('actionItems')}</span>
                      </div>
                    </div>
                  )}
                </div>

                <section id="compact-viewer-panel" className={'ws-viewer-card' + guideTargetClass('meeting-brief') + (isCompactCollapsed('viewer') ? ' compact-collapsed' : '')} aria-label={t('viewerCardTitle')}>
                  <span className="ws-viewer-card-label">{t('viewerCardTitle')}</span>
                  <div className="compact-head-row">
                    <span className="compact-summary">
                      {selectedMeeting.viewer_code
                        ? (language === 'id' ? 'Kode: ' : 'Code: ') + selectedMeeting.viewer_code
                        : (language === 'id' ? 'Kode Viewer belum dibuat' : 'Viewer code not created yet')}
                    </span>
                    <button
                      type="button"
                      className="compact-toggle"
                      aria-expanded={!isCompactCollapsed('viewer')}
                      aria-controls="compact-viewer-panel"
                      aria-label={isCompactCollapsed('viewer') ? 'Tampilkan Mode Viewer' : 'Ringkas Mode Viewer'}
                      onClick={() => toggleCompactPanel('viewer')}
                    >
                      <ChevronDown size={14} aria-hidden="true" />
                      {isCompactCollapsed('viewer') ? (language === 'id' ? 'Tampilkan' : 'Show') : (language === 'id' ? 'Ringkas' : 'Hide')}
                    </button>
                  </div>
                  {selectedMeeting.viewer_code ? (
                    <>
                      <code className="ws-viewer-code">{selectedMeeting.viewer_code}</code>
                      <button
                        type="button"
                        className="ws-viewer-copy"
                        onClick={() => void copyGeneratedToken(selectedMeeting.viewer_code ?? '')}
                        title={t('viewerCardReady')}
                      >
                        <Copy size={13} /> {t('copyText')}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="ws-viewer-copy"
                      onClick={ensureViewerCode}
                    >
                      <Plus size={13} /> {t('viewerCardCreate')}
                    </button>
                  )}
                </section>

                <section id="compact-recent-panel" className={'ws-recent-panel' + (isCompactCollapsed('recent') ? ' compact-collapsed' : '')} aria-label={t('recentMeetings')}>
                  <div className="ws-recent-head">
                    <h4>🗂️ {t('recentMeetings')}</h4>
                    <span className="compact-summary">
                      {sortMeetingsDesc(meetings).filter((meeting) => meeting.id !== selectedMeeting.id).length} {language === 'id' ? 'riwayat lain' : 'other meetings'}
                    </span>
                    <button
                      type="button"
                      className="compact-toggle"
                      aria-expanded={!isCompactCollapsed('recent')}
                      aria-controls="compact-recent-panel"
                      aria-label={isCompactCollapsed('recent') ? 'Tampilkan Riwayat Rapat Terkini' : 'Ringkas Riwayat Rapat Terkini'}
                      onClick={() => toggleCompactPanel('recent')}
                    >
                      <ChevronDown size={14} aria-hidden="true" />
                      {isCompactCollapsed('recent') ? (language === 'id' ? 'Tampilkan' : 'Show') : (language === 'id' ? 'Ringkas' : 'Hide')}
                    </button>
                    <button
                      type="button"
                      className="ws-recent-back"
                      onClick={() => setSelectedMeetingId(null)}
                    >
                      {t('meetingList')} ↗
                    </button>
                  </div>
                  {sortMeetingsDesc(meetings).filter((meeting) => meeting.id !== selectedMeeting.id).slice(0, 5).length === 0 ? (
                    <p className="ws-recent-empty">{t('recentMeetingsEmpty')}</p>
                  ) : (
                    <ul className="ws-recent-list">
                      {sortMeetingsDesc(meetings).filter((meeting) => meeting.id !== selectedMeeting.id).slice(0, 5).map((meeting, meetingIndex) => {
                        const segmentCount = meeting.transcript ? meeting.transcript.split(String.fromCharCode(10)).filter((line) => line.trim()).length : 0;
                        const relative = formatRelativeTime(meeting.updatedAt ?? meeting.createdAt ?? meeting.meeting_date ?? '', language);
                        return (
                          <li key={meeting.id}>
                            <button
                              type="button"
                              className={'ws-recent-card' + (meetingIndex === 0 ? ' is-latest' : '')}
                              onClick={() => openMeetingDetail(meeting)}
                              title={meeting.title}
                            >
                              <span className="ws-recent-main">
                                <span className="ws-recent-title">{meeting.title}</span>
                                <span className="ws-recent-meta">
                                  {segmentCount} {t('segmentUnit')}{relative ? ' · ' + relative : ''}
                                </span>
                              </span>
                              {meetingIndex === 0 && <span className="latest-badge">{t('latestBadge')}</span>}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              </div>
            </div>
          </div>
        ) : (
          <div className="dashboard-view">
            <div className="dash-hero">
              <div>
                <div className="dash-title-row">
                  <h1 className="dash-title">{t('meetingList')}</h1>
                  </div>
                <p className="dash-subtitle">{t('meetingArchive')}</p>
              </div>

              <div className="dash-controls">
                <div className={'search-capsule' + guideTargetClass('home-search')}>
                  <Search size={15} color="#64748b" />
                  <input
                    type="text"
                    placeholder={t('searchMeeting')}
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                  />
                </div>
                <button type="button" onClick={openCreateMeetingModal} className={'btn-add-session' + guideTargetClass('home-new')}>
                  <span>{t('newMeeting')}</span>
                </button>
              </div>
            </div>

            {!meetingsLoaded ? (
              <div className="loading-state">{t('loadingMeetings')}</div>
            ) : filteredMeetings.length === 0 ? (
              <div className="glass-card empty-dashboard">
                <Calendar size={44} color="#475569" />
                <p>{t('noMeetings')}</p>
                <button type="button" className="btn-empty-add" onClick={openCreateMeetingModal}>
                  <Plus size={14} /> {t('newMeeting')}
                </button>
              </div>
            ) : (
              <div className="capsule-grid">
                {filteredMeetings.map((meeting, meetingIndex) => (
                  <article key={meeting.id} className={'meeting-grid-card' + (meetingIndex === 0 ? ' is-latest' : '')} onClick={() => openMeetingDetail(meeting)}>
                    <div className="meeting-card-top">
                      <span className={`pill-badge-sm ${meeting.status === 'completed' ? 'badge-done' : 'badge-pending'}`}>
                        {meeting.status === 'completed' ? t('completed') : t('draft')}
                      </span>
                      {meetingIndex === 0 && <span className="latest-badge">{t('latestBadge')}</span>}
                      <h3 title={meeting.title}>{meeting.title}</h3>
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          deleteMeeting(meeting.id);
                        }}
                        title={t('deleteMeeting')}
                        aria-label={`${t('deleteMeeting')}: ${meeting.title}`}
                        className="card-delete-btn"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                    <div className="meeting-card-bottom">
                      <span className="card-date">
                        <Clock size={12} />
                        {new Date(meeting.meeting_date).toLocaleDateString(language === 'id' ? 'id-ID' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' })}
                        {formatRelativeTime(meeting.updatedAt ?? meeting.meeting_date ?? '', language) && (
                          <span className="card-relative"> · {formatRelativeTime(meeting.updatedAt ?? meeting.meeting_date ?? '', language)}</span>
                        )}
                      </span>
                      <button
                        type="button"
                        className="meeting-open-button"
                        onClick={(event) => {
                          event.stopPropagation();
                          openMeetingDetail(meeting);
                        }}
                      >
                        {t('openMeeting')} <span aria-hidden="true">↗</span>
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {selectedMeeting && (
        <article className="print-document" aria-hidden="true">
          <header className="print-letterhead">
            <div className="print-letterhead-brand">
              <span className="print-logo-frame">
                <img src="/logo-abba.png" alt="" />
              </span>
              <div className="print-logo">ABBA SMART MEETING</div>
            </div>
            <p>NOTULA RAPAT</p>
            <h1>{selectedMeeting.title}</h1>
            <div className="print-meeting-meta">
              <span><strong>{t('date')}:</strong> {new Date(selectedMeeting.meeting_date).toLocaleDateString(language === 'id' ? 'id-ID' : 'en-US', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
              {selectedMeeting.description && <span><strong>{t('agenda')}:</strong> {selectedMeeting.description}</span>}
            </div>
          </header>
          <section className="print-section">
            <h2>1. Ringkasan Eksekutif</h2>
            <p>{executiveSummary || 'Ringkasan eksekutif belum tersedia.'}</p>
          </section>
          <section className="print-section">
            <h2>2. Poin Pembahasan</h2>
            {keyPoints.length > 0
              ? <ul>{keyPoints.map((point, index) => <li key={index}>{point}</li>)}</ul>
              : <p>Belum ada poin pembahasan.</p>}
          </section>
          <section className="print-section">
            <h2>3. Checklist Tugas dan Tindak Lanjut</h2>
            <table className="print-task-table">
              <thead>
                <tr><th>No.</th><th>Tugas / Tindak Lanjut</th><th>Status</th></tr>
              </thead>
              <tbody>
                {actionItems.length > 0
                  ? actionItems.map((item, index) => (
                    <tr key={index}>
                      <td>{index + 1}</td>
                      <td>{item.task}</td>
                      <td>{item.done ? '[X] Selesai' : '[ ] Belum selesai'}</td>
                    </tr>
                  ))
                  : <tr><td colSpan={3}>Belum ada tugas tindak lanjut.</td></tr>}
              </tbody>
            </table>
          </section>
          {highlightedSegments.length > 0 && (
            <section className="print-section">
              <h2>4. Momen Penting (★)</h2>
              <ul className="print-moments">
                {highlightedSegments.map((segment) => (
                  <li key={segment.id}>
                    <span className="print-moment-time">{segment.timestamp}</span>
                    {segment.speaker && <span className="print-moment-speaker">{segment.speaker}</span>}
                    <span className="print-moment-text">{segment.text}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <footer className="print-footer">{t('createdWith')}</footer>
        </article>
      )}

      {showSettingsModal && (
        <div className="modal-backdrop-blur" onClick={() => setShowSettingsModal(false)}>
          <div className="glass-modal settings-modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header settings-modal-header">
              <div className="settings-title">
                <SettingsIcon size={18} />
                <h4>{t('settings')}</h4>
              </div>
              <button type="button" className="settings-close-button" aria-label={t('close')} onClick={() => setShowSettingsModal(false)}>
                <X size={17} />
              </button>
            </div>

            <div className="settings-accordion">
              <div className="app-version-line" aria-label="Versi aplikasi">
                <span>Versi aplikasi: <strong>{APP_BUILD_VERSION}</strong></span>
                <span className="app-version-hint">Bandingkan kode ini dengan penanda versi di perangkat lain untuk memastikan build terbaru.</span>
              </div>
              <div className="accordion-card settings-android-card">
                <div className="accordion-header settings-android-head">
                  <span className="accordion-title">🎙️ Kontrol Rapat — khusus Android</span>
                </div>
                <div className="accordion-body">
                  <p className="settings-help">Kontrol lanjutan rapat dipindah ke sini agar layar utama Android bersih dan fokus ke Live Transcript. Di ruang rapat Android, aksi utama cukup lewat dock bawah (Rekam/Stop, Momen, Sync, Log).</p>
                  <div className="settings-android-grid">
                    <button type="button" className="settings-data-button settings-android-btn" disabled={isCorrecting || !segments.length} onClick={() => { setShowSettingsModal(false); void correctTranscriptWithAI(); }} title="Kalibrasi transkrip dengan AI (butuh segmen transkrip)">
                      ✨ Kalibrasi AI
                    </button>
                    <button type="button" className="settings-data-button settings-android-btn" disabled={!segments.length} onClick={() => { setShowSettingsModal(false); runSignalAudit(); }} title="Sorot kalimat ambigu dan beri saran perbaikan (tanpa API key)">
                      🔍 Audit Sinyal{auditFindings.length > 0 ? ' (' + auditFindings.length + ')' : ''}
                    </button>
                    <button type="button" className="settings-data-button settings-android-btn" aria-pressed={recordSystemAudio} disabled={isRecording || typeof navigator.mediaDevices?.getDisplayMedia !== 'function'} onClick={() => setRecordSystemAudio((value) => !value)} title="Tangkap suara Zoom/Meet/YouTube dari tab atau layar, lalu campur dengan mikrofon saat merekam">
                      🔊 Suara Sistem: {recordSystemAudio ? 'ON' : 'OFF'}
                    </button>
                    <button type="button" className="settings-data-button settings-android-btn" disabled={!selectedMeeting || isSyncingAudio || (!audioUrl && activeAudioBlobRef.current?.meetingId !== selectedMeeting?.id)} onClick={() => { setShowSettingsModal(false); void syncAudioTranscript(); }} title="Sync Audio Akurat: buat ulang transkrip dari rekaman sesi ini memakai AI">
                      <Volume2 size={14} /> {isSyncingAudio ? 'Memproses ' + syncProgress + '%' : 'Sync Audio Akurat'}
                    </button>
                    {installAvailable ? (
                      <button type="button" className="settings-data-button settings-android-btn" onClick={() => {
                        setShowSettingsModal(false);
                        const prompt = installPromptRef.current;
                        if (!prompt) return;
                        void prompt.prompt().then(() => prompt.userChoice).then((choice) => {
                          if (choice.outcome === 'accepted') {
                            installPromptRef.current = null;
                            setInstallAvailable(false);
                            pushToast('Aplikasi ABBA Smart Meeting dipasang di perangkat ini.', 'success');
                          }
                        }).catch((error) => console.warn('Instalasi aplikasi dibatalkan:', error));
                      }}>
                        <Download size={14} /> Instal Aplikasi
                      </button>
                    ) : (
                      <button type="button" className="settings-data-button settings-android-btn" disabled title="Tombol instal muncul saat browser mendukung PWA (menu browser > Instal aplikasi)">
                        <Download size={14} /> Instal Aplikasi — belum tersedia
                      </button>
                    )}
                    <button type="button" className="settings-data-button settings-android-btn" onClick={() => { setShowSettingsModal(false); setGuideMode(true); setGuideStep(1); setGuideListOpen(false); }} title="Panduan interaktif penggunaan aplikasi">
                      ? Panduan
                    </button>
                  </div>
                  {!selectedMeeting && <p className="settings-help">Sync Audio Akurat aktif setelah membuka rapat. Kalibrasi AI & Audit Sinyal aktif setelah ada segmen transkrip.</p>}
                </div>
              </div>
              <div className="accordion-card">
                <button type="button" className="accordion-header" onClick={() => setOpenSettingsAccordion(openSettingsAccordion === 'ai' ? null : 'ai')}>
                  <span className="accordion-title">🔑 Koneksi AI & Gemini API Key</span>
                  <ChevronDown size={16} className={`accordion-chevron ${openSettingsAccordion === 'ai' ? 'is-open' : ''}`} />
                </button>
                {openSettingsAccordion === 'ai' && (
                  <div className="accordion-body">
                    <section className="settings-section">
                      <label className="api-key-label" htmlFor="app-language">{t('language')}</label>
                      <select
                        id="app-language"
                        className="modal-input settings-select"
                        value={language}
                        onChange={(event) => setLanguage(event.target.value as AppLanguage)}
                      >
                        <option value="id">{t('indonesian')}</option>
                        <option value="en">{t('english')}</option>
                      </select>
                    </section>
                    <section className="settings-section">
                      <div className="settings-section-heading">
                        <label className="api-key-label">Gemini API Key (daftar)</label>
                        <span className={`settings-key-status ${getGeminiRuntimePool().length ? 'is-active' : ''}`}>
                          <i /> {getGeminiRuntimePool().length ? 'Aktif' : 'Belum ada'}
                        </span>
                      </div>
                      <p className="settings-help">Tambah beberapa key. Key aktif dipakai lebih dulu; bila kena HTTP 429, sistem beralih otomatis ke key cadangan.</p>
                      <div className="gemini-key-add-row">
                        <input
                          className="modal-input"
                          type="text"
                          placeholder="Label (opsional)"
                          value={apiKeyLabelDraft}
                          onChange={(event) => setApiKeyLabelDraft(event.target.value)}
                        />
                        <input
                          className="modal-input"
                          type="password"
                          autoComplete="new-password"
                          placeholder="Tempel Gemini API Key"
                          value={apiKeyDraft}
                          onChange={(event) => setApiKeyDraft(event.target.value)}
                        />
                        <button type="button" className="btn-modal-save" onClick={addGeminiApiKey}>Tambah Key</button>
                      </div>
                      <div className="gemini-key-list">
                        {geminiKeys.map((entry) => {
                          const cooldown = Math.max(0, (geminiKeyCooldownUntil.get(entry.key) ?? 0) - Date.now());
                          return (
                            <div key={entry.id} className={`gemini-key-item ${entry.id === geminiActiveId ? 'is-active' : ''}`}>
                              <div className="gemini-key-meta">
                                <strong>{entry.label}</strong>
                                <span>{maskGeminiKey(entry.key)} · {entry.lastTestStatus === 'ok' ? 'uji OK' : entry.lastTestStatus === 'quota' ? 'kuota habis' : entry.lastTestStatus === 'invalid' ? 'ditolak' : 'belum diuji'}</span>
                                {entry.lastTestMessage && <small>{entry.lastTestMessage}</small>}
                                {cooldown > 0 && <small>Cooldown {Math.ceil(cooldown / 1000)} dtk</small>}
                              </div>
                              <div className="gemini-key-actions">
                                <button type="button" onClick={() => setActiveGeminiKey(entry.id)} disabled={entry.id === geminiActiveId}>Pakai</button>
                                <button type="button" onClick={() => void testGeminiApiKeyEntry(entry.id)} disabled={testingGeminiKeyId === entry.id}>
                                  {testingGeminiKeyId === entry.id ? 'Menguji...' : 'Uji'}
                                </button>
                                <button type="button" onClick={() => removeGeminiApiKey(entry.id)}>Hapus</button>
                              </div>
                            </div>
                          );
                        })}
                        {ENV_GEMINI_API_KEY && (
                          <div className={`gemini-key-item ${!geminiActiveId ? 'is-active' : ''}`}>
                            <div className="gemini-key-meta">
                              <strong>Kunci build (ENV)</strong>
                              <span>{maskGeminiKey(ENV_GEMINI_API_KEY)}</span>
                            </div>
                            <div className="gemini-key-actions">
                              <button type="button" onClick={() => setGeminiActiveId('')} disabled={!geminiActiveId}>Pakai</button>
                              <button type="button" onClick={() => void testGeminiApiKeyEntry('env')} disabled={testingGeminiKeyId === 'env'}>
                                {testingGeminiKeyId === 'env' ? 'Menguji...' : 'Uji'}
                              </button>
                            </div>
                          </div>
                        )}
                        {!geminiKeys.length && !ENV_GEMINI_API_KEY && (
                          <p className="settings-help">Belum ada API Key. Tempel key lalu klik Tambah Key.</p>
                        )}
                      </div>
                      <div className="gemini-key-transfer">
                        <div className="gemini-key-transfer-head">
                          <strong>Ekspor / Impor Key — Desktop ke Android</strong>
                        </div>
                        <p className="settings-help">
                          Klik Salin Token di perangkat ini, lalu di Android buka Pengaturan ini, klik Tempel, dan Impor Key. Key tetap tampil tersamar di daftar.
                          {isSupabaseConfigured
                            ? ' Saat Cloud Sync aktif, daftar key juga tersinkron otomatis lewat akun.'
                            : ' Sinkron cloud otomatis aktif saat Cloud Sync dikonfigurasi.'}
                        </p>
                        <div className="gemini-key-transfer-row">
                          <input
                            className="modal-input"
                            type="password"
                            autoComplete="off"
                            placeholder="Tempel token konfigurasi di sini"
                            aria-label="Token konfigurasi API key"
                            value={keyTransferToken}
                            onChange={(event) => setKeyTransferToken(event.target.value)}
                          />
                        </div>
                        <div className="gemini-key-transfer-actions">
                          <button type="button" onClick={() => void exportGeminiKeys()}>
                            <Copy size={13} aria-hidden="true" /> Salin Token
                          </button>
                          <button type="button" onClick={() => void pasteGeminiKeysClipboard()}>
                            Tempel
                          </button>
                          <button type="button" onClick={importGeminiKeys}>
                            <KeyRound size={13} aria-hidden="true" /> Impor Key
                          </button>
                        </div>
                      </div>
                      <p className="settings-help">Status cooldown: {aiCooldownSeconds > 0 ? 'Semua key dibatasi ' + aiCooldownSeconds + ' dtk' : 'Tidak ada cooldown'}</p>
                    </section>
                  </div>
                )}
              </div>

              {auth.role === 'MASTER' && (
                <div className="accordion-card">
                  <button type="button" className="accordion-header" onClick={() => setOpenSettingsAccordion(openSettingsAccordion === 'cloud' ? null : 'cloud')}>
                    <span className="accordion-title">☁️ Sinkronisasi Cloud & Akun Lintas Perangkat</span>
                    <ChevronDown size={16} className={`accordion-chevron ${openSettingsAccordion === 'cloud' ? 'is-open' : ''}`} />
                  </button>
                  {openSettingsAccordion === 'cloud' && (
                    <div className="accordion-body">
                      <section className="settings-section token-manager settings-admin-column">
                        <h5>Kelola Token Akses</h5>
                        <label className="api-key-label" htmlFor="new-token-code">Nama / Kode Token</label>
                        <div className="token-code-input">
                          <input
                            id="new-token-code"
                            className="modal-input"
                            value={newTokenCode}
                            onChange={(event) => setNewTokenCode(event.target.value)}
                            placeholder="Contoh: TIM-B3"
                            autoComplete="off"
                            maxLength={32}
                          />
                          <button type="button" className="token-random-button" onClick={() => setNewTokenCode(generateRandomAccessToken())}>
                            Acak
                          </button>
                        </div>
                        <select
                          className="modal-input settings-select token-duration-select"
                          value={newTokenDuration}
                          onChange={(event) => setNewTokenDuration(event.target.value as 'never' | '7' | '30')}
                          aria-label="Masa berlaku token baru"
                        >
                          <option value="never">Tanpa Batas</option>
                          <option value="7">7 Hari</option>
                          <option value="30">30 Hari</option>
                        </select>
                        <button type="button" className="settings-data-button token-generate-button" onClick={() => void createAccessToken()}>
                          + Simpan Token
                        </button>
                        {generatedToken && (
                          <div className="token-once-banner" role="status">
                            <strong>Simpan kode sekarang — hanya hash yang disimpan</strong>
                            <code>{generatedToken}</code>
                            <button type="button" onClick={() => void copyGeneratedToken(generatedToken)}>Salin</button>
                          </div>
                        )}
                        <div className="token-list">
                          {registry.map((record) => {
                            const protectedSession = record.id === auth.id
                              || (record.role === 'MASTER' && record.active && activeMasterCount <= 1);
                            return (
                              <div className="token-list-item" key={record.id}>
                                <div>
                                  <strong>{record.label}</strong>
                                  <span>{record.role} · {record.expiresAt ? new Date(record.expiresAt).toLocaleDateString() : 'Tanpa batas'} · {record.active ? 'Aktif' : 'Nonaktif'}</span>
                                </div>
                                {protectedSession
                                  ? <span className="token-session-badge">SESI AKTIF</span>
                                  : (
                                    <div className="token-row-actions">
                                      <button type="button" onClick={() => toggleAccessToken(record.id)}>
                                        {record.active ? 'Nonaktifkan' : 'Aktifkan'}
                                      </button>
                                      <button type="button" onClick={() => removeAccessToken(record.id)}>Hapus</button>
                                    </div>
                                  )}
                              </div>
                            );
                          })}
                        </div>
                        <div className="master-token-rotation">
                          <h5>Ubah Token Master</h5>
                          <label className="api-key-label" htmlFor="master-token-replacement">Kode token Master baru</label>
                          <input
                            id="master-token-replacement"
                            className="modal-input"
                            type="password"
                            autoComplete="new-password"
                            value={masterTokenDraft}
                            onChange={(event) => setMasterTokenDraft(event.target.value)}
                            placeholder="Masukkan kode pribadi baru"
                          />
                          <button type="button" className="settings-data-button token-generate-button" onClick={() => void rotateCurrentMasterToken()}>
                            Ubah Token Master
                          </button>
                          {rotatedMasterToken && (
                            <div className="token-once-banner" role="status">
                              <strong>Salin token Master sekarang — kode tidak disimpan dalam bentuk teks biasa</strong>
                              <code>{rotatedMasterToken}</code>
                              <button type="button" onClick={() => void copyGeneratedToken(rotatedMasterToken)}>Salin</button>
                            </div>
                          )}
                        </div>
                        <div className="master-token-rotation">
                          <h5>Master Recovery Key</h5>
                          <p className="settings-help">
                            Cadangan darurat bila token Master hilang. Kode hanya ditampilkan sekali;
                            yang tersimpan hanya hash SHA-256-nya.
                          </p>
                          <button
                            type="button"
                            className="settings-data-button token-generate-button"
                            onClick={() => void createRecoveryKey()}
                          >
                            Buat / Ganti Recovery Key
                          </button>
                          {recoveryKeyPreview && (
                            <div className="token-once-banner" role="status">
                              <strong>Simpan Master Recovery Key sekarang — kode tidak dapat ditampilkan lagi</strong>
                              <code>{recoveryKeyPreview}</code>
                              <button type="button" onClick={() => void copyGeneratedToken(recoveryKeyPreview)}>Salin</button>
                            </div>
                          )}
                        </div>
                        {tokenManagerError && <p className="token-manager-error" role="alert">{tokenManagerError}</p>}
                      </section>
                    </div>
                  )}
                </div>
              )}

              <div className="accordion-card">
                <button type="button" className="accordion-header" onClick={() => setOpenSettingsAccordion(openSettingsAccordion === 'storage' ? null : 'storage')}>
                  <span className="accordion-title">💾 Penyimpanan Lokal & Format Audio (MP3)</span>
                  <ChevronDown size={16} className={`accordion-chevron ${openSettingsAccordion === 'storage' ? 'is-open' : ''}`} />
                </button>
                {openSettingsAccordion === 'storage' && (
                  <div className="accordion-body">
                    <div className="settings-storage-footer">
                      <span>
                        Storage: {storageUsageBytes === null
                          ? storageEstimateUnavailable ? 'tidak tersedia' : 'menghitung...'
                          : `${(storageUsageBytes / (1024 * 1024)).toFixed(1)} MB digunakan`}
                      </span>
                      {backupReminder
                        ? <span className="backup-reminder-badge">Backup terakhir lebih dari 7 hari yang lalu</span>
                        : lastBackupAt !== null && <span>Backup terakhir: {new Date(lastBackupAt).toLocaleDateString()}</span>}
                    </div>
                    <section className="settings-section storage-output-panel">
                      <div className="settings-section-heading">
                        <label className="api-key-label">{t('storagePanel')}</label>
                        <span className="settings-key-status">
                          <i />
                          {outputFolderHandle ? 'Folder Aktif' : 'Downloads Default'}
                        </span>
                      </div>
                      <div className="storage-progress-wrap">
                        <div className="storage-progress-label">
                          <span>{t('storageUsed')}</span>
                          <span className="storage-progress-value">
                            {storageUsageBytes === null
                              ? storageEstimateUnavailable ? 'tidak tersedia' : 'menghitung...'
                              : `${(storageUsageBytes / (1024 * 1024)).toFixed(2)} MB`}
                          </span>
                        </div>
                        {storageUsageBytes !== null && storageQuotaBytes ? (
                          <div className="storage-progress-bar">
                            <div
                              className="storage-progress-fill"
                              style={{ width: `${Math.min(100, (storageUsageBytes / storageQuotaBytes) * 100)}%` }}
                            />
                          </div>
                        ) : null}
                      </div>
                      <div className="storage-folder-actions">
                        {isDirectoryPickerSupported() ? (
                          <button
                            type="button"
                            className={`settings-data-button ${outputFolderHandle ? 'is-active' : ''}`}
                            onClick={() => void handlePickOutputFolder()}
                          >
                            <Download size={13} /> {outputFolderHandle ? 'Ubah Folder Output' : t('btnPickFolder')}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="settings-data-button is-disabled"
                            disabled
                            title={t('btnPickFolderNotSupported')}
                          >
                            <Download size={13} /> {t('btnPickFolderNotSupported')}
                          </button>
                        )}
                        {outputFolderHandle && (
                          <span className="storage-folder-name">
                            {t('folderSelected')} {outputFolderHandle.name} · auto-save senyap
                          </span>
                        )}
                        {!outputFolderHandle && <span className="storage-folder-name">{t('folderDefault')}</span>}
                      </div>
                      <div className="storage-audio-list-wrap">
                        <label className="api-key-label">{t('colTitle')}</label>
                        {getSessionsWithAudio().length === 0 ? (
                          <p className="storage-empty">{t('storageNoAudio')}</p>
                        ) : (
                          <div className="storage-audio-list">
                            {getSessionsWithAudio().map((meeting) => (
                              <div key={meeting.id} className="storage-audio-row">
                                <div className="storage-audio-info">
                                  <strong>{meeting.title}</strong>
                                  <span>{((audioBlobSizes[meeting.id] ?? 0) / 1024 / 1024).toFixed(2)} MB</span>
                                </div>
                                <div className="storage-audio-actions">
                                  <button
                                    type="button"
                                    className="settings-data-button storage-btn-download"
                                    onClick={() => void handleDownloadAudio(meeting)}
                                    title={t('btnDownloadAudio')}
                                  >
                                    <Download size={13} /> {t('btnDownloadAudio')}
                                  </button>
                                  <button
                                    type="button"
                                    className="settings-data-button storage-btn-delete"
                                    onClick={() => void handleDeleteAudioSession(meeting)}
                                    title={t('btnDeleteAudio')}
                                  >
                                    <Trash2 size={13} /> {t('btnDeleteAudio')}
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="storage-output-history-wrap">
                        <label className="api-key-label">{t('outputHistoryTitle')}</label>
                        {outputHistory.length === 0 ? (
                          <p className="storage-empty">{t('outputHistoryEmpty')}</p>
                        ) : (
                          <div className="storage-history-list">
                            {outputHistory.map((entry) => (
                              <div key={entry.id} className="storage-history-row">
                                <span className="storage-history-name">{entry.fileName}</span>
                                <span className="storage-history-time">{entry.time}</span>
                                <span className="storage-history-size">{entry.size}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </section>
                  </div>
                )}
              </div>

              <div className="accordion-card">
                <button type="button" className="accordion-header" onClick={() => setOpenSettingsAccordion(openSettingsAccordion === 'data' ? null : 'data')}>
                  <span className="accordion-title">🛡️ Pemeliharaan Data & Reset Cache</span>
                  <ChevronDown size={16} className={`accordion-chevron ${openSettingsAccordion === 'data' ? 'is-open' : ''}`} />
                </button>
                {openSettingsAccordion === 'data' && (
                  <div className="accordion-body">
                    <section className="settings-section">
                      <div className="settings-data-actions">
                        <button type="button" className="settings-data-button" onClick={() => void backupMeetings()}>
                          <Archive size={15} /> {t('backup')}
                        </button>
                        <button type="button" className="settings-data-button" onClick={() => backupRestoreRef.current?.click()}>
                          <ArchiveRestore size={15} /> {t('restore')}
                        </button>
                        <input
                          ref={backupRestoreRef}
                          type="file"
                          accept="application/json"
                          className="visually-hidden"
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) void restoreFromBackup(file);
                            event.target.value = '';
                          }}
                        />
                      </div>
                    </section>
                    <section className="settings-section">
                      <button
                        type="button"
                        className="settings-clear-audio-button"
                        onClick={() => void handleClearCompletedAudio()}
                        title={t('clearOldAudio')}
                      >
                        <Trash2 size={14} /> {t('clearOldAudio')}
                      </button>
                    </section>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {showShareModal && (
        <div className="modal-backdrop-blur" onClick={() => setShowShareModal(false)}>
          <div className="glass-modal share-modal-box" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header" style={{ justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Share2 size={18} color="#38bdf8" />
                <h4>{t('share')} {t('notes')}</h4>
              </div>
              <button type="button" onClick={() => setShowShareModal(false)} style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>

            {selectedMeeting && (
              <div className="viewer-code-panel">
                <span className="viewer-code-label">{t('viewerCodeLabel').toUpperCase()}</span>
                {selectedMeeting.viewer_code ? (
                  <>
                    <code className="viewer-code-value">{selectedMeeting.viewer_code}</code>
                    <button
                      type="button"
                      className="settings-data-button"
                      onClick={() => void copyGeneratedToken(selectedMeeting.viewer_code ?? '')}
                    >
                      <Copy size={12} /> {t('copied') === 'Tersalin' ? 'Salin Kode' : 'Copy Code'}
                    </button>
                  </>
                ) : (
                  <button type="button" className="settings-data-button" onClick={ensureViewerCode}>
                    + {t('viewerCodeLabel')}
                  </button>
                )}
                <p className="viewer-code-help">{t('viewerCodeHelp')}</p>
              </div>
            )}

            <div style={{ margin: '0.85rem 0' }}>
              <span style={{ fontSize: '0.75rem', color: '#94a3b8', fontWeight: 600, display: 'block', marginBottom: 6 }}>{t('presets').toUpperCase()}:</span>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button type="button" onClick={() => setSharePreset('all')} className={`preset-pill ${sharePreset === 'all' ? 'active' : ''}`}>{t('all')}</button>
                <button type="button" onClick={() => setSharePreset('summary')} className={`preset-pill ${sharePreset === 'summary' ? 'active' : ''}`}>{t('summaryOnly')}</button>
                <button type="button" onClick={() => setSharePreset('points')} className={`preset-pill ${sharePreset === 'points' ? 'active' : ''}`}>{t('pointsOnly')}</button>
                <button type="button" onClick={() => setSharePreset('actions')} className={`preset-pill ${sharePreset === 'actions' ? 'active' : ''}`}>{t('actionsOnly')}</button>
              </div>
            </div>

            <div className="share-toggles-grid">
              <label className="toggle-chip">
                <input
                  type="checkbox"
                  checked={shareConfig.summary}
                  onChange={(event) => setShareConfig({ ...shareConfig, summary: event.target.checked })}
                />
                <span>{t('executiveSummary')}</span>
              </label>

              <label className="toggle-chip">
                <input
                  type="checkbox"
                  checked={shareConfig.points}
                  onChange={(event) => setShareConfig({ ...shareConfig, points: event.target.checked })}
                />
                <span>{t('keyPoints')}</span>
              </label>

              <label className="toggle-chip">
                <input
                  type="checkbox"
                  checked={shareConfig.actions}
                  onChange={(event) => setShareConfig({ ...shareConfig, actions: event.target.checked })}
                />
                <span>{t('actionItems')}</span>
              </label>

              <label className="toggle-chip">
                <input
                  type="checkbox"
                  checked={shareConfig.transcript}
                  onChange={(event) => setShareConfig({ ...shareConfig, transcript: event.target.checked })}
                />
                <span>{t('transcriptFull')}</span>
              </label>
            </div>

            <div style={{ marginTop: '0.85rem' }}>
              <span style={{ fontSize: '0.75rem', color: '#94a3b8', fontWeight: 600, display: 'block', marginBottom: 6 }}>{t('preview').toUpperCase()}:</span>
              <textarea
                readOnly
                rows={6}
                value={buildCustomShareText()}
                className="modern-textarea"
                style={{ fontSize: '0.8rem', background: '#080d1a', fontFamily: 'monospace' }}
              />
            </div>

            <div className="share-btn-row">
              <button type="button" onClick={printMeetingNotes} className="action-pill pill-secondary" style={{ flex: 1, justifyContent: 'center' }}>
                <Printer size={14} /> <span>{t('printPdf')}</span>
              </button>
              <button type="button" onClick={() => void copyCustomNotes()} className="action-pill pill-secondary" style={{ flex: 1, justifyContent: 'center' }}>
                {copied ? <Check size={14} color="#4ade80" /> : <Copy size={14} />}
                <span>{copied ? t('copied') : t('copyText')}</span>
              </button>
              <button type="button" onClick={sendCustomToWhatsApp} className="action-pill pill-wa" style={{ flex: 1.2, justifyContent: 'center' }}>
                <Send size={14} /> <span>{t('sendWhatsApp')}</span>
              </button>
              <button type="button" onClick={downloadCustomTextFile} className="action-pill pill-primary" style={{ flex: 1, justifyContent: 'center' }}>
                <Download size={14} /> <span>{t('downloadText')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {showLogPanel && (
        <div className="modal-backdrop-blur" onClick={() => setShowLogPanel(false)}>
          <div
            className="glass-modal log-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Panel Log Error"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-header log-panel-header">
              <AlertTriangle size={18} color="#f59e0b" />
              <h4>Panel Log Error</h4>
              <span className="log-total-badge">{diagnosticLogs.length} log</span>
              <button type="button" className="log-close-button" aria-label={t('close')} onClick={() => setShowLogPanel(false)}>
                <X size={18} />
              </button>
            </div>
            <p className="modal-desc log-panel-desc">
              Pantau error per modul aplikasi: panggilan AI, sinkronisasi cloud, audio lokal, impor/ekspor, dan runtime UI.
              Log terbaru disimpan maksimal {DIAGNOSTIC_LOG_LIMIT} baris.
            </p>

            {(syncQueueCount > 0 || syncErrorDetail) && (
              <div className="sync-queue-actions" role="group" aria-label="Aksi antrean sinkronisasi">
                <span className="sync-queue-actions-label">
                  Antrean SYNC: {syncQueueCount} item{syncErrorDetail ? ' — ' + syncErrorDetail : ''}
                </span>
                <button type="button" className="log-btn" onClick={() => void handleRetrySyncQueue()} disabled={syncQueueCount === 0}>
                  Coba Lagi Sync
                </button>
                <button type="button" className="log-btn log-btn-danger" onClick={handleClearSyncQueue} disabled={syncQueueCount === 0}>
                  <Trash2 size={14} /> Bersihkan Antrean
                </button>
                <button type="button" className="log-btn" onClick={() => setShowLogPanel(false)}>
                  Tutup
                </button>
              </div>
            )}

            <div className="log-filter-chips" role="group" aria-label="Filter modul log">
              <button
                type="button"
                className={'log-chip' + (logFilter === 'all' ? ' is-active' : '')}
                aria-pressed={logFilter === 'all'}
                onClick={() => setLogFilter('all')}
              >
                Semua ({diagnosticLogs.length})
              </button>
              {DIAGNOSTIC_MODULES.map((moduleName) => {
                const count = diagnosticLogs.filter((entry) => entry.module === moduleName).length;
                return (
                  <button
                    key={moduleName}
                    type="button"
                    className={'log-chip' + (logFilter === moduleName ? ' is-active' : '')}
                    aria-pressed={logFilter === moduleName}
                    onClick={() => setLogFilter(moduleName)}
                  >
                    {moduleName} ({count})
                  </button>
                );
              })}
            </div>

            <div className="log-list">
              {filteredDiagnosticLogs.length === 0 ? (
                <div className="log-empty-state">
                  {diagnosticLogs.length === 0
                    ? 'Belum ada log. Error yang terjadi akan otomatis muncul di sini.'
                    : 'Tidak ada log pada modul ini.'}
                </div>
              ) : filteredDiagnosticLogs.map((entry) => (
                <article key={entry.id} className={'log-entry log-level-' + entry.level}>
                  <div className="log-entry-top">
                    <span className={'log-level-badge log-badge-' + entry.level}>{entry.level.toUpperCase()}</span>
                    <span className="log-module-badge">{entry.module}</span>
                    <span className="log-time">
                      {new Date(entry.timestamp).toLocaleTimeString(language === 'id' ? 'id-ID' : 'en-US', { hour12: false })}
                    </span>
                  </div>
                  <div className="log-action">{entry.action}</div>
                  <p className="log-message">{entry.message}</p>
                  {entry.detail && (
                    <details className="log-detail">
                      <summary>Detail teknis</summary>
                      <pre>{entry.detail}</pre>
                    </details>
                  )}
                </article>
              ))}
            </div>

            <div className="log-footer">
              <button type="button" className="log-btn" onClick={() => void copyAllDiagnosticLogs()} disabled={!diagnosticLogs.length}>
                <Copy size={14} /> Salin Semua Log
              </button>
              <button
                type="button"
                className="log-btn log-btn-danger"
                onClick={() => { clearDiagnosticLogs(); pushToast('Panel Log Error dibersihkan.', 'info'); }}
                disabled={!diagnosticLogs.length}
              >
                <Trash2 size={14} /> Bersihkan Log
              </button>
              <button type="button" className="log-btn log-btn-close" onClick={() => setShowLogPanel(false)}>
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedMeeting && (
        <div className="mobile-action-dock no-print" role="toolbar" aria-label={language === 'id' ? 'Aksi rapat' : 'Meeting actions'}>
          <div className="mac-dock-actions">
            {isRecording || mobileFocusState === 'flushing_stop' ? (
              <button
                type="button"
                className="mac-dock-btn mac-dock-primary is-recording"
                onClick={stopRecording}
                disabled={mobileFocusState === 'flushing_stop'}
                aria-busy={mobileFocusState === 'flushing_stop'}
                aria-label={mobileFocusState === 'flushing_stop' ? 'Menyimpan transkrip' : t('stopRecording')}
                title={mobileFocusState === 'flushing_stop' ? 'Menyimpan transkrip' : t('stopRecording')}
              >
                <Square size={16} aria-hidden="true" />
                <span className="mac-dock-label">
                  {mobileFocusState === 'flushing_stop' ? (language === 'id' ? 'Menyimpan…' : 'Saving…') : 'Stop'}
                </span>
              </button>
            ) : (
              <button
                type="button"
                className="mac-dock-btn mac-dock-primary"
                onClick={() => void startRecording()}
                aria-label={t('startRecording')}
                title={t('startRecording')}
              >
                <Mic size={16} aria-hidden="true" /> <span className="mac-dock-label">{language === 'id' ? 'Rekam' : 'Record'}</span>
              </button>
            )}
            <button
              type="button"
              className="mac-dock-btn"
              onClick={markMoment}
              disabled={!segments.length}
              aria-label={language === 'id' ? 'Tandai momen' : 'Mark moment'}
              title="Tandai segmen terbaru sebagai momen penting (⭐) agar diprioritaskan di Intelligence Brief"
            >
              <span className="mac-dock-symbol" aria-hidden="true">⭐</span> <span className="mac-dock-label">{language === 'id' ? 'Momen' : 'Moment'}</span>
            </button>
            <button type="button" className="mac-dock-btn" onClick={() => setShowLogPanel(true)} title="Buka Panel Log Error terpusat" aria-label="Buka Panel Log Error terpusat" aria-haspopup="dialog">
              <AlertTriangle size={15} aria-hidden="true" />
              <span className="mac-dock-label">Log</span>
              {errorLogCount > 0 && <span className="mac-dock-badge">{errorLogCount}</span>}
            </button>
          </div>
        </div>
      )}

      {toasts.length > 0 && (
        <div className="toast-stack" aria-hidden="false">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`toast-notification toast-${toast.type}`}
              role="status"
              aria-live="polite"
              title={toast.message}
            >
              {toast.message}
            </div>
          ))}
        </div>
      )}

      {showCreateModal && (
        <div className="modal-backdrop-blur" onClick={() => setShowCreateModal(false)}>
          <div className="glass-modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <Plus size={18} color="#38bdf8" />
              <h4>{t('createMeeting')}</h4>
            </div>
            <form onSubmit={handleCreateMeeting}>
              <div className="form-group-modern">
                <label>{t('meetingTitle')}</label>
                <input
                  type="text"
                  required
                  placeholder={language === 'id' ? 'Misal: Evaluasi Mingguan' : 'e.g. Weekly Review'}
                  value={newTitle}
                  onChange={(event) => setNewTitle(event.target.value)}
                />
              </div>

              <div className="form-group-modern">
                <label>{t('agenda')}</label>
                <textarea
                  rows={3}
                  placeholder={language === 'id' ? 'Tujuan rapat...' : 'Meeting goals...'}
                  value={newDesc}
                  onChange={(event) => setNewDesc(event.target.value)}
                />
              </div>

              <div className="modal-btn-row">
                <button type="button" onClick={() => setShowCreateModal(false)} className="btn-modal-cancel">{t('cancel')}</button>
                <button type="submit" disabled={createLoading} className="btn-modal-save">
                  {createLoading ? t('processing') : t('create')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

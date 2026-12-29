import { create } from 'zustand';
import { createId, detectBookFormat, sha256Hex } from '../core/crypto';
import {
  deleteBinaryFile,
  readBinaryFile,
  readKv,
  readSecret,
  removeSecret,
  writeBinaryFile,
  writeKv,
  writeSecret,
} from '../core/platform/bridge';
import { extractEpubCoverDataUrl, parseBook } from '../core/engines/book-parser';
import { cleanFontFileNameFallback, extractFontDisplayName } from '../core/engines/font-name';
import { DEFAULT_CLEANING_CONFIG } from '../core/engines/content-cleaner';
import {
  fetchRuleSubscription,
  parseExternalCleaningRules,
} from '../core/engines/rule-subscriptions';
import {
  DEFAULT_RESTORE_SELECTION,
  mergeRestoredSnapshot,
  type RestoreSelection,
} from '../core/sync/sync-engine';
import { fetchOffloadedBinary } from '../core/cache/cloud-offload';
import {
  DEFAULT_PRIVACY_CONFIG,
  normalizeRemotePath,
} from '../core/privacy/hidden-dirs';
import { createRemoteAdapter } from '../core/sources/remote-sources';
import { DEFAULT_MARKDOWN_TYPOGRAPHY, DEFAULT_PRESETS, DEFAULT_TYPOGRAPHY } from '../i18n/themes';
import type {
  AnnotationRecord,
  AppSkinId,
  AppThemeMode,
  AudioTrackItem,
  BackupConfig,
  BookmarkRecord,
  BookRecord,
  BookSourceRef,
  CacheOffloadConfig,
  CleaningRule,
  ClonedVoiceRecord,
  CloudOffloadRef,
  ContentCleaningConfig,
  CustomFontRecord,
  DirectBookSession,
  HiddenRemoteDirRule,
  LibrarySortField,
  LibrarySortOrder,
  Locale,
  MarkdownTypographySettings,
  PrivacyConfig,
  ProviderProfile,
  ReadingHistoryItem,
  ReadingProgress,
  ReadingStatsState,
  RuleSubscription,
  SecurityConfig,
  SourceProfile,
  SyncConfig,
  TtsPronunciationRule,
  TypographyPreset,
  TypographySettings,
  VocabularyItem,
} from '../core/types';

const STATE_KEY = 'xlp-reader-mobile-state-v1';

interface PersistedData {
  deviceId: string;
  locale: Locale;
  appTheme: AppThemeMode;
  appSkin: AppSkinId;
  securityConfig: SecurityConfig;
  books: BookRecord[];
  bookmarks: BookmarkRecord[];
  annotations: AnnotationRecord[];
  typography: TypographySettings;
  markdownTypography: MarkdownTypographySettings;
  recentReadingLimit: number;
  librarySortField: LibrarySortField;
  librarySortOrder: LibrarySortOrder;
  presets: TypographyPreset[];
  sources: SourceProfile[];
  providers: ProviderProfile[];
  activeAiProviderId: string;
  activeTtsProviderId: string;
  syncConfig: SyncConfig;
  syncClock: Record<string, number>;
  syncBaseline: Record<string, unknown>;
  backupConfig: BackupConfig;
  cleaningConfig: ContentCleaningConfig;
  ttsPronunciationRules: TtsPronunciationRule[];
  vocabulary: VocabularyItem[];
  readingStats: ReadingStatsState;
  readingHistory: ReadingHistoryItem[];
  privacyConfig: PrivacyConfig;
  offloadedAudioMap: Record<string, CloudOffloadRef>;
  cacheOffloadConfig: CacheOffloadConfig;
  customFonts: CustomFontRecord[];
  clonedVoices: ClonedVoiceRecord[];
}

const DEFAULT_CACHE_OFFLOAD_CONFIG: CacheOffloadConfig = {
  sourceId: '',
  sourceName: '',
  repoId: '',
  repoName: '',
  targetDir: '/xlp-reader-cache',
  includeBooks: true,
  includeAudio: true,
  autoEnabled: false,
  autoIntervalMinutes: 1440,
  lastOffloadAt: '',
};

const DEFAULT_BACKUP_CONFIG: BackupConfig = {
  sourceMode: 'reuse',
  sourceId: '',
  type: 'seafile',
  baseUrl: '',
  repoId: '',
  repoName: '',
  rootPath: '/',
  username: '',
  backupDir: '/xlp-reader-backup',
  includeBooks: true,
  autoEnabled: false,
  autoIntervalMinutes: 30,
  lastBackupAt: '',
};

const DEFAULT_SYNC_CONFIG: SyncConfig = {
  sourceId: '',
  repoId: '',
  repoName: '',
  syncDir: '/xlp-reader-sync',
  syncShelf: true,
  syncProgress: true,
  syncBookmarks: true,
  syncAnnotations: true,
  syncClassifications: true,
  syncPresets: true,
  syncBookFiles: false,
  syncCleaningRules: false,
  lastSyncedAt: '',
};

const DEFAULT_READING_STATS: ReadingStatsState = {
  dailyGoalMinutes: 30,
  totalSeconds: 0,
  daily: {},
};

async function registerCustomFontFace(font: CustomFontRecord): Promise<void> {
  if (typeof FontFace === 'undefined' || typeof document === 'undefined') return;
  try {
    const bytes = await readBinaryFile(`fonts/${font.id}.bin`);
    if (!bytes) return;
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const face = new FontFace(font.name, copy.buffer);
    const loaded = await face.load();
    document.fonts.add(loaded);
  } catch {
    // ignore unsupported font binary
  }
}

const DEFAULT_SECURITY_CONFIG: SecurityConfig = {
  biometricLockEnabled: false,
  lockTimeoutSec: 0,
};

export interface AppStoreState extends PersistedData {
  hydrated: boolean;
  activeTab: 'library' | 'sources' | 'audio' | 'settings';
  openBookId: string | null;
  directBook: DirectBookSession | null;
  lastReadingBookId: string | null;
  lastDirectBook: DirectBookSession | null;
  isLocked: boolean;
  toastMessage: string | null;

  // Audio player state
  audioQueue: AudioTrackItem[];
  audioIndex: number;
  audioPlaying: boolean;
  audioSpeed: number;
  sleepTimerMinutes: number | null;

  hydrate(): Promise<void>;
  persist(): Promise<void>;
  setActiveTab(tab: 'library' | 'sources' | 'audio' | 'settings'): void;
  setOpenBookId(id: string | null): void;
  openDirectBook(session: DirectBookSession | null): void;
  setLastReadingSession(bookId: string | null, direct?: DirectBookSession | null): void;
  returnToTextReading(): void;
  saveDirectBookToLibrary(): Promise<BookRecord | null>;
  showToast(msg: string): void;
  setLocale(locale: Locale): void;
  setAppTheme(mode: AppThemeMode): void;
  setAppSkin(skin: AppSkinId): void;
  setRecentReadingLimit(limit: number): void;
  setLibrarySort(field: LibrarySortField, order: LibrarySortOrder): void;
  updateSecurityConfig(patch: Partial<SecurityConfig>): void;
  setLocked(locked: boolean): void;
  hydrateMissingEpubCovers(): Promise<void>;

  // Books
  importBookBytes(
    fileName: string,
    bytes: Uint8Array,
    sourceRef?: BookSourceRef
  ): Promise<BookRecord>;
  getBookBytes(bookId: string): Promise<Uint8Array | null>;
  deleteBook(
    bookId: string,
    options?: { deleteLocalFile?: boolean; deleteRemoteFile?: boolean }
  ): Promise<{ remoteDeleted: number; remoteErrors: string[] }>;
  toggleFavorite(bookId: string): void;
  updateBookMeta(
    bookId: string,
    patch: Partial<
      Pick<
        BookRecord,
        | 'title'
        | 'author'
        | 'hidden'
        | 'category'
        | 'tags'
        | 'coverDataUrl'
        | 'bookTypography'
        | 'cleaningOverride'
        | 'txtChapterRegex'
        | 'comicDirection'
      >
    >
  ): void;
  batchUpdateBooks(
    bookIds: string[],
    updater: (book: BookRecord) => Partial<BookRecord>
  ): void;
  updateProgress(bookId: string, progress: Partial<ReadingProgress>): void;

  // Content Cleaning & TTS Pronunciation
  updateCleaningConfig(patch: Partial<ContentCleaningConfig>): void;
  addCleaningRule(rule: Omit<CleaningRule, 'id'>): void;
  toggleCleaningRule(id: string): void;
  deleteCleaningRule(id: string): void;
  addRuleSubscription(name: string, url: string): Promise<{ count: number; format: string }>;
  refreshRuleSubscription(id: string): Promise<{ count: number; format: string }>;
  toggleRuleSubscription(id: string): void;
  deleteRuleSubscription(id: string): void;
  importCleaningRulesJson(rawJson: string, groupName?: string): { count: number; format: string; skipped: number };
  saveTtsPronunciationRule(rule: Omit<TtsPronunciationRule, 'id'> & { id?: string }): void;
  deleteTtsPronunciationRule(id: string): void;

  // Vocabulary, Reading Stats, History, Privacy, Offload & Custom Fonts
  addVocabularyItem(item: Omit<VocabularyItem, 'id' | 'createdAt'>): void;
  removeVocabularyItem(id: string): void;
  recordReadingSeconds(seconds: number, bookId?: string): void;
  setDailyGoalMinutes(minutes: number): void;
  recordReadingHistory(item: Omit<ReadingHistoryItem, 'lastReadAt'>): void;
  removeReadingHistoryItem(id: string): void;
  clearReadingHistory(): void;
  setHideProtectedDirs(hide: boolean): void;
  addHiddenRemoteDir(rule: Omit<HiddenRemoteDirRule, 'id' | 'addedAt'>): void;
  removeHiddenRemoteDir(id: string): void;
  getAudioCacheBytes(cacheKey: string): Promise<Uint8Array | null>;
  applyCloudOffloadResult(
    bookUpdates: Record<string, CloudOffloadRef>,
    audioUpdates: Record<string, CloudOffloadRef>
  ): Promise<void>;
  updateCacheOffloadConfig(patch: Partial<CacheOffloadConfig>): void;
  setReaderBackgroundImage(bytes: Uint8Array | null): Promise<void>;
  addCustomFont(fileName: string, bytes: Uint8Array): Promise<CustomFontRecord>;
  deleteCustomFont(id: string): Promise<void>;

  // Bookmarks & Annotations
  addBookmark(bm: Omit<BookmarkRecord, 'id' | 'createdAt'>): void;
  removeBookmark(id: string): void;
  addAnnotation(an: Omit<AnnotationRecord, 'id' | 'createdAt' | 'updatedAt'>): void;
  removeAnnotation(id: string): void;

  // Typography
  updateTypography(patch: Partial<TypographySettings>): void;
  updateMarkdownTypography(patch: Partial<MarkdownTypographySettings>): void;
  applyPreset(presetId: string): void;
  savePreset(presetId: string, name: string): void;

  // Sources & Providers
  saveSource(profile: SourceProfile, secret?: string): Promise<void>;
  deleteSource(id: string): Promise<void>;
  reorderSources(fromIndex: number, toIndex: number): void;
  toggleFavoriteDir(sourceId: string, dirPath: string): void;
  saveProvider(profile: ProviderProfile, secret?: string): Promise<void>;
  deleteProvider(id: string): Promise<void>;
  upsertClonedVoices(items: ClonedVoiceRecord[]): void;
  removeClonedVoice(voiceId: string): void;
  reconcileClonedVoices(fetched: ClonedVoiceRecord[], checkedModels: string[]): void;
  setActiveAiProvider(id: string): void;
  setActiveTtsProvider(id: string): void;
  getSourceSecret(id: string): Promise<string>;
  getProviderSecret(id: string): Promise<string>;

  // Sync & Backup
  updateSyncConfig(patch: Partial<SyncConfig>): void;
  applySyncedEntries(entries: Record<string, unknown>, nextClock: Record<string, number>): void;
  updateBackupConfig(patch: Partial<BackupConfig>, secret?: string): Promise<void>;
  getBackupSecret(): Promise<string>;
  applyRestoredSnapshot(
    snapshot: {
      books?: BookRecord[];
      bookmarks?: BookmarkRecord[];
      annotations?: AnnotationRecord[];
      presets?: TypographyPreset[];
      sources?: SourceProfile[];
      providers?: ProviderProfile[];
      cleaningConfig?: ContentCleaningConfig;
      ttsPronunciationRules?: TtsPronunciationRule[];
      vocabulary?: VocabularyItem[];
      readingStats?: ReadingStatsState;
      clonedVoices?: ClonedVoiceRecord[];
      secrets?: Record<string, string>;
    },
    mode?: 'overwrite' | 'merge',
    selection?: Partial<RestoreSelection>
  ): Promise<void>;

  // Audio queue
  setAudioQueue(items: AudioTrackItem[], startIndex?: number): void;
  setAudioIndex(index: number): void;
  setAudioPlaying(playing: boolean): void;
  setAudioSpeed(speed: number): void;
  setSleepTimer(minutes: number | null): void;
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;

export const useAppStore = create<AppStoreState>((set, get) => ({
  hydrated: false,
  deviceId: createId('ios'),
  locale: 'zh-CN',
  appTheme: 'system',
  appSkin: 'ivory',
  securityConfig: { ...DEFAULT_SECURITY_CONFIG },
  books: [],
  bookmarks: [],
  annotations: [],
  typography: { ...DEFAULT_TYPOGRAPHY },
  markdownTypography: { ...DEFAULT_MARKDOWN_TYPOGRAPHY },
  recentReadingLimit: 5,
  librarySortField: 'lastOpenedAt',
  librarySortOrder: 'desc',
  presets: [...DEFAULT_PRESETS],
  sources: [],
  providers: [],
  activeAiProviderId: '',
  activeTtsProviderId: '',
  syncConfig: { ...DEFAULT_SYNC_CONFIG },
  syncClock: {},
  syncBaseline: {},
  backupConfig: { ...DEFAULT_BACKUP_CONFIG },
  cleaningConfig: {
    ...DEFAULT_CLEANING_CONFIG,
    rules: DEFAULT_CLEANING_CONFIG.rules.map((r) => ({ ...r })),
  },
  ttsPronunciationRules: [],
  vocabulary: [],
  readingStats: { ...DEFAULT_READING_STATS },
  readingHistory: [],
  privacyConfig: { ...DEFAULT_PRIVACY_CONFIG },
  offloadedAudioMap: {},
  cacheOffloadConfig: { ...DEFAULT_CACHE_OFFLOAD_CONFIG },
  customFonts: [],
  clonedVoices: [],

  activeTab: 'library',
  openBookId: null,
  directBook: null,
  lastReadingBookId: null,
  lastDirectBook: null,
  isLocked: false,
  toastMessage: null,

  audioQueue: [],
  audioIndex: 0,
  audioPlaying: false,
  audioSpeed: 1.0,
  sleepTimerMinutes: null,

  async hydrate() {
    const raw = await readKv(STATE_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as Partial<PersistedData>;
        set({
          deviceId: parsed.deviceId || createId('dev'),
          locale: parsed.locale === 'en' ? 'en' : 'zh-CN',
          appTheme: parsed.appTheme || 'system',
          appSkin: parsed.appSkin || 'ivory',
          securityConfig: { ...DEFAULT_SECURITY_CONFIG, ...(parsed.securityConfig || {}) },
          isLocked: Boolean(parsed.securityConfig?.biometricLockEnabled),
          books: Array.isArray(parsed.books) ? parsed.books : [],
          bookmarks: Array.isArray(parsed.bookmarks) ? parsed.bookmarks : [],
          annotations: Array.isArray(parsed.annotations) ? parsed.annotations : [],
          typography: { ...DEFAULT_TYPOGRAPHY, ...(parsed.typography || {}) },
          markdownTypography: {
            ...DEFAULT_MARKDOWN_TYPOGRAPHY,
            ...(parsed.markdownTypography || {}),
          },
          recentReadingLimit: Math.max(
            1,
            Math.min(10, Number(parsed.recentReadingLimit) || 5)
          ),
          librarySortField: parsed.librarySortField || 'lastOpenedAt',
          librarySortOrder: parsed.librarySortOrder === 'asc' ? 'asc' : 'desc',
          presets: Array.isArray(parsed.presets) && parsed.presets.length ? parsed.presets : [...DEFAULT_PRESETS],
          sources: Array.isArray(parsed.sources) ? parsed.sources : [],
          providers: Array.isArray(parsed.providers) ? parsed.providers : [],
          activeAiProviderId: parsed.activeAiProviderId || '',
          activeTtsProviderId: parsed.activeTtsProviderId || '',
          syncConfig: { ...DEFAULT_SYNC_CONFIG, ...(parsed.syncConfig || {}) },
          syncClock: parsed.syncClock || {},
          syncBaseline: parsed.syncBaseline || {},
          backupConfig: { ...DEFAULT_BACKUP_CONFIG, ...(parsed.backupConfig || {}) },
          cleaningConfig: parsed.cleaningConfig
            ? {
                ...DEFAULT_CLEANING_CONFIG,
                ...parsed.cleaningConfig,
                rules: Array.isArray(parsed.cleaningConfig.rules)
                  ? parsed.cleaningConfig.rules
                  : DEFAULT_CLEANING_CONFIG.rules.map((r) => ({ ...r })),
              }
            : {
                ...DEFAULT_CLEANING_CONFIG,
                rules: DEFAULT_CLEANING_CONFIG.rules.map((r) => ({ ...r })),
              },
          ttsPronunciationRules: Array.isArray(parsed.ttsPronunciationRules)
            ? parsed.ttsPronunciationRules
            : [],
          vocabulary: Array.isArray(parsed.vocabulary) ? parsed.vocabulary : [],
          readingStats: parsed.readingStats
            ? { ...DEFAULT_READING_STATS, ...parsed.readingStats }
            : { ...DEFAULT_READING_STATS },
          readingHistory: Array.isArray(parsed.readingHistory) ? parsed.readingHistory : [],
          privacyConfig: parsed.privacyConfig
            ? {
                hideProtectedDirs:
                  typeof parsed.privacyConfig.hideProtectedDirs === 'boolean'
                    ? parsed.privacyConfig.hideProtectedDirs
                    : true,
                hiddenDirs: Array.isArray(parsed.privacyConfig.hiddenDirs)
                  ? parsed.privacyConfig.hiddenDirs
                  : [],
              }
            : { ...DEFAULT_PRIVACY_CONFIG },
          offloadedAudioMap:
            parsed.offloadedAudioMap && typeof parsed.offloadedAudioMap === 'object'
              ? parsed.offloadedAudioMap
              : {},
          cacheOffloadConfig: {
            ...DEFAULT_CACHE_OFFLOAD_CONFIG,
            ...(parsed.cacheOffloadConfig || {}),
          },
          customFonts: Array.isArray(parsed.customFonts) ? parsed.customFonts : [],
          clonedVoices: Array.isArray(parsed.clonedVoices) ? parsed.clonedVoices : [],
          hydrated: true,
        });
        for (const f of Array.isArray(parsed.customFonts) ? parsed.customFonts : []) {
          void (async () => {
            try {
              const bytes = await readBinaryFile(`fonts/${f.id}.bin`);
              if (bytes && f.name === cleanFontFileNameFallback(f.fileName)) {
                const extracted = extractFontDisplayName(bytes, f.fileName);
                if (extracted && extracted !== f.name) {
                  set((s) => ({
                    customFonts: s.customFonts.map((cf) =>
                      cf.id === f.id ? { ...cf, name: extracted } : cf
                    ),
                  }));
                  void get().persist();
                  await registerCustomFontFace({ ...f, name: extracted });
                  return;
                }
              }
            } catch {
              // ignore
            }
            await registerCustomFontFace(f);
          })();
        }
        void get().hydrateMissingEpubCovers();
        return;
      } catch {
        // fallback to defaults
      }
    }
    set({ hydrated: true });
    await get().persist();
  },

  async persist() {
    const s = get();
    const payload: PersistedData = {
      deviceId: s.deviceId,
      locale: s.locale,
      appTheme: s.appTheme,
      appSkin: s.appSkin,
      securityConfig: s.securityConfig,
      books: s.books,
      bookmarks: s.bookmarks,
      annotations: s.annotations,
      typography: s.typography,
      markdownTypography: s.markdownTypography,
      recentReadingLimit: s.recentReadingLimit,
      librarySortField: s.librarySortField,
      librarySortOrder: s.librarySortOrder,
      presets: s.presets,
      sources: s.sources,
      providers: s.providers,
      activeAiProviderId: s.activeAiProviderId,
      activeTtsProviderId: s.activeTtsProviderId,
      syncConfig: s.syncConfig,
      syncClock: s.syncClock,
      syncBaseline: s.syncBaseline,
      backupConfig: s.backupConfig,
      cleaningConfig: s.cleaningConfig,
      ttsPronunciationRules: s.ttsPronunciationRules,
      vocabulary: s.vocabulary,
      readingStats: s.readingStats,
      readingHistory: s.readingHistory,
      privacyConfig: s.privacyConfig,
      offloadedAudioMap: s.offloadedAudioMap,
      cacheOffloadConfig: s.cacheOffloadConfig,
      customFonts: s.customFonts,
      clonedVoices: s.clonedVoices,
    };
    await writeKv(STATE_KEY, JSON.stringify(payload));
  },

  setActiveTab(tab) {
    set({ activeTab: tab });
  },

  setOpenBookId(id) {
    if (id) {
      const now = new Date().toISOString();
      set((s) => ({
        openBookId: id,
        directBook: null,
        lastReadingBookId: id,
        lastDirectBook: null,
        books: s.books.map((b) =>
          b.id === id
            ? { ...b, lastOpenedAt: now, readCount: (b.readCount || 0) + 1 }
            : b
        ),
      }));
      void get().persist();
    } else {
      set({ openBookId: null });
    }
  },

  openDirectBook(session) {
    set((s) => ({
      directBook: session,
      openBookId: null,
      lastDirectBook: session || s.lastDirectBook,
    }));
  },

  setLastReadingSession(bookId, direct = null) {
    set({
      lastReadingBookId: bookId,
      lastDirectBook: direct,
    });
  },

  returnToTextReading() {
    const { lastReadingBookId, lastDirectBook, books } = get();
    if (lastReadingBookId && books.some((b) => b.id === lastReadingBookId)) {
      set({ openBookId: lastReadingBookId, directBook: null });
    } else if (lastDirectBook) {
      set({ directBook: lastDirectBook, openBookId: null });
    }
  },

  setRecentReadingLimit(limit) {
    const clamped = Math.max(1, Math.min(10, Math.round(limit)));
    set({ recentReadingLimit: clamped });
    void get().persist();
  },

  setLibrarySort(librarySortField, librarySortOrder) {
    set({ librarySortField, librarySortOrder });
    void get().persist();
  },

  async hydrateMissingEpubCovers() {
    const targets = get().books.filter((b) => b.format === 'epub' && !b.coverDataUrl);
    if (!targets.length) return;
    let updated = false;
    for (const b of targets) {
      try {
        const bytes = await readBinaryFile(`books/${b.id}.bin`);
        if (!bytes) continue;
        const cover = await extractEpubCoverDataUrl(b.fileName, bytes);
        if (cover) {
          set((s) => ({
            books: s.books.map((x) => (x.id === b.id && !x.coverDataUrl ? { ...x, coverDataUrl: cover } : x)),
          }));
          updated = true;
        }
      } catch {
        // skip unreadable epub
      }
    }
    if (updated) {
      await get().persist();
    }
  },

  async saveDirectBookToLibrary() {
    const direct = get().directBook;
    if (!direct) return null;
    const rec = await get().importBookBytes(direct.fileName, direct.bytes, direct.sourceRef);
    set({ directBook: null, openBookId: rec.id });
    return rec;
  },

  showToast(msg) {
    if (toastTimer) clearTimeout(toastTimer);
    set({ toastMessage: msg });
    toastTimer = setTimeout(() => set({ toastMessage: null }), 3000);
  },

  setLocale(locale) {
    set({ locale });
    void get().persist();
  },

  setAppTheme(appTheme) {
    set((s) => {
      let nextSkin = s.appSkin;
      if (appTheme === 'dark' && ['ivory', 'apricot', 'celadon'].includes(nextSkin)) {
        nextSkin = 'charcoal';
      } else if (appTheme === 'light' && ['charcoal', 'midnight', 'espresso'].includes(nextSkin)) {
        nextSkin = 'ivory';
      }
      return { appTheme, appSkin: nextSkin };
    });
    void get().persist();
  },

  setAppSkin(appSkin) {
    const darkSkins: AppSkinId[] = ['charcoal', 'midnight', 'espresso'];
    set({
      appSkin,
      appTheme: darkSkins.includes(appSkin) ? 'dark' : 'light',
    });
    void get().persist();
  },

  updateSecurityConfig(patch) {
    set((s) => ({ securityConfig: { ...s.securityConfig, ...patch } }));
    void get().persist();
  },

  setLocked(isLocked) {
    set({ isLocked });
  },

  async importBookBytes(fileName, bytes, sourceRef) {
    const format = detectBookFormat(fileName);
    if (!format) {
      throw new Error(`暂不支持该文件格式：${fileName}`);
    }
    const id = await sha256Hex(bytes);
    const existing = get().books.find((b) => b.id === id);

    await writeBinaryFile(`books/${id}.bin`, bytes);

    if (existing) {
      const updated: BookRecord = {
        ...existing,
        lastOpenedAt: new Date().toISOString(),
        sourceRef: sourceRef || existing.sourceRef,
      };
      set((s) => ({
        books: s.books.map((b) => (b.id === id ? updated : b)),
      }));
      await get().persist();
      return updated;
    }

    let title = fileName.replace(/\.(md|markdown|txt|epub|mobi|azw3|azw|pdf)$/i, '');
    let author = '';
    let coverDataUrl: string | undefined;

    // Fast-path: skip blocking full-book parse during import for large files (> 2 MiB);
    // metadata & cover will be extracted lazily on first open so large imports complete immediately.
    if (
      bytes.byteLength <= 2 * 1024 * 1024 &&
      (format === 'md' || format === 'txt' || format === 'epub' || format === 'mobi' || format === 'azw3')
    ) {
      try {
        const parsed = await parseBook(format, fileName, bytes);
        if (parsed.title) title = parsed.title;
        if (parsed.author) author = parsed.author;
        if (parsed.coverDataUrl) coverDataUrl = parsed.coverDataUrl;
      } catch {
        // keep filename fallback
      }
    }

    const now = new Date().toISOString();
    const record: BookRecord = {
      id,
      fileName,
      title,
      author,
      format,
      size: bytes.byteLength,
      addedAt: now,
      lastOpenedAt: now,
      favorite: false,
      category: '',
      tags: [],
      coverDataUrl,
      sourceRef: sourceRef || { sourceId: 'local', sourceType: 'local', path: fileName },
      progress: {
        chapterIndex: 0,
        chapterFraction: 0,
        percent: 0,
        updatedAt: now,
      },
    };

    set((s) => ({ books: [record, ...s.books] }));
    await get().persist();
    return record;
  },

  async getBookBytes(bookId) {
    const local = await readBinaryFile(`books/${bookId}.bin`);
    if (local && local.byteLength > 0) return local;

    // Fallback 1: fetch from book.cloudOffload
    const state = get();
    const book = state.books.find((b) => b.id === bookId);
    if (!book) return null;

    if (book.cloudOffload) {
      const src = state.sources.find((s) => s.id === book.cloudOffload!.sourceId);
      if (src) {
        try {
          const secret = await state.getSourceSecret(src.id);
          const bytes = await fetchOffloadedBinary({
            ref: book.cloudOffload,
            source: src,
            secret,
            localRelPath: `books/${bookId}.bin`,
          });
          state.showToast('已从云端缓存自动下载原书');
          return bytes;
        } catch {
          // continue to cacheOffloadConfig / sourceRef fallback
        }
      }
    }

    // Fallback 2: fetch from configured remote cacheOffloadConfig directory ({targetDir}/books/{bookId}.bin)
    if (state.cacheOffloadConfig?.sourceId) {
      const cacheSrc = state.sources.find(
        (s) =>
          s.id === state.cacheOffloadConfig.sourceId &&
          (s.type === 'seafile' || s.type === 'webdav')
      );
      if (cacheSrc) {
        try {
          const secret = await state.getSourceSecret(cacheSrc.id);
          const baseDir = normalizeRemotePath(state.cacheOffloadConfig.targetDir || '/xlp-reader-cache');
          const remotePath = `${baseDir === '/' ? '' : baseDir}/books/${bookId}.bin`;
          const repoId =
            cacheSrc.type === 'seafile'
              ? state.cacheOffloadConfig.repoId || cacheSrc.repoId
              : undefined;
          const bytes = await fetchOffloadedBinary({
            ref: {
              sourceId: cacheSrc.id,
              sourceType: cacheSrc.type === 'seafile' ? 'seafile' : 'webdav',
              repoId,
              remotePath,
              offloadedAt: new Date().toISOString(),
              size: book.size || 0,
            },
            source: cacheSrc,
            secret,
            localRelPath: `books/${bookId}.bin`,
          });
          state.showToast('已从远程缓存目录自动下载原书');
          return bytes;
        } catch {
          // continue to sourceRef fallback
        }
      }
    }

    // Fallback 3: fetch from original Seafile/WebDAV sourceRef
    if (
      book.sourceRef &&
      (book.sourceRef.sourceType === 'seafile' || book.sourceRef.sourceType === 'webdav')
    ) {
      const src = state.sources.find((s) => s.id === book.sourceRef!.sourceId);
      if (src) {
        try {
          const secret = await state.getSourceSecret(src.id);
          const effectiveRepoId =
            src.type === 'seafile' ? book.sourceRef.repoId || src.repoId : undefined;
          const adapter = createRemoteAdapter(src, secret, undefined, effectiveRepoId);
          const bytes = await adapter.read(book.sourceRef.path);
          await writeBinaryFile(`books/${bookId}.bin`, bytes);
          state.showToast('已从远程文件源重新提取原书');
          return bytes;
        } catch {
          return null;
        }
      }
    }

    return null;
  },

  async deleteBook(bookId, options = {}) {
    const { deleteLocalFile = true, deleteRemoteFile = false } = options;
    const state = get();
    const book = state.books.find((b) => b.id === bookId);
    let remoteDeleted = 0;
    const remoteErrors: string[] = [];

    if (deleteRemoteFile && book) {
      // 1. Delete original remote source file (Seafile / WebDAV) if supported
      if (
        book.sourceRef &&
        (book.sourceRef.sourceType === 'seafile' || book.sourceRef.sourceType === 'webdav')
      ) {
        const src = state.sources.find((s) => s.id === book.sourceRef!.sourceId);
        if (src) {
          try {
            const secret = await state.getSourceSecret(src.id);
            const effectiveRepoId =
              src.type === 'seafile' ? book.sourceRef.repoId || src.repoId : undefined;
            const adapter = createRemoteAdapter(src, secret, undefined, effectiveRepoId);
            if (adapter.deleteFile) {
              const res = await adapter.deleteFile(book.sourceRef.path);
              if (res.deleted) remoteDeleted++;
            }
          } catch (err) {
            remoteErrors.push(
              `远程源文件删除失败 (${book.sourceRef.path}): ${
                err instanceof Error ? err.message : String(err)
              }`
            );
          }
        }
      }

      // 2. Also delete cloudOffload cache copy if present
      if (book.cloudOffload) {
        const cSrc = state.sources.find((s) => s.id === book.cloudOffload!.sourceId);
        if (cSrc) {
          try {
            const secret = await state.getSourceSecret(cSrc.id);
            const effectiveRepoId =
              cSrc.type === 'seafile' ? book.cloudOffload.repoId || cSrc.repoId : undefined;
            const adapter = createRemoteAdapter(cSrc, secret, undefined, effectiveRepoId);
            if (adapter.deleteFile) {
              const res = await adapter.deleteFile(book.cloudOffload.remotePath);
              if (res.deleted) remoteDeleted++;
            }
          } catch (err) {
            remoteErrors.push(
              `云端缓存删除失败 (${book.cloudOffload.remotePath}): ${
                err instanceof Error ? err.message : String(err)
              }`
            );
          }
        }
      }
    }

    if (deleteLocalFile) {
      await deleteBinaryFile(`books/${bookId}.bin`);
    }

    set((s) => ({
      books: s.books.filter((b) => b.id !== bookId),
      bookmarks: s.bookmarks.filter((bm) => bm.bookId !== bookId),
      annotations: s.annotations.filter((an) => an.bookId !== bookId),
      readingHistory: s.readingHistory.filter((h) => h.bookId !== bookId && h.id !== bookId),
      openBookId: s.openBookId === bookId ? null : s.openBookId,
    }));
    await get().persist();
    return { remoteDeleted, remoteErrors };
  },

  toggleFavorite(bookId) {
    set((s) => ({
      books: s.books.map((b) => (b.id === bookId ? { ...b, favorite: !b.favorite } : b)),
    }));
    void get().persist();
  },

  updateBookMeta(bookId, patch) {
    set((s) => ({
      books: s.books.map((b) => (b.id === bookId ? { ...b, ...patch } : b)),
    }));
    void get().persist();
  },

  updateProgress(bookId, patch) {
    const now = new Date().toISOString();
    set((s) => ({
      books: s.books.map((b) =>
        b.id === bookId
          ? {
              ...b,
              lastOpenedAt: now,
              progress: { ...b.progress, ...patch, updatedAt: now },
            }
          : b
      ),
    }));
    void get().persist();
  },

  addBookmark(bm) {
    const record: BookmarkRecord = {
      ...bm,
      id: createId('bm'),
      createdAt: new Date().toISOString(),
    };
    set((s) => ({ bookmarks: [record, ...s.bookmarks] }));
    void get().persist();
  },

  removeBookmark(id) {
    set((s) => ({ bookmarks: s.bookmarks.filter((b) => b.id !== id) }));
    void get().persist();
  },

  addAnnotation(an) {
    const now = new Date().toISOString();
    const record: AnnotationRecord = {
      ...an,
      id: createId('an'),
      createdAt: now,
      updatedAt: now,
    };
    set((s) => ({ annotations: [record, ...s.annotations] }));
    void get().persist();
  },

  removeAnnotation(id) {
    set((s) => ({ annotations: s.annotations.filter((a) => a.id !== id) }));
    void get().persist();
  },

  updateTypography(patch) {
    set((s) => ({ typography: { ...s.typography, ...patch } }));
    void get().persist();
  },

  updateMarkdownTypography(patch) {
    set((s) => ({ markdownTypography: { ...s.markdownTypography, ...patch } }));
    void get().persist();
  },

  applyPreset(presetId) {
    const found = get().presets.find((p) => p.id === presetId);
    if (!found) return;
    set({ typography: { ...found.settings } });
    void get().persist();
  },

  savePreset(presetId, name) {
    const cur = get().typography;
    set((s) => ({
      presets: s.presets.map((p) =>
        p.id === presetId ? { ...p, name: name.trim() || p.name, settings: { ...cur } } : p
      ),
    }));
    void get().persist();
  },

  async saveSource(profile, secret) {
    set((s) => {
      const exists = s.sources.some((x) => x.id === profile.id);
      return {
        sources: exists
          ? s.sources.map((x) => (x.id === profile.id ? profile : x))
          : [...s.sources, profile],
      };
    });
    if (secret !== undefined) {
      await writeSecret('source', profile.id, secret);
    }
    await get().persist();
  },

  async deleteSource(id) {
    await removeSecret('source', id);
    set((s) => ({ sources: s.sources.filter((x) => x.id !== id) }));
    await get().persist();
  },

  reorderSources(fromIndex, toIndex) {
    set((s) => {
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= s.sources.length ||
        toIndex >= s.sources.length ||
        fromIndex === toIndex
      ) {
        return s;
      }
      const next = [...s.sources];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return { sources: next };
    });
    void get().persist();
  },

  toggleFavoriteDir(sourceId, dirPath) {
    set((s) => ({
      sources: s.sources.map((src) => {
        if (src.id !== sourceId) return src;
        const favs = new Set(src.favoriteDirs || []);
        if (favs.has(dirPath)) favs.delete(dirPath);
        else favs.add(dirPath);
        return { ...src, favoriteDirs: Array.from(favs) };
      }),
    }));
    void get().persist();
  },

  async saveProvider(profile, secret) {
    set((s) => {
      const exists = s.providers.some((x) => x.id === profile.id);
      const next = exists
        ? s.providers.map((x) => (x.id === profile.id ? profile : x))
        : [...s.providers, profile];
      return {
        providers: next,
        activeAiProviderId:
          profile.purpose === 'ai' && !s.activeAiProviderId ? profile.id : s.activeAiProviderId,
        activeTtsProviderId:
          profile.purpose === 'tts' && !s.activeTtsProviderId ? profile.id : s.activeTtsProviderId,
      };
    });
    if (secret !== undefined) {
      await writeSecret('provider', profile.id, secret);
    }
    await get().persist();
  },

  async deleteProvider(id) {
    await removeSecret('provider', id);
    set((s) => ({
      providers: s.providers.filter((x) => x.id !== id),
      activeAiProviderId: s.activeAiProviderId === id ? '' : s.activeAiProviderId,
      activeTtsProviderId: s.activeTtsProviderId === id ? '' : s.activeTtsProviderId,
    }));
    await get().persist();
  },

  upsertClonedVoices(items) {
    set((s) => {
      const map = new Map<string, ClonedVoiceRecord>(s.clonedVoices.map((v) => [v.id, v]));
      for (const raw of items) {
        if (!raw?.id?.trim()) continue;
        const id = raw.id.trim();
        const prev = map.get(id);
        map.set(id, {
          id,
          model: String(raw.model || prev?.model || '').trim(),
          label: String(raw.label || prev?.label || '').trim(),
          status: String(raw.status || prev?.status || 'OK').trim(),
          createdAt: Number(raw.createdAt || prev?.createdAt || Date.now()),
        });
      }
      const next = Array.from(map.values())
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
        .slice(0, 200);
      return { clonedVoices: next };
    });
    void get().persist();
  },

  removeClonedVoice(voiceId) {
    const id = String(voiceId || '').trim();
    set((s) => ({ clonedVoices: s.clonedVoices.filter((v) => v.id !== id) }));
    void get().persist();
  },

  reconcileClonedVoices(fetched, checkedModels) {
    const checked = new Set(checkedModels);
    const fetchedIds = new Set(fetched.map((x) => x.id));
    set((s) => {
      const map = new Map<string, ClonedVoiceRecord>();
      for (const v of s.clonedVoices) {
        if (checked.has(v.model) && !fetchedIds.has(v.id)) continue;
        map.set(v.id, v);
      }
      for (const f of fetched) {
        const prev = map.get(f.id);
        map.set(f.id, {
          id: f.id,
          model: f.model || prev?.model || '',
          label: f.label || prev?.label || '',
          status: f.status || prev?.status || 'OK',
          createdAt: f.createdAt || prev?.createdAt || Date.now(),
        });
      }
      return {
        clonedVoices: Array.from(map.values())
          .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
          .slice(0, 200),
      };
    });
    void get().persist();
  },

  setActiveAiProvider(id) {
    set({ activeAiProviderId: id });
    void get().persist();
  },

  setActiveTtsProvider(id) {
    set({ activeTtsProviderId: id });
    void get().persist();
  },

  getSourceSecret(id) {
    return readSecret('source', id);
  },

  getProviderSecret(id) {
    return readSecret('provider', id);
  },

  updateSyncConfig(patch) {
    set((s) => ({ syncConfig: { ...s.syncConfig, ...patch } }));
    void get().persist();
  },

  applySyncedEntries(entries, nextClock) {
    const now = new Date().toISOString();
    set((s) => {
      const bookMap = new Map(s.books.map((b) => [b.id, { ...b }]));

      // Merge remote shelf entries (including cover, title, author, favorite, tags, reading progress)
      for (const [key, val] of Object.entries(entries)) {
        if (!key.startsWith('shelf:') || !val || typeof val !== 'object') continue;
        const remoteBook = val as Partial<BookRecord> & { id?: string };
        const id = remoteBook.id || key.slice('shelf:'.length);
        if (!id) continue;
        const existing = bookMap.get(id);
        if (existing) {
          bookMap.set(id, {
            ...existing,
            title: remoteBook.title || existing.title,
            author: remoteBook.author || existing.author,
            favorite: typeof remoteBook.favorite === 'boolean' ? remoteBook.favorite : existing.favorite,
            category: typeof remoteBook.category === 'string' ? remoteBook.category : existing.category,
            tags: Array.isArray(remoteBook.tags) ? remoteBook.tags : existing.tags,
            coverDataUrl: remoteBook.coverDataUrl || existing.coverDataUrl,
            progress: remoteBook.progress || existing.progress,
          });
        } else if (remoteBook.fileName && remoteBook.format) {
          bookMap.set(id, {
            id,
            fileName: remoteBook.fileName,
            title: remoteBook.title || remoteBook.fileName,
            author: remoteBook.author || '',
            format: remoteBook.format,
            size: remoteBook.size || 0,
            addedAt: remoteBook.addedAt || now,
            lastOpenedAt: remoteBook.lastOpenedAt || now,
            favorite: Boolean(remoteBook.favorite),
            category: remoteBook.category || '',
            tags: Array.isArray(remoteBook.tags) ? remoteBook.tags : [],
            coverDataUrl: remoteBook.coverDataUrl,
            progress: remoteBook.progress || {
              chapterIndex: 0,
              chapterFraction: 0,
              percent: 0,
              updatedAt: now,
            },
          });
        }
      }

      const nextBooks = Array.from(bookMap.values()).map((book) => {
        let updated = { ...book };
        const prog = entries[`progress:${book.id}`] as
          | { chapter?: number; fraction?: number; page?: number | null; percent?: number; updatedAt?: string }
          | undefined;
        if (prog && typeof prog.chapter === 'number') {
          updated = {
            ...updated,
            progress: {
              ...updated.progress,
              chapterIndex: prog.chapter,
              chapterFraction: prog.fraction ?? 0,
              page: prog.page ?? updated.progress.page,
              percent: prog.percent ?? updated.progress.percent,
              updatedAt: prog.updatedAt || now,
            },
          };
        }
        const cls = entries[`classification:${book.id}`] as
          | { favorite?: boolean; category?: string; tags?: string[] }
          | undefined;
        if (cls) {
          updated = {
            ...updated,
            favorite: typeof cls.favorite === 'boolean' ? cls.favorite : updated.favorite,
            category: typeof cls.category === 'string' ? cls.category : updated.category,
            tags: Array.isArray(cls.tags) ? cls.tags : updated.tags,
          };
        }
        return updated;
      });

      const nextBookmarks = [...s.bookmarks];
      const nextAnnotations = [...s.annotations];

      for (const [key, val] of Object.entries(entries)) {
        if (key.startsWith('bookmarks:') && Array.isArray(val)) {
          const bookId = key.slice('bookmarks:'.length);
          const filtered = nextBookmarks.filter((b) => b.bookId !== bookId);
          nextBookmarks.length = 0;
          nextBookmarks.push(
            ...filtered,
            ...(val as BookmarkRecord[]).map((x) => ({ ...x, bookId }))
          );
        }
        if (key.startsWith('annotations:') && Array.isArray(val)) {
          const bookId = key.slice('annotations:'.length);
          const filtered = nextAnnotations.filter((a) => a.bookId !== bookId);
          nextAnnotations.length = 0;
          nextAnnotations.push(
            ...filtered,
            ...(val as AnnotationRecord[]).map((x) => ({ ...x, bookId }))
          );
        }
      }

      let nextCleaning = s.cleaningConfig;
      if (entries['cleaning:config'] && typeof entries['cleaning:config'] === 'object') {
        const remoteClean = entries['cleaning:config'] as Partial<ContentCleaningConfig>;
        nextCleaning = {
          ...s.cleaningConfig,
          ...remoteClean,
          rules: Array.isArray(remoteClean.rules) ? remoteClean.rules : s.cleaningConfig.rules,
        };
      }

      return {
        books: nextBooks,
        bookmarks: nextBookmarks,
        annotations: nextAnnotations,
        cleaningConfig: nextCleaning,
        syncClock: nextClock,
        syncBaseline: { ...entries },
        syncConfig: { ...s.syncConfig, lastSyncedAt: now },
      };
    });
    void get().persist();
  },

  async updateBackupConfig(patch, secret) {
    set((s) => ({ backupConfig: { ...s.backupConfig, ...patch } }));
    if (secret !== undefined) {
      await writeSecret('source', '__backup__', secret);
    }
    await get().persist();
  },

  getBackupSecret() {
    return readSecret('source', '__backup__');
  },

  async applyRestoredSnapshot(snapshot, mode = 'merge', selection) {
    const sel: RestoreSelection = { ...DEFAULT_RESTORE_SELECTION, ...(selection || {}) };
    set((s) => {
      if (mode === 'merge') {
        const merged = mergeRestoredSnapshot(
          {
            books: s.books,
            bookmarks: s.bookmarks,
            annotations: s.annotations,
            presets: s.presets,
            sources: s.sources,
            providers: s.providers,
            vocabulary: s.vocabulary,
          },
          {
            books: sel.books ? snapshot.books : [],
            bookmarks: sel.notes ? snapshot.bookmarks : [],
            annotations: sel.notes ? snapshot.annotations : [],
            presets: sel.presets ? snapshot.presets : [],
            sources: sel.sources ? snapshot.sources : [],
            providers: sel.providers ? snapshot.providers : [],
            vocabulary: sel.rules ? snapshot.vocabulary : [],
          }
        );
        const mergeCleaning = (
          localCfg: ContentCleaningConfig,
          remoteCfg?: ContentCleaningConfig
        ): ContentCleaningConfig => {
          if (!remoteCfg) return localCfg;
          const ruleMap = new Map<string, CleaningRule>();
          for (const r of localCfg.rules || []) ruleMap.set(r.id || `${r.pattern}::${r.replacement}`, r);
          for (const r of remoteCfg.rules || []) {
            const key = r.id || `${r.pattern}::${r.replacement}`;
            if (!ruleMap.has(key)) ruleMap.set(key, r);
          }
          const subMap = new Map<string, RuleSubscription>();
          for (const sub of localCfg.subscriptions || []) subMap.set(sub.id || sub.url, sub);
          for (const sub of remoteCfg.subscriptions || []) {
            const key = sub.id || sub.url;
            if (!subMap.has(key)) subMap.set(key, sub);
          }
          return {
            enabled: Boolean(localCfg.enabled || remoteCfg.enabled),
            collapseBlankLines: remoteCfg.collapseBlankLines ?? localCfg.collapseBlankLines,
            scriptConversion:
              remoteCfg.scriptConversion && remoteCfg.scriptConversion !== 'none'
                ? remoteCfg.scriptConversion
                : localCfg.scriptConversion,
            rules: Array.from(ruleMap.values()).slice(0, 1000),
            subscriptions: Array.from(subMap.values()).slice(0, 50),
          };
        };
        const mergePron = (
          localPron: TtsPronunciationRule[],
          remotePron?: TtsPronunciationRule[]
        ): TtsPronunciationRule[] => {
          if (!remotePron?.length) return localPron;
          const map = new Map<string, TtsPronunciationRule>();
          for (const p of localPron) map.set(p.pattern, p);
          for (const p of remotePron) {
            if (!map.has(p.pattern)) map.set(p.pattern, p);
          }
          return Array.from(map.values());
        };
        return {
          books: sel.books ? merged.books : s.books,
          bookmarks: sel.notes ? merged.bookmarks : s.bookmarks,
          annotations: sel.notes ? merged.annotations : s.annotations,
          presets: sel.presets && merged.presets.length ? merged.presets : s.presets,
          sources: sel.sources ? merged.sources : s.sources,
          providers: sel.providers ? merged.providers : s.providers,
          clonedVoices: sel.providers && snapshot.clonedVoices?.length
            ? (() => {
                const map = new Map(s.clonedVoices.map((v) => [v.id, v]));
                for (const rv of snapshot.clonedVoices) {
                  if (!map.has(rv.id)) map.set(rv.id, rv);
                }
                return Array.from(map.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 200);
              })()
            : s.clonedVoices,
          vocabulary: sel.rules ? merged.vocabulary : s.vocabulary,
          cleaningConfig: sel.rules
            ? mergeCleaning(s.cleaningConfig, snapshot.cleaningConfig)
            : s.cleaningConfig,
          ttsPronunciationRules: sel.rules
            ? mergePron(s.ttsPronunciationRules, snapshot.ttsPronunciationRules)
            : s.ttsPronunciationRules,
          readingStats: sel.books && snapshot.readingStats ? snapshot.readingStats : s.readingStats,
        };
      }
      const bookMap = new Map(s.books.map((b) => [b.id, b]));
      if (sel.books) {
        for (const b of snapshot.books || []) bookMap.set(b.id, b);
      }
      const sourceMap = new Map(s.sources.map((x) => [x.id, x]));
      if (sel.sources) {
        for (const src of snapshot.sources || []) sourceMap.set(src.id, src);
      }
      const providerMap = new Map(s.providers.map((x) => [x.id, x]));
      if (sel.providers) {
        for (const p of snapshot.providers || []) providerMap.set(p.id, p);
      }
      return {
        books: sel.books ? Array.from(bookMap.values()) : s.books,
        bookmarks: sel.notes && snapshot.bookmarks ? snapshot.bookmarks : s.bookmarks,
        annotations: sel.notes && snapshot.annotations ? snapshot.annotations : s.annotations,
        presets: sel.presets && snapshot.presets?.length ? snapshot.presets : s.presets,
        sources: sel.sources ? Array.from(sourceMap.values()) : s.sources,
        providers: sel.providers ? Array.from(providerMap.values()) : s.providers,
        cleaningConfig:
          sel.rules && snapshot.cleaningConfig ? snapshot.cleaningConfig : s.cleaningConfig,
        ttsPronunciationRules:
          sel.rules && snapshot.ttsPronunciationRules
            ? snapshot.ttsPronunciationRules
            : s.ttsPronunciationRules,
        vocabulary: sel.rules && snapshot.vocabulary ? snapshot.vocabulary : s.vocabulary,
        readingStats: sel.books && snapshot.readingStats ? snapshot.readingStats : s.readingStats,
      };
    });

    if (snapshot.secrets && typeof snapshot.secrets === 'object') {
      for (const [k, v] of Object.entries(snapshot.secrets)) {
        const parts = k.split(':');
        if (parts.length >= 2 && v) {
          const scope = parts[0];
          if (scope === 'source' && !sel.sources) continue;
          if (scope === 'provider' && !sel.providers) continue;
          await writeSecret(scope, parts.slice(1).join(':'), v);
        }
      }
    }
    await get().persist();
    if (sel.books) {
      void get().hydrateMissingEpubCovers();
    }
  },

  batchUpdateBooks(bookIds, updater) {
    const idSet = new Set(bookIds);
    set((s) => ({
      books: s.books.map((b) => (idSet.has(b.id) ? { ...b, ...updater(b) } : b)),
    }));
    void get().persist();
  },

  updateCleaningConfig(patch) {
    set((s) => ({ cleaningConfig: { ...s.cleaningConfig, ...patch } }));
    void get().persist();
  },

  addCleaningRule(rule) {
    set((s) => ({
      cleaningConfig: {
        ...s.cleaningConfig,
        rules: [...s.cleaningConfig.rules, { ...rule, id: createId('rule') }],
      },
    }));
    void get().persist();
  },

  toggleCleaningRule(id) {
    set((s) => ({
      cleaningConfig: {
        ...s.cleaningConfig,
        rules: s.cleaningConfig.rules.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r)),
      },
    }));
    void get().persist();
  },

  deleteCleaningRule(id) {
    set((s) => ({
      cleaningConfig: {
        ...s.cleaningConfig,
        rules: s.cleaningConfig.rules.filter((r) => r.id !== id),
      },
    }));
    void get().persist();
  },

  async addRuleSubscription(name, url) {
    const sub: RuleSubscription = {
      id: createId('sub'),
      name: name.trim() || '自定义规则订阅',
      url: url.trim(),
      format: 'auto',
      enabled: true,
      ruleCount: 0,
      updatedAt: '',
    };
    const bundle = await fetchRuleSubscription(sub);
    sub.format = bundle.detectedFormat === 'generic' ? 'auto' : bundle.detectedFormat;
    sub.ruleCount = bundle.rules.length;
    sub.updatedAt = new Date().toISOString();
    set((s) => ({
      cleaningConfig: {
        ...s.cleaningConfig,
        enabled: true,
        subscriptions: [...(s.cleaningConfig.subscriptions || []), sub],
        rules: [...s.cleaningConfig.rules, ...bundle.rules],
      },
    }));
    await get().persist();
    return { count: bundle.rules.length, format: bundle.detectedFormat };
  },

  async refreshRuleSubscription(id) {
    const sub = (get().cleaningConfig.subscriptions || []).find((x) => x.id === id);
    if (!sub) throw new Error('订阅源不存在');
    try {
      const bundle = await fetchRuleSubscription(sub);
      const now = new Date().toISOString();
      set((s) => ({
        cleaningConfig: {
          ...s.cleaningConfig,
          subscriptions: (s.cleaningConfig.subscriptions || []).map((x) =>
            x.id === id
              ? {
                  ...x,
                  format: bundle.detectedFormat === 'generic' ? x.format : bundle.detectedFormat,
                  ruleCount: bundle.rules.length,
                  updatedAt: now,
                  lastError: undefined,
                }
              : x
          ),
          rules: [
            ...s.cleaningConfig.rules.filter((r) => r.subscriptionId !== id),
            ...bundle.rules,
          ],
        },
      }));
      await get().persist();
      return { count: bundle.rules.length, format: bundle.detectedFormat };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      set((s) => ({
        cleaningConfig: {
          ...s.cleaningConfig,
          subscriptions: (s.cleaningConfig.subscriptions || []).map((x) =>
            x.id === id ? { ...x, lastError: msg } : x
          ),
        },
      }));
      await get().persist();
      throw err;
    }
  },

  toggleRuleSubscription(id) {
    set((s) => ({
      cleaningConfig: {
        ...s.cleaningConfig,
        subscriptions: (s.cleaningConfig.subscriptions || []).map((x) =>
          x.id === id ? { ...x, enabled: !x.enabled } : x
        ),
      },
    }));
    void get().persist();
  },

  deleteRuleSubscription(id) {
    set((s) => ({
      cleaningConfig: {
        ...s.cleaningConfig,
        subscriptions: (s.cleaningConfig.subscriptions || []).filter((x) => x.id !== id),
        rules: s.cleaningConfig.rules.filter((r) => r.subscriptionId !== id),
      },
    }));
    void get().persist();
  },

  importCleaningRulesJson(rawJson, groupName) {
    const bundle = parseExternalCleaningRules(rawJson, { defaultGroup: groupName || '本地导入' });
    set((s) => ({
      cleaningConfig: {
        ...s.cleaningConfig,
        enabled: true,
        rules: [...s.cleaningConfig.rules, ...bundle.rules],
      },
    }));
    void get().persist();
    return { count: bundle.rules.length, format: bundle.detectedFormat, skipped: bundle.skipped };
  },

  saveTtsPronunciationRule(rule) {
    const id = rule.id || createId('pron');
    set((s) => {
      const exists = s.ttsPronunciationRules.some((r) => r.id === id);
      const item: TtsPronunciationRule = {
        id,
        pattern: rule.pattern,
        replacement: rule.replacement,
        isRegex: rule.isRegex,
        enabled: rule.enabled,
      };
      return {
        ttsPronunciationRules: exists
          ? s.ttsPronunciationRules.map((r) => (r.id === id ? item : r))
          : [...s.ttsPronunciationRules, item],
      };
    });
    void get().persist();
  },

  deleteTtsPronunciationRule(id) {
    set((s) => ({
      ttsPronunciationRules: s.ttsPronunciationRules.filter((r) => r.id !== id),
    }));
    void get().persist();
  },

  addVocabularyItem(item) {
    set((s) => ({
      vocabulary: [
        { ...item, id: createId('voc'), createdAt: new Date().toISOString() },
        ...s.vocabulary.filter((v) => v.word !== item.word),
      ].slice(0, 500),
    }));
    void get().persist();
  },

  removeVocabularyItem(id) {
    set((s) => ({ vocabulary: s.vocabulary.filter((v) => v.id !== id) }));
    void get().persist();
  },

  recordReadingSeconds(seconds, bookId) {
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    const today = new Date().toISOString().slice(0, 10);
    const delta = Math.round(seconds);
    set((s) => {
      const cur = s.readingStats.daily[today] || {
        date: today,
        seconds: 0,
        sessions: 1,
        bookIds: [],
        bookSeconds: {},
      };
      const nextBookIds = bookId
        ? Array.from(new Set([...(cur.bookIds || []), bookId]))
        : cur.bookIds || [];
      const nextBookSeconds = { ...(cur.bookSeconds || {}) };
      if (bookId) {
        nextBookSeconds[bookId] = (nextBookSeconds[bookId] || 0) + delta;
      }
      return {
        readingStats: {
          ...s.readingStats,
          totalSeconds: s.readingStats.totalSeconds + delta,
          daily: {
            ...s.readingStats.daily,
            [today]: {
              ...cur,
              seconds: cur.seconds + delta,
              bookIds: nextBookIds,
              bookSeconds: nextBookSeconds,
            },
          },
        },
      };
    });
    void get().persist();
  },

  setDailyGoalMinutes(minutes) {
    set((s) => ({
      readingStats: {
        ...s.readingStats,
        dailyGoalMinutes: Math.max(5, Math.min(480, Math.round(minutes))),
      },
    }));
    void get().persist();
  },

  recordReadingHistory(item) {
    const now = new Date().toISOString();
    set((s) => {
      const filtered = s.readingHistory.filter((h) => h.id !== item.id);
      const next: ReadingHistoryItem = {
        ...item,
        lastReadAt: now,
      };
      return {
        readingHistory: [next, ...filtered].slice(0, 200),
      };
    });
    void get().persist();
  },

  removeReadingHistoryItem(id) {
    set((s) => ({
      readingHistory: s.readingHistory.filter((h) => h.id !== id),
    }));
    void get().persist();
  },

  clearReadingHistory() {
    set({ readingHistory: [] });
    void get().persist();
  },

  setHideProtectedDirs(hide) {
    set((s) => ({
      privacyConfig: {
        ...s.privacyConfig,
        hideProtectedDirs: hide,
      },
    }));
    void get().persist();
  },

  addHiddenRemoteDir(rule) {
    const normPath = normalizeRemotePath(rule.dirPath);
    set((s) => {
      const exists = s.privacyConfig.hiddenDirs.some(
        (r) =>
          r.sourceId === rule.sourceId &&
          (r.repoId || '') === (rule.repoId || '') &&
          normalizeRemotePath(r.dirPath) === normPath
      );
      if (exists) return s;
      const entry: HiddenRemoteDirRule = {
        ...rule,
        dirPath: normPath,
        id: createId('hdir'),
        addedAt: new Date().toISOString(),
      };
      return {
        privacyConfig: {
          ...s.privacyConfig,
          hiddenDirs: [entry, ...s.privacyConfig.hiddenDirs],
        },
      };
    });
    void get().persist();
  },

  removeHiddenRemoteDir(id) {
    set((s) => ({
      privacyConfig: {
        ...s.privacyConfig,
        hiddenDirs: s.privacyConfig.hiddenDirs.filter((r) => r.id !== id),
      },
    }));
    void get().persist();
  },

  async getAudioCacheBytes(cacheKey) {
    const local = await readBinaryFile(`audio/${cacheKey}.bin`);
    if (local && local.byteLength > 0) return local;

    const state = get();
    const ref = state.offloadedAudioMap[cacheKey];
    if (ref) {
      const src = state.sources.find((s) => s.id === ref.sourceId);
      if (src) {
        try {
          const secret = await state.getSourceSecret(src.id);
          return await fetchOffloadedBinary({
            ref,
            source: src,
            secret,
            localRelPath: `audio/${cacheKey}.bin`,
          });
        } catch {
          // fallback below
        }
      }
    }

    if (state.cacheOffloadConfig?.sourceId) {
      const cacheSrc = state.sources.find(
        (s) =>
          s.id === state.cacheOffloadConfig.sourceId &&
          (s.type === 'seafile' || s.type === 'webdav')
      );
      if (cacheSrc) {
        try {
          const secret = await state.getSourceSecret(cacheSrc.id);
          const baseDir = normalizeRemotePath(state.cacheOffloadConfig.targetDir || '/xlp-reader-cache');
          const remotePath = `${baseDir === '/' ? '' : baseDir}/audio/${cacheKey}.bin`;
          const repoId =
            cacheSrc.type === 'seafile'
              ? state.cacheOffloadConfig.repoId || cacheSrc.repoId
              : undefined;
          return await fetchOffloadedBinary({
            ref: {
              sourceId: cacheSrc.id,
              sourceType: cacheSrc.type === 'seafile' ? 'seafile' : 'webdav',
              repoId,
              remotePath,
              offloadedAt: new Date().toISOString(),
              size: 0,
            },
            source: cacheSrc,
            secret,
            localRelPath: `audio/${cacheKey}.bin`,
          });
        } catch {
          return null;
        }
      }
    }

    return null;
  },

  async applyCloudOffloadResult(bookUpdates, audioUpdates) {
    set((s) => ({
      books: s.books.map((b) =>
        bookUpdates[b.id] ? { ...b, cloudOffload: bookUpdates[b.id] } : b
      ),
      offloadedAudioMap: {
        ...s.offloadedAudioMap,
        ...audioUpdates,
      },
      cacheOffloadConfig: {
        ...s.cacheOffloadConfig,
        lastOffloadAt: new Date().toISOString(),
      },
    }));
    await get().persist();
  },

  updateCacheOffloadConfig(patch) {
    set((s) => ({
      cacheOffloadConfig: {
        ...s.cacheOffloadConfig,
        ...patch,
      },
    }));
    void get().persist();
  },

  async setReaderBackgroundImage(bytes) {
    const key = 'bg/reader-bg.bin';
    if (!bytes) {
      await deleteBinaryFile(key);
      set((s) => ({
        typography: {
          ...s.typography,
          backgroundImageKey: undefined,
        },
      }));
      await get().persist();
      return;
    }
    await writeBinaryFile(key, bytes);
    set((s) => ({
      typography: {
        ...s.typography,
        backgroundImageKey: `${key}?v=${Date.now()}`,
      },
    }));
    await get().persist();
  },

  async addCustomFont(fileName, bytes) {
    const ext = fileName.split('.').pop()?.toLowerCase() || 'ttf';
    const format: CustomFontRecord['format'] =
      ext === 'woff2' ? 'woff2' : ext === 'otf' ? 'opentype' : 'truetype';
    const name = extractFontDisplayName(bytes, fileName);
    const record: CustomFontRecord = {
      id: createId('font'),
      name,
      fileName,
      format,
      addedAt: new Date().toISOString(),
    };
    await writeBinaryFile(`fonts/${record.id}.bin`, bytes);
    await registerCustomFontFace(record);
    set((s) => ({ customFonts: [...s.customFonts, record] }));
    await get().persist();
    return record;
  },

  async deleteCustomFont(id) {
    await deleteBinaryFile(`fonts/${id}.bin`);
    set((s) => ({ customFonts: s.customFonts.filter((f) => f.id !== id) }));
    await get().persist();
  },

  setAudioQueue(audioQueue, startIndex = 0) {
    set({ audioQueue, audioIndex: startIndex });
  },

  setAudioIndex(audioIndex) {
    set({ audioIndex });
  },

  setAudioPlaying(audioPlaying) {
    set({ audioPlaying });
  },

  setAudioSpeed(audioSpeed) {
    set({ audioSpeed });
  },

  setSleepTimer(sleepTimerMinutes) {
    set({ sleepTimerMinutes });
  },
}));

export type BookFormat = 'md' | 'txt' | 'epub' | 'mobi' | 'azw3' | 'pdf';

export type Locale = 'zh-CN' | 'en';

export type AppThemeMode = 'system' | 'light' | 'dark';

export type AppSkinId =
  | 'ivory'
  | 'apricot'
  | 'celadon'
  | 'charcoal'
  | 'midnight'
  | 'espresso';

export type ReaderThemeId =
  | 'paper'
  | 'warm'
  | 'sage'
  | 'slate'
  | 'midnight'
  | 'oled';

export type ReadingMode = 'paginated' | 'scroll';

export interface ReadingProgress {
  chapterIndex: number;
  chapterFraction: number;
  page?: number;
  totalPages?: number;
  cfi?: string;
  percent: number;
  updatedAt: string;
}

export interface BookSourceRef {
  sourceId: string;
  sourceType: 'seafile' | 'webdav' | 'memos' | 'local';
  path: string;
  version?: string | null;
}

export interface BookRecord {
  id: string; // Content SHA-256 hex
  fileName: string;
  title: string;
  author: string;
  format: BookFormat;
  size: number;
  addedAt: string;
  lastOpenedAt?: string;
  favorite: boolean;
  category: string;
  tags: string[];
  coverDataUrl?: string;
  sourceRef?: BookSourceRef;
  progress: ReadingProgress;
  bookTypography?: Partial<TypographySettings>;
}

export interface BookmarkRecord {
  id: string;
  bookId: string;
  chapterIndex: number;
  chapterFraction: number;
  page?: number;
  cfi?: string;
  label: string;
  excerpt: string;
  createdAt: string;
}

export interface AnnotationRecord {
  id: string;
  bookId: string;
  chapterIndex: number;
  chapterFraction: number;
  page?: number;
  quote: string;
  note: string;
  color: 'amber' | 'green' | 'blue' | 'pink';
  createdAt: string;
  updatedAt: string;
}

export interface TypographySettings {
  theme: ReaderThemeId;
  readingMode: ReadingMode;
  fontFamily: string;
  fontSize: number; // 13 - 30 px
  lineHeight: number; // 1.3 - 2.3
  paragraphSpacing: number; // 4 - 28 px
  marginHorizontal: number; // 12 - 48 px (portrait)
  landscapeMarginLeft: number; // 16 - 120 px (avoid Dynamic Island on left)
  landscapeMarginRight: number; // 16 - 120 px
  textIndent: boolean;
  tapToTurn: boolean;
  landscapeDualPage: boolean;
}

export interface TypographyPreset {
  id: string;
  name: string;
  settings: TypographySettings;
}

export type RemoteSourceType = 'seafile' | 'webdav' | 'memos';

export interface SourceProfile {
  id: string;
  name: string;
  type: RemoteSourceType;
  baseUrl: string;
  repoId?: string; // Seafile
  rootPath: string;
  username?: string;
  fileOrigins?: string[];
  favoriteDirs?: string[];
  updatedAt: string;
}

export interface RemoteEntry {
  name: string;
  path: string;
  kind: 'file' | 'directory';
  size: number | null;
  version: string | null;
  mtime: number | string | null;
}

export type AiProtocol =
  | 'openai'
  | 'gemini'
  | 'dashscope'
  | 'deepseek';

export type TtsProtocol =
  | 'dashscope-minimax'
  | 'dashscope-cosyvoice'
  | 'dashscope-qwen-tts'
  | 'gemini-tts'
  | 'openai-tts'
  | 'system';

export interface ProviderProfile {
  id: string;
  name: string;
  purpose: 'ai' | 'tts';
  protocol: AiProtocol | TtsProtocol;
  baseUrl: string;
  model: string;
  voice?: string;
  speed?: number;
  format?: string;
  updatedAt: string;
}

export interface BackupConfig {
  type: 'seafile' | 'webdav';
  baseUrl: string;
  repoId: string;
  rootPath: string;
  username: string;
  backupDir: string;
  includeBooks: boolean;
  autoEnabled: boolean;
  autoIntervalMinutes: number;
  lastBackupAt: string;
}

export interface SyncConfig {
  sourceId: string;
  syncDir: string;
  syncShelf: boolean;
  syncProgress: boolean;
  syncBookmarks: boolean;
  syncAnnotations: boolean;
  syncClassifications: boolean;
  syncPresets: boolean;
  syncBookFiles: boolean;
  lastSyncedAt: string;
}

export interface SecurityConfig {
  biometricLockEnabled: boolean;
  lockTimeoutSec: number; // 0 = immediate on resume, 60 = after 1 min
}

export interface SeafileRepoInfo {
  id: string;
  name: string;
  size: number;
  encrypted: boolean;
  permission: string;
  type: string;
}

export interface CacheStats {
  booksBytes: number;
  booksCount: number;
  audioBytes: number;
  audioCount: number;
  tempBytes: number;
  tempCount: number;
  totalBytes: number;
}

export interface DirectBookSession {
  fileName: string;
  format: BookFormat;
  bytes: Uint8Array;
  sourceRef?: BookSourceRef;
}

export interface SyncConflictItem {
  key: string;
  label: string;
  localValue: unknown;
  remoteValue: unknown;
  choice?: 'local' | 'remote';
}

export interface SyncResult {
  pulled: number;
  pushed: number;
  conflicts: SyncConflictItem[];
  syncedAt: string;
}

export interface ParsedChapter {
  index: number;
  id: string;
  title: string;
  level: number;
  html?: string;
  text: string;
}

export interface ParsedBook {
  format: BookFormat;
  title: string;
  author: string;
  coverDataUrl?: string;
  chapters: ParsedChapter[];
  /** Lazy chapter loader for fast EPUB/MOBI opening */
  loadChapter?: (index: number) => Promise<ParsedChapter>;
  /** Present for PDF books rendered via PDF.js */
  pdfBytes?: Uint8Array;
  /** Present for EPUB/Foliate books */
  rawBytes?: Uint8Array;
}

export interface AudioTrackItem {
  id: string;
  bookId: string;
  bookTitle: string;
  chapterIndex: number;
  chapterTitle: string;
  segmentIndex: number;
  text: string;
  cacheKey?: string;
  durationSec?: number;
}

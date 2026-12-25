export type BookFormat = 'md' | 'txt' | 'epub' | 'mobi' | 'azw3' | 'pdf' | 'cbz' | 'online';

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

export type PageTransitionId = 'slide' | 'fade' | 'curl' | 'flip' | 'none';

export type MarkdownStyleId = 'github' | 'academic' | 'editorial' | 'notion' | 'minimal';

export type LibrarySortField =
  | 'lastOpenedAt'
  | 'fileName'
  | 'title'
  | 'readCount'
  | 'addedAt'
  | 'size'
  | 'progress';

export type LibrarySortOrder = 'desc' | 'asc';

export interface MarkdownTypographySettings {
  style: MarkdownStyleId;
  fontSize: number; // 12 - 26 px
  codeFontSizeOffset: number; // -4 to 0 px (default -2)
  lineHeight: number; // 1.35 - 2.2
  paddingHorizontal: number; // 8 - 36 px
  codeWrap: boolean;
}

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
  sourceType: 'seafile' | 'webdav' | 'memos' | 'opds' | 'reader' | 'local';
  path: string;
  version?: string | null;
  bookUrl?: string;
  bookSourceUrl?: string;
  bookSourceName?: string;
  latestChapter?: string;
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
  readCount?: number;
  favorite: boolean;
  category: string;
  tags: string[];
  coverDataUrl?: string;
  sourceRef?: BookSourceRef;
  progress: ReadingProgress;
  bookTypography?: Partial<TypographySettings>;
  cleaningOverride?: Partial<ContentCleaningConfig>;
  txtChapterRegex?: string;
  comicDirection?: 'vertical' | 'rtl' | 'ltr';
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
  pageTransition?: PageTransitionId;
  autoTurnIntervalSec?: number; // 2 - 60 s
  autoScrollSpeed?: number; // 12 - 120 px/s
}

export interface TypographyPreset {
  id: string;
  name: string;
  settings: TypographySettings;
}

export type RemoteSourceType = 'seafile' | 'webdav' | 'memos' | 'opds' | 'reader';

export interface SourceProfile {
  id: string;
  name: string;
  type: RemoteSourceType;
  baseUrl: string;
  repoId?: string; // Seafile
  rootPath: string;
  username?: string;
  readerVersion?: 'auto' | 'v3' | 'pro'; // hectorqin/reader protocol version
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
  sourceMode?: 'reuse' | 'custom';
  sourceId?: string;
  type: 'seafile' | 'webdav';
  baseUrl: string;
  repoId: string;
  repoName?: string;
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
  repoId?: string;
  repoName?: string;
  syncDir: string;
  syncShelf: boolean;
  syncProgress: boolean;
  syncBookmarks: boolean;
  syncAnnotations: boolean;
  syncClassifications: boolean;
  syncPresets: boolean;
  syncBookFiles: boolean;
  syncCleaningRules?: boolean;
  lastSyncedAt: string;
}

export interface CleaningRule {
  id: string;
  name: string;
  enabled: boolean;
  mode: 'text' | 'regex';
  pattern: string;
  flags?: string;
  replacement: string;
  scope: 'global' | 'book';
  bookId?: string;
  bookScope?: string; // Optional Legado/Qianyue book title scope filter
  excludeScope?: string;
  group?: string;
  subscriptionId?: string;
  formats?: BookFormat[];
  builtin?: boolean;
}

export interface RuleSubscription {
  id: string;
  name: string;
  url: string;
  format: 'auto' | 'legado' | 'qianyue' | 'xlp';
  enabled: boolean;
  ruleCount: number;
  updatedAt: string;
  lastError?: string;
}

export interface ContentCleaningConfig {
  enabled: boolean;
  collapseBlankLines: boolean; // Collapse 3+ consecutive blank lines into 2
  scriptConversion: 'none' | 't2s' | 's2t';
  rules: CleaningRule[];
  subscriptions?: RuleSubscription[];
}

export interface TtsPronunciationRule {
  id: string;
  pattern: string;
  replacement: string;
  isRegex?: boolean;
  enabled: boolean;
}

export interface VocabularyItem {
  id: string;
  word: string;
  meaning: string;
  context?: string;
  bookId?: string;
  bookTitle?: string;
  createdAt: string;
}

export interface DailyReadingStat {
  date: string; // YYYY-MM-DD
  seconds: number;
  sessions: number;
}

export interface ReadingStatsState {
  dailyGoalMinutes: number;
  totalSeconds: number;
  daily: Record<string, DailyReadingStat>;
}

export interface CustomFontRecord {
  id: string;
  name: string;
  fileName: string;
  format: 'truetype' | 'opentype' | 'woff2';
  addedAt: string;
}

export interface ComicPageItem {
  index: number;
  name: string;
  mimeType: string;
  dataUrl?: string;
  loadDataUrl?: () => Promise<string>;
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
  /** Present for CBZ comic books */
  comicPages?: ComicPageItem[];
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

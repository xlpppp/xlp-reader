import { decodeUtf8, detectBookFormat, encodeUtf8, safePath, sha256Hex } from '../crypto';
import type { RemoteSourceAdapter } from '../sources/remote-sources';
import type {
  AnnotationRecord,
  BackupConfig,
  BookmarkRecord,
  BookRecord,
  ClonedVoiceRecord,
  ContentCleaningConfig,
  CustomFontRecord,
  ProviderProfile,
  ReadingStatsState,
  SourceProfile,
  SyncConflictItem,
  SyncResult,
  TtsPronunciationRule,
  TypographyPreset,
  VocabularyItem,
} from '../types';

const ID_RE = /^[a-f0-9]{64}$/;
const BOOK_MANIFEST_RE = /^reader-book-(v2-)?([a-f0-9]{64})\.json$/;
const EXTENDED_RE = /\.(?:azw|azw3|pdf)$/i;
const JOURNAL_RE = /^reader-journal-([a-zA-Z0-9_-]+)\.json$/;
const MAX_BOOK_BYTES = 128 * 1024 * 1024;

export interface SyncPayloadState {
  deviceId: string;
  books: BookRecord[];
  bookmarks: BookmarkRecord[];
  annotations: AnnotationRecord[];
  presets: TypographyPreset[];
  cleaningConfig?: ContentCleaningConfig;
}

export interface JournalRecord {
  schema: number;
  deviceId: string;
  createdAt: string;
  clock: Record<string, number>;
  entries: Record<string, unknown>;
}

/**
 * Deterministic canonical JSON stringify for conflict equality checks.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  const keys = Object.keys(value as Record<string, unknown>).sort();
  return (
    '{' +
    keys
      .map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`)
      .join(',') +
    '}'
  );
}

export function compareClocks(
  a: Record<string, number>,
  b: Record<string, number>
): 'equal' | 'before' | 'after' | 'concurrent' {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  let aGreater = false;
  let bGreater = false;
  for (const k of keys) {
    const va = a[k] || 0;
    const vb = b[k] || 0;
    if (va > vb) aGreater = true;
    if (vb > va) bGreater = true;
  }
  if (!aGreater && !bGreater) return 'equal';
  if (aGreater && !bGreater) return 'after';
  if (bGreater && !aGreater) return 'before';
  return 'concurrent';
}

export function mergeClocks(clocks: Array<Record<string, number>>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of clocks) {
    for (const [k, v] of Object.entries(c)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
        out[k] = Math.max(out[k] || 0, Math.floor(v));
      }
    }
  }
  return out;
}

/**
 * Project local portable state into xlp-universal-reader compatible sync keys.
 */
export function projectPortableEntries(
  state: SyncPayloadState,
  scopes: {
    shelf?: boolean;
    progress: boolean;
    bookmarks: boolean;
    annotations: boolean;
    classifications: boolean;
    presets: boolean;
    cleaningRules?: boolean;
  }
): Record<string, unknown> {
  const entries: Record<string, unknown> = {};

  for (const book of state.books) {
    if (!ID_RE.test(book.id)) continue;
    if (scopes.shelf) {
      entries[`shelf:${book.id}`] = {
        id: book.id,
        fileName: book.fileName,
        title: book.title,
        author: book.author,
        format: book.format,
        size: book.size,
        addedAt: book.addedAt,
        lastOpenedAt: book.lastOpenedAt || book.addedAt,
        favorite: !!book.favorite,
        category: book.category || '',
        tags: (book.tags || []).slice(0, 12),
        coverDataUrl:
          book.coverDataUrl && book.coverDataUrl.length <= 262144 ? book.coverDataUrl : undefined,
        progress: book.progress,
      };
    }
    if (scopes.progress && book.progress) {
      entries[`progress:${book.id}`] = {
        chapter: book.progress.chapterIndex,
        fraction: Number(book.progress.chapterFraction.toFixed(6)),
        page: book.progress.page ?? null,
        percent: Number(book.progress.percent.toFixed(4)),
        updatedAt: book.progress.updatedAt,
      };
    }
    if (scopes.classifications) {
      entries[`classification:${book.id}`] = {
        favorite: !!book.favorite,
        category: book.category || '',
        tags: (book.tags || []).slice(0, 12),
      };
    }
  }

  if (scopes.bookmarks) {
    const grouped = new Map<string, BookmarkRecord[]>();
    for (const bm of state.bookmarks) {
      if (!ID_RE.test(bm.bookId)) continue;
      const list = grouped.get(bm.bookId) || [];
      list.push(bm);
      grouped.set(bm.bookId, list);
    }
    for (const [bookId, list] of grouped.entries()) {
      entries[`bookmarks:${bookId}`] = list.map((b) => ({
        id: b.id,
        chapterIndex: b.chapterIndex,
        chapterFraction: b.chapterFraction,
        page: b.page ?? null,
        label: b.label,
        excerpt: b.excerpt.slice(0, 240),
        createdAt: b.createdAt,
      }));
    }
  }

  if (scopes.annotations) {
    const grouped = new Map<string, AnnotationRecord[]>();
    for (const an of state.annotations) {
      if (!ID_RE.test(an.bookId)) continue;
      const list = grouped.get(an.bookId) || [];
      list.push(an);
      grouped.set(an.bookId, list);
    }
    for (const [bookId, list] of grouped.entries()) {
      entries[`annotations:${bookId}`] = list.map((a) => ({
        id: a.id,
        chapterIndex: a.chapterIndex,
        chapterFraction: a.chapterFraction,
        page: a.page ?? null,
        quote: a.quote.slice(0, 800),
        note: a.note.slice(0, 2000),
        color: a.color,
        createdAt: a.createdAt,
        updatedAt: a.updatedAt,
      }));
    }
  }

  if (scopes.presets && state.presets.length) {
    for (const preset of state.presets.slice(0, 5)) {
      entries[`preset:${preset.id}`] = {
        id: preset.id,
        name: preset.name,
        theme: preset.settings.theme,
        readingMode: preset.settings.readingMode,
        fontSize: preset.settings.fontSize,
        lineHeight: preset.settings.lineHeight,
        paragraphSpacing: preset.settings.paragraphSpacing,
        marginHorizontal: preset.settings.marginHorizontal,
        textIndent: preset.settings.textIndent,
      };
    }
  }

  if (scopes.cleaningRules && state.cleaningConfig) {
    entries['cleaning:config'] = {
      enabled: state.cleaningConfig.enabled,
      collapseBlankLines: state.cleaningConfig.collapseBlankLines,
      scriptConversion: state.cleaningConfig.scriptConversion,
      rules: state.cleaningConfig.rules.slice(0, 100),
    };
  }

  return entries;
}

/**
 * Pull remote causal journals, compute merged entries and detect true conflicts.
 */
export async function syncMetadataJournal(params: {
  adapter: RemoteSourceAdapter;
  directory: string;
  deviceId: string;
  localEntries: Record<string, unknown>;
  baselineClock: Record<string, number>;
  baselineEntries: Record<string, unknown>;
  resolvedChoices?: Record<string, 'local' | 'remote'>;
  signal?: AbortSignal;
}): Promise<{
  result: SyncResult;
  mergedEntries: Record<string, unknown>;
  nextClock: Record<string, number>;
}> {
  const dir = safePath(params.directory);
  if (dir === '/') throw new Error('Choose a dedicated sync directory (not root /)');

  await params.adapter.createDirectory(dir, { signal: params.signal }).catch(() => {});
  const files = await params.adapter.list(dir, params.signal);
  const journalFiles = files.filter((f) => f.kind === 'file' && JOURNAL_RE.test(f.name));

  const remoteJournals: JournalRecord[] = [];
  for (const jf of journalFiles.slice(-60)) {
    params.signal?.throwIfAborted();
    try {
      const raw = await params.adapter.read(jf.path, { signal: params.signal, limit: 4 * 1024 * 1024 });
      const parsed = JSON.parse(decodeUtf8(raw)) as JournalRecord;
      if (parsed && typeof parsed === 'object' && parsed.entries && typeof parsed.entries === 'object') {
        remoteJournals.push(parsed);
      }
    } catch {
      // Skip unreadable or legacy malformed journal files
    }
  }

  // Sort remote journals chronologically to determine latest remote value per key
  remoteJournals.sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  const remoteEntries: Record<string, unknown> = {};
  const remoteKeyClocks: Record<string, Record<string, number>> = {};

  for (const j of remoteJournals) {
    for (const [k, v] of Object.entries(j.entries)) {
      remoteEntries[k] = v;
      remoteKeyClocks[k] = mergeClocks([remoteKeyClocks[k] || {}, j.clock || {}]);
    }
  }

  const allKeys = new Set([
    ...Object.keys(params.localEntries),
    ...Object.keys(remoteEntries),
  ]);

  const mergedEntries: Record<string, unknown> = {};
  const conflicts: SyncConflictItem[] = [];
  let pulled = 0;
  let pushed = 0;

  for (const key of allKeys) {
    const hasLocal = Object.prototype.hasOwnProperty.call(params.localEntries, key);
    const hasRemote = Object.prototype.hasOwnProperty.call(remoteEntries, key);
    const localVal = params.localEntries[key];
    const remoteVal = remoteEntries[key];
    const baseVal = params.baselineEntries[key];

    if (hasLocal && !hasRemote) {
      mergedEntries[key] = localVal;
      pushed++;
      continue;
    }
    if (!hasLocal && hasRemote) {
      mergedEntries[key] = remoteVal;
      pulled++;
      continue;
    }

    const localStr = canonicalJson(localVal);
    const remoteStr = canonicalJson(remoteVal);
    if (localStr === remoteStr) {
      mergedEntries[key] = localVal;
      continue;
    }

    const baseStr = baseVal !== undefined ? canonicalJson(baseVal) : null;
    if (baseStr === localStr) {
      // Only remote changed
      mergedEntries[key] = remoteVal;
      pulled++;
      continue;
    }
    if (baseStr === remoteStr) {
      // Only local changed
      mergedEntries[key] = localVal;
      pushed++;
      continue;
    }

    // Both sides diverged -> check user explicit resolution or emit conflict
    const choice = params.resolvedChoices?.[key];
    if (choice === 'local') {
      mergedEntries[key] = localVal;
      pushed++;
    } else if (choice === 'remote') {
      mergedEntries[key] = remoteVal;
      pulled++;
    } else {
      conflicts.push({
        key,
        label: key,
        localValue: localVal,
        remoteValue: remoteVal,
      });
    }
  }

  const observedClock = mergeClocks([
    params.baselineClock,
    ...remoteJournals.map((j) => j.clock || {}),
  ]);

  if (conflicts.length > 0) {
    return {
      result: {
        pulled,
        pushed: 0,
        conflicts,
        syncedAt: new Date().toISOString(),
      },
      mergedEntries,
      nextClock: observedClock,
    };
  }

  const nextClock = {
    ...observedClock,
    [params.deviceId]: (observedClock[params.deviceId] || 0) + 1,
  };

  if (pushed > 0 || (params.resolvedChoices && Object.keys(params.resolvedChoices).length > 0)) {
    const now = new Date().toISOString();
    const record: JournalRecord = {
      schema: 1,
      deviceId: params.deviceId,
      createdAt: now,
      clock: nextClock,
      entries: mergedEntries,
    };
    const payloadBytes = encodeUtf8(JSON.stringify(record));
    const digest = (await sha256Hex(payloadBytes)).slice(0, 12);
    const fileName = `reader-journal-${Date.now()}-${params.deviceId.slice(0, 8)}-${digest}.json`;
    const targetPath = safePath(`${dir}/${fileName}`);
    await params.adapter.writeImmutable(targetPath, payloadBytes, { signal: params.signal });
  }

  return {
    result: {
      pulled,
      pushed,
      conflicts: [],
      syncedAt: new Date().toISOString(),
    },
    mergedEntries,
    nextClock,
  };
}

// ---------- BookSync: Content-addressed original book cache (compatible with desktop S08/S15) ----------

export interface RemoteBookManifest {
  schema: 1;
  id: string;
  name: string;
  size: number;
  extended?: boolean;
}

export class BookSyncClient {
  private readonly dir: string;
  constructor(private readonly adapter: RemoteSourceAdapter, directory: string) {
    this.dir = safePath(directory);
    if (this.dir === '/') throw new Error('Choose a dedicated book sync directory');
  }

  private objectPath(id: string, suffix: 'json' | 'bin', extended = false): string {
    if (!ID_RE.test(id)) throw new Error('Invalid book content SHA-256');
    return `${this.dir}/reader-book-${extended ? 'v2-' : ''}${id}.${suffix}`;
  }

  async list(signal?: AbortSignal): Promise<RemoteBookManifest[]> {
    const entries = await this.adapter.list(this.dir, signal);
    const manifests = entries.filter((e) => e.kind === 'file' && BOOK_MANIFEST_RE.test(e.name));
    const out: RemoteBookManifest[] = [];
    for (const item of manifests.slice(0, 200)) {
      signal?.throwIfAborted();
      const match = BOOK_MANIFEST_RE.exec(item.name);
      if (!match) continue;
      const extended = !!match[1];
      const id = match[2];
      try {
        const raw = await this.adapter.read(item.path, { signal, limit: 8192 });
        const parsed = JSON.parse(decodeUtf8(raw)) as RemoteBookManifest;
        if (parsed.schema === 1 && parsed.id === id) {
          out.push({ ...parsed, extended });
        }
      } catch {
        // skip invalid manifest
      }
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  async upload(id: string, fileName: string, bytes: Uint8Array, signal?: AbortSignal): Promise<void> {
    if (!ID_RE.test(id)) throw new Error('Invalid SHA-256 id');
    if (bytes.byteLength > MAX_BOOK_BYTES) throw new Error('Book exceeds 128 MiB limit');
    if ((await sha256Hex(bytes)) !== id) throw new Error('Local book SHA-256 mismatch');

    await this.adapter.createDirectory(this.dir, { signal }).catch(() => {});
    const extended = EXTENDED_RE.test(fileName);
    const binPath = this.objectPath(id, 'bin', extended);
    const metaPath = this.objectPath(id, 'json', extended);

    await this.adapter.writeImmutable(binPath, bytes, { signal });
    const manifest: RemoteBookManifest = {
      schema: 1,
      id,
      name: fileName,
      size: bytes.byteLength,
    };
    await this.adapter.writeImmutable(metaPath, encodeUtf8(JSON.stringify(manifest)), { signal });
  }

  async download(id: string, extended = false, signal?: AbortSignal): Promise<{ manifest: RemoteBookManifest; bytes: Uint8Array }> {
    const metaRaw = await this.adapter.read(this.objectPath(id, 'json', extended), { signal, limit: 8192 });
    const manifest = JSON.parse(decodeUtf8(metaRaw)) as RemoteBookManifest;
    const bytes = await this.adapter.read(this.objectPath(id, 'bin', extended), { signal, limit: manifest.size });
    if (bytes.byteLength !== manifest.size || (await sha256Hex(bytes)) !== id) {
      throw new Error('Downloaded book integrity check failed');
    }
    return { manifest, bytes };
  }
}

// ---------- Full Backup & One-Click Restore (compatible with Desktop Extension S208) ----------

export interface FullBackupSnapshot {
  schema: 1;
  app: string;
  createdAt: string;
  books: BookRecord[];
  bookmarks: BookmarkRecord[];
  annotations: AnnotationRecord[];
  presets: TypographyPreset[];
  sources: SourceProfile[];
  providers: ProviderProfile[];
  cleaningConfig?: ContentCleaningConfig;
  ttsPronunciationRules?: TtsPronunciationRule[];
  vocabulary?: VocabularyItem[];
  readingStats?: ReadingStatsState;
  customFonts?: CustomFontRecord[];
  clonedVoices?: ClonedVoiceRecord[];
  secrets?: Record<string, string>;
}

export interface BackupIndexEntry {
  id: string;
  fileName: string;
  createdAt: string;
  bookCount: number;
  sizeBytes: number;
  sourceKind?: 'desktop' | 'mobile';
}

export interface RestoreSelection {
  books: boolean;
  notes: boolean;
  sources: boolean;
  providers: boolean;
  rules: boolean;
  presets: boolean;
}

export const DEFAULT_RESTORE_SELECTION: RestoreSelection = {
  books: true,
  notes: true,
  sources: true,
  providers: true,
  rules: true,
  presets: true,
};

export interface BackupSnapshotSummary {
  fileName: string;
  createdAt: string;
  app: string;
  sourceKind: 'desktop' | 'mobile';
  bookCount: number;
  bookmarkCount: number;
  annotationCount: number;
  sourceCount: number;
  providerCount: number;
  secretCount: number;
  cleaningRuleCount: number;
  fontCount?: number;
}

function safeJsonParse<T>(raw: string | undefined, fallback: T): T {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapDesktopProviderProtocol(
  protocol: string,
  capability: string,
  model: string
): ProviderProfile['protocol'] {
  const m = (model || '').toLowerCase();
  if (capability === 'speech') {
    if (protocol === 'dashscope') {
      if (m.includes('minimax')) return 'dashscope-minimax';
      if (m.includes('cosyvoice')) return 'dashscope-cosyvoice';
      return 'dashscope-qwen-tts';
    }
    if (protocol === 'gemini') return 'gemini-tts';
    return 'openai-tts';
  }
  if (protocol === 'dashscope' || protocol === 'deepseek' || protocol === 'gemini') {
    return protocol;
  }
  return 'openai';
}

/**
 * Normalize either a mobile FullBackupSnapshot OR a desktop xlp-universal-reader backup
 * (xlp-backup-*.json with localStorage/books/chromeSync) into a unified FullBackupSnapshot.
 */
export function normalizeBackupSnapshot(raw: unknown): FullBackupSnapshot {
  if (!raw || typeof raw !== 'object') {
    throw new Error('无效的备份快照格式');
  }
  const obj = raw as Record<string, unknown>;
  const isDesktop =
    obj.localStorage !== undefined &&
    typeof obj.localStorage === 'object' &&
    obj.localStorage !== null &&
    !String(obj.app || '').startsWith('xlp-reader-mobile');

  if (!isDesktop) {
    return obj as unknown as FullBackupSnapshot;
  }

  const ls = obj.localStorage as Record<string, string>;
  const createdAt = String(obj.createdAt || new Date().toISOString());

  // 1. Secrets (xlp-local-secrets-v1:source:<id> / provider:<id>)
  const secrets: Record<string, string> = {};
  const secretPrefix = 'xlp-local-secrets-v1:';
  for (const [k, v] of Object.entries(ls)) {
    if (k.startsWith(secretPrefix) && typeof v === 'string' && v) {
      secrets[k.slice(secretPrefix.length)] = v;
    }
  }

  // 2. Remote File Sources (xlp-local-source-profiles-v1)
  const rawSources = safeJsonParse<Array<Record<string, unknown>>>(
    ls['xlp-local-source-profiles-v1'],
    []
  );
  const sources: SourceProfile[] = rawSources
    .filter((s) => s && typeof s.id === 'string' && typeof s.baseUrl === 'string')
    .map((s) => ({
      id: String(s.id),
      name: String(s.name || s.baseUrl),
      type:
        s.type === 'webdav' || s.type === 'memos' || s.type === 'opds'
          ? s.type
          : 'seafile',
      baseUrl: String(s.baseUrl),
      repoId: typeof s.repoId === 'string' ? s.repoId : undefined,
      rootPath: typeof s.rootPath === 'string' && s.rootPath.startsWith('/') ? s.rootPath : '/',
      username: typeof s.username === 'string' ? s.username : undefined,
      fileOrigins: typeof s.origin === 'string' && s.origin ? [s.origin] : undefined,
      updatedAt: createdAt,
    }));

  // 2b. Desktop Reader Book-Source Platforms (xlp-local-reader-sources-v1 / obj.readerSources)
  const rawReaderSources = Array.isArray(obj.readerSources)
    ? (obj.readerSources as Array<Record<string, unknown>>)
    : safeJsonParse<Array<Record<string, unknown>>>(ls['xlp-local-reader-sources-v1'], []);
  for (const rs of rawReaderSources) {
    if (!rs || typeof rs.id !== 'string' || typeof rs.baseUrl !== 'string') continue;
    if (sources.some((x) => x.id === rs.id)) continue;
    sources.push({
      id: String(rs.id),
      name: String(rs.name || rs.baseUrl),
      type: 'reader',
      baseUrl: String(rs.baseUrl),
      rootPath: '/',
      readerVersion: rs.version === 'v3' || rs.version === 'pro' ? rs.version : 'auto',
      username: typeof rs.username === 'string' ? rs.username : undefined,
      updatedAt: createdAt,
    });
  }

  // 3. AI & TTS Provider Profiles (xlp-next:provider-profiles)
  const rawProviders = safeJsonParse<Array<Record<string, unknown>>>(
    ls['xlp-next:provider-profiles'],
    []
  );
  const providers: ProviderProfile[] = rawProviders
    .filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string')
    .map((p) => {
      const cap = String(p.capability || 'chat');
      const proto = String(p.protocol || 'openai');
      const model = String(p.model || '');
      return {
        id: String(p.id),
        name: String(p.name),
        purpose: cap === 'speech' ? 'tts' : 'ai',
        protocol: mapDesktopProviderProtocol(proto, cap, model),
        baseUrl: String(p.endpoint || ''),
        model,
        voice: typeof p.voice === 'string' && p.voice ? p.voice : undefined,
        speed: typeof p.speed === 'number' ? p.speed : 1,
        format: typeof p.format === 'string' ? p.format : 'mp3',
        updatedAt: createdAt,
      };
    });

  // 3b. Desktop Web Reading Mode Dedicated AI Models (obj.readingAi / xlp-local-reading-ai-v1)
  const rawReadingAi =
    obj.readingAi && Array.isArray((obj.readingAi as Record<string, unknown>).profiles)
      ? ((obj.readingAi as Record<string, unknown>).profiles as Array<Record<string, unknown>>)
      : safeJsonParse<Array<Record<string, unknown>>>(ls['xlp-local-reading-ai-v1'], []);
  for (const rp of rawReadingAi) {
    if (!rp || typeof rp.id !== 'string' || typeof rp.model !== 'string') continue;
    if (providers.some((x) => x.id === rp.id)) continue;
    const proto = String(rp.protocol || 'openai');
    const model = String(rp.model || '');
    providers.push({
      id: String(rp.id),
      name: `[阅读] ${String(rp.name || model)}`,
      purpose: 'ai',
      protocol: mapDesktopProviderProtocol(proto, 'chat', model),
      baseUrl: String(rp.endpoint || ''),
      model,
      speed: 1,
      format: 'mp3',
      updatedAt: createdAt,
    });
    if (!secrets[`provider:${rp.id}`] && typeof rp.reuseProviderId === 'string' && secrets[`provider:${rp.reuseProviderId}`]) {
      secrets[`provider:${rp.id}`] = secrets[`provider:${rp.reuseProviderId}`];
    }
  }

  // 3c. Desktop Uploaded Custom Fonts (obj.customFonts)
  const rawFonts = Array.isArray(obj.customFonts)
    ? (obj.customFonts as Array<Record<string, unknown>>)
    : [];
  const customFonts: CustomFontRecord[] = rawFonts
    .filter((f) => f && typeof f.id === 'string' && typeof f.name === 'string')
    .map((f) => ({
      id: String(f.id),
      name: String(f.name),
      fileName: String(f.fileName || `${f.name}.ttf`),
      format:
        f.format === 'woff2' || f.format === 'opentype' ? f.format : 'truetype',
      addedAt: String(f.addedAt || createdAt),
    }));

  // 3d. Desktop Custom Cloned Voices (xlp-local-cloned-voices-v1)
  const rawClonedVoices = Array.isArray(obj.clonedVoices)
    ? (obj.clonedVoices as Array<Record<string, unknown>>)
    : safeJsonParse<Array<Record<string, unknown>>>(ls['xlp-local-cloned-voices-v1'], []);
  const clonedVoices: ClonedVoiceRecord[] = rawClonedVoices
    .filter((v) => v && typeof v.id === 'string' && v.id.trim() && typeof v.model === 'string')
    .map((v) => ({
      id: String(v.id).trim(),
      model: String(v.model).trim(),
      label: typeof v.label === 'string' ? v.label.trim() : '',
      status: typeof v.status === 'string' ? v.status.trim() : 'OK',
      createdAt: Number(v.createdAt || Date.now()),
    }));

  // 4. Cleaning Rules, Subscriptions, TTS Pronunciation & Vocabulary
  const topCleaning = obj.cleaningConfig as ContentCleaningConfig | undefined;
  const lsCleaning = safeJsonParse<ContentCleaningConfig | undefined>(
    ls['xlp-next:content-cleaning-v1'],
    undefined
  );
  const pickCleaning = (() => {
    const topCount = (topCleaning?.rules?.length || 0) + (topCleaning?.subscriptions?.length || 0);
    const lsCount = (lsCleaning?.rules?.length || 0) + (lsCleaning?.subscriptions?.length || 0);
    const chosen = lsCount > topCount ? lsCleaning : topCleaning || lsCleaning;
    if (!chosen || typeof chosen !== 'object') return undefined;
    return {
      enabled: Boolean(chosen.enabled),
      collapseBlankLines: chosen.collapseBlankLines !== false,
      scriptConversion:
        chosen.scriptConversion === 't2s' || chosen.scriptConversion === 's2t'
          ? chosen.scriptConversion
          : ('none' as const),
      rules: Array.isArray(chosen.rules)
        ? chosen.rules
            .filter((r) => r && typeof r === 'object' && typeof r.pattern === 'string')
            .map((r, idx) => ({
              id: String(r.id || `rule_${idx}`),
              name: String(r.name || r.pattern.slice(0, 24) || `规则 ${idx + 1}`),
              enabled: r.enabled !== false,
              mode: r.mode === 'text' ? ('text' as const) : ('regex' as const),
              pattern: String(r.pattern),
              flags: typeof r.flags === 'string' ? r.flags : 'gm',
              replacement: String(r.replacement || ''),
              scope: r.scope === 'book' ? ('book' as const) : ('global' as const),
              ...(r.bookId ? { bookId: String(r.bookId) } : {}),
              ...(r.bookScope ? { bookScope: String(r.bookScope) } : {}),
              ...(r.excludeScope ? { excludeScope: String(r.excludeScope) } : {}),
              ...(r.group ? { group: String(r.group) } : {}),
              ...(r.subscriptionId ? { subscriptionId: String(r.subscriptionId) } : {}),
              ...(r.builtin ? { builtin: true } : {}),
            }))
        : [],
      subscriptions: Array.isArray(chosen.subscriptions) ? chosen.subscriptions : [],
    };
  })();
  const cleaningConfig = pickCleaning;
  const topPron = Array.isArray(obj.ttsPronunciationRules)
    ? (obj.ttsPronunciationRules as TtsPronunciationRule[])
    : [];
  const lsPron = safeJsonParse<TtsPronunciationRule[]>(ls['xlp-next:tts-pronunciation-v1'], []);
  const ttsPronunciationRules = lsPron.length > topPron.length ? lsPron : topPron;
  const vocabulary = Array.isArray(obj.vocabulary)
    ? (obj.vocabulary as VocabularyItem[])
    : safeJsonParse<VocabularyItem[]>(ls['xlp-next:vocabulary-v1'], []);

  // 5. Books, Progress, Favorites, Classifications
  const favSet = new Set<string>(
    safeJsonParse<string[]>(ls['xlp-next:favorites'], []).map((x) =>
      String(x).replace(/^book:/, '')
    )
  );
  const rawBooks = Array.isArray(obj.books) ? (obj.books as Array<Record<string, unknown>>) : [];
  const books: BookRecord[] = [];
  for (const b of rawBooks) {
    const id = String(b.id || '');
    if (!ID_RE.test(id)) continue;
    const fileName = String(b.name || `${id}.txt`);
    const fmt = detectBookFormat(fileName) || 'txt';
    const progRaw = safeJsonParse<Record<string, unknown>>(ls[`xlp-next:progress:${id}`], {});
    const clsRaw = safeJsonParse<Record<string, unknown>>(ls[`xlp-next:classification:${id}`], {});
    const isFav =
      Boolean(b.favorite) ||
      favSet.has(id) ||
      ls[`xlp-next:favorite:book:${id}`] === 'true';
    books.push({
      id,
      fileName,
      title: String(b.title || fileName.replace(/\.[^.]+$/, '')),
      author: String(b.author || ''),
      format: fmt,
      size: Number(b.size || 0),
      addedAt: typeof b.added === 'number' ? new Date(b.added).toISOString() : createdAt,
      lastOpenedAt: typeof b.opened === 'number' ? new Date(b.opened).toISOString() : createdAt,
      favorite: isFav,
      category: typeof clsRaw.category === 'string' ? clsRaw.category : '',
      tags: Array.isArray(clsRaw.tags) ? (clsRaw.tags as string[]).slice(0, 12) : [],
      progress: {
        chapterIndex: Number(progRaw.chapter || 0),
        chapterFraction: Number(progRaw.fraction || 0),
        percent: Number(b.progress || 0),
        updatedAt: createdAt,
      },
    });
  }

  // 6. Bookmarks & Annotations
  const bookmarks: BookmarkRecord[] = [];
  const annotations: AnnotationRecord[] = [];
  for (const [k, v] of Object.entries(ls)) {
    if (k.startsWith('xlp-next:bookmarks:')) {
      const bookId = k.slice('xlp-next:bookmarks:'.length);
      if (!ID_RE.test(bookId)) continue;
      const rows = safeJsonParse<Array<Record<string, unknown>>>(v, []);
      for (const bm of rows) {
        bookmarks.push({
          id: String(bm.id || `bm_${bookId.slice(0, 8)}_${bookmarks.length}`),
          bookId,
          chapterIndex: Number(bm.chapter ?? bm.chapterIndex ?? 0),
          chapterFraction: Number(bm.fraction ?? bm.chapterFraction ?? 0),
          label: String(bm.label || bm.title || '书签'),
          excerpt: String(bm.excerpt || ''),
          createdAt: String(bm.createdAt || createdAt),
        });
      }
    } else if (k.startsWith('xlp-next:notes:')) {
      const bookId = k.slice('xlp-next:notes:'.length);
      if (!ID_RE.test(bookId)) continue;
      const rows = safeJsonParse<Array<Record<string, unknown>>>(v, []);
      for (const an of rows) {
        annotations.push({
          id: String(an.id || `an_${bookId.slice(0, 8)}_${annotations.length}`),
          bookId,
          chapterIndex: Number(an.chapter ?? an.chapterIndex ?? 0),
          chapterFraction: Number(an.fraction ?? an.chapterFraction ?? 0),
          quote: String(an.quote || ''),
          note: String(an.note || ''),
          color:
            an.color === 'green' || an.color === 'blue' || an.color === 'pink'
              ? an.color
              : 'amber',
          createdAt: String(an.createdAt || createdAt),
          updatedAt: String(an.updatedAt || an.createdAt || createdAt),
        });
      }
    }
  }

  return {
    schema: 1,
    app: `xlp-universal-reader ${String(obj.version || '')}`.trim(),
    createdAt,
    books,
    bookmarks,
    annotations,
    presets: [],
    sources,
    providers,
    cleaningConfig,
    ttsPronunciationRules,
    vocabulary,
    customFonts,
    clonedVoices,
    secrets,
  };
}

export async function runFullBackup(params: {
  adapter: RemoteSourceAdapter;
  config: BackupConfig;
  snapshot: FullBackupSnapshot;
  readBookBytes: (bookId: string) => Promise<Uint8Array | null>;
  readFontBytes?: (fontId: string) => Promise<Uint8Array | null>;
  signal?: AbortSignal;
}): Promise<BackupIndexEntry> {
  const dir = safePath(params.config.backupDir || '/xlp-reader-backup');
  const booksDir = safePath(`${dir}/books`);
  await params.adapter.createDirectory(dir, { signal: params.signal }).catch(() => {});
  if (params.config.includeBooks) {
    await params.adapter.createDirectory(booksDir, { signal: params.signal }).catch(() => {});
    const existing = new Set(
      (await params.adapter.list(booksDir, params.signal).catch(() => [])).map((e) => e.name)
    );
    for (const book of params.snapshot.books) {
      params.signal?.throwIfAborted();
      const targetName = `${book.id}.bin`;
      if (existing.has(targetName)) continue;
      const bytes = await params.readBookBytes(book.id);
      if (bytes && bytes.byteLength <= MAX_BOOK_BYTES) {
        await params.adapter.writeImmutable(`${booksDir}/${targetName}`, bytes, {
          signal: params.signal,
        });
      }
    }
  }

  // Deduplicated custom font binaries under <backupDir>/fonts/
  if (params.readFontBytes && Array.isArray(params.snapshot.customFonts) && params.snapshot.customFonts.length > 0) {
    const fontsDir = safePath(`${dir}/fonts`);
    await params.adapter.createDirectory(fontsDir, { signal: params.signal }).catch(() => {});
    const existingFonts = new Set(
      (await params.adapter.list(fontsDir, params.signal).catch(() => [])).map((e) => e.name)
    );
    for (const font of params.snapshot.customFonts) {
      params.signal?.throwIfAborted();
      const targetName = `${font.id}.bin`;
      if (existingFonts.has(targetName)) continue;
      const fbytes = await params.readFontBytes(font.id);
      if (fbytes && fbytes.byteLength > 0 && fbytes.byteLength <= 128 * 1024 * 1024) {
        await params.adapter.writeImmutable(`${fontsDir}/${targetName}`, fbytes, {
          signal: params.signal,
        });
      }
    }
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const fileName = `snapshot-${stamp}.json`;
  const payload = encodeUtf8(JSON.stringify(params.snapshot));
  await params.adapter.writeImmutable(`${dir}/${fileName}`, payload, { signal: params.signal });

  return {
    id: stamp,
    fileName,
    createdAt: params.snapshot.createdAt,
    bookCount: params.snapshot.books.length,
    sizeBytes: payload.byteLength,
  };
}

export async function listFullBackups(
  adapter: RemoteSourceAdapter,
  backupDir: string,
  signal?: AbortSignal
): Promise<BackupIndexEntry[]> {
  const dir = safePath(backupDir || '/xlp-reader-backup');
  const entries = await adapter.list(dir, signal);
  return entries
    .filter(
      (e) =>
        e.kind === 'file' &&
        (/^(?:snapshot|xlp-backup)-.*\.json$/i.test(e.name))
    )
    .map((e) => {
      const isDesktop = /^xlp-backup-/i.test(e.name);
      return {
        id: e.name.replace(/^(?:snapshot|xlp-backup)-|\.json$/gi, ''),
        fileName: e.name,
        createdAt: String(
          e.mtime || e.name.replace(/^(?:snapshot|xlp-backup)-|\.json$/gi, '')
        ),
        bookCount: 0,
        sizeBytes: e.size || 0,
        sourceKind: (isDesktop ? 'desktop' : 'mobile') as 'desktop' | 'mobile',
      };
    })
    .sort((a, b) => b.id.localeCompare(a.id));
}

export async function inspectFullBackup(params: {
  adapter: RemoteSourceAdapter;
  backupDir: string;
  fileName: string;
  signal?: AbortSignal;
}): Promise<BackupSnapshotSummary> {
  const dir = safePath(params.backupDir || '/xlp-reader-backup');
  const raw = await params.adapter.read(`${dir}/${params.fileName}`, {
    signal: params.signal,
    limit: 32 * 1024 * 1024,
  });
  const parsed = JSON.parse(decodeUtf8(raw));
  const snapshot = normalizeBackupSnapshot(parsed);
  const isDesktop =
    /^xlp-backup-/i.test(params.fileName) ||
    String(snapshot.app || '').includes('xlp-universal-reader');
  return {
    fileName: params.fileName,
    createdAt: snapshot.createdAt || '',
    app: snapshot.app || (isDesktop ? '桌面扩展' : '移动端'),
    sourceKind: isDesktop ? 'desktop' : 'mobile',
    bookCount: Array.isArray(snapshot.books) ? snapshot.books.length : 0,
    bookmarkCount: Array.isArray(snapshot.bookmarks) ? snapshot.bookmarks.length : 0,
    annotationCount: Array.isArray(snapshot.annotations) ? snapshot.annotations.length : 0,
    sourceCount: Array.isArray(snapshot.sources) ? snapshot.sources.length : 0,
    providerCount: Array.isArray(snapshot.providers) ? snapshot.providers.length : 0,
    secretCount: snapshot.secrets ? Object.keys(snapshot.secrets).length : 0,
    cleaningRuleCount: Array.isArray(snapshot.cleaningConfig?.rules)
      ? snapshot.cleaningConfig!.rules.length
      : 0,
    fontCount: Array.isArray(snapshot.customFonts) ? snapshot.customFonts.length : 0,
  };
}

/**
 * Merge a restored backup snapshot into current local state without overwriting newer local reading progress.
 */
export function mergeRestoredSnapshot(
  local: {
    books: BookRecord[];
    bookmarks: BookmarkRecord[];
    annotations: AnnotationRecord[];
    presets: TypographyPreset[];
    sources: SourceProfile[];
    providers: ProviderProfile[];
    vocabulary?: VocabularyItem[];
  },
  remote: Partial<FullBackupSnapshot>
): {
  books: BookRecord[];
  bookmarks: BookmarkRecord[];
  annotations: AnnotationRecord[];
  presets: TypographyPreset[];
  sources: SourceProfile[];
  providers: ProviderProfile[];
  vocabulary: VocabularyItem[];
} {
  const bookMap = new Map<string, BookRecord>();
  for (const b of local.books) bookMap.set(b.id, b);
  for (const rb of remote.books || []) {
    const existing = bookMap.get(rb.id);
    if (!existing) {
      bookMap.set(rb.id, rb);
    } else {
      const localTs = existing.progress?.updatedAt || '';
      const remoteTs = rb.progress?.updatedAt || '';
      bookMap.set(rb.id, {
        ...rb,
        ...existing,
        progress: remoteTs > localTs ? rb.progress : existing.progress,
        tags: Array.from(new Set([...(existing.tags || []), ...(rb.tags || [])])).slice(0, 12),
        favorite: existing.favorite || rb.favorite,
      });
    }
  }

  const dedupeById = <T extends { id: string }>(a: T[], b: T[] | undefined): T[] => {
    const map = new Map<string, T>();
    for (const item of a) map.set(item.id, item);
    for (const item of b || []) {
      if (!map.has(item.id)) map.set(item.id, item);
    }
    return Array.from(map.values());
  };

  return {
    books: Array.from(bookMap.values()),
    bookmarks: dedupeById(local.bookmarks, remote.bookmarks),
    annotations: dedupeById(local.annotations, remote.annotations),
    presets: dedupeById(local.presets, remote.presets).slice(0, 5),
    sources: dedupeById(local.sources, remote.sources),
    providers: dedupeById(local.providers, remote.providers),
    vocabulary: dedupeById(local.vocabulary || [], remote.vocabulary),
  };
}

export async function restoreFullBackup(params: {
  adapter: RemoteSourceAdapter;
  backupDir: string;
  fileName: string;
  selection?: Partial<RestoreSelection>;
  writeBookBytes: (bookId: string, bytes: Uint8Array) => Promise<void>;
  hasBookBytes: (bookId: string) => Promise<boolean>;
  writeFontBytes?: (font: CustomFontRecord, bytes: Uint8Array) => Promise<void>;
  hasFontBytes?: (fontId: string) => Promise<boolean>;
  signal?: AbortSignal;
}): Promise<{ snapshot: FullBackupSnapshot; downloadedBooks: number; downloadedFonts: number }> {
  const dir = safePath(params.backupDir || '/xlp-reader-backup');
  const raw = await params.adapter.read(`${dir}/${params.fileName}`, {
    signal: params.signal,
    limit: 32 * 1024 * 1024,
  });
  const snapshot = normalizeBackupSnapshot(JSON.parse(decodeUtf8(raw)));
  let downloadedBooks = 0;
  let downloadedFonts = 0;

  const includeBooks = params.selection?.books !== false;
  if (includeBooks) {
    const booksDir = safePath(`${dir}/books`);
    for (const book of snapshot.books || []) {
      params.signal?.throwIfAborted();
      if (!ID_RE.test(book.id)) continue;
      if (await params.hasBookBytes(book.id)) continue;
      try {
        const bytes = await params.adapter.read(`${booksDir}/${book.id}.bin`, {
          signal: params.signal,
          limit: MAX_BOOK_BYTES,
        });
        if ((await sha256Hex(bytes)) === book.id) {
          await params.writeBookBytes(book.id, bytes);
          downloadedBooks++;
        }
      } catch {
        // Book binary may not be included in backup
      }
    }
  }

  const includeFonts = params.selection?.presets !== false;
  if (includeFonts && params.writeFontBytes && Array.isArray(snapshot.customFonts)) {
    const fontsDir = safePath(`${dir}/fonts`);
    for (const font of snapshot.customFonts) {
      params.signal?.throwIfAborted();
      if (!font?.id) continue;
      if (params.hasFontBytes && (await params.hasFontBytes(font.id))) continue;
      try {
        const bytes = await params.adapter.read(`${fontsDir}/${font.id}.bin`, {
          signal: params.signal,
          limit: 128 * 1024 * 1024,
        });
        if (bytes.byteLength > 0) {
          await params.writeFontBytes(font, bytes);
          downloadedFonts++;
        }
      } catch {
        // Font binary may not exist remotely
      }
    }
  }

  return { snapshot, downloadedBooks, downloadedFonts };
}

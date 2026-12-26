import type {
  BookRecord,
  HiddenRemoteDirRule,
  PrivacyConfig,
  ReadingHistoryItem,
} from '../types';

export const DEFAULT_PRIVACY_CONFIG: PrivacyConfig = {
  hideProtectedDirs: true,
  hiddenDirs: [],
};

/**
 * Normalize a remote directory or file path to always start with '/' and never end with '/' (unless root '/').
 */
export function normalizeRemotePath(input: string): string {
  const cleaned = String(input || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/');
  if (!cleaned || cleaned === '/') return '/';
  const withLead = cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
  return withLead.length > 1 && withLead.endsWith('/') ? withLead.slice(0, -1) : withLead;
}

/**
 * Check if a remote file or directory path matches or resides inside any hidden directory rule.
 */
export function isPathUnderHiddenDir(
  sourceId: string | undefined,
  repoId: string | undefined,
  targetPath: string | undefined,
  rules: HiddenRemoteDirRule[]
): boolean {
  if (!sourceId || !targetPath || !rules.length) return false;
  const normTarget = normalizeRemotePath(targetPath);

  for (const rule of rules) {
    if (rule.sourceId !== sourceId) continue;
    // If rule specifies a Seafile repoId, require matching repoId (or if target has no repoId, still match if rule has none)
    if (rule.repoId && repoId && rule.repoId !== repoId) continue;
    if (rule.repoId && !repoId) {
      // Older BookRecord.sourceRef before v1.6.0 may not have repoId saved; still match by sourceId + path prefix to ensure zero-trace protection.
    }
    const normRule = normalizeRemotePath(rule.dirPath);
    if (normRule === '/') return true;
    if (normTarget === normRule || normTarget.startsWith(`${normRule}/`)) {
      return true;
    }
  }
  return false;
}

/**
 * Check if a remote directory entry should be hidden from browse views.
 */
export function isRemoteEntryHidden(
  sourceId: string,
  repoId: string | undefined,
  entryPath: string,
  privacyConfig: PrivacyConfig
): boolean {
  if (!privacyConfig.hideProtectedDirs) return false;
  return isPathUnderHiddenDir(sourceId, repoId, entryPath, privacyConfig.hiddenDirs);
}

/**
 * Check if a book in the library belongs to any hidden remote directory.
 */
export function isBookHidden(
  book: Pick<BookRecord, 'hidden' | 'sourceRef' | 'cloudOffload'> | null | undefined,
  privacyConfig: PrivacyConfig
): boolean {
  if (!book || !privacyConfig.hideProtectedDirs) {
    return false;
  }
  if (book.hidden) return true;
  if (!privacyConfig.hiddenDirs.length) {
    return false;
  }
  if (
    book.sourceRef &&
    (book.sourceRef.sourceType === 'seafile' || book.sourceRef.sourceType === 'webdav') &&
    isPathUnderHiddenDir(
      book.sourceRef.sourceId,
      book.sourceRef.repoId,
      book.sourceRef.path,
      privacyConfig.hiddenDirs
    )
  ) {
    return true;
  }
  if (
    book.cloudOffload &&
    isPathUnderHiddenDir(
      book.cloudOffload.sourceId,
      book.cloudOffload.repoId,
      book.cloudOffload.remotePath,
      privacyConfig.hiddenDirs
    )
  ) {
    return true;
  }
  return false;
}

/**
 * Check if a reading history item should be hidden.
 */
export function isHistoryItemHidden(
  item: ReadingHistoryItem,
  booksById: Map<string, BookRecord>,
  privacyConfig: PrivacyConfig
): boolean {
  if (!privacyConfig.hideProtectedDirs || !privacyConfig.hiddenDirs.length) return false;
  if (
    item.sourceRef &&
    (item.sourceRef.sourceType === 'seafile' || item.sourceRef.sourceType === 'webdav') &&
    isPathUnderHiddenDir(
      item.sourceRef.sourceId,
      item.sourceRef.repoId,
      item.sourceRef.path,
      privacyConfig.hiddenDirs
    )
  ) {
    return true;
  }
  if (item.bookId) {
    const book = booksById.get(item.bookId);
    if (book && isBookHidden(book, privacyConfig)) return true;
  }
  return false;
}

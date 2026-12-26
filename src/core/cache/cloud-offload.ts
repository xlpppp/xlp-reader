import {
  deleteBinaryFile,
  listBinaryFiles,
  readBinaryFile,
  writeBinaryFile,
} from '../platform/bridge';
import { createRemoteAdapter } from '../sources/remote-sources';
import { normalizeRemotePath } from '../privacy/hidden-dirs';
import type { BookRecord, CloudOffloadRef, SourceProfile } from '../types';

export interface OffloadProgress {
  phase: 'preparing' | 'books' | 'audio' | 'done';
  current: number;
  total: number;
  currentLabel: string;
}

export interface OffloadSummary {
  booksMoved: number;
  audioMoved: number;
  skipped: number;
  failed: number;
  freedBytes: number;
  lastError?: string;
  bookUpdates: Record<string, CloudOffloadRef>;
  audioUpdates: Record<string, CloudOffloadRef>;
}

async function ensureRemoteSubdir(
  adapter: ReturnType<typeof createRemoteAdapter>,
  dirPath: string
): Promise<void> {
  const norm = normalizeRemotePath(dirPath);
  if (norm === '/') return;
  const parts = norm.split('/').filter(Boolean);
  let cur = '';
  for (const part of parts) {
    const parent = cur || '/';
    cur += `/${part}`;
    let exists = false;
    try {
      const entries = await adapter.list(parent);
      exists = entries.some((e) => e.kind === 'directory' && e.name === part);
    } catch {
      exists = false;
    }
    if (!exists) {
      try {
        await adapter.createDirectory(cur);
      } catch {
        // Directory may already exist on WebDAV (405/409)
      }
    }
  }
}

/**
 * Offload local cached books and/or TTS audio files to a Seafile or WebDAV remote source,
 * deleting local copies only after confirming upload success.
 */
export async function offloadLocalCacheToRemote(opts: {
  source: SourceProfile;
  secret: string;
  repoId?: string;
  targetDir: string;
  includeBooks: boolean;
  includeAudio: boolean;
  books: BookRecord[];
  onProgress?: (p: OffloadProgress) => void;
}): Promise<OffloadSummary> {
  const { source, secret, repoId, targetDir, includeBooks, includeAudio, books, onProgress } = opts;
  if (source.type !== 'seafile' && source.type !== 'webdav') {
    throw new Error('仅支持转移至 Seafile 或 WebDAV 远程源');
  }

  const adapter = createRemoteAdapter(source, secret, undefined, repoId);
  const baseDir = normalizeRemotePath(targetDir || '/xlp-reader-cache');
  const booksDir = baseDir === '/' ? '/books' : `${baseDir}/books`;
  const audioDir = baseDir === '/' ? '/audio' : `${baseDir}/audio`;

  onProgress?.({ phase: 'preparing', current: 0, total: 1, currentLabel: '准备远程目录...' });
  await ensureRemoteSubdir(adapter, baseDir);
  if (includeBooks) await ensureRemoteSubdir(adapter, booksDir);
  if (includeAudio) await ensureRemoteSubdir(adapter, audioDir);

  const bookFiles = includeBooks ? await listBinaryFiles('books') : [];
  const audioFiles = includeAudio ? await listBinaryFiles('audio') : [];
  const total = bookFiles.length + audioFiles.length;
  let processed = 0;

  const bookMap = new Map(books.map((b) => [b.id, b]));
  const summary: OffloadSummary = {
    booksMoved: 0,
    audioMoved: 0,
    skipped: 0,
    failed: 0,
    freedBytes: 0,
    bookUpdates: {},
    audioUpdates: {},
  };

  for (const file of bookFiles) {
    processed++;
    const bookId = file.name.replace(/\.bin$/i, '');
    const book = bookMap.get(bookId);
    onProgress?.({
      phase: 'books',
      current: processed,
      total: Math.max(1, total),
      currentLabel: book?.title || file.name,
    });

    try {
      const bytes = await readBinaryFile(file.relPath);
      if (!bytes || !bytes.byteLength) {
        summary.skipped++;
        continue;
      }
      const remotePath = `${booksDir}/${file.name}`;
      await adapter.writeImmutable(remotePath, bytes);
      // writeImmutable resolves on fresh write or conflict:true (already exists with same SHA-256)
      await deleteBinaryFile(file.relPath);
      summary.booksMoved++;
      summary.freedBytes += bytes.byteLength;
      summary.bookUpdates[bookId] = {
        sourceId: source.id,
        sourceType: source.type,
        repoId: source.type === 'seafile' ? repoId || source.repoId : undefined,
        remotePath,
        offloadedAt: new Date().toISOString(),
        size: bytes.byteLength,
      };
    } catch (err) {
      summary.failed++;
      summary.lastError = err instanceof Error ? err.message : String(err);
    }
  }

  for (const file of audioFiles) {
    processed++;
    const cacheKey = file.name.replace(/\.bin$/i, '');
    onProgress?.({
      phase: 'audio',
      current: processed,
      total: Math.max(1, total),
      currentLabel: `听书缓存 ${cacheKey.slice(0, 8)}`,
    });

    try {
      const bytes = await readBinaryFile(file.relPath);
      if (!bytes || !bytes.byteLength) {
        summary.skipped++;
        continue;
      }
      const remotePath = `${audioDir}/${file.name}`;
      await adapter.writeImmutable(remotePath, bytes);
      await deleteBinaryFile(file.relPath);
      summary.audioMoved++;
      summary.freedBytes += bytes.byteLength;
      summary.audioUpdates[cacheKey] = {
        sourceId: source.id,
        sourceType: source.type,
        repoId: source.type === 'seafile' ? repoId || source.repoId : undefined,
        remotePath,
        offloadedAt: new Date().toISOString(),
        size: bytes.byteLength,
      };
    } catch (err) {
      summary.failed++;
      summary.lastError = err instanceof Error ? err.message : String(err);
    }
  }

  onProgress?.({ phase: 'done', current: total, total: Math.max(1, total), currentLabel: '转移完成' });
  return summary;
}

/**
 * Fetch an offloaded binary (book or audio) from its remote Seafile/WebDAV source
 * and optionally re-cache it locally for smooth reading/playback.
 */
export async function fetchOffloadedBinary(opts: {
  ref: CloudOffloadRef;
  source: SourceProfile;
  secret: string;
  localRelPath?: string;
}): Promise<Uint8Array> {
  const { ref, source, secret, localRelPath } = opts;
  // Always pass explicit repoId for Seafile so createRemoteAdapter uses repo root '/'
  // instead of prepending source.rootPath a second time onto ref.remotePath.
  const effectiveRepoId =
    source.type === 'seafile' ? ref.repoId || source.repoId || '' : undefined;
  const adapter = createRemoteAdapter(source, secret, undefined, effectiveRepoId || undefined);
  const bytes = await adapter.read(ref.remotePath);
  if (localRelPath) {
    try {
      await writeBinaryFile(localRelPath, bytes);
    } catch {
      // ignore cache write failure; still return bytes
    }
  }
  return bytes;
}

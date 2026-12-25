import { encodeUtf8, httpsUrl, safePath } from '../crypto';
import { nativeFetch, type FetcherFn } from '../platform/bridge';
import type { RemoteSourceAdapter } from './remote-sources';

export type ReaderProtocolVersion = 'auto' | 'v3' | 'pro';

export interface ReaderSourceInfo {
  bookSourceUrl: string;
  bookSourceName: string;
  bookSourceGroup?: string;
  enabled: boolean;
}

export interface ReaderSearchBook {
  sourceId?: string;
  sourceName?: string;
  name: string;
  author: string;
  bookUrl: string;
  origin: string;
  originName: string;
  coverUrl?: string;
  intro?: string;
  latestChapterTitle?: string;
  kind?: string;
}

export interface ReaderChapterItem {
  index: number;
  title: string;
  url: string;
}

const LOCAL_SOURCE_RE = /(?:本地|local|loc_book|127\.0\.0\.1|localhost|192\.168\.|10\.\d+\.|172\.(?:1[6-9]|2\d|3[01])\.)/i;

/**
 * Priority tier for Reader book sources & search results:
 *   0 = 本地怡心湖 / 怡心湖 (highest priority)
 *   1 = Other local book sources (本地 / local / LAN)
 *   2 = Other remote/online book sources
 */
export function readerSourcePriority(name?: string, group?: string, url?: string): 0 | 1 | 2 {
  const combined = `${name || ''} ${group || ''} ${url || ''}`;
  if (/怡心湖/.test(combined)) return 0;
  if (LOCAL_SOURCE_RE.test(combined)) return 1;
  return 2;
}

export function isLocalReaderSource(src: Pick<ReaderSourceInfo, 'bookSourceName' | 'bookSourceGroup' | 'bookSourceUrl'>): boolean {
  return readerSourcePriority(src.bookSourceName, src.bookSourceGroup, src.bookSourceUrl) <= 1;
}

export function sortReaderSources(sources: ReaderSourceInfo[]): ReaderSourceInfo[] {
  return sources
    .map((s, idx) => ({ s, idx, p: readerSourcePriority(s.bookSourceName, s.bookSourceGroup, s.bookSourceUrl) }))
    .sort((a, b) => {
      if (a.p !== b.p) return a.p - b.p;
      if (a.s.enabled !== b.s.enabled) return a.s.enabled ? -1 : 1;
      return a.idx - b.idx;
    })
    .map((x) => x.s);
}

export function sortReaderSearchResults(results: ReaderSearchBook[]): ReaderSearchBook[] {
  return results
    .map((r, idx) => ({ r, idx, p: readerSourcePriority(r.originName, r.sourceName, r.origin) }))
    .sort((a, b) => (a.p !== b.p ? a.p - b.p : a.idx - b.idx))
    .map((x) => x.r);
}

/**
 * Adapter for hectorqin/reader book-source APIs supporting BOTH:
 * - Legacy v3.x (e.g. v3.2.14-05250935): /reader3/* endpoints with accessToken / login / secureKey
 * - Modern Pro 1.2.0+: /api/v1/* RESTful endpoints with Bearer accessToken
 *
 * Strictly scoped to book-source capabilities (sources, search, chapters, content).
 * Never modifies remote Reader shelf or progress.
 */
export class ReaderBookSourceClient {
  private readonly base: URL;
  private resolvedVersion: 'v3' | 'pro' | null;
  private token: string;
  private readonly fetcher: FetcherFn;

  constructor(opts: {
    baseUrl: string;
    version?: ReaderProtocolVersion;
    accessToken?: string;
    fetcher?: FetcherFn;
  }) {
    this.base = httpsUrl(opts.baseUrl, { allowLocalHttp: true });
    this.resolvedVersion = opts.version === 'v3' || opts.version === 'pro' ? opts.version : null;
    this.token = (opts.accessToken || '').trim();
    this.fetcher = opts.fetcher || nativeFetch;
  }

  private url(path: string, query?: Record<string, string | number | undefined>): string {
    const root = this.base.href.replace(/\/$/, '');
    const u = new URL(root + (path.startsWith('/') ? path : '/' + path));
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== '') u.searchParams.set(k, String(v));
      }
    }
    return u.href;
  }

  private authHeaders(extra: Record<string, string> = {}): Record<string, string> {
    return {
      Accept: 'application/json',
      ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
      ...extra,
    };
  }

  async detectVersion(signal?: AbortSignal): Promise<'v3' | 'pro'> {
    if (this.resolvedVersion) return this.resolvedVersion;
    // Probe Pro 1.2+ health / instance endpoint first
    try {
      const res = await this.fetcher(this.url('/api/v1/health'), {
        headers: { Accept: 'application/json' },
        signal,
      });
      if (res.ok) {
        this.resolvedVersion = 'pro';
        return 'pro';
      }
    } catch {
      // fall through
    }
    try {
      const res = await this.fetcher(this.url('/instance'), {
        headers: { Accept: 'application/json' },
        signal,
      });
      if (res.ok) {
        this.resolvedVersion = 'pro';
        return 'pro';
      }
    } catch {
      // fall through
    }
    this.resolvedVersion = 'v3';
    return 'v3';
  }

  /**
   * Login with username + password (and optional v3 admin/secureKey) to obtain accessToken.
   */
  async login(params: {
    username?: string;
    password: string;
    secureKey?: string;
    signal?: AbortSignal;
  }): Promise<{ accessToken: string; version: 'v3' | 'pro' }> {
    const ver = await this.detectVersion(params.signal);
    if (ver === 'pro') {
      const endpoints = ['/api/v1/auth/login', '/auth/login'];
      let lastErr = 'Pro 登录失败';
      for (const ep of endpoints) {
        try {
          const res = await this.fetcher(this.url(ep), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({
              username: (params.username || '').trim(),
              password: params.password,
            }),
            signal: params.signal,
          });
          if (!res.ok) {
            lastErr = `Pro 登录失败 (HTTP ${res.status})`;
            continue;
          }
          const json = await res.json<Record<string, unknown>>();
          const data = (json?.data as Record<string, unknown>) || json;
          const tok = String(data?.accessToken || data?.token || '').trim();
          if (tok) {
            this.token = tok;
            return { accessToken: tok, version: 'pro' };
          }
        } catch (err) {
          lastErr = err instanceof Error ? err.message : String(err);
        }
      }
      throw new Error(lastErr);
    }

    // Legacy v3.x (v3.2.14): POST /reader3/login
    const res = await this.fetcher(this.url('/reader3/login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        username: (params.username || 'default').trim() || 'default',
        password: params.password,
        isLogin: true,
        ...(params.secureKey ? { secureKey: params.secureKey } : {}),
      }),
      signal: params.signal,
    });
    if (!res.ok) throw new Error(`Reader v3 登录失败 (HTTP ${res.status})`);
    const json = await res.json<Record<string, unknown>>();
    if (json?.isSuccess === false) {
      throw new Error(String(json.errorMsg || 'Reader v3 登录被拒绝'));
    }
    const data = (json?.data as Record<string, unknown>) || json;
    const tok = String(data?.accessToken || data?.token || '').trim();
    if (!tok) {
      throw new Error('登录成功但未返回 accessToken，请检查是否为免密单用户或手工填入 Token');
    }
    this.token = tok;
    return { accessToken: tok, version: 'v3' };
  }

  async getBookSources(signal?: AbortSignal): Promise<ReaderSourceInfo[]> {
    const ver = await this.detectVersion(signal);
    const endpoint =
      ver === 'pro'
        ? this.url('/api/v1/book-sources')
        : this.url('/reader3/getBookSources', { accessToken: this.token || undefined });
    const res = await this.fetcher(endpoint, { headers: this.authHeaders(), signal });
    if (!res.ok) throw new Error(`获取书源列表失败 (HTTP ${res.status})`);
    const json = await res.json<Record<string, unknown> | Array<Record<string, unknown>>>();
    const rows = Array.isArray(json)
      ? json
      : Array.isArray(json?.data)
        ? (json.data as Array<Record<string, unknown>>)
        : Array.isArray((json?.data as Record<string, unknown>)?.list)
          ? ((json.data as Record<string, unknown>).list as Array<Record<string, unknown>>)
          : [];
    return sortReaderSources(
      rows
        .filter((r) => r && typeof r === 'object')
        .map((r) => ({
          bookSourceUrl: String(r.bookSourceUrl || r.url || r.id || ''),
          bookSourceName: String(r.bookSourceName || r.name || r.bookSourceUrl || '未命名书源'),
          bookSourceGroup: r.bookSourceGroup ? String(r.bookSourceGroup) : undefined,
          enabled: r.enabled !== false,
        }))
        .filter((r) => Boolean(r.bookSourceUrl))
    );
  }

  async searchBooks(
    keyword: string,
    opts?: { bookSourceUrl?: string; page?: number; signal?: AbortSignal }
  ): Promise<ReaderSearchBook[]> {
    const q = keyword.trim();
    if (!q) return [];
    const ver = await this.detectVersion(opts?.signal);

    let res;
    if (ver === 'pro') {
      res = await this.fetcher(
        this.url('/api/v1/search', {
          key: q,
          keyword: q,
          bookSourceUrl: opts?.bookSourceUrl,
          page: opts?.page || 1,
        }),
        { headers: this.authHeaders(), signal: opts?.signal }
      );
    } else {
      // Reader v3: POST /reader3/searchBookMulti or GET /reader3/searchBook
      const targetPath = opts?.bookSourceUrl ? '/reader3/searchBook' : '/reader3/searchBookMulti';
      res = await this.fetcher(
        this.url(targetPath, {
          accessToken: this.token || undefined,
          key: q,
          ...(opts?.bookSourceUrl ? { bookSourceUrl: opts.bookSourceUrl } : {}),
          page: opts?.page || 1,
        }),
        {
          method: 'POST',
          headers: this.authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            key: q,
            page: opts?.page || 1,
            ...(opts?.bookSourceUrl ? { bookSourceUrl: opts.bookSourceUrl } : {}),
          }),
          signal: opts?.signal,
        }
      );
    }

    if (!res.ok) throw new Error(`搜索书籍失败 (HTTP ${res.status})`);
    const json = await res.json<Record<string, unknown> | Array<Record<string, unknown>>>();
    const rows = Array.isArray(json)
      ? json
      : Array.isArray(json?.data)
        ? (json.data as Array<Record<string, unknown>>)
        : Array.isArray((json?.data as Record<string, unknown>)?.list)
          ? ((json.data as Record<string, unknown>).list as Array<Record<string, unknown>>)
          : [];

    return sortReaderSearchResults(
      rows
        .filter((r) => r && typeof r === 'object' && (r.bookUrl || r.url))
        .map((r) => ({
          name: String(r.name || r.title || '未命名书籍'),
          author: String(r.author || ''),
          bookUrl: String(r.bookUrl || r.url || ''),
          origin: String(r.origin || r.bookSourceUrl || ''),
          originName: String(r.originName || r.bookSourceName || r.origin || ''),
          coverUrl: r.coverUrl ? String(r.coverUrl) : undefined,
          intro: r.intro ? String(r.intro) : undefined,
          latestChapterTitle: r.latestChapterTitle ? String(r.latestChapterTitle) : undefined,
          kind: r.kind ? String(r.kind) : undefined,
        }))
    );
  }

  /**
   * Two-stage prioritized search:
   *  1. Search local book sources first (with 本地怡心湖 ranked highest).
   *  2. Only fall back to other book sources when local sources yield 0 hits (or forceAllSources=true).
   */
  async searchBooksPrioritized(
    keyword: string,
    opts?: {
      bookSourceUrl?: string;
      sources?: ReaderSourceInfo[];
      forceAllSources?: boolean;
      page?: number;
      signal?: AbortSignal;
    }
  ): Promise<{ books: ReaderSearchBook[]; stage: 'single' | 'local' | 'all'; hasOtherSources: boolean }> {
    const q = keyword.trim();
    if (!q) return { books: [], stage: 'local', hasOtherSources: false };

    if (opts?.bookSourceUrl) {
      const books = await this.searchBooks(q, {
        bookSourceUrl: opts.bookSourceUrl,
        page: opts.page,
        signal: opts.signal,
      });
      return { books, stage: 'single', hasOtherSources: false };
    }

    const allSources = sortReaderSources(
      opts?.sources && opts.sources.length > 0
        ? opts.sources
        : await this.getBookSources(opts?.signal).catch(() => [])
    );
    const localSources = allSources.filter((s) => s.enabled && isLocalReaderSource(s));
    const otherSources = allSources.filter((s) => s.enabled && !isLocalReaderSource(s));

    if (!opts?.forceAllSources && localSources.length > 0) {
      const seen = new Set<string>();
      const localHits: ReaderSearchBook[] = [];
      const batches = await Promise.all(
        localSources.map((src) =>
          this.searchBooks(q, {
            bookSourceUrl: src.bookSourceUrl,
            page: opts?.page,
            signal: opts?.signal,
          }).catch(() => [])
        )
      );
      for (const batch of batches) {
        for (const item of batch) {
          const key = `${item.origin}::${item.bookUrl}`;
          if (!seen.has(key)) {
            seen.add(key);
            localHits.push(item);
          }
        }
      }
      if (localHits.length > 0) {
        return {
          books: sortReaderSearchResults(localHits),
          stage: 'local',
          hasOtherSources: otherSources.length > 0,
        };
      }
    }

    const allHits = await this.searchBooks(q, { page: opts?.page, signal: opts?.signal });
    return {
      books: sortReaderSearchResults(allHits),
      stage: 'all',
      hasOtherSources: false,
    };
  }

  async getChapterList(
    bookUrl: string,
    opts?: { bookSourceUrl?: string; signal?: AbortSignal }
  ): Promise<ReaderChapterItem[]> {
    const ver = await this.detectVersion(opts?.signal);
    const res =
      ver === 'pro'
        ? await this.fetcher(
            this.url('/api/v1/chapters', {
              url: bookUrl,
              bookUrl,
              bookSourceUrl: opts?.bookSourceUrl,
            }),
            { headers: this.authHeaders(), signal: opts?.signal }
          )
        : await this.fetcher(
            this.url('/reader3/getChapterList', {
              accessToken: this.token || undefined,
              url: bookUrl,
            }),
            {
              method: 'POST',
              headers: this.authHeaders({ 'Content-Type': 'application/json' }),
              body: JSON.stringify({
                url: bookUrl,
                ...(opts?.bookSourceUrl ? { bookSourceUrl: opts.bookSourceUrl } : {}),
              }),
              signal: opts?.signal,
            }
          );

    if (!res.ok) throw new Error(`获取章节目录失败 (HTTP ${res.status})`);
    const json = await res.json<Record<string, unknown> | Array<Record<string, unknown>>>();
    const rows = Array.isArray(json)
      ? json
      : Array.isArray(json?.data)
        ? (json.data as Array<Record<string, unknown>>)
        : [];
    return rows.map((r, idx) => ({
      index: typeof r.index === 'number' ? r.index : idx,
      title: String(r.title || r.name || `第 ${idx + 1} 章`),
      url: String(r.url || ''),
    }));
  }

  async getChapterContent(
    bookUrl: string,
    index: number,
    opts?: { chapterUrl?: string; bookSourceUrl?: string; signal?: AbortSignal }
  ): Promise<string> {
    const ver = await this.detectVersion(opts?.signal);
    const res =
      ver === 'pro'
        ? await this.fetcher(
            this.url('/api/v1/content', {
              url: bookUrl,
              bookUrl,
              index,
              chapterUrl: opts?.chapterUrl,
              bookSourceUrl: opts?.bookSourceUrl,
            }),
            { headers: this.authHeaders(), signal: opts?.signal }
          )
        : await this.fetcher(
            this.url('/reader3/getBookContent', {
              accessToken: this.token || undefined,
              url: bookUrl,
              index,
            }),
            {
              method: 'POST',
              headers: this.authHeaders({ 'Content-Type': 'application/json' }),
              body: JSON.stringify({
                url: bookUrl,
                index,
                ...(opts?.bookSourceUrl ? { bookSourceUrl: opts.bookSourceUrl } : {}),
              }),
              signal: opts?.signal,
            }
          );

    if (!res.ok) throw new Error(`获取章节正文失败 (HTTP ${res.status})`);
    const json = await res.json<Record<string, unknown> | string>();
    if (typeof json === 'string') return json;
    if (typeof json?.data === 'string') return json.data;
    const dataObj = json?.data as Record<string, unknown> | undefined;
    return String(dataObj?.content || dataObj?.text || json?.content || '');
  }
}

/**
 * Assemble cached/downloaded chapters into a clean standalone UTF-8 TXT book
 * ready for local download OR upload to Seafile / WebDAV.
 */
export function buildTxtFromChapters(
  meta: { title: string; author?: string; originName?: string },
  chapters: Array<{ title: string; content: string }>
): Uint8Array {
  const lines: string[] = [];
  lines.push(meta.title);
  if (meta.author) lines.push(`作者：${meta.author}`);
  if (meta.originName) lines.push(`来源：${meta.originName}`);
  lines.push('');
  for (const ch of chapters) {
    lines.push(ch.title);
    lines.push('');
    lines.push(ch.content.trim());
    lines.push('');
    lines.push('');
  }
  return encodeUtf8(lines.join('\n'));
}

/**
 * Batch cache a range of chapters (next N chapters OR full book) with progress & cancellation.
 */
export async function batchCacheReaderChapters(params: {
  client: ReaderBookSourceClient;
  bookUrl: string;
  bookSourceUrl?: string;
  chapters: ReaderChapterItem[];
  startIndex: number;
  count: number; // Infinity for full book
  existingMap?: Record<number, string>;
  onChapterCached?: (index: number, content: string) => void;
  onProgress?: (done: number, total: number, title: string) => void;
  signal?: AbortSignal;
}): Promise<Record<number, string>> {
  const out: Record<number, string> = { ...(params.existingMap || {}) };
  const end = Math.min(params.chapters.length, params.startIndex + params.count);
  const targets = params.chapters.slice(params.startIndex, end);
  let done = 0;

  for (const ch of targets) {
    params.signal?.throwIfAborted();
    if (!out[ch.index]) {
      const content = await params.client.getChapterContent(params.bookUrl, ch.index, {
        chapterUrl: ch.url,
        bookSourceUrl: params.bookSourceUrl,
        signal: params.signal,
      });
      out[ch.index] = content;
      params.onChapterCached?.(ch.index, content);
    }
    done++;
    params.onProgress?.(done, targets.length, ch.title);
  }
  return out;
}

/**
 * Upload an assembled book (.txt) directly to a configured Seafile or WebDAV directory.
 */
export async function uploadBookToRemoteSource(params: {
  adapter: RemoteSourceAdapter;
  directory: string;
  fileName: string;
  bytes: Uint8Array;
  signal?: AbortSignal;
}): Promise<{ path: string; conflict: boolean }> {
  const dir = safePath(params.directory || '/');
  const safeName = params.fileName.replace(/[\\/:*?"<>|]/g, '_').trim() || 'book.txt';
  if (dir !== '/') {
    await params.adapter.createDirectory(dir, { signal: params.signal }).catch(() => {});
  }
  const targetPath = safePath(`${dir}/${safeName}`);
  const res = await params.adapter.writeImmutable(targetPath, params.bytes, {
    signal: params.signal,
  });
  return { path: targetPath, conflict: res.conflict };
}

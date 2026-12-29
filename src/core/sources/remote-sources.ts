import { httpsUrl, safePath, strongEtag } from '../crypto';
import { nativeFetch, type FetcherFn, type HttpResponseLike } from '../platform/bridge';
import type { RemoteEntry, SeafileRepoInfo, SourceProfile } from '../types';

const MAX_DOC_BYTES = 128 * 1024 * 1024;

function rootUrl(value: string): URL {
  const u = httpsUrl(value, { allowLocalHttp: true });
  if (u.search || u.hash) {
    throw new Error('Server URL cannot include query or fragment');
  }
  return u;
}

function safeName(name: string): boolean {
  return (
    typeof name === 'string' &&
    name.length > 0 &&
    name.length < 1024 &&
    !/[\/\\\u0000-\u001f]/.test(name) &&
    name !== '.' &&
    name !== '..'
  );
}

function pathJoin(base: string, relative: string): string {
  return safePath(`${base}/${relative}`);
}

function encodedPath(p: string): string {
  return safePath(p)
    .split('/')
    .map(encodeURIComponent)
    .join('/');
}

async function boundedBytes(res: HttpResponseLike, limit = MAX_DOC_BYTES): Promise<Uint8Array> {
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status}${detail ? `: ${detail.slice(0, 160)}` : ''}`);
  }
  const buf = await res.arrayBuffer();
  if (buf.byteLength > limit) {
    throw new Error(`Response exceeds size limit (${limit} bytes)`);
  }
  return new Uint8Array(buf);
}

export async function fetchSeafileAuthToken(params: {
  baseUrl: string;
  username: string;
  password: string;
  fetcher?: FetcherFn;
  signal?: AbortSignal;
}): Promise<{ token: string }> {
  const base = rootUrl(params.baseUrl);
  const user = params.username.trim();
  const pass = params.password;
  if (!user || /[\r\n]/.test(user)) throw new Error('Invalid Seafile username');
  if (!pass || /[\r\n]/.test(pass)) throw new Error('Invalid Seafile password');

  const u = new URL(base.href.replace(/\/$/, '') + '/api2/auth-token/');
  const body = new URLSearchParams({ username: user, password: pass });
  const fetcher = params.fetcher || nativeFetch;
  const res = await fetcher(u.href, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body,
    signal: params.signal,
  });
  if (!res.ok) {
    throw new Error(`Seafile auth failed (HTTP ${res.status})`);
  }
  const data = await res.json<{ token?: string }>();
  if (!data?.token || typeof data.token !== 'string') {
    throw new Error('Invalid Seafile token response');
  }
  return { token: data.token.trim() };
}

/**
 * List all Seafile libraries (repos) accessible to the authenticated user.
 */
export async function fetchSeafileRepos(params: {
  baseUrl: string;
  token: string;
  fetcher?: FetcherFn;
  signal?: AbortSignal;
}): Promise<SeafileRepoInfo[]> {
  const base = rootUrl(params.baseUrl);
  const token = params.token.trim();
  if (!token || /[\r\n]/.test(token)) throw new Error('Invalid Seafile token');
  const u = new URL(base.href.replace(/\/$/, '') + '/api2/repos/');
  const fetcher = params.fetcher || nativeFetch;
  const res = await fetcher(u.href, {
    headers: {
      Authorization: `Token ${token}`,
      Accept: 'application/json',
    },
    signal: params.signal,
  });
  if (!res.ok) {
    throw new Error(`获取 Seafile 资料库列表失败 (HTTP ${res.status})`);
  }
  const rows = await res.json<Array<Record<string, unknown>>>();
  if (!Array.isArray(rows)) throw new Error('Invalid Seafile repos response');
  const seen = new Set<string>();
  const out: SeafileRepoInfo[] = [];
  for (const r of rows) {
    const id = String(r.id || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      name: String(r.name || id),
      size: Number(r.size || 0),
      encrypted: Boolean(r.encrypted),
      permission: String(r.permission || 'rw'),
      type: String(r.type || 'repo'),
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
}

export interface RemoteSourceAdapter {
  readonly type: 'seafile' | 'webdav';
  list(path?: string, signal?: AbortSignal): Promise<RemoteEntry[]>;
  read(path: string, opts?: { signal?: AbortSignal; limit?: number }): Promise<Uint8Array>;
  readVersioned?(
    path: string,
    opts?: { signal?: AbortSignal; limit?: number; version?: string | null }
  ): Promise<{ bytes: Uint8Array; version: string | null; verified: boolean }>;
  createDirectory(path: string, opts?: { signal?: AbortSignal }): Promise<{ created: boolean }>;
  writeImmutable(
    path: string,
    bytes: Uint8Array,
    opts?: { signal?: AbortSignal }
  ): Promise<{ conflict: boolean }>;
  writeConditional?(
    path: string,
    bytes: Uint8Array,
    opts: { etag?: string; create?: boolean; signal?: AbortSignal }
  ): Promise<{ conflict: boolean; etag?: string | null }>;
  deleteFile?(path: string, opts?: { signal?: AbortSignal }): Promise<{ deleted: boolean }>;
}

async function parseSeafileLink(res: HttpResponseLike): Promise<string> {
  const raw = (await res.text()).trim();
  if (!raw) throw new Error('Empty Seafile transfer link');
  if (raw.startsWith('"') && raw.endsWith('"')) {
    try {
      const parsed = JSON.parse(raw);
      if (typeof parsed === 'string') return parsed.trim();
    } catch {
      // fall through to raw URL check
    }
  }
  if (/^https?:\/\//i.test(raw)) return raw;
  throw new Error('Invalid Seafile transfer link');
}

export class SeafileSource implements RemoteSourceAdapter {
  readonly type = 'seafile' as const;
  private readonly base: URL;
  private readonly repoId: string;
  private readonly token: string;
  private readonly root: string;
  private readonly origins: Set<string>;
  private readonly fetcher: FetcherFn;

  constructor(opts: {
    baseUrl: string;
    repoId: string;
    token: string;
    rootPath?: string;
    fileOrigins?: string[];
    fetcher?: FetcherFn;
  }) {
    this.base = rootUrl(opts.baseUrl);
    if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(opts.repoId.trim())) {
      throw new Error('Invalid Seafile repository ID (UUID expected)');
    }
    if (!opts.token || /[\r\n]/.test(opts.token)) {
      throw new Error('Invalid Seafile token');
    }
    this.repoId = opts.repoId.trim();
    this.token = opts.token.trim();
    this.root = safePath(opts.rootPath || '/');
    this.origins = new Set([
      this.base.origin,
      ...(opts.fileOrigins || []).filter(Boolean).map((x) => rootUrl(x).origin),
    ]);
    this.fetcher = opts.fetcher || nativeFetch;
  }

  private async api(endpoint: string, p: string, signal?: AbortSignal): Promise<HttpResponseLike> {
    const joined = pathJoin(this.root, p);
    const u = new URL(this.base.href.replace(/\/$/, '') + `/api2/repos/${this.repoId}/${endpoint}/`);
    u.searchParams.set('p', endpoint === 'upload-link' && joined !== '/' ? `${joined}/` : joined);
    return this.fetcher(u.href, {
      headers: {
        Authorization: `Token ${this.token}`,
        Accept: 'application/json',
      },
      signal,
    });
  }

  async list(path = '/', signal?: AbortSignal): Promise<RemoteEntry[]> {
    const dir = safePath(path);
    const res = await this.api('dir', dir, signal);
    if (!res.ok) throw new Error(`Seafile list failed (HTTP ${res.status})`);
    const rows = await res.json<Array<{ name: string; type: string; size?: number; id?: string; mtime?: number }>>();
    if (!Array.isArray(rows)) throw new Error('Invalid Seafile directory response');
    return rows
      .filter((r) => safeName(r.name) && (r.type === 'file' || r.type === 'dir'))
      .map((r) => ({
        name: r.name,
        path: pathJoin(dir, r.name),
        kind: r.type === 'dir' ? 'directory' : 'file',
        size: r.size ?? null,
        version: r.id ?? null,
        mtime: r.mtime ?? null,
      }));
  }

  async createDirectory(path: string, { signal }: { signal?: AbortSignal } = {}): Promise<{ created: boolean }> {
    const dir = safePath(path);
    if (dir === '/') throw new Error('Invalid directory path');
    // Seafile's operation=mkdir silently auto-renames existing folders into "name (1)", "name (2)", ...
    // Always check parent directory listing first to prevent duplicate numbered folders.
    const split = dir.lastIndexOf('/');
    const parentDir = split > 0 ? dir.slice(0, split) : '/';
    const targetName = dir.slice(split + 1);
    try {
      const siblings = await this.list(parentDir, signal);
      if (siblings.some((entry) => entry.kind === 'directory' && entry.name === targetName)) {
        return { created: false };
      }
    } catch {
      // If parentDir cannot be listed yet, proceed to mkdir
    }

    const u = new URL(this.base.href.replace(/\/$/, '') + `/api2/repos/${this.repoId}/dir/`);
    u.searchParams.set('p', pathJoin(this.root, dir));
    const body = new URLSearchParams({ operation: 'mkdir' });
    const res = await this.fetcher(u.href, {
      method: 'POST',
      headers: {
        Authorization: `Token ${this.token}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body,
      signal,
    });
    if (res.status === 200 || res.status === 201) return { created: true };
    if (res.status === 409) return { created: false };
    throw new Error(`Seafile mkdir failed (HTTP ${res.status})`);
  }

  async read(path: string, { signal, limit = MAX_DOC_BYTES }: { signal?: AbortSignal; limit?: number } = {}): Promise<Uint8Array> {
    const p = safePath(path);
    const linkRes = await this.api('file', p, signal);
    if (!linkRes.ok) throw new Error(`Seafile file link failed (HTTP ${linkRes.status})`);
    const link = await parseSeafileLink(linkRes);
    const u = httpsUrl(link, { allowLocalHttp: true });
    if (!this.origins.has(u.origin)) {
      throw new Error(`Unapproved transfer origin: ${u.origin}`);
    }
    const res = await this.fetcher(u.href, { signal });
    return boundedBytes(res, limit);
  }

  async writeImmutable(
    path: string,
    bytes: Uint8Array,
    { signal }: { signal?: AbortSignal } = {}
  ): Promise<{ conflict: boolean }> {
    const p = safePath(path);
    const split = p.lastIndexOf('/');
    const dir = p.slice(0, split) || '/';
    const name = p.slice(split + 1);
    if (!safeName(name)) throw new Error('Invalid file name');

    // Guard against overwriting existing Seafile objects
    const probe = await this.api('file', p, signal);
    if (probe.status !== 404) {
      return { conflict: true };
    }

    const linkRes = await this.api('upload-link', dir, signal);
    if (!linkRes.ok) throw new Error(`Seafile upload-link failed (HTTP ${linkRes.status})`);
    const link = await parseSeafileLink(linkRes);
    const u = httpsUrl(link, { allowLocalHttp: true });
    if (!this.origins.has(u.origin)) throw new Error(`Unapproved upload origin: ${u.origin}`);
    u.searchParams.set('ret-json', '1');

    const form = new FormData();
    const parent = pathJoin(this.root, dir);
    form.set('parent_dir', parent === '/' ? parent : `${parent}/`);
    form.set('replace', '0');
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    form.set('file', new Blob([copy]), name);

    const uploadRes = await this.fetcher(u.href, {
      method: 'POST',
      body: form,
      signal,
    });
    if (!uploadRes.ok) throw new Error(`Seafile upload failed (HTTP ${uploadRes.status})`);
    const result = await uploadRes.json<Array<{ name?: string }>>();
    if (!Array.isArray(result) || !result[0]?.name) {
      throw new Error('Invalid Seafile upload response');
    }
    return { conflict: result[0].name !== name };
  }

  async deleteFile(
    path: string,
    { signal }: { signal?: AbortSignal } = {}
  ): Promise<{ deleted: boolean }> {
    const p = safePath(path);
    if (p === '/') throw new Error('Cannot delete repository root');
    const u = new URL(this.base.href.replace(/\/$/, '') + `/api2/repos/${this.repoId}/file/`);
    u.searchParams.set('p', pathJoin(this.root, p));
    const res = await this.fetcher(u.href, {
      method: 'DELETE',
      headers: {
        Authorization: `Token ${this.token}`,
        Accept: 'application/json',
      },
      signal,
    });
    if (res.status === 200 || res.status === 204) return { deleted: true };
    if (res.status === 404) return { deleted: false };
    throw new Error(`Seafile delete failed (HTTP ${res.status})`);
  }

  async createPublicDownloadLink(
    path: string,
    { signal }: { signal?: AbortSignal } = {}
  ): Promise<{ url: string; path: string }> {
    const p = safePath(path);
    const fullPath = pathJoin(this.root, p);
    const endpoint = new URL(this.base.href.replace(/\/$/, '') + '/api/v2.1/share-links/');
    const res = await this.fetcher(endpoint.href, {
      method: 'POST',
      headers: {
        Authorization: `Token ${this.token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        repo_id: this.repoId,
        path: fullPath,
        permissions: { can_edit: false, can_download: true },
      }),
      signal,
    });
    let link = '';
    if (res.ok) {
      const data = await res.json<{ link?: string; token?: string }>();
      link = String(data?.link || '').trim();
      if (!link && data?.token) {
        link = new URL(`/f/${encodeURIComponent(String(data.token))}/`, this.base).href;
      }
    } else if (res.status === 400) {
      const q = new URL(endpoint.href);
      q.searchParams.set('repo_id', this.repoId);
      q.searchParams.set('path', fullPath);
      const listRes = await this.fetcher(q.href, {
        headers: {
          Authorization: `Token ${this.token}`,
          Accept: 'application/json',
        },
        signal,
      });
      if (listRes.ok) {
        const rows = await listRes.json<Array<{ link?: string; token?: string }>>();
        const match = Array.isArray(rows) ? rows.find((r) => r?.link || r?.token) : null;
        if (match?.link) link = String(match.link).trim();
        else if (match?.token) {
          link = new URL(`/f/${encodeURIComponent(String(match.token))}/`, this.base).href;
        }
      }
    }
    if (!link) throw new Error(`Seafile 生成分享链接失败 (HTTP ${res.status})`);
    const u = httpsUrl(link, { allowLocalHttp: true });
    if (/^\/f\/[a-z0-9]+\/?$/i.test(u.pathname) && !u.searchParams.has('dl')) {
      u.searchParams.set('dl', '1');
    }
    return { url: u.href, path: fullPath };
  }
}

export async function uploadSeafilePublicAudio(params: {
  baseUrl: string;
  repoId: string;
  token: string;
  rootPath?: string;
  fileOrigins?: string[];
  dir?: string;
  fileName?: string;
  bytes: Uint8Array;
  fetcher?: FetcherFn;
  signal?: AbortSignal;
}): Promise<{ url: string; path: string }> {
  const src = new SeafileSource({
    baseUrl: params.baseUrl,
    repoId: params.repoId,
    token: params.token,
    rootPath: params.rootPath || '/',
    fileOrigins: params.fileOrigins || [],
    fetcher: params.fetcher,
  });
  const targetDir = safePath(params.dir || '/xlp-voice-samples');
  if (targetDir !== '/') {
    const folderName = targetDir.replace(/^\//, '');
    const rootEntries = await src.list('/', params.signal);
    if (!rootEntries.some((e) => e.kind === 'directory' && e.name.toLowerCase() === folderName.toLowerCase())) {
      await src.createDirectory(targetDir, { signal: params.signal });
    }
  }
  const cleanName =
    String(params.fileName || 'sample.wav')
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(0, 80) || 'sample.wav';
  const relPath = pathJoin(targetDir, cleanName);
  const uploaded = await src.writeImmutable(relPath, params.bytes, { signal: params.signal });
  if (uploaded?.conflict) throw new Error('Seafile 目标文件已存在，请重试');
  return src.createPublicDownloadLink(relPath, { signal: params.signal });
}

export class WebDavSource implements RemoteSourceAdapter {
  readonly type = 'webdav' as const;
  private readonly base: URL;
  private readonly auth: string | null;
  private readonly fetcher: FetcherFn;

  constructor(opts: {
    baseUrl: string;
    username?: string;
    password?: string;
    fetcher?: FetcherFn;
  }) {
    this.base = rootUrl(opts.baseUrl);
    if (!this.base.pathname.endsWith('/')) this.base.pathname += '/';
    const user = opts.username || '';
    const pass = opts.password || '';
    if (/[\r\n:]/.test(user) || /[\r\n]/.test(pass)) {
      throw new Error('Invalid WebDAV credentials');
    }
    this.auth =
      user || pass
        ? 'Basic ' + btoa(String.fromCharCode(...new TextEncoder().encode(`${user}:${pass}`)))
        : null;
    this.fetcher = opts.fetcher || nativeFetch;
  }

  private url(path: string): URL {
    return new URL(encodedPath(path).replace(/^\//, ''), this.base);
  }

  private async request(
    path: string,
    init: { method?: string; headers?: Record<string, string>; body?: BodyInit; signal?: AbortSignal } = {}
  ): Promise<HttpResponseLike> {
    return this.fetcher(this.url(path).href, {
      method: init.method || 'GET',
      headers: {
        ...(init.headers || {}),
        ...(this.auth ? { Authorization: this.auth } : {}),
      },
      body: init.body,
      signal: init.signal,
    });
  }

  async list(path = '/', signal?: AbortSignal): Promise<RemoteEntry[]> {
    const dir = safePath(path);
    const target = this.url(dir);
    if (!target.pathname.endsWith('/')) target.pathname += '/';

    const res = await this.fetcher(target.href, {
      method: 'PROPFIND',
      headers: {
        Depth: '1',
        'Content-Type': 'application/xml',
        ...(this.auth ? { Authorization: this.auth } : {}),
      },
      body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/><d:getetag/><d:getlastmodified/></d:prop></d:propfind>',
      signal,
    });
    const xml = new TextDecoder().decode(await boundedBytes(res, 8 * 1024 * 1024));
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) {
      throw new Error('Rejected unsafe WebDAV XML');
    }
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const all = (node: Document | Element, tag: string) =>
      Array.from(node.getElementsByTagNameNS('*', tag));
    if (all(doc, 'parsererror').length) throw new Error('Invalid WebDAV XML');

    const targetSegs = target.pathname
      .replace(/\/$/, '')
      .split('/')
      .filter(Boolean)
      .map((s) => decodeURIComponent(s));

    const rows: RemoteEntry[] = [];
    for (const r of all(doc, 'response')) {
      const href = all(r, 'href')[0]?.textContent;
      if (!href) continue;
      let u: URL;
      try {
        u = new URL(href, target);
      } catch {
        continue;
      }
      if (u.origin !== target.origin) continue;
      const segs = u.pathname
        .replace(/\/$/, '')
        .split('/')
        .filter(Boolean)
        .map((s) => {
          try {
            return decodeURIComponent(s);
          } catch {
            return s;
          }
        });
      if (segs.length !== targetSegs.length + 1) continue;
      if (!targetSegs.every((s, i) => segs[i] === s)) continue;

      const name = segs[targetSegs.length];
      if (!safeName(name)) continue;

      const propstat = all(r, 'propstat').find((ps) =>
        /\s200\s/.test(all(ps, 'status')[0]?.textContent || '')
      );
      if (!propstat) continue;
      const prop = all(propstat, 'prop')[0];
      if (!prop) continue;
      const val = (k: string) => all(prop, k)[0]?.textContent || null;
      rows.push({
        name,
        path: pathJoin(dir, name),
        kind: all(prop, 'collection').length ? 'directory' : 'file',
        size: val('getcontentlength') === null ? null : Number(val('getcontentlength')),
        version: val('getetag'),
        mtime: val('getlastmodified'),
      });
    }
    return rows;
  }

  async read(path: string, { signal, limit = MAX_DOC_BYTES }: { signal?: AbortSignal; limit?: number } = {}): Promise<Uint8Array> {
    const res = await this.request(path, { signal });
    return boundedBytes(res, limit);
  }

  async readVersioned(
    path: string,
    { signal, limit = MAX_DOC_BYTES, version }: { signal?: AbortSignal; limit?: number; version?: string | null } = {}
  ): Promise<{ bytes: Uint8Array; version: string | null; verified: boolean }> {
    const expected = strongEtag(version);
    const res = await this.request(path, {
      signal,
      headers: expected ? { 'If-Match': expected } : {},
    });
    const actual = strongEtag(res.headers.get('etag'));
    if (res.status === 412 || (res.ok && expected && actual && actual !== expected)) {
      throw new Error('REMOTE_VERSION_CHANGED');
    }
    const bytes = await boundedBytes(res, limit);
    return { bytes, version: actual, verified: !!actual };
  }

  async createDirectory(path: string, { signal }: { signal?: AbortSignal } = {}): Promise<{ created: boolean }> {
    const clean = safePath(path);
    if (clean === '/') throw new Error('Invalid collection path');
    const res = await this.request(clean, {
      method: 'MKCOL',
      headers: { 'If-None-Match': '*' },
      signal,
    });
    if (res.status === 201) return { created: true };
    if (res.status === 405 || res.status === 409 || res.status === 412) return { created: false };
    throw new Error(`WebDAV MKCOL failed (HTTP ${res.status})`);
  }

  async writeImmutable(
    path: string,
    bytes: Uint8Array,
    { signal }: { signal?: AbortSignal } = {}
  ): Promise<{ conflict: boolean }> {
    const res = await this.writeConditional(path, bytes, { create: true, signal });
    return { conflict: res.conflict };
  }

  async writeConditional(
    path: string,
    bytes: Uint8Array,
    { etag, create = false, signal }: { etag?: string; create?: boolean; signal?: AbortSignal }
  ): Promise<{ conflict: boolean; etag?: string | null }> {
    if (!create && !strongEtag(etag)) {
      throw new Error('Conditional WebDAV write requires strong ETag');
    }
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const res = await this.request(path, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/octet-stream',
        ...(create ? { 'If-None-Match': '*' } : { 'If-Match': etag! }),
      },
      body: copy,
      signal,
    });
    if (res.status === 409 || res.status === 412) {
      return { conflict: true };
    }
    if (create ? res.status !== 201 && res.status !== 204 : res.status !== 200 && res.status !== 204) {
      throw new Error(`WebDAV PUT failed (HTTP ${res.status})`);
    }
    return { conflict: false, etag: res.headers.get('etag') };
  }

  async deleteFile(
    path: string,
    { signal }: { signal?: AbortSignal } = {}
  ): Promise<{ deleted: boolean }> {
    const p = safePath(path);
    if (p === '/') throw new Error('Cannot delete WebDAV root');
    const res = await this.request(p, {
      method: 'DELETE',
      signal,
    });
    if (res.status === 200 || res.status === 204) return { deleted: true };
    if (res.status === 404) return { deleted: false };
    throw new Error(`WebDAV delete failed (HTTP ${res.status})`);
  }
}

export interface MemoNote {
  id: string;
  name: string;
  content: string;
  updatedAt: string;
}

export class MemosSource {
  private readonly base: URL;
  private readonly token: string;
  private readonly fetcher: FetcherFn;

  constructor(opts: { baseUrl: string; token: string; fetcher?: FetcherFn }) {
    this.base = rootUrl(opts.baseUrl);
    if (!opts.token || /[\r\n]/.test(opts.token)) throw new Error('Invalid Memos token');
    this.token = opts.token.trim();
    this.fetcher = opts.fetcher || nativeFetch;
  }

  async list(signal?: AbortSignal): Promise<MemoNote[]> {
    const headers = {
      Authorization: `Bearer ${this.token}`,
      Accept: 'application/json',
    };
    const root = this.base.href.replace(/\/$/, '');
    let res = await this.fetcher(`${root}/api/v1/memos?pageSize=50`, { headers, signal });
    if (res.status === 404) {
      res = await this.fetcher(`${root}/api/memos?limit=50`, { headers, signal });
    }
    if (!res.ok) throw new Error(`Memos list failed (HTTP ${res.status})`);
    const data = await res.json<{ memos?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>>();
    const list = Array.isArray(data) ? data : Array.isArray(data?.memos) ? data.memos : [];
    return list.map((m, idx) => ({
      id: String(m.name || m.uid || m.id || idx),
      name: String(m.content || '').split('\n')[0].replace(/^#+\s*/, '').slice(0, 60) || `Memo #${idx + 1}`,
      content: String(m.content || ''),
      updatedAt: String(m.updateTime || m.updatedTs || m.createTime || ''),
    }));
  }

  async createPrivateMemo(content: string, signal?: AbortSignal): Promise<void> {
    const root = this.base.href.replace(/\/$/, '');
    const res = await this.fetcher(`${root}/api/v1/memos`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ content, visibility: 'PRIVATE' }),
      signal,
    });
    if (!res.ok) throw new Error(`Create memo failed (HTTP ${res.status})`);
  }
}

export function createRemoteAdapter(
  profile: SourceProfile,
  secret: string,
  fetcher?: FetcherFn,
  repoIdOverride?: string
): RemoteSourceAdapter {
  if (profile.type === 'seafile') {
    return new SeafileSource({
      baseUrl: profile.baseUrl,
      repoId: repoIdOverride || profile.repoId || '',
      token: secret,
      rootPath: repoIdOverride ? '/' : profile.rootPath,
      fileOrigins: profile.fileOrigins,
      fetcher,
    });
  }
  if (profile.type === 'webdav') {
    return new WebDavSource({
      baseUrl: profile.baseUrl,
      username: profile.username,
      password: secret,
      fetcher,
    });
  }
  throw new Error(`Unsupported file source type for adapter: ${profile.type}`);
}

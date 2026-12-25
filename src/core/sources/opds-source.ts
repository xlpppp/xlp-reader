import { httpsUrl } from '../crypto';
import { nativeFetch, type FetcherFn } from '../platform/bridge';

export interface OpdsLink {
  href: string;
  rel: string;
  type: string;
  title?: string;
}

export interface OpdsEntry {
  id: string;
  title: string;
  author: string;
  summary: string;
  updated?: string;
  coverUrl?: string;
  navigationUrl?: string;
  downloads: Array<{ href: string; format: string; mimeType: string; title: string }>;
}

export interface OpdsFeed {
  title: string;
  url: string;
  entries: OpdsEntry[];
  nextPageUrl?: string;
  searchUrl?: string;
}

const MIME_TO_FORMAT: Record<string, string> = {
  'application/epub+zip': 'epub',
  'application/pdf': 'pdf',
  'text/plain': 'txt',
  'text/markdown': 'md',
  'application/x-mobipocket-ebook': 'mobi',
  'application/vnd.amazon.ebook': 'azw3',
  'application/x-cbz': 'cbz',
  'application/vnd.comicbook+zip': 'cbz',
};

export class OpdsSource {
  private readonly base: URL;
  private readonly auth: string | null;
  private readonly fetcher: FetcherFn;

  constructor(opts: {
    baseUrl: string;
    username?: string;
    password?: string;
    fetcher?: FetcherFn;
  }) {
    this.base = httpsUrl(opts.baseUrl, { allowLocalHttp: true });
    const u = opts.username || '';
    const p = opts.password || '';
    this.auth =
      u || p
        ? 'Basic ' + btoa(String.fromCharCode(...new TextEncoder().encode(`${u}:${p}`)))
        : null;
    this.fetcher = opts.fetcher || nativeFetch;
  }

  private headers(accept = 'application/atom+xml, application/xml, text/xml'): Record<string, string> {
    return {
      Accept: accept,
      ...(this.auth ? { Authorization: this.auth } : {}),
    };
  }

  async fetchFeed(feedUrl?: string, signal?: AbortSignal): Promise<OpdsFeed> {
    const target = feedUrl ? new URL(feedUrl, this.base) : this.base;
    if (target.origin !== this.base.origin) {
      throw new Error(`Rejected cross-origin OPDS feed: ${target.origin}`);
    }
    const res = await this.fetcher(target.href, { headers: this.headers(), signal });
    if (!res.ok) throw new Error(`OPDS 请求失败 (HTTP ${res.status})`);
    const xml = await res.text();
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) {
      throw new Error('Rejected unsafe OPDS XML');
    }
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length > 0) {
      throw new Error('无效的 OPDS Atom XML 格式');
    }

    const feedTitle = doc.getElementsByTagNameNS('*', 'title')[0]?.textContent?.trim() || 'OPDS 书库';
    const feedLinks = Array.from(doc.documentElement.children).filter(
      (el) => el.localName === 'link'
    );
    let nextPageUrl: string | undefined;
    let searchUrl: string | undefined;
    for (const l of feedLinks) {
      const rel = l.getAttribute('rel') || '';
      const href = l.getAttribute('href') || '';
      if (!href) continue;
      const resolved = new URL(href, target).href;
      if (rel === 'next') nextPageUrl = resolved;
      if (rel === 'search') searchUrl = resolved;
    }

    const entryNodes = Array.from(doc.getElementsByTagNameNS('*', 'entry'));
    const entries: OpdsEntry[] = entryNodes.map((node, idx) => {
      const textOf = (tag: string) =>
        node.getElementsByTagNameNS('*', tag)[0]?.textContent?.trim() || '';
      const id = textOf('id') || `opds-${idx}`;
      const title = textOf('title') || `未命名条目 #${idx + 1}`;
      const authorEl = node.getElementsByTagNameNS('*', 'author')[0];
      const author = authorEl?.getElementsByTagNameNS('*', 'name')[0]?.textContent?.trim() || '';
      const summary = textOf('summary') || textOf('content');
      const updated = textOf('updated');

      const links = Array.from(node.getElementsByTagNameNS('*', 'link'));
      let coverUrl: string | undefined;
      let navigationUrl: string | undefined;
      const downloads: OpdsEntry['downloads'] = [];

      for (const l of links) {
        const href = l.getAttribute('href') || '';
        const rel = (l.getAttribute('rel') || '').toLowerCase();
        const type = (l.getAttribute('type') || '').toLowerCase().split(';')[0].trim();
        const linkTitle = l.getAttribute('title') || '';
        if (!href) continue;
        let absHref: string;
        try {
          absHref = new URL(href, target).href;
        } catch {
          continue;
        }

        if (rel.includes('image') || rel.includes('thumbnail') || rel.includes('cover')) {
          if (!coverUrl) coverUrl = absHref;
        } else if (rel.includes('acquisition')) {
          const fmt = MIME_TO_FORMAT[type] || guessFormatFromHref(absHref);
          if (fmt) {
            downloads.push({
              href: absHref,
              format: fmt,
              mimeType: type || 'application/octet-stream',
              title: linkTitle || fmt.toUpperCase(),
            });
          }
        } else if (
          type.includes('application/atom+xml') ||
          rel === 'subsection' ||
          rel === 'start' ||
          rel.includes('opds-catalog')
        ) {
          if (!navigationUrl) navigationUrl = absHref;
        }
      }

      return { id, title, author, summary, updated, coverUrl, navigationUrl, downloads };
    });

    return { title: feedTitle, url: target.href, entries, nextPageUrl, searchUrl };
  }

  async downloadBook(href: string, signal?: AbortSignal): Promise<Uint8Array> {
    const target = new URL(href, this.base);
    if (target.origin !== this.base.origin) {
      throw new Error(`Rejected cross-origin download: ${target.origin}`);
    }
    const res = await this.fetcher(target.href, {
      headers: this.headers('*/*'),
      signal,
    });
    if (!res.ok) throw new Error(`下载书籍失败 (HTTP ${res.status})`);
    const buf = await res.arrayBuffer();
    if (buf.byteLength > 128 * 1024 * 1024) {
      throw new Error('文件超过 128 MiB 限制');
    }
    return new Uint8Array(buf);
  }
}

function guessFormatFromHref(href: string): string | null {
  const path = href.split('?')[0].toLowerCase();
  for (const ext of ['epub', 'pdf', 'txt', 'md', 'mobi', 'azw3', 'cbz']) {
    if (path.endsWith(`.${ext}`)) return ext;
  }
  return null;
}

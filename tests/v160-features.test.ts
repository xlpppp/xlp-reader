import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PRIVACY_CONFIG,
  isBookHidden,
  isHistoryItemHidden,
  isPathUnderHiddenDir,
  isRemoteEntryHidden,
  normalizeRemotePath,
} from '../src/core/privacy/hidden-dirs';
import { READER_THEMES } from '../src/i18n/themes';
import { extractFontDisplayName } from '../src/core/engines/font-name';
import { SeafileSource, WebDavSource } from '../src/core/sources/remote-sources';
import type { BookRecord, PrivacyConfig, ReadingHistoryItem } from '../src/core/types';

describe('v1.6.0 hidden remote directories (zero-trace privacy)', () => {
  const privacyHidden: PrivacyConfig = {
    hideProtectedDirs: true,
    hiddenDirs: [
      {
        id: 'h1',
        sourceId: 'src-seafile',
        sourceName: 'My Seafile',
        repoId: 'repo-1',
        dirPath: '/成人文学/',
        addedAt: '2026-12-26T00:00:00Z',
      },
      {
        id: 'h2',
        sourceId: 'src-webdav',
        sourceName: 'My WebDAV',
        dirPath: '/特殊课件',
        addedAt: '2026-12-26T00:00:00Z',
      },
    ],
  };

  it('defaults to hideProtectedDirs = true', () => {
    expect(DEFAULT_PRIVACY_CONFIG.hideProtectedDirs).toBe(true);
    expect(DEFAULT_PRIVACY_CONFIG.hiddenDirs).toEqual([]);
  });

  it('normalizes remote paths without trailing slashes', () => {
    expect(normalizeRemotePath('成人文学/')).toBe('/成人文学');
    expect(normalizeRemotePath('//a//b/')).toBe('/a/b');
    expect(normalizeRemotePath('/')).toBe('/');
  });

  it('matches exact hidden dir and nested subpaths, without matching sibling prefixes', () => {
    expect(
      isPathUnderHiddenDir('src-seafile', 'repo-1', '/成人文学', privacyHidden.hiddenDirs)
    ).toBe(true);
    expect(
      isPathUnderHiddenDir(
        'src-seafile',
        'repo-1',
        '/成人文学/子目录/book.epub',
        privacyHidden.hiddenDirs
      )
    ).toBe(true);
    expect(
      isPathUnderHiddenDir('src-seafile', 'repo-1', '/成人文学精选/book.epub', privacyHidden.hiddenDirs)
    ).toBe(false);
    expect(
      isPathUnderHiddenDir('src-seafile', 'repo-2', '/成人文学/book.epub', privacyHidden.hiddenDirs)
    ).toBe(false);
  });

  it('hides remote entries, books, and reading history when enabled and restores all when disabled', () => {
    const secretBook: BookRecord = {
      id: 'b1',
      fileName: 'course.pdf',
      title: 'Special Course',
      author: 'Author',
      format: 'pdf',
      size: 1024,
      addedAt: '2026-12-26T00:00:00Z',
      favorite: false,
      category: '',
      tags: [],
      sourceRef: {
        sourceId: 'src-webdav',
        sourceType: 'webdav',
        path: '/特殊课件/lesson1.pdf',
      },
      progress: { chapterIndex: 0, chapterFraction: 0, percent: 0.4, updatedAt: '2026-12-26T00:00:00Z' },
    };

    const normalBook: BookRecord = {
      ...secretBook,
      id: 'b2',
      title: 'Normal Book',
      sourceRef: {
        sourceId: 'src-webdav',
        sourceType: 'webdav',
        path: '/公开资料/normal.pdf',
      },
    };

    const historyItem: ReadingHistoryItem = {
      id: 'b1',
      bookId: 'b1',
      title: 'Special Course',
      author: 'Author',
      format: 'pdf',
      progressPercent: 40,
      chapterIndex: 0,
      lastReadAt: '2026-12-26T00:00:00Z',
      sourceRef: secretBook.sourceRef,
    };

    const booksById = new Map<string, BookRecord>([
      ['b1', secretBook],
      ['b2', normalBook],
    ]);

    expect(isRemoteEntryHidden('src-webdav', undefined, '/特殊课件/lesson1.pdf', privacyHidden)).toBe(true);
    expect(isBookHidden(secretBook, privacyHidden)).toBe(true);
    expect(isBookHidden(normalBook, privacyHidden)).toBe(false);
    expect(isHistoryItemHidden(historyItem, booksById, privacyHidden)).toBe(true);

    const privacyRevealed: PrivacyConfig = { ...privacyHidden, hideProtectedDirs: false };
    expect(isRemoteEntryHidden('src-webdav', undefined, '/特殊课件/lesson1.pdf', privacyRevealed)).toBe(false);
    expect(isBookHidden(secretBook, privacyRevealed)).toBe(false);
    expect(isHistoryItemHidden(historyItem, booksById, privacyRevealed)).toBe(false);
  });

  it('provides 12 reader themes including light and dark variants', () => {
    const themes = Object.values(READER_THEMES);
    expect(themes.length).toBe(12);
    expect(themes.filter((t) => !t.isDark).length).toBe(7);
    expect(themes.filter((t) => t.isDark).length).toBe(5);
  });

  it('skips Seafile mkdir when target directory already exists (prevents cache (1) duplicates)', async () => {
    let mkdirCalls = 0;
    const mockFetcher = async (url: string, init?: RequestInit) => {
      if ((init?.method || 'GET').toUpperCase() === 'POST') {
        mkdirCalls++;
        return {
          ok: true,
          status: 201,
          headers: new Headers(),
          arrayBuffer: async () => new ArrayBuffer(0),
          text: async () => 'created',
          json: async () => ({}),
        };
      }
      // GET parent directory listing containing existing "cache" dir
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        arrayBuffer: async () => new ArrayBuffer(0),
        text: async () => '[]',
        json: async () => [{ name: 'cache', type: 'dir', id: 'abc', mtime: 1 }],
      };
    };
    const sf = new SeafileSource({
      baseUrl: 'https://seafile.example.com',
      repoId: '11111111-2222-3333-4444-555555555555',
      token: 'tok',
      fetcher: mockFetcher as never,
    });
    const res = await sf.createDirectory('/Ebook/cache');
    expect(res.created).toBe(false);
    expect(mkdirCalls).toBe(0);
  });

  it('extracts Chinese font display name from SFNT name table', () => {
    // Build minimal valid TTF binary with a Windows Simplified Chinese (0x0804) Full Font Name (nameID=4)
    const zhName = '霞鹜文楷';
    const strBytes = new Uint8Array(zhName.length * 2);
    for (let i = 0; i < zhName.length; i++) {
      const c = zhName.charCodeAt(i);
      strBytes[i * 2] = (c >> 8) & 0xff;
      strBytes[i * 2 + 1] = c & 0xff;
    }
    const nameTableOffset = 28; // 12-byte offset table + 16-byte table record
    const nameTableLen = 6 + 12 + strBytes.length;
    const buf = new Uint8Array(nameTableOffset + nameTableLen);
    const view = new DataView(buf.buffer);
    view.setUint32(0, 0x00010000, false); // TrueType
    view.setUint16(4, 1, false); // numTables = 1
    view.setUint32(12, 0x6e616d65, false); // 'name'
    view.setUint32(20, nameTableOffset, false);
    view.setUint32(24, nameTableLen, false);
    // name table header
    view.setUint16(nameTableOffset + 0, 0, false);
    view.setUint16(nameTableOffset + 2, 1, false); // count = 1
    view.setUint16(nameTableOffset + 4, 6 + 12, false); // stringOffset
    // NameRecord: platform=3 (Windows), encoding=1, language=0x0804 (zh-CN), nameID=4
    const nr = nameTableOffset + 6;
    view.setUint16(nr + 0, 3, false);
    view.setUint16(nr + 2, 1, false);
    view.setUint16(nr + 4, 0x0804, false);
    view.setUint16(nr + 6, 4, false);
    view.setUint16(nr + 8, strBytes.length, false);
    view.setUint16(nr + 10, 0, false);
    buf.set(strBytes, nameTableOffset + 18);

    expect(extractFontDisplayName(buf, 'LXGWWenKai-Regular.ttf')).toBe('霞鹜文楷');
    expect(extractFontDisplayName(new Uint8Array([0x77, 0x4f, 0x46, 0x32]), 'MyFont.woff2')).toBe('MyFont');
  });

  it('supports Seafile and WebDAV deleteFile API for remote file removal', async () => {
    const calls: Array<{ url: string; method: string }> = [];
    const mockFetcher = async (url: string, init?: RequestInit) => {
      calls.push({ url, method: (init?.method || 'GET').toUpperCase() });
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        arrayBuffer: async () => new ArrayBuffer(0),
        text: async () => '"success"',
        json: async () => 'success',
      };
    };

    const sf = new SeafileSource({
      baseUrl: 'https://seafile.example.com',
      repoId: '11111111-2222-3333-4444-555555555555',
      token: 'tok',
      fetcher: mockFetcher as never,
    });
    const sfRes = await sf.deleteFile('/Ebook/test.epub');
    expect(sfRes.deleted).toBe(true);
    expect(calls[0].method).toBe('DELETE');
    expect(calls[0].url).toContain('/api2/repos/11111111-2222-3333-4444-555555555555/file/');

    const wd = new WebDavSource({
      baseUrl: 'https://dav.example.com/books/',
      username: 'u',
      password: 'p',
      fetcher: mockFetcher as never,
    });
    const wdRes = await wd.deleteFile('/novel/ch1.txt');
    expect(wdRes.deleted).toBe(true);
    expect(calls[1].method).toBe('DELETE');
    expect(calls[1].url).toBe('https://dav.example.com/books/novel/ch1.txt');
  });
});

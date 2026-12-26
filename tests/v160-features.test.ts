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
});

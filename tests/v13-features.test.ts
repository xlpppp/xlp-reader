import { describe, expect, it } from 'vitest';
import {
  applyCleaningToHtml,
  applyCleaningToText,
  applyTtsPronunciationRules,
  BUILTIN_AD_RULES,
  collapseExcessBlankLinesHtml,
  collapseExcessBlankLinesText,
  convertChineseScript,
  DEFAULT_CLEANING_CONFIG,
} from '../src/core/engines/content-cleaner';
import { BUILTIN_TXT_CHAPTER_PRESETS, parseTxtBook } from '../src/core/engines/book-parser';
import {
  exportBookNotesJson,
  exportBookNotesMarkdown,
  formatAnnotationForMemos,
  parseBookMetaFromFileName,
} from '../src/core/export/notes-export';
import { mergeRestoredSnapshot } from '../src/core/sync/sync-engine';
import { OpdsSource } from '../src/core/sources/opds-source';
import { detectBookFormat, encodeUtf8 } from '../src/core/crypto';

describe('Content Cleaner (A2) & TTS Pronunciation (B4)', () => {
  it('collapses 3 or more consecutive blank lines into exactly 2 while preserving 1 or 2', () => {
    const sample = '第一段\n\n第二段\n\n\n第三段\n\n\n\n第四段\n\n\n\n\n\n第五段';
    const result = collapseExcessBlankLinesText(sample);
    // 1 blank line -> 2 newlines; 2 blank lines -> 3 newlines; 3+ blank lines -> 3 newlines (2 blank lines)
    expect(result).toBe('第一段\n\n第二段\n\n\n第三段\n\n\n第四段\n\n\n第五段');
  });

  it('protects fenced code blocks in Markdown when collapsing blank lines', () => {
    const md = 'Intro\n\n\n\n```js\nconst a = 1;\n\n\n\nconst b = 2;\n```\n\n\n\nOutro';
    const result = collapseExcessBlankLinesText(md, { protectMarkdown: true });
    expect(result).toContain('const a = 1;\n\n\n\nconst b = 2;');
    expect(result.startsWith('Intro\n\n\n```js')).toBe(true);
    expect(result.endsWith('```\n\n\nOutro')).toBe(true);
  });

  it('collapses 3+ empty HTML paragraphs or <br> into 2', () => {
    const html = '<p>A</p><p></p><p>&nbsp;</p><p><br></p><p></p><p>B</p><br><br><br><br>';
    const cleaned = collapseExcessBlankLinesHtml(html);
    expect((cleaned.match(/class="blank-line"/g) || []).length).toBe(2);
    expect(cleaned.endsWith('<br><br>')).toBe(true);
  });

  it('filters built-in and custom ad rules safely and counts hits', () => {
    const text = [
      '正文第一句。',
      '本章未完，点击下一页继续阅读',
      '（求月票求推荐票！）',
      '自定义水印XYZ',
      '正文第二句。',
    ].join('\n');
    const cfg = {
      ...DEFAULT_CLEANING_CONFIG,
      enabled: true,
      rules: [
        ...BUILTIN_AD_RULES,
        {
          id: 'custom-1',
          name: '去水印',
          enabled: true,
          mode: 'text' as const,
          pattern: '自定义水印XYZ',
          replacement: '',
          scope: 'global' as const,
        },
      ],
    };
    const res = applyCleaningToText(text, cfg, { format: 'txt' });
    expect(res.hitCount).toBe(3);
    expect(res.text).toContain('正文第一句。');
    expect(res.text).toContain('正文第二句。');
    expect(res.text).not.toContain('本章未完');
    expect(res.text).not.toContain('求月票');
    expect(res.text).not.toContain('自定义水印XYZ');
  });

  it('converts Traditional <-> Simplified Chinese offline', () => {
    expect(convertChineseScript('閱讀筆記與系統設定', 't2s')).toBe('阅读笔记与系统设定');
    expect(convertChineseScript('阅读笔记与系统设定', 's2t')).toBe('閱讀筆記與系統設定');
  });

  it('cleans HTML text nodes without corrupting tags and applies TTS pronunciation rules', () => {
    const res = applyCleaningToHtml('<p>正文内容</p><p>本章未完，请点击下一页</p>', {
      ...DEFAULT_CLEANING_CONFIG,
      enabled: true,
    });
    expect(res.hitCount).toBe(1);
    expect(res.html).toContain('正文内容');
    expect(res.html).not.toContain('本章未完');

    const ttsText = applyTtsPronunciationRules('主角重塑了长乐宫的秘境', [
      { id: 'p1', pattern: '长乐', replacement: '常乐', enabled: true },
      { id: 'p2', pattern: '重塑', replacement: '崇塑', enabled: true },
    ]);
    expect(ttsText).toBe('主角崇塑了常乐宫的秘境');
  });
});

describe('Custom TXT Chapter Splitting (A3) & CBZ Format Detection (D1)', () => {
  it('supports custom numeric TXT chapter regex and preserves up to 2 blank lines', () => {
    const raw = '001 启程\n第一段\n\n\n\n\n第二段\n002 相遇\n第三段';
    const parsed = parseTxtBook('demo.txt', encodeUtf8(raw), {
      txtChapterRegex: BUILTIN_TXT_CHAPTER_PRESETS[1].pattern,
      cleaning: { ...DEFAULT_CLEANING_CONFIG, collapseBlankLines: true },
    });
    expect(parsed.chapters.length).toBe(2);
    expect(parsed.chapters[0].title).toBe('001 启程');
    expect(parsed.chapters[1].title).toBe('002 相遇');
    expect((parsed.chapters[0].html?.match(/class="blank-line"/g) || []).length).toBe(2);
  });

  it('detects .cbz comic format', () => {
    expect(detectBookFormat('Vol01.cbz')).toBe('cbz');
  });
});

describe('Notes Export & Memos Formatter (B1) & Filename Metadata Scraper (C3)', () => {
  it('exports Markdown/JSON and formats Memos payload', () => {
    const book = { id: 'a'.repeat(64), title: '三体', author: '刘慈欣', fileName: '三体.epub' };
    const an = {
      id: 'an1',
      bookId: book.id,
      chapterIndex: 2,
      chapterFraction: 0.4,
      quote: '给岁月以文明',
      note: '经典台词',
      color: 'amber' as const,
      createdAt: '2026-12-25T08:00:00Z',
      updatedAt: '2026-12-25T08:00:00Z',
    };
    const md = exportBookNotesMarkdown(book, [an], []);
    expect(md).toContain('# 三体');
    expect(md).toContain('> 给岁月以文明');
    expect(md).toContain('经典台词');

    const json = JSON.parse(exportBookNotesJson(book, [an], []));
    expect(json.annotations).toHaveLength(1);

    const memo = formatAnnotationForMemos(book, an);
    expect(memo).toContain('#读书笔记 #三体');
    expect(memo).toContain('> 给岁月以文明');
  });

  it('parses book title and author from common file names', () => {
    expect(parseBookMetaFromFileName('《三体》刘慈欣.epub')).toEqual({ title: '三体', author: '刘慈欣' });
    expect(parseBookMetaFromFileName('[东野圭吾] 白夜行.txt')).toEqual({ title: '白夜行', author: '东野圭吾' });
    expect(parseBookMetaFromFileName('人类简史（尤瓦尔·赫拉利）.pdf')).toEqual({
      title: '人类简史',
      author: '尤瓦尔·赫拉利',
    });
    expect(parseBookMetaFromFileName('Dune - Frank Herbert.epub')).toEqual({
      title: 'Dune',
      author: 'Frank Herbert',
    });
  });
});

describe('Merge Restore (C1) & OPDS Catalog Parser (C2)', () => {
  it('merges remote backup without overwriting newer local reading progress', () => {
    const id1 = '1'.repeat(64);
    const id2 = '2'.repeat(64);
    const merged = mergeRestoredSnapshot(
      {
        books: [
          {
            id: id1,
            fileName: 'a.epub',
            title: 'A',
            author: '',
            format: 'epub',
            size: 100,
            addedAt: '2026-12-01T00:00:00Z',
            favorite: false,
            category: '',
            tags: ['local'],
            progress: { chapterIndex: 5, chapterFraction: 0.5, percent: 0.5, updatedAt: '2026-12-25T10:00:00Z' },
          },
        ],
        bookmarks: [],
        annotations: [],
        presets: [],
        sources: [],
        providers: [],
      },
      {
        books: [
          {
            id: id1,
            fileName: 'a.epub',
            title: 'A',
            author: '',
            format: 'epub',
            size: 100,
            addedAt: '2026-12-01T00:00:00Z',
            favorite: true,
            category: '',
            tags: ['remote'],
            progress: { chapterIndex: 2, chapterFraction: 0.1, percent: 0.2, updatedAt: '2026-12-20T10:00:00Z' },
          },
          {
            id: id2,
            fileName: 'b.txt',
            title: 'B',
            author: '',
            format: 'txt',
            size: 200,
            addedAt: '2026-12-02T00:00:00Z',
            favorite: false,
            category: '',
            tags: [],
            progress: { chapterIndex: 0, chapterFraction: 0, percent: 0, updatedAt: '2026-12-02T00:00:00Z' },
          },
        ],
      }
    );
    expect(merged.books).toHaveLength(2);
    const b1 = merged.books.find((b) => b.id === id1)!;
    expect(b1.progress.chapterIndex).toBe(5); // kept newer local progress
    expect(b1.favorite).toBe(true); // merged favorite
    expect(b1.tags).toEqual(['local', 'remote']);
  });

  it('parses OPDS Atom XML feed entries and acquisition links', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom">
        <title>My Calibre</title>
        <entry>
          <id>urn:book:1</id>
          <title>The Pragmatic Programmer</title>
          <author><name>Andrew Hunt</name></author>
          <link rel="http://opds-spec.org/acquisition" type="application/epub+zip" href="/download/1.epub"/>
          <link rel="http://opds-spec.org/image/thumbnail" type="image/jpeg" href="/cover/1.jpg"/>
        </entry>
      </feed>`;
    const mockFetch = async () =>
      ({
        ok: true,
        status: 200,
        headers: new Headers(),
        text: async () => xml,
        json: async <T,>() => ({} as T),
        arrayBuffer: async () => new ArrayBuffer(0),
      });
    const opds = new OpdsSource({ baseUrl: 'https://books.example.com/opds', fetcher: mockFetch });
    const feed = await opds.fetchFeed();
    expect(feed.title).toBe('My Calibre');
    expect(feed.entries).toHaveLength(1);
    expect(feed.entries[0].title).toBe('The Pragmatic Programmer');
    expect(feed.entries[0].downloads[0]).toMatchObject({
      format: 'epub',
      href: 'https://books.example.com/download/1.epub',
    });
  });
});

import {
  fetchRuleSubscription,
  parseExternalCleaningRules,
} from '../src/core/engines/rule-subscriptions';

describe('Rule Subscriptions (Legado / Reader & Qianyue)', () => {
  it('auto-detects and parses Legado (阅读) replaceRule JSON', () => {
    const legadoJson = JSON.stringify([
      {
        id: 101,
        name: '去除章节末尾广告',
        group: '通用',
        pattern: '本章未完.*继续阅读',
        replacement: '',
        isEnabled: true,
        isRegex: true,
        scopeContent: true,
        scopeTitle: false,
      },
      {
        id: 102,
        name: '纯文本替换',
        pattern: '笔趣阁',
        replacement: '',
        isEnabled: true,
        isRegex: false,
      },
      {
        id: 103,
        name: '仅标题规则应跳过',
        pattern: '第.*章',
        replacement: '',
        scopeTitle: true,
        scopeContent: false,
      },
    ]);
    const bundle = parseExternalCleaningRules(legadoJson, { subscriptionId: 'sub1' });
    expect(bundle.detectedFormat).toBe('legado');
    expect(bundle.rules).toHaveLength(2);
    expect(bundle.skipped).toBe(1);
    expect(bundle.rules[0].mode).toBe('regex');
    expect(bundle.rules[1].mode).toBe('text');
    expect(bundle.rules[0].subscriptionId).toBe('sub1');
  });

  it('auto-detects and parses Qianyue (千阅) wrapped JSON rules', () => {
    const qianyueJson = JSON.stringify({
      rules: [
        {
          ruleName: '千阅去水印',
          find: '手机看小说请访问.*',
          replaceTo: '',
          useRegex: true,
          enable: true,
          category: '千阅精选',
        },
      ],
    });
    const bundle = parseExternalCleaningRules(qianyueJson);
    expect(bundle.detectedFormat).toBe('qianyue');
    expect(bundle.rules).toHaveLength(1);
    expect(bundle.rules[0].name).toBe('千阅去水印');
    expect(bundle.rules[0].group).toBe('千阅精选');
  });

  it('fetches remote rule subscription over HTTPS and respects disabled subscription toggle', async () => {
    const mockFetch = async () => ({
      ok: true,
      status: 200,
      headers: new Headers(),
      text: async () =>
        JSON.stringify([{ name: '远程广告', pattern: 'AD_TOKEN', replacement: '', isRegex: false }]),
      json: async <T,>() => ({} as T),
      arrayBuffer: async () => new ArrayBuffer(0),
    });
    const res = await fetchRuleSubscription(
      { id: 's1', name: '阅读订阅', url: 'https://rules.example.com/legado.json' },
      { fetcher: mockFetch }
    );
    expect(res.rules).toHaveLength(1);

    const enabledRes = applyCleaningToText('正文AD_TOKEN结束', {
      enabled: true,
      collapseBlankLines: false,
      scriptConversion: 'none',
      rules: res.rules,
      subscriptions: [{ id: 's1', name: '阅读订阅', url: 'https://rules.example.com/legado.json', format: 'legado', enabled: true, ruleCount: 1, updatedAt: '' }],
    });
    expect(enabledRes.text).toBe('正文结束');

    const disabledRes = applyCleaningToText('正文AD_TOKEN结束', {
      enabled: true,
      collapseBlankLines: false,
      scriptConversion: 'none',
      rules: res.rules,
      subscriptions: [{ id: 's1', name: '阅读订阅', url: 'https://rules.example.com/legado.json', format: 'legado', enabled: false, ruleCount: 1, updatedAt: '' }],
    });
    expect(disabledRes.text).toBe('正文AD_TOKEN结束');
  });
});

import { normalizeBackupSnapshot } from '../src/core/sync/sync-engine';

describe('Desktop-to-Mobile Backup Conversion (v1.3.3)', () => {
  it('converts desktop xlp-backup snapshot including sources, AI/TTS, secrets, rules, books & favorites', () => {
    const bookId = 'a'.repeat(64);
    const desktopRaw = {
      schema: 1,
      createdAt: '2026-12-25T10:00:00Z',
      version: '2.5.218',
      localStorage: {
        'xlp-local-source-profiles-v1': JSON.stringify([
          {
            id: 'src1',
            type: 'seafile',
            name: '家里书库',
            baseUrl: 'https://sf.example.com/',
            repoId: '11111111-1111-1111-1111-111111111111',
            rootPath: '/',
          },
        ]),
        'xlp-local-secrets-v1:source:src1': 'sf-token-xyz',
        'xlp-next:provider-profiles': JSON.stringify([
          {
            id: 'ai1',
            name: '百炼Qwen',
            protocol: 'dashscope',
            capability: 'chat',
            endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
            model: 'qwen-plus',
          },
          {
            id: 'tts1',
            name: 'MiniMax听书',
            protocol: 'dashscope',
            capability: 'speech',
            endpoint: 'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation',
            model: 'MiniMax/speech-2.8-turbo',
            voice: 'female-shaonv',
          },
        ]),
        'xlp-local-secrets-v1:provider:ai1': 'sk-demo-key',
        'xlp-local-secrets-v1:provider:tts1': 'sk-demo-key',
        'xlp-next:content-cleaning-v1': JSON.stringify({
          enabled: true,
          collapseBlankLines: true,
          scriptConversion: 't2s',
          rules: [{ id: 'r1', name: '去广告', enabled: true, mode: 'text', pattern: 'AD', replacement: '', scope: 'global' }],
        }),
        [`xlp-next:progress:${bookId}`]: JSON.stringify({ chapter: 3, fraction: 0.45 }),
        [`xlp-next:bookmarks:${bookId}`]: JSON.stringify([{ id: 'bm1', chapter: 3, fraction: 0.45, label: '第4章' }]),
        [`xlp-next:notes:${bookId}`]: JSON.stringify([{ id: 'n1', chapter: 3, fraction: 0.45, quote: '原文', note: '想法' }]),
      },
      books: [
        { id: bookId, name: '三体.epub', title: '三体', author: '刘慈欣', size: 12345, progress: 0.3, favorite: true },
      ],
    };

    const norm = normalizeBackupSnapshot(desktopRaw);
    expect(norm.sources).toHaveLength(1);
    expect(norm.secrets?.['source:src1']).toBe('sf-token-xyz');
    expect(norm.providers).toHaveLength(2);
    expect(norm.providers[0]).toMatchObject({ purpose: 'ai', protocol: 'dashscope' });
    expect(norm.providers[1]).toMatchObject({ purpose: 'tts', protocol: 'dashscope-minimax' });
    expect(norm.secrets?.['provider:ai1']).toBe('sk-demo-key');
    expect(norm.cleaningConfig?.enabled).toBe(true);
    expect(norm.cleaningConfig?.rules).toHaveLength(1);
    expect(norm.books).toHaveLength(1);
    expect(norm.books[0]).toMatchObject({ id: bookId, favorite: true, format: 'epub' });
    expect(norm.books[0].progress.chapterIndex).toBe(3);
    expect(norm.bookmarks).toHaveLength(1);
    expect(norm.annotations).toHaveLength(1);
  });
});

import {
  batchCacheReaderChapters,
  buildTxtFromChapters,
  ReaderBookSourceClient,
  uploadBookToRemoteSource,
} from '../src/core/sources/reader-book-source';

describe('hectorqin/reader Book Source Client (v3.2.14 & Pro 1.2.0)', () => {
  it('supports v3.x login, getBookSources, searchBooks, getChapterList, getChapterContent & batch cache', async () => {
    const mockFetch = async (url: string, init?: RequestInit) => {
      if (url.includes('/reader3/login')) {
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          text: async () => '',
          json: async <T,>() => ({ isSuccess: true, data: { accessToken: 'v3-tok-abc' } } as T),
          arrayBuffer: async () => new ArrayBuffer(0),
        };
      }
      if (url.includes('/reader3/getBookSources')) {
        expect(url).toContain('accessToken=v3-tok-abc');
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          text: async () => '',
          json: async <T,>() =>
            ({ data: [{ bookSourceUrl: 'https://src1.test', bookSourceName: '起点源', enabled: true }] } as T),
          arrayBuffer: async () => new ArrayBuffer(0),
        };
      }
      if (url.includes('/reader3/searchBookMulti')) {
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          text: async () => '',
          json: async <T,>() =>
            ({
              data: [
                {
                  name: '凡人修仙传',
                  author: '忘语',
                  bookUrl: 'https://src1.test/book/1',
                  origin: 'https://src1.test',
                  originName: '起点源',
                  latestChapterTitle: '大结局',
                },
              ],
            } as T),
          arrayBuffer: async () => new ArrayBuffer(0),
        };
      }
      if (url.includes('/reader3/getChapterList')) {
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          text: async () => '',
          json: async <T,>() =>
            ({
              data: [
                { index: 0, title: '第一章 山边小村', url: '/c/0' },
                { index: 1, title: '第二章 青牛镇', url: '/c/1' },
              ],
            } as T),
          arrayBuffer: async () => new ArrayBuffer(0),
        };
      }
      if (url.includes('/reader3/getBookContent')) {
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          text: async () => '',
          json: async <T,>() => ({ data: `第${Number(body.index) + 1}章正文内容` } as T),
          arrayBuffer: async () => new ArrayBuffer(0),
        };
      }
      return {
        ok: false,
        status: 404,
        headers: new Headers(),
        text: async () => '',
        json: async <T,>() => ({} as T),
        arrayBuffer: async () => new ArrayBuffer(0),
      };
    };

    const client = new ReaderBookSourceClient({
      baseUrl: 'https://reader-v3.example.com',
      version: 'v3',
      fetcher: mockFetch,
    });
    const login = await client.login({ username: 'admin', password: 'secret', secureKey: 'adm-key' });
    expect(login.accessToken).toBe('v3-tok-abc');
    expect(login.version).toBe('v3');

    const srcs = await client.getBookSources();
    expect(srcs).toHaveLength(1);
    const hits = await client.searchBooks('凡人');
    expect(hits[0].name).toBe('凡人修仙传');
    const chapters = await client.getChapterList(hits[0].bookUrl);
    expect(chapters).toHaveLength(2);

    const cached = await batchCacheReaderChapters({
      client,
      bookUrl: hits[0].bookUrl,
      chapters,
      startIndex: 0,
      count: 2,
    });
    expect(cached[0]).toBe('第1章正文内容');
    expect(cached[1]).toBe('第2章正文内容');

    const txtBytes = buildTxtFromChapters(
      { title: '凡人修仙传', author: '忘语', originName: '起点源' },
      chapters.map((c) => ({ title: c.title, content: cached[c.index] }))
    );
    const txt = new TextDecoder().decode(txtBytes);
    expect(txt).toContain('第一章 山边小村');
    expect(txt).toContain('第2章正文内容');

    let uploadedPath = '';
    const uploadRes = await uploadBookToRemoteSource({
      adapter: {
        type: 'webdav',
        list: async () => [],
        read: async () => new Uint8Array(),
        createDirectory: async () => ({ created: true }),
        writeImmutable: async (p) => {
          uploadedPath = p;
          return { conflict: false };
        },
      },
      directory: '/ebooks',
      fileName: '凡人修仙传.txt',
      bytes: txtBytes,
    });
    expect(uploadedPath).toBe('/ebooks/凡人修仙传.txt');
    expect(uploadRes.conflict).toBe(false);
  });

  it('auto-detects Pro 1.2.0 and sends Bearer Authorization header', async () => {
    let seenAuth = '';
    const mockFetch = async (url: string, init?: RequestInit) => {
      if (url.endsWith('/api/v1/health')) {
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          text: async () => '{"ok":true}',
          json: async <T,>() => ({ ok: true } as T),
          arrayBuffer: async () => new ArrayBuffer(0),
        };
      }
      if (url.endsWith('/api/v1/auth/login')) {
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          text: async () => '',
          json: async <T,>() => ({ accessToken: 'pro-jwt-999' } as T),
          arrayBuffer: async () => new ArrayBuffer(0),
        };
      }
      if (url.includes('/api/v1/book-sources')) {
        seenAuth = (init?.headers as Record<string, string>)?.Authorization || '';
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          text: async () => '',
          json: async <T,>() => ([{ url: 'https://s2.test', name: 'Pro书源' }] as T),
          arrayBuffer: async () => new ArrayBuffer(0),
        };
      }
      return {
        ok: false,
        status: 404,
        headers: new Headers(),
        text: async () => '',
        json: async <T,>() => ({} as T),
        arrayBuffer: async () => new ArrayBuffer(0),
      };
    };

    const client = new ReaderBookSourceClient({
      baseUrl: 'https://reader-pro.example.com',
      version: 'auto',
      fetcher: mockFetch,
    });
    const login = await client.login({ username: 'xlp', password: 'pw' });
    expect(login.version).toBe('pro');
    const list = await client.getBookSources();
    expect(list).toHaveLength(1);
    expect(seenAuth).toBe('Bearer pro-jwt-999');
  });
});


import {
  sortReaderSearchResults,
  sortReaderSources,
} from '../src/core/sources/reader-book-source';

describe('v1.4.2 Reader book source local-first & 本地怡心湖 priority', () => {
  it('ranks 本地怡心湖 first, other local sources second, remote sources last', () => {
    const sorted = sortReaderSources([
      { bookSourceUrl: 'https://remote.example', bookSourceName: '远程站点', enabled: true },
      { bookSourceUrl: 'http://192.168.1.2/books', bookSourceName: '本地书库', enabled: true },
      { bookSourceUrl: 'loc_book://yxh', bookSourceName: '本地怡心湖', enabled: true },
    ]);
    expect(sorted.map((s) => s.bookSourceName)).toEqual(['本地怡心湖', '本地书库', '远程站点']);

    const sortedHits = sortReaderSearchResults([
      { name: 'X', author: 'A', bookUrl: '3', origin: 'https://r', originName: '远程站点' },
      { name: 'X', author: 'A', bookUrl: '2', origin: 'local://1', originName: '本地书库' },
      { name: 'X', author: 'A', bookUrl: '1', origin: 'local://yxh', originName: '本地怡心湖' },
    ]);
    expect(sortedHits.map((h) => h.originName)).toEqual(['本地怡心湖', '本地书库', '远程站点']);
  });

  it('searches local sources first and falls back to other sources only when local returns empty', async () => {
    const calls: string[] = [];
    const mockFetch = async (url: string) => {
      calls.push(url);
      if (url.includes('getBookSources')) {
        return {
          ok: true,
          status: 200,
          headers: {},
          json: async () => ({
            data: [
              { bookSourceUrl: 'https://remote.example', bookSourceName: '远程站点', enabled: true },
              { bookSourceUrl: 'local://yxh', bookSourceName: '本地怡心湖', enabled: true },
            ],
          }),
          text: async () => '',
          arrayBuffer: async () => new ArrayBuffer(0),
        };
      }
      if (url.includes('searchBook?')) {
        return {
          ok: true,
          status: 200,
          headers: {},
          json: async () => ({ data: [] }),
          text: async () => '',
          arrayBuffer: async () => new ArrayBuffer(0),
        };
      }
      return {
        ok: true,
        status: 200,
        headers: {},
        json: async () => ({
          data: [{ name: '远程书', author: 'B', bookUrl: 'r1', origin: 'https://remote.example', originName: '远程站点' }],
        }),
        text: async () => '',
        arrayBuffer: async () => new ArrayBuffer(0),
      };
    };

    const client = new ReaderBookSourceClient({
      baseUrl: 'https://reader.example.com',
      version: 'v3',
      fetcher: mockFetch as any,
    });
    const res = await client.searchBooksPrioritized('冷门书');
    expect(res.stage).toBe('all');
    expect(res.books).toHaveLength(1);
    expect(res.books[0].originName).toBe('远程站点');
    expect(calls.some((u) => u.includes('searchBook?'))).toBe(true);
    expect(calls.some((u) => u.includes('searchBookMulti'))).toBe(true);
  });
});


import { SeafileSource } from '../src/core/sources/remote-sources';

describe('v1.4.4 Seafile iOS CapacitorHttp unwrapped link parsing', () => {
  it('accepts both JSON-quoted and plain unwrapped https:// Seafile download links', async () => {
    const sf = new SeafileSource({
      baseUrl: 'https://seaf.example.com',
      repoId: '60993371-6de8-4ac5-ba25-1d4b75977397',
      token: 'tok-123',
      fetcher: (async (url: string) => {
        if (url.includes('/api2/repos/')) {
          // Simulate iOS CapacitorHttp returning unwrapped URL string without quotes
          return {
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'application/json' }),
            text: async () => 'https://seaf.example.com/seafhttp/files/abc/xlp-backup.json',
            json: async () => { throw new SyntaxError('Unexpected identifier "https"'); },
            arrayBuffer: async () => new ArrayBuffer(0),
          };
        }
        const payload = new TextEncoder().encode('{"schema":1,"ok":true}');
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          text: async () => '{"schema":1,"ok":true}',
          json: (async () => ({ schema: 1, ok: true })) as any,
          arrayBuffer: async () => payload.buffer,
        };
      }) as any,
    });
    const bytes = await sf.read('/Ebook/xlp-backup.json');
    expect(new TextDecoder().decode(bytes)).toBe('{"schema":1,"ok":true}');
  });
});

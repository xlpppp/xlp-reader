import { describe, expect, it } from 'vitest';
import {
  detectBookFormat,
  encodeUtf8,
  hexToBytes,
  httpsUrl,
  safePath,
  sha256Hex,
  strongEtag,
} from '../src/core/crypto';
import {
  parseMarkdownBook,
  parseTxtBook,
  sanitizePublicationHtml,
} from '../src/core/engines/book-parser';
import {
  canonicalJson,
  compareClocks,
  projectPortableEntries,
  syncMetadataJournal,
} from '../src/core/sync/sync-engine';
import {
  splitTextIntoSpeechSegments,
  synthesizeSpeech,
} from '../src/core/ai-tts/providers';
import {
  fetchSeafileRepos,
  type RemoteSourceAdapter,
} from '../src/core/sources/remote-sources';
import type { BookRecord, RemoteEntry } from '../src/core/types';

function createMemoryRemote(): RemoteSourceAdapter & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();
  return {
    type: 'webdav',
    files,
    async list(path = '/'): Promise<RemoteEntry[]> {
      const prefix = safePath(path);
      const out: RemoteEntry[] = [];
      for (const [k, v] of files.entries()) {
        if (!k.startsWith(prefix === '/' ? '/' : `${prefix}/`)) continue;
        const rest = k.slice(prefix === '/' ? 1 : prefix.length + 1);
        if (rest.includes('/')) continue;
        out.push({
          name: rest,
          path: k,
          kind: 'file',
          size: v.byteLength,
          version: '"etag-1"',
          mtime: Date.now(),
        });
      }
      return out;
    },
    async read(path: string): Promise<Uint8Array> {
      const data = files.get(safePath(path));
      if (!data) throw new Error(`Not found: ${path}`);
      return data;
    },
    async createDirectory(): Promise<{ created: boolean }> {
      return { created: true };
    },
    async writeImmutable(path: string, bytes: Uint8Array): Promise<{ conflict: boolean }> {
      const p = safePath(path);
      if (files.has(p)) return { conflict: true };
      files.set(p, new Uint8Array(bytes));
      return { conflict: false };
    },
  };
}

describe('xlp-reader core crypto & validation', () => {
  it('computes consistent SHA-256 hex and validates paths & ETags', async () => {
    const hash = await sha256Hex('hello world');
    expect(hash).toBe('b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9');
    expect(safePath('/books//2026/demo.epub')).toBe('/books/2026/demo.epub');
    expect(() => safePath('/books/../etc/passwd')).toThrow();
    expect(strongEtag('"abc-123"')).toBe('"abc-123"');
    expect(strongEtag('W/"weak"')).toBeNull();
    expect(httpsUrl('https://cloud.example.com').hostname).toBe('cloud.example.com');
    expect(() => httpsUrl('https://user:pass@cloud.example.com')).toThrow();
    expect(detectBookFormat('book.EPUB')).toBe('epub');
    expect(detectBookFormat('notes.markdown')).toBe('md');
    expect(detectBookFormat('doc.pdf')).toBe('pdf');
    expect(detectBookFormat('novel.azw3')).toBe('azw3');
  });
});

describe('book-parser security & multi-format parsing', () => {
  it('strips scripts and external images from publication HTML', () => {
    const dirty =
      '<p>Hello</p><script>alert(1)</script><img src="https://evil.example/a.png" onerror="alert(2)"><a href="javascript:void(0)">x</a>';
    const clean = sanitizePublicationHtml(dirty);
    expect(clean).not.toContain('<script');
    expect(clean).not.toContain('onerror');
    expect(clean).not.toContain('https://evil.example');
    expect(clean).not.toContain('javascript:');
    expect(clean).toContain('Hello');
  });

  it('parses Markdown chapters and respects fenced code blocks', () => {
    const md = `# 第一章 引言\n\n正文内容。\n\n\`\`\`md\n# 代码块里的伪标题\n\`\`\`\n\n## 第二章 进阶\n\n更多内容。`;
    const parsed = parseMarkdownBook('demo.md', encodeUtf8(md));
    expect(parsed.format).toBe('md');
    expect(parsed.chapters.length).toBe(2);
    expect(parsed.chapters[0].title).toBe('第一章 引言');
    expect(parsed.chapters[1].title).toBe('第二章 进阶');
  });

  it('splits Chinese TXT books by chapter headings', () => {
    const txt = `第一章 初遇\n这是第一段。\n第二章 启程\n这是第二段。`;
    const parsed = parseTxtBook('novel.txt', encodeUtf8(txt));
    expect(parsed.chapters.length).toBe(2);
    expect(parsed.chapters[0].title).toBe('第一章 初遇');
    expect(parsed.chapters[1].title).toBe('第二章 启程');
  });
});

describe('cross-device causal journal sync', () => {
  it('pushes local progress, pulls remote updates, and detects concurrent conflicts', async () => {
    expect(compareClocks({ a: 2 }, { a: 1 })).toBe('after');
    expect(compareClocks({ a: 1, b: 2 }, { a: 2, b: 1 })).toBe('concurrent');
    expect(canonicalJson({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');

    const remote = createMemoryRemote();
    const bookId = await sha256Hex('sample-book');
    const book: BookRecord = {
      id: bookId,
      fileName: 'sample.epub',
      title: 'Sample',
      author: 'Author',
      format: 'epub',
      size: 100,
      addedAt: '2026-12-24T00:00:00.000Z',
      favorite: true,
      category: 'Tech',
      tags: ['ai'],
      progress: {
        chapterIndex: 3,
        chapterFraction: 0.5,
        percent: 0.35,
        updatedAt: '2026-12-24T01:00:00.000Z',
      },
    };

    const entriesA = projectPortableEntries(
      { deviceId: 'dev-a', books: [book], bookmarks: [], annotations: [], presets: [] },
      { shelf: true, progress: true, bookmarks: true, annotations: true, classifications: true, presets: false }
    );
    expect(entriesA[`shelf:${bookId}`]).toBeDefined();

    const pushRes = await syncMetadataJournal({
      adapter: remote,
      directory: '/xlp-reader-sync',
      deviceId: 'dev-a',
      localEntries: entriesA,
      baselineClock: {},
      baselineEntries: {},
    });
    expect(pushRes.result.conflicts.length).toBe(0);
    expect(pushRes.result.pushed).toBeGreaterThan(0);

    // Device B has a diverged progress on the same book -> conflict should be surfaced
    const entriesB = {
      [`progress:${bookId}`]: {
        chapter: 5,
        fraction: 0.2,
        page: null,
        percent: 0.52,
        updatedAt: '2026-12-24T02:00:00.000Z',
      },
    };
    const conflictRes = await syncMetadataJournal({
      adapter: remote,
      directory: '/xlp-reader-sync',
      deviceId: 'dev-b',
      localEntries: entriesB,
      baselineClock: {},
      baselineEntries: {},
    });
    expect(conflictRes.result.conflicts.length).toBe(1);
    expect(conflictRes.result.conflicts[0].key).toBe(`progress:${bookId}`);
  });
});

describe('AI & TTS DashScope MiniMax, CosyVoice & Gemini compatibility', () => {
  it('sends voice_setting inside input and parses direct hex string output.audio from DashScope MiniMax', async () => {
    const fakeHex = '49443303000000000000'; // ID3 header bytes
    let capturedBody: Record<string, unknown> = {};
    const res = await synthesizeSpeech({
      profile: {
        id: 'p1',
        name: 'MiniMax',
        purpose: 'tts',
        protocol: 'dashscope-minimax',
        baseUrl: 'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation',
        model: 'MiniMax/speech-2.8-turbo',
        voice: 'female-yujie',
        speed: 1.0,
        format: 'mp3',
        updatedAt: '',
      },
      apiKey: 'sk-test-only',
      text: '测试听书',
      fetcher: async (_url, init) => {
        capturedBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          async arrayBuffer() {
            return new ArrayBuffer(0);
          },
          async text() {
            return '';
          },
          async json<T>() {
            return { output: { audio: fakeHex } } as T;
          },
        };
      },
    });
    const input = capturedBody.input as Record<string, unknown>;
    expect(input.text).toBe('测试听书');
    expect((input.voice_setting as Record<string, unknown>).voice_id).toBe('female-yujie');
    expect(capturedBody.parameters).toBeUndefined();
    expect(res.bytes).toEqual(hexToBytes(fakeHex));
    expect(res.mimeType).toBe('audio/mpeg');
  });

  it('auto-routes DashScope CosyVoice to SpeechSynthesizer and accepts direct binary audio', async () => {
    let capturedUrl = '';
    let capturedBody: Record<string, unknown> = {};
    const fakeMp3 = new Uint8Array([0x49, 0x44, 0x33, 0x03]);
    const res = await synthesizeSpeech({
      profile: {
        id: 'p2',
        name: 'CosyVoice',
        purpose: 'tts',
        protocol: 'dashscope-cosyvoice',
        baseUrl: 'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation',
        model: 'cosyvoice-v3-plus',
        voice: 'longanhuan',
        speed: 1.0,
        format: 'mp3',
        updatedAt: '',
      },
      apiKey: 'sk-test-only',
      text: '测试百炼',
      fetcher: async (url, init) => {
        capturedUrl = url;
        capturedBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'audio/mpeg' }),
          async arrayBuffer() {
            return fakeMp3.buffer;
          },
          async text() {
            return '';
          },
          async json<T>() {
            return {} as T;
          },
        };
      },
    });
    expect(capturedUrl).toBe('https://dashscope.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer');
    expect((capturedBody.input as Record<string, unknown>).voice).toBe('longanhuan');
    expect(res.bytes).toEqual(fakeMp3);
    expect(res.mimeType).toBe('audio/mpeg');
  });

  it('synthesizes speech via Gemini TTS Interactions API', async () => {
    let capturedUrl = '';
    const sampleWavBase64 = 'UklGRg==';
    const res = await synthesizeSpeech({
      profile: {
        id: 'p3',
        name: 'Gemini TTS',
        purpose: 'tts',
        protocol: 'gemini-tts',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta/interactions',
        model: 'gemini-3.8-flash-tts',
        voice: 'Aoede',
        speed: 1.0,
        format: 'wav',
        updatedAt: '',
      },
      apiKey: 'AIza-test',
      text: '测试 Gemini',
      fetcher: async (url) => {
        capturedUrl = url;
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          async arrayBuffer() {
            return new ArrayBuffer(0);
          },
          async text() {
            return '';
          },
          async json<T>() {
            return {
              status: 'completed',
              steps: [
                {
                  type: 'model_output',
                  content: [{ type: 'audio', mime_type: 'audio/wav', data: sampleWavBase64 }],
                },
              ],
            } as T;
          },
        };
      },
    });
    expect(capturedUrl).toBe('https://generativelanguage.googleapis.com/v1beta/interactions');
    expect(res.mimeType).toBe('audio/wav');
    expect(res.bytes.byteLength).toBe(4);
  });

  it('lists all Seafile libraries via /api2/repos/', async () => {
    const repos = await fetchSeafileRepos({
      baseUrl: 'https://cloud.example.com',
      token: 'tok-demo',
      fetcher: async () => ({
        ok: true,
        status: 200,
        headers: new Headers(),
        async arrayBuffer() { return new ArrayBuffer(0); },
        async text() { return ''; },
        async json<T>() {
          return [
            { id: '11111111-1111-1111-1111-111111111111', name: '电子书库', size: 1024, encrypted: false, permission: 'rw', type: 'repo' },
            { id: '22222222-2222-2222-2222-222222222222', name: '私人文档', size: 2048, encrypted: true, permission: 'r', type: 'repo' },
          ] as T;
        },
      }),
    });
    expect(repos.length).toBe(2);
    expect(repos[0].name).toBe('电子书库');
    expect(repos[1].encrypted).toBe(true);
  });

  it('splits long Chinese text cleanly into TTS segments', () => {
    const text = '第一句话。第二句话！第三句话？\n第四段内容。';
    const segs = splitTextIntoSpeechSegments(text, 12);
    expect(segs.length).toBeGreaterThanOrEqual(2);
    expect(segs.join('')).toContain('第四段内容');
  });
});

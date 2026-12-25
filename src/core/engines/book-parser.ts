import { Marked } from 'marked';
import markedFootnote from 'marked-footnote';
import DOMPurify from 'dompurify';
import hljs from 'highlight.js';
import katex from 'katex';
import type {
  BookFormat,
  ComicPageItem,
  ContentCleaningConfig,
  ParsedBook,
  ParsedChapter,
} from '../types';
import { applyCleaningToHtml, applyCleaningToText } from './content-cleaner';

export interface ParseBookOptions {
  bookId?: string;
  cleaning?: ContentCleaningConfig;
  txtChapterRegex?: string;
}

export const BUILTIN_TXT_CHAPTER_PRESETS: Array<{ id: string; name: string; pattern: string }> = [
  {
    id: 'default',
    name: '标准中英文章节（第X章/回/节、Chapter X）',
    pattern:
      '^\\s*(第[零一二三四五六七八九十百千万0-9]+[章节回卷部集篇讲][^\\n]{0,40}|Chapter\\s+[0-9IVXLC]+[^\\n]{0,48}|序章|楔子|前言|引子|尾声|番外[^\\n]{0,30})\\s*$',
  },
  {
    id: 'numeric',
    name: '数字编号章节（001 / 1. / 1、）',
    pattern: '^\\s*(?:[0-9]{1,4}[.、．\\s]+[^\\n]{1,36}|\\d{3,4}\\s+[^\\n]{1,36})\\s*$',
  },
  {
    id: 'bracket',
    name: '括号/书名号章节（【...】 / 〔...〕）',
    pattern: '^\\s*(?:【[^】]{1,36}】|〔[^〕]{1,36}〕|\\[[^\\]]{1,36}\\])\\s*$',
  },
  {
    id: 'volume-part',
    name: '卷/篇/部/正文结构',
    pattern: '^\\s*(?:卷[零一二三四五六七八九十百千万0-9]+|第[零一二三四五六七八九十百千万0-9]+[卷部篇]|Part\\s+[0-9IVXLC]+)[^\\n]{0,40}\\s*$',
  },
];

const markedInstance = new Marked(markedFootnote());

markedInstance.use({
  gfm: true,
  breaks: false,
  renderer: {
    code({ text, lang }: { text: string; lang?: string }) {
      const language = (lang || '').trim().toLowerCase();
      if (language === 'mermaid') {
        return `<div class="mermaid-block" data-mermaid="${encodeURIComponent(text)}"><pre class="mermaid">${escapeHtml(text)}</pre></div>`;
      }
      let highlighted = escapeHtml(text);
      if (language && hljs.getLanguage(language)) {
        try {
          highlighted = hljs.highlight(text, { language }).value;
        } catch {
          // fallback
        }
      }
      return `<pre class="code-block"><code class="hljs language-${escapeHtml(language || 'text')}">${highlighted}</code></pre>`;
    },
  },
});

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Sanitize publication HTML strictly: no scripts, no iframes, no external network resources.
 */
export function sanitizePublicationHtml(rawHtml: string): string {
  const clean = DOMPurify.sanitize(rawHtml, {
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'textarea', 'base', 'link', 'meta'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'srcset'],
    ALLOW_DATA_ATTR: true,
  });

  // Strip external http(s) image sources from untrusted ebooks while keeping data:/blob:
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(`<div>${clean}</div>`, 'text/html');
    const root = doc.body.firstElementChild;
    if (root) {
      root.querySelectorAll('img').forEach((img) => {
        const src = img.getAttribute('src') || '';
        if (/^https?:\/\//i.test(src)) {
          img.removeAttribute('src');
          img.setAttribute('alt', img.getAttribute('alt') || '[External image blocked]');
        }
      });
      root.querySelectorAll('a').forEach((a) => {
        const href = a.getAttribute('href') || '';
        if (/^javascript:/i.test(href.trim())) {
          a.removeAttribute('href');
        }
      });
      return root.innerHTML;
    }
  }
  return clean;
}

/**
 * Decode text bytes with automatic UTF-8 / GB18030 / UTF-16 fallback for Chinese TXT/Markdown books.
 */
export function decodeTextSmart(bytes: Uint8Array): string {
  if (bytes.length >= 2) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) {
      return new TextDecoder('utf-16le').decode(bytes.subarray(2));
    }
    if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      return new TextDecoder('utf-16be').decode(bytes.subarray(2));
    }
  }
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3));
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    try {
      return new TextDecoder('gb18030').decode(bytes);
    } catch {
      return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    }
  }
}

function renderMathInMarkdown(md: string): string {
  // Block math $$...$$
  let out = md.replace(/\$\$([\s\S]+?)\$\$/g, (_m, expr: string) => {
    try {
      return `<div class="katex-block">${katex.renderToString(expr.trim(), {
        displayMode: true,
        throwOnError: false,
      })}</div>`;
    } catch {
      return _m;
    }
  });
  // Inline math $...$
  out = out.replace(/(?<!\$)\$(?!\$)([^$\n]+?)\$(?!\$)/g, (_m, expr: string) => {
    try {
      return katex.renderToString(expr.trim(), {
        displayMode: false,
        throwOnError: false,
      });
    } catch {
      return _m;
    }
  });
  return out;
}

export function parseMarkdownBook(
  fileName: string,
  bytes: Uint8Array,
  opts?: ParseBookOptions
): ParsedBook {
  let raw = decodeTextSmart(bytes).replace(/\r\n?/g, '\n');
  if (opts?.cleaning) {
    raw = applyCleaningToText(raw, opts.cleaning, {
      bookId: opts.bookId,
      format: 'md',
      protectMarkdown: true,
    }).text;
  }
  const titleFromFile = fileName.replace(/\.(md|markdown)$/i, '');

  // Split into chapters by top-level H1/H2 headings (respecting fenced code blocks)
  const lines = raw.split('\n');
  const sections: Array<{ title: string; level: number; lines: string[] }> = [];
  let current: { title: string; level: number; lines: string[] } | null = null;
  let inFence = false;

  for (const line of lines) {
    if (/^\s*(`{3,}|~{3,})/.test(line)) {
      inFence = !inFence;
    }
    const headingMatch = !inFence ? /^(#{1,3})\s+(.+?)\s*#*$/.exec(line) : null;
    if (headingMatch && (headingMatch[1].length <= 2 || sections.length === 0)) {
      if (current && current.lines.join('').trim()) {
        sections.push(current);
      }
      current = {
        title: headingMatch[2].trim(),
        level: headingMatch[1].length,
        lines: [line],
      };
    } else {
      if (!current) {
        current = { title: titleFromFile, level: 1, lines: [] };
      }
      current.lines.push(line);
    }
  }
  if (current && (current.lines.join('').trim() || sections.length === 0)) {
    sections.push(current);
  }

  const chapters: ParsedChapter[] = sections.map((sec, idx) => {
    const mdText = sec.lines.join('\n');
    const withMath = renderMathInMarkdown(mdText);
    const rendered = markedInstance.parse(withMath) as string;
    const html = sanitizePublicationHtml(rendered);
    return {
      index: idx,
      id: `md-ch-${idx}`,
      title: sec.title || `第 ${idx + 1} 节`,
      level: sec.level,
      html,
      text: mdText.replace(/[#*`>_~[\]()]/g, ' ').replace(/\s+/g, ' ').trim(),
    };
  });

  const bookTitle = sections[0]?.title || titleFromFile;
  return {
    format: 'md',
    title: bookTitle,
    author: '',
    chapters,
  };
}

const CHAPTER_HEADING_RE =
  /^\s*(第[零一二三四五六七八九十百千万0-9]+[章节回卷部集篇讲][^\n]{0,40}|Chapter\s+[0-9IVXLC]+[^\n]{0,48}|序章|楔子|前言|引子|尾声|番外[^\n]{0,30})\s*$/i;

export function compileTxtChapterRegex(customPattern?: string): RegExp {
  const trimmed = (customPattern || '').trim();
  if (trimmed && trimmed.length <= 500) {
    try {
      return new RegExp(trimmed, 'i');
    } catch {
      // fall back to default
    }
  }
  return CHAPTER_HEADING_RE;
}

export function parseTxtBook(
  fileName: string,
  bytes: Uint8Array,
  opts?: ParseBookOptions
): ParsedBook {
  let raw = decodeTextSmart(bytes).replace(/\r\n?/g, '\n');
  if (opts?.cleaning) {
    raw = applyCleaningToText(raw, opts.cleaning, {
      bookId: opts.bookId,
      format: 'txt',
    }).text;
  }
  const titleFromFile = fileName.replace(/\.txt$/i, '');
  const chapterRe = compileTxtChapterRegex(opts?.txtChapterRegex);
  const lines = raw.split('\n');

  const sections: Array<{ title: string; paragraphs: string[] }> = [];
  let current: { title: string; paragraphs: string[] } = { title: '正文', paragraphs: [] };
  let blankStreak = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      blankStreak++;
      // Preserve intentional blank lines (capped at 2 when collapseBlankLines is enabled)
      const cap = opts?.cleaning?.collapseBlankLines === false ? 6 : 2;
      if (current.paragraphs.length > 0 && blankStreak <= cap) {
        current.paragraphs.push('');
      }
      continue;
    }
    blankStreak = 0;
    if (chapterRe.test(trimmed)) {
      // Trim trailing blank markers from previous section
      while (current.paragraphs.length > 0 && current.paragraphs[current.paragraphs.length - 1] === '') {
        current.paragraphs.pop();
      }
      if (current.paragraphs.length > 0) {
        sections.push(current);
      }
      current = { title: trimmed, paragraphs: [] };
    } else {
      current.paragraphs.push(trimmed);
    }
  }
  while (current.paragraphs.length > 0 && current.paragraphs[current.paragraphs.length - 1] === '') {
    current.paragraphs.pop();
  }
  if (current.paragraphs.length > 0 || sections.length === 0) {
    sections.push(current);
  }

  // If no chapters detected and book is very long, split every ~8000 chars for smooth mobile rendering
  const finalSections: Array<{ title: string; paragraphs: string[] }> = [];
  for (const sec of sections) {
    const totalLen = sec.paragraphs.reduce((acc, p) => acc + p.length, 0);
    if (sections.length === 1 && totalLen > 12000) {
      let part = 1;
      let accLen = 0;
      let buf: string[] = [];
      for (const p of sec.paragraphs) {
        buf.push(p);
        accLen += p.length;
        if (accLen >= 8000 && p !== '') {
          finalSections.push({ title: `第 ${part} 部分`, paragraphs: buf });
          part++;
          accLen = 0;
          buf = [];
        }
      }
      if (buf.length) finalSections.push({ title: `第 ${part} 部分`, paragraphs: buf });
    } else {
      finalSections.push(sec);
    }
  }

  const chapters: ParsedChapter[] = finalSections.map((sec, idx) => {
    const html = sec.paragraphs
      .map((p) => (p === '' ? '<p class="blank-line" aria-hidden="true"></p>' : `<p>${escapeHtml(p)}</p>`))
      .join('');
    return {
      index: idx,
      id: `txt-ch-${idx}`,
      title: sec.title,
      level: 1,
      html,
      text: sec.paragraphs.filter(Boolean).join('\n'),
    };
  });

  return {
    format: 'txt',
    title: titleFromFile,
    author: '',
    chapters,
  };
}

export type ParseProgressCallback = (stage: string, percent: number) => void;

interface FoliateTocItem {
  label?: string;
  href?: string;
  subitems?: FoliateTocItem[];
}

function flattenToc(items: FoliateTocItem[] | undefined, level = 1): Array<{ label: string; href: string; level: number }> {
  if (!Array.isArray(items)) return [];
  const out: Array<{ label: string; href: string; level: number }> = [];
  for (const item of items) {
    if (item?.label) {
      out.push({
        label: item.label.trim(),
        href: String(item.href || '').split('#')[0],
        level,
      });
    }
    if (item?.subitems?.length) {
      out.push(...flattenToc(item.subitems, Math.min(level + 1, 3)));
    }
  }
  return out;
}

export async function extractEpubCoverDataUrl(
  fileName: string,
  bytes: Uint8Array
): Promise<string | undefined> {
  if (typeof window === 'undefined' || !bytes || bytes.byteLength < 64) return undefined;
  try {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const file = new File([copy], fileName);
    const base = new URL('./vendor/foliate/', window.location.href).href;
    const [{ EPUB }, zipMod] = await Promise.all([
      import(/* @vite-ignore */ `${base}epub.js`),
      import(/* @vite-ignore */ `${base}vendor/zip.js`),
    ]);
    if (typeof zipMod.configure === 'function') {
      zipMod.configure({ useWebWorkers: false });
    }
    const reader = new zipMod.ZipReader(new zipMod.BlobReader(file), { useWebWorkers: false });
    const entries = await reader.getEntries();
    const map = new Map<
      string,
      { getData: (w: unknown, opts?: unknown) => Promise<unknown>; uncompressedSize?: number }
    >();
    for (const entry of entries) map.set(entry.filename, entry);
    const loader = {
      entries,
      loadText: async (name: string) => {
        const e = map.get(name);
        if (!e) return null;
        return (await e.getData(new zipMod.TextWriter(), { useWebWorkers: false })) as string;
      },
      loadBlob: async (name: string, type?: string) => {
        const e = map.get(name);
        if (!e) return null;
        return (await e.getData(new zipMod.BlobWriter(type), { useWebWorkers: false })) as Blob;
      },
      getSize: (name: string) => map.get(name)?.uncompressedSize ?? 0,
    };
    const book = (await new EPUB(loader).init()) as { getCover?: () => Promise<Blob | null> };
    if (typeof book.getCover === 'function') {
      const blob = await book.getCover();
      if (blob) return await blobToDataUrl(blob);
    }
  } catch {
    // ignore invalid or DRM epub cover extraction errors
  }
  return undefined;
}

/**
 * Parse EPUB / MOBI / AZW3 using bundled Foliate-js with LAZY per-chapter loading
 * so even 500-chapter EPUB books open in milliseconds instead of decoding every chapter upfront.
 */
async function parseFoliateBook(
  format: 'epub' | 'mobi' | 'azw3',
  fileName: string,
  bytes: Uint8Array,
  onProgress?: ParseProgressCallback,
  opts?: ParseBookOptions
): Promise<ParsedBook> {
  const titleFallback = fileName.replace(/\.(epub|mobi|azw3|azw)$/i, '');
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const file = new File([copy], fileName);

  try {
    onProgress?.('正在加载电子书引擎...', 15);
    const base = new URL('./vendor/foliate/', window.location.href).href;
    let book: Record<string, unknown> | null = null;

    if (format === 'epub') {
      const [{ EPUB }, zipMod] = await Promise.all([
        import(/* @vite-ignore */ `${base}epub.js`),
        import(/* @vite-ignore */ `${base}vendor/zip.js`),
      ]);
      // CRITICAL: Disable Web Workers in zip.js!
      // Foliate's bundled zip.js defaults to useWebWorkers=true pointing to missing ./core/web-worker-wasm.js,
      // which hangs forever in iOS WKWebView when decompressing META-INF/container.xml at 60%.
      if (typeof zipMod.configure === 'function') {
        zipMod.configure({ useWebWorkers: false });
      }
      onProgress?.('正在读取 EPUB 压缩目录...', 35);
      const reader = new zipMod.ZipReader(new zipMod.BlobReader(file), { useWebWorkers: false });
      const entries = await reader.getEntries();
      const map = new Map<string, { getData: (w: unknown, opts?: unknown) => Promise<unknown>; uncompressedSize?: number }>();
      for (const entry of entries) {
        map.set(entry.filename, entry);
      }
      const loader = {
        entries,
        loadText: async (name: string) => {
          const e = map.get(name);
          if (!e) return null;
          return (await e.getData(new zipMod.TextWriter(), { useWebWorkers: false })) as string;
        },
        loadBlob: async (name: string, type?: string) => {
          const e = map.get(name);
          if (!e) return null;
          return (await e.getData(new zipMod.BlobWriter(type), { useWebWorkers: false })) as Blob;
        },
        getSize: (name: string) => map.get(name)?.uncompressedSize ?? 0,
      };
      onProgress?.('正在解析书籍元数据与目录...', 60);
      book = await new EPUB(loader).init();
      onProgress?.('已读取元数据与目录', 75);
    } else {
      onProgress?.('正在解析 Kindle 电子书结构...', 45);
      const { MOBI } = await import(/* @vite-ignore */ `${base}mobi.js`);
      const { unzlibSync } = await import(/* @vite-ignore */ `${base}vendor/fflate.js`).catch(() => ({
        unzlibSync: undefined,
      }));
      book = await new MOBI({ unzlib: unzlibSync }).open(file);
    }

    if (!book) throw new Error('Failed to initialize Foliate book');
    onProgress?.('正在提取封面与章节列表...', 80);

    const meta = (book.metadata || {}) as { title?: unknown; author?: unknown };
    const title =
      typeof meta.title === 'string'
        ? meta.title
        : (meta.title as Record<string, string>)?.['zh-CN'] ||
          Object.values((meta.title as Record<string, string>) || {})[0] ||
          titleFallback;
    const author =
      typeof meta.author === 'string'
        ? meta.author
        : Array.isArray(meta.author)
          ? meta.author
              .map((a) => (typeof a === 'string' ? a : (a as { name?: string })?.name || ''))
              .filter(Boolean)
              .join(', ')
          : '';

    let coverDataUrl: string | undefined;
    if (typeof book.getCover === 'function') {
      try {
        const coverBlob = (await (book.getCover as () => Promise<Blob | null>)()) as Blob | null;
        if (coverBlob) {
          coverDataUrl = await blobToDataUrl(coverBlob);
        }
      } catch {
        // optional cover
      }
    }

    const sections = (book.sections || []) as Array<{
      id?: string;
      linear?: string;
      createDocument?: () => Promise<Document>;
      load?: () => Promise<string>;
    }>;

    const flatToc = flattenToc(book.toc as FoliateTocItem[] | undefined);
    const tocByHref = new Map<string, { label: string; level: number }>();
    for (const item of flatToc) {
      if (item.href && !tocByHref.has(item.href)) {
        tocByHref.set(item.href, { label: item.label, level: item.level });
      }
    }

    // Build lightweight chapter skeletons immediately (O(N) string work, <5ms)
    const chapters: ParsedChapter[] = sections.map((sec, idx) => {
      const idStr = String(sec.id || `ch-${idx}`);
      const matchedToc =
        tocByHref.get(idStr) ||
        flatToc[idx] ||
        undefined;
      return {
        index: idx,
        id: idStr,
        title: matchedToc?.label || `第 ${idx + 1} 章`,
        level: matchedToc?.level || 1,
        html: undefined,
        text: '',
      };
    });

    const chapterCache = new Map<number, ParsedChapter>();

    const loadChapter = async (index: number): Promise<ParsedChapter> => {
      const cached = chapterCache.get(index);
      if (cached) return cached;

      const sec = sections[index];
      const skeleton = chapters[index] || {
        index,
        id: `ch-${index}`,
        title: `第 ${index + 1} 章`,
        level: 1,
        text: '',
      };
      if (!sec) return skeleton;

      let rawHtml = '';
      let plainText = '';
      try {
        if (typeof sec.createDocument === 'function') {
          const doc = await sec.createDocument();
          rawHtml = doc?.body?.innerHTML || '';
          plainText = doc?.body?.textContent || '';
        } else if (typeof sec.load === 'function') {
          const loaded = await sec.load();
          if (typeof loaded === 'string' && loaded.startsWith('blob:')) {
            const resp = await fetch(loaded);
            rawHtml = await resp.text();
            URL.revokeObjectURL(loaded);
          } else {
            rawHtml = String(loaded || '');
          }
          const tmp = new DOMParser().parseFromString(rawHtml, 'text/html');
          rawHtml = tmp.body?.innerHTML || rawHtml;
          plainText = tmp.body?.textContent || '';
        }
      } catch (err) {
        rawHtml = `<p>本章加载失败：${escapeHtml(err instanceof Error ? err.message : String(err))}</p>`;
        plainText = '';
      }

      let cleanHtml = sanitizePublicationHtml(rawHtml);
      let cleanText = plainText.replace(/\s+/g, ' ').trim();
      if (opts?.cleaning) {
        cleanHtml = applyCleaningToHtml(cleanHtml, opts.cleaning, {
          bookId: opts.bookId,
          format,
        }).html;
        cleanText = applyCleaningToText(cleanText, opts.cleaning, {
          bookId: opts.bookId,
          format,
        }).text;
      }
      const firstHeading =
        typeof DOMParser !== 'undefined'
          ? new DOMParser()
              .parseFromString(cleanHtml, 'text/html')
              .querySelector('h1, h2, h3')
              ?.textContent?.trim() || ''
          : '';

      const resolved: ParsedChapter = {
        ...skeleton,
        title:
          skeleton.title.startsWith('第 ') && firstHeading
            ? firstHeading
            : skeleton.title,
        html: cleanHtml || '<p>（本章为空或仅包含封面图像）</p>',
        text: cleanText,
      };

      chapters[index] = resolved;
      chapterCache.set(index, resolved);
      return resolved;
    };

    if (chapters.length === 0) {
      chapters.push({
        index: 0,
        id: 'empty',
        title,
        level: 1,
        html: '<p>本书未检测到可显示的文本章节（可能受 DRM 加密保护）。</p>',
        text: '本书未检测到可显示的文本章节。',
      });
    }

    onProgress?.('解析完成', 100);
    return {
      format,
      title,
      author,
      coverDataUrl,
      chapters,
      loadChapter,
      rawBytes: bytes,
    };
  } catch (err) {
    return {
      format,
      title: titleFallback,
      author: '',
      chapters: [
        {
          index: 0,
          id: 'err',
          title: titleFallback,
          level: 1,
          html: `<p>解析 ${format.toUpperCase()} 文件失败：${escapeHtml(err instanceof Error ? err.message : String(err))}</p>`,
          text: `解析失败：${err instanceof Error ? err.message : String(err)}`,
        },
      ],
      rawBytes: bytes,
    };
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

const COMIC_IMAGE_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
};

export async function parseCbzBook(
  fileName: string,
  bytes: Uint8Array,
  onProgress?: ParseProgressCallback
): Promise<ParsedBook> {
  const titleFallback = fileName.replace(/\.cbz$/i, '');
  try {
    onProgress?.('正在解析漫画压缩包...', 30);
    const base = new URL('./vendor/foliate/', window.location.href).href;
    const zipMod = await import(/* @vite-ignore */ `${base}vendor/zip.js`);
    if (typeof zipMod.configure === 'function') {
      zipMod.configure({ useWebWorkers: false });
    }
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const reader = new zipMod.ZipReader(new zipMod.BlobReader(new Blob([copy])), {
      useWebWorkers: false,
    });
    const entries = (await reader.getEntries()) as Array<{
      filename: string;
      directory?: boolean;
      getData: (writer: unknown, opts?: unknown) => Promise<Blob>;
    }>;

    const imageEntries = entries
      .filter((e) => {
        if (e.directory || e.filename.startsWith('__MACOSX/')) return false;
        const ext = e.filename.split('.').pop()?.toLowerCase() || '';
        return Boolean(COMIC_IMAGE_MIME[ext]);
      })
      .sort((a, b) =>
        a.filename.localeCompare(b.filename, undefined, { numeric: true, sensitivity: 'base' })
      );

    const cache = new Map<number, string>();
    const comicPages: ComicPageItem[] = imageEntries.map((entry, idx) => {
      const ext = entry.filename.split('.').pop()?.toLowerCase() || 'jpeg';
      const mimeType = COMIC_IMAGE_MIME[ext] || 'image/jpeg';
      return {
        index: idx,
        name: entry.filename,
        mimeType,
        loadDataUrl: async () => {
          const hit = cache.get(idx);
          if (hit) return hit;
          const blob = await entry.getData(new zipMod.BlobWriter(mimeType), { useWebWorkers: false });
          const url = await blobToDataUrl(blob);
          cache.set(idx, url);
          return url;
        },
      };
    });

    let coverDataUrl: string | undefined;
    if (comicPages[0]?.loadDataUrl) {
      coverDataUrl = await comicPages[0].loadDataUrl().catch(() => undefined);
    }

    onProgress?.('解析完成', 100);
    return {
      format: 'cbz',
      title: titleFallback,
      author: '',
      coverDataUrl,
      chapters: comicPages.map((p) => ({
        index: p.index,
        id: `cbz-p-${p.index}`,
        title: `第 ${p.index + 1} 页`,
        level: 1,
        text: '',
      })),
      comicPages,
      rawBytes: bytes,
    };
  } catch (err) {
    return {
      format: 'cbz',
      title: titleFallback,
      author: '',
      chapters: [
        {
          index: 0,
          id: 'cbz-err',
          title: titleFallback,
          level: 1,
          html: `<p>解析 CBZ 漫画失败：${escapeHtml(err instanceof Error ? err.message : String(err))}</p>`,
          text: '',
        },
      ],
      comicPages: [],
      rawBytes: bytes,
    };
  }
}

export async function parseBook(
  format: BookFormat,
  fileName: string,
  bytes: Uint8Array,
  onProgress?: ParseProgressCallback,
  opts?: ParseBookOptions
): Promise<ParsedBook> {
  if (format === 'md') {
    onProgress?.('正在解析 Markdown 与数学公式...', 50);
    const res = parseMarkdownBook(fileName, bytes, opts);
    onProgress?.('解析完成', 100);
    return res;
  }
  if (format === 'txt' || format === 'online') {
    onProgress?.('正在智能识别编码与章节...', 50);
    const res = parseTxtBook(fileName, bytes, opts);
    onProgress?.('解析完成', 100);
    return res;
  }
  if (format === 'pdf') {
    onProgress?.('正在初始化 PDF 引擎...', 100);
    return {
      format: 'pdf',
      title: fileName.replace(/\.pdf$/i, ''),
      author: '',
      chapters: [],
      pdfBytes: bytes,
    };
  }
  if (format === 'cbz') {
    return parseCbzBook(fileName, bytes, onProgress);
  }
  return parseFoliateBook(format, fileName, bytes, onProgress, opts);
}

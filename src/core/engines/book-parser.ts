import { Marked } from 'marked';
import markedFootnote from 'marked-footnote';
import DOMPurify from 'dompurify';
import hljs from 'highlight.js';
import katex from 'katex';
import type { BookFormat, ParsedBook, ParsedChapter } from '../types';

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

export function parseMarkdownBook(fileName: string, bytes: Uint8Array): ParsedBook {
  const raw = decodeTextSmart(bytes).replace(/\r\n/g, '\n');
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

export function parseTxtBook(fileName: string, bytes: Uint8Array): ParsedBook {
  const raw = decodeTextSmart(bytes).replace(/\r\n/g, '\n');
  const titleFromFile = fileName.replace(/\.txt$/i, '');
  const lines = raw.split('\n');

  const sections: Array<{ title: string; paragraphs: string[] }> = [];
  let current: { title: string; paragraphs: string[] } = { title: '正文', paragraphs: [] };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (CHAPTER_HEADING_RE.test(trimmed)) {
      if (current.paragraphs.length > 0) {
        sections.push(current);
      }
      current = { title: trimmed, paragraphs: [] };
    } else {
      current.paragraphs.push(trimmed);
    }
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
        if (accLen >= 8000) {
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
    const html = sec.paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('');
    return {
      index: idx,
      id: `txt-ch-${idx}`,
      title: sec.title,
      level: 1,
      html,
      text: sec.paragraphs.join('\n'),
    };
  });

  return {
    format: 'txt',
    title: titleFromFile,
    author: '',
    chapters,
  };
}

/**
 * Parse EPUB / MOBI / AZW3 using bundled Foliate-js vendor modules in public/vendor/foliate/.
 */
async function parseFoliateBook(
  format: 'epub' | 'mobi' | 'azw3',
  fileName: string,
  bytes: Uint8Array
): Promise<ParsedBook> {
  const titleFallback = fileName.replace(/\.(epub|mobi|azw3|azw)$/i, '');
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const file = new File([copy], fileName);

  try {
    // Dynamically import bundled Foliate-js from public/vendor/foliate/view.js or epub.js / mobi.js
    const base = new URL('./vendor/foliate/', window.location.href).href;
    let book: Record<string, unknown> | null = null;

    if (format === 'epub') {
      const [{ EPUB }, zipMod] = await Promise.all([
        import(/* @vite-ignore */ `${base}epub.js`),
        import(/* @vite-ignore */ `${base}vendor/zip.js`),
      ]);
      const reader = new zipMod.ZipReader(new zipMod.BlobReader(file));
      const entries = await reader.getEntries();
      const map = new Map<string, { getData: (w: unknown) => Promise<unknown> }>();
      for (const entry of entries) {
        map.set(entry.filename, entry);
      }
      const loader = {
        entries,
        loadText: async (name: string) => {
          const e = map.get(name);
          if (!e) return null;
          return (await e.getData(new zipMod.TextWriter())) as string;
        },
        loadBlob: async (name: string, type?: string) => {
          const e = map.get(name);
          if (!e) return null;
          return (await e.getData(new zipMod.BlobWriter(type))) as Blob;
        },
        getSize: (name: string) => {
          const e = entries.find((x: { filename: string; uncompressedSize?: number }) => x.filename === name);
          return e?.uncompressedSize ?? 0;
        },
      };
      book = await new EPUB(loader).init();
    } else {
      const { MOBI } = await import(/* @vite-ignore */ `${base}mobi.js`);
      const { unzlibSync } = await import(/* @vite-ignore */ `${base}vendor/fflate.js`).catch(() => ({
        unzlibSync: undefined,
      }));
      book = await new MOBI({ unzlib: unzlibSync }).open(file);
    }

    if (!book) throw new Error('Failed to initialize Foliate book');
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
      createDocument?: () => Promise<Document>;
      load?: () => Promise<string>;
    }>;

    const toc = (book.toc || []) as Array<{ label?: string; href?: string }>;
    const chapters: ParsedChapter[] = [];

    for (let i = 0; i < sections.length; i++) {
      const sec = sections[i];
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
      } catch {
        continue;
      }

      const cleanHtml = sanitizePublicationHtml(rawHtml);
      const cleanText = plainText.replace(/\s+/g, ' ').trim();
      if (!cleanText && !cleanHtml.includes('<img')) continue;

      const tocTitle = toc[i]?.label?.trim();
      const firstHeading =
        new DOMParser()
          .parseFromString(cleanHtml, 'text/html')
          .querySelector('h1, h2, h3')
          ?.textContent?.trim() || '';

      chapters.push({
        index: chapters.length,
        id: sec.id || `ch-${i}`,
        title: tocTitle || firstHeading || `第 ${chapters.length + 1} 章`,
        level: 1,
        html: cleanHtml,
        text: cleanText,
      });
    }

    if (chapters.length === 0) {
      chapters.push({
        index: 0,
        id: 'empty',
        title: title,
        level: 1,
        html: '<p>本书未检测到可显示的文本章节（可能受 DRM 加密保护）。</p>',
        text: '本书未检测到可显示的文本章节。',
      });
    }

    return {
      format,
      title,
      author,
      coverDataUrl,
      chapters,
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

export async function parseBook(
  format: BookFormat,
  fileName: string,
  bytes: Uint8Array
): Promise<ParsedBook> {
  if (format === 'md') return parseMarkdownBook(fileName, bytes);
  if (format === 'txt') return parseTxtBook(fileName, bytes);
  if (format === 'pdf') {
    return {
      format: 'pdf',
      title: fileName.replace(/\.pdf$/i, ''),
      author: '',
      chapters: [],
      pdfBytes: bytes,
    };
  }
  return parseFoliateBook(format, fileName, bytes);
}

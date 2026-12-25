import type { AnnotationRecord, BookmarkRecord, BookRecord } from '../types';

/**
 * Export a book's annotations and bookmarks as clean Markdown notes.
 */
export function exportBookNotesMarkdown(
  book: Pick<BookRecord, 'title' | 'author' | 'fileName'>,
  annotations: AnnotationRecord[],
  bookmarks: BookmarkRecord[]
): string {
  const lines: string[] = [];
  lines.push(`# ${book.title}`);
  if (book.author) lines.push(`> 作者：${book.author}`);
  lines.push(`> 导出时间：${new Date().toISOString().slice(0, 19).replace('T', ' ')}`);
  lines.push('');

  if (annotations.length > 0) {
    lines.push(`## 批注与摘录（${annotations.length}）`);
    lines.push('');
    const sorted = [...annotations].sort(
      (a, b) => a.chapterIndex - b.chapterIndex || a.chapterFraction - b.chapterFraction
    );
    for (const an of sorted) {
      lines.push(`### 第 ${an.chapterIndex + 1} 章${an.page ? ` · 第 ${an.page} 页` : ''}`);
      if (an.quote) {
        lines.push(`> ${an.quote.replace(/\n/g, '\n> ')}`);
      }
      if (an.note) {
        lines.push('');
        lines.push(an.note);
      }
      lines.push('');
      lines.push(`*记录时间：${an.createdAt.slice(0, 16).replace('T', ' ')}*`);
      lines.push('');
    }
  }

  if (bookmarks.length > 0) {
    lines.push(`## 书签（${bookmarks.length}）`);
    lines.push('');
    for (const bm of bookmarks) {
      lines.push(
        `- **${bm.label || `第 ${bm.chapterIndex + 1} 章`}**${bm.excerpt ? `：${bm.excerpt}` : ''}`
      );
    }
    lines.push('');
  }

  return lines.join('\n');
}

export function exportBookNotesJson(
  book: Pick<BookRecord, 'id' | 'title' | 'author' | 'fileName'>,
  annotations: AnnotationRecord[],
  bookmarks: BookmarkRecord[]
): string {
  return JSON.stringify(
    {
      schema: 1,
      exportedAt: new Date().toISOString(),
      book: {
        id: book.id,
        title: book.title,
        author: book.author,
        fileName: book.fileName,
      },
      annotations,
      bookmarks,
    },
    null,
    2
  );
}

/**
 * Format a single annotation / excerpt for one-click publishing to Memos.
 */
export function formatAnnotationForMemos(
  book: Pick<BookRecord, 'title' | 'author'>,
  annotation: Pick<AnnotationRecord, 'quote' | 'note' | 'chapterIndex' | 'page'>
): string {
  const safeTag = book.title.replace(/[\s#《》【】\[\]()（）/\\]/g, '').slice(0, 24);
  const parts: string[] = [];
  parts.push(`#读书笔记${safeTag ? ` #${safeTag}` : ''}`);
  parts.push(`**《${book.title}》**${book.author ? ` — ${book.author}` : ''}（第 ${annotation.chapterIndex + 1} 章${annotation.page ? ` / P.${annotation.page}` : ''}）`);
  if (annotation.quote) {
    parts.push(`> ${annotation.quote.replace(/\n/g, '\n> ')}`);
  }
  if (annotation.note) {
    parts.push(annotation.note);
  }
  return parts.join('\n\n');
}

/**
 * Extract book title and author from common Chinese/English file naming conventions.
 * Examples:
 *  - "《三体》刘慈欣.epub" -> { title: "三体", author: "刘慈欣" }
 *  - "[刘慈欣] 三体.txt" -> { title: "三体", author: "刘慈欣" }
 *  - "三体 - 刘慈欣.epub" -> { title: "三体", author: "刘慈欣" }
 *  - "三体（刘慈欣）.txt" -> { title: "三体", author: "刘慈欣" }
 */
export function parseBookMetaFromFileName(fileName: string): { title: string; author: string } {
  const base = fileName.replace(/\.[^.]+$/, '').trim();
  // 《Title》Author or 《Title》 - Author
  let m = /^《([^》]+)》\s*[-—_·]?\s*(.+)$/.exec(base);
  if (m) return { title: m[1].trim(), author: m[2].replace(/^作者[:：]?\s*/, '').trim() };

  // [Author] Title or 【Author】Title
  m = /^[\[【]([^\]】]+)[\]】]\s*(.+)$/.exec(base);
  if (m) return { title: m[2].trim(), author: m[1].trim() };

  // Title (Author) or Title（Author）
  m = /^(.+?)\s*[（(]([^）)]+)[）)]$/.exec(base);
  if (m) return { title: m[1].trim(), author: m[2].replace(/^作者[:：]?\s*/, '').trim() };

  // Title - Author
  m = /^(.+?)\s+[-—]\s+(.+)$/.exec(base);
  if (m) return { title: m[1].trim(), author: m[2].trim() };

  return { title: base, author: '' };
}

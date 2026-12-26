import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookmarkPlus,
  BookMarked,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  Headphones,
  ImagePlus,
  Languages,
  List,
  MessageSquareText,
  Moon,
  Pause,
  Play,
  Plus,
  Search,
  Send,
  Shield,
  Sparkles,
  Sun,
  Trash2,
  Type,
  Users,
  X,
  Zap,
} from 'lucide-react';
import mermaid from 'mermaid';
import { useAppStore } from '../stores/app-store';
import { BUILTIN_TXT_CHAPTER_PRESETS, parseBook } from '../core/engines/book-parser';
import {
  convertChineseScript,
  convertChineseScriptInHtml,
} from '../core/engines/content-cleaner';
import { runAiAnalysis, splitTextIntoSpeechSegments } from '../core/ai-tts/providers';
import {
  exportBookNotesJson,
  exportBookNotesMarkdown,
  formatAnnotationForMemos,
} from '../core/export/notes-export';
import { MemosSource } from '../core/sources/remote-sources';
import { FONT_OPTIONS, READER_THEMES } from '../i18n/themes';
import { PdfReaderView } from '../components/PdfReaderView';
import { ComicReaderView } from '../components/ComicReaderView';
import { hapticImpact, readBinaryFile } from '../core/platform/bridge';
import type { MarkdownStyleId, PageTransitionId, ParsedBook, ReaderThemeId } from '../core/types';

const RANDOM_TRANSITION_POOL: Array<Exclude<PageTransitionId, 'random' | 'none'>> = [
  'slide',
  'fade',
  'curl',
  'flip',
  'zoom',
  'depth',
];

function extractCharacterNamesFromAiText(text: string): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    // Match JSON array items or numbered/bulleted lines like "1. 狄云 - ..." or "**戚芳**：..."
    const m = line.match(
      /^(?:[-*•·]|\d+[.)、])?\s*(?:\*\*)?([A-Za-z\u4e00-\u9fa5·]{1,12})(?:\*\*)?\s*(?:[：:\-—（(]|$)/
    );
    if (m && m[1]) {
      const candidate = m[1].trim();
      if (
        candidate.length >= 1 &&
        candidate.length <= 10 &&
        !/^(主要人物|次要人物|人物列表|出场人物|角色列表|人物|角色|简介|总结|分析|说明)$/.test(candidate) &&
        !seen.has(candidate)
      ) {
        seen.add(candidate);
        names.push(candidate);
      }
    }
  }
  if (names.length === 0) {
    // Fallback: comma/顿号 separated list
    for (const part of text.split(/[、,，/|\n]/)) {
      const clean = part.replace(/^[-*•·\d.)\s*]+/, '').replace(/\*\*/g, '').trim();
      if (clean.length >= 2 && clean.length <= 8 && !/\s/.test(clean) && !seen.has(clean)) {
        seen.add(clean);
        names.push(clean);
      }
      if (names.length >= 16) break;
    }
  }
  return names.slice(0, 20);
}

export const ReaderPage: React.FC = () => {
  const {
    openBookId,
    directBook,
    books,
    bookmarks,
    annotations,
    typography,
    markdownTypography,
    presets,
    providers,
    sources,
    activeAiProviderId,
    privacyConfig,
    cleaningConfig,
    vocabulary,
    customFonts,
    setOpenBookId,
    openDirectBook,
    setLastReadingSession,
    saveDirectBookToLibrary,
    getBookBytes,
    getSourceSecret,
    updateBookMeta,
    updateProgress,
    addBookmark,
    removeBookmark,
    addAnnotation,
    removeAnnotation,
    addVocabularyItem,
    removeVocabularyItem,
    recordReadingSeconds,
    recordReadingHistory,
    setActiveAiProvider,
    setReaderBackgroundImage,
    updateTypography,
    updateMarkdownTypography,
    updateCleaningConfig,
    applyPreset,
    getProviderSecret,
    setAudioQueue,
    setAudioPlaying,
    setActiveTab,
    showToast,
  } = useAppStore();

  const book = useMemo(() => books.find((b) => b.id === openBookId) || null, [books, openBookId]);
  const isDirectMode = !book && !!directBook;
  const activeTitle = book?.title || directBook?.fileName.replace(/\.[^.]+$/, '') || '';
  const activeFormat = book?.format || directBook?.format || 'txt';

  const [parsed, setParsed] = useState<ParsedBook | null>(null);
  const [loadedChapter, setLoadedChapter] = useState<ParsedBook['chapters'][number] | null>(null);
  const [chapterLoading, setChapterLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [parseStage, setParseStage] = useState('正在准备打开...');
  const [parsePercent, setParsePercent] = useState(10);
  const [chapterIdx, setChapterIdx] = useState(0);
  const [pageIdx, setPageIdx] = useState(0);
  const [totalChapterPages, setTotalChapterPages] = useState(1);
  const [pendingLastPage, setPendingLastPage] = useState(false);
  const [pageTurnDir, setPageTurnDir] = useState<'next' | 'prev'>('next');
  const [pageTurnSeq, setPageTurnSeq] = useState(0);
  const [randomAnim, setRandomAnim] = useState<Exclude<PageTransitionId, 'random' | 'none'>>('slide');
  const [autoPlayActive, setAutoPlayActive] = useState(false);
  const [customBgUrl, setCustomBgUrl] = useState<string | null>(null);
  const [extractedCharacters, setExtractedCharacters] = useState<string[]>([]);
  const [selectedCharacter, setSelectedCharacter] = useState<string>('');
  const bgFileInputRef = useRef<HTMLInputElement | null>(null);

  const [showChrome, setShowChrome] = useState(false);
  const [drawer, setDrawer] = useState<null | 'toc' | 'theme' | 'ai' | 'search'>(null);
  const [tocTab, setTocTab] = useState<'chapters' | 'bookmarks' | 'notes' | 'vocab'>('chapters');
  const [fullSearchHits, setFullSearchHits] = useState<
    Array<{ chapterIndex: number; title: string; snippet: string }>
  >([]);
  const [fullSearching, setFullSearching] = useState(false);

  // Viewport dimensions for exact horizontal pagination & landscape dual-page
  const [vpSize, setVpSize] = useState({
    w: typeof window !== 'undefined' ? window.innerWidth : 390,
    h: typeof window !== 'undefined' ? window.innerHeight : 844,
  });

  // Search / AI / Selection state
  const [searchQuery, setSearchQuery] = useState('');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiReply, setAiReply] = useState<{ text: string; reasoning?: string } | null>(null);
  const [selectedQuote, setSelectedQuote] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [showNoteDialog, setShowNoteDialog] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const pageViewportRef = useRef<HTMLDivElement | null>(null);
  const paginatedContentRef = useRef<HTMLDivElement | null>(null);
  const touchStartRef = useRef<{ x: number; y: number; t: number } | null>(null);

  const activeTypography = useMemo(
    () => ({ ...typography, ...(book?.bookTypography || {}) }),
    [typography, book?.bookTypography]
  );
  const theme = READER_THEMES[activeTypography.theme] || READER_THEMES.paper;
  const customFontMatch = customFonts.find((f) => `custom:${f.id}` === activeTypography.fontFamily);
  const fontCss = customFontMatch
    ? `"${customFontMatch.name}", serif`
    : FONT_OPTIONS.find((f) => f.id === activeTypography.fontFamily)?.css || FONT_OPTIONS[1].css;

  // Load custom reader background image if configured
  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    const key = activeTypography.backgroundImageKey;
    if (!key) {
      setCustomBgUrl(null);
      return;
    }
    const cleanKey = key.split('?')[0];
    (async () => {
      try {
        const bytes = await readBinaryFile(cleanKey);
        if (!active || !bytes || !bytes.byteLength) {
          if (active) setCustomBgUrl(null);
          return;
        }
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        objectUrl = URL.createObjectURL(new Blob([copy]));
        setCustomBgUrl(objectUrl);
      } catch {
        if (active) setCustomBgUrl(null);
      }
    })();
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [activeTypography.backgroundImageKey]);

  // Record active reading duration every 15 seconds (B3)
  useEffect(() => {
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        recordReadingSeconds(15, book?.id);
      }
    }, 15000);
    return () => clearInterval(timer);
  }, [book?.id, directBook?.fileName, recordReadingSeconds]);

  const isMarkdown = activeFormat === 'md';
  const effectiveFontSize = isMarkdown ? markdownTypography.fontSize : activeTypography.fontSize;
  const effectiveLineHeight = isMarkdown
    ? markdownTypography.lineHeight
    : activeTypography.lineHeight;
  const effectiveCodeFontSize = Math.max(
    10,
    markdownTypography.fontSize + (markdownTypography.codeFontSizeOffset ?? -2)
  );
  const pageTransition: PageTransitionId = activeTypography.pageTransition || 'slide';
  const effectivePageTransition: Exclude<PageTransitionId, 'random'> =
    pageTransition === 'random' ? randomAnim : pageTransition;
  const autoTurnIntervalSec = activeTypography.autoTurnIntervalSec ?? 8;
  const autoScrollSpeed = activeTypography.autoScrollSpeed ?? 36;
  const padTop = activeTypography.marginTop ?? 14;
  const padBottom = activeTypography.marginBottom ?? 14;
  const bgImageOpacity = activeTypography.backgroundImageOpacity ?? 0.35;

  const isLandscape = vpSize.w > vpSize.h && vpSize.w >= 560;
  const isDualPage =
    activeTypography.readingMode === 'paginated' &&
    activeTypography.landscapeDualPage &&
    isLandscape;

  const padLeft = isLandscape
    ? activeTypography.landscapeMarginLeft ?? 56
    : isMarkdown
      ? markdownTypography.paddingHorizontal
      : activeTypography.marginHorizontal;
  const padRight = isLandscape
    ? activeTypography.landscapeMarginRight ?? 32
    : isMarkdown
      ? markdownTypography.paddingHorizontal
      : activeTypography.marginHorizontal;

  const bookBookmarks = useMemo(
    () => (book ? bookmarks.filter((b) => b.bookId === book.id) : []),
    [bookmarks, book?.id]
  );
  const bookAnnotations = useMemo(
    () => (book ? annotations.filter((a) => a.bookId === book.id) : []),
    [annotations, book?.id]
  );

  // Track window resize & orientation changes
  useEffect(() => {
    const onResize = () => {
      setVpSize({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  // Load & parse book (from sandbox library OR direct memory session)
  useEffect(() => {
    if (!book && !directBook) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setLoadedChapter(null);
      setParseStage('正在读取本地或云端缓存原书...');
      setParsePercent(12);
      try {
        const bytes = book ? await getBookBytes(book.id) : directBook?.bytes || null;
        const fileName = book ? book.fileName : directBook!.fileName;
        if (!bytes) {
          showToast('本地未找到该书原文件，请从文件源或备份重新下载');
          setOpenBookId(null);
          return;
        }
        const effectiveCleaning = book?.cleaningOverride
          ? { ...cleaningConfig, ...book.cleaningOverride }
          : cleaningConfig;
        const p = await parseBook(
          activeFormat,
          fileName,
          bytes,
          (stage, pct) => {
            if (!cancelled) {
              setParseStage(stage);
              setParsePercent(pct);
            }
          },
          {
            bookId: book?.id,
            cleaning: effectiveCleaning,
            txtChapterRegex: book?.txtChapterRegex,
          }
        );
        if (cancelled) return;
        setParsed(p);

        // Lazily backfill metadata & cover extracted from large/restored books on first open
        if (book && (p.coverDataUrl || p.author || (p.title && p.title !== book.title))) {
          const patch: Partial<Pick<typeof book, 'title' | 'author' | 'coverDataUrl'>> = {};
          if (p.coverDataUrl && !book.coverDataUrl) patch.coverDataUrl = p.coverDataUrl;
          if (p.author && !book.author) patch.author = p.author;
          if (p.title && book.title === book.fileName.replace(/\.[^.]+$/, '')) patch.title = p.title;
          if (Object.keys(patch).length > 0) {
            updateBookMeta(book.id, patch);
          }
        }

        const safeIdx = book
          ? Math.min(Math.max(0, book.progress?.chapterIndex || 0), Math.max(0, p.chapters.length - 1))
          : 0;
        setChapterIdx(safeIdx);
        setPageIdx(0);
      } catch (err) {
        showToast(err instanceof Error ? err.message : '打开书籍失败');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [book?.id, book?.txtChapterRegex, directBook, cleaningConfig]);

  // Render Mermaid diagrams in Markdown
  useEffect(() => {
    const el = paginatedContentRef.current || scrollContainerRef.current;
    if (!el || !parsed || parsed.format !== 'md') return;
    const nodes = el.querySelectorAll('.mermaid');
    if (!nodes.length) return;
    try {
      mermaid.initialize({
        startOnLoad: false,
        theme: theme.isDark ? 'dark' : 'default',
        securityLevel: 'strict',
      });
      void mermaid.run({ nodes: nodes as unknown as ArrayLike<HTMLElement> });
    } catch {
      // ignore invalid diagram syntax
    }
  }, [parsed, chapterIdx, theme.isDark, activeTypography.readingMode]);

  const totalChapters = parsed?.chapters.length || 1;
  const rawCurrentChapter = loadedChapter || parsed?.chapters[chapterIdx];
  const scriptMode = cleaningConfig.scriptConversion || 'none';
  const currentChapter = useMemo(() => {
    if (!rawCurrentChapter || scriptMode === 'none') return rawCurrentChapter;
    return {
      ...rawCurrentChapter,
      title: convertChineseScript(rawCurrentChapter.title, scriptMode),
      text: convertChineseScript(rawCurrentChapter.text, scriptMode),
      html: rawCurrentChapter.html
        ? convertChineseScriptInHtml(rawCurrentChapter.html, scriptMode)
        : rawCurrentChapter.html,
    };
  }, [rawCurrentChapter, scriptMode]);

  // Lazy-load current chapter (and prefetch next chapter) for instant EPUB/MOBI rendering
  useEffect(() => {
    if (!parsed || parsed.format === 'pdf') return;
    const ch = parsed.chapters[chapterIdx];
    if (!ch) return;
    if (ch.html !== undefined || !parsed.loadChapter) {
      setLoadedChapter(ch);
      return;
    }
    let cancelled = false;
    setChapterLoading(true);
    void parsed.loadChapter(chapterIdx).then((resolved) => {
      if (cancelled) return;
      setLoadedChapter(resolved);
      setChapterLoading(false);
      // Prefetch next chapter silently in background
      if (chapterIdx + 1 < parsed.chapters.length && parsed.loadChapter) {
        void parsed.loadChapter(chapterIdx + 1).catch(() => {});
      }
    });
    return () => {
      cancelled = true;
    };
  }, [parsed, chapterIdx]);

  const saveChapterProgress = useCallback(
    (idx: number, fraction: number) => {
      const clampedFrac = Math.min(1, Math.max(0, fraction));
      const overall = Math.min(1, Math.max(0, (idx + clampedFrac) / Math.max(1, totalChapters)));
      if (book) {
        updateProgress(book.id, {
          chapterIndex: idx,
          chapterFraction: clampedFrac,
          percent: overall,
        });
      }
      if (parsed) {
        recordReadingHistory({
          id: book ? book.id : `direct:${directBook?.fileName || activeTitle}`,
          bookId: book?.id,
          title: book?.title || parsed.title || activeTitle,
          author: book?.author || parsed.author || '未知作者',
          format: activeFormat,
          coverDataUrl: book?.coverDataUrl || parsed.coverDataUrl,
          progressPercent: Math.round(overall * 100),
          chapterIndex: idx,
          chapterTitle: parsed.chapters[idx]?.title,
          sourceRef: book?.sourceRef || directBook?.sourceRef,
        });
      }
    },
    [
      book?.id,
      book?.title,
      book?.author,
      book?.coverDataUrl,
      book?.sourceRef,
      directBook?.fileName,
      directBook?.sourceRef,
      activeTitle,
      activeFormat,
      parsed,
      totalChapters,
      updateProgress,
      recordReadingHistory,
    ]
  );

  // Measure horizontal pagination total spreads/pages whenever chapter, typography, or orientation changes
  useLayoutEffect(() => {
    if (activeTypography.readingMode !== 'paginated' || !parsed || parsed.format === 'pdf') return;
    const measure = () => {
      const vp = pageViewportRef.current;
      const content = paginatedContentRef.current;
      if (!vp || !content) return;
      const width = vp.clientWidth;
      if (width <= 0) return;
      const scrollW = content.scrollWidth;
      const spreads = Math.max(1, Math.ceil((scrollW - 2) / width));
      setTotalChapterPages(spreads);
      if (pendingLastPage) {
        setPageIdx(spreads - 1);
        setPendingLastPage(false);
      } else {
        setPageIdx((prev) => {
          if (book && book.progress?.chapterIndex === chapterIdx && prev === 0 && book.progress.chapterFraction > 0) {
            return Math.min(spreads - 1, Math.floor(book.progress.chapterFraction * spreads));
          }
          return Math.min(prev, spreads - 1);
        });
      }
    };
    const raf = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(raf);
  }, [
    parsed,
    chapterIdx,
    activeTypography.readingMode,
    effectiveFontSize,
    effectiveLineHeight,
    effectiveCodeFontSize,
    markdownTypography.style,
    markdownTypography.paddingHorizontal,
    markdownTypography.codeWrap,
    activeTypography.marginHorizontal,
    activeTypography.marginTop,
    activeTypography.marginBottom,
    activeTypography.landscapeMarginLeft,
    activeTypography.landscapeMarginRight,
    activeTypography.paragraphSpacing,
    activeTypography.fontFamily,
    activeTypography.textIndent,
    isDualPage,
    isLandscape,
    vpSize.w,
    vpSize.h,
    pendingLastPage,
    loadedChapter?.id,
    loadedChapter?.html,
  ]);

  // Restore scroll position in scroll mode
  useEffect(() => {
    if (activeTypography.readingMode !== 'scroll') return;
    const scroller = scrollContainerRef.current;
    if (!scroller || !book || !parsed || parsed.format === 'pdf') return;
    const frac =
      book.progress?.chapterIndex === chapterIdx ? book.progress.chapterFraction || 0 : 0;
    requestAnimationFrame(() => {
      const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      scroller.scrollTop = Math.round(maxScroll * frac);
    });
  }, [chapterIdx, parsed, activeTypography.readingMode]);

  // Auto-turn (paginated) & Auto-scroll (scroll mode)
  useEffect(() => {
    if (!autoPlayActive || !parsed || parsed.format === 'pdf' || parsed.format === 'cbz') return;

    if (activeTypography.readingMode === 'paginated') {
      const intervalMs = Math.max(2000, Math.min(60000, autoTurnIntervalSec * 1000));
      const id = setInterval(() => {
        if (pageIdx < totalChapterPages - 1) {
          const next = pageIdx + 1;
          setPageTurnDir('next');
          setPageTurnSeq((s) => s + 1);
          setPageIdx(next);
          saveChapterProgress(chapterIdx, (next + 1) / Math.max(1, totalChapterPages));
        } else if (chapterIdx < totalChapters - 1) {
          setPageTurnDir('next');
          setPageTurnSeq((s) => s + 1);
          setChapterIdx((c) => Math.min(c + 1, totalChapters - 1));
          setPageIdx(0);
          saveChapterProgress(Math.min(chapterIdx + 1, totalChapters - 1), 0);
        } else {
          setAutoPlayActive(false);
          showToast('已自动翻至全书末尾');
        }
      }, intervalMs);
      return () => clearInterval(id);
    }

    // Smooth auto-scroll in scroll mode
    let rafId = 0;
    let lastTs = performance.now();
    let carry = 0;
    const step = (now: number) => {
      const dt = Math.min(100, Math.max(0, now - lastTs));
      lastTs = now;
      const scroller = scrollContainerRef.current;
      if (scroller) {
        const maxScroll = scroller.scrollHeight - scroller.clientHeight;
        if (scroller.scrollTop < maxScroll - 2) {
          carry += (autoScrollSpeed * dt) / 1000;
          if (carry >= 1) {
            const delta = Math.floor(carry);
            carry -= delta;
            scroller.scrollTop += delta;
          }
        } else if (chapterIdx < totalChapters - 1) {
          setChapterIdx((c) => Math.min(c + 1, totalChapters - 1));
          scroller.scrollTop = 0;
        } else {
          setAutoPlayActive(false);
          showToast('已自动滚动至全书末尾');
          return;
        }
      }
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [
    autoPlayActive,
    activeTypography.readingMode,
    autoTurnIntervalSec,
    autoScrollSpeed,
    pageIdx,
    totalChapterPages,
    chapterIdx,
    totalChapters,
    parsed,
    saveChapterProgress,
    showToast,
  ]);

  if (!book && !directBook) return null;

  const closeReader = () => {
    setOpenBookId(null);
    openDirectBook(null);
  };

  const goToChapter = (nextIdx: number, toLastPage = false) => {
    if (!parsed) return;
    const clamped = Math.min(Math.max(0, nextIdx), parsed.chapters.length - 1);
    setPendingLastPage(toLastPage);
    setChapterIdx(clamped);
    setPageIdx(0);
    saveChapterProgress(clamped, toLastPage ? 0.99 : 0);
    if (activeTypography.readingMode === 'scroll') {
      scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
    void hapticImpact('light');
  };

  const bumpPageTransition = () => {
    setPageTurnSeq((s) => s + 1);
    if (pageTransition === 'random') {
      const next =
        RANDOM_TRANSITION_POOL[Math.floor(Math.random() * RANDOM_TRANSITION_POOL.length)];
      setRandomAnim(next);
    }
  };

  const toggleDarkLightTheme = () => {
    if (theme.isDark) {
      const target =
        activeTypography.lastLightTheme && !READER_THEMES[activeTypography.lastLightTheme]?.isDark
          ? activeTypography.lastLightTheme
          : 'paper';
      updateTypography({ theme: target, lastDarkTheme: activeTypography.theme });
      showToast(`已切换浅色背景：${READER_THEMES[target].nameZh}`);
    } else {
      const target =
        activeTypography.lastDarkTheme && READER_THEMES[activeTypography.lastDarkTheme]?.isDark
          ? activeTypography.lastDarkTheme
          : 'oled';
      updateTypography({ theme: target, lastLightTheme: activeTypography.theme });
      showToast(`已切换深色背景：${READER_THEMES[target].nameZh}`);
    }
    void hapticImpact('light');
  };

  const turnPrevPage = () => {
    if (activeTypography.readingMode === 'paginated') {
      if (pageIdx > 0) {
        const next = pageIdx - 1;
        setPageTurnDir('prev');
        bumpPageTransition();
        setPageIdx(next);
        saveChapterProgress(chapterIdx, next / Math.max(1, totalChapterPages));
        void hapticImpact('light');
      } else if (chapterIdx > 0) {
        setPageTurnDir('prev');
        bumpPageTransition();
        goToChapter(chapterIdx - 1, true);
      } else {
        showToast('已经是第一页');
      }
      return;
    }
    const scroller = scrollContainerRef.current;
    if (scroller && scroller.scrollTop > 20) {
      scroller.scrollBy({ top: -(scroller.clientHeight * 0.85), behavior: 'smooth' });
    } else if (chapterIdx > 0) {
      goToChapter(chapterIdx - 1);
    }
  };

  const turnNextPage = () => {
    if (activeTypography.readingMode === 'paginated') {
      if (pageIdx < totalChapterPages - 1) {
        const next = pageIdx + 1;
        setPageTurnDir('next');
        bumpPageTransition();
        setPageIdx(next);
        saveChapterProgress(chapterIdx, (next + 1) / Math.max(1, totalChapterPages));
        void hapticImpact('light');
      } else if (chapterIdx < totalChapters - 1) {
        setPageTurnDir('next');
        bumpPageTransition();
        goToChapter(chapterIdx + 1, false);
      } else {
        showToast('已读至全书末尾');
      }
      return;
    }
    const scroller = scrollContainerRef.current;
    if (scroller && scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 20) {
      scroller.scrollBy({ top: scroller.clientHeight * 0.85, behavior: 'smooth' });
    } else if (chapterIdx < totalChapters - 1) {
      goToChapter(chapterIdx + 1);
    }
  };

  const handleViewportTap = (e: React.MouseEvent<HTMLDivElement>) => {
    const sel = window.getSelection()?.toString().trim() || '';
    if (sel.length > 0) {
      setSelectedQuote(sel.slice(0, 400));
      return;
    }
    setSelectedQuote('');

    const target = e.target as HTMLElement;
    if (target.closest('a, button, input, textarea, pre, code')) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientX - rect.left) / rect.width;

    if (activeTypography.tapToTurn && ratio < 0.35) {
      if (showChrome) setShowChrome(false);
      turnPrevPage();
      return;
    }
    if (activeTypography.tapToTurn && ratio > 0.65) {
      if (showChrome) setShowChrome(false);
      turnNextPage();
      return;
    }
    setShowChrome((v) => !v);
    if (drawer) setDrawer(null);
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    touchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      t: Date.now(),
    };
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (activeTypography.readingMode !== 'paginated' || !touchStartRef.current) return;
    const start = touchStartRef.current;
    touchStartRef.current = null;
    const touch = e.changedTouches[0];
    if (!touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    const dt = Date.now() - start.t;
    if (dt < 600 && Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      if (dx < 0) turnNextPage();
      else turnPrevPage();
    }
  };

  const handleScroll = () => {
    const scroller = scrollContainerRef.current;
    if (!scroller || !parsed || parsed.format === 'pdf') return;
    const maxScroll = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
    saveChapterProgress(chapterIdx, scroller.scrollTop / maxScroll);
  };

  const handleAddBookmark = () => {
    if (!book) {
      showToast('直读模式请先点击右上角保存到书架再添加书签');
      return;
    }
    const frac =
      activeTypography.readingMode === 'paginated'
        ? pageIdx / Math.max(1, totalChapterPages)
        : scrollContainerRef.current
          ? scrollContainerRef.current.scrollTop /
            Math.max(1, scrollContainerRef.current.scrollHeight - scrollContainerRef.current.clientHeight)
          : 0;
    addBookmark({
      bookId: book.id,
      chapterIndex: chapterIdx,
      chapterFraction: frac,
      page: book.progress.page,
      label: currentChapter?.title || `第 ${book.progress.page || 1} 页`,
      excerpt: (currentChapter?.text || book.title).slice(0, 120),
    });
    void hapticImpact('medium');
    showToast('已添加书签');
  };

  const handleStartListen = () => {
    if (!currentChapter?.text) {
      showToast('当前章节暂无可朗读文本');
      return;
    }
    const segments = splitTextIntoSpeechSegments(currentChapter.text, 380);
    if (!segments.length) return;
    setAudioQueue(
      segments.map((text, idx) => ({
        id: `${book?.id || 'direct'}:${chapterIdx}:${idx}`,
        bookId: book?.id || 'direct',
        bookTitle: activeTitle,
        chapterIndex: chapterIdx,
        chapterTitle: currentChapter.title,
        segmentIndex: idx,
        text,
      })),
      0
    );
    setAudioPlaying(true);
    setLastReadingSession(book?.id || null, book ? null : directBook);
    closeReader();
    setActiveTab('audio');
    showToast(`已载入《${currentChapter.title}》共 ${segments.length} 段语音`);
  };

  const aiProviders = useMemo(() => providers.filter((p) => p.purpose === 'ai'), [providers]);
  const activeAiProfile =
    aiProviders.find((p) => p.id === activeAiProviderId) || aiProviders[0] || null;

  const handleRunAi = async (
    customPrompt?: string,
    mode?: 'default' | 'chapter-summary' | 'foreshadowing' | 'book-summary' | 'characters' | 'extract-characters' | 'character-focus',
    characterName?: string
  ) => {
    const profile = activeAiProfile;
    if (!profile) {
      showToast('请先在「设置 → AI 与语音」添加 AI 供应商配置');
      return;
    }
    const apiKey = await getProviderSecret(profile.id);
    if (!apiKey) {
      showToast('该 AI 配置尚未保存 API Key，请前往设置填写');
      return;
    }

    let contextBlock = '';
    let question = (customPrompt || aiPrompt).trim() || '请总结这一章节的核心内容与要点。';

    if (mode === 'book-summary' && parsed) {
      const tocOutline = parsed.chapters
        .slice(0, 80)
        .map((c, i) => `${i + 1}. ${c.title}`)
        .join('\n');
      const currentExcerpt = (currentChapter?.text || '').slice(0, 2600);
      const firstExcerpt = (parsed.chapters[0]?.text || '').slice(0, 1200);
      contextBlock = `全书共 ${parsed.chapters.length} 章。\n目录结构（前 80 章）：\n${tocOutline}\n\n开篇摘录：\n${firstExcerpt}\n\n当前阅读章节（${currentChapter?.title || ''}）摘录：\n${currentExcerpt}`;
      question =
        '请结合全书目录结构、开篇与当前章节内容，系统总结全书的主线剧情、核心主题、结构脉络与阶段看点。';
    } else {
      const excerpt = (selectedQuote || currentChapter?.text || '').slice(0, 6500);
      contextBlock = `章节：${currentChapter?.title || ''}\n\n正文摘录：\n${excerpt}`;
      if (mode === 'chapter-summary') {
        question = '请简明扼要地总结本章的核心剧情、关键事件与主要推进要点。';
      } else if (mode === 'foreshadowing') {
        question =
          '请深度分析本章中埋下的伏笔、细节暗示、人物微表情/潜台词、悬念线索以及可能对后续剧情产生的影响，分条列出。';
      } else if (mode === 'characters') {
        question =
          '请对本章出场的重点人物进行深度人物分析，包括性格特征、行为动机、心理变化、人物关系及冲突点。';
      } else if (mode === 'extract-characters') {
        question =
          '请提取本章中出现的所有人物角色，每行严格按「角色名：一句话身份/在本章的作用」格式列出，只列人物列表，便于快速选择查看。';
      } else if (mode === 'character-focus' && characterName) {
        question = `请重点分析人物「${characterName}」在本章中的表现、性格特点、内在动机、与其他角色的关系以及可能的后续走向。`;
      }
    }

    setAiLoading(true);
    setAiReply(null);
    try {
      const res = await runAiAnalysis({
        profile,
        apiKey,
        userPrompt: `书名：《${activeTitle}》\n${contextBlock}\n\n任务要求：${question}`,
      });
      setAiReply({ text: res.text, reasoning: res.reasoning });
      if (mode === 'extract-characters') {
        const names = extractCharacterNamesFromAiText(res.text);
        setExtractedCharacters(names);
        setSelectedCharacter('');
        if (names.length > 0) {
          showToast(`已提取 ${names.length} 位人物，点击姓名可快速分析`);
        }
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'AI 分析失败');
    } finally {
      setAiLoading(false);
    }
  };

  const handleTranslateAi = async (targetLang: 'zh' | 'en') => {
    const prompt =
      targetLang === 'zh'
        ? '请将以下文本准确、流畅地翻译为简体中文。保留原有段落结构，仅输出译文，不要附加多余解释。'
        : 'Translate the following text accurately and naturally into English. Preserve paragraph structure and output only the translation.';
    await handleRunAi(prompt);
  };

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || !parsed || parsed.format === 'pdf') return [];
    const hits: Array<{ chapterIndex: number; title: string; snippet: string }> = [];
    for (const ch of parsed.chapters) {
      const idx = ch.text.toLowerCase().indexOf(q);
      if (idx >= 0) {
        hits.push({
          chapterIndex: ch.index,
          title: ch.title,
          snippet: ch.text.slice(Math.max(0, idx - 30), idx + q.length + 60),
        });
      }
      if (hits.length >= 60) break;
    }
    return hits;
  }, [searchQuery, parsed]);

  const progressPercent = book
    ? Math.round((book.progress.percent || 0) * 100)
    : Math.round(((chapterIdx + (pageIdx + 1) / Math.max(1, totalChapterPages)) / Math.max(1, totalChapters)) * 100);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col overflow-hidden"
      style={{
        backgroundColor: theme.bg,
        backgroundImage: customBgUrl ? undefined : theme.bgPattern,
        color: theme.text,
      }}
    >
      {/* Custom Background Image Layer */}
      {customBgUrl && (
        <>
          <div
            className="pointer-events-none absolute inset-0 bg-cover bg-center z-0"
            style={{ backgroundImage: `url(${customBgUrl})` }}
          />
          <div
            className="pointer-events-none absolute inset-0 z-0"
            style={{
              backgroundColor: theme.bg,
              opacity: Math.max(0.1, Math.min(0.92, 1 - bgImageOpacity)),
            }}
          />
        </>
      )}

      {/* Hidden input for custom background image selection */}
      <input
        ref={bgFileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          if (file.size > 16 * 1024 * 1024) {
            showToast('背景图片请控制在 16 MB 以内');
            return;
          }
          const bytes = new Uint8Array(await file.arrayBuffer());
          await setReaderBackgroundImage(bytes);
          showToast('已设置自定义阅读背景图片');
        }}
      />

      {/* Minimal Status Bar (always visible when chrome is hidden) */}
      {!showChrome && parsed && parsed.format !== 'pdf' && (
        <div
          className="relative z-10 pt-safe px-5 pb-1 flex items-center justify-between text-[11px] shrink-0 select-none"
          style={{ color: theme.muted }}
        >
          <span className="truncate pr-3">{currentChapter?.title || activeTitle}</span>
          <span className="tabular-nums shrink-0">
            {activeTypography.readingMode === 'paginated'
              ? `${pageIdx + 1}/${totalChapterPages} · ${progressPercent}%`
              : `${progressPercent}%`}
          </span>
        </div>
      )}

      {/* Top Floating Chrome */}
      {showChrome && (
        <header
          className="fixed inset-x-0 top-0 z-30 pt-safe px-3 pb-2.5 flex items-center justify-between border-b backdrop-blur-xl"
          style={{
            background: theme.surface + 'ec',
            borderColor: theme.border,
          }}
        >
          <button
            type="button"
            onClick={closeReader}
            className="p-2 rounded-full active:scale-90 transition"
            aria-label="返回"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="flex-1 min-w-0 px-2 text-center">
            <div className="text-xs font-semibold truncate">
              {activeTitle} {isDirectMode ? '（直读）' : ''}
            </div>
            <div className="text-[10px] opacity-65 truncate">
              {parsed?.format === 'pdf'
                ? `第 ${book?.progress.page || 1} / ${book?.progress.totalPages || '-'} 页`
                : `${currentChapter?.title || ''} · ${pageIdx + 1}/${totalChapterPages}`}
            </div>
          </div>
          <div className="flex items-center gap-1">
            {isDirectMode && (
              <button
                type="button"
                onClick={async () => {
                  await saveDirectBookToLibrary();
                  showToast('已保存到本地书架');
                }}
                className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-600 text-white text-[11px] font-medium"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                存书架
              </button>
            )}
            {parsed?.format !== 'pdf' && (
              <button
                type="button"
                onClick={() => setDrawer(drawer === 'search' ? null : 'search')}
                className="p-2 rounded-full"
                aria-label="搜索"
              >
                <Search className="w-4 h-4" />
              </button>
            )}
            {!isDirectMode && book && (
              <button
                type="button"
                onClick={() => {
                  const nextHidden = !book.hidden;
                  updateBookMeta(book.id, { hidden: nextHidden });
                  void hapticImpact('medium');
                  if (nextHidden && privacyConfig.hideProtectedDirs) {
                    showToast('已私密隐藏此书（可在设置中关闭无痕模式恢复）');
                    closeReader();
                  } else {
                    showToast(nextHidden ? '已标记为私密隐藏图书' : '已取消隐藏此书');
                  }
                }}
                className="p-2 rounded-full"
                title={book.hidden ? '取消隐藏此书' : '私密隐藏此书'}
                aria-label={book.hidden ? '取消隐藏此书' : '私密隐藏此书'}
              >
                {book.hidden ? <Eye className="w-4 h-4 text-amber-500" /> : <EyeOff className="w-4 h-4" />}
              </button>
            )}
            {!isDirectMode && (
              <button
                type="button"
                onClick={handleAddBookmark}
                className="p-2 rounded-full"
                aria-label="添加书签"
              >
                <Bookmark className="w-4 h-4" />
              </button>
            )}
          </div>
        </header>
      )}

      {/* Main Content Area */}
      {loading || chapterLoading ? (
        <div className="flex-1 flex flex-col items-center justify-center px-8 gap-3">
          <div className="text-sm font-medium opacity-85 truncate max-w-xs">
            《{activeTitle}》
          </div>
          <div className="w-56 h-1.5 rounded-full bg-black/10 dark:bg-white/15 overflow-hidden">
            <div
              className="h-full bg-amber-600 transition-all duration-200 rounded-full"
              style={{ width: `${chapterLoading ? 88 : Math.max(8, parsePercent)}%` }}
            />
          </div>
          <div className="text-xs opacity-60 tabular-nums">
            {chapterLoading ? '正在加载当前章节...' : `${parseStage} ${parsePercent}%`}
          </div>
        </div>
      ) : parsed?.format === 'pdf' && parsed.pdfBytes ? (
        <PdfReaderView
          bytes={parsed.pdfBytes}
          initialPage={book?.progress.page || 1}
          theme={theme}
          onPageChange={(page, total) => {
            if (book) {
              updateProgress(book.id, {
                page,
                totalPages: total,
                percent: total > 0 ? page / total : 0,
              });
            }
          }}
          onToggleChrome={() => setShowChrome((v) => !v)}
        />
      ) : parsed?.format === 'cbz' && parsed.comicPages ? (
        <ComicReaderView
          pages={parsed.comicPages}
          initialPage={book?.progress.chapterIndex || 0}
          direction={book?.comicDirection || 'vertical'}
          onChangeDirection={(dir) => {
            if (book) updateBookMeta(book.id, { comicDirection: dir });
          }}
          onPageChange={(idx) => {
            if (book) {
              updateProgress(book.id, {
                chapterIndex: idx,
                chapterFraction: 0,
                percent: parsed.comicPages!.length > 0 ? (idx + 1) / parsed.comicPages!.length : 0,
              });
            }
          }}
          onToggleChrome={() => setShowChrome((v) => !v)}
        />
      ) : activeTypography.readingMode === 'paginated' ? (
        /* TRUE HORIZONTAL PAGINATED MODE (NO VERTICAL DRAG, LEFT/RIGHT TAP & SWIPE, LANDSCAPE DUAL-PAGE) */
        <div
          ref={pageViewportRef}
          onClick={handleViewportTap}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          className="relative flex-1 overflow-hidden touch-none select-text pb-safe"
        >
          {/* Center spine subtle divider in landscape dual-page mode */}
          {isDualPage && (
            <div
              className="pointer-events-none absolute inset-y-4 left-1/2 w-px z-10 opacity-30"
              style={{ background: theme.border }}
            />
          )}

          <div
            ref={paginatedContentRef}
            key={
              effectivePageTransition !== 'slide' && effectivePageTransition !== 'none'
                ? `pt-${pageTurnSeq}`
                : undefined
            }
            className={`reader-prose h-full ${
              effectivePageTransition === 'slide'
                ? 'transition-transform duration-300 ease-out'
                : effectivePageTransition === 'fade'
                  ? 'page-anim-fade'
                  : effectivePageTransition === 'curl'
                    ? pageTurnDir === 'next'
                      ? 'page-anim-curl-next'
                      : 'page-anim-curl-prev'
                    : effectivePageTransition === 'flip'
                      ? pageTurnDir === 'next'
                        ? 'page-anim-flip-next'
                        : 'page-anim-flip-prev'
                      : effectivePageTransition === 'zoom'
                        ? pageTurnDir === 'next'
                          ? 'page-anim-zoom-next'
                          : 'page-anim-zoom-prev'
                        : effectivePageTransition === 'depth'
                          ? pageTurnDir === 'next'
                            ? 'page-anim-depth-next'
                            : 'page-anim-depth-prev'
                          : ''
            } ${activeTypography.textIndent && !isMarkdown ? 'indent-paragraphs' : ''} ${
              isMarkdown
                ? `md-prose md-style-${markdownTypography.style} ${
                    markdownTypography.codeWrap ? 'md-code-wrap' : ''
                  }`
                : ''
            }`}
            style={
              {
                height: '100%',
                columnWidth: isDualPage
                  ? `${Math.max(160, Math.floor((vpSize.w - padLeft - padRight - 36) / 2))}px`
                  : `${Math.max(200, vpSize.w - padLeft - padRight)}px`,
                columnGap: isDualPage ? '36px' : `${padLeft + padRight}px`,
                columnFill: 'auto',
                paddingLeft: `${padLeft}px`,
                paddingRight: `${padRight}px`,
                paddingTop: `${padTop}px`,
                paddingBottom: `${padBottom}px`,
                fontFamily: fontCss,
                fontSize: `${effectiveFontSize}px`,
                lineHeight: effectiveLineHeight,
                '--reader-para-spacing': `${activeTypography.paragraphSpacing}px`,
                '--md-code-font-size': `${effectiveCodeFontSize}px`,
                transform: `translate3d(-${pageIdx * vpSize.w}px, 0, 0)`,
              } as React.CSSProperties
            }
          >
            {currentChapter?.html ? (
              <div dangerouslySetInnerHTML={{ __html: currentChapter.html }} />
            ) : (
              <p>{currentChapter?.text}</p>
            )}
          </div>
        </div>
      ) : (
        /* SCROLL MODE (OPTIONAL) — NO REDUNDANT BOTTOM PREV/NEXT BUTTONS */
        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          onClick={handleViewportTap}
          className="relative z-10 flex-1 overflow-y-auto"
          style={{ paddingTop: `${padTop}px`, paddingBottom: `${Math.max(24, padBottom + 24)}px` }}
        >
          <article
            className={`reader-prose mx-auto ${isMarkdown ? 'max-w-3xl' : 'max-w-2xl'} ${
              activeTypography.textIndent && !isMarkdown ? 'indent-paragraphs' : ''
            } ${
              isMarkdown
                ? `md-prose md-style-${markdownTypography.style} ${
                    markdownTypography.codeWrap ? 'md-code-wrap' : ''
                  }`
                : ''
            }`}
            style={
              {
                fontFamily: fontCss,
                fontSize: `${effectiveFontSize}px`,
                lineHeight: effectiveLineHeight,
                paddingLeft: `${padLeft}px`,
                paddingRight: `${padRight}px`,
                '--reader-para-spacing': `${activeTypography.paragraphSpacing}px`,
                '--md-code-font-size': `${effectiveCodeFontSize}px`,
              } as React.CSSProperties
            }
          >
            {currentChapter?.html ? (
              <div dangerouslySetInnerHTML={{ __html: currentChapter.html }} />
            ) : (
              <p>{currentChapter?.text}</p>
            )}
          </article>
        </div>
      )}

      {/* Floating Auto-Scroll / Auto-Turn Status Pill */}
      {autoPlayActive && !showChrome && (
        <button
          type="button"
          onClick={() => setAutoPlayActive(false)}
          className="fixed right-4 bottom-8 z-30 flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-600/90 text-white text-[11px] font-semibold shadow-lg backdrop-blur-md active:scale-95 transition"
        >
          <Pause className="w-3.5 h-3.5" />
          <span>
            {activeTypography.readingMode === 'paginated'
              ? `自动翻页 ${autoTurnIntervalSec}s`
              : `自动滚动 ${autoScrollSpeed}`}
          </span>
        </button>
      )}

      {/* Selection Floating Action Pill */}
      {selectedQuote && (
        <div
          className="fixed bottom-24 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 px-3 py-2 rounded-full shadow-xl border backdrop-blur-md"
          style={{ background: theme.surface, borderColor: theme.border }}
        >
          {!isDirectMode && (
            <button
              type="button"
              onClick={() => setShowNoteDialog(true)}
              className="flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-amber-500/15 text-amber-600"
            >
              <MessageSquareText className="w-3.5 h-3.5" />
              批注
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setDrawer('ai');
              void handleTranslateAi('zh');
            }}
            className="flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-500/15 text-emerald-600"
          >
            <Languages className="w-3.5 h-3.5" />
            译中文
          </button>
          <button
            type="button"
            onClick={() => {
              setDrawer('ai');
              void handleTranslateAi('en');
            }}
            className="flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-indigo-500/15 text-indigo-600"
          >
            <Languages className="w-3.5 h-3.5" />
            译英文
          </button>
          <button
            type="button"
            onClick={() => {
              setDrawer('ai');
              void handleRunAi('请结合上下文解释这段选中的文字。');
            }}
            className="flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-sky-500/15 text-sky-600"
          >
            <Sparkles className="w-3.5 h-3.5" />
            问 AI
          </button>
          <button type="button" onClick={() => setSelectedQuote('')} className="p-1 opacity-60">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Annotation Modal */}
      {showNoteDialog && book && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-4">
          <div
            className="w-full max-w-md rounded-3xl p-5 space-y-3 shadow-2xl"
            style={{ background: theme.surface, color: theme.text }}
          >
            <h3 className="text-sm font-bold">添加阅读批注</h3>
            <blockquote className="text-xs opacity-75 border-l-2 border-amber-500 pl-2.5 line-clamp-3">
              {selectedQuote}
            </blockquote>
            <textarea
              rows={3}
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder="写下你的想法或笔记..."
              className="w-full rounded-xl p-3 text-sm bg-black/5 dark:bg-white/5 outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNoteDialog(false)}
                className="px-4 py-2 rounded-full text-xs opacity-75"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  addAnnotation({
                    bookId: book.id,
                    chapterIndex: chapterIdx,
                    chapterFraction: pageIdx / Math.max(1, totalChapterPages),
                    quote: selectedQuote,
                    note: noteInput.trim(),
                    color: 'amber',
                  });
                  setNoteInput('');
                  setSelectedQuote('');
                  setShowNoteDialog(false);
                  showToast('批注已保存');
                }}
                className="px-4 py-2 rounded-full text-xs font-semibold bg-amber-600 text-white"
              >
                保存批注
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Right Floating Quick Actions (Shown only when center-tapped / showChrome) */}
      {showChrome && !drawer && (
        <div className="fixed right-3.5 bottom-44 z-30 flex flex-col items-center gap-3">
          {parsed?.format !== 'pdf' && (
            <button
              type="button"
              onClick={handleStartListen}
              title="语音听书"
              className="w-11 h-11 rounded-full flex items-center justify-center backdrop-blur-xl shadow-lg border border-white/15 bg-black/55 text-white active:scale-90 transition"
            >
              <Headphones className="w-5 h-5" />
            </button>
          )}
          <button
            type="button"
            onClick={toggleDarkLightTheme}
            title={theme.isDark ? '切换浅色背景' : '切换深色背景'}
            className="w-11 h-11 rounded-full flex items-center justify-center backdrop-blur-xl shadow-lg border border-white/15 bg-black/55 text-white active:scale-90 transition"
          >
            {theme.isDark ? <Sun className="w-5 h-5 text-amber-300" /> : <Moon className="w-5 h-5" />}
          </button>
          <button
            type="button"
            onClick={async () => {
              if (isDirectMode) {
                await saveDirectBookToLibrary();
                void hapticImpact('medium');
                showToast('已添加到本地书架');
              } else {
                showToast('该书已在你的书架中');
              }
            }}
            title={isDirectMode ? '添加到书架' : '已在书架'}
            className={`w-11 h-11 rounded-full flex items-center justify-center backdrop-blur-xl shadow-lg border active:scale-90 transition ${
              isDirectMode
                ? 'border-amber-400/50 bg-amber-600/85 text-white'
                : 'border-white/15 bg-black/55 text-emerald-300'
            }`}
          >
            {isDirectMode ? <Plus className="w-5 h-5" /> : <Check className="w-5 h-5" />}
          </button>
        </div>
      )}

      {/* Translucent Floating Progress Scrubber Bar (Hidden by default, shown on center tap) */}
      {showChrome && !drawer && parsed && parsed.format !== 'pdf' && (
        <div className="fixed inset-x-3.5 bottom-[84px] z-30 pb-safe pointer-events-auto">
          <div className="rounded-full px-3 py-2.5 flex items-center gap-2.5 backdrop-blur-xl shadow-xl border border-white/15 bg-black/55 text-white">
            <button
              type="button"
              disabled={chapterIdx <= 0}
              onClick={() => goToChapter(chapterIdx - 1)}
              className="p-1 rounded-full disabled:opacity-30 active:scale-90 transition"
              aria-label="上一章"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <div className="flex-1 flex flex-col gap-0.5 min-w-0">
              <input
                type="range"
                min={0}
                max={totalChapters > 1 ? totalChapters - 1 : Math.max(1, totalChapterPages - 1)}
                value={totalChapters > 1 ? chapterIdx : pageIdx}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (totalChapters > 1) {
                    goToChapter(v);
                  } else if (activeTypography.readingMode === 'paginated') {
                    setPageIdx(v);
                    saveChapterProgress(0, (v + 1) / Math.max(1, totalChapterPages));
                  } else {
                    const scroller = scrollContainerRef.current;
                    if (scroller) {
                      const maxS = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
                      scroller.scrollTop = (v / Math.max(1, totalChapterPages - 1)) * maxS;
                    }
                  }
                }}
                className="w-full h-2 accent-sky-400 cursor-pointer"
              />
              <div className="flex items-center justify-between text-[10px] text-white/75 px-0.5 tabular-nums">
                <span className="truncate max-w-[68%]">{currentChapter?.title || activeTitle}</span>
                <span>
                  {progressPercent}% ·{' '}
                  {totalChapters > 1
                    ? `${chapterIdx + 1}/${totalChapters}章`
                    : `${pageIdx + 1}/${totalChapterPages}页`}
                </span>
              </div>
            </div>
            <button
              type="button"
              disabled={chapterIdx >= totalChapters - 1}
              onClick={() => goToChapter(chapterIdx + 1)}
              className="p-1 rounded-full disabled:opacity-30 active:scale-90 transition"
              aria-label="下一章"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}

      {/* Bottom Floating Chrome */}
      {showChrome && (
        <footer
          className="fixed inset-x-3.5 bottom-2 z-30 pb-safe rounded-3xl px-2 py-1.5 border backdrop-blur-xl shadow-xl"
          style={{
            background: theme.surface + 'e6',
            borderColor: theme.border,
          }}
        >
          <div className="grid grid-cols-5 gap-1 text-center">
            <button
              type="button"
              onClick={() => setDrawer(drawer === 'toc' ? null : 'toc')}
              className="flex flex-col items-center py-1.5 gap-1 text-[11px]"
            >
              <List className="w-5 h-5" />
              <span>目录</span>
            </button>
            <button
              type="button"
              onClick={() => setDrawer(drawer === 'theme' ? null : 'theme')}
              className="flex flex-col items-center py-1.5 gap-1 text-[11px]"
            >
              <Type className="w-5 h-5" />
              <span>排版</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const next = !autoPlayActive;
                setAutoPlayActive(next);
                if (next) setShowChrome(false);
                showToast(
                  next
                    ? activeTypography.readingMode === 'paginated'
                      ? `已开启自动翻页（每 ${autoTurnIntervalSec} 秒）`
                      : `已开启自动滚动（速度 ${autoScrollSpeed}）`
                    : '已停止自动阅读'
                );
              }}
              className={`flex flex-col items-center py-1.5 gap-1 text-[11px] ${
                autoPlayActive ? 'text-amber-600 font-semibold' : ''
              }`}
            >
              {autoPlayActive ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
              <span>{autoPlayActive ? '停止' : '自动'}</span>
            </button>
            <button
              type="button"
              onClick={() => setDrawer(drawer === 'ai' ? null : 'ai')}
              className="flex flex-col items-center py-1.5 gap-1 text-[11px]"
            >
              <Sparkles className="w-5 h-5" />
              <span>AI 助手</span>
            </button>
            <button
              type="button"
              onClick={handleStartListen}
              className="flex flex-col items-center py-1.5 gap-1 text-[11px]"
            >
              <Headphones className="w-5 h-5" />
              <span>听书</span>
            </button>
          </div>
        </footer>
      )}

      {/* TOC / Bookmarks / Notes Drawer */}
      {drawer === 'toc' && (
        <div
          className="fixed inset-x-0 bottom-0 z-40 max-h-[72vh] rounded-t-3xl border-t shadow-2xl flex flex-col pb-safe"
          style={{ background: theme.surface, borderColor: theme.border }}
        >
          <div className="flex items-center justify-between px-5 py-3.5 border-b" style={{ borderColor: theme.border }}>
            <div className="flex items-center gap-1.5 text-xs font-semibold overflow-x-auto">
              {(['chapters', 'bookmarks', 'notes', 'vocab'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setTocTab(tab)}
                  className={`px-2.5 py-1 rounded-full shrink-0 ${
                    tocTab === tab ? 'bg-amber-600 text-white' : 'opacity-65'
                  }`}
                >
                  {tab === 'chapters'
                    ? `目录 (${parsed?.chapters.length || 0})`
                    : tab === 'bookmarks'
                      ? `书签 (${bookBookmarks.length})`
                      : tab === 'notes'
                        ? `批注 (${bookAnnotations.length})`
                        : `生词 (${vocabulary.length})`}
                </button>
              ))}
            </div>
            <button type="button" onClick={() => setDrawer(null)} className="p-1 opacity-70">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="overflow-y-auto p-3 space-y-1 flex-1">
            {tocTab === 'chapters' &&
              parsed?.chapters.map((ch) => (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => {
                    goToChapter(ch.index);
                    setDrawer(null);
                  }}
                  className={`w-full text-left px-3.5 py-2.5 rounded-xl text-sm flex items-center justify-between ${
                    ch.index === chapterIdx ? 'bg-amber-500/15 font-semibold text-amber-600' : ''
                  }`}
                  style={{ paddingLeft: `${12 + (ch.level - 1) * 14}px` }}
                >
                  <span className="truncate">{ch.title}</span>
                </button>
              ))}
            {tocTab === 'bookmarks' &&
              (bookBookmarks.length === 0 ? (
                <p className="text-center text-xs opacity-60 py-8">暂无书签</p>
              ) : (
                bookBookmarks.map((bm) => (
                  <div
                    key={bm.id}
                    className="p-3 rounded-xl border flex items-start justify-between gap-2"
                    style={{ borderColor: theme.border }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        goToChapter(bm.chapterIndex);
                        setDrawer(null);
                      }}
                      className="text-left flex-1 min-w-0"
                    >
                      <div className="text-xs font-semibold truncate">{bm.label}</div>
                      <div className="text-[11px] opacity-65 line-clamp-2 mt-0.5">{bm.excerpt}</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => removeBookmark(bm.id)}
                      className="opacity-50 hover:text-red-500 p-1"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              ))}
            {tocTab === 'notes' && (
              <div className="space-y-2">
                {book && bookAnnotations.length > 0 && (
                  <div className="flex items-center gap-2 pb-1">
                    <button
                      type="button"
                      onClick={() => {
                        const md = exportBookNotesMarkdown(book, bookAnnotations, bookBookmarks);
                        const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `${book.title}-笔记.md`;
                        a.click();
                        URL.revokeObjectURL(url);
                        showToast('已导出 Markdown 读书笔记');
                      }}
                      className="flex-1 py-1.5 rounded-xl bg-amber-500/15 text-amber-600 text-xs font-semibold flex items-center justify-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      导出 Markdown
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const json = exportBookNotesJson(book, bookAnnotations, bookBookmarks);
                        const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `${book.title}-notes.json`;
                        a.click();
                        URL.revokeObjectURL(url);
                        showToast('已导出 JSON 笔记');
                      }}
                      className="px-3 py-1.5 rounded-xl bg-black/5 dark:bg-white/10 text-xs font-semibold"
                    >
                      JSON
                    </button>
                  </div>
                )}
                {bookAnnotations.length === 0 ? (
                  <p className="text-center text-xs opacity-60 py-8">长按选中文字即可添加批注</p>
                ) : (
                  bookAnnotations.map((an) => (
                    <div
                      key={an.id}
                      className="p-3 rounded-xl border space-y-1.5"
                      style={{ borderColor: theme.border }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <blockquote
                          onClick={() => {
                            goToChapter(an.chapterIndex);
                            setDrawer(null);
                          }}
                          className="text-xs border-l-2 border-amber-500 pl-2 opacity-80 cursor-pointer line-clamp-3"
                        >
                          {an.quote}
                        </blockquote>
                        <div className="flex items-center gap-1 shrink-0">
                          {book && sources.some((s) => s.type === 'memos') && (
                            <button
                              type="button"
                              title="一键发送到 Memos"
                              onClick={async () => {
                                const memoSrc = sources.find((s) => s.type === 'memos');
                                if (!memoSrc) return;
                                try {
                                  const secret = await getSourceSecret(memoSrc.id);
                                  const content = formatAnnotationForMemos(book, an);
                                  await new MemosSource({
                                    baseUrl: memoSrc.baseUrl,
                                    token: secret,
                                  }).createPrivateMemo(content);
                                  showToast('已发送到 Memos 私有笔记');
                                } catch (err) {
                                  showToast(err instanceof Error ? err.message : '发送 Memos 失败');
                                }
                              }}
                              className="p-1 text-amber-600"
                            >
                              <Send className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => removeAnnotation(an.id)}
                            className="opacity-50 hover:text-red-500 p-1"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      {an.note && <p className="text-xs font-medium">{an.note}</p>}
                    </div>
                  ))
                )}
              </div>
            )}
            {tocTab === 'vocab' && (
              <div className="space-y-2">
                {vocabulary.length === 0 ? (
                  <p className="text-center text-xs opacity-60 py-8">选中生词并在 AI 助手中可一键收藏至生词本</p>
                ) : (
                  vocabulary.map((v) => (
                    <div
                      key={v.id}
                      className="p-3 rounded-xl border flex items-start justify-between gap-2 text-xs"
                      style={{ borderColor: theme.border }}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="font-bold text-amber-600">{v.word}</div>
                        {v.meaning && <div className="opacity-80 whitespace-pre-wrap">{v.meaning}</div>}
                        {v.bookTitle && <div className="text-[10px] opacity-55">《{v.bookTitle}》</div>}
                      </div>
                      <button
                        type="button"
                        onClick={() => removeVocabularyItem(v.id)}
                        className="opacity-50 hover:text-red-500 p-1 shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Typography & Theme Drawer */}
      {drawer === 'theme' && (
        <div
          className="fixed inset-x-0 bottom-0 z-40 rounded-t-3xl border-t shadow-2xl p-5 pb-safe space-y-4 max-h-[78vh] overflow-y-auto"
          style={{ background: theme.surface, borderColor: theme.border }}
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold">排版与阅读设置</h3>
            <button type="button" onClick={() => setDrawer(null)} className="p-1 opacity-70">
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Reading Mode Switch */}
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: 'paginated', label: '水平分页（点左右翻页）' },
                { id: 'scroll', label: '上下滚动阅读' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => updateTypography({ readingMode: m.id })}
                className={`py-2 px-3 rounded-xl border text-xs font-semibold ${
                  activeTypography.readingMode === m.id
                    ? 'border-amber-500 bg-amber-500/15 text-amber-600'
                    : ''
                }`}
                style={{
                  borderColor: activeTypography.readingMode === m.id ? undefined : theme.border,
                }}
              >
                {m.label}
              </button>
            ))}
          </div>

          {/* Page Turn Transition Animations (paginated mode) */}
          {activeTypography.readingMode === 'paginated' && (
            <div className="space-y-1.5 text-xs">
              <div className="text-[11px] opacity-65">翻页切换动画（支持多种效果随机切换）</div>
              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    ['slide', '滑动'],
                    ['fade', '淡入'],
                    ['curl', '覆盖'],
                    ['flip', '3D翻折'],
                    ['zoom', '缩放'],
                    ['depth', '景深'],
                    ['random', '随机切换'],
                    ['none', '无动画'],
                  ] as Array<[PageTransitionId, string]>
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => updateTypography({ pageTransition: id })}
                    className={`py-1.5 rounded-xl border text-[11px] font-medium ${
                      pageTransition === id
                        ? 'border-amber-500 bg-amber-500/15 text-amber-600 font-semibold'
                        : ''
                    }`}
                    style={{ borderColor: pageTransition === id ? undefined : theme.border }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Auto-Turn / Auto-Scroll Interval & Speed */}
          <div className="p-3 rounded-2xl bg-black/5 dark:bg-white/5 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold">
                {activeTypography.readingMode === 'paginated'
                  ? `自动翻页间隔 (${autoTurnIntervalSec} 秒)`
                  : `自动滚动速度 (${autoScrollSpeed} px/s)`}
              </span>
              <button
                type="button"
                onClick={() => {
                  const next = !autoPlayActive;
                  setAutoPlayActive(next);
                  if (next) {
                    setDrawer(null);
                    setShowChrome(false);
                  }
                }}
                className={`px-3 py-1 rounded-full text-[11px] font-semibold ${
                  autoPlayActive ? 'bg-rose-600 text-white' : 'bg-amber-600 text-white'
                }`}
              >
                {autoPlayActive ? '停止自动阅读' : '立即开始'}
              </button>
            </div>
            {activeTypography.readingMode === 'paginated' ? (
              <input
                type="range"
                min={2}
                max={60}
                step={1}
                value={autoTurnIntervalSec}
                onChange={(e) => updateTypography({ autoTurnIntervalSec: Number(e.target.value) })}
                className="w-full accent-amber-600"
              />
            ) : (
              <input
                type="range"
                min={12}
                max={120}
                step={4}
                value={autoScrollSpeed}
                onChange={(e) => updateTypography({ autoScrollSpeed: Number(e.target.value) })}
                className="w-full accent-amber-600"
              />
            )}
          </div>

          {/* Independent Markdown Reader Typography & Style */}
          {isMarkdown && (
            <div className="p-3.5 rounded-2xl border border-amber-500/35 bg-amber-500/5 space-y-2.5 text-xs">
              <div className="font-bold text-amber-600">Markdown 独立排版与风格</div>
              <div className="grid grid-cols-5 gap-1.5">
                {(
                  [
                    ['github', 'GitHub'],
                    ['academic', '学术'],
                    ['editorial', '杂志'],
                    ['notion', 'Notion'],
                    ['minimal', '极简'],
                  ] as Array<[MarkdownStyleId, string]>
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => updateMarkdownTypography({ style: id })}
                    className={`py-1.5 rounded-xl border text-[11px] ${
                      markdownTypography.style === id
                        ? 'border-amber-500 bg-amber-600 text-white font-semibold'
                        : ''
                    }`}
                    style={{
                      borderColor: markdownTypography.style === id ? undefined : theme.border,
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between">
                <span>MD 字号 ({markdownTypography.fontSize}px)</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      updateMarkdownTypography({
                        fontSize: Math.max(12, markdownTypography.fontSize - 1),
                      })
                    }
                    className="px-3 py-1 rounded-xl border font-semibold"
                    style={{ borderColor: theme.border }}
                  >
                    A-
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateMarkdownTypography({
                        fontSize: Math.min(26, markdownTypography.fontSize + 1),
                      })
                    }
                    className="px-3 py-1 rounded-xl border font-semibold"
                    style={{ borderColor: theme.border }}
                  >
                    A+
                  </button>
                </div>
              </div>
              <div className="flex items-center justify-between">
                <span>代码字号 ({effectiveCodeFontSize}px，偏移 {markdownTypography.codeFontSizeOffset}px)</span>
                <div className="flex items-center gap-1">
                  {[-4, -3, -2, -1, 0].map((off) => (
                    <button
                      key={off}
                      type="button"
                      onClick={() => updateMarkdownTypography({ codeFontSizeOffset: off })}
                      className={`px-2 py-1 rounded-lg border text-[11px] ${
                        markdownTypography.codeFontSizeOffset === off
                          ? 'border-amber-500 bg-amber-500/20 font-semibold'
                          : ''
                      }`}
                      style={{
                        borderColor:
                          markdownTypography.codeFontSizeOffset === off ? undefined : theme.border,
                      }}
                    >
                      {off === 0 ? '同正文' : `${off}`}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between">
                <span>MD 页边距 ({markdownTypography.paddingHorizontal}px)</span>
                <input
                  type="range"
                  min={8}
                  max={36}
                  step={2}
                  value={markdownTypography.paddingHorizontal}
                  onChange={(e) =>
                    updateMarkdownTypography({ paddingHorizontal: Number(e.target.value) })
                  }
                  className="w-36 accent-amber-600"
                />
              </div>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={markdownTypography.codeWrap}
                  onChange={(e) => updateMarkdownTypography({ codeWrap: e.target.checked })}
                  className="accent-amber-600"
                />
                代码块自动换行（增加移动端可读面积）
              </label>
            </div>
          )}

          {/* 12 Reader Themes & Book Backgrounds + Custom Image Background */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] opacity-75">
              <span>阅读风格与图书背景（12套）</span>
              <button
                type="button"
                onClick={toggleDarkLightTheme}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-medium"
                style={{ borderColor: theme.border }}
              >
                {theme.isDark ? <Sun className="w-3 h-3 text-amber-400" /> : <Moon className="w-3 h-3" />}
                {theme.isDark ? '切浅色' : '切深色'}
              </button>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {(Object.keys(READER_THEMES) as ReaderThemeId[]).map((id) => {
                const spec = READER_THEMES[id];
                const active = activeTypography.theme === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() =>
                      updateTypography({
                        theme: id,
                        ...(spec.isDark ? { lastDarkTheme: id } : { lastLightTheme: id }),
                      })
                    }
                    className={`flex flex-col items-center gap-1 p-1.5 rounded-2xl border transition ${
                      active ? 'border-amber-500 ring-2 ring-amber-500/30' : 'border-transparent'
                    }`}
                  >
                    <span
                      className="w-8 h-8 rounded-full border shadow-inner"
                      style={{
                        backgroundColor: spec.bg,
                        backgroundImage: spec.bgPattern,
                        borderColor: spec.border,
                      }}
                    />
                    <span className="text-[10px] truncate w-full text-center">{spec.nameZh}</span>
                  </button>
                );
              })}
            </div>

            {/* Custom Background Image Picker */}
            <div className="p-3 rounded-2xl bg-black/5 dark:bg-white/5 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-medium">自定义图片背景</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => bgFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-600 text-white text-[11px] font-medium"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    选择图片
                  </button>
                  {activeTypography.backgroundImageKey && (
                    <button
                      type="button"
                      onClick={async () => {
                        await setReaderBackgroundImage(null);
                        showToast('已清除自定义背景图片');
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-xl border text-[11px] text-rose-500"
                      style={{ borderColor: theme.border }}
                    >
                      <Trash2 className="w-3 h-3" />
                      清除
                    </button>
                  )}
                </div>
              </div>
              {activeTypography.backgroundImageKey && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[11px] opacity-75">
                    背景显露度 ({Math.round(bgImageOpacity * 100)}%)
                  </span>
                  <input
                    type="range"
                    min={0.1}
                    max={0.85}
                    step={0.05}
                    value={bgImageOpacity}
                    onChange={(e) =>
                      updateTypography({ backgroundImageOpacity: Number(e.target.value) })
                    }
                    className="w-36 accent-amber-600"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Size / Line Height / Margin */}
          <div className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span>字号 ({activeTypography.fontSize}px)</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    updateTypography({ fontSize: Math.max(13, activeTypography.fontSize - 1) })
                  }
                  className="px-3.5 py-1.5 rounded-xl border font-semibold"
                  style={{ borderColor: theme.border }}
                >
                  A-
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateTypography({ fontSize: Math.min(30, activeTypography.fontSize + 1) })
                  }
                  className="px-3.5 py-1.5 rounded-xl border font-semibold"
                  style={{ borderColor: theme.border }}
                >
                  A+
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <span>行距 ({activeTypography.lineHeight.toFixed(2)})</span>
              <input
                type="range"
                min={1.35}
                max={2.25}
                step={0.05}
                value={activeTypography.lineHeight}
                onChange={(e) => updateTypography({ lineHeight: Number(e.target.value) })}
                className="w-40 accent-amber-600"
              />
            </div>

            <div className="flex items-center justify-between">
              <span>顶部边距 ({padTop}px)</span>
              <input
                type="range"
                min={0}
                max={96}
                step={2}
                value={padTop}
                onChange={(e) => updateTypography({ marginTop: Number(e.target.value) })}
                className="w-40 accent-amber-600"
              />
            </div>

            <div className="flex items-center justify-between">
              <span>底部边距 ({padBottom}px)</span>
              <input
                type="range"
                min={0}
                max={96}
                step={2}
                value={padBottom}
                onChange={(e) => updateTypography({ marginBottom: Number(e.target.value) })}
                className="w-40 accent-amber-600"
              />
            </div>

            <div className="flex items-center justify-between">
              <span>竖屏左右边距 ({activeTypography.marginHorizontal}px)</span>
              <input
                type="range"
                min={12}
                max={44}
                step={2}
                value={activeTypography.marginHorizontal}
                onChange={(e) => updateTypography({ marginHorizontal: Number(e.target.value) })}
                className="w-40 accent-amber-600"
              />
            </div>

            <div className="flex items-center justify-between">
              <span>横屏左边距·避灵动岛 ({activeTypography.landscapeMarginLeft ?? 56}px)</span>
              <input
                type="range"
                min={16}
                max={120}
                step={4}
                value={activeTypography.landscapeMarginLeft ?? 56}
                onChange={(e) => updateTypography({ landscapeMarginLeft: Number(e.target.value) })}
                className="w-36 accent-amber-600"
              />
            </div>

            <div className="flex items-center justify-between">
              <span>横屏右边距 ({activeTypography.landscapeMarginRight ?? 32}px)</span>
              <input
                type="range"
                min={16}
                max={120}
                step={4}
                value={activeTypography.landscapeMarginRight ?? 32}
                onChange={(e) => updateTypography({ landscapeMarginRight: Number(e.target.value) })}
                className="w-36 accent-amber-600"
              />
            </div>
          </div>

          {/* Font Family (Built-in + Custom Imported Fonts D3) */}
          <div className="grid grid-cols-2 gap-2">
            {FONT_OPTIONS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => updateTypography({ fontFamily: f.id })}
                className={`px-3 py-2 rounded-xl border text-xs text-left ${
                  activeTypography.fontFamily === f.id
                    ? 'border-amber-500 bg-amber-500/10 font-semibold'
                    : ''
                }`}
                style={{ borderColor: activeTypography.fontFamily === f.id ? undefined : theme.border }}
              >
                {f.label}
              </button>
            ))}
            {customFonts.map((cf) => (
              <button
                key={cf.id}
                type="button"
                onClick={() => updateTypography({ fontFamily: `custom:${cf.id}` })}
                className={`px-3 py-2 rounded-xl border text-xs text-left truncate ${
                  activeTypography.fontFamily === `custom:${cf.id}`
                    ? 'border-amber-500 bg-amber-500/10 font-semibold'
                    : ''
                }`}
                style={{
                  borderColor:
                    activeTypography.fontFamily === `custom:${cf.id}` ? undefined : theme.border,
                  fontFamily: `"${cf.name}"`,
                }}
              >
                {cf.name} (自定义)
              </button>
            ))}
          </div>

          {/* TXT Custom Chapter Regex Selector (A3) */}
          {book && activeFormat === 'txt' && (
            <div className="space-y-1.5 pt-1">
              <div className="text-[11px] opacity-65">TXT 分章正则规则</div>
              <select
                value={book.txtChapterRegex || ''}
                onChange={(e) => {
                  updateBookMeta(book.id, { txtChapterRegex: e.target.value });
                  showToast('已切换分章规则并重新分章');
                }}
                className="w-full px-3 py-2 rounded-xl border bg-transparent text-xs outline-none"
                style={{ borderColor: theme.border }}
              >
                <option value="">默认中英文章节识别</option>
                {BUILTIN_TXT_CHAPTER_PRESETS.map((p) => (
                  <option key={p.id} value={p.pattern}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Instant Traditional / Simplified Chinese Toggle */}
          <div className="space-y-1.5 pt-1">
            <div className="text-[11px] opacity-65">简繁转换（实时生效）</div>
            <div className="grid grid-cols-3 gap-2">
              {([
                ['none', '原样'],
                ['t2s', '繁 → 简'],
                ['s2t', '简 → 繁'],
              ] as const).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    updateCleaningConfig({ scriptConversion: mode });
                    showToast(
                      mode === 'none'
                        ? '已恢复原文繁简'
                        : mode === 't2s'
                          ? '已切换为简体中文'
                          : '已切换为繁体中文'
                    );
                  }}
                  className={`py-1.5 rounded-xl border text-xs ${
                    scriptMode === mode ? 'border-amber-500 bg-amber-500/15 font-semibold' : ''
                  }`}
                  style={{ borderColor: scriptMode === mode ? undefined : theme.border }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Toggles */}
          <div className="grid grid-cols-2 gap-2 text-xs pt-1">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={activeTypography.landscapeDualPage}
                onChange={(e) => updateTypography({ landscapeDualPage: e.target.checked })}
                className="accent-amber-600"
              />
              横屏双屏显示
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={activeTypography.textIndent}
                onChange={(e) => updateTypography({ textIndent: e.target.checked })}
                className="accent-amber-600"
              />
              首行缩进
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={activeTypography.tapToTurn}
                onChange={(e) => updateTypography({ tapToTurn: e.target.checked })}
                className="accent-amber-600"
              />
              点击左右翻页
            </label>
          </div>

          {/* Presets */}
          <div className="space-y-1.5">
            <div className="text-[11px] opacity-65">快捷排版预设</div>
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {presets.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyPreset(p.id)}
                  className="px-3 py-1.5 rounded-full border text-xs shrink-0"
                  style={{ borderColor: theme.border }}
                >
                  {p.name}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Search Drawer */}
      {drawer === 'search' && (
        <div
          className="fixed inset-x-0 bottom-0 z-40 max-h-[70vh] rounded-t-3xl border-t shadow-2xl flex flex-col pb-safe"
          style={{ background: theme.surface, borderColor: theme.border }}
        >
          <div className="flex items-center gap-2 px-4 py-3 border-b" style={{ borderColor: theme.border }}>
            <Search className="w-4 h-4 opacity-60" />
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="全文搜索关键词..."
              className="flex-1 bg-transparent text-sm outline-none"
            />
            <button
              type="button"
              disabled={!searchQuery.trim() || fullSearching || !parsed}
              onClick={async () => {
                if (!parsed || !searchQuery.trim()) return;
                setFullSearching(true);
                const q = searchQuery.trim().toLowerCase();
                const hits: Array<{ chapterIndex: number; title: string; snippet: string }> = [];
                for (let i = 0; i < parsed.chapters.length && hits.length < 80; i++) {
                  const ch =
                    parsed.chapters[i].text || !parsed.loadChapter
                      ? parsed.chapters[i]
                      : await parsed.loadChapter(i);
                  const idx = ch.text.toLowerCase().indexOf(q);
                  if (idx >= 0) {
                    hits.push({
                      chapterIndex: ch.index,
                      title: ch.title,
                      snippet: ch.text.slice(Math.max(0, idx - 30), idx + q.length + 60),
                    });
                  }
                }
                setFullSearchHits(hits);
                setFullSearching(false);
              }}
              className="px-2.5 py-1 rounded-lg bg-amber-600 text-white text-xs font-medium shrink-0 disabled:opacity-40"
            >
              {fullSearching ? '检索中...' : '全书检索'}
            </button>
            <button type="button" onClick={() => setDrawer(null)} className="p-1 opacity-70">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="overflow-y-auto p-3 space-y-2 flex-1">
            {(fullSearchHits.length > 0 ? fullSearchHits : searchResults).map((hit, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  goToChapter(hit.chapterIndex);
                  setDrawer(null);
                }}
                className="w-full text-left p-3 rounded-xl border text-xs space-y-1"
                style={{ borderColor: theme.border }}
              >
                <div className="font-semibold text-amber-600">{hit.title}</div>
                <div className="opacity-75 line-clamp-2">{hit.snippet}</div>
              </button>
            ))}
            {searchQuery && searchResults.length === 0 && (
              <div className="text-center text-xs opacity-60 py-8">未找到匹配内容</div>
            )}
          </div>
        </div>
      )}

      {/* AI Assistant Drawer */}
      {drawer === 'ai' && (
        <div
          className="fixed inset-x-0 bottom-0 z-40 max-h-[82vh] rounded-t-3xl border-t shadow-2xl flex flex-col pb-safe"
          style={{ background: theme.surface, borderColor: theme.border }}
        >
          <div className="flex items-center justify-between px-4 py-3 border-b" style={{ borderColor: theme.border }}>
            <button type="button" onClick={() => setDrawer(null)} className="p-1.5 opacity-75">
              <X className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-1.5">
              {aiProviders.length > 0 ? (
                <select
                  value={activeAiProfile?.id || ''}
                  onChange={(e) => setActiveAiProvider(e.target.value)}
                  className="bg-transparent text-xs font-semibold outline-none text-center max-w-[180px] truncate"
                >
                  {aiProviders.map((p) => (
                    <option key={p.id} value={p.id} className="text-black">
                      {p.name} ({p.model})
                    </option>
                  ))}
                </select>
              ) : (
                <span className="text-xs font-semibold opacity-70">未配置模型</span>
              )}
            </div>
            <div className="w-8" />
          </div>

          <div className="p-4 space-y-4 overflow-y-auto flex-1">
            {!aiReply && !aiLoading && (
              <div className="flex flex-col items-center text-center pt-1 space-y-2.5">
                <div className="w-14 h-14 rounded-full bg-amber-500/15 flex items-center justify-center">
                  <Sparkles className="w-7 h-7 text-amber-500" />
                </div>
                <div className="text-sm font-bold">AI 阅读助手</div>
                <div
                  className="w-full text-left rounded-2xl p-3 border text-[11px] leading-relaxed opacity-85"
                  style={{
                    borderColor: 'rgba(56,189,248,0.35)',
                    background: 'rgba(56,189,248,0.08)',
                  }}
                >
                  <div className="flex items-center gap-1.5 font-semibold text-sky-500 mb-1">
                    <Shield className="w-3.5 h-3.5" />
                    服务说明
                  </div>
                  本应用不提供人工智能合成生成服务。AI 能力由您在「设置 → AI 与语音」中自行配置的第三方大模型接口提供；生成内容仅供个人阅读参考。
                </div>
              </div>
            )}

            {/* 5 Core Quick AI Action Buttons */}
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => void handleRunAi(undefined, 'chapter-summary')}
                disabled={aiLoading}
                className="px-3.5 py-2 rounded-full text-xs font-medium border flex items-center gap-1.5 active:scale-95 transition disabled:opacity-50"
                style={{ borderColor: theme.border }}
              >
                <Zap className="w-3.5 h-3.5 text-sky-400" />
                总结本章
              </button>
              <button
                type="button"
                onClick={() => void handleRunAi(undefined, 'foreshadowing')}
                disabled={aiLoading}
                className="px-3.5 py-2 rounded-full text-xs font-medium border flex items-center gap-1.5 active:scale-95 transition disabled:opacity-50"
                style={{ borderColor: theme.border }}
              >
                <Zap className="w-3.5 h-3.5 text-sky-400" />
                分析本章伏笔
              </button>
              <button
                type="button"
                onClick={() => void handleRunAi(undefined, 'book-summary')}
                disabled={aiLoading}
                className="px-3.5 py-2 rounded-full text-xs font-medium border flex items-center gap-1.5 active:scale-95 transition disabled:opacity-50"
                style={{ borderColor: theme.border }}
              >
                <Zap className="w-3.5 h-3.5 text-sky-400" />
                总结全书
              </button>
              <button
                type="button"
                onClick={() => void handleRunAi(undefined, 'characters')}
                disabled={aiLoading}
                className="px-3.5 py-2 rounded-full text-xs font-medium border flex items-center gap-1.5 active:scale-95 transition disabled:opacity-50"
                style={{ borderColor: theme.border }}
              >
                <Zap className="w-3.5 h-3.5 text-sky-400" />
                人物分析
              </button>
              <button
                type="button"
                onClick={() => void handleRunAi(undefined, 'extract-characters')}
                disabled={aiLoading}
                className="px-3.5 py-2 rounded-full text-xs font-medium border flex items-center gap-1.5 active:scale-95 transition disabled:opacity-50"
                style={{ borderColor: theme.border }}
              >
                <Users className="w-3.5 h-3.5 text-amber-500" />
                提取角色
              </button>
            </div>

            {/* Quick Character Selector Chips after Extraction */}
            {extractedCharacters.length > 0 && (
              <div className="rounded-2xl p-3 bg-black/5 dark:bg-white/5 space-y-2">
                <div className="text-[11px] font-semibold opacity-75 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-amber-500" />
                  已提取人物（点击快速分析该角色）
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {extractedCharacters.map((name) => (
                    <button
                      key={name}
                      type="button"
                      disabled={aiLoading}
                      onClick={() => {
                        setSelectedCharacter(name);
                        void handleRunAi(undefined, 'character-focus', name);
                      }}
                      className={`px-3 py-1 rounded-full text-xs font-medium border transition ${
                        selectedCharacter === name
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-black/5 dark:bg-white/10'
                      }`}
                      style={{ borderColor: selectedCharacter === name ? undefined : theme.border }}
                    >
                      {name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Translation & Vocabulary Utilities */}
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => void handleTranslateAi('zh')}
                disabled={aiLoading}
                className="px-3 py-1 rounded-full text-[11px] bg-emerald-500/15 text-emerald-600 font-semibold flex items-center gap-1"
              >
                <Languages className="w-3 h-3" />
                译为中文
              </button>
              <button
                type="button"
                onClick={() => void handleTranslateAi('en')}
                disabled={aiLoading}
                className="px-3 py-1 rounded-full text-[11px] bg-indigo-500/15 text-indigo-600 font-semibold flex items-center gap-1"
              >
                <Languages className="w-3 h-3" />
                译为英文
              </button>
              {selectedQuote && (
                <button
                  type="button"
                  onClick={() => {
                    addVocabularyItem({
                      word: selectedQuote.slice(0, 60),
                      meaning: aiReply?.text?.slice(0, 300) || '',
                      bookId: book?.id,
                      bookTitle: activeTitle,
                    });
                    showToast('已加入生词本');
                  }}
                  className="px-3 py-1 rounded-full text-[11px] bg-amber-500/15 text-amber-600 font-semibold flex items-center gap-1"
                >
                  <BookMarked className="w-3 h-3" />
                  存入生词本
                </button>
              )}
            </div>

            {aiLoading && (
              <div className="text-center py-6 text-xs opacity-70 animate-pulse">
                正在调用第三方模型分析中，请稍候...
              </div>
            )}

            {aiReply && (
              <div className="space-y-2.5 pt-1">
                {aiReply.reasoning && (
                  <details className="rounded-xl p-3 bg-black/5 dark:bg-white/5 text-xs">
                    <summary className="cursor-pointer font-medium opacity-75">查看思维链</summary>
                    <p className="mt-2 whitespace-pre-wrap opacity-70">{aiReply.reasoning}</p>
                  </details>
                )}
                <div className="rounded-2xl p-3.5 bg-black/5 dark:bg-white/5 text-xs leading-relaxed whitespace-pre-wrap relative">
                  <div className="flex justify-end mb-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(aiReply.text);
                        showToast('已复制结果');
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/10 dark:bg-white/10 text-[11px] opacity-80 hover:opacity-100"
                    >
                      <Copy className="w-3 h-3" />
                      复制
                    </button>
                  </div>
                  {aiReply.text}
                </div>
              </div>
            )}
          </div>

          {/* Bottom Free-form Question Bar */}
          <div className="px-4 py-3 border-t flex items-center gap-2" style={{ borderColor: theme.border }}>
            <input
              type="text"
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void handleRunAi()}
              placeholder={selectedCharacter ? `追问关于「${selectedCharacter}」...` : '问点什么...'}
              className="flex-1 px-4 py-2.5 rounded-full bg-black/5 dark:bg-white/10 text-xs outline-none"
            />
            <button
              type="button"
              disabled={aiLoading}
              onClick={() => void handleRunAi()}
              className="w-10 h-10 rounded-full bg-amber-500 text-white flex items-center justify-center shrink-0 disabled:opacity-50 active:scale-95 transition"
              aria-label="发送"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

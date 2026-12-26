import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  BarChart3,
  BookOpen,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  FolderOpen,
  Grid2X2,
  Heart,
  History,
  ImagePlus,
  List,
  Search,
  Trash2,
  Cloud,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { useAppStore } from '../stores/app-store';
import { isBookHidden } from '../core/privacy/hidden-dirs';
import { ReadingStatsDashboard } from '../components/ReadingStatsDashboard';
import { ReadingHistoryModal } from '../components/ReadingHistoryModal';
import { detectBookFormat, formatBytes } from '../core/crypto';
import { parseBookMetaFromFileName } from '../core/export/notes-export';
import { hapticImpact } from '../core/platform/bridge';
import { t } from '../i18n/themes';
import type { BookFormat, BookRecord, LibrarySortField } from '../core/types';

const BOOKS_PER_PAGE = 30;

const SORT_OPTIONS: Array<{ id: LibrarySortField; label: string }> = [
  { id: 'lastOpenedAt', label: '最近阅读' },
  { id: 'fileName', label: '文件名' },
  { id: 'title', label: '书名' },
  { id: 'readCount', label: '阅读次数' },
  { id: 'addedAt', label: '添加时间' },
  { id: 'progress', label: '阅读进度' },
  { id: 'size', label: '文件大小' },
];

const FORMAT_BADGE: Record<BookFormat, { label: string; gradient: string }> = {
  epub: { label: 'EPUB', gradient: 'from-amber-600 to-orange-700' },
  pdf: { label: 'PDF', gradient: 'from-rose-600 to-red-700' },
  md: { label: 'MD', gradient: 'from-sky-600 to-indigo-700' },
  txt: { label: 'TXT', gradient: 'from-emerald-600 to-teal-700' },
  mobi: { label: 'MOBI', gradient: 'from-violet-600 to-purple-700' },
  azw3: { label: 'AZW3', gradient: 'from-fuchsia-600 to-purple-800' },
  cbz: { label: 'CBZ', gradient: 'from-pink-600 to-rose-700' },
  online: { label: '书源', gradient: 'from-cyan-600 to-blue-700' },
};

export const LibraryPage: React.FC = () => {
  const {
    books,
    privacyConfig,
    locale,
    recentReadingLimit,
    librarySortField,
    librarySortOrder,
    importBookBytes,
    openDirectBook,
    setOpenBookId,
    setLibrarySort,
    toggleFavorite,
    updateBookMeta,
    batchUpdateBooks,
    deleteBook,
    showToast,
    setActiveTab,
  } = useAppStore();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const directInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const [coverTargetId, setCoverTargetId] = useState<string | null>(null);
  const [batchMode, setBatchMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchCategory, setBatchCategory] = useState('');
  const [batchTag, setBatchTag] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'fav' | BookFormat>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [page, setPage] = useState(1);
  const [pageAnimKey, setPageAnimKey] = useState(0);
  const [importing, setImporting] = useState(false);
  const [importLabel, setImportLabel] = useState('');
  const [showStats, setShowStats] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [deleteTargets, setDeleteTargets] = useState<BookRecord[]>([]);
  const [deleting, setDeleting] = useState(false);

  const hasDeletableRemote = (b: BookRecord) =>
    Boolean(
      (b.sourceRef &&
        (b.sourceRef.sourceType === 'seafile' || b.sourceRef.sourceType === 'webdav')) ||
        b.cloudOffload
    );

  const executeDeleteTargets = async (mode: 'library-only' | 'local-file' | 'remote-too') => {
    if (!deleteTargets.length || deleting) return;
    setDeleting(true);
    let totalRemoteDeleted = 0;
    const allRemoteErrors: string[] = [];
    const count = deleteTargets.length;
    try {
      for (const target of deleteTargets) {
        const res = await deleteBook(target.id, {
          deleteLocalFile: mode !== 'library-only',
          deleteRemoteFile: mode === 'remote-too',
        });
        totalRemoteDeleted += res.remoteDeleted;
        allRemoteErrors.push(...res.remoteErrors);
      }
      setSelectedIds((prev) => prev.filter((id) => !deleteTargets.some((t) => t.id === id)));
      setDeleteTargets([]);
      if (mode === 'library-only') {
        showToast(`已从书库移除 ${count} 本书（保留本地与远程文件）`);
      } else if (mode === 'local-file') {
        showToast(`已删除 ${count} 本书及本地文件`);
      } else if (allRemoteErrors.length > 0) {
        showToast(`已删除 ${count} 本书（远程删除成功 ${totalRemoteDeleted}，失败 ${allRemoteErrors.length}）`);
      } else {
        showToast(`已彻底删除 ${count} 本书及本地/远程文件（远程删除 ${totalRemoteDeleted} 个）`);
      }
    } finally {
      setDeleting(false);
    }
  };

  const visibleBooks = useMemo(
    () => books.filter((b) => !isBookHidden(b, privacyConfig)),
    [books, privacyConfig]
  );

  const recentBooks = useMemo(() => {
    if (!visibleBooks.length) return [];
    const limit = Math.max(1, Math.min(10, recentReadingLimit || 5));
    return [...visibleBooks]
      .sort((a, b) =>
        String(b.lastOpenedAt || b.addedAt).localeCompare(String(a.lastOpenedAt || a.addedAt))
      )
      .slice(0, limit);
  }, [visibleBooks, recentReadingLimit]);

  const filteredBooks = useMemo(() => {
    const q = query.trim().toLowerCase();
    const dir = librarySortOrder === 'asc' ? 1 : -1;
    return visibleBooks
      .filter((b) => {
        if (filter === 'fav' && !b.favorite) return false;
        if (filter !== 'all' && filter !== 'fav' && b.format !== filter) return false;
        if (!q) return true;
        return (
          b.title.toLowerCase().includes(q) ||
          b.author.toLowerCase().includes(q) ||
          b.fileName.toLowerCase().includes(q) ||
          b.category.toLowerCase().includes(q) ||
          b.tags.some((tag) => tag.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        let cmp = 0;
        switch (librarySortField) {
          case 'fileName':
            cmp = a.fileName.localeCompare(b.fileName, 'zh-CN', { numeric: true });
            break;
          case 'title':
            cmp = a.title.localeCompare(b.title, 'zh-CN', { numeric: true });
            break;
          case 'readCount':
            cmp = (a.readCount || 0) - (b.readCount || 0);
            break;
          case 'addedAt':
            cmp = String(a.addedAt).localeCompare(String(b.addedAt));
            break;
          case 'size':
            cmp = (a.size || 0) - (b.size || 0);
            break;
          case 'progress':
            cmp = (a.progress?.percent || 0) - (b.progress?.percent || 0);
            break;
          case 'lastOpenedAt':
          default:
            cmp = String(a.lastOpenedAt || a.addedAt).localeCompare(
              String(b.lastOpenedAt || b.addedAt)
            );
            break;
        }
        if (cmp === 0) {
          cmp = a.title.localeCompare(b.title, 'zh-CN', { numeric: true });
        }
        return cmp * dir;
      });
  }, [books, query, filter, librarySortField, librarySortOrder]);

  const totalPages = Math.max(1, Math.ceil(filteredBooks.length / BOOKS_PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const pagedBooks = useMemo(() => {
    const start = (safePage - 1) * BOOKS_PER_PAGE;
    return filteredBooks.slice(start, start + BOOKS_PER_PAGE);
  }, [filteredBooks, safePage]);

  useEffect(() => {
    setPage(1);
  }, [query, filter, librarySortField, librarySortOrder]);

  const goToShelfPage = (nextPage: number) => {
    const clamped = Math.max(1, Math.min(totalPages, nextPage));
    if (clamped === safePage) return;
    setPage(clamped);
    setPageAnimKey((k) => k + 1);
    void hapticImpact('light');
    mainScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDirectRead = async (files: FileList | null) => {
    if (!files || !files.length) return;
    const file = files[0];
    const format = detectBookFormat(file.name);
    if (!format) {
      showToast(`暂不支持该文件格式：${file.name}`);
      return;
    }
    try {
      setImporting(true);
      setImportLabel('读取中...');
      const bytes = new Uint8Array(await file.arrayBuffer());
      openDirectBook({ fileName: file.name, format, bytes });
    } catch (err) {
      showToast(err instanceof Error ? err.message : '直接读取失败');
    } finally {
      setImporting(false);
      setImportLabel('');
      if (directInputRef.current) directInputRef.current.value = '';
    }
  };

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || !files.length) return;
    setImporting(true);
    let imported = 0;
    let firstBook: BookRecord | null = null;
    try {
      const list = Array.from(files);
      for (let i = 0; i < list.length; i++) {
        const file = list[i];
        setImportLabel(`导入 ${i + 1}/${list.length}`);
        const bytes = new Uint8Array(await file.arrayBuffer());
        const rec = await importBookBytes(file.name, bytes);
        if (!firstBook) firstBook = rec;
        imported++;
      }
      await hapticImpact('medium');
      showToast(`已成功导入 ${imported} 本书籍`);
      if (imported === 1 && firstBook) {
        setOpenBookId(firstBook.id);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导入失败');
    } finally {
      setImporting(false);
      setImportLabel('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="flex flex-col h-full w-full overflow-x-hidden app-shell-bg">
      {/* Header */}
      <header className="pt-safe px-5 pb-3 flex items-center justify-between sticky top-0 z-10 app-shell-bg/90 backdrop-blur-xl">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t(locale, 'tabLibrary')}</h1>
          <p className="text-xs opacity-60">
            Xlp Reader · {books.length} 本藏书
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowHistory(true)}
            className="p-2 rounded-full app-card shadow-xs border"
            aria-label="阅读历史"
            title="阅读历史记录"
          >
            <History className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setShowStats(true)}
            className="p-2 rounded-full app-card shadow-xs border"
            aria-label="阅读统计"
            title="阅读统计数据看板"
          >
            <BarChart3 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setBatchMode((v) => !v);
              setSelectedIds([]);
            }}
            className={`p-2 rounded-full border ${
              batchMode ? 'bg-amber-600 text-white border-amber-600' : 'app-card shadow-xs'
            }`}
            aria-label="批量管理"
            title="批量分类/刮削/换封面"
          >
            <CheckSquare className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setViewMode((v) => (v === 'grid' ? 'list' : 'grid'))}
            className="p-2 rounded-full app-card shadow-xs border"
            aria-label="切换视图"
          >
            {viewMode === 'grid' ? <List className="w-4 h-4" /> : <Grid2X2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => directInputRef.current?.click()}
            disabled={importing}
            className="p-2 rounded-full app-card border active:scale-95 transition shrink-0"
            aria-label="直接阅读"
            title="不导入书架直接阅读"
          >
            <FolderOpen className="w-4 h-4 text-amber-600" />
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={importing}
            className="p-2 rounded-full bg-amber-600 hover:bg-amber-700 active:scale-95 transition text-white shadow-sm shrink-0"
            aria-label={importing ? importLabel || '导入中' : t(locale, 'importBook')}
            title={t(locale, 'importBook')}
          >
            <FilePlus2 className={`w-4 h-4 ${importing ? 'animate-pulse' : ''}`} />
          </button>
          <input
            ref={directInputRef}
            type="file"
            accept=".md,.markdown,.txt,.epub,.mobi,.azw,.azw3,.pdf,.cbz"
            className="hidden"
            onChange={(e) => void handleDirectRead(e.target.files)}
          />
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".md,.markdown,.txt,.epub,.mobi,.azw,.azw3,.pdf,.cbz"
            className="hidden"
            onChange={(e) => void handleFilesSelected(e.target.files)}
          />
          <input
            ref={coverInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file || !coverTargetId) return;
              const reader = new FileReader();
              reader.onload = () => {
                updateBookMeta(coverTargetId, { coverDataUrl: String(reader.result || '') });
                showToast('已更新书籍封面');
                setCoverTargetId(null);
              };
              reader.readAsDataURL(file);
              e.target.value = '';
            }}
          />
        </div>
      </header>

      <main ref={mainScrollRef} className="flex-1 overflow-y-auto overflow-x-hidden px-5 pb-28 space-y-4">
        {/* Continue Reading Horizontal Swipe Carousel (Top N configurable 1..10) */}
        {recentBooks.length > 0 && !query && filter === 'all' && (
          <section className="space-y-1.5">
            <div className="flex items-center gap-3 overflow-x-auto snap-x snap-mandatory pb-1 no-scrollbar -mx-5 px-5">
              {recentBooks.map((rb, idx) => (
                <div
                  key={rb.id}
                  onClick={() => {
                    void hapticImpact('light');
                    setOpenBookId(rb.id);
                  }}
                  className={`relative overflow-hidden rounded-3xl p-4 bg-gradient-to-br from-neutral-900 via-neutral-800 to-stone-900 text-white shadow-lg cursor-pointer active:scale-[0.99] transition shrink-0 snap-start ${
                    recentBooks.length === 1 ? 'w-full' : 'w-[86%] sm:w-[320px]'
                  }`}
                >
                  <div className="flex items-center gap-3.5">
                    <div className="w-15 h-21 rounded-xl overflow-hidden shrink-0 shadow-md bg-white/10 flex items-center justify-center">
                      {rb.coverDataUrl ? (
                        <img
                          src={rb.coverDataUrl}
                          alt={rb.title}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div
                          className={`w-full h-full bg-gradient-to-br ${FORMAT_BADGE[rb.format].gradient} flex flex-col items-center justify-center p-1.5 text-center`}
                        >
                          <span className="text-[10px] font-bold tracking-wider opacity-90">
                            {FORMAT_BADGE[rb.format].label}
                          </span>
                        </div>
                      )}
                    </div>
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-300">
                          <Sparkles className="w-3 h-3" />
                          <span>{t(locale, 'continueReading')}</span>
                        </div>
                        {recentBooks.length > 1 && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-white/10 text-white/75 tabular-nums">
                            {idx + 1}/{recentBooks.length}
                          </span>
                        )}
                      </div>
                      <h2 className="text-sm font-bold truncate">{rb.title}</h2>
                      <p className="text-xs text-white/65 truncate">
                        {rb.author || rb.fileName}
                      </p>
                      <div className="pt-1 flex items-center gap-2.5">
                        <div className="flex-1 h-1.5 rounded-full bg-white/15 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-amber-400 transition-all"
                            style={{
                              width: `${Math.max(2, Math.round((rb.progress?.percent || 0) * 100))}%`,
                            }}
                          />
                        </div>
                        <span className="text-[11px] tabular-nums text-white/80">
                          {Math.round((rb.progress?.percent || 0) * 100)}%
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Search, Compact Sort Control & Filter Pills */}
        <section className="space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t(locale, 'searchBooks')}
                className="w-full pl-9 pr-3 py-2 rounded-2xl bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 text-sm outline-none focus:ring-2 focus:ring-amber-500/40"
              />
            </div>
            <div className="flex items-center rounded-2xl bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 px-1.5 py-1 shrink-0 gap-0.5">
              <select
                value={librarySortField}
                onChange={(e) => setLibrarySort(e.target.value as LibrarySortField, librarySortOrder)}
                aria-label="排序方式"
                className="bg-transparent text-xs font-medium outline-none pl-1 pr-0.5 max-w-[86px] truncate"
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() =>
                  setLibrarySort(librarySortField, librarySortOrder === 'desc' ? 'asc' : 'desc')
                }
                className="p-1.5 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 text-amber-600 active:scale-90 transition"
                aria-label={librarySortOrder === 'desc' ? '当前降序，点击切换升序' : '当前升序，点击切换降序'}
                title={librarySortOrder === 'desc' ? '降序（点击切换升序）' : '升序（点击切换降序）'}
              >
                {librarySortOrder === 'desc' ? (
                  <ArrowDownWideNarrow className="w-4 h-4" />
                ) : (
                  <ArrowUpNarrowWide className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>
          <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
            {(
              [
                { id: 'all', label: t(locale, 'allFormats') },
                { id: 'fav', label: t(locale, 'favorites') },
                { id: 'epub', label: 'EPUB' },
                { id: 'pdf', label: 'PDF' },
                { id: 'md', label: 'Markdown' },
                { id: 'txt', label: 'TXT' },
                { id: 'mobi', label: 'MOBI' },
                { id: 'azw3', label: 'AZW3' },
                { id: 'cbz', label: 'CBZ 漫画' },
              ] as const
            ).map((chip) => {
              const active = filter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setFilter(chip.id)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-medium shrink-0 transition ${
                    active
                      ? 'bg-neutral-900 text-white dark:bg-amber-500 dark:text-neutral-950 shadow-xs'
                      : 'bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-300 border border-black/5 dark:border-white/10'
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* Batch Management Bar (C3 — responsive, zero horizontal overflow) */}
        {batchMode && (
          <section className="w-full max-w-full overflow-hidden p-3.5 rounded-2xl app-card border space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold truncate">
                已选 {selectedIds.length} / {filteredBooks.length} 本
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedIds(
                      selectedIds.length === filteredBooks.length ? [] : filteredBooks.map((b) => b.id)
                    )
                  }
                  className="px-2.5 py-1 rounded-lg bg-black/5 dark:bg-white/10 whitespace-nowrap"
                >
                  {selectedIds.length === filteredBooks.length ? '取消全选' : '全选'}
                </button>
                <button
                  type="button"
                  disabled={selectedIds.length === 0}
                  onClick={() => {
                    batchUpdateBooks(selectedIds, (b) => {
                      const meta = parseBookMetaFromFileName(b.fileName);
                      return {
                        title: meta.title || b.title,
                        author: meta.author || b.author,
                      };
                    });
                    showToast(`已按文件名批量刮削 ${selectedIds.length} 本元数据`);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-600 font-medium flex items-center gap-1 whitespace-nowrap disabled:opacity-40"
                >
                  <Wand2 className="w-3 h-3" />
                  刮削书名/作者
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={batchCategory}
                onChange={(e) => setBatchCategory(e.target.value)}
                placeholder="批量设分类"
                className="w-full min-w-0 px-2.5 py-1.5 rounded-xl bg-black/5 dark:bg-white/5 outline-none"
              />
              <input
                type="text"
                value={batchTag}
                onChange={(e) => setBatchTag(e.target.value)}
                placeholder="追加标签"
                className="w-full min-w-0 px-2.5 py-1.5 rounded-xl bg-black/5 dark:bg-white/5 outline-none"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={selectedIds.length === 0 || (!batchCategory.trim() && !batchTag.trim())}
                onClick={() => {
                  batchUpdateBooks(selectedIds, (b) => ({
                    ...(batchCategory.trim() ? { category: batchCategory.trim() } : {}),
                    ...(batchTag.trim()
                      ? { tags: Array.from(new Set([...(b.tags || []), batchTag.trim()])).slice(0, 12) }
                      : {}),
                  }));
                  setBatchCategory('');
                  setBatchTag('');
                  showToast('已批量更新分类与标签');
                }}
                className="flex-1 py-2 rounded-xl bg-amber-600 text-white font-semibold disabled:opacity-40"
              >
                应用分类 / 标签
              </button>
              <button
                type="button"
                disabled={selectedIds.length === 0}
                onClick={() => {
                  const targets = visibleBooks.filter((b) => selectedIds.includes(b.id));
                  if (targets.length) setDeleteTargets(targets);
                }}
                className="px-3 py-2 rounded-xl bg-rose-500/15 text-rose-600 font-semibold flex items-center gap-1 disabled:opacity-40 shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                删除
              </button>
              {selectedIds.length === 1 && (
                <button
                  type="button"
                  onClick={() => {
                    setCoverTargetId(selectedIds[0]);
                    coverInputRef.current?.click();
                  }}
                  className="px-3 py-2 rounded-xl bg-black/5 dark:bg-white/10 font-medium flex items-center justify-center gap-1 shrink-0"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  换封面
                </button>
              )}
            </div>
          </section>
        )}

        {/* Empty State */}
        {filteredBooks.length === 0 ? (
          <div className="py-16 px-6 text-center space-y-4">
            <div className="w-16 h-16 mx-auto rounded-3xl bg-amber-500/10 text-amber-600 flex items-center justify-center">
              <BookOpen className="w-8 h-8" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-base font-semibold">{t(locale, 'emptyLibrary')}</h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed max-w-xs mx-auto">
                {t(locale, 'emptyLibraryHint')}
              </p>
            </div>
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2 rounded-full bg-amber-600 text-white text-xs font-semibold shadow-sm"
              >
                导入本地电子书
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('sources')}
                className="px-4 py-2 rounded-full bg-white dark:bg-neutral-800 border border-black/10 dark:border-white/10 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Cloud className="w-3.5 h-3.5" />
                连接远程文件源
              </button>
            </div>
          </div>
        ) : viewMode === 'grid' ? (
          <div key={`grid-${pageAnimKey}`} className="shelf-page-enter grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3.5">
            {pagedBooks.map((book) => {
              const badge = FORMAT_BADGE[book.format];
              const pct = Math.round((book.progress?.percent || 0) * 100);
              const isSelected = selectedIds.includes(book.id);
              return (
                <article
                  key={book.id}
                  onClick={() => {
                    void hapticImpact('light');
                    if (batchMode) {
                      setSelectedIds((prev) =>
                        prev.includes(book.id) ? prev.filter((x) => x !== book.id) : [...prev, book.id]
                      );
                    } else {
                      setOpenBookId(book.id);
                    }
                  }}
                  className={`group flex flex-col cursor-pointer active:scale-95 transition ${
                    batchMode && isSelected ? 'ring-2 ring-amber-500 rounded-2xl p-0.5' : ''
                  }`}
                >
                  <div className="relative aspect-[3/4.2] rounded-2xl overflow-hidden shadow-md bg-white dark:bg-neutral-800 border border-black/5 dark:border-white/10">
                    {book.coverDataUrl ? (
                      <img
                        src={book.coverDataUrl}
                        alt={book.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div
                        className={`w-full h-full bg-gradient-to-br ${badge.gradient} p-3 flex flex-col justify-between text-white`}
                      >
                        <span className="self-start px-1.5 py-0.5 rounded-md bg-black/25 text-[9px] font-bold tracking-wider">
                          {badge.label}
                        </span>
                        <div className="text-xs font-bold leading-snug line-clamp-3">
                          {book.title}
                        </div>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleFavorite(book.id);
                      }}
                      className="absolute top-1.5 right-1.5 p-1.5 rounded-full bg-black/30 backdrop-blur-sm text-white"
                      aria-label="收藏"
                    >
                      <Heart
                        className={`w-3.5 h-3.5 ${book.favorite ? 'fill-rose-500 text-rose-500' : ''}`}
                      />
                    </button>
                    {!batchMode && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteTargets([book]);
                        }}
                        className="absolute bottom-2 right-1.5 p-1.5 rounded-full bg-black/35 backdrop-blur-sm text-white/85 hover:text-rose-400"
                        aria-label="删除书籍"
                        title="删除书籍"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                    <div className="absolute inset-x-0 bottom-0 h-1 bg-black/25">
                      <div className="h-full bg-amber-400" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                  <h3 className="mt-2 text-xs font-semibold line-clamp-2 leading-tight">
                    {book.title}
                  </h3>
                  <div className="mt-0.5 flex items-center justify-between text-[10px] text-neutral-500">
                    <span>{pct}%</span>
                    <span>{formatBytes(book.size)}</span>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div key={`list-${pageAnimKey}`} className="shelf-page-enter space-y-2.5">
            {pagedBooks.map((book) => {
              const badge = FORMAT_BADGE[book.format];
              const pct = Math.round((book.progress?.percent || 0) * 100);
              const isSelected = selectedIds.includes(book.id);
              return (
                <article
                  key={book.id}
                  onClick={() => {
                    void hapticImpact('light');
                    if (batchMode) {
                      setSelectedIds((prev) =>
                        prev.includes(book.id) ? prev.filter((x) => x !== book.id) : [...prev, book.id]
                      );
                    } else {
                      setOpenBookId(book.id);
                    }
                  }}
                  className={`flex items-center gap-3.5 p-3 rounded-2xl bg-white dark:bg-neutral-900 border shadow-xs cursor-pointer active:scale-[0.99] transition ${
                    batchMode && isSelected
                      ? 'border-amber-500 ring-2 ring-amber-500/30'
                      : 'border-black/5 dark:border-white/10'
                  }`}
                >
                  <div className="w-12 h-16 rounded-xl overflow-hidden shrink-0 shadow-xs">
                    {book.coverDataUrl ? (
                      <img src={book.coverDataUrl} alt={book.title} className="w-full h-full object-cover" />
                    ) : (
                      <div
                        className={`w-full h-full bg-gradient-to-br ${badge.gradient} flex items-center justify-center text-[10px] font-bold text-white`}
                      >
                        {badge.label}
                      </div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0 space-y-1">
                    <h3 className="text-sm font-semibold truncate">{book.title}</h3>
                    <p className="text-xs text-neutral-500 truncate">
                      {book.author || book.fileName} · {formatBytes(book.size)}
                    </p>
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-1 rounded-full bg-neutral-200 dark:bg-neutral-800 overflow-hidden">
                        <div className="h-full bg-amber-500" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="text-[11px] tabular-nums text-neutral-500">{pct}%</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleFavorite(book.id);
                      }}
                      className="p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/10"
                    >
                      <Heart
                        className={`w-4 h-4 ${book.favorite ? 'fill-rose-500 text-rose-500' : 'text-neutral-400'}`}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeleteTargets([book]);
                      }}
                      className="p-2 rounded-full hover:bg-red-500/10 text-neutral-400 hover:text-red-500"
                      aria-label="删除书籍"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Bookshelf Pagination (30 books per page, smooth switch) */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between gap-2 pt-2 pb-1 text-xs">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => goToShelfPage(safePage - 1)}
              className="flex items-center gap-1 px-3 py-2 rounded-xl app-card border font-medium disabled:opacity-35 active:scale-95 transition"
            >
              <ChevronLeft className="w-4 h-4" />
              上一页
            </button>
            <div className="flex items-center gap-1.5 tabular-nums opacity-75">
              <span>
                第 <strong>{safePage}</strong> / {totalPages} 页
              </span>
              <span className="opacity-60">· 共 {filteredBooks.length} 本</span>
            </div>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => goToShelfPage(safePage + 1)}
              className="flex items-center gap-1 px-3 py-2 rounded-xl app-card border font-medium disabled:opacity-35 active:scale-95 transition"
            >
              下一页
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </main>

      <ReadingStatsDashboard open={showStats} onClose={() => setShowStats(false)} />
      <ReadingHistoryModal open={showHistory} onClose={() => setShowHistory(false)} />

      {/* Delete Book(s) Confirmation Modal (Library Only / Local File / Remote File) */}
      {deleteTargets.length > 0 && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-[var(--app-surface)] text-[var(--app-text)] border border-[var(--app-border)] shadow-2xl p-5 space-y-4">
            <div className="space-y-1">
              <div className="text-base font-bold flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-rose-500" />
                {deleteTargets.length === 1
                  ? `删除《${deleteTargets[0].title}》`
                  : `批量删除 ${deleteTargets.length} 本书`}
              </div>
              <p className="text-xs opacity-65">
                请选择删除范围。仅移除书库不会影响本地或网盘原件；删除远程文件不可恢复，请谨慎操作。
              </p>
              {deleteTargets.some(hasDeletableRemote) && (
                <div className="mt-2 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] space-y-0.5">
                  <div className="font-semibold text-amber-600">关联的远程源文件（支持删除）：</div>
                  {deleteTargets
                    .filter(hasDeletableRemote)
                    .slice(0, 3)
                    .map((b) => (
                      <div key={b.id} className="font-mono opacity-75 truncate">
                        • {b.sourceRef?.path || b.cloudOffload?.remotePath}
                      </div>
                    ))}
                  {deleteTargets.filter(hasDeletableRemote).length > 3 && (
                    <div className="opacity-60">
                      等共 {deleteTargets.filter(hasDeletableRemote).length} 个远程文件
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-2 text-xs">
              <button
                type="button"
                disabled={deleting}
                onClick={() => void executeDeleteTargets('library-only')}
                className="w-full py-2.5 px-4 rounded-xl border border-[var(--app-border)] font-semibold text-left flex items-center justify-between hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-50"
              >
                <span>仅从书库移除</span>
                <span className="text-[10px] opacity-55">保留本地与远程文件</span>
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void executeDeleteTargets('local-file')}
                className="w-full py-2.5 px-4 rounded-xl bg-amber-600 text-white font-semibold text-left flex items-center justify-between disabled:opacity-50"
              >
                <span>删除书库与本地文件</span>
                <span className="text-[10px] opacity-85">不影响远程源</span>
              </button>
              {deleteTargets.some(hasDeletableRemote) && (
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void executeDeleteTargets('remote-too')}
                  className="w-full py-2.5 px-4 rounded-xl bg-rose-600 text-white font-semibold text-left flex items-center justify-between disabled:opacity-50"
                >
                  <span>同时删除远程源文件</span>
                  <span className="text-[10px] opacity-85">Seafile / WebDAV 永久删除</span>
                </button>
              )}
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTargets([])}
                className="w-full py-2 rounded-xl text-center opacity-65 font-medium"
              >
                取消
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import {
  ArrowUp,
  BookOpen,
  Cloud,
  Database,
  Download,
  EyeOff,
  FileText,
  Folder,
  Home,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Star,
} from 'lucide-react';
import { useAppStore } from '../stores/app-store';
import { isRemoteEntryHidden, normalizeRemotePath } from '../core/privacy/hidden-dirs';
import {
  createRemoteAdapter,
  fetchSeafileRepos,
  MemosSource,
  type MemoNote,
} from '../core/sources/remote-sources';
import { OpdsSource, type OpdsFeed } from '../core/sources/opds-source';
import {
  batchCacheReaderChapters,
  buildTxtFromChapters,
  ReaderBookSourceClient,
  sortReaderSearchResults,
  uploadBookToRemoteSource,
  type ReaderSearchBook,
  type ReaderSourceInfo,
} from '../core/sources/reader-book-source';
import { RemoteTargetPickerModal } from '../components/RemoteTargetPickerModal';
import { detectBookFormat, encodeUtf8, formatBytes } from '../core/crypto';
import { hapticImpact } from '../core/platform/bridge';
import type { RemoteEntry, SeafileRepoInfo } from '../core/types';

export const SourcesPage: React.FC = () => {
  const {
    sources,
    privacyConfig,
    getSourceSecret,
    importBookBytes,
    openDirectBook,
    setOpenBookId,
    setActiveTab,
    saveSource,
    toggleFavoriteDir,
    addHiddenRemoteDir,
    showToast,
  } = useAppStore();

  const [selectedId, setSelectedId] = useState<string>(sources[0]?.id || '');
  const [seafileRepos, setSeafileRepos] = useState<SeafileRepoInfo[]>([]);
  const [activeRepoId, setActiveRepoId] = useState<string>('');
  const [activeRepoName, setActiveRepoName] = useState<string>('');
  const [showRepoPicker, setShowRepoPicker] = useState(false);

  const [currentPath, setCurrentPath] = useState('/');
  const [entries, setEntries] = useState<RemoteEntry[]>([]);
  const [memos, setMemos] = useState<MemoNote[]>([]);
  const [opdsFeed, setOpdsFeed] = useState<OpdsFeed | null>(null);
  const [opdsHistory, setOpdsHistory] = useState<string[]>([]);
  // Reader book-source state
  const [readerQuery, setReaderQuery] = useState('');
  const [readerAggregate, setReaderAggregate] = useState(true);
  const [readerSourcesList, setReaderSourcesList] = useState<ReaderSourceInfo[]>([]);
  const [selectedBookSourceUrl, setSelectedBookSourceUrl] = useState('');
  const [readerResults, setReaderResults] = useState<ReaderSearchBook[]>([]);
  const [readerSearchStage, setReaderSearchStage] = useState<null | 'single' | 'local' | 'all'>(null);
  const [readerHasOtherSources, setReaderHasOtherSources] = useState(false);
  const [cacheCount, setCacheCount] = useState<number>(50);
  const [cacheProgress, setCacheProgress] = useState<string | null>(null);
  const [uploadTargetBook, setUploadTargetBook] = useState<{
    fileName: string;
    bytes: Uint8Array;
  } | null>(null);
  const [uploadTargetSource, setUploadTargetSource] = useState<{
    source: typeof sources[number];
    secret: string;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [downloadingPath, setDownloadingPath] = useState<string | null>(null);
  const [filterText, setFilterText] = useState('');
  const [newMemoText, setNewMemoText] = useState('');
  const [showNewMemo, setShowNewMemo] = useState(false);

  const activeSource = sources.find((s) => s.id === selectedId) || sources[0] || null;

  const loadSeafileRepoList = async () => {
    if (!activeSource || activeSource.type !== 'seafile') return;
    setLoading(true);
    setLoadError(null);
    try {
      const secret = await getSourceSecret(activeSource.id);
      const repos = await fetchSeafileRepos({ baseUrl: activeSource.baseUrl, token: secret });
      setSeafileRepos(repos);
      setShowRepoPicker(true);
      setEntries([]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '获取 Seafile 资料库列表失败';
      setLoadError(msg);
      showToast(msg);
    } finally {
      setLoading(false);
    }
  };

  const loadDirectory = async (
    path = currentPath,
    repoOverride?: string,
    fallbackToRootOnError = false
  ) => {
    if (!activeSource) return;
    setLoading(true);
    setLoadError(null);
    try {
      const secret = await getSourceSecret(activeSource.id);
      if (activeSource.type === 'memos') {
        const memosClient = new MemosSource({ baseUrl: activeSource.baseUrl, token: secret });
        const list = await memosClient.list();
        setMemos(list);
        setEntries([]);
        setOpdsFeed(null);
        setShowRepoPicker(false);
      } else if (activeSource.type === 'opds') {
        const opds = new OpdsSource({
          baseUrl: activeSource.baseUrl,
          username: activeSource.username,
          password: secret,
        });
        const feed = await opds.fetchFeed(path !== '/' ? path : undefined);
        setOpdsFeed(feed);
        setEntries([]);
        setMemos([]);
        setShowRepoPicker(false);
      } else if (activeSource.type === 'reader') {
        const client = new ReaderBookSourceClient({
          baseUrl: activeSource.baseUrl,
          version: activeSource.readerVersion || 'auto',
          accessToken: secret,
        });
        const list = await client.getBookSources().catch(() => []);
        setReaderSourcesList(list);
        setEntries([]);
        setMemos([]);
        setOpdsFeed(null);
        setShowRepoPicker(false);
      } else if (activeSource.type === 'seafile') {
        const targetRepo = repoOverride ?? activeRepoId ?? activeSource.repoId ?? '';
        if (!targetRepo) {
          await loadSeafileRepoList();
          return;
        }
        const adapter = createRemoteAdapter(activeSource, secret, undefined, targetRepo);
        const list = await adapter.list(path);
        const sorted = [...list].sort((a, b) => {
          if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
          return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
        });
        setShowRepoPicker(false);
        setEntries(sorted);
        setCurrentPath(path);
        setMemos([]);
      } else {
        const adapter = createRemoteAdapter(activeSource, secret);
        const list = await adapter.list(path);
        const sorted = [...list].sort((a, b) => {
          if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
          return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
        });
        setShowRepoPicker(false);
        setEntries(sorted);
        setCurrentPath(path);
        setMemos([]);
      }
    } catch (err) {
      if (fallbackToRootOnError && path !== '/') {
        await loadDirectory('/', repoOverride, false);
        showToast(`默认目录 ${path} 无法访问，已回退到根目录`);
        return;
      }
      const msg = err instanceof Error ? err.message : '连接文件源失败';
      setLoadError(msg);
      showToast(msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!activeSource) return;
    setSelectedId(activeSource.id);
    const defaultDir = normalizeRemotePath(activeSource.rootPath || '/');
    if (activeSource.type === 'seafile') {
      const initialRepo = activeSource.repoId || '';
      setActiveRepoId(initialRepo);
      setActiveRepoName('');
      if (!initialRepo) {
        void loadSeafileRepoList();
      } else {
        void loadDirectory(defaultDir, initialRepo, defaultDir !== '/');
      }
    } else if (activeSource.type === 'webdav') {
      setActiveRepoId('');
      setShowRepoPicker(false);
      void loadDirectory(defaultDir, undefined, defaultDir !== '/');
    } else {
      setActiveRepoId('');
      setShowRepoPicker(false);
      void loadDirectory('/');
    }
  }, [activeSource?.id, activeSource?.repoId, activeSource?.rootPath]);

  const handleOpenRemoteFile = async (entry: RemoteEntry, mode: 'direct' | 'import') => {
    if (!activeSource || activeSource.type === 'memos') return;
    const format = detectBookFormat(entry.name);
    if (!format) {
      showToast(`暂不支持在线阅读该格式：${entry.name}`);
      return;
    }
    setDownloadingPath(entry.path);
    try {
      const secret = await getSourceSecret(activeSource.id);
      const adapter = createRemoteAdapter(
        activeSource,
        secret,
        undefined,
        activeSource.type === 'seafile' ? activeRepoId || activeSource.repoId : undefined
      );
      const bytes = await adapter.read(entry.path);
      const sourceRef = {
        sourceId: activeSource.id,
        sourceType: activeSource.type,
        repoId: activeSource.type === 'seafile' ? activeRepoId || activeSource.repoId : undefined,
        path: entry.path,
        version: entry.version,
      };
      await hapticImpact('medium');
      if (mode === 'direct') {
        openDirectBook({ fileName: entry.name, format, bytes, sourceRef });
      } else {
        const rec = await importBookBytes(entry.name, bytes, sourceRef);
        setOpenBookId(rec.id);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '读取远程文件失败');
    } finally {
      setDownloadingPath(null);
    }
  };

  const handleOpenMemo = async (memo: MemoNote) => {
    if (!activeSource) return;
    const bytes = encodeUtf8(memo.content);
    openDirectBook({
      fileName: `${memo.name.replace(/[\\/:*?"<>|]/g, '_')}.md`,
      format: 'md',
      bytes,
      sourceRef: { sourceId: activeSource.id, sourceType: 'memos', path: memo.id },
    });
  };

  const handleCreateMemo = async () => {
    if (!activeSource || activeSource.type !== 'memos' || !newMemoText.trim()) return;
    try {
      const secret = await getSourceSecret(activeSource.id);
      const client = new MemosSource({ baseUrl: activeSource.baseUrl, token: secret });
      await client.createPrivateMemo(newMemoText.trim());
      setNewMemoText('');
      setShowNewMemo(false);
      showToast('已新建私有 Memo');
      void loadDirectory('/');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '新建 Memo 失败');
    }
  };

  const goParent = () => {
    if (currentPath === '/') {
      if (activeSource?.type === 'seafile') {
        void loadSeafileRepoList();
      }
      return;
    }
    const segs = currentPath.split('/').filter(Boolean);
    segs.pop();
    void loadDirectory('/' + segs.join('/'));
  };

  const handleReaderSearch = async (forceAllSources = false) => {
    if (!activeSource || !readerQuery.trim()) return;
    setLoading(true);
    setLoadError(null);
    if (!forceAllSources) {
      setReaderResults([]);
      setReaderSearchStage(null);
      setReaderHasOtherSources(false);
    }
    try {
      const targetSources = readerAggregate
        ? sources.filter((s) => s.type === 'reader')
        : [activeSource];
      const allHits: ReaderSearchBook[] = [];
      let anyLocalStage = false;
      let anyHasOther = false;
      await Promise.all(
        targetSources.map(async (src) => {
          try {
            const sec = await getSourceSecret(src.id);
            const client = new ReaderBookSourceClient({
              baseUrl: src.baseUrl,
              version: src.readerVersion || 'auto',
              accessToken: sec,
            });
            const res = await client.searchBooksPrioritized(readerQuery.trim(), {
              bookSourceUrl: !readerAggregate && selectedBookSourceUrl ? selectedBookSourceUrl : undefined,
              sources: !readerAggregate && src.id === activeSource.id ? readerSourcesList : undefined,
              forceAllSources,
            });
            if (res.stage === 'local') anyLocalStage = true;
            if (res.hasOtherSources) anyHasOther = true;
            for (const h of res.books) {
              allHits.push({ ...h, sourceId: src.id, sourceName: src.name });
            }
          } catch {
            // keep partial results from other healthy Reader servers
          }
        })
      );
      const sorted = sortReaderSearchResults(allHits);
      setReaderResults(sorted);
      setReaderSearchStage(anyLocalStage && !forceAllSources ? 'local' : 'all');
      setReaderHasOtherSources(anyHasOther && !forceAllSources);
      if (sorted.length === 0) showToast('未搜索到匹配书籍');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '搜索书源失败';
      setLoadError(msg);
      showToast(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleCacheReaderBook = async (
    book: ReaderSearchBook,
    action: 'import' | 'download-local' | 'upload-cloud',
    limitCount: number
  ) => {
    const src = sources.find((s) => s.id === (book.sourceId || activeSource?.id));
    if (!src) return;
    setCacheProgress('正在拉取章节目录...');
    try {
      const sec = await getSourceSecret(src.id);
      const client = new ReaderBookSourceClient({
        baseUrl: src.baseUrl,
        version: src.readerVersion || 'auto',
        accessToken: sec,
      });
      const chapters = await client.getChapterList(book.bookUrl, { bookSourceUrl: book.origin });
      if (chapters.length === 0) throw new Error('未获取到章节目录');
      const cachedMap = await batchCacheReaderChapters({
        client,
        bookUrl: book.bookUrl,
        bookSourceUrl: book.origin,
        chapters,
        startIndex: 0,
        count: limitCount,
        onProgress: (done, total, title) => {
          setCacheProgress(`正在缓存 ${done}/${total}：${title}`);
        },
      });
      const assembled = chapters
        .filter((c) => cachedMap[c.index] !== undefined)
        .map((c) => ({ title: c.title, content: cachedMap[c.index] }));
      const bytes = buildTxtFromChapters(
        { title: book.name, author: book.author, originName: book.originName },
        assembled
      );
      const safeName = `${book.name.replace(/[\\/:*?"<>|]/g, '_')}.txt`;

      if (action === 'import') {
        const rec = await importBookBytes(safeName, bytes, {
          sourceId: src.id,
          sourceType: 'reader',
          path: book.bookUrl,
          bookUrl: book.bookUrl,
          bookSourceUrl: book.origin,
          bookSourceName: book.originName,
          latestChapter: book.latestChapterTitle,
        });
        setOpenBookId(rec.id);
        showToast(`已缓存 ${assembled.length} 章并加入本地书架`);
      } else if (action === 'download-local') {
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        const blob = new Blob([copy], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = safeName;
        a.click();
        URL.revokeObjectURL(url);
        showToast(`已下载本地文件：${safeName}（${assembled.length} 章）`);
      } else {
        const cloudSources = sources.filter((s) => s.type === 'seafile' || s.type === 'webdav');
        if (cloudSources.length === 0) {
          showToast('请先在设置中配置 Seafile 或 WebDAV 文件源');
          return;
        }
        const first = cloudSources[0];
        const cloudSec = await getSourceSecret(first.id);
        setUploadTargetBook({ fileName: safeName, bytes });
        setUploadTargetSource({ source: first, secret: cloudSec });
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '缓存书籍失败');
    } finally {
      setCacheProgress(null);
    }
  };

  const effectiveRepoId =
    activeSource?.type === 'seafile' ? activeRepoId || activeSource.repoId : undefined;

  const filteredEntries = entries.filter((e) => {
    if (
      activeSource &&
      (activeSource.type === 'seafile' || activeSource.type === 'webdav') &&
      isRemoteEntryHidden(activeSource.id, effectiveRepoId, e.path, privacyConfig)
    ) {
      return false;
    }
    return filterText.trim() ? e.name.toLowerCase().includes(filterText.trim().toLowerCase()) : true;
  });

  // If user is currently inside a directory that becomes hidden, bounce back to root automatically
  useEffect(() => {
    if (
      activeSource &&
      (activeSource.type === 'seafile' || activeSource.type === 'webdav') &&
      currentPath !== '/' &&
      isRemoteEntryHidden(activeSource.id, effectiveRepoId, currentPath, privacyConfig)
    ) {
      void loadDirectory('/');
    }
  }, [privacyConfig.hideProtectedDirs, privacyConfig.hiddenDirs.length, currentPath, activeSource?.id]);

  const isFavDir = activeSource?.favoriteDirs?.includes(currentPath) || false;

  return (
    <div className="flex flex-col h-full app-shell-bg">
      <header className="pt-safe px-5 pb-3 flex items-center justify-between sticky top-0 z-10 app-shell-bg/90 backdrop-blur-xl">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">远程文件源</h1>
          <p className="text-xs opacity-60">Seafile 全资料库 · WebDAV · Memos</p>
        </div>
        <button
          type="button"
          onClick={() => setActiveTab('settings')}
          className="flex items-center gap-1.5 px-3 py-2 rounded-full app-card border text-xs font-medium"
        >
          <Settings2 className="w-3.5 h-3.5" />
          管理配置
        </button>
      </header>

      <main className="flex-1 overflow-y-auto px-5 pb-28 space-y-4">
        {sources.length === 0 ? (
          <div className="py-20 text-center space-y-4">
            <div className="w-16 h-16 mx-auto rounded-3xl bg-sky-500/10 text-sky-600 flex items-center justify-center">
              <Cloud className="w-8 h-8" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-semibold">尚未配置远程文件源</h3>
              <p className="text-xs opacity-60 max-w-xs mx-auto">
                支持 Seafile（列出全部资料库与目录）、WebDAV（强 ETag 保护）与 Memos，支持在线直读或缓存至书架。
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className="px-5 py-2.5 rounded-full bg-amber-600 text-white text-xs font-semibold shadow-sm"
            >
              前往设置添加文件源
            </button>
          </div>
        ) : (
          <>
            {/* Source Selector Pills */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {sources.map((src) => (
                <button
                  key={src.id}
                  type="button"
                  onClick={() => setSelectedId(src.id)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-medium shrink-0 transition ${
                    activeSource?.id === src.id
                      ? 'bg-amber-600 text-white shadow-xs'
                      : 'app-card border'
                  }`}
                >
                  {src.name} ({src.type.toUpperCase()})
                </button>
              ))}
            </div>

            {/* Error Banner with Retry */}
            {loadError && (
              <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs flex items-center justify-between gap-2">
                <span className="break-all">{loadError}</span>
                <button
                  type="button"
                  onClick={() => (showRepoPicker ? void loadSeafileRepoList() : void loadDirectory(currentPath))}
                  className="px-3 py-1 rounded-lg bg-rose-600 text-white shrink-0 font-medium"
                >
                  重试
                </button>
              </div>
            )}

            {/* Seafile All Libraries Picker */}
            {activeSource?.type === 'seafile' && showRepoPicker && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-semibold opacity-70">
                    全部资料库 ({seafileRepos.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => void loadSeafileRepoList()}
                    className="p-1.5 rounded-full app-card border"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  </button>
                </div>
                {loading && seafileRepos.length === 0 ? (
                  <div className="py-12 text-center text-xs opacity-60">正在加载 Seafile 资料库列表...</div>
                ) : (
                  seafileRepos.map((repo) => (
                    <button
                      key={repo.id}
                      type="button"
                      onClick={() => {
                        setActiveRepoId(repo.id);
                        setActiveRepoName(repo.name);
                        void loadDirectory('/', repo.id);
                      }}
                      className="w-full flex items-center gap-3 p-3.5 rounded-2xl app-card border text-left active:scale-[0.99] transition"
                    >
                      <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-600 flex items-center justify-center shrink-0">
                        <Database className="w-5 h-5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-semibold truncate flex items-center gap-1.5">
                          <span>{repo.name}</span>
                          {repo.encrypted && <Lock className="w-3 h-3 text-amber-500 shrink-0" />}
                        </div>
                        <div className="text-[11px] opacity-60">
                          {formatBytes(repo.size)} · 权限 {repo.permission}
                        </div>
                      </div>
                    </button>
                  ))
                )}
              </div>
            )}

            {/* Directory Browser */}
            {activeSource &&
              activeSource.type !== 'memos' &&
              activeSource.type !== 'opds' &&
              activeSource.type !== 'reader' &&
              !showRepoPicker && (
              <>
                <div className="flex items-center gap-2 app-card p-2.5 rounded-2xl border">
                  <button
                    type="button"
                    onClick={goParent}
                    disabled={currentPath === '/' && activeSource.type !== 'seafile'}
                    className="p-2 rounded-xl hover:bg-black/5 disabled:opacity-30"
                    aria-label="上级目录"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <div className="flex-1 min-w-0">
                    {activeSource.type === 'seafile' && activeRepoName && (
                      <div className="text-[10px] text-amber-600 font-semibold truncate">
                        {activeRepoName}
                      </div>
                    )}
                    <div className="text-xs font-mono truncate opacity-80">{currentPath}</div>
                  </div>
                  {activeSource.type === 'seafile' && (
                    <button
                      type="button"
                      onClick={() => void loadSeafileRepoList()}
                      className="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-600 text-[11px] font-semibold shrink-0"
                    >
                      切换库
                    </button>
                  )}
                  {(activeSource.type === 'seafile' || activeSource.type === 'webdav') && (
                    <button
                      type="button"
                      onClick={async () => {
                        const normPath = normalizeRemotePath(currentPath);
                        await saveSource({
                          ...activeSource,
                          repoId:
                            activeSource.type === 'seafile'
                              ? effectiveRepoId || activeSource.repoId
                              : activeSource.repoId,
                          rootPath: normPath,
                          updatedAt: new Date().toISOString(),
                        });
                        showToast(`已设为默认进入目录：${normPath}`);
                      }}
                      className="p-2 rounded-xl hover:bg-black/5"
                      title="将当前目录设为默认进入目录"
                      aria-label="设为默认目录"
                    >
                      <Home
                        className={`w-4 h-4 ${
                          normalizeRemotePath(activeSource.rootPath || '/') ===
                            normalizeRemotePath(currentPath) &&
                          (activeSource.type !== 'seafile' ||
                            (activeSource.repoId || '') === (effectiveRepoId || ''))
                            ? 'text-amber-500'
                            : 'opacity-70'
                        }`}
                      />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => toggleFavoriteDir(activeSource.id, currentPath)}
                    className="p-2 rounded-xl hover:bg-black/5"
                    aria-label="收藏目录"
                  >
                    <Star className={`w-4 h-4 ${isFavDir ? 'fill-amber-400 text-amber-400' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => void loadDirectory(currentPath)}
                    className="p-2 rounded-xl hover:bg-black/5"
                    aria-label="刷新"
                  >
                    <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                  </button>
                </div>

                {activeSource.favoriteDirs && activeSource.favoriteDirs.length > 0 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto">
                    {activeSource.favoriteDirs
                      .filter(
                        (dir) =>
                          !isRemoteEntryHidden(activeSource.id, effectiveRepoId, dir, privacyConfig)
                      )
                      .map((dir) => (
                      <button
                        key={dir}
                        type="button"
                        onClick={() => void loadDirectory(dir)}
                        className="px-2.5 py-1 rounded-lg text-[11px] bg-amber-500/10 text-amber-600 shrink-0"
                      >
                        ★ {dir}
                      </button>
                    ))}
                  </div>
                )}

                <div className="relative">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-45" />
                  <input
                    type="search"
                    value={filterText}
                    onChange={(e) => setFilterText(e.target.value)}
                    placeholder="筛选当前目录..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl app-card border text-xs outline-none"
                  />
                </div>

                <div className="space-y-2">
                  {loading && entries.length === 0 ? (
                    <div className="py-12 text-center text-xs opacity-60">正在加载远程目录...</div>
                  ) : (
                    filteredEntries.map((entry) => {
                      const supported = entry.kind === 'directory' || !!detectBookFormat(entry.name);
                      const isDownloading = downloadingPath === entry.path;
                      return (
                        <div
                          key={entry.path}
                          className="flex items-center gap-3 p-3 rounded-2xl app-card border"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              entry.kind === 'directory'
                                ? void loadDirectory(entry.path)
                                : void handleOpenRemoteFile(entry, 'direct')
                            }
                            disabled={isDownloading}
                            className="flex items-center gap-3 flex-1 min-w-0 text-left"
                          >
                            <div
                              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                                entry.kind === 'directory'
                                  ? 'bg-amber-500/15 text-amber-600'
                                  : supported
                                    ? 'bg-sky-500/15 text-sky-600'
                                    : 'bg-black/5 dark:bg-white/10 opacity-45'
                              }`}
                            >
                              {entry.kind === 'directory' ? (
                                <Folder className="w-5 h-5" />
                              ) : (
                                <FileText className="w-5 h-5" />
                              )}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="text-sm font-medium truncate">{entry.name}</div>
                              <div className="text-[11px] opacity-60">
                                {entry.kind === 'directory'
                                  ? '文件夹'
                                  : `${entry.size !== null ? formatBytes(entry.size) : '文件'}${
                                      supported ? ' · 点击直接阅读' : ' · 暂不支持格式'
                                    }`}
                              </div>
                            </div>
                          </button>
                          {entry.kind === 'directory' &&
                            (activeSource.type === 'seafile' || activeSource.type === 'webdav') && (
                              <button
                                type="button"
                                onClick={() => {
                                  addHiddenRemoteDir({
                                    sourceId: activeSource.id,
                                    sourceName: activeSource.name,
                                    repoId: effectiveRepoId,
                                    repoName: activeRepoName || undefined,
                                    dirPath: entry.path,
                                  });
                                  showToast(
                                    privacyConfig.hideProtectedDirs
                                      ? `已隐藏目录「${entry.name}」（可在设置中恢复）`
                                      : `已标记私密目录「${entry.name}」`
                                  );
                                }}
                                className="p-2 rounded-xl bg-black/5 dark:bg-white/10 opacity-70 hover:opacity-100 hover:text-amber-600 shrink-0"
                                title="快速隐藏此目录（无痕保护）"
                              >
                                <EyeOff className="w-4 h-4" />
                              </button>
                            )}
                          {entry.kind === 'file' && supported && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                disabled={isDownloading}
                                onClick={() => void handleOpenRemoteFile(entry, 'direct')}
                                className="p-2 rounded-xl bg-amber-500/15 text-amber-600"
                                title="在线直读（不导入书架）"
                              >
                                <BookOpen className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                disabled={isDownloading}
                                onClick={() => void handleOpenRemoteFile(entry, 'import')}
                                className="p-2 rounded-xl bg-black/5 dark:bg-white/10"
                                title="下载并加入书架"
                              >
                                <Download
                                  className={`w-4 h-4 ${isDownloading ? 'animate-bounce text-amber-600' : ''}`}
                                />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            )}

            {/* Reader Book-Source Search, Offline Batch Cache & Cloud Export View */}
            {activeSource && activeSource.type === 'reader' && (
              <div className="space-y-3">
                <div className="p-3 rounded-2xl app-card border space-y-2.5">
                  <div className="flex items-center gap-2">
                    <input
                      type="search"
                      value={readerQuery}
                      onChange={(e) => setReaderQuery(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && void handleReaderSearch()}
                      placeholder="输入书名或作者搜索阅读书源..."
                      className="flex-1 px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
                    />
                    <button
                      type="button"
                      disabled={loading || !readerQuery.trim()}
                      onClick={() => void handleReaderSearch()}
                      className="px-3.5 py-2 rounded-xl bg-amber-600 text-white text-xs font-semibold shrink-0 disabled:opacity-40"
                    >
                      {loading ? '搜索中...' : '搜书'}
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={readerAggregate}
                        onChange={(e) => setReaderAggregate(e.target.checked)}
                        className="accent-amber-600"
                      />
                      <span>聚合搜索全部阅读书源 ({sources.filter((s) => s.type === 'reader').length})</span>
                    </label>
                    <select
                      value={cacheCount}
                      onChange={(e) => setCacheCount(Number(e.target.value))}
                      className="px-2 py-1 rounded-lg bg-black/5 dark:bg-white/10 text-[11px] outline-none"
                    >
                      <option value={20}>缓存 20 章</option>
                      <option value={50}>缓存 50 章</option>
                      <option value={100}>缓存 100 章</option>
                      <option value={999999}>全本缓存</option>
                    </select>
                  </div>
                  {!readerAggregate && readerSourcesList.length > 0 && (
                    <select
                      value={selectedBookSourceUrl}
                      onChange={(e) => setSelectedBookSourceUrl(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
                    >
                      <option value="">本地书源优先 · 怡心湖置顶 ({readerSourcesList.length})</option>
                      {readerSourcesList.map((rs) => (
                        <option key={rs.bookSourceUrl} value={rs.bookSourceUrl}>
                          {rs.bookSourceName}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {cacheProgress && (
                  <div className="p-3 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-xs font-medium text-amber-700 dark:text-amber-300">
                    {cacheProgress}
                  </div>
                )}

                {readerSearchStage === 'local' && readerHasOtherSources && readerResults.length > 0 && (
                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs">
                    <span className="text-emerald-700 dark:text-emerald-300">
                      已优先命中本地书源（本地怡心湖置顶）
                    </span>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => void handleReaderSearch(true)}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-medium shrink-0"
                    >
                      继续检索其它书源
                    </button>
                  </div>
                )}

                {readerResults.map((item, idx) => (
                  <div
                    key={`${item.bookUrl}-${idx}`}
                    className="p-3.5 rounded-2xl app-card border space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-bold truncate">{item.name}</div>
                        <div className="text-[11px] opacity-65 truncate">
                          {item.author || '未知作者'} · {item.originName}
                          {item.sourceName ? ` (${item.sourceName})` : ''}
                        </div>
                        {item.latestChapterTitle && (
                          <div className="text-[11px] text-amber-600 truncate mt-0.5">
                            最新：{item.latestChapterTitle}
                          </div>
                        )}
                      </div>
                    </div>
                    {item.intro && (
                      <p className="text-xs opacity-65 line-clamp-2">{item.intro}</p>
                    )}
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <button
                        type="button"
                        disabled={Boolean(cacheProgress)}
                        onClick={() => void handleCacheReaderBook(item, 'import', cacheCount)}
                        className="px-2.5 py-1.5 rounded-xl bg-amber-600 text-white text-xs font-semibold"
                      >
                        {cacheCount >= 999999 ? '全本缓存并阅读' : `缓存${cacheCount}章并阅读`}
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(cacheProgress)}
                        onClick={() => void handleCacheReaderBook(item, 'import', 999999)}
                        className="px-2.5 py-1.5 rounded-xl bg-black/5 dark:bg-white/10 text-xs font-medium"
                      >
                        全本离线
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(cacheProgress)}
                        onClick={() => void handleCacheReaderBook(item, 'download-local', cacheCount)}
                        className="px-2.5 py-1.5 rounded-xl bg-black/5 dark:bg-white/10 text-xs font-medium"
                      >
                        下到本地
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(cacheProgress)}
                        onClick={() => void handleCacheReaderBook(item, 'upload-cloud', cacheCount)}
                        className="px-2.5 py-1.5 rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400 text-xs font-medium"
                      >
                        存到 Seafile/WebDAV
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* OPDS Catalog Source View (C2) */}
            {activeSource && activeSource.type === 'opds' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 app-card p-2.5 rounded-2xl border">
                  <button
                    type="button"
                    disabled={opdsHistory.length === 0}
                    onClick={() => {
                      const prev = [...opdsHistory];
                      const backUrl = prev.pop();
                      setOpdsHistory(prev);
                      void loadDirectory(backUrl || '/');
                    }}
                    className="p-2 rounded-xl hover:bg-black/5 disabled:opacity-30"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <div className="flex-1 min-w-0 text-xs font-semibold truncate">
                    {opdsFeed?.title || activeSource.name}
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadDirectory(opdsFeed?.url || '/')}
                    className="p-2 rounded-xl hover:bg-black/5"
                  >
                    <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                  </button>
                </div>

                {opdsFeed?.entries.map((entry) => (
                  <div key={entry.id} className="p-3.5 rounded-2xl app-card border space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold truncate">{entry.title}</div>
                        {entry.author && <div className="text-[11px] opacity-65">{entry.author}</div>}
                      </div>
                      {entry.navigationUrl && entry.downloads.length === 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            if (opdsFeed?.url) setOpdsHistory((h) => [...h, opdsFeed.url]);
                            void loadDirectory(entry.navigationUrl!);
                          }}
                          className="px-3 py-1 rounded-xl bg-amber-500/15 text-amber-600 text-xs font-semibold shrink-0"
                        >
                          进入目录
                        </button>
                      )}
                    </div>
                    {entry.summary && <p className="text-xs opacity-65 line-clamp-2">{entry.summary}</p>}
                    {entry.downloads.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {entry.downloads.map((dl) => (
                          <button
                            key={dl.href}
                            type="button"
                            disabled={downloadingPath === dl.href}
                            onClick={async () => {
                              setDownloadingPath(dl.href);
                              try {
                                const secret = await getSourceSecret(activeSource.id);
                                const opds = new OpdsSource({
                                  baseUrl: activeSource.baseUrl,
                                  username: activeSource.username,
                                  password: secret,
                                });
                                const bytes = await opds.downloadBook(dl.href);
                                const safeName = `${entry.title.replace(/[\\/:*?"<>|]/g, '_')}.${dl.format}`;
                                const rec = await importBookBytes(safeName, bytes);
                                setOpenBookId(rec.id);
                                showToast(`已下载并导入「${entry.title}」`);
                              } catch (err) {
                                showToast(err instanceof Error ? err.message : 'OPDS 下载失败');
                              } finally {
                                setDownloadingPath(null);
                              }
                            }}
                            className="px-3 py-1.5 rounded-xl bg-amber-600 text-white text-xs font-semibold flex items-center gap-1"
                          >
                            <Download className="w-3.5 h-3.5" />
                            {downloadingPath === dl.href ? '下载中...' : `下载 ${dl.format.toUpperCase()}`}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}

                {opdsFeed?.nextPageUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      if (opdsFeed.url) setOpdsHistory((h) => [...h, opdsFeed.url]);
                      void loadDirectory(opdsFeed.nextPageUrl!);
                    }}
                    className="w-full py-2.5 rounded-xl app-card border text-xs font-semibold"
                  >
                    加载下一页
                  </button>
                )}
              </div>
            )}

            {/* Memos Source View */}
            {activeSource && activeSource.type === 'memos' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs opacity-65">共 {memos.length} 条笔记</span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setShowNewMemo((v) => !v)}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-amber-600 text-white text-xs font-medium"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      新建私有 Memo
                    </button>
                    <button
                      type="button"
                      onClick={() => void loadDirectory('/')}
                      className="p-1.5 rounded-full app-card border"
                    >
                      <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                    </button>
                  </div>
                </div>

                {showNewMemo && (
                  <div className="p-3.5 rounded-2xl app-card border space-y-2.5">
                    <textarea
                      rows={4}
                      value={newMemoText}
                      onChange={(e) => setNewMemoText(e.target.value)}
                      placeholder="输入 Markdown 笔记内容（将以 PRIVATE 私有可见性创建）..."
                      className="w-full text-xs bg-transparent outline-none"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowNewMemo(false)}
                        className="px-3 py-1.5 text-xs opacity-70"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCreateMemo()}
                        className="px-3.5 py-1.5 rounded-full bg-amber-600 text-white text-xs font-semibold"
                      >
                        确认发布私有 Memo
                      </button>
                    </div>
                  </div>
                )}

                {memos.map((memo) => (
                  <button
                    key={memo.id}
                    type="button"
                    onClick={() => void handleOpenMemo(memo)}
                    className="w-full text-left p-4 rounded-2xl app-card border space-y-1.5"
                  >
                    <div className="text-sm font-semibold truncate">{memo.name}</div>
                    <p className="text-xs opacity-65 line-clamp-3">{memo.content}</p>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </main>

      {uploadTargetBook && uploadTargetSource && (
        <RemoteTargetPickerModal
          open={true}
          mode="directory"
          title={`保存「${uploadTargetBook.fileName}」到云端书库`}
          source={uploadTargetSource.source}
          secret={uploadTargetSource.secret}
          availableSources={sources.filter((s) => s.type === 'seafile' || s.type === 'webdav')}
          getSourceSecret={getSourceSecret}
          initialRepoId={uploadTargetSource.source.repoId || ''}
          initialDir="/"
          onClose={() => {
            setUploadTargetBook(null);
            setUploadTargetSource(null);
          }}
          onConfirm={async (sel) => {
            const targetSrc =
              sources.find((s) => s.id === sel.sourceId) || uploadTargetSource.source;
            const sec = await getSourceSecret(targetSrc.id);
            const adapter = createRemoteAdapter(
              targetSrc,
              sec,
              undefined,
              targetSrc.type === 'seafile' ? sel.repoId || targetSrc.repoId : undefined
            );
            try {
              const res = await uploadBookToRemoteSource({
                adapter,
                directory: sel.directory,
                fileName: uploadTargetBook.fileName,
                bytes: uploadTargetBook.bytes,
              });
              showToast(
                res.conflict
                  ? `云端已存在同名文件：${res.path}（未覆盖）`
                  : `已保存至云端：${res.path}`
              );
            } catch (err) {
              showToast(err instanceof Error ? err.message : '上传云端失败');
            } finally {
              setUploadTargetBook(null);
              setUploadTargetSource(null);
            }
          }}
        />
      )}
    </div>
  );
};

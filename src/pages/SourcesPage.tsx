import React, { useEffect, useState } from 'react';
import {
  ArrowUp,
  Cloud,
  Download,
  FileText,
  Folder,
  RefreshCw,
  Search,
  Settings2,
  Star,
  Plus,
} from 'lucide-react';
import { useAppStore } from '../stores/app-store';
import {
  createRemoteAdapter,
  MemosSource,
  type MemoNote,
} from '../core/sources/remote-sources';
import { detectBookFormat, encodeUtf8, formatBytes } from '../core/crypto';
import { hapticImpact } from '../core/platform/bridge';
import type { RemoteEntry } from '../core/types';

export const SourcesPage: React.FC = () => {
  const {
    sources,
    getSourceSecret,
    importBookBytes,
    setOpenBookId,
    setActiveTab,
    toggleFavoriteDir,
    showToast,
  } = useAppStore();

  const [selectedId, setSelectedId] = useState<string>(sources[0]?.id || '');
  const [currentPath, setCurrentPath] = useState('/');
  const [entries, setEntries] = useState<RemoteEntry[]>([]);
  const [memos, setMemos] = useState<MemoNote[]>([]);
  const [loading, setLoading] = useState(false);
  const [downloadingPath, setDownloadingPath] = useState<string | null>(null);
  const [filterText, setFilterText] = useState('');
  const [newMemoText, setNewMemoText] = useState('');
  const [showNewMemo, setShowNewMemo] = useState(false);

  const activeSource = sources.find((s) => s.id === selectedId) || sources[0] || null;

  const loadDirectory = async (path = currentPath) => {
    if (!activeSource) return;
    setLoading(true);
    try {
      const secret = await getSourceSecret(activeSource.id);
      if (activeSource.type === 'memos') {
        const memosClient = new MemosSource({ baseUrl: activeSource.baseUrl, token: secret });
        const list = await memosClient.list();
        setMemos(list);
        setEntries([]);
      } else {
        const adapter = createRemoteAdapter(activeSource, secret);
        const list = await adapter.list(path);
        const sorted = [...list].sort((a, b) => {
          if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
          return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
        });
        setEntries(sorted);
        setCurrentPath(path);
        setMemos([]);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '连接文件源失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (activeSource) {
      setSelectedId(activeSource.id);
      void loadDirectory('/');
    }
  }, [activeSource?.id]);

  const handleOpenRemoteFile = async (entry: RemoteEntry) => {
    if (!activeSource || activeSource.type === 'memos') return;
    if (!detectBookFormat(entry.name)) {
      showToast(`暂不支持在线阅读该格式：${entry.name}`);
      return;
    }
    setDownloadingPath(entry.path);
    try {
      const secret = await getSourceSecret(activeSource.id);
      const adapter = createRemoteAdapter(activeSource, secret);
      const bytes = await adapter.read(entry.path);
      const rec = await importBookBytes(entry.name, bytes, {
        sourceId: activeSource.id,
        sourceType: activeSource.type,
        path: entry.path,
        version: entry.version,
      });
      await hapticImpact('medium');
      setOpenBookId(rec.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '下载文件失败');
    } finally {
      setDownloadingPath(null);
    }
  };

  const handleOpenMemo = async (memo: MemoNote) => {
    if (!activeSource) return;
    try {
      const bytes = encodeUtf8(memo.content);
      const rec = await importBookBytes(`${memo.name.replace(/[\\/:*?"<>|]/g, '_')}.md`, bytes, {
        sourceId: activeSource.id,
        sourceType: 'memos',
        path: memo.id,
      });
      setOpenBookId(rec.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '打开 Memo 失败');
    }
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
    if (currentPath === '/') return;
    const segs = currentPath.split('/').filter(Boolean);
    segs.pop();
    void loadDirectory('/' + segs.join('/'));
  };

  const filteredEntries = entries.filter((e) =>
    filterText.trim()
      ? e.name.toLowerCase().includes(filterText.trim().toLowerCase())
      : true
  );

  const isFavDir = activeSource?.favoriteDirs?.includes(currentPath) || false;

  return (
    <div className="flex flex-col h-full bg-[#f6f5f0] dark:bg-[#111214] text-[#1c1b18] dark:text-[#eceae4]">
      <header className="pt-safe px-5 pb-3 flex items-center justify-between sticky top-0 z-10 bg-[#f6f5f0]/85 dark:bg-[#111214]/85 backdrop-blur-xl">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">远程文件源</h1>
          <p className="text-xs text-neutral-500">Seafile · WebDAV · Memos</p>
        </div>
        <button
          type="button"
          onClick={() => setActiveTab('settings')}
          className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-white dark:bg-neutral-800 border border-black/5 dark:border-white/10 text-xs font-medium"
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
              <p className="text-xs text-neutral-500 max-w-xs mx-auto">
                支持 Seafile（含账密换 Token）、WebDAV（强 ETag 保护）与 Memos 笔记源，可直读或离线缓存。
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
                      ? 'bg-neutral-900 text-white dark:bg-amber-500 dark:text-neutral-950'
                      : 'bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10'
                  }`}
                >
                  {src.name} ({src.type.toUpperCase()})
                </button>
              ))}
            </div>

            {activeSource && activeSource.type !== 'memos' && (
              <>
                {/* Path & Controls Bar */}
                <div className="flex items-center gap-2 bg-white dark:bg-neutral-900 p-2.5 rounded-2xl border border-black/5 dark:border-white/10">
                  <button
                    type="button"
                    onClick={goParent}
                    disabled={currentPath === '/'}
                    className="p-2 rounded-xl hover:bg-black/5 disabled:opacity-30"
                    aria-label="上级目录"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <div className="flex-1 text-xs font-mono truncate opacity-80">{currentPath}</div>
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

                {/* Favorite Dirs */}
                {activeSource.favoriteDirs && activeSource.favoriteDirs.length > 0 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto">
                    {activeSource.favoriteDirs.map((dir) => (
                      <button
                        key={dir}
                        type="button"
                        onClick={() => void loadDirectory(dir)}
                        className="px-2.5 py-1 rounded-lg text-[11px] bg-amber-500/10 text-amber-700 dark:text-amber-300 shrink-0"
                      >
                        ★ {dir}
                      </button>
                    ))}
                  </div>
                )}

                {/* Directory Search */}
                <div className="relative">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
                  <input
                    type="search"
                    value={filterText}
                    onChange={(e) => setFilterText(e.target.value)}
                    placeholder="筛选当前目录..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 text-xs outline-none"
                  />
                </div>

                {/* File List */}
                <div className="space-y-2">
                  {loading && entries.length === 0 ? (
                    <div className="py-12 text-center text-xs opacity-60">正在加载远程目录...</div>
                  ) : (
                    filteredEntries.map((entry) => {
                      const supported = entry.kind === 'directory' || !!detectBookFormat(entry.name);
                      const isDownloading = downloadingPath === entry.path;
                      return (
                        <button
                          key={entry.path}
                          type="button"
                          onClick={() =>
                            entry.kind === 'directory'
                              ? void loadDirectory(entry.path)
                              : void handleOpenRemoteFile(entry)
                          }
                          disabled={isDownloading}
                          className="w-full flex items-center gap-3 p-3 rounded-2xl bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 text-left active:scale-[0.99] transition"
                        >
                          <div
                            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                              entry.kind === 'directory'
                                ? 'bg-amber-500/15 text-amber-600'
                                : supported
                                  ? 'bg-sky-500/15 text-sky-600'
                                  : 'bg-neutral-200 dark:bg-neutral-800 text-neutral-400'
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
                            <div className="text-[11px] text-neutral-500">
                              {entry.kind === 'directory'
                                ? '文件夹'
                                : `${entry.size !== null ? formatBytes(entry.size) : '文件'}${
                                    supported ? ' · 点击下载并阅读' : ' · 暂不支持格式'
                                  }`}
                            </div>
                          </div>
                          {entry.kind === 'file' && supported && (
                            <Download
                              className={`w-4 h-4 text-neutral-400 ${isDownloading ? 'animate-bounce text-amber-600' : ''}`}
                            />
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </>
            )}

            {/* Memos Source View */}
            {activeSource && activeSource.type === 'memos' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-neutral-500">共 {memos.length} 条笔记</span>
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
                      className="p-1.5 rounded-full bg-white dark:bg-neutral-800 border border-black/5"
                    >
                      <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                    </button>
                  </div>
                </div>

                {showNewMemo && (
                  <div className="p-3.5 rounded-2xl bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 space-y-2.5">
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
                    className="w-full text-left p-4 rounded-2xl bg-white dark:bg-neutral-900 border border-black/5 dark:border-white/10 space-y-1.5"
                  >
                    <div className="text-sm font-semibold truncate">{memo.name}</div>
                    <p className="text-xs text-neutral-500 line-clamp-3">{memo.content}</p>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import {
  ArrowUp,
  Check,
  Database,
  Download,
  FileType2,
  Folder,
  FolderPlus,
  Lock,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  createRemoteAdapter,
  fetchSeafileRepos,
} from '../core/sources/remote-sources';
import { formatBytes, safePath } from '../core/crypto';
import type { RemoteEntry, SeafileRepoInfo, SourceProfile } from '../core/types';

export interface RemoteTargetSelection {
  sourceId?: string;
  repoId: string;
  repoName?: string;
  directory: string;
}

export interface RemoteFileSelection {
  source: SourceProfile;
  secret: string;
  repoId: string;
  entry: RemoteEntry;
}

interface RemoteTargetPickerModalProps {
  open: boolean;
  title: string;
  mode?: 'directory' | 'file';
  fileExtensions?: string[];
  source: SourceProfile;
  secret: string;
  availableSources?: SourceProfile[];
  getSourceSecret?: (sourceId: string) => Promise<string>;
  initialRepoId?: string;
  initialDir?: string;
  onConfirm?: (selection: RemoteTargetSelection) => void;
  onSelectFile?: (selection: RemoteFileSelection) => Promise<void> | void;
  onClose: () => void;
}

export const RemoteTargetPickerModal: React.FC<RemoteTargetPickerModalProps> = ({
  open,
  title,
  mode = 'directory',
  fileExtensions = [],
  source,
  secret,
  availableSources,
  getSourceSecret,
  initialRepoId,
  initialDir,
  onConfirm,
  onSelectFile,
  onClose,
}) => {
  const [activeSource, setActiveSource] = useState<SourceProfile>(source);
  const [activeSecret, setActiveSecret] = useState<string>(secret);
  const [repos, setRepos] = useState<SeafileRepoInfo[]>([]);
  const [showRepos, setShowRepos] = useState(false);
  const [repoId, setRepoId] = useState(initialRepoId || source.repoId || '');
  const [repoName, setRepoName] = useState('');
  const [currentPath, setCurrentPath] = useState(initialDir || '/');
  const [entries, setEntries] = useState<RemoteEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [pickingPath, setPickingPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newDirName, setNewDirName] = useState('');
  const [creatingDir, setCreatingDir] = useState(false);

  const matchesFileExt = (name: string) => {
    if (fileExtensions.length === 0) return true;
    const lower = name.toLowerCase();
    return fileExtensions.some((ext) => lower.endsWith(ext.toLowerCase()));
  };

  const loadRepos = async (src = activeSource, sec = activeSecret) => {
    if (src.type !== 'seafile') return;
    setLoading(true);
    setError(null);
    try {
      const list = await fetchSeafileRepos({ baseUrl: src.baseUrl, token: sec });
      setRepos(list);
      setShowRepos(true);
      setEntries([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载 Seafile 资料库失败');
    } finally {
      setLoading(false);
    }
  };

  const loadDir = async (
    dir: string,
    overrideRepoId?: string,
    src = activeSource,
    sec = activeSecret
  ) => {
    setLoading(true);
    setError(null);
    try {
      const targetRepo = overrideRepoId ?? repoId;
      if (src.type === 'seafile' && !targetRepo) {
        await loadRepos(src, sec);
        return;
      }
      const adapter = createRemoteAdapter(
        src,
        sec,
        undefined,
        src.type === 'seafile' ? targetRepo : undefined
      );
      const list = await adapter.list(dir);
      const filtered = list
        .filter((e) =>
          mode === 'file'
            ? e.kind === 'directory' || matchesFileExt(e.name)
            : e.kind === 'directory'
        )
        .sort((a, b) => {
          if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
          return a.name.localeCompare(b.name, undefined, { numeric: true });
        });
      setEntries(filtered);
      setCurrentPath(safePath(dir));
      setShowRepos(false);
    } catch (err) {
      if (dir !== '/') {
        try {
          const adapter = createRemoteAdapter(
            src,
            sec,
            undefined,
            src.type === 'seafile' ? (overrideRepoId ?? repoId) : undefined
          );
          const rootList = await adapter.list('/');
          setEntries(
            rootList.filter((e) =>
              mode === 'file'
                ? e.kind === 'directory' || matchesFileExt(e.name)
                : e.kind === 'directory'
            )
          );
          setCurrentPath('/');
          setShowRepos(false);
          setLoading(false);
          return;
        } catch {
          // fall through
        }
      }
      setError(err instanceof Error ? err.message : '读取目录失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setActiveSource(source);
    setActiveSecret(secret);
    const initRepo = initialRepoId || source.repoId || '';
    setRepoId(initRepo);
    setRepoName('');
    setNewDirName('');
    setError(null);
    setPickingPath(null);
    if (source.type === 'seafile' && !initRepo) {
      void loadRepos(source, secret);
    } else {
      void loadDir(initialDir || '/', initRepo, source, secret);
    }
  }, [open, source.id, initialRepoId]);

  if (!open) return null;

  const handleSwitchSource = async (nextSrc: SourceProfile) => {
    if (!getSourceSecret) return;
    setLoading(true);
    setError(null);
    try {
      const nextSec = await getSourceSecret(nextSrc.id);
      setActiveSource(nextSrc);
      setActiveSecret(nextSec);
      const nextRepo = nextSrc.type === 'seafile' ? nextSrc.repoId || '' : '';
      setRepoId(nextRepo);
      setRepoName('');
      if (nextSrc.type === 'seafile' && !nextRepo) {
        await loadRepos(nextSrc, nextSec);
      } else {
        await loadDir('/', nextRepo, nextSrc, nextSec);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '切换文件源失败');
      setLoading(false);
    }
  };

  const handleGoParent = () => {
    if (currentPath === '/') {
      if (activeSource.type === 'seafile') void loadRepos();
      return;
    }
    const segs = currentPath.split('/').filter(Boolean);
    segs.pop();
    void loadDir('/' + segs.join('/'));
  };

  const handleCreateDir = async () => {
    const clean = newDirName.trim().replace(/[\\/]/g, '');
    if (!clean) return;
    setCreatingDir(true);
    setError(null);
    try {
      const target = safePath(`${currentPath}/${clean}`);
      const adapter = createRemoteAdapter(
        activeSource,
        activeSecret,
        undefined,
        activeSource.type === 'seafile' ? repoId : undefined
      );
      await adapter.createDirectory(target);
      setNewDirName('');
      await loadDir(target);
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建目录失败');
    } finally {
      setCreatingDir(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full max-w-lg max-h-[85vh] rounded-t-3xl sm:rounded-3xl bg-white dark:bg-neutral-900 border border-black/10 dark:border-white/10 flex flex-col overflow-hidden shadow-2xl">
        <header className="px-4 py-3.5 border-b border-black/10 dark:border-white/10 flex items-center justify-between">
          <div className="min-w-0">
            <h3 className="text-sm font-bold truncate">{title}</h3>
            <p className="text-[11px] opacity-60 truncate">
              {activeSource.name} ({activeSource.type.toUpperCase()})
              {repoName ? ` · ${repoName}` : repoId ? ` · ${repoId.slice(0, 8)}...` : ''}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-full hover:bg-black/5">
            <X className="w-4 h-4" />
          </button>
        </header>

        {/* Source Switcher Pills (when multiple sources available in file mode) */}
        {availableSources && availableSources.length > 1 && (
          <div className="px-3 pt-2.5 flex items-center gap-1.5 overflow-x-auto">
            {availableSources.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => void handleSwitchSource(s)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap shrink-0 ${
                  activeSource.id === s.id
                    ? 'bg-amber-600 text-white'
                    : 'bg-black/5 dark:bg-white/10'
                }`}
              >
                {s.name}
              </button>
            ))}
          </div>
        )}

        <div className="p-3 border-b border-black/5 dark:border-white/10 flex items-center gap-2">
          {!showRepos && (
            <button
              type="button"
              onClick={handleGoParent}
              className="p-2 rounded-xl bg-black/5 dark:bg-white/10"
              aria-label="上级"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
          )}
          <div className="flex-1 min-w-0 text-xs font-mono truncate px-2 py-1.5 rounded-xl bg-black/5 dark:bg-white/5">
            {showRepos ? '选择 Seafile 资料库' : currentPath}
          </div>
          {activeSource.type === 'seafile' && !showRepos && (
            <button
              type="button"
              onClick={() => void loadRepos()}
              className="px-2.5 py-1.5 rounded-xl bg-amber-500/15 text-amber-600 text-xs font-semibold whitespace-nowrap shrink-0"
            >
              切换库
            </button>
          )}
          <button
            type="button"
            onClick={() => (showRepos ? void loadRepos() : void loadDir(currentPath))}
            className="p-2 rounded-xl bg-black/5 dark:bg-white/10"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {error && (
          <div className="mx-3 mt-2 p-2.5 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 text-xs">
            {error}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
          {loading ? (
            <div className="py-12 text-center text-xs opacity-60">正在加载远程目录...</div>
          ) : showRepos ? (
            repos.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => {
                  setRepoId(r.id);
                  setRepoName(r.name);
                  void loadDir('/', r.id);
                }}
                className="w-full flex items-center gap-3 p-3 rounded-2xl bg-black/[0.03] dark:bg-white/[0.04] hover:bg-amber-500/10 text-left transition"
              >
                <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-600 flex items-center justify-center shrink-0">
                  <Database className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold truncate flex items-center gap-1.5">
                    <span>{r.name}</span>
                    {r.encrypted && <Lock className="w-3 h-3 text-amber-500" />}
                  </div>
                  <div className="text-[11px] opacity-60">
                    {formatBytes(r.size)} · {r.permission}
                  </div>
                </div>
              </button>
            ))
          ) : entries.length === 0 ? (
            <div className="py-10 text-center text-xs opacity-60">
              {mode === 'file'
                ? '当前目录下暂无匹配的字体文件（支持 .ttf / .otf / .woff2）'
                : '当前目录下暂无子文件夹，可直接使用或新建子目录'}
            </div>
          ) : (
            entries.map((entry) =>
              entry.kind === 'directory' ? (
                <button
                  key={entry.path}
                  type="button"
                  onClick={() => void loadDir(entry.path)}
                  className="w-full flex items-center gap-3 p-3 rounded-2xl bg-black/[0.03] dark:bg-white/[0.04] hover:bg-amber-500/10 text-left transition"
                >
                  <Folder className="w-4 h-4 text-amber-600 shrink-0" />
                  <span className="text-sm font-medium truncate">{entry.name}</span>
                </button>
              ) : (
                <button
                  key={entry.path}
                  type="button"
                  disabled={pickingPath !== null}
                  onClick={async () => {
                    if (!onSelectFile) return;
                    setPickingPath(entry.path);
                    setError(null);
                    try {
                      await onSelectFile({
                        source: activeSource,
                        secret: activeSecret,
                        repoId,
                        entry,
                      });
                    } catch (err) {
                      setError(err instanceof Error ? err.message : '提取文件失败');
                    } finally {
                      setPickingPath(null);
                    }
                  }}
                  className="w-full flex items-center justify-between gap-3 p-3 rounded-2xl bg-amber-500/10 hover:bg-amber-500/20 text-left transition"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileType2 className="w-4 h-4 text-amber-600 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{entry.name}</div>
                      {entry.size !== null && (
                        <div className="text-[10px] opacity-60">{formatBytes(entry.size)}</div>
                      )}
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-amber-600 text-white text-[11px] font-semibold flex items-center gap-1 shrink-0 whitespace-nowrap">
                    <Download className="w-3 h-3" />
                    {pickingPath === entry.path ? '导入中...' : '提取'}
                  </span>
                </button>
              )
            )
          )}
        </div>

        {!showRepos && mode === 'directory' && onConfirm && (
          <div className="p-3 border-t border-black/10 dark:border-white/10 space-y-2.5">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={newDirName}
                onChange={(e) => setNewDirName(e.target.value)}
                placeholder="新建子目录名称（如 xlp-reader-backup）"
                className="flex-1 px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs outline-none"
              />
              <button
                type="button"
                disabled={creatingDir || !newDirName.trim()}
                onClick={() => void handleCreateDir()}
                className="px-3 py-2 rounded-xl bg-black/10 dark:bg-white/10 text-xs font-semibold flex items-center gap-1 disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                新建
              </button>
            </div>
            <button
              type="button"
              disabled={currentPath === '/'}
              onClick={() =>
                onConfirm({
                  sourceId: activeSource.id !== '__custom__' ? activeSource.id : undefined,
                  repoId,
                  repoName: repoName || undefined,
                  directory: currentPath,
                })
              }
              className="w-full py-2.5 rounded-xl bg-amber-600 text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40"
            >
              <Check className="w-4 h-4" />
              {currentPath === '/'
                ? '请进入或新建一个专用子目录（不可选根目录 /）'
                : `选定此目录：${currentPath}`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

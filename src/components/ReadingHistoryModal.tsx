import React, { useMemo, useState } from 'react';
import { BookOpen, Clock, History, Trash2, X } from 'lucide-react';
import { useAppStore } from '../stores/app-store';
import { isHistoryItemHidden } from '../core/privacy/hidden-dirs';

interface Props {
  open: boolean;
  onClose: () => void;
}

function formatTimeAgo(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export const ReadingHistoryModal: React.FC<Props> = ({ open, onClose }) => {
  const {
    readingHistory,
    books,
    privacyConfig,
    setOpenBookId,
    removeReadingHistoryItem,
    clearReadingHistory,
    showToast,
  } = useAppStore();
  const [confirmClear, setConfirmClear] = useState(false);

  const booksById = useMemo(() => new Map(books.map((b) => [b.id, b])), [books]);

  const visibleHistory = useMemo(
    () => readingHistory.filter((item) => !isHistoryItemHidden(item, booksById, privacyConfig)),
    [readingHistory, booksById, privacyConfig]
  );

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center">
      <div className="w-full max-w-lg max-h-[86vh] rounded-t-3xl sm:rounded-3xl bg-[var(--app-surface)] text-[var(--app-text)] border border-[var(--app-border)] shadow-2xl flex flex-col overflow-hidden pb-safe">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--app-border)]">
          <div className="flex items-center gap-2">
            <History className="w-5 h-5 text-amber-500" />
            <span className="text-sm font-bold">阅读历史记录 ({visibleHistory.length})</span>
          </div>
          <div className="flex items-center gap-2">
            {visibleHistory.length > 0 && !confirmClear && (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs text-rose-500 bg-rose-500/10 font-medium"
              >
                <Trash2 className="w-3.5 h-3.5" />
                清空
              </button>
            )}
            {confirmClear && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    clearReadingHistory();
                    setConfirmClear(false);
                    showToast('已清空阅读历史');
                  }}
                  className="px-2.5 py-1 rounded-full text-xs bg-rose-600 text-white font-semibold"
                >
                  确认清空
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="px-2 py-1 rounded-full text-xs opacity-75"
                >
                  取消
                </button>
              </div>
            )}
            <button type="button" onClick={onClose} className="p-1.5 rounded-full opacity-75">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-4 space-y-2.5 overflow-y-auto flex-1">
          {visibleHistory.length === 0 ? (
            <div className="py-16 text-center space-y-2 opacity-60">
              <BookOpen className="w-10 h-10 mx-auto opacity-50" />
              <div className="text-xs">暂无阅读历史记录</div>
            </div>
          ) : (
            visibleHistory.map((item) => {
              const liveBook = item.bookId ? booksById.get(item.bookId) : null;
              const cover = liveBook?.coverDataUrl || item.coverDataUrl;
              const pct = liveBook
                ? Math.round((liveBook.progress?.percent || 0) * 100)
                : item.progressPercent;
              return (
                <div
                  key={item.id}
                  onClick={() => {
                    if (liveBook) {
                      setOpenBookId(liveBook.id);
                      onClose();
                    } else {
                      showToast('该书未保存在本地书架中（直读或已删除）');
                    }
                  }}
                  className="flex items-center gap-3 p-3 rounded-2xl border border-[var(--app-border)] bg-[var(--app-bg)] active:scale-[0.99] transition cursor-pointer"
                >
                  {cover ? (
                    <img
                      src={cover}
                      alt={item.title}
                      className="w-11 h-15 rounded-lg object-cover shrink-0 shadow-sm"
                    />
                  ) : (
                    <div className="w-11 h-15 rounded-lg bg-gradient-to-br from-amber-500/20 to-orange-500/15 border border-amber-500/20 flex items-center justify-center text-[10px] font-bold text-amber-600 shrink-0">
                      {item.format.toUpperCase()}
                    </div>
                  )}

                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="text-xs font-bold truncate">{item.title}</div>
                    <div className="text-[11px] opacity-65 truncate">
                      {item.author || '未知作者'}
                      {item.chapterTitle ? ` · ${item.chapterTitle}` : ''}
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-1.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                        <div
                          className="h-full bg-amber-600 rounded-full"
                          style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                        />
                      </div>
                      <span className="text-[10px] font-semibold text-amber-600 tabular-nums shrink-0">
                        {pct}%
                      </span>
                    </div>
                    <div className="flex items-center gap-1 text-[10px] opacity-55">
                      <Clock className="w-3 h-3" />
                      {formatTimeAgo(item.lastReadAt)}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      removeReadingHistoryItem(item.id);
                    }}
                    className="p-2 rounded-full opacity-50 hover:opacity-100 hover:text-rose-500 shrink-0"
                    aria-label="移除历史"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

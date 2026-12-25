import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Columns2, Rows3 } from 'lucide-react';
import type { ComicPageItem } from '../core/types';

interface ComicReaderViewProps {
  pages: ComicPageItem[];
  initialPage: number;
  direction: 'vertical' | 'rtl' | 'ltr';
  onChangeDirection: (dir: 'vertical' | 'rtl' | 'ltr') => void;
  onPageChange: (pageIndex: number) => void;
  onToggleChrome: () => void;
}

export const ComicReaderView: React.FC<ComicReaderViewProps> = ({
  pages,
  initialPage,
  direction,
  onChangeDirection,
  onPageChange,
  onToggleChrome,
}) => {
  const [pageIndex, setPageIndex] = useState(
    Math.min(Math.max(0, initialPage || 0), Math.max(0, pages.length - 1))
  );
  const [urls, setUrls] = useState<Record<number, string>>({});

  // Load current page + prefetch adjacent pages
  useEffect(() => {
    let cancelled = false;
    const targets =
      direction === 'vertical'
        ? pages.map((_, i) => i).slice(0, 60)
        : [pageIndex, pageIndex + 1, pageIndex - 1].filter((i) => i >= 0 && i < pages.length);

    (async () => {
      for (const idx of targets) {
        if (cancelled || urls[idx]) continue;
        const item = pages[idx];
        if (!item) continue;
        const url = item.dataUrl || (item.loadDataUrl ? await item.loadDataUrl().catch(() => '') : '');
        if (!cancelled && url) {
          setUrls((prev) => ({ ...prev, [idx]: url }));
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pageIndex, direction, pages]);

  const goTo = (idx: number) => {
    const safe = Math.min(Math.max(0, idx), Math.max(0, pages.length - 1));
    setPageIndex(safe);
    onPageChange(safe);
  };

  if (pages.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center text-xs opacity-60">
        未在 CBZ 压缩包中找到可显示的图片页面
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col bg-neutral-950 text-white relative overflow-hidden">
      {/* Compact mode switcher */}
      <div className="px-3 py-1.5 bg-black/70 backdrop-blur-md flex items-center justify-between text-[11px] z-10">
        <span className="opacity-75">
          漫画模式 · {pageIndex + 1} / {pages.length}
        </span>
        <div className="flex items-center gap-1">
          {(
            [
              ['vertical', '条漫滚动', Rows3],
              ['rtl', '日漫右开', Columns2],
              ['ltr', '左开翻页', Columns2],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => onChangeDirection(id)}
              className={`px-2 py-1 rounded-lg flex items-center gap-1 ${
                direction === id ? 'bg-amber-600 text-white' : 'bg-white/10 text-white/75'
              }`}
            >
              <Icon className="w-3 h-3" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {direction === 'vertical' ? (
        <div
          className="flex-1 overflow-y-auto"
          onClick={onToggleChrome}
        >
          {pages.map((p, idx) => (
            <div key={p.name} className="w-full flex justify-center bg-black">
              {urls[idx] ? (
                <img
                  src={urls[idx]}
                  alt={`Page ${idx + 1}`}
                  className="w-full max-w-3xl h-auto block select-none"
                  loading="lazy"
                />
              ) : (
                <div className="py-24 text-xs opacity-50">加载第 {idx + 1} 页...</div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div
          className="flex-1 flex items-center justify-center relative select-none"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = (e.clientX - rect.left) / rect.width;
            if (ratio < 0.3) {
              goTo(direction === 'rtl' ? pageIndex + 1 : pageIndex - 1);
            } else if (ratio > 0.7) {
              goTo(direction === 'rtl' ? pageIndex - 1 : pageIndex + 1);
            } else {
              onToggleChrome();
            }
          }}
        >
          {urls[pageIndex] ? (
            <img
              src={urls[pageIndex]}
              alt={`Page ${pageIndex + 1}`}
              className="max-w-full max-h-full object-contain"
            />
          ) : (
            <div className="text-xs opacity-60">正在解码第 {pageIndex + 1} 页...</div>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              goTo(direction === 'rtl' ? pageIndex + 1 : pageIndex - 1);
            }}
            className="absolute left-2 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/40"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              goTo(direction === 'rtl' ? pageIndex - 1 : pageIndex + 1);
            }}
            className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/40"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>
      )}
    </div>
  );
};

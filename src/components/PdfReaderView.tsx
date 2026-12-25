import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut, List, Search, ScanText, Copy } from 'lucide-react';
import type { ReaderThemeSpec } from '../i18n/themes';
import { runVisionOcr } from '../core/ai-tts/providers';
import { useAppStore } from '../stores/app-store';

interface PdfReaderViewProps {
  bytes: Uint8Array;
  initialPage: number;
  theme: ReaderThemeSpec;
  onPageChange: (page: number, totalPages: number) => void;
  onToggleChrome: () => void;
}

interface PdfOutlineItem {
  title: string;
  page: number;
}

interface PdfDocLike {
  numPages: number;
  getPage(n: number): Promise<{
    getViewport(opts: { scale: number }): { width: number; height: number };
    render(opts: { canvasContext: CanvasRenderingContext2D; viewport: unknown }): { promise: Promise<void> };
    getTextContent(): Promise<{ items: Array<{ str?: string }> }>;
    cleanup?: () => void;
  }>;
  getOutline(): Promise<Array<{ title?: string; dest?: unknown }> | null>;
  getDestination(dest: string): Promise<unknown[] | null>;
  getPageIndex(ref: unknown): Promise<number>;
  destroy(): Promise<void>;
}

export const PdfReaderView: React.FC<PdfReaderViewProps> = ({
  bytes,
  initialPage,
  theme,
  onPageChange,
  onToggleChrome,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const docRef = useRef<PdfDocLike | null>(null);
  const [page, setPage] = useState(Math.max(1, initialPage || 1));
  const [totalPages, setTotalPages] = useState(0);
  const [scale, setScale] = useState(1.25);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [outline, setOutline] = useState<PdfOutlineItem[]>([]);
  const [showOutline, setShowOutline] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchHits, setSearchHits] = useState<Array<{ page: number; snippet: string }>>([]);
  const [searching, setSearching] = useState(false);
  const [ocrOpen, setOcrOpen] = useState(false);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrText, setOcrText] = useState('');
  const { providers, activeAiProviderId, getProviderSecret, showToast } = useAppStore();

  const handleRunOcr = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const provider =
      providers.find((p) => p.id === activeAiProviderId && p.purpose === 'ai') ||
      providers.find((p) => p.purpose === 'ai');
    if (!provider) {
      showToast('请先在设置中配置支持多模态的 AI 模型（如 qwen-vl-max / gemini）');
      return;
    }
    if (!window.confirm(`将当前第 ${page} 页渲染图像发送至「${provider.name}」进行 AI 识图 OCR？`)) {
      return;
    }
    setOcrOpen(true);
    setOcrLoading(true);
    setOcrText('');
    try {
      const apiKey = await getProviderSecret(provider.id);
      const imageDataUrl = canvas.toDataURL('image/jpeg', 0.85);
      const res = await runVisionOcr({ profile: provider, apiKey, imageDataUrl });
      setOcrText(res.text || '（未识别到文字）');
    } catch (err) {
      setOcrText(`识图失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setOcrLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        setError(null);
        const base = new URL('./vendor/pdfjs/build/', window.location.href).href;
        const pdfjs = (await import(/* @vite-ignore */ `${base}pdf.mjs`)) as {
          GlobalWorkerOptions: { workerSrc: string };
          getDocument(opts: { data: Uint8Array; useWorkerFetch?: boolean; isEvalSupported?: boolean }): {
            promise: Promise<PdfDocLike>;
          };
        };
        pdfjs.GlobalWorkerOptions.workerSrc = `${base}pdf.worker.mjs`;
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        const doc = await pdfjs.getDocument({
          data: copy,
          useWorkerFetch: false,
          isEvalSupported: false,
        }).promise;

        if (cancelled) {
          await doc.destroy();
          return;
        }
        docRef.current = doc;
        setTotalPages(doc.numPages);
        const safeInitial = Math.min(Math.max(1, initialPage || 1), doc.numPages);
        setPage(safeInitial);
        onPageChange(safeInitial, doc.numPages);

        // Load outline safely
        try {
          const rawOutline = await doc.getOutline();
          if (rawOutline && rawOutline.length) {
            const items: PdfOutlineItem[] = [];
            for (const entry of rawOutline.slice(0, 120)) {
              try {
                const dest =
                  typeof entry.dest === 'string'
                    ? await doc.getDestination(entry.dest)
                    : Array.isArray(entry.dest)
                      ? entry.dest
                      : null;
                if (dest && dest[0]) {
                  const idx = await doc.getPageIndex(dest[0]);
                  items.push({ title: entry.title || `Page ${idx + 1}`, page: idx + 1 });
                }
              } catch {
                // skip unresolvable outline item
              }
            }
            if (!cancelled) setOutline(items);
          }
        } catch {
          // ignore outline errors
        }
        setLoading(false);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
      const d = docRef.current;
      docRef.current = null;
      if (d) void d.destroy();
    };
  }, [bytes]);

  useEffect(() => {
    const doc = docRef.current;
    const canvas = canvasRef.current;
    if (!doc || !canvas || !totalPages) return;
    let cancelled = false;
    (async () => {
      try {
        const pdfPage = await doc.getPage(page);
        if (cancelled) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        const baseViewport = pdfPage.getViewport({ scale: 1 });
        const containerWidth = Math.max(300, window.innerWidth - 24);
        const fitScale = (containerWidth / baseViewport.width) * scale;
        const viewport = pdfPage.getViewport({ scale: fitScale });

        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        await pdfPage.render({ canvasContext: ctx, viewport }).promise;
        pdfPage.cleanup?.();
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [page, totalPages, scale]);

  const goToPage = (next: number) => {
    if (!totalPages) return;
    const clamped = Math.min(Math.max(1, next), totalPages);
    setPage(clamped);
    onPageChange(clamped, totalPages);
  };

  const runSearch = async () => {
    const doc = docRef.current;
    const q = searchQuery.trim().toLowerCase();
    if (!doc || !q) return;
    setSearching(true);
    const hits: Array<{ page: number; snippet: string }> = [];
    const maxScan = Math.min(doc.numPages, 200);
    for (let p = 1; p <= maxScan && hits.length < 40; p++) {
      try {
        const pg = await doc.getPage(p);
        const txt = (await pg.getTextContent()).items.map((x) => x.str || '').join(' ');
        const idx = txt.toLowerCase().indexOf(q);
        if (idx >= 0) {
          hits.push({
            page: p,
            snippet: txt.slice(Math.max(0, idx - 24), idx + q.length + 48).trim(),
          });
        }
        pg.cleanup?.();
      } catch {
        // skip
      }
    }
    setSearchHits(hits);
    setSearching(false);
  };

  return (
    <div className="relative flex flex-col h-full w-full" style={{ background: theme.bg }}>
      <div
        className="flex-1 overflow-auto flex flex-col items-center py-16 px-3"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const ratio = (e.clientX - rect.left) / rect.width;
          if (ratio < 0.25) goToPage(page - 1);
          else if (ratio > 0.75) goToPage(page + 1);
          else onToggleChrome();
        }}
      >
        {loading && (
          <div className="py-24 text-sm" style={{ color: theme.muted }}>
            正在渲染 PDF 页面...
          </div>
        )}
        {error && (
          <div className="my-12 p-4 rounded-xl bg-red-500/10 text-red-500 text-sm max-w-md">
            PDF 渲染失败：{error}
          </div>
        )}
        <canvas
          ref={canvasRef}
          className="rounded-lg shadow-lg max-w-none"
          style={{
            filter: theme.isDark ? 'invert(0.88) hue-rotate(180deg)' : 'none',
          }}
        />
      </div>

      {/* Floating PDF quick controls */}
      <div
        className="fixed bottom-20 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 px-3 py-1.5 rounded-full shadow-lg border backdrop-blur-md"
        style={{
          background: theme.surface + 'e8',
          borderColor: theme.border,
          color: theme.text,
        }}
      >
        <button
          type="button"
          onClick={() => goToPage(page - 1)}
          disabled={page <= 1}
          className="p-1.5 rounded-full disabled:opacity-30"
          aria-label="上一页"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <span className="text-xs font-medium tabular-nums px-1">
          {page} / {totalPages || '-'}
        </span>
        <button
          type="button"
          onClick={() => goToPage(page + 1)}
          disabled={page >= totalPages}
          className="p-1.5 rounded-full disabled:opacity-30"
          aria-label="下一页"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
        <div className="w-px h-4 mx-1" style={{ background: theme.border }} />
        <button
          type="button"
          onClick={() => setScale((s) => Math.max(0.7, Number((s - 0.15).toFixed(2))))}
          className="p-1.5 rounded-full"
          aria-label="缩小"
        >
          <ZoomOut className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => setScale((s) => Math.min(2.6, Number((s + 0.15).toFixed(2))))}
          className="p-1.5 rounded-full"
          aria-label="放大"
        >
          <ZoomIn className="w-4 h-4" />
        </button>
        {outline.length > 0 && (
          <button
            type="button"
            onClick={() => setShowOutline((v) => !v)}
            className="p-1.5 rounded-full"
            aria-label="PDF 目录"
          >
            <List className="w-4 h-4" />
          </button>
        )}
        <button
          type="button"
          onClick={() => setSearchOpen((v) => !v)}
          className="p-1.5 rounded-full"
          aria-label="搜索 PDF"
        >
          <Search className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => void handleRunOcr()}
          className="p-1.5 rounded-full"
          aria-label="AI 识图 OCR"
          title="AI 识图 OCR"
        >
          <ScanText className="w-4 h-4" />
        </button>
      </div>

      {/* PDF Multimodal AI OCR Sheet */}
      {ocrOpen && (
        <div
          className="fixed inset-x-0 bottom-0 z-40 max-h-[65vh] rounded-t-3xl border-t shadow-2xl flex flex-col"
          style={{ background: theme.surface, borderColor: theme.border, color: theme.text }}
        >
          <div className="flex items-center justify-between px-5 py-3.5 border-b" style={{ borderColor: theme.border }}>
            <span className="font-semibold text-sm">第 {page} 页 AI 识图 OCR</span>
            <div className="flex items-center gap-2">
              {ocrText && !ocrLoading && (
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(ocrText);
                    showToast('已复制 OCR 文本');
                  }}
                  className="px-2.5 py-1 rounded-lg bg-amber-600 text-white text-xs flex items-center gap-1"
                >
                  <Copy className="w-3 h-3" />
                  复制
                </button>
              )}
              <button type="button" onClick={() => setOcrOpen(false)} className="text-xs opacity-70">
                关闭
              </button>
            </div>
          </div>
          <div className="overflow-y-auto p-4 text-xs leading-relaxed whitespace-pre-wrap select-text">
            {ocrLoading ? '正在通过多模态 AI 识别当前页文字...' : ocrText}
          </div>
        </div>
      )}

      {/* PDF Outline Sheet */}
      {showOutline && (
        <div
          className="fixed inset-x-0 bottom-0 z-40 max-h-[65vh] rounded-t-3xl border-t shadow-2xl flex flex-col"
          style={{ background: theme.surface, borderColor: theme.border, color: theme.text }}
        >
          <div className="flex items-center justify-between px-5 py-3.5 border-b" style={{ borderColor: theme.border }}>
            <span className="font-semibold text-sm">PDF 目录 ({outline.length})</span>
            <button type="button" onClick={() => setShowOutline(false)} className="text-xs opacity-70">
              关闭
            </button>
          </div>
          <div className="overflow-y-auto p-3 space-y-1">
            {outline.map((item, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  goToPage(item.page);
                  setShowOutline(false);
                }}
                className="w-full text-left px-3 py-2.5 rounded-xl text-sm flex items-center justify-between hover:bg-black/5"
              >
                <span className="truncate pr-3">{item.title}</span>
                <span className="text-xs opacity-60 tabular-nums">P.{item.page}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* PDF Search Sheet */}
      {searchOpen && (
        <div
          className="fixed inset-x-0 bottom-0 z-40 max-h-[65vh] rounded-t-3xl border-t shadow-2xl flex flex-col"
          style={{ background: theme.surface, borderColor: theme.border, color: theme.text }}
        >
          <div className="flex items-center gap-2 px-4 py-3 border-b" style={{ borderColor: theme.border }}>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void runSearch()}
              placeholder="搜索 PDF 文本..."
              className="flex-1 bg-transparent text-sm outline-none"
            />
            <button
              type="button"
              onClick={() => void runSearch()}
              className="px-3 py-1 rounded-full text-xs font-medium bg-amber-600 text-white"
            >
              {searching ? '搜索中...' : '搜索'}
            </button>
            <button type="button" onClick={() => setSearchOpen(false)} className="text-xs opacity-70 px-1">
              关闭
            </button>
          </div>
          <div className="overflow-y-auto p-3 space-y-2">
            {searchHits.map((hit, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  goToPage(hit.page);
                  setSearchOpen(false);
                }}
                className="w-full text-left p-3 rounded-xl border text-xs space-y-1"
                style={{ borderColor: theme.border }}
              >
                <div className="font-semibold">第 {hit.page} 页</div>
                <div className="opacity-75 line-clamp-2">{hit.snippet}</div>
              </button>
            ))}
            {!searching && searchHits.length === 0 && (
              <div className="text-center text-xs opacity-60 py-6">输入关键词检索 PDF 文本层</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

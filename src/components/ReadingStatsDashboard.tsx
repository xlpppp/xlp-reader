import React, { useMemo, useState } from 'react';
import { BarChart3, BookOpen, Calendar, Clock, Flame, X } from 'lucide-react';
import { useAppStore } from '../stores/app-store';
import { isBookHidden } from '../core/privacy/hidden-dirs';

type StatsPeriod = 'day' | 'week' | 'month' | 'year';

interface Props {
  open: boolean;
  onClose: () => void;
}

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}秒`;
  const mins = Math.round(s / 60);
  if (mins < 60) return `${mins}分钟`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h}小时${m}分` : `${h}小时`;
}

function toDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const ReadingStatsDashboard: React.FC<Props> = ({ open, onClose }) => {
  const { readingStats, books, privacyConfig, setDailyGoalMinutes } = useAppStore();
  const [period, setPeriod] = useState<StatsPeriod>('day');
  const [selectedBarIdx, setSelectedBarIdx] = useState<number | null>(null);

  const booksById = useMemo(() => new Map(books.map((b) => [b.id, b])), [books]);

  // Compute hidden book IDs so stats stay 100% zero-trace when hideProtectedDirs is enabled
  const hiddenBookIds = useMemo(() => {
    const set = new Set<string>();
    for (const b of books) {
      if (isBookHidden(b, privacyConfig)) set.add(b.id);
    }
    return set;
  }, [books, privacyConfig]);

  // Compute filtered seconds per date (excluding seconds attributed exclusively to hidden books)
  const dailyFiltered = useMemo(() => {
    const map: Record<string, { seconds: number; bookSeconds: Record<string, number> }> = {};
    for (const [dateKey, entry] of Object.entries(readingStats.daily || {})) {
      let sec = entry.seconds || 0;
      const filteredBookSec: Record<string, number> = {};
      if (entry.bookSeconds) {
        let hiddenSec = 0;
        for (const [bid, bsec] of Object.entries(entry.bookSeconds)) {
          if (hiddenBookIds.has(bid)) {
            hiddenSec += bsec;
          } else {
            filteredBookSec[bid] = bsec;
          }
        }
        sec = Math.max(0, sec - hiddenSec);
      }
      map[dateKey] = { seconds: sec, bookSeconds: filteredBookSec };
    }
    return map;
  }, [readingStats.daily, hiddenBookIds]);

  // Build chart buckets for day (last 7 days), week (last 8 weeks), month (last 12 months), year (last 5 years)
  const { buckets, periodTotalSec, activeDays, avgPerBucketSec, topBooks } = useMemo(() => {
    const now = new Date();
    const list: Array<{ label: string; fullLabel: string; seconds: number; bookSec: Record<string, number> }> = [];

    if (period === 'day') {
      for (let i = 6; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(now.getDate() - i);
        const key = toDateKey(d);
        const info = dailyFiltered[key];
        list.push({
          label: i === 0 ? '今天' : `${d.getMonth() + 1}/${d.getDate()}`,
          fullLabel: key,
          seconds: info?.seconds || 0,
          bookSec: info?.bookSeconds || {},
        });
      }
    } else if (period === 'week') {
      // Last 8 weeks (Mon-Sun or 7-day rolling windows ending today)
      for (let w = 7; w >= 0; w--) {
        const end = new Date(now);
        end.setDate(now.getDate() - w * 7);
        const start = new Date(end);
        start.setDate(end.getDate() - 6);
        let sum = 0;
        const aggBooks: Record<string, number> = {};
        for (let d = 0; d < 7; d++) {
          const cur = new Date(start);
          cur.setDate(start.getDate() + d);
          const info = dailyFiltered[toDateKey(cur)];
          if (info) {
            sum += info.seconds;
            for (const [bid, bs] of Object.entries(info.bookSeconds)) {
              aggBooks[bid] = (aggBooks[bid] || 0) + bs;
            }
          }
        }
        list.push({
          label: w === 0 ? '本周' : `${start.getMonth() + 1}/${start.getDate()}`,
          fullLabel: `${start.getMonth() + 1}/${start.getDate()} - ${end.getMonth() + 1}/${end.getDate()}`,
          seconds: sum,
          bookSec: aggBooks,
        });
      }
    } else if (period === 'month') {
      for (let m = 11; m >= 0; m--) {
        const d = new Date(now.getFullYear(), now.getMonth() - m, 1);
        const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        let sum = 0;
        const aggBooks: Record<string, number> = {};
        for (const [key, info] of Object.entries(dailyFiltered)) {
          if (key.startsWith(ym)) {
            sum += info.seconds;
            for (const [bid, bs] of Object.entries(info.bookSeconds)) {
              aggBooks[bid] = (aggBooks[bid] || 0) + bs;
            }
          }
        }
        list.push({
          label: `${d.getMonth() + 1}月`,
          fullLabel: `${d.getFullYear()}年${d.getMonth() + 1}月`,
          seconds: sum,
          bookSec: aggBooks,
        });
      }
    } else {
      for (let y = 4; y >= 0; y--) {
        const year = now.getFullYear() - y;
        const prefix = `${year}-`;
        let sum = 0;
        const aggBooks: Record<string, number> = {};
        for (const [key, info] of Object.entries(dailyFiltered)) {
          if (key.startsWith(prefix)) {
            sum += info.seconds;
            for (const [bid, bs] of Object.entries(info.bookSeconds)) {
              aggBooks[bid] = (aggBooks[bid] || 0) + bs;
            }
          }
        }
        list.push({
          label: `${year}`,
          fullLabel: `${year}年`,
          seconds: sum,
          bookSec: aggBooks,
        });
      }
    }

    const total = list.reduce((acc, item) => acc + item.seconds, 0);
    const active = list.filter((item) => item.seconds > 0).length;
    const avg = list.length ? total / list.length : 0;

    // Aggregate top books in period
    const bookTotals: Record<string, number> = {};
    for (const b of list) {
      for (const [bid, bs] of Object.entries(b.bookSec)) {
        bookTotals[bid] = (bookTotals[bid] || 0) + bs;
      }
    }
    const ranked = Object.entries(bookTotals)
      .map(([bid, sec]) => ({ book: booksById.get(bid), seconds: sec }))
      .filter((x) => x.book && !isBookHidden(x.book, privacyConfig))
      .sort((a, b) => b.seconds - a.seconds)
      .slice(0, 5);

    return {
      buckets: list,
      periodTotalSec: total,
      activeDays: active,
      avgPerBucketSec: avg,
      topBooks: ranked,
    };
  }, [period, dailyFiltered, booksById, privacyConfig]);

  // Streak days calculation
  const streakDays = useMemo(() => {
    let streak = 0;
    const now = new Date();
    for (let i = 0; i < 365; i++) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const sec = dailyFiltered[toDateKey(d)]?.seconds || 0;
      if (sec > 0) streak++;
      else if (i > 0) break;
    }
    return streak;
  }, [dailyFiltered]);

  const todaySec = dailyFiltered[toDateKey(new Date())]?.seconds || 0;
  const goalSec = Math.max(60, (readingStats.dailyGoalMinutes || 30) * 60);
  const goalPct = Math.min(100, Math.round((todaySec / goalSec) * 100));
  const maxBarSec = Math.max(60, ...buckets.map((b) => b.seconds));

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center">
      <div className="w-full max-w-lg max-h-[88vh] rounded-t-3xl sm:rounded-3xl bg-[var(--app-surface)] text-[var(--app-text)] border border-[var(--app-border)] shadow-2xl flex flex-col overflow-hidden pb-safe">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--app-border)]">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-amber-500" />
            <span className="text-sm font-bold">阅读统计数据看板</span>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-full opacity-75">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto flex-1">
          {/* Period Switcher */}
          <div className="grid grid-cols-4 gap-1.5 p-1 rounded-2xl bg-black/5 dark:bg-white/5">
            {(
              [
                ['day', '每日'],
                ['week', '每周'],
                ['month', '每月'],
                ['year', '每年'],
              ] as Array<[StatsPeriod, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setPeriod(id);
                  setSelectedBarIdx(null);
                }}
                className={`py-1.5 rounded-xl text-xs font-semibold transition ${
                  period === id
                    ? 'bg-amber-600 text-white shadow-sm'
                    : 'opacity-70 hover:opacity-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Summary KPI Cards */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="p-3 rounded-2xl border border-[var(--app-border)] bg-[var(--app-bg)] space-y-1">
              <div className="flex items-center gap-1 text-[11px] opacity-65">
                <Clock className="w-3.5 h-3.5 text-amber-500" />
                周期时长
              </div>
              <div className="text-sm font-bold tabular-nums">{formatDuration(periodTotalSec)}</div>
            </div>
            <div className="p-3 rounded-2xl border border-[var(--app-border)] bg-[var(--app-bg)] space-y-1">
              <div className="flex items-center gap-1 text-[11px] opacity-65">
                <Flame className="w-3.5 h-3.5 text-orange-500" />
                连续阅读
              </div>
              <div className="text-sm font-bold tabular-nums">{streakDays} 天</div>
            </div>
            <div className="p-3 rounded-2xl border border-[var(--app-border)] bg-[var(--app-bg)] space-y-1">
              <div className="flex items-center gap-1 text-[11px] opacity-65">
                <Calendar className="w-3.5 h-3.5 text-sky-500" />
                平均/活跃
              </div>
              <div className="text-sm font-bold tabular-nums">
                {formatDuration(avgPerBucketSec)}
              </div>
              <div className="text-[10px] opacity-55">
                活跃 {activeDays}/{buckets.length} 期
              </div>
            </div>
          </div>

          {/* Bar Chart */}
          <div className="p-4 rounded-2xl border border-[var(--app-border)] bg-[var(--app-bg)] space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold">
                {period === 'day'
                  ? '近 7 天阅读趋势'
                  : period === 'week'
                    ? '近 8 周阅读趋势'
                    : period === 'month'
                      ? '近 12 个月阅读趋势'
                      : '近 5 年阅读趋势'}
              </span>
              {selectedBarIdx !== null && buckets[selectedBarIdx] && (
                <span className="text-[11px] text-amber-600 font-semibold tabular-nums">
                  {buckets[selectedBarIdx].fullLabel} ·{' '}
                  {formatDuration(buckets[selectedBarIdx].seconds)}
                </span>
              )}
            </div>

            <div className="h-36 flex items-end justify-between gap-1.5 pt-2">
              {buckets.map((b, idx) => {
                const hPct = Math.max(b.seconds > 0 ? 8 : 3, Math.round((b.seconds / maxBarSec) * 100));
                const active = selectedBarIdx === idx;
                return (
                  <button
                    key={b.fullLabel}
                    type="button"
                    onClick={() => setSelectedBarIdx(idx)}
                    className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end group"
                  >
                    <div className="w-full flex-1 flex items-end justify-center">
                      <div
                        className={`w-full max-w-[28px] rounded-t-lg transition-all ${
                          active
                            ? 'bg-amber-500 shadow-md'
                            : b.seconds > 0
                              ? 'bg-amber-600/75 group-hover:bg-amber-500'
                              : 'bg-black/10 dark:bg-white/10'
                        }`}
                        style={{ height: `${hPct}%` }}
                      />
                    </div>
                    <span className="text-[10px] opacity-65 truncate max-w-full">{b.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Today's Goal Progress */}
          <div className="p-3.5 rounded-2xl border border-[var(--app-border)] bg-[var(--app-bg)] space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold">今日阅读目标</span>
              <span className="tabular-nums text-amber-600 font-semibold">
                {Math.round(todaySec / 60)} / {readingStats.dailyGoalMinutes} 分钟 ({goalPct}%)
              </span>
            </div>
            <div className="h-2 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
              <div
                className="h-full bg-amber-600 rounded-full transition-all"
                style={{ width: `${goalPct}%` }}
              />
            </div>
            <div className="flex items-center gap-1.5 pt-1">
              {[15, 30, 60, 90].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setDailyGoalMinutes(m)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] border ${
                    readingStats.dailyGoalMinutes === m
                      ? 'border-amber-500 bg-amber-500/15 text-amber-600 font-semibold'
                      : 'border-[var(--app-border)] opacity-75'
                  }`}
                >
                  {m}分钟
                </button>
              ))}
            </div>
          </div>

          {/* Top Books in Selected Period */}
          {topBooks.length > 0 && (
            <div className="p-3.5 rounded-2xl border border-[var(--app-border)] bg-[var(--app-bg)] space-y-2.5">
              <div className="text-xs font-semibold flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5 text-amber-500" />
                本周期常读书籍
              </div>
              <div className="space-y-2">
                {topBooks.map(({ book, seconds }) => (
                  <div key={book!.id} className="flex items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      {book!.coverDataUrl ? (
                        <img
                          src={book!.coverDataUrl}
                          alt={book!.title}
                          className="w-7 h-9 rounded object-cover shrink-0"
                        />
                      ) : (
                        <div className="w-7 h-9 rounded bg-amber-500/15 flex items-center justify-center text-[10px] font-bold text-amber-600 shrink-0">
                          {book!.format.toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="font-medium truncate">{book!.title}</div>
                        <div className="text-[10px] opacity-60 truncate">{book!.author}</div>
                      </div>
                    </div>
                    <span className="text-[11px] font-semibold text-amber-600 tabular-nums shrink-0">
                      {formatDuration(seconds)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

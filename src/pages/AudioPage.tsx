import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Headphones,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Timer,
  Trash2,
  Volume2,
} from 'lucide-react';
import { useAppStore } from '../stores/app-store';
import { synthesizeSpeech } from '../core/ai-tts/providers';
import { applyTtsPronunciationRules } from '../core/engines/content-cleaner';
import { sha256Hex } from '../core/crypto';
import { readBinaryFile, writeBinaryFile } from '../core/platform/bridge';

export const AudioPage: React.FC = () => {
  const {
    audioQueue,
    audioIndex,
    audioPlaying,
    audioSpeed,
    sleepTimerMinutes,
    providers,
    activeTtsProviderId,
    ttsPronunciationRules,
    books,
    lastReadingBookId,
    lastDirectBook,
    setAudioIndex,
    setAudioPlaying,
    setAudioSpeed,
    setSleepTimer,
    setAudioQueue,
    setOpenBookId,
    returnToTextReading,
    getProviderSecret,
    showToast,
  } = useAppStore();

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const sleepTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [synthesizing, setSynthesizing] = useState(false);

  const currentTrack = audioQueue[audioIndex] || null;
  const canReturnToText = Boolean(
    lastDirectBook ||
      (lastReadingBookId && books.some((b) => b.id === lastReadingBookId)) ||
      (currentTrack?.bookId && books.some((b) => b.id === currentTrack.bookId))
  );

  const handleReturnToText = () => {
    if (lastReadingBookId || lastDirectBook) {
      returnToTextReading();
    } else if (currentTrack?.bookId && books.some((b) => b.id === currentTrack.bookId)) {
      setOpenBookId(currentTrack.bookId);
    }
  };
  const ttsProvider =
    providers.find((p) => p.id === activeTtsProviderId && p.purpose === 'tts') ||
    providers.find((p) => p.purpose === 'tts') ||
    null;

  // Register Media Session for iOS Lock Screen & Control Center
  useEffect(() => {
    if (!currentTrack || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: currentTrack.chapterTitle,
        artist: currentTrack.bookTitle,
        album: 'Xlp Reader',
      });
      navigator.mediaSession.setActionHandler('play', () => setAudioPlaying(true));
      navigator.mediaSession.setActionHandler('pause', () => setAudioPlaying(false));
      navigator.mediaSession.setActionHandler('previoustrack', () => {
        if (audioIndex > 0) setAudioIndex(audioIndex - 1);
      });
      navigator.mediaSession.setActionHandler('nexttrack', () => {
        if (audioIndex < audioQueue.length - 1) setAudioIndex(audioIndex + 1);
      });
    } catch {
      // ignore unsupported mediaSession actions
    }
  }, [currentTrack?.id, audioIndex, audioQueue.length]);

  // Sleep timer handling
  useEffect(() => {
    if (sleepTimeoutRef.current) clearTimeout(sleepTimeoutRef.current);
    if (!sleepTimerMinutes || !audioPlaying) return;
    sleepTimeoutRef.current = setTimeout(() => {
      setAudioPlaying(false);
      setSleepTimer(null);
      showToast('定时停止已触发，已暂停听书');
    }, sleepTimerMinutes * 60 * 1000);
    return () => {
      if (sleepTimeoutRef.current) clearTimeout(sleepTimeoutRef.current);
    };
  }, [sleepTimerMinutes, audioPlaying]);

  // Playback controller (Cloud TTS with sandbox cache OR System SpeechSynthesis fallback)
  useEffect(() => {
    let cancelled = false;
    const stopAll = () => {
      if (audioElRef.current) {
        audioElRef.current.pause();
      }
      if (typeof speechSynthesis !== 'undefined') {
        speechSynthesis.cancel();
      }
    };

    if (!audioPlaying || !currentTrack) {
      stopAll();
      return;
    }

    (async () => {
      try {
        if (!ttsProvider || ttsProvider.protocol === 'system') {
          if (typeof speechSynthesis === 'undefined') {
            showToast('当前环境不支持系统朗读，请在设置中配置云端语音合成');
            setAudioPlaying(false);
            return;
          }
          speechSynthesis.cancel();
          const spoken = applyTtsPronunciationRules(currentTrack.text, ttsPronunciationRules);
          const utter = new SpeechSynthesisUtterance(spoken);
          utter.lang = 'zh-CN';
          utter.rate = audioSpeed;
          utter.onend = () => {
            if (cancelled) return;
            if (audioIndex < audioQueue.length - 1) {
              setAudioIndex(audioIndex + 1);
            } else {
              setAudioPlaying(false);
            }
          };
          utter.onerror = () => {
            if (!cancelled) setAudioPlaying(false);
          };
          speechSynthesis.speak(utter);
          return;
        }

        // Cloud TTS with persistent sandbox cache + pronunciation dictionary (B4)
        const spokenText = applyTtsPronunciationRules(currentTrack.text, ttsPronunciationRules);
        const cacheKey = await sha256Hex(
          `${ttsProvider.protocol}|${ttsProvider.model}|${ttsProvider.voice || ''}|${spokenText}`
        );
        let bytes = await readBinaryFile(`audio/${cacheKey}.bin`);

        if (!bytes) {
          const apiKey = await getProviderSecret(ttsProvider.id);
          if (!apiKey && ttsProvider.protocol !== 'openai-tts') {
            showToast('请先在设置中保存该语音供应商的 API Key');
            setAudioPlaying(false);
            return;
          }
          setSynthesizing(true);
          const result = await synthesizeSpeech({
            profile: ttsProvider,
            apiKey,
            text: spokenText,
          });
          if (cancelled) return;
          bytes = result.bytes;
          await writeBinaryFile(`audio/${cacheKey}.bin`, bytes);
        }

        // Pre-synthesize next segment silently while current segment plays (B4)
        const nextTrack = audioQueue[audioIndex + 1];
        if (nextTrack && ttsProvider) {
          void (async () => {
            try {
              const nextSpoken = applyTtsPronunciationRules(nextTrack.text, ttsPronunciationRules);
              const nextKey = await sha256Hex(
                `${ttsProvider.protocol}|${ttsProvider.model}|${ttsProvider.voice || ''}|${nextSpoken}`
              );
              const hit = await readBinaryFile(`audio/${nextKey}.bin`);
              if (hit || cancelled) return;
              const apiKey = await getProviderSecret(ttsProvider.id);
              if (!apiKey && ttsProvider.protocol !== 'openai-tts') return;
              const pre = await synthesizeSpeech({ profile: ttsProvider, apiKey, text: nextSpoken });
              await writeBinaryFile(`audio/${nextKey}.bin`, pre.bytes);
            } catch {
              // ignore silent prefetch errors
            }
          })();
        }

        if (cancelled) return;
        setSynthesizing(false);

        if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        const blob = new Blob([copy], { type: 'audio/mpeg' });
        const url = URL.createObjectURL(blob);
        objectUrlRef.current = url;

        const el = audioElRef.current;
        if (!el) return;
        el.src = url;
        el.playbackRate = audioSpeed;
        await el.play();
      } catch (err) {
        if (!cancelled) {
          setSynthesizing(false);
          setAudioPlaying(false);
          showToast(err instanceof Error ? err.message : '语音播放失败');
        }
      }
    })();

    return () => {
      cancelled = true;
      stopAll();
    };
  }, [audioPlaying, audioIndex, currentTrack?.id, ttsProvider?.id]);

  useEffect(() => {
    if (audioElRef.current) {
      audioElRef.current.playbackRate = audioSpeed;
    }
  }, [audioSpeed]);

  return (
    <div className="flex flex-col h-full app-shell-bg">
      <audio
        ref={audioElRef}
        onEnded={() => {
          if (audioIndex < audioQueue.length - 1) {
            setAudioIndex(audioIndex + 1);
          } else {
            setAudioPlaying(false);
            showToast('本章听书已播放完毕');
          }
        }}
      />

      <header className="pt-safe px-5 pb-3 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">智能听书</h1>
          <p className="text-xs text-neutral-500 truncate">
            引擎：{ttsProvider ? `${ttsProvider.name} (${ttsProvider.model})` : '系统中文语音'}
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {canReturnToText && (
            <button
              type="button"
              onClick={handleReturnToText}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-600 text-white text-xs font-semibold shadow-sm active:scale-95 transition whitespace-nowrap"
            >
              <BookOpen className="w-3.5 h-3.5" />
              返回文字阅读
            </button>
          )}
          {audioQueue.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setAudioPlaying(false);
                setAudioQueue([], 0);
              }}
              className="p-2 rounded-full bg-white dark:bg-neutral-800 border border-black/5 text-neutral-500"
              aria-label="清空队列"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 overflow-y-auto px-5 pb-28 space-y-5">
        {!currentTrack ? (
          <div className="py-20 text-center space-y-4">
            <div className="w-16 h-16 mx-auto rounded-3xl bg-amber-500/10 text-amber-600 flex items-center justify-center">
              <Headphones className="w-8 h-8" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-semibold">暂无播放中的章节</h3>
              <p className="text-xs text-neutral-500 max-w-xs mx-auto">
                在阅读器底部点击「听书」即可将当前章节分段加入队列，支持阿里云百炼 MiniMax / CosyVoice / Qwen3-TTS 与系统语音，自动缓存避免重复计费。
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* Now Playing Card */}
            <section className="rounded-3xl p-6 bg-gradient-to-br from-neutral-900 via-stone-900 to-neutral-800 text-white shadow-xl space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] text-amber-300 font-medium truncate">
                    {currentTrack.bookTitle}
                  </div>
                  <h2 className="text-lg font-bold truncate mt-0.5">{currentTrack.chapterTitle}</h2>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-white/10 text-[11px] tabular-nums shrink-0">
                  {audioIndex + 1} / {audioQueue.length}
                </span>
              </div>

              <div className="p-4 rounded-2xl bg-white/5 text-sm leading-relaxed text-white/90 min-h-[108px] max-h-44 overflow-y-auto">
                {synthesizing ? '正在向云端语音引擎合成当前段落...' : currentTrack.text}
              </div>

              {/* Transport Controls */}
              <div className="flex items-center justify-center gap-6">
                <button
                  type="button"
                  disabled={audioIndex <= 0}
                  onClick={() => setAudioIndex(audioIndex - 1)}
                  className="p-3 rounded-full bg-white/10 disabled:opacity-30 active:scale-90 transition"
                >
                  <SkipBack className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setAudioPlaying(!audioPlaying)}
                  className="w-16 h-16 rounded-full bg-amber-500 hover:bg-amber-400 text-neutral-950 flex items-center justify-center shadow-lg active:scale-95 transition"
                >
                  {audioPlaying ? <Pause className="w-7 h-7" /> : <Play className="w-7 h-7 ml-0.5" />}
                </button>
                <button
                  type="button"
                  disabled={audioIndex >= audioQueue.length - 1}
                  onClick={() => setAudioIndex(audioIndex + 1)}
                  className="p-3 rounded-full bg-white/10 disabled:opacity-30 active:scale-90 transition"
                >
                  <SkipForward className="w-5 h-5" />
                </button>
              </div>

              {/* Speed & Sleep Timer */}
              <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs">
                <div className="flex items-center gap-1.5">
                  <Volume2 className="w-3.5 h-3.5 text-amber-300" />
                  {[0.8, 1.0, 1.25, 1.5, 1.8].map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      onClick={() => setAudioSpeed(spd)}
                      className={`px-2 py-1 rounded-lg ${
                        audioSpeed === spd ? 'bg-amber-500 text-neutral-950 font-semibold' : 'bg-white/10'
                      }`}
                    >
                      {spd}x
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = sleepTimerMinutes === null ? 15 : sleepTimerMinutes === 15 ? 30 : sleepTimerMinutes === 30 ? 60 : null;
                    setSleepTimer(next);
                    showToast(next ? `已设定 ${next} 分钟后定时停止` : '已取消定时停止');
                  }}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10"
                >
                  <Timer className="w-3.5 h-3.5" />
                  <span>{sleepTimerMinutes ? `${sleepTimerMinutes}m` : '定时'}</span>
                </button>
              </div>
            </section>

            {/* Queue List */}
            <section className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 px-1">
                段落队列 ({audioQueue.length})
              </h3>
              <div className="space-y-1.5">
                {audioQueue.map((item, idx) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setAudioIndex(idx);
                      setAudioPlaying(true);
                    }}
                    className={`w-full text-left p-3 rounded-2xl border text-xs transition ${
                      idx === audioIndex
                        ? 'bg-amber-500/15 border-amber-500/50 font-medium'
                        : 'bg-white dark:bg-neutral-900 border-black/5 dark:border-white/10 opacity-80'
                    }`}
                  >
                    <span className="text-[10px] opacity-60 mr-2 tabular-nums">#{idx + 1}</span>
                    <span className="line-clamp-2">{item.text}</span>
                  </button>
                ))}
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
};

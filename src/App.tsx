import React, { useEffect } from 'react';
import { BookOpen, Cloud, Headphones, Settings } from 'lucide-react';
import { App as CapApp } from '@capacitor/app';
import { Filesystem } from '@capacitor/filesystem';
import { StatusBar, Style } from '@capacitor/status-bar';
import { useAppStore } from './stores/app-store';
import { LibraryPage } from './pages/LibraryPage';
import { SourcesPage } from './pages/SourcesPage';
import { AudioPage } from './pages/AudioPage';
import { SettingsPage } from './pages/SettingsPage';
import { ReaderPage } from './pages/ReaderPage';
import { AppLockOverlay } from './components/AppLockOverlay';
import { offloadLocalCacheToRemote } from './core/cache/cloud-offload';
import { base64ToBytes } from './core/crypto';
import { getCacheStats, isNative } from './core/platform/bridge';
import { APP_SKINS, t } from './i18n/themes';

export const App: React.FC = () => {
  const {
    hydrated,
    activeTab,
    openBookId,
    directBook,
    toastMessage,
    locale,
    appTheme,
    appSkin,
    securityConfig,
    cacheOffloadConfig,
    sources,
    books,
    hydrate,
    setActiveTab,
    importBookBytes,
    setOpenBookId,
    setLocked,
    getSourceSecret,
    applyCloudOffloadResult,
    showToast,
  } = useAppStore();

  // Auto-offload local books/audio cache on schedule when enabled
  useEffect(() => {
    if (!hydrated || !cacheOffloadConfig.autoEnabled || !cacheOffloadConfig.sourceId) return;
    let running = false;
    const checkAndRun = async () => {
      if (running) return;
      const intervalMs = Math.max(30, cacheOffloadConfig.autoIntervalMinutes || 1440) * 60 * 1000;
      const lastTs = cacheOffloadConfig.lastOffloadAt ? Date.parse(cacheOffloadConfig.lastOffloadAt) : 0;
      if (Number.isFinite(lastTs) && lastTs > 0 && Date.now() - lastTs < intervalMs) return;

      const targetSource = sources.find(
        (s) => s.id === cacheOffloadConfig.sourceId && (s.type === 'seafile' || s.type === 'webdav')
      );
      if (!targetSource) return;

      const stats = await getCacheStats();
      const hasBooks = cacheOffloadConfig.includeBooks && stats.booksCount > 0;
      const hasAudio = cacheOffloadConfig.includeAudio && stats.audioCount > 0;
      if (!hasBooks && !hasAudio) return;

      running = true;
      try {
        const secret = await getSourceSecret(targetSource.id);
        const summary = await offloadLocalCacheToRemote({
          source: targetSource,
          secret,
          repoId: cacheOffloadConfig.repoId || targetSource.repoId,
          targetDir: cacheOffloadConfig.targetDir || '/xlp-reader-cache',
          includeBooks: cacheOffloadConfig.includeBooks,
          includeAudio: cacheOffloadConfig.includeAudio,
          books,
        });
        if (summary.booksMoved > 0 || summary.audioMoved > 0) {
          await applyCloudOffloadResult(summary.bookUpdates, summary.audioUpdates);
        }
      } catch {
        // Silent background auto-offload; user can also trigger manually in Settings
      } finally {
        running = false;
      }
    };

    const startupTimer = setTimeout(() => void checkAndRun(), 8000);
    const periodicTimer = setInterval(() => void checkAndRun(), 5 * 60 * 1000);
    return () => {
      clearTimeout(startupTimer);
      clearInterval(periodicTimer);
    };
  }, [
    hydrated,
    cacheOffloadConfig.autoEnabled,
    cacheOffloadConfig.sourceId,
    cacheOffloadConfig.repoId,
    cacheOffloadConfig.targetDir,
    cacheOffloadConfig.includeBooks,
    cacheOffloadConfig.includeAudio,
    cacheOffloadConfig.autoIntervalMinutes,
    cacheOffloadConfig.lastOffloadAt,
    sources,
    books,
    getSourceSecret,
    applyCloudOffloadResult,
  ]);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  // Apply App skin CSS variables + Tailwind v4 .dark class + native StatusBar style
  useEffect(() => {
    const root = document.documentElement;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const skinSpec = APP_SKINS[appSkin] || APP_SKINS.ivory;
      let dark = skinSpec.isDark;
      let resolvedSkin = appSkin;
      if (appTheme === 'system') {
        dark = mq.matches;
        if (dark && !skinSpec.isDark) resolvedSkin = 'charcoal';
        if (!dark && skinSpec.isDark) resolvedSkin = 'ivory';
      } else if (appTheme === 'dark') {
        dark = true;
        if (!skinSpec.isDark) resolvedSkin = 'charcoal';
      } else {
        dark = false;
        if (skinSpec.isDark) resolvedSkin = 'ivory';
      }
      root.classList.toggle('dark', dark);
      root.setAttribute('data-app-skin', resolvedSkin);
      if (isNative()) {
        void StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => {});
      }
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [appTheme, appSkin]);

  // Auto-lock on resume from background when biometric lock is enabled
  useEffect(() => {
    if (!isNative() || !securityConfig.biometricLockEnabled) return;
    const subPromise = CapApp.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) {
        setLocked(true);
      }
    });
    return () => {
      void subPromise.then((h) => h.remove());
    };
  }, [securityConfig.biometricLockEnabled, setLocked]);

  // Handle iOS & Android "Open In" / Share from WeChat & other apps (both cold launch & warm resume)
  useEffect(() => {
    if (!isNative()) return;

    const handleIncomingFileUrl = async (url?: string) => {
      if (!url || (!url.startsWith('file://') && !url.startsWith('content://'))) return;
      try {
        const cleanUrl = url.split('?')[0];
        const rawName = cleanUrl.split('/').pop() || 'shared-book.epub';
        const fileName = decodeURIComponent(rawName);
        const res = await Filesystem.readFile({ path: url });
        const bytes =
          typeof res.data === 'string'
            ? base64ToBytes(res.data)
            : new Uint8Array(await (res.data as Blob).arrayBuffer());
        const rec = await importBookBytes(fileName, bytes);
        setOpenBookId(rec.id);
        showToast(`已自动导入并打开：《${rec.title}》`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : '无法读取分享传入的文件');
      }
    };

    void CapApp.getLaunchUrl().then((launch) => {
      if (launch?.url) void handleIncomingFileUrl(launch.url);
    });

    const subPromise = CapApp.addListener('appUrlOpen', ({ url }) => {
      void handleIncomingFileUrl(url);
    });
    return () => {
      void subPromise.then((h) => h.remove());
    };
  }, [importBookBytes, setOpenBookId, showToast]);

  if (!hydrated) {
    return (
      <div className="h-full flex items-center justify-center app-shell-bg text-sm opacity-60">
        正在载入 Xlp Reader...
      </div>
    );
  }

  const isReading = Boolean(openBookId || directBook);

  return (
    <div className="relative h-full w-full overflow-hidden app-shell-bg">
      {activeTab === 'library' && <LibraryPage />}
      {activeTab === 'sources' && <SourcesPage />}
      {activeTab === 'audio' && <AudioPage />}
      {activeTab === 'settings' && <SettingsPage />}

      {/* Bottom iOS-style Frosted Tab Bar */}
      {!isReading && (
        <nav className="fixed inset-x-0 bottom-0 z-30 pb-safe pt-2 px-4 app-card/90 backdrop-blur-xl border-t">
          <div className="max-w-lg mx-auto grid grid-cols-4 gap-1">
            {(
              [
                { id: 'library', label: t(locale, 'tabLibrary'), icon: BookOpen },
                { id: 'sources', label: t(locale, 'tabSources'), icon: Cloud },
                { id: 'audio', label: t(locale, 'tabAudio'), icon: Headphones },
                { id: 'settings', label: t(locale, 'tabSettings'), icon: Settings },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex flex-col items-center py-1 gap-1 text-[11px] font-medium transition ${
                    active ? 'text-amber-600 dark:text-amber-400' : 'opacity-55'
                  }`}
                >
                  <Icon className={`w-5 h-5 ${active ? 'scale-105' : ''}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Fullscreen Immersive Reader Overlay */}
      {isReading && <ReaderPage />}

      {/* Biometric Lock Screen Overlay */}
      <AppLockOverlay />

      {/* Floating Toast */}
      {toastMessage && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-[110] px-4 py-2 rounded-full bg-neutral-900/90 dark:bg-white/95 text-white dark:text-neutral-900 text-xs font-medium shadow-xl backdrop-blur-md max-w-[88vw] truncate">
          {toastMessage}
        </div>
      )}
    </div>
  );
};

import React, { useEffect } from 'react';
import { BookOpen, Cloud, Headphones, Settings } from 'lucide-react';
import { App as CapApp } from '@capacitor/app';
import { Filesystem } from '@capacitor/filesystem';
import { useAppStore } from './stores/app-store';
import { LibraryPage } from './pages/LibraryPage';
import { SourcesPage } from './pages/SourcesPage';
import { AudioPage } from './pages/AudioPage';
import { SettingsPage } from './pages/SettingsPage';
import { ReaderPage } from './pages/ReaderPage';
import { base64ToBytes } from './core/crypto';
import { isNative } from './core/platform/bridge';
import { t } from './i18n/themes';

export const App: React.FC = () => {
  const {
    hydrated,
    activeTab,
    openBookId,
    toastMessage,
    locale,
    appTheme,
    hydrate,
    setActiveTab,
    importBookBytes,
    setOpenBookId,
    showToast,
  } = useAppStore();

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  // Apply system / light / dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = appTheme === 'dark' || (appTheme === 'system' && mq.matches);
      root.classList.toggle('dark', dark);
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [appTheme]);

  // Handle iOS/Android "Open In" / Share Sheet file URLs
  useEffect(() => {
    if (!isNative()) return;
    const subPromise = CapApp.addListener('appUrlOpen', async ({ url }) => {
      if (!url || !url.startsWith('file://')) return;
      try {
        const fileName = decodeURIComponent(url.split('/').pop() || 'imported.epub');
        const res = await Filesystem.readFile({ path: url });
        const bytes =
          typeof res.data === 'string'
            ? base64ToBytes(res.data)
            : new Uint8Array(await (res.data as Blob).arrayBuffer());
        const rec = await importBookBytes(fileName, bytes);
        setOpenBookId(rec.id);
        showToast(`已打开外部文件：《${rec.title}》`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : '无法读取外部传入文件');
      }
    });
    return () => {
      void subPromise.then((h) => h.remove());
    };
  }, [importBookBytes, setOpenBookId, showToast]);

  if (!hydrated) {
    return (
      <div className="h-full flex items-center justify-center bg-[#f6f5f0] dark:bg-[#111214] text-sm text-neutral-500">
        正在载入 Xlp Reader...
      </div>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden">
      {activeTab === 'library' && <LibraryPage />}
      {activeTab === 'sources' && <SourcesPage />}
      {activeTab === 'audio' && <AudioPage />}
      {activeTab === 'settings' && <SettingsPage />}

      {/* Bottom iOS-style Frosted Tab Bar */}
      {!openBookId && (
        <nav className="fixed inset-x-0 bottom-0 z-30 pb-safe pt-2 px-4 bg-white/85 dark:bg-neutral-900/85 backdrop-blur-xl border-t border-black/5 dark:border-white/10">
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
                    active ? 'text-amber-600 dark:text-amber-400' : 'text-neutral-500'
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
      {openBookId && <ReaderPage />}

      {/* Floating Toast */}
      {toastMessage && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-[70] px-4 py-2 rounded-full bg-neutral-900/90 dark:bg-white/95 text-white dark:text-neutral-900 text-xs font-medium shadow-xl backdrop-blur-md max-w-[88vw] truncate">
          {toastMessage}
        </div>
      )}
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { Lock, ScanFace } from 'lucide-react';
import { authenticateBiometric } from '../core/platform/bridge';
import { useAppStore } from '../stores/app-store';

export const AppLockOverlay: React.FC = () => {
  const { isLocked, setLocked } = useAppStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const triggerUnlock = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const res = await authenticateBiometric('验证面容或指纹以解锁 Xlp Reader');
    setBusy(false);
    if (res.success) {
      setLocked(false);
    } else {
      setError(res.error || '验证未通过，请重试');
    }
  };

  useEffect(() => {
    if (isLocked) {
      void triggerUnlock();
    }
  }, [isLocked]);

  if (!isLocked) return null;

  return (
    <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center px-8 app-shell-bg backdrop-blur-2xl">
      <div className="w-20 h-20 rounded-3xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shadow-lg mb-6">
        <ScanFace className="w-10 h-10" />
      </div>
      <h2 className="text-xl font-bold mb-2">Xlp Reader 已锁定</h2>
      <p className="text-xs opacity-65 text-center max-w-xs mb-8">
        请使用 Face ID / 指纹 / 系统锁屏密码验证身份后继续阅读
      </p>
      {error && (
        <div className="mb-4 px-4 py-2 rounded-xl bg-rose-500/10 text-rose-500 text-xs text-center">
          {error}
        </div>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => void triggerUnlock()}
        className="flex items-center gap-2 px-7 py-3 rounded-full bg-amber-600 hover:bg-amber-700 active:scale-95 transition text-white text-sm font-semibold shadow-md disabled:opacity-50"
      >
        <Lock className="w-4 h-4" />
        <span>{busy ? '正在验证...' : '面容 / 指纹解锁'}</span>
      </button>
    </div>
  );
};

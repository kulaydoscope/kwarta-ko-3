import { useEffect, useRef, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { registerSW } from 'virtual:pwa-register';

export function PWAUpdateBanner() {
  const [needRefresh, setNeedRefresh] = useState(false);
  const updateFnRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }
    if (!import.meta.env.PROD) {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => {});
      if (typeof caches !== 'undefined') {
        caches
          .keys()
          .then((keys) =>
            Promise.all(keys.filter((k) => k.includes('workbox') || k.includes('vite-pwa')).map((k) => caches.delete(k)))
          )
          .catch(() => {});
      }
      return;
    }
    try {
      const updateSW = registerSW({
        onNeedRefresh() {
          setNeedRefresh(true);
        },
        onOfflineReady() {
          // App shell precached cleanly; no noisy UI needed
        },
        onRegisterError() {
          // Service worker registration is optional; never block app rendering
        },
      });
      updateFnRef.current = updateSW;
    } catch {
      // Ignore environments where service worker registration throws synchronously
    }
  }, []);

  if (!needRefresh) return null;

  return (
    <div
      role="status"
      className="fixed bottom-20 lg:bottom-5 right-4 z-40 max-w-sm rounded-xl bg-slate-900 dark:bg-slate-800 text-white border border-slate-700 p-3.5 shadow-lg flex items-center gap-3"
    >
      <div className="flex-1 text-xs">
        <p className="font-semibold">App update ready</p>
        <p className="text-slate-300 mt-0.5">Save any active form before reloading to apply the latest version.</p>
      </div>
      <button
        type="button"
        onClick={() => updateFnRef.current?.(true)}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00A651] hover:bg-[#008f45] text-white text-xs font-semibold whitespace-nowrap shrink-0"
      >
        <RefreshCw className="w-3.5 h-3.5" />
        <span>Reload</span>
      </button>
      <button
        type="button"
        onClick={() => setNeedRefresh(false)}
        aria-label="Dismiss update notification"
        className="p-1 rounded text-slate-400 hover:text-white"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

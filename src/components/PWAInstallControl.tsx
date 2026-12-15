import { useState } from 'react';
import { Download, Laptop, Monitor, Smartphone, Tablet, X } from 'lucide-react';
import { usePWAInstall, type DetectedPlatform } from '../hooks/usePWAInstall';
import { KwartaKoBrand } from './KwartaKoBrand';

interface PWAInstallControlProps {
  variant?: 'compact' | 'card' | 'sidebar';
}

const PLATFORM_GUIDES: Array<{
  id: DetectedPlatform;
  title: string;
  browser: string;
  steps: string[];
}> = [
  {
    id: 'windows',
    title: 'Windows (Desktop App)',
    browser: 'Chrome or Microsoft Edge',
    steps: [
      'Click the Install icon in the right side of the browser address bar (or open the browser menu).',
      'Select "Install KwartaKo" to launch it in its own desktop window and pin it to your taskbar or Start menu.',
    ],
  },
  {
    id: 'macos',
    title: 'macOS (Desktop App)',
    browser: 'Safari, Chrome, or Edge',
    steps: [
      'In Safari: click File → Add to Dock (macOS Sonoma or newer) or use the Share button.',
      'In Chrome/Edge: click the Install icon in the address bar and choose "Install KwartaKo".',
    ],
  },
  {
    id: 'android',
    title: 'Android (Home Screen App)',
    browser: 'Google Chrome or Edge',
    steps: [
      'Tap "Install KwartaKo" when prompted, or open the browser ⋮ menu and select "Install app" / "Add to Home screen".',
      'Confirm installation to launch KwartaKo standalone from your app drawer.',
    ],
  },
  {
    id: 'ios',
    title: 'iPhone (iOS Safari)',
    browser: 'Safari',
    steps: [
      'Tap the Share icon at the bottom of Safari.',
      'Scroll down and tap "Add to Home Screen", then tap "Add" in the top corner.',
    ],
  },
  {
    id: 'ipados',
    title: 'iPad (iPadOS Safari)',
    browser: 'Safari',
    steps: [
      'Tap the Share icon in the top Safari toolbar.',
      'Select "Add to Home Screen" and confirm to open KwartaKo in a tablet-optimized standalone view.',
    ],
  },
];

export function PWAInstallControl({ variant = 'compact' }: PWAInstallControlProps) {
  const { isInstallable, isInstalled, platform, install } = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);
  const [selectedTab, setSelectedTab] = useState<DetectedPlatform>(
    platform === 'other' ? 'windows' : platform
  );
  const [feedback, setFeedback] = useState<string | null>(null);

  if (isInstalled && variant !== 'card') {
    return null;
  }

  const handleAction = async () => {
    setFeedback(null);
    if (isInstallable) {
      const outcome = await install();
      if (outcome === 'accepted') {
        setFeedback('KwartaKo installed! You can now launch it directly from your device.');
        return;
      }
      if (outcome === 'dismissed') {
        setFeedback('Installation dismissed. You can install anytime from Settings or the top bar.');
        return;
      }
    }
    setSelectedTab(platform === 'other' ? 'windows' : platform);
    setGuideOpen(true);
  };

  const activeGuide = PLATFORM_GUIDES.find((g) => g.id === selectedTab) ?? PLATFORM_GUIDES[0];

  return (
    <>
      {variant === 'compact' && (
        <button
          type="button"
          onClick={handleAction}
          aria-label="Install KwartaKo"
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-600/30 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-900/60 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">Install App</span>
          <span className="xl:hidden">Install</span>
        </button>
      )}

      {variant === 'sidebar' && (
        <button
          type="button"
          onClick={handleAction}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs font-semibold transition-colors whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Install KwartaKo</span>
        </button>
      )}

      {variant === 'card' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Install KwartaKo Application
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isInstalled
                  ? 'KwartaKo is currently running as an installed standalone application.'
                  : 'Install KwartaKo on Windows, macOS, Android, iPhone, or iPad for full-screen standalone access while syncing securely with your account.'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {!isInstalled && (
                <button
                  type="button"
                  onClick={handleAction}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#00A651] hover:bg-[#008f45] text-white text-xs font-semibold whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isInstallable ? 'Install KwartaKo Now' : 'Install KwartaKo'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setSelectedTab(platform === 'other' ? 'windows' : platform);
                  setGuideOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                Platform Guides
              </button>
            </div>
          </div>
          {feedback && (
            <p role="status" className="text-xs text-emerald-700 dark:text-emerald-400">
              {feedback}
            </p>
          )}
        </div>
      )}

      {guideOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl max-h-[90vh] overflow-y-auto space-y-5">
            <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-3 min-w-0">
                <KwartaKoBrand size={30} showWordmark={false} />
                <div>
                  <h2 id="pwa-install-guide-title" className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Install KwartaKo on Your Device
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Launch directly like a dedicated app with full account sync
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                aria-label="Close install guide"
                className="p-2 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:text-slate-200 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isInstallable && (
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 p-4 flex items-center justify-between gap-3">
                <p className="text-xs font-medium text-emerald-900 dark:text-emerald-200">
                  Your browser supports one-click installation right now.
                </p>
                <button
                  type="button"
                  onClick={async () => {
                    const out = await install();
                    if (out === 'accepted') setGuideOpen(false);
                  }}
                  className="px-3.5 py-2 rounded-lg bg-[#00A651] hover:bg-[#008f45] text-white text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  Install Now
                </button>
              </div>
            )}

            <div className="flex flex-wrap gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {PLATFORM_GUIDES.map((g) => {
                const Icon =
                  g.id === 'windows'
                    ? Monitor
                    : g.id === 'macos'
                      ? Laptop
                      : g.id === 'ipados'
                        ? Tablet
                        : Smartphone;
                const label =
                  g.id === 'windows'
                    ? 'Windows'
                    : g.id === 'macos'
                      ? 'macOS'
                      : g.id === 'android'
                        ? 'Android'
                        : g.id === 'ios'
                          ? 'iPhone'
                          : 'iPad';
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setSelectedTab(g.id)}
                    className={`flex-1 min-w-[82px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      selectedTab === g.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            <div className="space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{activeGuide.title}</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">Recommended browser: {activeGuide.browser}</p>
              </div>
              <ol className="space-y-2.5 text-sm text-slate-700 dark:text-slate-300 list-decimal pl-5">
                {activeGuide.steps.map((step, i) => (
                  <li key={i} className="leading-relaxed">
                    {step}
                  </li>
                ))}
              </ol>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

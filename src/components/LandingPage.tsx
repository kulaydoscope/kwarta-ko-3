import { useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  CreditCard,
  Landmark,
  Moon,
  ReceiptText,
  Sun,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { KwartaKoBrand } from './KwartaKoBrand';
import { ProductWalkthrough } from './ProductWalkthrough';
import { PWAInstallControl } from './PWAInstallControl';

function getInitialDark(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.classList.contains('dark');
}

export function LandingPage() {
  const { signInWithGoogle, authPending, sessionNotice, clearSessionNotice } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [isDark, setIsDark] = useState(getInitialDark);

  const toggleTheme = () => {
    const root = document.documentElement;
    const nextDark = !isDark;
    if (nextDark) {
      root.classList.add('dark');
      root.classList.remove('black');
      try {
        localStorage.setItem('peso_ledger_theme', 'dark');
      } catch {
        // ignore
      }
    } else {
      root.classList.remove('dark', 'black');
      try {
        localStorage.setItem('peso_ledger_theme', 'light');
      } catch {
        // ignore
      }
    }
    setIsDark(nextDark);
  };

  const handleAuth = async () => {
    setError(null);
    clearSessionNotice();
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in with Google.');
    }
  };

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const alertMessage = error || sessionNotice;

  return (
    <div className="min-h-screen bg-[#F5F3EC] dark:bg-[#181B19] text-[#1D211E] dark:text-[#EFECE3] flex flex-col selection:bg-[#6C7462]/20">
      {/* Top Bar — 3-Zone Contract */}
      <header className="sticky top-0 z-30 bg-[#FAF8F2]/85 dark:bg-[#181B19]/85 backdrop-blur-md border-b border-[#E3DFD5] dark:border-[#333935]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          {/* Zone 1: Brand */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="shrink-0"
          >
            <KwartaKoBrand size={32} />
          </a>

          {/* Zone 2: Navigation & Sign In */}
          <nav aria-label="Landing navigation" className="hidden md:flex items-center gap-6 text-sm font-medium text-[#737871] dark:text-[#9BA098]">
            <button
              type="button"
              onClick={() => scrollToSection('features')}
              className="hover:text-[#1D211E] dark:hover:text-[#EFECE3] transition-colors cursor-pointer whitespace-nowrap"
            >
              Features
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('how-it-works')}
              className="hover:text-[#1D211E] dark:hover:text-[#EFECE3] transition-colors cursor-pointer whitespace-nowrap"
            >
              How It Works
            </button>
            <button
              type="button"
              onClick={handleAuth}
              disabled={authPending}
              className="hover:text-[#1D211E] dark:hover:text-[#EFECE3] transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              Sign In
            </button>
          </nav>

          {/* Zone 3: Actions */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden sm:block">
              <PWAInstallControl variant="compact" />
            </div>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-xl border border-[#E3DFD5] dark:border-[#333935] bg-white dark:bg-[#252A27] text-[#737871] dark:text-[#9BA098] hover:text-[#1D211E] dark:hover:text-[#EFECE3] transition-colors cursor-pointer"
            >
              {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={handleAuth}
              disabled={authPending}
              className="md:hidden inline-flex items-center justify-center min-h-[44px] px-3 text-xs font-medium text-[#1D211E] dark:text-[#EFECE3] whitespace-nowrap shrink-0"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={handleAuth}
              disabled={authPending}
              className="btn-tactile-primary min-h-[44px] px-4 text-xs sm:text-sm whitespace-nowrap shrink-0"
            >
              {authPending ? 'Signing in...' : 'Get Started'}
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Hero Section */}
        <section className="max-w-5xl mx-auto px-4 sm:px-6 pt-14 pb-12 sm:pt-20 sm:pb-16 text-center space-y-6">
          <div className="space-y-4 max-w-3xl mx-auto">
            <h1
              style={{ fontSize: 'clamp(2.25rem, 5.5vw, 4.25rem)' }}
              className="font-display font-bold tracking-tight text-[#1D211E] dark:text-[#EFECE3] leading-[1.08] text-balance"
            >
              Take control of your money.
            </h1>

            <p className="text-base sm:text-lg text-[#737871] dark:text-[#9BA098] leading-relaxed max-w-2xl mx-auto">
              Track your income, manage expenses, monitor loans, and stay on top of your finances. Everything you need to understand your money, in one place.
            </p>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleAuth}
              disabled={authPending}
              className="w-full sm:w-auto btn-tactile-primary min-h-[48px] px-7 text-sm sm:text-base whitespace-nowrap shrink-0"
            >
              <span>{authPending ? 'Connecting Google Account...' : 'Get Started'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('walkthrough')}
              className="w-full sm:w-auto btn-tactile-secondary min-h-[48px] px-6 text-sm sm:text-base whitespace-nowrap shrink-0"
            >
              <span>Explore KwartaKo</span>
              <ArrowDown className="w-4 h-4" />
            </button>
          </div>

          {alertMessage && (
            <div
              role="alert"
              className="max-w-lg mx-auto flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 text-xs font-medium text-rose-700 dark:text-rose-300 text-left"
            >
              <span>{alertMessage}</span>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  clearSessionNotice();
                }}
                aria-label="Dismiss notice"
                className="p-1 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-900/50 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </section>

        {/* Interactive Walkthrough Section */}
        <section id="walkthrough" className="max-w-6xl mx-auto px-4 sm:px-6 pb-20 sm:pb-24 scroll-mt-20">
          <ProductWalkthrough />
        </section>

        {/* Features Section */}
        <section id="features" className="max-w-6xl mx-auto px-4 sm:px-6 pb-20 sm:pb-24 scroll-mt-24 space-y-10">
          <div className="max-w-2xl space-y-2">
            <h2
              style={{ fontSize: 'clamp(1.5rem, 3vw, 2.25rem)' }}
              className="font-display font-bold tracking-tight text-[#1D211E] dark:text-[#EFECE3]"
            >
              Built for everyday clarity.
            </h2>
            <p className="text-sm sm:text-base text-[#737871] dark:text-[#9BA098]">
              Focused tools for Philippine Peso accounts, receipts, budgets, and financing—synced cleanly across your devices.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            <div className="apple-card p-6 space-y-3">
              <div className="w-10 h-10 rounded-xl bg-[#EFECE3] dark:bg-[#2C312E] flex items-center justify-center text-[#6B8E70]">
                <TrendingUp className="w-5 h-5" />
              </div>
              <h3 className="font-display text-base font-semibold">Income &amp; Expense Tracking</h3>
              <p className="text-sm text-[#737871] dark:text-[#9BA098] leading-relaxed">
                Log cashflow entries with exact Philippine Peso precision, custom categories, and automatic account reconciliation.
              </p>
            </div>

            <div className="apple-card p-6 space-y-3">
              <div className="w-10 h-10 rounded-xl bg-[#EFECE3] dark:bg-[#2C312E] flex items-center justify-center text-[#6C7D8E]">
                <ReceiptText className="w-5 h-5" />
              </div>
              <h3 className="font-display text-base font-semibold">Transaction Management</h3>
              <p className="text-sm text-[#737871] dark:text-[#9BA098] leading-relaxed">
                Filter by payment method or category, export CSV records anytime, and attach receipt photos synced to cloud storage.
              </p>
            </div>

            <div className="apple-card p-6 space-y-3">
              <div className="w-10 h-10 rounded-xl bg-[#EFECE3] dark:bg-[#2C312E] flex items-center justify-center text-[#00A651]">
                <Wallet className="w-5 h-5" />
              </div>
              <h3 className="font-display text-base font-semibold">Account Management</h3>
              <p className="text-sm text-[#737871] dark:text-[#9BA098] leading-relaxed">
                Organize Cash, BPI, BDO, GCash, GoTyme, MariBank, or custom wallets with instant transfers and custom logos.
              </p>
            </div>

            <div className="apple-card p-6 space-y-3">
              <div className="w-10 h-10 rounded-xl bg-[#EFECE3] dark:bg-[#2C312E] flex items-center justify-center text-amber-600 dark:text-amber-400">
                <CreditCard className="w-5 h-5" />
              </div>
              <h3 className="font-display text-base font-semibold">Budget Monitoring</h3>
              <p className="text-sm text-[#737871] dark:text-[#9BA098] leading-relaxed">
                Keep monthly spending limits visible, track upcoming bills and deliveries, and convert planned items to paid entries.
              </p>
            </div>

            <div className="apple-card p-6 space-y-3 md:col-span-2 lg:col-span-2">
              <div className="w-10 h-10 rounded-xl bg-[#EFECE3] dark:bg-[#2C312E] flex items-center justify-center text-[#C86D56]">
                <Landmark className="w-5 h-5" />
              </div>
              <h3 className="font-display text-base font-semibold">Loan &amp; PayLater Management</h3>
              <p className="text-sm text-[#737871] dark:text-[#9BA098] leading-relaxed max-w-2xl">
                Track SPayLater, TikTok PayLater, and personal loans accurately—loan proceeds credit your wallet without inflating income, while repayments cleanly split principal reduction from interest and fees.
              </p>
            </div>
          </div>
        </section>

        {/* How It Works Section */}
        <section id="how-it-works" className="max-w-6xl mx-auto px-4 sm:px-6 pb-20 sm:pb-24 scroll-mt-24 space-y-10">
          <div className="max-w-2xl space-y-2">
            <h2
              style={{ fontSize: 'clamp(1.5rem, 3vw, 2.25rem)' }}
              className="font-display font-bold tracking-tight text-[#1D211E] dark:text-[#EFECE3]"
            >
              Start in under a minute.
            </h2>
            <p className="text-sm sm:text-base text-[#737871] dark:text-[#9BA098]">
              Your private cloud workspace initializes automatically when you sign in.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {[
              {
                num: '01',
                title: 'Sign in with Google',
                desc: 'Authenticate securely into your private KwartaKo ledger isolated to your account.',
              },
              {
                num: '02',
                title: 'Log accounts & receipts',
                desc: 'Record income, expenses, transfers, and receipt photos—even offline, with automatic sync.',
              },
              {
                num: '03',
                title: 'Stay ahead everywhere',
                desc: 'Check balances, upcoming bills, and loan repayments across desktop and mobile seamlessly.',
              },
            ].map((step) => (
              <div key={step.num} className="apple-card p-6 space-y-3">
                <span className="font-mono-num text-xs font-bold text-[#00A651]">{step.num}</span>
                <h3 className="font-display text-base font-semibold">{step.title}</h3>
                <p className="text-sm text-[#737871] dark:text-[#9BA098] leading-relaxed">{step.desc}</p>
              </div>
            ))}
          </div>

          <div className="apple-card p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="font-display text-lg font-semibold text-[#1D211E] dark:text-[#EFECE3]">
                Ready to organize your finances?
              </h3>
              <p className="text-sm text-[#737871] dark:text-[#9BA098]">
                Open your synced KwartaKo workspace on web or install it on your phone.
              </p>
            </div>
            <button
              type="button"
              onClick={handleAuth}
              disabled={authPending}
              className="btn-tactile-primary min-h-[48px] px-6 text-sm whitespace-nowrap shrink-0"
            >
              <span>{authPending ? 'Opening...' : 'Get Started'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      </main>

      {/* Minimal Footer */}
      <footer className="border-t border-[#E3DFD5] dark:border-[#333935] bg-[#FAF8F2] dark:bg-[#1F2321]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#737871] dark:text-[#9BA098]">
          <KwartaKoBrand size={26} />
          <p>KwartaKo · Personal Finance, Accounts &amp; Orders Tracker</p>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={handleAuth}
              disabled={authPending}
              className="text-[#1D211E] dark:text-[#EFECE3] font-semibold hover:underline cursor-pointer"
            >
              Sign In
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}

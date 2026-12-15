import { useEffect, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  BarChart3,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Image as ImageIcon,
  Landmark,
  LayoutDashboard,
  MousePointer2,
  Pause,
  Play,
  Plus,
  ReceiptText,
  RotateCcw,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';

interface WalkthroughStep {
  id: string;
  shortLabel: string;
  title: string;
  caption: string;
  icon: typeof LayoutDashboard;
  cursorPos: { x: string; y: string };
}

const WALKTHROUGH_STEPS: WalkthroughStep[] = [
  {
    id: 'dashboard',
    shortLabel: 'Overview',
    title: 'Dashboard & Financial Overview',
    caption: 'See net available funds, monthly cashflow, savings rate, and recent entries at a glance.',
    icon: LayoutDashboard,
    cursorPos: { x: '28%', y: '34%' },
  },
  {
    id: 'entry',
    shortLabel: 'Quick Entry',
    title: 'Income & Expense Tracking',
    caption: 'Log daily expenses or income in seconds and assign the exact bank, cash, or e-wallet source.',
    icon: Plus,
    cursorPos: { x: '74%', y: '78%' },
  },
  {
    id: 'transactions',
    shortLabel: 'Receipts',
    title: 'Transaction History & Receipts',
    caption: 'Search every transaction and inspect attached receipt photos in a full-screen lightbox.',
    icon: ReceiptText,
    cursorPos: { x: '76%', y: '44%' },
  },
  {
    id: 'accounts',
    shortLabel: 'Accounts',
    title: 'Account & Wallet Management',
    caption: 'Track Cash, BPI, GCash, and GoTyme balances accurately with seamless internal transfers.',
    icon: Wallet,
    cursorPos: { x: '62%', y: '38%' },
  },
  {
    id: 'budgets',
    shortLabel: 'Budgets',
    title: 'Budget Monitoring',
    caption: 'Watch monthly spending limits by category with clear remaining headroom indicators.',
    icon: CreditCard,
    cursorPos: { x: '48%', y: '52%' },
  },
  {
    id: 'loans',
    shortLabel: 'Loans',
    title: 'Loan & PayLater Tracking',
    caption: 'Track SPayLater and bank loans with clear separation of principal reduction and interest.',
    icon: Landmark,
    cursorPos: { x: '68%', y: '62%' },
  },
  {
    id: 'upcoming',
    shortLabel: 'Bills',
    title: 'Upcoming Expenses',
    caption: 'Stay ahead of recurring utilities and due dates, then mark bills paid with one tap.',
    icon: CalendarClock,
    cursorPos: { x: '78%', y: '42%' },
  },
  {
    id: 'reports',
    shortLabel: 'Insights',
    title: 'Financial Summaries & Insights',
    caption: 'Compare month-over-month totals and review top expense categories automatically.',
    icon: BarChart3,
    cursorPos: { x: '54%', y: '46%' },
  },
];

const STEP_DURATION_MS = 4200;

export function ProductWalkthrough() {
  const prefersReducedMotion = useReducedMotion();
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [highlightPulse, setHighlightPulse] = useState(false);
  const timerRef = useRef<number | null>(null);

  const activeStep = WALKTHROUGH_STEPS[activeIndex] ?? WALKTHROUGH_STEPS[0];

  useEffect(() => {
    if (prefersReducedMotion) {
      setIsPlaying(false);
    }
  }, [prefersReducedMotion]);

  useEffect(() => {
    setHighlightPulse(false);
    const t = window.setTimeout(() => setHighlightPulse(true), 420);
    return () => window.clearTimeout(t);
  }, [activeIndex]);

  useEffect(() => {
    if (!isPlaying) return;
    timerRef.current = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % WALKTHROUGH_STEPS.length);
    }, STEP_DURATION_MS);
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
    };
  }, [isPlaying]);

  const handleSelectStep = (idx: number) => {
    setActiveIndex(idx);
    setIsPlaying(false);
  };

  const handleReplay = () => {
    setActiveIndex(0);
    setIsPlaying(true);
  };

  return (
    <div className="space-y-5">
      {/* Controls & Step Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Walkthrough screens"
          className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 no-scrollbar"
        >
          {WALKTHROUGH_STEPS.map((step, idx) => {
            const Icon = step.icon;
            const active = idx === activeIndex;
            return (
              <button
                key={step.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleSelectStep(idx)}
                className={`inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-medium transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#1D211E] text-[#FAF8F2] dark:bg-[#EFECE3] dark:text-[#181B19] shadow-xs'
                    : 'bg-[#FAF8F2] dark:bg-[#252A27] text-[#6B7069] dark:text-[#9BA098] border border-[#E3DFD5] dark:border-[#333935] hover:text-[#1D211E] dark:hover:text-[#EFECE3]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{step.shortLabel}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
          <span className="text-[11px] font-mono-num text-[#737871] dark:text-[#9BA098] mr-1">
            {activeIndex + 1} / {WALKTHROUGH_STEPS.length} · Illustrative Preview Data
          </span>
          <button
            type="button"
            onClick={() => setIsPlaying((v) => !v)}
            aria-label={isPlaying ? 'Pause walkthrough' : 'Play walkthrough'}
            className="btn-tactile-secondary min-h-[40px] px-3 py-1.5 text-xs whitespace-nowrap shrink-0"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{isPlaying ? 'Pause' : 'Play'}</span>
          </button>
          <button
            type="button"
            onClick={handleReplay}
            aria-label="Replay walkthrough from start"
            className="btn-tactile-secondary min-h-[40px] px-3 py-1.5 text-xs whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Replay</span>
          </button>
        </div>
      </div>

      {/* Walkthrough App Frame */}
      <div className="apple-card overflow-hidden">
        {/* Window Chrome Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-[#E3DFD5] dark:border-[#333935] bg-[#FAF8F2] dark:bg-[#1F2321] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="hidden sm:flex items-center gap-1.5 shrink-0" aria-hidden="true">
              <span className="w-2.5 h-2.5 rounded-full bg-[#E0DBD0] dark:bg-[#3A403B]" />
              <span className="w-2.5 h-2.5 rounded-full bg-[#E0DBD0] dark:bg-[#3A403B]" />
              <span className="w-2.5 h-2.5 rounded-full bg-[#E0DBD0] dark:bg-[#3A403B]" />
            </div>
            <div className="min-w-0">
              <p className="font-display text-sm font-semibold text-[#1D211E] dark:text-[#EFECE3] truncate">
                {activeStep.title}
              </p>
              <p className="text-xs text-[#737871] dark:text-[#9BA098] truncate">
                {activeStep.caption}
              </p>
            </div>
          </div>

          <div className="text-[11px] font-medium text-[#00A651] dark:text-emerald-400 whitespace-nowrap shrink-0">
            Synced · Cloud Ledger
          </div>
        </div>

        {/* Simulated Interactive Viewport */}
        <div className="relative bg-[#F5F3EC] dark:bg-[#181B19] p-4 sm:p-7 min-h-[380px] sm:min-h-[410px] overflow-hidden">
          {/* Simulated animated pointer on desktop/tablet */}
          {!prefersReducedMotion && (
            <motion.div
              aria-hidden="true"
              animate={{
                left: activeStep.cursorPos.x,
                top: activeStep.cursorPos.y,
                scale: highlightPulse ? [1, 0.88, 1] : 1,
              }}
              transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
              className="hidden md:flex pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-1/2 items-center justify-center"
            >
              <span
                className={`absolute w-9 h-9 rounded-full border-2 border-[#00A651]/60 transition-all duration-300 ${
                  highlightPulse ? 'scale-125 opacity-0' : 'scale-75 opacity-80'
                }`}
              />
              <MousePointer2 className="w-5 h-5 text-[#1D211E] dark:text-white fill-white dark:fill-[#181B19] drop-shadow-md" />
            </motion.div>
          )}

          <AnimatePresence mode="wait">
            <motion.div
              key={activeStep.id}
              initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, y: -8 }}
              transition={{ duration: 0.25 }}
              className="max-w-4xl mx-auto"
            >
              {activeStep.id === 'dashboard' && <DashboardPreview highlight={highlightPulse} />}
              {activeStep.id === 'entry' && <QuickEntryPreview highlight={highlightPulse} />}
              {activeStep.id === 'transactions' && <TransactionsReceiptPreview highlight={highlightPulse} />}
              {activeStep.id === 'accounts' && <AccountsPreview highlight={highlightPulse} />}
              {activeStep.id === 'budgets' && <BudgetsPreview highlight={highlightPulse} />}
              {activeStep.id === 'loans' && <LoansPreview highlight={highlightPulse} />}
              {activeStep.id === 'upcoming' && <UpcomingPreview highlight={highlightPulse} />}
              {activeStep.id === 'reports' && <ReportsPreview highlight={highlightPulse} />}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

function DashboardPreview({ highlight }: { highlight: boolean }) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div
          className={`p-4 rounded-2xl bg-white dark:bg-[#252A27] border transition-colors ${
            highlight ? 'border-[#00A651]/60 ring-2 ring-[#00A651]/15' : 'border-[#E3DFD5] dark:border-[#333935]'
          }`}
        >
          <p className="text-xs text-[#737871] dark:text-[#9BA098]">Net Available Funds</p>
          <p className="mt-1.5 font-mono-num text-xl sm:text-2xl font-bold text-[#1D211E] dark:text-[#EFECE3]">
            ₱148,520.00
          </p>
          <p className="mt-1 text-[11px] text-[#00A651] dark:text-emerald-400">Across 4 active wallets &amp; banks</p>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-[#252A27] border border-[#E3DFD5] dark:border-[#333935]">
          <p className="text-xs text-[#737871] dark:text-[#9BA098] flex items-center gap-1.5">
            <TrendingUp className="w-3.5 h-3.5 text-[#6B8E70]" />
            This Month Income
          </p>
          <p className="mt-1.5 font-mono-num text-xl sm:text-2xl font-bold text-[#6B8E70]">
            ₱68,400.00
          </p>
          <p className="mt-1 text-[11px] text-[#737871] dark:text-[#9BA098]">Salary &amp; side projects</p>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-[#252A27] border border-[#E3DFD5] dark:border-[#333935]">
          <p className="text-xs text-[#737871] dark:text-[#9BA098] flex items-center gap-1.5">
            <TrendingDown className="w-3.5 h-3.5 text-[#C86D56]" />
            This Month Expenses
          </p>
          <p className="mt-1.5 font-mono-num text-xl sm:text-2xl font-bold text-[#C86D56]">
            ₱29,180.50
          </p>
          <p className="mt-1 text-[11px] text-[#737871] dark:text-[#9BA098] font-mono-num">57.3% monthly savings rate</p>
        </div>
      </div>

      <div className="p-4 rounded-2xl bg-white dark:bg-[#252A27] border border-[#E3DFD5] dark:border-[#333935] space-y-2.5">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold text-[#1D211E] dark:text-[#EFECE3]">Recent Ledger Activity</p>
          <span className="text-[11px] text-[#737871] dark:text-[#9BA098]">Auto-reconciled</span>
        </div>
        {[
          { desc: 'Puregold Grocery Run', meta: 'GCash · Food & Dining', amt: '-₱1,480.00', pos: false },
          { desc: 'Monthly Payroll Deposit', meta: 'BPI Savings · Salary', amt: '+₱34,200.00', pos: true },
          { desc: 'Meralco Electric Bill', meta: 'GoTyme · Utilities', amt: '-₱3,890.00', pos: false },
        ].map((row) => (
          <div
            key={row.desc}
            className="flex items-center justify-between py-2 border-t border-[#EFECE3] dark:border-[#333935] text-xs"
          >
            <div className="min-w-0">
              <p className="font-medium text-[#1D211E] dark:text-[#EFECE3] truncate">{row.desc}</p>
              <p className="text-[11px] text-[#737871] dark:text-[#9BA098] truncate">{row.meta}</p>
            </div>
            <span
              className={`font-mono-num font-semibold shrink-0 ${
                row.pos ? 'text-[#6B8E70]' : 'text-[#C86D56]'
              }`}
            >
              {row.amt}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function QuickEntryPreview({ highlight }: { highlight: boolean }) {
  return (
    <div className="max-w-lg mx-auto p-5 rounded-2xl bg-white dark:bg-[#252A27] border border-[#E3DFD5] dark:border-[#333935] space-y-4">
      <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#EFECE3] dark:bg-[#1F2321]">
        <div className="py-2 rounded-lg bg-white dark:bg-[#252A27] text-center text-xs font-semibold text-[#C86D56]">
          Expense
        </div>
        <div className="py-2 rounded-lg text-center text-xs font-medium text-[#737871] dark:text-[#9BA098]">
          Income
        </div>
        <div className="py-2 rounded-lg text-center text-xs font-medium text-[#737871] dark:text-[#9BA098]">
          Transfer
        </div>
      </div>

      <div className="space-y-3 text-xs">
        <div>
          <span className="block text-[11px] text-[#737871] dark:text-[#9BA098] mb-1">Description</span>
          <div className="px-3 py-2.5 rounded-xl border border-[#E3DFD5] dark:border-[#333935] bg-[#FAF8F2] dark:bg-[#1F2321] font-medium text-[#1D211E] dark:text-[#EFECE3]">
            Weekly Grocery Run
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <span className="block text-[11px] text-[#737871] dark:text-[#9BA098] mb-1">Amount (PHP ₱)</span>
            <div className="px-3 py-2.5 rounded-xl border border-[#E3DFD5] dark:border-[#333935] bg-[#FAF8F2] dark:bg-[#1F2321] font-mono-num font-semibold text-[#1D211E] dark:text-[#EFECE3]">
              1,480.00
            </div>
          </div>
          <div>
            <span className="block text-[11px] text-[#737871] dark:text-[#9BA098] mb-1">Payment Source</span>
            <div className="px-3 py-2.5 rounded-xl border border-[#E3DFD5] dark:border-[#333935] bg-[#FAF8F2] dark:bg-[#1F2321] font-medium text-[#1D211E] dark:text-[#EFECE3]">
              GCash Wallet
            </div>
          </div>
        </div>
        <div className="flex items-center justify-between p-2.5 rounded-xl border border-dashed border-[#D2CDC0] dark:border-[#3A403B] bg-[#FAF8F2] dark:bg-[#1F2321]">
          <span className="inline-flex items-center gap-2 text-[#1D211E] dark:text-[#EFECE3]">
            <ImageIcon className="w-4 h-4 text-[#00A651]" />
            <span>receipt_grocery_0412.jpg uploaded</span>
          </span>
          <span className="font-mono-num text-[11px] text-[#00A651]">100%</span>
        </div>
      </div>

      <div className="flex justify-end pt-1">
        <div
          className={`px-4 py-2.5 rounded-xl text-xs font-semibold transition-all ${
            highlight
              ? 'bg-[#00A651] text-white ring-4 ring-[#00A651]/20'
              : 'bg-[#1D211E] text-[#FAF8F2] dark:bg-[#EFECE3] dark:text-[#181B19]'
          }`}
        >
          Save Expense
        </div>
      </div>
    </div>
  );
}

function TransactionsReceiptPreview({ highlight }: { highlight: boolean }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-stretch">
      <div className="md:col-span-7 p-4 rounded-2xl bg-white dark:bg-[#252A27] border border-[#E3DFD5] dark:border-[#333935] space-y-2.5">
        <p className="text-xs font-semibold text-[#1D211E] dark:text-[#EFECE3]">Recorded Transactions</p>
        {[
          { title: 'Weekly Grocery Run', sub: 'GCash · Food & Dining', amt: '-₱1,480.00', active: true },
          { title: 'Grab Ride to Makati', sub: 'GoTyme · Transport', amt: '-₱345.00', active: false },
          { title: 'Converge Fiber Plan', sub: 'BPI · Utilities', amt: '-₱1,500.00', active: false },
        ].map((item) => (
          <div
            key={item.title}
            className={`p-3 rounded-xl border flex items-center justify-between gap-2 text-xs ${
              item.active
                ? 'border-[#00A651]/60 bg-emerald-50/40 dark:bg-emerald-950/20'
                : 'border-[#EFECE3] dark:border-[#333935]'
            }`}
          >
            <div className="min-w-0">
              <p className="font-medium text-[#1D211E] dark:text-[#EFECE3] truncate">{item.title}</p>
              <p className="text-[11px] text-[#737871] dark:text-[#9BA098]">{item.sub}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {item.active && (
                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#E3DFD5] dark:border-[#3A403B] bg-white dark:bg-[#1F2321] text-[10px] font-medium">
                  <ImageIcon className="w-3 h-3 text-[#00A651]" />
                  Receipt
                </span>
              )}
              <span className="font-mono-num font-semibold text-[#C86D56]">{item.amt}</span>
            </div>
          </div>
        ))}
      </div>

      <div
        className={`md:col-span-5 p-4 rounded-2xl bg-[#181B19] text-white border transition-all flex flex-col justify-between ${
          highlight ? 'border-[#00A651] ring-2 ring-[#00A651]/30' : 'border-[#333935]'
        }`}
      >
        <div className="flex items-center justify-between text-xs pb-2 border-b border-white/10">
          <span className="font-medium truncate">Receipt Preview</span>
          <span className="font-mono-num text-[11px] text-emerald-400">₱1,480.00</span>
        </div>
        <div className="my-3 rounded-xl bg-[#FAF8F2] text-[#1D211E] p-3.5 font-mono-num text-[10px] space-y-1.5 shadow-inner">
          <p className="font-bold text-center text-[11px]">PUREGOLD SUPERMARKET</p>
          <div className="border-t border-dashed border-[#C9C3B4] pt-1.5 space-y-0.5">
            <div className="flex justify-between">
              <span>Fresh Produce &amp; Rice</span>
              <span>₱920.00</span>
            </div>
            <div className="flex justify-between">
              <span>Household Essentials</span>
              <span>₱560.00</span>
            </div>
          </div>
          <div className="border-t border-dashed border-[#C9C3B4] pt-1.5 flex justify-between font-bold text-[11px]">
            <span>TOTAL PAID (GCASH)</span>
            <span>₱1,480.00</span>
          </div>
        </div>
        <p className="text-[11px] text-[#9BA098]">Stored securely &amp; viewable across all devices</p>
      </div>
    </div>
  );
}

function AccountsPreview({ highlight }: { highlight: boolean }) {
  const wallets = [
    { name: 'BPI Savings', kind: 'Bank', bal: '₱92,400.00' },
    { name: 'GCash', kind: 'E-Wallet', bal: '₱18,620.00' },
    { name: 'GoTyme Bank', kind: 'Bank', bal: '₱31,000.00' },
    { name: 'Cash on Hand', kind: 'Cash', bal: '₱6,500.00' },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {wallets.map((w, idx) => (
          <div
            key={w.name}
            className={`p-4 rounded-2xl bg-white dark:bg-[#252A27] border flex items-center justify-between ${
              highlight && idx === 1
                ? 'border-[#00A651]/60 ring-2 ring-[#00A651]/15'
                : 'border-[#E3DFD5] dark:border-[#333935]'
            }`}
          >
            <div>
              <p className="text-sm font-semibold text-[#1D211E] dark:text-[#EFECE3]">{w.name}</p>
              <p className="text-xs text-[#737871] dark:text-[#9BA098]">{w.kind}</p>
            </div>
            <p className="font-mono-num text-base font-bold text-[#1D211E] dark:text-[#EFECE3]">{w.bal}</p>
          </div>
        ))}
      </div>

      <div className="p-3.5 rounded-2xl bg-white dark:bg-[#252A27] border border-[#E3DFD5] dark:border-[#333935] flex items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <ArrowRightLeft className="w-4 h-4 text-[#6C7D8E] shrink-0" />
          <span className="font-medium text-[#1D211E] dark:text-[#EFECE3] truncate">
            Internal Transfer: BPI Savings → GCash
          </span>
        </div>
        <span className="font-mono-num font-semibold text-[#6C7D8E] shrink-0">₱5,000.00</span>
      </div>
    </div>
  );
}

function BudgetsPreview({ highlight }: { highlight: boolean }) {
  const budgets = [
    { name: 'Food & Dining', spent: 8420, cap: 12000, pct: 70, color: 'bg-[#00A651]' },
    { name: 'Utilities & Internet', spent: 5390, cap: 6000, pct: 90, color: 'bg-amber-500' },
    { name: 'Transport & Fuel', spent: 2850, cap: 5000, pct: 57, color: 'bg-[#6C7D8E]' },
  ];

  return (
    <div className="p-5 rounded-2xl bg-white dark:bg-[#252A27] border border-[#E3DFD5] dark:border-[#333935] space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-semibold text-[#1D211E] dark:text-[#EFECE3]">Monthly Spending Guardrails</p>
          <p className="text-xs text-[#737871] dark:text-[#9BA098]">Real-time progress against your targets</p>
        </div>
        <span className="font-mono-num text-xs font-semibold text-[#00A651]">₱16,660 / ₱23,000</span>
      </div>

      <div className="space-y-4">
        {budgets.map((b, idx) => (
          <div
            key={b.name}
            className={`p-3 rounded-xl border ${
              highlight && idx === 1
                ? 'border-amber-400/70 bg-amber-50/40 dark:bg-amber-950/15'
                : 'border-[#EFECE3] dark:border-[#333935]'
            }`}
          >
            <div className="flex items-center justify-between text-xs mb-2">
              <span className="font-medium text-[#1D211E] dark:text-[#EFECE3]">{b.name}</span>
              <span className="font-mono-num text-[#737871] dark:text-[#9BA098]">
                ₱{b.spent.toLocaleString()} of ₱{b.cap.toLocaleString()} ({b.pct}%)
              </span>
            </div>
            <div className="h-2 rounded-full bg-[#EFECE3] dark:bg-[#1F2321] overflow-hidden">
              <div className={`h-full rounded-full ${b.color}`} style={{ width: `${b.pct}%` }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function LoansPreview({ highlight }: { highlight: boolean }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <div className="p-4 rounded-2xl bg-white dark:bg-[#252A27] border border-[#E3DFD5] dark:border-[#333935] space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-semibold text-[#1D211E] dark:text-[#EFECE3]">SPayLater</p>
            <p className="text-xs text-[#737871] dark:text-[#9BA098]">Due 15th of month</p>
          </div>
          <span className="font-mono-num text-base font-bold text-[#C86D56]">₱4,250.00</span>
        </div>
        <div className="grid grid-cols-2 gap-2 p-2.5 rounded-xl bg-[#FAF8F2] dark:bg-[#1F2321] text-xs font-mono-num">
          <div>
            <span className="block text-[10px] text-[#737871]">Credit Limit</span>
            <span className="font-semibold">₱20,000.00</span>
          </div>
          <div>
            <span className="block text-[10px] text-[#737871]">Repaid</span>
            <span className="font-semibold text-[#6B8E70]">₱7,500.00</span>
          </div>
        </div>
      </div>

      <div
        className={`p-4 rounded-2xl bg-white dark:bg-[#252A27] border space-y-3 ${
          highlight ? 'border-[#00A651]/60 ring-2 ring-[#00A651]/15' : 'border-[#E3DFD5] dark:border-[#333935]'
        }`}
      >
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-semibold text-[#1D211E] dark:text-[#EFECE3]">BPI Personal Loan</p>
            <p className="text-xs text-[#737871] dark:text-[#9BA098]">12 months @ ₱2,840/mo</p>
          </div>
          <span className="font-mono-num text-base font-bold text-[#C86D56]">₱19,200.00</span>
        </div>
        <div className="p-2.5 rounded-xl bg-[#FAF8F2] dark:bg-[#1F2321] text-[11px] text-[#737871] dark:text-[#9BA098]">
          Principal payments reduce debt without double-counting expenses; interest logs separately.
        </div>
      </div>
    </div>
  );
}

function UpcomingPreview({ highlight }: { highlight: boolean }) {
  return (
    <div className="p-5 rounded-2xl bg-white dark:bg-[#252A27] border border-[#E3DFD5] dark:border-[#333935] space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-[#1D211E] dark:text-[#EFECE3]">Upcoming Bills &amp; Planned Payments</p>
        <span className="font-mono-num text-xs font-semibold text-[#C86D56]">₱6,690.00 pending</span>
      </div>
      {[
        { title: 'Meralco Electric Bill', due: 'Due in 3 days', amt: '₱3,950.00', paid: false },
        { title: 'Converge Fiber Internet', due: 'Due in 7 days', amt: '₱1,500.00', paid: false },
        { title: 'Maynilad Water Utility', due: 'Paid via GCash', amt: '₱640.00', paid: true },
      ].map((bill, idx) => (
        <div
          key={bill.title}
          className={`p-3 rounded-xl border flex items-center justify-between gap-3 text-xs ${
            highlight && idx === 0
              ? 'border-[#00A651]/60 bg-emerald-50/40 dark:bg-emerald-950/20'
              : 'border-[#EFECE3] dark:border-[#333935]'
          }`}
        >
          <div className="min-w-0">
            <p className="font-medium text-[#1D211E] dark:text-[#EFECE3] truncate">{bill.title}</p>
            <p className="text-[11px] text-[#737871] dark:text-[#9BA098]">{bill.due}</p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <span className="font-mono-num font-semibold">{bill.amt}</span>
            {bill.paid ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#00A651]">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Paid
              </span>
            ) : (
              <span className="px-2.5 py-1 rounded-lg bg-[#1D211E] dark:bg-[#EFECE3] text-[#FAF8F2] dark:text-[#181B19] text-[11px] font-semibold">
                Mark Paid
              </span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function ReportsPreview({ highlight }: { highlight: boolean }) {
  const categories = [
    { label: 'Food & Dining', amount: '₱10,240.00', share: '35%', width: '78%' },
    { label: 'Utilities & Bills', amount: '₱6,890.00', share: '24%', width: '54%' },
    { label: 'Shopping & Orders', amount: '₱5,450.00', share: '19%', width: '42%' },
    { label: 'Transportation', amount: '₱3,100.00', share: '11%', width: '25%' },
  ];

  return (
    <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
      <div
        className={`md:col-span-5 p-4 rounded-2xl bg-white dark:bg-[#252A27] border space-y-3 ${
          highlight ? 'border-[#00A651]/60 ring-2 ring-[#00A651]/15' : 'border-[#E3DFD5] dark:border-[#333935]'
        }`}
      >
        <p className="text-xs font-semibold text-[#1D211E] dark:text-[#EFECE3]">Month-over-Month Summary</p>
        <div className="space-y-2.5 pt-1">
          <div className="p-3 rounded-xl bg-[#FAF8F2] dark:bg-[#1F2321] flex justify-between items-center text-xs">
            <span className="text-[#737871] dark:text-[#9BA098]">Net Cashflow</span>
            <span className="font-mono-num font-bold text-[#6B8E70]">+₱39,219.50</span>
          </div>
          <div className="p-3 rounded-xl bg-[#FAF8F2] dark:bg-[#1F2321] flex justify-between items-center text-xs">
            <span className="text-[#737871] dark:text-[#9BA098]">Savings vs Last Month</span>
            <span className="font-mono-num font-bold text-[#00A651]">+14.2%</span>
          </div>
        </div>
      </div>

      <div className="md:col-span-7 p-4 rounded-2xl bg-white dark:bg-[#252A27] border border-[#E3DFD5] dark:border-[#333935] space-y-3">
        <p className="text-xs font-semibold text-[#1D211E] dark:text-[#EFECE3]">Expense Breakdown</p>
        <div className="space-y-2.5">
          {categories.map((cat) => (
            <div key={cat.label} className="space-y-1 text-xs">
              <div className="flex justify-between">
                <span className="font-medium text-[#1D211E] dark:text-[#EFECE3]">{cat.label}</span>
                <span className="font-mono-num text-[#737871] dark:text-[#9BA098]">
                  {cat.amount} ({cat.share})
                </span>
              </div>
              <div className="h-2 rounded-full bg-[#EFECE3] dark:bg-[#1F2321] overflow-hidden">
                <div className="h-full rounded-full bg-[#6C7462] dark:bg-[#949B88]" style={{ width: cat.width }} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

import { useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  Calculator,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  CloudOff,
  Eye,
  EyeOff,
  LayoutDashboard,
  ListOrdered,
  Loader2,
  LogOut,
  Menu,
  Moon,
  MoreHorizontal,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Settings,
  Sun,
  UserCircle2,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useFinance } from '../context/FinanceContext';
import { formatDateDisplay } from '../lib/financeMath';
import type { TransactionType } from '../types/finance';
import { ConfirmModal } from './ConfirmModal';
import { KwartaKoBrand } from './KwartaKoBrand';
import { PWAInstallControl } from './PWAInstallControl';
import { PWAUpdateBanner } from './PWAUpdateBanner';

export type NavSection =
  | 'dashboard'
  | 'income'
  | 'expenses'
  | 'future-expenses'
  | 'transactions'
  | 'calendar'
  | 'accounts'
  | 'deliveries'
  | 'reports'
  | 'settings';

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'income', label: 'Income', icon: ArrowDownLeft },
  { id: 'expenses', label: 'Expenses', icon: ArrowUpRight },
  { id: 'future-expenses', label: 'Future Expenses', icon: CalendarClock },
  { id: 'transactions', label: 'Transactions', icon: ListOrdered },
  { id: 'calendar', label: 'Calendar', icon: CalendarDays },
  { id: 'accounts', label: 'Accounts & Financing', icon: Wallet },
  { id: 'deliveries', label: 'Purchases & Deliveries', icon: Package },
  { id: 'reports', label: 'Reports & Budget', icon: BarChart3 },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const SECTION_TITLES: Record<NavSection, string> = {
  dashboard: 'Dashboard',
  income: 'Income Tracker',
  expenses: 'Expense Tracker',
  'future-expenses': 'Future Expenses',
  transactions: 'Transaction History',
  calendar: 'Expense Calendar',
  accounts: 'Accounts & Financing',
  deliveries: 'Purchases & Deliveries',
  reports: 'Reports & Budget',
  settings: 'Settings',
};

const MOBILE_SECTION_TITLES: Record<NavSection, string> = {
  dashboard: 'Dashboard',
  income: 'Income',
  expenses: 'Expenses',
  'future-expenses': 'Future Bills',
  transactions: 'History',
  calendar: 'Calendar',
  accounts: 'Accounts',
  deliveries: 'Purchases',
  reports: 'Reports',
  settings: 'Settings',
};

const MORE_SHEET_ITEMS: Array<{ id: NavSection; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'income', label: 'Income', icon: ArrowDownLeft },
  { id: 'expenses', label: 'Expenses', icon: ArrowUpRight },
  { id: 'future-expenses', label: 'Future Expenses', icon: CalendarClock },
  { id: 'deliveries', label: 'Purchases & Deliveries', icon: Package },
  { id: 'reports', label: 'Reports & Budget', icon: BarChart3 },
  { id: 'settings', label: 'Settings', icon: Settings },
];

interface LayoutProps {
  activeSection: NavSection;
  onNavigate: (section: NavSection) => void;
  onOpenQuickAdd: (initialType?: TransactionType | 'transfer') => void;
  onOpenConflicts: () => void;
  onOpenMigration: () => void;
  children: ReactNode;
}

export function Layout({
  activeSection,
  onNavigate,
  onOpenQuickAdd,
  onOpenConflicts,
  onOpenMigration,
  children,
}: LayoutProps) {
  const { user, logout } = useAuth();
  const {
    preferences,
    toggleTheme,
    setTheme,
    todayIso,
    deliveries,
    futureExpenses,
    calcMode,
    setCalcMode,
    syncStatus,
    syncError,
    pendingCount,
    conflicts,
    legacyLocalData,
    retryPendingSync,
    discardPendingSyncAndReload,
    hideAmounts,
    toggleHideAmounts,
    sidebarCollapsed,
    setSidebarCollapsed,
  } = useFinance();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [logoutGuardOpen, setLogoutGuardOpen] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);

  const activeDeliveriesCount = deliveries.filter(
    (d) => d.status !== 'Delivered' && d.status !== 'Cancelled'
  ).length;
  const pendingFutureCount = futureExpenses.filter((f) => f.status === 'Pending').length;

  const handleToggleCalc = () => {
    setCalcMode(calcMode === 'expanded' ? 'minimized' : 'expanded');
  };

  const handleNavClick = (section: NavSection) => {
    onNavigate(section);
    setMobileOpen(false);
    setMoreSheetOpen(false);
  };

  const handleSignOutClick = async () => {
    setMoreSheetOpen(false);
    if (pendingCount > 0 || conflicts.length > 0) {
      setLogoutGuardOpen(true);
      return;
    }
    setLogoutBusy(true);
    try {
      await logout();
    } finally {
      setLogoutBusy(false);
    }
  };

  const renderSyncBadge = (compactMobile = false) => {
    if (syncStatus === 'loading') {
      return (
        <span
          data-testid="sync-status"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#85877F] dark:text-[#AAAFA5] whitespace-nowrap shrink-0"
        >
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          <span className={compactMobile ? 'hidden sm:inline' : ''}>Loading</span>
        </span>
      );
    }
    if (syncStatus === 'saving') {
      return (
        <span
          data-testid="sync-status"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#858B7A] dark:text-[#A6AD98] whitespace-nowrap shrink-0"
        >
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          <span className={compactMobile ? 'hidden sm:inline' : ''}>Syncing</span>
        </span>
      );
    }
    if (syncStatus === 'offline_pending') {
      return (
        <button
          type="button"
          data-testid="sync-status"
          onClick={() => retryPendingSync()}
          title={syncError ?? 'Click to retry syncing pending changes'}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline whitespace-nowrap shrink-0"
        >
          <CloudOff className="w-3.5 h-3.5" />
          <span>
            {compactMobile
              ? `Pending (${pendingCount > 0 ? pendingCount : 1})`
              : `Offline · ${pendingCount > 0 ? pendingCount : 1} pending`}
          </span>
        </button>
      );
    }
    if (syncStatus === 'failed') {
      return (
        <button
          type="button"
          data-testid="sync-status"
          onClick={() => (conflicts.length > 0 ? onOpenConflicts() : retryPendingSync())}
          title={syncError ?? 'Synchronization failed'}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 hover:underline whitespace-nowrap shrink-0"
        >
          <AlertTriangle className="w-3.5 h-3.5" />
          <span>Sync failed</span>
        </button>
      );
    }
    return (
      <span
        data-testid="sync-status"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6B8E70] whitespace-nowrap shrink-0"
      >
        <CheckCircle2 className="w-3.5 h-3.5" />
        <span className={compactMobile ? 'hidden sm:inline' : ''}>Synced</span>
      </span>
    );
  };

  // Reusable Sidebar Content
  const renderSidebarContent = (isCollapsed = false) => (
    <div className="flex flex-col h-full bg-[#FAF8F2] dark:bg-[#252A27]">
      {/* Brand Header */}
      <div className={`py-4 border-b border-[#E0DBD0] dark:border-[#3A403B] flex items-center justify-between gap-2 ${
        isCollapsed ? 'px-3 justify-center' : 'px-5'
      }`}>
        <a
          href="#dashboard"
          onClick={(e) => {
            e.preventDefault();
            handleNavClick('dashboard');
          }}
          className="flex items-center gap-2"
          title="KwartaKo"
        >
          <KwartaKoBrand />
        </a>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 rounded-lg text-[#85877F] hover:bg-[#ECE8DE] dark:hover:bg-[#202321]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* User Workspace Profile */}
      {user && !isCollapsed && (
        <div className="px-4 py-3 border-b border-[#E0DBD0] dark:border-[#3A403B]">
          <p className="text-[11px] font-medium text-[#85877F] dark:text-[#AAAFA5]">Workspace Profile</p>
          <div className="mt-1 flex items-center gap-2 min-w-0">
            <UserCircle2 className="w-4 h-4 text-[#858B7A] shrink-0" />
            <span
              data-testid="tracker-owner-name"
              className="text-sm font-semibold text-[#343A35] dark:text-[#E9E6DC] truncate"
            >
              {user.trackerOwnerName}
            </span>
          </div>
        </div>
      )}

      {/* Navigation Items */}
      <nav aria-label="Primary Navigation" className="flex-1 px-2.5 py-4 space-y-1.5 overflow-y-auto overflow-x-hidden">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          const count =
            item.id === 'deliveries'
              ? activeDeliveriesCount
              : item.id === 'future-expenses'
                ? pendingFutureCount
                : 0;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              title={item.label}
              className={`w-full flex items-center min-h-[42px] rounded-xl text-sm font-semibold transition-all relative ${
                isCollapsed ? 'justify-center p-2.5' : 'justify-between px-3.5 py-2.5 gap-2.5'
              } ${
                active
                  ? 'bg-[#343A35] text-[#FAF8F2] dark:bg-[#E9E6DC] dark:text-[#202321] shadow-xs'
                  : 'text-[#85877F] dark:text-[#AAAFA5] hover:bg-[#ECE8DE] dark:hover:bg-[#343A35]/60 hover:text-[#343A35] dark:hover:text-[#E9E6DC]'
              }`}
            >
              <span className={`flex items-center min-w-0 ${isCollapsed ? 'justify-center' : 'gap-3'}`}>
                <Icon className="w-4 h-4 shrink-0" />
                {!isCollapsed && <span className="truncate">{item.label}</span>}
              </span>
              {count > 0 && (
                isCollapsed ? (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#C86D56]" />
                ) : (
                  <span
                    className={`text-xs font-mono-num px-1.5 py-0.5 rounded-md ${
                      active
                        ? 'bg-[#FAF8F2]/20 text-[#FAF8F2] dark:bg-[#202321]/20 dark:text-[#202321]'
                        : 'bg-[#ECE8DE] dark:bg-[#343A35] text-[#85877F] dark:text-[#AAAFA5]'
                    }`}
                  >
                    {count}
                  </span>
                )
              )}
            </button>
          );
        })}
      </nav>

      {/* Collapse / Expand Toggle & Sidebar Footer */}
      <div className={`py-4 border-t border-[#E0DBD0] dark:border-[#3A403B] space-y-2.5 text-xs ${
        isCollapsed ? 'px-2' : 'px-4'
      }`}>
        {/* Toggle Collapse Button on Desktop (Icon-only compact) */}
        <button
          type="button"
          onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
          title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="hidden lg:flex w-10 h-10 mx-auto items-center justify-center rounded-xl text-[#85877F] dark:text-[#AAAFA5] hover:bg-[#ECE8DE] dark:hover:bg-[#343A35] transition-colors"
        >
          {isCollapsed ? (
            <PanelLeftOpen className="w-4 h-4 shrink-0" />
          ) : (
            <PanelLeftClose className="w-4 h-4 shrink-0" />
          )}
        </button>

        {!isCollapsed && (
          <>
            <PWAInstallControl variant="sidebar" />
            <div className="flex items-center justify-between text-[#85877F] dark:text-[#AAAFA5]">
              <span>Manila Time</span>
              <span className="font-mono-num font-medium text-[#343A35] dark:text-[#E9E6DC]">
                {formatDateDisplay(todayIso)}
              </span>
            </div>
            <div className="flex items-center justify-between text-[#85877F] dark:text-[#AAAFA5]">
              <span>Currency</span>
              <span className="font-mono-num font-medium text-[#343A35] dark:text-[#E9E6DC]">PHP (₱)</span>
            </div>
          </>
        )}

        <button
          type="button"
          onClick={handleSignOutClick}
          disabled={logoutBusy}
          title="Sign out"
          className={`w-full min-h-[42px] inline-flex items-center justify-center gap-2 p-2 rounded-xl border border-[#E0DBD0] dark:border-[#3A403B] text-[#85877F] dark:text-[#AAAFA5] hover:bg-[#ECE8DE] dark:hover:bg-[#343A35] font-medium transition-colors whitespace-nowrap ${
            isCollapsed ? 'px-2' : 'px-3'
          }`}
        >
          <LogOut className="w-3.5 h-3.5 shrink-0" />
          {!isCollapsed && <span>{logoutBusy ? 'Signing out...' : 'Sign Out'}</span>}
        </button>
      </div>
    </div>
  );

  const isMoreSectionActive = MORE_SHEET_ITEMS.some((m) => m.id === activeSection);

  return (
    <div className="min-h-screen flex bg-[#F3F0E8] dark:bg-[#202321] text-[#343A35] dark:text-[#E9E6DC]">
      {/* Desktop Sidebar (Collapsible) */}
      <aside
        className={`hidden lg:flex lg:shrink-0 lg:flex-col border-r border-[#E0DBD0] dark:border-[#3A403B] transition-all duration-200 ${
          sidebarCollapsed ? 'lg:w-20' : 'lg:w-64'
        }`}
      >
        {renderSidebarContent(sidebarCollapsed)}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[82vw] border-r border-[#E0DBD0] dark:border-[#3A403B] flex flex-col">
            {renderSidebarContent(false)}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 bg-[#FAF8F2]/95 dark:bg-[#252A27]/95 backdrop-blur-md border-b border-[#E0DBD0] dark:border-[#3A403B] px-3 sm:px-6 py-2.5 sm:py-3.5 flex items-center justify-between gap-2 sm:gap-3 pt-[max(0.625rem,env(safe-area-inset-top))]">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-[#E0DBD0] dark:border-[#3A403B] text-[#343A35] dark:text-[#E9E6DC] shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0 flex items-center gap-2 sm:gap-3">
              <h1 className="font-display text-base sm:text-xl font-bold text-[#343A35] dark:text-[#E9E6DC] truncate">
                <span className="sm:hidden">{MOBILE_SECTION_TITLES[activeSection]}</span>
                <span className="hidden sm:inline">{SECTION_TITLES[activeSection]}</span>
              </h1>
              <div className="flex items-center sm:pl-3 sm:border-l sm:border-[#E0DBD0] sm:dark:border-[#3A403B]">
                {renderSyncBadge(true)}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div className="hidden md:block">
              <PWAInstallControl variant="compact" />
            </div>

            {/* Global Privacy Toggle (Eye / EyeOff) */}
            <button
              type="button"
              onClick={() => toggleHideAmounts()}
              title={hideAmounts ? 'Show financial amounts' : 'Mask financial amounts (Privacy Mode)'}
              aria-label={hideAmounts ? 'Show amounts' : 'Hide amounts'}
              className={`min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border transition-all ${
                hideAmounts
                  ? 'border-amber-400 bg-amber-500/10 text-amber-600 dark:text-amber-400'
                  : 'btn-tactile-secondary px-0 sm:px-3'
              }`}
            >
              {hideAmounts ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>

            {/* Calculator Toggle */}
            <button
              type="button"
              onClick={handleToggleCalc}
              aria-label="Open floating calculator"
              className="btn-tactile-secondary min-w-[44px] min-h-[44px] px-0 sm:px-3.5 text-xs"
            >
              <Calculator className="w-4 h-4" />
              <span className="hidden sm:inline">Calculator</span>
            </button>

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={() => {
                const next = preferences.theme === 'light' ? 'dark' : preferences.theme === 'dark' ? 'black' : 'light';
                setTheme(next);
              }}
              title={`Theme: ${preferences.theme}. Click to switch.`}
              aria-label="Toggle theme"
              className="btn-tactile-secondary min-w-[44px] min-h-[44px] px-0 sm:px-3.5 text-xs"
            >
              {preferences.theme === 'light' ? (
                <>
                  <Sun className="w-4 h-4 text-amber-500" />
                  <span className="hidden md:inline">Light</span>
                </>
              ) : preferences.theme === 'dark' ? (
                <>
                  <Moon className="w-4 h-4 text-[#A6AD98]" />
                  <span className="hidden md:inline">Dark</span>
                </>
              ) : (
                <>
                  <Moon className="w-4 h-4 text-emerald-400" />
                  <span className="hidden md:inline">AMOLED</span>
                </>
              )}
            </button>

            {/* Quick Add Button */}
            <button
              type="button"
              onClick={() => onOpenQuickAdd('expense')}
              aria-label="Quick Add entry"
              className="btn-tactile-primary min-w-[44px] min-h-[44px] px-3 sm:px-4 text-xs whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span className="hidden sm:inline">Quick Add</span>
            </button>
          </div>
        </header>

        {/* Actionable Sync Error / Conflict / Local Migration Banners */}
        {(conflicts.length > 0 || (syncStatus === 'failed' && syncError) || legacyLocalData) && (
          <div className="px-4 sm:px-6 pt-4 space-y-2">
            {conflicts.length > 0 && (
              <div
                role="alert"
                className="rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs"
              >
                <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">
                      {conflicts.length} synchronization {conflicts.length === 1 ? 'conflict' : 'conflicts'} detected
                    </p>
                    <p className="opacity-90 mt-0.5">
                      Another active device modified records while you were working. Review changes before saving.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onOpenConflicts}
                  className="btn-tactile-primary text-xs self-start sm:self-center"
                >
                  Resolve Conflicts
                </button>
              </div>
            )}

            {syncStatus === 'failed' && syncError && conflicts.length === 0 && (
              <div
                role="alert"
                className="rounded-2xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs"
              >
                <p className="text-xs text-rose-800 dark:text-rose-200">{syncError}</p>
                <button
                  type="button"
                  onClick={() => retryPendingSync()}
                  className="btn-tactile-secondary text-xs self-start sm:self-center"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry Sync</span>
                </button>
              </div>
            )}

            {legacyLocalData && (
              <div
                role="status"
                className="rounded-2xl border border-[#E0DBD0] dark:border-[#3A403B] bg-[#FAF8F2] dark:bg-[#252A27] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs"
              >
                <div className="text-xs text-[#343A35] dark:text-[#E9E6DC]">
                  <p className="font-semibold">
                    Local browser data found ({legacyLocalData.transactions.length} transactions,{' '}
                    {legacyLocalData.futureExpenses.length} future expenses, {legacyLocalData.deliveries.length}{' '}
                    purchases)
                  </p>
                  <p className="opacity-80 mt-0.5">
                    Review and confirm whether these local records belong to {user?.trackerOwnerName} before importing.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenMigration}
                  className="btn-tactile-primary text-xs self-start sm:self-center"
                >
                  Review &amp; Migrate
                </button>
              </div>
            )}
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 pb-24 lg:pb-6 max-w-7xl w-full mx-auto">{children}</main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile Navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-[#FAF8F2]/95 dark:bg-[#252A27]/95 backdrop-blur-md border-t border-[#E0DBD0] dark:border-[#3A403B] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5">
          {[
            { id: 'dashboard' as const, label: 'Home', icon: LayoutDashboard },
            { id: 'transactions' as const, label: 'History', icon: ListOrdered },
            { id: 'calendar' as const, label: 'Calendar', icon: CalendarDays },
            { id: 'accounts' as const, label: 'Accounts', icon: Wallet },
          ].map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`min-h-[54px] flex flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-semibold ${
                  active ? 'text-[#343A35] dark:text-[#E9E6DC]' : 'text-[#85877F] dark:text-[#AAAFA5]'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="truncate max-w-full">{item.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreSheetOpen((v) => !v)}
            aria-expanded={moreSheetOpen}
            className={`min-h-[54px] flex flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-semibold ${
              moreSheetOpen || isMoreSectionActive ? 'text-[#343A35] dark:text-[#E9E6DC]' : 'text-[#85877F] dark:text-[#AAAFA5]'
            }`}
          >
            <MoreHorizontal className="w-5 h-5" />
            <span>More</span>
          </button>
        </div>
      </nav>

      {/* Mobile More Bottom Sheet */}
      {moreSheetOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex flex-col justify-end">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            onClick={() => setMoreSheetOpen(false)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="More navigation options"
            className="relative z-10 rounded-t-3xl bg-[#FAF8F2] dark:bg-[#252A27] border-t border-[#E0DBD0] dark:border-[#3A403B] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] space-y-4 max-h-[80vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[#E0DBD0] dark:border-[#3A403B]">
              <span className="font-display text-sm font-semibold text-[#343A35] dark:text-[#E9E6DC]">
                More Sections
              </span>
              <button
                type="button"
                onClick={() => setMoreSheetOpen(false)}
                aria-label="Close menu"
                className="p-2 rounded-xl text-[#85877F] hover:bg-[#ECE8DE] dark:hover:bg-[#202321]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {MORE_SHEET_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    className={`min-h-[48px] flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-left text-xs font-semibold transition-all ${
                      active
                        ? 'border-[#343A35] bg-[#343A35] text-[#FAF8F2] dark:border-[#E9E6DC] dark:bg-[#E9E6DC] dark:text-[#202321]'
                        : 'border-[#E0DBD0] dark:border-[#3A403B] text-[#343A35] dark:text-[#E9E6DC] hover:bg-[#ECE8DE] dark:hover:bg-[#202321]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="pt-2 border-t border-[#E0DBD0] dark:border-[#3A403B] space-y-2.5">
              <PWAInstallControl variant="sidebar" />
              <button
                type="button"
                onClick={handleSignOutClick}
                disabled={logoutBusy}
                className="btn-tactile-secondary w-full min-h-[44px] text-xs"
              >
                <LogOut className="w-4 h-4" />
                <span>{logoutBusy ? 'Signing out...' : 'Sign Out'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <PWAUpdateBanner />

      <ConfirmModal
        isOpen={logoutGuardOpen}
        title="Unsynchronized Changes Pending"
        message={`You have ${pendingCount} offline queued ${pendingCount === 1 ? 'change' : 'changes'}${conflicts.length > 0 ? ` and ${conflicts.length} unresolved conflict(s)` : ''} for ${user?.trackerOwnerName ?? 'this workspace'}. What would you like to do before returning to the landing page?`}
        onClose={() => setLogoutGuardOpen(false)}
        actions={[
          {
            label: 'Cancel',
            variant: 'secondary',
            onClick: () => setLogoutGuardOpen(false),
          },
          {
            label: 'Retry Sync & Return',
            variant: 'primary',
            onClick: async () => {
              const ok = await retryPendingSync();
              if (ok) {
                setLogoutGuardOpen(false);
                await logout();
              }
            },
          },
          {
            label: 'Keep Pending & Return',
            variant: 'secondary',
            onClick: async () => {
              setLogoutGuardOpen(false);
              await logout();
            },
          },
          {
            label: 'Discard Pending & Return',
            variant: 'danger',
            onClick: async () => {
              await discardPendingSyncAndReload();
              setLogoutGuardOpen(false);
              await logout();
            },
          },
        ]}
      />
    </div>
  );
}

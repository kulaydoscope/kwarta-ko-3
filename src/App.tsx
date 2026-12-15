import { useState } from 'react';
import { AccountsAndFinancingView } from './components/AccountsAndFinancingView';
import { CalendarView } from './components/CalendarView';
import { ConflictModal } from './components/ConflictModal';
import { DashboardView } from './components/DashboardView';
import { DeliveriesView } from './components/DeliveriesView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FloatingCalculator } from './components/FloatingCalculator';
import { FutureExpensesView } from './components/FutureExpensesView';
import { ExpensesView, IncomeView } from './components/IncomeAndExpensesViews';
import { LandingPage } from './components/LandingPage';
import { Layout, type NavSection } from './components/Layout';
import { MigrationModal } from './components/MigrationModal';
import { QuickAddModal } from './components/QuickAddModal';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import { TransactionsView } from './components/TransactionsView';
import { AuthProvider, useAuth } from './context/AuthContext';
import { FinanceProvider, useFinance } from './context/FinanceContext';
import type { LegacyLocalBundle, TransactionRecord, TransactionType } from './types/finance';

const SECTION_LABELS: Record<NavSection, string> = {
  dashboard: 'Dashboard',
  income: 'Income',
  expenses: 'Expenses',
  'future-expenses': 'Future Expenses',
  transactions: 'Transactions',
  calendar: 'Calendar',
  accounts: 'Accounts & Loans',
  deliveries: 'Orders & Deliveries',
  reports: 'Reports & Budget',
  settings: 'Settings',
};

const FALLBACK_NAV_SECTIONS: NavSection[] = [
  'dashboard',
  'transactions',
  'accounts',
  'future-expenses',
  'reports',
  'settings',
];

function KwartaKoShell() {
  const { status } = useAuth();
  const { isLoading, legacyLocalData, transactions, reloadFromCloud } = useFinance();

  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [sectionRetryCount, setSectionRetryCount] = useState(0);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddType, setQuickAddType] = useState<TransactionType | 'transfer'>('expense');
  const [quickAddDate, setQuickAddDate] = useState<string | undefined>(undefined);
  const [editingTx, setEditingTx] = useState<TransactionRecord | null>(null);
  const [editingFutureId, setEditingFutureId] = useState<string | null>(null);
  const [conflictsOpen, setConflictsOpen] = useState(false);
  const [migrationSource, setMigrationSource] = useState<LegacyLocalBundle | null>(null);

  if (status === 'loading') {
    return (
      <div className="min-h-screen bg-[#F5F3EC] dark:bg-[#181B19] flex items-center justify-center p-6">
        <div className="text-sm font-medium text-[#5A625D] dark:text-[#A3ABA5]" aria-busy="true">
          Loading KwartaKo...
        </div>
      </div>
    );
  }

  if (status === 'unauthenticated') {
    return (
      <ErrorBoundary title="Unable to display landing screen" fullScreen>
        <LandingPage />
      </ErrorBoundary>
    );
  }

  const openQuickAdd = (initialType: TransactionType | 'transfer' = 'expense', initialDate?: string) => {
    setEditingTx(null);
    setQuickAddType(initialType);
    setQuickAddDate(initialDate);
    setQuickAddOpen(true);
  };

  const openEditTx = (tx: TransactionRecord) => {
    setEditingTx(tx);
    setQuickAddType(tx.type);
    setQuickAddDate(undefined);
    setQuickAddOpen(true);
  };

  const handleViewLinkedExpense = (txId: string) => {
    const match = transactions.find((t) => t.id === txId);
    if (match) {
      openEditTx(match);
    } else {
      setActiveSection('transactions');
    }
  };

  const sectionNavActions = FALLBACK_NAV_SECTIONS.filter((sec) => sec !== activeSection).map((sec) => ({
    label: SECTION_LABELS[sec],
    onClick: () => setActiveSection(sec),
  }));

  return (
    <ErrorBoundary
      title="Workspace layout encountered an error"
      fullScreen
      onRetry={() => {
        setActiveSection('dashboard');
        reloadFromCloud().catch(() => {});
      }}
    >
      <Layout
        activeSection={activeSection}
        onNavigate={setActiveSection}
        onOpenQuickAdd={(t) => openQuickAdd(t)}
        onOpenConflicts={() => setConflictsOpen(true)}
        onOpenMigration={() => setMigrationSource(legacyLocalData)}
      >
        {isLoading ? (
          <div className="space-y-4 py-4" aria-busy="true" aria-label="Loading financial records">
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
              {[1, 2, 3, 4, 5].map((i) => (
                <div
                  key={i}
                  className="h-28 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse"
                />
              ))}
            </div>
            <div className="h-64 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
          </div>
        ) : (
          <ErrorBoundary
            sectionName={SECTION_LABELS[activeSection]}
            resetKey={`${activeSection}:${sectionRetryCount}`}
            onRetry={() => {
              setSectionRetryCount((c) => c + 1);
              reloadFromCloud().catch(() => {});
            }}
            navigationActions={sectionNavActions}
          >
            {activeSection === 'dashboard' && (
              <DashboardView
                onNavigate={setActiveSection}
                onOpenQuickAdd={(t) => openQuickAdd(t)}
                onEditFutureExpense={(id) => {
                  setEditingFutureId(id);
                  setActiveSection('future-expenses');
                }}
              />
            )}
            {activeSection === 'income' && (
              <IncomeView
                onEditTransaction={openEditTx}
                onNavigateAccounts={() => setActiveSection('accounts')}
              />
            )}
            {activeSection === 'expenses' && (
              <ExpensesView
                onEditTransaction={openEditTx}
                onNavigateAccounts={() => setActiveSection('accounts')}
              />
            )}
            {activeSection === 'future-expenses' && (
              <FutureExpensesView
                initialEditingId={editingFutureId}
                onClearInitialEditing={() => setEditingFutureId(null)}
              />
            )}
            {activeSection === 'transactions' && (
              <TransactionsView
                onEditTransaction={openEditTx}
                onNavigateAccounts={() => setActiveSection('accounts')}
              />
            )}
            {activeSection === 'calendar' && (
              <CalendarView onOpenQuickAdd={openQuickAdd} onNavigate={setActiveSection} />
            )}
            {activeSection === 'accounts' && <AccountsAndFinancingView />}
            {activeSection === 'deliveries' && (
              <DeliveriesView onViewLinkedExpense={handleViewLinkedExpense} />
            )}
            {activeSection === 'reports' && <ReportsView />}
            {activeSection === 'settings' && (
              <SettingsView onOpenMigrationWithBundle={(bundle) => setMigrationSource(bundle)} />
            )}
          </ErrorBoundary>
        )}

        <ErrorBoundary
          sectionName="Quick Add Form"
          resetKey={quickAddOpen ? 'open' : 'closed'}
          onRetry={() => setQuickAddOpen(false)}
        >
          <QuickAddModal
            isOpen={quickAddOpen}
            initialType={quickAddType}
            initialDate={quickAddDate}
            editingTransaction={editingTx}
            onClose={() => {
              setQuickAddOpen(false);
              setEditingTx(null);
              setQuickAddDate(undefined);
            }}
          />
        </ErrorBoundary>

        <ErrorBoundary
          sectionName="Conflict Resolution"
          resetKey={conflictsOpen ? 'open' : 'closed'}
          onRetry={() => setConflictsOpen(false)}
        >
          <ConflictModal isOpen={conflictsOpen} onClose={() => setConflictsOpen(false)} />
        </ErrorBoundary>

        <ErrorBoundary
          sectionName="Migration Wizard"
          resetKey={migrationSource ? 'open' : 'closed'}
          onRetry={() => setMigrationSource(null)}
        >
          <MigrationModal
            isOpen={migrationSource !== null}
            sourceBundle={migrationSource}
            onClose={() => setMigrationSource(null)}
          />
        </ErrorBoundary>

        <ErrorBoundary minimal>
          <FloatingCalculator />
        </ErrorBoundary>
      </Layout>
    </ErrorBoundary>
  );
}

export default function App() {
  return (
    <ErrorBoundary title="KwartaKo encountered an initialization error" fullScreen>
      <AuthProvider>
        <FinanceProvider>
          <KwartaKoShell />
        </FinanceProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}

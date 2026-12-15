import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  Archive,
  Bell,
  BellRing,
  CheckCircle2,
  Cloud,
  Download,
  Eye,
  EyeOff,
  Loader2,
  LogOut,
  Pencil,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Store,
  Trash2,
  Upload,
  UserCog,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useFinance } from '../context/FinanceContext';
import {
  CATEGORY_ICON_MAP,
  SELECTABLE_CATEGORY_ICONS,
  SUBTLE_CATEGORY_COLORS,
  getCategoryVisual,
} from '../lib/categoryIcons';
import {
  deliveriesToCsv,
  futureExpensesToCsv,
  parseBackupJson,
  transactionsToCsv,
} from '../lib/financeMath';
import { validateTrackerOwnerName } from '../lib/validation';
import type { CategoryRecord, LegacyLocalBundle, ThemeMode, TransactionType } from '../types/finance';
import { CategoryBadge } from './CategoryBadge';
import { PWAInstallControl } from './PWAInstallControl';

interface SettingsViewProps {
  onOpenMigrationWithBundle: (bundle: LegacyLocalBundle) => void;
}

function downloadFile(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function SettingsView({ onOpenMigrationWithBundle }: SettingsViewProps) {
  const { user, firebaseEmail, logout, updateTrackerOwnerName } = useAuth();
  const {
    transactions,
    futureExpenses,
    deliveries,
    categories,
    platforms,
    preferences,
    legacyLocalData,
    syncStatus,
    syncError,
    pendingCount,
    lastSyncedAt,
    retryPendingSync,
    reloadFromCloud,
    setTheme,
    addCustomCategory,
    updateCategory,
    deleteCustomCategory,
    addPlatform,
    deletePlatform,
    refreshLegacyLocalData,
    hideAmounts,
    toggleHideAmounts,
    setNotificationsEnabled,
  } = useFinance();

  // Notification state
  const [notificationPermission, setNotificationPermission] = useState<'default' | 'granted' | 'denied' | 'unsupported'>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission;
  });
  const [notificationMsg, setNotificationMsg] = useState<string | null>(null);
  const [privacyMsg, setPrivacyMsg] = useState<string | null>(null);

  const handleRequestNotificationPermission = async () => {
    if (!('Notification' in window)) {
      setNotificationPermission('unsupported');
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setNotificationPermission(result);
      if (result === 'granted') {
        await setNotificationsEnabled(true);
        setNotificationMsg('Notifications enabled! You will receive due-date and purchase reminders.');
      } else if (result === 'denied') {
        setNotificationMsg('Notifications were blocked. Please enable them in your browser site permissions to receive reminders.');
      }
    } catch {
      setNotificationMsg('Could not request notification permissions.');
    }
  };

  const handleSendTestNotification = () => {
    if (!('Notification' in window) || Notification.permission !== 'granted') {
      setNotificationMsg('Please grant browser notification permission first.');
      return;
    }
    try {
      new Notification('KwartaKo Reminder', {
        body: 'This is a test notification from KwartaKo. Your payment and purchase reminders are active!',
        icon: '/icon.svg',
      });
      setNotificationMsg('Test notification dispatched to your browser.');
    } catch {
      setNotificationMsg('Unable to dispatch test notification.');
    }
  };

  const [ownerNameInput, setOwnerNameInput] = useState(user?.trackerOwnerName ?? '');
  const [ownerMsg, setOwnerMsg] = useState<string | null>(null);
  const [ownerErr, setOwnerErr] = useState<string | null>(null);

  useEffect(() => {
    if (user?.trackerOwnerName) {
      setOwnerNameInput(user.trackerOwnerName);
    }
  }, [user?.trackerOwnerName]);

  // Categories
  const [catName, setCatName] = useState('');
  const [catType, setCatType] = useState<TransactionType>('expense');
  const [catIcon, setCatIcon] = useState('tag');
  const [catColor, setCatColor] = useState<string>(SUBTLE_CATEGORY_COLORS[0]);
  const [catErr, setCatErr] = useState<string | null>(null);
  const [editingCat, setEditingCat] = useState<CategoryRecord | null>(null);
  const [editCatName, setEditCatName] = useState('');
  const [editCatIcon, setEditCatIcon] = useState('tag');
  const [editCatColor, setEditCatColor] = useState<string>(SUBTLE_CATEGORY_COLORS[0]);
  const [editCatErr, setEditCatErr] = useState<string | null>(null);

  // Shopping Platforms
  const [platName, setPlatName] = useState('');
  const [platErr, setPlatErr] = useState<string | null>(null);

  // Backup / Export
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [backupErr, setBackupErr] = useState<string | null>(null);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);
  const [syncChecking, setSyncChecking] = useState(false);

  const handleManualSyncNow = async () => {
    setSyncChecking(true);
    try {
      if (pendingCount > 0) {
        await retryPendingSync();
      } else {
        await reloadFromCloud();
      }
    } finally {
      setSyncChecking(false);
    }
  };

  const handleSaveOwnerName = async (e: FormEvent) => {
    e.preventDefault();
    setOwnerErr(null);
    setOwnerMsg(null);
    const check = validateTrackerOwnerName(ownerNameInput);
    if (!check.valid) {
      setOwnerErr(check.error ?? 'Invalid display name.');
      return;
    }
    try {
      await updateTrackerOwnerName(check.trimmed);
      setOwnerMsg('Display name updated.');
    } catch (err) {
      setOwnerErr(err instanceof Error ? err.message : 'Unable to update display name.');
    }
  };

  const handleAddCategory = async (e: FormEvent) => {
    e.preventDefault();
    setCatErr(null);
    const res = await addCustomCategory(catName, catType, { icon: catIcon, color: catColor });
    if (!res.ok) {
      setCatErr(res.error ?? 'Failed to add category.');
      return;
    }
    setCatName('');
  };

  const openEditCategory = (cat: CategoryRecord) => {
    const vis = getCategoryVisual(cat.name, categories);
    setEditingCat(cat);
    setEditCatName(cat.name);
    setEditCatIcon(cat.icon || vis.iconKey);
    setEditCatColor(cat.color || vis.color);
    setEditCatErr(null);
  };

  const handleSaveCategoryEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingCat) return;
    setEditCatErr(null);
    const res = await updateCategory(editingCat.id, {
      name: editCatName.trim(),
      icon: editCatIcon,
      color: editCatColor,
    });
    if (!res.ok) {
      setEditCatErr(res.error ?? 'Unable to update category.');
      return;
    }
    setEditingCat(null);
  };

  const handleAddPlatform = async (e: FormEvent) => {
    e.preventDefault();
    setPlatErr(null);
    const res = await addPlatform(platName);
    if (!res.ok) {
      setPlatErr(res.error ?? 'Failed to add platform.');
      return;
    }
    setPlatName('');
  };

  const handleExportJson = () => {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      transactions,
      deliveries,
      futureExpenses,
      categories,
      preferences: {
        theme: preferences.theme,
        monthlyBudgetCentavos: preferences.monthlyBudgetCentavos,
      },
    };
    downloadFile(JSON.stringify(payload, null, 2), 'kwartako-backup.json', 'application/json');
    setBackupMsg('Full JSON backup downloaded.');
  };

  const handleFileImport = async (e: ChangeEvent<HTMLInputElement>) => {
    setBackupErr(null);
    setBackupMsg(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseBackupJson(text);
      onOpenMigrationWithBundle(parsed);
    } catch (err) {
      setBackupErr(err instanceof Error ? err.message : 'Invalid JSON backup file.');
    }
  };

  return (
    <div className="space-y-6">
      <PWAInstallControl variant="card" />

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <UserCog className="w-4 h-4 text-[#00A651]" />
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Your Profile
            </h2>
          </div>
          <button
            type="button"
            onClick={() => logout()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[44px]"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Update the display name shown across your KwartaKo dashboard.
          {firebaseEmail ? ` Signed in as ${firebaseEmail}.` : ''}
        </p>

        <form onSubmit={handleSaveOwnerName} className="flex flex-wrap items-end gap-3">
          <div className="w-72 max-w-full">
            <label htmlFor="owner-name-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Display Name
            </label>
            <input
              id="owner-name-input"
              type="text"
              required
              maxLength={60}
              value={ownerNameInput}
              onChange={(e) => setOwnerNameInput(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-[#00A651] hover:bg-[#008f45] text-white text-sm font-semibold min-h-[44px]"
          >
            Save Name
          </button>
        </form>

        {ownerErr && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{ownerErr}</p>}
        {ownerMsg && <p role="status" className="text-xs text-emerald-700 dark:text-emerald-400">{ownerMsg}</p>}
      </section>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">Appearance</h2>
        <div className="flex flex-wrap gap-2">
          {(['light', 'dark', 'black'] as ThemeMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setTheme(mode)}
              className={`px-4 py-2 rounded-lg text-xs font-medium border transition-colors ${
                preferences.theme === mode
                  ? 'border-[#00A651] bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              {mode === 'light' ? 'Light Mode' : mode === 'dark' ? 'Dark Mode' : 'Black AMOLED'}
            </button>
          ))}
        </div>
      </section>

      {/* Notifications & Privacy Settings */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <BellRing className="w-4 h-4 text-[#00A651]" />
            Notifications &amp; Privacy
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Manage bill reminders, purchase alerts, and global financial amount privacy masking.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Notifications Card */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-slate-900 dark:text-white">Browser Reminders</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Status: <strong className="capitalize">{notificationPermission}</strong>
                </p>
              </div>
              <Bell className="w-5 h-5 text-slate-400" />
            </div>

            {notificationPermission !== 'granted' ? (
              <button
                type="button"
                onClick={handleRequestNotificationPermission}
                disabled={notificationPermission === 'unsupported'}
                className="w-full btn-tactile-primary text-xs"
              >
                {notificationPermission === 'unsupported' ? 'Notifications Unsupported' : 'Enable Notifications'}
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 text-xs font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Active
                </span>
                <button
                  type="button"
                  onClick={handleSendTestNotification}
                  className="btn-tactile-secondary text-xs flex-1"
                >
                  Send Test Alert
                </button>
              </div>
            )}

            {notificationMsg && (
              <p role="status" className="text-xs text-teal-700 dark:text-teal-400">{notificationMsg}</p>
            )}
          </div>

          {/* Privacy Mask Card */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-slate-900 dark:text-white">Global Privacy Mask</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {hideAmounts ? 'Amounts are hidden (₱ ••••••)' : 'Amounts are fully visible'}
                </p>
              </div>
              {hideAmounts ? <EyeOff className="w-5 h-5 text-amber-600" /> : <Eye className="w-5 h-5 text-slate-400" />}
            </div>

            <button
              type="button"
              onClick={toggleHideAmounts}
              className={`w-full text-xs font-semibold py-2.5 px-3 rounded-xl transition-all ${
                hideAmounts
                  ? 'bg-amber-500 text-white hover:bg-amber-600 shadow-xs'
                  : 'bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              {hideAmounts ? 'Disable Privacy Mask (Reveal)' : 'Enable Privacy Mask (Hide Balances)'}
            </button>
          </div>
        </div>
      </section>

      {/* Categories Management with Lucide Icons, Rename & Archive */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Categories &amp; Icons
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Create, rename, customize minimal Lucide icons, or archive categories without deleting historical transactions.
          </p>
        </div>

        <form onSubmit={handleAddCategory} className="space-y-3 p-4 rounded-xl bg-slate-50/70 dark:bg-slate-950/40 border border-slate-200/70 dark:border-slate-800">
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex-1 min-w-[180px]">
              <label htmlFor="cat-name-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Category Name
              </label>
              <input
                id="cat-name-input"
                type="text"
                required
                maxLength={48}
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="e.g. Side Hustle or Pet Care"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label htmlFor="cat-type-select" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Type
              </label>
              <select
                id="cat-type-select"
                value={catType}
                onChange={(e) => setCatType(e.target.value as TransactionType)}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="expense">Expense</option>
                <option value="income">Income</option>
              </select>
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold"
            >
              Add Category
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Icon:</span>
            <div className="flex flex-wrap gap-1">
              {SELECTABLE_CATEGORY_ICONS.slice(0, 12).map((ic) => {
                const IconComp = CATEGORY_ICON_MAP[ic.key];
                return (
                  <button
                    key={ic.key}
                    type="button"
                    onClick={() => setCatIcon(ic.key)}
                    title={ic.label}
                    className={`p-1.5 rounded-md border ${
                      catIcon === ic.key
                        ? 'border-[#00A651] bg-emerald-50 dark:bg-emerald-950/40'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900'
                    }`}
                  >
                    <IconComp className="w-3.5 h-3.5" />
                  </button>
                );
              })}
            </div>
            <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Color:</span>
            <div className="flex items-center gap-1.5">
              {SUBTLE_CATEGORY_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCatColor(c)}
                  aria-label={`Select color ${c}`}
                  className={`w-5 h-5 rounded-full border-2 ${
                    catColor === c ? 'border-slate-900 dark:border-white scale-110' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>
        </form>
        {catErr && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{catErr}</p>}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[380px] overflow-y-auto pr-1">
          {categories.map((c) => (
            <div
              key={c.id}
              data-testid={`settings-category-${c.id}`}
              className={`rounded-lg border p-3 flex items-center justify-between gap-2 ${
                c.archived
                  ? 'border-dashed border-slate-300 dark:border-slate-700 opacity-65'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="min-w-0 flex items-center gap-2">
                <CategoryBadge category={c.name} categories={categories} />
                <span className="text-xs text-slate-400 shrink-0">
                  · {c.type === 'income' ? 'Income' : 'Expense'}
                  {c.archived ? ' · Archived' : ''}
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => openEditCategory(c)}
                  aria-label={`Edit category ${c.name}`}
                  className="p-1.5 rounded-md text-slate-400 hover:text-teal-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => updateCategory(c.id, { archived: !c.archived })}
                  aria-label={c.archived ? `Restore category ${c.name}` : `Archive category ${c.name}`}
                  title={c.archived ? 'Restore category' : 'Archive category'}
                  className="p-1.5 rounded-md text-slate-400 hover:text-amber-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  {c.archived ? <RotateCcw className="w-3.5 h-3.5" /> : <Archive className="w-3.5 h-3.5" />}
                </button>
                {!c.isDefault && (
                  <button
                    type="button"
                    onClick={() => deleteCustomCategory(c.id)}
                    aria-label={`Delete category '${c.name}'`}
                    className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Shopping Platforms */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Store className="w-4 h-4 text-teal-700 dark:text-teal-400" />
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Shopping Platforms
          </h2>
        </div>
        <form onSubmit={handleAddPlatform} className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="plat-name-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Add Custom Platform
            </label>
            <input
              id="plat-name-input"
              type="text"
              required
              maxLength={48}
              value={platName}
              onChange={(e) => setPlatName(e.target.value)}
              placeholder="e.g. Zalora or Amazon"
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold"
          >
            Add Platform
          </button>
        </form>
        {platErr && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{platErr}</p>}
        <div className="flex flex-wrap gap-2">
          {platforms.map((p) => (
            <div
              key={p.id}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200"
            >
              <span>{p.name}</span>
              {!p.isDefault && (
                <button
                  type="button"
                  onClick={() => deletePlatform(p.id)}
                  aria-label={`Remove platform ${p.name}`}
                  className="text-slate-400 hover:text-red-600"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Cloud Sync & Data Protection */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-[#00A651]">
              <Cloud className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Cloud Sync &amp; Receipt Storage
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Your transactions, accounts, budgets, loans, and uploaded images sync automatically across devices.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleManualSyncNow}
            disabled={syncChecking || syncStatus === 'saving'}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 min-h-[44px] whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncChecking || syncStatus === 'saving' ? 'animate-spin' : ''}`} />
            <span>{pendingCount > 0 ? `Retry (${pendingCount})` : 'Sync Now'}</span>
          </button>
        </div>

        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {syncStatus === 'saved' && <CheckCircle2 className="w-4 h-4 text-[#00A651]" />}
              {(syncStatus === 'saving' || syncStatus === 'loading') && <Loader2 className="w-4 h-4 text-sky-600 animate-spin" />}
              {syncStatus === 'offline_pending' && <Cloud className="w-4 h-4 text-amber-600" />}
              {syncStatus === 'failed' && <AlertCircle className="w-4 h-4 text-red-600" />}
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {syncStatus === 'saved'
                  ? 'All records synced to cloud'
                  : syncStatus === 'saving'
                    ? 'Syncing changes...'
                    : syncStatus === 'loading'
                      ? 'Loading cloud records...'
                      : syncStatus === 'offline_pending'
                        ? `Offline — ${pendingCount} pending change${pendingCount === 1 ? '' : 's'} queued safely`
                        : 'Sync attention needed'}
              </span>
            </div>
            {lastSyncedAt && (
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Last synced: {new Date(lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </div>
          {syncError && <p className="text-red-600 dark:text-red-400">{syncError}</p>}
          <div className="pt-2 border-t border-slate-200/60 dark:border-slate-800/60 flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <ShieldCheck className="w-3.5 h-3.5 text-[#00A651] shrink-0" />
            <span>
              Owner-isolated workspace for <span className="font-medium text-slate-700 dark:text-slate-300">{firebaseEmail || user?.trackerOwnerName}</span>
            </span>
          </div>
        </div>
      </section>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Export, JSON Backup &amp; Local Browser Migration
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Download spreadsheets in CSV format, export a full JSON backup, or safely migrate records exported from another browser or legacy local storage.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() =>
              downloadFile(transactionsToCsv(transactions), 'kwartako-transactions.csv', 'text/csv;charset=utf-8;')
            }
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Download className="w-4 h-4" />
            <span>Export Transactions CSV</span>
          </button>
          <button
            type="button"
            onClick={() =>
              downloadFile(futureExpensesToCsv(futureExpenses), 'kwartako-future-expenses.csv', 'text/csv;charset=utf-8;')
            }
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Download className="w-4 h-4" />
            <span>Export Future Expenses CSV</span>
          </button>
          <button
            type="button"
            onClick={() =>
              downloadFile(deliveriesToCsv(deliveries), 'kwartako-orders-deliveries.csv', 'text/csv;charset=utf-8;')
            }
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Download className="w-4 h-4" />
            <span>Export Orders &amp; Deliveries CSV</span>
          </button>
        </div>

        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 text-white text-sm font-medium"
          >
            <Download className="w-4 h-4" />
            <span>Download Full JSON Backup</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleFileImport}
            className="hidden"
            aria-label="Import JSON backup file"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Upload className="w-4 h-4" />
            <span>Migrate / Restore JSON Backup</span>
          </button>

          <button
            type="button"
            onClick={async () => {
              const found = await refreshLegacyLocalData();
              if (found) {
                onOpenMigrationWithBundle(found);
              } else {
                setBackupMsg('No unmigrated local IndexedDB/localStorage records found on this browser.');
              }
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-teal-600 text-sm font-medium text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/40"
          >
            <span>
              {legacyLocalData ? 'Review Local Browser Data' : 'Check Browser Local Data'}
            </span>
          </button>
        </div>

        {backupErr && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{backupErr}</p>}
        {backupMsg && <p role="status" className="text-xs text-emerald-700 dark:text-emerald-400">{backupMsg}</p>}
      </section>

      {/* Edit Category Modal */}
      {editingCat && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-cat-title"
        >
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 id="edit-cat-title" className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Edit Category
              </h3>
              <button
                type="button"
                onClick={() => setEditingCat(null)}
                aria-label="Close category editor"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveCategoryEdit} className="mt-4 space-y-4">
              <div>
                <label htmlFor="edit-cat-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Category Name
                </label>
                <input
                  id="edit-cat-name"
                  type="text"
                  required
                  maxLength={48}
                  value={editCatName}
                  onChange={(e) => setEditCatName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Existing historical transactions keep their prior category record safely intact.
                </p>
              </div>
              <div>
                <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Icon</span>
                <div className="flex flex-wrap gap-1.5">
                  {SELECTABLE_CATEGORY_ICONS.map((ic) => {
                    const IconComp = CATEGORY_ICON_MAP[ic.key];
                    return (
                      <button
                        key={ic.key}
                        type="button"
                        onClick={() => setEditCatIcon(ic.key)}
                        title={ic.label}
                        className={`p-2 rounded-lg border ${
                          editCatIcon === ic.key
                            ? 'border-[#00A651] bg-emerald-50 dark:bg-emerald-950/40'
                            : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        <IconComp className="w-4 h-4" />
                      </button>
                    );
                  })}
                </div>
              </div>
              <div>
                <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Color</span>
                <div className="flex flex-wrap gap-2">
                  {SUBTLE_CATEGORY_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setEditCatColor(c)}
                      aria-label={`Select color ${c}`}
                      className={`w-6 h-6 rounded-full border-2 ${
                        editCatColor === c ? 'border-slate-900 dark:border-white scale-110' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>
              {editCatErr && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{editCatErr}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingCat(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#00A651] hover:bg-[#008f45] text-white text-sm font-semibold"
                >
                  Save Category
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

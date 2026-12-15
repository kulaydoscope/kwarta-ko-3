import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { CheckCircle2, ExternalLink, Link2, Pencil, Plus, Receipt, Search, Trash2, X } from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import {
  centavosToInputString,
  DELIVERY_STATUSES,
  formatCentavos,
  formatDateDisplay,
  getDeliveryUrgency,
  isDeliveryActive,
  isDeliveryDelayed,
  ORDER_PAYMENT_STATUSES,
  parsePesoToCentavos,
} from '../lib/financeMath';
import type { DeliveryRecord, DeliveryStatus, ExpenseLinkMode, OrderPaymentStatus } from '../types/finance';
import { CategoryBadge } from './CategoryBadge';
import { ConfirmModal } from './ConfirmModal';
import { FundingSourceSelect, type FundingSelection } from './FundingSourceSelect';
import { InstitutionLogo } from './InstitutionLogo';

interface DeliveriesViewProps {
  onViewLinkedExpense?: (txId: string) => void;
}

export function DeliveriesView({ onViewLinkedExpense }: DeliveriesViewProps) {
  const {
    todayIso,
    deliveries,
    platforms,
    categories,
    activeExpenseCategories,
    activeAccounts,
    addDelivery,
    updateDelivery,
    updateDeliveryStatus,
    recordOrderAsExpense,
    deleteDelivery,
    addPlatform,
    registerAmountTarget,
    unregisterAmountTarget,
    focusAmountTarget,
  } = useFinance();

  const defaultAccount = activeAccounts[0];
  const defaultCategory = activeExpenseCategories.find((c) => c.name === 'Shopping')?.name ?? activeExpenseCategories[0]?.name ?? 'Shopping';

  const [editingItem, setEditingItem] = useState<DeliveryRecord | null>(null);
  const [itemName, setItemName] = useState('');
  const [platform, setPlatform] = useState('Shopee');
  const [addingPlatform, setAddingPlatform] = useState(false);
  const [newPlatformName, setNewPlatformName] = useState('');
  const [category, setCategory] = useState(defaultCategory);
  const [amountInput, setAmountInput] = useState('');
  const [orderDate, setOrderDate] = useState(todayIso);
  const [expectedDate, setExpectedDate] = useState(todayIso);
  const [status, setStatus] = useState<DeliveryStatus>('Ordered');
  const [orderPaymentStatus, setOrderPaymentStatus] = useState<OrderPaymentStatus>('Unpaid');
  const [funding, setFunding] = useState<FundingSelection>({});
  const [trackingNumber, setTrackingNumber] = useState('');
  const [linkMode, setLinkMode] = useState<ExpenseLinkMode>('future');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [platformFilter, setPlatformFilter] = useState('ALL');
  const [deletingItem, setDeletingItem] = useState<DeliveryRecord | null>(null);

  // Record as Expense confirmation modal
  const [recordingOrder, setRecordingOrder] = useState<DeliveryRecord | null>(null);
  const [recDesc, setRecDesc] = useState('');
  const [recAmount, setRecAmount] = useState('');
  const [recDate, setRecDate] = useState(todayIso);
  const [recCategory, setRecCategory] = useState(defaultCategory);
  const [recFunding, setRecFunding] = useState<FundingSelection>({});
  const [recNotes, setRecNotes] = useState('');
  const [recErr, setRecErr] = useState<string | null>(null);
  const [recSaving, setRecSaving] = useState(false);

  useEffect(() => {
    registerAmountTarget({
      id: 'delivery-form',
      label: 'Order Amount',
      priority: 1,
      setAmount: (val) => setAmountInput(val),
    });
    return () => unregisterAmountTarget('delivery-form');
  }, [registerAmountTarget, unregisterAmountTarget]);

  const resetForm = () => {
    setEditingItem(null);
    setItemName('');
    setPlatform(platforms[0]?.name ?? 'Shopee');
    setAddingPlatform(false);
    setNewPlatformName('');
    setCategory(defaultCategory);
    setAmountInput('');
    setOrderDate(todayIso);
    setExpectedDate(todayIso);
    setStatus('Ordered');
    setOrderPaymentStatus('Unpaid');
    setFunding({});
    setTrackingNumber('');
    setLinkMode('future');
    setNotes('');
    setError(null);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return deliveries
      .filter((d) => {
        if (platformFilter !== 'ALL' && (d.platform || 'Shopee') !== platformFilter) return false;
        if (q && !`${d.itemName} ${d.platform} ${d.trackingNumber ?? ''} ${d.notes}`.toLowerCase().includes(q)) return false;
        if (statusFilter === 'ACTIVE') return isDeliveryActive(d.status);
        if (statusFilter === 'DELAYED') return isDeliveryDelayed(d, todayIso);
        if (statusFilter !== 'ALL' && d.status !== statusFilter) return false;
        return true;
      })
      .sort(
        (a, b) =>
          a.expectedDeliveryDate.localeCompare(b.expectedDeliveryDate) ||
          b.createdAt.localeCompare(a.createdAt)
      );
  }, [deliveries, search, statusFilter, platformFilter, todayIso]);

  const handleAddPlatform = async () => {
    setError(null);
    const res = await addPlatform(newPlatformName);
    if (!res.ok) {
      setError(res.error ?? 'Unable to add platform.');
      return;
    }
    setPlatform(newPlatformName.trim());
    setNewPlatformName('');
    setAddingPlatform(false);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!itemName.trim()) {
      setError('Item name is required.');
      return;
    }
    const centavos = parsePesoToCentavos(amountInput);
    if (!centavos) {
      setError('Enter a valid order amount greater than ₱0.00.');
      return;
    }
    if (linkMode === 'actual' && !funding.accountId && !funding.liabilityId) {
      setError('Select a payment method or funding account when recording as a paid expense immediately.');
      return;
    }
    setSubmitting(true);
    try {
      const effectivePaymentStatus: OrderPaymentStatus =
        linkMode === 'actual' ? 'Paid' : orderPaymentStatus;
      if (editingItem) {
        await updateDelivery(editingItem.id, {
          itemName: itemName.trim(),
          amountCentavos: centavos,
          orderDate,
          expectedDeliveryDate: expectedDate,
          status,
          platform: platform.trim() || 'Shopee',
          category,
          paymentMethod: funding.paymentMethod,
          accountId: funding.accountId,
          liabilityId: funding.liabilityId,
          orderPaymentStatus: effectivePaymentStatus,
          trackingNumber,
          notes,
          expenseLinkMode: linkMode,
          linkToExpense: linkMode === 'actual',
        });
      } else {
        await addDelivery({
          itemName: itemName.trim(),
          amountCentavos: centavos,
          orderDate,
          expectedDeliveryDate: expectedDate,
          status,
          platform: platform.trim() || 'Shopee',
          category,
          paymentMethod: funding.paymentMethod,
          accountId: funding.accountId,
          liabilityId: funding.liabilityId,
          orderPaymentStatus: effectivePaymentStatus,
          trackingNumber,
          notes,
          expenseLinkMode: linkMode,
          linkToExpense: linkMode === 'actual',
        });
      }
      resetForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save order.');
    } finally {
      setSubmitting(false);
    }
  };

  const openRecordExpenseModal = (d: DeliveryRecord) => {
    setRecordingOrder(d);
    setRecDesc(d.itemName);
    setRecAmount(centavosToInputString(d.amountCentavos));
    setRecDate(d.orderDate || todayIso);
    setRecCategory(d.category || defaultCategory);
    if (d.accountId || d.liabilityId) {
      setRecFunding({
        accountId: d.accountId,
        liabilityId: d.liabilityId,
        paymentMethod: d.paymentMethod,
      });
    } else if (defaultAccount) {
      setRecFunding({
        accountId: defaultAccount.id,
        paymentMethod: defaultAccount.name,
      });
    } else {
      setRecFunding({});
    }
    setRecNotes(d.notes);
    setRecErr(null);
  };

  const handleConfirmRecordExpense = async (e: FormEvent) => {
    e.preventDefault();
    if (!recordingOrder) return;
    setRecErr(null);
    const centavos = parsePesoToCentavos(recAmount);
    if (!centavos) {
      setRecErr('Enter a valid amount greater than ₱0.00.');
      return;
    }
    if (!recFunding.accountId && !recFunding.liabilityId) {
      setRecErr('Please select a payment method / funding source.');
      return;
    }
    setRecSaving(true);
    try {
      await recordOrderAsExpense(recordingOrder.id, {
        description: recDesc.trim() || recordingOrder.itemName,
        amountCentavos: centavos,
        date: recDate || todayIso,
        category: recCategory,
        paymentMethod: recFunding.paymentMethod || 'Not Specified',
        accountId: recFunding.accountId,
        liabilityId: recFunding.liabilityId,
        notes: recNotes,
      });
      setRecordingOrder(null);
    } catch (err) {
      setRecErr(err instanceof Error ? err.message : 'Unable to record order expense.');
    } finally {
      setRecSaving(false);
    }
  };

  const getPlatformInstitutionKey = (platName: string) => {
    const found = platforms.find((p) => p.name.toLowerCase() === platName.toLowerCase());
    if (found?.institutionKey) return found.institutionKey;
    const lower = platName.toLowerCase();
    if (lower.includes('shopee')) return 'shopee' as const;
    if (lower.includes('tiktok')) return 'tiktok' as const;
    return 'custom' as const;
  };

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            {editingItem ? 'Edit Order & Delivery' : 'Track Online Order & Delivery'}
          </h2>
          {editingItem && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white"
            >
              Cancel Edit
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="lg:col-span-2">
            <label htmlFor="del-item" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Item Name
            </label>
            <input
              id="del-item"
              type="text"
              required
              maxLength={160}
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              placeholder="e.g. Mechanical Keyboard or Ergonomic Chair"
              className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="del-platform" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Shopping Platform
              </label>
              <button
                type="button"
                onClick={() => setAddingPlatform((v) => !v)}
                className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline"
              >
                {addingPlatform ? 'Cancel' : '+ Platform'}
              </button>
            </div>
            {addingPlatform ? (
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={newPlatformName}
                  onChange={(e) => setNewPlatformName(e.target.value)}
                  placeholder="Platform name"
                  maxLength={48}
                  className="flex-1 min-w-0 min-h-[40px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
                <button
                  type="button"
                  onClick={handleAddPlatform}
                  className="px-3 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-semibold"
                >
                  Add
                </button>
              </div>
            ) : (
              <select
                id="del-platform"
                value={platform}
                onChange={(e) => setPlatform(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                {platforms.map((p) => (
                  <option key={p.id} value={p.name}>
                    {p.name}
                  </option>
                ))}
                {!platforms.some((p) => p.name === platform) && (
                  <option value={platform}>{platform}</option>
                )}
              </select>
            )}
          </div>

          <div>
            <label htmlFor="del-amt" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Order Amount (₱)
            </label>
            <input
              id="del-amt"
              type="text"
              inputMode="decimal"
              required
              value={amountInput}
              onFocus={() => focusAmountTarget('delivery-form')}
              onChange={(e) => setAmountInput(e.target.value)}
              placeholder="0.00"
              className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
            />
          </div>

          <div>
            <label htmlFor="del-category" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Expense Category
            </label>
            <select
              id="del-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              {activeExpenseCategories.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
              {!activeExpenseCategories.some((c) => c.name === category) && (
                <option value={category}>{category}</option>
              )}
            </select>
          </div>

          <FundingSourceSelect
            id="del-funding"
            label="Payment Method / Account"
            type="expense"
            accountId={funding.accountId}
            liabilityId={funding.liabilityId}
            paymentMethod={funding.paymentMethod}
            allowEmpty={linkMode !== 'actual'}
            emptyLabel="COD / Decide Later"
            onChange={(next) => {
              setFunding(next);
              if (next.liabilityId && orderPaymentStatus === 'Unpaid') {
                setOrderPaymentStatus('Paid');
              }
            }}
          />

          <div>
            <label htmlFor="del-pay-status" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Order Payment Status
            </label>
            <select
              id="del-pay-status"
              value={orderPaymentStatus}
              onChange={(e) => setOrderPaymentStatus(e.target.value as OrderPaymentStatus)}
              className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              {ORDER_PAYMENT_STATUSES.map((ps) => (
                <option key={ps} value={ps}>
                  {ps}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="del-status" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Delivery Status
            </label>
            <select
              id="del-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as DeliveryStatus)}
              className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              {DELIVERY_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="del-order-date" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Order Date
            </label>
            <input
              id="del-order-date"
              type="date"
              required
              value={orderDate}
              onChange={(e) => setOrderDate(e.target.value)}
              className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
            />
          </div>

          <div>
            <label htmlFor="del-eta" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Expected Delivery
            </label>
            <input
              id="del-eta"
              type="date"
              required
              value={expectedDate}
              onChange={(e) => setExpectedDate(e.target.value)}
              className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
            />
          </div>

          <div>
            <label htmlFor="del-tracking" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Tracking Number <span className="text-slate-400 font-normal">(optional)</span>
            </label>
            <input
              id="del-tracking"
              type="text"
              maxLength={64}
              value={trackingNumber}
              onChange={(e) => setTrackingNumber(e.target.value)}
              placeholder="Tracking ref"
              className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
            />
          </div>

          <div>
            <label htmlFor="del-link" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Expense Linking
            </label>
            <select
              id="del-link"
              value={linkMode}
              onChange={(e) => {
                const nextMode = e.target.value as ExpenseLinkMode;
                setLinkMode(nextMode);
                if (nextMode === 'actual' && !funding.accountId && !funding.liabilityId && defaultAccount) {
                  setFunding({ accountId: defaultAccount.id, paymentMethod: defaultAccount.name });
                }
              }}
              className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              <option value="future">Link as Future Expense (Pending)</option>
              <option value="actual">Record as Paid Expense Now</option>
              <option value="none">Do Not Link Yet</option>
            </select>
          </div>

          <div className="sm:col-span-2 lg:col-span-3">
            <label htmlFor="del-notes" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Notes <span className="text-slate-400 font-normal">(optional)</span>
            </label>
            <input
              id="del-notes"
              type="text"
              maxLength={500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Seller, courier, or order notes"
              className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div className="flex items-end">
            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-sm font-semibold disabled:opacity-60 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>{submitting ? 'Saving...' : editingItem ? 'Save Order' : 'Add Order'}</span>
            </button>
          </div>
        </form>
        {error && (
          <p role="alert" className="mt-3 text-xs text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
      </section>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Orders &amp; Deliveries ({filtered.length})
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Search orders"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search item, platform, tracking..."
                className="pl-8 pr-3 py-1.5 min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
            <select
              aria-label="Filter orders by platform"
              value={platformFilter}
              onChange={(e) => setPlatformFilter(e.target.value)}
              className="px-3 py-1.5 min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              <option value="ALL">All Platforms</option>
              {platforms.map((p) => (
                <option key={p.id} value={p.name}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter deliveries by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-1.5 min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              <option value="ALL">All Statuses</option>
              <option value="ACTIVE">Active Orders</option>
              <option value="DELAYED">Delayed</option>
              {DELIVERY_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
            No orders match this filter.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.map((d) => {
              const urgency = getDeliveryUrgency(d, todayIso);
              const isExpenseRecorded = !!d.linkedExpenseId;
              const platName = d.platform || 'Shopee';
              return (
                <div
                  key={d.id}
                  data-testid={`order-row-${d.id}`}
                  className="py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <InstitutionLogo
                        institutionKey={getPlatformInstitutionKey(platName)}
                        name={platName}
                        size="sm"
                      />
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {d.itemName}
                      </p>
                      <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        {platName}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                      <CategoryBadge category={d.category || 'Shopping'} categories={categories} />
                      <span>· Ordered {formatDateDisplay(d.orderDate)}</span>
                      <span>· ETA {formatDateDisplay(d.expectedDeliveryDate)} ({urgency})</span>
                      {d.trackingNumber && <span className="font-mono-num">· Tracking {d.trackingNumber}</span>}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                      <span className="text-slate-600 dark:text-slate-300">
                        Payment: <strong>{d.orderPaymentStatus || (isExpenseRecorded ? 'Paid' : 'Unpaid')}</strong>
                        {d.paymentMethod ? ` (${d.paymentMethod})` : ''}
                      </span>
                      <span
                        data-testid={`order-expense-state-${d.id}`}
                        className={`inline-flex items-center gap-1 font-medium ${
                          isExpenseRecorded
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : d.expenseLinkMode === 'future'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {isExpenseRecorded ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Recorded as Expense</span>
                          </>
                        ) : (
                          <>
                            <Link2 className="w-3.5 h-3.5" />
                            <span>
                              {d.expenseLinkMode === 'future'
                                ? 'Not Recorded (Scheduled as Future Expense)'
                                : 'Expense Not Recorded'}
                            </span>
                          </>
                        )}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span className="font-mono-num text-sm font-semibold text-slate-900 dark:text-white mr-1">
                      {formatCentavos(d.amountCentavos)}
                    </span>

                    {!isExpenseRecorded ? (
                      <button
                        type="button"
                        onClick={() => openRecordExpenseModal(d)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-lg bg-[#00A651] hover:bg-[#008f45] text-white text-xs font-semibold whitespace-nowrap"
                      >
                        <Receipt className="w-3.5 h-3.5" />
                        <span>Record as Expense</span>
                      </button>
                    ) : (
                      onViewLinkedExpense && (
                        <button
                          type="button"
                          onClick={() => onViewLinkedExpense(d.linkedExpenseId!)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-lg border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-semibold hover:bg-emerald-50 dark:hover:bg-emerald-950/40 whitespace-nowrap"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>View Expense</span>
                        </button>
                      )
                    )}

                    <select
                      aria-label={`Update status for ${d.itemName}`}
                      value={d.status}
                      onChange={(e) => updateDeliveryStatus(d.id, e.target.value as DeliveryStatus)}
                      className="px-2.5 py-1.5 min-h-[36px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    >
                      {DELIVERY_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingItem(d);
                        setItemName(d.itemName);
                        setPlatform(d.platform || 'Shopee');
                        setCategory(d.category || defaultCategory);
                        setAmountInput(centavosToInputString(d.amountCentavos));
                        setOrderDate(d.orderDate);
                        setExpectedDate(d.expectedDeliveryDate);
                        setStatus(d.status);
                        setOrderPaymentStatus(d.orderPaymentStatus || (d.linkedExpenseId ? 'Paid' : 'Unpaid'));
                        setFunding({
                          accountId: d.accountId,
                          liabilityId: d.liabilityId,
                          paymentMethod: d.paymentMethod,
                        });
                        setTrackingNumber(d.trackingNumber ?? '');
                        setLinkMode(d.expenseLinkMode);
                        setNotes(d.notes);
                      }}
                      aria-label={`Edit delivery ${d.itemName}`}
                      className="p-2 rounded-md text-slate-400 hover:text-teal-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingItem(d)}
                      aria-label={`Delete delivery ${d.itemName}`}
                      className="p-2 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Record Order as Expense Confirmation Modal */}
      {recordingOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="record-order-exp-title"
        >
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 id="record-order-exp-title" className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Record Order as Expense
              </h3>
              <button
                type="button"
                onClick={() => setRecordingOrder(null)}
                aria-label="Close dialog"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmRecordExpense} className="mt-4 space-y-4">
              <div>
                <label htmlFor="rec-exp-desc" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Expense Description
                </label>
                <input
                  id="rec-exp-desc"
                  type="text"
                  required
                  value={recDesc}
                  onChange={(e) => setRecDesc(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="rec-exp-amt" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Amount (₱)
                  </label>
                  <input
                    id="rec-exp-amt"
                    type="text"
                    inputMode="decimal"
                    required
                    value={recAmount}
                    onChange={(e) => setRecAmount(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label htmlFor="rec-exp-date" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Payment Date
                  </label>
                  <input
                    id="rec-exp-date"
                    type="date"
                    required
                    value={recDate}
                    onChange={(e) => setRecDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="rec-exp-cat" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Category
                </label>
                <select
                  id="rec-exp-cat"
                  value={recCategory}
                  onChange={(e) => setRecCategory(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  {activeExpenseCategories.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <FundingSourceSelect
                id="rec-exp-funding"
                label="Payment Method / Funding Source"
                type="expense"
                accountId={recFunding.accountId}
                liabilityId={recFunding.liabilityId}
                paymentMethod={recFunding.paymentMethod}
                required
                onChange={setRecFunding}
              />
              <div>
                <label htmlFor="rec-exp-notes" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Notes <span className="text-slate-400 font-normal">(optional)</span>
                </label>
                <input
                  id="rec-exp-notes"
                  type="text"
                  maxLength={500}
                  value={recNotes}
                  onChange={(e) => setRecNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              {recErr && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{recErr}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRecordingOrder(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={recSaving}
                  className="px-4 py-2 rounded-lg bg-[#00A651] hover:bg-[#008f45] text-white text-sm font-semibold disabled:opacity-60"
                >
                  {recSaving ? 'Recording...' : 'Confirm & Record Expense'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={deletingItem !== null}
        title="Delete Order & Delivery"
        message={
          deletingItem?.linkedExpenseId || deletingItem?.linkedFutureExpenseId
            ? `Delete "${deletingItem.itemName}"? Choose whether to also remove its linked expense or future expense record.`
            : `Delete "${deletingItem?.itemName ?? ''}"?`
        }
        onClose={() => setDeletingItem(null)}
        actions={
          deletingItem?.linkedExpenseId || deletingItem?.linkedFutureExpenseId
            ? [
                { label: 'Cancel', variant: 'secondary', onClick: () => setDeletingItem(null) },
                {
                  label: 'Delete Only Order',
                  variant: 'secondary',
                  onClick: async () => {
                    const id = deletingItem.id;
                    setDeletingItem(null);
                    await deleteDelivery(id, false);
                  },
                },
                {
                  label: 'Delete Order & Linked Record',
                  variant: 'danger',
                  onClick: async () => {
                    const id = deletingItem.id;
                    setDeletingItem(null);
                    await deleteDelivery(id, true);
                  },
                },
              ]
            : [
                { label: 'Cancel', variant: 'secondary', onClick: () => setDeletingItem(null) },
                {
                  label: 'Delete',
                  variant: 'danger',
                  onClick: async () => {
                    if (!deletingItem) return;
                    const id = deletingItem.id;
                    setDeletingItem(null);
                    await deleteDelivery(id, true);
                  },
                },
              ]
        }
      />
    </div>
  );
}

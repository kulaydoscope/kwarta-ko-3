import { useMemo } from 'react';
import { useFinance } from '../context/FinanceContext';
import type { TransactionType } from '../types/finance';

export interface FundingSelection {
  paymentMethod?: string;
  accountId?: string;
  liabilityId?: string;
}

export function encodeFundingValue(accountId?: string, liabilityId?: string): string {
  if (accountId) return `acc:${accountId}`;
  if (liabilityId) return `liab:${liabilityId}`;
  return '';
}

interface FundingSourceSelectProps {
  id: string;
  label?: string;
  type: TransactionType;
  accountId?: string;
  liabilityId?: string;
  paymentMethod?: string;
  allowEmpty?: boolean;
  emptyLabel?: string;
  required?: boolean;
  onChange: (next: FundingSelection) => void;
  className?: string;
}

export function FundingSourceSelect({
  id,
  label = 'Payment Method / Account',
  type,
  accountId,
  liabilityId,
  paymentMethod,
  allowEmpty = false,
  emptyLabel = 'Not Specified',
  required = false,
  onChange,
  className = '',
}: FundingSourceSelectProps) {
  const { accounts, activeAccounts, liabilities, activeLiabilities } = useFinance();

  const payLaterLiabilities = useMemo(
    () => activeLiabilities.filter((l) => l.kind === 'paylater'),
    [activeLiabilities]
  );

  // Preserve legacy/archived link if the currently edited record points to an archived account or loan
  const archivedLinkedAccount = useMemo(() => {
    if (!accountId) return undefined;
    if (activeAccounts.some((a) => a.id === accountId)) return undefined;
    return accounts.find((a) => a.id === accountId);
  }, [accountId, activeAccounts, accounts]);

  const archivedOrLoanLinkedLiability = useMemo(() => {
    if (!liabilityId) return undefined;
    if (payLaterLiabilities.some((l) => l.id === liabilityId)) return undefined;
    return liabilities.find((l) => l.id === liabilityId);
  }, [liabilityId, payLaterLiabilities, liabilities]);

  const currentValue = encodeFundingValue(accountId, liabilityId);

  const handleSelect = (raw: string) => {
    if (!raw) {
      onChange({ paymentMethod: allowEmpty ? undefined : 'Not Specified', accountId: undefined, liabilityId: undefined });
      return;
    }
    if (raw.startsWith('acc:')) {
      const targetId = raw.slice(4);
      const found = accounts.find((a) => a.id === targetId);
      onChange({
        accountId: targetId,
        liabilityId: undefined,
        paymentMethod: found?.name ?? paymentMethod ?? 'Account',
      });
      return;
    }
    if (raw.startsWith('liab:')) {
      const targetId = raw.slice(5);
      const found = liabilities.find((l) => l.id === targetId);
      onChange({
        accountId: undefined,
        liabilityId: targetId,
        paymentMethod: found?.name ?? paymentMethod ?? 'PayLater',
      });
    }
  };

  return (
    <div className={className}>
      {label && (
        <label htmlFor={id} className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
          {label}
        </label>
      )}
      <select
        id={id}
        required={required && !allowEmpty}
        value={currentValue}
        onChange={(e) => handleSelect(e.target.value)}
        className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm text-slate-900 dark:text-white"
      >
        {(allowEmpty || (!accountId && !liabilityId)) && (
          <option value="">{paymentMethod && !accountId && !liabilityId ? `${paymentMethod} (Legacy)` : emptyLabel}</option>
        )}

        <optgroup label="Cash, Bank &amp; E-Wallets">
          {activeAccounts.map((acc) => (
            <option key={acc.id} value={`acc:${acc.id}`}>
              {acc.name}
            </option>
          ))}
          {archivedLinkedAccount && (
            <option value={`acc:${archivedLinkedAccount.id}`}>
              {archivedLinkedAccount.name} (Archived)
            </option>
          )}
        </optgroup>

        {type === 'expense' && (payLaterLiabilities.length > 0 || archivedOrLoanLinkedLiability) && (
          <optgroup label="PayLater Credit Facilities">
            {payLaterLiabilities.map((liab) => (
              <option key={liab.id} value={`liab:${liab.id}`}>
                {liab.name}
              </option>
            ))}
            {archivedOrLoanLinkedLiability && (
              <option value={`liab:${archivedOrLoanLinkedLiability.id}`}>
                {archivedOrLoanLinkedLiability.name}
                {archivedOrLoanLinkedLiability.archived ? ' (Archived)' : ''}
              </option>
            )}
          </optgroup>
        )}
      </select>
    </div>
  );
}

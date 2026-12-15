import type {
  AmbiguousMatch,
  DeliveryRecord,
  FutureExpenseRecord,
  LegacyLocalBundle,
  PendingSyncOperation,
  TransactionRecord,
} from '../types/finance.ts';

/**
 * Detects potential duplicate records between a local migration source and existing
 * cloud records when IDs differ, flagging them for explicit user confirmation
 * instead of silently deleting or merging legitimate repeat transactions.
 */
export function detectAmbiguousMigrationMatches(
  source: LegacyLocalBundle,
  cloud: {
    transactions: TransactionRecord[];
    futureExpenses: FutureExpenseRecord[];
    deliveries: DeliveryRecord[];
  }
): AmbiguousMatch[] {
  const matches: AmbiguousMatch[] = [];

  const cloudTxById = new Set(cloud.transactions.map((t) => t.id));
  for (const localTx of source.transactions) {
    if (cloudTxById.has(localTx.id)) continue; // Exact stable ID match -> idempotent skip/resume
    const matchingCloud = cloud.transactions.find(
      (c) =>
        c.type === localTx.type &&
        c.date === localTx.date &&
        c.amountCentavos === localTx.amountCentavos &&
        c.description.trim().toLowerCase() === localTx.description.trim().toLowerCase()
    );
    if (matchingCloud) {
      matches.push({
        localKind: 'transaction',
        localRecord: localTx as unknown as Record<string, unknown>,
        cloudRecord: matchingCloud as unknown as Record<string, unknown>,
        reason: `Matches existing ${matchingCloud.type} on ${matchingCloud.date} for ₱${(matchingCloud.amountCentavos / 100).toFixed(2)} ("${matchingCloud.description}") with a different record ID.`,
      });
    }
  }

  const cloudFeById = new Set(cloud.futureExpenses.map((f) => f.id));
  for (const localFe of source.futureExpenses) {
    if (cloudFeById.has(localFe.id)) continue;
    const matchingCloud = cloud.futureExpenses.find(
      (c) =>
        c.expectedPaymentDate === localFe.expectedPaymentDate &&
        c.expectedAmountCentavos === localFe.expectedAmountCentavos &&
        c.description.trim().toLowerCase() === localFe.description.trim().toLowerCase()
    );
    if (matchingCloud) {
      matches.push({
        localKind: 'futureExpense',
        localRecord: localFe as unknown as Record<string, unknown>,
        cloudRecord: matchingCloud as unknown as Record<string, unknown>,
        reason: `Matches existing future expense on ${matchingCloud.expectedPaymentDate} for ₱${(matchingCloud.expectedAmountCentavos / 100).toFixed(2)} ("${matchingCloud.description}") with a different record ID.`,
      });
    }
  }

  const cloudDelById = new Set(cloud.deliveries.map((d) => d.id));
  for (const localDel of source.deliveries) {
    if (cloudDelById.has(localDel.id)) continue;
    const matchingCloud = cloud.deliveries.find(
      (c) =>
        c.orderDate === localDel.orderDate &&
        c.amountCentavos === localDel.amountCentavos &&
        c.itemName.trim().toLowerCase() === localDel.itemName.trim().toLowerCase()
    );
    if (matchingCloud) {
      matches.push({
        localKind: 'delivery',
        localRecord: localDel as unknown as Record<string, unknown>,
        cloudRecord: matchingCloud as unknown as Record<string, unknown>,
        reason: `Matches existing order (${matchingCloud.platform || 'Shopee'}) ordered ${matchingCloud.orderDate} for ₱${(matchingCloud.amountCentavos / 100).toFixed(2)} ("${matchingCloud.itemName}") with a different record ID.`,
      });
    }
  }

  return matches;
}

export function computeBundleTotals(bundle: {
  transactions: Pick<TransactionRecord, 'type' | 'amountCentavos'>[];
  futureExpenses: Pick<FutureExpenseRecord, 'expectedAmountCentavos'>[];
  deliveries: Pick<DeliveryRecord, 'amountCentavos'>[];
}) {
  let incomeCentavos = 0;
  let expenseCentavos = 0;
  for (const t of bundle.transactions) {
    if (t.type === 'income') incomeCentavos += t.amountCentavos;
    else expenseCentavos += t.amountCentavos;
  }
  const futureExpectedCentavos = bundle.futureExpenses.reduce((acc, f) => acc + f.expectedAmountCentavos, 0);
  const deliveryCentavos = bundle.deliveries.reduce((acc, d) => acc + d.amountCentavos, 0);
  return {
    incomeCentavos,
    expenseCentavos,
    futureExpectedCentavos,
    deliveryCentavos,
  };
}

/**
 * Verifies that pending operations strictly belong to the active userId.
 * Never allows one user's queued mutations to be submitted under another user's session.
 */
export function partitionPendingOpsByUser(
  allOps: PendingSyncOperation[],
  activeUserId: string | null
): {
  activeUserOps: PendingSyncOperation[];
  otherUsersOpsCount: number;
} {
  if (!activeUserId) {
    return { activeUserOps: [], otherUsersOpsCount: allOps.length };
  }
  const activeUserOps: PendingSyncOperation[] = [];
  let otherUsersOpsCount = 0;
  for (const op of allOps) {
    if (op.userId === activeUserId) activeUserOps.push(op);
    else otherUsersOpsCount += 1;
  }
  return { activeUserOps, otherUsersOpsCount };
}

export function verifyRelationshipIntegrity(bundle: {
  transactions: Pick<TransactionRecord, 'id' | 'linkedDeliveryId' | 'linkedFutureExpenseId'>[];
  futureExpenses: Pick<FutureExpenseRecord, 'id' | 'linkedExpenseId' | 'linkedDeliveryId'>[];
  deliveries: Pick<DeliveryRecord, 'id' | 'linkedExpenseId' | 'linkedFutureExpenseId'>[];
}): boolean {
  const txIds = new Set(bundle.transactions.map((t) => t.id));
  const feIds = new Set(bundle.futureExpenses.map((f) => f.id));
  const delIds = new Set(bundle.deliveries.map((d) => d.id));

  for (const t of bundle.transactions) {
    if (t.linkedDeliveryId && !delIds.has(t.linkedDeliveryId)) return false;
    if (t.linkedFutureExpenseId && !feIds.has(t.linkedFutureExpenseId)) return false;
  }
  for (const f of bundle.futureExpenses) {
    if (f.linkedExpenseId && !txIds.has(f.linkedExpenseId)) return false;
    if (f.linkedDeliveryId && !delIds.has(f.linkedDeliveryId)) return false;
  }
  for (const d of bundle.deliveries) {
    if (d.linkedExpenseId && !txIds.has(d.linkedExpenseId)) return false;
    if (d.linkedFutureExpenseId && !feIds.has(d.linkedFutureExpenseId)) return false;
  }
  return true;
}

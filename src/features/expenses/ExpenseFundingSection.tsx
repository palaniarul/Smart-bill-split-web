import { useMemo, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, Plus, Trash2 } from 'lucide-react';
import type {
  EntityId,
  ExpenseFundingAllocation,
  ExpensePaymentMode,
  Friend,
  FundingSourceType,
  Trip,
  TripFriend,
} from '../../domain/entities/types';
import {
  buildFriendPoolAllocationKey,
  evaluateTripFriendEligibility,
  type TripCashPoolSummary,
} from '../../domain/cashPool/cashPoolEngine';
import {
  formatMinorAmount,
  formatMinorToInputString,
  parseAmountToMinor,
} from '../../domain/expenses/moneyAndSplits';
import { PAYMENT_MODE_OPTIONS } from '../cashPool/cashPoolLabels';

export interface FundingAllocationDraftRow {
  readonly localId: string;
  readonly sourceType: FundingSourceType;
  readonly contributorFriendId: string;
  readonly amountRaw: string;
  readonly paymentMode: ExpensePaymentMode | '';
  /** True when seeded from an existing saved allocation row on edit (used to protect archived historical tuples). */
  readonly isHistorical?: boolean;
  readonly originalSourceType?: FundingSourceType;
  readonly originalContributorFriendId?: string;
  readonly originalPaymentMode?: ExpensePaymentMode | '';
}

export function createDraftRowFromAllocation(
  allocation: ExpenseFundingAllocation,
  currencyExponent: Trip['currencyExponent'],
): FundingAllocationDraftRow {
  const mode = allocation.paymentMode ?? '';
  const contributor = allocation.contributorFriendId ?? '';
  return {
    localId: `hist-${allocation.id}`,
    sourceType: allocation.sourceType,
    contributorFriendId: contributor,
    amountRaw: formatMinorToInputString(allocation.amountMinor, currencyExponent),
    paymentMode: mode,
    isHistorical: true,
    originalSourceType: allocation.sourceType,
    originalContributorFriendId: contributor,
    originalPaymentMode: mode,
  };
}

export function createEmptyFundingRow(
  localId: string,
  defaultFriendId: string,
  sourceType: FundingSourceType = 'FRIEND_POOL',
): FundingAllocationDraftRow {
  return {
    localId,
    sourceType,
    contributorFriendId: defaultFriendId,
    amountRaw: '',
    paymentMode: '',
  };
}

export interface ExpenseFundingSectionProps {
  readonly trip: Trip;
  readonly expenseIdForKeys: EntityId;
  readonly rows: readonly FundingAllocationDraftRow[];
  readonly onChangeRows: (next: readonly FundingAllocationDraftRow[]) => void;
  readonly expenseTotalMinor: number | null;
  readonly tripFriends: readonly Friend[];
  readonly tripLinks?: readonly TripFriend[];
  readonly allFriendsMap: ReadonlyMap<EntityId, Friend>;
  readonly cashPoolSummary?: TripCashPoolSummary;
  readonly fieldErrors: Readonly<Record<string, string>>;
  readonly disabled?: boolean;
  readonly onCreateLocalId: () => string;
}

export function ExpenseFundingSection({
  trip,
  expenseIdForKeys,
  rows,
  onChangeRows,
  expenseTotalMinor,
  tripFriends,
  tripLinks,
  allFriendsMap,
  cashPoolSummary,
  fieldErrors,
  disabled = false,
  onCreateLocalId,
}: ExpenseFundingSectionProps): ReactNode {
  const linkByFriendId = useMemo(() => {
    const map = new Map<EntityId, TripFriend>();
    if (tripLinks) {
      for (const link of tripLinks) {
        if (link.tripId === trip.id) {
          map.set(link.friendId, link);
        }
      }
    }
    return map;
  }, [tripLinks, trip.id]);

  const isFriendArchivedOrLinkArchived = (friendId: EntityId): boolean => {
    if (!friendId) return false;
    const friend = allFriendsMap.get(friendId) ?? tripFriends.find((f) => f.id === friendId);
    if (!friend) return true;
    if (friend.archivedAt !== null) return true;
    if (tripLinks) {
      const link = linkByFriendId.get(friendId);
      if (!link || link.archivedAt !== null) return true;
    }
    return false;
  };

  // Dual archive eligibility strictly enforced for NEW funding rows and non-historical changes.
  const eligibleFriends = useMemo(() => {
    return tripFriends
      .filter((friend) => {
        if (tripLinks) {
          const link = linkByFriendId.get(friend.id);
          return evaluateTripFriendEligibility(friend, link).isEligibleForNewFunding;
        }
        return friend.archivedAt === null;
      })
      .sort((a, b) =>
        a.displayName.localeCompare(b.displayName, undefined, { sensitivity: 'base' }),
      );
  }, [tripFriends, tripLinks, linkByFriendId]);

  const parsedAmounts = useMemo(() => {
    return rows.map((row) => parseAmountToMinor(row.amountRaw, trip.currencyExponent));
  }, [rows, trip.currencyExponent]);

  const totalAssignedMinor = useMemo(() => {
    let sum = 0;
    for (const parsed of parsedAmounts) {
      if (parsed.ok) {
        sum += parsed.amountMinor;
      }
    }
    return sum;
  }, [parsedAmounts]);

  const allAmountsValid = parsedAmounts.every((parsed) => parsed.ok);

  // D3 Option B duplicate detection across FRIEND_POOL rows (including duplicate null / Unspecified).
  const duplicateRowIndices = useMemo(() => {
    const keyToIndices = new Map<string, number[]>();
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i]!;
      if (row.sourceType !== 'FRIEND_POOL' || !row.contributorFriendId) continue;
      const mode: ExpensePaymentMode | null = row.paymentMode === '' ? null : row.paymentMode;
      const key = buildFriendPoolAllocationKey(expenseIdForKeys, row.contributorFriendId, mode);
      const list = keyToIndices.get(key) ?? [];
      list.push(i);
      keyToIndices.set(key, list);
    }
    const dupes = new Set<number>();
    for (const indices of keyToIndices.values()) {
      if (indices.length > 1) {
        for (const idx of indices) dupes.add(idx);
      }
    }
    return dupes;
  }, [rows, expenseIdForKeys]);

  // Aggregate requested FRIEND_POOL minor units per contributor across multiple D3 payment-mode slices.
  const requestedPoolByFriend = useMemo(() => {
    const totals = new Map<EntityId, number>();
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i]!;
      const parsed = parsedAmounts[i];
      if (row.sourceType !== 'FRIEND_POOL' || !row.contributorFriendId || !parsed?.ok) continue;
      totals.set(
        row.contributorFriendId,
        (totals.get(row.contributorFriendId) ?? 0) + parsed.amountMinor,
      );
    }
    return totals;
  }, [rows, parsedAmounts]);

  const updateRow = (index: number, patch: Partial<FundingAllocationDraftRow>): void => {
    onChangeRows(rows.map((row, idx) => (idx === index ? { ...row, ...patch } : row)));
  };

  const removeRow = (index: number): void => {
    onChangeRows(rows.filter((_, idx) => idx !== index));
  };

  const handleAddRow = (): void => {
    const defaultFriendId = eligibleFriends[0]?.id ?? '';
    onChangeRows([
      ...rows,
      createEmptyFundingRow(
        onCreateLocalId(),
        defaultFriendId,
        defaultFriendId ? 'FRIEND_POOL' : 'PERSONAL',
      ),
    ]);
  };

  const handleFillRemaining = (index: number): void => {
    if (expenseTotalMinor === null) return;
    let othersSum = 0;
    for (let i = 0; i < rows.length; i += 1) {
      if (i === index) continue;
      const parsed = parsedAmounts[i];
      if (parsed?.ok) {
        othersSum += parsed.amountMinor;
      }
    }
    const remaining = expenseTotalMinor - othersSum;
    if (remaining > 0) {
      updateRow(index, {
        amountRaw: formatMinorToInputString(remaining, trip.currencyExponent),
      });
    }
  };

  const deltaMinor = expenseTotalMinor !== null ? totalAssignedMinor - expenseTotalMinor : null;

  return (
    <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-slate-900">Funding Allocations</p>
          <p className="mt-0.5 text-xs text-slate-600">
            Specify which Cash Pool or Personal sources paid this bill. Totals must match the
            expense amount exactly. Multiple Cash Pool slices for one contributor are allowed when
            their payment modes differ.
          </p>
        </div>
        <button
          type="button"
          disabled={disabled}
          onClick={handleAddRow}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add funding row
        </button>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-5 text-center text-xs text-slate-600">
          Add at least one funding row or turn off funding allocation to use an ordinary payment
          mode.
        </div>
      ) : (
        <ul className="space-y-3">
          {rows.map((row, index) => {
            const isArchivedContributor =
              row.contributorFriendId !== '' &&
              isFriendArchivedOrLinkArchived(row.contributorFriendId);
            // Mandatory Clarification 2: lock contributor/source/paymentMode for archived historical rows
            // so existing (expenseId, friendId, paymentMode) tuples remain valid under repository rules.
            const lockHistoricalIdentity = Boolean(row.isHistorical && isArchivedContributor);
            const historicalFriend = row.originalContributorFriendId
              ? allFriendsMap.get(row.originalContributorFriendId)
              : undefined;
            const rowAvailable =
              row.sourceType === 'FRIEND_POOL' && row.contributorFriendId
                ? (cashPoolSummary?.balancesByFriendId.get(row.contributorFriendId)
                    ?.availableMinor ?? 0)
                : null;
            const isDuplicate = duplicateRowIndices.has(index);
            const sourceError = fieldErrors[`fundingAllocations[${index}].sourceType`];
            const friendError = fieldErrors[`fundingAllocations[${index}].contributorFriendId`];
            const amountError = fieldErrors[`fundingAllocations[${index}].amountMinor`];
            const modeError = fieldErrors[`fundingAllocations[${index}].paymentMode`];

            const othersSum = parsedAmounts.reduce((acc, p, i) => {
              if (i === index || !p.ok) return acc;
              return acc + p.amountMinor;
            }, 0);
            const canFillRemaining =
              expenseTotalMinor !== null && expenseTotalMinor - othersSum > 0;

            return (
              <li
                key={row.localId}
                className={`space-y-3 rounded-xl border bg-white p-3.5 ${
                  isDuplicate ? 'border-rose-300' : 'border-slate-200'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700">
                    Funding row {index + 1}
                    {lockHistoricalIdentity && (
                      <span className="ml-2 rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                        Historical (Archived)
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    disabled={disabled}
                    aria-label={`Remove funding row ${index + 1}`}
                    onClick={() => removeRow(index)}
                    className="inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                {lockHistoricalIdentity && (
                  <p className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
                    <span>
                      This row references an archived contributor. Contributor and payment mode are
                      locked to preserve historical records. You may adjust the amount or remove
                      the row.
                    </span>
                  </p>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor={`funding-source-${row.localId}`}
                      className="block text-xs font-medium text-slate-700"
                    >
                      Source
                    </label>
                    <select
                      id={`funding-source-${row.localId}`}
                      value={row.sourceType}
                      disabled={disabled || lockHistoricalIdentity}
                      onChange={(event) => {
                        const nextSource = event.target.value as FundingSourceType;
                        updateRow(index, {
                          sourceType: nextSource,
                          contributorFriendId:
                            nextSource === 'FRIEND_POOL'
                              ? row.contributorFriendId || eligibleFriends[0]?.id || ''
                              : row.contributorFriendId,
                        });
                      }}
                      className="mt-1 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100 disabled:bg-slate-100 disabled:text-slate-600"
                    >
                      <option value="FRIEND_POOL">Cash Pool</option>
                      <option value="PERSONAL">Personal</option>
                    </select>
                    {sourceError && (
                      <p role="alert" className="mt-1 text-xs text-rose-700">
                        {sourceError}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor={`funding-contributor-${row.localId}`}
                      className="block text-xs font-medium text-slate-700"
                    >
                      {row.sourceType === 'FRIEND_POOL' ? 'Contributor' : 'Friend (optional)'}
                    </label>
                    <select
                      id={`funding-contributor-${row.localId}`}
                      value={row.contributorFriendId}
                      disabled={disabled || lockHistoricalIdentity}
                      onChange={(event) =>
                        updateRow(index, { contributorFriendId: event.target.value })
                      }
                      className="mt-1 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100 disabled:bg-slate-100 disabled:text-slate-600"
                    >
                      <option value="">
                        {row.sourceType === 'FRIEND_POOL' ? 'Select contributor…' : 'Unspecified'}
                      </option>
                      {lockHistoricalIdentity && row.originalContributorFriendId && (
                        <option value={row.originalContributorFriendId}>
                          {historicalFriend?.displayName ?? 'Unknown friend'} (Archived)
                        </option>
                      )}
                      {eligibleFriends.map((friend) => (
                        <option key={friend.id} value={friend.id}>
                          {friend.displayName}
                        </option>
                      ))}
                    </select>
                    {rowAvailable !== null && (
                      <p className="mt-1 text-[11px] text-slate-500">
                        Available pool:{' '}
                        <span
                          className={`font-mono font-medium tabular-nums ${
                            rowAvailable < 0 ? 'text-rose-700' : 'text-slate-700'
                          }`}
                        >
                          {formatMinorAmount(rowAvailable, trip.currencyCode, trip.currencyExponent)}
                        </span>
                      </p>
                    )}
                    {friendError && (
                      <p role="alert" className="mt-1 text-xs text-rose-700">
                        {friendError}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor={`funding-mode-${row.localId}`}
                      className="block text-xs font-medium text-slate-700"
                    >
                      Payment Mode
                    </label>
                    <select
                      id={`funding-mode-${row.localId}`}
                      value={row.paymentMode}
                      disabled={disabled || lockHistoricalIdentity}
                      onChange={(event) =>
                        updateRow(index, {
                          paymentMode: event.target.value as ExpensePaymentMode | '',
                        })
                      }
                      className="mt-1 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100 disabled:bg-slate-100 disabled:text-slate-600"
                    >
                      {PAYMENT_MODE_OPTIONS.map((option) => (
                        <option key={option.value || 'UNSPECIFIED'} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                    {isDuplicate && (
                      <p role="alert" className="mt-1 text-xs text-rose-700">
                        Duplicate Cash Pool row for the same contributor and payment mode (
                        {row.paymentMode === ''
                          ? 'Unspecified'
                          : PAYMENT_MODE_OPTIONS.find((o) => o.value === row.paymentMode)?.label ??
                            row.paymentMode}
                        ). Pick a different payment mode or merge the amounts.
                      </p>
                    )}
                    {modeError && (
                      <p role="alert" className="mt-1 text-xs text-rose-700">
                        {modeError}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor={`funding-amount-${row.localId}`}
                      className="block text-xs font-medium text-slate-700"
                    >
                      Amount ({trip.currencyCode})
                    </label>
                    <div className="mt-1 flex items-center gap-2">
                      <input
                        id={`funding-amount-${row.localId}`}
                        type="text"
                        inputMode="decimal"
                        disabled={disabled}
                        value={row.amountRaw}
                        onChange={(event) => updateRow(index, { amountRaw: event.target.value })}
                        placeholder={
                          trip.currencyExponent === 0
                            ? '0'
                            : `0.${'0'.repeat(trip.currencyExponent)}`
                        }
                        className="min-h-[48px] min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 text-right font-mono text-sm tabular-nums text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100 disabled:bg-slate-100"
                      />
                      <button
                        type="button"
                        disabled={disabled || !canFillRemaining}
                        onClick={() => handleFillRemaining(index)}
                        className="min-h-[48px] shrink-0 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-brand-800 transition hover:bg-brand-50 disabled:opacity-40"
                      >
                        Fill remaining
                      </button>
                    </div>
                    {amountError && (
                      <p role="alert" className="mt-1 text-xs text-rose-700">
                        {amountError}
                      </p>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Per-contributor remaining pool summary (aggregates multi-mode rows) */}
      {requestedPoolByFriend.size > 0 && (
        <div className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-3 text-xs">
          <p className="font-medium text-slate-700">Contributor pool impact</p>
          <ul className="space-y-1">
            {[...requestedPoolByFriend.entries()].map(([friendId, requestedMinor]) => {
              const name = allFriendsMap.get(friendId)?.displayName ?? 'Unknown friend';
              const availableMinor =
                cashPoolSummary?.balancesByFriendId.get(friendId)?.availableMinor ?? 0;
              const remainingMinor = availableMinor - requestedMinor;
              const isOver = remainingMinor < 0;
              return (
                <li key={friendId} className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-slate-800">{name}</span>
                  <span className="font-mono tabular-nums text-slate-600">
                    Using{' '}
                    {formatMinorAmount(requestedMinor, trip.currencyCode, trip.currencyExponent)} of{' '}
                    {formatMinorAmount(availableMinor, trip.currencyCode, trip.currencyExponent)} ·{' '}
                    <strong className={isOver ? 'text-rose-700' : 'text-emerald-700'}>
                      {isOver
                        ? `Short by ${formatMinorAmount(-remainingMinor, trip.currencyCode, trip.currencyExponent)}`
                        : `${formatMinorAmount(remainingMinor, trip.currencyCode, trip.currencyExponent)} left`}
                    </strong>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Live reconciliation bar */}
      {rows.length > 0 && (
        <div
          aria-live="polite"
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
            expenseTotalMinor !== null && deltaMinor === 0 && allAmountsValid
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <span className="inline-flex items-center gap-1.5">
            {expenseTotalMinor !== null && deltaMinor === 0 && allAmountsValid ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-700" aria-hidden="true" />
            )}
            Funded:{' '}
            <span className="font-mono tabular-nums">
              {formatMinorAmount(totalAssignedMinor, trip.currencyCode, trip.currencyExponent)}
            </span>
            {expenseTotalMinor !== null && (
              <>
                {' '}
                of{' '}
                <span className="font-mono tabular-nums">
                  {formatMinorAmount(expenseTotalMinor, trip.currencyCode, trip.currencyExponent)}
                </span>
              </>
            )}
          </span>
          <span className="font-mono tabular-nums">
            {expenseTotalMinor === null
              ? 'Enter expense amount first'
              : deltaMinor === 0 && allAmountsValid
                ? 'Balanced'
                : deltaMinor !== null && deltaMinor > 0
                  ? `${formatMinorAmount(deltaMinor, trip.currencyCode, trip.currencyExponent)} over`
                  : deltaMinor !== null
                    ? `${formatMinorAmount(-deltaMinor, trip.currencyCode, trip.currencyExponent)} remaining`
                    : 'Incomplete'}
          </span>
        </div>
      )}

      {fieldErrors.fundingAllocations && (
        <p role="alert" className="text-xs text-rose-700">
          {fieldErrors.fundingAllocations}
        </p>
      )}
    </div>
  );
}

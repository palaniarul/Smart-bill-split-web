import { useMemo, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  CreditCard,
  Pencil,
  PiggyBank,
  RotateCcw,
  Tag,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import type {
  Category,
  ExpenseFundingAllocation,
  Friend,
  Trip,
} from '../../domain/entities/types';
import { sortAllocationsDeterministic } from '../../domain/cashPool/cashPoolEngine';
import { formatMinorAmount } from '../../domain/expenses/moneyAndSplits';
import type { ExpenseWithParticipants } from '../../data/repositories/interfaces';
import {
  formatFundingErrorMessage,
  formatFundingSourceLabel,
  formatPaymentModeLabel,
} from '../cashPool/cashPoolLabels';
import { ConfirmDialog } from '../shared/ConfirmDialog';

export interface ExpenseDetailViewProps {
  readonly record: ExpenseWithParticipants;
  readonly trip: Trip;
  readonly allFriendsMap: ReadonlyMap<string, Friend>;
  readonly categories: readonly Category[];
  readonly allocations?: readonly ExpenseFundingAllocation[];
  readonly onOpenCashPool?: (tripId: string) => void;
  readonly onBack: () => void;
  readonly onEditExpense: (expenseId: string) => void;
  readonly onSoftDeleteExpense: (expenseId: string) => Promise<void>;
  readonly onRestoreExpense: (expenseId: string) => Promise<void>;
}

export function ExpenseDetailView({
  record,
  trip,
  allFriendsMap,
  categories,
  allocations = [],
  onOpenCashPool,
  onBack,
  onEditExpense,
  onSoftDeleteExpense,
  onRestoreExpense,
}: ExpenseDetailViewProps): ReactNode {
  const { expense, participants } = record;
  const [confirmKind, setConfirmKind] = useState<'delete' | 'restore' | null>(null);
  const [busy, setBusy] = useState(false);
  const [restoreError, setRestoreError] = useState<{
    readonly message: string;
    readonly showCashPoolLink: boolean;
  } | null>(null);

  const payer = allFriendsMap.get(expense.payerFriendId);
  const category = categories.find((cat) => cat.id === expense.categoryId);
  const isDeleted = expense.deletedAt !== null;
  const isPreTrip = trip.startDate !== null && expense.expenseDate < trip.startDate;

  const participantSum = participants.reduce((acc, p) => acc + p.shareAmountMinor, 0);
  const sortedAllocations = useMemo(
    () => sortAllocationsDeterministic(allocations),
    [allocations],
  );
  const hasAllocations = sortedAllocations.length > 0;
  const hasPoolAllocations = sortedAllocations.some((row) => row.sourceType === 'FRIEND_POOL');
  const allocationSum = sortedAllocations.reduce((acc, row) => acc + row.amountMinor, 0);

  const paymentModeDisplay = hasAllocations
    ? 'Multiple / Per allocation'
    : formatPaymentModeLabel(expense.paymentMode, 'Not specified');

  const handleConfirm = async (): Promise<void> => {
    if (!confirmKind) return;
    setBusy(true);
    setRestoreError(null);
    try {
      if (confirmKind === 'delete') {
        await onSoftDeleteExpense(expense.id);
      } else {
        await onRestoreExpense(expense.id);
      }
      setConfirmKind(null);
    } catch (error: unknown) {
      if (confirmKind === 'restore') {
        const raw = error instanceof Error ? error.message : 'Could not restore expense.';
        setRestoreError({
          message: formatFundingErrorMessage(
            raw,
            allFriendsMap,
            trip.currencyCode,
            trip.currencyExponent,
          ),
          showCashPoolLink: /cash pool/i.test(raw),
        });
      }
      setConfirmKind(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex min-h-[48px] items-center gap-2 rounded-xl px-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to Expenses
      </button>

      {isDeleted && hasPoolAllocations && (
        <div
          role="note"
          className="flex flex-wrap items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <p className="min-w-0 flex-1">
            This funded expense is deleted, so its Cash Pool allocations have been released back to
            contributors&apos; available balances. Restoring it requires enough available funds for
            each Cash Pool contributor.
          </p>
        </div>
      )}

      {restoreError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <span>{restoreError.message}</span>
          {restoreError.showCashPoolLink && onOpenCashPool && (
            <button
              type="button"
              onClick={() => onOpenCashPool(trip.id)}
              className="min-h-[40px] shrink-0 rounded-xl border border-rose-300 bg-white px-3.5 text-xs font-semibold text-rose-800 hover:bg-rose-100"
            >
              Open Cash Pool
            </button>
          )}
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-semibold text-slate-900">{expense.description}</h2>
              {isDeleted && (
                <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-medium text-rose-700">
                  Deleted
                </span>
              )}
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                {expense.splitMethod === 'EQUAL' ? 'Equal split' : 'Custom split'}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {trip.name} · {trip.currencyCode}
            </p>
          </div>
          <p className="font-mono text-2xl font-semibold tabular-nums text-slate-900">
            {formatMinorAmount(expense.totalAmountMinor, trip.currencyCode, trip.currencyExponent)}
          </p>
        </div>

        <dl className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl bg-slate-50 p-3">
            <dt className="flex items-center gap-1 text-xs text-slate-500">
              <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Paid by
            </dt>
            <dd className="mt-1 text-sm font-medium text-slate-900">
              {payer ? payer.displayName : 'Unknown friend'}
              {payer && payer.archivedAt !== null && (
                <span className="ml-1.5 text-xs font-normal text-slate-500">(Archived)</span>
              )}
            </dd>
          </div>

          <div className="rounded-xl bg-slate-50 p-3">
            <dt className="flex items-center gap-1 text-xs text-slate-500">
              <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
              Date
            </dt>
            <dd className="mt-1 font-mono text-sm font-medium tabular-nums text-slate-900">
              {expense.expenseDate}
              {isPreTrip && (
                <span className="ml-2 font-sans text-xs font-normal text-brand-700">Pre-trip</span>
              )}
            </dd>
          </div>

          <div className="rounded-xl bg-slate-50 p-3">
            <dt className="flex items-center gap-1 text-xs text-slate-500">
              <Tag className="h-3.5 w-3.5" aria-hidden="true" />
              Category
            </dt>
            <dd className="mt-1 text-sm font-medium text-slate-900">
              {category ? category.name : 'Uncategorized'}
            </dd>
          </div>

          <div className="rounded-xl bg-slate-50 p-3">
            <dt className="flex items-center gap-1 text-xs text-slate-500">
              <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
              Payment Mode
            </dt>
            <dd className="mt-1 text-sm font-medium text-slate-900">{paymentModeDisplay}</dd>
          </div>
        </dl>

        {expense.notes && (
          <div className="mt-4 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-700">
            <p className="text-xs font-medium text-slate-500">Notes</p>
            <p className="mt-1 leading-relaxed">{expense.notes}</p>
          </div>
        )}

        <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
          {!isDeleted ? (
            <>
              <button
                type="button"
                onClick={() => onEditExpense(expense.id)}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              >
                <Pencil className="h-4 w-4" aria-hidden="true" />
                Edit Expense
              </button>
              <button
                type="button"
                onClick={() => setConfirmKind('delete')}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-medium text-rose-700 transition hover:bg-rose-100"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                Delete Expense
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmKind('restore')}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Restore Expense
            </button>
          )}
        </div>
      </section>

      {hasAllocations && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-base font-semibold text-slate-900">
              <PiggyBank className="h-4 w-4 text-brand-700" aria-hidden="true" />
              Funding Breakdown ({sortedAllocations.length})
            </h3>
            <div className="flex items-center gap-3">
              <span className="font-mono text-xs tabular-nums text-slate-500">
                Sum: {formatMinorAmount(allocationSum, trip.currencyCode, trip.currencyExponent)}
              </span>
              {onOpenCashPool && (
                <button
                  type="button"
                  onClick={() => onOpenCashPool(trip.id)}
                  className="text-xs font-medium text-brand-800 underline underline-offset-2 hover:opacity-80"
                >
                  Open Cash Pool
                </button>
              )}
            </div>
          </div>

          <ul className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200">
            {sortedAllocations.map((allocation) => {
              const contributor = allocation.contributorFriendId
                ? allFriendsMap.get(allocation.contributorFriendId)
                : undefined;
              return (
                <li
                  key={allocation.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          allocation.sourceType === 'FRIEND_POOL'
                            ? 'bg-brand-50 text-brand-800'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {formatFundingSourceLabel(allocation.sourceType)}
                      </span>
                      <span className="text-sm font-medium text-slate-900">
                        {allocation.contributorFriendId === null
                          ? 'Unspecified contributor'
                          : contributor
                            ? contributor.displayName
                            : 'Unknown friend'}
                      </span>
                      {contributor && contributor.archivedAt !== null && (
                        <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                          Archived
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">
                      Mode: {formatPaymentModeLabel(allocation.paymentMode)}
                    </p>
                  </div>
                  <span className="font-mono text-sm font-medium tabular-nums text-slate-900">
                    {formatMinorAmount(
                      allocation.amountMinor,
                      trip.currencyCode,
                      trip.currencyExponent,
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-xs text-slate-500">
            Funding records who paid cash or used pooled money. Net balances remain calculated from
            Paid by, participant shares, and settlements.
          </p>
        </section>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-base font-semibold text-slate-900">
            <Users className="h-4 w-4 text-brand-700" aria-hidden="true" />
            Participant Shares ({participants.length})
          </h3>
          <span className="font-mono text-xs tabular-nums text-slate-500">
            Sum: {formatMinorAmount(participantSum, trip.currencyCode, trip.currencyExponent)}
          </span>
        </div>

        <ul className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200">
          {participants.map((participant) => {
            const friend = allFriendsMap.get(participant.friendId);
            return (
              <li key={participant.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <span className="text-sm font-medium text-slate-900">
                    {friend ? friend.displayName : 'Unknown friend'}
                  </span>
                  {friend && friend.archivedAt !== null && (
                    <span className="ml-2 rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                      Archived
                    </span>
                  )}
                  {participant.friendId === expense.payerFriendId && (
                    <span className="ml-2 text-xs text-brand-700">Also payer</span>
                  )}
                </div>
                <span className="font-mono text-sm font-medium tabular-nums text-slate-900">
                  {formatMinorAmount(
                    participant.shareAmountMinor,
                    trip.currencyCode,
                    trip.currencyExponent,
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <ConfirmDialog
        open={confirmKind !== null}
        title={confirmKind === 'delete' ? `Delete "${expense.description}"?` : `Restore "${expense.description}"?`}
        description={
          confirmKind === 'delete'
            ? hasPoolAllocations
              ? 'This expense will be soft-deleted and excluded from active expenses and balances. Its Cash Pool allocations will be released back to contributors and can be restored only if enough funds remain available.'
              : 'This expense will be soft-deleted and excluded from active expenses and future balances. Historical participant data is preserved and can be restored.'
            : 'This expense will return to the active trip expense list with all original participant shares intact.'
        }
        confirmLabel={confirmKind === 'delete' ? 'Delete Expense' : 'Restore Expense'}
        tone={confirmKind === 'delete' ? 'warning' : 'brand'}
        busy={busy}
        onConfirm={() => void handleConfirm()}
        onCancel={() => {
          if (!busy) setConfirmKind(null);
        }}
      />
    </div>
  );
}

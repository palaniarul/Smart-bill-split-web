import { useMemo, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  Info,
  Pencil,
  PiggyBank,
  Plus,
  RotateCcw,
  Trash2,
  Users,
} from 'lucide-react';
import type {
  CashPoolContribution,
  EntityId,
  Friend,
  Trip,
} from '../../domain/entities/types';
import type { TripCashPoolSummary } from '../../domain/cashPool/cashPoolEngine';
import { formatMinorAmount } from '../../domain/expenses/moneyAndSplits';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { formatPaymentModeLabel } from './cashPoolLabels';

export interface CashPoolViewProps {
  readonly trip: Trip;
  readonly summary: TripCashPoolSummary;
  readonly contributions: readonly CashPoolContribution[];
  readonly allFriendsMap: ReadonlyMap<EntityId, Friend>;
  readonly eligibleContributorCount: number;
  readonly onBack: () => void;
  readonly onAddContribution: () => void;
  readonly onEditContribution: (contributionId: EntityId) => void;
  readonly onSoftDeleteContribution: (contributionId: EntityId) => Promise<void>;
  readonly onRestoreContribution: (contributionId: EntityId) => Promise<void>;
}

export function CashPoolView({
  trip,
  summary,
  contributions,
  allFriendsMap,
  eligibleContributorCount,
  onBack,
  onAddContribution,
  onEditContribution,
  onSoftDeleteContribution,
  onRestoreContribution,
}: CashPoolViewProps): ReactNode {
  const [statusFilter, setStatusFilter] = useState<'active' | 'deleted'>('active');
  const [confirmAction, setConfirmAction] = useState<{
    readonly kind: 'delete' | 'restore';
    readonly contribution: CashPoolContribution;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const isArchivedTrip = trip.archivedAt !== null;

  const activeContributions = useMemo(
    () => contributions.filter((item) => item.deletedAt === null),
    [contributions],
  );
  const deletedContributions = useMemo(
    () => contributions.filter((item) => item.deletedAt !== null),
    [contributions],
  );

  const visibleContributions =
    statusFilter === 'active' ? activeContributions : deletedContributions;

  const sortedBalanceRows = useMemo(() => {
    return [...summary.rows].sort((a, b) => {
      const nameA = allFriendsMap.get(a.friendId)?.displayName ?? a.friendId;
      const nameB = allFriendsMap.get(b.friendId)?.displayName ?? b.friendId;
      return nameA.localeCompare(nameB, undefined, { sensitivity: 'base' });
    });
  }, [summary.rows, allFriendsMap]);

  const handleConfirm = async (): Promise<void> => {
    if (!confirmAction) return;
    setConfirmBusy(true);
    try {
      if (confirmAction.kind === 'delete') {
        await onSoftDeleteContribution(confirmAction.contribution.id);
      } else {
        await onRestoreContribution(confirmAction.contribution.id);
      }
      setConfirmAction(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  const confirmFriendName = confirmAction
    ? (allFriendsMap.get(confirmAction.contribution.friendId)?.displayName ?? 'Unknown friend')
    : '';
  const confirmAmountLabel = confirmAction
    ? formatMinorAmount(
        confirmAction.contribution.amountMinor,
        trip.currencyCode,
        trip.currencyExponent,
      )
    : '';

  return (
    <div className="space-y-5">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex min-h-[48px] items-center gap-2 rounded-xl px-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to Trip
      </button>

      {/* Header & KPI summary strip */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="flex items-center gap-2 text-xl font-semibold text-slate-900">
              <PiggyBank className="h-5 w-5 text-brand-700" aria-hidden="true" />
              Cash Pool — {trip.name}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Local-only trip fund · {trip.currencyCode} ({trip.currencyExponent} decimals)
            </p>
          </div>
          {!isArchivedTrip && eligibleContributorCount > 0 && (
            <button
              type="button"
              onClick={onAddContribution}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-brand-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-800"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add Contribution
            </button>
          )}
        </div>

        {isArchivedTrip && (
          <div
            role="note"
            className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900"
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <p>
              <strong>Archived trip:</strong> Adding new contributions is blocked. Existing
              contributions can still be edited, soft-deleted, or restored subject to pool balance
              guards so available funds never drop below zero.
            </p>
          </div>
        )}

        <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl bg-slate-50 p-3.5">
            <dt className="text-xs text-slate-500">Total Contributed</dt>
            <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900">
              {formatMinorAmount(
                summary.totalContributedMinor,
                trip.currencyCode,
                trip.currencyExponent,
              )}
            </dd>
          </div>
          <div className="rounded-xl bg-slate-50 p-3.5">
            <dt className="text-xs text-slate-500">Total Allocated</dt>
            <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900">
              {formatMinorAmount(
                summary.totalAllocatedMinor,
                trip.currencyCode,
                trip.currencyExponent,
              )}
            </dd>
          </div>
          <div className="rounded-xl bg-brand-50 p-3.5 ring-1 ring-brand-100">
            <dt className="text-xs font-medium text-brand-800">Total Available</dt>
            <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-brand-800">
              {formatMinorAmount(
                summary.totalAvailableMinor,
                trip.currencyCode,
                trip.currencyExponent,
              )}
            </dd>
          </div>
        </dl>

        <p className="mt-3 text-xs leading-relaxed text-slate-500">
          <strong>Available = Contributed − Allocated</strong>, derived live from active
          contributions and active expense funding allocations. Cash Pool records are separate from
          expense payers, participant shares, and split balances.
        </p>
      </section>

      {/* Per-friend available pool balances */}
      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900">
          <Users className="h-4 w-4 text-brand-700" aria-hidden="true" />
          Contributor Balances ({sortedBalanceRows.length})
        </h3>

        {sortedBalanceRows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center">
            <PiggyBank className="mx-auto h-7 w-7 text-slate-400" aria-hidden="true" />
            <p className="mt-2 text-sm font-medium text-slate-700">
              No Cash Pool contributions recorded yet.
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Cash Pool is optional. Add a contribution if friends deposit money upfront to fund
              trip expenses.
            </p>
            {!isArchivedTrip && eligibleContributorCount > 0 && (
              <button
                type="button"
                onClick={onAddContribution}
                className="mt-4 min-h-[48px] rounded-xl bg-brand-700 px-4 text-sm font-medium text-white hover:bg-brand-800"
              >
                Add First Contribution
              </button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {sortedBalanceRows.map((row) => {
              const friend = allFriendsMap.get(row.friendId);
              const name = friend ? friend.displayName : 'Unknown friend';
              const isArchived = friend?.archivedAt !== null && friend !== undefined;
              return (
                <li
                  key={row.friendId}
                  className="flex flex-wrap items-center justify-between gap-3 p-3.5 sm:px-4"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-slate-900">{name}</span>
                      {isArchived && (
                        <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                          Archived
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 font-mono text-xs tabular-nums text-slate-500">
                      Contributed{' '}
                      {formatMinorAmount(
                        row.totalContributedMinor,
                        trip.currencyCode,
                        trip.currencyExponent,
                      )}{' '}
                      · Allocated{' '}
                      {formatMinorAmount(
                        row.totalAllocatedMinor,
                        trip.currencyCode,
                        trip.currencyExponent,
                      )}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-[11px] text-slate-500">Available</p>
                    <p className="font-mono text-sm font-semibold tabular-nums text-brand-800">
                      {formatMinorAmount(
                        row.availableMinor,
                        trip.currencyCode,
                        trip.currencyExponent,
                      )}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Contribution History */}
      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-slate-900">Contribution History</h3>
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
            <button
              type="button"
              aria-pressed={statusFilter === 'active'}
              onClick={() => setStatusFilter('active')}
              className={`min-h-[40px] rounded-lg px-3.5 text-xs font-medium transition ${
                statusFilter === 'active'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Active ({activeContributions.length})
            </button>
            <button
              type="button"
              aria-pressed={statusFilter === 'deleted'}
              onClick={() => setStatusFilter('deleted')}
              className={`inline-flex min-h-[40px] items-center gap-1 rounded-lg px-3.5 text-xs font-medium transition ${
                statusFilter === 'deleted'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Deleted ({deletedContributions.length})
            </button>
          </div>
        </div>

        {!isArchivedTrip && eligibleContributorCount === 0 && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
            Add at least one active friend to this trip before recording new Cash Pool
            contributions.
          </p>
        )}

        {visibleContributions.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center text-sm text-slate-600">
            {statusFilter === 'deleted'
              ? 'No deleted contributions.'
              : 'No active contributions yet.'}
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {visibleContributions.map((contribution) => {
              const friend = allFriendsMap.get(contribution.friendId);
              const name = friend ? friend.displayName : 'Unknown friend';
              const isFriendArchived = friend?.archivedAt !== null && friend !== undefined;
              const isDeleted = contribution.deletedAt !== null;
              return (
                <li
                  key={contribution.id}
                  className="flex flex-wrap items-start justify-between gap-3 p-3.5 sm:px-4"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`font-medium ${
                          isDeleted ? 'text-slate-500 line-through' : 'text-slate-900'
                        }`}
                      >
                        {name}
                      </span>
                      {isFriendArchived && (
                        <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                          Archived
                        </span>
                      )}
                      {isDeleted && (
                        <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-medium text-rose-700">
                          Deleted
                        </span>
                      )}
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                        {formatPaymentModeLabel(contribution.paymentMethod)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      <span className="font-mono tabular-nums">
                        {contribution.contributionDate}
                      </span>
                      {contribution.notes ? ` · ${contribution.notes}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`font-mono text-sm font-semibold tabular-nums ${
                        isDeleted ? 'text-slate-400 line-through' : 'text-slate-900'
                      }`}
                    >
                      {formatMinorAmount(
                        contribution.amountMinor,
                        trip.currencyCode,
                        trip.currencyExponent,
                      )}
                    </span>
                    {!isDeleted ? (
                      <>
                        <button
                          type="button"
                          onClick={() => onEditContribution(contribution.id)}
                          aria-label={`Edit contribution from ${name}`}
                          className="inline-flex min-h-[48px] items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmAction({ kind: 'delete', contribution })
                          }
                          aria-label={`Delete contribution from ${name}`}
                          className="inline-flex min-h-[48px] items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 text-xs font-medium text-rose-700 transition hover:bg-rose-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Delete
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmAction({ kind: 'restore', contribution })
                        }
                        aria-label={`Restore contribution from ${name}`}
                        className="inline-flex min-h-[48px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-100"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        Restore
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <ConfirmDialog
        open={confirmAction !== null}
        title={
          confirmAction?.kind === 'delete'
            ? `Delete ${confirmAmountLabel} contribution from ${confirmFriendName}?`
            : `Restore ${confirmAmountLabel} contribution from ${confirmFriendName}?`
        }
        description={
          confirmAction?.kind === 'delete'
            ? 'This contribution will be soft-deleted and preserved in history. Deletion is blocked if active Cash Pool expenses depend on these funds.'
            : 'This contribution will return to active Cash Pool balances after confirming the trip and friend still exist.'
        }
        confirmLabel={
          confirmAction?.kind === 'delete' ? 'Delete Contribution' : 'Restore Contribution'
        }
        tone={confirmAction?.kind === 'delete' ? 'warning' : 'brand'}
        busy={confirmBusy}
        onConfirm={() => void handleConfirm()}
        onCancel={() => {
          if (!confirmBusy) setConfirmAction(null);
        }}
      />
    </div>
  );
}

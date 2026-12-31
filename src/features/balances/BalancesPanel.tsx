import { useMemo, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  PiggyBank,
  Receipt,
  Scale,
  Search,
  Users,
  WalletCards,
} from 'lucide-react';
import type { Trip } from '../../domain/entities/types';
import {
  formatSignedMinorAmount,
  getBalanceStatusLabel,
  type FriendBalanceRow,
  type FriendBalanceStatus,
  type TripBalanceSummary,
} from '../../domain/balances/balanceEngine';
import { formatMinorAmount } from '../../domain/expenses/moneyAndSplits';

export interface BalancesPanelProps {
  readonly trips: readonly Trip[];
  readonly selectedTrip: Trip | undefined;
  readonly summary: TripBalanceSummary | undefined;
  readonly onSelectTrip: (tripId: string) => void;
  readonly onGoToTrips: () => void;
  readonly onGoToTripExpenses: (tripId: string) => void;
  readonly onGoToTripSettlements?: (tripId: string) => void;
  readonly onGoToTripCashPool?: (tripId: string) => void;
}

type StatusFilter = 'ALL' | FriendBalanceStatus;

function statusBadgeClasses(status: FriendBalanceStatus): string {
  switch (status) {
    case 'TO_RECEIVE':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'OWES':
      return 'bg-rose-50 text-rose-800 border-rose-200';
    case 'SETTLED':
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

function amountTextClasses(status: FriendBalanceStatus): string {
  switch (status) {
    case 'TO_RECEIVE':
      return 'text-emerald-700';
    case 'OWES':
      return 'text-rose-700';
    case 'SETTLED':
      return 'text-slate-700';
  }
}

export function BalancesPanel({
  trips,
  selectedTrip,
  summary,
  onSelectTrip,
  onGoToTrips,
  onGoToTripExpenses,
  onGoToTripSettlements,
  onGoToTripCashPool,
}: BalancesPanelProps): ReactNode {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedFriendId, setExpandedFriendId] = useState<string | null>(null);

  const counts = useMemo(() => {
    const rows = summary?.rows ?? [];
    return {
      all: rows.length,
      toReceive: rows.filter((row) => row.status === 'TO_RECEIVE').length,
      owes: rows.filter((row) => row.status === 'OWES').length,
      settled: rows.filter((row) => row.status === 'SETTLED').length,
    };
  }, [summary]);

  const visibleRows = useMemo((): readonly FriendBalanceRow[] => {
    const rows = summary?.rows ?? [];
    const query = searchQuery.trim().toLowerCase();
    return rows.filter((row) => {
      if (statusFilter !== 'ALL' && row.status !== statusFilter) return false;
      if (query.length === 0) return true;
      return row.displayName.toLowerCase().includes(query);
    });
  }, [summary, statusFilter, searchQuery]);

  if (trips.length === 0) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xs sm:p-8">
        <WalletCards className="mx-auto h-8 w-8 text-slate-400" aria-hidden="true" />
        <h2 className="mt-3 text-lg font-semibold text-slate-900">Create a trip first</h2>
        <p className="mt-1.5 text-sm text-slate-600">
          Net balances are derived per trip from recorded expenses and settlements.
        </p>
        <button
          type="button"
          onClick={onGoToTrips}
          className="mt-5 min-h-[48px] rounded-xl bg-brand-700 px-5 py-2 text-sm font-medium text-white transition hover:bg-brand-800"
        >
          Go to Trips &amp; Friends
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-5">
      {/* Trip selector & shortcut */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0 flex-1">
            <label htmlFor="balances-trip-select" className="block text-xs font-medium text-slate-500">
              Trip balances
            </label>
            <select
              id="balances-trip-select"
              value={selectedTrip?.id ?? ''}
              onChange={(event) => {
                setExpandedFriendId(null);
                setStatusFilter('ALL');
                setSearchQuery('');
                onSelectTrip(event.target.value);
              }}
              className="mt-1.5 min-h-[48px] w-full max-w-md rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
            >
              {trips.map((trip) => (
                <option key={trip.id} value={trip.id}>
                  {trip.name} ({trip.currencyCode})
                </option>
              ))}
            </select>
          </div>
          {selectedTrip && (
            <div className="flex flex-wrap items-center gap-2">
              {onGoToTripCashPool && (
                <button
                  type="button"
                  onClick={() => onGoToTripCashPool(selectedTrip.id)}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                >
                  <PiggyBank className="h-4 w-4" aria-hidden="true" />
                  Cash Pool
                </button>
              )}
              <button
                type="button"
                onClick={() => onGoToTripExpenses(selectedTrip.id)}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              >
                <Receipt className="h-4 w-4" aria-hidden="true" />
                Manage Expenses
              </button>
              {onGoToTripSettlements && (
                <button
                  type="button"
                  onClick={() => onGoToTripSettlements(selectedTrip.id)}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-brand-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-800"
                >
                  <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                  Settle Up
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      {selectedTrip && summary && (
        <>
          {/* Reconciliation alert if any invariant fails */}
          {!summary.invariants.allPassed && (
            <div
              role="alert"
              className="space-y-2 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"
            >
              <div className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="h-5 w-5 shrink-0 text-rose-700" aria-hidden="true" />
                Ledger reconciliation issue detected
              </div>
              <ul className="list-disc space-y-1 pl-5 text-xs">
                {summary.issues.map((issue, idx) => (
                  <li key={idx}>{issue}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Trip totals strip */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                <Scale className="h-5 w-5 text-brand-700" aria-hidden="true" />
                Ledger Reconciliation
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
                  summary.invariants.allPassed
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-rose-200 bg-rose-50 text-rose-800'
                }`}
              >
                {summary.invariants.allPassed ? (
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {summary.invariants.allPassed
                  ? `Balanced (sum = ${formatMinorAmount(0, summary.currencyCode, summary.currencyExponent)})`
                  : `Drift detected (sum = ${formatSignedMinorAmount(summary.netBalanceSumMinor, summary.currencyCode, summary.currencyExponent)})`}
              </span>
            </div>

            <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl bg-slate-50 p-3.5">
                <dt className="text-xs text-slate-500">Total spent</dt>
                <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900">
                  {formatMinorAmount(
                    summary.totalSpentMinor,
                    summary.currencyCode,
                    summary.currencyExponent,
                  )}
                </dd>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {summary.activeExpenseCount} active{' '}
                  {summary.activeExpenseCount === 1 ? 'expense' : 'expenses'}
                  {summary.deletedExpenseCount > 0 ? ` · ${summary.deletedExpenseCount} deleted` : ''}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3.5">
                <dt className="text-xs text-slate-500">Total to receive</dt>
                <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-emerald-700">
                  {formatSignedMinorAmount(
                    summary.totalToReceiveMinor,
                    summary.currencyCode,
                    summary.currencyExponent,
                  )}
                </dd>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {counts.toReceive} {counts.toReceive === 1 ? 'friend' : 'friends'}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3.5">
                <dt className="text-xs text-slate-500">Total owed</dt>
                <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-rose-700">
                  {summary.totalOwedMinor > 0
                    ? formatSignedMinorAmount(
                        -summary.totalOwedMinor,
                        summary.currencyCode,
                        summary.currencyExponent,
                      )
                    : formatMinorAmount(0, summary.currencyCode, summary.currencyExponent)}
                </dd>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {counts.owes} {counts.owes === 1 ? 'friend' : 'friends'}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3.5">
                <dt className="text-xs text-slate-500">Settlements recorded</dt>
                <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900">
                  {formatMinorAmount(
                    summary.totalSettlementsMinor,
                    summary.currencyCode,
                    summary.currencyExponent,
                  )}
                </dd>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {summary.activeSettlementCount} active{' '}
                  {summary.activeSettlementCount === 1 ? 'settlement' : 'settlements'}
                </p>
              </div>
            </dl>

            {/* Explicit sign convention legend */}
            <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-slate-100 pt-3.5 text-xs text-slate-600">
              <span className="font-medium text-slate-700">Sign legend:</span>
              <span>
                <strong className="font-mono text-emerald-700">+</strong> To receive (owed money by
                group)
              </span>
              <span>
                <strong className="font-mono text-rose-700">−</strong> Owes (owes money to group)
              </span>
              <span>
                <strong className="font-mono text-slate-700">0</strong> Settled
              </span>
            </div>
            <p className="mt-2.5 text-xs text-slate-500">
              Net balances reflect Paid by, participant shares, and settlements only — separate from
              Cash Pool contributions and funding allocations.
            </p>
          </section>

          {/* Per-friend net balances */}
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                role="group"
                aria-label="Filter balances by status"
                className="inline-flex flex-wrap rounded-xl border border-slate-200 bg-slate-50 p-1"
              >
                {(
                  [
                    ['ALL', `All (${counts.all})`],
                    ['TO_RECEIVE', `To receive (${counts.toReceive})`],
                    ['OWES', `Owes (${counts.owes})`],
                    ['SETTLED', `Settled (${counts.settled})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={statusFilter === key}
                    onClick={() => setStatusFilter(key)}
                    className={`min-h-[38px] rounded-lg px-3 text-xs font-medium transition ${
                      statusFilter === key
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="relative min-w-[180px] flex-1 sm:max-w-[240px]">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="Search friend…"
                  className="min-h-[40px] w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-xs text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
                />
              </div>
            </div>

            {summary.rows.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center">
                <Users className="mx-auto h-7 w-7 text-slate-400" aria-hidden="true" />
                <p className="mt-2 text-sm font-medium text-slate-700">
                  No friends or expenses in this trip yet.
                </p>
                <button
                  type="button"
                  onClick={onGoToTrips}
                  className="mt-4 min-h-[44px] rounded-xl bg-brand-700 px-4 text-sm font-medium text-white hover:bg-brand-800"
                >
                  Add Friends to Trip
                </button>
              </div>
            ) : visibleRows.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center text-sm text-slate-600">
                No friends match your current filter.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {visibleRows.map((row) => {
                  const isExpanded = expandedFriendId === row.friendId;
                  return (
                    <li key={row.friendId}>
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() =>
                          setExpandedFriendId((prev) => (prev === row.friendId ? null : row.friendId))
                        }
                        className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-slate-50"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-slate-900">{row.displayName}</span>
                            {row.isArchived && (
                              <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                                Archived
                              </span>
                            )}
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClasses(row.status)}`}
                            >
                              {getBalanceStatusLabel(row.status)}
                            </span>
                          </div>
                          <p className="mt-0.5 font-mono text-xs tabular-nums text-slate-500">
                            Paid{' '}
                            {formatMinorAmount(
                              row.totalPaidMinor,
                              summary.currencyCode,
                              summary.currencyExponent,
                            )}{' '}
                            · Share{' '}
                            {formatMinorAmount(
                              row.totalShareMinor,
                              summary.currencyCode,
                              summary.currencyExponent,
                            )}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <span
                            className={`font-mono text-sm font-semibold tabular-nums ${amountTextClasses(row.status)}`}
                          >
                            {formatSignedMinorAmount(
                              row.netBalanceMinor,
                              summary.currencyCode,
                              summary.currencyExponent,
                            )}
                          </span>
                          {isExpanded ? (
                            <ChevronUp className="h-4 w-4 text-slate-400" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="h-4 w-4 text-slate-400" aria-hidden="true" />
                          )}
                        </div>
                      </button>

                      {isExpanded && (
                        <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-3">
                          <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-5">
                            <div>
                              <dt className="text-slate-500">Total paid</dt>
                              <dd className="mt-0.5 font-mono font-medium tabular-nums text-slate-900">
                                {formatMinorAmount(
                                  row.totalPaidMinor,
                                  summary.currencyCode,
                                  summary.currencyExponent,
                                )}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-slate-500">Total share</dt>
                              <dd className="mt-0.5 font-mono font-medium tabular-nums text-slate-900">
                                −
                                {formatMinorAmount(
                                  row.totalShareMinor,
                                  summary.currencyCode,
                                  summary.currencyExponent,
                                )}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-slate-500">Settlements sent</dt>
                              <dd className="mt-0.5 font-mono font-medium tabular-nums text-slate-900">
                                +
                                {formatMinorAmount(
                                  row.settlementsSentMinor,
                                  summary.currencyCode,
                                  summary.currencyExponent,
                                )}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-slate-500">Settlements received</dt>
                              <dd className="mt-0.5 font-mono font-medium tabular-nums text-slate-900">
                                −
                                {formatMinorAmount(
                                  row.settlementsReceivedMinor,
                                  summary.currencyCode,
                                  summary.currencyExponent,
                                )}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-slate-500">Net balance</dt>
                              <dd
                                className={`mt-0.5 font-mono font-semibold tabular-nums ${amountTextClasses(row.status)}`}
                              >
                                {formatSignedMinorAmount(
                                  row.netBalanceMinor,
                                  summary.currencyCode,
                                  summary.currencyExponent,
                                )}
                              </dd>
                            </div>
                          </dl>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            <p className="text-xs text-slate-500">
              Use <strong>Settle Up</strong> to view advisory minimum-transfer suggestions, open UPI
              payment links, or record explicit settlements.
            </p>
          </section>
        </>
      )}
    </div>
  );
}

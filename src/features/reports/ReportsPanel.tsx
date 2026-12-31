import { useMemo, type ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  CheckCircle2,
  CreditCard,
  PieChart,
  PiggyBank,
  Scale,
  Users,
  WalletCards,
} from 'lucide-react';
import type { Trip } from '../../domain/entities/types';
import { formatSignedMinorAmount } from '../../domain/balances/balanceEngine';
import type { TripCashPoolSummary } from '../../domain/cashPool/cashPoolEngine';
import { formatMinorAmount } from '../../domain/expenses/moneyAndSplits';
import {
  formatBasisPointsPercent,
  type TripReportSummary,
} from '../../domain/reports/tripReports';
import type { PaymentModeBreakdownRow } from '../cashPool/cashPoolLabels';

export interface ReportsPanelProps {
  readonly trips: readonly Trip[];
  readonly selectedTrip: Trip | undefined;
  readonly report: TripReportSummary | undefined;
  readonly cashPoolSummary?: TripCashPoolSummary;
  readonly paymentModeBreakdown?: readonly PaymentModeBreakdownRow[];
  readonly onSelectTrip: (tripId: string) => void;
  readonly onGoToTrips: () => void;
  readonly onGoToTripBalances: (tripId: string) => void;
  readonly onGoToTripSettlements: (tripId: string) => void;
  readonly onGoToTripCashPool?: (tripId: string) => void;
}

function ratioToViewBoxWidth(value: number, maxValue: number): number {
  if (maxValue <= 0 || value <= 0) return 0;
  const scaled = Number((BigInt(value) * 1000n) / BigInt(maxValue)) / 10;
  return Math.max(0, Math.min(100, scaled));
}

function BarTrack({
  value,
  maxValue,
  fillClassName,
  label,
}: {
  readonly value: number;
  readonly maxValue: number;
  readonly fillClassName: string;
  readonly label: string;
}): ReactNode {
  const width = ratioToViewBoxWidth(value, maxValue);
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox="0 0 100 6"
      preserveAspectRatio="none"
      className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100"
    >
      <rect x="0" y="0" width={width} height="6" rx="3" className={fillClassName} />
    </svg>
  );
}

export function ReportsPanel({
  trips,
  selectedTrip,
  report,
  cashPoolSummary,
  paymentModeBreakdown,
  onSelectTrip,
  onGoToTrips,
  onGoToTripBalances,
  onGoToTripSettlements,
  onGoToTripCashPool,
}: ReportsPanelProps): ReactNode {
  const maxFriendAmount = useMemo(() => {
    if (!report) return 0;
    let maxVal = 0;
    for (const row of report.friends) {
      if (row.paidMinor > maxVal) maxVal = row.paidMinor;
      if (row.shareMinor > maxVal) maxVal = row.shareMinor;
    }
    return maxVal;
  }, [report]);

  const maxCategoryAmount = useMemo(() => {
    if (!report) return 0;
    let maxVal = 0;
    for (const cat of report.categories) {
      if (cat.totalMinor > maxVal) maxVal = cat.totalMinor;
    }
    return maxVal;
  }, [report]);

  if (trips.length === 0) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xs sm:p-8">
        <WalletCards className="mx-auto h-8 w-8 text-slate-400" aria-hidden="true" />
        <h2 className="mt-3 text-lg font-semibold text-slate-900">Create a trip first</h2>
        <p className="mt-1.5 text-sm text-slate-600">
          Spending reports and charts are generated directly from each trip&apos;s ledger.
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

  const allReconciled =
    report !== undefined &&
    report.categoryTotalMatchesSpend &&
    report.balanceSummary.invariants.allPassed;

  return (
    <div className="space-y-5">
      {/* Trip selector & shortcuts */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0 flex-1">
            <label htmlFor="reports-trip-select" className="block text-xs font-medium text-slate-500">
              Trip reports
            </label>
            <select
              id="reports-trip-select"
              value={selectedTrip?.id ?? ''}
              onChange={(event) => onSelectTrip(event.target.value)}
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
              <button
                type="button"
                onClick={() => onGoToTripBalances(selectedTrip.id)}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              >
                <Scale className="h-4 w-4" aria-hidden="true" />
                Balances
              </button>
              <button
                type="button"
                onClick={() => onGoToTripSettlements(selectedTrip.id)}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-brand-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-800"
              >
                <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                Settle Up
              </button>
            </div>
          )}
        </div>
      </section>

      {selectedTrip && report && (
        <>
          {/* Summary KPI strip */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                <BarChart3 className="h-5 w-5 text-brand-700" aria-hidden="true" />
                Trip Spend Summary
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
                  allReconciled
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-rose-200 bg-rose-50 text-rose-800'
                }`}
              >
                {allReconciled ? (
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {allReconciled ? 'Reconciled with ledger' : 'Reconciliation check failed'}
              </span>
            </div>

            <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl bg-slate-50 p-3.5">
                <dt className="text-xs text-slate-500">Total spent</dt>
                <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900">
                  {formatMinorAmount(
                    report.balanceSummary.totalSpentMinor,
                    selectedTrip.currencyCode,
                    selectedTrip.currencyExponent,
                  )}
                </dd>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {report.balanceSummary.activeExpenseCount} active{' '}
                  {report.balanceSummary.activeExpenseCount === 1 ? 'expense' : 'expenses'}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3.5">
                <dt className="text-xs text-slate-500">Average expense</dt>
                <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900">
                  {formatMinorAmount(
                    report.averageExpenseMinor,
                    selectedTrip.currencyCode,
                    selectedTrip.currencyExponent,
                  )}
                </dd>
                <p className="mt-0.5 text-[11px] text-slate-500">Integer floor per expense</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3.5">
                <dt className="text-xs text-slate-500">Largest expense</dt>
                <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900">
                  {formatMinorAmount(
                    report.largestExpenseMinor,
                    selectedTrip.currencyCode,
                    selectedTrip.currencyExponent,
                  )}
                </dd>
                <p className="mt-0.5 text-[11px] text-slate-500">Single active entry</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3.5">
                <dt className="text-xs text-slate-500">Settlements recorded</dt>
                <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-emerald-700">
                  {formatMinorAmount(
                    report.balanceSummary.totalSettlementsMinor,
                    selectedTrip.currencyCode,
                    selectedTrip.currencyExponent,
                  )}
                </dd>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {report.balanceSummary.activeSettlementCount} active{' '}
                  {report.balanceSummary.activeSettlementCount === 1 ? 'payment' : 'payments'}
                </p>
              </div>
            </dl>
          </section>

          {/* Spending by Category */}
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                <PieChart className="h-5 w-5 text-brand-700" aria-hidden="true" />
                Spending by Category
              </h2>
              <span className="font-mono text-xs tabular-nums text-slate-500">
                Total:{' '}
                {formatMinorAmount(
                  report.categoryTotalMinor,
                  selectedTrip.currencyCode,
                  selectedTrip.currencyExponent,
                )}
              </span>
            </div>

            {report.categories.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center text-sm text-slate-600">
                No active expenses yet. Add expenses to see category breakdowns.
              </p>
            ) : (
              <ul className="space-y-3.5">
                {report.categories.map((category) => (
                  <li key={category.categoryId ?? '__UNCATEGORIZED__'} className="space-y-1.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                      <div className="min-w-0">
                        <span className="font-medium text-slate-900">{category.categoryName}</span>
                        <span className="ml-2 text-xs text-slate-500">
                          {category.expenseCount}{' '}
                          {category.expenseCount === 1 ? 'expense' : 'expenses'}
                        </span>
                      </div>
                      <div className="flex items-baseline gap-2.5 font-mono tabular-nums">
                        <span className="text-xs text-slate-500">
                          {formatBasisPointsPercent(category.shareBasisPoints)}
                        </span>
                        <span className="font-semibold text-slate-900">
                          {formatMinorAmount(
                            category.totalMinor,
                            selectedTrip.currencyCode,
                            selectedTrip.currencyExponent,
                          )}
                        </span>
                      </div>
                    </div>
                    <BarTrack
                      value={category.totalMinor}
                      maxValue={maxCategoryAmount}
                      fillClassName="fill-brand-600"
                      label={`${category.categoryName}: ${formatBasisPointsPercent(category.shareBasisPoints)} of trip spend`}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Spending by Friend: Paid vs Share */}
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                <Users className="h-5 w-5 text-brand-700" aria-hidden="true" />
                Paid vs Share by Friend
              </h2>
              <div className="flex items-center gap-4 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-brand-600" aria-hidden="true" />
                  Paid
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-slate-400" aria-hidden="true" />
                  Share
                </span>
              </div>
            </div>

            {report.friends.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center text-sm text-slate-600">
                No friends linked to this trip yet.
              </p>
            ) : (
              <ul className="space-y-4">
                {report.friends.map((friend) => (
                  <li key={friend.friendId} className="space-y-1.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                      <span className="font-medium text-slate-900">
                        {friend.displayName}
                        {friend.isArchived && (
                          <span className="ml-2 rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                            Archived
                          </span>
                        )}
                      </span>
                      <span className="font-mono text-xs tabular-nums text-slate-500">
                        Paid {formatBasisPointsPercent(friend.paidShareBasisPoints)} of total
                      </span>
                    </div>
                    <div className="space-y-1">
                      <div className="grid grid-cols-[1fr_auto] items-center gap-3">
                        <BarTrack
                          value={friend.paidMinor}
                          maxValue={maxFriendAmount}
                          fillClassName="fill-brand-600"
                          label={`${friend.displayName} paid ${formatMinorAmount(friend.paidMinor, selectedTrip.currencyCode, selectedTrip.currencyExponent)}`}
                        />
                        <span className="w-28 text-right font-mono text-xs font-medium tabular-nums text-slate-900">
                          {formatMinorAmount(
                            friend.paidMinor,
                            selectedTrip.currencyCode,
                            selectedTrip.currencyExponent,
                          )}
                        </span>
                      </div>
                      <div className="grid grid-cols-[1fr_auto] items-center gap-3">
                        <BarTrack
                          value={friend.shareMinor}
                          maxValue={maxFriendAmount}
                          fillClassName="fill-slate-400"
                          label={`${friend.displayName} share ${formatMinorAmount(friend.shareMinor, selectedTrip.currencyCode, selectedTrip.currencyExponent)}`}
                        />
                        <span className="w-28 text-right font-mono text-xs tabular-nums text-slate-600">
                          {formatMinorAmount(
                            friend.shareMinor,
                            selectedTrip.currencyCode,
                            selectedTrip.currencyExponent,
                          )}
                        </span>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Payer, Share & Settlement Reconciliation Table (S5-2) */}
          {report.friends.length > 0 && (
            <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
              <h2 className="text-base font-semibold text-slate-900">
                Payer, Share &amp; Settlement Summary
              </h2>
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-[600px] divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th scope="col" className="px-4 py-3 font-semibold">
                        Friend
                      </th>
                      <th scope="col" className="px-3 py-3 text-right font-semibold">
                        Paid
                      </th>
                      <th scope="col" className="px-3 py-3 text-right font-semibold">
                        Share
                      </th>
                      <th scope="col" className="px-3 py-3 text-right font-semibold">
                        Sent
                      </th>
                      <th scope="col" className="px-3 py-3 text-right font-semibold">
                        Received
                      </th>
                      <th scope="col" className="px-4 py-3 text-right font-semibold">
                        Net Balance
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {report.friends.map((friend) => (
                      <tr key={friend.friendId}>
                        <td className="px-4 py-3 font-medium text-slate-900">
                          {friend.displayName}
                          {friend.isArchived ? ' (Archived)' : ''}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700">
                          {formatMinorAmount(
                            friend.paidMinor,
                            selectedTrip.currencyCode,
                            selectedTrip.currencyExponent,
                          )}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700">
                          {formatMinorAmount(
                            friend.shareMinor,
                            selectedTrip.currencyCode,
                            selectedTrip.currencyExponent,
                          )}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700">
                          {formatMinorAmount(
                            friend.settlementsSentMinor,
                            selectedTrip.currencyCode,
                            selectedTrip.currencyExponent,
                          )}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700">
                          {formatMinorAmount(
                            friend.settlementsReceivedMinor,
                            selectedTrip.currencyCode,
                            selectedTrip.currencyExponent,
                          )}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-mono font-semibold tabular-nums ${
                            friend.netBalanceMinor > 0
                              ? 'text-emerald-700'
                              : friend.netBalanceMinor < 0
                                ? 'text-rose-700'
                                : 'text-slate-700'
                          }`}
                        >
                          {formatSignedMinorAmount(
                            friend.netBalanceMinor,
                            selectedTrip.currencyCode,
                            selectedTrip.currencyExponent,
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Outstanding Balances Grouped */}
          {report.friends.length > 0 && (
            <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
                <h3 className="text-sm font-semibold text-emerald-900">
                  To receive ({report.outstandingCreditors.length})
                </h3>
                {report.outstandingCreditors.length === 0 ? (
                  <p className="mt-2 text-xs text-emerald-800/80">None</p>
                ) : (
                  <ul className="mt-2.5 space-y-1.5 text-xs">
                    {report.outstandingCreditors.map((row) => (
                      <li key={row.friendId} className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium text-emerald-950">
                          {row.displayName}
                        </span>
                        <span className="shrink-0 font-mono font-semibold tabular-nums text-emerald-800">
                          {formatSignedMinorAmount(
                            row.netBalanceMinor,
                            selectedTrip.currencyCode,
                            selectedTrip.currencyExponent,
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-2xl border border-rose-200 bg-rose-50/60 p-4">
                <h3 className="text-sm font-semibold text-rose-900">
                  Owes ({report.outstandingDebtors.length})
                </h3>
                {report.outstandingDebtors.length === 0 ? (
                  <p className="mt-2 text-xs text-rose-800/80">None</p>
                ) : (
                  <ul className="mt-2.5 space-y-1.5 text-xs">
                    {report.outstandingDebtors.map((row) => (
                      <li key={row.friendId} className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium text-rose-950">
                          {row.displayName}
                        </span>
                        <span className="shrink-0 font-mono font-semibold tabular-nums text-rose-800">
                          {formatSignedMinorAmount(
                            row.netBalanceMinor,
                            selectedTrip.currencyCode,
                            selectedTrip.currencyExponent,
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <h3 className="text-sm font-semibold text-slate-900">
                  Settled ({report.settledFriends.length})
                </h3>
                {report.settledFriends.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-500">None</p>
                ) : (
                  <ul className="mt-2.5 space-y-1.5 text-xs">
                    {report.settledFriends.map((row) => (
                      <li key={row.friendId} className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium text-slate-800">
                          {row.displayName}
                        </span>
                        <span className="shrink-0 font-mono tabular-nums text-slate-600">
                          {formatMinorAmount(
                            0,
                            selectedTrip.currencyCode,
                            selectedTrip.currencyExponent,
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          )}

          {/* Read-only Cash Pool & Payment Mode Summaries (S5-2 — non-double-counting) */}
          {(cashPoolSummary || paymentModeBreakdown) && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {cashPoolSummary && (
                <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                      <PiggyBank className="h-5 w-5 text-brand-700" aria-hidden="true" />
                      Cash Pool Summary
                    </h2>
                    {onGoToTripCashPool && (
                      <button
                        type="button"
                        onClick={() => onGoToTripCashPool(selectedTrip.id)}
                        className="text-xs font-medium text-brand-800 underline underline-offset-2 hover:opacity-80"
                      >
                        Open Cash Pool
                      </button>
                    )}
                  </div>
                  <dl className="grid grid-cols-3 gap-2.5">
                    <div className="rounded-xl bg-slate-50 p-3">
                      <dt className="text-[11px] text-slate-500">Contributed</dt>
                      <dd className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900">
                        {formatMinorAmount(
                          cashPoolSummary.totalContributedMinor,
                          selectedTrip.currencyCode,
                          selectedTrip.currencyExponent,
                        )}
                      </dd>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <dt className="text-[11px] text-slate-500">Allocated</dt>
                      <dd className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900">
                        {formatMinorAmount(
                          cashPoolSummary.totalAllocatedMinor,
                          selectedTrip.currencyCode,
                          selectedTrip.currencyExponent,
                        )}
                      </dd>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <dt className="text-[11px] text-slate-500">Available</dt>
                      <dd
                        className={`mt-1 font-mono text-sm font-semibold tabular-nums ${
                          cashPoolSummary.totalAvailableMinor < 0
                            ? 'text-rose-700'
                            : 'text-emerald-700'
                        }`}
                      >
                        {formatMinorAmount(
                          cashPoolSummary.totalAvailableMinor,
                          selectedTrip.currencyCode,
                          selectedTrip.currencyExponent,
                        )}
                      </dd>
                    </div>
                  </dl>
                  <p className="text-xs text-slate-500">
                    Read-only view of pooled funds. Separate from Paid by, participant shares, and
                    net balances.
                  </p>
                </section>
              )}

              {paymentModeBreakdown && (
                <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                      <CreditCard className="h-5 w-5 text-brand-700" aria-hidden="true" />
                      Payment Mode Breakdown
                    </h2>
                    <span className="font-mono text-xs tabular-nums text-slate-500">
                      Total:{' '}
                      {formatMinorAmount(
                        paymentModeBreakdown.reduce((acc, row) => acc + row.totalMinor, 0),
                        selectedTrip.currencyCode,
                        selectedTrip.currencyExponent,
                      )}
                    </span>
                  </div>
                  <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {paymentModeBreakdown.map((row) => (
                      <li
                        key={row.key}
                        className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm"
                      >
                        <div className="min-w-0">
                          <span className="font-medium text-slate-900">{row.label}</span>
                          <span className="ml-2 text-xs text-slate-500">
                            {row.expenseCount} {row.expenseCount === 1 ? 'expense' : 'expenses'}
                          </span>
                        </div>
                        <span className="font-mono text-sm font-medium tabular-nums text-slate-900">
                          {formatMinorAmount(
                            row.totalMinor,
                            selectedTrip.currencyCode,
                            selectedTrip.currencyExponent,
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs text-slate-500">
                    Each active expense is counted once. Multi-mode and Cash Pool funded expenses
                    appear under <strong>Allocated / Multi-mode</strong> so totals never
                    double-count.
                  </p>
                </section>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

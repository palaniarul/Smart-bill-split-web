import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Eye,
  Link2Off,
  Receipt,
  Scale,
  Users,
  WalletCards,
} from 'lucide-react';
import {
  formatSignedMinorAmount,
  getBalanceStatusLabel,
} from '../../domain/balances/balanceEngine';
import { formatMinorAmount } from '../../domain/expenses/moneyAndSplits';
import {
  buildUpiPaymentLink,
  suggestMinimumTransfers,
} from '../../domain/settlements/settlementEngine';
import {
  subscribeToSharedTrip,
  type SharedTripSubscriptionCallbacks,
} from '../../data/cloud/cloudTripService';
import type { ReconstructedSharedLedger } from '../../data/cloud/cloudMappers';

export interface SharedTripViewProps {
  readonly shareToken: string;
  readonly subscribeFn?: (
    shareToken: string,
    callbacks: SharedTripSubscriptionCallbacks,
  ) => () => void;
  readonly onOpenAppHome?: () => void;
}

type SharedViewState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly ledger: ReconstructedSharedLedger }
  | { readonly kind: 'unavailable'; readonly reason: 'invalid_token' | 'revoked_or_expired' | 'error'; readonly message?: string };

export function SharedTripView({
  shareToken,
  subscribeFn = subscribeToSharedTrip,
  onOpenAppHome,
}: SharedTripViewProps): ReactNode {
  const [state, setState] = useState<SharedViewState>({ kind: 'loading' });

  useEffect(() => {
    setState({ kind: 'loading' });
    const unsubscribe = subscribeFn(shareToken, {
      onData: (ledger) => {
        setState({ kind: 'ready', ledger });
      },
      onUnavailable: (reason, message) => {
        setState({ kind: 'unavailable', reason, message });
      },
    });
    return () => {
      unsubscribe();
    };
  }, [shareToken, subscribeFn]);

  const friendMap = useMemo(() => {
    const map = new Map<string, { displayName: string; paymentHandle: string | null }>();
    if (state.kind === 'ready') {
      for (const friend of state.ledger.friends) {
        map.set(friend.id, {
          displayName: friend.displayName,
          paymentHandle: friend.paymentHandle,
        });
      }
    }
    return map;
  }, [state]);

  const categoryMap = useMemo(() => {
    const map = new Map<string, string>();
    if (state.kind === 'ready') {
      for (const cat of state.ledger.categories) {
        map.set(cat.id, cat.name);
      }
    }
    return map;
  }, [state]);

  const participantsByExpense = useMemo(() => {
    const map = new Map<string, { friendId: string; shareAmountMinor: number }[]>();
    if (state.kind === 'ready') {
      for (const part of state.ledger.expenseParticipants) {
        const list = map.get(part.expenseId);
        if (list) {
          list.push({ friendId: part.friendId, shareAmountMinor: part.shareAmountMinor });
        } else {
          map.set(part.expenseId, [
            { friendId: part.friendId, shareAmountMinor: part.shareAmountMinor },
          ]);
        }
      }
    }
    return map;
  }, [state]);

  const activeExpenses = useMemo(() => {
    if (state.kind !== 'ready') return [];
    return state.ledger.expenses
      .filter((expense) => expense.deletedAt === null)
      .sort((a, b) => b.expenseDate.localeCompare(a.expenseDate) || b.updatedAt.localeCompare(a.updatedAt));
  }, [state]);

  const activeSettlements = useMemo(() => {
    if (state.kind !== 'ready') return [];
    return state.ledger.settlements
      .filter((settlement) => settlement.deletedAt === null)
      .sort(
        (a, b) =>
          b.settlementDate.localeCompare(a.settlementDate) || b.updatedAt.localeCompare(a.updatedAt),
      );
  }, [state]);

  const suggestedTransfers = useMemo(() => {
    if (state.kind !== 'ready') return [];
    return suggestMinimumTransfers(state.ledger.balanceSummary.rows);
  }, [state]);

  if (state.kind === 'loading') {
    return (
      <div className="min-h-screen bg-slate-50 px-4 py-12 text-slate-900">
        <div className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs">
          <p className="text-sm font-medium text-slate-600">Loading shared trip snapshot…</p>
        </div>
      </div>
    );
  }

  if (state.kind === 'unavailable') {
    return (
      <div className="min-h-screen bg-slate-50 px-4 py-12 text-slate-900">
        <div
          role="alert"
          className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs"
        >
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-700">
            <Link2Off className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-lg font-semibold text-slate-900">Sharing link unavailable</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            {state.reason === 'error'
              ? state.message || 'Unable to load this shared trip right now. Please try again.'
              : 'This sharing link is invalid, expired, or has been revoked by the trip manager.'}
          </p>
          {onOpenAppHome && (
            <button
              type="button"
              onClick={onOpenAppHome}
              className="mt-6 min-h-[48px] rounded-xl bg-brand-700 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-brand-800"
            >
              Open Smart Split Bills
            </button>
          )}
        </div>
      </div>
    );
  }

  const { ledger } = state;
  const { trip, balanceSummary } = ledger;
  const currency = trip.currencyCode;
  const exponent = trip.currencyExponent;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-700 text-xs font-bold text-white">
              SS
            </div>
            <div>
              <p className="text-sm font-semibold leading-tight text-slate-900">
                Smart Split Bills
              </p>
              <p className="text-[11px] text-slate-500">Live shared trip summary</p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-xs font-medium text-brand-800">
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            Read-Only Shared View
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-6 px-4 py-6 sm:py-8">
        {/* Trip Summary */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-semibold text-slate-900">{trip.name}</h1>
              {trip.description && (
                <p className="mt-1 text-sm text-slate-600">{trip.description}</p>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-700">
                  {currency}
                </span>
                {(trip.startDate || trip.endDate) && (
                  <span className="inline-flex items-center gap-1">
                    <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                    {trip.startDate ?? '—'} → {trip.endDate ?? '—'}
                  </span>
                )}
                <span className="inline-flex items-center gap-1">
                  <Users className="h-3.5 w-3.5" aria-hidden="true" />
                  {ledger.friends.filter((f) => f.archivedAt === null).length} friends
                </span>
              </div>
            </div>
            {ledger.updatedAt && (
              <p className="text-[11px] text-slate-500">
                Updated {ledger.updatedAt.toLocaleString()}
              </p>
            )}
          </div>

          <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl bg-slate-50 p-3">
              <dt className="text-xs text-slate-500">Total spent</dt>
              <dd className="mt-1 text-base font-semibold text-slate-900">
                {formatMinorAmount(balanceSummary.totalSpentMinor, currency, exponent)}
              </dd>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <dt className="text-xs text-slate-500">Active expenses</dt>
              <dd className="mt-1 text-base font-semibold text-slate-900">
                {balanceSummary.activeExpenseCount}
              </dd>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <dt className="text-xs text-slate-500">Settled payments</dt>
              <dd className="mt-1 text-base font-semibold text-slate-900">
                {formatMinorAmount(balanceSummary.totalSettlementsMinor, currency, exponent)}
              </dd>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <dt className="text-xs text-slate-500">Ledger integrity</dt>
              <dd className="mt-1 flex items-center gap-1 text-xs font-semibold text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                {balanceSummary.invariants.allPassed ? 'Balanced' : 'Check pending'}
              </dd>
            </div>
          </dl>
        </section>

        {/* Balances */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex items-center gap-2">
            <Scale className="h-5 w-5 text-brand-700" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-900">Balances</h2>
          </div>
          {balanceSummary.rows.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">No friend balances yet.</p>
          ) : (
            <ul className="mt-4 divide-y divide-slate-100">
              {balanceSummary.rows.map((row) => (
                <li key={row.friendId} className="flex items-center justify-between gap-3 py-3">
                  <div>
                    <p className="text-sm font-medium text-slate-900">
                      {row.displayName}
                      {row.isArchived && (
                        <span className="ml-2 text-xs font-normal text-slate-400">(archived)</span>
                      )}
                    </p>
                    <p className="text-xs text-slate-500">{getBalanceStatusLabel(row.status)}</p>
                  </div>
                  <p
                    className={`text-sm font-semibold tabular-nums ${
                      row.netBalanceMinor > 0
                        ? 'text-emerald-700'
                        : row.netBalanceMinor < 0
                          ? 'text-rose-700'
                          : 'text-slate-600'
                    }`}
                  >
                    {formatSignedMinorAmount(row.netBalanceMinor, currency, exponent)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Suggested Settlements */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex items-center gap-2">
            <WalletCards className="h-5 w-5 text-brand-700" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-900">Suggested Settlements</h2>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Advisory plan only — ask the trip manager to record completed payments.
          </p>
          {suggestedTransfers.length === 0 ? (
            <p className="mt-3 text-sm text-emerald-700">Everyone is settled up.</p>
          ) : (
            <ul className="mt-4 space-y-2">
              {suggestedTransfers.map((transfer) => {
                const payee = friendMap.get(transfer.toFriendId);
                const upiLink =
                  ledger.includePaymentHandles && payee?.paymentHandle
                    ? buildUpiPaymentLink({
                        payeeVpa: payee.paymentHandle,
                        payeeName: transfer.toDisplayName,
                        amountMinor: transfer.amountMinor,
                        currencyCode: currency,
                        currencyExponent: exponent,
                        note: `${trip.name} settlement`,
                      })
                    : null;
                return (
                  <li
                    key={`${transfer.fromFriendId}-${transfer.toFriendId}`}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5"
                  >
                    <div className="flex items-center gap-2 text-sm text-slate-800">
                      <span className="font-medium">{transfer.fromDisplayName}</span>
                      <ArrowRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
                      <span className="font-medium">{transfer.toDisplayName}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-sm font-semibold tabular-nums text-slate-900">
                        {formatMinorAmount(transfer.amountMinor, currency, exponent)}
                      </span>
                      {upiLink && (
                        <a
                          href={upiLink}
                          className="rounded-lg border border-brand-200 bg-white px-2.5 py-1 text-xs font-medium text-brand-700 hover:bg-brand-50"
                        >
                          Pay via UPI
                        </a>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Expenses */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Receipt className="h-5 w-5 text-brand-700" aria-hidden="true" />
              <h2 className="text-base font-semibold text-slate-900">Expenses</h2>
            </div>
            {balanceSummary.deletedExpenseCount > 0 && (
              <span className="text-xs text-slate-500">
                {balanceSummary.deletedExpenseCount} deleted excluded
              </span>
            )}
          </div>
          {activeExpenses.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">No active expenses recorded yet.</p>
          ) : (
            <ul className="mt-4 divide-y divide-slate-100">
              {activeExpenses.map((expense) => {
                const payerName = friendMap.get(expense.payerFriendId)?.displayName ?? 'Friend';
                const catName = expense.categoryId ? categoryMap.get(expense.categoryId) : null;
                const parts = participantsByExpense.get(expense.id) ?? [];
                return (
                  <li key={expense.id} className="py-3.5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-medium text-slate-900">{expense.description}</p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {expense.expenseDate} · Paid by {payerName}
                          {catName ? ` · ${catName}` : ''} · {expense.splitMethod.toLowerCase()} split
                        </p>
                      </div>
                      <p className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">
                        {formatMinorAmount(expense.totalAmountMinor, currency, exponent)}
                      </p>
                    </div>
                    {parts.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {parts.map((part) => (
                          <span
                            key={`${expense.id}-${part.friendId}`}
                            className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600"
                          >
                            {friendMap.get(part.friendId)?.displayName ?? 'Friend'}:{' '}
                            {formatMinorAmount(part.shareAmountMinor, currency, exponent)}
                          </span>
                        ))}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Recorded Settlements */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <h2 className="text-base font-semibold text-slate-900">Recorded Settlements</h2>
          {activeSettlements.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">No settlements recorded yet.</p>
          ) : (
            <ul className="mt-4 divide-y divide-slate-100">
              {activeSettlements.map((settlement) => {
                const fromName = friendMap.get(settlement.fromFriendId)?.displayName ?? 'Friend';
                const toName = friendMap.get(settlement.toFriendId)?.displayName ?? 'Friend';
                return (
                  <li
                    key={settlement.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                  >
                    <div>
                      <p className="text-sm font-medium text-slate-900">
                        {fromName} paid {toName}
                      </p>
                      <p className="text-xs text-slate-500">
                        {settlement.settlementDate}
                        {settlement.paymentMethod ? ` · ${settlement.paymentMethod}` : ''}
                        {settlement.reference ? ` · Ref: ${settlement.reference}` : ''}
                      </p>
                    </div>
                    <p className="text-sm font-semibold tabular-nums text-emerald-700">
                      {formatMinorAmount(settlement.amountMinor, currency, exponent)}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}

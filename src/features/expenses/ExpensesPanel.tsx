import { useMemo, useState, type ReactNode } from 'react';
import {
  ChevronRight,
  PiggyBank,
  Plus,
  Receipt,
  Scale,
  Search,
  Trash2,
  Users,
  WalletCards,
} from 'lucide-react';
import type {
  Category,
  EntityId,
  ExpenseFundingAllocation,
  Friend,
  Trip,
} from '../../domain/entities/types';
import { formatMinorAmount } from '../../domain/expenses/moneyAndSplits';
import type { ExpenseWithParticipants } from '../../data/repositories/interfaces';
import { summarizeExpenseFunding } from '../cashPool/cashPoolLabels';

export interface ExpensesPanelProps {
  readonly trips: readonly Trip[];
  readonly selectedTrip: Trip | undefined;
  readonly onSelectTrip: (tripId: string) => void;
  readonly tripFriends: readonly Friend[];
  readonly allFriendsMap: ReadonlyMap<string, Friend>;
  readonly categories: readonly Category[];
  readonly expenses: readonly ExpenseWithParticipants[];
  readonly allocationsByExpenseId?: ReadonlyMap<EntityId, readonly ExpenseFundingAllocation[]>;
  readonly onAddExpense: (tripId: string) => void;
  readonly onOpenExpense: (expenseId: string) => void;
  readonly onGoToTrips: () => void;
  readonly onGoToTripFriends: (tripId: string) => void;
  readonly onOpenBalances?: (tripId: string) => void;
  readonly onOpenCashPool?: (tripId: string) => void;
}

export function ExpensesPanel({
  trips,
  selectedTrip,
  onSelectTrip,
  tripFriends,
  allFriendsMap,
  categories,
  expenses,
  allocationsByExpenseId,
  onAddExpense,
  onOpenExpense,
  onGoToTrips,
  onGoToTripFriends,
  onOpenBalances,
  onOpenCashPool,
}: ExpensesPanelProps): ReactNode {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'active' | 'deleted'>('active');

  const categoryMap = useMemo(
    () => new Map(categories.map((cat) => [cat.id, cat])),
    [categories],
  );

  const activeTripFriends = useMemo(
    () => tripFriends.filter((friend) => friend.archivedAt === null),
    [tripFriends],
  );

  const activeExpenses = useMemo(
    () => expenses.filter((entry) => entry.expense.deletedAt === null),
    [expenses],
  );

  const deletedExpenses = useMemo(
    () => expenses.filter((entry) => entry.expense.deletedAt !== null),
    [expenses],
  );

  const visibleExpenses = useMemo(() => {
    const base = statusFilter === 'active' ? activeExpenses : deletedExpenses;
    const query = searchQuery.trim().toLowerCase();
    return base.filter(({ expense }) => {
      if (categoryFilter !== 'ALL' && (expense.categoryId ?? 'UNCATEGORIZED') !== categoryFilter) {
        return false;
      }
      if (query.length === 0) return true;
      const payerName = allFriendsMap.get(expense.payerFriendId)?.displayName.toLowerCase() ?? '';
      return (
        expense.description.toLowerCase().includes(query) ||
        payerName.includes(query) ||
        expense.expenseDate.includes(query)
      );
    });
  }, [statusFilter, activeExpenses, deletedExpenses, categoryFilter, searchQuery, allFriendsMap]);

  if (trips.length === 0) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xs sm:p-8">
        <WalletCards className="mx-auto h-8 w-8 text-slate-400" aria-hidden="true" />
        <h2 className="mt-3 text-lg font-semibold text-slate-900">Create a trip first</h2>
        <p className="mt-1.5 text-sm text-slate-600">
          Expenses belong to a trip so every entry inherits the right currency and participants.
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
      {/* Trip selector & primary CTA */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0 flex-1">
            <label htmlFor="expenses-trip-select" className="block text-xs font-medium text-slate-500">
              Trip ledger
            </label>
            <select
              id="expenses-trip-select"
              value={selectedTrip?.id ?? ''}
              onChange={(event) => {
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

          <div className="flex flex-wrap items-center gap-2">
            {selectedTrip && onOpenCashPool && (
              <button
                type="button"
                onClick={() => onOpenCashPool(selectedTrip.id)}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              >
                <PiggyBank className="h-4 w-4" aria-hidden="true" />
                Cash Pool
              </button>
            )}
            {selectedTrip && onOpenBalances && (
              <button
                type="button"
                onClick={() => onOpenBalances(selectedTrip.id)}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              >
                <Scale className="h-4 w-4" aria-hidden="true" />
                View Balances
              </button>
            )}
            {selectedTrip && activeTripFriends.length > 0 && (
              <button
                type="button"
                onClick={() => onAddExpense(selectedTrip.id)}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-brand-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-800"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add Expense
              </button>
            )}
          </div>
        </div>
      </section>

      {selectedTrip && activeTripFriends.length === 0 ? (
        <section className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center shadow-xs sm:p-8">
          <Users className="mx-auto h-8 w-8 text-slate-400" aria-hidden="true" />
          <h3 className="mt-3 text-base font-semibold text-slate-900">
            Add friends to {selectedTrip.name}
          </h3>
          <p className="mt-1.5 text-sm text-slate-600">
            You need at least one active friend in this trip before recording expenses.
          </p>
          <button
            type="button"
            onClick={() => onGoToTripFriends(selectedTrip.id)}
            className="mt-5 min-h-[48px] rounded-xl bg-brand-700 px-5 py-2 text-sm font-medium text-white transition hover:bg-brand-800"
          >
            Add Friends to Trip
          </button>
        </section>
      ) : (
        <>

          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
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
                  Active ({activeExpenses.length})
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
                  Deleted ({deletedExpenses.length})
                </button>
              </div>

              <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
                <div className="relative min-w-[180px] flex-1 sm:max-w-[240px]">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="Search description, payer, date…"
                    className="min-h-[40px] w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-xs text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
                  />
                </div>
                <select
                  aria-label="Filter by category"
                  value={categoryFilter}
                  onChange={(event) => setCategoryFilter(event.target.value)}
                  className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-700 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
                >
                  <option value="ALL">All categories</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                  <option value="UNCATEGORIZED">Uncategorized</option>
                </select>
              </div>
            </div>

            {visibleExpenses.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center">
                <Receipt className="mx-auto h-7 w-7 text-slate-400" aria-hidden="true" />
                <p className="mt-2 text-sm font-medium text-slate-700">
                  {statusFilter === 'deleted'
                    ? 'No deleted expenses.'
                    : searchQuery || categoryFilter !== 'ALL'
                      ? 'No expenses match your filter.'
                      : 'No expenses recorded yet for this trip.'}
                </p>
                {statusFilter === 'active' &&
                  !searchQuery &&
                  categoryFilter === 'ALL' &&
                  selectedTrip && (
                    <button
                      type="button"
                      onClick={() => onAddExpense(selectedTrip.id)}
                      className="mt-4 min-h-[44px] rounded-xl bg-brand-700 px-4 text-sm font-medium text-white hover:bg-brand-800"
                    >
                      Record First Expense
                    </button>
                  )}
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {visibleExpenses.map(({ expense, participants }) => {
                  const payer = allFriendsMap.get(expense.payerFriendId);
                  const category = expense.categoryId
                    ? categoryMap.get(expense.categoryId)
                    : undefined;
                  const expenseAllocations = allocationsByExpenseId?.get(expense.id) ?? [];
                  const fundingSummary = summarizeExpenseFunding(expense, expenseAllocations);
                  return (
                    <li key={expense.id}>
                      <button
                        type="button"
                        onClick={() => onOpenExpense(expense.id)}
                        className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-slate-50"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`font-medium ${
                                expense.deletedAt ? 'text-slate-500 line-through' : 'text-slate-900'
                              }`}
                            >
                              {expense.description}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-slate-500">
                            <span className="font-mono tabular-nums">{expense.expenseDate}</span>
                            <span aria-hidden="true"> · </span>
                            <span>Paid by {payer ? payer.displayName : 'Unknown'}</span>
                            <span aria-hidden="true"> · </span>
                            <span>
                              {participants.length}{' '}
                              {participants.length === 1 ? 'person' : 'people'} (
                              {expense.splitMethod === 'EQUAL' ? 'Equal' : 'Custom'})
                            </span>
                            {category && (
                              <>
                                <span aria-hidden="true"> · </span>
                                <span>{category.name}</span>
                              </>
                            )}
                            {fundingSummary && (
                              <>
                                <span aria-hidden="true"> · </span>
                                <span className="font-medium text-brand-800">{fundingSummary}</span>
                              </>
                            )}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span
                            className={`font-mono text-sm font-semibold tabular-nums ${
                              expense.deletedAt ? 'text-slate-400' : 'text-slate-900'
                            }`}
                          >
                            {selectedTrip
                              ? formatMinorAmount(
                                  expense.totalAmountMinor,
                                  selectedTrip.currencyCode,
                                  selectedTrip.currencyExponent,
                                )
                              : `${expense.currencyCode} ${expense.totalAmountMinor}`}
                          </span>
                          <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import type { Category, Friend, Trip } from '../../domain/entities/types';
import type { ExpenseInput } from '../../domain/expenses/moneyAndSplits';
import type {
  CategoryRepository,
  ExpenseRepository,
  ExpenseWithParticipants,
  FriendRepository,
  TripRepository,
} from '../../data/repositories/interfaces';
import type { ExpensesSubView } from '../../app/routes';
import { ExpenseDetailView } from './ExpenseDetailView';
import { ExpensesPanel } from './ExpensesPanel';

export interface ExpensesViewProps {
  readonly tripRepository: TripRepository;
  readonly friendRepository: FriendRepository;
  readonly categoryRepository: CategoryRepository;
  readonly expenseRepository: ExpenseRepository;
  readonly subView: ExpensesSubView;
  readonly onNavigateHash: (hash: string) => void;
  readonly onDataChanged: () => void;
}

interface StatusBanner {
  readonly tone: 'success' | 'error';
  readonly message: string;
}

export function ExpensesView({
  tripRepository,
  friendRepository,
  categoryRepository,
  expenseRepository,
  subView,
  onNavigateHash,
  onDataChanged,
}: ExpensesViewProps): ReactNode {
  const [trips, setTrips] = useState<readonly Trip[]>([]);
  const [friends, setFriends] = useState<readonly Friend[]>([]);
  const [categories, setCategories] = useState<readonly Category[]>([]);
  const [tripFriendIds, setTripFriendIds] = useState<readonly string[]>([]);
  const [expenses, setExpenses] = useState<readonly ExpenseWithParticipants[]>([]);
  const [selectedDetail, setSelectedDetail] = useState<ExpenseWithParticipants | undefined>(
    undefined,
  );
  const [activeTripId, setActiveTripId] = useState<string | null>(
    subView.kind === 'trip' ? subView.tripId : null,
  );
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [banner, setBanner] = useState<StatusBanner | null>(null);

  const allFriendsMap = useMemo(
    () => new Map(friends.map((friend) => [friend.id, friend])),
    [friends],
  );

  const loadBaseAndTrip = useCallback(async (): Promise<void> => {
    try {
      setLoadError(null);
      const [loadedTrips, loadedFriends, loadedCategories] = await Promise.all([
        tripRepository.listAll(),
        friendRepository.listAll({ includeArchived: true }),
        categoryRepository.listAll(),
      ]);
      setTrips(loadedTrips);
      setFriends(loadedFriends);
      setCategories(loadedCategories);

      let detailRecord: ExpenseWithParticipants | undefined;
      let targetTripId: string | null = null;

      if (subView.kind === 'expense_detail') {
        detailRecord = await expenseRepository.getWithParticipants(subView.expenseId);
        setSelectedDetail(detailRecord);
        targetTripId = detailRecord?.expense.tripId ?? null;
      } else {
        setSelectedDetail(undefined);
        if (subView.kind === 'trip') {
          targetTripId = subView.tripId;
        } else if (activeTripId && loadedTrips.some((t) => t.id === activeTripId)) {
          targetTripId = activeTripId;
        } else {
          targetTripId = loadedTrips[0]?.id ?? null;
        }
      }

      setActiveTripId(targetTripId);

      if (targetTripId) {
        const [tripLinks, tripExpenses] = await Promise.all([
          friendRepository.listByTrip(targetTripId, { includeArchived: true }),
          expenseRepository.listByTripWithParticipants(targetTripId, true),
        ]);
        setTripFriendIds(tripLinks.map((entry) => entry.friend.id));
        setExpenses(tripExpenses);
      } else {
        setTripFriendIds([]);
        setExpenses([]);
      }
    } catch (error: unknown) {
      setLoadError(
        error instanceof Error ? error.message : 'Unable to load expenses from IndexedDB.',
      );
    } finally {
      setLoading(false);
    }
  }, [tripRepository, friendRepository, categoryRepository, expenseRepository, subView, activeTripId]);

  useEffect(() => {
    void loadBaseAndTrip();
  }, [loadBaseAndTrip]);

  const selectedTrip = useMemo(() => {
    if (!activeTripId) return undefined;
    return trips.find((trip) => trip.id === activeTripId);
  }, [trips, activeTripId]);

  const tripFriends = useMemo(() => {
    const idSet = new Set(tripFriendIds);
    return friends.filter((friend) => idSet.has(friend.id));
  }, [friends, tripFriendIds]);

  const notifyAndRefresh = async (message: string): Promise<void> => {
    await loadBaseAndTrip();
    onDataChanged();
    setBanner({ tone: 'success', message });
  };

  const handleCreateExpense = async (input: ExpenseInput): Promise<void> => {
    const created = await expenseRepository.create(input);
    await notifyAndRefresh(`Expense "${created.expense.description}" saved.`);
  };

  const handleUpdateExpense = async (expenseId: string, input: ExpenseInput): Promise<void> => {
    const updated = await expenseRepository.update(expenseId, input);
    await notifyAndRefresh(`Expense "${updated.expense.description}" updated.`);
  };

  const handleSoftDeleteExpense = async (expenseId: string): Promise<void> => {
    try {
      const deleted = await expenseRepository.softDelete(expenseId);
      await notifyAndRefresh(`Expense "${deleted.description}" deleted (history preserved).`);
    } catch (error: unknown) {
      setBanner({
        tone: 'error',
        message: error instanceof Error ? error.message : 'Could not delete expense.',
      });
    }
  };

  const handleRestoreExpense = async (expenseId: string): Promise<void> => {
    try {
      const restored = await expenseRepository.restore(expenseId);
      await notifyAndRefresh(`Expense "${restored.description}" restored.`);
    } catch (error: unknown) {
      setBanner({
        tone: 'error',
        message: error instanceof Error ? error.message : 'Could not restore expense.',
      });
    }
  };

  return (
    <div className="space-y-5">
      {banner && (
        <div
          role={banner.tone === 'error' ? 'alert' : 'status'}
          className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
            banner.tone === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-900'
          }`}
        >
          <span className="flex items-center gap-2">
            {banner.tone === 'success' && (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
            )}
            {banner.message}
          </span>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setBanner(null)}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-black/5"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          Loading expenses…
        </div>
      ) : loadError ? (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800"
        >
          <p>{loadError}</p>
          <button
            type="button"
            onClick={() => void loadBaseAndTrip()}
            className="mt-3 min-h-[48px] rounded-xl bg-rose-700 px-4 text-sm font-medium text-white hover:bg-rose-800"
          >
            Retry
          </button>
        </div>
      ) : subView.kind === 'expense_detail' ? (
        selectedDetail && selectedTrip ? (
          <ExpenseDetailView
            record={selectedDetail}
            trip={selectedTrip}
            allTripFriends={tripFriends}
            allFriendsMap={allFriendsMap}
            categories={categories}
            onBack={() =>
              onNavigateHash(`#/expenses/trip/${encodeURIComponent(selectedTrip.id)}`)
            }
            onUpdateExpense={handleUpdateExpense}
            onSoftDeleteExpense={handleSoftDeleteExpense}
            onRestoreExpense={handleRestoreExpense}
          />
        ) : (
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <h2 className="text-lg font-semibold text-slate-900">Expense not found</h2>
            <p className="mt-1.5 text-sm text-slate-600">
              No expense exists with ID{' '}
              <code className="rounded bg-slate-100 px-1.5 py-0.5">{subView.expenseId}</code>.
            </p>
            <button
              type="button"
              onClick={() => onNavigateHash('#/expenses')}
              className="mt-4 min-h-[48px] rounded-xl bg-brand-700 px-5 text-sm font-medium text-white hover:bg-brand-800"
            >
              Back to Expenses
            </button>
          </section>
        )
      ) : (
        <ExpensesPanel
          trips={trips}
          selectedTrip={selectedTrip}
          onSelectTrip={(tripId) => {
            setActiveTripId(tripId);
            onNavigateHash(`#/expenses/trip/${encodeURIComponent(tripId)}`);
          }}
          tripFriends={tripFriends}
          allFriendsMap={allFriendsMap}
          categories={categories}
          expenses={expenses}
          onCreateExpense={handleCreateExpense}
          onOpenExpense={(expenseId) =>
            onNavigateHash(`#/expenses/${encodeURIComponent(expenseId)}`)
          }
          onGoToTrips={() => onNavigateHash('#/trips')}
          onGoToTripFriends={(tripId) =>
            onNavigateHash(`#/trips/${encodeURIComponent(tripId)}`)
          }
          onOpenBalances={(tripId) =>
            onNavigateHash(`#/balances/trip/${encodeURIComponent(tripId)}`)
          }
        />
      )}
    </div>
  );
}

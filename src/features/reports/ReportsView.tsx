import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type {
  Category,
  EntityId,
  ExpenseParticipant,
  Friend,
  Settlement,
  Trip,
} from '../../domain/entities/types';
import { computeTripReports, type TripReportSummary } from '../../domain/reports/tripReports';
import type {
  CategoryRepository,
  ExpenseRepository,
  ExpenseWithParticipants,
  FriendRepository,
  SettlementRepository,
  TripRepository,
} from '../../data/repositories/interfaces';
import type { ReportsSubView } from '../../app/routes';
import { ReportsPanel } from './ReportsPanel';

export interface ReportsViewProps {
  readonly tripRepository: TripRepository;
  readonly friendRepository: FriendRepository;
  readonly categoryRepository: CategoryRepository;
  readonly expenseRepository: ExpenseRepository;
  readonly settlementRepository: SettlementRepository;
  readonly subView: ReportsSubView;
  readonly onNavigateHash: (hash: string) => void;
}

export function ReportsView({
  tripRepository,
  friendRepository,
  categoryRepository,
  expenseRepository,
  settlementRepository,
  subView,
  onNavigateHash,
}: ReportsViewProps): ReactNode {
  const [trips, setTrips] = useState<readonly Trip[]>([]);
  const [categories, setCategories] = useState<readonly Category[]>([]);
  const [activeTripId, setActiveTripId] = useState<string | null>(
    subView.kind === 'trip' ? subView.tripId : null,
  );
  const [tripFriends, setTripFriends] = useState<readonly Friend[]>([]);
  const [expensesWithParticipants, setExpensesWithParticipants] = useState<
    readonly ExpenseWithParticipants[]
  >([]);
  const [settlements, setSettlements] = useState<readonly Settlement[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadData = useCallback(async (): Promise<void> => {
    try {
      setLoadError(null);
      const [loadedTrips, allFriends, loadedCategories] = await Promise.all([
        tripRepository.listAll(),
        friendRepository.listAll({ includeArchived: true }),
        categoryRepository.listAll(),
      ]);
      setTrips(loadedTrips);
      setCategories(loadedCategories);

      let targetTripId: string | null = null;
      if (subView.kind === 'trip') {
        targetTripId = subView.tripId;
      } else if (activeTripId && loadedTrips.some((trip) => trip.id === activeTripId)) {
        targetTripId = activeTripId;
      } else {
        targetTripId = loadedTrips[0]?.id ?? null;
      }
      setActiveTripId(targetTripId);

      if (!targetTripId) {
        setTripFriends([]);
        setExpensesWithParticipants([]);
        setSettlements([]);
        return;
      }

      const [tripLinks, loadedExpenses, loadedSettlements] = await Promise.all([
        friendRepository.listByTrip(targetTripId, { includeArchived: true }),
        expenseRepository.listByTripWithParticipants(targetTripId, true),
        settlementRepository.listByTrip(targetTripId, true),
      ]);

      const referencedIds = new Set<EntityId>(tripLinks.map((entry) => entry.friend.id));
      for (const entry of loadedExpenses) {
        referencedIds.add(entry.expense.payerFriendId);
        for (const part of entry.participants) {
          referencedIds.add(part.friendId);
        }
      }
      for (const item of loadedSettlements) {
        referencedIds.add(item.fromFriendId);
        referencedIds.add(item.toFriendId);
      }

      setTripFriends(allFriends.filter((friend) => referencedIds.has(friend.id)));
      setExpensesWithParticipants(loadedExpenses);
      setSettlements(loadedSettlements);
    } catch (error: unknown) {
      setLoadError(
        error instanceof Error ? error.message : 'Unable to generate reports from IndexedDB.',
      );
    } finally {
      setLoading(false);
    }
  }, [
    tripRepository,
    friendRepository,
    categoryRepository,
    expenseRepository,
    settlementRepository,
    subView,
    activeTripId,
  ]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const selectedTrip = useMemo(() => {
    if (!activeTripId) return undefined;
    return trips.find((trip) => trip.id === activeTripId);
  }, [trips, activeTripId]);

  const report = useMemo((): TripReportSummary | undefined => {
    if (!selectedTrip) return undefined;
    const flatParticipants: ExpenseParticipant[] = [];
    for (const entry of expensesWithParticipants) {
      for (const part of entry.participants) {
        flatParticipants.push(part);
      }
    }
    return computeTripReports({
      trip: selectedTrip,
      friends: tripFriends,
      categories,
      expenses: expensesWithParticipants.map((entry) => entry.expense),
      expenseParticipants: flatParticipants,
      settlements,
    });
  }, [selectedTrip, tripFriends, categories, expensesWithParticipants, settlements]);

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
        Generating trip spending reports…
      </div>
    );
  }

  if (loadError) {
    return (
      <div
        role="alert"
        className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800"
      >
        <p>{loadError}</p>
        <button
          type="button"
          onClick={() => void loadData()}
          className="mt-3 min-h-[48px] rounded-xl bg-rose-700 px-4 text-sm font-medium text-white hover:bg-rose-800"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <ReportsPanel
      trips={trips}
      selectedTrip={selectedTrip}
      report={report}
      onSelectTrip={(tripId) => {
        setActiveTripId(tripId);
        onNavigateHash(`#/reports/trip/${encodeURIComponent(tripId)}`);
      }}
      onGoToTrips={() => onNavigateHash('#/trips')}
      onGoToTripBalances={(tripId) =>
        onNavigateHash(`#/balances/trip/${encodeURIComponent(tripId)}`)
      }
      onGoToTripSettlements={(tripId) =>
        onNavigateHash(`#/settlements/trip/${encodeURIComponent(tripId)}`)
      }
    />
  );
}

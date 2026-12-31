import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ExpenseParticipant, Friend, Settlement, Trip } from '../../domain/entities/types';
import { calculateTripBalances, type TripBalanceSummary } from '../../domain/balances/balanceEngine';
import type {
  ExpenseRepository,
  ExpenseWithParticipants,
  FriendRepository,
  TripRepository,
} from '../../data/repositories/interfaces';
import type { BalancesSubView } from '../../app/routes';
import { BalancesPanel } from './BalancesPanel';

export interface BalancesViewProps {
  readonly tripRepository: TripRepository;
  readonly friendRepository: FriendRepository;
  readonly expenseRepository: ExpenseRepository;
  /** Read-only settlement loader so existing ledger settlements are reflected accurately before M5 UI. */
  readonly loadTripSettlements?: (tripId: string) => Promise<readonly Settlement[]>;
  readonly subView: BalancesSubView;
  readonly onNavigateHash: (hash: string) => void;
  readonly onReplaceHash?: (hash: string) => void;
}

export function BalancesView({
  tripRepository,
  friendRepository,
  expenseRepository,
  loadTripSettlements,
  subView,
  onNavigateHash,
  onReplaceHash,
}: BalancesViewProps): ReactNode {
  const [trips, setTrips] = useState<readonly Trip[]>([]);
  const [activeTripId, setActiveTripId] = useState<string | null>(
    subView.kind === 'trip' ? subView.tripId : null,
  );
  const activeTripIdRef = useRef<string | null>(activeTripId);
  activeTripIdRef.current = activeTripId;
  const requestIdRef = useRef(0);
  const replaceOrNavigate = onReplaceHash ?? onNavigateHash;
  const [tripFriends, setTripFriends] = useState<readonly Friend[]>([]);
  const [expensesWithParticipants, setExpensesWithParticipants] = useState<
    readonly ExpenseWithParticipants[]
  >([]);
  const [settlements, setSettlements] = useState<readonly Settlement[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadData = useCallback(async (): Promise<void> => {
    const requestId = ++requestIdRef.current;
    try {
      setLoadError(null);
      const [loadedTrips, allFriends] = await Promise.all([
        tripRepository.listAll(),
        friendRepository.listAll({ includeArchived: true }),
      ]);
      if (requestId !== requestIdRef.current) return;

      let targetTripId: string | null = null;
      if (subView.kind === 'trip') {
        targetTripId = subView.tripId;
      } else if (
        activeTripIdRef.current &&
        loadedTrips.some((trip) => trip.id === activeTripIdRef.current)
      ) {
        targetTripId = activeTripIdRef.current;
      } else {
        targetTripId = loadedTrips[0]?.id ?? null;
      }

      if (!targetTripId) {
        setTrips(loadedTrips);
        setActiveTripId(null);
        setTripFriends([]);
        setExpensesWithParticipants([]);
        setSettlements([]);
        return;
      }

      const [tripLinks, loadedExpenses, loadedSettlements] = await Promise.all([
        friendRepository.listByTrip(targetTripId, { includeArchived: true }),
        expenseRepository.listByTripWithParticipants(targetTripId, true),
        loadTripSettlements ? loadTripSettlements(targetTripId) : Promise.resolve([]),
      ]);
      if (requestId !== requestIdRef.current) return;

      const referencedIds = new Set<string>(tripLinks.map((entry) => entry.friend.id));
      for (const entry of loadedExpenses) {
        referencedIds.add(entry.expense.payerFriendId);
        for (const part of entry.participants) {
          referencedIds.add(part.friendId);
        }
      }
      for (const settlement of loadedSettlements) {
        referencedIds.add(settlement.fromFriendId);
        referencedIds.add(settlement.toFriendId);
      }

      setTrips(loadedTrips);
      setActiveTripId(targetTripId);
      setTripFriends(allFriends.filter((friend) => referencedIds.has(friend.id)));
      setExpensesWithParticipants(loadedExpenses);
      setSettlements(loadedSettlements);
    } catch (error: unknown) {
      if (requestId !== requestIdRef.current) return;
      setLoadError(
        error instanceof Error ? error.message : 'Unable to compute balances from IndexedDB.',
      );
    } finally {
      if (requestId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [tripRepository, friendRepository, expenseRepository, loadTripSettlements, subView]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const selectedTrip = useMemo(() => {
    if (!activeTripId) return undefined;
    return trips.find((trip) => trip.id === activeTripId);
  }, [trips, activeTripId]);

  const summary = useMemo((): TripBalanceSummary | undefined => {
    if (!selectedTrip) return undefined;
    const flatParticipants: ExpenseParticipant[] = [];
    for (const entry of expensesWithParticipants) {
      for (const part of entry.participants) {
        flatParticipants.push(part);
      }
    }
    return calculateTripBalances({
      trip: selectedTrip,
      friends: tripFriends,
      expenses: expensesWithParticipants.map((entry) => entry.expense),
      expenseParticipants: flatParticipants,
      settlements,
    });
  }, [selectedTrip, tripFriends, expensesWithParticipants, settlements]);

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
        Calculating trip balances…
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
    <BalancesPanel
      trips={trips}
      selectedTrip={selectedTrip}
      summary={summary}
      onSelectTrip={(tripId) => {
        replaceOrNavigate(`#/balances/trip/${encodeURIComponent(tripId)}`);
      }}
      onGoToTrips={() => replaceOrNavigate('#/trips')}
      onGoToTripExpenses={(tripId) =>
        replaceOrNavigate(`#/expenses/trip/${encodeURIComponent(tripId)}`)
      }
      onGoToTripSettlements={(tripId) =>
        replaceOrNavigate(`#/settlements/trip/${encodeURIComponent(tripId)}`)
      }
      onGoToTripCashPool={(tripId) =>
        onNavigateHash(`#/trips/${encodeURIComponent(tripId)}/cash-pool`)
      }
    />
  );
}

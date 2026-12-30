import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type {
  EntityId,
  ExpenseParticipant,
  Friend,
  Settlement,
  Trip,
} from '../../domain/entities/types';
import { calculateTripBalances, type TripBalanceSummary } from '../../domain/balances/balanceEngine';
import {
  suggestMinimumTransfers,
  type SettlementInput,
  type SuggestedTransfer,
} from '../../domain/settlements/settlementEngine';
import type {
  ExpenseRepository,
  ExpenseWithParticipants,
  FriendRepository,
  SettlementRepository,
  TripRepository,
} from '../../data/repositories/interfaces';
import type { SettlementsSubView } from '../../app/routes';
import { SettlementsPanel } from './SettlementsPanel';

export interface SettlementsViewProps {
  readonly tripRepository: TripRepository;
  readonly friendRepository: FriendRepository;
  readonly expenseRepository: ExpenseRepository;
  readonly settlementRepository: SettlementRepository;
  readonly subView: SettlementsSubView;
  readonly onNavigateHash: (hash: string) => void;
  readonly onReplaceHash?: (hash: string) => void;
  readonly onDataChanged?: () => void;
}

export function SettlementsView({
  tripRepository,
  friendRepository,
  expenseRepository,
  settlementRepository,
  subView,
  onNavigateHash,
  onReplaceHash,
  onDataChanged,
}: SettlementsViewProps): ReactNode {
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
  const [bannerMessage, setBannerMessage] = useState<{
    readonly tone: 'success' | 'error';
    readonly text: string;
  } | null>(null);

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
        settlementRepository.listByTrip(targetTripId, true),
      ]);
      if (requestId !== requestIdRef.current) return;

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

      setTrips(loadedTrips);
      setActiveTripId(targetTripId);
      setTripFriends(allFriends.filter((friend) => referencedIds.has(friend.id)));
      setExpensesWithParticipants(loadedExpenses);
      setSettlements(loadedSettlements);
    } catch (error: unknown) {
      if (requestId !== requestIdRef.current) return;
      setLoadError(
        error instanceof Error ? error.message : 'Unable to load settlements from IndexedDB.',
      );
    } finally {
      if (requestId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [tripRepository, friendRepository, expenseRepository, settlementRepository, subView]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const selectedTrip = useMemo(() => {
    if (!activeTripId) return undefined;
    return trips.find((trip) => trip.id === activeTripId);
  }, [trips, activeTripId]);

  const balanceSummary = useMemo((): TripBalanceSummary | undefined => {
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

  const suggestedTransfers = useMemo((): readonly SuggestedTransfer[] => {
    if (!balanceSummary) return [];
    return suggestMinimumTransfers(balanceSummary.rows);
  }, [balanceSummary]);

  const handleCreateSettlement = async (
    input: SettlementInput,
    idempotencyId: EntityId,
  ): Promise<void> => {
    await settlementRepository.create(input, idempotencyId);
    setBannerMessage({ tone: 'success', text: 'Settlement recorded and balances updated.' });
    await loadData();
    onDataChanged?.();
  };

  const handleSoftDeleteSettlement = async (settlementId: EntityId): Promise<void> => {
    try {
      await settlementRepository.softDelete(settlementId);
      setBannerMessage({ tone: 'success', text: 'Settlement moved to Deleted.' });
      await loadData();
      onDataChanged?.();
    } catch (error: unknown) {
      setBannerMessage({
        tone: 'error',
        text: error instanceof Error ? error.message : 'Unable to delete settlement.',
      });
    }
  };

  const handleRestoreSettlement = async (settlementId: EntityId): Promise<void> => {
    try {
      await settlementRepository.restore(settlementId);
      setBannerMessage({ tone: 'success', text: 'Settlement restored.' });
      await loadData();
      onDataChanged?.();
    } catch (error: unknown) {
      setBannerMessage({
        tone: 'error',
        text: error instanceof Error ? error.message : 'Unable to restore settlement.',
      });
    }
  };

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
        Loading settlements and calculating suggested transfers…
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
    <SettlementsPanel
      trips={trips}
      selectedTrip={selectedTrip}
      tripFriends={tripFriends}
      settlements={settlements}
      balanceSummary={balanceSummary}
      suggestedTransfers={suggestedTransfers}
      bannerMessage={bannerMessage}
      onDismissBanner={() => setBannerMessage(null)}
      onSelectTrip={(tripId) => {
        replaceOrNavigate(`#/settlements/trip/${encodeURIComponent(tripId)}`);
      }}
      onGoToTrips={() => replaceOrNavigate('#/trips')}
      onGoToTripBalances={(tripId) =>
        replaceOrNavigate(`#/balances/trip/${encodeURIComponent(tripId)}`)
      }
      onGoToTripReports={(tripId) =>
        replaceOrNavigate(`#/reports/trip/${encodeURIComponent(tripId)}`)
      }
      onCreateSettlement={handleCreateSettlement}
      onSoftDeleteSettlement={handleSoftDeleteSettlement}
      onRestoreSettlement={handleRestoreSettlement}
    />
  );
}

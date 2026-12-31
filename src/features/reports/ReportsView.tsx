import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type {
  CashPoolContribution,
  Category,
  EntityId,
  ExpenseFundingAllocation,
  ExpenseParticipant,
  Friend,
  Settlement,
  Trip,
} from '../../domain/entities/types';
import {
  calculateTripCashPoolSummary,
  type TripCashPoolSummary,
} from '../../domain/cashPool/cashPoolEngine';
import { computeTripReports, type TripReportSummary } from '../../domain/reports/tripReports';
import type {
  CashPoolRepository,
  CategoryRepository,
  ExpenseRepository,
  ExpenseWithParticipants,
  FriendRepository,
  SettlementRepository,
  TripRepository,
} from '../../data/repositories/interfaces';
import type { ReportsSubView } from '../../app/routes';
import { computePaymentModeBreakdown } from '../cashPool/cashPoolLabels';
import { ReportsPanel } from './ReportsPanel';

export interface ReportsViewProps {
  readonly tripRepository: TripRepository;
  readonly friendRepository: FriendRepository;
  readonly categoryRepository: CategoryRepository;
  readonly expenseRepository: ExpenseRepository;
  readonly cashPoolRepository?: CashPoolRepository;
  readonly settlementRepository: SettlementRepository;
  readonly subView: ReportsSubView;
  readonly onNavigateHash: (hash: string) => void;
  readonly onReplaceHash?: (hash: string) => void;
}

export function ReportsView({
  tripRepository,
  friendRepository,
  categoryRepository,
  expenseRepository,
  cashPoolRepository,
  settlementRepository,
  subView,
  onNavigateHash,
  onReplaceHash,
}: ReportsViewProps): ReactNode {
  const [trips, setTrips] = useState<readonly Trip[]>([]);
  const [categories, setCategories] = useState<readonly Category[]>([]);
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
  const [tripContributions, setTripContributions] = useState<readonly CashPoolContribution[]>([]);
  const [tripAllocations, setTripAllocations] = useState<readonly ExpenseFundingAllocation[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadData = useCallback(async (): Promise<void> => {
    const requestId = ++requestIdRef.current;
    try {
      setLoadError(null);
      const [loadedTrips, allFriends, loadedCategories] = await Promise.all([
        tripRepository.listAll(),
        friendRepository.listAll({ includeArchived: true }),
        categoryRepository.listAll(),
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
        setCategories(loadedCategories);
        setActiveTripId(null);
        setTripFriends([]);
        setExpensesWithParticipants([]);
        setSettlements([]);
        setTripContributions([]);
        setTripAllocations([]);
        return;
      }

      const [tripLinks, loadedExpenses, loadedSettlements, loadedContributions, loadedAllocations] =
        await Promise.all([
          friendRepository.listByTrip(targetTripId, { includeArchived: true }),
          expenseRepository.listByTripWithParticipants(targetTripId, true),
          settlementRepository.listByTrip(targetTripId, true),
          cashPoolRepository
            ? cashPoolRepository.listContributionsByTrip(targetTripId, true)
            : Promise.resolve([]),
          cashPoolRepository
            ? cashPoolRepository.listAllocationsByTrip(targetTripId)
            : Promise.resolve([]),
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
      setCategories(loadedCategories);
      setActiveTripId(targetTripId);
      setTripFriends(allFriends.filter((friend) => referencedIds.has(friend.id)));
      setExpensesWithParticipants(loadedExpenses);
      setSettlements(loadedSettlements);
      setTripContributions(loadedContributions);
      setTripAllocations(loadedAllocations);
    } catch (error: unknown) {
      if (requestId !== requestIdRef.current) return;
      setLoadError(
        error instanceof Error ? error.message : 'Unable to generate reports from IndexedDB.',
      );
    } finally {
      if (requestId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [
    tripRepository,
    friendRepository,
    categoryRepository,
    expenseRepository,
    cashPoolRepository,
    settlementRepository,
    subView,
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

  const cashPoolSummary = useMemo((): TripCashPoolSummary | undefined => {
    if (!selectedTrip || !cashPoolRepository) return undefined;
    return calculateTripCashPoolSummary({
      trip: selectedTrip,
      contributions: tripContributions,
      expenses: expensesWithParticipants.map((entry) => entry.expense),
      allocations: tripAllocations,
    });
  }, [selectedTrip, cashPoolRepository, tripContributions, expensesWithParticipants, tripAllocations]);

  const paymentModeBreakdown = useMemo(() => {
    if (!selectedTrip || !cashPoolRepository) return undefined;
    return computePaymentModeBreakdown(
      expensesWithParticipants.map((entry) => entry.expense),
      tripAllocations,
      selectedTrip.id,
      selectedTrip.currencyCode,
    );
  }, [selectedTrip, cashPoolRepository, expensesWithParticipants, tripAllocations]);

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
      cashPoolSummary={cashPoolSummary}
      paymentModeBreakdown={paymentModeBreakdown}
      onSelectTrip={(tripId) => {
        replaceOrNavigate(`#/reports/trip/${encodeURIComponent(tripId)}`);
      }}
      onGoToTrips={() => replaceOrNavigate('#/trips')}
      onGoToTripBalances={(tripId) =>
        replaceOrNavigate(`#/balances/trip/${encodeURIComponent(tripId)}`)
      }
      onGoToTripSettlements={(tripId) =>
        replaceOrNavigate(`#/settlements/trip/${encodeURIComponent(tripId)}`)
      }
      onGoToTripCashPool={
        cashPoolRepository
          ? (tripId) => onNavigateHash(`#/trips/${encodeURIComponent(tripId)}/cash-pool`)
          : undefined
      }
    />
  );
}

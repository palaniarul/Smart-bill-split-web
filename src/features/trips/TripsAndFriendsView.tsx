import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, CheckCircle2, Users, WalletCards, X } from 'lucide-react';
import type {
  CashPoolContribution,
  EntityId,
  Expense,
  ExpenseFundingAllocation,
  Friend,
  Trip,
  TripFriend,
} from '../../domain/entities/types';
import {
  calculateTripCashPoolSummary,
  evaluateTripFriendEligibility,
  sortContributionsDeterministic,
  type CashPoolContributionInput,
  type CashPoolContributionUpdateInput,
  type FriendPoolBalance,
  type TripCashPoolSummary,
} from '../../domain/cashPool/cashPoolEngine';
import type { FriendInput, TripInput } from '../../domain/validation/guards';
import type {
  CashPoolRepository,
  ExpenseRepository,
  FriendRepository,
  FriendWithLink,
  TripRepository,
} from '../../data/repositories/interfaces';
import type { TripsSubView } from '../../app/routes';
import { useUnsavedChangesGuard } from '../../app/navigation';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { CashPoolContributionForm } from '../cashPool/CashPoolContributionForm';
import { CashPoolView } from '../cashPool/CashPoolView';
import { formatFundingErrorMessage } from '../cashPool/cashPoolLabels';
import { FriendsPanel } from '../friends/FriendsPanel';
import { TripDetailView } from './TripDetailView';
import { TripsPanel } from './TripsPanel';

export interface TripsAndFriendsViewProps {
  readonly tripRepository: TripRepository;
  readonly friendRepository: FriendRepository;
  readonly expenseRepository?: ExpenseRepository;
  readonly cashPoolRepository?: CashPoolRepository;
  readonly subView: TripsSubView;
  readonly onNavigateHash: (hash: string) => void;
  readonly onReplaceHash?: (hash: string) => void;
  readonly onNavigateBackOrFallback?: (fallbackHash: string) => void;
  readonly onDataChanged: () => void;
  readonly onOpenShareDialog?: (trip: Trip) => void;
}

interface StatusBanner {
  readonly tone: 'success' | 'error';
  readonly message: string;
}

interface GuardedContributionFormScreenProps {
  readonly mode: 'create' | 'edit';
  readonly backLabel: string;
  readonly trip: Trip;
  readonly linkedFriends: readonly FriendWithLink[];
  readonly allFriendsMap: ReadonlyMap<EntityId, Friend>;
  readonly initialContribution?: CashPoolContribution;
  readonly baseBalanceExcludingCurrent?: FriendPoolBalance;
  readonly onSubmitCreate?: (input: CashPoolContributionInput) => Promise<void>;
  readonly onSubmitUpdate?: (
    contributionId: EntityId,
    input: CashPoolContributionUpdateInput,
  ) => Promise<void>;
  readonly onLeave: () => void;
  readonly onLeaveAfterSave: () => void;
}

function GuardedContributionFormScreen({
  mode,
  backLabel,
  trip,
  linkedFriends,
  allFriendsMap,
  initialContribution,
  baseBalanceExcludingCurrent,
  onSubmitCreate,
  onSubmitUpdate,
  onLeave,
  onLeaveAfterSave,
}: GuardedContributionFormScreenProps): ReactNode {
  const [isDirty, setIsDirty] = useState(false);
  const guard = useUnsavedChangesGuard(isDirty);

  const handleLeaveClick = (): void => {
    guard.requestNavigation(onLeave);
  };

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={handleLeaveClick}
        className="inline-flex min-h-[48px] items-center gap-2 rounded-xl px-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        {backLabel}
      </button>

      <CashPoolContributionForm
        mode={mode}
        trip={trip}
        linkedFriends={linkedFriends}
        allFriendsMap={allFriendsMap}
        initialContribution={initialContribution}
        baseBalanceExcludingCurrent={baseBalanceExcludingCurrent}
        onDirtyChange={setIsDirty}
        onSubmitCreate={
          onSubmitCreate
            ? async (input) => {
                await onSubmitCreate(input);
                guard.allowLeaveOnce();
                onLeaveAfterSave();
              }
            : undefined
        }
        onSubmitUpdate={
          onSubmitUpdate
            ? async (contributionId, input) => {
                await onSubmitUpdate(contributionId, input);
                guard.allowLeaveOnce();
                onLeaveAfterSave();
              }
            : undefined
        }
        onCancel={handleLeaveClick}
      />

      <ConfirmDialog
        open={guard.confirmOpen}
        title="Discard unsaved changes?"
        description="You have unsaved changes in this Cash Pool contribution form. Leaving now will discard them."
        confirmLabel="Discard"
        cancelLabel="Keep Editing"
        tone="warning"
        onConfirm={guard.confirmDiscard}
        onCancel={guard.keepEditing}
      />
    </div>
  );
}

function getSelectedTripId(subView: TripsSubView): string | null {
  switch (subView.kind) {
    case 'trip_detail':
    case 'cash_pool':
    case 'cash_pool_create':
    case 'cash_pool_edit':
      return subView.tripId;
    case 'trips':
    case 'friends':
      return null;
  }
}

export function TripsAndFriendsView({
  tripRepository,
  friendRepository,
  expenseRepository,
  cashPoolRepository,
  subView,
  onNavigateHash,
  onReplaceHash,
  onNavigateBackOrFallback,
  onDataChanged,
  onOpenShareDialog,
}: TripsAndFriendsViewProps): ReactNode {
  const replaceOrNavigate = onReplaceHash ?? onNavigateHash;
  const backOrFallback = onNavigateBackOrFallback ?? onNavigateHash;
  const [trips, setTrips] = useState<readonly Trip[]>([]);
  const [friends, setFriends] = useState<readonly Friend[]>([]);
  const [tripLinks, setTripLinks] = useState<readonly TripFriend[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [banner, setBanner] = useState<StatusBanner | null>(null);
  const [selectedTripCurrencyLocked, setSelectedTripCurrencyLocked] = useState(false);

  const [cashPoolContributions, setCashPoolContributions] = useState<
    readonly CashPoolContribution[]
  >([]);
  const [cashPoolExpenses, setCashPoolExpenses] = useState<readonly Expense[]>([]);
  const [cashPoolAllocations, setCashPoolAllocations] = useState<
    readonly ExpenseFundingAllocation[]
  >([]);
  const [cashPoolLoading, setCashPoolLoading] = useState(false);
  const [cashPoolError, setCashPoolError] = useState<string | null>(null);
  const cashPoolRequestIdRef = useRef(0);

  const activeTripId = getSelectedTripId(subView);
  const isCashPoolRoute =
    subView.kind === 'cash_pool' ||
    subView.kind === 'cash_pool_create' ||
    subView.kind === 'cash_pool_edit';

  const loadAll = useCallback(async (): Promise<void> => {
    try {
      setLoadError(null);
      const [loadedTrips, loadedFriends, loadedLinks] = await Promise.all([
        tripRepository.listAll(),
        friendRepository.listAll({ includeArchived: true }),
        friendRepository.listAllTripLinks(),
      ]);
      setTrips(loadedTrips);
      setFriends(loadedFriends);
      setTripLinks(loadedLinks);
    } catch (error: unknown) {
      setLoadError(
        error instanceof Error ? error.message : 'Unable to load trips and friends from IndexedDB.',
      );
    } finally {
      setLoading(false);
    }
  }, [tripRepository, friendRepository]);

  const loadCashPoolForTrip = useCallback(
    async (tripId: string | null): Promise<void> => {
      const requestId = ++cashPoolRequestIdRef.current;
      if (!tripId || !cashPoolRepository) {
        setCashPoolContributions([]);
        setCashPoolExpenses([]);
        setCashPoolAllocations([]);
        setCashPoolError(null);
        setCashPoolLoading(false);
        return;
      }

      setCashPoolLoading(true);
      setCashPoolError(null);
      try {
        const [loadedContributions, loadedAllocations, loadedExpenses] = await Promise.all([
          cashPoolRepository.listContributionsByTrip(tripId, true),
          cashPoolRepository.listAllocationsByTrip(tripId),
          expenseRepository ? expenseRepository.listByTrip(tripId, true) : Promise.resolve([]),
        ]);
        if (requestId !== cashPoolRequestIdRef.current) return;
        setCashPoolContributions(sortContributionsDeterministic(loadedContributions));
        setCashPoolAllocations(loadedAllocations);
        setCashPoolExpenses(loadedExpenses);
      } catch (error: unknown) {
        if (requestId !== cashPoolRequestIdRef.current) return;
        setCashPoolError(
          error instanceof Error ? error.message : 'Unable to load Cash Pool data from IndexedDB.',
        );
      } finally {
        if (requestId === cashPoolRequestIdRef.current) {
          setCashPoolLoading(false);
        }
      }
    },
    [cashPoolRepository, expenseRepository],
  );

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    void loadCashPoolForTrip(activeTripId);
  }, [activeTripId, loadCashPoolForTrip]);

  useEffect(() => {
    let cancelled = false;
    if (subView.kind !== 'trip_detail' || !tripRepository.hasLedgerHistory) {
      setSelectedTripCurrencyLocked(false);
      return;
    }
    void tripRepository
      .hasLedgerHistory(subView.tripId)
      .then((hasHistory) => {
        if (!cancelled) setSelectedTripCurrencyLocked(hasHistory);
      })
      .catch(() => {
        if (!cancelled) setSelectedTripCurrencyLocked(false);
      });
    return () => {
      cancelled = true;
    };
  }, [subView, tripRepository, trips]);

  const allFriendsMap = useMemo(
    () => new Map(friends.map((friend) => [friend.id, friend])),
    [friends],
  );

  const friendCountByTrip = useMemo(() => {
    const counts = new Map<string, number>();
    for (const link of tripLinks) {
      counts.set(link.tripId, (counts.get(link.tripId) ?? 0) + 1);
    }
    return counts;
  }, [tripLinks]);

  const tripsByFriend = useMemo(() => {
    const tripMap = new Map(trips.map((trip) => [trip.id, trip]));
    const result = new Map<string, Trip[]>();
    for (const link of tripLinks) {
      const trip = tripMap.get(link.tripId);
      if (!trip) continue;
      const list = result.get(link.friendId) ?? [];
      list.push(trip);
      result.set(link.friendId, list);
    }
    return result;
  }, [trips, tripLinks]);

  const selectedTrip = useMemo(() => {
    if (!activeTripId) return undefined;
    return trips.find((trip) => trip.id === activeTripId);
  }, [activeTripId, trips]);

  const linkedFriendsForSelectedTrip = useMemo((): readonly FriendWithLink[] => {
    if (!activeTripId) return [];
    const rows: FriendWithLink[] = [];
    for (const link of tripLinks) {
      if (link.tripId !== activeTripId) continue;
      const friend = allFriendsMap.get(link.friendId);
      if (friend) {
        rows.push({ friend, link });
      }
    }
    return rows.sort((a, b) =>
      a.friend.displayName.localeCompare(b.friend.displayName, undefined, {
        sensitivity: 'base',
      }),
    );
  }, [activeTripId, tripLinks, allFriendsMap]);

  const eligibleContributorCount = useMemo(
    () =>
      linkedFriendsForSelectedTrip.filter(
        ({ friend, link }) => evaluateTripFriendEligibility(friend, link).isEligibleForNewFunding,
      ).length,
    [linkedFriendsForSelectedTrip],
  );

  const cashPoolSummary = useMemo((): TripCashPoolSummary | undefined => {
    if (!selectedTrip || !cashPoolRepository) return undefined;
    return calculateTripCashPoolSummary({
      trip: selectedTrip,
      contributions: cashPoolContributions,
      expenses: cashPoolExpenses,
      allocations: cashPoolAllocations,
    });
  }, [selectedTrip, cashPoolRepository, cashPoolContributions, cashPoolExpenses, cashPoolAllocations]);

  const editingContribution = useMemo(() => {
    if (subView.kind !== 'cash_pool_edit' || !selectedTrip) return undefined;
    return cashPoolContributions.find(
      (item) => item.id === subView.contributionId && item.tripId === selectedTrip.id,
    );
  }, [subView, selectedTrip, cashPoolContributions]);

  const baseBalanceExcludingCurrent = useMemo((): FriendPoolBalance | undefined => {
    if (!selectedTrip || !editingContribution) return undefined;
    const summaryWithout = calculateTripCashPoolSummary({
      trip: selectedTrip,
      contributions: cashPoolContributions,
      expenses: cashPoolExpenses,
      allocations: cashPoolAllocations,
      excludeContributionId: editingContribution.id,
    });
    return (
      summaryWithout.balancesByFriendId.get(editingContribution.friendId) ?? {
        tripId: selectedTrip.id,
        friendId: editingContribution.friendId,
        currencyCode: selectedTrip.currencyCode,
        totalContributedMinor: 0,
        totalAllocatedMinor: 0,
        availableMinor: 0,
      }
    );
  }, [
    selectedTrip,
    editingContribution,
    cashPoolContributions,
    cashPoolExpenses,
    cashPoolAllocations,
  ]);

  const notifyAndRefresh = async (message: string): Promise<void> => {
    await loadAll();
    onDataChanged();
    setBanner({ tone: 'success', message });
  };

  const notifyCashPoolAndRefresh = async (tripId: string, message: string): Promise<void> => {
    await loadCashPoolForTrip(tripId);
    onDataChanged();
    setBanner({ tone: 'success', message });
  };

  const handleCreateTrip = async (input: TripInput): Promise<Trip> => {
    const created = await tripRepository.create(input);
    await notifyAndRefresh(`Trip "${created.name}" created (${created.currencyCode}).`);
    return created;
  };

  const handleUpdateTrip = async (tripId: string, input: TripInput): Promise<void> => {
    const updated = await tripRepository.update(tripId, input);
    await notifyAndRefresh(`Trip "${updated.name}" updated.`);
  };

  const handleCreateFriend = async (input: FriendInput): Promise<void> => {
    const created = await friendRepository.create(input);
    await notifyAndRefresh(`Friend "${created.displayName}" added.`);
  };

  const handleUpdateFriend = async (friendId: string, input: FriendInput): Promise<void> => {
    const updated = await friendRepository.update(friendId, input);
    await notifyAndRefresh(`Friend "${updated.displayName}" updated.`);
  };

  const handleArchiveFriend = async (friendId: string): Promise<void> => {
    try {
      const archived = await friendRepository.archive(friendId);
      await notifyAndRefresh(`"${archived.displayName}" archived. History preserved.`);
    } catch (error: unknown) {
      setBanner({
        tone: 'error',
        message: error instanceof Error ? error.message : 'Could not archive friend.',
      });
    }
  };

  const handleRestoreFriend = async (friendId: string): Promise<void> => {
    try {
      const restored = await friendRepository.restore(friendId);
      await notifyAndRefresh(`"${restored.displayName}" restored to active friends.`);
    } catch (error: unknown) {
      setBanner({
        tone: 'error',
        message: error instanceof Error ? error.message : 'Could not restore friend.',
      });
    }
  };

  const handleAddExistingFriend = async (tripId: string, friendId: string): Promise<void> => {
    await friendRepository.addToTrip(tripId, friendId);
    await notifyAndRefresh('Friend added to trip.');
  };

  const handleCreateAndAddFriend = async (tripId: string, input: FriendInput): Promise<void> => {
    const { friend } = await friendRepository.createAndAddToTrip(tripId, input);
    await notifyAndRefresh(`"${friend.displayName}" added to trip.`);
  };

  const handleCreateContribution = async (input: CashPoolContributionInput): Promise<void> => {
    if (!cashPoolRepository) {
      throw new Error('Cash Pool repository is unavailable.');
    }
    const created = await cashPoolRepository.createContribution(input);
    const friendName = allFriendsMap.get(created.friendId)?.displayName ?? 'Contributor';
    await notifyCashPoolAndRefresh(
      created.tripId,
      `Cash Pool contribution for ${friendName} saved.`,
    );
  };

  const handleUpdateContribution = async (
    contributionId: EntityId,
    input: CashPoolContributionUpdateInput,
  ): Promise<void> => {
    if (!cashPoolRepository) {
      throw new Error('Cash Pool repository is unavailable.');
    }
    const updated = await cashPoolRepository.updateContribution(contributionId, input);
    const friendName = allFriendsMap.get(updated.friendId)?.displayName ?? 'Contributor';
    await notifyCashPoolAndRefresh(
      updated.tripId,
      `Cash Pool contribution for ${friendName} updated.`,
    );
  };

  const handleSoftDeleteContribution = async (contributionId: EntityId): Promise<void> => {
    if (!cashPoolRepository || !selectedTrip) return;
    try {
      await cashPoolRepository.softDeleteContribution(contributionId);
      await notifyCashPoolAndRefresh(
        selectedTrip.id,
        'Contribution deleted (history preserved and can be restored).',
      );
    } catch (error: unknown) {
      const raw = error instanceof Error ? error.message : 'Could not delete contribution.';
      setBanner({
        tone: 'error',
        message: formatFundingErrorMessage(
          raw,
          allFriendsMap,
          selectedTrip.currencyCode,
          selectedTrip.currencyExponent,
        ),
      });
    }
  };

  const handleRestoreContribution = async (contributionId: EntityId): Promise<void> => {
    if (!cashPoolRepository || !selectedTrip) return;
    try {
      await cashPoolRepository.restoreContribution(contributionId);
      await notifyCashPoolAndRefresh(selectedTrip.id, 'Contribution restored to active Cash Pool.');
    } catch (error: unknown) {
      const raw = error instanceof Error ? error.message : 'Could not restore contribution.';
      setBanner({
        tone: 'error',
        message: formatFundingErrorMessage(
          raw,
          allFriendsMap,
          selectedTrip.currencyCode,
          selectedTrip.currencyExponent,
        ),
      });
    }
  };

  const cashPoolBackHash = (tripId: string): string =>
    `#/trips/${encodeURIComponent(tripId)}/cash-pool`;

  return (
    <div className="space-y-5">
      {/* Sub-navigation switcher (Trips | Friends) */}
      <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-xs">
        <button
          type="button"
          onClick={() => replaceOrNavigate('#/trips')}
          aria-pressed={subView.kind !== 'friends'}
          className={`inline-flex min-h-[48px] items-center gap-2 rounded-lg px-4 text-sm font-medium transition ${
            subView.kind !== 'friends'
              ? 'bg-brand-50 text-brand-800 ring-1 ring-brand-100'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <WalletCards className="h-4 w-4" aria-hidden="true" />
          Trips ({trips.length})
        </button>
        <button
          type="button"
          onClick={() => replaceOrNavigate('#/friends')}
          aria-pressed={subView.kind === 'friends'}
          className={`inline-flex min-h-[48px] items-center gap-2 rounded-lg px-4 text-sm font-medium transition ${
            subView.kind === 'friends'
              ? 'bg-brand-50 text-brand-800 ring-1 ring-brand-100'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <Users className="h-4 w-4" aria-hidden="true" />
          Friends ({friends.length})
        </button>
      </div>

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
          Loading trips and friends…
        </div>
      ) : loadError ? (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800"
        >
          <p>{loadError}</p>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="mt-3 min-h-[48px] rounded-xl bg-rose-700 px-4 text-sm font-medium text-white hover:bg-rose-800"
          >
            Retry
          </button>
        </div>
      ) : subView.kind === 'friends' ? (
        <FriendsPanel
          friends={friends}
          tripsByFriend={tripsByFriend}
          onCreateFriend={handleCreateFriend}
          onUpdateFriend={handleUpdateFriend}
          onArchiveFriend={handleArchiveFriend}
          onRestoreFriend={handleRestoreFriend}
          onOpenTrip={(tripId) => onNavigateHash(`#/trips/${encodeURIComponent(tripId)}`)}
        />
      ) : subView.kind === 'trip_detail' ? (
        selectedTrip ? (
          <TripDetailView
            trip={selectedTrip}
            linkedFriends={linkedFriendsForSelectedTrip}
            allFriends={friends}
            currencyLocked={selectedTripCurrencyLocked}
            cashPoolSummary={cashPoolRepository ? cashPoolSummary : undefined}
            onOpenCashPool={
              cashPoolRepository
                ? (tripId) => onNavigateHash(cashPoolBackHash(tripId))
                : undefined
            }
            onBack={() =>
              backOrFallback('#/trips')
            }
            onUpdateTrip={handleUpdateTrip}
            onAddExistingFriend={handleAddExistingFriend}
            onCreateAndAddFriend={handleCreateAndAddFriend}
            onUpdateFriend={handleUpdateFriend}
            onArchiveFriend={handleArchiveFriend}
            onRestoreFriend={handleRestoreFriend}
            onOpenExpenses={(tripId) =>
              onNavigateHash(`#/expenses/trip/${encodeURIComponent(tripId)}`)
            }
            onOpenShareDialog={onOpenShareDialog}
          />
        ) : (
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <h2 className="text-lg font-semibold text-slate-900">Trip not found</h2>
            <p className="mt-1.5 text-sm text-slate-600">
              No trip exists with ID{' '}
              <code className="rounded bg-slate-100 px-1.5 py-0.5">{subView.tripId}</code>.
            </p>
            <button
              type="button"
              onClick={() => onNavigateHash('#/trips')}
              className="mt-4 min-h-[48px] rounded-xl bg-brand-700 px-5 text-sm font-medium text-white hover:bg-brand-800"
            >
              Back to Trips
            </button>
          </section>
        )
      ) : isCashPoolRoute ? (
        !cashPoolRepository ? (
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <h2 className="text-lg font-semibold text-slate-900">Cash Pool unavailable</h2>
            <p className="mt-1.5 text-sm text-slate-600">
              Cash Pool persistence is not configured in this view.
            </p>
            <button
              type="button"
              onClick={() => backOrFallback('#/trips')}
              className="mt-4 min-h-[48px] rounded-xl bg-brand-700 px-5 text-sm font-medium text-white hover:bg-brand-800"
            >
              Back to Trips
            </button>
          </section>
        ) : !selectedTrip ? (
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <h2 className="text-lg font-semibold text-slate-900">Trip not found</h2>
            <p className="mt-1.5 text-sm text-slate-600">
              No trip exists with ID{' '}
              <code className="rounded bg-slate-100 px-1.5 py-0.5">{subView.tripId}</code>.
            </p>
            <button
              type="button"
              onClick={() => onNavigateHash('#/trips')}
              className="mt-4 min-h-[48px] rounded-xl bg-brand-700 px-5 text-sm font-medium text-white hover:bg-brand-800"
            >
              Back to Trips
            </button>
          </section>
        ) : cashPoolLoading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
            Loading Cash Pool…
          </div>
        ) : cashPoolError ? (
          <div
            role="alert"
            className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800"
          >
            <p>{cashPoolError}</p>
            <button
              type="button"
              onClick={() => void loadCashPoolForTrip(selectedTrip.id)}
              className="mt-3 min-h-[48px] rounded-xl bg-rose-700 px-4 text-sm font-medium text-white hover:bg-rose-800"
            >
              Retry
            </button>
          </div>
        ) : subView.kind === 'cash_pool' && cashPoolSummary ? (
          <CashPoolView
            trip={selectedTrip}
            summary={cashPoolSummary}
            contributions={cashPoolContributions}
            allFriendsMap={allFriendsMap}
            eligibleContributorCount={eligibleContributorCount}
            onBack={() => backOrFallback(`#/trips/${encodeURIComponent(selectedTrip.id)}`)}
            onAddContribution={() =>
              onNavigateHash(`${cashPoolBackHash(selectedTrip.id)}/new`)
            }
            onEditContribution={(contributionId) =>
              onNavigateHash(
                `${cashPoolBackHash(selectedTrip.id)}/${encodeURIComponent(contributionId)}/edit`,
              )
            }
            onSoftDeleteContribution={handleSoftDeleteContribution}
            onRestoreContribution={handleRestoreContribution}
          />
        ) : subView.kind === 'cash_pool_create' ? (
          <GuardedContributionFormScreen
            key={`cash-pool-create-${selectedTrip.id}`}
            mode="create"
            backLabel="Back to Cash Pool"
            trip={selectedTrip}
            linkedFriends={linkedFriendsForSelectedTrip}
            allFriendsMap={allFriendsMap}
            onSubmitCreate={handleCreateContribution}
            onLeave={() => backOrFallback(cashPoolBackHash(selectedTrip.id))}
            onLeaveAfterSave={() => backOrFallback(cashPoolBackHash(selectedTrip.id))}
          />
        ) : subView.kind === 'cash_pool_edit' ? (
          !editingContribution ? (
            <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
              <h2 className="text-lg font-semibold text-slate-900">Contribution not found</h2>
              <p className="mt-1.5 text-sm text-slate-600">
                No Cash Pool contribution exists with ID{' '}
                <code className="rounded bg-slate-100 px-1.5 py-0.5">{subView.contributionId}</code>.
              </p>
              <button
                type="button"
                onClick={() => backOrFallback(cashPoolBackHash(selectedTrip.id))}
                className="mt-4 min-h-[48px] rounded-xl bg-brand-700 px-5 text-sm font-medium text-white hover:bg-brand-800"
              >
                Back to Cash Pool
              </button>
            </section>
          ) : editingContribution.deletedAt !== null ? (
            <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
              <h2 className="text-lg font-semibold text-slate-900">Contribution is deleted</h2>
              <p className="mt-1.5 text-sm text-slate-600">
                Restore this contribution from the Cash Pool screen before editing it.
              </p>
              <button
                type="button"
                onClick={() => backOrFallback(cashPoolBackHash(selectedTrip.id))}
                className="mt-4 min-h-[48px] rounded-xl bg-brand-700 px-5 text-sm font-medium text-white hover:bg-brand-800"
              >
                Back to Cash Pool
              </button>
            </section>
          ) : (
            <GuardedContributionFormScreen
              key={`cash-pool-edit-${editingContribution.id}`}
              mode="edit"
              backLabel="Cancel Editing"
              trip={selectedTrip}
              linkedFriends={linkedFriendsForSelectedTrip}
              allFriendsMap={allFriendsMap}
              initialContribution={editingContribution}
              baseBalanceExcludingCurrent={baseBalanceExcludingCurrent}
              onSubmitUpdate={handleUpdateContribution}
              onLeave={() => backOrFallback(cashPoolBackHash(selectedTrip.id))}
              onLeaveAfterSave={() => backOrFallback(cashPoolBackHash(selectedTrip.id))}
            />
          )
        ) : null
      ) : (
        <TripsPanel
          trips={trips}
          friendCountByTrip={friendCountByTrip}
          onCreateTrip={handleCreateTrip}
          onOpenTrip={(tripId) => onNavigateHash(`#/trips/${encodeURIComponent(tripId)}`)}
        />
      )}
    </div>
  );
}

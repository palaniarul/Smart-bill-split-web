import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, CheckCircle2, Users, X } from 'lucide-react';
import type {
  CashPoolContribution,
  Category,
  EntityId,
  Expense,
  ExpenseFundingAllocation,
  ExpenseParticipant,
  Friend,
  Trip,
  TripFriend,
} from '../../domain/entities/types';
import {
  calculateTripCashPoolSummary,
  type TripCashPoolSummary,
} from '../../domain/cashPool/cashPoolEngine';
import type { ExpenseInput } from '../../domain/expenses/moneyAndSplits';
import type {
  CashPoolRepository,
  CategoryRepository,
  ExpenseFundingOptions,
  ExpenseRepository,
  ExpenseWithParticipants,
  FriendRepository,
  TripRepository,
} from '../../data/repositories/interfaces';
import type { ExpensesSubView } from '../../app/routes';
import { useUnsavedChangesGuard } from '../../app/navigation';
import { formatFundingErrorMessage } from '../cashPool/cashPoolLabels';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { ExpenseDetailView } from './ExpenseDetailView';
import { ExpenseForm } from './ExpenseForm';
import { ExpensesPanel } from './ExpensesPanel';

export interface ExpensesViewProps {
  readonly tripRepository: TripRepository;
  readonly friendRepository: FriendRepository;
  readonly categoryRepository: CategoryRepository;
  readonly expenseRepository: ExpenseRepository;
  readonly cashPoolRepository?: CashPoolRepository;
  readonly subView: ExpensesSubView;
  readonly onNavigateHash: (hash: string) => void;
  readonly onReplaceHash?: (hash: string) => void;
  readonly onNavigateBackOrFallback?: (fallbackHash: string) => void;
  readonly onDataChanged: () => void;
}

interface StatusBanner {
  readonly tone: 'success' | 'error';
  readonly message: string;
  readonly actionLabel?: string;
  readonly actionHash?: string;
}

interface GuardedExpenseFormScreenProps {
  readonly mode: 'create' | 'edit';
  readonly backLabel: string;
  readonly trip: Trip;
  readonly tripFriends: readonly Friend[];
  readonly tripLinks?: readonly TripFriend[];
  readonly allFriendsMap?: ReadonlyMap<EntityId, Friend>;
  readonly categories: readonly Category[];
  readonly initialExpense?: Expense;
  readonly initialParticipants?: readonly ExpenseParticipant[];
  readonly initialAllocations?: readonly ExpenseFundingAllocation[];
  readonly cashPoolSummary?: TripCashPoolSummary;
  readonly onSubmit: (input: ExpenseInput, fundingOptions: ExpenseFundingOptions) => Promise<void>;
  readonly onLeave: () => void;
  readonly onLeaveAfterSave: () => void;
}

function GuardedExpenseFormScreen({
  mode,
  backLabel,
  trip,
  tripFriends,
  tripLinks,
  allFriendsMap,
  categories,
  initialExpense,
  initialParticipants,
  initialAllocations,
  cashPoolSummary,
  onSubmit,
  onLeave,
  onLeaveAfterSave,
}: GuardedExpenseFormScreenProps): ReactNode {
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

      <ExpenseForm
        mode={mode}
        trip={trip}
        tripFriends={tripFriends}
        tripLinks={tripLinks}
        allFriendsMap={allFriendsMap}
        categories={categories}
        initialExpense={initialExpense}
        initialParticipants={initialParticipants}
        initialAllocations={initialAllocations}
        cashPoolSummary={cashPoolSummary}
        onDirtyChange={setIsDirty}
        onSubmit={async (input, fundingOptions) => {
          await onSubmit(input, fundingOptions);
          guard.allowLeaveOnce();
          onLeaveAfterSave();
        }}
        onCancel={handleLeaveClick}
      />

      <ConfirmDialog
        open={guard.confirmOpen}
        title="Discard unsaved changes?"
        description="You have unsaved changes in this expense form. Leaving now will discard them."
        confirmLabel="Discard"
        cancelLabel="Keep Editing"
        tone="warning"
        onConfirm={guard.confirmDiscard}
        onCancel={guard.keepEditing}
      />
    </div>
  );
}

export function ExpensesView({
  tripRepository,
  friendRepository,
  categoryRepository,
  expenseRepository,
  cashPoolRepository,
  subView,
  onNavigateHash,
  onReplaceHash,
  onNavigateBackOrFallback,
  onDataChanged,
}: ExpensesViewProps): ReactNode {
  const [trips, setTrips] = useState<readonly Trip[]>([]);
  const [friends, setFriends] = useState<readonly Friend[]>([]);
  const [categories, setCategories] = useState<readonly Category[]>([]);
  const [tripFriendIds, setTripFriendIds] = useState<readonly string[]>([]);
  const [tripLinks, setTripLinks] = useState<readonly TripFriend[]>([]);
  const [expenses, setExpenses] = useState<readonly ExpenseWithParticipants[]>([]);
  const [tripContributions, setTripContributions] = useState<readonly CashPoolContribution[]>([]);
  const [tripAllocations, setTripAllocations] = useState<readonly ExpenseFundingAllocation[]>([]);
  const [detailAllocations, setDetailAllocations] = useState<readonly ExpenseFundingAllocation[]>(
    [],
  );
  const [selectedDetail, setSelectedDetail] = useState<ExpenseWithParticipants | undefined>(
    undefined,
  );
  const [activeTripId, setActiveTripId] = useState<string | null>(
    subView.kind === 'trip' || subView.kind === 'expense_create' ? subView.tripId : null,
  );
  const activeTripIdRef = useRef<string | null>(activeTripId);
  activeTripIdRef.current = activeTripId;
  const requestIdRef = useRef(0);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [banner, setBanner] = useState<StatusBanner | null>(null);

  const replaceOrNavigate = onReplaceHash ?? onNavigateHash;
  const backOrFallback = onNavigateBackOrFallback ?? onNavigateHash;

  const allFriendsMap = useMemo(
    () => new Map(friends.map((friend) => [friend.id, friend])),
    [friends],
  );

  const loadBaseAndTrip = useCallback(async (): Promise<void> => {
    const requestId = ++requestIdRef.current;
    try {
      setLoadError(null);
      const [loadedTrips, loadedFriends, loadedCategories] = await Promise.all([
        tripRepository.listAll(),
        friendRepository.listAll({ includeArchived: true }),
        categoryRepository.listAll(),
      ]);
      if (requestId !== requestIdRef.current) return;

      let detailRecord: ExpenseWithParticipants | undefined;
      let targetTripId: string | null = null;

      if (subView.kind === 'expense_detail' || subView.kind === 'expense_edit') {
        detailRecord = await expenseRepository.getWithParticipants(subView.expenseId);
        if (requestId !== requestIdRef.current) return;
        targetTripId = detailRecord?.expense.tripId ?? null;
      } else if (subView.kind === 'trip' || subView.kind === 'expense_create') {
        targetTripId = subView.tripId;
      } else if (
        activeTripIdRef.current &&
        loadedTrips.some((t) => t.id === activeTripIdRef.current)
      ) {
        targetTripId = activeTripIdRef.current;
      } else {
        targetTripId = loadedTrips[0]?.id ?? null;
      }

      let nextTripFriendIds: string[] = [];
      let nextTripLinks: TripFriend[] = [];
      let nextExpenses: readonly ExpenseWithParticipants[] = [];
      let nextTripContributions: readonly CashPoolContribution[] = [];
      let nextTripAllocations: readonly ExpenseFundingAllocation[] = [];
      let nextDetailAllocations: readonly ExpenseFundingAllocation[] = [];

      if (targetTripId) {
        const [loadedLinks, tripExpenses, loadedContribs, loadedAllocs, loadedDetailAllocs] =
          await Promise.all([
            friendRepository.listByTrip(targetTripId, { includeArchived: true }),
            expenseRepository.listByTripWithParticipants(targetTripId, true),
            cashPoolRepository
              ? cashPoolRepository.listContributionsByTrip(targetTripId, true)
              : Promise.resolve([]),
            cashPoolRepository
              ? cashPoolRepository.listAllocationsByTrip(targetTripId)
              : Promise.resolve([]),
            cashPoolRepository && detailRecord
              ? cashPoolRepository.listAllocationsByExpense(detailRecord.expense.id)
              : Promise.resolve([]),
          ]);
        if (requestId !== requestIdRef.current) return;
        nextTripFriendIds = loadedLinks.map((entry) => entry.friend.id);
        nextTripLinks = loadedLinks.map((entry) => entry.link);
        nextExpenses = tripExpenses;
        nextTripContributions = loadedContribs;
        nextTripAllocations = loadedAllocs;
        nextDetailAllocations = loadedDetailAllocs;
      }

      setTrips(loadedTrips);
      setFriends(loadedFriends);
      setCategories(loadedCategories);
      setSelectedDetail(detailRecord);
      setActiveTripId(targetTripId);
      setTripFriendIds(nextTripFriendIds);
      setTripLinks(nextTripLinks);
      setExpenses(nextExpenses);
      setTripContributions(nextTripContributions);
      setTripAllocations(nextTripAllocations);
      setDetailAllocations(nextDetailAllocations);
    } catch (error: unknown) {
      if (requestId !== requestIdRef.current) return;
      setLoadError(
        error instanceof Error ? error.message : 'Unable to load expenses from IndexedDB.',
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
    subView,
  ]);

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

  const activeTripFriends = useMemo(
    () => tripFriends.filter((friend) => friend.archivedAt === null),
    [tripFriends],
  );

  const allocationsByExpenseId = useMemo(() => {
    const map = new Map<EntityId, ExpenseFundingAllocation[]>();
    for (const alloc of tripAllocations) {
      const list = map.get(alloc.expenseId) ?? [];
      list.push(alloc);
      map.set(alloc.expenseId, list);
    }
    return map;
  }, [tripAllocations]);

  const createCashPoolSummary = useMemo((): TripCashPoolSummary | undefined => {
    if (!selectedTrip || !cashPoolRepository) return undefined;
    return calculateTripCashPoolSummary({
      trip: selectedTrip,
      contributions: tripContributions,
      expenses: expenses.map((entry) => entry.expense),
      allocations: tripAllocations,
    });
  }, [selectedTrip, cashPoolRepository, tripContributions, expenses, tripAllocations]);

  const editCashPoolSummary = useMemo((): TripCashPoolSummary | undefined => {
    if (!selectedTrip || !cashPoolRepository || !selectedDetail) return undefined;
    return calculateTripCashPoolSummary({
      trip: selectedTrip,
      contributions: tripContributions,
      expenses: expenses.map((entry) => entry.expense),
      allocations: tripAllocations,
      excludeExpenseId: selectedDetail.expense.id,
    });
  }, [
    selectedTrip,
    cashPoolRepository,
    selectedDetail,
    tripContributions,
    expenses,
    tripAllocations,
  ]);

  const notifyAndRefresh = async (message: string): Promise<void> => {
    await loadBaseAndTrip();
    onDataChanged();
    setBanner({ tone: 'success', message });
  };

  const handleCreateExpense = async (
    input: ExpenseInput,
    fundingOptions: ExpenseFundingOptions,
  ): Promise<void> => {
    const created = await expenseRepository.create(input, fundingOptions);
    onDataChanged();
    setBanner({ tone: 'success', message: `Expense "${created.expense.description}" saved.` });
  };

  const handleUpdateExpense = async (
    expenseId: string,
    input: ExpenseInput,
    fundingOptions: ExpenseFundingOptions,
  ): Promise<void> => {
    const updated = await expenseRepository.update(expenseId, input, fundingOptions);
    onDataChanged();
    setBanner({ tone: 'success', message: `Expense "${updated.expense.description}" updated.` });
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
      const raw = error instanceof Error ? error.message : 'Could not restore expense.';
      const friendly = selectedTrip
        ? formatFundingErrorMessage(
            raw,
            allFriendsMap,
            selectedTrip.currencyCode,
            selectedTrip.currencyExponent,
          )
        : raw;
      const isPoolFailure = /cash pool/i.test(raw);
      setBanner({
        tone: 'error',
        message: friendly,
        actionLabel: isPoolFailure && selectedTrip ? 'View Cash Pool' : undefined,
        actionHash:
          isPoolFailure && selectedTrip
            ? `#/trips/${encodeURIComponent(selectedTrip.id)}/cash-pool`
            : undefined,
      });
      throw error;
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
          <span className="flex flex-wrap items-center gap-2">
            {banner.tone === 'success' && (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
            )}
            <span>{banner.message}</span>
            {banner.actionLabel && banner.actionHash && (
              <button
                type="button"
                onClick={() => onNavigateHash(banner.actionHash!)}
                className="font-semibold underline underline-offset-2 hover:opacity-80"
              >
                {banner.actionLabel}
              </button>
            )}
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
      ) : subView.kind === 'expense_create' ? (
        !selectedTrip ? (
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <h2 className="text-lg font-semibold text-slate-900">Trip not found</h2>
            <p className="mt-1.5 text-sm text-slate-600">
              No trip exists with ID{' '}
              <code className="rounded bg-slate-100 px-1.5 py-0.5">{subView.tripId}</code>.
            </p>
            <button
              type="button"
              onClick={() => backOrFallback('#/expenses')}
              className="mt-4 min-h-[48px] rounded-xl bg-brand-700 px-5 text-sm font-medium text-white hover:bg-brand-800"
            >
              Back to Expenses
            </button>
          </section>
        ) : activeTripFriends.length === 0 ? (
          <section className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center shadow-xs sm:p-8">
            <Users className="mx-auto h-8 w-8 text-slate-400" aria-hidden="true" />
            <h2 className="mt-3 text-base font-semibold text-slate-900">
              Add friends to {selectedTrip.name}
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              You need at least one active friend in this trip before recording expenses.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => backOrFallback(`#/expenses/trip/${encodeURIComponent(selectedTrip.id)}`)}
                className="min-h-[48px] rounded-xl border border-slate-200 bg-white px-5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Back to Expenses
              </button>
              <button
                type="button"
                onClick={() => onNavigateHash(`#/trips/${encodeURIComponent(selectedTrip.id)}`)}
                className="min-h-[48px] rounded-xl bg-brand-700 px-5 py-2 text-sm font-medium text-white hover:bg-brand-800"
              >
                Add Friends to Trip
              </button>
            </div>
          </section>
        ) : (
          <GuardedExpenseFormScreen
            key={`expense-create-${selectedTrip.id}`}
            mode="create"
            backLabel="Back to Expenses"
            trip={selectedTrip}
            tripFriends={tripFriends}
            tripLinks={tripLinks}
            allFriendsMap={allFriendsMap}
            categories={categories}
            cashPoolSummary={createCashPoolSummary}
            onSubmit={handleCreateExpense}
            onLeave={() => backOrFallback(`#/expenses/trip/${encodeURIComponent(selectedTrip.id)}`)}
            onLeaveAfterSave={() =>
              backOrFallback(`#/expenses/trip/${encodeURIComponent(selectedTrip.id)}`)
            }
          />
        )
      ) : subView.kind === 'expense_edit' ? (
        selectedDetail && selectedTrip ? (
          selectedDetail.expense.deletedAt !== null ? (
            <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
              <h2 className="text-lg font-semibold text-slate-900">Expense is deleted</h2>
              <p className="mt-1.5 text-sm text-slate-600">
                Restore this expense from the detail screen before editing it.
              </p>
              <button
                type="button"
                onClick={() =>
                  backOrFallback(`#/expenses/${encodeURIComponent(selectedDetail.expense.id)}`)
                }
                className="mt-4 min-h-[48px] rounded-xl bg-brand-700 px-5 text-sm font-medium text-white hover:bg-brand-800"
              >
                Back to Expense Detail
              </button>
            </section>
          ) : (
            <GuardedExpenseFormScreen
              key={`expense-edit-${selectedDetail.expense.id}`}
              mode="edit"
              backLabel="Cancel Editing"
              trip={selectedTrip}
              tripFriends={tripFriends}
              tripLinks={tripLinks}
              allFriendsMap={allFriendsMap}
              categories={categories}
              initialExpense={selectedDetail.expense}
              initialParticipants={selectedDetail.participants}
              initialAllocations={detailAllocations}
              cashPoolSummary={editCashPoolSummary}
              onSubmit={(input, fundingOptions) =>
                handleUpdateExpense(selectedDetail.expense.id, input, fundingOptions)
              }
              onLeave={() =>
                backOrFallback(`#/expenses/${encodeURIComponent(selectedDetail.expense.id)}`)
              }
              onLeaveAfterSave={() =>
                backOrFallback(`#/expenses/${encodeURIComponent(selectedDetail.expense.id)}`)
              }
            />
          )
        ) : (
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <h2 className="text-lg font-semibold text-slate-900">Expense not found</h2>
            <p className="mt-1.5 text-sm text-slate-600">
              No expense exists with ID{' '}
              <code className="rounded bg-slate-100 px-1.5 py-0.5">{subView.expenseId}</code>.
            </p>
            <button
              type="button"
              onClick={() => backOrFallback('#/expenses')}
              className="mt-4 min-h-[48px] rounded-xl bg-brand-700 px-5 text-sm font-medium text-white hover:bg-brand-800"
            >
              Back to Expenses
            </button>
          </section>
        )
      ) : subView.kind === 'expense_detail' ? (
        selectedDetail && selectedTrip ? (
          <ExpenseDetailView
            record={selectedDetail}
            trip={selectedTrip}
            allFriendsMap={allFriendsMap}
            categories={categories}
            allocations={detailAllocations}
            onOpenCashPool={
              cashPoolRepository
                ? (tripId) => onNavigateHash(`#/trips/${encodeURIComponent(tripId)}/cash-pool`)
                : undefined
            }
            onBack={() =>
              backOrFallback(`#/expenses/trip/${encodeURIComponent(selectedTrip.id)}`)
            }
            onEditExpense={(expenseId) =>
              onNavigateHash(`#/expenses/${encodeURIComponent(expenseId)}/edit`)
            }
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
              onClick={() => backOrFallback('#/expenses')}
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
            replaceOrNavigate(`#/expenses/trip/${encodeURIComponent(tripId)}`);
          }}
          tripFriends={tripFriends}
          allFriendsMap={allFriendsMap}
          categories={categories}
          expenses={expenses}
          allocationsByExpenseId={cashPoolRepository ? allocationsByExpenseId : undefined}
          onOpenCashPool={
            cashPoolRepository
              ? (tripId) => onNavigateHash(`#/trips/${encodeURIComponent(tripId)}/cash-pool`)
              : undefined
          }
          onAddExpense={(tripId) =>
            onNavigateHash(`#/expenses/trip/${encodeURIComponent(tripId)}/new`)
          }
          onOpenExpense={(expenseId) =>
            onNavigateHash(`#/expenses/${encodeURIComponent(expenseId)}`)
          }
          onGoToTrips={() => replaceOrNavigate('#/trips')}
          onGoToTripFriends={(tripId) =>
            onNavigateHash(`#/trips/${encodeURIComponent(tripId)}`)
          }
          onOpenBalances={(tripId) =>
            replaceOrNavigate(`#/balances/trip/${encodeURIComponent(tripId)}`)
          }
        />
      )}
    </div>
  );
}

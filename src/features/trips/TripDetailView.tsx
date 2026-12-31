import { useMemo, useState, type ReactNode } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  CalendarDays,
  Pencil,
  PiggyBank,
  Receipt,
  RotateCcw,
  Share2,
  UserPlus,
  Users,
} from 'lucide-react';
import type { Friend, Trip } from '../../domain/entities/types';
import type { TripCashPoolSummary } from '../../domain/cashPool/cashPoolEngine';
import { formatMinorAmount } from '../../domain/expenses/moneyAndSplits';
import type { FriendInput, TripInput } from '../../domain/validation/guards';
import type { FriendWithLink } from '../../data/repositories/interfaces';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { FriendForm } from '../friends/FriendForm';
import { TripForm } from './TripForm';

export interface TripDetailViewProps {
  readonly trip: Trip;
  readonly linkedFriends: readonly FriendWithLink[];
  readonly allFriends: readonly Friend[];
  readonly onBack: () => void;
  readonly onUpdateTrip: (tripId: string, input: TripInput) => Promise<void>;
  readonly onAddExistingFriend: (tripId: string, friendId: string) => Promise<void>;
  readonly onCreateAndAddFriend: (tripId: string, input: FriendInput) => Promise<void>;
  readonly onUpdateFriend: (friendId: string, input: FriendInput) => Promise<void>;
  readonly onArchiveFriend: (friendId: string) => Promise<void>;
  readonly onRestoreFriend: (friendId: string) => Promise<void>;
  readonly onOpenExpenses?: (tripId: string) => void;
  readonly onOpenCashPool?: (tripId: string) => void;
  readonly cashPoolSummary?: TripCashPoolSummary;
  readonly onOpenShareDialog?: (trip: Trip) => void;
  readonly currencyLocked?: boolean;
}

function formatDateRange(trip: Trip): string {
  if (trip.startDate && trip.endDate) return `${trip.startDate} → ${trip.endDate}`;
  if (trip.startDate) return `From ${trip.startDate}`;
  if (trip.endDate) return `Until ${trip.endDate}`;
  return 'Not set';
}

export function TripDetailView({
  trip,
  linkedFriends,
  allFriends,
  onBack,
  onUpdateTrip,
  onAddExistingFriend,
  onCreateAndAddFriend,
  onUpdateFriend,
  onArchiveFriend,
  onRestoreFriend,
  onOpenExpenses,
  onOpenCashPool,
  cashPoolSummary,
  onOpenShareDialog,
  currencyLocked = false,
}: TripDetailViewProps): ReactNode {
  const [editingTrip, setEditingTrip] = useState(false);
  const [showAddExisting, setShowAddExisting] = useState(false);
  const [showCreateFriend, setShowCreateFriend] = useState(false);
  const [selectedExistingFriendId, setSelectedExistingFriendId] = useState('');
  const [addExistingError, setAddExistingError] = useState<string | null>(null);
  const [addingExisting, setAddingExisting] = useState(false);
  const [editingFriend, setEditingFriend] = useState<Friend | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    readonly kind: 'archive' | 'restore';
    readonly friend: Friend;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const linkedFriendIds = useMemo(
    () => new Set(linkedFriends.map((entry) => entry.friend.id)),
    [linkedFriends],
  );

  // Archived friends MUST NOT be selectable for new trip participation.
  const availableActiveFriends = useMemo(
    () =>
      allFriends.filter((friend) => friend.archivedAt === null && !linkedFriendIds.has(friend.id)),
    [allFriends, linkedFriendIds],
  );

  const activeLinked = linkedFriends.filter((entry) => entry.friend.archivedAt === null);
  const archivedLinked = linkedFriends.filter((entry) => entry.friend.archivedAt !== null);

  const handleLinkExisting = async (): Promise<void> => {
    if (!selectedExistingFriendId) {
      setAddExistingError('Select an active friend to add to this trip.');
      return;
    }
    setAddExistingError(null);
    setAddingExisting(true);
    try {
      await onAddExistingFriend(trip.id, selectedExistingFriendId);
      setSelectedExistingFriendId('');
      setShowAddExisting(false);
    } catch (error: unknown) {
      setAddExistingError(error instanceof Error ? error.message : 'Could not add friend.');
    } finally {
      setAddingExisting(false);
    }
  };

  const handleConfirm = async (): Promise<void> => {
    if (!confirmAction) return;
    setConfirmBusy(true);
    try {
      if (confirmAction.kind === 'archive') {
        await onArchiveFriend(confirmAction.friend.id);
      } else {
        await onRestoreFriend(confirmAction.friend.id);
      }
      setConfirmAction(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex min-h-[48px] items-center gap-2 rounded-xl px-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to Trips
      </button>

      {editingTrip ? (
        <TripForm
          mode="edit"
          initialTrip={trip}
          currencyLocked={currencyLocked}
          onSubmit={async (input) => {
            await onUpdateTrip(trip.id, input);
            setEditingTrip(false);
          }}
          onCancel={() => setEditingTrip(false)}
        />
      ) : (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-semibold text-slate-900">{trip.name}</h2>
                <span className="rounded-full bg-brand-50 px-3 py-0.5 text-xs font-semibold text-brand-800">
                  {trip.currencyCode} · {trip.currencyExponent} decimals
                </span>
              </div>
              {trip.description && (
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{trip.description}</p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onOpenShareDialog && (
                <button
                  type="button"
                  onClick={() => onOpenShareDialog(trip)}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-brand-200 bg-brand-50 px-4 py-2 text-sm font-medium text-brand-800 transition hover:bg-brand-100"
                >
                  <Share2 className="h-4 w-4" aria-hidden="true" />
                  Share / Cloud
                </button>
              )}
              <button
                type="button"
                onClick={() => setEditingTrip(true)}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              >
                <Pencil className="h-4 w-4" aria-hidden="true" />
                Edit Trip
              </button>
            </div>
          </div>

          <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl bg-slate-50 p-3">
              <dt className="flex items-center gap-1 text-xs text-slate-500">
                <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                Trip dates
              </dt>
              <dd className="mt-1 text-sm font-medium text-slate-900">{formatDateRange(trip)}</dd>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <dt className="text-xs text-slate-500">Currency</dt>
              <dd className="mt-1 text-sm font-medium text-slate-900">
                {trip.currencyCode} (exponent {trip.currencyExponent})
              </dd>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <dt className="flex items-center gap-1 text-xs text-slate-500">
                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                Participants
              </dt>
              <dd className="mt-1 text-sm font-medium text-slate-900">
                {activeLinked.length} active
                {archivedLinked.length > 0 ? ` · ${archivedLinked.length} archived` : ''}
              </dd>
            </div>
          </dl>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-[11px] text-slate-500">
              Manage expenses, balances, settlements, reports, and local Cash Pool funds for this
              trip.
            </p>
            {onOpenExpenses && (
              <button
                type="button"
                onClick={() => onOpenExpenses(trip.id)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-brand-700 px-4 py-2 text-xs font-medium text-white transition hover:bg-brand-800"
              >
                <Receipt className="h-4 w-4" aria-hidden="true" />
                Manage Expenses
              </button>
            )}
          </div>
        </section>
      )}

      {/* Compact Cash Pool Summary Card */}
      {onOpenCashPool && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                <PiggyBank className="h-4 w-4 text-brand-700" aria-hidden="true" />
                Cash Pool (Optional)
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Local-only upfront deposits derived separately from split balances.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenCashPool(trip.id)}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-brand-200 bg-brand-50 px-4 py-2 text-sm font-medium text-brand-800 transition hover:bg-brand-100"
            >
              <PiggyBank className="h-4 w-4" aria-hidden="true" />
              {cashPoolSummary && cashPoolSummary.totalContributedMinor > 0
                ? 'Manage Cash Pool'
                : 'Set Up Cash Pool'}
            </button>
          </div>
          {cashPoolSummary && (
            <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl bg-slate-50 p-3">
                <dt className="text-xs text-slate-500">Total Contributed</dt>
                <dd className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900">
                  {formatMinorAmount(
                    cashPoolSummary.totalContributedMinor,
                    trip.currencyCode,
                    trip.currencyExponent,
                  )}
                </dd>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <dt className="text-xs text-slate-500">Total Allocated</dt>
                <dd className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900">
                  {formatMinorAmount(
                    cashPoolSummary.totalAllocatedMinor,
                    trip.currencyCode,
                    trip.currencyExponent,
                  )}
                </dd>
              </div>
              <div className="rounded-xl bg-brand-50 p-3 ring-1 ring-brand-100">
                <dt className="text-xs font-medium text-brand-800">Total Available</dt>
                <dd className="mt-1 font-mono text-sm font-semibold tabular-nums text-brand-800">
                  {formatMinorAmount(
                    cashPoolSummary.totalAvailableMinor,
                    trip.currencyCode,
                    trip.currencyExponent,
                  )}
                </dd>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <dt className="text-xs text-slate-500">Active contributors</dt>
                <dd className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900">
                  {cashPoolSummary.rows.filter((r) => r.totalContributedMinor > 0).length}
                </dd>
              </div>
            </dl>
          )}
        </section>
      )}

      {/* Trip Participants */}
      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Friends in This Trip</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Friends share one identity across multiple trips. Archived friends stay visible for
              history.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {availableActiveFriends.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setShowAddExisting((prev) => !prev);
                  setShowCreateFriend(false);
                  setEditingFriend(null);
                  setAddExistingError(null);
                }}
                className="inline-flex min-h-[48px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              >
                <Users className="h-4 w-4" aria-hidden="true" />
                Add Existing
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setShowCreateFriend((prev) => !prev);
                setShowAddExisting(false);
                setEditingFriend(null);
              }}
              className="inline-flex min-h-[48px] items-center gap-1.5 rounded-xl bg-brand-700 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-brand-800"
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              New Friend
            </button>
          </div>
        </div>

        {showAddExisting && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <label
              htmlFor="existing-friend-select"
              className="block text-sm font-medium text-slate-700"
            >
              Select active friend
            </label>
            <p className="mt-0.5 text-xs text-slate-500">
              Only active friends not yet in this trip are listed. Archived friends cannot be added
              for new participation.
            </p>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <select
                id="existing-friend-select"
                value={selectedExistingFriendId}
                onChange={(event) => setSelectedExistingFriendId(event.target.value)}
                className="min-h-[48px] flex-1 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900"
              >
                <option value="">Choose a friend…</option>
                {availableActiveFriends.map((friend) => (
                  <option key={friend.id} value={friend.id}>
                    {friend.displayName}
                    {friend.paymentHandle ? ` (${friend.paymentHandle})` : ''}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={addingExisting}
                onClick={() => void handleLinkExisting()}
                className="min-h-[48px] rounded-xl bg-brand-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-800 disabled:opacity-50"
              >
                {addingExisting ? 'Adding…' : 'Add to Trip'}
              </button>
            </div>
            {addExistingError && (
              <p role="alert" className="mt-2 text-xs text-rose-700">
                {addExistingError}
              </p>
            )}
          </div>
        )}

        {showCreateFriend && (
          <FriendForm
            mode="create"
            heading="Add New Friend to Trip"
            submitLabel="Create & Add to Trip"
            existingFriends={allFriends}
            onSubmit={async (input) => {
              await onCreateAndAddFriend(trip.id, input);
              setShowCreateFriend(false);
            }}
            onCancel={() => setShowCreateFriend(false)}
          />
        )}

        {editingFriend && (
          <FriendForm
            mode="edit"
            initialFriend={editingFriend}
            existingFriends={allFriends}
            onSubmit={async (input) => {
              await onUpdateFriend(editingFriend.id, input);
              setEditingFriend(null);
            }}
            onCancel={() => setEditingFriend(null)}
          />
        )}

        {linkedFriends.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center text-sm text-slate-600">
            No friends added to this trip yet. Add an existing active friend or create a new one.
          </p>
        ) : (
          <div className="space-y-4">
            {activeLinked.length > 0 && (
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {activeLinked.map(({ friend }) => (
                  <li
                    key={friend.id}
                    className="flex flex-wrap items-center justify-between gap-3 p-3.5 sm:px-4"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-slate-900">{friend.displayName}</span>
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                          Active
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {friend.paymentHandle ? friend.paymentHandle : 'No payment handle saved'}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingFriend(friend);
                          setShowCreateFriend(false);
                          setShowAddExisting(false);
                        }}
                        className="inline-flex min-h-[48px] items-center gap-1 rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmAction({ kind: 'archive', friend })}
                        className="inline-flex min-h-[48px] items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-3 text-xs font-medium text-amber-800 hover:bg-amber-100"
                      >
                        <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                        Archive
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {archivedLinked.length > 0 && (
              <div>
                <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <ArchiveRestore className="h-3.5 w-3.5" aria-hidden="true" />
                  Archived (Preserved for History)
                </p>
                <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/70">
                  {archivedLinked.map(({ friend }) => (
                    <li
                      key={friend.id}
                      className="flex flex-wrap items-center justify-between gap-3 p-3.5 sm:px-4"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-slate-700">{friend.displayName}</span>
                          <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                            Archived
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-slate-500">
                          {friend.paymentHandle ? friend.paymentHandle : 'No payment handle saved'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setConfirmAction({ kind: 'restore', friend })}
                        className="inline-flex min-h-[48px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        Restore
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={confirmAction !== null}
        title={
          confirmAction?.kind === 'archive'
            ? `Archive ${confirmAction.friend.displayName}?`
            : `Restore ${confirmAction?.friend.displayName ?? 'friend'}?`
        }
        description={
          confirmAction?.kind === 'archive'
            ? 'This friend will remain linked to historical trip records and will never be permanently deleted. Archived friends cannot be added to new trips until restored.'
            : 'This friend will become active again and available for selection in trips.'
        }
        confirmLabel={confirmAction?.kind === 'archive' ? 'Archive Friend' : 'Restore Friend'}
        tone={confirmAction?.kind === 'archive' ? 'warning' : 'brand'}
        busy={confirmBusy}
        onConfirm={() => void handleConfirm()}
        onCancel={() => {
          if (!confirmBusy) setConfirmAction(null);
        }}
      />
    </div>
  );
}

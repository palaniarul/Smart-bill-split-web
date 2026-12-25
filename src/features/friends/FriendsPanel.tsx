import { useMemo, useState, type ReactNode } from 'react';
import { Archive, Pencil, Plus, RotateCcw, Users } from 'lucide-react';
import type { Friend, Trip } from '../../domain/entities/types';
import type { FriendInput } from '../../domain/validation/guards';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { FriendForm } from './FriendForm';

export interface FriendsPanelProps {
  readonly friends: readonly Friend[];
  readonly tripsByFriend: ReadonlyMap<string, readonly Trip[]>;
  readonly onCreateFriend: (input: FriendInput) => Promise<void>;
  readonly onUpdateFriend: (friendId: string, input: FriendInput) => Promise<void>;
  readonly onArchiveFriend: (friendId: string) => Promise<void>;
  readonly onRestoreFriend: (friendId: string) => Promise<void>;
  readonly onOpenTrip: (tripId: string) => void;
}

export function FriendsPanel({
  friends,
  tripsByFriend,
  onCreateFriend,
  onUpdateFriend,
  onArchiveFriend,
  onRestoreFriend,
  onOpenTrip,
}: FriendsPanelProps): ReactNode {
  const [statusTab, setStatusTab] = useState<'active' | 'archived'>('active');
  const [creating, setCreating] = useState(false);
  const [editingFriend, setEditingFriend] = useState<Friend | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    readonly kind: 'archive' | 'restore';
    readonly friend: Friend;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const activeFriends = useMemo(
    () => friends.filter((friend) => friend.archivedAt === null),
    [friends],
  );
  const archivedFriends = useMemo(
    () => friends.filter((friend) => friend.archivedAt !== null),
    [friends],
  );

  const visibleFriends = statusTab === 'active' ? activeFriends : archivedFriends;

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
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Friends Directory</h2>
          <p className="mt-0.5 text-sm text-slate-600">
            One identity per friend across all trips. No login or account needed.
          </p>
        </div>
        {!creating && (
          <button
            type="button"
            onClick={() => {
              setCreating(true);
              setEditingFriend(null);
            }}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-brand-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-800"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add Friend
          </button>
        )}
      </div>

      {/* Active / Archived tabs */}
      <div
        role="tablist"
        aria-label="Friend status filter"
        className="inline-flex rounded-xl border border-slate-200 bg-white p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={statusTab === 'active'}
          onClick={() => setStatusTab('active')}
          className={`min-h-[44px] rounded-lg px-4 text-sm font-medium transition ${
            statusTab === 'active'
              ? 'bg-brand-700 text-white'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          Active ({activeFriends.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={statusTab === 'archived'}
          onClick={() => setStatusTab('archived')}
          className={`min-h-[44px] rounded-lg px-4 text-sm font-medium transition ${
            statusTab === 'archived'
              ? 'bg-slate-800 text-white'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          Archived ({archivedFriends.length})
        </button>
      </div>

      {creating && (
        <FriendForm
          mode="create"
          existingFriends={friends}
          onSubmit={async (input) => {
            await onCreateFriend(input);
            setCreating(false);
            setStatusTab('active');
          }}
          onCancel={() => setCreating(false)}
        />
      )}

      {editingFriend && (
        <FriendForm
          mode="edit"
          initialFriend={editingFriend}
          existingFriends={friends}
          onSubmit={async (input) => {
            await onUpdateFriend(editingFriend.id, input);
            setEditingFriend(null);
          }}
          onCancel={() => setEditingFriend(null)}
        />
      )}

      {visibleFriends.length === 0 ? (
        <section className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-600">
            <Users className="h-6 w-6" aria-hidden="true" />
          </div>
          <h3 className="mt-4 text-base font-semibold text-slate-900">
            {statusTab === 'active' ? 'No active friends yet' : 'No archived friends'}
          </h3>
          <p className="mx-auto mt-1.5 max-w-sm text-sm text-slate-600">
            {statusTab === 'active'
              ? 'Add friends here and link them to one or more trips without duplicating identities.'
              : 'Archived friends remain preserved here for historical records and can be restored anytime.'}
          </p>
        </section>
      ) : (
        <ul className="space-y-3" aria-label={`${statusTab} friends list`}>
          {visibleFriends.map((friend) => {
            const linkedTrips = tripsByFriend.get(friend.id) ?? [];
            const isArchived = friend.archivedAt !== null;
            return (
              <li
                key={friend.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-semibold text-slate-900">
                        {friend.displayName}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                          isArchived
                            ? 'bg-slate-200 text-slate-700'
                            : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {isArchived ? 'Archived' : 'Active'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {friend.paymentHandle
                        ? `Payment handle: ${friend.paymentHandle}`
                        : 'No payment handle saved'}
                    </p>
                    {linkedTrips.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {linkedTrips.map((trip) => (
                          <button
                            key={trip.id}
                            type="button"
                            onClick={() => onOpenTrip(trip.id)}
                            className="inline-flex min-h-[32px] items-center rounded-lg bg-brand-50 px-2.5 text-xs font-medium text-brand-800 transition hover:bg-brand-100"
                          >
                            {trip.name}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingFriend(friend);
                        setCreating(false);
                      }}
                      className="inline-flex min-h-[48px] items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      Edit
                    </button>
                    {isArchived ? (
                      <button
                        type="button"
                        onClick={() => setConfirmAction({ kind: 'restore', friend })}
                        className="inline-flex min-h-[48px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        Restore
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmAction({ kind: 'archive', friend })}
                        className="inline-flex min-h-[48px] items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-3 text-xs font-medium text-amber-800 hover:bg-amber-100"
                      >
                        <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                        Archive
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={confirmAction !== null}
        title={
          confirmAction?.kind === 'archive'
            ? `Archive ${confirmAction.friend.displayName}?`
            : `Restore ${confirmAction?.friend.displayName ?? 'friend'}?`
        }
        description={
          confirmAction?.kind === 'archive'
            ? 'This friend will never be hard-deleted and stays attached to existing trip history. Archived friends cannot be added to new trips until restored.'
            : 'This friend will be marked active and selectable for trip participation again.'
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

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { CheckCircle2, Users, WalletCards, X } from 'lucide-react';
import type { Friend, Trip, TripFriend } from '../../domain/entities/types';
import type { FriendInput, TripInput } from '../../domain/validation/guards';
import type {
  FriendRepository,
  FriendWithLink,
  TripRepository,
} from '../../data/repositories/interfaces';
import type { TripsSubView } from '../../app/routes';
import { FriendsPanel } from '../friends/FriendsPanel';
import { TripDetailView } from './TripDetailView';
import { TripsPanel } from './TripsPanel';

export interface TripsAndFriendsViewProps {
  readonly tripRepository: TripRepository;
  readonly friendRepository: FriendRepository;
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

export function TripsAndFriendsView({
  tripRepository,
  friendRepository,
  subView,
  onNavigateHash,
  onReplaceHash,
  onNavigateBackOrFallback,
  onDataChanged,
  onOpenShareDialog,
}: TripsAndFriendsViewProps): ReactNode {
  const replaceOrNavigate = onReplaceHash ?? onNavigateHash;
  const [trips, setTrips] = useState<readonly Trip[]>([]);
  const [friends, setFriends] = useState<readonly Friend[]>([]);
  const [tripLinks, setTripLinks] = useState<readonly TripFriend[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [banner, setBanner] = useState<StatusBanner | null>(null);
  const [selectedTripCurrencyLocked, setSelectedTripCurrencyLocked] = useState(false);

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

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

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
    if (subView.kind !== 'trip_detail') return undefined;
    return trips.find((trip) => trip.id === subView.tripId);
  }, [subView, trips]);

  const linkedFriendsForSelectedTrip = useMemo((): readonly FriendWithLink[] => {
    if (subView.kind !== 'trip_detail') return [];
    const friendMap = new Map(friends.map((friend) => [friend.id, friend]));
    const rows: FriendWithLink[] = [];
    for (const link of tripLinks) {
      if (link.tripId !== subView.tripId) continue;
      const friend = friendMap.get(link.friendId);
      if (friend) {
        rows.push({ friend, link });
      }
    }
    return rows.sort((a, b) =>
      a.friend.displayName.localeCompare(b.friend.displayName, undefined, {
        sensitivity: 'base',
      }),
    );
  }, [subView, tripLinks, friends]);

  const notifyAndRefresh = async (message: string): Promise<void> => {
    await loadAll();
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
            onBack={() =>
              onNavigateBackOrFallback ? onNavigateBackOrFallback('#/trips') : onNavigateHash('#/trips')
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

import { useState, type ReactNode } from 'react';
import { CalendarDays, ChevronRight, Plus, Users, WalletCards } from 'lucide-react';
import type { Trip } from '../../domain/entities/types';
import type { TripInput } from '../../domain/validation/guards';
import { TripForm } from './TripForm';

export interface TripsPanelProps {
  readonly trips: readonly Trip[];
  readonly friendCountByTrip: ReadonlyMap<string, number>;
  readonly onCreateTrip: (input: TripInput) => Promise<Trip>;
  readonly onOpenTrip: (tripId: string) => void;
}

function formatDateRange(trip: Trip): string {
  if (trip.startDate && trip.endDate) return `${trip.startDate} → ${trip.endDate}`;
  if (trip.startDate) return `From ${trip.startDate}`;
  if (trip.endDate) return `Until ${trip.endDate}`;
  return 'Dates not set';
}

export function TripsPanel({
  trips,
  friendCountByTrip,
  onCreateTrip,
  onOpenTrip,
}: TripsPanelProps): ReactNode {
  const [creating, setCreating] = useState(false);

  const handleCreate = async (input: TripInput): Promise<void> => {
    await onCreateTrip(input);
    setCreating(false);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Trips</h2>
          <p className="mt-0.5 text-sm text-slate-600">
            Independent trips with per-trip currency settings.
          </p>
        </div>
        {!creating && (
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-brand-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-800"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            New Trip
          </button>
        )}
      </div>

      {creating && (
        <TripForm mode="create" onSubmit={handleCreate} onCancel={() => setCreating(false)} />
      )}

      {trips.length === 0 && !creating ? (
        <section className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
            <WalletCards className="h-6 w-6" aria-hidden="true" />
          </div>
          <h3 className="mt-4 text-base font-semibold text-slate-900">No trips yet</h3>
          <p className="mx-auto mt-1.5 max-w-sm text-sm text-slate-600">
            Create your first trip to configure its currency and add friends. Each trip keeps its
            own isolated expense ledger.
          </p>
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="mt-5 inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-brand-700 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-brand-800"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Create Your First Trip
          </button>
        </section>
      ) : (
        <ul className="space-y-3" aria-label="Trips list">
          {trips.map((trip) => {
            const participantCount = friendCountByTrip.get(trip.id) ?? 0;
            return (
              <li key={trip.id}>
                <button
                  type="button"
                  onClick={() => onOpenTrip(trip.id)}
                  className="group flex min-h-[76px] w-full items-center gap-4 rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-xs transition hover:border-brand-600 hover:bg-brand-50/30 sm:p-5"
                >
                  <div className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl bg-brand-50 text-brand-800">
                    <span className="text-xs font-bold tracking-wide">{trip.currencyCode}</span>
                    <span className="text-[10px] text-brand-700">{trip.currencyExponent}d</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-base font-semibold text-slate-900">
                        {trip.name}
                      </span>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                        {trip.currencyCode} · {trip.currencyExponent} dec
                      </span>
                    </div>
                    {trip.description && (
                      <p className="mt-0.5 truncate text-xs text-slate-600">{trip.description}</p>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                        {formatDateRange(trip)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Users className="h-3.5 w-3.5" aria-hidden="true" />
                        {participantCount} {participantCount === 1 ? 'friend' : 'friends'}
                      </span>
                    </div>
                  </div>
                  <ChevronRight
                    className="h-5 w-5 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-brand-700"
                    aria-hidden="true"
                  />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

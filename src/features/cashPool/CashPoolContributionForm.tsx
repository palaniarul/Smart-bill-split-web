import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { CalendarDays, Info } from 'lucide-react';
import type {
  CashPoolContribution,
  EntityId,
  ExpensePaymentMode,
  Friend,
  Trip,
  TripFriend,
} from '../../domain/entities/types';
import {
  evaluateTripFriendEligibility,
  validateContributionInput,
  validateContributionUpdateInput,
  type CashPoolContributionInput,
  type CashPoolContributionUpdateInput,
  type FriendPoolBalance,
} from '../../domain/cashPool/cashPoolEngine';
import {
  formatMinorAmount,
  formatMinorToInputString,
  parseAmountToMinor,
} from '../../domain/expenses/moneyAndSplits';
import { getTodayLocalDate } from '../../domain/validation/guards';
import { RepositoryValidationError } from '../../data/repositories/interfaces';
import {
  PAYMENT_MODE_OPTIONS,
  formatFundingErrorMessage,
} from './cashPoolLabels';

export interface CashPoolContributionFormProps {
  readonly mode: 'create' | 'edit';
  readonly trip: Trip;
  readonly linkedFriends: readonly { readonly friend: Friend; readonly link: TripFriend }[];
  readonly allFriendsMap: ReadonlyMap<EntityId, Friend>;
  readonly initialContribution?: CashPoolContribution;
  /** Derived friend balance excluding the edited contribution (for live downward-edit preview). */
  readonly baseBalanceExcludingCurrent?: FriendPoolBalance;
  readonly onSubmitCreate?: (input: CashPoolContributionInput) => Promise<void>;
  readonly onSubmitUpdate?: (
    contributionId: EntityId,
    input: CashPoolContributionUpdateInput,
  ) => Promise<void>;
  readonly onCancel: () => void;
  readonly onDirtyChange?: (dirty: boolean) => void;
}

export function CashPoolContributionForm({
  mode,
  trip,
  linkedFriends,
  allFriendsMap,
  initialContribution,
  baseBalanceExcludingCurrent,
  onSubmitCreate,
  onSubmitUpdate,
  onCancel,
  onDirtyChange,
}: CashPoolContributionFormProps): ReactNode {
  const isArchivedTrip = trip.archivedAt !== null;

  // Dual archive eligibility check strictly required for NEW Cash Pool contributions.
  const eligibleFriends = useMemo(
    () =>
      linkedFriends
        .filter(({ friend, link }) => evaluateTripFriendEligibility(friend, link).isEligibleForNewFunding)
        .map(({ friend }) => friend)
        .sort((a, b) =>
          a.displayName.localeCompare(b.displayName, undefined, { sensitivity: 'base' }),
        ),
    [linkedFriends],
  );

  const linkByFriendId = useMemo(
    () => new Map(linkedFriends.map(({ friend, link }) => [friend.id, link])),
    [linkedFriends],
  );

  const [friendId, setFriendId] = useState<string>(
    initialContribution?.friendId ?? eligibleFriends[0]?.id ?? '',
  );
  const [amountRaw, setAmountRaw] = useState<string>(() =>
    initialContribution
      ? formatMinorToInputString(initialContribution.amountMinor, trip.currencyExponent)
      : '',
  );
  const [contributionDate, setContributionDate] = useState<string>(
    initialContribution?.contributionDate ?? getTodayLocalDate(),
  );
  const [paymentMethod, setPaymentMethod] = useState<ExpensePaymentMode | ''>(
    initialContribution?.paymentMethod ?? '',
  );
  const [notes, setNotes] = useState<string>(initialContribution?.notes ?? '');
  const [fieldErrors, setFieldErrors] = useState<Readonly<Record<string, string>>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [initialSnapshot] = useState(() => ({
    friendId,
    amountRaw,
    contributionDate,
    paymentMethod,
    notes,
  }));

  const isDirty = useMemo(
    () =>
      friendId !== initialSnapshot.friendId ||
      amountRaw !== initialSnapshot.amountRaw ||
      contributionDate !== initialSnapshot.contributionDate ||
      paymentMethod !== initialSnapshot.paymentMethod ||
      notes !== initialSnapshot.notes,
    [friendId, amountRaw, contributionDate, paymentMethod, notes, initialSnapshot],
  );

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    return () => {
      onDirtyChange?.(false);
    };
  }, [onDirtyChange]);

  const parsedAmount = useMemo(
    () => parseAmountToMinor(amountRaw, trip.currencyExponent),
    [amountRaw, trip.currencyExponent],
  );

  const editedContributor =
    initialContribution ? allFriendsMap.get(initialContribution.friendId) : undefined;

  const projectedBalanceAfterEdit = useMemo(() => {
    if (mode !== 'edit' || !initialContribution || !baseBalanceExcludingCurrent || !parsedAmount.ok) {
      return null;
    }
    const nextAvailable = baseBalanceExcludingCurrent.availableMinor + parsedAmount.amountMinor;
    return {
      currentAvailableMinor:
        baseBalanceExcludingCurrent.availableMinor + initialContribution.amountMinor,
      nextAvailableMinor: nextAvailable,
      allocatedMinor: baseBalanceExcludingCurrent.totalAllocatedMinor,
      wouldGoNegative: nextAvailable < 0,
    };
  }, [mode, initialContribution, baseBalanceExcludingCurrent, parsedAmount]);

  const handleSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setSubmitError(null);

    if (mode === 'create' && isArchivedTrip) {
      setSubmitError('New Cash Pool contributions cannot be added to an archived trip.');
      return;
    }

    if (!parsedAmount.ok) {
      setFieldErrors({ amountMinor: parsedAmount.error });
      return;
    }

    const normalizedMethod: ExpensePaymentMode | null =
      paymentMethod === '' ? null : paymentMethod;

    if (mode === 'create') {
      const friend = allFriendsMap.get(friendId);
      const link = linkByFriendId.get(friendId);
      const eligibility = evaluateTripFriendEligibility(friend, link);
      const input: CashPoolContributionInput = {
        tripId: trip.id,
        friendId,
        amountMinor: parsedAmount.amountMinor,
        currencyCode: trip.currencyCode,
        contributionDate,
        paymentMethod: normalizedMethod,
        notes: notes.trim() === '' ? null : notes,
      };
      const check = validateContributionInput(input, {
        tripCurrencyCode: trip.currencyCode,
        eligibility,
      });
      if (!check.ok) {
        setFieldErrors(check.errors);
        return;
      }
      setFieldErrors({});
      setSubmitting(true);
      try {
        await onSubmitCreate?.(input);
      } catch (error: unknown) {
        if (error instanceof RepositoryValidationError) {
          const translated: Record<string, string> = {};
          for (const [k, v] of Object.entries(error.fieldErrors)) {
            translated[k] = formatFundingErrorMessage(
              v,
              allFriendsMap,
              trip.currencyCode,
              trip.currencyExponent,
            );
          }
          setFieldErrors(translated);
          setSubmitError(
            formatFundingErrorMessage(
              error.message,
              allFriendsMap,
              trip.currencyCode,
              trip.currencyExponent,
            ),
          );
        } else {
          setSubmitError(
            error instanceof Error ? error.message : 'Unable to save contribution.',
          );
        }
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Edit mode
    if (!initialContribution) {
      setSubmitError('Contribution not found.');
      return;
    }
    const updateInput: CashPoolContributionUpdateInput = {
      amountMinor: parsedAmount.amountMinor,
      contributionDate,
      paymentMethod: normalizedMethod,
      notes: notes.trim() === '' ? null : notes,
    };
    const check = validateContributionUpdateInput(updateInput);
    if (!check.ok) {
      setFieldErrors(check.errors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      await onSubmitUpdate?.(initialContribution.id, updateInput);
    } catch (error: unknown) {
      if (error instanceof RepositoryValidationError) {
        const translated: Record<string, string> = {};
        for (const [k, v] of Object.entries(error.fieldErrors)) {
          translated[k] = formatFundingErrorMessage(
            v,
            allFriendsMap,
            trip.currencyCode,
            trip.currencyExponent,
          );
        }
        setFieldErrors(translated);
        setSubmitError(
          formatFundingErrorMessage(
            error.message,
            allFriendsMap,
            trip.currencyCode,
            trip.currencyExponent,
          ),
        );
      } else {
        setSubmitError(
          error instanceof Error ? error.message : 'Unable to update contribution.',
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={(event) => void handleSubmit(event)}
      noValidate
      className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
        <div>
          <h3 className="text-lg font-semibold text-slate-900">
            {mode === 'create' ? 'Add Cash Pool Contribution' : 'Edit Cash Pool Contribution'}
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            {trip.name} · {trip.currencyCode} ({trip.currencyExponent} decimals)
          </p>
        </div>
        <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-800">
          Local pool ledger
        </span>
      </div>

      {isArchivedTrip && (
        <div
          role="note"
          className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <p>
            This trip is archived. Adding new contributions is blocked, while editing an existing
            contribution remains subject to the pool balance guard so available funds cannot go
            negative.
          </p>
        </div>
      )}

      {submitError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {submitError}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label
            htmlFor="contribution-friend"
            className="block text-sm font-medium text-slate-700"
          >
            Contributor
          </label>
          {mode === 'create' ? (
            <>
              <select
                id="contribution-friend"
                value={friendId}
                onChange={(event) => setFriendId(event.target.value)}
                disabled={eligibleFriends.length === 0 || isArchivedTrip}
                className="mt-1.5 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100 disabled:cursor-not-allowed disabled:bg-slate-100"
              >
                <option value="">Select contributor…</option>
                {eligibleFriends.map((friend) => (
                  <option key={friend.id} value={friend.id}>
                    {friend.displayName}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-slate-500">
                Only active friends linked to this trip can add new Cash Pool contributions.
              </p>
            </>
          ) : (
            <div
              id="contribution-friend"
              className="mt-1.5 flex min-h-[48px] items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm font-medium text-slate-800"
            >
              <span>
                {editedContributor ? editedContributor.displayName : 'Unknown friend'}
                {editedContributor && editedContributor.archivedAt !== null && (
                  <span className="ml-2 rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                    Archived
                  </span>
                )}
              </span>
              <span className="text-xs font-normal text-slate-500">
                Locked on edit ({trip.currencyCode})
              </span>
            </div>
          )}
          {fieldErrors.friendId && (
            <p role="alert" className="mt-1 text-xs text-rose-700">
              {fieldErrors.friendId}
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="contribution-amount"
            className="block text-sm font-medium text-slate-700"
          >
            Amount ({trip.currencyCode})
          </label>
          <input
            id="contribution-amount"
            type="text"
            inputMode="decimal"
            value={amountRaw}
            onChange={(event) => setAmountRaw(event.target.value)}
            placeholder={
              trip.currencyExponent === 0 ? '1000' : `1000.${'0'.repeat(trip.currencyExponent)}`
            }
            className="mt-1.5 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3.5 font-mono text-sm tabular-nums text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
          />
          {parsedAmount.ok && (
            <p className="mt-1 text-xs text-slate-500">
              Exact deposit:{' '}
              <span className="font-mono font-medium tabular-nums text-slate-700">
                {formatMinorAmount(
                  parsedAmount.amountMinor,
                  trip.currencyCode,
                  trip.currencyExponent,
                )}
              </span>
            </p>
          )}
          {fieldErrors.amountMinor && (
            <p role="alert" className="mt-1 text-xs text-rose-700">
              {fieldErrors.amountMinor}
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="contribution-date"
            className="block text-sm font-medium text-slate-700"
          >
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays className="h-4 w-4 text-slate-500" aria-hidden="true" />
              Contribution date
            </span>
          </label>
          <input
            id="contribution-date"
            type="date"
            value={contributionDate}
            onChange={(event) => setContributionDate(event.target.value)}
            className="mt-1.5 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3.5 font-mono text-sm tabular-nums text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
          />
          {fieldErrors.contributionDate && (
            <p role="alert" className="mt-1 text-xs text-rose-700">
              {fieldErrors.contributionDate}
            </p>
          )}
        </div>

        <div className="sm:col-span-2">
          <label
            htmlFor="contribution-payment-method"
            className="block text-sm font-medium text-slate-700"
          >
            Payment method (how money entered the pool)
          </label>
          <select
            id="contribution-payment-method"
            value={paymentMethod}
            onChange={(event) => setPaymentMethod(event.target.value as ExpensePaymentMode | '')}
            className="mt-1.5 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
          >
            {PAYMENT_MODE_OPTIONS.map((option) => (
              <option key={option.value || 'UNSPECIFIED'} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-slate-500">
            Tracks how funds were deposited into the Cash Pool. Distinct from expense payment modes
            and split balances.
          </p>
          {fieldErrors.paymentMethod && (
            <p role="alert" className="mt-1 text-xs text-rose-700">
              {fieldErrors.paymentMethod}
            </p>
          )}
        </div>
      </div>

      {projectedBalanceAfterEdit && (
        <div
          aria-live="polite"
          className={`rounded-xl border px-4 py-3 text-xs ${
            projectedBalanceAfterEdit.wouldGoNegative
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-slate-200 bg-slate-50 text-slate-700'
          }`}
        >
          <p className="font-medium">
            Available pool balance preview:{' '}
            <span className="font-mono tabular-nums">
              {formatMinorAmount(
                projectedBalanceAfterEdit.currentAvailableMinor,
                trip.currencyCode,
                trip.currencyExponent,
              )}
            </span>
            {' → '}
            <span className="font-mono font-semibold tabular-nums">
              {projectedBalanceAfterEdit.wouldGoNegative
                ? `−${formatMinorAmount(-projectedBalanceAfterEdit.nextAvailableMinor, trip.currencyCode, trip.currencyExponent)}`
                : formatMinorAmount(
                    projectedBalanceAfterEdit.nextAvailableMinor,
                    trip.currencyCode,
                    trip.currencyExponent,
                  )}
            </span>
          </p>
          {projectedBalanceAfterEdit.wouldGoNegative && (
            <p className="mt-1 font-medium">
              This reduction exceeds active allocated spend (
              {formatMinorAmount(
                projectedBalanceAfterEdit.allocatedMinor,
                trip.currencyCode,
                trip.currencyExponent,
              )}
              ). Reduce or remove dependent expense allocations first.
            </p>
          )}
        </div>
      )}

      <div>
        <label htmlFor="contribution-notes" className="block text-sm font-medium text-slate-700">
          Notes (optional)
        </label>
        <textarea
          id="contribution-notes"
          rows={2}
          maxLength={500}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          placeholder="e.g., Initial trip cash handed over at airport…"
          className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
        />
        {fieldErrors.notes && (
          <p role="alert" className="mt-1 text-xs text-rose-700">
            {fieldErrors.notes}
          </p>
        )}
      </div>

      <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
        <button
          type="button"
          disabled={submitting}
          onClick={onCancel}
          className="min-h-[48px] rounded-xl border border-slate-200 bg-white px-5 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={submitting || (mode === 'create' && isArchivedTrip)}
          className="min-h-[48px] rounded-xl bg-brand-700 px-5 py-2 text-sm font-medium text-white transition hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {submitting
            ? 'Saving…'
            : mode === 'create'
              ? 'Save Contribution'
              : 'Save Changes'}
        </button>
      </div>
    </form>
  );
}

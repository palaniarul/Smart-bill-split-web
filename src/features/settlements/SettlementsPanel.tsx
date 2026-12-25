import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  RotateCcw,
  Scale,
  Share2,
  Trash2,
  WalletCards,
} from 'lucide-react';
import type {
  EntityId,
  Friend,
  PaymentMethod,
  Settlement,
  Trip,
} from '../../domain/entities/types';
import type { TripBalanceSummary } from '../../domain/balances/balanceEngine';
import {
  formatMinorAmount,
  formatMinorToInputString,
  parseAmountToMinor,
} from '../../domain/expenses/moneyAndSplits';
import {
  buildPaymentReminderText,
  buildUpiPaymentLink,
  findDuplicateSettlements,
  MAX_SETTLEMENT_NOTES_LENGTH,
  MAX_SETTLEMENT_REFERENCE_LENGTH,
  PAYMENT_METHODS,
  validateSettlementInput,
  type SettlementInput,
  type SuggestedTransfer,
} from '../../domain/settlements/settlementEngine';
import { getTodayLocalDate } from '../../domain/validation/guards';
import { RepositoryValidationError } from '../../data/repositories/interfaces';
import { ConfirmDialog } from '../shared/ConfirmDialog';

export interface SettlementsPanelProps {
  readonly trips: readonly Trip[];
  readonly selectedTrip: Trip | undefined;
  readonly tripFriends: readonly Friend[];
  readonly settlements: readonly Settlement[];
  readonly balanceSummary: TripBalanceSummary | undefined;
  readonly suggestedTransfers: readonly SuggestedTransfer[];
  readonly bannerMessage: { readonly tone: 'success' | 'error'; readonly text: string } | null;
  readonly onDismissBanner: () => void;
  readonly onSelectTrip: (tripId: string) => void;
  readonly onGoToTrips: () => void;
  readonly onGoToTripBalances: (tripId: string) => void;
  readonly onGoToTripReports?: (tripId: string) => void;
  readonly onCreateSettlement: (input: SettlementInput, idempotencyId: EntityId) => Promise<void>;
  readonly onSoftDeleteSettlement: (settlementId: EntityId) => Promise<void>;
  readonly onRestoreSettlement: (settlementId: EntityId) => Promise<void>;
}

function generateDraftId(): EntityId {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `stl_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function paymentMethodLabel(method: PaymentMethod | null): string | null {
  if (!method) return null;
  return PAYMENT_METHODS.find((item) => item.value === method)?.label ?? method;
}

export function SettlementsPanel({
  trips,
  selectedTrip,
  tripFriends,
  settlements,
  balanceSummary,
  suggestedTransfers,
  bannerMessage,
  onDismissBanner,
  onSelectTrip,
  onGoToTrips,
  onGoToTripBalances,
  onGoToTripReports,
  onCreateSettlement,
  onSoftDeleteSettlement,
  onRestoreSettlement,
}: SettlementsPanelProps): ReactNode {
  const formRef = useRef<HTMLFormElement | null>(null);

  const activeFriends = useMemo(
    () => tripFriends.filter((friend) => friend.archivedAt === null),
    [tripFriends],
  );
  const friendMap = useMemo(
    () => new Map<EntityId, Friend>(tripFriends.map((friend) => [friend.id, friend])),
    [tripFriends],
  );

  const [fromFriendId, setFromFriendId] = useState<string>('');
  const [toFriendId, setToFriendId] = useState<string>('');
  const [amountRaw, setAmountRaw] = useState('');
  const [settlementDate, setSettlementDate] = useState(() => getTodayLocalDate());
  const [paymentMethod, setPaymentMethod] = useState<string>('UPI');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [duplicateAcknowledged, setDuplicateAcknowledged] = useState(false);
  const [idempotencyId, setIdempotencyId] = useState<EntityId>(() => generateDraftId());
  const [fieldErrors, setFieldErrors] = useState<Readonly<Record<string, string>>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [historyFilter, setHistoryFilter] = useState<'ACTIVE' | 'DELETED'>('ACTIVE');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<
    | { readonly kind: 'delete'; readonly settlement: Settlement }
    | { readonly kind: 'restore'; readonly settlement: Settlement }
    | null
  >(null);
  const [dialogBusy, setDialogBusy] = useState(false);

  useEffect(() => {
    setFromFriendId('');
    setToFriendId('');
    setAmountRaw('');
    setSettlementDate(getTodayLocalDate());
    setPaymentMethod(selectedTrip?.currencyCode === 'INR' ? 'UPI' : 'BANK_TRANSFER');
    setReference('');
    setNotes('');
    setDuplicateAcknowledged(false);
    setIdempotencyId(generateDraftId());
    setFieldErrors({});
    setSubmitError(null);
    setHistoryFilter('ACTIVE');
  }, [selectedTrip?.id, selectedTrip?.currencyCode]);

  const parsedAmount = useMemo(() => {
    if (!selectedTrip) return null;
    return parseAmountToMinor(amountRaw, selectedTrip.currencyExponent);
  }, [amountRaw, selectedTrip]);

  const duplicateMatches = useMemo((): readonly Settlement[] => {
    if (
      !selectedTrip ||
      !parsedAmount ||
      !parsedAmount.ok ||
      fromFriendId === '' ||
      toFriendId === '' ||
      fromFriendId === toFriendId ||
      settlementDate.trim().length !== 10
    ) {
      return [];
    }
    return findDuplicateSettlements(settlements, {
      tripId: selectedTrip.id,
      fromFriendId,
      toFriendId,
      amountMinor: parsedAmount.amountMinor,
      settlementDate: settlementDate.trim(),
    });
  }, [selectedTrip, parsedAmount, fromFriendId, toFriendId, settlementDate, settlements]);

  useEffect(() => {
    setDuplicateAcknowledged(false);
  }, [fromFriendId, toFriendId, amountRaw, settlementDate]);

  const activeSettlements = useMemo(
    () => settlements.filter((item) => item.deletedAt === null),
    [settlements],
  );
  const deletedSettlements = useMemo(
    () => settlements.filter((item) => item.deletedAt !== null),
    [settlements],
  );
  const visibleHistory = historyFilter === 'ACTIVE' ? activeSettlements : deletedSettlements;

  const canWebShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const copyReminder = async (transfer: SuggestedTransfer, key: string): Promise<void> => {
    if (!selectedTrip) return;
    const payee = friendMap.get(transfer.toFriendId);
    const text = buildPaymentReminderText({
      tripName: selectedTrip.name,
      fromName: transfer.fromDisplayName,
      toName: transfer.toDisplayName,
      amountMinor: transfer.amountMinor,
      currencyCode: selectedTrip.currencyCode,
      currencyExponent: selectedTrip.currencyExponent,
      paymentHandle: payee?.paymentHandle ?? null,
    });
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopiedKey(key);
        window.setTimeout(() => {
          setCopiedKey((current) => (current === key ? null : current));
        }, 2200);
      }
    } catch {
      setSubmitError('Unable to copy payment reminder. Please copy it manually from your device.');
    }
  };

  const shareReminder = async (transfer: SuggestedTransfer, key: string): Promise<void> => {
    if (!selectedTrip) return;
    const payee = friendMap.get(transfer.toFriendId);
    const text = buildPaymentReminderText({
      tripName: selectedTrip.name,
      fromName: transfer.fromDisplayName,
      toName: transfer.toDisplayName,
      amountMinor: transfer.amountMinor,
      currencyCode: selectedTrip.currencyCode,
      currencyExponent: selectedTrip.currencyExponent,
      paymentHandle: payee?.paymentHandle ?? null,
    });
    if (canWebShare) {
      try {
        await navigator.share({
          title: `Settlement reminder — ${selectedTrip.name}`,
          text,
        });
        return;
      } catch (error: unknown) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
      }
    }
    await copyReminder(transfer, key);
  };

  const prefillFromSuggestion = (transfer: SuggestedTransfer): void => {
    if (!selectedTrip) return;
    const fromActive = activeFriends.some((friend) => friend.id === transfer.fromFriendId);
    const toActive = activeFriends.some((friend) => friend.id === transfer.toFriendId);
    if (!fromActive || !toActive) {
      setSubmitError(
        'One of the friends in this suggestion is archived. Restore the friend under Trips & Friends before recording a new settlement.',
      );
      return;
    }
    setFromFriendId(transfer.fromFriendId);
    setToFriendId(transfer.toFriendId);
    setAmountRaw(formatMinorToInputString(transfer.amountMinor, selectedTrip.currencyExponent));
    setSettlementDate(getTodayLocalDate());
    setPaymentMethod(selectedTrip.currencyCode === 'INR' ? 'UPI' : 'BANK_TRANSFER');
    setFieldErrors({});
    setSubmitError(null);
    setDuplicateAcknowledged(false);
    setIdempotencyId(generateDraftId());
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const resetForm = (): void => {
    setFromFriendId('');
    setToFriendId('');
    setAmountRaw('');
    setSettlementDate(getTodayLocalDate());
    setPaymentMethod(selectedTrip?.currencyCode === 'INR' ? 'UPI' : 'BANK_TRANSFER');
    setReference('');
    setNotes('');
    setDuplicateAcknowledged(false);
    setIdempotencyId(generateDraftId());
    setFieldErrors({});
    setSubmitError(null);
  };

  const handleSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!selectedTrip) return;
    setSubmitError(null);

    if (!parsedAmount || !parsedAmount.ok) {
      setFieldErrors({ amount: parsedAmount?.error ?? 'Enter a valid amount greater than zero.' });
      return;
    }

    const input: SettlementInput = {
      tripId: selectedTrip.id,
      fromFriendId,
      toFriendId,
      amountMinor: parsedAmount.amountMinor,
      currencyCode: selectedTrip.currencyCode,
      settlementDate: settlementDate.trim(),
      paymentMethod: paymentMethod === '' ? null : (paymentMethod as PaymentMethod),
      reference: reference.trim() === '' ? null : reference,
      notes: notes.trim() === '' ? null : notes,
    };

    const allowedIds = new Set<EntityId>(activeFriends.map((friend) => friend.id));
    const validation = validateSettlementInput(input, {
      tripCurrencyCode: selectedTrip.currencyCode,
      allowedTripFriendIds: allowedIds,
    });
    if (!validation.ok) {
      setFieldErrors(validation.errors);
      return;
    }

    if (duplicateMatches.length > 0 && !duplicateAcknowledged) {
      setFieldErrors({
        duplicate: 'Confirm that this is a separate payment before saving.',
      });
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      await onCreateSettlement(input, idempotencyId);
      resetForm();
    } catch (error: unknown) {
      if (error instanceof RepositoryValidationError) {
        setFieldErrors(error.fieldErrors);
        setSubmitError(error.message);
      } else {
        setSubmitError(error instanceof Error ? error.message : 'Unable to record settlement.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDialog = async (): Promise<void> => {
    if (!confirmAction) return;
    setDialogBusy(true);
    try {
      if (confirmAction.kind === 'delete') {
        await onSoftDeleteSettlement(confirmAction.settlement.id);
      } else {
        await onRestoreSettlement(confirmAction.settlement.id);
      }
      setConfirmAction(null);
    } finally {
      setDialogBusy(false);
    }
  };

  if (trips.length === 0) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xs sm:p-8">
        <WalletCards className="mx-auto h-8 w-8 text-slate-400" aria-hidden="true" />
        <h2 className="mt-3 text-lg font-semibold text-slate-900">Create a trip first</h2>
        <p className="mt-1.5 text-sm text-slate-600">
          Settlements are recorded per trip to reduce outstanding friend balances.
        </p>
        <button
          type="button"
          onClick={onGoToTrips}
          className="mt-5 min-h-[48px] rounded-xl bg-brand-700 px-5 py-2 text-sm font-medium text-white transition hover:bg-brand-800"
        >
          Go to Trips &amp; Friends
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-5">
      {bannerMessage && (
        <div
          role={bannerMessage.tone === 'error' ? 'alert' : 'status'}
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
            bannerMessage.tone === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <span>{bannerMessage.text}</span>
          <button
            type="button"
            onClick={onDismissBanner}
            className="text-xs font-medium underline hover:no-underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Trip selector & shortcuts */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0 flex-1">
            <label
              htmlFor="settlements-trip-select"
              className="block text-xs font-medium text-slate-500"
            >
              Trip settlements
            </label>
            <select
              id="settlements-trip-select"
              value={selectedTrip?.id ?? ''}
              onChange={(event) => onSelectTrip(event.target.value)}
              className="mt-1.5 min-h-[48px] w-full max-w-md rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
            >
              {trips.map((trip) => (
                <option key={trip.id} value={trip.id}>
                  {trip.name} ({trip.currencyCode})
                </option>
              ))}
            </select>
          </div>
          {selectedTrip && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onGoToTripBalances(selectedTrip.id)}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              >
                <Scale className="h-4 w-4" aria-hidden="true" />
                View Balances
              </button>
              {onGoToTripReports && (
                <button
                  type="button"
                  onClick={() => onGoToTripReports(selectedTrip.id)}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                >
                  <BarChart3 className="h-4 w-4" aria-hidden="true" />
                  Reports
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      {selectedTrip && (
        <>
          {/* Suggested minimum transfers (advisory only) */}
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Suggested Settlements</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Minimum-transfer plan derived from current balances.{' '}
                  <strong>Advisory only</strong> — opening UPI or sharing a reminder never creates
                  or confirms a settlement automatically.
                </p>
              </div>
              {balanceSummary && (
                <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-xs font-medium tabular-nums text-slate-700">
                  {suggestedTransfers.length}{' '}
                  {suggestedTransfers.length === 1 ? 'transfer' : 'transfers'}
                </span>
              )}
            </div>

            {suggestedTransfers.length === 0 ? (
              <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-4 text-sm text-emerald-900">
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
                <span>
                  Everyone is settled up for <strong>{selectedTrip.name}</strong>. No payments are
                  currently needed.
                </span>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {suggestedTransfers.map((transfer) => {
                  const key = `${transfer.fromFriendId}->${transfer.toFriendId}`;
                  const payee = friendMap.get(transfer.toFriendId);
                  const upiLink =
                    payee?.paymentHandle && selectedTrip.currencyCode === 'INR'
                      ? buildUpiPaymentLink({
                          payeeVpa: payee.paymentHandle,
                          payeeName: transfer.toDisplayName,
                          amountMinor: transfer.amountMinor,
                          currencyCode: selectedTrip.currencyCode,
                          currencyExponent: selectedTrip.currencyExponent,
                          note: `${selectedTrip.name} settlement`,
                        })
                      : null;

                  return (
                    <li
                      key={key}
                      className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-900">
                          <span>{transfer.fromDisplayName}</span>
                          <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                          <span>{transfer.toDisplayName}</span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                          <span className="font-mono text-sm font-semibold tabular-nums text-brand-800">
                            {formatMinorAmount(
                              transfer.amountMinor,
                              selectedTrip.currencyCode,
                              selectedTrip.currencyExponent,
                            )}
                          </span>
                          {payee?.paymentHandle && (
                            <span className="font-mono text-[11px] text-slate-500">
                              Handle: {payee.paymentHandle}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => prefillFromSuggestion(transfer)}
                          className="min-h-[42px] rounded-xl bg-brand-700 px-3.5 text-xs font-medium text-white transition hover:bg-brand-800"
                        >
                          Record
                        </button>
                        <button
                          type="button"
                          onClick={() => void copyReminder(transfer, key)}
                          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
                        >
                          {copiedKey === key ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              Copy Reminder
                            </>
                          )}
                        </button>
                        {canWebShare && (
                          <button
                            type="button"
                            onClick={() => void shareReminder(transfer, key)}
                            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
                          >
                            <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Share
                          </button>
                        )}
                        {upiLink && (
                          <a
                            href={upiLink}
                            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-brand-200 bg-brand-50 px-3 text-xs font-medium text-brand-800 transition hover:bg-brand-100"
                          >
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                            Pay via UPI
                          </a>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Record explicit settlement form */}
          <form
            ref={formRef}
            onSubmit={(event) => void handleSubmit(event)}
            noValidate
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Record Settlement</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Explicitly log a payment made outside the app ({selectedTrip.currencyCode}).
                </p>
              </div>
              <button
                type="button"
                onClick={resetForm}
                className="text-xs font-medium text-slate-600 underline hover:text-slate-900"
              >
                Reset
              </button>
            </div>

            {activeFriends.length < 2 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-600">
                Add at least two active friends to <strong>{selectedTrip.name}</strong> before
                recording a settlement.
              </div>
            ) : (
              <>
                {submitError && (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
                  >
                    {submitError}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="settlement-from"
                      className="block text-sm font-medium text-slate-700"
                    >
                      Paid by (sender)
                    </label>
                    <select
                      id="settlement-from"
                      value={fromFriendId}
                      onChange={(event) => setFromFriendId(event.target.value)}
                      className="mt-1.5 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
                    >
                      <option value="">Select sender…</option>
                      {activeFriends.map((friend) => (
                        <option key={friend.id} value={friend.id}>
                          {friend.displayName}
                        </option>
                      ))}
                    </select>
                    {fieldErrors.fromFriendId && (
                      <p role="alert" className="mt-1 text-xs text-rose-700">
                        {fieldErrors.fromFriendId}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="settlement-to"
                      className="block text-sm font-medium text-slate-700"
                    >
                      Received by
                    </label>
                    <select
                      id="settlement-to"
                      value={toFriendId}
                      onChange={(event) => setToFriendId(event.target.value)}
                      className="mt-1.5 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
                    >
                      <option value="">Select receiver…</option>
                      {activeFriends.map((friend) => (
                        <option key={friend.id} value={friend.id}>
                          {friend.displayName}
                        </option>
                      ))}
                    </select>
                    {fieldErrors.toFriendId && (
                      <p role="alert" className="mt-1 text-xs text-rose-700">
                        {fieldErrors.toFriendId}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="settlement-amount"
                      className="block text-sm font-medium text-slate-700"
                    >
                      Amount ({selectedTrip.currencyCode})
                    </label>
                    <input
                      id="settlement-amount"
                      type="text"
                      inputMode="decimal"
                      value={amountRaw}
                      onChange={(event) => setAmountRaw(event.target.value)}
                      placeholder={
                        selectedTrip.currencyExponent === 0
                          ? '500'
                          : `500.${'0'.repeat(selectedTrip.currencyExponent)}`
                      }
                      className="mt-1.5 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3.5 font-mono text-sm tabular-nums text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
                    />
                    {parsedAmount?.ok && (
                      <p className="mt-1 text-xs text-slate-500">
                        Exact:{' '}
                        <span className="font-mono font-medium tabular-nums text-slate-700">
                          {formatMinorAmount(
                            parsedAmount.amountMinor,
                            selectedTrip.currencyCode,
                            selectedTrip.currencyExponent,
                          )}
                        </span>
                      </p>
                    )}
                    {fieldErrors.amount && (
                      <p role="alert" className="mt-1 text-xs text-rose-700">
                        {fieldErrors.amount}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="settlement-date"
                      className="block text-sm font-medium text-slate-700"
                    >
                      Payment date
                    </label>
                    <input
                      id="settlement-date"
                      type="date"
                      value={settlementDate}
                      onChange={(event) => setSettlementDate(event.target.value)}
                      className="mt-1.5 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3.5 font-mono text-sm tabular-nums text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
                    />
                    {fieldErrors.settlementDate && (
                      <p role="alert" className="mt-1 text-xs text-rose-700">
                        {fieldErrors.settlementDate}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="settlement-method"
                      className="block text-sm font-medium text-slate-700"
                    >
                      Payment method
                    </label>
                    <select
                      id="settlement-method"
                      value={paymentMethod}
                      onChange={(event) => setPaymentMethod(event.target.value)}
                      className="mt-1.5 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
                    >
                      <option value="">Not specified</option>
                      {PAYMENT_METHODS.map((method) => (
                        <option key={method.value} value={method.value}>
                          {method.label}
                        </option>
                      ))}
                    </select>
                    {fieldErrors.paymentMethod && (
                      <p role="alert" className="mt-1 text-xs text-rose-700">
                        {fieldErrors.paymentMethod}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="settlement-reference"
                      className="block text-sm font-medium text-slate-700"
                    >
                      Reference / UTR (optional)
                    </label>
                    <input
                      id="settlement-reference"
                      type="text"
                      value={reference}
                      maxLength={MAX_SETTLEMENT_REFERENCE_LENGTH}
                      onChange={(event) => setReference(event.target.value)}
                      placeholder="e.g., UPI Ref 412345678901"
                      className="mt-1.5 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
                    />
                    {fieldErrors.reference && (
                      <p role="alert" className="mt-1 text-xs text-rose-700">
                        {fieldErrors.reference}
                      </p>
                    )}
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="settlement-notes"
                      className="block text-sm font-medium text-slate-700"
                    >
                      Notes (optional)
                    </label>
                    <textarea
                      id="settlement-notes"
                      rows={2}
                      value={notes}
                      maxLength={MAX_SETTLEMENT_NOTES_LENGTH}
                      onChange={(event) => setNotes(event.target.value)}
                      placeholder="Short note about this transfer…"
                      className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
                    />
                    {fieldErrors.notes && (
                      <p role="alert" className="mt-1 text-xs text-rose-700">
                        {fieldErrors.notes}
                      </p>
                    )}
                  </div>
                </div>

                {/* Duplicate settlement warning */}
                {duplicateMatches.length > 0 && (
                  <div
                    role="alert"
                    className="space-y-2.5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950"
                  >
                    <div className="flex items-start gap-2 font-semibold">
                      <AlertTriangle
                        className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
                        aria-hidden="true"
                      />
                      <span>
                        Possible duplicate settlement ({duplicateMatches.length} matching{' '}
                        {duplicateMatches.length === 1 ? 'entry' : 'entries'} already recorded)
                      </span>
                    </div>
                    <p className="text-amber-900">
                      A payment with the exact same sender, receiver, amount, and date already
                      exists in this trip ledger.
                    </p>
                    <label className="flex min-h-[36px] cursor-pointer items-center gap-2 font-medium text-amber-950">
                      <input
                        type="checkbox"
                        checked={duplicateAcknowledged}
                        onChange={(event) => setDuplicateAcknowledged(event.target.checked)}
                        className="h-4 w-4 rounded border-amber-400 text-amber-700 focus:ring-amber-600"
                      />
                      <span>I confirm this is a separate payment, not a duplicate</span>
                    </label>
                    {fieldErrors.duplicate && (
                      <p className="font-medium text-rose-700">{fieldErrors.duplicate}</p>
                    )}
                  </div>
                )}

                <div className="flex justify-end border-t border-slate-100 pt-4">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="min-h-[48px] rounded-xl bg-brand-700 px-6 py-2 text-sm font-medium text-white transition hover:bg-brand-800 disabled:opacity-50"
                  >
                    {submitting ? 'Recording…' : 'Record Settlement'}
                  </button>
                </div>
              </>
            )}
          </form>

          {/* Recorded settlements list */}
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-slate-900">Settlement History</h2>
              <div
                role="group"
                aria-label="Filter settlements"
                className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1"
              >
                <button
                  type="button"
                  aria-pressed={historyFilter === 'ACTIVE'}
                  onClick={() => setHistoryFilter('ACTIVE')}
                  className={`min-h-[36px] rounded-lg px-3 text-xs font-medium transition ${
                    historyFilter === 'ACTIVE'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Active ({activeSettlements.length})
                </button>
                <button
                  type="button"
                  aria-pressed={historyFilter === 'DELETED'}
                  onClick={() => setHistoryFilter('DELETED')}
                  className={`min-h-[36px] rounded-lg px-3 text-xs font-medium transition ${
                    historyFilter === 'DELETED'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Deleted ({deletedSettlements.length})
                </button>
              </div>
            </div>

            {visibleHistory.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center text-sm text-slate-600">
                {historyFilter === 'ACTIVE'
                  ? 'No settlements recorded for this trip yet.'
                  : 'No deleted settlements.'}
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {visibleHistory.map((item) => {
                  const fromName = friendMap.get(item.fromFriendId)?.displayName ?? 'Unknown Friend';
                  const toName = friendMap.get(item.toFriendId)?.displayName ?? 'Unknown Friend';
                  const methodLabel = paymentMethodLabel(item.paymentMethod);

                  return (
                    <li
                      key={item.id}
                      className={`flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between ${
                        item.deletedAt !== null ? 'bg-slate-50/70 opacity-80' : ''
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-900">
                          <span className={item.deletedAt !== null ? 'line-through' : ''}>
                            {fromName}
                          </span>
                          <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                          <span className={item.deletedAt !== null ? 'line-through' : ''}>
                            {toName}
                          </span>
                          {methodLabel && (
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                              {methodLabel}
                            </span>
                          )}
                          {item.deletedAt !== null && (
                            <span className="rounded-md bg-rose-100 px-2 py-0.5 text-[11px] font-medium text-rose-800">
                              Deleted
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                          <span className="font-mono tabular-nums">{item.settlementDate}</span>
                          {item.reference && (
                            <span className="font-mono text-slate-600">Ref: {item.reference}</span>
                          )}
                          {item.notes && <span className="truncate">{item.notes}</span>}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
                        <span
                          className={`font-mono text-sm font-semibold tabular-nums ${
                            item.deletedAt !== null ? 'text-slate-500 line-through' : 'text-emerald-700'
                          }`}
                        >
                          {formatMinorAmount(
                            item.amountMinor,
                            selectedTrip.currencyCode,
                            selectedTrip.currencyExponent,
                          )}
                        </span>
                        {item.deletedAt === null ? (
                          <button
                            type="button"
                            onClick={() => setConfirmAction({ kind: 'delete', settlement: item })}
                            aria-label={`Delete settlement from ${fromName} to ${toName}`}
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-rose-700 transition hover:bg-rose-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Delete
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmAction({ kind: 'restore', settlement: item })}
                            aria-label={`Restore settlement from ${fromName} to ${toName}`}
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-brand-800 transition hover:bg-brand-50"
                          >
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            Restore
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}

      <ConfirmDialog
        open={confirmAction !== null}
        title={
          confirmAction?.kind === 'delete'
            ? 'Delete settlement record?'
            : 'Restore settlement record?'
        }
        description={
          confirmAction?.kind === 'delete'
            ? 'This soft-deletes the settlement so it is excluded from balance calculations. You can restore it later from the Deleted tab.'
            : 'This restores the settlement so it is included in trip balance calculations again.'
        }
        confirmLabel={confirmAction?.kind === 'delete' ? 'Delete Settlement' : 'Restore Settlement'}
        tone={confirmAction?.kind === 'delete' ? 'warning' : 'brand'}
        busy={dialogBusy}
        onConfirm={() => void handleConfirmDialog()}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
}

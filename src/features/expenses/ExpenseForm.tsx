import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Calculator, CalendarDays, CheckCircle2, Info, Users } from 'lucide-react';
import { useOverlayBackState } from '../../app/navigation';
import type {
  Category,
  EntityId,
  Expense,
  ExpenseFundingAllocation,
  ExpenseParticipant,
  ExpensePaymentMode,
  Friend,
  SplitMethod,
  Trip,
  TripFriend,
} from '../../domain/entities/types';
import {
  buildFriendPoolAllocationKey,
  evaluateTripFriendEligibility,
  validateExpenseFunding,
  type ExpenseFundingAllocationInput,
  type TripCashPoolSummary,
} from '../../domain/cashPool/cashPoolEngine';
import {
  computeEqualSplitShares,
  formatMinorAmount,
  formatMinorToInputString,
  getCustomSplitDelta,
  parseAmountToMinor,
  validateExpenseInput,
  type ExpenseInput,
} from '../../domain/expenses/moneyAndSplits';
import { getTodayLocalDate } from '../../domain/validation/guards';
import {
  RepositoryValidationError,
  type ExpenseFundingOptions,
} from '../../data/repositories/interfaces';
import {
  PAYMENT_MODE_OPTIONS,
  formatFundingErrorMessage,
} from '../cashPool/cashPoolLabels';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { AmountCalculatorModal } from './AmountCalculatorModal';
import {
  ExpenseFundingSection,
  createDraftRowFromAllocation,
  createEmptyFundingRow,
  type FundingAllocationDraftRow,
} from './ExpenseFundingSection';

export interface ExpenseFormProps {
  readonly mode: 'create' | 'edit';
  readonly trip: Trip;
  readonly tripFriends: readonly Friend[];
  readonly categories: readonly Category[];
  readonly initialExpense?: Expense;
  readonly initialParticipants?: readonly ExpenseParticipant[];
  readonly initialAllocations?: readonly ExpenseFundingAllocation[];
  /** Cash Pool summary computed EXCLUDING initialExpense?.id during edit. */
  readonly cashPoolSummary?: TripCashPoolSummary;
  readonly allFriendsMap?: ReadonlyMap<EntityId, Friend>;
  readonly tripLinks?: readonly TripFriend[];
  readonly onSubmit: (input: ExpenseInput, fundingOptions: ExpenseFundingOptions) => Promise<void>;
  readonly onCancel: () => void;
  readonly onDirtyChange?: (dirty: boolean) => void;
}

function serializeFundingRows(rows: readonly FundingAllocationDraftRow[]): string {
  return rows
    .map(
      (row) =>
        `${row.sourceType}:${row.contributorFriendId}:${row.paymentMode}:${row.amountRaw}`,
    )
    .join('|');
}

export function ExpenseForm({
  mode,
  trip,
  tripFriends,
  categories,
  initialExpense,
  initialParticipants = [],
  initialAllocations = [],
  cashPoolSummary,
  allFriendsMap,
  tripLinks,
  onSubmit,
  onCancel,
  onDirtyChange,
}: ExpenseFormProps): ReactNode {
  const historicalFriendIds = useMemo(
    () =>
      new Set<EntityId>(
        mode === 'edit' && initialExpense
          ? [
              initialExpense.payerFriendId,
              ...initialParticipants.map((p) => p.friendId),
              ...initialAllocations
                .map((a) => a.contributorFriendId)
                .filter((id): id is EntityId => id !== null),
            ]
          : [],
      ),
    [mode, initialExpense, initialParticipants, initialAllocations],
  );

  // Active friends always available; archived friends shown ONLY when already attached historically during edit.
  const selectableFriends = useMemo(
    () =>
      tripFriends.filter(
        (friend) => friend.archivedAt === null || historicalFriendIds.has(friend.id),
      ),
    [tripFriends, historicalFriendIds],
  );

  const friendMap = useMemo(() => {
    if (allFriendsMap) return allFriendsMap;
    return new Map(selectableFriends.map((friend) => [friend.id, friend]));
  }, [allFriendsMap, selectableFriends]);

  const linkByFriendId = useMemo(() => {
    const map = new Map<EntityId, TripFriend>();
    if (tripLinks) {
      for (const link of tripLinks) {
        if (link.tripId === trip.id) {
          map.set(link.friendId, link);
        }
      }
    }
    return map;
  }, [tripLinks, trip.id]);

  const eligibleFundingFriends = useMemo(() => {
    return tripFriends
      .filter((friend) => {
        if (tripLinks) {
          return evaluateTripFriendEligibility(friend, linkByFriendId.get(friend.id))
            .isEligibleForNewFunding;
        }
        return friend.archivedAt === null;
      })
      .sort((a, b) =>
        a.displayName.localeCompare(b.displayName, undefined, { sensitivity: 'base' }),
      );
  }, [tripFriends, tripLinks, linkByFriendId]);

  const historicalAllocationKeys = useMemo(() => {
    const keys = new Set<string>();
    if (mode === 'edit' && initialExpense) {
      for (const alloc of initialAllocations) {
        if (alloc.sourceType === 'FRIEND_POOL' && alloc.contributorFriendId !== null) {
          keys.add(
            buildFriendPoolAllocationKey(
              initialExpense.id,
              alloc.contributorFriendId,
              alloc.paymentMode,
            ),
          );
        }
      }
    }
    return keys;
  }, [mode, initialExpense, initialAllocations]);

  const historicalPersonalFriendIds = useMemo(() => {
    const ids = new Set<EntityId>();
    if (mode === 'edit') {
      for (const alloc of initialAllocations) {
        if (alloc.sourceType === 'PERSONAL' && alloc.contributorFriendId !== null) {
          ids.add(alloc.contributorFriendId);
        }
      }
    }
    return ids;
  }, [mode, initialAllocations]);

  const [description, setDescription] = useState(initialExpense?.description ?? '');
  const [amountRaw, setAmountRaw] = useState(() =>
    initialExpense
      ? formatMinorToInputString(initialExpense.totalAmountMinor, trip.currencyExponent)
      : '',
  );
  const [expenseDate, setExpenseDate] = useState(
    initialExpense?.expenseDate ?? getTodayLocalDate(),
  );
  const [categoryId, setCategoryId] = useState<string>(
    initialExpense?.categoryId ?? categories[0]?.id ?? '',
  );
  const [payerFriendId, setPayerFriendId] = useState<string>(
    initialExpense?.payerFriendId ?? selectableFriends[0]?.id ?? '',
  );
  const [splitMethod, setSplitMethod] = useState<SplitMethod>(
    initialExpense?.splitMethod ?? 'EQUAL',
  );
  const [selectedParticipantIds, setSelectedParticipantIds] = useState<readonly EntityId[]>(() => {
    if (mode === 'edit' && initialParticipants.length > 0) {
      return initialParticipants.map((p) => p.friendId);
    }
    return selectableFriends.map((f) => f.id);
  });
  const [customShareInputs, setCustomShareInputs] = useState<Readonly<Record<EntityId, string>>>(
    () => {
      const initial: Record<EntityId, string> = {};
      if (mode === 'edit') {
        for (const p of initialParticipants) {
          initial[p.friendId] = formatMinorToInputString(p.shareAmountMinor, trip.currencyExponent);
        }
      }
      return initial;
    },
  );
  const [paymentMode, setPaymentMode] = useState<ExpensePaymentMode | ''>(
    initialExpense?.paymentMode ?? '',
  );
  // Mandatory Clarification 1: retain ordinary paymentMode ONLY within the current edit session;
  // never invent Cash/UPI/Credit Card when none existed.
  const lastOrdinaryPaymentModeRef = useRef<ExpensePaymentMode | null>(
    initialExpense?.paymentMode ?? null,
  );
  const [fundingEnabled, setFundingEnabled] = useState<boolean>(initialAllocations.length > 0);
  const [fundingRows, setFundingRows] = useState<readonly FundingAllocationDraftRow[]>(() =>
    initialAllocations.map((alloc) => createDraftRowFromAllocation(alloc, trip.currencyExponent)),
  );
  const [confirmRemoveFundingOpen, setConfirmRemoveFundingOpen] = useState(false);
  const nextFundingLocalIdRef = useRef(1);
  const createLocalFundingId = (): string => `row-${nextFundingLocalIdRef.current++}`;

  const [notes, setNotes] = useState(initialExpense?.notes ?? '');
  const [fieldErrors, setFieldErrors] = useState<Readonly<Record<string, string>>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const amountInputRef = useRef<HTMLInputElement | null>(null);
  const calculatorOverlay = useOverlayBackState('expense-amount-calculator');
  const calcWasOpenRef = useRef(false);

  // Return focus to the Amount input when the calculator closes via any path (Use Result, Cancel, Escape, or Back).
  useEffect(() => {
    if (calcWasOpenRef.current && !calculatorOverlay.isOpen) {
      amountInputRef.current?.focus();
    }
    calcWasOpenRef.current = calculatorOverlay.isOpen;
  }, [calculatorOverlay.isOpen]);

  const serializeCustomShares = (inputs: Readonly<Record<EntityId, string>>): string =>
    Object.keys(inputs)
      .sort()
      .map((key) => `${key}=${inputs[key] ?? ''}`)
      .join('|');

  const [initialSnapshot] = useState(() => ({
    description,
    amountRaw,
    expenseDate,
    categoryId,
    payerFriendId,
    splitMethod,
    participantKey: [...selectedParticipantIds].sort().join('|'),
    customShareKey: serializeCustomShares(customShareInputs),
    paymentMode,
    fundingEnabled,
    fundingRowsKey: serializeFundingRows(fundingRows),
    notes,
  }));

  const isDirty = useMemo(() => {
    const participantKey = [...selectedParticipantIds].sort().join('|');
    const customShareKey = serializeCustomShares(customShareInputs);
    const fundingRowsKey = serializeFundingRows(fundingRows);
    return (
      description !== initialSnapshot.description ||
      amountRaw !== initialSnapshot.amountRaw ||
      expenseDate !== initialSnapshot.expenseDate ||
      categoryId !== initialSnapshot.categoryId ||
      payerFriendId !== initialSnapshot.payerFriendId ||
      splitMethod !== initialSnapshot.splitMethod ||
      participantKey !== initialSnapshot.participantKey ||
      customShareKey !== initialSnapshot.customShareKey ||
      paymentMode !== initialSnapshot.paymentMode ||
      fundingEnabled !== initialSnapshot.fundingEnabled ||
      fundingRowsKey !== initialSnapshot.fundingRowsKey ||
      notes !== initialSnapshot.notes
    );
  }, [
    description,
    amountRaw,
    expenseDate,
    categoryId,
    payerFriendId,
    splitMethod,
    selectedParticipantIds,
    customShareInputs,
    paymentMode,
    fundingEnabled,
    fundingRows,
    notes,
    initialSnapshot,
  ]);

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

  const removedParticipantCount = useMemo(() => {
    if (mode !== 'edit' || initialParticipants.length === 0) return 0;
    const selectedSet = new Set(selectedParticipantIds);
    return initialParticipants.filter((p) => !selectedSet.has(p.friendId)).length;
  }, [mode, initialParticipants, selectedParticipantIds]);

  const equalPreview = useMemo(() => {
    if (splitMethod !== 'EQUAL' || !parsedAmount.ok || selectedParticipantIds.length === 0) {
      return null;
    }
    return computeEqualSplitShares(parsedAmount.amountMinor, selectedParticipantIds);
  }, [splitMethod, parsedAmount, selectedParticipantIds]);

  const customParsedShares = useMemo(() => {
    const entries: { friendId: EntityId; shareAmountMinor: number; error?: string }[] = [];
    for (const friendId of selectedParticipantIds) {
      const raw = customShareInputs[friendId] ?? '';
      const parsed = parseAmountToMinor(raw, trip.currencyExponent);
      if (parsed.ok) {
        entries.push({ friendId, shareAmountMinor: parsed.amountMinor });
      } else {
        entries.push({ friendId, shareAmountMinor: 0, error: parsed.error });
      }
    }
    return entries;
  }, [selectedParticipantIds, customShareInputs, trip.currencyExponent]);

  const customDelta = useMemo(() => {
    if (splitMethod !== 'CUSTOM' || !parsedAmount.ok) return null;
    return getCustomSplitDelta(parsedAmount.amountMinor, customParsedShares);
  }, [splitMethod, parsedAmount, customParsedShares]);

  const isPreTripDate =
    trip.startDate !== null &&
    expenseDate.length === 10 &&
    /^\d{4}-\d{2}-\d{2}$/.test(expenseDate) &&
    expenseDate < trip.startDate;

  const toggleParticipant = (friendId: EntityId): void => {
    setSelectedParticipantIds((prev) =>
      prev.includes(friendId) ? prev.filter((id) => id !== friendId) : [...prev, friendId],
    );
  };

  const handleSelectAll = (): void => {
    setSelectedParticipantIds(selectableFriends.map((f) => f.id));
  };

  const handleClearAll = (): void => {
    setSelectedParticipantIds([]);
  };

  const handleSwitchSplitMethod = (nextMethod: SplitMethod): void => {
    if (nextMethod === splitMethod) return;
    setSplitMethod(nextMethod);
    setFieldErrors({});
    // Seed blank custom fields with the current equal preview only if none have been typed yet.
    if (
      nextMethod === 'CUSTOM' &&
      Object.keys(customShareInputs).length === 0 &&
      parsedAmount.ok &&
      selectedParticipantIds.length > 0
    ) {
      const preview = computeEqualSplitShares(parsedAmount.amountMinor, selectedParticipantIds);
      if (preview.ok) {
        const nextInputs: Record<EntityId, string> = {};
        for (const share of preview.value) {
          nextInputs[share.friendId] = formatMinorToInputString(
            share.shareAmountMinor,
            trip.currencyExponent,
          );
        }
        setCustomShareInputs(nextInputs);
      }
    }
  };

  const handleToggleFunding = (): void => {
    setSubmitError(null);
    if (fundingEnabled) {
      // Mandatory Clarification 1: existing funded expenses require explicit confirmation before removing allocations.
      if (mode === 'edit' && initialAllocations.length > 0) {
        setConfirmRemoveFundingOpen(true);
        return;
      }
      setFundingEnabled(false);
      setFundingRows([]);
      // Restore previously selected ordinary mode ONLY if retained in this edit session; otherwise null ('').
      setPaymentMode(lastOrdinaryPaymentModeRef.current ?? '');
      setFieldErrors((prev) => {
        const next = { ...prev };
        for (const key of Object.keys(next)) {
          if (key.startsWith('fundingAllocations') || key === 'paymentMode') {
            delete next[key];
          }
        }
        return next;
      });
      return;
    }

    setFundingEnabled(true);
    setPaymentMode('');
    if (fundingRows.length === 0) {
      const defaultFriendId = eligibleFundingFriends[0]?.id ?? '';
      setFundingRows([
        createEmptyFundingRow(
          createLocalFundingId(),
          defaultFriendId,
          defaultFriendId ? 'FRIEND_POOL' : 'PERSONAL',
        ),
      ]);
    }
  };

  const handleConfirmRemoveFunding = (): void => {
    setConfirmRemoveFundingOpen(false);
    setFundingEnabled(false);
    setFundingRows([]);
    // Mandatory Clarification 1: never invent Cash/UPI/Credit Card; keep '' (null) unless retained in session.
    setPaymentMode(lastOrdinaryPaymentModeRef.current ?? '');
    setFieldErrors((prev) => {
      const next = { ...prev };
      for (const key of Object.keys(next)) {
        if (key.startsWith('fundingAllocations') || key === 'paymentMode') {
          delete next[key];
        }
      }
      return next;
    });
  };

  const handleSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setSubmitError(null);

    if (!parsedAmount.ok) {
      setFieldErrors({ amount: parsedAmount.error });
      return;
    }

    if (splitMethod === 'CUSTOM') {
      const invalidCustom = customParsedShares.find((entry) => entry.error !== undefined);
      if (invalidCustom) {
        const name = friendMap.get(invalidCustom.friendId)?.displayName ?? 'Participant';
        setFieldErrors({
          shares: `${name}: ${invalidCustom.error} Uncheck anyone who owes nothing.`,
        });
        return;
      }
    }

    const input: ExpenseInput = {
      tripId: trip.id,
      description,
      totalAmountMinor: parsedAmount.amountMinor,
      currencyCode: trip.currencyCode,
      payerFriendId,
      expenseDate,
      splitMethod,
      categoryId: categoryId === '' ? null : categoryId,
      notes: notes.trim() === '' ? null : notes,
      participants:
        splitMethod === 'EQUAL'
          ? selectedParticipantIds.map((friendId) => ({ friendId }))
          : customParsedShares.map((entry) => ({
              friendId: entry.friendId,
              shareAmountMinor: entry.shareAmountMinor,
            })),
    };

    const allowedIds = new Set(selectableFriends.map((f) => f.id));
    const validCatIds = new Set(categories.map((c) => c.id));
    const check = validateExpenseInput(input, {
      tripCurrencyCode: trip.currencyCode,
      tripCurrencyExponent: trip.currencyExponent,
      allowedTripFriendIds: allowedIds,
      validCategoryIds: validCatIds,
    });

    const combinedErrors: Record<string, string> = check.ok ? {} : { ...check.errors };

    let fundingOptions: ExpenseFundingOptions;
    if (fundingEnabled) {
      if (fundingRows.length === 0) {
        combinedErrors.fundingAllocations =
          'Add at least one funding allocation row or turn off funding allocation.';
        fundingOptions = { paymentMode: null, fundingAllocations: [] };
      } else {
        const parsedFundingInputs: ExpenseFundingAllocationInput[] = [];
        let hasInvalidRowAmount = false;
        for (let i = 0; i < fundingRows.length; i += 1) {
          const row = fundingRows[i]!;
          const parsedRowAmount = parseAmountToMinor(row.amountRaw, trip.currencyExponent);
          if (!parsedRowAmount.ok) {
            combinedErrors[`fundingAllocations[${i}].amountMinor`] = parsedRowAmount.error;
            hasInvalidRowAmount = true;
            parsedFundingInputs.push({
              sourceType: row.sourceType,
              contributorFriendId: row.contributorFriendId === '' ? null : row.contributorFriendId,
              amountMinor: 0,
              paymentMode: row.paymentMode === '' ? null : row.paymentMode,
            });
          } else {
            parsedFundingInputs.push({
              sourceType: row.sourceType,
              contributorFriendId: row.contributorFriendId === '' ? null : row.contributorFriendId,
              amountMinor: parsedRowAmount.amountMinor,
              paymentMode: row.paymentMode === '' ? null : row.paymentMode,
            });
          }
        }

        if (!hasInvalidRowAmount) {
          const expenseIdForCheck = initialExpense?.id ?? '__NEW__';
          const availableMap = new Map<EntityId, number>();
          if (cashPoolSummary) {
            for (const [fid, bal] of cashPoolSummary.balancesByFriendId.entries()) {
              availableMap.set(fid, bal.availableMinor);
            }
          }
          const fundingCheck = validateExpenseFunding({
            expenseId: expenseIdForCheck,
            expenseTotalAmountMinor: parsedAmount.amountMinor,
            expensePaymentMode: null,
            allocations: parsedFundingInputs,
            availablePoolByFriendId: availableMap,
            checkFriendEligibility: (friendId, sourceType, modeValue) => {
              if (sourceType === 'FRIEND_POOL') {
                const key = buildFriendPoolAllocationKey(expenseIdForCheck, friendId, modeValue);
                if (historicalAllocationKeys.has(key)) {
                  return { ok: true };
                }
              } else if (historicalPersonalFriendIds.has(friendId)) {
                return { ok: true };
              }
              const friend = friendMap.get(friendId) ?? tripFriends.find((f) => f.id === friendId);
              if (tripLinks) {
                const eligibility = evaluateTripFriendEligibility(friend, linkByFriendId.get(friendId));
                return eligibility.isEligibleForNewFunding
                  ? { ok: true }
                  : {
                      ok: false,
                      reason:
                        eligibility.reason ??
                        'This contributor cannot be used for new funding.',
                    };
              }
              if (!friend) {
                return { ok: false, reason: 'Contributor does not exist.' };
              }
              if (friend.archivedAt !== null) {
                return {
                  ok: false,
                  reason:
                    'Archived friends cannot be used for new Cash Pool contributions or funding.',
                };
              }
              return { ok: true };
            },
          });

          if (!fundingCheck.ok) {
            for (const [errKey, errMsg] of Object.entries(fundingCheck.errors)) {
              combinedErrors[errKey] = formatFundingErrorMessage(
                errMsg,
                friendMap,
                trip.currencyCode,
                trip.currencyExponent,
              );
            }
          }
        }
        fundingOptions = { paymentMode: null, fundingAllocations: parsedFundingInputs };
      }
    } else {
      fundingOptions = {
        paymentMode: paymentMode === '' ? null : paymentMode,
        fundingAllocations: [],
      };
    }

    if (Object.keys(combinedErrors).length > 0) {
      setFieldErrors(combinedErrors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      await onSubmit(input, fundingOptions);
    } catch (error: unknown) {
      if (error instanceof RepositoryValidationError) {
        const translatedFieldErrors: Record<string, string> = {};
        for (const [key, value] of Object.entries(error.fieldErrors)) {
          translatedFieldErrors[key] = formatFundingErrorMessage(
            value,
            friendMap,
            trip.currencyCode,
            trip.currencyExponent,
          );
        }
        setFieldErrors(translatedFieldErrors);
        setSubmitError(
          formatFundingErrorMessage(
            error.message,
            friendMap,
            trip.currencyCode,
            trip.currencyExponent,
          ),
        );
      } else {
        const raw = error instanceof Error ? error.message : 'Unable to save expense.';
        setSubmitError(
          formatFundingErrorMessage(raw, friendMap, trip.currencyCode, trip.currencyExponent),
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const hasRemainder =
    splitMethod === 'EQUAL' &&
    parsedAmount.ok &&
    selectedParticipantIds.length > 0 &&
    parsedAmount.amountMinor % selectedParticipantIds.length !== 0;

  return (
    <form
      onSubmit={(event) => void handleSubmit(event)}
      noValidate
      className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
        <div>
          <h3 className="text-lg font-semibold text-slate-900">
            {mode === 'create' ? 'Add Expense' : 'Edit Expense'}
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            {trip.name} · {trip.currencyCode} ({trip.currencyExponent} decimals)
          </p>
        </div>
        <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-800">
          Integer minor-unit ledger
        </span>
      </div>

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
          <label htmlFor="expense-description" className="block text-sm font-medium text-slate-700">
            Description
          </label>
          <input
            id="expense-description"
            type="text"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="e.g., Dinner at Beach Shack, Airport Cab"
            maxLength={160}
            className="mt-1.5 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
          />
          {fieldErrors.description && (
            <p role="alert" className="mt-1 text-xs text-rose-700">
              {fieldErrors.description}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="expense-amount" className="block text-sm font-medium text-slate-700">
            Amount ({trip.currencyCode})
          </label>
          <div className="mt-1.5 flex items-center gap-2">
            <input
              ref={amountInputRef}
              id="expense-amount"
              type="text"
              inputMode="decimal"
              value={amountRaw}
              onChange={(event) => setAmountRaw(event.target.value)}
              placeholder={trip.currencyExponent === 0 ? '1000' : `100.${'0'.repeat(trip.currencyExponent)}`}
              className="min-h-[48px] min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3.5 font-mono text-sm tabular-nums text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
            />
            <button
              type="button"
              aria-label="Open calculator"
              onClick={calculatorOverlay.open}
              className="inline-flex min-h-[48px] min-w-[48px] shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 transition hover:bg-slate-50 hover:text-brand-800 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
            >
              <Calculator className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          {parsedAmount.ok ? (
            <p className="mt-1 text-xs text-slate-500">
              Exact total:{' '}
              <span className="font-mono font-medium tabular-nums text-slate-700">
                {formatMinorAmount(parsedAmount.amountMinor, trip.currencyCode, trip.currencyExponent)}
              </span>
            </p>
          ) : null}
          {fieldErrors.amount && (
            <p role="alert" className="mt-1 text-xs text-rose-700">
              {fieldErrors.amount}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="expense-date" className="block text-sm font-medium text-slate-700">
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays className="h-4 w-4 text-slate-500" aria-hidden="true" />
              Expense date
            </span>
          </label>
          <input
            id="expense-date"
            type="date"
            value={expenseDate}
            onChange={(event) => setExpenseDate(event.target.value)}
            className="mt-1.5 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3.5 font-mono text-sm tabular-nums text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
          />
          {isPreTripDate && (
            <p className="mt-1 inline-flex items-center gap-1 text-xs text-brand-800">
              <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Before trip start ({trip.startDate}) — historical dates are allowed.
            </p>
          )}
          {fieldErrors.expenseDate && (
            <p role="alert" className="mt-1 text-xs text-rose-700">
              {fieldErrors.expenseDate}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="expense-payer" className="block text-sm font-medium text-slate-700">
            Paid by
          </label>
          <select
            id="expense-payer"
            value={payerFriendId}
            onChange={(event) => setPayerFriendId(event.target.value)}
            className="mt-1.5 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
          >
            <option value="">Select payer…</option>
            {selectableFriends.map((friend) => (
              <option key={friend.id} value={friend.id}>
                {friend.displayName}
                {friend.archivedAt !== null ? ' (Archived)' : ''}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-slate-500">
            Independent from participants — payer does not need to share the bill.
          </p>
          {fieldErrors.payerFriendId && (
            <p role="alert" className="mt-1 text-xs text-rose-700">
              {fieldErrors.payerFriendId}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="expense-category" className="block text-sm font-medium text-slate-700">
            Category
          </label>
          <select
            id="expense-category"
            value={categoryId}
            onChange={(event) => setCategoryId(event.target.value)}
            className="mt-1.5 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
          >
            <option value="">Uncategorized</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
          {fieldErrors.categoryId && (
            <p role="alert" className="mt-1 text-xs text-rose-700">
              {fieldErrors.categoryId}
            </p>
          )}
        </div>
      </div>

      {/* Split method switcher */}
      <div className="space-y-3 border-t border-slate-100 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="flex items-center gap-1.5 text-sm font-medium text-slate-700">
              <Users className="h-4 w-4 text-slate-500" aria-hidden="true" />
              Split Between ({selectedParticipantIds.length} selected)
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSelectAll}
              className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-brand-800 hover:bg-brand-50"
            >
              Select all
            </button>
            <button
              type="button"
              onClick={handleClearAll}
              className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
            >
              Clear
            </button>
          </div>
        </div>

        <div
          role="group"
          aria-label="Split method"
          className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1"
        >
          <button
            type="button"
            aria-pressed={splitMethod === 'EQUAL'}
            onClick={() => handleSwitchSplitMethod('EQUAL')}
            className={`min-h-[40px] rounded-lg px-4 text-sm font-medium transition ${
              splitMethod === 'EQUAL'
                ? 'bg-white text-brand-800 shadow-xs ring-1 ring-brand-100'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Equal Split
          </button>
          <button
            type="button"
            aria-pressed={splitMethod === 'CUSTOM'}
            onClick={() => handleSwitchSplitMethod('CUSTOM')}
            className={`min-h-[40px] rounded-lg px-4 text-sm font-medium transition ${
              splitMethod === 'CUSTOM'
                ? 'bg-white text-brand-800 shadow-xs ring-1 ring-brand-100'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Custom Amounts
          </button>
        </div>

        {removedParticipantCount > 0 && (
          <div
            role="note"
            className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900"
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <p>
              {removedParticipantCount} historical{' '}
              {removedParticipantCount === 1 ? 'participant' : 'participants'} unchecked. Review
              the updated{' '}
              {splitMethod === 'EQUAL' ? 'equal split preview' : 'custom share amounts'} before
              saving.
            </p>
          </div>
        )}

        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
          {selectableFriends.map((friend) => {
            const checked = selectedParticipantIds.includes(friend.id);
            const equalShare =
              equalPreview?.ok
                ? equalPreview.value.find((entry) => entry.friendId === friend.id)
                : undefined;

            return (
              <li key={friend.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                <label className="flex min-h-[40px] flex-1 cursor-pointer items-center gap-3">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleParticipant(friend.id)}
                    className="h-5 w-5 rounded border-slate-300 text-brand-700 focus:ring-brand-600"
                  />
                  <span className="text-sm font-medium text-slate-900">
                    {friend.displayName}
                    {friend.archivedAt !== null && (
                      <span className="ml-2 rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                        Archived
                      </span>
                    )}
                  </span>
                </label>

                {checked && splitMethod === 'EQUAL' && (
                  <span className="font-mono text-sm font-medium tabular-nums text-slate-700">
                    {equalShare
                      ? formatMinorAmount(
                          equalShare.shareAmountMinor,
                          trip.currencyCode,
                          trip.currencyExponent,
                        )
                      : '—'}
                  </span>
                )}

                {checked && splitMethod === 'CUSTOM' && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-500">{trip.currencyCode}</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      aria-label={`Custom share for ${friend.displayName}`}
                      value={customShareInputs[friend.id] ?? ''}
                      onChange={(event) =>
                        setCustomShareInputs((prev) => ({
                          ...prev,
                          [friend.id]: event.target.value,
                        }))
                      }
                      placeholder={
                        trip.currencyExponent === 0
                          ? '0'
                          : `0.${'0'.repeat(trip.currencyExponent)}`
                      }
                      className="min-h-[42px] w-28 rounded-lg border border-slate-300 bg-white px-3 text-right font-mono text-sm tabular-nums text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        {hasRemainder && (
          <p className="text-xs text-slate-500">
            Remainder minor units are assigned deterministically (+1 each) in ascending friend ID
            order so totals match exactly.
          </p>
        )}

        {splitMethod === 'CUSTOM' && parsedAmount.ok && customDelta && (
          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
              customDelta.deltaMinor === 0
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              {customDelta.deltaMinor === 0 && (
                <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
              )}
              Assigned:{' '}
              <span className="font-mono tabular-nums">
                {formatMinorAmount(
                  customDelta.assignedMinor,
                  trip.currencyCode,
                  trip.currencyExponent,
                )}
              </span>{' '}
              of{' '}
              <span className="font-mono tabular-nums">
                {formatMinorAmount(
                  parsedAmount.amountMinor,
                  trip.currencyCode,
                  trip.currencyExponent,
                )}
              </span>
            </span>
            <span className="font-mono tabular-nums">
              {customDelta.deltaMinor === 0
                ? 'Balanced'
                : customDelta.deltaMinor > 0
                  ? `${formatMinorAmount(customDelta.deltaMinor, trip.currencyCode, trip.currencyExponent)} over`
                  : `${formatMinorAmount(-customDelta.deltaMinor, trip.currencyCode, trip.currencyExponent)} remaining`}
            </span>
          </div>
        )}

        {fieldErrors.participants && (
          <p role="alert" className="text-xs text-rose-700">
            {fieldErrors.participants}
          </p>
        )}
        {fieldErrors.shares && (
          <p role="alert" className="text-xs text-rose-700">
            {fieldErrors.shares}
          </p>
        )}
      </div>

      {/* Payment Mode & Optional Funding Allocations (Stage 5) */}
      <div className="space-y-4 border-t border-slate-100 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-slate-700">Payment Mode &amp; Funding</p>
            <p className="mt-0.5 text-xs text-slate-500">
              Metadata only — does not change Paid by, participant shares, or net balances.
            </p>
          </div>
          <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-800">
            <input
              type="checkbox"
              checked={fundingEnabled}
              disabled={submitting}
              onChange={handleToggleFunding}
              className="h-4 w-4 rounded border-slate-300 text-brand-700 focus:ring-brand-600"
            />
            Use funding allocations (Cash Pool / split)
          </label>
        </div>

        {!fundingEnabled ? (
          <div className="max-w-sm">
            <label htmlFor="expense-payment-mode" className="block text-sm font-medium text-slate-700">
              Payment Mode (Optional)
            </label>
            <select
              id="expense-payment-mode"
              value={paymentMode}
              disabled={submitting}
              onChange={(event) => {
                const nextMode = event.target.value as ExpensePaymentMode | '';
                setPaymentMode(nextMode);
                lastOrdinaryPaymentModeRef.current = nextMode === '' ? null : nextMode;
              }}
              className="mt-1.5 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
            >
              {PAYMENT_MODE_OPTIONS.map((option) => (
                <option key={option.value || 'UNSPECIFIED'} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            {fieldErrors.paymentMode && (
              <p role="alert" className="mt-1 text-xs text-rose-700">
                {fieldErrors.paymentMode}
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-xs text-slate-600">
              Expense-level payment mode is set to <strong>Unspecified</strong> while funding
              allocations are active so each row carries its own payment mode accurately.
            </p>
            <ExpenseFundingSection
              trip={trip}
              expenseIdForKeys={initialExpense?.id ?? '__NEW__'}
              rows={fundingRows}
              onChangeRows={setFundingRows}
              expenseTotalMinor={parsedAmount.ok ? parsedAmount.amountMinor : null}
              tripFriends={tripFriends}
              tripLinks={tripLinks}
              allFriendsMap={friendMap}
              cashPoolSummary={cashPoolSummary}
              fieldErrors={fieldErrors}
              disabled={submitting}
              onCreateLocalId={createLocalFundingId}
            />
          </div>
        )}
      </div>

      <div>
        <label htmlFor="expense-notes" className="block text-sm font-medium text-slate-700">
          Notes (optional)
        </label>
        <textarea
          id="expense-notes"
          rows={2}
          value={notes}
          maxLength={500}
          onChange={(event) => setNotes(event.target.value)}
          placeholder="Receipt reference or short note…"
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
          disabled={submitting}
          className="min-h-[48px] rounded-xl bg-brand-700 px-5 py-2 text-sm font-medium text-white transition hover:bg-brand-800 disabled:opacity-50"
        >
          {submitting ? 'Saving…' : mode === 'create' ? 'Save Expense' : 'Save Changes'}
        </button>
      </div>

      <AmountCalculatorModal
        open={calculatorOverlay.isOpen}
        initialAmountRaw={amountRaw}
        currencyCode={trip.currencyCode}
        currencyExponent={trip.currencyExponent}
        onApply={(formattedAmount) => {
          setAmountRaw(formattedAmount);
        }}
        onClose={calculatorOverlay.close}
      />

      <ConfirmDialog
        open={confirmRemoveFundingOpen}
        title="Remove funding allocations?"
        description="Turning off funding allocations will remove all existing funding rows when you save. Any Cash Pool funds used by this expense will be released back to contributors' available balances."
        confirmLabel="Remove Allocations"
        cancelLabel="Keep Allocations"
        tone="warning"
        onConfirm={handleConfirmRemoveFunding}
        onCancel={() => setConfirmRemoveFundingOpen(false)}
      />
    </form>
  );
}

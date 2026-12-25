import { useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  CalendarDays,
  Pencil,
  RotateCcw,
  Tag,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import type { Category, Friend, Trip } from '../../domain/entities/types';
import { formatMinorAmount, type ExpenseInput } from '../../domain/expenses/moneyAndSplits';
import type { ExpenseWithParticipants } from '../../data/repositories/interfaces';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { ExpenseForm } from './ExpenseForm';

export interface ExpenseDetailViewProps {
  readonly record: ExpenseWithParticipants;
  readonly trip: Trip;
  readonly allTripFriends: readonly Friend[];
  readonly allFriendsMap: ReadonlyMap<string, Friend>;
  readonly categories: readonly Category[];
  readonly onBack: () => void;
  readonly onUpdateExpense: (expenseId: string, input: ExpenseInput) => Promise<void>;
  readonly onSoftDeleteExpense: (expenseId: string) => Promise<void>;
  readonly onRestoreExpense: (expenseId: string) => Promise<void>;
}

export function ExpenseDetailView({
  record,
  trip,
  allTripFriends,
  allFriendsMap,
  categories,
  onBack,
  onUpdateExpense,
  onSoftDeleteExpense,
  onRestoreExpense,
}: ExpenseDetailViewProps): ReactNode {
  const { expense, participants } = record;
  const [editing, setEditing] = useState(false);
  const [confirmKind, setConfirmKind] = useState<'delete' | 'restore' | null>(null);
  const [busy, setBusy] = useState(false);

  const payer = allFriendsMap.get(expense.payerFriendId);
  const category = categories.find((cat) => cat.id === expense.categoryId);
  const isDeleted = expense.deletedAt !== null;
  const isPreTrip = trip.startDate !== null && expense.expenseDate < trip.startDate;

  const participantSum = participants.reduce((acc, p) => acc + p.shareAmountMinor, 0);

  const handleConfirm = async (): Promise<void> => {
    if (!confirmKind) return;
    setBusy(true);
    try {
      if (confirmKind === 'delete') {
        await onSoftDeleteExpense(expense.id);
      } else {
        await onRestoreExpense(expense.id);
      }
      setConfirmKind(null);
    } finally {
      setBusy(false);
    }
  };

  if (editing && !isDeleted) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => setEditing(false)}
          className="inline-flex min-h-[48px] items-center gap-2 rounded-xl px-2 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Cancel Editing
        </button>
        <ExpenseForm
          mode="edit"
          trip={trip}
          tripFriends={allTripFriends}
          categories={categories}
          initialExpense={expense}
          initialParticipants={participants}
          onSubmit={async (input) => {
            await onUpdateExpense(expense.id, input);
            setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex min-h-[48px] items-center gap-2 rounded-xl px-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to Expenses
      </button>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-semibold text-slate-900">{expense.description}</h2>
              {isDeleted && (
                <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-medium text-rose-700">
                  Deleted
                </span>
              )}
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                {expense.splitMethod === 'EQUAL' ? 'Equal split' : 'Custom split'}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {trip.name} · {trip.currencyCode}
            </p>
          </div>
          <p className="font-mono text-2xl font-semibold tabular-nums text-slate-900">
            {formatMinorAmount(expense.totalAmountMinor, trip.currencyCode, trip.currencyExponent)}
          </p>
        </div>

        <dl className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl bg-slate-50 p-3">
            <dt className="flex items-center gap-1 text-xs text-slate-500">
              <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Paid by
            </dt>
            <dd className="mt-1 text-sm font-medium text-slate-900">
              {payer ? payer.displayName : 'Unknown friend'}
              {payer && payer.archivedAt !== null && (
                <span className="ml-1.5 text-xs font-normal text-slate-500">(Archived)</span>
              )}
            </dd>
          </div>

          <div className="rounded-xl bg-slate-50 p-3">
            <dt className="flex items-center gap-1 text-xs text-slate-500">
              <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
              Date
            </dt>
            <dd className="mt-1 font-mono text-sm font-medium tabular-nums text-slate-900">
              {expense.expenseDate}
              {isPreTrip && (
                <span className="ml-2 font-sans text-xs font-normal text-brand-700">Pre-trip</span>
              )}
            </dd>
          </div>

          <div className="rounded-xl bg-slate-50 p-3">
            <dt className="flex items-center gap-1 text-xs text-slate-500">
              <Tag className="h-3.5 w-3.5" aria-hidden="true" />
              Category
            </dt>
            <dd className="mt-1 text-sm font-medium text-slate-900">
              {category ? category.name : 'Uncategorized'}
            </dd>
          </div>
        </dl>

        {expense.notes && (
          <div className="mt-4 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-700">
            <p className="text-xs font-medium text-slate-500">Notes</p>
            <p className="mt-1 leading-relaxed">{expense.notes}</p>
          </div>
        )}

        <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
          {!isDeleted ? (
            <>
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              >
                <Pencil className="h-4 w-4" aria-hidden="true" />
                Edit Expense
              </button>
              <button
                type="button"
                onClick={() => setConfirmKind('delete')}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-medium text-rose-700 transition hover:bg-rose-100"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                Delete Expense
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmKind('restore')}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Restore Expense
            </button>
          )}
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-base font-semibold text-slate-900">
            <Users className="h-4 w-4 text-brand-700" aria-hidden="true" />
            Participant Shares ({participants.length})
          </h3>
          <span className="font-mono text-xs tabular-nums text-slate-500">
            Sum: {formatMinorAmount(participantSum, trip.currencyCode, trip.currencyExponent)}
          </span>
        </div>

        <ul className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200">
          {participants.map((participant) => {
            const friend = allFriendsMap.get(participant.friendId);
            return (
              <li key={participant.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <span className="text-sm font-medium text-slate-900">
                    {friend ? friend.displayName : 'Unknown friend'}
                  </span>
                  {friend && friend.archivedAt !== null && (
                    <span className="ml-2 rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                      Archived
                    </span>
                  )}
                  {participant.friendId === expense.payerFriendId && (
                    <span className="ml-2 text-xs text-brand-700">Also payer</span>
                  )}
                </div>
                <span className="font-mono text-sm font-medium tabular-nums text-slate-900">
                  {formatMinorAmount(
                    participant.shareAmountMinor,
                    trip.currencyCode,
                    trip.currencyExponent,
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <ConfirmDialog
        open={confirmKind !== null}
        title={confirmKind === 'delete' ? `Delete "${expense.description}"?` : `Restore "${expense.description}"?`}
        description={
          confirmKind === 'delete'
            ? 'This expense will be soft-deleted and excluded from active expenses and future balances. Historical participant data is preserved and can be restored.'
            : 'This expense will return to the active trip expense list with all original participant shares intact.'
        }
        confirmLabel={confirmKind === 'delete' ? 'Delete Expense' : 'Restore Expense'}
        tone={confirmKind === 'delete' ? 'warning' : 'brand'}
        busy={busy}
        onConfirm={() => void handleConfirm()}
        onCancel={() => {
          if (!busy) setConfirmKind(null);
        }}
      />
    </div>
  );
}

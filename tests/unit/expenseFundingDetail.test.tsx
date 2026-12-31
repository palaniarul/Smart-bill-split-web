import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type {
  Category,
  Expense,
  ExpenseFundingAllocation,
  Friend,
  Trip,
} from '../../src/domain/entities/types';
import { calculateTripBalances } from '../../src/domain/balances/balanceEngine';
import { calculateTripCashPoolSummary } from '../../src/domain/cashPool/cashPoolEngine';
import { computeTripReports } from '../../src/domain/reports/tripReports';
import { computePaymentModeBreakdown } from '../../src/features/cashPool/cashPoolLabels';
import { BalancesPanel } from '../../src/features/balances/BalancesPanel';
import { ExpenseDetailView } from '../../src/features/expenses/ExpenseDetailView';
import { ExpensesPanel } from '../../src/features/expenses/ExpensesPanel';
import { ReportsPanel } from '../../src/features/reports/ReportsPanel';

const trip: Trip = {
  id: 't-1',
  name: 'Goa Trip',
  description: null,
  currencyCode: 'INR',
  currencyExponent: 2,
  startDate: '2026-12-01',
  endDate: '2026-12-05',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  archivedAt: null,
};

const categories: readonly Category[] = [
  { id: 'cat-food', name: 'Food', iconKey: 'utensils', sortOrder: 1, isDefault: true },
];

const arun: Friend = {
  id: 'f-arun',
  displayName: 'Arun',
  paymentHandle: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  archivedAt: null,
};

const vijay: Friend = {
  ...arun,
  id: 'f-vijay',
  displayName: 'Vijay',
  archivedAt: '2026-12-05T00:00:00.000Z',
};

const allFriendsMap = new Map<string, Friend>([
  [arun.id, arun],
  [vijay.id, vijay],
]);

const fundedExpense: Expense = {
  id: 'exp-1',
  tripId: trip.id,
  description: 'Group Lunch',
  totalAmountMinor: 50000,
  currencyCode: 'INR',
  payerFriendId: arun.id,
  expenseDate: '2026-12-02',
  splitMethod: 'EQUAL',
  categoryId: 'cat-food',
  paymentMode: null,
  notes: null,
  createdAt: '2026-12-02T00:00:00.000Z',
  updatedAt: '2026-12-02T00:00:00.000Z',
  deletedAt: null,
};

const ordinaryExpense: Expense = {
  ...fundedExpense,
  id: 'exp-2',
  description: 'Coffee',
  totalAmountMinor: 10000,
  paymentMode: 'UPI',
};

const allocations: readonly ExpenseFundingAllocation[] = [
  {
    id: 'a1',
    tripId: trip.id,
    expenseId: 'exp-1',
    sourceType: 'FRIEND_POOL',
    contributorFriendId: vijay.id,
    amountMinor: 30000,
    paymentMode: 'CASH',
    createdAt: '2026-12-02T00:00:00.000Z',
    updatedAt: '2026-12-02T00:00:00.000Z',
  },
  {
    id: 'a2',
    tripId: trip.id,
    expenseId: 'exp-1',
    sourceType: 'PERSONAL',
    contributorFriendId: null,
    amountMinor: 20000,
    paymentMode: 'UPI',
    createdAt: '2026-12-02T00:00:00.000Z',
    updatedAt: '2026-12-02T00:00:00.000Z',
  },
];

describe('Stage 5 Expense list, ExpenseDetail, Balances, and Reports UI', () => {
  it('shows concise funding badges and Cash Pool shortcut in ExpensesPanel', () => {
    const onOpenCashPool = vi.fn();
    const allocMap = new Map<string, readonly ExpenseFundingAllocation[]>([
      ['exp-1', allocations],
    ]);

    render(
      <ExpensesPanel
        trips={[trip]}
        selectedTrip={trip}
        onSelectTrip={vi.fn()}
        tripFriends={[arun]}
        allFriendsMap={allFriendsMap}
        categories={categories}
        expenses={[
          {
            expense: fundedExpense,
            participants: [{ id: 'p1', expenseId: 'exp-1', friendId: arun.id, shareAmountMinor: 50000 }],
          },
          {
            expense: ordinaryExpense,
            participants: [{ id: 'p2', expenseId: 'exp-2', friendId: arun.id, shareAmountMinor: 10000 }],
          },
        ]}
        allocationsByExpenseId={allocMap}
        onOpenCashPool={onOpenCashPool}
        onAddExpense={vi.fn()}
        onOpenExpense={vi.fn()}
        onGoToTrips={vi.fn()}
        onGoToTripFriends={vi.fn()}
      />,
    );

    expect(screen.getByText('Mixed funding')).toBeVisible();
    expect(screen.getByText('UPI')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /cash pool/i }));
    expect(onOpenCashPool).toHaveBeenCalledWith(trip.id);
  });

  it('shows Funding Breakdown, archived badge, released-funds banner, and friendly restore error link in ExpenseDetailView', async () => {
    const onOpenCashPool = vi.fn();
    const onRestore = vi.fn(async () => {
      throw new Error(
        `Cannot restore expense because Cash Pool balance for contributor "${vijay.id}" is insufficient (available: 10000, required: 30000).`,
      );
    });

    render(
      <ExpenseDetailView
        record={{
          expense: { ...fundedExpense, deletedAt: '2026-12-03T00:00:00.000Z' },
          participants: [{ id: 'p1', expenseId: 'exp-1', friendId: arun.id, shareAmountMinor: 50000 }],
        }}
        trip={trip}
        allFriendsMap={allFriendsMap}
        categories={categories}
        allocations={allocations}
        onOpenCashPool={onOpenCashPool}
        onBack={vi.fn()}
        onEditExpense={vi.fn()}
        onSoftDeleteExpense={vi.fn(async () => undefined)}
        onRestoreExpense={onRestore}
      />,
    );

    expect(screen.getByText('Multiple / Per allocation')).toBeVisible();
    expect(screen.getByText(/funding breakdown \(2\)/i)).toBeVisible();
    expect(screen.getByText('Archived')).toBeVisible();
    expect(screen.getByText(/allocations have been released/i)).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: /restore expense/i }));
    const dialog = screen.getByRole('alertdialog');
    const dialogButtons = Array.from(dialog.querySelectorAll('button'));
    const confirmBtn = dialogButtons.find((btn) => /restore expense/i.test(btn.textContent ?? ''));
    if (!confirmBtn) throw new Error('Expected confirm button in alertdialog');
    fireEvent.click(confirmBtn);

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/Vijay/));
    expect(screen.getByRole('alert')).not.toHaveTextContent(vijay.id);
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: /open cash pool/i }));
    expect(onOpenCashPool).toHaveBeenCalledWith(trip.id);
  });

  it('shows Cash Pool shortcut and separation note in BalancesPanel', () => {
    const onGoToTripCashPool = vi.fn();
    const summary = calculateTripBalances({
      trip,
      friends: [arun],
      expenses: [ordinaryExpense],
      expenseParticipants: [
        { id: 'p2', expenseId: 'exp-2', friendId: arun.id, shareAmountMinor: 10000 },
      ],
      settlements: [],
    });

    render(
      <BalancesPanel
        trips={[trip]}
        selectedTrip={trip}
        summary={summary}
        onSelectTrip={vi.fn()}
        onGoToTrips={vi.fn()}
        onGoToTripExpenses={vi.fn()}
        onGoToTripCashPool={onGoToTripCashPool}
      />,
    );

    expect(screen.getByText(/separate from cash pool contributions/i)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /cash pool/i }));
    expect(onGoToTripCashPool).toHaveBeenCalledWith(trip.id);
  });

  it('renames Reports heading and shows read-only non-double-counting Cash Pool and Payment Mode cards (S5-2)', () => {
    const onGoToTripCashPool = vi.fn();
    const report = computeTripReports({
      trip,
      friends: [arun],
      categories,
      expenses: [fundedExpense, ordinaryExpense],
      expenseParticipants: [
        { id: 'p1', expenseId: 'exp-1', friendId: arun.id, shareAmountMinor: 50000 },
        { id: 'p2', expenseId: 'exp-2', friendId: arun.id, shareAmountMinor: 10000 },
      ],
      settlements: [],
    });
    const cashPoolSummary = calculateTripCashPoolSummary({
      trip,
      contributions: [
        {
          id: 'c1',
          tripId: trip.id,
          friendId: arun.id,
          amountMinor: 100000,
          currencyCode: 'INR',
          contributionDate: '2026-12-01',
          paymentMethod: 'CASH',
          notes: null,
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-01T00:00:00.000Z',
          deletedAt: null,
        },
      ],
      expenses: [fundedExpense, ordinaryExpense],
      allocations,
    });
    const breakdown = computePaymentModeBreakdown(
      [fundedExpense, ordinaryExpense],
      allocations,
      trip.id,
      trip.currencyCode,
    );

    render(
      <ReportsPanel
        trips={[trip]}
        selectedTrip={trip}
        report={report}
        cashPoolSummary={cashPoolSummary}
        paymentModeBreakdown={breakdown}
        onSelectTrip={vi.fn()}
        onGoToTrips={vi.fn()}
        onGoToTripBalances={vi.fn()}
        onGoToTripSettlements={vi.fn()}
        onGoToTripCashPool={onGoToTripCashPool}
      />,
    );

    expect(
      screen.getByRole('heading', { name: /payer, share & settlement summary/i }),
    ).toBeVisible();
    expect(screen.queryByText(/contribution & settlement summary/i)).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /cash pool summary/i })).toBeVisible();
    expect(screen.getByRole('heading', { name: /payment mode breakdown/i })).toBeVisible();
    expect(screen.getAllByText(/allocated \/ multi-mode/i).length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByRole('button', { name: /open cash pool/i }));
    expect(onGoToTripCashPool).toHaveBeenCalledWith(trip.id);
  });
});

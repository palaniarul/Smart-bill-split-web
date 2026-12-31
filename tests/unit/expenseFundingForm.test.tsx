import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type {
  Category,
  Expense,
  ExpenseFundingAllocation,
  ExpenseParticipant,
  Friend,
  Trip,
  TripFriend,
} from '../../src/domain/entities/types';
import { calculateTripCashPoolSummary } from '../../src/domain/cashPool/cashPoolEngine';
import { ExpenseForm } from '../../src/features/expenses/ExpenseForm';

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
};

const archivedFriend: Friend = {
  ...arun,
  id: 'f-arch',
  displayName: 'Deepak',
  archivedAt: '2026-12-05T00:00:00.000Z',
};

const tripLinks: readonly TripFriend[] = [
  { id: 'l1', tripId: trip.id, friendId: arun.id, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', archivedAt: null },
  { id: 'l2', tripId: trip.id, friendId: vijay.id, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', archivedAt: null },
  { id: 'l3', tripId: trip.id, friendId: archivedFriend.id, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', archivedAt: null },
];

const allFriendsMap = new Map<string, Friend>([
  [arun.id, arun],
  [vijay.id, vijay],
  [archivedFriend.id, archivedFriend],
]);

const poolSummary = calculateTripCashPoolSummary({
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
    {
      id: 'c2',
      tripId: trip.id,
      friendId: vijay.id,
      amountMinor: 50000,
      currencyCode: 'INR',
      contributionDate: '2026-12-01',
      paymentMethod: 'UPI',
      notes: null,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      deletedAt: null,
    },
  ],
  expenses: [],
  allocations: [],
});

describe('Stage 5 ExpenseForm Payment Mode & Funding Allocations', () => {
  it('saves an ordinary expense with explicit paymentMode and empty fundingAllocations', async () => {
    const onSubmit = vi.fn(async () => undefined);
    render(
      <ExpenseForm
        mode="create"
        trip={trip}
        tripFriends={[arun, vijay]}
        tripLinks={tripLinks.slice(0, 2)}
        allFriendsMap={allFriendsMap}
        categories={categories}
        cashPoolSummary={poolSummary}
        onSubmit={onSubmit}
        onCancel={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText(/description/i), { target: { value: 'Dinner' } });
    fireEvent.change(screen.getByLabelText(/^amount \(inr\)$/i), { target: { value: '300.00' } });
    fireEvent.change(screen.getByLabelText(/payment mode \(optional\)/i), {
      target: { value: 'UPI' },
    });
    fireEvent.click(screen.getByRole('button', { name: /save expense/i }));

    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'Dinner', totalAmountMinor: 30000 }),
        { paymentMode: 'UPI', fundingAllocations: [] },
      ),
    );
  });

  it('supports D3 Option B multi-mode allocations and rejects duplicate (contributor, null)', async () => {
    const onSubmit = vi.fn(async () => undefined);
    render(
      <ExpenseForm
        mode="create"
        trip={trip}
        tripFriends={[arun, vijay]}
        tripLinks={tripLinks.slice(0, 2)}
        allFriendsMap={allFriendsMap}
        categories={categories}
        cashPoolSummary={poolSummary}
        onSubmit={onSubmit}
        onCancel={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText(/description/i), { target: { value: 'Villa Stay' } });
    fireEvent.change(screen.getByLabelText(/^amount \(inr\)$/i), { target: { value: '500.00' } });
    fireEvent.click(screen.getByLabelText(/use funding allocations/i));

    // Add second row (both default to Arun + Unspecified/null)
    fireEvent.click(screen.getByRole('button', { name: /add funding row/i }));
    expect(screen.getAllByText(/duplicate cash pool row/i).length).toBeGreaterThanOrEqual(2);

    // Distinct modes for the same contributor (CASH + UPI) succeed
    const modeSelects = screen.getAllByLabelText(/^payment mode$/i);
    fireEvent.change(modeSelects[0]!, { target: { value: 'CASH' } });
    fireEvent.change(modeSelects[1]!, { target: { value: 'UPI' } });
    expect(screen.queryByText(/duplicate cash pool row/i)).not.toBeInTheDocument();

    const amountInputs = screen.getAllByLabelText(/^amount \(inr\)$/i);
    // amountInputs[0] is expense total, [1] is row 1, [2] is row 2
    fireEvent.change(amountInputs[1]!, { target: { value: '200.00' } });
    fireEvent.click(screen.getAllByRole('button', { name: /fill remaining/i })[1]!);

    fireEvent.click(screen.getByRole('button', { name: /save expense/i }));
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'Villa Stay', totalAmountMinor: 50000 }),
        {
          paymentMode: null,
          fundingAllocations: [
            { sourceType: 'FRIEND_POOL', contributorFriendId: arun.id, amountMinor: 20000, paymentMode: 'CASH' },
            { sourceType: 'FRIEND_POOL', contributorFriendId: arun.id, amountMinor: 30000, paymentMode: 'UPI' },
          ],
        },
      ),
    );
  });

  it('requires confirmation to remove existing funded allocations and never invents a paymentMode (Clarification 1)', async () => {
    const onSubmit = vi.fn(async () => undefined);
    const existingExpense: Expense = {
      id: 'exp-1',
      tripId: trip.id,
      description: 'Boat Ride',
      totalAmountMinor: 40000,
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
    const existingParticipants: readonly ExpenseParticipant[] = [
      { id: 'p1', expenseId: 'exp-1', friendId: arun.id, shareAmountMinor: 20000 },
      { id: 'p2', expenseId: 'exp-1', friendId: vijay.id, shareAmountMinor: 20000 },
    ];
    const existingAllocations: readonly ExpenseFundingAllocation[] = [
      {
        id: 'a1',
        tripId: trip.id,
        expenseId: 'exp-1',
        sourceType: 'FRIEND_POOL',
        contributorFriendId: arun.id,
        amountMinor: 40000,
        paymentMode: 'CASH',
        createdAt: '2026-12-02T00:00:00.000Z',
        updatedAt: '2026-12-02T00:00:00.000Z',
      },
    ];

    render(
      <ExpenseForm
        mode="edit"
        trip={trip}
        tripFriends={[arun, vijay]}
        tripLinks={tripLinks.slice(0, 2)}
        allFriendsMap={allFriendsMap}
        categories={categories}
        initialExpense={existingExpense}
        initialParticipants={existingParticipants}
        initialAllocations={existingAllocations}
        cashPoolSummary={poolSummary}
        onSubmit={onSubmit}
        onCancel={vi.fn()}
      />,
    );

    // Toggle Funding OFF -> opens confirmation dialog
    fireEvent.click(screen.getByLabelText(/use funding allocations/i));
    expect(screen.getByRole('alertdialog')).toBeVisible();
    expect(screen.getByText(/remove funding allocations\?/i)).toBeVisible();

    // Cancel keeps allocations
    fireEvent.click(screen.getByRole('button', { name: /keep allocations/i }));
    expect(screen.getByText(/funding row 1/i)).toBeVisible();

    // Toggle OFF again and confirm -> keeps paymentMode null (Unspecified), never invents Cash/UPI/Credit Card
    fireEvent.click(screen.getByLabelText(/use funding allocations/i));
    fireEvent.click(screen.getByRole('button', { name: /^remove allocations$/i }));

    const modeSelect = screen.getByLabelText(/payment mode \(optional\)/i) as HTMLSelectElement;
    expect(modeSelect.value).toBe('');

    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'Boat Ride', totalAmountMinor: 40000 }),
        { paymentMode: null, fundingAllocations: [] },
      ),
    );
  });

  it('preserves archived historical allocation tuple by locking contributor & mode (Clarification 2)', () => {
    const existingExpense: Expense = {
      id: 'exp-arch',
      tripId: trip.id,
      description: 'Hotel',
      totalAmountMinor: 30000,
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
    const existingParticipants: readonly ExpenseParticipant[] = [
      { id: 'p1', expenseId: 'exp-arch', friendId: arun.id, shareAmountMinor: 15000 },
      { id: 'p2', expenseId: 'exp-arch', friendId: archivedFriend.id, shareAmountMinor: 15000 },
    ];
    const existingAllocations: readonly ExpenseFundingAllocation[] = [
      {
        id: 'a-arch',
        tripId: trip.id,
        expenseId: 'exp-arch',
        sourceType: 'FRIEND_POOL',
        contributorFriendId: archivedFriend.id,
        amountMinor: 30000,
        paymentMode: 'CASH',
        createdAt: '2026-12-02T00:00:00.000Z',
        updatedAt: '2026-12-02T00:00:00.000Z',
      },
    ];

    render(
      <ExpenseForm
        mode="edit"
        trip={trip}
        tripFriends={[arun, vijay, archivedFriend]}
        tripLinks={tripLinks}
        allFriendsMap={allFriendsMap}
        categories={categories}
        initialExpense={existingExpense}
        initialParticipants={existingParticipants}
        initialAllocations={existingAllocations}
        cashPoolSummary={poolSummary}
        onSubmit={vi.fn(async () => undefined)}
        onCancel={vi.fn()}
      />,
    );

    expect(screen.getByText(/historical \(archived\)/i)).toBeVisible();
    expect(screen.getByLabelText(/^source$/i)).toBeDisabled();
    expect(screen.getByLabelText(/^contributor$/i)).toBeDisabled();
    expect(screen.getByLabelText(/^payment mode$/i)).toBeDisabled();

    // New row dropdown must NOT offer archived friend Deepak
    fireEvent.click(screen.getByRole('button', { name: /add funding row/i }));
    const contributorSelects = screen.getAllByLabelText(/^contributor$/i) as HTMLSelectElement[];
    const newRowOptions = Array.from(contributorSelects[1]!.options).map((o) => o.textContent);
    expect(newRowOptions).toContain('Arun');
    expect(newRowOptions).toContain('Vijay');
    expect(newRowOptions.join(' ')).not.toContain('Deepak');
  });
});

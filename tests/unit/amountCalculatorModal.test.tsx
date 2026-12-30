import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureInitialHistoryState, navigatePush, readSsbHistoryState, useUnsavedChangesGuard } from '../../src/app/navigation';
import type { Category, Expense, ExpenseParticipant, Friend, Trip } from '../../src/domain/entities/types';
import { ExpenseForm } from '../../src/features/expenses/ExpenseForm';
import { ConfirmDialog } from '../../src/features/shared/ConfirmDialog';

interface Slot {
  state: unknown;
  hash: string;
}

class SimulatedHistory {
  slots: Slot[] = [];
  cursor = 0;
  private origPushState: typeof window.history.pushState;
  private origReplaceState: typeof window.history.replaceState;
  private origGo: typeof window.history.go;
  private origBack: typeof window.history.back;
  private origForward: typeof window.history.forward;

  constructor(initialHash = '#/trips', initialState: unknown = null) {
    this.slots = [{ state: initialState, hash: initialHash }];
    this.cursor = 0;
    this.origPushState = window.history.pushState.bind(window.history);
    this.origReplaceState = window.history.replaceState.bind(window.history);
    this.origGo = window.history.go.bind(window.history);
    this.origBack = window.history.back.bind(window.history);
    this.origForward = window.history.forward.bind(window.history);
    this.applyLocation();
    this.install();
  }

  private applyLocation(): void {
    const slot = this.slots[this.cursor];
    if (!slot) return;
    this.origReplaceState(slot.state, '', slot.hash);
  }

  private install(): void {
    window.history.pushState = (state: unknown, _title: string, url?: string | URL | null) => {
      const hash = typeof url === 'string' ? url : url instanceof URL ? url.hash : window.location.hash;
      this.slots = this.slots.slice(0, this.cursor + 1);
      this.slots.push({ state, hash });
      this.cursor = this.slots.length - 1;
      this.applyLocation();
    };
    window.history.replaceState = (state: unknown, _title: string, url?: string | URL | null) => {
      const hash = typeof url === 'string' ? url : url instanceof URL ? url.hash : window.location.hash;
      this.slots[this.cursor] = { state, hash };
      this.applyLocation();
    };
    window.history.go = (delta = 0) => {
      if (delta === 0) return;
      const target = this.cursor + delta;
      if (target < 0 || target >= this.slots.length) return;
      this.cursor = target;
      this.applyLocation();
      const current = this.slots[this.cursor];
      window.dispatchEvent(new PopStateEvent('popstate', { state: current?.state ?? null }));
    };
    window.history.back = () => window.history.go(-1);
    window.history.forward = () => window.history.go(1);
  }

  snapshot(): { hashes: string[]; overlays: (string | null)[]; cursor: number } {
    return {
      hashes: this.slots.map((s) => s.hash),
      overlays: this.slots.map((s) => readSsbHistoryState(s.state)?.ssbOverlay ?? null),
      cursor: this.cursor,
    };
  }

  restore(): void {
    window.history.pushState = this.origPushState;
    window.history.replaceState = this.origReplaceState;
    window.history.go = this.origGo;
    window.history.back = this.origBack;
    window.history.forward = this.origForward;
  }
}

const tripInr: Trip = {
  id: 'trip-a',
  name: 'Goa Trip',
  description: null,
  startDate: '2026-12-01',
  endDate: '2026-12-05',
  currencyCode: 'INR',
  currencyExponent: 2,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  archivedAt: null,
};

const friend1: Friend = {
  id: 'friend-1',
  displayName: 'Arun',
  paymentHandle: null,
  archivedAt: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const friend2: Friend = {
  id: 'friend-2',
  displayName: 'Maya',
  paymentHandle: null,
  archivedAt: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const categoryFood: Category = {
  id: 'cat-food',
  name: 'Food',
  iconKey: 'utensils',
  sortOrder: 0,
  isDefault: true,
};

const categoryTravel: Category = {
  id: 'cat-travel',
  name: 'Travel',
  iconKey: 'car',
  sortOrder: 1,
  isDefault: true,
};

const editExpense: Expense = {
  id: 'exp-1',
  tripId: 'trip-a',
  description: 'Beach Dinner',
  totalAmountMinor: 125000,
  currencyCode: 'INR',
  payerFriendId: 'friend-1',
  expenseDate: '2026-12-01',
  splitMethod: 'EQUAL',
  paymentMode: null,
  categoryId: 'cat-food',
  notes: 'Original note',
  deletedAt: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const editParticipants: readonly ExpenseParticipant[] = [
  { id: 'ep-1', expenseId: 'exp-1', friendId: 'friend-1', shareAmountMinor: 62500 },
  { id: 'ep-2', expenseId: 'exp-1', friendId: 'friend-2', shareAmountMinor: 62500 },
];

function GuardedFormHarness({
  mode = 'create',
  onSubmit = vi.fn(async () => undefined),
}: {
  readonly mode?: 'create' | 'edit';
  readonly onSubmit?: (input: unknown) => Promise<void>;
}): ReactNode {
  const [dirty, setDirty] = useState(false);
  const guard = useUnsavedChangesGuard(dirty);
  return (
    <div>
      <ExpenseForm
        mode={mode}
        trip={tripInr}
        tripFriends={[friend1, friend2]}
        categories={[categoryFood, categoryTravel]}
        initialExpense={mode === 'edit' ? editExpense : undefined}
        initialParticipants={mode === 'edit' ? editParticipants : []}
        onDirtyChange={setDirty}
        onSubmit={onSubmit}
        onCancel={() => guard.requestNavigation(() => undefined)}
      />
      <ConfirmDialog
        open={guard.confirmOpen}
        title="Discard unsaved changes?"
        description="Unsaved edits will be lost."
        confirmLabel="Discard"
        cancelLabel="Keep Editing"
        onConfirm={guard.confirmDiscard}
        onCancel={guard.keepEditing}
      />
    </div>
  );
}

describe('Stage 2 — AmountCalculatorModal & ExpenseForm integration', () => {
  let sim: SimulatedHistory;

  beforeEach(() => {
    sim = new SimulatedHistory('#/expenses/trip/trip-a', null);
    ensureInitialHistoryState('#/expenses/trip/trip-a');
    navigatePush('#/expenses/trip/trip-a/new');
  });

  afterEach(() => {
    sim.restore();
    vi.restoreAllMocks();
  });

  it('pre-seeds valid current amount in Edit Expense, computes keypad operations, and applies only amount', async () => {
    const onSubmit = vi.fn(async () => undefined);
    render(<GuardedFormHarness mode="edit" onSubmit={onSubmit} />);

    fireEvent.click(screen.getByRole('button', { name: 'Open calculator' }));
    const dialog = screen.getByRole('dialog', { name: 'Amount Calculator' });
    expect(within(dialog).getByTestId('calculator-expression')).toHaveTextContent('1250.00');

    // Add 250 using keypad: 1250.00 + 250 = 1500
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    fireEvent.click(within(dialog).getByRole('button', { name: '2' }));
    fireEvent.click(within(dialog).getByRole('button', { name: '5' }));
    fireEvent.click(within(dialog).getByRole('button', { name: '0' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Equals' }));

    expect(within(dialog).getByTestId('calculator-expression')).toHaveTextContent('1500');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Use Result' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(screen.getByLabelText('Amount (INR)')).toHaveValue('1500.00');
    expect(screen.getByLabelText('Amount (INR)')).toHaveFocus();
    expect(screen.getByLabelText('Description')).toHaveValue('Beach Dinner');
    expect(screen.getByLabelText('Notes (optional)')).toHaveValue('Original note');
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('supports keyboard input, Clear, Backspace, and Enter never submits the parent form', async () => {
    const onSubmit = vi.fn(async () => undefined);
    render(<GuardedFormHarness mode="create" onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Dinner' } });
    fireEvent.click(screen.getByRole('button', { name: 'Open calculator' }));
    const dialog = screen.getByRole('dialog', { name: 'Amount Calculator' });

    fireEvent.keyDown(window, { key: '1' });
    fireEvent.keyDown(window, { key: '2' });
    fireEvent.keyDown(window, { key: '9' });
    fireEvent.keyDown(window, { key: 'Backspace' });
    fireEvent.keyDown(window, { key: '5' });
    fireEvent.keyDown(window, { key: '0' });
    fireEvent.keyDown(window, { key: '+' });
    fireEvent.keyDown(window, { key: '8' });
    fireEvent.keyDown(window, { key: '5' });
    fireEvent.keyDown(window, { key: '0' });
    fireEvent.keyDown(window, { key: 'Enter' });

    expect(within(dialog).getByTestId('calculator-expression')).toHaveTextContent('2100');
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: 'c' });
    expect(within(dialog).getByTestId('calculator-expression')).toHaveTextContent('0');
    expect(within(dialog).getByRole('button', { name: 'Use Result' })).toBeDisabled();
  });

  it('shows rounded half-up preview badge before tapping Use Result and preserves expression', async () => {
    render(<GuardedFormHarness mode="create" />);

    fireEvent.click(screen.getByRole('button', { name: 'Open calculator' }));
    const dialog = screen.getByRole('dialog', { name: 'Amount Calculator' });

    fireEvent.keyDown(window, { key: '1' });
    fireEvent.keyDown(window, { key: '0' });
    fireEvent.keyDown(window, { key: '0' });
    fireEvent.keyDown(window, { key: '/' });
    fireEvent.keyDown(window, { key: '3' });
    fireEvent.keyDown(window, { key: 'Enter' });

    const badge = within(dialog).getByTestId('calculator-rounding-badge');
    expect(badge).toHaveTextContent('Exact: 33.333333…');
    expect(badge).toHaveTextContent('Rounded half-up to ₹33.33');
    expect(within(dialog).getByTestId('calculator-expression')).toHaveTextContent('100÷3');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Use Result' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(screen.getByLabelText('Amount (INR)')).toHaveValue('33.33');
  });

  it('disables Use Result on division by zero and leaves form amount unchanged', () => {
    render(<GuardedFormHarness mode="create" />);
    const amountInput = screen.getByLabelText('Amount (INR)');
    fireEvent.change(amountInput, { target: { value: '450.00' } });

    fireEvent.click(screen.getByRole('button', { name: 'Open calculator' }));
    const dialog = screen.getByRole('dialog', { name: 'Amount Calculator' });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Clear' }));
    fireEvent.keyDown(window, { key: '5' });
    fireEvent.keyDown(window, { key: '0' });
    fireEvent.keyDown(window, { key: '/' });
    fireEvent.keyDown(window, { key: '0' });

    expect(within(dialog).getByText('Cannot divide by zero.')).toBeVisible();
    expect(within(dialog).getByRole('button', { name: 'Use Result' })).toBeDisabled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(amountInput).toHaveValue('450.00');
  });

  it('Cancel, backdrop, and Escape preserve every ExpenseForm field without opening Discard dialog', async () => {
    render(<GuardedFormHarness mode="create" />);

    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Road Trip Snacks' } });
    fireEvent.change(screen.getByLabelText('Amount (INR)'), { target: { value: '300.00' } });
    fireEvent.change(screen.getByLabelText(/expense date/i), { target: { value: '2026-12-03' } });
    fireEvent.change(screen.getByLabelText('Paid by'), { target: { value: 'friend-2' } });
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'cat-travel' } });
    fireEvent.click(screen.getByRole('button', { name: 'Custom Amounts' }));
    fireEvent.change(screen.getByLabelText('Custom share for Arun'), { target: { value: '120.00' } });
    fireEvent.change(screen.getByLabelText('Custom share for Maya'), { target: { value: '180.00' } });
    fireEvent.change(screen.getByLabelText('Notes (optional)'), { target: { value: 'Highway stop' } });

    // 1. Escape closes only Calculator.
    fireEvent.click(screen.getByRole('button', { name: 'Open calculator' }));
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(screen.queryByRole('alertdialog')).toBeNull();

    // 2. Backdrop click closes only Calculator.
    fireEvent.click(screen.getByRole('button', { name: 'Open calculator' }));
    fireEvent.click(screen.getByRole('presentation'));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    // All fields intact.
    expect(screen.getByLabelText('Description')).toHaveValue('Road Trip Snacks');
    expect(screen.getByLabelText('Amount (INR)')).toHaveValue('300.00');
    expect(screen.getByLabelText(/expense date/i)).toHaveValue('2026-12-03');
    expect(screen.getByLabelText('Paid by')).toHaveValue('friend-2');
    expect(screen.getByLabelText('Category')).toHaveValue('cat-travel');
    expect(screen.getByLabelText('Custom share for Arun')).toHaveValue('120.00');
    expect(screen.getByLabelText('Custom share for Maya')).toHaveValue('180.00');
    expect(screen.getByLabelText('Notes (optional)')).toHaveValue('Highway stop');
  });

  it('First browser Back closes ONLY Calculator; second Back invokes the Stage 1 dirty-form guard', async () => {
    render(<GuardedFormHarness mode="create" />);

    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Taxi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Open calculator' }));

    expect(screen.getByRole('dialog', { name: 'Amount Calculator' })).toBeVisible();
    expect(sim.snapshot().overlays).toEqual([null, null, 'expense-amount-calculator']);
    expect(sim.snapshot().hashes).toEqual([
      '#/expenses/trip/trip-a',
      '#/expenses/trip/trip-a/new',
      '#/expenses/trip/trip-a/new',
    ]);

    // First Back closes ONLY calculator overlay; dirty guard must NOT fire.
    act(() => {
      window.history.back();
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByLabelText('Description')).toHaveValue('Taxi');
    expect(screen.getByLabelText('Amount (INR)')).toHaveFocus();

    // Second Back leaves dirty route -> Stage 1 Discard dialog opens.
    act(() => {
      window.history.back();
    });
    expect(screen.getByRole('alertdialog')).toBeVisible();
    expect(screen.getByLabelText('Description')).toHaveValue('Taxi');
  });
});

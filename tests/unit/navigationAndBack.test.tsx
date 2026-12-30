import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../../src/app/AppShell';
import {
  ensureInitialHistoryState,
  navigateBackOrFallback,
  navigatePush,
  navigateReplace,
  readSsbHistoryState,
  subscribeNavigation,
  useOverlayBackState,
  useUnsavedChangesGuard,
  type SsbHistoryState,
} from '../../src/app/navigation';
import { resolveHashRoute } from '../../src/app/routes';
import type { Category, Expense, ExpenseParticipant, Friend, Trip } from '../../src/domain/entities/types';
import type {
  CategoryRepository,
  DatabaseHealthSnapshot,
  ExpenseRepository,
  ExpenseWithParticipants,
  FriendRepository,
  SettlementRepository,
  TripRepository,
} from '../../src/data/repositories/interfaces';
import { BalancesView } from '../../src/features/balances/BalancesView';
import { ExpensesView } from '../../src/features/expenses/ExpensesView';
import { ReportsView } from '../../src/features/reports/ReportsView';
import { SettlementsView } from '../../src/features/settlements/SettlementsView';
import { ConfirmDialog } from '../../src/features/shared/ConfirmDialog';

interface Slot {
  state: unknown;
  hash: string;
}

/**
 * Deterministic browser-history simulator mirroring real multi-slot history traversal
 * (pushState truncates forward slots, replaceState mutates in place, go/back moves cursor
 * and dispatches PopStateEvent with the destination slot's state and hash).
 */
class SimulatedHistory {
  slots: Slot[] = [];
  cursor = 0;
  asyncPopState = false;
  private pendingPopStates: Array<() => void> = [];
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
      // Truncate forward entries just like a real browser pushState.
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
      if (target < 0 || target >= this.slots.length) {
        return;
      }
      const runPop = (): void => {
        this.cursor = target;
        this.applyLocation();
        const current = this.slots[this.cursor];
        window.dispatchEvent(new PopStateEvent('popstate', { state: current?.state ?? null }));
      };
      if (this.asyncPopState) {
        this.pendingPopStates.push(runPop);
        return;
      }
      runPop();
    };

    window.history.back = () => {
      window.history.go(-1);
    };

    window.history.forward = () => {
      window.history.go(1);
    };
  }

  flushNextPopState(): boolean {
    const next = this.pendingPopStates.shift();
    if (!next) return false;
    next();
    return true;
  }

  flushAllPopStates(): number {
    let count = 0;
    while (this.flushNextPopState()) {
      count += 1;
    }
    return count;
  }

  pendingPopCount(): number {
    return this.pendingPopStates.length;
  }

  simulateExternalHash(targetHash: string): void {
    this.slots = this.slots.slice(0, this.cursor + 1);
    this.slots.push({ state: null, hash: targetHash });
    this.cursor = this.slots.length - 1;
    this.applyLocation();
    window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
  }

  snapshot(): { hashes: string[]; entryIds: (string | null)[]; cursor: number } {
    return {
      hashes: this.slots.map((s) => s.hash),
      entryIds: this.slots.map((s) => readSsbHistoryState(s.state)?.ssbEntryId ?? null),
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

const mockHealth: DatabaseHealthSnapshot = {
  databaseName: 'smart-split-bills-db',
  schemaVersion: 3,
  counts: {
    trips: 2,
    friends: 2,
    tripFriends: 4,
    categories: 8,
    expenses: 1,
    expenseParticipants: 2,
    settlements: 0,
    cashPoolContributions: 0,
    expenseFundingAllocations: 0,
  },
};

const tripA: Trip = {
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

const tripB: Trip = {
  id: 'trip-b',
  name: 'Ooty Trip',
  description: null,
  startDate: '2026-12-10',
  endDate: '2026-12-12',
  currencyCode: 'INR',
  currencyExponent: 2,
  createdAt: '2026-12-10T00:00:00.000Z',
  updatedAt: '2026-12-10T00:00:00.000Z',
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

const sampleExpense: Expense = {
  id: 'exp-1',
  tripId: 'trip-a',
  description: 'Beach Dinner',
  totalAmountMinor: 100000,
  currencyCode: 'INR',
  payerFriendId: 'friend-1',
  expenseDate: '2026-12-01',
  splitMethod: 'EQUAL',
  paymentMode: null,
  categoryId: 'cat-food',
  notes: null,
  deletedAt: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const sampleParticipants: readonly ExpenseParticipant[] = [
  { id: 'ep-1', expenseId: 'exp-1', friendId: 'friend-1', shareAmountMinor: 50000 },
  { id: 'ep-2', expenseId: 'exp-1', friendId: 'friend-2', shareAmountMinor: 50000 },
];

const sampleRecord: ExpenseWithParticipants = {
  expense: sampleExpense,
  participants: sampleParticipants,
};

function makeRepositories() {
  const tripRepository: TripRepository = {
    listAll: vi.fn(async () => [tripA, tripB]),
    getById: vi.fn(async (id: string) => [tripA, tripB].find((t) => t.id === id)),
    create: vi.fn(),
    update: vi.fn(),
    hasLedgerHistory: vi.fn(async () => true),
  };
  const friendRepository: FriendRepository = {
    getById: vi.fn(async (id: string) => [friend1, friend2].find((f) => f.id === id)),
    listAll: vi.fn(async () => [friend1, friend2]),
    listByTrip: vi.fn(async (tripId: string) => [
      {
        friend: friend1,
        link: {
          id: `tf-${tripId}-1`,
          tripId,
          friendId: friend1.id,
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-01T00:00:00.000Z',
          archivedAt: null,
        },
      },
      {
        friend: friend2,
        link: {
          id: `tf-${tripId}-2`,
          tripId,
          friendId: friend2.id,
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-01T00:00:00.000Z',
          archivedAt: null,
        },
      },
    ]),
    listTripsForFriend: vi.fn(async () => [tripA, tripB]),
    listAllTripLinks: vi.fn(async () => []),
    create: vi.fn(),
    update: vi.fn(),
    archive: vi.fn(),
    restore: vi.fn(),
    addToTrip: vi.fn(),
    createAndAddToTrip: vi.fn(),
  };
  const categoryRepository: CategoryRepository = {
    listAll: vi.fn(async () => [categoryFood]),
    getById: vi.fn(async (id: string) => (id === categoryFood.id ? categoryFood : undefined)),
  };
  const expenseRepository: ExpenseRepository = {
    listByTrip: vi.fn(async (tripId: string) => (tripId === 'trip-a' ? [sampleExpense] : [])),
    listByTripWithParticipants: vi.fn(async (tripId: string) =>
      tripId === 'trip-a' ? [sampleRecord] : [],
    ),
    getWithParticipants: vi.fn(async (id: string) => (id === 'exp-1' ? sampleRecord : undefined)),
    create: vi.fn(async (input) => ({
      expense: {
        ...sampleExpense,
        id: 'exp-new',
        description: input.description,
        totalAmountMinor: input.totalAmountMinor,
      },
      participants: sampleParticipants,
    })),
    update: vi.fn(async (id, input) => ({
      expense: {
        ...sampleExpense,
        id,
        description: input.description,
        totalAmountMinor: input.totalAmountMinor,
      },
      participants: sampleParticipants,
    })),
    softDelete: vi.fn(async () => ({ ...sampleExpense, deletedAt: '2026-12-02T00:00:00.000Z' })),
    restore: vi.fn(async () => sampleExpense),
    saveAtomic: vi.fn(async () => undefined),
  };
  const settlementRepository: SettlementRepository = {
    getById: vi.fn(async () => undefined),
    listByTrip: vi.fn(async () => []),
    findDuplicates: vi.fn(async () => []),
    create: vi.fn(),
    softDelete: vi.fn(),
    restore: vi.fn(),
    save: vi.fn(async () => undefined),
  };
  return {
    tripRepository,
    friendRepository,
    categoryRepository,
    expenseRepository,
    settlementRepository,
  };
}

function DirtyGuardHarness({
  withOverlay = false,
  onLeaveAction,
  exposeGuard,
}: {
  readonly withOverlay?: boolean;
  readonly onLeaveAction?: () => void;
  readonly exposeGuard?: (api: ReturnType<typeof useUnsavedChangesGuard>) => void;
}): ReactNode {
  const [draft, setDraft] = useState('');
  const guard = useUnsavedChangesGuard(draft.length > 0);
  exposeGuard?.(guard);
  const overlay1 = useOverlayBackState('ov-1');
  const overlay2 = useOverlayBackState('ov-2');

  return (
    <div>
      <input
        aria-label="Draft text"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
      />
      {withOverlay && (
        <>
          <button type="button" onClick={overlay1.open}>
            Open Overlay 1
          </button>
          <button type="button" onClick={overlay2.open}>
            Open Overlay 2
          </button>
          {overlay1.isOpen && <div data-testid="overlay-1">Overlay 1 Open</div>}
          {overlay2.isOpen && <div data-testid="overlay-2">Overlay 2 Open</div>}
        </>
      )}
      <button
        type="button"
        onClick={() => guard.requestNavigation(onLeaveAction ?? (() => navigateReplace('#/trips')))}
      >
        Leave via UI
      </button>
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

describe('Stage 1 — Revision 3.1 Back Navigation & Unsaved-Form Protection', () => {
  let sim: SimulatedHistory;

  beforeEach(() => {
    sim = new SimulatedHistory('#/trips', null);
    ensureInitialHistoryState('#/trips');
  });

  afterEach(() => {
    sim.restore();
    vi.restoreAllMocks();
  });

  it('resolves new expense create/edit routes cleanly without falling through to detail or 404', () => {
    expect(resolveHashRoute('#/expenses/trip/trip-a/new')).toMatchObject({
      kind: 'matched',
      route: { key: 'expenses' },
      expensesSubView: { kind: 'expense_create', tripId: 'trip-a' },
    });
    expect(resolveHashRoute('#/expenses/trip/trip%201/new')).toMatchObject({
      kind: 'matched',
      route: { key: 'expenses' },
      expensesSubView: { kind: 'expense_create', tripId: 'trip 1' },
    });
    expect(resolveHashRoute('#/expenses/exp-1/edit')).toMatchObject({
      kind: 'matched',
      route: { key: 'expenses' },
      expensesSubView: { kind: 'expense_edit', expenseId: 'exp-1' },
    });
    expect(resolveHashRoute('#/expenses/exp-1')).toMatchObject({
      kind: 'matched',
      route: { key: 'expenses' },
      expensesSubView: { kind: 'expense_detail', expenseId: 'exp-1' },
    });
    expect(resolveHashRoute('#/expenses/trip//new')).toMatchObject({ kind: 'not_found' });
    expect(resolveHashRoute('#/expenses//edit')).toMatchObject({ kind: 'not_found' });
  });

  it('Example 1: clean form navigation pushes and pops deterministically with zero duplicates', () => {
    expect(navigatePush('#/expenses/trip/trip-a')).toBe(true);
    expect(navigatePush('#/expenses/trip/trip-a/new')).toBe(true);
    expect(sim.snapshot().hashes).toEqual([
      '#/trips',
      '#/expenses/trip/trip-a',
      '#/expenses/trip/trip-a/new',
    ]);
    expect(sim.snapshot().cursor).toBe(2);

    // Same-hash re-push is a strict no-op.
    expect(navigatePush('#/expenses/trip/trip-a/new')).toBe(false);
    expect(sim.snapshot().hashes).toHaveLength(3);

    navigateBackOrFallback('#/expenses/trip/trip-a');
    expect(sim.snapshot().hashes).toEqual([
      '#/trips',
      '#/expenses/trip/trip-a',
      '#/expenses/trip/trip-a/new',
    ]);
    expect(sim.snapshot().cursor).toBe(1);
    expect(window.location.hash).toBe('#/expenses/trip/trip-a');
  });

  it('Example 2: dirty form + browser Back + Keep Editing preserves exact stack and typed state', () => {
    navigatePush('#/expenses/trip/trip-a');
    navigatePush('#/expenses/trip/trip-a/new');
    const before = sim.snapshot();

    render(<DirtyGuardHarness />);
    const input = screen.getByLabelText('Draft text');
    fireEvent.change(input, { target: { value: 'Dinner bill' } });

    act(() => {
      window.history.back();
    });

    expect(screen.getByRole('alertdialog')).toBeVisible();
    expect(sim.snapshot()).toEqual(before);

    fireEvent.click(screen.getByRole('button', { name: 'Keep Editing' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(input).toHaveValue('Dinner bill');
    expect(sim.snapshot()).toEqual(before);
  });

  it('Example 3: dirty form + browser Back + Discard produces identical stack with zero duplicate destination entries', () => {
    navigatePush('#/expenses/trip/trip-a');
    navigatePush('#/expenses/trip/trip-a/new');
    const initialSnap = sim.snapshot();

    const observed: string[] = [];
    const unsubscribe = subscribeNavigation((hash) => observed.push(hash));

    render(<DirtyGuardHarness />);
    fireEvent.change(screen.getByLabelText('Draft text'), { target: { value: 'Hotel' } });

    act(() => {
      window.history.back();
    });
    expect(screen.getByRole('alertdialog')).toBeVisible();
    expect(observed).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));

    const afterDiscard = sim.snapshot();
    expect(afterDiscard.hashes).toEqual(initialSnap.hashes);
    expect(afterDiscard.entryIds).toEqual(initialSnap.entryIds);
    expect(afterDiscard.cursor).toBe(1);
    expect(window.location.hash).toBe('#/expenses/trip/trip-a');
    expect(observed).toEqual(['#/expenses/trip/trip-a']);

    // Zero duplicate entries: Forward goes straight back to the form slot.
    act(() => {
      window.history.forward();
    });
    expect(sim.snapshot().cursor).toBe(2);
    expect(window.location.hash).toBe('#/expenses/trip/trip-a/new');

    unsubscribe();
  });

  it('Example 4: dirty form + repeated Back presses never loop or auto-discard', () => {
    navigatePush('#/expenses/trip/trip-a');
    navigatePush('#/expenses/trip/trip-a/new');
    const before = sim.snapshot();

    render(<DirtyGuardHarness />);
    fireEvent.change(screen.getByLabelText('Draft text'), { target: { value: 'Taxi' } });

    act(() => {
      window.history.back();
      window.history.back();
      window.history.back();
    });

    expect(screen.getByRole('alertdialog')).toBeVisible();
    expect(sim.snapshot()).toEqual(before);

    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(sim.snapshot().cursor).toBe(1);
    expect(window.location.hash).toBe('#/expenses/trip/trip-a');
  });

  it('Example 5: dirty form + Forward navigation supports both Keep Editing and Discard deterministically', () => {
    navigatePush('#/expenses/trip/trip-a/new');
    navigatePush('#/expenses/exp-1');
    act(() => {
      window.history.back();
    });
    expect(sim.snapshot().cursor).toBe(1);
    const snapAtForm = sim.snapshot();

    render(<DirtyGuardHarness />);
    fireEvent.change(screen.getByLabelText('Draft text'), { target: { value: 'Tickets' } });

    // Forward -> Keep Editing stays on form slot.
    act(() => {
      window.history.forward();
    });
    expect(screen.getByRole('alertdialog')).toBeVisible();
    expect(sim.snapshot()).toEqual(snapAtForm);
    fireEvent.click(screen.getByRole('button', { name: 'Keep Editing' }));
    expect(screen.getByLabelText('Draft text')).toHaveValue('Tickets');

    // Forward -> Discard lands cleanly on slot 2.
    act(() => {
      window.history.forward();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(sim.snapshot().hashes).toEqual(snapAtForm.hashes);
    expect(sim.snapshot().entryIds).toEqual(snapAtForm.entryIds);
    expect(sim.snapshot().cursor).toBe(2);
    expect(window.location.hash).toBe('#/expenses/exp-1');
  });

  it('Example 6: same-hash stacked overlays above dirty form dismiss LIFO before triggering Discard dialog', () => {
    navigatePush('#/expenses/trip/trip-a');
    navigatePush('#/expenses/trip/trip-a/new');

    render(<DirtyGuardHarness withOverlay />);
    fireEvent.change(screen.getByLabelText('Draft text'), { target: { value: 'Snacks' } });

    fireEvent.click(screen.getByRole('button', { name: 'Open Overlay 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open Overlay 2' }));
    expect(screen.getByTestId('overlay-1')).toBeVisible();
    expect(screen.getByTestId('overlay-2')).toBeVisible();

    // First Back closes ONLY Overlay 2; no Discard dialog.
    act(() => {
      window.history.back();
    });
    expect(screen.queryByTestId('overlay-2')).toBeNull();
    expect(screen.getByTestId('overlay-1')).toBeVisible();
    expect(screen.queryByRole('alertdialog')).toBeNull();

    // Second Back closes ONLY Overlay 1; no Discard dialog.
    act(() => {
      window.history.back();
    });
    expect(screen.queryByTestId('overlay-1')).toBeNull();
    expect(screen.queryByRole('alertdialog')).toBeNull();

    // Third Back leaves the dirty route -> now Discard dialog opens.
    act(() => {
      window.history.back();
    });
    expect(screen.getByRole('alertdialog')).toBeVisible();
    expect(screen.getByLabelText('Draft text')).toHaveValue('Snacks');
  });

  it('handles untracked external history entries safely without loops', () => {
    navigatePush('#/expenses/trip/trip-a/new');
    render(<DirtyGuardHarness />);
    fireEvent.change(screen.getByLabelText('Draft text'), { target: { value: 'External test' } });

    act(() => {
      sim.simulateExternalHash('#/outside');
    });
    expect(screen.getByRole('alertdialog')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(window.location.hash).toBe('#/outside');
    expect(readSsbHistoryState()?.ssbHash).toBe('#/outside');
  });

  it('attaches beforeunload strictly while dirty and removes it when clean or unmounted', () => {
    const addSpy = vi.spyOn(window, 'addEventListener');
    const removeSpy = vi.spyOn(window, 'removeEventListener');

    const { unmount } = render(<DirtyGuardHarness />);
    expect(addSpy.mock.calls.filter(([type]) => type === 'beforeunload')).toHaveLength(0);

    const input = screen.getByLabelText('Draft text');
    fireEvent.change(input, { target: { value: 'A' } });
    expect(addSpy.mock.calls.filter(([type]) => type === 'beforeunload')).toHaveLength(1);

    fireEvent.change(input, { target: { value: '' } });
    expect(removeSpy.mock.calls.filter(([type]) => type === 'beforeunload')).toHaveLength(1);

    fireEvent.change(input, { target: { value: 'B' } });
    unmount();
    expect(removeSpy.mock.calls.filter(([type]) => type === 'beforeunload').length).toBeGreaterThanOrEqual(2);
  });

  it('deep-link fallback replaces cleanly at ssbIndex 0 and root #/trips has zero Back trap', () => {
    sim.restore();
    sim = new SimulatedHistory('#/expenses/trip/trip-a/new', null);
    ensureInitialHistoryState('#/expenses/trip/trip-a/new');

    expect(readSsbHistoryState()?.ssbIndex).toBe(0);
    navigateBackOrFallback('#/expenses/trip/trip-a');
    expect(sim.snapshot().hashes).toEqual(['#/expenses/trip/trip-a']);
    expect(sim.snapshot().cursor).toBe(0);

    // Root Back does not re-push #/trips.
    sim.restore();
    sim = new SimulatedHistory('#/trips', null);
    const rootState: SsbHistoryState = ensureInitialHistoryState('#/trips');
    expect(rootState.ssbIndex).toBe(0);
    const pushSpy = vi.spyOn(window.history, 'pushState');
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    });
    expect(pushSpy).not.toHaveBeenCalled();
  });

  it('uses replace navigation for AppShell tabs and makes re-selecting the active tab a no-op', async () => {
    const repos = makeRepositories();
    render(
      <AppShell
        loadHealthSnapshot={async () => mockHealth}
        initialHash="#/trips"
        {...repos}
      />,
    );
    await screen.findByText('Local Database Status');

    const startLen = sim.snapshot().hashes.length;
    expect(startLen).toBe(1);

    // Re-selecting Trips is a no-op.
    fireEvent.click(screen.getAllByRole('button', { name: /trips/i })[0]!);
    expect(sim.snapshot().hashes).toHaveLength(1);

    // Switching tabs replaces rather than pushing.
    fireEvent.click(screen.getAllByRole('button', { name: /expenses/i })[0]!);
    await screen.findByLabelText(/trip ledger/i);
    expect(sim.snapshot().hashes).toHaveLength(1);
    expect(window.location.hash).toBe('#/expenses');

    fireEvent.click(screen.getAllByRole('button', { name: /balances/i })[0]!);
    await screen.findByRole('heading', { name: /balances/i });
    expect(sim.snapshot().hashes).toHaveLength(1);
    expect(window.location.hash).toBe('#/balances');
  });

  it('route-driven Add Expense and Edit Expense navigate via URL and save without Discard prompt', async () => {
    const repos = makeRepositories();
    sim.restore();
    sim = new SimulatedHistory('#/expenses/trip/trip-a', null);
    ensureInitialHistoryState('#/expenses/trip/trip-a');

    render(
      <AppShell
        loadHealthSnapshot={async () => mockHealth}
        initialHash="#/expenses/trip/trip-a"
        {...repos}
      />,
    );

    const addBtn = await screen.findByRole('button', { name: /add expense/i });
    fireEvent.click(addBtn);

    await screen.findByRole('heading', { name: 'Add Expense' });
    expect(window.location.hash).toBe('#/expenses/trip/trip-a/new');

    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Coffee' } });
    fireEvent.change(screen.getByLabelText(/amount/i), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Expense' }));

    await waitFor(() => {
      expect(repos.expenseRepository.create).toHaveBeenCalledTimes(1);
      expect(window.location.hash).toBe('#/expenses/trip/trip-a');
    });
    expect(screen.queryByRole('alertdialog')).toBeNull();

    // Open expense detail -> Edit Expense navigates to /edit.
    const expenseRow = await screen.findByText('Beach Dinner');
    fireEvent.click(expenseRow);
    await waitFor(() => {
      expect(window.location.hash).toBe('#/expenses/exp-1');
    });
    fireEvent.click(await screen.findByRole('button', { name: /edit expense/i }));
    await screen.findByRole('heading', { name: 'Edit Expense' });
    expect(window.location.hash).toBe('#/expenses/exp-1/edit');
  });

  it('retryLazyRoute recovers reports explicitly without falling through to settlements', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const repos = makeRepositories();
    const reportsLoader = vi
      .fn()
      .mockRejectedValueOnce(new Error('Reports chunk failed'))
      .mockResolvedValueOnce({ default: () => <div>Recovered Reports Module</div> });
    const settlementsLoader = vi.fn(async () => ({
      default: () => <div>Wrong Settlements Module</div>,
    }));

    sim.restore();
    sim = new SimulatedHistory('#/reports', null);
    ensureInitialHistoryState('#/reports');

    render(
      <AppShell
        loadHealthSnapshot={async () => mockHealth}
        initialHash="#/reports"
        lazyLoaders={{ reports: reportsLoader, settlements: settlementsLoader }}
        {...repos}
      />,
    );

    const retryBtn = await screen.findByRole('button', { name: /retry/i });
    fireEvent.click(retryBtn);

    expect(await screen.findByText('Recovered Reports Module')).toBeVisible();
    expect(settlementsLoader).not.toHaveBeenCalled();
    expect(reportsLoader).toHaveBeenCalledTimes(2);
    consoleSpy.mockRestore();
  });

  it('guards ExpensesView, BalancesView, SettlementsView, and ReportsView against stale rapid trip-switch responses', async () => {
    const repos = makeRepositories();
    const resolvers = new Map<string, (val: readonly ExpenseWithParticipants[]) => void>();
    const controlledExpenseRepo: ExpenseRepository = {
      ...repos.expenseRepository,
      listByTripWithParticipants: vi.fn((tripId: string) => {
        return new Promise<readonly ExpenseWithParticipants[]>((resolve) => {
          resolvers.set(tripId, resolve);
        });
      }),
    };

    const navigateSpy = vi.fn();
    const replaceSpy = vi.fn();

    const { rerender, unmount: unmountExpenses } = render(
      <ExpensesView
        tripRepository={repos.tripRepository}
        friendRepository={repos.friendRepository}
        categoryRepository={repos.categoryRepository}
        expenseRepository={controlledExpenseRepo}
        subView={{ kind: 'trip', tripId: 'trip-a' }}
        onNavigateHash={navigateSpy}
        onReplaceHash={replaceSpy}
        onDataChanged={vi.fn()}
      />,
    );

    // Switch quickly to trip-b before trip-a resolves.
    rerender(
      <ExpensesView
        tripRepository={repos.tripRepository}
        friendRepository={repos.friendRepository}
        categoryRepository={repos.categoryRepository}
        expenseRepository={controlledExpenseRepo}
        subView={{ kind: 'trip', tripId: 'trip-b' }}
        onNavigateHash={navigateSpy}
        onReplaceHash={replaceSpy}
        onDataChanged={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(resolvers.has('trip-b')).toBe(true);
    });

    // Resolve trip-b first (empty list), THEN stale trip-a response (Beach Dinner).
    await act(async () => {
      resolvers.get('trip-b')?.([]);
    });
    await act(async () => {
      resolvers.get('trip-a')?.([sampleRecord]);
    });

    expect(await screen.findByText(/no expenses recorded yet/i)).toBeVisible();
    expect(screen.queryByText('Beach Dinner')).toBeNull();
    unmountExpenses();

    // Verify trip-dropdown switching in Balances/Settlements/Reports uses onReplaceHash.
    const balancesReplace = vi.fn();
    const { unmount: unmountBalances } = render(
      <BalancesView
        tripRepository={repos.tripRepository}
        friendRepository={repos.friendRepository}
        expenseRepository={repos.expenseRepository}
        subView={{ kind: 'trip', tripId: 'trip-a' }}
        onNavigateHash={vi.fn()}
        onReplaceHash={balancesReplace}
      />,
    );
    const balancesSelect = await screen.findByRole('combobox');
    fireEvent.change(balancesSelect, { target: { value: 'trip-b' } });
    expect(balancesReplace).toHaveBeenCalledWith('#/balances/trip/trip-b');
    unmountBalances();

    const settleReplace = vi.fn();
    const { unmount: unmountSettlements } = render(
      <SettlementsView
        tripRepository={repos.tripRepository}
        friendRepository={repos.friendRepository}
        expenseRepository={repos.expenseRepository}
        settlementRepository={repos.settlementRepository}
        subView={{ kind: 'trip', tripId: 'trip-a' }}
        onNavigateHash={vi.fn()}
        onReplaceHash={settleReplace}
      />,
    );
    const settleSelect = (await screen.findAllByRole('combobox'))[0]!;
    fireEvent.change(settleSelect, { target: { value: 'trip-b' } });
    expect(settleReplace).toHaveBeenCalledWith('#/settlements/trip/trip-b');
    unmountSettlements();

    const reportsReplace = vi.fn();
    render(
      <ReportsView
        tripRepository={repos.tripRepository}
        friendRepository={repos.friendRepository}
        categoryRepository={repos.categoryRepository}
        expenseRepository={repos.expenseRepository}
        settlementRepository={repos.settlementRepository}
        subView={{ kind: 'trip', tripId: 'trip-a' }}
        onNavigateHash={vi.fn()}
        onReplaceHash={reportsReplace}
      />,
    );
    const reportSelect = await screen.findByRole('combobox');
    fireEvent.change(reportSelect, { target: { value: 'trip-b' } });
    expect(reportsReplace).toHaveBeenCalledWith('#/reports/trip/trip-b');
  });
});

describe('Stage 1.1 — A-4, A-5 Remediation & Lazy-Route Retry Coverage', () => {
  let sim: SimulatedHistory;

  beforeEach(() => {
    sim = new SimulatedHistory('#/trips', null);
    ensureInitialHistoryState('#/trips');
  });

  afterEach(() => {
    sim.restore();
    vi.restoreAllMocks();
  });

  function assertBeforeUnloadBlocked(): void {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  }

  it('A-4: same ssbIndex with different ssbEntryId and different hash restores in place without pushState or truncation', () => {
    navigatePush('#/expenses/trip/trip-a/new');
    navigatePush('#/expenses/exp-1');
    act(() => {
      window.history.back();
    });
    const snapBefore = sim.snapshot();
    expect(snapBefore.hashes).toEqual([
      '#/trips',
      '#/expenses/trip/trip-a/new',
      '#/expenses/exp-1',
    ]);
    expect(snapBefore.cursor).toBe(1);

    const pushSpy = vi.spyOn(window.history, 'pushState');
    const goSpy = vi.spyOn(window.history, 'go');

    render(<DirtyGuardHarness />);
    const input = screen.getByLabelText('Draft text');
    fireEvent.change(input, { target: { value: 'Foreign slot test' } });

    const foreignState: SsbHistoryState = {
      ssbEntryId: 'ssb-foreign',
      ssbIndex: 1,
      ssbHash: '#/expenses/exp-1',
      ssbOverlay: null,
    };

    // Keep Editing preserves draft, history stack, and forward entry without pushState or go(0).
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: foreignState }));
    });
    expect(screen.getByRole('alertdialog')).toBeVisible();
    expect(pushSpy).not.toHaveBeenCalled();
    expect(goSpy).not.toHaveBeenCalledWith(0);
    expect(sim.snapshot()).toEqual(snapBefore);

    fireEvent.click(screen.getByRole('button', { name: 'Keep Editing' }));
    expect(input).toHaveValue('Foreign slot test');
    expect(sim.snapshot()).toEqual(snapBefore);

    // Discard navigates to the intended destination in place without creating duplicates or calling pushState.
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: foreignState }));
    });
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));

    expect(pushSpy).not.toHaveBeenCalled();
    expect(window.location.hash).toBe('#/expenses/exp-1');
    expect(sim.snapshot().hashes).toHaveLength(3);
    expect(sim.snapshot().cursor).toBe(1);
    expect(sim.snapshot().hashes[2]).toBe('#/expenses/exp-1');
  });

  it('A-4: same ssbIndex with different ssbEntryId and same hash restores in place and keeps dirty guard armed after Discard', () => {
    navigatePush('#/expenses/trip/trip-a/new');
    navigatePush('#/expenses/exp-1');
    act(() => {
      window.history.back();
    });
    const snapBefore = sim.snapshot();
    const pushSpy = vi.spyOn(window.history, 'pushState');

    render(<DirtyGuardHarness />);
    const input = screen.getByLabelText('Draft text');
    fireEvent.change(input, { target: { value: 'Same hash foreign' } });

    const foreignSameHash: SsbHistoryState = {
      ssbEntryId: 'ssb-foreign-same',
      ssbIndex: 1,
      ssbHash: '#/expenses/trip/trip-a/new',
      ssbOverlay: null,
    };

    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: foreignSameHash }));
    });
    expect(screen.getByRole('alertdialog')).toBeVisible();
    expect(pushSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(pushSpy).not.toHaveBeenCalled();
    expect(window.location.hash).toBe('#/expenses/trip/trip-a/new');
    expect(sim.snapshot()).toEqual(snapBefore);

    // Guard and beforeunload remain active, including after a subsequent edit.
    assertBeforeUnloadBlocked();
    fireEvent.change(input, { target: { value: 'Same hash edited again' } });
    fireEvent.click(screen.getByRole('button', { name: 'Leave via UI' }));
    expect(screen.getByRole('alertdialog')).toBeVisible();
  });

  it('A-5: confirmDiscard() with no pending action does not disarm guard or beforeunload', () => {
    let guardApi: ReturnType<typeof useUnsavedChangesGuard> | undefined;
    render(<DirtyGuardHarness exposeGuard={(api) => { guardApi = api; }} />);
    const input = screen.getByLabelText('Draft text');
    fireEvent.change(input, { target: { value: 'Keep safe' } });

    act(() => {
      guardApi?.confirmDiscard();
    });

    assertBeforeUnloadBlocked();
    fireEvent.change(input, { target: { value: 'Keep safe edited' } });
    fireEvent.click(screen.getByRole('button', { name: 'Leave via UI' }));
    expect(screen.getByRole('alertdialog')).toBeVisible();
  });

  it('A-5: external same-hash Discard keeps dirty guard, beforeunload, and subsequent edits protected', () => {
    navigatePush('#/expenses/trip/trip-a/new');
    render(<DirtyGuardHarness />);
    const input = screen.getByLabelText('Draft text');
    fireEvent.change(input, { target: { value: 'External same' } });

    act(() => {
      sim.simulateExternalHash('#/expenses/trip/trip-a/new');
    });
    expect(screen.getByRole('alertdialog')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(window.location.hash).toBe('#/expenses/trip/trip-a/new');
    assertBeforeUnloadBlocked();

    fireEvent.change(input, { target: { value: 'External same updated' } });
    act(() => {
      window.history.back();
    });
    expect(screen.getByRole('alertdialog')).toBeVisible();
  });

  it('A-5: in-app same-hash no-op Discard re-arms guard, beforeunload, and subsequent edits', () => {
    navigatePush('#/expenses/trip/trip-a/new');
    render(
      <DirtyGuardHarness
        onLeaveAction={() => {
          navigateReplace('#/expenses/trip/trip-a/new');
        }}
      />,
    );
    const input = screen.getByLabelText('Draft text');
    fireEvent.change(input, { target: { value: 'No-op leave' } });

    fireEvent.click(screen.getByRole('button', { name: 'Leave via UI' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));

    expect(window.location.hash).toBe('#/expenses/trip/trip-a/new');
    assertBeforeUnloadBlocked();

    fireEvent.change(input, { target: { value: 'No-op leave v2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Leave via UI' }));
    expect(screen.getByRole('alertdialog')).toBeVisible();
  });

  it('A-5: in-app navigation action that throws re-arms guard and beforeunload', () => {
    navigatePush('#/expenses/trip/trip-a/new');
    let guardApi: ReturnType<typeof useUnsavedChangesGuard> | undefined;
    render(
      <DirtyGuardHarness
        exposeGuard={(api) => {
          guardApi = api;
        }}
        onLeaveAction={() => {
          throw new Error('Navigation boom');
        }}
      />,
    );
    const input = screen.getByLabelText('Draft text');
    fireEvent.change(input, { target: { value: 'Throw test' } });

    fireEvent.click(screen.getByRole('button', { name: 'Leave via UI' }));
    expect(screen.getByRole('alertdialog')).toBeVisible();

    expect(() => {
      act(() => {
        guardApi?.confirmDiscard();
      });
    }).toThrow('Navigation boom');

    assertBeforeUnloadBlocked();
    fireEvent.change(input, { target: { value: 'Throw test v2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Leave via UI' }));
    expect(screen.getByRole('alertdialog')).toBeVisible();
  });

  it('A-5: successful synchronous in-app navigation clears stale one-shot permission', () => {
    navigatePush('#/expenses/trip/trip-a/new');
    render(
      <DirtyGuardHarness
        onLeaveAction={() => {
          navigateReplace('#/balances');
        }}
      />,
    );
    const input = screen.getByLabelText('Draft text');
    fireEvent.change(input, { target: { value: 'Sync nav' } });

    fireEvent.click(screen.getByRole('button', { name: 'Leave via UI' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));

    expect(window.location.hash).toBe('#/balances');
    expect(sim.snapshot().hashes).toEqual(['#/trips', '#/balances']);
    assertBeforeUnloadBlocked();

    fireEvent.change(input, { target: { value: 'Sync nav v2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Leave via UI' }));
    expect(screen.getByRole('alertdialog')).toBeVisible();
  });

  it('A-5: asynchronous history.back() Discard permits its single expected popstate without double prompt', () => {
    navigatePush('#/expenses/trip/trip-a');
    navigatePush('#/expenses/trip/trip-a/new');
    sim.asyncPopState = true;

    const observed: string[] = [];
    const unsubscribe = subscribeNavigation((hash) => observed.push(hash));

    render(
      <DirtyGuardHarness
        onLeaveAction={() => {
          navigateBackOrFallback('#/expenses/trip/trip-a');
        }}
      />,
    );
    fireEvent.change(screen.getByLabelText('Draft text'), { target: { value: 'Async back' } });

    fireEvent.click(screen.getByRole('button', { name: 'Leave via UI' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));

    expect(sim.pendingPopCount()).toBe(1);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(observed).toEqual([]);

    // Async popstate arrives and is permitted ONCE without reopening Discard dialog.
    act(() => {
      expect(sim.flushNextPopState()).toBe(true);
    });
    expect(window.location.hash).toBe('#/expenses/trip/trip-a');
    expect(observed).toEqual(['#/expenses/trip/trip-a']);
    expect(screen.queryByRole('alertdialog')).toBeNull();

    // Permission is already consumed: a subsequent back pop is guarded again.
    act(() => {
      window.history.back();
      sim.flushAllPopStates();
    });
    expect(screen.getByRole('alertdialog')).toBeVisible();

    unsubscribe();
  });

  it('A-5: asynchronous history.go(-2) Discard permits only its expected destination index', () => {
    navigatePush('#/expenses/trip/trip-a');
    navigatePush('#/expenses/trip/trip-a/new');
    sim.asyncPopState = true;

    const observed: string[] = [];
    const unsubscribe = subscribeNavigation((hash) => observed.push(hash));

    render(
      <DirtyGuardHarness
        onLeaveAction={() => {
          window.history.go(-2);
        }}
      />,
    );
    fireEvent.change(screen.getByLabelText('Draft text'), { target: { value: 'Async go' } });

    fireEvent.click(screen.getByRole('button', { name: 'Leave via UI' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(sim.pendingPopCount()).toBe(1);

    act(() => {
      sim.flushNextPopState();
    });
    expect(window.location.hash).toBe('#/trips');
    expect(observed).toEqual(['#/trips']);
    expect(screen.queryByRole('alertdialog')).toBeNull();

    unsubscribe();
  });

  it('A-5: tracked Discard consumes permission only on the expected entry and blocks unrelated popstate', () => {
    navigatePush('#/expenses/trip/trip-a');
    navigatePush('#/expenses/trip/trip-a/new');
    const observed: string[] = [];
    const unsubscribe = subscribeNavigation((hash) => observed.push(hash));

    render(<DirtyGuardHarness />);
    fireEvent.change(screen.getByLabelText('Draft text'), { target: { value: 'Unrelated pop' } });

    // Trigger tracked Back -> restore -> open Discard dialog.
    act(() => {
      window.history.back();
    });
    expect(screen.getByRole('alertdialog')).toBeVisible();

    // Enable async mode so Discard queues history.go(-1) without firing yet.
    sim.asyncPopState = true;
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(sim.pendingPopCount()).toBe(1);

    // An unrelated popstate arrives before the queued expected popstate: MUST be blocked.
    const unrelatedState: SsbHistoryState = {
      ssbEntryId: 'ssb-unrelated',
      ssbIndex: 0,
      ssbHash: '#/trips',
      ssbOverlay: null,
    };
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: unrelatedState }));
    });
    expect(observed).toEqual([]);

    // Drain any queued restore hops; the unrelated entry did NOT bypass the guard.
    act(() => {
      sim.flushAllPopStates();
    });
    expect(observed).toEqual([]);
    expect(window.location.hash).toBe('#/expenses/trip/trip-a/new');
    expect(screen.getByRole('alertdialog')).toBeVisible();

    unsubscribe();
  });

  it('A-5: expected tracked Discard popstate consumes permission exactly once', () => {
    navigatePush('#/expenses/trip/trip-a');
    navigatePush('#/expenses/trip/trip-a/new');
    const observed: string[] = [];
    const unsubscribe = subscribeNavigation((hash) => observed.push(hash));

    render(<DirtyGuardHarness />);
    fireEvent.change(screen.getByLabelText('Draft text'), { target: { value: 'Once only' } });

    act(() => {
      window.history.back();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));

    expect(window.location.hash).toBe('#/expenses/trip/trip-a');
    expect(observed).toEqual(['#/expenses/trip/trip-a']);

    // Form still mounted (harness) and dirty: next popstate must be blocked again.
    act(() => {
      window.history.back();
    });
    expect(screen.getByRole('alertdialog')).toBeVisible();
    expect(observed).toEqual(['#/expenses/trip/trip-a']);

    unsubscribe();
  });

  it.each([
    { routeKey: 'backup' as const, initialHash: '#/backup', unrelatedKey: 'settlements' as const },
    { routeKey: 'balances' as const, initialHash: '#/balances', unrelatedKey: 'settlements' as const },
    { routeKey: 'expenses' as const, initialHash: '#/expenses', unrelatedKey: 'settlements' as const },
    { routeKey: 'reports' as const, initialHash: '#/reports', unrelatedKey: 'settlements' as const },
    { routeKey: 'settlements' as const, initialHash: '#/settlements', unrelatedKey: 'reports' as const },
    { routeKey: 'sharedTrip' as const, initialHash: '#/share/tok-123', unrelatedKey: 'settlements' as const },
  ])(
    'retryLazyRoute explicitly recovers $routeKey at $initialHash without calling $unrelatedKey',
    async ({ routeKey, initialHash, unrelatedKey }) => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const repos = makeRepositories();
      const backupService = {
        isWebLocksSupported: () => true,
        getRecoveryStatus: vi.fn(async () => ({ kind: 'ok' as const })),
        getCurrentCounts: vi.fn(async () => mockHealth.counts),
        exportBackup: vi.fn(),
        prepareImportFromFile: vi.fn(),
        executeRestore: vi.fn(),
        replayRecovery: vi.fn(),
        reloadApp: vi.fn(),
      };

      const targetLoader = vi
        .fn()
        .mockRejectedValueOnce(new Error(`${routeKey} chunk failed`))
        .mockResolvedValueOnce({ default: () => <div>Recovered {routeKey} Module</div> });
      const unrelatedLoader = vi.fn(async () => ({
        default: () => <div>Wrong {unrelatedKey} Module</div>,
      }));

      sim.restore();
      sim = new SimulatedHistory(initialHash, null);
      ensureInitialHistoryState(initialHash);

      render(
        <AppShell
          loadHealthSnapshot={async () => mockHealth}
          backupService={backupService}
          initialHash={initialHash}
          lazyLoaders={{
            [routeKey]: targetLoader,
            [unrelatedKey]: unrelatedLoader,
          }}
          {...repos}
        />,
      );

      const retryBtn = await screen.findByRole('button', { name: /retry/i });
      expect(targetLoader).toHaveBeenCalledTimes(1);
      expect(unrelatedLoader).not.toHaveBeenCalled();

      fireEvent.click(retryBtn);

      expect(await screen.findByText(`Recovered ${routeKey} Module`)).toBeVisible();
      expect(targetLoader).toHaveBeenCalledTimes(2);
      expect(unrelatedLoader).not.toHaveBeenCalled();
      consoleSpy.mockRestore();
    },
  );
});

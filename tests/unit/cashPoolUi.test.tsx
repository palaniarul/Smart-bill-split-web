import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AppShell } from '../../src/app/AppShell';
import { resolveHashRoute } from '../../src/app/routes';
import type { CashPoolContribution, Friend, Trip, TripFriend } from '../../src/domain/entities/types';
import { calculateTripCashPoolSummary } from '../../src/domain/cashPool/cashPoolEngine';
import type { DatabaseHealthSnapshot } from '../../src/data/repositories/interfaces';
import { CashPoolContributionForm } from '../../src/features/cashPool/CashPoolContributionForm';
import { CashPoolView } from '../../src/features/cashPool/CashPoolView';
import { TripDetailView } from '../../src/features/trips/TripDetailView';
import { TripForm } from '../../src/features/trips/TripForm';

const trip: Trip = {
  id: 'trip-goa',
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

const archivedTrip: Trip = {
  ...trip,
  id: 'trip-old',
  name: 'Old Trip',
  archivedAt: '2026-12-20T00:00:00.000Z',
};

const activeFriend: Friend = {
  id: 'f-arun',
  displayName: 'Arun',
  paymentHandle: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  archivedAt: null,
};

const archivedFriend: Friend = {
  ...activeFriend,
  id: 'f-old',
  displayName: 'Kiran',
  archivedAt: '2026-12-10T00:00:00.000Z',
};

const linkArchivedFriend: Friend = {
  ...activeFriend,
  id: 'f-link-arch',
  displayName: 'Meera',
};

const tripLinks: readonly { friend: Friend; link: TripFriend }[] = [
  {
    friend: activeFriend,
    link: {
      id: 'l1',
      tripId: trip.id,
      friendId: activeFriend.id,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      archivedAt: null,
    },
  },
  {
    friend: archivedFriend,
    link: {
      id: 'l2',
      tripId: trip.id,
      friendId: archivedFriend.id,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      archivedAt: null,
    },
  },
  {
    friend: linkArchivedFriend,
    link: {
      id: 'l3',
      tripId: trip.id,
      friendId: linkArchivedFriend.id,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-12T00:00:00.000Z',
      archivedAt: '2026-12-12T00:00:00.000Z',
    },
  },
];

const allFriendsMap = new Map<string, Friend>([
  [activeFriend.id, activeFriend],
  [archivedFriend.id, archivedFriend],
  [linkArchivedFriend.id, linkArchivedFriend],
]);

const activeContrib: CashPoolContribution = {
  id: 'c-1',
  tripId: trip.id,
  friendId: activeFriend.id,
  amountMinor: 50000,
  currencyCode: 'INR',
  contributionDate: '2026-12-02',
  paymentMethod: 'CASH',
  notes: 'Initial cash',
  createdAt: '2026-12-02T00:00:00.000Z',
  updatedAt: '2026-12-02T00:00:00.000Z',
  deletedAt: null,
};

const deletedContrib: CashPoolContribution = {
  ...activeContrib,
  id: 'c-2',
  amountMinor: 10000,
  notes: 'Cancelled deposit',
  deletedAt: '2026-12-03T00:00:00.000Z',
};

describe('Stage 5 Cash Pool routes, overview, contribution form, and S5-5 polish', () => {
  it('parses trip-scoped Cash Pool routes and rejects malformed or traversal paths', () => {
    expect(resolveHashRoute('#/trips/trip-goa/cash-pool')).toMatchObject({
      kind: 'matched',
      route: { key: 'trips' },
      subView: { kind: 'cash_pool', tripId: 'trip-goa' },
    });
    expect(resolveHashRoute('#/trips/trip-goa/cash-pool/new')).toMatchObject({
      kind: 'matched',
      route: { key: 'trips' },
      subView: { kind: 'cash_pool_create', tripId: 'trip-goa' },
    });
    expect(resolveHashRoute('#/trips/trip-goa/cash-pool/c-1/edit')).toMatchObject({
      kind: 'matched',
      route: { key: 'trips' },
      subView: { kind: 'cash_pool_edit', tripId: 'trip-goa', contributionId: 'c-1' },
    });
    expect(resolveHashRoute('#/trips/trip-goa/cash-pool/c-1/delete')).toMatchObject({
      kind: 'not_found',
    });
    expect(resolveHashRoute('#/trips/a%2Fb/cash-pool')).toMatchObject({
      kind: 'not_found',
    });
    expect(resolveHashRoute('#/trips//cash-pool')).toMatchObject({
      kind: 'not_found',
    });
  });

  it('shows Cash Pool summary card and updated copy in TripDetailView (S5-5)', () => {
    const onOpenCashPool = vi.fn();
    const summary = calculateTripCashPoolSummary({
      trip,
      contributions: [activeContrib],
      expenses: [],
      allocations: [],
    });

    render(
      <TripDetailView
        trip={trip}
        linkedFriends={[tripLinks[0]!]}
        allFriends={[activeFriend]}
        cashPoolSummary={summary}
        onOpenCashPool={onOpenCashPool}
        onBack={vi.fn()}
        onUpdateTrip={vi.fn(async () => undefined)}
        onAddExistingFriend={vi.fn(async () => undefined)}
        onCreateAndAddFriend={vi.fn(async () => undefined)}
        onUpdateFriend={vi.fn(async () => undefined)}
        onArchiveFriend={vi.fn(async () => undefined)}
        onRestoreFriend={vi.fn(async () => undefined)}
      />,
    );

    expect(screen.queryByText(/arrive in milestones m4/i)).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /cash pool/i })).toBeVisible();
    expect(screen.getAllByText(/500\.00/).length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByRole('button', { name: /manage cash pool/i }));
    expect(onOpenCashPool).toHaveBeenCalledWith(trip.id);
  });

  it('mentions Cash Pool contributions in TripForm currency-lock helper (S5-5)', () => {
    render(
      <TripForm
        mode="edit"
        initialTrip={trip}
        currencyLocked
        onSubmit={vi.fn(async () => undefined)}
        onCancel={vi.fn()}
      />,
    );

    expect(screen.getByText(/cash pool contributions/i)).toBeVisible();
  });

  it('displays Cash Pool KPI strip, Active/Deleted tabs, and soft-delete/restore dialogs', async () => {
    const onSoftDelete = vi.fn(async () => undefined);
    const onRestore = vi.fn(async () => undefined);
    const summary = calculateTripCashPoolSummary({
      trip,
      contributions: [activeContrib, deletedContrib],
      expenses: [{ id: 'e1', tripId: trip.id, currencyCode: 'INR', deletedAt: null }],
      allocations: [
        {
          id: 'a1',
          tripId: trip.id,
          expenseId: 'e1',
          sourceType: 'FRIEND_POOL',
          contributorFriendId: activeFriend.id,
          amountMinor: 20000,
          paymentMode: 'CASH',
          createdAt: '2026-12-02T00:00:00.000Z',
          updatedAt: '2026-12-02T00:00:00.000Z',
        },
      ],
    });

    render(
      <CashPoolView
        trip={trip}
        summary={summary}
        contributions={[activeContrib, deletedContrib]}
        allFriendsMap={allFriendsMap}
        eligibleContributorCount={1}
        onBack={vi.fn()}
        onAddContribution={vi.fn()}
        onEditContribution={vi.fn()}
        onSoftDeleteContribution={onSoftDelete}
        onRestoreContribution={onRestore}
      />,
    );

    expect(screen.getByText(/available = contributed − allocated/i)).toBeVisible();
    expect(screen.getAllByText(/500\.00/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/200\.00/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/300\.00/).length).toBeGreaterThanOrEqual(1);

    // Delete active contribution via confirmation dialog
    fireEvent.click(screen.getByRole('button', { name: /delete contribution/i }));
    fireEvent.click(screen.getByRole('button', { name: /^delete contribution$/i }));
    await waitFor(() => expect(onSoftDelete).toHaveBeenCalledWith('c-1'));

    // Switch to Deleted tab and restore
    fireEvent.click(screen.getByRole('button', { name: /deleted \(1\)/i }));
    expect(screen.getByText(/cancelled deposit/i)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /restore contribution/i }));
    fireEvent.click(screen.getByRole('button', { name: /^restore contribution$/i }));
    await waitFor(() => expect(onRestore).toHaveBeenCalledWith('c-2'));
  });

  it('enforces dual-archive eligibility on create and shows downward-edit preview on edit', async () => {
    const onDirtyChange = vi.fn();
    const onSubmitCreate = vi.fn(async () => undefined);

    const { rerender } = render(
      <CashPoolContributionForm
        mode="create"
        trip={trip}
        linkedFriends={tripLinks}
        allFriendsMap={allFriendsMap}
        onSubmitCreate={onSubmitCreate}
        onCancel={vi.fn()}
        onDirtyChange={onDirtyChange}
      />,
    );

    const select = screen.getByLabelText(/contributor/i) as HTMLSelectElement;
    const optionLabels = Array.from(select.options).map((opt) => opt.textContent);
    expect(optionLabels).toContain('Arun');
    expect(optionLabels).not.toContain('Kiran');
    expect(optionLabels).not.toContain('Meera');

    fireEvent.change(screen.getByLabelText(/amount/i), { target: { value: '250.00' } });
    await waitFor(() => expect(onDirtyChange).toHaveBeenCalledWith(true));
    fireEvent.click(screen.getByRole('button', { name: /save contribution/i }));
    await waitFor(() =>
      expect(onSubmitCreate).toHaveBeenCalledWith(
        expect.objectContaining({ friendId: activeFriend.id, amountMinor: 25000 }),
      ),
    );

    // Edit mode locks contributor and shows live downward-edit shortfall warning
    rerender(
      <CashPoolContributionForm
        mode="edit"
        trip={trip}
        linkedFriends={tripLinks}
        allFriendsMap={allFriendsMap}
        initialContribution={activeContrib}
        baseBalanceExcludingCurrent={{
          tripId: trip.id,
          friendId: activeFriend.id,
          currencyCode: 'INR',
          totalContributedMinor: 0,
          totalAllocatedMinor: 40000,
          availableMinor: -40000,
        }}
        onSubmitUpdate={vi.fn(async () => undefined)}
        onCancel={vi.fn()}
      />,
    );

    expect(screen.getByText(/locked on edit \(INR\)/i)).toBeVisible();
    fireEvent.change(screen.getByLabelText(/amount/i), { target: { value: '300.00' } });
    expect(screen.getByText(/exceeds active allocated spend/i)).toBeVisible();
  });

  it('explains archived-trip restriction on Cash Pool contribution create (S5-3)', () => {
    render(
      <CashPoolContributionForm
        mode="create"
        trip={archivedTrip}
        linkedFriends={[tripLinks[0]!]}
        allFriendsMap={allFriendsMap}
        onSubmitCreate={vi.fn(async () => undefined)}
        onCancel={vi.fn()}
      />,
    );

    expect(screen.getByText(/trip is archived/i)).toBeVisible();
    expect(screen.getByRole('button', { name: /save contribution/i })).toBeDisabled();
  });

  it('shows Cash Pool table counts in AppShell Local Database Status (S5-5)', async () => {
    const snapshot: DatabaseHealthSnapshot = {
      databaseName: 'smart-split-bills-db',
      schemaVersion: 3,
      counts: {
        trips: 1,
        friends: 2,
        tripFriends: 2,
        categories: 8,
        expenses: 3,
        expenseParticipants: 6,
        settlements: 0,
        cashPoolContributions: 4,
        expenseFundingAllocations: 7,
      },
    };

    render(<AppShell loadHealthSnapshot={async () => snapshot} initialHash="#/trips" />);
    expect(await screen.findByText(/cash pool contributions/i)).toBeVisible();
    expect(screen.getByText('4')).toBeInTheDocument();
    expect(screen.getByText(/funding allocations/i)).toBeVisible();
    expect(screen.getByText('7')).toBeInTheDocument();
  });
});

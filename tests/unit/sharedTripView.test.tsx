import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { calculateTripBalances } from '../../src/domain/balances/balanceEngine';
import { DEFAULT_CATEGORIES } from '../../src/domain/entities/types';
import { SharedTripView } from '../../src/features/cloud/SharedTripView';
import type { ReconstructedSharedLedger } from '../../src/data/cloud/cloudMappers';

function buildLedgerFixture(): ReconstructedSharedLedger {
  const trip = {
    id: 'trip_1',
    name: 'Munnar Hills',
    description: 'Tea estate getaway',
    currencyCode: 'INR',
    currencyExponent: 2 as const,
    startDate: '2026-12-20',
    endDate: '2026-12-22',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-21T00:00:00.000Z',
    archivedAt: null,
  };
  const friends = [
    {
      id: 'f1',
      displayName: 'Karthik',
      paymentHandle: null,
      createdAt: trip.createdAt,
      updatedAt: trip.updatedAt,
      archivedAt: null,
    },
    {
      id: 'f2',
      displayName: 'Divya',
      paymentHandle: null,
      createdAt: trip.createdAt,
      updatedAt: trip.updatedAt,
      archivedAt: null,
    },
  ];
  const expenses = [
    {
      id: 'e1',
      tripId: trip.id,
      description: 'Homestay',
      totalAmountMinor: 400000,
      currencyCode: 'INR',
      payerFriendId: 'f1',
      expenseDate: '2026-12-20',
      splitMethod: 'EQUAL' as const,
      paymentMode: null,
      categoryId: 'cat_stay',
      notes: null,
      createdAt: trip.createdAt,
      updatedAt: trip.updatedAt,
      deletedAt: null,
    },
  ];
  const expenseParticipants = [
    { id: 'ep1', expenseId: 'e1', friendId: 'f1', shareAmountMinor: 200000 },
    { id: 'ep2', expenseId: 'e1', friendId: 'f2', shareAmountMinor: 200000 },
  ];
  const balanceSummary = calculateTripBalances({
    trip,
    friends,
    expenses,
    expenseParticipants,
    settlements: [],
  });

  return {
    trip,
    friends,
    tripFriends: [],
    categories: DEFAULT_CATEGORIES,
    expenses,
    expenseParticipants,
    settlements: [],
    balanceSummary,
    includePaymentHandles: false,
    updatedAt: new Date('2026-12-21T10:00:00.000Z'),
  };
}

describe('SharedTripView', () => {
  it('renders live read-only trip balances, expenses, and zero edit controls without login', () => {
    const ledger = buildLedgerFixture();
    render(
      <SharedTripView
        shareToken={'A'.repeat(43)}
        subscribeFn={(_, callbacks) => {
          callbacks.onData(ledger);
          return () => {};
        }}
      />,
    );

    expect(screen.getByText('Read-Only Shared View')).toBeInTheDocument();
    expect(screen.getByText('Munnar Hills')).toBeInTheDocument();
    expect(screen.getByText('Homestay')).toBeInTheDocument();
    expect(screen.getByText('Balanced')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /edit|delete|restore|sign in/i })).toBeNull();
  });

  it('shows non-leaking unavailable message when link is revoked or expired', () => {
    render(
      <SharedTripView
        shareToken={'B'.repeat(43)}
        subscribeFn={(_, callbacks) => {
          callbacks.onUnavailable('revoked_or_expired');
          return () => {};
        }}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      /invalid, expired, or has been revoked/i,
    );
    expect(screen.queryByText('Munnar Hills')).toBeNull();
  });
});

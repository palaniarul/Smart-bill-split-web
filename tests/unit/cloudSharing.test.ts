import { describe, expect, it } from 'vitest';
import {
  buildCloudExpensePayload,
  buildCloudSettlementPayload,
  buildPublicTripProjection,
  buildSharedCategoryProjections,
  buildSharedFriendProjections,
  buildSharedTripFriendLinkProjections,
  isSharedTripExpired,
  reconstructSharedLedger,
  verifyBundleInvariants,
  type LocalTripBundle,
} from '../../src/data/cloud/cloudMappers';
import {
  CloudSyncDatabase,
  pauseAllCloudSyncLinks,
  saveCloudTripLink,
} from '../../src/data/cloud/cloudSyncSchema';
import {
  buildShareLinkUrl,
  generateShareToken,
  isValidShareToken,
} from '../../src/data/cloud/shareToken';
import { resolveHashRoute } from '../../src/app/routes';
import { DEFAULT_CATEGORIES } from '../../src/domain/entities/types';

function makeFixtureBundle(): LocalTripBundle {
  return {
    trip: {
      id: 'trip_goa',
      name: 'Goa Weekend',
      description: 'Beach trip',
      currencyCode: 'INR',
      currencyExponent: 2,
      startDate: '2026-12-10',
      endDate: '2026-12-12',
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-12T10:00:00.000Z',
      archivedAt: null,
    },
    friends: [
      {
        id: 'fr_asha',
        displayName: 'Asha',
        paymentHandle: 'asha@upi',
        createdAt: '2026-12-01T10:00:00.000Z',
        updatedAt: '2026-12-01T10:00:00.000Z',
        archivedAt: null,
      },
      {
        id: 'fr_ravi',
        displayName: 'Ravi',
        paymentHandle: 'ravi@upi',
        createdAt: '2026-12-01T10:00:00.000Z',
        updatedAt: '2026-12-01T10:00:00.000Z',
        archivedAt: null,
      },
    ],
    tripFriends: [
      {
        id: 'tf_1',
        tripId: 'trip_goa',
        friendId: 'fr_asha',
        createdAt: '2026-12-01T10:00:00.000Z',
        updatedAt: '2026-12-01T10:00:00.000Z',
        archivedAt: null,
      },
      {
        id: 'tf_2',
        tripId: 'trip_goa',
        friendId: 'fr_ravi',
        createdAt: '2026-12-01T10:00:00.000Z',
        updatedAt: '2026-12-01T10:00:00.000Z',
        archivedAt: null,
      },
    ],
    categories: DEFAULT_CATEGORIES,
    expenses: [
      {
        id: 'exp_1',
        tripId: 'trip_goa',
        description: 'Dinner',
        totalAmountMinor: 100001, // ₹1,000.01 (tests odd paisa integer precision!)
        currencyCode: 'INR',
        payerFriendId: 'fr_asha',
        expenseDate: '2026-12-10',
        splitMethod: 'EQUAL',
        paymentMode: null,
        categoryId: 'cat_food',
        notes: null,
        createdAt: '2026-12-10T20:00:00.000Z',
        updatedAt: '2026-12-10T20:00:00.000Z',
        deletedAt: null,
      },
      {
        id: 'exp_deleted',
        tripId: 'trip_goa',
        description: 'Cancelled taxi',
        totalAmountMinor: 50000,
        currencyCode: 'INR',
        payerFriendId: 'fr_ravi',
        expenseDate: '2026-12-10',
        splitMethod: 'EQUAL',
        paymentMode: null,
        categoryId: 'cat_transport',
        notes: null,
        createdAt: '2026-12-10T18:00:00.000Z',
        updatedAt: '2026-12-10T19:00:00.000Z',
        deletedAt: '2026-12-10T19:00:00.000Z',
      },
    ],
    expenseParticipants: [
      { id: 'ep_1', expenseId: 'exp_1', friendId: 'fr_asha', shareAmountMinor: 50001 },
      { id: 'ep_2', expenseId: 'exp_1', friendId: 'fr_ravi', shareAmountMinor: 50000 },
      { id: 'ep_3', expenseId: 'exp_deleted', friendId: 'fr_asha', shareAmountMinor: 25000 },
      { id: 'ep_4', expenseId: 'exp_deleted', friendId: 'fr_ravi', shareAmountMinor: 25000 },
    ],
    settlements: [
      {
        id: 'set_1',
        tripId: 'trip_goa',
        fromFriendId: 'fr_ravi',
        toFriendId: 'fr_asha',
        amountMinor: 20000,
        currencyCode: 'INR',
        settlementDate: '2026-12-11',
        paymentMethod: 'UPI',
        reference: 'TXN123',
        notes: null,
        status: 'RECORDED',
        createdAt: '2026-12-11T09:00:00.000Z',
        updatedAt: '2026-12-11T09:00:00.000Z',
        deletedAt: null,
      },
    ],
  };
}

describe('shareToken & routes', () => {
  it('generates 256-bit base64url tokens matching security rules format', () => {
    const a = generateShareToken();
    const b = generateShareToken();
    expect(a).not.toBe(b);
    expect(a.length).toBe(43);
    expect(isValidShareToken(a)).toBe(true);
    expect(isValidShareToken('short-token')).toBe(false);
    expect(isValidShareToken('invalid/token/with/slashes/and/length_123456')).toBe(false);
  });

  it('builds share link URL and resolves #/share/<token> route cleanly', () => {
    const token = generateShareToken();
    const url = buildShareLinkUrl(token, 'https://split.example.com');
    expect(url).toBe(`https://split.example.com/#/share/${token}`);

    const matched = resolveHashRoute(`#/share/${token}`);
    expect(matched).toEqual({ kind: 'shared_trip', shareToken: token });
    expect(resolveHashRoute('#/share/')).toEqual({ kind: 'not_found', rawHash: '#/share/' });
  });
});

describe('cloudMappers privacy & financial integrity', () => {
  it('hides paymentHandle by default and preserves it only when explicitly opted in', () => {
    const bundle = makeFixtureBundle();
    const hidden = buildSharedFriendProjections(bundle.friends, false);
    expect(hidden.every((friend) => friend.paymentHandle === null)).toBe(true);

    const visible = buildSharedFriendProjections(bundle.friends, true);
    expect(visible.find((f) => f.id === 'fr_asha')?.paymentHandle).toBe('asha@upi');
  });

  it('preserves integer minor-unit precision, soft-deletes, and balance invariants across round-trip', () => {
    const bundle = makeFixtureBundle();
    const summaryBefore = verifyBundleInvariants(bundle);

    const reconstructed = reconstructSharedLedger(
      {
        managerUid: 'uid_mgr_1',
        tripId: bundle.trip.id,
        active: true,
        includePaymentHandles: false,
        expiresAt: null,
        trip: buildPublicTripProjection(bundle.trip),
        friends: buildSharedFriendProjections(bundle.friends, false),
        tripFriendLinks: buildSharedTripFriendLinkProjections(bundle.tripFriends),
        categories: buildSharedCategoryProjections(bundle.categories),
        syncRevision: 1,
        cloudUpdatedAt: null,
      },
      bundle.expenses.map((exp) =>
        buildCloudExpensePayload(
          exp,
          bundle.expenseParticipants.filter((p) => p.expenseId === exp.id),
          'uid_mgr_1',
          1,
        ),
      ),
      bundle.settlements.map((s) => buildCloudSettlementPayload(s, 'uid_mgr_1', 1)),
    );

    expect(reconstructed.balanceSummary.invariants.allPassed).toBe(true);
    expect(reconstructed.balanceSummary.totalSpentMinor).toBe(100001);
    expect(reconstructed.balanceSummary.deletedExpenseCount).toBe(1);
    expect(reconstructed.balanceSummary.netBalanceSumMinor).toBe(0);
    expect(reconstructed.balanceSummary.totalSettlementsMinor).toBe(20000);
    expect(reconstructed.balanceSummary.rows).toEqual(summaryBefore.rows);
    expect(reconstructed.friends.every((f) => f.paymentHandle === null)).toBe(true);
  });

  it('rejects publishing when expense shares fail financial invariants', () => {
    const broken = makeFixtureBundle();
    const tampered: LocalTripBundle = {
      ...broken,
      expenseParticipants: [
        { id: 'ep_1', expenseId: 'exp_1', friendId: 'fr_asha', shareAmountMinor: 50000 },
        { id: 'ep_2', expenseId: 'exp_1', friendId: 'fr_ravi', shareAmountMinor: 50000 },
      ],
    };
    expect(() => verifyBundleInvariants(tampered)).toThrow(/invariants failed/i);
  });

  it('evaluates share expiry against server timestamp milliseconds', () => {
    expect(isSharedTripExpired(null, 1000)).toBe(false);
    expect(isSharedTripExpired({ toMillis: () => 2000 }, 1000)).toBe(false);
    expect(isSharedTripExpired({ toMillis: () => 1000 }, 1000)).toBe(true);
    expect(isSharedTripExpired({ toMillis: () => 500 }, 1000)).toBe(true);
  });
});

describe('cloudSyncSchema isolation & restore pause', () => {
  it('pauses all cloud sync links in isolated DB after backup restore', async () => {
    const db = new CloudSyncDatabase(`ssb-cloud-sync-test-${crypto.randomUUID()}`);
    await saveCloudTripLink(
      {
        tripId: 'trip_1',
        managerUid: 'mgr_1',
        activeShareToken: generateShareToken(),
        includePaymentHandles: false,
        shareExpiresAtIso: null,
        syncRevision: 3,
        lastSyncedAt: '2026-12-25T00:00:00.000Z',
        syncPausedReason: null,
      },
      db,
    );

    await pauseAllCloudSyncLinks('Paused after restore.', db);
    const updated = await db.links.get('trip_1');
    expect(updated?.syncPausedReason).toBe('Paused after restore.');
    await db.delete();
  });
});

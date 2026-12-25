/**
 * Cloud sync & capability-token read-only sharing service (Firebase Firestore).
 *
 * Safeguards:
 * - Reads local Dexie records in ONE read-only transaction (never writes to Dexie v2).
 * - Never auto-uploads or silently merges/overwrites on sign-in.
 * - Verifies financial invariants via pure calculateTripBalances() before publishing.
 * - Uses separate smart-split-bills-cloud-sync-db v1 for local sync link metadata.
 * - Enforces terminal revocation and default 30-day expiry with paymentHandle hidden by default.
 * - Zero writes inside onSnapshot; all queries bounded with limit().
 */

import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
  type DocumentData,
  type WriteBatch,
} from 'firebase/firestore';
import type { ExpenseParticipant } from '../../domain/entities/types';
import type { SmartSplitBillsDB } from '../database/schema';
import { db } from '../firebase/firebaseApp';
import {
  handleFirestoreError,
  isNotFoundError,
  isPermissionDeniedError,
  OperationType,
} from '../firebase/firestoreErrors';
import {
  buildCloudExpensePayload,
  buildCloudSettlementPayload,
  buildPublicTripProjection,
  buildSharedCategoryProjections,
  buildSharedFriendProjections,
  buildSharedTripFriendLinkProjections,
  DEFAULT_SHARE_EXPIRY_DAYS,
  isSharedTripExpired,
  MAX_SHARED_EXPENSES_LIMIT,
  MAX_SHARED_SETTLEMENTS_LIMIT,
  reconstructSharedLedger,
  verifyBundleInvariants,
  type CloudExpensePayload,
  type CloudSettlementPayload,
  type LocalTripBundle,
  type ReconstructedSharedLedger,
  type SharedTripDocumentData,
} from './cloudMappers';
import {
  getCloudTripLink,
  getDefaultCloudSyncDb,
  saveCloudTripLink,
  type CloudSyncDatabase,
  type CloudTripLinkRecord,
} from './cloudSyncSchema';
import { generateShareToken, isValidShareToken } from './shareToken';

const MAX_BATCH_OPS = 400;

export interface ShareLinkSummary {
  readonly token: string;
  readonly tripId: string;
  readonly active: boolean;
  readonly includePaymentHandles: boolean;
  readonly label: string | null;
  readonly expiresAt: Date | null;
  readonly revokedAt: Date | null;
}

export interface ManagerCloudTripSummary {
  readonly id: string;
  readonly name: string;
  readonly currencyCode: string;
  readonly syncRevision: number;
  readonly activeShareToken: string | null;
  readonly updatedAt: string;
}

export interface PublishTripResult {
  readonly syncRevision: number;
  readonly activeShareToken: string | null;
  readonly expenseCount: number;
  readonly settlementCount: number;
}

export interface CreateShareLinkOptions {
  readonly expiryDays?: number | null; // null = never expires; default = 30
  readonly includePaymentHandles?: boolean; // default = false
  readonly label?: string | null;
}

export interface SharedTripSubscriptionCallbacks {
  readonly onData: (ledger: ReconstructedSharedLedger) => void;
  readonly onUnavailable: (reason: 'invalid_token' | 'revoked_or_expired' | 'error', message?: string) => void;
}

export class CloudSyncConflictError extends Error {
  constructor(
    message: string,
    public readonly localRevision: number,
    public readonly cloudRevision: number,
  ) {
    super(message);
    this.name = 'CloudSyncConflictError';
  }
}

interface PendingBatchOp {
  readonly apply: (batch: WriteBatch) => void;
}

async function commitInChunks(ops: readonly PendingBatchOp[]): Promise<void> {
  for (let offset = 0; offset < ops.length; offset += MAX_BATCH_OPS) {
    const batch = writeBatch(db);
    const slice = ops.slice(offset, offset + MAX_BATCH_OPS);
    for (const op of slice) {
      op.apply(batch);
    }
    await batch.commit();
  }
}

export async function readLocalTripBundle(
  localDb: SmartSplitBillsDB,
  tripId: string,
): Promise<LocalTripBundle> {
  if (!localDb.isOpen()) {
    await localDb.open();
  }
  return localDb.transaction(
    'r',
    [
      localDb.trips,
      localDb.friends,
      localDb.tripFriends,
      localDb.categories,
      localDb.expenses,
      localDb.expenseParticipants,
      localDb.settlements,
    ],
    async () => {
      const trip = await localDb.trips.get(tripId);
      if (!trip) {
        throw new Error('Trip was not found in local IndexedDB.');
      }
      const [tripFriends, allFriends, categories, expenses, settlements] = await Promise.all([
        localDb.tripFriends.where('tripId').equals(tripId).toArray(),
        localDb.friends.toArray(),
        localDb.categories.toArray(),
        localDb.expenses.where('tripId').equals(tripId).toArray(),
        localDb.settlements.where('tripId').equals(tripId).toArray(),
      ]);

      const referencedFriendIds = new Set<string>();
      for (const link of tripFriends) referencedFriendIds.add(link.friendId);
      for (const expense of expenses) referencedFriendIds.add(expense.payerFriendId);
      for (const settlement of settlements) {
        referencedFriendIds.add(settlement.fromFriendId);
        referencedFriendIds.add(settlement.toFriendId);
      }

      const expenseIds = expenses.map((expense) => expense.id);
      const expenseParticipants: ExpenseParticipant[] =
        expenseIds.length > 0
          ? await localDb.expenseParticipants.where('expenseId').anyOf(expenseIds).toArray()
          : [];
      for (const participant of expenseParticipants) {
        referencedFriendIds.add(participant.friendId);
      }

      const friends = allFriends.filter((friend) => referencedFriendIds.has(friend.id));

      return {
        trip,
        friends,
        tripFriends,
        categories,
        expenses,
        expenseParticipants,
        settlements,
      };
    },
  );
}

function groupParticipantsByExpense(
  participants: readonly ExpenseParticipant[],
): Map<string, ExpenseParticipant[]> {
  const map = new Map<string, ExpenseParticipant[]>();
  for (const participant of participants) {
    const bucket = map.get(participant.expenseId);
    if (bucket) {
      bucket.push(participant);
    } else {
      map.set(participant.expenseId, [participant]);
    }
  }
  return map;
}

function computeExpiryTimestamp(expiryDays: number | null | undefined): {
  readonly timestamp: Timestamp | null;
  readonly iso: string | null;
} {
  const effectiveDays = expiryDays === undefined ? DEFAULT_SHARE_EXPIRY_DAYS : expiryDays;
  if (effectiveDays === null) {
    return { timestamp: null, iso: null };
  }
  const expiresMs = Date.now() + Math.max(1, Math.floor(effectiveDays)) * 24 * 60 * 60 * 1000;
  return {
    timestamp: Timestamp.fromMillis(expiresMs),
    iso: new Date(expiresMs).toISOString(),
  };
}

/**
 * Publishes or updates a local trip into the manager's private Firestore tree
 * and (if a share link is active) mirrors the sanitized projection to /sharedTrips/{token}.
 * Never writes to local Dexie v2 stores.
 */
export async function publishOrSyncTripToCloud(
  localDb: SmartSplitBillsDB,
  managerUid: string,
  tripId: string,
  options: {
    readonly forceOverwriteCloud?: boolean;
    readonly syncDb?: CloudSyncDatabase;
  } = {},
): Promise<PublishTripResult> {
  const syncDb = options.syncDb ?? getDefaultCloudSyncDb();
  const bundle = await readLocalTripBundle(localDb, tripId);
  verifyBundleInvariants(bundle);

  const localLink = await getCloudTripLink(tripId, syncDb);
  const tripRef = doc(db, 'users', managerUid, 'trips', tripId);
  const tripPath = `users/${managerUid}/trips/${tripId}`;

  let existingCloudData: DocumentData | undefined;
  try {
    const existingSnap = await getDoc(tripRef);
    if (existingSnap.exists()) {
      existingCloudData = existingSnap.data();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, tripPath);
  }

  const cloudRevision =
    typeof existingCloudData?.syncRevision === 'number' ? existingCloudData.syncRevision : 0;

  if (
    existingCloudData &&
    localLink &&
    localLink.managerUid === managerUid &&
    cloudRevision > localLink.syncRevision &&
    !options.forceOverwriteCloud
  ) {
    throw new CloudSyncConflictError(
      'This trip was updated in the cloud from another session. Confirm overwrite before pushing local changes.',
      localLink.syncRevision,
      cloudRevision,
    );
  }

  const nextRevision = Math.max(cloudRevision, localLink?.syncRevision ?? 0) + 1;
  const mutationId = crypto.randomUUID();
  const activeShareToken =
    typeof existingCloudData?.activeShareToken === 'string' &&
    isValidShareToken(existingCloudData.activeShareToken)
      ? existingCloudData.activeShareToken
      : (localLink?.activeShareToken ?? null);

  const participantsByExpense = groupParticipantsByExpense(bundle.expenseParticipants);
  const ops: PendingBatchOp[] = [];

  for (const friend of bundle.friends) {
    const friendRef = doc(db, 'users', managerUid, 'friends', friend.id);
    ops.push({
      apply: (batch) => {
        batch.set(friendRef, {
          id: friend.id,
          managerUid,
          displayName: friend.displayName,
          paymentHandle: friend.paymentHandle,
          createdAt: friend.createdAt,
          updatedAt: friend.updatedAt,
          archivedAt: friend.archivedAt,
          cloudUpdatedAt: serverTimestamp(),
        });
      },
    });
  }

  for (const category of bundle.categories) {
    const catRef = doc(db, 'users', managerUid, 'categories', category.id);
    ops.push({
      apply: (batch) => {
        batch.set(catRef, {
          id: category.id,
          managerUid,
          name: category.name,
          iconKey: category.iconKey,
          sortOrder: category.sortOrder,
          isDefault: category.isDefault,
          cloudUpdatedAt: serverTimestamp(),
        });
      },
    });
  }

  if (!existingCloudData) {
    ops.push({
      apply: (batch) => {
        batch.set(tripRef, {
          ...buildPublicTripProjection(bundle.trip),
          managerUid,
          syncRevision: nextRevision,
          lastMutationId: mutationId,
          activeShareToken: null,
          cloudCreatedAt: serverTimestamp(),
          cloudUpdatedAt: serverTimestamp(),
        });
      },
    });
  } else {
    ops.push({
      apply: (batch) => {
        batch.update(tripRef, {
          name: bundle.trip.name,
          description: bundle.trip.description,
          currencyCode: bundle.trip.currencyCode,
          currencyExponent: bundle.trip.currencyExponent,
          startDate: bundle.trip.startDate,
          endDate: bundle.trip.endDate,
          updatedAt: bundle.trip.updatedAt,
          archivedAt: bundle.trip.archivedAt,
          syncRevision: nextRevision,
          lastMutationId: mutationId,
          cloudUpdatedAt: serverTimestamp(),
        });
      },
    });
  }

  for (const link of bundle.tripFriends) {
    const linkRef = doc(db, 'users', managerUid, 'trips', tripId, 'tripFriends', link.id);
    ops.push({
      apply: (batch) => {
        batch.set(linkRef, {
          id: link.id,
          managerUid,
          tripId: link.tripId,
          friendId: link.friendId,
          createdAt: link.createdAt,
          updatedAt: link.updatedAt,
          archivedAt: link.archivedAt,
          cloudUpdatedAt: serverTimestamp(),
        });
      },
    });
  }

  const expensePayloads: CloudExpensePayload[] = [];
  for (const expense of bundle.expenses) {
    const parts = participantsByExpense.get(expense.id) ?? [];
    const payload = buildCloudExpensePayload(expense, parts, managerUid, nextRevision);
    expensePayloads.push(payload);
    const expRef = doc(db, 'users', managerUid, 'trips', tripId, 'expenses', expense.id);
    ops.push({
      apply: (batch) => {
        batch.set(expRef, {
          ...payload,
          cloudUpdatedAt: serverTimestamp(),
        });
      },
    });
  }

  const settlementPayloads: CloudSettlementPayload[] = [];
  for (const settlement of bundle.settlements) {
    const payload = buildCloudSettlementPayload(settlement, managerUid, nextRevision);
    settlementPayloads.push(payload);
    const setRef = doc(db, 'users', managerUid, 'trips', tripId, 'settlements', settlement.id);
    ops.push({
      apply: (batch) => {
        batch.set(setRef, {
          ...payload,
          cloudUpdatedAt: serverTimestamp(),
        });
      },
    });
  }

  // If a share link is currently active, mirror sanitized projection atomically.
  let includePaymentHandles = localLink?.includePaymentHandles ?? false;
  if (activeShareToken) {
    const sharedRef = doc(db, 'sharedTrips', activeShareToken);
    const sharedSnap = await getDoc(sharedRef);
    if (sharedSnap.exists() && sharedSnap.data().active === true) {
      includePaymentHandles = Boolean(sharedSnap.data().includePaymentHandles);
      ops.push({
        apply: (batch) => {
          batch.update(sharedRef, {
            includePaymentHandles,
            expiresAt: sharedSnap.data().expiresAt ?? null,
            trip: buildPublicTripProjection(bundle.trip),
            friends: buildSharedFriendProjections(bundle.friends, includePaymentHandles),
            tripFriendLinks: buildSharedTripFriendLinkProjections(bundle.tripFriends),
            categories: buildSharedCategoryProjections(bundle.categories),
            syncRevision: nextRevision,
            cloudUpdatedAt: serverTimestamp(),
          });
        },
      });
      for (const payload of expensePayloads) {
        const sharedExpRef = doc(db, 'sharedTrips', activeShareToken, 'expenses', payload.id);
        ops.push({
          apply: (batch) => {
            batch.set(sharedExpRef, {
              ...payload,
              cloudUpdatedAt: serverTimestamp(),
            });
          },
        });
      }
      for (const payload of settlementPayloads) {
        const sharedSetRef = doc(db, 'sharedTrips', activeShareToken, 'settlements', payload.id);
        ops.push({
          apply: (batch) => {
            batch.set(sharedSetRef, {
              ...payload,
              cloudUpdatedAt: serverTimestamp(),
            });
          },
        });
      }
    }
  }

  try {
    await commitInChunks(ops);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, tripPath);
  }

  const record: CloudTripLinkRecord = {
    tripId,
    managerUid,
    activeShareToken,
    includePaymentHandles,
    shareExpiresAtIso: localLink?.shareExpiresAtIso ?? null,
    syncRevision: nextRevision,
    lastSyncedAt: new Date().toISOString(),
    syncPausedReason: null,
  };
  await saveCloudTripLink(record, syncDb);

  return {
    syncRevision: nextRevision,
    activeShareToken,
    expenseCount: expensePayloads.length,
    settlementCount: settlementPayloads.length,
  };
}

/**
 * Publishes latest trip snapshot and creates a fresh 256-bit read-only share link.
 * Defaults: paymentHandle hidden (false), expiry 30 days.
 */
export async function createShareLinkForTrip(
  localDb: SmartSplitBillsDB,
  managerUid: string,
  tripId: string,
  options: CreateShareLinkOptions = {},
  syncDb: CloudSyncDatabase = getDefaultCloudSyncDb(),
): Promise<{ readonly token: string; readonly expiresAtIso: string | null }> {
  const includePaymentHandles = options.includePaymentHandles ?? false;
  const label = options.label ? options.label.trim().slice(0, 80) || null : null;
  const { timestamp: expiresAt, iso: expiresAtIso } = computeExpiryTimestamp(options.expiryDays);

  // Ensure the canonical manager trip snapshot is published & invariant-verified first.
  const publishResult = await publishOrSyncTripToCloud(localDb, managerUid, tripId, {
    syncDb,
  });
  const bundle = await readLocalTripBundle(localDb, tripId);
  verifyBundleInvariants(bundle);

  const token = generateShareToken();
  const nextRevision = publishResult.syncRevision + 1;
  const mutationId = crypto.randomUUID();
  const participantsByExpense = groupParticipantsByExpense(bundle.expenseParticipants);

  const ops: PendingBatchOp[] = [];
  const tripRef = doc(db, 'users', managerUid, 'trips', tripId);
  const linkDocRef = doc(db, 'users', managerUid, 'shareLinks', token);
  const sharedRootRef = doc(db, 'sharedTrips', token);

  ops.push({
    apply: (batch) => {
      batch.set(sharedRootRef, {
        managerUid,
        tripId,
        active: true,
        includePaymentHandles,
        expiresAt,
        trip: buildPublicTripProjection(bundle.trip),
        friends: buildSharedFriendProjections(bundle.friends, includePaymentHandles),
        tripFriendLinks: buildSharedTripFriendLinkProjections(bundle.tripFriends),
        categories: buildSharedCategoryProjections(bundle.categories),
        syncRevision: nextRevision,
        cloudCreatedAt: serverTimestamp(),
        cloudUpdatedAt: serverTimestamp(),
      });
    },
  });

  ops.push({
    apply: (batch) => {
      batch.set(linkDocRef, {
        token,
        managerUid,
        tripId,
        active: true,
        includePaymentHandles,
        label,
        expiresAt,
        revokedAt: null,
        cloudCreatedAt: serverTimestamp(),
        cloudUpdatedAt: serverTimestamp(),
      });
    },
  });

  ops.push({
    apply: (batch) => {
      batch.update(tripRef, {
        activeShareToken: token,
        syncRevision: nextRevision,
        lastMutationId: mutationId,
        cloudUpdatedAt: serverTimestamp(),
      });
    },
  });

  for (const expense of bundle.expenses) {
    const parts = participantsByExpense.get(expense.id) ?? [];
    const payload = buildCloudExpensePayload(expense, parts, managerUid, nextRevision);
    const sharedExpRef = doc(db, 'sharedTrips', token, 'expenses', expense.id);
    ops.push({
      apply: (batch) => {
        batch.set(sharedExpRef, {
          ...payload,
          cloudUpdatedAt: serverTimestamp(),
        });
      },
    });
  }

  for (const settlement of bundle.settlements) {
    const payload = buildCloudSettlementPayload(settlement, managerUid, nextRevision);
    const sharedSetRef = doc(db, 'sharedTrips', token, 'settlements', settlement.id);
    ops.push({
      apply: (batch) => {
        batch.set(sharedSetRef, {
          ...payload,
          cloudUpdatedAt: serverTimestamp(),
        });
      },
    });
  }

  try {
    await commitInChunks(ops);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `sharedTrips/${token}`);
  }

  await saveCloudTripLink(
    {
      tripId,
      managerUid,
      activeShareToken: token,
      includePaymentHandles,
      shareExpiresAtIso: expiresAtIso,
      syncRevision: nextRevision,
      lastSyncedAt: new Date().toISOString(),
      syncPausedReason: null,
    },
    syncDb,
  );

  return { token, expiresAtIso };
}

/**
 * Terminally revokes a share link across both /sharedTrips/{token} and /users/{uid}/shareLinks/{token}.
 */
export async function revokeShareLinkForTrip(
  managerUid: string,
  tripId: string,
  token: string,
  syncDb: CloudSyncDatabase = getDefaultCloudSyncDb(),
): Promise<void> {
  if (!isValidShareToken(token)) {
    throw new Error('Invalid share token format.');
  }
  const localLink = await getCloudTripLink(tripId, syncDb);
  const tripRef = doc(db, 'users', managerUid, 'trips', tripId);
  const linkDocRef = doc(db, 'users', managerUid, 'shareLinks', token);
  const sharedRootRef = doc(db, 'sharedTrips', token);

  let nextRevision = (localLink?.syncRevision ?? 1) + 1;
  try {
    const tripSnap = await getDoc(tripRef);
    if (tripSnap.exists() && typeof tripSnap.data().syncRevision === 'number') {
      nextRevision = Math.max(nextRevision, tripSnap.data().syncRevision + 1);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${managerUid}/trips/${tripId}`);
  }

  const batch = writeBatch(db);
  batch.update(sharedRootRef, {
    active: false,
    cloudUpdatedAt: serverTimestamp(),
  });
  batch.update(linkDocRef, {
    active: false,
    revokedAt: serverTimestamp(),
    cloudUpdatedAt: serverTimestamp(),
  });
  batch.update(tripRef, {
    activeShareToken: null,
    syncRevision: nextRevision,
    lastMutationId: crypto.randomUUID(),
    cloudUpdatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `sharedTrips/${token}`);
  }

  await saveCloudTripLink(
    {
      tripId,
      managerUid,
      activeShareToken: null,
      includePaymentHandles: false,
      shareExpiresAtIso: null,
      syncRevision: nextRevision,
      lastSyncedAt: new Date().toISOString(),
      syncPausedReason: null,
    },
    syncDb,
  );
}

export async function listShareLinksForTrip(
  managerUid: string,
  tripId: string,
): Promise<readonly ShareLinkSummary[]> {
  const path = `users/${managerUid}/shareLinks`;
  try {
    const q = query(
      collection(db, 'users', managerUid, 'shareLinks'),
      where('managerUid', '==', managerUid),
      where('tripId', '==', tripId),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const data = docSnap.data();
      return {
        token: String(data.token),
        tripId: String(data.tripId),
        active: Boolean(data.active),
        includePaymentHandles: Boolean(data.includePaymentHandles),
        label: typeof data.label === 'string' ? data.label : null,
        expiresAt: data.expiresAt?.toDate ? data.expiresAt.toDate() : null,
        revokedAt: data.revokedAt?.toDate ? data.revokedAt.toDate() : null,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listManagerCloudTrips(
  managerUid: string,
): Promise<readonly ManagerCloudTripSummary[]> {
  const path = `users/${managerUid}/trips`;
  try {
    const q = query(
      collection(db, 'users', managerUid, 'trips'),
      where('managerUid', '==', managerUid),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const data = docSnap.data();
      return {
        id: String(data.id),
        name: String(data.name),
        currencyCode: String(data.currencyCode),
        syncRevision: typeof data.syncRevision === 'number' ? data.syncRevision : 0,
        activeShareToken:
          typeof data.activeShareToken === 'string' ? data.activeShareToken : null,
        updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Unauthenticated real-time read-only subscription for friends visiting #/share/<token>.
 * Immediately unsubscribes and wipes state if token is revoked, expired, missing, or denied.
 * ZERO writes inside onSnapshot. Bounded with limit().
 */
export function subscribeToSharedTrip(
  shareToken: string,
  callbacks: SharedTripSubscriptionCallbacks,
): () => void {
  if (!isValidShareToken(shareToken)) {
    callbacks.onUnavailable('invalid_token');
    return () => {};
  }

  let closed = false;
  let rootData: SharedTripDocumentData | null = null;
  let expenseDocs: CloudExpensePayload[] = [];
  let settlementDocs: CloudSettlementPayload[] = [];
  let unsubExpenses: (() => void) | null = null;
  let unsubSettlements: (() => void) | null = null;
  let unsubRoot: (() => void) | null = null;

  const stopAll = (): void => {
    closed = true;
    rootData = null;
    expenseDocs = [];
    settlementDocs = [];
    unsubExpenses?.();
    unsubSettlements?.();
    unsubRoot?.();
    unsubExpenses = null;
    unsubSettlements = null;
    unsubRoot = null;
  };

  const emitIfReady = (): void => {
    if (closed || !rootData) return;
    if (!rootData.active || isSharedTripExpired(rootData.expiresAt)) {
      stopAll();
      callbacks.onUnavailable('revoked_or_expired');
      return;
    }
    const ledger = reconstructSharedLedger(rootData, expenseDocs, settlementDocs);
    callbacks.onData(ledger);
  };

  const handleReadError = (error: unknown): void => {
    if (closed) return;
    stopAll();
    if (isPermissionDeniedError(error) || isNotFoundError(error)) {
      callbacks.onUnavailable('revoked_or_expired');
      return;
    }
    callbacks.onUnavailable(
      'error',
      error instanceof Error ? error.message : 'Unable to load shared trip.',
    );
  };

  const attachChildListeners = (): void => {
    if (unsubExpenses || unsubSettlements || closed) return;

    const expensesQuery = query(
      collection(db, 'sharedTrips', shareToken, 'expenses'),
      limit(MAX_SHARED_EXPENSES_LIMIT),
    );
    unsubExpenses = onSnapshot(
      expensesQuery,
      (snap) => {
        if (closed) return;
        expenseDocs = snap.docs.map((d) => d.data() as CloudExpensePayload);
        emitIfReady();
      },
      handleReadError,
    );

    const settlementsQuery = query(
      collection(db, 'sharedTrips', shareToken, 'settlements'),
      limit(MAX_SHARED_SETTLEMENTS_LIMIT),
    );
    unsubSettlements = onSnapshot(
      settlementsQuery,
      (snap) => {
        if (closed) return;
        settlementDocs = snap.docs.map((d) => d.data() as CloudSettlementPayload);
        emitIfReady();
      },
      handleReadError,
    );
  };

  unsubRoot = onSnapshot(
    doc(db, 'sharedTrips', shareToken),
    (snap) => {
      if (closed) return;
      if (!snap.exists()) {
        stopAll();
        callbacks.onUnavailable('revoked_or_expired');
        return;
      }
      const data = snap.data() as SharedTripDocumentData;
      if (!data.active || isSharedTripExpired(data.expiresAt)) {
        stopAll();
        callbacks.onUnavailable('revoked_or_expired');
        return;
      }
      rootData = data;
      attachChildListeners();
      emitIfReady();
    },
    handleReadError,
  );

  return stopAll;
}

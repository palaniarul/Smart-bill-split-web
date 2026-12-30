/**
 * Pure domain <-> Firestore cloud document mappers and invariant checks.
 * Zero React/DOM/Dexie imports. Preserves strict integer minor units.
 */

import {
  calculateTripBalances,
  type TripBalanceSummary,
} from '../../domain/balances/balanceEngine';
import type {
  Category,
  Expense,
  ExpenseParticipant,
  Friend,
  Settlement,
  Trip,
  TripFriend,
} from '../../domain/entities/types';

export interface CloudParticipantItem {
  readonly id: string;
  readonly friendId: string;
  readonly shareAmountMinor: number;
}

export interface SharedFriendProjection {
  readonly id: string;
  readonly displayName: string;
  readonly archivedAt: string | null;
  readonly paymentHandle: string | null;
}

export interface SharedTripFriendLinkProjection {
  readonly id: string;
  readonly friendId: string;
  readonly archivedAt: string | null;
}

export interface SharedCategoryProjection {
  readonly id: string;
  readonly name: string;
  readonly iconKey: string;
  readonly sortOrder: number;
  readonly isDefault: boolean;
}

export interface PublicTripProjection {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly currencyCode: string;
  readonly currencyExponent: number;
  readonly startDate: string | null;
  readonly endDate: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly archivedAt: string | null;
}

export interface CloudExpensePayload {
  readonly id: string;
  readonly managerUid: string;
  readonly tripId: string;
  readonly description: string;
  readonly totalAmountMinor: number;
  readonly currencyCode: string;
  readonly payerFriendId: string;
  readonly expenseDate: string;
  readonly splitMethod: 'EQUAL' | 'CUSTOM';
  readonly categoryId: string | null;
  readonly notes: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly deletedAt: string | null;
  readonly participants: readonly CloudParticipantItem[];
  readonly syncRevision: number;
}

export interface CloudSettlementPayload {
  readonly id: string;
  readonly managerUid: string;
  readonly tripId: string;
  readonly fromFriendId: string;
  readonly toFriendId: string;
  readonly amountMinor: number;
  readonly currencyCode: string;
  readonly settlementDate: string;
  readonly paymentMethod: 'UPI' | 'CASH' | 'BANK_TRANSFER' | 'CARD' | 'OTHER' | null;
  readonly reference: string | null;
  readonly notes: string | null;
  readonly status: 'RECORDED';
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly deletedAt: string | null;
  readonly syncRevision: number;
}

export interface SharedTripDocumentData {
  readonly managerUid: string;
  readonly tripId: string;
  readonly active: boolean;
  readonly includePaymentHandles: boolean;
  readonly expiresAt: { toMillis(): number } | null;
  readonly trip: PublicTripProjection;
  readonly friends: readonly SharedFriendProjection[];
  readonly tripFriendLinks: readonly SharedTripFriendLinkProjection[];
  readonly categories: readonly SharedCategoryProjection[];
  readonly syncRevision: number;
  readonly cloudUpdatedAt: { toDate(): Date } | null;
}

export interface LocalTripBundle {
  readonly trip: Trip;
  readonly friends: readonly Friend[];
  readonly tripFriends: readonly TripFriend[];
  readonly categories: readonly Category[];
  readonly expenses: readonly Expense[];
  readonly expenseParticipants: readonly ExpenseParticipant[];
  readonly settlements: readonly Settlement[];
}

export interface ReconstructedSharedLedger {
  readonly trip: Trip;
  readonly friends: readonly Friend[];
  readonly tripFriends: readonly TripFriend[];
  readonly categories: readonly Category[];
  readonly expenses: readonly Expense[];
  readonly expenseParticipants: readonly ExpenseParticipant[];
  readonly settlements: readonly Settlement[];
  readonly balanceSummary: TripBalanceSummary;
  readonly includePaymentHandles: boolean;
  readonly updatedAt: Date | null;
}

export const DEFAULT_SHARE_EXPIRY_DAYS = 30;
export const MAX_SHARED_EXPENSES_LIMIT = 500;
export const MAX_SHARED_SETTLEMENTS_LIMIT = 500;

export function verifyBundleInvariants(bundle: LocalTripBundle): TripBalanceSummary {
  const summary = calculateTripBalances({
    trip: bundle.trip,
    friends: bundle.friends,
    expenses: bundle.expenses,
    expenseParticipants: bundle.expenseParticipants,
    settlements: bundle.settlements,
  });
  if (!summary.invariants.allPassed) {
    throw new Error(
      `Cannot publish trip "${bundle.trip.name}" because financial balance invariants failed: ${summary.issues.join('; ')}`,
    );
  }
  return summary;
}

export function buildPublicTripProjection(trip: Trip): PublicTripProjection {
  return {
    id: trip.id,
    name: trip.name,
    description: trip.description,
    currencyCode: trip.currencyCode,
    currencyExponent: trip.currencyExponent,
    startDate: trip.startDate,
    endDate: trip.endDate,
    createdAt: trip.createdAt,
    updatedAt: trip.updatedAt,
    archivedAt: trip.archivedAt,
  };
}

export function buildSharedFriendProjections(
  friends: readonly Friend[],
  includePaymentHandles: boolean,
): readonly SharedFriendProjection[] {
  return friends.slice(0, 250).map((friend) => ({
    id: friend.id,
    displayName: friend.displayName,
    archivedAt: friend.archivedAt,
    // Strictly hide UPI VPAs / payment handles unless manager explicitly opts in.
    paymentHandle: includePaymentHandles ? friend.paymentHandle : null,
  }));
}

export function buildSharedTripFriendLinkProjections(
  links: readonly TripFriend[],
): readonly SharedTripFriendLinkProjection[] {
  return links.slice(0, 250).map((link) => ({
    id: link.id,
    friendId: link.friendId,
    archivedAt: link.archivedAt,
  }));
}

export function buildSharedCategoryProjections(
  categories: readonly Category[],
): readonly SharedCategoryProjection[] {
  return categories.slice(0, 100).map((category) => ({
    id: category.id,
    name: category.name,
    iconKey: category.iconKey,
    sortOrder: category.sortOrder,
    isDefault: category.isDefault,
  }));
}

export function buildCloudExpensePayload(
  expense: Expense,
  participants: readonly ExpenseParticipant[],
  managerUid: string,
  syncRevision: number,
): CloudExpensePayload {
  const mappedParticipants: CloudParticipantItem[] = participants.map((participant) => ({
    id: participant.id,
    friendId: participant.friendId,
    shareAmountMinor: participant.shareAmountMinor,
  }));
  if (mappedParticipants.length === 0 || mappedParticipants.length > 100) {
    throw new Error(
      `Expense "${expense.description}" must have between 1 and 100 participants to sync.`,
    );
  }
  return {
    id: expense.id,
    managerUid,
    tripId: expense.tripId,
    description: expense.description,
    totalAmountMinor: expense.totalAmountMinor,
    currencyCode: expense.currencyCode,
    payerFriendId: expense.payerFriendId,
    expenseDate: expense.expenseDate,
    splitMethod: expense.splitMethod,
    categoryId: expense.categoryId,
    notes: expense.notes,
    createdAt: expense.createdAt,
    updatedAt: expense.updatedAt,
    deletedAt: expense.deletedAt,
    participants: mappedParticipants,
    syncRevision,
  };
}

export function buildCloudSettlementPayload(
  settlement: Settlement,
  managerUid: string,
  syncRevision: number,
): CloudSettlementPayload {
  return {
    id: settlement.id,
    managerUid,
    tripId: settlement.tripId,
    fromFriendId: settlement.fromFriendId,
    toFriendId: settlement.toFriendId,
    amountMinor: settlement.amountMinor,
    currencyCode: settlement.currencyCode,
    settlementDate: settlement.settlementDate,
    paymentMethod: settlement.paymentMethod,
    reference: settlement.reference,
    notes: settlement.notes,
    status: 'RECORDED',
    createdAt: settlement.createdAt,
    updatedAt: settlement.updatedAt,
    deletedAt: settlement.deletedAt,
    syncRevision,
  };
}

export function isSharedTripExpired(
  expiresAt: { toMillis(): number } | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (!expiresAt) return false;
  return expiresAt.toMillis() <= nowMs;
}

export function reconstructSharedLedger(
  root: SharedTripDocumentData,
  expenseDocs: readonly CloudExpensePayload[],
  settlementDocs: readonly CloudSettlementPayload[],
): ReconstructedSharedLedger {
  const trip: Trip = {
    id: root.trip.id,
    name: root.trip.name,
    description: root.trip.description,
    currencyCode: root.trip.currencyCode,
    currencyExponent: root.trip.currencyExponent as Trip['currencyExponent'],
    startDate: root.trip.startDate,
    endDate: root.trip.endDate,
    createdAt: root.trip.createdAt,
    updatedAt: root.trip.updatedAt,
    archivedAt: root.trip.archivedAt,
  };

  const friends: Friend[] = root.friends.map((item) => ({
    id: item.id,
    displayName: item.displayName,
    paymentHandle: root.includePaymentHandles ? item.paymentHandle : null,
    createdAt: root.trip.createdAt,
    updatedAt: root.trip.updatedAt,
    archivedAt: item.archivedAt,
  }));

  const tripFriends: TripFriend[] = root.tripFriendLinks.map((link) => ({
    id: link.id,
    tripId: root.trip.id,
    friendId: link.friendId,
    createdAt: root.trip.createdAt,
    updatedAt: root.trip.updatedAt,
    archivedAt: link.archivedAt,
  }));

  const categories: Category[] = root.categories.map((cat) => ({
    id: cat.id,
    name: cat.name,
    iconKey: cat.iconKey,
    sortOrder: cat.sortOrder,
    isDefault: cat.isDefault,
  }));

  const expenses: Expense[] = [];
  const expenseParticipants: ExpenseParticipant[] = [];
  for (const exp of expenseDocs) {
    expenses.push({
      id: exp.id,
      tripId: root.trip.id,
      description: exp.description,
      totalAmountMinor: exp.totalAmountMinor,
      currencyCode: exp.currencyCode,
      payerFriendId: exp.payerFriendId,
      expenseDate: exp.expenseDate,
      splitMethod: exp.splitMethod,
      categoryId: exp.categoryId,
      notes: exp.notes,
      paymentMode: null,
      createdAt: exp.createdAt,
      updatedAt: exp.updatedAt,
      deletedAt: exp.deletedAt,
    });
    for (const part of exp.participants) {
      expenseParticipants.push({
        id: part.id,
        expenseId: exp.id,
        friendId: part.friendId,
        shareAmountMinor: part.shareAmountMinor,
      });
    }
  }

  const settlements: Settlement[] = settlementDocs.map((item) => ({
    id: item.id,
    tripId: root.trip.id,
    fromFriendId: item.fromFriendId,
    toFriendId: item.toFriendId,
    amountMinor: item.amountMinor,
    currencyCode: item.currencyCode,
    settlementDate: item.settlementDate,
    paymentMethod: item.paymentMethod,
    reference: item.reference,
    notes: item.notes,
    status: item.status,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    deletedAt: item.deletedAt,
  }));

  const balanceSummary = calculateTripBalances({
    trip,
    friends,
    expenses,
    expenseParticipants,
    settlements,
  });

  return {
    trip,
    friends,
    tripFriends,
    categories,
    expenses,
    expenseParticipants,
    settlements,
    balanceSummary,
    includePaymentHandles: root.includePaymentHandles,
    updatedAt: root.cloudUpdatedAt ? root.cloudUpdatedAt.toDate() : null,
  };
}

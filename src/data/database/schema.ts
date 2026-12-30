import Dexie, { type Table } from 'dexie';
import {
  DEFAULT_CATEGORIES,
  inferDefaultCurrencyExponent,
  type CashPoolContribution,
  type Category,
  type Expense,
  type ExpenseFundingAllocation,
  type ExpenseParticipant,
  type Friend,
  type Settlement,
  type Trip,
  type TripFriend,
} from '../../domain/entities/types';
import {
  getDefaultLedgerCoordinator,
  type LedgerCoordinator,
} from '../coordination/ledgerCoordinator';

export const DEFAULT_DATABASE_NAME = 'smart-split-bills-db';
export const CURRENT_SCHEMA_VERSION = 3;

export interface MigrationDescriptor {
  readonly version: number;
  readonly description: string;
}

/**
 * Additive, non-destructive schema migration log.
 * Every future version bump MUST append an entry and register a `.version(n).stores(...).upgrade(...)`
 * step without dropping or silently altering historical user data.
 */
export const SCHEMA_MIGRATIONS: readonly MigrationDescriptor[] = [
  {
    version: 1,
    description:
      'Initial ledger schema: trips, friends, categories, expenses, expenseParticipants, settlements.',
  },
  {
    version: 2,
    description:
      'M2 trip & friend management: add tripFriends join table for multi-trip friend participation, add optional Trip.description and Trip.currencyExponent, make Trip.startDate nullable, and backfill v1 friend.tripId links non-destructively.',
  },
  {
    version: 3,
    description:
      'Stage 3 Cash Pool & payment modes: add cashPoolContributions and expenseFundingAllocations stores (zero nullable compound indexes), and explicitly default Expense.paymentMode to null on existing records.',
  },
] as const;

export const V1_STORES = {
  trips: 'id, archivedAt, startDate, [archivedAt+startDate]',
  friends: 'id, tripId, archivedAt, [tripId+archivedAt]',
  categories: 'id, sortOrder, isDefault',
  expenses:
    'id, tripId, payerFriendId, categoryId, expenseDate, deletedAt, [tripId+deletedAt+expenseDate]',
  expenseParticipants: 'id, expenseId, friendId, &[expenseId+friendId]',
  settlements:
    'id, tripId, fromFriendId, toFriendId, settlementDate, deletedAt, [tripId+deletedAt+settlementDate], [tripId+fromFriendId+toFriendId+amountMinor+settlementDate]',
} as const;

export const V2_STORES = {
  trips: 'id, archivedAt, startDate, [archivedAt+startDate], currencyCode',
  friends: 'id, tripId, displayName, archivedAt, [tripId+archivedAt]',
  tripFriends: 'id, tripId, friendId, &[tripId+friendId], [tripId+archivedAt]',
  categories: 'id, sortOrder, isDefault',
  expenses:
    'id, tripId, payerFriendId, categoryId, expenseDate, deletedAt, [tripId+deletedAt+expenseDate]',
  expenseParticipants: 'id, expenseId, friendId, &[expenseId+friendId]',
  settlements:
    'id, tripId, fromFriendId, toFriendId, settlementDate, deletedAt, [tripId+deletedAt+settlementDate], [tripId+fromFriendId+toFriendId+amountMinor+settlementDate]',
} as const;

/**
 * Dexie v3 schema (9 stores total).
 * Strictly avoids indexing nullable fields (`deletedAt`, `contributorFriendId`,
 * `paymentMethod`, `paymentMode`) on the two new Cash Pool stores.
 */
export const V3_STORES = {
  ...V2_STORES,
  cashPoolContributions:
    'id, tripId, friendId, contributionDate, [tripId+friendId], [tripId+contributionDate]',
  expenseFundingAllocations:
    'id, expenseId, tripId, sourceType, [tripId+sourceType], [expenseId+sourceType]',
} as const;

interface LegacyV1Trip {
  id: string;
  name: string;
  description?: string | null;
  currencyCode: string;
  currencyExponent?: number;
  startDate: string | null;
  endDate: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

interface LegacyV1Friend {
  id: string;
  tripId?: string | null;
  displayName: string;
  paymentHandle: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export class SmartSplitBillsDB extends Dexie {
  trips!: Table<Trip, string>;
  friends!: Table<Friend, string>;
  tripFriends!: Table<TripFriend, string>;
  categories!: Table<Category, string>;
  expenses!: Table<Expense, string>;
  expenseParticipants!: Table<ExpenseParticipant, string>;
  settlements!: Table<Settlement, string>;
  cashPoolContributions!: Table<CashPoolContribution, string>;
  expenseFundingAllocations!: Table<ExpenseFundingAllocation, string>;

  constructor(databaseName: string = DEFAULT_DATABASE_NAME) {
    super(databaseName);

    this.version(1).stores(V1_STORES);

    this.version(2)
      .stores(V2_STORES)
      .upgrade(async (tx) => {
        await tx
          .table('trips')
          .toCollection()
          .modify((trip: LegacyV1Trip) => {
            if (trip.description === undefined) {
              trip.description = null;
            }
            if (trip.currencyExponent === undefined) {
              trip.currencyExponent = inferDefaultCurrencyExponent(trip.currencyCode);
            }
          });

        const legacyFriends = (await tx.table('friends').toArray()) as LegacyV1Friend[];
        const tripFriendsTable = tx.table('tripFriends');

        for (const friend of legacyFriends) {
          if (typeof friend.tripId === 'string' && friend.tripId.trim().length > 0) {
            const existing = await tripFriendsTable
              .where('[tripId+friendId]')
              .equals([friend.tripId, friend.id])
              .first();
            if (!existing) {
              await tripFriendsTable.add({
                id: `tf_${friend.id}`,
                tripId: friend.tripId,
                friendId: friend.id,
                createdAt: friend.createdAt,
                updatedAt: friend.updatedAt,
                archivedAt: friend.archivedAt ?? null,
              });
            }
          }
        }
      });

    this.version(3)
      .stores(V3_STORES)
      .upgrade(async (tx) => {
        await tx
          .table('expenses')
          .toCollection()
          .modify((expense: Record<string, unknown>) => {
            if (expense.paymentMode === undefined) {
              expense.paymentMode = null;
            }
          });
      });

    this.on('populate', async (tx) => {
      await tx.table('categories').bulkPut([...DEFAULT_CATEGORIES]);
    });
  }
}

export function createDatabase(databaseName: string = DEFAULT_DATABASE_NAME): SmartSplitBillsDB {
  return new SmartSplitBillsDB(databaseName);
}

/**
 * Ensures default categories exist without overwriting user-added/customized records.
 */
export async function ensureSeedCategories(
  db: SmartSplitBillsDB,
  coordinator: LedgerCoordinator = getDefaultLedgerCoordinator(),
): Promise<void> {
  await coordinator.runCoordinatedMutation('database.ensureSeedCategories', async () => {
    await db.transaction('rw', db.categories, async () => {
      for (const category of DEFAULT_CATEGORIES) {
        const existing = await db.categories.get(category.id);
        if (!existing) {
          await db.categories.put(category);
        }
      }
    });
  });
}

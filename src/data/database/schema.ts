import Dexie, { type Table } from 'dexie';
import {
  DEFAULT_CATEGORIES,
  inferDefaultCurrencyExponent,
  type Category,
  type Expense,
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
export const CURRENT_SCHEMA_VERSION = 2;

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

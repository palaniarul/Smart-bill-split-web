import type {
  Category,
  EntityId,
  Expense,
  ExpenseParticipant,
  Friend,
  Trip,
  TripFriend,
} from '../../domain/entities/types';
import {
  compareFriendIds,
  validateCustomSplitShares,
  validateExpenseInput,
  type ExpenseInput,
} from '../../domain/expenses/moneyAndSplits';
import {
  validateFriendInput,
  validateTripInput,
  type FriendInput,
  type TripInput,
} from '../../domain/validation/guards';
import {
  CURRENT_SCHEMA_VERSION,
  ensureSeedCategories,
  type SmartSplitBillsDB,
} from '../database/schema';
import {
  RepositoryValidationError,
  type CategoryRepository,
  type DatabaseHealthRepository,
  type DatabaseHealthSnapshot,
  type ExpenseRepository,
  type ExpenseWithParticipants,
  type FriendListOptions,
  type FriendRepository,
  type FriendWithLink,
  type TripRepository,
} from './interfaces';

function generateEntityId(): EntityId {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `id_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function nowUtcIso(): string {
  return new Date().toISOString();
}

function firstErrorMessage(errors: Readonly<Record<string, string>>, fallback: string): string {
  const first = Object.values(errors)[0];
  return first ?? fallback;
}

export class DexieTripRepository implements TripRepository {
  constructor(private readonly db: SmartSplitBillsDB) {}

  async getById(id: EntityId): Promise<Trip | undefined> {
    return this.db.trips.get(id);
  }

  async listAll(): Promise<readonly Trip[]> {
    const trips = await this.db.trips.toArray();
    return [...trips].sort((a, b) => {
      const aDate = a.startDate ?? '';
      const bDate = b.startDate ?? '';
      if (aDate !== bDate) {
        return bDate.localeCompare(aDate);
      }
      return b.createdAt.localeCompare(a.createdAt);
    });
  }

  async create(input: TripInput): Promise<Trip> {
    const validation = validateTripInput(input);
    if (!validation.ok) {
      throw new RepositoryValidationError(
        firstErrorMessage(validation.errors, 'Invalid trip details.'),
        validation.errors,
      );
    }

    const timestamp = nowUtcIso();
    const trip: Trip = {
      id: generateEntityId(),
      name: validation.value.name,
      description: validation.value.description,
      currencyCode: validation.value.currencyCode,
      currencyExponent: validation.value.currencyExponent,
      startDate: validation.value.startDate,
      endDate: validation.value.endDate,
      createdAt: timestamp,
      updatedAt: timestamp,
      archivedAt: null,
    };

    await this.db.transaction('rw', this.db.trips, async () => {
      await this.db.trips.add(trip);
    });
    return trip;
  }

  async update(id: EntityId, input: TripInput): Promise<Trip> {
    const validation = validateTripInput(input);
    if (!validation.ok) {
      throw new RepositoryValidationError(
        firstErrorMessage(validation.errors, 'Invalid trip details.'),
        validation.errors,
      );
    }

    return this.db.transaction('rw', this.db.trips, async () => {
      const existing = await this.db.trips.get(id);
      if (!existing) {
        throw new RepositoryValidationError('Trip not found.');
      }
      const updated: Trip = {
        ...existing,
        name: validation.value.name,
        description: validation.value.description,
        currencyCode: validation.value.currencyCode,
        currencyExponent: validation.value.currencyExponent,
        startDate: validation.value.startDate,
        endDate: validation.value.endDate,
        updatedAt: nowUtcIso(),
      };
      await this.db.trips.put(updated);
      return updated;
    });
  }
}

export class DexieFriendRepository implements FriendRepository {
  constructor(private readonly db: SmartSplitBillsDB) {}

  async getById(id: EntityId): Promise<Friend | undefined> {
    return this.db.friends.get(id);
  }

  async listAll(options: FriendListOptions = {}): Promise<readonly Friend[]> {
    const includeArchived = options.includeArchived ?? true;
    const all = await this.db.friends.toArray();
    const filtered = includeArchived ? all : all.filter((friend) => friend.archivedAt === null);
    return [...filtered].sort((a, b) => {
      const nameCompare = a.displayName.localeCompare(b.displayName, undefined, {
        sensitivity: 'base',
      });
      if (nameCompare !== 0) return nameCompare;
      return a.createdAt.localeCompare(b.createdAt);
    });
  }

  async listAllTripLinks(): Promise<readonly TripFriend[]> {
    return this.db.tripFriends.toArray();
  }

  async listByTrip(
    tripId: EntityId,
    options: FriendListOptions = {},
  ): Promise<readonly FriendWithLink[]> {
    const includeArchived = options.includeArchived ?? true;
    const links = await this.db.tripFriends.where('tripId').equals(tripId).toArray();
    if (links.length === 0) return [];

    const friendIds = links.map((link) => link.friendId);
    const friends = await this.db.friends.bulkGet(friendIds);
    const friendMap = new Map<EntityId, Friend>();
    for (const friend of friends) {
      if (friend) {
        friendMap.set(friend.id, friend);
      }
    }

    const joined: FriendWithLink[] = [];
    for (const link of links) {
      const friend = friendMap.get(link.friendId);
      if (!friend) continue;
      if (!includeArchived && friend.archivedAt !== null) continue;
      joined.push({ friend, link });
    }

    return joined.sort((a, b) => {
      const nameCompare = a.friend.displayName.localeCompare(b.friend.displayName, undefined, {
        sensitivity: 'base',
      });
      if (nameCompare !== 0) return nameCompare;
      return a.friend.createdAt.localeCompare(b.friend.createdAt);
    });
  }

  async listTripsForFriend(friendId: EntityId): Promise<readonly Trip[]> {
    const links = await this.db.tripFriends.where('friendId').equals(friendId).toArray();
    if (links.length === 0) return [];
    const trips = await this.db.trips.bulkGet(links.map((link) => link.tripId));
    return trips.filter((trip): trip is Trip => trip !== undefined);
  }

  async create(input: FriendInput): Promise<Friend> {
    const validation = validateFriendInput(input);
    if (!validation.ok) {
      throw new RepositoryValidationError(
        firstErrorMessage(validation.errors, 'Invalid friend details.'),
        validation.errors,
      );
    }

    const timestamp = nowUtcIso();
    const friend: Friend = {
      id: generateEntityId(),
      displayName: validation.value.displayName,
      paymentHandle: validation.value.paymentHandle,
      createdAt: timestamp,
      updatedAt: timestamp,
      archivedAt: null,
    };

    await this.db.transaction('rw', this.db.friends, async () => {
      await this.db.friends.add(friend);
    });
    return friend;
  }

  async update(id: EntityId, input: FriendInput): Promise<Friend> {
    const validation = validateFriendInput(input);
    if (!validation.ok) {
      throw new RepositoryValidationError(
        firstErrorMessage(validation.errors, 'Invalid friend details.'),
        validation.errors,
      );
    }

    return this.db.transaction('rw', this.db.friends, async () => {
      const existing = await this.db.friends.get(id);
      if (!existing) {
        throw new RepositoryValidationError('Friend not found.');
      }
      const updated: Friend = {
        ...existing,
        displayName: validation.value.displayName,
        paymentHandle: validation.value.paymentHandle,
        updatedAt: nowUtcIso(),
      };
      await this.db.friends.put(updated);
      return updated;
    });
  }

  async archive(id: EntityId): Promise<Friend> {
    return this.db.transaction('rw', this.db.friends, async () => {
      const existing = await this.db.friends.get(id);
      if (!existing) {
        throw new RepositoryValidationError('Friend not found.');
      }
      if (existing.archivedAt !== null) {
        return existing;
      }
      const timestamp = nowUtcIso();
      const archived: Friend = {
        ...existing,
        archivedAt: timestamp,
        updatedAt: timestamp,
      };
      await this.db.friends.put(archived);
      return archived;
    });
  }

  async restore(id: EntityId): Promise<Friend> {
    return this.db.transaction('rw', this.db.friends, async () => {
      const existing = await this.db.friends.get(id);
      if (!existing) {
        throw new RepositoryValidationError('Friend not found.');
      }
      if (existing.archivedAt === null) {
        return existing;
      }
      const restored: Friend = {
        ...existing,
        archivedAt: null,
        updatedAt: nowUtcIso(),
      };
      await this.db.friends.put(restored);
      return restored;
    });
  }

  async addToTrip(tripId: EntityId, friendId: EntityId): Promise<TripFriend> {
    return this.db.transaction(
      'rw',
      this.db.trips,
      this.db.friends,
      this.db.tripFriends,
      async () => {
        const trip = await this.db.trips.get(tripId);
        if (!trip) {
          throw new RepositoryValidationError('Trip not found.');
        }

        const friend = await this.db.friends.get(friendId);
        if (!friend) {
          throw new RepositoryValidationError('Friend not found.');
        }
        if (friend.archivedAt !== null) {
          throw new RepositoryValidationError(
            'Archived friends cannot be added to new trips. Restore the friend first.',
          );
        }

        const existingLink = await this.db.tripFriends
          .where('[tripId+friendId]')
          .equals([tripId, friendId])
          .first();
        if (existingLink) {
          throw new RepositoryValidationError('This friend is already part of the trip.');
        }

        const timestamp = nowUtcIso();
        const link: TripFriend = {
          id: generateEntityId(),
          tripId,
          friendId,
          createdAt: timestamp,
          updatedAt: timestamp,
          archivedAt: null,
        };
        await this.db.tripFriends.add(link);
        return link;
      },
    );
  }

  async createAndAddToTrip(tripId: EntityId, input: FriendInput): Promise<FriendWithLink> {
    const validation = validateFriendInput(input);
    if (!validation.ok) {
      throw new RepositoryValidationError(
        firstErrorMessage(validation.errors, 'Invalid friend details.'),
        validation.errors,
      );
    }

    return this.db.transaction(
      'rw',
      this.db.trips,
      this.db.friends,
      this.db.tripFriends,
      async () => {
        const trip = await this.db.trips.get(tripId);
        if (!trip) {
          throw new RepositoryValidationError('Trip not found.');
        }

        const timestamp = nowUtcIso();
        const friend: Friend = {
          id: generateEntityId(),
          displayName: validation.value.displayName,
          paymentHandle: validation.value.paymentHandle,
          createdAt: timestamp,
          updatedAt: timestamp,
          archivedAt: null,
        };
        const link: TripFriend = {
          id: generateEntityId(),
          tripId,
          friendId: friend.id,
          createdAt: timestamp,
          updatedAt: timestamp,
          archivedAt: null,
        };
        await this.db.friends.add(friend);
        await this.db.tripFriends.add(link);
        return { friend, link };
      },
    );
  }
}

export class DexieCategoryRepository implements CategoryRepository {
  constructor(private readonly db: SmartSplitBillsDB) {}

  async listAll(): Promise<readonly Category[]> {
    return this.db.categories.orderBy('sortOrder').toArray();
  }

  async getById(id: EntityId): Promise<Category | undefined> {
    return this.db.categories.get(id);
  }
}

function sortExpensesNewestFirst(expenses: readonly Expense[]): readonly Expense[] {
  return [...expenses].sort((a, b) => {
    if (a.expenseDate !== b.expenseDate) {
      return b.expenseDate.localeCompare(a.expenseDate);
    }
    return b.createdAt.localeCompare(a.createdAt);
  });
}

function sortParticipantsDeterministic(
  participants: readonly ExpenseParticipant[],
): readonly ExpenseParticipant[] {
  return [...participants].sort((a, b) => compareFriendIds(a.friendId, b.friendId));
}

export class DexieExpenseRepository implements ExpenseRepository {
  constructor(private readonly db: SmartSplitBillsDB) {}

  async getWithParticipants(expenseId: EntityId): Promise<ExpenseWithParticipants | undefined> {
    const expense = await this.db.expenses.get(expenseId);
    if (!expense) return undefined;
    const participants = await this.db.expenseParticipants
      .where('expenseId')
      .equals(expenseId)
      .toArray();
    return { expense, participants: sortParticipantsDeterministic(participants) };
  }

  async listByTrip(tripId: EntityId, includeDeleted = false): Promise<readonly Expense[]> {
    const rows = await this.db.expenses.where('tripId').equals(tripId).toArray();
    const filtered = includeDeleted ? rows : rows.filter((expense) => expense.deletedAt === null);
    return sortExpensesNewestFirst(filtered);
  }

  async listByTripWithParticipants(
    tripId: EntityId,
    includeDeleted = false,
  ): Promise<readonly ExpenseWithParticipants[]> {
    const expenses = await this.listByTrip(tripId, includeDeleted);
    if (expenses.length === 0) return [];
    const expenseIds = expenses.map((expense) => expense.id);
    const allParticipants = await this.db.expenseParticipants
      .where('expenseId')
      .anyOf(expenseIds)
      .toArray();

    const byExpenseId = new Map<EntityId, ExpenseParticipant[]>();
    for (const participant of allParticipants) {
      const list = byExpenseId.get(participant.expenseId) ?? [];
      list.push(participant);
      byExpenseId.set(participant.expenseId, list);
    }

    return expenses.map((expense) => ({
      expense,
      participants: sortParticipantsDeterministic(byExpenseId.get(expense.id) ?? []),
    }));
  }

  async create(input: ExpenseInput): Promise<ExpenseWithParticipants> {
    return this.db.transaction(
      'rw',
      [
        this.db.trips,
        this.db.friends,
        this.db.tripFriends,
        this.db.categories,
        this.db.expenses,
        this.db.expenseParticipants,
      ],
      async () => {
        const trip = await this.db.trips.get(input.tripId);
        if (!trip) {
          throw new RepositoryValidationError('Trip not found.', { tripId: 'Trip not found.' });
        }

        const links = await this.db.tripFriends.where('tripId').equals(trip.id).toArray();
        const linkedFriendIds = links.map((link) => link.friendId);
        const linkedFriends =
          linkedFriendIds.length > 0 ? await this.db.friends.bulkGet(linkedFriendIds) : [];
        const activeTripFriendIds = new Set<EntityId>();
        for (const friend of linkedFriends) {
          if (friend && friend.archivedAt === null) {
            activeTripFriendIds.add(friend.id);
          }
        }

        // Archived friends cannot be added to new expenses.
        if (linkedFriendIds.length > 0 && !activeTripFriendIds.has(input.payerFriendId)) {
          const payer = await this.db.friends.get(input.payerFriendId);
          if (payer && payer.archivedAt !== null && linkedFriendIds.includes(payer.id)) {
            throw new RepositoryValidationError(
              'Archived friends cannot be selected as payer for new expenses. Restore the friend first.',
              { payerFriendId: 'Archived friends cannot be selected for new expenses.' },
            );
          }
        }

        const allCategories = await this.db.categories.toArray();
        const validCategoryIds = new Set(allCategories.map((cat) => cat.id));

        const validation = validateExpenseInput(input, {
          tripCurrencyCode: trip.currencyCode,
          tripCurrencyExponent: trip.currencyExponent,
          allowedTripFriendIds: activeTripFriendIds,
          validCategoryIds,
        });
        if (!validation.ok) {
          throw new RepositoryValidationError(
            firstErrorMessage(validation.errors, 'Invalid expense details.'),
            validation.errors,
          );
        }

        const timestamp = nowUtcIso();
        const expenseId = generateEntityId();
        const expense: Expense = {
          id: expenseId,
          tripId: validation.value.tripId,
          description: validation.value.description,
          totalAmountMinor: validation.value.totalAmountMinor,
          currencyCode: validation.value.currencyCode,
          payerFriendId: validation.value.payerFriendId,
          expenseDate: validation.value.expenseDate,
          splitMethod: validation.value.splitMethod,
          categoryId: validation.value.categoryId,
          notes: validation.value.notes,
          createdAt: timestamp,
          updatedAt: timestamp,
          deletedAt: null,
        };

        const participants: ExpenseParticipant[] = validation.value.shares.map((share) => ({
          id: generateEntityId(),
          expenseId,
          friendId: share.friendId,
          shareAmountMinor: share.shareAmountMinor,
        }));

        await this.db.expenses.add(expense);
        await this.db.expenseParticipants.bulkAdd(participants);
        return { expense, participants: sortParticipantsDeterministic(participants) };
      },
    );
  }

  async update(expenseId: EntityId, input: ExpenseInput): Promise<ExpenseWithParticipants> {
    return this.db.transaction(
      'rw',
      [
        this.db.trips,
        this.db.friends,
        this.db.tripFriends,
        this.db.categories,
        this.db.expenses,
        this.db.expenseParticipants,
      ],
      async () => {
        const existing = await this.db.expenses.get(expenseId);
        if (!existing) {
          throw new RepositoryValidationError('Expense not found.');
        }
        if (existing.deletedAt !== null) {
          throw new RepositoryValidationError(
            'Deleted expenses cannot be edited. Restore the expense first.',
          );
        }
        if (input.tripId !== existing.tripId) {
          throw new RepositoryValidationError('Moving an expense to a different trip is not allowed.', {
            tripId: 'Cannot change the trip of an existing expense.',
          });
        }

        const trip = await this.db.trips.get(existing.tripId);
        if (!trip) {
          throw new RepositoryValidationError('Trip not found.');
        }

        const existingParticipants = await this.db.expenseParticipants
          .where('expenseId')
          .equals(expenseId)
          .toArray();
        const historicalFriendIds = new Set<EntityId>([
          existing.payerFriendId,
          ...existingParticipants.map((p) => p.friendId),
        ]);

        const links = await this.db.tripFriends.where('tripId').equals(trip.id).toArray();
        const linkedFriendIds = links.map((link) => link.friendId);
        const linkedFriends =
          linkedFriendIds.length > 0 ? await this.db.friends.bulkGet(linkedFriendIds) : [];

        // Allow active trip friends AND already-attached historical friends (even if archived).
        const allowedFriendIds = new Set<EntityId>();
        for (const friend of linkedFriends) {
          if (!friend) continue;
          if (friend.archivedAt === null || historicalFriendIds.has(friend.id)) {
            allowedFriendIds.add(friend.id);
          }
        }
        // Also retain historical links even if a friend record was migrated without a tripFriend link.
        for (const historicalId of historicalFriendIds) {
          allowedFriendIds.add(historicalId);
        }

        const allCategories = await this.db.categories.toArray();
        const validCategoryIds = new Set(allCategories.map((cat) => cat.id));

        const validation = validateExpenseInput(input, {
          tripCurrencyCode: trip.currencyCode,
          tripCurrencyExponent: trip.currencyExponent,
          allowedTripFriendIds: allowedFriendIds,
          validCategoryIds,
        });
        if (!validation.ok) {
          throw new RepositoryValidationError(
            firstErrorMessage(validation.errors, 'Invalid expense details.'),
            validation.errors,
          );
        }

        const updatedExpense: Expense = {
          ...existing,
          description: validation.value.description,
          totalAmountMinor: validation.value.totalAmountMinor,
          currencyCode: validation.value.currencyCode,
          payerFriendId: validation.value.payerFriendId,
          expenseDate: validation.value.expenseDate,
          splitMethod: validation.value.splitMethod,
          categoryId: validation.value.categoryId,
          notes: validation.value.notes,
          updatedAt: nowUtcIso(),
        };

        const updatedParticipants: ExpenseParticipant[] = validation.value.shares.map((share) => ({
          id: generateEntityId(),
          expenseId,
          friendId: share.friendId,
          shareAmountMinor: share.shareAmountMinor,
        }));

        await this.db.expenses.put(updatedExpense);
        await this.db.expenseParticipants.where('expenseId').equals(expenseId).delete();
        await this.db.expenseParticipants.bulkAdd(updatedParticipants);

        return {
          expense: updatedExpense,
          participants: sortParticipantsDeterministic(updatedParticipants),
        };
      },
    );
  }

  async softDelete(expenseId: EntityId): Promise<Expense> {
    return this.db.transaction('rw', this.db.expenses, async () => {
      const existing = await this.db.expenses.get(expenseId);
      if (!existing) {
        throw new RepositoryValidationError('Expense not found.');
      }
      if (existing.deletedAt !== null) {
        return existing;
      }
      const timestamp = nowUtcIso();
      const deleted: Expense = {
        ...existing,
        deletedAt: timestamp,
        updatedAt: timestamp,
      };
      await this.db.expenses.put(deleted);
      return deleted;
    });
  }

  async restore(expenseId: EntityId): Promise<Expense> {
    return this.db.transaction('rw', this.db.expenses, async () => {
      const existing = await this.db.expenses.get(expenseId);
      if (!existing) {
        throw new RepositoryValidationError('Expense not found.');
      }
      if (existing.deletedAt === null) {
        return existing;
      }
      const restored: Expense = {
        ...existing,
        deletedAt: null,
        updatedAt: nowUtcIso(),
      };
      await this.db.expenses.put(restored);
      return restored;
    });
  }

  async saveAtomic(record: ExpenseWithParticipants): Promise<void> {
    const { expense, participants } = record;
    await this.db.transaction(
      'rw',
      [this.db.trips, this.db.expenses, this.db.expenseParticipants],
      async () => {
        const trip = await this.db.trips.get(expense.tripId);
        if (!trip) {
          throw new RepositoryValidationError('Trip not found.');
        }
        const shareCheck = validateCustomSplitShares(
          expense.totalAmountMinor,
          participants.map((p) => ({
            friendId: p.friendId,
            shareAmountMinor: p.shareAmountMinor,
          })),
          trip.currencyCode,
          trip.currencyExponent,
        );
        if (!shareCheck.ok) {
          throw new RepositoryValidationError(
            firstErrorMessage(shareCheck.errors, 'Invalid participant shares.'),
            shareCheck.errors,
          );
        }
        const normalizedParticipants = participants.map((p) => ({
          ...p,
          expenseId: expense.id,
        }));
        await this.db.expenses.put(expense);
        await this.db.expenseParticipants.where('expenseId').equals(expense.id).delete();
        await this.db.expenseParticipants.bulkAdd(normalizedParticipants);
      },
    );
  }
}

export class DexieDatabaseHealthRepository implements DatabaseHealthRepository {
  constructor(private readonly db: SmartSplitBillsDB) {}

  async getHealthSnapshot(): Promise<DatabaseHealthSnapshot> {
    if (!this.db.isOpen()) {
      await this.db.open();
    }
    await ensureSeedCategories(this.db);

    const [trips, friends, tripFriends, categories, expenses, expenseParticipants, settlements] =
      await Promise.all([
        this.db.trips.count(),
        this.db.friends.count(),
        this.db.tripFriends.count(),
        this.db.categories.count(),
        this.db.expenses.count(),
        this.db.expenseParticipants.count(),
        this.db.settlements.count(),
      ]);

    return {
      databaseName: this.db.name,
      schemaVersion: this.db.verno || CURRENT_SCHEMA_VERSION,
      counts: {
        trips,
        friends,
        tripFriends,
        categories,
        expenses,
        expenseParticipants,
        settlements,
      },
    };
  }
}

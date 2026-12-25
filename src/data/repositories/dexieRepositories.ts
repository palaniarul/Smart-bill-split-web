import type {
  Category,
  EntityId,
  Expense,
  ExpenseParticipant,
  Friend,
  Settlement,
  Trip,
  TripFriend,
} from '../../domain/entities/types';
import {
  compareFriendIds,
  validateExpenseInput,
  type ExpenseInput,
} from '../../domain/expenses/moneyAndSplits';
import {
  findDuplicateSettlements,
  validateSettlementInput,
  type DuplicateSettlementCandidate,
  type SettlementInput,
} from '../../domain/settlements/settlementEngine';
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
  getDefaultLedgerCoordinator,
  type LedgerCoordinator,
} from '../coordination/ledgerCoordinator';
import { isCoordinationError } from '../../domain/backup/recoveryTypes';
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
  type SettlementRepository,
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
  constructor(
    private readonly db: SmartSplitBillsDB,
    private readonly coordinator: LedgerCoordinator = getDefaultLedgerCoordinator(),
  ) {}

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
    return this.coordinator.runCoordinatedMutation('trip.create', async () => {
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
    });
  }

  async hasLedgerHistory(tripId: EntityId): Promise<boolean> {
    const [expenseCount, settlementCount] = await Promise.all([
      this.db.expenses.where('tripId').equals(tripId).count(),
      this.db.settlements.where('tripId').equals(tripId).count(),
    ]);
    return expenseCount > 0 || settlementCount > 0;
  }

  async update(id: EntityId, input: TripInput): Promise<Trip> {
    return this.coordinator.runCoordinatedMutation('trip.update', async () => {
      const validation = validateTripInput(input);
      if (!validation.ok) {
        throw new RepositoryValidationError(
          firstErrorMessage(validation.errors, 'Invalid trip details.'),
          validation.errors,
        );
      }

      return this.db.transaction(
        'rw',
        [this.db.trips, this.db.expenses, this.db.settlements],
        async () => {
          const existing = await this.db.trips.get(id);
          if (!existing) {
            throw new RepositoryValidationError('Trip not found.');
          }

          const currencyChanged = validation.value.currencyCode !== existing.currencyCode;
          const exponentChanged = validation.value.currencyExponent !== existing.currencyExponent;
          if (currencyChanged || exponentChanged) {
            const [expenseCount, settlementCount] = await Promise.all([
              this.db.expenses.where('tripId').equals(id).count(),
              this.db.settlements.where('tripId').equals(id).count(),
            ]);
            if (expenseCount > 0 || settlementCount > 0) {
              const msg =
                'Trip currency cannot be changed after expenses or settlements have been recorded (including deleted records).';
              const fieldErrors: Record<string, string> = {};
              if (currencyChanged) fieldErrors.currencyCode = msg;
              if (exponentChanged) fieldErrors.currencyExponent = msg;
              throw new RepositoryValidationError(msg, fieldErrors);
            }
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
        },
      );
    });
  }
}

export class DexieFriendRepository implements FriendRepository {
  constructor(
    private readonly db: SmartSplitBillsDB,
    private readonly coordinator: LedgerCoordinator = getDefaultLedgerCoordinator(),
  ) {}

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
    return this.coordinator.runCoordinatedMutation('friend.create', async () => {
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
    });
  }

  async update(id: EntityId, input: FriendInput): Promise<Friend> {
    return this.coordinator.runCoordinatedMutation('friend.update', async () => {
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
    });
  }

  async archive(id: EntityId): Promise<Friend> {
    return this.coordinator.runCoordinatedMutation('friend.archive', async () =>
      this.db.transaction('rw', this.db.friends, async () => {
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
      }),
    );
  }

  async restore(id: EntityId): Promise<Friend> {
    return this.coordinator.runCoordinatedMutation('friend.restore', async () =>
      this.db.transaction('rw', this.db.friends, async () => {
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
      }),
    );
  }

  async addToTrip(tripId: EntityId, friendId: EntityId): Promise<TripFriend> {
    return this.coordinator.runCoordinatedMutation('friend.addToTrip', async () =>
      this.db.transaction(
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
      ),
    );
  }

  async createAndAddToTrip(tripId: EntityId, input: FriendInput): Promise<FriendWithLink> {
    return this.coordinator.runCoordinatedMutation('friend.createAndAddToTrip', async () => {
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
    });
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
  constructor(
    private readonly db: SmartSplitBillsDB,
    private readonly coordinator: LedgerCoordinator = getDefaultLedgerCoordinator(),
  ) {}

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
    return this.coordinator.runCoordinatedMutation('expense.create', async () =>
      this.db.transaction(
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
        if (trip.archivedAt !== null) {
          throw new RepositoryValidationError(
            'New expenses cannot be added to an archived trip.',
            { tripId: 'Trip is archived.' },
          );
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
    ),
    );
  }

  async update(expenseId: EntityId, input: ExpenseInput): Promise<ExpenseWithParticipants> {
    return this.coordinator.runCoordinatedMutation('expense.update', async () =>
      this.db.transaction(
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
    ),
    );
  }

  async softDelete(expenseId: EntityId): Promise<Expense> {
    return this.coordinator.runCoordinatedMutation('expense.softDelete', async () =>
      this.db.transaction('rw', this.db.expenses, async () => {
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
      }),
    );
  }

  async restore(expenseId: EntityId): Promise<Expense> {
    return this.coordinator.runCoordinatedMutation('expense.restore', async () =>
      this.db.transaction('rw', this.db.expenses, async () => {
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
      }),
    );
  }

  async saveAtomic(record: ExpenseWithParticipants): Promise<void> {
    const { expense, participants } = record;
    await this.coordinator.runCoordinatedMutation('expense.saveAtomic', async () =>
      this.db.transaction(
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
        const trip = await this.db.trips.get(expense.tripId);
        if (!trip) {
          throw new RepositoryValidationError('Trip not found.', { tripId: 'Trip not found.' });
        }

        const existing = await this.db.expenses.get(expense.id);
        if (!existing && trip.archivedAt !== null) {
          throw new RepositoryValidationError(
            'New expenses cannot be added to an archived trip.',
            { tripId: 'Trip is archived.' },
          );
        }
        if (existing && existing.tripId !== expense.tripId) {
          throw new RepositoryValidationError(
            'Moving an expense to a different trip is not allowed.',
            { tripId: 'Cannot change the trip of an existing expense.' },
          );
        }

        const links = await this.db.tripFriends.where('tripId').equals(trip.id).toArray();
        const linkedFriendIds = links.map((link) => link.friendId);
        const linkedFriends =
          linkedFriendIds.length > 0 ? await this.db.friends.bulkGet(linkedFriendIds) : [];

        const allowedFriendIds = new Set<EntityId>();
        const archivedTripFriendIds = new Set<EntityId>();
        for (const friend of linkedFriends) {
          if (!friend) continue;
          if (friend.archivedAt === null) {
            allowedFriendIds.add(friend.id);
          } else {
            archivedTripFriendIds.add(friend.id);
          }
        }

        // Preserve legitimate historical references (including archived friends) on existing expenses.
        if (existing) {
          const existingParticipants = await this.db.expenseParticipants
            .where('expenseId')
            .equals(existing.id)
            .toArray();
          const historicalFriendIds = new Set<EntityId>([
            existing.payerFriendId,
            ...existingParticipants.map((p) => p.friendId),
          ]);
          for (const historicalId of historicalFriendIds) {
            allowedFriendIds.add(historicalId);
          }
        } else {
          if (archivedTripFriendIds.has(expense.payerFriendId)) {
            throw new RepositoryValidationError(
              'Archived friends cannot be selected as payer for new expenses. Restore the friend first.',
              { payerFriendId: 'Archived friends cannot be selected for new expenses.' },
            );
          }
          for (const participant of participants) {
            if (archivedTripFriendIds.has(participant.friendId)) {
              throw new RepositoryValidationError(
                'Archived friends cannot be added to new expenses. Restore the friend first.',
                { participants: 'Archived friends cannot be added to new expenses.' },
              );
            }
          }
        }

        const allCategories = await this.db.categories.toArray();
        const validCategoryIds = new Set(allCategories.map((cat) => cat.id));

        const validation = validateExpenseInput(
          {
            tripId: expense.tripId,
            description: expense.description,
            totalAmountMinor: expense.totalAmountMinor,
            currencyCode: expense.currencyCode,
            payerFriendId: expense.payerFriendId,
            expenseDate: expense.expenseDate,
            splitMethod: expense.splitMethod,
            categoryId: expense.categoryId,
            notes: expense.notes,
            participants: participants.map((p) => ({
              friendId: p.friendId,
              shareAmountMinor: p.shareAmountMinor,
            })),
          },
          {
            tripCurrencyCode: trip.currencyCode,
            tripCurrencyExponent: trip.currencyExponent,
            allowedTripFriendIds: allowedFriendIds,
            validCategoryIds,
          },
        );
        if (!validation.ok) {
          throw new RepositoryValidationError(
            firstErrorMessage(validation.errors, 'Invalid expense details.'),
            validation.errors,
          );
        }

        // Always persist domain-normalized shares:
        // - EQUAL: deterministically computed via computeEqualSplitShares (ascending friendId, +1 to first r).
        // - CUSTOM: strictly validated positive shares summing exactly to totalAmountMinor.
        const participantIdByFriendId = new Map<EntityId, EntityId>();
        for (const p of participants) {
          participantIdByFriendId.set(p.friendId, p.id);
        }

        const normalizedExpense: Expense = {
          ...expense,
          description: validation.value.description,
          totalAmountMinor: validation.value.totalAmountMinor,
          currencyCode: validation.value.currencyCode,
          payerFriendId: validation.value.payerFriendId,
          expenseDate: validation.value.expenseDate,
          splitMethod: validation.value.splitMethod,
          categoryId: validation.value.categoryId,
          notes: validation.value.notes,
        };
        const normalizedParticipants: ExpenseParticipant[] = validation.value.shares.map(
          (share) => ({
            id: participantIdByFriendId.get(share.friendId) || generateEntityId(),
            expenseId: expense.id,
            friendId: share.friendId,
            shareAmountMinor: share.shareAmountMinor,
          }),
        );
        await this.db.expenses.put(normalizedExpense);
        await this.db.expenseParticipants.where('expenseId').equals(expense.id).delete();
        await this.db.expenseParticipants.bulkAdd(normalizedParticipants);
      },
    ),
    );
  }
}

function sortSettlementsNewestFirst(settlements: readonly Settlement[]): readonly Settlement[] {
  return [...settlements].sort((a, b) => {
    if (a.settlementDate !== b.settlementDate) {
      return b.settlementDate.localeCompare(a.settlementDate);
    }
    return b.createdAt.localeCompare(a.createdAt);
  });
}

export class DexieSettlementRepository implements SettlementRepository {
  constructor(
    private readonly db: SmartSplitBillsDB,
    private readonly coordinator: LedgerCoordinator = getDefaultLedgerCoordinator(),
  ) {}

  async getById(id: EntityId): Promise<Settlement | undefined> {
    return this.db.settlements.get(id);
  }

  async listByTrip(tripId: EntityId, includeDeleted = false): Promise<readonly Settlement[]> {
    const rows = await this.db.settlements.where('tripId').equals(tripId).toArray();
    const filtered = includeDeleted ? rows : rows.filter((item) => item.deletedAt === null);
    return sortSettlementsNewestFirst(filtered);
  }

  async findDuplicates(candidate: DuplicateSettlementCandidate): Promise<readonly Settlement[]> {
    const matches = await this.db.settlements
      .where('[tripId+fromFriendId+toFriendId+amountMinor+settlementDate]')
      .equals([
        candidate.tripId,
        candidate.fromFriendId,
        candidate.toFriendId,
        candidate.amountMinor,
        candidate.settlementDate,
      ])
      .toArray();
    return sortSettlementsNewestFirst(findDuplicateSettlements(matches, candidate));
  }

  async create(input: SettlementInput, idempotencyId?: EntityId): Promise<Settlement> {
    const trimmedId = idempotencyId?.trim() ?? '';
    const targetId = trimmedId.length > 0 ? trimmedId : generateEntityId();

    return this.coordinator.runCoordinatedMutation('settlement.create', async () =>
      this.db.transaction(
        'rw',
        [this.db.trips, this.db.friends, this.db.tripFriends, this.db.settlements],
      async () => {
        if (trimmedId.length > 0) {
          const existing = await this.db.settlements.get(trimmedId);
          if (existing) {
            return existing;
          }
        }

        const trip = await this.db.trips.get(input.tripId);
        if (!trip) {
          throw new RepositoryValidationError('Trip not found.', { tripId: 'Trip not found.' });
        }
        if (trip.archivedAt !== null) {
          throw new RepositoryValidationError(
            'New settlements cannot be added to an archived trip.',
            { tripId: 'Trip is archived.' },
          );
        }

        const links = await this.db.tripFriends.where('tripId').equals(trip.id).toArray();
        const linkedFriendIds = links.map((link) => link.friendId);
        const linkedFriends =
          linkedFriendIds.length > 0 ? await this.db.friends.bulkGet(linkedFriendIds) : [];
        const activeTripFriendIds = new Set<EntityId>();
        const archivedTripFriendIds = new Set<EntityId>();
        for (const friend of linkedFriends) {
          if (!friend) continue;
          if (friend.archivedAt === null) {
            activeTripFriendIds.add(friend.id);
          } else {
            archivedTripFriendIds.add(friend.id);
          }
        }

        if (archivedTripFriendIds.has(input.fromFriendId)) {
          throw new RepositoryValidationError(
            'Archived friends cannot be selected as sender for new settlements. Restore the friend first.',
            { fromFriendId: 'Archived friends cannot be selected for new settlements.' },
          );
        }
        if (archivedTripFriendIds.has(input.toFriendId)) {
          throw new RepositoryValidationError(
            'Archived friends cannot be selected as receiver for new settlements. Restore the friend first.',
            { toFriendId: 'Archived friends cannot be selected for new settlements.' },
          );
        }

        const validation = validateSettlementInput(input, {
          tripCurrencyCode: trip.currencyCode,
          allowedTripFriendIds: activeTripFriendIds,
        });
        if (!validation.ok) {
          throw new RepositoryValidationError(
            firstErrorMessage(validation.errors, 'Invalid settlement details.'),
            validation.errors,
          );
        }

        const timestamp = nowUtcIso();
        const settlement: Settlement = {
          id: targetId,
          tripId: validation.value.tripId,
          fromFriendId: validation.value.fromFriendId,
          toFriendId: validation.value.toFriendId,
          amountMinor: validation.value.amountMinor,
          currencyCode: validation.value.currencyCode,
          settlementDate: validation.value.settlementDate,
          paymentMethod: validation.value.paymentMethod,
          reference: validation.value.reference,
          notes: validation.value.notes,
          status: 'RECORDED',
          createdAt: timestamp,
          updatedAt: timestamp,
          deletedAt: null,
        };

        await this.db.settlements.add(settlement);
        return settlement;
      },
    ),
    );
  }

  async softDelete(settlementId: EntityId): Promise<Settlement> {
    return this.coordinator.runCoordinatedMutation('settlement.softDelete', async () =>
      this.db.transaction('rw', this.db.settlements, async () => {
        const existing = await this.db.settlements.get(settlementId);
        if (!existing) {
          throw new RepositoryValidationError('Settlement not found.');
        }
        if (existing.deletedAt !== null) {
          return existing;
        }
        const timestamp = nowUtcIso();
        const deleted: Settlement = {
          ...existing,
          deletedAt: timestamp,
          updatedAt: timestamp,
        };
        await this.db.settlements.put(deleted);
        return deleted;
      }),
    );
  }

  async restore(settlementId: EntityId): Promise<Settlement> {
    return this.coordinator.runCoordinatedMutation('settlement.restore', async () =>
      this.db.transaction('rw', this.db.settlements, async () => {
        const existing = await this.db.settlements.get(settlementId);
        if (!existing) {
          throw new RepositoryValidationError('Settlement not found.');
        }
        if (existing.deletedAt === null) {
          return existing;
        }
        const restored: Settlement = {
          ...existing,
          deletedAt: null,
          updatedAt: nowUtcIso(),
        };
        await this.db.settlements.put(restored);
        return restored;
      }),
    );
  }

  async save(settlement: Settlement): Promise<void> {
    await this.coordinator.runCoordinatedMutation('settlement.save', async () =>
      this.db.transaction(
        'rw',
        [this.db.trips, this.db.friends, this.db.tripFriends, this.db.settlements],
      async () => {
        const trip = await this.db.trips.get(settlement.tripId);
        if (!trip) {
          throw new RepositoryValidationError('Trip not found.', { tripId: 'Trip not found.' });
        }

        const existing = await this.db.settlements.get(settlement.id);
        if (!existing && trip.archivedAt !== null) {
          throw new RepositoryValidationError(
            'New settlements cannot be added to an archived trip.',
            { tripId: 'Trip is archived.' },
          );
        }
        if (existing && existing.tripId !== settlement.tripId) {
          throw new RepositoryValidationError(
            'Moving a settlement to a different trip is not allowed.',
            { tripId: 'Cannot change the trip of an existing settlement.' },
          );
        }

        const links = await this.db.tripFriends.where('tripId').equals(trip.id).toArray();
        const linkedFriendIds = links.map((link) => link.friendId);
        const linkedFriends =
          linkedFriendIds.length > 0 ? await this.db.friends.bulkGet(linkedFriendIds) : [];

        const allowedFriendIds = new Set<EntityId>();
        const archivedTripFriendIds = new Set<EntityId>();
        for (const friend of linkedFriends) {
          if (!friend) continue;
          if (friend.archivedAt === null) {
            allowedFriendIds.add(friend.id);
          } else {
            archivedTripFriendIds.add(friend.id);
          }
        }

        if (existing) {
          allowedFriendIds.add(existing.fromFriendId);
          allowedFriendIds.add(existing.toFriendId);
        } else {
          if (archivedTripFriendIds.has(settlement.fromFriendId)) {
            throw new RepositoryValidationError(
              'Archived friends cannot be selected as sender for new settlements. Restore the friend first.',
              { fromFriendId: 'Archived friends cannot be selected for new settlements.' },
            );
          }
          if (archivedTripFriendIds.has(settlement.toFriendId)) {
            throw new RepositoryValidationError(
              'Archived friends cannot be selected as receiver for new settlements. Restore the friend first.',
              { toFriendId: 'Archived friends cannot be selected for new settlements.' },
            );
          }
        }

        const validation = validateSettlementInput(
          {
            tripId: settlement.tripId,
            fromFriendId: settlement.fromFriendId,
            toFriendId: settlement.toFriendId,
            amountMinor: settlement.amountMinor,
            currencyCode: settlement.currencyCode,
            settlementDate: settlement.settlementDate,
            paymentMethod: settlement.paymentMethod,
            reference: settlement.reference,
            notes: settlement.notes,
          },
          {
            tripCurrencyCode: trip.currencyCode,
            allowedTripFriendIds: allowedFriendIds,
          },
        );
        if (!validation.ok) {
          throw new RepositoryValidationError(
            firstErrorMessage(validation.errors, 'Invalid settlement details.'),
            validation.errors,
          );
        }

        await this.db.settlements.put({
          ...settlement,
          currencyCode: validation.value.currencyCode,
          settlementDate: validation.value.settlementDate,
          reference: validation.value.reference,
          notes: validation.value.notes,
          status: 'RECORDED',
        });
      },
    ),
    );
  }
}

export class DexieDatabaseHealthRepository implements DatabaseHealthRepository {
  constructor(
    private readonly db: SmartSplitBillsDB,
    private readonly coordinator: LedgerCoordinator = getDefaultLedgerCoordinator(),
  ) {}

  async getHealthSnapshot(): Promise<DatabaseHealthSnapshot> {
    if (!this.db.isOpen()) {
      await this.db.open();
    }
    try {
      await ensureSeedCategories(this.db, this.coordinator);
    } catch (error) {
      // Read-only health checks and external backup export must stay available
      // even when coordinated writes are paused.
      if (!isCoordinationError(error)) {
        throw error;
      }
    }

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

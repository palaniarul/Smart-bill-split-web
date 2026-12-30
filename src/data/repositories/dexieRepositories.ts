import type {
  CashPoolContribution,
  Category,
  EntityId,
  Expense,
  ExpenseFundingAllocation,
  ExpenseParticipant,
  ExpensePaymentMode,
  Friend,
  FundingSourceType,
  Settlement,
  Trip,
  TripFriend,
} from '../../domain/entities/types';
import {
  buildFriendPoolAllocationKey,
  calculateFriendPoolBalance,
  calculateTripCashPoolSummary,
  evaluateTripFriendEligibility,
  sortAllocationsDeterministic,
  sortContributionsDeterministic,
  validateContributionInput,
  validateContributionUpdateInput,
  validateExpenseFunding,
  type CashPoolContributionInput,
  type CashPoolContributionUpdateInput,
  type ExpenseFundingAllocationInput,
} from '../../domain/cashPool/cashPoolEngine';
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
  type CashPoolRepository,
  type CategoryRepository,
  type DatabaseHealthRepository,
  type DatabaseHealthSnapshot,
  type ExpenseFundingOptions,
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
    const [expenseCount, settlementCount, contributionCount] = await Promise.all([
      this.db.expenses.where('tripId').equals(tripId).count(),
      this.db.settlements.where('tripId').equals(tripId).count(),
      this.db.cashPoolContributions.where('tripId').equals(tripId).count(),
    ]);
    return expenseCount > 0 || settlementCount > 0 || contributionCount > 0;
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
        [
          this.db.trips,
          this.db.expenses,
          this.db.settlements,
          this.db.cashPoolContributions,
        ],
        async () => {
          const existing = await this.db.trips.get(id);
          if (!existing) {
            throw new RepositoryValidationError('Trip not found.');
          }

          const currencyChanged = validation.value.currencyCode !== existing.currencyCode;
          const exponentChanged = validation.value.currencyExponent !== existing.currencyExponent;
          if (currencyChanged || exponentChanged) {
            const [expenseCount, settlementCount, contributionCount] = await Promise.all([
              this.db.expenses.where('tripId').equals(id).count(),
              this.db.settlements.where('tripId').equals(id).count(),
              this.db.cashPoolContributions.where('tripId').equals(id).count(),
            ]);
            if (expenseCount > 0 || settlementCount > 0 || contributionCount > 0) {
              const msg =
                'Trip currency cannot be changed after expenses, settlements, or Cash Pool contributions have been recorded (including deleted records).';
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

  async create(
    input: ExpenseInput,
    fundingOptions?: ExpenseFundingOptions,
  ): Promise<ExpenseWithParticipants> {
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
          this.db.cashPoolContributions,
          this.db.expenseFundingAllocations,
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
          const linkByFriendId = new Map<EntityId, TripFriend>();
          const linkedFriendIds: EntityId[] = [];
          for (const link of links) {
            linkByFriendId.set(link.friendId, link);
            linkedFriendIds.push(link.friendId);
          }
          const linkedFriends =
            linkedFriendIds.length > 0 ? await this.db.friends.bulkGet(linkedFriendIds) : [];
          const friendById = new Map<EntityId, Friend>();
          const activeTripFriendIds = new Set<EntityId>();
          for (const friend of linkedFriends) {
            if (!friend) continue;
            friendById.set(friend.id, friend);
            if (friend.archivedAt === null) {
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

          const expenseId = generateEntityId();
          const rawAllocations = fundingOptions?.fundingAllocations ?? [];
          const requestedPaymentMode = fundingOptions?.paymentMode ?? null;

          // Load pool state strictly inside the overlapping 'rw' transaction.
          let availablePoolByFriendId = new Map<EntityId, number>();
          if (rawAllocations.length > 0) {
            const [tripContributions, tripExpenses, tripAllocations] = await Promise.all([
              this.db.cashPoolContributions.where('tripId').equals(trip.id).toArray(),
              this.db.expenses.where('tripId').equals(trip.id).toArray(),
              this.db.expenseFundingAllocations.where('[tripId+sourceType]').equals([trip.id, 'FRIEND_POOL']).toArray(),
            ]);
            const summary = calculateTripCashPoolSummary({
              trip,
              contributions: tripContributions,
              expenses: tripExpenses,
              allocations: tripAllocations,
            });
            availablePoolByFriendId = new Map(
              summary.rows.map((row) => [row.friendId, row.availableMinor]),
            );
          }

          const fundingValidation = validateExpenseFunding({
            expenseId,
            expenseTotalAmountMinor: validation.value.totalAmountMinor,
            expensePaymentMode: requestedPaymentMode,
            allocations: rawAllocations,
            availablePoolByFriendId,
            checkFriendEligibility: (friendId) => {
              // Dual archive check required for ALL new Cash Pool & identified PERSONAL funding.
              const eligibility = evaluateTripFriendEligibility(
                friendById.get(friendId),
                linkByFriendId.get(friendId),
              );
              return eligibility.isEligibleForNewFunding
                ? { ok: true }
                : { ok: false, reason: eligibility.reason ?? 'Friend is not eligible for new funding.' };
            },
          });
          if (!fundingValidation.ok) {
            throw new RepositoryValidationError(
              firstErrorMessage(fundingValidation.errors, 'Invalid funding allocation details.'),
              fundingValidation.errors,
            );
          }

          const timestamp = nowUtcIso();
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
            paymentMode: fundingValidation.value.paymentMode,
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

          const allocations: ExpenseFundingAllocation[] = fundingValidation.value.allocations.map(
            (item) => ({
              id: generateEntityId(),
              expenseId,
              tripId: trip.id,
              sourceType: item.sourceType,
              contributorFriendId: item.contributorFriendId,
              amountMinor: item.amountMinor,
              paymentMode: item.paymentMode,
              createdAt: timestamp,
              updatedAt: timestamp,
            }),
          );

          await this.db.expenses.add(expense);
          await this.db.expenseParticipants.bulkAdd(participants);
          if (allocations.length > 0) {
            await this.db.expenseFundingAllocations.bulkAdd(allocations);
          }
          return { expense, participants: sortParticipantsDeterministic(participants) };
        },
      ),
    );
  }

  async update(
    expenseId: EntityId,
    input: ExpenseInput,
    fundingOptions?: ExpenseFundingOptions,
  ): Promise<ExpenseWithParticipants> {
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
          this.db.cashPoolContributions,
          this.db.expenseFundingAllocations,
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
          const linkByFriendId = new Map<EntityId, TripFriend>();
          const linkedFriendIds: EntityId[] = [];
          for (const link of links) {
            linkByFriendId.set(link.friendId, link);
            linkedFriendIds.push(link.friendId);
          }
          const linkedFriends =
            linkedFriendIds.length > 0 ? await this.db.friends.bulkGet(linkedFriendIds) : [];
          const friendById = new Map<EntityId, Friend>();

          // Allow active trip friends AND already-attached historical friends (even if archived).
          const allowedFriendIds = new Set<EntityId>();
          for (const friend of linkedFriends) {
            if (!friend) continue;
            friendById.set(friend.id, friend);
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

          const existingAllocations = await this.db.expenseFundingAllocations
            .where('expenseId')
            .equals(expenseId)
            .toArray();

          const timestamp = nowUtcIso();
          let resolvedPaymentMode: ExpensePaymentMode | null = existing.paymentMode ?? null;
          let shouldReplaceAllocations = false;
          let nextAllocations: ExpenseFundingAllocation[] = [];

          if (fundingOptions === undefined) {
            // Preserve existing paymentMode & allocations when caller omits fundingOptions.
            if (existingAllocations.length > 0) {
              const existingSum = existingAllocations.reduce((sum, row) => sum + row.amountMinor, 0);
              if (existingSum !== validation.value.totalAmountMinor) {
                throw new RepositoryValidationError(
                  `Expense total (${validation.value.totalAmountMinor}) does not match existing funding allocations (${existingSum}). Provide updated funding allocations.`,
                  { fundingAllocations: 'Updated funding allocations are required when changing the total of a funded expense.' },
                );
              }
              resolvedPaymentMode = null;
            }
          } else {
            shouldReplaceAllocations = true;
            const replacementAllocations = fundingOptions.fundingAllocations ?? [];
            const requestedPaymentMode = fundingOptions.paymentMode ?? null;

            const historicalAllocationKeys = new Set<string>(
              existingAllocations.map((row) =>
                row.sourceType === 'FRIEND_POOL' && row.contributorFriendId !== null
                  ? buildFriendPoolAllocationKey(expenseId, row.contributorFriendId, row.paymentMode)
                  : `PERSONAL\u0000${row.contributorFriendId ?? '__NULL__'}`
              ),
            );

            let availablePoolByFriendId = new Map<EntityId, number>();
            if (replacementAllocations.length > 0) {
              const [tripContributions, tripExpenses, tripAllocations] = await Promise.all([
                this.db.cashPoolContributions.where('tripId').equals(trip.id).toArray(),
                this.db.expenses.where('tripId').equals(trip.id).toArray(),
                this.db.expenseFundingAllocations.where('[tripId+sourceType]').equals([trip.id, 'FRIEND_POOL']).toArray(),
              ]);
              // Exclude this expense's previous allocations before validating replacement allocations.
              const summary = calculateTripCashPoolSummary({
                trip,
                contributions: tripContributions,
                expenses: tripExpenses,
                allocations: tripAllocations,
                excludeExpenseId: expenseId,
              });
              availablePoolByFriendId = new Map(
                summary.rows.map((row) => [row.friendId, row.availableMinor]),
              );
            }

            const fundingValidation = validateExpenseFunding({
              expenseId,
              expenseTotalAmountMinor: validation.value.totalAmountMinor,
              expensePaymentMode: requestedPaymentMode,
              allocations: replacementAllocations,
              availablePoolByFriendId,
              checkFriendEligibility: (
                friendId: EntityId,
                sourceType: FundingSourceType,
                paymentMode: ExpensePaymentMode | null,
              ) => {
                const key =
                  sourceType === 'FRIEND_POOL'
                    ? buildFriendPoolAllocationKey(expenseId, friendId, paymentMode)
                    : `PERSONAL\u0000${friendId}`;
                if (historicalAllocationKeys.has(key)) {
                  return { ok: true };
                }
                const eligibility = evaluateTripFriendEligibility(
                  friendById.get(friendId),
                  linkByFriendId.get(friendId),
                );
                return eligibility.isEligibleForNewFunding
                  ? { ok: true }
                  : {
                      ok: false,
                      reason: eligibility.reason ?? 'Friend is not eligible for new funding.',
                    };
              },
            });
            if (!fundingValidation.ok) {
              throw new RepositoryValidationError(
                firstErrorMessage(fundingValidation.errors, 'Invalid funding allocation details.'),
                fundingValidation.errors,
              );
            }

            resolvedPaymentMode = fundingValidation.value.paymentMode;
            nextAllocations = fundingValidation.value.allocations.map((item) => ({
              id: generateEntityId(),
              expenseId,
              tripId: trip.id,
              sourceType: item.sourceType,
              contributorFriendId: item.contributorFriendId,
              amountMinor: item.amountMinor,
              paymentMode: item.paymentMode,
              createdAt: timestamp,
              updatedAt: timestamp,
            }));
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
            paymentMode: resolvedPaymentMode,
            updatedAt: timestamp,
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
          if (shouldReplaceAllocations) {
            await this.db.expenseFundingAllocations.where('expenseId').equals(expenseId).delete();
            if (nextAllocations.length > 0) {
              await this.db.expenseFundingAllocations.bulkAdd(nextAllocations);
            }
          }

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
      this.db.transaction(
        'rw',
        [
          this.db.expenses,
          this.db.cashPoolContributions,
          this.db.expenseFundingAllocations,
        ],
        async () => {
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
          // Allocation rows stay intact for audit/restore; derived pool balances release automatically.
          await this.db.expenses.put(deleted);
          return deleted;
        },
      ),
    );
  }

  async restore(expenseId: EntityId): Promise<Expense> {
    return this.coordinator.runCoordinatedMutation('expense.restore', async () =>
      this.db.transaction(
        'rw',
        [
          this.db.trips,
          this.db.friends,
          this.db.tripFriends,
          this.db.expenses,
          this.db.cashPoolContributions,
          this.db.expenseFundingAllocations,
        ],
        async () => {
          const existing = await this.db.expenses.get(expenseId);
          if (!existing) {
            throw new RepositoryValidationError('Expense not found.');
          }
          if (existing.deletedAt === null) {
            return existing;
          }

          const storedAllocations = await this.db.expenseFundingAllocations
            .where('expenseId')
            .equals(expenseId)
            .toArray();
          const poolAllocations = storedAllocations.filter(
            (row) => row.sourceType === 'FRIEND_POOL' && row.contributorFriendId !== null,
          );
          if (poolAllocations.length > 0) {
            const trip = await this.db.trips.get(existing.tripId);
            if (!trip) {
              throw new RepositoryValidationError('Trip not found.');
            }
            const [tripContributions, tripExpenses, tripAllocations] = await Promise.all([
              this.db.cashPoolContributions.where('tripId').equals(trip.id).toArray(),
              this.db.expenses.where('tripId').equals(trip.id).toArray(),
              this.db.expenseFundingAllocations.where('[tripId+sourceType]').equals([trip.id, 'FRIEND_POOL']).toArray(),
            ]);
            // Compute available pool balances excluding this currently-deleted expense.
            const summary = calculateTripCashPoolSummary({
              trip,
              contributions: tripContributions,
              expenses: tripExpenses,
              allocations: tripAllocations,
              excludeExpenseId: expenseId,
            });
            const neededByFriend = new Map<EntityId, number>();
            for (const row of poolAllocations) {
              const fid = row.contributorFriendId!;
              neededByFriend.set(fid, (neededByFriend.get(fid) ?? 0) + row.amountMinor);
            }
            for (const [friendId, neededMinor] of neededByFriend.entries()) {
              const availableMinor = summary.balancesByFriendId.get(friendId)?.availableMinor ?? 0;
              if (availableMinor - neededMinor < 0) {
                throw new RepositoryValidationError(
                  `Cannot restore expense because Cash Pool balance for contributor "${friendId}" is insufficient (available: ${availableMinor}, required: ${neededMinor}).`,
                  { fundingAllocations: 'Insufficient Cash Pool balance to restore this expense.' },
                );
              }
            }
          }

          const restored: Expense = {
            ...existing,
            deletedAt: null,
            updatedAt: nowUtcIso(),
          };
          await this.db.expenses.put(restored);
          return restored;
        },
      ),
    );
  }

  async saveAtomic(
    record: ExpenseWithParticipants,
    fundingAllocations?: readonly ExpenseFundingAllocationInput[],
  ): Promise<void> {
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
          this.db.cashPoolContributions,
          this.db.expenseFundingAllocations,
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
          const linkByFriendId = new Map<EntityId, TripFriend>();
          const linkedFriendIds: EntityId[] = [];
          for (const link of links) {
            linkByFriendId.set(link.friendId, link);
            linkedFriendIds.push(link.friendId);
          }
          const linkedFriends =
            linkedFriendIds.length > 0 ? await this.db.friends.bulkGet(linkedFriendIds) : [];
          const friendById = new Map<EntityId, Friend>();

          const allowedFriendIds = new Set<EntityId>();
          const archivedTripFriendIds = new Set<EntityId>();
          for (const friend of linkedFriends) {
            if (!friend) continue;
            friendById.set(friend.id, friend);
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

          const existingAllocations = await this.db.expenseFundingAllocations
            .where('expenseId')
            .equals(expense.id)
            .toArray();

          const explicitPaymentMode: ExpensePaymentMode | null =
            expense.paymentMode === undefined ? null : expense.paymentMode;

          let resolvedPaymentMode: ExpensePaymentMode | null = explicitPaymentMode;
          let shouldReplaceAllocations = false;
          let nextAllocations: ExpenseFundingAllocation[] = [];

          if (fundingAllocations === undefined) {
            // Preserve existing allocations, but enforce consistency against saved paymentMode and total.
            if (existingAllocations.length > 0) {
              if (explicitPaymentMode !== null) {
                throw new RepositoryValidationError(
                  'An expense with funding allocations must set expense-level paymentMode to null so payment-mode reporting cannot contradict allocation payment modes.',
                  { paymentMode: 'Expense paymentMode must be null when funding allocations exist.' },
                );
              }
              const existingSum = existingAllocations.reduce((sum, row) => sum + row.amountMinor, 0);
              if (existingSum !== validation.value.totalAmountMinor) {
                throw new RepositoryValidationError(
                  `Expense total (${validation.value.totalAmountMinor}) does not match existing funding allocations (${existingSum}).`,
                  { fundingAllocations: 'Existing funding allocations must match the expense total.' },
                );
              }
              resolvedPaymentMode = null;
            }
          } else {
            shouldReplaceAllocations = true;
            const historicalAllocationKeys = new Set<string>(
              existingAllocations.map((row) =>
                row.sourceType === 'FRIEND_POOL' && row.contributorFriendId !== null
                  ? buildFriendPoolAllocationKey(expense.id, row.contributorFriendId, row.paymentMode)
                  : `PERSONAL\u0000${row.contributorFriendId ?? '__NULL__'}`
              ),
            );

            let availablePoolByFriendId = new Map<EntityId, number>();
            if (fundingAllocations.length > 0) {
              const [tripContributions, tripExpenses, tripAllocations] = await Promise.all([
                this.db.cashPoolContributions.where('tripId').equals(trip.id).toArray(),
                this.db.expenses.where('tripId').equals(trip.id).toArray(),
                this.db.expenseFundingAllocations.where('[tripId+sourceType]').equals([trip.id, 'FRIEND_POOL']).toArray(),
              ]);
              const summary = calculateTripCashPoolSummary({
                trip,
                contributions: tripContributions,
                expenses: tripExpenses,
                allocations: tripAllocations,
                excludeExpenseId: expense.id,
              });
              availablePoolByFriendId = new Map(
                summary.rows.map((row) => [row.friendId, row.availableMinor]),
              );
            }

            const fundingValidation = validateExpenseFunding({
              expenseId: expense.id,
              expenseTotalAmountMinor: validation.value.totalAmountMinor,
              expensePaymentMode: explicitPaymentMode,
              allocations: fundingAllocations,
              availablePoolByFriendId,
              checkFriendEligibility: (
                friendId: EntityId,
                sourceType: FundingSourceType,
                paymentMode: ExpensePaymentMode | null,
              ) => {
                const key =
                  sourceType === 'FRIEND_POOL'
                    ? buildFriendPoolAllocationKey(expense.id, friendId, paymentMode)
                    : `PERSONAL\u0000${friendId}`;
                if (existing && historicalAllocationKeys.has(key)) {
                  return { ok: true };
                }
                const eligibility = evaluateTripFriendEligibility(
                  friendById.get(friendId),
                  linkByFriendId.get(friendId),
                );
                return eligibility.isEligibleForNewFunding
                  ? { ok: true }
                  : {
                      ok: false,
                      reason: eligibility.reason ?? 'Friend is not eligible for new funding.',
                    };
              },
            });
            if (!fundingValidation.ok) {
              throw new RepositoryValidationError(
                firstErrorMessage(fundingValidation.errors, 'Invalid funding allocation details.'),
                fundingValidation.errors,
              );
            }

            resolvedPaymentMode = fundingValidation.value.paymentMode;
            const timestamp = nowUtcIso();
            nextAllocations = fundingValidation.value.allocations.map((item) => ({
              id: generateEntityId(),
              expenseId: expense.id,
              tripId: trip.id,
              sourceType: item.sourceType,
              contributorFriendId: item.contributorFriendId,
              amountMinor: item.amountMinor,
              paymentMode: item.paymentMode,
              createdAt: timestamp,
              updatedAt: timestamp,
            }));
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
            paymentMode: resolvedPaymentMode,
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
          if (shouldReplaceAllocations) {
            await this.db.expenseFundingAllocations.where('expenseId').equals(expense.id).delete();
            if (nextAllocations.length > 0) {
              await this.db.expenseFundingAllocations.bulkAdd(nextAllocations);
            }
          }
        },
      ),
    );
  }
}

export class DexieCashPoolRepository implements CashPoolRepository {
  constructor(
    private readonly db: SmartSplitBillsDB,
    private readonly coordinator: LedgerCoordinator = getDefaultLedgerCoordinator(),
  ) {}

  async getContributionById(id: EntityId): Promise<CashPoolContribution | undefined> {
    return this.db.cashPoolContributions.get(id);
  }

  async listContributionsByTrip(
    tripId: EntityId,
    includeDeleted = false,
  ): Promise<readonly CashPoolContribution[]> {
    const rows = await this.db.cashPoolContributions.where('tripId').equals(tripId).toArray();
    const filtered = includeDeleted ? rows : rows.filter((item) => item.deletedAt === null);
    return sortContributionsDeterministic(filtered);
  }

  async listContributionsByTripAndFriend(
    tripId: EntityId,
    friendId: EntityId,
    includeDeleted = false,
  ): Promise<readonly CashPoolContribution[]> {
    const rows = await this.db.cashPoolContributions
      .where('[tripId+friendId]')
      .equals([tripId, friendId])
      .toArray();
    const filtered = includeDeleted ? rows : rows.filter((item) => item.deletedAt === null);
    return sortContributionsDeterministic(filtered);
  }

  async listAllocationsByExpense(
    expenseId: EntityId,
  ): Promise<readonly ExpenseFundingAllocation[]> {
    const rows = await this.db.expenseFundingAllocations
      .where('expenseId')
      .equals(expenseId)
      .toArray();
    return sortAllocationsDeterministic(rows);
  }

  async listAllocationsByTrip(tripId: EntityId): Promise<readonly ExpenseFundingAllocation[]> {
    const rows = await this.db.expenseFundingAllocations.where('tripId').equals(tripId).toArray();
    return sortAllocationsDeterministic(rows);
  }

  async createContribution(
    input: CashPoolContributionInput,
    idempotencyId?: EntityId,
  ): Promise<CashPoolContribution> {
    const trimmedId = idempotencyId?.trim() ?? '';
    const targetId = trimmedId.length > 0 ? trimmedId : generateEntityId();

    return this.coordinator.runCoordinatedMutation('cashPool.createContribution', async () =>
      this.db.transaction(
        'rw',
        [
          this.db.trips,
          this.db.friends,
          this.db.tripFriends,
          this.db.cashPoolContributions,
        ],
        async () => {
          if (trimmedId.length > 0) {
            const existing = await this.db.cashPoolContributions.get(trimmedId);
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
              'New Cash Pool contributions cannot be added to an archived trip.',
              { tripId: 'Trip is archived.' },
            );
          }

          const [friend, link] = await Promise.all([
            this.db.friends.get(input.friendId),
            this.db.tripFriends
              .where('[tripId+friendId]')
              .equals([trip.id, input.friendId])
              .first(),
          ]);

          const eligibility = evaluateTripFriendEligibility(friend, link);
          const validation = validateContributionInput(input, {
            tripCurrencyCode: trip.currencyCode,
            eligibility,
          });
          if (!validation.ok) {
            throw new RepositoryValidationError(
              firstErrorMessage(validation.errors, 'Invalid Cash Pool contribution details.'),
              validation.errors,
            );
          }

          const timestamp = nowUtcIso();
          const contribution: CashPoolContribution = {
            id: targetId,
            tripId: validation.value.tripId,
            friendId: validation.value.friendId,
            amountMinor: validation.value.amountMinor,
            currencyCode: validation.value.currencyCode,
            contributionDate: validation.value.contributionDate,
            paymentMethod: validation.value.paymentMethod,
            notes: validation.value.notes,
            createdAt: timestamp,
            updatedAt: timestamp,
            deletedAt: null,
          };

          await this.db.cashPoolContributions.add(contribution);
          return contribution;
        },
      ),
    );
  }

  async updateContribution(
    id: EntityId,
    input: CashPoolContributionUpdateInput,
  ): Promise<CashPoolContribution> {
    return this.coordinator.runCoordinatedMutation('cashPool.updateContribution', async () =>
      this.db.transaction(
        'rw',
        [
          this.db.trips,
          this.db.friends,
          this.db.tripFriends,
          this.db.expenses,
          this.db.cashPoolContributions,
          this.db.expenseFundingAllocations,
        ],
        async () => {
          const existing = await this.db.cashPoolContributions.get(id);
          if (!existing) {
            throw new RepositoryValidationError('Cash Pool contribution not found.');
          }
          if (existing.deletedAt !== null) {
            throw new RepositoryValidationError(
              'Deleted contributions cannot be edited. Restore the contribution first.',
            );
          }

          const trip = await this.db.trips.get(existing.tripId);
          if (!trip) {
            throw new RepositoryValidationError('Trip not found.');
          }

          const validation = validateContributionUpdateInput(input);
          if (!validation.ok) {
            throw new RepositoryValidationError(
              firstErrorMessage(validation.errors, 'Invalid Cash Pool contribution details.'),
              validation.errors,
            );
          }

          if (validation.value.amountMinor < existing.amountMinor) {
            const [tripContributions, tripExpenses, tripAllocations] = await Promise.all([
              this.db.cashPoolContributions.where('tripId').equals(trip.id).toArray(),
              this.db.expenses.where('tripId').equals(trip.id).toArray(),
              this.db.expenseFundingAllocations
                .where('[tripId+sourceType]')
                .equals([trip.id, 'FRIEND_POOL'])
                .toArray(),
            ]);
            const balanceWithoutThis = calculateFriendPoolBalance(
              {
                trip,
                contributions: tripContributions,
                expenses: tripExpenses,
                allocations: tripAllocations,
                excludeContributionId: existing.id,
              },
              existing.friendId,
            );
            const nextAvailable = balanceWithoutThis.availableMinor + validation.value.amountMinor;
            if (nextAvailable < 0) {
              throw new RepositoryValidationError(
                `Cannot reduce contribution below active Cash Pool spend (committed: ${balanceWithoutThis.totalAllocatedMinor}, remaining with edit: ${balanceWithoutThis.totalContributedMinor + validation.value.amountMinor}).`,
                { amountMinor: 'Amount cannot drop below already-allocated Cash Pool spend.' },
              );
            }
          }

          const updated: CashPoolContribution = {
            ...existing,
            amountMinor: validation.value.amountMinor,
            contributionDate: validation.value.contributionDate,
            paymentMethod: validation.value.paymentMethod,
            notes: validation.value.notes,
            updatedAt: nowUtcIso(),
          };
          await this.db.cashPoolContributions.put(updated);
          return updated;
        },
      ),
    );
  }

  async softDeleteContribution(id: EntityId): Promise<CashPoolContribution> {
    return this.coordinator.runCoordinatedMutation('cashPool.softDeleteContribution', async () =>
      this.db.transaction(
        'rw',
        [
          this.db.expenses,
          this.db.cashPoolContributions,
          this.db.expenseFundingAllocations,
        ],
        async () => {
          const existing = await this.db.cashPoolContributions.get(id);
          if (!existing) {
            throw new RepositoryValidationError('Cash Pool contribution not found.');
          }
          if (existing.deletedAt !== null) {
            return existing;
          }

          const [tripContributions, tripExpenses, tripAllocations] = await Promise.all([
            this.db.cashPoolContributions.where('tripId').equals(existing.tripId).toArray(),
            this.db.expenses.where('tripId').equals(existing.tripId).toArray(),
            this.db.expenseFundingAllocations
              .where('[tripId+sourceType]')
              .equals([existing.tripId, 'FRIEND_POOL'])
              .toArray(),
          ]);

          const balanceWithoutThis = calculateFriendPoolBalance(
            {
              trip: { id: existing.tripId, currencyCode: existing.currencyCode },
              contributions: tripContributions,
              expenses: tripExpenses,
              allocations: tripAllocations,
              excludeContributionId: existing.id,
            },
            existing.friendId,
          );

          if (balanceWithoutThis.availableMinor < 0) {
            throw new RepositoryValidationError(
              `Cannot delete contribution because active Cash Pool expenses depend on it (committed: ${balanceWithoutThis.totalAllocatedMinor}, remaining contributions: ${balanceWithoutThis.totalContributedMinor}).`,
            );
          }

          const timestamp = nowUtcIso();
          const deleted: CashPoolContribution = {
            ...existing,
            deletedAt: timestamp,
            updatedAt: timestamp,
          };
          await this.db.cashPoolContributions.put(deleted);
          return deleted;
        },
      ),
    );
  }

  async restoreContribution(id: EntityId): Promise<CashPoolContribution> {
    return this.coordinator.runCoordinatedMutation('cashPool.restoreContribution', async () =>
      this.db.transaction(
        'rw',
        [
          this.db.trips,
          this.db.friends,
          this.db.cashPoolContributions,
        ],
        async () => {
          const existing = await this.db.cashPoolContributions.get(id);
          if (!existing) {
            throw new RepositoryValidationError('Cash Pool contribution not found.');
          }
          if (existing.deletedAt === null) {
            return existing;
          }

          const [trip, friend] = await Promise.all([
            this.db.trips.get(existing.tripId),
            this.db.friends.get(existing.friendId),
          ]);
          if (!trip) {
            throw new RepositoryValidationError('Referenced trip no longer exists.');
          }
          if (!friend) {
            throw new RepositoryValidationError('Referenced friend no longer exists.');
          }

          const restored: CashPoolContribution = {
            ...existing,
            deletedAt: null,
            updatedAt: nowUtcIso(),
          };
          await this.db.cashPoolContributions.put(restored);
          return restored;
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

    const [
      trips,
      friends,
      tripFriends,
      categories,
      expenses,
      expenseParticipants,
      settlements,
      cashPoolContributions,
      expenseFundingAllocations,
    ] = await Promise.all([
      this.db.trips.count(),
      this.db.friends.count(),
      this.db.tripFriends.count(),
      this.db.categories.count(),
      this.db.expenses.count(),
      this.db.expenseParticipants.count(),
      this.db.settlements.count(),
      this.db.cashPoolContributions.count(),
      this.db.expenseFundingAllocations.count(),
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
        cashPoolContributions,
        expenseFundingAllocations,
      },
    };
  }
}

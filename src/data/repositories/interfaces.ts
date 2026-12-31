import type {
  BackupEnvelopeV2,
} from '../../domain/backup/backupV2Types';
import type { BackupV3ImportResult } from '../../domain/backup/backupV3Types';
import type {
  BackupEnvelopeV1,
  CashPoolContribution,
  Category,
  EntityId,
  Expense,
  ExpenseFundingAllocation,
  ExpenseParticipant,
  ExpensePaymentMode,
  Friend,
  Settlement,
  Trip,
  TripFriend,
} from '../../domain/entities/types';
import type {
  CashPoolContributionInput,
  CashPoolContributionUpdateInput,
  ExpenseFundingAllocationInput,
} from '../../domain/cashPool/cashPoolEngine';
import type { ExpenseInput } from '../../domain/expenses/moneyAndSplits';
import type {
  DuplicateSettlementCandidate,
  SettlementInput,
} from '../../domain/settlements/settlementEngine';
import type { FriendInput, TripInput } from '../../domain/validation/guards';

/**
 * Pure persistence contracts separating domain/application logic from Dexie/IndexedDB.
 * Enables future migration to Capacitor native SQLite without rewriting domain logic.
 * M2 implements TripRepository and FriendRepository (with TripFriend links).
 * M3 implements ExpenseRepository with atomic expense + participant transactions.
 * M5 implements SettlementRepository with idempotent creation, duplicate checks, and soft-delete/restore.
 * Backup implementation remains scheduled for M6.
 */

export class RepositoryValidationError extends Error {
  constructor(
    message: string,
    public readonly fieldErrors: Readonly<Record<string, string>> = {},
  ) {
    super(message);
    this.name = 'RepositoryValidationError';
  }
}

export interface CreateTripResult {
  readonly trip: Trip;
}

export interface TripRepository {
  getById(id: EntityId): Promise<Trip | undefined>;
  listAll(): Promise<readonly Trip[]>;
  hasLedgerHistory?(tripId: EntityId): Promise<boolean>;
  create(input: TripInput): Promise<Trip>;
  update(id: EntityId, input: TripInput): Promise<Trip>;
}

export interface FriendWithLink {
  readonly friend: Friend;
  readonly link: TripFriend;
}

export interface FriendListOptions {
  readonly includeArchived?: boolean;
}

export interface FriendRepository {
  getById(id: EntityId): Promise<Friend | undefined>;
  listAll(options?: FriendListOptions): Promise<readonly Friend[]>;
  listByTrip(tripId: EntityId, options?: FriendListOptions): Promise<readonly FriendWithLink[]>;
  listTripsForFriend(friendId: EntityId): Promise<readonly Trip[]>;
  listAllTripLinks(): Promise<readonly TripFriend[]>;
  create(input: FriendInput): Promise<Friend>;
  update(id: EntityId, input: FriendInput): Promise<Friend>;
  archive(id: EntityId): Promise<Friend>;
  restore(id: EntityId): Promise<Friend>;
  addToTrip(tripId: EntityId, friendId: EntityId): Promise<TripFriend>;
  createAndAddToTrip(tripId: EntityId, input: FriendInput): Promise<FriendWithLink>;
}

export interface CategoryRepository {
  listAll(): Promise<readonly Category[]>;
  getById(id: EntityId): Promise<Category | undefined>;
}

export interface ExpenseWithParticipants {
  readonly expense: Expense;
  readonly participants: readonly ExpenseParticipant[];
}

export interface ExpenseFundingOptions {
  /** On create, omitted defaults to explicit null. On update, omitting fundingOptions preserves existing paymentMode & allocations (unless totalAmountMinor changed). */
  readonly paymentMode?: ExpensePaymentMode | null;
  readonly fundingAllocations?: readonly ExpenseFundingAllocationInput[];
}

export interface ExpenseRepository {
  getWithParticipants(expenseId: EntityId): Promise<ExpenseWithParticipants | undefined>;
  listByTrip(tripId: EntityId, includeDeleted?: boolean): Promise<readonly Expense[]>;
  listByTripWithParticipants(
    tripId: EntityId,
    includeDeleted?: boolean,
  ): Promise<readonly ExpenseWithParticipants[]>;
  create(
    input: ExpenseInput,
    fundingOptions?: ExpenseFundingOptions,
  ): Promise<ExpenseWithParticipants>;
  update(
    expenseId: EntityId,
    input: ExpenseInput,
    fundingOptions?: ExpenseFundingOptions,
  ): Promise<ExpenseWithParticipants>;
  softDelete(expenseId: EntityId): Promise<Expense>;
  restore(expenseId: EntityId): Promise<Expense>;
  saveAtomic(
    record: ExpenseWithParticipants,
    fundingAllocations?: readonly ExpenseFundingAllocationInput[],
  ): Promise<void>;
}

export interface CashPoolRepository {
  getContributionById(id: EntityId): Promise<CashPoolContribution | undefined>;
  listContributionsByTrip(
    tripId: EntityId,
    includeDeleted?: boolean,
  ): Promise<readonly CashPoolContribution[]>;
  listContributionsByTripAndFriend(
    tripId: EntityId,
    friendId: EntityId,
    includeDeleted?: boolean,
  ): Promise<readonly CashPoolContribution[]>;
  listAllocationsByExpense(expenseId: EntityId): Promise<readonly ExpenseFundingAllocation[]>;
  listAllocationsByTrip(tripId: EntityId): Promise<readonly ExpenseFundingAllocation[]>;
  createContribution(
    input: CashPoolContributionInput,
    idempotencyId?: EntityId,
  ): Promise<CashPoolContribution>;
  updateContribution(
    id: EntityId,
    input: CashPoolContributionUpdateInput,
  ): Promise<CashPoolContribution>;
  softDeleteContribution(id: EntityId): Promise<CashPoolContribution>;
  restoreContribution(id: EntityId): Promise<CashPoolContribution>;
}

export interface SettlementRepository {
  getById(id: EntityId): Promise<Settlement | undefined>;
  listByTrip(tripId: EntityId, includeDeleted?: boolean): Promise<readonly Settlement[]>;
  findDuplicates(candidate: DuplicateSettlementCandidate): Promise<readonly Settlement[]>;
  create(input: SettlementInput, idempotencyId?: EntityId): Promise<Settlement>;
  softDelete(settlementId: EntityId): Promise<Settlement>;
  restore(settlementId: EntityId): Promise<Settlement>;
  save(settlement: Settlement): Promise<void>;
}

export interface BackupRepository {
  exportAll(appVersion: string): Promise<BackupEnvelopeV1>;
  exportTrip(tripId: EntityId, appVersion: string): Promise<BackupEnvelopeV1>;
  restoreAllAtomic(payload: BackupEnvelopeV1): Promise<void>;
}

/**
 * M6.3 Backup Format v2 contract (full-app only; no merge or single-trip restore in M6 MVP).
 * M6.3.1 implements read-only export and validation/import preparation only;
 * destructive restore remains unimplemented until M6.3.3 after M6.3.2 coordination passes.
 */
export interface BackupRepositoryV2 {
  exportAll(): Promise<BackupEnvelopeV2>;
  prepareImportFromFile(file: File): Promise<BackupV3ImportResult>;
  prepareImportFromText(rawText: string, declaredByteSize?: number): Promise<BackupV3ImportResult>;
}

export interface DatabaseTableCounts {
  readonly trips: number;
  readonly friends: number;
  readonly tripFriends: number;
  readonly categories: number;
  readonly expenses: number;
  readonly expenseParticipants: number;
  readonly settlements: number;
  readonly cashPoolContributions: number;
  readonly expenseFundingAllocations: number;
}

export interface DatabaseHealthSnapshot {
  readonly databaseName: string;
  readonly schemaVersion: number;
  readonly counts: DatabaseTableCounts;
}

export interface DatabaseHealthRepository {
  getHealthSnapshot(): Promise<DatabaseHealthSnapshot>;
}

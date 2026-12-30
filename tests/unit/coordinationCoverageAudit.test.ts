import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BACKUP_CANONICALIZATION_ID,
  BACKUP_INTEGRITY_ALGORITHM,
} from '../../src/domain/backup/backupV2Types';
import {
  RECOVERY_FORMAT_ID,
  RECOVERY_LATEST_SNAPSHOT_KEY,
  RECOVERY_META_KEY,
  RECOVERY_SCHEMA_VERSION,
  RecoveryMetadataUnavailableError,
  RestoreRecoveryRequiredError,
  WebLocksUnavailableError,
} from '../../src/domain/backup/recoveryTypes';
import { createLedgerCoordinator } from '../../src/data/coordination/ledgerCoordinator';
import {
  createRecoveryDatabase,
  type RecoveryDatabase,
} from '../../src/data/database/recoverySchema';
import {
  createDatabase,
  CURRENT_SCHEMA_VERSION,
  ensureSeedCategories,
  V3_STORES,
  type SmartSplitBillsDB,
} from '../../src/data/database/schema';
import {
  DexieCashPoolRepository,
  DexieDatabaseHealthRepository,
  DexieExpenseRepository,
  DexieFriendRepository,
  DexieSettlementRepository,
  DexieTripRepository,
} from '../../src/data/repositories/dexieRepositories';
import { DEFAULT_CATEGORIES } from '../../src/domain/entities/types';
import { removeWebLocks } from '../helpers/inMemoryWebLocks';

const EXPECTED_COORDINATED_OPERATIONS = [
  'trip.create',
  'trip.update',
  'friend.create',
  'friend.update',
  'friend.archive',
  'friend.restore',
  'friend.addToTrip',
  'friend.createAndAddToTrip',
  'expense.create',
  'expense.update',
  'expense.softDelete',
  'expense.restore',
  'expense.saveAtomic',
  'cashPool.createContribution',
  'cashPool.updateContribution',
  'cashPool.softDeleteContribution',
  'cashPool.restoreContribution',
  'settlement.create',
  'settlement.softDelete',
  'settlement.restore',
  'settlement.save',
  'database.ensureSeedCategories',
] as const;

const APPROVED_PRODUCTION_MUTATION_FILES = new Set<string>([
  'src/data/repositories/dexieRepositories.ts',
  'src/data/database/schema.ts',
  'src/data/backup/restoreService.ts',
]);

const ORDINARY_MUTATION_FILES = new Set<string>([
  'src/data/repositories/dexieRepositories.ts',
  'src/data/database/schema.ts',
]);

const PRODUCTION_STORES_PATTERN =
  '(?:trips|friends|tripFriends|categories|expenses|expenseParticipants|settlements|cashPoolContributions|expenseFundingAllocations)';

const DIRECT_MUTATION_METHODS = [
  'add',
  'put',
  'update',
  'delete',
  'bulkAdd',
  'bulkPut',
  'bulkDelete',
  'clear',
  'modify',
] as const;

const DIRECT_MUTATION_METHODS_PATTERN = DIRECT_MUTATION_METHODS.join('|');

interface DexieMutationHit {
  readonly file: string;
  readonly line: number;
  readonly kind: string;
  readonly snippet: string;
}

/**
 * Strips single-line and block comments while preserving line breaks so line numbers
 * remain accurate and comments neither cause false positives nor hide mutations.
 */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, (match) => ' '.repeat(match.length));
}

function getLineNumber(source: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (source.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function findDexieMutations(rawSource: string, file: string): DexieMutationHit[] {
  const source = stripComments(rawSource);
  const hits: DexieMutationHit[] = [];
  const seen = new Set<string>();

  const record = (index: number, kind: string, snippet: string) => {
    const line = getLineNumber(source, index);
    const key = `${line}:${kind}:${snippet}`;
    if (seen.has(key)) return;
    seen.add(key);
    hits.push({ file, line, kind, snippet: snippet.replace(/\s+/g, ' ').trim() });
  };

  const patterns: ReadonlyArray<readonly [string, RegExp]> = [
    [
      'explicit-rw-tx',
      /\.\s*transaction\s*\(\s*['"]rw['"]/g,
    ],
    [
      'store-direct-mutation',
      new RegExp(
        `\\.\\s*${PRODUCTION_STORES_PATTERN}\\s*\\.\\s*(?:${DIRECT_MUTATION_METHODS_PATTERN})\\s*\\(`,
        'g',
      ),
    ],
    [
      'table-call-mutation',
      new RegExp(
        `\\.\\s*table\\s*\\(\\s*['"]${PRODUCTION_STORES_PATTERN}['"]\\s*\\)\\s*\\.\\s*(?:${DIRECT_MUTATION_METHODS_PATTERN})\\s*\\(`,
        'g',
      ),
    ],
    [
      'bulk-mutation-any-receiver',
      /\.\s*(?:bulkAdd|bulkPut|bulkDelete)\s*\(/g,
    ],
    [
      'collection-mutation',
      /\.\s*(?:toCollection)\s*\(\s*\)\s*\.\s*(?:delete|modify)\s*\(/g,
    ],
    [
      'where-chain-mutation',
      new RegExp(
        `\\.\\s*${PRODUCTION_STORES_PATTERN}\\s*\\.\\s*where\\s*\\([\\s\\S]{0,160}?\\.\\s*(?:delete|modify)\\s*\\(`,
        'g',
      ),
    ],
  ];

  for (const [kind, regex] of patterns) {
    regex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(source)) !== null) {
      record(match.index, kind, match[0]);
    }
  }

  return hits.sort((a, b) => a.line - b.line);
}

function findViolationsInVirtualSource(files: Readonly<Record<string, string>>): DexieMutationHit[] {
  const violations: DexieMutationHit[] = [];
  for (const [relPath, text] of Object.entries(files)) {
    const hits = findDexieMutations(text, relPath);
    if (!APPROVED_PRODUCTION_MUTATION_FILES.has(relPath)) {
      violations.push(...hits);
    }
  }
  return violations;
}

function walkTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      out.push(...walkTsFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

const prodDbs: SmartSplitBillsDB[] = [];
const recDbs: RecoveryDatabase[] = [];
let seq = 0;

async function deleteDb(name: string): Promise<void> {
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

afterEach(async () => {
  while (prodDbs.length > 0) {
    const db = prodDbs.pop()!;
    const name = db.name;
    db.close();
    await deleteDb(name);
  }
  while (recDbs.length > 0) {
    const db = recDbs.pop()!;
    const name = db.name;
    db.close();
    await deleteDb(name);
  }
});

describe('Stage 3 automated mutation coverage audit (all 22 paths)', () => {
  it('verifies statically that all 22 mutation paths use runCoordinatedMutation with zero uncoordinated rw transactions or localStorage reads', () => {
    const repoSource = readFileSync('src/data/repositories/dexieRepositories.ts', 'utf8');
    const schemaSource = readFileSync('src/data/database/schema.ts', 'utf8');
    const combined = `${repoSource}\n${schemaSource}`;

    // Every single one of the 22 named coordinated mutation calls must be present.
    for (const opName of EXPECTED_COORDINATED_OPERATIONS) {
      expect(
        combined,
        `Missing coordinated wrapper for "${opName}"`,
      ).toContain(`runCoordinatedMutation('${opName}'`);
    }
    expect(EXPECTED_COORDINATED_OPERATIONS).toHaveLength(22);

    // Every .transaction('rw', ...) AND every direct/implicit Dexie mutation API across the
    // entire src/ tree must reside strictly in dexieRepositories.ts or schema.ts — preventing
    // future uncoordinated direct mutations (add, put, update, delete, bulkAdd, bulkPut,
    // bulkDelete, clear, modify).
    const srcFiles = walkTsFiles('src');
    let ordinaryRwCount = 0;
    let restoreRwCount = 0;
    const unauthorizedHits: DexieMutationHit[] = [];
    for (const file of srcFiles) {
      const rel = relative(process.cwd(), file).replace(/\\/g, '/');
      const text = readFileSync(file, 'utf8');
      const hits = findDexieMutations(text, rel);
      const rwHits = hits.filter((h) => h.kind === 'explicit-rw-tx');
      if (ORDINARY_MUTATION_FILES.has(rel)) {
        ordinaryRwCount += rwHits.length;
      } else if (rel === 'src/data/backup/restoreService.ts') {
        restoreRwCount += rwHits.length;
      } else if (hits.length > 0) {
        unauthorizedHits.push(...hits);
      }
    }
    expect(unauthorizedHits, 'Found uncoordinated Dexie mutations outside approved boundary files').toEqual([]);
    // 22 ordinary coordinated rw transactions across dexieRepositories.ts (21) + schema.ts (1).
    expect(ordinaryRwCount).toBe(22);

    // restoreService.ts must run exclusively through runExclusiveLedgerOperation (never bypass coordinator)
    // and execute its Phase 2 production replacement in exactly ONE 7-store rw transaction.
    const restoreSource = readFileSync('src/data/backup/restoreService.ts', 'utf8');
    expect(restoreSource).toContain("runExclusiveLedgerOperation(\n    'backup.fullReplacementRestore'");
    expect(restoreSource).toContain("runExclusiveLedgerOperation(\n    'backup.recoveryReplay'");
    expect(restoreSource).not.toContain('runCoordinatedMutation');
    expect(restoreSource).not.toContain('localStorage.getItem');
    // 1 Phase 2 production rw tx + 3 recovery DB rw txs (markFailed, setBarrier, finalize).
    expect(restoreRwCount).toBe(4);
    const prodReplaceTxMatches = restoreSource.match(/db\.transaction\(\s*['"]rw['"]/g) ?? [];
    expect(prodReplaceTxMatches).toHaveLength(1);

    // Explicitly verify recoverySchema.ts never mutates any of the 7 production ledger stores.
    const recoverySchemaSource = readFileSync('src/data/database/recoverySchema.ts', 'utf8');
    expect(findDexieMutations(recoverySchemaSource, 'src/data/database/recoverySchema.ts')).toEqual([]);

    // Strictly zero localStorage reads in coordinator or recovery schema.
    const coordSource = readFileSync('src/data/coordination/ledgerCoordinator.ts', 'utf8');
    expect(coordSource).not.toContain('localStorage.getItem');
    expect(recoverySchemaSource).not.toContain('localStorage.getItem');

    // Single canonical coordinator file only.
    const coordinatorFiles = srcFiles
      .map((f) => relative(process.cwd(), f).replace(/\\/g, '/'))
      .filter((f) => f.toLowerCase().includes('coordinator'));
    expect(coordinatorFiles).toEqual(['src/data/coordination/ledgerCoordinator.ts']);

    // Production Dexie schema is v3 with exact 9 approved stores.
    expect(CURRENT_SCHEMA_VERSION).toBe(3);
    expect(Object.keys(V3_STORES).sort()).toEqual([
      'cashPoolContributions',
      'categories',
      'expenseFundingAllocations',
      'expenseParticipants',
      'expenses',
      'friends',
      'settlements',
      'tripFriends',
      'trips',
    ]);
  });

  it('detects uncoordinated direct Dexie mutations in negative fixture tests across all required APIs', () => {
    const negativeFixtures: ReadonlyArray<readonly [string, string, string]> = [
      ['add', 'src/features/trips/rogueAdd.ts', 'await db.trips.add(trip);'],
      ['put', 'src/features/friends/roguePut.ts', 'await db.friends.put(friend);'],
      ['update', 'src/features/trips/rogueUpdate.ts', "await db.tripFriends.update('tf1', { archivedAt: null });"],
      ['delete', 'src/features/expenses/rogueDelete.ts', "await db.expenses.delete('e1');"],
      ['bulkAdd', 'src/features/expenses/rogueBulkAdd.ts', 'await db.expenseParticipants.bulkAdd(rows);'],
      ['bulkPut', 'src/features/expenses/rogueBulkPut.ts', 'await db.expenseParticipants.bulkPut(rows);'],
      ['bulkDelete', 'src/features/expenses/rogueBulkDelete.ts', "await db.expenseParticipants.bulkDelete(['ep1']);"],
      ['clear', 'src/features/settlements/rogueClear.ts', 'await db.settlements.clear();'],
      ['categories.put', 'src/features/categories/rogueCat.ts', 'await db.categories.put(category);'],
      ['table().put', 'src/features/backup/rogueTable.ts', "await tx.table('trips').put(trip);"],
      ['table().clear', 'src/features/backup/rogueTableClear.ts', "await db.table('settlements').clear();"],
      ['where().delete()', 'src/features/expenses/rogueWhere.ts', "await db.expenses.where('tripId').equals('t1').delete();"],
      ['toCollection().modify()', 'src/features/trips/rogueCollection.ts', 'await db.trips.toCollection().modify(fn);'],
      ['aliased bulkPut', 'src/features/expenses/rogueAlias.ts', 'const t = db.expenses; await t.bulkPut(items);'],
      ['multiline direct call', 'src/features/expenses/rogueMultiline.ts', "await db\n  .expenses\n  .delete('e1');"],
      ['explicit rw tx', 'src/features/trips/rogueTx.ts', "await db.transaction('rw', db.trips, async () => {});"],
      ['cashPoolContributions.add', 'src/features/cashPool/roguePoolAdd.ts', 'await db.cashPoolContributions.add(row);'],
      ['expenseFundingAllocations.put', 'src/features/cashPool/rogueAllocPut.ts', 'await db.expenseFundingAllocations.put(row);'],
    ];

    for (const [label, filePath, code] of negativeFixtures) {
      const violations = findViolationsInVirtualSource({ [filePath]: code });
      expect(violations.length, `Expected negative fixture "${label}" (${filePath}) to be detected`).toBeGreaterThan(0);
    }

    // Comments and standard JS / repository APIs must NOT trigger false positives.
    const safeFixtures: Readonly<Record<string, string>> = {
      'src/features/trips/safeCommentsAndCalls.ts': `
        // await db.trips.add(commentedOut);
        /* await db.friends.clear(); */
        const seen = new Set<string>();
        seen.add('id_1');
        seen.delete('id_1');
        seen.clear();
        const cache = new Map<string, number>();
        cache.delete('k');
        cache.clear();
        await tripRepository.update('t1', input);
        await db.trips.get('t1');
        await db.expenses.toArray();
      `,
    };
    expect(findViolationsInVirtualSource(safeFixtures)).toEqual([]);
  });

  it('verifies behaviorally that ALL 22 mutation paths reject on active barrier, missing metadata, and absent Web Locks with zero writes', async () => {
    seq += 1;
    const prodDb = createDatabase(`ssb_audit_prod_${Date.now()}_${seq}`);
    const recoveryDb = createRecoveryDatabase(`ssb_audit_rec_${Date.now()}_${seq}`);
    prodDbs.push(prodDb);
    recDbs.push(recoveryDb);
    await prodDb.open();
    await recoveryDb.open();

    const coordinator = createLedgerCoordinator({ recoveryDb });
    const trips = new DexieTripRepository(prodDb, coordinator);
    const friends = new DexieFriendRepository(prodDb, coordinator);
    const expenses = new DexieExpenseRepository(prodDb, coordinator);
    const cashPool = new DexieCashPoolRepository(prodDb, coordinator);
    const settlements = new DexieSettlementRepository(prodDb, coordinator);
    const health = new DexieDatabaseHealthRepository(prodDb, coordinator);

    const invokeAll22 = (): Array<readonly [string, () => Promise<unknown>]> => [
      [
        'trip.create',
        () =>
          trips.create({
            name: 'Goa',
            description: null,
            currencyCode: 'INR',
            currencyExponent: 2,
            startDate: null,
            endDate: null,
          }),
      ],
      [
        'trip.update',
        () =>
          trips.update('t1', {
            name: 'Goa 2',
            description: null,
            currencyCode: 'INR',
            currencyExponent: 2,
            startDate: null,
            endDate: null,
          }),
      ],
      ['friend.create', () => friends.create({ displayName: 'Alice', paymentHandle: null })],
      ['friend.update', () => friends.update('f1', { displayName: 'Alice 2', paymentHandle: null })],
      ['friend.archive', () => friends.archive('f1')],
      ['friend.restore', () => friends.restore('f1')],
      ['friend.addToTrip', () => friends.addToTrip('t1', 'f1')],
      [
        'friend.createAndAddToTrip',
        () => friends.createAndAddToTrip('t1', { displayName: 'Bob', paymentHandle: null }),
      ],
      [
        'expense.create',
        () =>
          expenses.create({
            tripId: 't1',
            description: 'Tea',
            totalAmountMinor: 100,
            currencyCode: 'INR',
            payerFriendId: 'f1',
            expenseDate: '2026-12-01',
            splitMethod: 'EQUAL',
            categoryId: DEFAULT_CATEGORIES[0]!.id,
            notes: null,
            participants: [{ friendId: 'f1', shareAmountMinor: 100 }],
          }),
      ],
      [
        'expense.update',
        () =>
          expenses.update('e1', {
            tripId: 't1',
            description: 'Tea 2',
            totalAmountMinor: 100,
            currencyCode: 'INR',
            payerFriendId: 'f1',
            expenseDate: '2026-12-01',
            splitMethod: 'EQUAL',
            categoryId: DEFAULT_CATEGORIES[0]!.id,
            notes: null,
            participants: [{ friendId: 'f1', shareAmountMinor: 100 }],
          }),
      ],
      ['expense.softDelete', () => expenses.softDelete('e1')],
      ['expense.restore', () => expenses.restore('e1')],
      [
        'expense.saveAtomic',
        () =>
          expenses.saveAtomic({
            expense: {
              id: 'e1',
              tripId: 't1',
              description: 'Tea',
              totalAmountMinor: 100,
              currencyCode: 'INR',
              payerFriendId: 'f1',
              expenseDate: '2026-12-01',
              splitMethod: 'EQUAL',
              paymentMode: null,
              categoryId: DEFAULT_CATEGORIES[0]!.id,
              notes: null,
              createdAt: '2026-12-25T00:00:00.000Z',
              updatedAt: '2026-12-25T00:00:00.000Z',
              deletedAt: null,
            },
            participants: [{ id: 'ep1', expenseId: 'e1', friendId: 'f1', shareAmountMinor: 100 }],
          }),
      ],
      [
        'cashPool.createContribution',
        () =>
          cashPool.createContribution({
            tripId: 't1',
            friendId: 'f1',
            amountMinor: 500,
            currencyCode: 'INR',
            contributionDate: '2026-12-01',
            paymentMethod: 'CASH',
            notes: null,
          }),
      ],
      [
        'cashPool.updateContribution',
        () =>
          cashPool.updateContribution('c1', {
            amountMinor: 400,
            contributionDate: '2026-12-01',
            paymentMethod: 'UPI',
            notes: null,
          }),
      ],
      ['cashPool.softDeleteContribution', () => cashPool.softDeleteContribution('c1')],
      ['cashPool.restoreContribution', () => cashPool.restoreContribution('c1')],
      [
        'settlement.create',
        () =>
          settlements.create({
            tripId: 't1',
            fromFriendId: 'f2',
            toFriendId: 'f1',
            amountMinor: 50,
            currencyCode: 'INR',
            settlementDate: '2026-12-02',
            paymentMethod: null,
            reference: null,
            notes: null,
          }),
      ],
      ['settlement.softDelete', () => settlements.softDelete('s1')],
      ['settlement.restore', () => settlements.restore('s1')],
      [
        'settlement.save',
        () =>
          settlements.save({
            id: 's1',
            tripId: 't1',
            fromFriendId: 'f2',
            toFriendId: 'f1',
            amountMinor: 50,
            currencyCode: 'INR',
            settlementDate: '2026-12-02',
            paymentMethod: null,
            reference: null,
            notes: null,
            status: 'RECORDED',
            createdAt: '2026-12-25T00:00:00.000Z',
            updatedAt: '2026-12-25T00:00:00.000Z',
            deletedAt: null,
          }),
      ],
      ['database.ensureSeedCategories', () => ensureSeedCategories(prodDb, coordinator)],
    ];

    // 1. Active restore barrier rejects all 18 paths
    await recoveryDb.snapshots.put({
      key: RECOVERY_LATEST_SNAPSHOT_KEY,
      value: {
        recoveryFormatId: RECOVERY_FORMAT_ID,
        recoverySchemaVersion: RECOVERY_SCHEMA_VERSION,
        snapshotId: 'snap_audit',
        restoreId: 'rest_audit',
        createdAt: '2026-12-25T03:00:00.000Z',
        sourceAppVersion: '0.0.0',
        sourceDexieSchemaVersion: 2,
        status: 'READY',
        recordCounts: {
          categories: 0,
          trips: 0,
          friends: 0,
          tripFriends: 0,
          expenses: 0,
          expenseParticipants: 0,
          settlements: 0,
        },
        data: {
          categories: [],
          trips: [],
          friends: [],
          tripFriends: [],
          expenses: [],
          expenseParticipants: [],
          settlements: [],
        },
        integrity: {
          algorithm: BACKUP_INTEGRITY_ALGORITHM,
          canonicalization: BACKUP_CANONICALIZATION_ID,
          sha256: 'd'.repeat(64),
        },
      },
    });
    await recoveryDb.meta.put({
      key: RECOVERY_META_KEY,
      value: {
        restoreGeneration: 0,
        activeRestore: true,
        activeRestoreId: 'rest_audit',
        activeSnapshotId: 'snap_audit',
        lastRestoreId: null,
        updatedAt: '2026-12-25T03:00:00.000Z',
      },
    });

    for (const [name, fn] of invokeAll22()) {
      await expect(fn(), `${name} must reject on active barrier`).rejects.toBeInstanceOf(
        RestoreRecoveryRequiredError,
      );
    }

    // Read-only health check remains available during active restore barrier!
    const snapshot = await health.getHealthSnapshot();
    expect(snapshot.counts.trips).toBe(0);

    // 2. Missing recovery metadata rejects all 22 paths
    await recoveryDb.meta.delete(RECOVERY_META_KEY);
    for (const [name, fn] of invokeAll22()) {
      await expect(fn(), `${name} must reject on missing metadata`).rejects.toBeInstanceOf(
        RecoveryMetadataUnavailableError,
      );
    }

    // 3. Absent navigator.locks rejects all 22 paths
    const restoreLocks = removeWebLocks();
    try {
      for (const [name, fn] of invokeAll22()) {
        await expect(fn(), `${name} must reject without Web Locks`).rejects.toBeInstanceOf(
          WebLocksUnavailableError,
        );
      }
    } finally {
      restoreLocks();
    }

    // Confirm zero writes across all 9 production stores.
    expect(await prodDb.trips.count()).toBe(0);
    expect(await prodDb.friends.count()).toBe(0);
    expect(await prodDb.tripFriends.count()).toBe(0);
    expect(await prodDb.categories.count()).toBe(DEFAULT_CATEGORIES.length);
    expect(await prodDb.expenses.count()).toBe(0);
    expect(await prodDb.expenseParticipants.count()).toBe(0);
    expect(await prodDb.settlements.count()).toBe(0);
    expect(await prodDb.cashPoolContributions.count()).toBe(0);
    expect(await prodDb.expenseFundingAllocations.count()).toBe(0);
  });
});

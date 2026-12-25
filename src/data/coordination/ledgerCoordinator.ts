/**
 * Canonical Ledger Coordinator for Smart Split Bills (M6.3.2 — Rev 3).
 *
 * SINGLE canonical coordinator path for the entire application.
 * Never create a second coordinator module.
 *
 * Guarantees:
 * - Uses the exact Web Lock name `ssb-ledger-mutation`.
 * - Ordinary mutations (`runCoordinatedMutation`) acquire a `shared` Web Lock,
 *   strictly validate authoritative recovery metadata from IndexedDB, reject
 *   active restore barriers and stale mounted generations, and ONLY THEN run
 *   the production database write.
 * - Exclusive operations (`runExclusiveLedgerOperation`) acquire an `exclusive`
 *   Web Lock (`ifAvailable: true`), validate authoritative metadata strictly,
 *   and enforce non-reentrancy.
 * - If `navigator.locks` is unavailable, FAILS CLOSED immediately — zero fallback lock.
 * - `localStorage` is strictly a write-only mirror/cache — NEVER read as authoritative state.
 * - Missing, unreadable, corrupt, or inconsistent recovery metadata FAILS CLOSED and
 *   is NEVER silently recreated.
 */

import {
  LEDGER_MUTATION_LOCK_NAME,
  ReentrantLedgerOperationError,
  RestoreLockBusyError,
  RestoreRecoveryRequiredError,
  StaleTabSessionError,
  WebLocksUnavailableError,
  type RecoverySnapshotV1,
  type RestoreState,
} from '../../domain/backup/recoveryTypes';
import {
  createRecoveryDatabase,
  readAuthoritativeRecoveryState,
  type AuthoritativeRecoveryState,
  type RecoveryDatabase,
} from '../database/recoverySchema';

export interface ExclusiveLedgerContext {
  readonly state: RestoreState;
  readonly latestSnapshot: RecoverySnapshotV1 | undefined;
  readonly recoveryDb: RecoveryDatabase;
}

export interface ExclusiveLedgerOptions {
  /**
   * When true, allows an exclusive recovery operation to proceed when a valid,
   * snapshot-backed active restore barrier exists. Defaults to false.
   */
  readonly allowActiveRestoreBarrier?: boolean;
}

export interface LedgerCoordinator {
  readonly lockName: typeof LEDGER_MUTATION_LOCK_NAME;
  readonly recoveryDb: RecoveryDatabase;
  isWebLocksSupported(): boolean;
  getMountedGeneration(): number | null;
  setMountedGeneration(generation: number): void;
  initializeMountedGeneration(): Promise<RestoreState>;
  readAuthoritativeState(): Promise<AuthoritativeRecoveryState>;
  runCoordinatedMutation<T>(operationName: string, operation: () => Promise<T>): Promise<T>;
  runExclusiveLedgerOperation<T>(
    operationName: string,
    operation: (context: ExclusiveLedgerContext) => Promise<T>,
    options?: ExclusiveLedgerOptions,
  ): Promise<T>;
}

export interface CreateLedgerCoordinatorOptions {
  readonly recoveryDb?: RecoveryDatabase;
  readonly recoveryDbName?: string;
  readonly initialMountedGeneration?: number | null;
}

interface WebLockLike {
  readonly name: string;
  readonly mode: 'shared' | 'exclusive';
}

interface WebLockManagerLike {
  request<T>(
    name: string,
    options: { readonly mode: 'shared' | 'exclusive'; readonly ifAvailable?: boolean },
    callback: (lock: WebLockLike | null) => Promise<T>,
  ): Promise<T>;
}

function getWebLocks(): WebLockManagerLike | null {
  if (typeof navigator === 'undefined') {
    return null;
  }
  const locks = (navigator as Navigator & { readonly locks?: WebLockManagerLike }).locks;
  if (!locks || typeof locks.request !== 'function') {
    return null;
  }
  return locks;
}

export function isWebLocksSupported(): boolean {
  return getWebLocks() !== null;
}

export function getRestoreGenerationCacheKey(recoveryDbName: string): string {
  return `ssb:cache:restoreGeneration:${recoveryDbName}`;
}

/**
 * Non-authoritative write-only cache mirror.
 * NEVER read `localStorage` as fallback or authoritative recovery metadata.
 */
export function mirrorRestoreGenerationToCache(recoveryDbName: string, generation: number): void {
  if (typeof localStorage === 'undefined' || !Number.isSafeInteger(generation) || generation < 0) {
    return;
  }
  try {
    localStorage.setItem(getRestoreGenerationCacheKey(recoveryDbName), String(generation));
  } catch {
    // Cache mirror failure must never alter authoritative state or block safe reads.
  }
}

class DefaultLedgerCoordinator implements LedgerCoordinator {
  public readonly lockName = LEDGER_MUTATION_LOCK_NAME;
  public readonly recoveryDb: RecoveryDatabase;
  private mountedGeneration: number | null;
  private exclusiveDepth = 0;

  constructor(options: CreateLedgerCoordinatorOptions = {}) {
    this.recoveryDb = options.recoveryDb ?? createRecoveryDatabase(options.recoveryDbName);
    this.mountedGeneration = options.initialMountedGeneration ?? null;
  }

  public isWebLocksSupported(): boolean {
    return isWebLocksSupported();
  }

  public getMountedGeneration(): number | null {
    return this.mountedGeneration;
  }

  public setMountedGeneration(generation: number): void {
    if (!Number.isSafeInteger(generation) || generation < 0) {
      throw new RangeError('Mounted restore generation must be a non-negative safe integer.');
    }
    this.mountedGeneration = generation;
    mirrorRestoreGenerationToCache(this.recoveryDb.name, generation);
  }

  public async readAuthoritativeState(): Promise<AuthoritativeRecoveryState> {
    return readAuthoritativeRecoveryState(this.recoveryDb);
  }

  public async initializeMountedGeneration(): Promise<RestoreState> {
    const { state } = await this.readAuthoritativeState();
    this.mountedGeneration = state.restoreGeneration;
    mirrorRestoreGenerationToCache(this.recoveryDb.name, state.restoreGeneration);
    return state;
  }

  public async runCoordinatedMutation<T>(
    operationName: string,
    operation: () => Promise<T>,
  ): Promise<T> {
    if (this.exclusiveDepth > 0) {
      throw new ReentrantLedgerOperationError(
        `Cannot execute coordinated mutation "${operationName}" inside an active exclusive ledger operation.`,
      );
    }

    const locks = getWebLocks();
    if (!locks) {
      throw new WebLocksUnavailableError();
    }

    return locks.request(this.lockName, { mode: 'shared' }, async (lock) => {
      if (!lock) {
        throw new RestoreLockBusyError();
      }

      const { state } = await readAuthoritativeRecoveryState(this.recoveryDb);

      if (state.activeRestore) {
        throw new RestoreRecoveryRequiredError(
          undefined,
          state.activeRestoreId,
          state.activeSnapshotId,
        );
      }

      if (this.mountedGeneration === null) {
        this.mountedGeneration = state.restoreGeneration;
      } else if (this.mountedGeneration !== state.restoreGeneration) {
        throw new StaleTabSessionError(
          undefined,
          this.mountedGeneration,
          state.restoreGeneration,
        );
      }

      mirrorRestoreGenerationToCache(this.recoveryDb.name, state.restoreGeneration);

      return operation();
    });
  }

  public async runExclusiveLedgerOperation<T>(
    operationName: string,
    operation: (context: ExclusiveLedgerContext) => Promise<T>,
    options: ExclusiveLedgerOptions = {},
  ): Promise<T> {
    if (this.exclusiveDepth > 0) {
      throw new ReentrantLedgerOperationError(
        `Cannot execute exclusive ledger operation "${operationName}" re-entrantly.`,
      );
    }

    const locks = getWebLocks();
    if (!locks) {
      throw new WebLocksUnavailableError();
    }

    return locks.request(
      this.lockName,
      { mode: 'exclusive', ifAvailable: true },
      async (lock) => {
        if (!lock) {
          throw new RestoreLockBusyError();
        }

        this.exclusiveDepth += 1;
        try {
          const { state, latestSnapshot } = await readAuthoritativeRecoveryState(this.recoveryDb);

          if (state.activeRestore && options.allowActiveRestoreBarrier !== true) {
            throw new RestoreRecoveryRequiredError(
              undefined,
              state.activeRestoreId,
              state.activeSnapshotId,
            );
          }

          return await operation({
            state,
            latestSnapshot,
            recoveryDb: this.recoveryDb,
          });
        } finally {
          this.exclusiveDepth -= 1;
        }
      },
    );
  }
}

export function createLedgerCoordinator(
  options: CreateLedgerCoordinatorOptions = {},
): LedgerCoordinator {
  return new DefaultLedgerCoordinator(options);
}

let defaultCoordinator: LedgerCoordinator | null = null;

export function getDefaultLedgerCoordinator(): LedgerCoordinator {
  if (!defaultCoordinator) {
    defaultCoordinator = createLedgerCoordinator();
  }
  return defaultCoordinator;
}

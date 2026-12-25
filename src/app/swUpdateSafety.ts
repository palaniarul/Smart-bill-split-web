import type { RecoveryBannerStatus } from '../features/backup/RecoveryStatusBanner';

export type SwUpdateBlockReason =
  | 'restore_in_progress'
  | 'replay_in_progress'
  | 'recovery_required'
  | 'metadata_unavailable';

export interface SwUpdateSafetyInput {
  readonly restoreInProgress: boolean;
  readonly replayInProgress: boolean;
  readonly recoveryStatusKind: RecoveryBannerStatus['kind'];
}

export interface SwUpdateSafetyState {
  readonly canReload: boolean;
  readonly blockReason: SwUpdateBlockReason | null;
  readonly message: string | null;
}

export const SW_UPDATE_BLOCK_MESSAGES: Readonly<Record<SwUpdateBlockReason, string>> = {
  restore_in_progress:
    'Reload is temporarily paused while a backup restore is running. Wait for it to finish before updating.',
  replay_in_progress:
    'Reload is temporarily paused while recovery replay is running. Wait for it to finish before updating.',
  recovery_required:
    'Reload is temporarily paused because recovery protection is required. Finish recovery on Backup & Restore before updating.',
  metadata_unavailable:
    'Reload is temporarily paused because recovery metadata is unavailable. Export a backup and resolve the storage issue before updating.',
};

/**
 * Pure policy check deciding whether a user-triggered service-worker update reload
 * may execute safely right now.
 *
 * - Blocks during active restore or recovery replay operations.
 * - Blocks when a durable recovery barrier is active (`recovery_required`) or when
 *   authoritative recovery metadata cannot be read (`metadata_unavailable`).
 * - Allows reload in `'ok'` and `'stale_session'` states (when no operation is running).
 */
export function evaluateSwUpdateSafety(input: SwUpdateSafetyInput): SwUpdateSafetyState {
  if (input.restoreInProgress) {
    return {
      canReload: false,
      blockReason: 'restore_in_progress',
      message: SW_UPDATE_BLOCK_MESSAGES.restore_in_progress,
    };
  }
  if (input.replayInProgress) {
    return {
      canReload: false,
      blockReason: 'replay_in_progress',
      message: SW_UPDATE_BLOCK_MESSAGES.replay_in_progress,
    };
  }
  if (input.recoveryStatusKind === 'recovery_required') {
    return {
      canReload: false,
      blockReason: 'recovery_required',
      message: SW_UPDATE_BLOCK_MESSAGES.recovery_required,
    };
  }
  if (input.recoveryStatusKind === 'metadata_unavailable') {
    return {
      canReload: false,
      blockReason: 'metadata_unavailable',
      message: SW_UPDATE_BLOCK_MESSAGES.metadata_unavailable,
    };
  }
  return {
    canReload: true,
    blockReason: null,
    message: null,
  };
}

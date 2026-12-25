/**
 * Backup Format v2 import preparation and integrity verification (M6.3.1).
 *
 * Safety guarantees:
 * - Strictly checks `file.size <= 25 MB` BEFORE calling `file.text()`.
 * - Runs full strict schema, reference, split, financial invariant, and count-cap validation.
 * - Verifies canonical SHA-256 checksum excluding top-level `integrity` (array order preserved).
 * - Returns a deeply frozen `ValidatedRestorePlan` ONLY after ALL checks pass.
 * - ZERO production database dependency or writes (does not import Dexie or DB schema).
 */

import {
  MAX_BACKUP_FILE_BYTES,
  type BackupImportResult,
} from '../../domain/backup/backupV2Types';
import {
  createImmutableRestorePlan,
  validateBackupV2Text,
} from '../../domain/backup/backupV2Validator';
import { ChecksumUnavailableError, computeBackupEnvelopeChecksum } from './checksum';

function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

/**
 * Validates raw JSON text and verifies canonical SHA-256 integrity, returning an immutable
 * `ValidatedRestorePlan` only when every check passes. Performs ZERO database writes.
 */
export async function prepareBackupImportFromText(
  rawText: string,
  declaredByteSize?: number,
): Promise<BackupImportResult> {
  if (declaredByteSize !== undefined && (!Number.isFinite(declaredByteSize) || declaredByteSize < 0)) {
    return {
      ok: false,
      issues: [
        {
          code: 'SCHEMA_VIOLATION',
          path: '$',
          message: 'Invalid backup file size.',
        },
      ],
    };
  }

  if (declaredByteSize !== undefined && declaredByteSize > MAX_BACKUP_FILE_BYTES) {
    return {
      ok: false,
      issues: [
        {
          code: 'FILE_TOO_LARGE',
          path: '$',
          message: `Backup file exceeds the maximum allowed size of 25 MB (${MAX_BACKUP_FILE_BYTES.toLocaleString()} bytes).`,
        },
      ],
    };
  }

  const actualBytes = utf8ByteLength(rawText);
  const effectiveByteSize = Math.max(declaredByteSize ?? 0, actualBytes);

  const validation = validateBackupV2Text(rawText, effectiveByteSize);
  if (!validation.ok) {
    return { ok: false, issues: validation.issues };
  }

  let computedSha256: string;
  try {
    computedSha256 = await computeBackupEnvelopeChecksum(validation.envelope);
  } catch (error) {
    return {
      ok: false,
      issues: [
        {
          code: error instanceof ChecksumUnavailableError ? 'CHECKSUM_UNAVAILABLE' : 'INVALID_CHECKSUM',
          path: '$.integrity',
          message:
            error instanceof Error
              ? error.message
              : 'Unable to compute SHA-256 integrity checksum.',
        },
      ],
    };
  }

  if (computedSha256 !== validation.envelope.integrity.sha256) {
    return {
      ok: false,
      issues: [
        {
          code: 'INVALID_CHECKSUM',
          path: '$.integrity.sha256',
          message:
            'Integrity checksum mismatch. The backup file appears corrupted or modified. Note: SHA-256 detects corruption only, not file authenticity.',
        },
      ],
    };
  }

  const plan = createImmutableRestorePlan(
    validation.envelope,
    effectiveByteSize,
    computedSha256,
    validation.totalRecords,
  );

  return { ok: true, plan };
}

/**
 * Validates a user-selected `File` object and prepares an immutable `ValidatedRestorePlan`.
 * Enforces `file.size <= 25 MB` BEFORE calling `file.text()`.
 * Performs ZERO database writes.
 */
export async function prepareBackupImportFromFile(file: File): Promise<BackupImportResult> {
  if (!Number.isFinite(file.size) || file.size < 0) {
    return {
      ok: false,
      issues: [
        {
          code: 'SCHEMA_VIOLATION',
          path: '$',
          message: 'Invalid backup file size.',
        },
      ],
    };
  }

  if (file.size > MAX_BACKUP_FILE_BYTES) {
    return {
      ok: false,
      issues: [
        {
          code: 'FILE_TOO_LARGE',
          path: '$',
          message: `Backup file exceeds the maximum allowed size of 25 MB (${MAX_BACKUP_FILE_BYTES.toLocaleString()} bytes).`,
        },
      ],
    };
  }

  const rawText = await file.text();
  return prepareBackupImportFromText(rawText, file.size);
}

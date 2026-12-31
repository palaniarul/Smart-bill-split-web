/**
 * Backup Format v3 import preparation with strict legacy Backup v2 compatibility (Stage 4).
 *
 * Security & safety guarantees:
 * - Strictly checks `file.size <= 25 MB` BEFORE calling `file.text()`.
 * - Legacy Backup v2 imports:
 *   1. Validate strict 7-store, 13-key Expense v2 schema (rejecting hybrid v2/v3 fields).
 *   2. Verify original v2 SHA-256 checksum BEFORE any normalization.
 *   3. Normalize to 9-store v3 (`paymentMode: null`, empty Cash Pool stores).
 *   4. Re-validate normalized data against full Backup v3 validator.
 *   5. Freeze `ValidatedRestorePlan` preserving `backupSchemaVersion: 2`,
 *      `normalizedFromVersion: 2`, and the original verified v2 `sha256`.
 * - Native Backup v3 imports:
 *   1. Validate strict 9-store, 14-key Expense + Cash Pool invariants.
 *   2. Verify v3 SHA-256 checksum.
 *   3. Freeze `ValidatedRestorePlan` preserving `backupSchemaVersion: 3`,
 *      `normalizedFromVersion: null`, and the verified v3 `sha256`.
 * - Legacy v1 backups remain strictly rejected (`LEGACY_V1_UNSUPPORTED`).
 * - ZERO production database dependency or writes (does not import Dexie or DB schema).
 */

import {
  BACKUP_V2_SCHEMA_VERSION,
} from '../../domain/backup/backupV2Types';
import { validateBackupV2Object } from '../../domain/backup/backupV2Validator';
import {
  BACKUP_V3_SCHEMA_VERSION,
  MAX_BACKUP_FILE_BYTES,
  type BackupV3ImportResult,
} from '../../domain/backup/backupV3Types';
import {
  createImmutableRestorePlan,
  normalizeV2EnvelopeToV3,
  validateBackupV3Object,
  validateNormalizedV3Envelope,
} from '../../domain/backup/backupV3Validator';
import { ChecksumUnavailableError, computeBackupEnvelopeChecksum } from './checksum';

function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

async function computeChecksumOrIssues(
  envelope: object,
): Promise<
  | { readonly ok: true; readonly sha256: string }
  | Extract<BackupV3ImportResult, { readonly ok: false }>
> {
  try {
    const sha256 = await computeBackupEnvelopeChecksum(envelope);
    return { ok: true, sha256 };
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
}

/**
 * Validates raw JSON text (v3 native or legacy v2) and verifies canonical SHA-256 integrity,
 * returning a deeply frozen 9-store `ValidatedRestorePlan` only when every check passes.
 * Performs ZERO database writes.
 */
export async function prepareBackupImportFromText(
  rawText: string,
  declaredByteSize?: number,
): Promise<BackupV3ImportResult> {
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

  if (effectiveByteSize > MAX_BACKUP_FILE_BYTES) {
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

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      issues: [
        {
          code: 'INVALID_JSON',
          path: '$',
          message: 'The selected file is not valid JSON.',
        },
      ],
    };
  }

  // Legacy Backup v2 path:
  // 1) Strict v2 validation (rejects hybrid v2/v3 fields)
  // 2) Verify original v2 SHA-256 BEFORE normalization
  // 3) Normalize v2 -> v3
  // 4) Validate normalized 9-store payload with full Backup v3 validator
  if (
    isPlainObject(parsed) &&
    Object.prototype.hasOwnProperty.call(parsed, 'backupSchemaVersion') &&
    parsed.backupSchemaVersion === BACKUP_V2_SCHEMA_VERSION
  ) {
    const v2Validation = validateBackupV2Object(parsed);
    if (!v2Validation.ok) {
      return { ok: false, issues: v2Validation.issues };
    }

    const v2Checksum = await computeChecksumOrIssues(v2Validation.envelope);
    if (!v2Checksum.ok) {
      return v2Checksum;
    }

    if (v2Checksum.sha256 !== v2Validation.envelope.integrity.sha256) {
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

    const normalizedUnsignedV3 = normalizeV2EnvelopeToV3(v2Validation.envelope);
    const v3NormalizedCheck = validateNormalizedV3Envelope(normalizedUnsignedV3);
    if (!v3NormalizedCheck.ok) {
      return { ok: false, issues: v3NormalizedCheck.issues };
    }

    const plan = createImmutableRestorePlan({
      envelope: v3NormalizedCheck.envelope,
      originalBackupSchemaVersion: BACKUP_V2_SCHEMA_VERSION,
      normalizedFromVersion: BACKUP_V2_SCHEMA_VERSION,
      byteSize: effectiveByteSize,
      verifiedOriginalSha256: v2Checksum.sha256,
      totalRecords: v3NormalizedCheck.totalRecords,
    });

    return { ok: true, plan };
  }

  // Native Backup v3 path (also rejects legacy v1 and unsupported versions via validateBackupV3Object).
  const validation = validateBackupV3Object(parsed);
  if (!validation.ok) {
    return { ok: false, issues: validation.issues };
  }

  const checksum = await computeChecksumOrIssues(validation.envelope);
  if (!checksum.ok) {
    return checksum;
  }

  if (checksum.sha256 !== validation.envelope.integrity.sha256) {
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

  const plan = createImmutableRestorePlan({
    envelope: validation.envelope,
    originalBackupSchemaVersion: BACKUP_V3_SCHEMA_VERSION,
    normalizedFromVersion: null,
    byteSize: effectiveByteSize,
    verifiedOriginalSha256: checksum.sha256,
    totalRecords: validation.totalRecords,
  });

  return { ok: true, plan };
}

/**
 * Validates a user-selected `File` object and prepares an immutable `ValidatedRestorePlan`.
 * Enforces `file.size <= 25 MB` BEFORE calling `file.text()`.
 * Performs ZERO database writes.
 */
export async function prepareBackupImportFromFile(file: File): Promise<BackupV3ImportResult> {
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

/**
 * Web Crypto SHA-256 checksum helpers for Smart Split Bills Backup Format v2 (M6.3.1).
 *
 * Security boundary: unkeyed SHA-256 detects accidental corruption or tampering relative to the
 * embedded digest — it does NOT authenticate origin or author identity.
 */

import { serializeBackupEnvelopeForChecksum } from '../../domain/backup/canonicalJson';

export class ChecksumUnavailableError extends Error {
  constructor(
    message = 'SHA-256 integrity verification requires Web Crypto API (crypto.subtle), which is unavailable in this environment.',
  ) {
    super(message);
    this.name = 'ChecksumUnavailableError';
  }
}

function bufferToLowerHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i]!.toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Computes a lowercase 64-character hexadecimal SHA-256 digest of a UTF-8 string.
 */
export async function computeUtf8Sha256Hex(input: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle || typeof subtle.digest !== 'function') {
    throw new ChecksumUnavailableError();
  }
  const encoded = new TextEncoder().encode(input);
  const digestBuffer = await subtle.digest('SHA-256', encoded);
  return bufferToLowerHex(digestBuffer);
}

/**
 * Computes the canonical SHA-256 digest of a Backup v2 envelope excluding its top-level
 * `integrity` field (`sorted-keys-utf8-no-ws-v1`).
 */
export async function computeBackupEnvelopeChecksum(envelope: object): Promise<string> {
  const canonical = serializeBackupEnvelopeForChecksum(envelope);
  return computeUtf8Sha256Hex(canonical);
}

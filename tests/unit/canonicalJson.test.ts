import { describe, expect, it, vi } from 'vitest';
import {
  CanonicalJsonError,
  compareRecordIds,
  serializeBackupEnvelopeForChecksum,
  serializeCanonicalJson,
} from '../../src/domain/backup/canonicalJson';
import {
  ChecksumUnavailableError,
  computeBackupEnvelopeChecksum,
  computeUtf8Sha256Hex,
} from '../../src/data/backup/checksum';

describe('M6.3.1 canonicalJson & SHA-256 checksum', () => {
  it('sorts object keys strictly by UTF-16 code-unit order and strips whitespace', () => {
    const a = { z: 1, a: 2, B: 3, nested: { b: true, a: null } };
    const b = { nested: { a: null, b: true }, B: 3, a: 2, z: 1 };
    const expected = '{"B":3,"a":2,"nested":{"a":null,"b":true},"z":1}';

    expect(serializeCanonicalJson(a)).toBe(expected);
    expect(serializeCanonicalJson(b)).toBe(expected);
    expect(compareRecordIds('B', 'a')).toBe(-1); // 'B' (66) < 'a' (97)
  });

  it('preserves array order verbatim during canonicalization', () => {
    const first = serializeCanonicalJson({ ids: ['b', 'a', 'c'] });
    const second = serializeCanonicalJson({ ids: ['a', 'b', 'c'] });

    expect(first).toBe('{"ids":["b","a","c"]}');
    expect(second).toBe('{"ids":["a","b","c"]}');
    expect(first).not.toBe(second);
  });

  it('excludes only top-level integrity field when hashing backup envelopes', () => {
    const envelopeA = {
      formatId: 'smart-split-bills-backup',
      backupSchemaVersion: 2,
      integrity: { algorithm: 'SHA-256', sha256: '0'.repeat(64) },
      data: { nested: { integrity: 'keep-me' } },
    };
    const envelopeB = {
      ...envelopeA,
      integrity: { algorithm: 'SHA-256', sha256: 'f'.repeat(64) },
    };

    const canonicalA = serializeBackupEnvelopeForChecksum(envelopeA);
    const canonicalB = serializeBackupEnvelopeForChecksum(envelopeB);
    expect(canonicalA).toBe(canonicalB);
    expect(canonicalA).toContain('"nested":{"integrity":"keep-me"}');
    expect(canonicalA).not.toContain('00000000');
  });

  it('normalizes -0 to 0', () => {
    expect(serializeCanonicalJson({ v: -0 })).toBe('{"v":0}');
  });

  it('rejects non-finite numbers, undefined, non-plain objects, sparse arrays, circular refs, and forbidden keys', () => {
    expect(() => serializeCanonicalJson({ v: Number.NaN })).toThrow(CanonicalJsonError);
    expect(() => serializeCanonicalJson({ v: Number.POSITIVE_INFINITY })).toThrow(
      CanonicalJsonError,
    );
    expect(() => serializeCanonicalJson({ v: Number.NEGATIVE_INFINITY })).toThrow(
      CanonicalJsonError,
    );
    expect(() => serializeCanonicalJson({ v: undefined })).toThrow(CanonicalJsonError);
    expect(() => serializeCanonicalJson([undefined])).toThrow(CanonicalJsonError);
    expect(() => serializeCanonicalJson(undefined)).toThrow(CanonicalJsonError);
    expect(() => serializeCanonicalJson({ d: new Date() })).toThrow(CanonicalJsonError);
    expect(() => serializeCanonicalJson(JSON.parse('{"__proto__":{"a":1}}'))).toThrow(
      CanonicalJsonError,
    );
    expect(() => serializeCanonicalJson({ constructor: 1 })).toThrow(CanonicalJsonError);
    expect(() => serializeCanonicalJson({ prototype: 1 })).toThrow(CanonicalJsonError);

    const sparse = new Array<number>(2);
    sparse[1] = 1;
    expect(() => serializeCanonicalJson(sparse)).toThrow(CanonicalJsonError);

    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(() => serializeCanonicalJson(cyclic)).toThrow(CanonicalJsonError);
  });

  it('matches known FIPS 180-4 SHA-256 test vectors', async () => {
    expect(await computeUtf8Sha256Hex('')).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
    expect(await computeUtf8Sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(await computeUtf8Sha256Hex('{"a":1,"b":2}')).toBe(
      '43258cff783fe7036d8a43033f830adfc60ec037382473548ac742b888292777',
    );
  });

  it('produces identical checksum regardless of key order or top-level integrity content', async () => {
    const hash1 = await computeBackupEnvelopeChecksum({
      b: 2,
      a: 1,
      integrity: { sha256: 'a'.repeat(64) },
    });
    const hash2 = await computeBackupEnvelopeChecksum({
      integrity: { sha256: 'b'.repeat(64) },
      a: 1,
      b: 2,
    });
    expect(hash1).toBe(hash2);
    expect(hash1).toBe('43258cff783fe7036d8a43033f830adfc60ec037382473548ac742b888292777');
  });

  it('throws ChecksumUnavailableError when crypto.subtle is unavailable', async () => {
    const originalCrypto = globalThis.crypto;
    vi.stubGlobal('crypto', undefined);
    try {
      await expect(computeUtf8Sha256Hex('abc')).rejects.toThrow(ChecksumUnavailableError);
    } finally {
      vi.stubGlobal('crypto', originalCrypto);
    }
  });
});

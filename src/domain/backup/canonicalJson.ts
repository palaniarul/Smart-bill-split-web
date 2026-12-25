/**
 * Deterministic canonical JSON serializer (`sorted-keys-utf8-no-ws-v1`) for Smart Split Bills.
 * Strictly zero imports from React, DOM, Dexie, or Capacitor.
 *
 * Rules:
 * - Object keys sorted strictly by UTF-16 code-unit ascending order (never `localeCompare`).
 * - Array order is preserved verbatim during canonicalization.
 * - Compact JSON with zero insignificant whitespace.
 * - Rejects `undefined`, `NaN`, `Infinity`, `-Infinity`, `bigint`, `symbol`, `function`,
 *   non-plain objects, circular references, and prototype-pollution keys (`__proto__`,
 *   `constructor`, `prototype`).
 * - Normalizes `-0` to `0`.
 */

export class CanonicalJsonError extends Error {
  constructor(
    message: string,
    public readonly path: string,
  ) {
    super(message);
    this.name = 'CanonicalJsonError';
  }
}

const FORBIDDEN_KEYS = new Set<string>(['__proto__', 'constructor', 'prototype']);

/**
 * Compares two strings strictly by UTF-16 code-unit ascending order.
 */
export function compareCodeUnits(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Compares two entity IDs deterministically by UTF-16 code-unit ascending order.
 */
export function compareRecordIds(a: string, b: string): number {
  return compareCodeUnits(a, b);
}

function isPlainObject(value: object): value is Record<string, unknown> {
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

function serializeValue(
  value: unknown,
  path: string,
  seen: Set<object>,
  omitKeys: ReadonlySet<string> | null,
): string {
  if (value === null) {
    return 'null';
  }

  const valueType = typeof value;

  if (valueType === 'boolean') {
    return value ? 'true' : 'false';
  }

  if (valueType === 'number') {
    if (!Number.isFinite(value)) {
      throw new CanonicalJsonError(
        `Non-finite number (${String(value)}) cannot be canonicalized.`,
        path,
      );
    }
    const normalized = Object.is(value, -0) ? 0 : value;
    return JSON.stringify(normalized);
  }

  if (valueType === 'string') {
    return JSON.stringify(value);
  }

  if (valueType === 'undefined') {
    throw new CanonicalJsonError('Undefined values are not permitted in canonical JSON.', path);
  }

  if (valueType === 'bigint' || valueType === 'symbol' || valueType === 'function') {
    throw new CanonicalJsonError(`Unsupported value type "${valueType}" in canonical JSON.`, path);
  }

  // value is a non-null object
  const obj = value as object;
  if (seen.has(obj)) {
    throw new CanonicalJsonError('Circular reference detected in canonical JSON.', path);
  }

  if (Array.isArray(obj)) {
    seen.add(obj);
    try {
      const parts: string[] = new Array<string>(obj.length);
      for (let i = 0; i < obj.length; i += 1) {
        if (!Object.prototype.hasOwnProperty.call(obj, i)) {
          throw new CanonicalJsonError('Sparse arrays are not permitted in canonical JSON.', `${path}[${i}]`);
        }
        parts[i] = serializeValue(obj[i], `${path}[${i}]`, seen, null);
      }
      return `[${parts.join(',')}]`;
    } finally {
      seen.delete(obj);
    }
  }

  if (!isPlainObject(obj)) {
    throw new CanonicalJsonError('Only plain JSON objects are permitted in canonical JSON.', path);
  }

  seen.add(obj);
  try {
    const ownKeys = Object.keys(obj);
    const filteredKeys: string[] = [];
    for (const key of ownKeys) {
      if (FORBIDDEN_KEYS.has(key)) {
        throw new CanonicalJsonError(`Forbidden property key "${key}" detected.`, `${path}.${key}`);
      }
      if (omitKeys !== null && omitKeys.has(key)) {
        continue;
      }
      filteredKeys.push(key);
    }

    filteredKeys.sort(compareCodeUnits);

    const entries: string[] = new Array<string>(filteredKeys.length);
    for (let i = 0; i < filteredKeys.length; i += 1) {
      const key = filteredKeys[i]!;
      const propPath = path === '$' ? `$.${key}` : `${path}.${key}`;
      const serializedKey = JSON.stringify(key);
      const serializedPropValue = serializeValue(obj[key], propPath, seen, null);
      entries[i] = `${serializedKey}:${serializedPropValue}`;
    }
    return `{${entries.join(',')}}`;
  } finally {
    seen.delete(obj);
  }
}

export interface CanonicalJsonOptions {
  readonly omitTopLevelKeys?: readonly string[];
}

/**
 * Serializes a JSON-compatible value into deterministic compact canonical JSON.
 */
export function serializeCanonicalJson(value: unknown, options: CanonicalJsonOptions = {}): string {
  const omitKeys =
    options.omitTopLevelKeys && options.omitTopLevelKeys.length > 0
      ? new Set<string>(options.omitTopLevelKeys)
      : null;
  return serializeValue(value, '$', new Set<object>(), omitKeys);
}

/**
 * Serializes a Backup v2 envelope for SHA-256 checksum computation by excluding
 * the top-level `integrity` field while preserving array order verbatim.
 */
export function serializeBackupEnvelopeForChecksum(envelope: object): string {
  return serializeCanonicalJson(envelope, { omitTopLevelKeys: ['integrity'] });
}

/**
 * Cryptographically random share-token generation and validation helpers.
 * Uses 32 random bytes (256 bits of entropy) encoded as URL-safe base64url (43 chars).
 * Matches Firestore Security Rules pattern: ^[A-Za-z0-9_-]{32,64}$
 */

const SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,64}$/;

export function isValidShareToken(token: string): boolean {
  return SHARE_TOKEN_PATTERN.test(token);
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    const value = bytes[i];
    if (value !== undefined) {
      binary += String.fromCharCode(value);
    }
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function generateShareToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const token = bytesToBase64Url(bytes);
  if (!isValidShareToken(token)) {
    throw new Error('Generated share token failed format validation.');
  }
  return token;
}

export function buildShareLinkUrl(token: string, origin?: string): string {
  if (!isValidShareToken(token)) {
    throw new Error('Invalid share token format.');
  }
  const baseOrigin =
    origin ?? (typeof window !== 'undefined' ? window.location.origin : '');
  const basePath =
    typeof window !== 'undefined' && window.location.pathname && window.location.pathname !== '/'
      ? window.location.pathname
      : '/';
  return `${baseOrigin}${basePath}#/share/${encodeURIComponent(token)}`;
}

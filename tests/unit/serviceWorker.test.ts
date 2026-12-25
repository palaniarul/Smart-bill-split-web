import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const SW_SOURCE = readFileSync(resolve(process.cwd(), 'public/sw.js'), 'utf-8');

interface MockSwEnv {
  listeners: Map<string, (event: unknown) => void>;
  cacheAddAll: ReturnType<typeof vi.fn>;
  cachePut: ReturnType<typeof vi.fn>;
  cacheDelete: ReturnType<typeof vi.fn>;
  cacheMatch: ReturnType<typeof vi.fn>;
  skipWaiting: ReturnType<typeof vi.fn>;
  fetchMock: ReturnType<typeof vi.fn>;
}

function loadServiceWorker(initialCacheKeys: string[] = []): MockSwEnv {
  const listeners = new Map<string, (event: unknown) => void>();
  const cachePut = vi.fn(async () => undefined);
  const cacheDelete = vi.fn(async () => true);
  const cacheMatch = vi.fn(async () => undefined);
  const cacheAddAll = vi.fn(async () => undefined);
  const skipWaiting = vi.fn(async () => undefined);
  const fetchMock = vi.fn();

  const selfMock = {
    location: { origin: 'https://smart-split-bills.example' },
    skipWaiting,
    clients: { claim: vi.fn(async () => undefined) },
    addEventListener: (type: string, handler: (event: unknown) => void) => {
      listeners.set(type, handler);
    },
  };

  const cachesMock = {
    open: vi.fn(async () => ({ addAll: cacheAddAll, put: cachePut })),
    keys: vi.fn(async () => initialCacheKeys),
    delete: cacheDelete,
    match: cacheMatch,
  };

  const context = vm.createContext({
    self: selfMock,
    caches: cachesMock,
    fetch: fetchMock,
    URL,
    Response,
  });
  vm.runInContext(SW_SOURCE, context);

  return { listeners, cacheAddAll, cachePut, cacheDelete, cacheMatch, skipWaiting, fetchMock };
}

function makeResponse(status = 200, headers: Record<string, string> = {}): Response {
  const resp = new Response('body', { status, headers });
  Object.defineProperty(resp, 'type', { value: 'basic' });
  return resp;
}

describe('M1 service worker security & caching audit (public/sw.js)', () => {
  it('never references indexedDB or Dexie', () => {
    const executableSource = SW_SOURCE.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(executableSource).not.toMatch(/\bindexedDB\b/i);
    expect(executableSource).not.toMatch(/\bdexie\b/i);
  });

  it('defers skipWaiting during install and activates only on explicit SKIP_WAITING message', async () => {
    const env = loadServiceWorker();
    let settled: Promise<unknown> | undefined;
    env.listeners.get('install')?.({
      waitUntil: (promise: Promise<unknown>) => {
        settled = promise;
      },
    });
    await settled;

    expect(env.cacheAddAll).toHaveBeenCalledTimes(1);
    expect(env.cacheAddAll.mock.calls[0]?.[0]).toEqual(
      expect.arrayContaining([
        './pwa-192x192.png',
        './pwa-512x512.png',
        './pwa-maskable-512x512.png',
        './apple-touch-icon.png',
      ]),
    );
    expect(env.skipWaiting).not.toHaveBeenCalled();

    env.listeners.get('message')?.({ data: { type: 'OTHER' } });
    expect(env.skipWaiting).not.toHaveBeenCalled();

    env.listeners.get('message')?.({ data: { type: 'SKIP_WAITING' } });
    expect(env.skipWaiting).toHaveBeenCalledTimes(1);
  });

  it('cleans only old smart-split-bills-shell-* caches and preserves unrelated caches', async () => {
    const env = loadServiceWorker([
      'smart-split-bills-shell-v0',
      'smart-split-bills-shell-v1',
      'smart-split-bills-shell-v2',
      'other-app-cache-v1',
    ]);
    let settled: Promise<unknown> | undefined;
    env.listeners.get('activate')?.({
      waitUntil: (promise: Promise<unknown>) => {
        settled = promise;
      },
    });
    await settled;

    expect(env.cacheDelete).toHaveBeenCalledTimes(2);
    expect(env.cacheDelete).toHaveBeenCalledWith('smart-split-bills-shell-v0');
    expect(env.cacheDelete).toHaveBeenCalledWith('smart-split-bills-shell-v1');
    expect(env.cacheDelete).not.toHaveBeenCalledWith('smart-split-bills-shell-v2');
    expect(env.cacheDelete).not.toHaveBeenCalledWith('other-app-cache-v1');
  });

  it('ignores POST, cross-origin, /api/*, *.json, /sw.js, and query-string requests', () => {
    const env = loadServiceWorker();
    const fetchHandler = env.listeners.get('fetch');
    const excluded = [
      { url: 'https://smart-split-bills.example/assets/a.js', method: 'POST', mode: 'cors' },
      { url: 'https://other.example/assets/a.js', method: 'GET', mode: 'cors' },
      { url: 'https://smart-split-bills.example/api/expenses', method: 'GET', mode: 'cors' },
      {
        url: 'https://smart-split-bills.example/smart-split-bills-backup.json',
        method: 'GET',
        mode: 'cors',
      },
      { url: 'https://smart-split-bills.example/sw.js', method: 'GET', mode: 'cors' },
      { url: 'https://smart-split-bills.example/assets/a.js?v=1', method: 'GET', mode: 'cors' },
    ];

    for (const req of excluded) {
      const respondWith = vi.fn();
      fetchHandler?.({ request: req, respondWith });
      expect(respondWith).not.toHaveBeenCalled();
    }
  });

  it('caches ok hashed /assets/* responses but skips private/no-store responses', async () => {
    const env = loadServiceWorker();
    const fetchHandler = env.listeners.get('fetch');

    env.fetchMock.mockResolvedValueOnce(
      makeResponse(200, { 'cache-control': 'public, immutable' }),
    );
    let responsePromise: Promise<Response> | undefined;
    fetchHandler?.({
      request: {
        url: 'https://smart-split-bills.example/assets/index-abc123.js',
        method: 'GET',
        mode: 'cors',
      },
      respondWith: (p: Promise<Response>) => {
        responsePromise = p;
      },
    });
    await responsePromise;
    await Promise.resolve();
    expect(env.cachePut).toHaveBeenCalledTimes(1);

    env.cachePut.mockClear();
    env.fetchMock.mockResolvedValueOnce(makeResponse(200, { 'cache-control': 'no-store' }));
    fetchHandler?.({
      request: {
        url: 'https://smart-split-bills.example/assets/private-xyz.js',
        method: 'GET',
        mode: 'cors',
      },
      respondWith: (p: Promise<Response>) => {
        responsePromise = p;
      },
    });
    await responsePromise;
    await Promise.resolve();
    expect(env.cachePut).not.toHaveBeenCalled();
  });

  it('returns HTTP 500 transparently on navigation and falls back offline only on rejection', async () => {
    const env = loadServiceWorker();
    const fetchHandler = env.listeners.get('fetch');

    env.fetchMock.mockResolvedValueOnce(makeResponse(500));
    let navPromise: Promise<Response> | undefined;
    fetchHandler?.({
      request: {
        url: 'https://smart-split-bills.example/',
        method: 'GET',
        mode: 'navigate',
      },
      respondWith: (p: Promise<Response>) => {
        navPromise = p;
      },
    });
    const errResponse = await navPromise;
    expect(errResponse?.status).toBe(500);
    expect(env.cacheMatch).not.toHaveBeenCalled();

    const offlineShell = makeResponse(200);
    env.fetchMock.mockRejectedValueOnce(new TypeError('Offline'));
    env.cacheMatch.mockResolvedValueOnce(offlineShell);
    fetchHandler?.({
      request: {
        url: 'https://smart-split-bills.example/',
        method: 'GET',
        mode: 'navigate',
      },
      respondWith: (p: Promise<Response>) => {
        navPromise = p;
      },
    });
    const fallbackResponse = await navPromise;
    expect(fallbackResponse).toBe(offlineShell);
  });
});

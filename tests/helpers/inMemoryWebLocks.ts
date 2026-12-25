/**
 * Spec-faithful in-memory Web Locks API shim strictly for Vitest/jsdom tests.
 * NEVER imported by production code.
 */

export interface MockLock {
  readonly name: string;
  readonly mode: 'shared' | 'exclusive';
}

export interface MockLockRequestOptions {
  readonly mode?: 'shared' | 'exclusive';
  readonly ifAvailable?: boolean;
}

interface LockQueueEntry {
  readonly name: string;
  readonly mode: 'shared' | 'exclusive';
  readonly run: (lock: MockLock) => void;
}

interface LockState {
  sharedHeld: number;
  exclusiveHeld: boolean;
  queue: LockQueueEntry[];
}

export interface InMemoryLockManager {
  request<T>(
    name: string,
    optionsOrCallback: MockLockRequestOptions | ((lock: MockLock | null) => Promise<T> | T),
    maybeCallback?: (lock: MockLock | null) => Promise<T> | T,
  ): Promise<T>;
  readonly callLog: Array<{ readonly name: string; readonly mode: 'shared' | 'exclusive'; readonly ifAvailable: boolean; readonly granted: boolean }>;
  reset(): void;
}

export function createInMemoryLockManager(): InMemoryLockManager {
  const states = new Map<string, LockState>();
  const callLog: Array<{ readonly name: string; readonly mode: 'shared' | 'exclusive'; readonly ifAvailable: boolean; readonly granted: boolean }> = [];

  function getState(name: string): LockState {
    let state = states.get(name);
    if (!state) {
      state = { sharedHeld: 0, exclusiveHeld: false, queue: [] };
      states.set(name, state);
    }
    return state;
  }

  function canGrant(state: LockState, mode: 'shared' | 'exclusive', considerQueue: boolean): boolean {
    if (mode === 'exclusive') {
      return !state.exclusiveHeld && state.sharedHeld === 0;
    }
    if (state.exclusiveHeld) {
      return false;
    }
    if (considerQueue && state.queue.some((entry) => entry.mode === 'exclusive')) {
      return false;
    }
    return true;
  }

  function drain(name: string): void {
    const state = getState(name);
    while (state.queue.length > 0) {
      const next = state.queue[0]!;
      if (!canGrant(state, next.mode, false)) {
        break;
      }
      state.queue.shift();
      if (next.mode === 'exclusive') {
        state.exclusiveHeld = true;
      } else {
        state.sharedHeld += 1;
      }
      next.run({ name: next.name, mode: next.mode });
    }
  }

  function release(name: string, mode: 'shared' | 'exclusive'): void {
    const state = getState(name);
    if (mode === 'exclusive') {
      state.exclusiveHeld = false;
    } else {
      state.sharedHeld = Math.max(0, state.sharedHeld - 1);
    }
    drain(name);
  }

  const request: InMemoryLockManager['request'] = async <T,>(
    name: string,
    optionsOrCallback: MockLockRequestOptions | ((lock: MockLock | null) => Promise<T> | T),
    maybeCallback?: (lock: MockLock | null) => Promise<T> | T,
  ): Promise<T> => {
    const options: MockLockRequestOptions =
      typeof optionsOrCallback === 'function' ? {} : optionsOrCallback;
    const callback =
      typeof optionsOrCallback === 'function' ? optionsOrCallback : maybeCallback;
    if (!callback) {
      throw new TypeError('Lock callback is required.');
    }

    const mode: 'shared' | 'exclusive' = options.mode ?? 'exclusive';
    const ifAvailable = options.ifAvailable === true;
    const state = getState(name);

    const runWithLock = async (lock: MockLock): Promise<T> => {
      try {
        return await callback(lock);
      } finally {
        release(name, mode);
      }
    };

    if (canGrant(state, mode, true)) {
      if (mode === 'exclusive') {
        state.exclusiveHeld = true;
      } else {
        state.sharedHeld += 1;
      }
      callLog.push({ name, mode, ifAvailable, granted: true });
      return runWithLock({ name, mode });
    }

    if (ifAvailable) {
      callLog.push({ name, mode, ifAvailable, granted: false });
      return callback(null);
    }

    return new Promise<T>((resolve, reject) => {
      state.queue.push({
        name,
        mode,
        run: (lock) => {
          callLog.push({ name, mode, ifAvailable, granted: true });
          runWithLock(lock).then(resolve, reject);
        },
      });
    });
  };

  return {
    request,
    callLog,
    reset() {
      states.clear();
      callLog.length = 0;
    },
  };
}

export function installInMemoryWebLocks(manager: InMemoryLockManager = createInMemoryLockManager()): InMemoryLockManager {
  Object.defineProperty(globalThis.navigator, 'locks', {
    value: manager,
    configurable: true,
    writable: true,
  });
  return manager;
}

export function removeWebLocks(): () => void {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis.navigator, 'locks');
  Object.defineProperty(globalThis.navigator, 'locks', {
    value: undefined,
    configurable: true,
    writable: true,
  });
  return () => {
    if (descriptor) {
      Object.defineProperty(globalThis.navigator, 'locks', descriptor);
    } else {
      delete (globalThis.navigator as { locks?: unknown }).locks;
    }
  };
}

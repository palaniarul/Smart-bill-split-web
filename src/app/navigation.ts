import { useCallback, useEffect, useRef, useState } from 'react';

export interface SsbHistoryState {
  readonly ssbEntryId: string;
  readonly ssbIndex: number;
  readonly ssbHash: string;
  readonly ssbOverlay: string | null;
}

export interface UnsavedChangesGuardApi {
  readonly confirmOpen: boolean;
  readonly confirmDiscard: () => void;
  readonly keepEditing: () => void;
  readonly requestNavigation: (action: () => void) => void;
  readonly allowLeaveOnce: () => void;
}

export interface OverlayBackStateApi {
  readonly isOpen: boolean;
  readonly open: () => void;
  readonly close: () => void;
}

type NavigationListener = (hash: string, state: SsbHistoryState | null) => void;
type PopStateInterceptor = (
  nextState: SsbHistoryState | null,
  rawHash: string,
  previousState: SsbHistoryState | null,
) => boolean;

type PendingTraversal =
  | {
      readonly kind: 'tracked';
      readonly delta: number;
      readonly targetEntryId: string;
      readonly targetHash: string;
    }
  | {
      readonly kind: 'same_slot';
      readonly targetHash: string;
    }
  | {
      readonly kind: 'external';
      readonly targetHash: string;
    }
  | {
      readonly kind: 'in_app';
      readonly action: () => void;
    };

type InternalGuardState =
  | {
      readonly mode: 'RESTORING_FORM';
      readonly expectEntryId: string;
      readonly attempts: number;
    }
  | {
      readonly mode: 'ALLOW_DISCARD_TRAVERSAL';
      readonly expectEntryId: string | null;
      readonly expectIndex: number | null;
    };

interface ActiveDirtyGuard {
  readonly id: string;
  readonly isDirty: () => boolean;
  readonly onPopState: PopStateInterceptor;
  readonly requestAction: (action: () => void) => void;
}

interface ActiveOverlayEntry {
  readonly overlayId: string;
  readonly ownerEntryId: string;
  readonly closeFromPop: () => void;
}

const DEFAULT_ROOT_HASH = '#/trips';
const MAX_RESTORE_ATTEMPTS = 4;

let entryCounter = 0;
let lastObservedState: SsbHistoryState | null = null;
let popListenerAttached = false;
let pendingOverlayPopHandler: (() => void) | null = null;

const navigationListeners = new Set<NavigationListener>();
const dirtyGuards: ActiveDirtyGuard[] = [];
const overlayStack: ActiveOverlayEntry[] = [];

function nextEntryId(prefix = 'ssb'): string {
  entryCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${entryCounter.toString(36)}`;
}

export function normalizeHash(rawHash: string): string {
  const trimmed = rawHash.trim();
  if (trimmed === '' || trimmed === '#' || trimmed === '#/') {
    return DEFAULT_ROOT_HASH;
  }
  return trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
}

export function readSsbHistoryState(rawState?: unknown): SsbHistoryState | null {
  const candidate =
    arguments.length > 0 ? rawState : typeof window !== 'undefined' ? window.history.state : null;
  if (!candidate || typeof candidate !== 'object') {
    return null;
  }
  const record = candidate as Record<string, unknown>;
  if (
    typeof record.ssbEntryId !== 'string' ||
    record.ssbEntryId.length === 0 ||
    typeof record.ssbIndex !== 'number' ||
    !Number.isInteger(record.ssbIndex) ||
    record.ssbIndex < 0 ||
    typeof record.ssbHash !== 'string'
  ) {
    return null;
  }
  if (record.ssbOverlay !== null && typeof record.ssbOverlay !== 'string') {
    return null;
  }
  return {
    ssbEntryId: record.ssbEntryId,
    ssbIndex: record.ssbIndex,
    ssbHash: normalizeHash(record.ssbHash),
    ssbOverlay: record.ssbOverlay,
  };
}

function notifyNavigation(hash: string, state: SsbHistoryState | null): void {
  const normalized = normalizeHash(hash);
  for (const listener of navigationListeners) {
    listener(normalized, state);
  }
}

function getActiveDirtyGuard(): ActiveDirtyGuard | null {
  for (let i = dirtyGuards.length - 1; i >= 0; i -= 1) {
    const guard = dirtyGuards[i];
    if (guard && guard.isDirty()) {
      return guard;
    }
  }
  return null;
}

function handleGlobalPopState(event: PopStateEvent): void {
  if (typeof window === 'undefined') return;
  const previousState = lastObservedState;
  const nextState = readSsbHistoryState(event.state);
  const rawHash = window.location.hash;

  // Programmatic overlay dismissal already triggered window.history.back().
  if (pendingOverlayPopHandler) {
    const finish = pendingOverlayPopHandler;
    pendingOverlayPopHandler = null;
    lastObservedState = nextState;
    finish();
    return;
  }

  // Handle Back/Forward popping an active overlay on the same route entry without firing dirty guards.
  if (previousState?.ssbOverlay !== null && overlayStack.length > 0) {
    const topOverlay = overlayStack[overlayStack.length - 1];
    const poppedSameRoute =
      previousState !== null &&
      nextState !== null &&
      topOverlay !== undefined &&
      previousState.ssbOverlay === topOverlay.overlayId &&
      nextState.ssbEntryId === topOverlay.ownerEntryId &&
      nextState.ssbOverlay !== topOverlay.overlayId;

    if (poppedSameRoute && topOverlay) {
      lastObservedState = nextState;
      overlayStack.pop();
      topOverlay.closeFromPop();
      return;
    }
  }

  // Check the topmost active dirty guard BEFORE notifying AppShell so form state never unmounts.
  const activeGuard = dirtyGuards.length > 0 ? dirtyGuards[dirtyGuards.length - 1] : null;
  if (activeGuard && activeGuard.onPopState(nextState, rawHash, previousState)) {
    return;
  }

  // If leaving a route while an overlay was still open, clear matching orphaned overlay entries.
  while (overlayStack.length > 0) {
    const top = overlayStack[overlayStack.length - 1];
    if (!top) break;
    if (nextState && nextState.ssbOverlay === top.overlayId) {
      break;
    }
    if (nextState && nextState.ssbEntryId === top.ownerEntryId && nextState.ssbOverlay !== null) {
      break;
    }
    overlayStack.pop();
    top.closeFromPop();
  }

  lastObservedState = nextState;
  notifyNavigation(nextState?.ssbHash ?? rawHash, nextState);
}

function statesEqual(a: SsbHistoryState | null, b: SsbHistoryState | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.ssbEntryId === b.ssbEntryId &&
    a.ssbIndex === b.ssbIndex &&
    a.ssbHash === b.ssbHash &&
    a.ssbOverlay === b.ssbOverlay
  );
}

function handleGlobalHashChange(): void {
  if (typeof window === 'undefined') return;
  const currentState = readSsbHistoryState();
  const normalized = normalizeHash(window.location.hash);

  // If current history state matches the hash already, ignore (handled via pushState/replaceState/popstate).
  if (currentState && currentState.ssbHash === normalized && statesEqual(lastObservedState, currentState)) {
    return;
  }

  if (currentState && currentState.ssbHash === normalized) {
    lastObservedState = currentState;
    notifyNavigation(normalized, currentState);
    return;
  }

  // Manual URL hash edit produced an untracked entry; delegate to dirty guard if present.
  const activeGuard = getActiveDirtyGuard();
  if (activeGuard) {
    const consumed = activeGuard.onPopState(null, normalized, lastObservedState);
    if (consumed) return;
  }

  lastObservedState = null;
  notifyNavigation(normalized, null);
}

function ensureGlobalListeners(): void {
  if (typeof window === 'undefined' || popListenerAttached) return;
  window.addEventListener('popstate', handleGlobalPopState);
  window.addEventListener('hashchange', handleGlobalHashChange);
  popListenerAttached = true;
}

export function ensureInitialHistoryState(fallbackHash?: string): SsbHistoryState {
  ensureGlobalListeners();
  const existing = readSsbHistoryState();
  const currentLocationHash = typeof window !== 'undefined' ? window.location.hash : '';
  const targetHash = normalizeHash(
    fallbackHash !== undefined && fallbackHash.trim().length > 0
      ? fallbackHash
      : currentLocationHash,
  );

  if (existing && existing.ssbHash === targetHash) {
    lastObservedState = existing;
    return existing;
  }

  const stamped: SsbHistoryState = {
    ssbEntryId: existing?.ssbEntryId ?? nextEntryId(),
    ssbIndex: existing?.ssbIndex ?? 0,
    ssbHash: targetHash,
    ssbOverlay: null,
  };

  if (typeof window !== 'undefined') {
    window.history.replaceState(stamped, '', targetHash);
  }
  lastObservedState = stamped;
  return stamped;
}

export function subscribeNavigation(listener: NavigationListener): () => void {
  ensureGlobalListeners();
  navigationListeners.add(listener);
  return () => {
    navigationListeners.delete(listener);
  };
}

export function hasActiveDirtyGuard(): boolean {
  return getActiveDirtyGuard() !== null;
}

export function runWithUnsavedGuard(action: () => void): void {
  const active = getActiveDirtyGuard();
  if (active) {
    active.requestAction(action);
    return;
  }
  action();
}

export function navigatePush(targetHash: string): boolean {
  ensureGlobalListeners();
  const normalized = normalizeHash(targetHash);
  const current = readSsbHistoryState() ?? lastObservedState;
  const currentHash = normalizeHash(
    current?.ssbHash ?? (typeof window !== 'undefined' ? window.location.hash : DEFAULT_ROOT_HASH),
  );

  if (currentHash === normalized && (current?.ssbOverlay ?? null) === null) {
    return false;
  }

  const nextState: SsbHistoryState = {
    ssbEntryId: nextEntryId(),
    ssbIndex: (current?.ssbIndex ?? 0) + 1,
    ssbHash: normalized,
    ssbOverlay: null,
  };

  if (typeof window !== 'undefined') {
    window.history.pushState(nextState, '', normalized);
  }
  lastObservedState = nextState;
  notifyNavigation(normalized, nextState);
  return true;
}

export function navigateReplace(targetHash: string): boolean {
  ensureGlobalListeners();
  const normalized = normalizeHash(targetHash);
  const current = readSsbHistoryState() ?? lastObservedState;
  const currentHash = normalizeHash(
    current?.ssbHash ?? (typeof window !== 'undefined' ? window.location.hash : DEFAULT_ROOT_HASH),
  );

  if (currentHash === normalized && (current?.ssbOverlay ?? null) === null) {
    return false;
  }

  const nextState: SsbHistoryState = {
    ssbEntryId: nextEntryId(),
    ssbIndex: current?.ssbIndex ?? 0,
    ssbHash: normalized,
    ssbOverlay: null,
  };

  if (typeof window !== 'undefined') {
    window.history.replaceState(nextState, '', normalized);
  }
  lastObservedState = nextState;
  notifyNavigation(normalized, nextState);
  return true;
}

export function navigateBackOrFallback(fallbackHash: string): void {
  ensureGlobalListeners();
  const current = readSsbHistoryState() ?? lastObservedState;
  if (current && current.ssbIndex > 0) {
    window.history.back();
    return;
  }
  navigateReplace(fallbackHash);
}

/**
 * Deterministic unsaved-changes guard implementing Revision 3.1 history rules:
 * - Restores tracked Back/Forward presses via history.go(-delta) with zero truncation or duplicate entries.
 * - Keeps Discard confirmation strictly in React state (never pushes an overlay entry).
 * - Attaches native beforeunload only while isDirty is true.
 * - Ignores same-entry overlay dismissal pops.
 */
export function useUnsavedChangesGuard(isDirty: boolean): UnsavedChangesGuardApi {
  const [confirmOpen, setConfirmOpen] = useState(false);

  const isDirtyRef = useRef(isDirty);
  isDirtyRef.current = isDirty;

  const allowOnceRef = useRef(false);
  const formEntryRef = useRef<SsbHistoryState | null>(null);
  const pendingTraversalRef = useRef<PendingTraversal | null>(null);
  const internalGuardRef = useRef<InternalGuardState | null>(null);
  const guardIdRef = useRef<string>('');
  if (!guardIdRef.current) {
    guardIdRef.current = nextEntryId('guard');
  }

  // Capture the active route history entry on mount so every subsequent popstate compares against it.
  useEffect(() => {
    const current = ensureInitialHistoryState();
    formEntryRef.current = current;
  }, []);

  // Attach native beforeunload strictly while dirty.
  useEffect(() => {
    if (!isDirty || typeof window === 'undefined') return;
    const handleBeforeUnload = (event: BeforeUnloadEvent): void => {
      if (allowOnceRef.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [isDirty]);

  const keepEditing = useCallback((): void => {
    pendingTraversalRef.current = null;
    internalGuardRef.current = null;
    setConfirmOpen(false);
  }, []);

  const allowLeaveOnce = useCallback((): void => {
    allowOnceRef.current = true;
    isDirtyRef.current = false;
    pendingTraversalRef.current = null;
    internalGuardRef.current = null;
    setConfirmOpen(false);
  }, []);

  const confirmDiscard = useCallback((): void => {
    const pending = pendingTraversalRef.current;
    pendingTraversalRef.current = null;
    setConfirmOpen(false);

    if (!pending) {
      // Never disarm the guard when no pending traversal exists.
      return;
    }

    if (pending.kind === 'in_app') {
      internalGuardRef.current = null;
      if (typeof window === 'undefined') {
        try {
          allowOnceRef.current = true;
          pending.action();
        } finally {
          allowOnceRef.current = false;
        }
        return;
      }

      const historyObj = window.history;
      const hasOwnBack = Object.prototype.hasOwnProperty.call(historyObj, 'back');
      const hasOwnGo = Object.prototype.hasOwnProperty.call(historyObj, 'go');
      const origBack = historyObj.back;
      const origGo = historyObj.go;
      let initiatedAsyncPop = false;
      let actionThrew = false;

      const armExpectedPop = (delta: number): void => {
        if (initiatedAsyncPop || !Number.isInteger(delta) || delta === 0) {
          return;
        }
        const current = readSsbHistoryState() ?? lastObservedState;
        initiatedAsyncPop = true;
        internalGuardRef.current = {
          mode: 'ALLOW_DISCARD_TRAVERSAL',
          expectEntryId: null,
          expectIndex: current ? current.ssbIndex + delta : null,
        };
      };

      historyObj.back = () => {
        armExpectedPop(-1);
        origBack.call(historyObj);
      };
      historyObj.go = (delta?: number) => {
        if (typeof delta === 'number') {
          armExpectedPop(delta);
        }
        origGo.call(historyObj, delta);
      };

      try {
        allowOnceRef.current = true;
        pending.action();
      } catch (error) {
        actionThrew = true;
        throw error;
      } finally {
        if (hasOwnBack) {
          historyObj.back = origBack;
        } else {
          delete (historyObj as { back?: unknown }).back;
        }
        if (hasOwnGo) {
          historyObj.go = origGo;
        } else {
          delete (historyObj as { go?: unknown }).go;
        }
        allowOnceRef.current = false;
        if (!initiatedAsyncPop || actionThrew) {
          internalGuardRef.current = null;
        }
      }
      return;
    }

    if (pending.kind === 'same_slot') {
      internalGuardRef.current = null;
      const formEntry = formEntryRef.current;
      if (!formEntry || pending.targetHash === formEntry.ssbHash) {
        // Same-hash same-slot collision: stay on form and keep guard armed.
        allowOnceRef.current = false;
        return;
      }
      try {
        allowOnceRef.current = true;
        navigateReplace(pending.targetHash);
      } finally {
        allowOnceRef.current = false;
      }
      return;
    }

    if (pending.kind === 'external') {
      internalGuardRef.current = null;
      try {
        allowOnceRef.current = true;
        navigateReplace(pending.targetHash);
      } finally {
        allowOnceRef.current = false;
      }
      return;
    }

    // Tracked Back/Forward: authorize ONLY the exact intended destination entry.
    internalGuardRef.current = {
      mode: 'ALLOW_DISCARD_TRAVERSAL',
      expectEntryId: pending.targetEntryId,
      expectIndex: null,
    };
    window.history.go(pending.delta);
  }, []);

  const requestNavigation = useCallback((action: () => void): void => {
    if (!isDirtyRef.current || allowOnceRef.current) {
      action();
      return;
    }
    pendingTraversalRef.current = { kind: 'in_app', action };
    setConfirmOpen(true);
  }, []);

  useEffect(() => {
    const guard: ActiveDirtyGuard = {
      id: guardIdRef.current,
      isDirty: () => isDirtyRef.current && !allowOnceRef.current,
      requestAction: requestNavigation,
      onPopState: (nextState, rawHash, previousState) => {
        const internal = internalGuardRef.current;
        const formEntry = formEntryRef.current;

        // 1. Completing an approved Discard traversal: let navigation proceed ONLY for the expected entry.
        if (internal?.mode === 'ALLOW_DISCARD_TRAVERSAL') {
          const matchesEntryId =
            internal.expectEntryId !== null &&
            nextState !== null &&
            nextState.ssbEntryId === internal.expectEntryId;
          const matchesIndex =
            internal.expectEntryId === null &&
            internal.expectIndex !== null &&
            nextState !== null &&
            nextState.ssbIndex === internal.expectIndex;

          internalGuardRef.current = null;
          allowOnceRef.current = false;

          if (matchesEntryId || matchesIndex) {
            return false;
          }
          // Unrelated popstate must NOT bypass the dirty guard; fall through to normal checks.
        }

        // 2. Completing a RESTORING_FORM hop back to the dirty form slot.
        if (internal?.mode === 'RESTORING_FORM') {
          if (nextState && nextState.ssbEntryId === internal.expectEntryId) {
            internalGuardRef.current = null;
            lastObservedState = formEntry ?? nextState;
            setConfirmOpen(true);
            return true;
          }

          // User pressed Back/Forward rapidly again mid-restore; pull back to formEntry deterministically.
          if (
            formEntry &&
            nextState &&
            internal.attempts < MAX_RESTORE_ATTEMPTS &&
            typeof nextState.ssbIndex === 'number'
          ) {
            const retryDelta = nextState.ssbIndex - formEntry.ssbIndex;
            if (retryDelta !== 0) {
              internalGuardRef.current = {
                mode: 'RESTORING_FORM',
                expectEntryId: formEntry.ssbEntryId,
                attempts: internal.attempts + 1,
              };
              window.history.go(-retryDelta);
              return true;
            }
          }

          internalGuardRef.current = null;
          return false;
        }

        // 3. Clean form or leave already approved: never block.
        if (!isDirtyRef.current || allowOnceRef.current) {
          return false;
        }

        // 4. Same route entry (e.g., overlay Back on top of dirty form): do not prompt Discard.
        if (
          formEntry &&
          nextState &&
          nextState.ssbEntryId === formEntry.ssbEntryId &&
          (previousState?.ssbOverlay !== null || nextState.ssbOverlay !== null)
        ) {
          return false;
        }

        // 5. Tracked Back/Forward leaving the dirty form slot.
        if (formEntry && nextState) {
          const delta = nextState.ssbIndex - formEntry.ssbIndex;
          if (delta === 0 && nextState.ssbEntryId === formEntry.ssbEntryId) {
            return false;
          }

          if (delta === 0) {
            // Same ssbIndex with a different ssbEntryId (e.g., external replaceState or synthetic state):
            // restore formEntry IN PLACE with replaceState — never fall through to pushState,
            // never truncate forward history, and never call history.go(0).
            const targetHash = normalizeHash(nextState.ssbHash || rawHash);
            if (!pendingTraversalRef.current) {
              pendingTraversalRef.current = { kind: 'same_slot', targetHash };
            }
            window.history.replaceState(formEntry, '', formEntry.ssbHash);
            lastObservedState = formEntry;
            setConfirmOpen(true);
            return true;
          }

          // Preserve the first pending traversal across repeated Back presses while dialog is open.
          if (!pendingTraversalRef.current) {
            pendingTraversalRef.current = {
              kind: 'tracked',
              delta,
              targetEntryId: nextState.ssbEntryId,
              targetHash: nextState.ssbHash,
            };
          }
          internalGuardRef.current = {
            mode: 'RESTORING_FORM',
            expectEntryId: formEntry.ssbEntryId,
            attempts: 1,
          };
          window.history.go(-delta);
          return true;
        }

        // 6. Untracked entry fallback (missing ssbIndex/ssbEntryId).
        if (formEntry) {
          const targetHash = normalizeHash(rawHash);
          if (!pendingTraversalRef.current) {
            pendingTraversalRef.current = { kind: 'external', targetHash };
          }
          window.history.pushState(formEntry, '', formEntry.ssbHash);
          lastObservedState = formEntry;
          setConfirmOpen(true);
          return true;
        }

        return false;
      },
    };

    dirtyGuards.push(guard);
    return () => {
      const idx = dirtyGuards.indexOf(guard);
      if (idx >= 0) {
        dirtyGuards.splice(idx, 1);
      }
    };
  }, [requestNavigation]);

  return {
    confirmOpen,
    confirmDiscard,
    keepEditing,
    requestNavigation,
    allowLeaveOnce,
  };
}

/**
 * Same-hash overlay Back integration: pushing an overlay increments ssbIndex while keeping
 * ssbEntryId aligned with its owning route so Back dismisses ONLY the topmost overlay.
 */
export function useOverlayBackState(overlayId: string): OverlayBackStateApi {
  const [isOpen, setIsOpen] = useState(false);
  const entryRef = useRef<ActiveOverlayEntry | null>(null);

  const removeFromStack = useCallback((): void => {
    const entry = entryRef.current;
    if (!entry) return;
    const idx = overlayStack.indexOf(entry);
    if (idx >= 0) {
      overlayStack.splice(idx, 1);
    }
    entryRef.current = null;
  }, []);

  const open = useCallback((): void => {
    ensureGlobalListeners();
    if (entryRef.current) return;

    const current = readSsbHistoryState() ?? ensureInitialHistoryState();
    const nextState: SsbHistoryState = {
      ssbEntryId: current.ssbEntryId,
      ssbIndex: current.ssbIndex + 1,
      ssbHash: current.ssbHash,
      ssbOverlay: overlayId,
    };

    const stackEntry: ActiveOverlayEntry = {
      overlayId,
      ownerEntryId: current.ssbEntryId,
      closeFromPop: () => {
        entryRef.current = null;
        setIsOpen(false);
      },
    };
    entryRef.current = stackEntry;
    overlayStack.push(stackEntry);

    window.history.pushState(nextState, '', current.ssbHash);
    lastObservedState = nextState;
    setIsOpen(true);
  }, [overlayId]);

  const close = useCallback((): void => {
    if (!entryRef.current) {
      setIsOpen(false);
      return;
    }
    const current = readSsbHistoryState() ?? lastObservedState;
    const isTopOverlay =
      current?.ssbOverlay === overlayId &&
      overlayStack[overlayStack.length - 1] === entryRef.current;

    removeFromStack();
    setIsOpen(false);

    if (isTopOverlay) {
      pendingOverlayPopHandler = () => {
        // State already updated synchronously above.
      };
      window.history.back();
    }
  }, [overlayId, removeFromStack]);

  useEffect(() => {
    return () => {
      removeFromStack();
    };
  }, [removeFromStack]);

  return { isOpen, open, close };
}

# Independent Technical Acceptance Audit — Smart Split Bills M7.1–M7.4

**Date:** 2026-12-25  
**Audit Mode:** Read-Only Independent Audit (no source, test, schema, dependency, CI, or Android files modified; no dependencies installed; M7.5 and M7.6 not started)  
**Overall Verdict:** **`ACCEPT WITH CONDITIONS`**

---

## 1. Overall Verdict

**`ACCEPT WITH CONDITIONS`**

M7.1–M7.4 automated hardening is clean, preserves every M0–M6 safeguard and invariant, and passes all five fresh automated verification commands (`lint`, `typecheck:tests`, `test` 21/21, `test:integrity` 21/21, `build`). There are **no Critical** and **no High** defects. Acceptance is conditional on tracking a small set of Medium/Low hardening items (most notably disabling or guarding `"Reload to Update"` during an in-flight restore/replay and adding a route-level `ErrorBoundary` around lazy chunks) plus completing the deferred real-browser, live Vercel, and Capacitor Android verification in M7.5/M7.6.

---

## 2. Findings by Severity

### Critical
- **None.**

### High
- **None.**

### Medium
1. **M-01 — SW Update Reload Can Interrupt an In-Flight Restore/Replay** (`src/app/App.tsx:179-183`, `src/app/AppShell.tsx:263-283`, `src/features/backup/BackupView.tsx:102,107`):  
   `restoreBusy` and `replayBusy` are local state inside `BackupView`. `AppShell`'s `"Reload to Update"` button remains enabled even if a restore or recovery replay is actively executing or if `recoveryStatus.kind` is `'recovery_required'` / `'metadata_unavailable'`. Clicking it calls `waitingWorker.postMessage({ type: 'SKIP_WAITING' })` and then `window.location.reload()`. **Data safety is preserved** by the durable active-restore barrier (the user can replay recovery after reload), so this is not a data-loss defect, but reloading mid-write forces an avoidable recovery cycle.
2. **M-02 — Multi-Tab `clients.claim()` + Lazy Route Chunks Without a Route-Level `ErrorBoundary`** (`public/sw.js:71,75`, `src/app/AppShell.tsx:331-434`):  
   When Tab B triggers `SKIP_WAITING`, `activate` deletes older caches (`smart-split-bills-shell-v1`) and calls `self.clients.claim()`, taking over Tab A even though Tab A did not reload (`reloadTriggeredRef.current` stays `false` in Tab A, preventing an unrequested reload). If Tab A still runs old JS in memory and navigates to an uncached lazy route chunk whose hash changed across deployments, the dynamic import fails and bubbles to the top-level `<ErrorBoundary>` (`src/app/App.tsx:194`), hiding the navigation rail and bottom bar until reload.
3. **M-03 — Entry Bundle Exceeds 500 KB** (`dist/assets/index-B2vn1e6W.js`):  
   Fresh build emits `711.37 kB` (`202.30 kB` gzip) for the main chunk (Vite warning triggered). Secondary routes are properly code-split, so this is a startup weight concern on slow mobile connections rather than a correctness defect.
4. **M-04 — Real-Browser, Multi-Tab, Live Vercel, and Android Checks Remain Unexecuted:**  
   No `.git` repo history, no `android/` directory, no live Vercel HTTPS/CSP check, and no physical-device or multi-tab browser test were executed. These remain open for M7.5/M7.6.

### Low
1. **L-01 — Gaps in Direct Unit Tests for M7 Additions:**  
   Fresh grep across `tests/` confirms **no direct tests** for `useServiceWorkerUpdate()` (`src/app/App.tsx:99-189`) or the `Browser Storage Status` card (`src/features/backup/BackupView.tsx:464-499`). `computeBackupEnvelopeChecksum` is spied on in `tests/integration/safeRestoreAndRecovery.test.ts:868-870` for replay, not specifically for the Phase 3 post-restore `syntheticEnvelope` change (`src/data/backup/restoreService.ts:392-409`).
2. **L-02 — Minor Accessibility & Touch-Target Details:**  
   - `Clear` button in `src/features/backup/BackupView.tsx:532-539` lacks `min-h-[48px]`.  
   - `src/features/backup/RecoveryStatusBanner.tsx:48-49,85-86,123-124` sets both `role="alert"` and `aria-live="assertive"` (redundant; some screen readers announce alerts twice).  
   - `BackupView.tsx:485` hides the `"Request Persistent Storage"` button if `storage.persisted()` rejects or returns `null`.
3. **L-03 — `vercel.json` CSP & Path-Relative Assets:**  
   - CSP lacks `form-action 'self'` (minor defense-in-depth omission).  
   - `vite.config.ts:14` uses `base: './'` while `vercel.json:31` rewrites non-asset paths to `/index.html`. Hash routing (`#/trips/...`) keeps `pathname` at `/`, so it works cleanly today, but direct path navigation (e.g., `/trips/abc`) would resolve `./assets/...` relative to `/trips/` instead of `/`.
4. **L-04 — React `act(...)` Warnings in `tests/unit/tripsAndFriendsUi.test.tsx`:**  
   All 4 tests pass, but asynchronous Dexie effects emit repeated `act(...)` warnings on `stderr`.
5. **L-05 — Stale Placeholder Assertion in `tests/unit/appShell.test.tsx:80`:**  
   When `backupService` is omitted, the test still asserts `/scheduled for m6/i` against the fallback card (`src/app/AppShell.tsx:439-441`). It passes, but reflects pre-M6 wording.
6. **L-06 — `SKIP_WAITING` Message Guard (`public/sw.js:58-62`):**  
   Does not verify `event.source` (safe in practice because SW `message` events originate from same-origin clients, though checking `event.source` is minimal hygiene).
7. **L-07 — Extra `db.close()` Calls in `tests/unit/tripsAndFriendsUi.test.tsx:78,108,169,209`:**  
   Harmless because `afterEach` (`lines 45-55`) closes and deletes both `db` and `recDb`, just slightly redundant.

### Informational
1. **I-01 — No Git Repository (`.git` absent):**  
   `test -d .git` confirmed `NO_GIT_REPO`. Pre-M7 diff verification via `git diff` is impossible; Audit 1 relied on filesystem timestamps, current source inspection, and reported change lists.
2. **I-02 — Lockfile & `package.json` Consistency:**  
   Only `bun.lock` exists (zero `package-lock.json` or `yarn.lock`). `package.json:33` and `bun.lock:24,333` match `@testing-library/react@16.3.3` with integrity hash recorded.
3. **I-03 — Unused AI Studio Template Dependencies & Config:**  
   `@google/genai`, `firebase`, `express`, `cookie-parser`, `dotenv`, and `firebase-applet-config.json` remain present; grep confirms **zero imports** from those packages inside `src/`.
4. **I-04 — ESLint Config Without Executable Tooling:**  
   `eslint.config.js` exists (including the `src/domain` isolation rule), while ESLint packages are not in `package.json`. `"lint"` runs `tsc --noEmit`. Static grep confirms zero forbidden imports (`react`, `dexie`, `@capacitor`, `lucide-react`) inside `src/domain/`.
5. **I-05 — No `android/` Directory:**  
   `capacitor.config.ts` targets `webDir: 'dist'` with `androidScheme: 'https'`, and `android/` does not exist yet (expected before M7.5).
6. **I-06 — Minor Doc Consistency:**  
   `docs/CHANGELOG.md` has deduplicated M6.3.3/M6.3.4 entries and records M6 closure + M7.1–M7.4.

---

## 3. Audit Evidence (Change Inventory & Key References)

### Change Inventory (Timestamps from 2026-12-25 13:07–13:13 UTC; no `.git` available)
- **Dependency / Config / CI:** `package.json`, `bun.lock`, `tsconfig.json`, `tsconfig.test.json`, `.github/workflows/ci.yml`, `vite.config.ts`, `vercel.json`
- **PWA Assets & Entry:** `public/pwa-192x192.png`, `public/pwa-512x512.png`, `public/pwa-maskable-512x512.png`, `public/apple-touch-icon.png`, `public/manifest.webmanifest`, `public/sw.js`, `index.html`, `src/main.tsx`
- **Application Source:** `src/app/routes.ts`, `src/app/App.tsx`, `src/app/AppShell.tsx`, `src/data/backup/restoreService.ts`, `src/features/backup/BackupView.tsx`, `src/features/backup/RecoveryStatusBanner.tsx`
- **Tests:** `tests/unit/tripsAndFriendsUi.test.tsx`, `tests/unit/appShell.test.tsx`, `tests/unit/serviceWorker.test.ts`
- **Docs:** `README.md`, `docs/ROADMAP.md`, `docs/RELEASE_CHECKLIST.md`, `docs/CHANGELOG.md`, `docs/reports/M7_RELEASE_HARDENING_REPORT.md`
- **Unrelated / Scope-Expansion Check:** No changes found in `src/domain/**`, `src/data/database/schema.ts`, `src/data/database/recoverySchema.ts`, `src/data/coordination/ledgerCoordinator.ts`, `src/data/repositories/**`, `capacitor.config.ts`, `metadata.json`, or `firebase-applet-config.json`.

### Key Code References
- `src/data/backup/restoreService.ts:392-409` — Phase 3 `syntheticEnvelope` computes `computeBackupEnvelopeChecksum(unsignedEnvelope)`.
- `src/data/backup/restoreService.ts:830-906` — `replayRecoverySnapshot` validates recovery snapshot SHA-256, builds 7-key unsigned Backup v2 envelope, runs `validateBackupV2Object()`, and independently re-verifies `computeBackupEnvelopeChecksum(validation.envelope)` before Phase 2.
- `src/app/routes.ts:101-111` — `safeDecodeParam()` wraps `decodeURIComponent()` in `try/catch`, rejects empty strings and embedded `/`.
- `src/app/App.tsx:99-189` — `useServiceWorkerUpdate()` registers `./sw.js` once in `import.meta.env.PROD`, listens for `waiting`/`updatefound`/`controllerchange`, and only reloads when `reloadTriggeredRef.current === true`.
- `public/sw.js:7,54-61,71,75` — `smart-split-bills-shell-v2`, deferred `skipWaiting()` in `install`, `SKIP_WAITING` message listener, scoped `v0`/`v1` cleanup, `clients.claim()`.
- `src/features/backup/BackupView.tsx:464-499` — Advisory `Browser Storage Status` card uses honest non-guarantee wording (`"less likely to be auto-evicted"` / `"best-effort and may be cleared"`).
- `vercel.json:6-35` — `buildCommand: "bun run build"`, baseline security headers + CSP, `no-cache` on `/sw.js`, `application/manifest+json` on manifest, all 4 PNG icons excluded from SPA rewrite.

---

## 4. Fresh Automated Verification Results

Executed directly during the read-only audit on 2026-12-25:

| Command | Exit Code | Result |
|---|---|---|
| `bun run lint` (`tsc --noEmit`, `"strict": true`) | **0** | Clean — 0 errors |
| `bun run typecheck:tests` (`tsconfig.test.json` incl. unit tests & helpers) | **0** | Clean — 0 errors |
| `bun run test` | **0** | **21/21 test files, 130/130 tests passed** (37.26s; `tripsAndFriendsUi.test.tsx` 4/4 with React `act(...)` warnings on `stderr`; `appShell.test.tsx` 6/6; `serviceWorker.test.ts` 6/6; `coordinationCoverageAudit.test.ts` 3/3) |
| `bun run test:integrity` | **0** | **2/2 test files, 21/21 tests passed** (5.89s) |
| `bun run build` (`vite build`) | **0** | Built in **1.05s**; 0 `__dirname` warnings; >500 kB chunk warning on `dist/assets/index-B2vn1e6W.js` (`711.37 kB` / `202.30 kB` gzip) |

**Lazy Chunk Breakdown (`dist/assets/`):** `ExpensesView` `46.63 kB`, `SettlementsView` `34.41 kB`, `BackupView` `28.00 kB`, `ReportsView` `26.90 kB`, `BalancesView` `20.94 kB`, plus `index` CSS `34.14 kB` and icon micro-chunks (`search` `0.16 kB`, `trash-2` `0.31 kB`). All 4 PNG icons, `icon.svg`, `manifest.webmanifest`, `sw.js`, and `index.html` are present in `dist/`.

---

## 5. M6 Invariant Verification

| Safeguard | Status | Evidence |
|---|---|---|
| Dexie schema `v2` & exact 7 stores | **PASS** | `src/data/database/schema.ts:19,55-65` (`trips`, `friends`, `tripFriends`, `categories`, `expenses`, `expenseParticipants`, `settlements`; no `settings` store) |
| `RecoveryDatabase` `v1` | **PASS** | `src/data/database/recoverySchema.ts:30-35,58-63` (`on('populate')`-only initialization, fail-closed `readAuthoritativeRecoveryState`) |
| Backup Format v2 | **PASS** | `src/domain/backup/backupV2Types.ts:24`, `src/data/backup/checksum.ts:45-48`, `backupV2Validator.test.ts` (10/10), `backupExportImport.test.ts` (5/5) |
| All 18 ordinary mutation paths coordinated | **PASS** | `tests/unit/coordinationCoverageAudit.test.ts` (3/3 — static direct-Dexie API scan, 18 exact `rw` txs, behavioral active-barrier/missing-meta/absent-Web-Locks checks) |
| Web Locks & generation checks fail-closed | **PASS** | `src/data/coordination/ledgerCoordinator.ts:160-252` (no fallback lock, no `localStorage.getItem` reads) |
| Restore replay validates complete Backup v2 envelope | **PASS** | `src/data/backup/restoreService.ts:800-906` + `safeRestoreAndRecovery.test.ts` (8/8) |
| Atomic restore, recovery barrier, snapshot protections | **PASS** | `src/data/backup/restoreService.ts:264-529` (4 `rw` txs total, exactly 1 production 7-store `rw` tx) |
| M3–M5 financial logic & invariants unchanged | **PASS** | `bun run test:integrity` (21/21 passed) + zero forbidden imports in `src/domain/` |

---

## 6. Security & Service Worker Assessment

- **CSP Compatibility (`vercel.json`):** `dist/index.html` loads only `./assets/index-*.js`, `./assets/index-*.css`, `./icon.svg`, `./apple-touch-icon.png`, and `./manifest.webmanifest`. Grep found **zero** external HTTP/HTTPS origins, CDN fonts, inline scripts, `eval`, `new Function`, `innerHTML`, or `dangerouslySetInnerHTML`. `upi://pay?...` links (`src/domain/settlements/settlementEngine.ts:291`) and `blob:` backup downloads are unaffected by the CSP. The CSP is appropriately restrictive and compatible with the built bundle, pending live browser header inspection on Vercel.
- **Service Worker (`public/sw.js`):** Executable code contains zero `indexedDB` or `dexie` references; excludes `POST`, cross-origin, query strings, `/api/*`, `*.json`, `/sw.js`, `.sqlite`, `.db`, and `no-store`/`private` responses; cleans only old `smart-split-bills-shell-*` caches; defers `skipWaiting()` until explicit `SKIP_WAITING`. Main caveat is `M-01` / `M-02` above (active-restore reload guard and multi-tab `clients.claim()` with lazy routes).
- **Secrets / Hygiene:** No `.env`, keystores, `*.db`, `*.sqlite*`, or private backup files found in the workspace root.

---

## 7. Required Conditions / Recommended Corrections

1. **Before production rollout (recommended M7.6 prep):**
   - Lift or expose busy/barrier state so `"Reload to Update"` is disabled (or explicitly warns) during an active `restoreBusy`/`replayBusy` operation or `recovery_required` state (`M-01`).
   - Wrap lazy routes in a route-level `ErrorBoundary` offering a clean reload/retry card while keeping navigation intact (`M-02`).
2. **Low-priority polish:**
   - Add direct unit tests for `useServiceWorkerUpdate()` and `Browser Storage Status` (`L-01`).
   - Bump `BackupView` `"Clear"` button to `min-h-[48px]`, drop redundant `aria-live="assertive"` on `role="alert"` banners (`L-02`), add `form-action 'self'` to `vercel.json` CSP (`L-03`), silence `act(...)` warnings in `tripsAndFriendsUi.test.tsx` (`L-04`), and update the fallback assertion in `appShell.test.tsx:80` (`L-05`).
   - Optional owner decisions: remove/keep unused AI Studio template deps & `firebase-applet-config.json` (`I-03`), install ESLint deps (`I-04`), initialize Git repo/remote (`OD-002`, `I-01`).

---

## 8. Safely Deferred to M7.5 / M7.6

- **M7.5 (Capacitor Android):** Initialize `android/` workspace, run `bunx cap sync android`, verify restart persistence, UPI external intent handoff/fallback, share sheet, and cross-device backup round-trip on a physical Android device.
- **M7.6 (Live Web / Manual Acceptance):** Live Vercel HTTPS deployment, live CSP/DevTools verification, real-browser offline PWA install & two-tab `SKIP_WAITING` update test, responsive mobile/tablet/desktop visual checks, multi-tab stale-session check, real-trip end-to-end acceptance test, and final `docs/RELEASE_CHECKLIST.md` sign-off.

---

## 9. Remaining Risks

- **No Git history (`I-01`)** limits formal change auditing/rollback until `OD-002` is initialized.
- **Unverified live runtime behavior:** Neither real browser multi-tab Web Locks, real Vercel CSP headers, offline PWA updates, nor Android WebView storage/intents have been executed yet.
- **Bundle weight (`711.37 kB` uncompressed / `202.30 kB` gzip)** may increase initial parse time on low-end mobile devices.
- **ESLint `src/domain` isolation rule** is currently enforced only by manual review/grep rather than an executable CI lint step (`I-04`).
- **Pre-existing unused template deps** widen `node_modules` / supply-chain surface until the owner decides whether to prune them (`I-03`).

---

## 10. Formal Acceptance Recommendation

**Recommend: `ACCEPT WITH CONDITIONS` for M7.1–M7.4.**  
All automated quality gates, TypeScript strictness checks, M3–M5 integrity invariants, and M6 backup/recovery safeguards are intact and freshly verified. No blocker prevents recording M7.1–M7.4 as accepted once the owner decides whether to address `M-01`/`M-02` now or fold them into **M7.6** prior to live Vercel sign-off. **M7.5 and M7.6 remain unstarted.**

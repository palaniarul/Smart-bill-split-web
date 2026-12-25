# M7 Release Hardening Report — Smart Split Bills (Web-First)

**Date:** 2026-12-25  
**Scope Executed:** **M7.1–M7.4 (Automated Release Hardening)**  
**Pending Manual / Device Phases:** **M7.5 (Capacitor Android)** and **M7.6 (Live Vercel & Real-Trip Manual Acceptance)**  
**Baseline Preserved:** M0–M6 closed, Dexie production schema `v2` (exact 7 stores), Backup Format v2, `RecoveryDatabase` v1, all 18 ordinary coordinated mutation paths, fail-closed Web Locks & recovery behavior, M3–M5 financial engine untouched, **Bun** (`bun.lock` only).

---

## 1. Executive Summary

Automated release-hardening phases **M7.1 through M7.4** are complete and verified. All previously blocked UI tests now run and pass in full isolation (`21/21` test files, `130/130` tests, `0` failed, `0` blocked), TypeScript strict mode (`"strict": true`) passes cleanly across both `src/` and unit/integration tests, the Vite production build emits zero deprecation warnings with route-level code splitting for secondary views, and PWA assets/service worker update UX/Vercel security headers are ready for live deployment testing.

Manual browser checks, multi-tab concurrency verification in a real browser, live Vercel HTTPS deployment, and Capacitor Android physical-device verification have **not** been executed and remain honestly open under **M7.5** and **M7.6**.

---

## 2. Changes Implemented

### M7.1 — Test Harness, Strict TypeScript, Route Guard & CI
- **Installed `@testing-library/react@16.3.3`** via `bun add -d @testing-library/react` (`bun.lock` updated; no `package-lock.json` or `yarn.lock`).
- **`tests/unit/tripsAndFriendsUi.test.tsx`**: Isolated every test with a fresh `createDatabase()` + `createRecoveryDatabase()` + `createLedgerCoordinator()` harness, closed and deleted DBs in `afterEach`, and fixed an async race in `links one active friend across trips and excludes archived friends from new trip selection` where `screen.findByText('Diya')` matched the `<option>` label before `friendRepo.addToTrip(...)` completed.
- **`src/app/routes.ts` & `tests/unit/appShell.test.tsx`**: Added `safeDecodeParam()` around `decodeURIComponent` across all 6 dynamic hash route branches and verified malformed percent-encoding (`#/trips/%E0%A4%A`) resolves safely to `not_found`.
- **`tsconfig.json`**: Enabled `"strict": true`.
- **`tsconfig.test.json`**: Expanded `"include"` to cover `tests/helpers/**/*.ts`, `tests/unit/**/*.test.ts`, and `tests/unit/**/*.test.tsx`.
- **`.github/workflows/ci.yml`**: Updated the CI test step from `bun run test:integrity` to the full `bun run test` suite.

### M7.2 — Vite Config & Restore Integrity Consistency
- **`vite.config.ts`**: Replaced all 4 `__dirname` references with `import.meta.dirname`, eliminating the Vite/Node ESM deprecation warning.
- **`src/data/backup/restoreService.ts`**: Updated Phase 3 `syntheticEnvelope.integrity.sha256` to compute `computeBackupEnvelopeChecksum(unsignedEnvelope)` so it matches the Backup Format v2 envelope checksum contract rather than reusing a payload-only digest.

### M7.3 — Performance, Mobile UX & Advisory Storage Status
- **`src/app/AppShell.tsx`**:
  - Converted `ExpensesView`, `BalancesView`, `SettlementsView`, `ReportsView`, and `BackupView` to `React.lazy()` + `<Suspense>` (keeping `TripsAndFriendsView` eager for instant first paint).
  - Replaced duplicated pause copy with shared `RECOVERY_METADATA_PAUSED_MESSAGE`.
  - Updated stale M5 copy (`"Offline-first trip ledger"` and current MVP fallback description).
  - Added mobile safe-area insets (`pb-[calc(5rem+env(safe-area-inset-bottom))]` on main container, `pb-[env(safe-area-inset-bottom)]` on mobile nav).
  - Added optional `swUpdateAvailable` and `onApplySwUpdate` props rendering a non-intrusive `"Reload to Update"` banner.
- **`src/features/backup/RecoveryStatusBanner.tsx`**: Upgraded action buttons from `min-h-[44px]` to `min-h-[48px]`.
- **`src/features/backup/BackupView.tsx`**: Upgraded interactive controls to `min-h-[48px]` and added an advisory **Browser Storage Status** card (`navigator.storage.estimate()`, `persisted()`, and `"Request Persistent Storage"` via `persist()`) explicitly noted as advisory and never used as authoritative recovery metadata.

### M7.4 — PWA Icons, Service Worker Update Flow & Vercel Security Headers
- **Generated PNG icons** directly from `public/icon.svg` (brand `#0f766e` & `#f8fafc`, anti-aliased raster matching the SVG geometry, zero new npm dependencies):
  - `public/pwa-192x192.png` (`192×192`, 2.2 KB)
  - `public/pwa-512x512.png` (`512×512`, 7.4 KB)
  - `public/pwa-maskable-512x512.png` (`512×512`, 5.2 KB, full-bleed `#0f766e` background with safe-zone inner scale `0.72`)
  - `public/apple-touch-icon.png` (`180×180`, 1.9 KB)
- **`public/manifest.webmanifest`**: Added `"id": "./"`, kept `"short_name": "Split Bills"`, and split icons into separate `"purpose": "any"` and `"purpose": "maskable"` entries.
- **`index.html`**: Added `mobile-web-app-capable`, `apple-mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style`, `apple-mobile-web-app-title`, and `<link rel="apple-touch-icon" sizes="180x180" href="./apple-touch-icon.png" />`.
- **`public/sw.js`**:
  - Bumped `CACHE_NAME` to `smart-split-bills-shell-v2` and added all 4 PNG icons to `APP_SHELL_URLS` and `isNetworkFirstShellAsset`.
  - Removed blind `self.skipWaiting()` from `install` to prevent silent mixed-version tabs.
  - Added `message` listener handling `{ type: 'SKIP_WAITING' }` to trigger `self.skipWaiting()` only on explicit user action.
  - Preserved zero IndexedDB/Dexie references, `isNeverCachePath`, and `clients.claim()` on `activate`.
- **`src/main.tsx` & `src/app/App.tsx`**: Removed duplicate SW registration from `main.tsx` and centralized registration + waiting-worker detection inside `useServiceWorkerUpdate()` in `App.tsx`, posting `{ type: 'SKIP_WAITING' }` and reloading once on `controllerchange` when the user clicks `"Reload to Update"`.
- **`tests/unit/serviceWorker.test.ts`**: Expanded to 6 tests verifying PNG icon precaching, deferred `skipWaiting()` during `install`, explicit `SKIP_WAITING` message activation, and `v0`/`v1` cleanup while preserving `v2` and unrelated caches.
- **`vercel.json`**: Switched `"buildCommand"` to `"bun run build"`, excluded the 4 PNG icons from the SPA rewrite regex, and added baseline security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, and `Content-Security-Policy`).

### Documentation Updated
- `docs/RELEASE_CHECKLIST.md`
- `README.md`
- `docs/ROADMAP.md`
- `docs/CHANGELOG.md` (also deduplicated repeated M6.3.3/M6.3.4 entries)

---

## 3. Automated Verification Results

| Command | Result | Details |
|---|---|---|
| `bun run lint` (`tsc --noEmit`, `"strict": true`) | **PASS (exit 0)** | Zero errors |
| `bun run typecheck:tests` (`tsconfig.test.json`, incl. unit tests) | **PASS (exit 0)** | Zero errors (re-verified after final test edit) |
| `bun run test` | **PASS (exit 0)** | **21/21 test files, 130/130 tests passed** (includes `tripsAndFriendsUi.test.tsx` 4/4, `appShell.test.tsx` 6/6, `serviceWorker.test.ts` 6/6, `coordinationCoverageAudit.test.ts` 3/3) |
| `bun run test:integrity` | **PASS (exit 0)** | **2/2 test files, 21/21 tests passed** |
| `bun run build` (`vite build`) | **PASS (exit 0)** | Built in **790ms**; **0 `__dirname` warnings** |

*Note on non-blocking warnings:*
- `tests/unit/tripsAndFriendsUi.test.tsx` emits React `act(...)` warnings from asynchronous Dexie load/effect callbacks in jsdom; all 4 tests pass cleanly and deterministically.
- Vite reports the single main bundle `dist/assets/index-DVvqU7f8.js` exceeds 500 kB (`711.37 kB` / `202.30 kB` gzip) because React, Dexie, Lucide, and the eager `TripsAndFriendsView` live in the entry chunk.

### Production Bundle Breakdown (`dist/`)
- `dist/assets/index-DVvqU7f8.js`: `711.37 kB` (`202.30 kB` gzip)
- `dist/assets/index-DKk-Z5S_.css`: `34.17 kB` (`6.96 kB` gzip)
- **Lazy secondary route chunks:**
  - `ExpensesView-BgMXxvnR.js`: `46.63 kB` (`9.20 kB` gzip)
  - `SettlementsView-dNqonh0H.js`: `34.41 kB` (`7.50 kB` gzip)
  - `BackupView-Bum14-5K.js`: `28.00 kB` (`6.32 kB` gzip)
  - `ReportsView-Dvv-foUz.js`: `26.90 kB` (`5.35 kB` gzip)
  - `BalancesView-CuOvijtq.js`: `20.94 kB` (`4.49 kB` gzip)
  - Shared tiny icon chunks: `search` (`0.16 kB`), `trash-2` (`0.31 kB`)
- **Public assets copied to `dist/`:** `index.html`, `sw.js`, `manifest.webmanifest`, `icon.svg`, `pwa-192x192.png`, `pwa-512x512.png`, `pwa-maskable-512x512.png`, `apple-touch-icon.png`.

---

## 4. Invariants & Governance Confirmed

- Dexie production schema remains **`v2`** with the exact **7 approved stores** (`trips`, `friends`, `tripFriends`, `categories`, `expenses`, `expenseParticipants`, `settlements`).
- `RecoveryDatabase` remains **`v1`** (`smart-split-bills-recovery-db`).
- All **18 ordinary mutation paths** remain coordinated under `ledgerCoordinator.ts` (`coordinationCoverageAudit.test.ts` passed 3/3).
- M3–M5 financial domain logic untouched (`test:integrity` passed 21/21).
- AI Studio template runtime dependencies (`@google/genai`, `firebase`, `express`, `cookie-parser`, `dotenv`), `firebase-applet-config.json`, and `metadata.json` were **not** modified or removed.
- Package manager remains **Bun** (`bun.lock` only).

---

## 5. Remaining Items (Not Claimed Complete)

1. **M7.5 — Capacitor Android:** No `android/` directory exists in this workspace. Native Android project creation (`cap add android` / `cap sync android`), restart persistence, UPI external intent handoff, share sheet, and backup file export/import must be tested on a physical Android device.
2. **M7.6 — Live Deployment & Real-Trip Manual Verification:**
   - Live Vercel deployment, HTTPS verification, CSP/header validation (confirming no unexpected blocks in browser DevTools), and SPA routing check.
   - Real-browser manual verification of offline PWA installability, `SKIP_WAITING` update prompt across two open tabs, browser-refresh persistence, stale-tab banner behavior, and responsive layouts on mobile/tablet/desktop viewports.
   - Real-trip end-to-end acceptance test and Product Owner sign-off on `docs/RELEASE_CHECKLIST.md`.
3. **Owner Decisions / Optional Cleanups:**
   - Whether to keep or remove unused AI Studio template packages (`@google/genai`, `firebase`, `express`, `cookie-parser`, `dotenv`) and `firebase-applet-config.json`.
   - Whether to install ESLint packages so `eslint.config.js` can be executed directly alongside `tsc --noEmit`.
   - `OD-002` (Git remote repository initialization — workspace currently has no `.git` directory) and `OD-007` (trip archive/delete lifecycle).

# M1 Final Verification & Independent Review Report — Smart Split Bills

**Status:** M1 Review Clarifications & Hardening Complete — Awaiting ChatGPT Review & Owner Sign-Off  
**Milestone:** M1 — Application Foundation (Web-First / Option B)  
**Prior Report Preserved Unedited:** [M1_APPLICATION_FOUNDATION_REPORT.md](M1_APPLICATION_FOUNDATION_REPORT.md)  
**Scope Guard:** No M2 features were started or added. Preserved `/app/applet` Android workspace was not modified.

---

## Executive Summary

| Review Area | Verdict | Summary |
|---|---|---|
| **A. Database Migration Audit** | **PASS** | Production registers `version(1)` only (`CURRENT_SCHEMA_VERSION = 1`). Both `v1 -> v2` tests are isolated test fixtures (non-production). Additive upgrade & rollback safety verified in `fake-indexeddb`. |
| **B. Git Verification** | **PASS (Local Only)** | Pre-review M1 commit `6d61af021525de1609ba2b9c32aa47b2f1938265` on `main` holds all 57 baseline M1 files. No remote configured (`OD-002` open); never pushed. Minimal review hardening committed locally in follow-up commit on `main`. |
| **C. PWA & Service Worker Audit** | **PASS (Hardened)** | Original `public/sw.js` had overly broad dynamic caching and unscoped `activate` cache deletion. Both were hardened minimally without extra dependencies. 5 focused Vitest SW audit tests pass. |
| **D. Regression & Isolation Check** | **PASS** | `format:check`, `typecheck`, `lint`, `vitest` (4 files, **22/22 passed**), `vite build`, Web `validate:docs` (**13/13**), and Android `validate-docs-and-schema.py` (**14/14**) all exit 0. |

---

## A. Database Migration Audit

Inspected files:
- `src/data/database/schema.ts`
- `tests/integration/database.test.ts`
- `docs/DATABASE_SCHEMA.md`

### Answers to Independent Review Questions

1. **Why is production `CURRENT_SCHEMA_VERSION` 1 while a `v1 -> v2` migration test exists?**  
   M1 only ships the initial 6-store ledger schema (`trips`, `friends`, `categories`, `expenses`, `expenseParticipants`, `settlements`). The `v1 -> v2` test in `tests/integration/database.test.ts` simulates a future schema evolution against a populated v1 database to confirm the schema design, index layout, and Dexie upgrade mechanics behave non-destructively before real user data exists in M2+.

2. **Is the `v1 -> v2` migration production-registered or only a test fixture?**  
   **Test-fixture only.** In `src/data/database/schema.ts`, `SmartSplitBillsDB` registers only `this.version(1).stores(V1_STORES)` and `SCHEMA_MIGRATIONS` contains a single entry (`version: 1`). Both `v1 -> v2` tests instantiate temporary local `new Dexie(dbName)` objects inside `fake-indexeddb` with random per-test database names cleaned up in `afterEach`. No production `v2` migration exists.

3. **Can an existing M1 database safely be opened by a future schema version?**  
   **Yes.** `SmartSplitBillsDB` uses standard declarative Dexie versioning (`this.version(1).stores(V1_STORES)`). A future release can append `version: 2` to `SCHEMA_MIGRATIONS` and register `.version(2).stores(...).upgrade(tx => ...)` keeping `version(1)` intact so IndexedDB runs the versionchange upgrade path cleanly. Verified by the `supports additive non-destructive v1 -> v2 migration preserving existing trip rows` test (`trip-1` `'Goa'` / `'INR'` preserved with new optional `notes: null` and `verno === 2`).

4. **Are migration operations additive and do they preserve existing data?**  
   **Yes.** There is zero `.delete()`, database-drop, or `fallbackToDestructiveMigration` code anywhere in `src/data/database/schema.ts`. `on('populate')` seeds default categories only on initial DB creation, and `ensureSeedCategories(db)` inserts only missing default IDs without overwriting customized category names (covered by unit/integration test).

5. **Do failed migrations leave the database in a safe, recoverable state?**  
   **Yes — verified with a new test added in this review.** `rolls back a failed v1 -> v2 migration without losing v1 records` creates a populated v1 database (`trip-safe`: `'Coorg'`), opens a `v2` fixture whose `.upgrade()` throws `Error('Simulated migration failure')`, verifies `.open()` rejects, closes the failed handle, reopens with `createDatabase(dbName)`, and confirms `reopened.verno === 1` and `trip-safe` (`'Coorg'`) remains intact.

---

## B. Git Verification (Web Project Root: `smart-split-bills-web/`)

- **Branch:** `main`
- **Pre-review HEAD Commit Hash:** `6d61af021525de1609ba2b9c32aa47b2f1938265`
- **Pre-review Commit Subject:** `M1: establish web-first application foundation and close M0`
- **Pre-review Commit Contents:** All 57 M1 baseline files committed (`57 files changed, 10645 insertions(+)`), including config, PWA assets, source files, tests, docs, CI workflow, and `M1_APPLICATION_FOUNDATION_REPORT.md`. Zero untracked files prior to this review.
- **Working Tree State Before Review Edits:** Clean.
- **Remote Configuration & Push Status:** **No remote configured** (`git remote -v` empty). **Never pushed.** `OD-002` (GitHub remote URL/auth + Vercel Git link) remains open. No remote URL was invented and no push or force-push was executed.
- **Review Hardening Commit:** This review modified `public/sw.js` and `tests/integration/database.test.ts`, and added `tests/unit/serviceWorker.test.ts` and `docs/reports/M1_FINAL_VERIFICATION_REPORT.md`. Those 4 files are committed locally on `main` immediately after final `validate:docs` verification; the exact new HEAD hash and clean `git status --short` output are reported in the handover summary alongside this report.

---

## C. PWA & Service Worker Audit

Inspected files: `public/sw.js`, `src/main.tsx`, `vite.config.ts`, `public/manifest.webmanifest`.

### Audit Findings & Hardening Applied

1. **Registration Scope (`src/main.tsx`):** Confirmed `./sw.js` registers strictly inside `if (import.meta.env.PROD && 'serviceWorker' in navigator)` on the `load` event, preventing dev/HMR interference.
2. **Base Path Compatibility (`vite.config.ts` & `public/manifest.webmanifest`):** Confirmed `base: './'`, `start_url: './'`, `scope: './'`, and relative `./icon.svg` paths — safe for both Vercel hosting and future Capacitor WebView packaging.
3. **Defect Found & Fixed — Overly Broad Dynamic Caching (`public/sw.js`):**
   - *Before:* Any same-origin `GET` response with `response.ok` was dynamically cached forever (cache-first), risking stale non-hashed files, backup JSON downloads, query-parameter URLs, or `private`/`no-store` responses.
   - *After (minimal hardening):*
     - Added `isNeverCachePath()` explicitly excluding `/sw.js`, `/api/`, `*.json`, `*.sqlite`, and `*.db`.
     - Excluded non-`GET`, cross-origin, and any query-string URLs (`url.search !== ''`).
     - Added `isCacheableResponse()` requiring `response.ok && response.type === 'basic'` and rejecting `Cache-Control: no-store` or `private`.
     - Kept navigation requests **network-first** with `./index.html` fallback strictly on `fetch()` network rejection (HTTP 4xx/5xx responses are returned transparently).
     - Changed non-hashed shell metadata/icon (`manifest.webmanifest`, `icon.svg`) to **network-first** with cache fallback.
     - Restricted **cache-first** strictly to Vite content-hashed static bundles under `/assets/*`.
4. **Defect Found & Fixed — Unscoped `activate` Cache Deletion (`public/sw.js`):**
   - *Before:* Deleted every cache key where `k !== CACHE_NAME`, which could delete unrelated caches sharing the same origin.
   - *After:* Added `CACHE_PREFIX = 'smart-split-bills-shell-'` and scoped deletion strictly to `key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME`.
5. **IndexedDB Isolation:** Verified executable service worker code never references `indexedDB` or `Dexie` (header comment intentionally preserved; test strips JS comments before checking executable source).
6. **Tests Added (`tests/unit/serviceWorker.test.ts`):** 5 focused unit tests covering:
   - Zero executable `indexedDB` / `Dexie` references.
   - Scoped `activate` cleanup preserving unrelated caches.
   - Exclusion of `POST`, cross-origin, `/api/*`, `*.json`, `/sw.js`, and query-string requests.
   - Cache-first acceptance for ok hashed `/assets/*` and rejection of `no-store` responses.
   - Transparent HTTP 500 handling on navigation and offline `./index.html` fallback only on network rejection.
7. **Manual Browser Verification Checklist (Pending Hosting / Real Browser):**
   - Load deployed HTTPS build once, open DevTools → Application → Service Workers & Cache Storage, confirm only `smart-split-bills-shell-v1` exists and no JSON/API entries are cached.
   - Enable Offline mode and reload to verify shell loads and IndexedDB opens cleanly.
   - Deploy a new hashed build and verify navigation fetches fresh `index.html` referencing the new `/assets/*` bundle.

---

## D. Regression Verification Results

All commands executed against the final reviewed source on 2026-12-24:

| Command | Exit | Exact Result |
|---|---|---|
| `npm --prefix smart-split-bills-web run format:check` | 0 | **PASS** — `All matched files use Prettier code style!` |
| `npm --prefix smart-split-bills-web run typecheck` | 0 | **PASS** — `tsc -b --noEmit` (0 errors) |
| `npm --prefix smart-split-bills-web run lint` | 0 | **PASS** — `eslint .` (0 errors, 0 warnings) |
| `npm --prefix smart-split-bills-web run test` | 0 | **PASS** — **4 test files passed (4), 22 tests passed (22), 0 failed, 0 skipped** (`serviceWorker.test.ts`: 5, `database.test.ts`: 5, `appShell.test.tsx`: 6, `guards.test.ts`: 6; duration 3.17s) |
| `npm --prefix smart-split-bills-web run build` | 0 | **PASS** — Built in 3.14s (`dist/index.html` 0.77 kB / gzip 0.44 kB; `dist/assets/index-BhkmzIcD.css` 17.06 kB / gzip 4.28 kB; `dist/assets/index-CSpwDBKI.js` 563.05 kB / gzip 169.37 kB) |
| `npm --prefix smart-split-bills-web run validate:docs` | 0 | **PASS** — `Summary: executed=13, passed=13, failed=0` *(re-run post-report creation)* |
| `python3 scripts/validate-docs-and-schema.py` (`/app/applet`) | 0 | **PASS** — `Summary: executed=14, passed=14, failed=0` (confirms preserved Android workspace untouched) |

*(Note: Android Gradle/emulator tests were not re-run because zero Android files were modified. Browser/E2E offline verification remains blocked in this headless environment and is listed as a manual checklist item above.)*

---

## E. Remaining Risks & Open Decisions

1. **Bundle Size Advisory (Low / Non-Blocking):** Single JS chunk is `563.05 kB` raw (`169.37 kB` gzip), triggering Rollup's `>500 kB` advisory notice. Candidate for `manualChunks` splitting in M2 or M7.
2. **SVG-Only Manifest Icon (Low / Non-Blocking):** `public/manifest.webmanifest` defines `./icon.svg` (`sizes: any`). Adding raster `192x192` and `512x512` PNG icons (plus Apple touch icon) is recommended before M7 release for older browsers/iOS.
3. **Upstream npm Deprecation Notices (Low / Non-Blocking):** Pre-existing transitive warnings from `npm install` (`whatwg-encoding@3.1.1`, `eslint@9.39.5`); no new packages were added during this review.
4. **Open Owner Decisions:**
   - `OD-002`: GitHub remote URL/authentication and Vercel project linkage (still local-only).
   - `OD-003`: `SINGLE_TRIP` restore mode policy (required before M6).
5. **Unchanged Preserved Artifacts:** All M0 reports and `M1_APPLICATION_FOUNDATION_REPORT.md` remain unedited.

---

## Recommendation

**M1 REVIEW ITEMS RESOLVED — READY FOR UNCONDITIONAL M1 SIGN-OFF.**  
Stop condition respected: **M2 has NOT been started.** Awaiting ChatGPT independent review and owner authorization before beginning **M2 — Trip and Friend Management**.

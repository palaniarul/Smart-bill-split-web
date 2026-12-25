# Changelog — Smart Split Bills (Web-First)

All notable changes and milestone transitions are documented here. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

---

## [Unreleased]

### Added — M0 Web-First Baseline (`smart-split-bills-web/`) — 2026-12-24
- Established standalone Web-first M0 documentation baseline implementing owner-approved **Option B** (React + TypeScript + Vite + Tailwind CSS + PWA + Dexie/IndexedDB + Vitest + Vercel + future Capacitor Android).
- Copied verbatim platform-agnostic specs from the preserved Android template workspace:
  - `docs/PRODUCT_REQUIREMENTS.md`
  - `docs/BACKUP_RESTORE.md`
  - `docs/SECURITY_PRIVACY.md`
  - `docs/schemas/backup-format-v1.schema.json`
  - `docs/reports/REPORT_TEMPLATE.md`
  - `.githooks/post-commit`
  - `scripts/safe-commit-push.sh`
- Archived historical Android inspection report as `docs/reports/M0_ANDROID_TEMPLATE_BASELINE_REPORT.md`.
- Created Web-first adapted documentation:
  - `README.md`, `GEMINI_PROJECT_INSTRUCTIONS.md`, `.gitignore`
  - `docs/ARCHITECTURE.md`, `docs/DATABASE_SCHEMA.md`, `docs/FINANCIAL_RULES.md`
  - `docs/TEST_STRATEGY.md`, `docs/ROADMAP.md`, `docs/DECISIONS_AND_ASSUMPTIONS.md`
  - `docs/FOLDER_STRUCTURE.md`, `docs/RELEASE_CHECKLIST.md`, `docs/CHANGELOG.md`
  - `.github/workflows/ci.yml`, `scripts/validate-docs-and-schema.py`
  - `docs/reports/M0_DOCUMENTATION_BASELINE_REPORT.md`

### Decisions Recorded — 2026-12-24
- **`OD-001` RESOLVED:** Option B (Web-first React/TS/Vite/Responsive Web/Vercel/Capacitor/Dexie) explicitly approved by owner; `/app/applet` Android-only workspace preserved untouched.
- **`OD-005` Retired:** Android template dependency question does not apply to the standalone Web-first repo.
- Preserved original Android-only template workspace untouched.
- Zero M1+ application files (`package.json`, `src/`, `android/`) created.

### Corrected — M0 Independent Review — 2026-12-24
- Corrected premature "Approved" labels on `ASSUMP-001`–`ASSUMP-007`: restored all of `ASSUMP-001`–`ASSUMP-008` as **Recommended Assumptions** (not confirmed requirements) pending explicit owner sign-off (`OD-004`).
- Re-opened `OD-004` explicitly in `docs/DECISIONS_AND_ASSUMPTIONS.md`, prioritizing financial rules (`ASSUMP-001`, `ASSUMP-002`, `ASSUMP-004`, `ASSUMP-006`) before M3/M4.
- Kept original `docs/reports/M0_DOCUMENTATION_BASELINE_REPORT.md` unedited and added `docs/reports/M0_CORRECTION_REVIEW_REPORT.md`.

### Closed — M0 Formal Sign-Off — 2026-12-24
- Owner formally closed **M0** and approved **`ASSUMP-001`–`ASSUMP-008`** as baseline policies (`OD-004` resolved).
- Preserved all prior M0 reports unchanged.

### Added — M1 (Application Foundation) — 2026-12-24
- React 19 + strict TypeScript 5.8 + Vite 6 + Tailwind CSS v4 project setup (`package.json`, `tsconfig*.json`, `vite.config.ts`, `vitest.config.ts`, `eslint.config.js`, `.prettierrc.json`).
- Vercel SPA & service-worker header config (`vercel.json`) and Capacitor Android packaging config (`capacitor.config.ts`, `webDir: 'dist'`).
- Minimal zero-dependency PWA manifest (`public/manifest.webmanifest`), vector icon (`public/icon.svg`), and production-only app-shell service worker (`public/sw.js`).
- Pure domain foundation (`src/domain/entities/types.ts`, `src/domain/validation/guards.ts`) isolated via ESLint `no-restricted-imports`.
- Dexie v1 database schema (`src/data/database/schema.ts`), additive migration log, default category seeding, repository interfaces (`src/data/repositories/interfaces.ts`), and minimal M1 implementations (`CategoryRepository`, `DatabaseHealthRepository`).
- Responsive `AppShell` (desktop rail + mobile 6-route bottom bar), explicit local-only storage disclaimer, live DB health diagnostics card, hash routing with 404 Not Found recovery, and `ErrorBoundary`.
- Automated M1 tests (`tests/unit/guards.test.ts`, `tests/integration/database.test.ts`, `tests/unit/appShell.test.tsx` — 16/16 passing) and activated full CI pipeline (`.github/workflows/ci.yml`).
- Saved M1 report at `docs/reports/M1_APPLICATION_FOUNDATION_REPORT.md`.
- No M2+ features (trips/friends/expenses/settlements/financial calculations) implemented.

### Hardened — M1 Final Independent Review — 2026-12-24
- Hardened `public/sw.js` caching policy (scoped `activate` cleanup, excluded `/api/*`, `*.json`, `/sw.js`, query strings, `no-store`/`private`).
- Added migration rollback test and 5 service worker audit tests (`docs/reports/M1_FINAL_VERIFICATION_REPORT.md`).

### Added — M2 (Trip and Friend Management) — 2026-12-24
- Additive non-destructive Dexie schema **v2**: added `tripFriends` join store (`&[tripId+friendId]`), `Trip.description`, `Trip.currencyExponent`, nullable `Trip.startDate`, and idempotent v1 → v2 backfill preserving legacy `friends.tripId` and all v1 records.
- Pure domain validation (`validateTripInput`, `validateFriendInput`, `isValidCurrencyExponent`, `isValidDateRange`, `looksLikeSensitiveCredential`, `findPotentialDuplicateFriends`).
- Transactional `DexieTripRepository` and `DexieFriendRepository` with archive/restore retention (no friend hard-delete, no trip archive/delete lifecycle per `OD-007`).
- Responsive mobile-friendly UI: Trips list, Trip detail, Create/Edit Trip form (`INR` / exponent `2` default), global Friends directory (Active/Archived tabs, trip badges), Add/Edit Friend form (privacy notice + duplicate warning), and accessible confirmation dialogs.
- Hash routes `#/trips`, `#/trips/<tripId>`, and `#/friends`.
- Comprehensive M2 unit, integration, migration, and UI tests.
- Saved M2 report at `docs/reports/M2_TRIP_AND_FRIEND_MANAGEMENT_REPORT.md`.
- No M3+ features (expenses, splitting, balances, settlements, charts, backup UI) implemented.

### Documented & Closed — M6.1 (Backup and Restore Requirements & Design) — 2026-12-24
- Formally documented owner-approved **M6.1** decisions in `docs/BACKUP_RESTORE.md`, `docs/ROADMAP.md`, and `docs/DECISIONS_AND_ASSUMPTIONS.md` (`CD-17`–`CD-21`, `OD-003` resolved).
- Recorded complete 7-store Dexie v2 backup scope (preserving IDs, timestamps, archived friends, soft-deleted records, shares, and currency settings), versioned JSON format with independent backup schema version, full-replacement-only atomic restore, complete validation and offline safety requirements, and explicit out-of-scope boundaries.
- Recorded **M6.1 as formally closed** and **M6.2 as the next milestone** (no implementation until M6.2 design is approved; Dexie schema remains v2).
- Saved completion report at `docs/reports/M6_1_BACKUP_AND_RESTORE_REQUIREMENTS_REPORT.md`.
- Documentation-only change: zero application code, schema, migration, dependency, or M6.2 implementation edits.

### Proposed Design — M6.2 (Backup Format & Restore Detailed Technical Design) — 2026-12-25
- Drafted proposed **M6.2** technical design in `docs/BACKUP_RESTORE.md` (marked `PROPOSED / NOT APPROVED / NOT IMPLEMENTED`): `backupSchemaVersion: 2`, Draft 2020-12 JSON Schema outline, canonical SHA-256 integrity verification (`sorted-keys-utf8-no-ws-v1`), frozen legacy `backup-format-v1` assessment, 10-step in-memory validation pipeline, single-transaction Dexie v2 atomic replacement & cross-tab analysis, `#/backup` UX flow, Capacitor compatibility, and future test strategy.
- Added pending owner decision table (`M6.2-OD-01`–`M6.2-OD-08`) to `docs/DECISIONS_AND_ASSUMPTIONS.md` and updated `docs/ROADMAP.md`.
- Saved M6.2 design report at `docs/reports/M6_2_BACKUP_FORMAT_DESIGN_REPORT.md`.
- Design/documentation only: zero application code, frozen `backup-format-v1.schema.json`, Dexie schema v2, migrations, dependencies, or tests modified. **M6.3 not started.**

### Revised Design — M6.2 Rev 2 (Owner Review Corrections) — 2026-12-25
- Incorporated owner-approved design decisions **`OD-05`** (25 MB / 100k total / 50k per store, independent checks) and **`OD-09`** (Option A: automatic temporary local pre-restore recovery snapshot in a separate recovery IndexedDB database keeping production Dexie at `v2`).
- Strengthened atomic restore design into 3 explicit phases (12-step pre-transaction → single 7-store `rw` transaction → post-commit verification & snapshot recovery).
- Replaced arbitrary `0.6.0` version bump proposal with build-time `APP_VERSION` release policy (`OD-03` revised; `package.json` untouched).
- Strengthened cross-tab safety (`OD-08`): pre-restore warning, best-effort `BroadcastChannel`, visibility/focus/pageshow stale-state detection via `localStorage` restore generation token, and optional Web Locks evaluation.
- Updated `docs/BACKUP_RESTORE.md`, `docs/DECISIONS_AND_ASSUMPTIONS.md`, `docs/ROADMAP.md`, and `docs/reports/M6_2_BACKUP_FORMAT_DESIGN_REPORT.md`.
- Documentation-only: zero code, schema, migrations, dependencies, or tests modified. **M6.2 remains open; M6.3 NOT STARTED.**

### Refined Design — M6.2 Rev 3 (Final Technical Refinements) — 2026-12-25
- Reassessed `OD-08` cross-tab write safety: shared/exclusive Web Locks (`'ssb-ledger-mutation'`), verified 18 repository/seeding write paths scoped for M6.3 `runCoordinatedMutation()`, authoritative `restoreGeneration` in recovery DB `meta` mirrored to `localStorage`, and explicit fallback where Web Locks is unavailable.
- Specified consistent 7-store `'r'` capture protocol and `READY` durability gate for `smart-split-bills-recovery-db`.
- Defined independent temporary recovery snapshot envelope (`recoveryFormatId`, `recoverySchemaVersion: 1`, SHA-256 excluding mutable `status`/`statusUpdatedAt`).
- Recorded owner-approved `APP_VERSION = "0.0.0"` dev-version policy (all four versions independent; `package.json` untouched).
- Updated `docs/BACKUP_RESTORE.md`, `docs/DECISIONS_AND_ASSUMPTIONS.md`, `docs/ROADMAP.md`, and `docs/reports/M6_2_BACKUP_FORMAT_DESIGN_REPORT.md`.
- Documentation-only: zero code, schema, migrations, dependencies, or tests modified. **M6.2 remains OPEN; M6.3 NOT STARTED — BLOCKED.**

### Final Safety Corrections — M6.2 Rev 4 — 2026-12-25
- Enforced **fail-closed policy** when `navigator.locks` is unavailable (disable replacement restore & recovery replay; no best-effort fallback).
- Added **durable active-restore barrier** (`meta['restoreState']` with `activeRestoreId`, `activeRestoreStatus`, `activeSnapshotId`), atomic finalization transaction (generation bump + barrier clear + `POST_COMMIT_VERIFIED`), recovery replay/failure transitions, and 6-boundary crash analysis.
- Clarified **precise cross-tab guarantee boundary** (applies to coordinated M6.3 tabs only; automated audit/test enforcing `runCoordinatedMutation()` across all 18 existing + future mutation paths).
- Preserved owner-approved `OD-05`, `OD-09`, `APP_VERSION = "0.0.0"`, and Dexie `v2`.
- Documentation-only: zero code, schema, migrations, dependencies, or tests modified. **M6.2 remains OPEN; M6.3 NOT STARTED — BLOCKED.**

### Final Operational Safety Clarification — M6.2 Rev 5 — 2026-12-25
- Added **old-tab restore precondition** before both replacement restore and recovery replay: require closing all other tabs/windows/installed PWA instances for the same origin (including older app versions), explicit confirmation that all other instances are closed, close/reload broadcast, and best-effort active-client detection blocking start while any detectable client remains active (explicitly disclosing that detection is best-effort and no unconditional cross-tab safety is claimed).
- Added **recovery metadata fail-closed policy** for every coordinated ordinary mutation: reject mutation (`RecoveryMetadataUnavailableError`) if `smart-split-bills-recovery-db` fails to open or `meta['restoreState']` is missing, unreadable, or invalid; never fall back to `localStorage` as authoritative state (`localStorage` remains cache-only); added safe user-facing recovery/error message.
- Preserved all Rev 4 decisions, `OD-05`, `OD-09`, `APP_VERSION = "0.0.0"`, seven-store payload, Dexie `v2`, M3–M5 financial rules, fail-closed Web Locks policy, durable active-restore barrier, and atomic finalization.
- Documentation-only: zero code, schema, migrations, dependencies, tests, builds, or Git operations. **M6.2 remains OPEN; M6.3 NOT STARTED — BLOCKED.**

### Closed & Authorized — M6.2 Rev 5 Approved / M6.3 Phase 0 Planning — 2026-12-25
- **M6.1:** CLOSED (2026-12-24).
- **M6.2:** **CLOSED** — Owner formally approved Rev 5 on 2026-12-25. All approved M6.2 technical decisions remain preserved verbatim.
- **M6.3:** **AUTHORIZED** — Phase 0 implementation planning completed (`docs/reports/M6_3_PHASE_0_IMPLEMENTATION_PLAN.md`). No application code, tests, dependencies, schema, or migrations modified.

### Closed — M6.3.1 Core Backup & Validation — 2026-12-25
- Owner formally closed **M6.3.1** following verification of all 7 Dexie v2 stores (`trips`, `friends`, `tripFriends`, `categories`, `expenses`, `expenseParticipants`, `settlements`), canonical SHA-256 integrity, strict zero-dependency validator, read-only export/import preparation, and correction report (`docs/reports/M6_3_1_OWNER_REVIEW_CORRECTION_REPORT.md`).

### Added — M6.3.2 Recovery Foundation & Complete Coordination — 2026-12-25
- Added pure-TS recovery types, typed errors, and strict Rev 3 validators (`src/domain/backup/recoveryTypes.ts`).
- Added separate Dexie recovery database `smart-split-bills-recovery-db` (`recoverySchemaVersion = 1`) with `on('populate')`-only initialization and fail-closed `readAuthoritativeRecoveryState()` (`src/data/database/recoverySchema.ts`).
- Added single canonical coordinator `src/data/coordination/ledgerCoordinator.ts` using Web Lock `'ssb-ledger-mutation'` with fail-closed behavior when `navigator.locks` is unavailable, stale-generation rejection, active-barrier rejection, non-reentrancy, and zero `localStorage` fallback.
- Wrapped all 18 production mutation paths (`DexieTripRepository` [2], `DexieFriendRepository` [6], `DexieExpenseRepository` [5], `DexieSettlementRepository` [4], `ensureSeedCategories` [1]); kept production Dexie schema `v2` unchanged and preserved read-only health/export availability when writes are paused.
- Added recovery validation, recovery DB, coordinator, and static/behavioral 18-path coverage audit tests (`tests/unit/recoveryMetadataValidation.test.ts`, `tests/integration/recoveryDatabase.test.ts`, `tests/integration/ledgerCoordinator.test.ts`, `tests/unit/coordinationCoverageAudit.test.ts`, plus test-only `tests/helpers/inMemoryWebLocks.ts`).
- Saved report: `docs/reports/M6_3_2_RECOVERY_AND_COORDINATION_REPORT.md`. **Destructive restore NOT enabled; M6.3.3 NOT started.**

### Closed — M6.3.2 Recovery Foundation & Complete Coordination — 2026-12-25
- Owner formally closed **M6.3.2** after direct Dexie mutation audit hardening (`docs/reports/M6_3_2_AUDIT_HARDENING_REPORT.md`).

### Added — M6.3.3 Safe Restore & Backup UI — 2026-12-25
- Added full-replacement restore service and controlled recovery replay (`src/data/backup/restoreService.ts`) reusing Backup Format v2, `ValidatedRestorePlan`, `RecoveryDatabase` v1, and canonical `ledgerCoordinator.ts` (`runExclusiveLedgerOperation` with `'backup.fullReplacementRestore'` and `'backup.recoveryReplay'`).
- Implemented Phase 1A/1B/1C verified pre-restore recovery snapshot (`FAILED` initial → `READY` only after read-back structural, ID, count, and SHA-256 verification → durable active-restore barrier), Phase 2 single atomic 7-store Dexie `'rw'` transaction (clear child→parent, `bulkAdd` parent→child, in-transaction count verification), Phase 3 independent `'r'` verification (counts, canonical `id`-sorted digest, full `validateBackupV2Object` including M3/M4 invariants), and atomic recovery DB finalization (`restoreGeneration` increment, barrier clear, snapshot `'COMPLETED'`). Non-authoritative `localStorage` generation mirror updated strictly after finalization commits.
- Added non-dismissible global banner (`src/features/backup/RecoveryStatusBanner.tsx`) for `recovery_required`, `metadata_unavailable` (using `RECOVERY_METADATA_PAUSED_MESSAGE`), and `stale_session`.
- Added `#/backup` Backup & Restore screen (`src/features/backup/BackupView.tsx`) wired through `src/app/App.tsx` and `src/app/AppShell.tsx`, supporting read-only backup export, Web Locks unavailable disabled state, recovery replay, strict validation display, 7-store Current vs Backup preview, `"Export Current Data First"` reminder, close-other-tabs disclosure/acknowledgment, and exact typed `REPLACE` confirmation.
- Added `tests/integration/safeRestoreAndRecovery.test.ts` (6 tests), `tests/unit/backupUiContracts.test.ts` (3 SSR + static contract tests), and extended `tests/unit/coordinationCoverageAudit.test.ts` to keep ordinary mutations strictly at 18 while validating `restoreService.ts` uses `runExclusiveLedgerOperation` across its 4 `'rw'` transactions.
- Saved completion report at `docs/reports/M6_3_3_SAFE_RESTORE_AND_BACKUP_UI_REPORT.md`. **Awaiting owner review. M6 is NOT claimed complete; M6.3.4 has NOT started.**

### Closed — M6.3.3 Safe Restore & Backup UI — 2026-12-25
- Owner formally closed **M6.3.3** following the recovery replay validation audit (`docs/reports/M6_3_3_RECOVERY_REPLAY_AUDIT_REPORT.md`) and synthetic `BackupEnvelopeV2` integrity audit (`docs/reports/M6_3_3_SYNTHETIC_ENVELOPE_INTEGRITY_AUDIT_REPORT.md`).

### Audited — M6.3.4 Final Acceptance — 2026-12-25
- Completed read-only M6 final acceptance audit covering M6.1–M6.3.3, automated verification (`lint`, `typecheck:tests`, 9/9 focused M6 suites = 53/53 tests, `test:integrity` = 21/21 tests, `build` = 1.19s, full `bun run test` = 19/21 suites & 119/119 executed tests with 2 pre-existing `@testing-library/react` import failures), security & data-safety audit, 18-path mutation coverage verification, and Dexie `v2` / `package.json` / `bun.lock` confirmation.
- Saved acceptance report at `docs/reports/M6_3_4_FINAL_ACCEPTANCE_REPORT.md` with recommendation **`ACCEPT M6`** (awaiting explicit owner sign-off; **M6 not yet formally closed; M7 NOT started**).
- Documentation-only change: zero source, test, schema, dependency, Android, or CI files modified.

### Closed — M6 Final Sign-Off — 2026-12-25
- Owner formally accepted and closed **M6 — Backup and Restore** following `docs/reports/M6_3_4_FINAL_ACCEPTANCE_REPORT.md` and authorized **M7 — Release Hardening**.

### Hardened — M7.1–M7.4 (Automated Release Hardening) — 2026-12-25
- **M7.1 Test, Strict TS & CI:** Installed `@testing-library/react@16.3.3` via Bun (`bun.lock` updated); isolated `tests/unit/tripsAndFriendsUi.test.tsx` with per-test Dexie + Recovery DB instances and fixed an async `addToTrip` assertion race; guarded malformed percent-encoding in `src/app/routes.ts` (`safeDecodeParam`); enabled `"strict": true` in `tsconfig.json`; expanded `tsconfig.test.json` to include unit tests and helpers; updated `.github/workflows/ci.yml` to run full `bun run test`.
- **M7.2 Build & Restore Consistency:** Replaced `__dirname` with `import.meta.dirname` in `vite.config.ts` (zero Vite deprecation warnings); aligned Phase 3 `syntheticEnvelope.integrity.sha256` in `src/data/backup/restoreService.ts` to compute `computeBackupEnvelopeChecksum(unsignedEnvelope)`.
- **M7.3 Performance, UX & Mobile Polish:** Lazy-loaded `ExpensesView`, `BalancesView`, `SettlementsView`, `ReportsView`, and `BackupView` via `React.lazy()` + `<Suspense>` in `src/app/AppShell.tsx` (keeping `TripsAndFriendsView` eager); upgraded interactive controls in `BackupView.tsx` and `RecoveryStatusBanner.tsx` to `min-h-[48px]`; added safe-area bottom insets and refreshed stale M5 copy; reused `RECOVERY_METADATA_PAUSED_MESSAGE` constant; added an advisory **Browser Storage Status** card (`estimate` / `persisted` / `persist`) on `#/backup` (never authoritative recovery metadata).
- **M7.4 PWA, SW Update Flow & Security Headers:** Generated PNG icons (`public/pwa-192x192.png`, `public/pwa-512x512.png`, `public/pwa-maskable-512x512.png`, `public/apple-touch-icon.png`) from `public/icon.svg`; updated `public/manifest.webmanifest` (`id: "./"`, separate `any` and `maskable` entries) and `index.html` mobile/Apple meta tags; bumped `public/sw.js` to `smart-split-bills-shell-v2`, deferred `skipWaiting()` during `install`, and added `message` listener for `{ type: 'SKIP_WAITING' }`; moved SW registration into `src/app/App.tsx` with user-triggered `"Reload to Update"` banner; updated `tests/unit/serviceWorker.test.ts` (6/6 passing) and `vercel.json` (`bun run build`, PNG rewrite exclusions, baseline CSP/security headers).
- **Verification:** `bun run lint` exit 0, `bun run typecheck:tests` exit 0, `bun run test` **21/21 files (130/130 tests) passed**, `bun run test:integrity` **2/2 files (21/21 tests) passed**, `bun run build` exit 0 (790ms). Dexie production schema remains `v2`; all 18 ordinary mutation paths remain coordinated.
- Saved report at `docs/reports/M7_RELEASE_HARDENING_REPORT.md`. **M7.5 (Capacitor Android) and M7.6 (live Vercel / real-trip manual verification) remain pending.**

### Audited — M7.1–M7.4 Independent Technical Acceptance Audit — 2026-12-25
- Read-only audit verdict: **`ACCEPT WITH CONDITIONS`** (0 Critical, 0 High, 4 Medium, 7 Low). Saved report at `docs/reports/M7_1_TO_M7_4_INDEPENDENT_AUDIT_REPORT.md`.

### Hardened — M7.4.1 (Targeted Release Hardening: M-01 & M-02) — 2026-12-25
- **`M-01` Safe Service Worker Update:** Added pure `src/app/swUpdateSafety.ts` (`evaluateSwUpdateSafety`) blocking update reload during `restoreInProgress`, `replayInProgress`, `recovery_required`, and `metadata_unavailable` while allowing `'ok'` and `'stale_session'`. Exposed `onOperationStateChange` from `src/features/backup/BackupView.tsx` (synchronous `try`/`finally` — zero restore/replay transaction changes). Tracked live refs in `src/app/AppShell.tsx` and `src/app/App.tsx` so reload safety is re-checked synchronously before posting `SKIP_WAITING` AND again inside `controllerchange` (preventing unrequested/mid-operation reloads). Update banner explains why reload is paused and automatically re-enables in a safe state.
- **`M-02` Lazy Route Error Recovery:** Added `src/app/RouteErrorBoundary.tsx` wrapping all 5 lazy-loaded views inside `<main>` (keeping desktop rail, header, recovery banner, and mobile bottom nav intact). Logs caught errors via `console.error`, resets automatically on route navigation, caps manual retries at `MAX_ROUTE_RETRIES = 2` (fresh `React.lazy()` loader per retry, zero infinite loops), respects M-01 reload safety on its `Reload Page` button, and preserves the global `src/app/ErrorBoundary.tsx` untouched.
- **Regression Tests:** Added `tests/unit/swUpdateSafety.test.tsx` (5 tests) and `tests/unit/routeErrorBoundary.test.tsx` (4 tests).
- **Verification:** `bun run lint` exit 0, `bun run typecheck:tests` exit 0, `bun run test` **23/23 files (139/139 tests) passed**, `bun run test:integrity` **2/2 files (21/21 tests) passed**, `bun run build` exit 0 (1.22s).
- Saved report at `docs/reports/M7_4_1_TARGETED_HARDENING_REPORT.md`. **M7.1–M7.4 are NOT claimed formally accepted; M7.5 and M7.6 have NOT started.**


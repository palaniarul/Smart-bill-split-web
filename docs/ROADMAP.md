# Development Roadmap — Smart Split Bills (Web-First)

**Status:** M0–M6 Formally Closed (2026-12-25) | **M7.1–M7.4 Automated Hardening Complete (Awaiting Owner Review; M7.5 Android & M7.6 Manual/Device Pending)**  
Every milestone ends with a Markdown report under `docs/reports/` and requires owner review before starting the next milestone.

---

## M0 — Documentation and Project Baseline *(Current Milestone)*
- **Objective:** Establish the standalone Web-first product, architecture, Dexie schema, financial, security, backup, testing, and workflow baseline while preserving the archived Android-only workspace untouched.
- **Deliverables:** All `docs/*.md` specifications, `README.md`, `GEMINI_PROJECT_INSTRUCTIONS.md`, `.gitignore`, `docs/schemas/backup-format-v1.schema.json`, `docs/reports/REPORT_TEMPLATE.md`, archived `M0_ANDROID_TEMPLATE_BASELINE_REPORT.md`, new `M0_DOCUMENTATION_BASELINE_REPORT.md`, `.github/workflows/ci.yml`, `.githooks/post-commit`, `scripts/safe-commit-push.sh`, and `scripts/validate-docs-and-schema.py`.
- **Acceptance Criteria:**
  - Standalone Web-first baseline directory exists cleanly with zero Android template pollution.
  - All docs agree on Option B (React/TS/Vite/Tailwind/PWA/Dexie/Vitest/Vercel/Capacitor).
  - Confirmed decisions, approved assumptions, and remaining open decisions are clearly separated.
  - All 9 financial invariants and 20 edge cases are documented.
  - Backup JSON Schema (Draft 2020-12) and validator pass cleanly.
  - No M1+ code (`package.json`, `src/`, `android/`) started yet.
- **Status:** **Formally Closed (2026-12-24).**

---

## M1 — Application Foundation *(Awaiting Review)*
- **Objective:** Create the runnable React + TypeScript + Vite + Tailwind + PWA + Dexie + Capacitor scaffold.
- **Scope:**
  - `package.json`, strict `tsconfig.json`, `vite.config.ts`, Tailwind CSS v4 setup, responsive design system shell, not-found view & ErrorBoundary.
  - Web/PWA `manifest.webmanifest`, `icon.svg`, and production-only offline `sw.js`.
  - Dexie v1 database schema, repository interfaces & minimal M1 implementations (`CategoryRepository`, `DatabaseHealthRepository`), default category seeding, additive non-destructive migration registry.
  - Capacitor configuration (`capacitor.config.ts` targeting `dist/`) and Vercel SPA config (`vercel.json`).
  - Vitest + `fake-indexeddb` + React Testing Library setup, ESLint (with `src/domain` isolation rule), Prettier, and full CI workflow.
- **Acceptance Criteria:**
  - Production build (`dist/`) succeeds.
  - Dexie opens, seeds default categories, enforces unique compound index, and passes additive migration test.
  - Vitest tests, strict type-check, lint, format check, and docs/schema validator pass.
  - Vercel & Capacitor configs present cleanly.
  - Zero M2+ trip/expense/settlement/calculation features added prematurely.
- **Status:** **Formally Accepted & Closed (2026-12-24).**

---

## M2 — Trip and Friend Management *(Awaiting Review)*
- **Objective:** Manage multiple independent trips with per-trip currency configuration and shared global friend identities across trips.
- **Scope:** Create/edit/list/open trips (`INR` / exponent `2` default, configurable per trip, optional description & dates); add/edit/list/archive/restore friends; optional payment handle with privacy/credential guard; duplicate-name warning without auto-merging; many-to-many `tripFriends` join table (Dexie schema v2, additive v1 → v2 migration).
- **Acceptance Criteria:**
  - Multiple trips work independently with per-trip currency code and exponent.
  - One friend identity can participate in multiple trips without duplicates.
  - Archiving a friend preserves historical relationships and blocks new trip links.
  - Non-destructive v1 → v2 migration and rollback tests pass.
- **Status:** **Complete (2026-12-24) — Awaiting owner & ChatGPT review before M3.**

---

## M3 — Expense Management
- **Objective:** Fast, trustworthy expense recording and atomic editing.
- **Scope:** Add/edit/soft-delete (with confirmation) expenses; independent payer & participant selection; `EQUAL` and `CUSTOM` splits; local historical date picker (`YYYY-MM-DD`, allowing dates before trip start); expense list & detail views.
- **Acceptance Criteria:**
  - Payer and participants remain independent.
  - Invalid custom splits (even ±1 paisa) rejected clearly.
  - Editing expense + participants runs in one atomic `db.transaction('rw', ...)`.
  - Historical dates show zero UTC day shift.
  - Unit & integration tests pass.

---

## M4 — Financial Engine and Balances *(Special Scrutiny)*
- **Objective:** Harden pure-TS integer minor-unit accounting and deliver the balance dashboard.
- **Scope:** Pure `src/domain/` engine (money parser/formatter, deterministic equal split, custom validator, balance calculator, trip totals); balance dashboard with explicit sign legend (`To receive` / `Owes` / `Settled`); randomized property-style invariant tests.
- **Acceptance Criteria:**
  - All 9 invariants pass automated tests including edge cases 1–11.
  - Zero floating-point monetary arithmetic in `src/domain/`.
  - Remainder distribution is deterministic (`friendId` code-unit ascending).
  - UI totals reconcile 100% with the domain engine.

---

## M5 — Settlements, Payment Handoff, and Reports
- **Objective:** Close the financial loop with explicit settlements, UPI handoff, reminders, and ledger-derived charts.
- **Scope:** Record/list/soft-delete settlements; duplicate warning + idempotency; suggested minimum-transfer settlement directions; UPI link/intent handoff + copy/share payment reminder (never auto-confirming); charts (total spent, by category, by friend, contribution summary, settlement summary, outstanding balances).
- **Acceptance Criteria:**
  - Settlements affect balances exactly once.
  - Payment handoff never creates or confirms a settlement automatically.
  - Charts & reports reconcile identically with the ledger and handle empty/large datasets.

---

## M6 — Backup and Recovery
- **Objective:** Protect local data and bridge Web ↔ Android via offline, versioned JSON backup and full-replacement atomic restore.
- **M6.1 — Backup and Restore Requirements & Design:** **Formally Approved & Closed (2026-12-24).** Complete application backup across all 7 Dexie v2 stores (preserving IDs, timestamps, archived friends, soft-deleted records, shares, and currency settings), versioned JSON with independent backup schema version, full replacement restore only, strict validation & integrity metadata, offline-only atomic restore, and no cloud/sync/merge/selective restore in M6 MVP. See [docs/BACKUP_RESTORE.md](BACKUP_RESTORE.md) and [docs/reports/M6_1_BACKUP_AND_RESTORE_REQUIREMENTS_REPORT.md](reports/M6_1_BACKUP_AND_RESTORE_REQUIREMENTS_REPORT.md).
- **M6.2 — Detailed Technical Design *(CLOSED — Owner Approved Rev 5 on 2026-12-25)*:** Preserves all Rev 4 decisions (`OD-05`, `OD-09`, `APP_VERSION = "0.0.0"`, fail-closed Web Locks, durable active-restore barrier, atomic finalization, 6-boundary crash analysis, 18-path coordination scope + automated M6.3 audit) and Rev 5 operational safety clarifications (old-tab restore precondition and recovery metadata fail-closed policy). See [docs/BACKUP_RESTORE.md](BACKUP_RESTORE.md) and [docs/reports/M6_2_BACKUP_FORMAT_DESIGN_REPORT.md](reports/M6_2_BACKUP_FORMAT_DESIGN_REPORT.md).
- **M6.3 — Implementation (M6.3 Lite Rev 3):**
  - **M6.3.1 — Core Backup & Validation:** **Formally Closed (2026-12-25).** See [docs/reports/M6_3_1_CORE_BACKUP_AND_VALIDATION_REPORT.md](reports/M6_3_1_CORE_BACKUP_AND_VALIDATION_REPORT.md) and [docs/reports/M6_3_1_OWNER_REVIEW_CORRECTION_REPORT.md](reports/M6_3_1_OWNER_REVIEW_CORRECTION_REPORT.md).
  - **M6.3.2 — Recovery Foundation & Complete Coordination:** **Formally Closed (2026-12-25).** Separate `smart-split-bills-recovery-db` (v1, `on('populate')`-only), canonical `src/data/coordination/ledgerCoordinator.ts` (`ssb-ledger-mutation`), all 18 ordinary production mutation paths wrapped, hardened direct Dexie mutation audit passing. See [docs/reports/M6_3_2_RECOVERY_AND_COORDINATION_REPORT.md](reports/M6_3_2_RECOVERY_AND_COORDINATION_REPORT.md) and [docs/reports/M6_3_2_AUDIT_HARDENING_REPORT.md](reports/M6_3_2_AUDIT_HARDENING_REPORT.md).
  - **M6.3.3 — Safe Restore & Backup UI:** **Formally Closed (2026-12-25).** Full-replacement restore service (`src/data/backup/restoreService.ts`) with verified pre-restore recovery snapshot (`READY` / `FAILED` / `COMPLETED`), durable active-restore barrier, single atomic 7-store production replacement, independent Phase 3 verification, atomic finalization, controlled recovery replay with full Backup Format v2 validation and independent Backup v2 envelope SHA-256 verification before Phase 2, `#/backup` UI (`BackupView`), and non-dismissible global safety banners (`RecoveryStatusBanner`). See [docs/reports/M6_3_3_SAFE_RESTORE_AND_BACKUP_UI_REPORT.md](reports/M6_3_3_SAFE_RESTORE_AND_BACKUP_UI_REPORT.md), [docs/reports/M6_3_3_RECOVERY_REPLAY_AUDIT_REPORT.md](reports/M6_3_3_RECOVERY_REPLAY_AUDIT_REPORT.md), and [docs/reports/M6_3_3_SYNTHETIC_ENVELOPE_INTEGRITY_AUDIT_REPORT.md](reports/M6_3_3_SYNTHETIC_ENVELOPE_INTEGRITY_AUDIT_REPORT.md).
  - **M6.3.4 — Final Acceptance:** **Formally Accepted & Closed by Owner (2026-12-25).** See [docs/reports/M6_3_4_FINAL_ACCEPTANCE_REPORT.md](reports/M6_3_4_FINAL_ACCEPTANCE_REPORT.md).
- **Acceptance Criteria (M6 overall):**
  - Export → wipe → import round-trip succeeds with exact fidelity across all 7 Dexie v2 stores.
  - Invalid, tampered, or unsupported-version backups leave existing IndexedDB untouched.
  - Restore rolls back cleanly on failure and refreshes the application on success.
  - Dexie schema remains v2 unless a separately justified migration is approved.

---

## M7 — Release Hardening
- **Objective:** Prepare MVP for real trips on Web (Vercel) and Android (Capacitor).
- **M7.1–M7.4 — Automated Hardening (Complete 2026-12-25, Independent Audit: `ACCEPT WITH CONDITIONS` — Not Yet Formally Accepted):** Installed `@testing-library/react`, isolated UI tests, guarded malformed hash route decoding, enabled strict TypeScript + expanded `tsconfig.test.json`, switched CI to full `bun run test`, removed Vite `__dirname` warning, aligned Phase 3 synthetic envelope checksum, added route-level lazy loading, added safe-area insets and `>= 48px` controls, added advisory storage status card, generated PNG PWA icons + updated manifest/index/headers, and deferred SW `skipWaiting()` behind user-triggered update prompt. See [docs/reports/M7_RELEASE_HARDENING_REPORT.md](reports/M7_RELEASE_HARDENING_REPORT.md) and [docs/reports/M7_1_TO_M7_4_INDEPENDENT_AUDIT_REPORT.md](reports/M7_1_TO_M7_4_INDEPENDENT_AUDIT_REPORT.md).
- **M7.4.1 — Targeted Release Hardening (Complete 2026-12-25, Awaiting Review):** Remediated audit findings **`M-01`** (safe service worker update reload guard across active restore/replay, `recovery_required`, and `metadata_unavailable`, checked synchronously before `SKIP_WAITING` and on `controllerchange`) and **`M-02`** (route-level `RouteErrorBoundary` around all 5 lazy-loaded views with capped manual retries and intact navigation shell). Added 9 new regression tests (`swUpdateSafety.test.tsx` 5/5, `routeErrorBoundary.test.tsx` 4/4). See [docs/reports/M7_4_1_TARGETED_HARDENING_REPORT.md](reports/M7_4_1_TARGETED_HARDENING_REPORT.md).
- **M7.5 — Capacitor Android (Pending — Not Started):** Initialize `android/` workspace, run `bunx cap sync android`, and verify restart persistence, UPI handoff, share sheet, and backup export/import on a physical Android device.
- **M7.6 — Live Deployment & Real-Trip Manual Acceptance (Pending — Not Started):** Deploy to Vercel HTTPS, complete manual browser/multi-tab/PWA update checks and real-trip acceptance test, and sign off `docs/RELEASE_CHECKLIST.md`.
- **Acceptance Criteria:**
  - All automated checks (`lint`, `typecheck:tests`, `test` 23/23, `test:integrity` 21/21, `build`) pass. *(Met)*
  - All critical workflows verified on live Web and physical Android device. *(Pending)*
  - Cross-device backup/restore verified. *(Pending)*
  - Zero critical financial or data-loss defects.
  - `docs/RELEASE_CHECKLIST.md` signed off. *(Pending)*

---

## M8 — Future Enhancements *(Not MVP — Owner Approval Required)*
Cloud backup, cross-device sync, manager auth, multi-manager trips, friend accounts/views, push notifications, live payment provider integration, percentage/weighted/preset splits, multi-currency FX, receipt attachments, recurring expenses, automatic backup merging, native SQLite migration evaluation.

---

## Post-M7 Upgrade Program (SplitCircle Stages 1–5)

Previous M0–M8 milestone history and acceptance records above are preserved unchanged.

- **Stage 1 & Stage 1.1 — Back Navigation, Unsaved-Form Protection & Navigation Hardening:** **ACCEPTED and CLOSED.** See [stage-1-acceptance.md](reports/upgrades/stage-1-acceptance.md).
- **Stage 2 — Expense Calculator:** **ACCEPTED and CLOSED (`2026-12-30`).** See [stage-2-acceptance.md](reports/upgrades/stage-2-acceptance.md).
- **Stage 3 — Dexie v3 & Cash Pool Domain Engine (Revision 3.1):** **ACCEPTED — CLOSED (`2026-12-30`).** D1 Option C Backup/Recovery compatibility limitations remain documented and accepted as interim boundaries. See [stage-3-acceptance.md](reports/upgrades/stage-3-acceptance.md), [stage-3-owner-decisions.md](reports/upgrades/stage-3-owner-decisions.md), [stage-3-implementation-report.md](reports/upgrades/stage-3-implementation-report.md), and [stage-3-test-report.md](reports/upgrades/stage-3-test-report.md).
- **Stage 4 — Backup v3 & Recovery Compatibility:** **ACCEPTED — FORMALLY CLOSED (`2027-01-01`).** Audit verdict: `CONDITIONAL PASS`; findings `F-1`–`F-6` preserved with explicit dispositions (physical-device QA `F-6` deferred to release readiness). See [stage-4-acceptance.md](reports/upgrades/stage-4-acceptance.md), [stage-4-implementation-report.md](reports/upgrades/stage-4-implementation-report.md), and [stage-4-audit-report.md](reports/upgrades/stage-4-audit-report.md).
- **Stage 5 — Cash Pool & Payment Mode UI:** **DESIGN APPROVED BY OWNER — IMPLEMENTATION NOT STARTED.** See [stage-5-design-report.md](reports/upgrades/stage-5-design-report.md) and [stage-5-design-review-checklist.md](reports/upgrades/stage-5-design-review-checklist.md).
- **Production release & deployment:** **NOT AUTHORIZED** (physical-device Android PWA/browser QA `F-6` remains deferred to release readiness).


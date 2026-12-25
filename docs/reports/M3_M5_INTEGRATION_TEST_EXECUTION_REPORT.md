# Smart Split Bills — M3–M5 Integration Test Infrastructure & Execution Report

**Date:** 2026-12-24  
**Scope:** Test infrastructure setup using Bun exclusively and execution of all 21 M3–M5 integration tests. Zero financial business logic, Dexie schema, M3–M5 functionality, or Android workspace changes.  
**M6 Status:** Not started.

---

## 1. Dependencies & Exact Installed Versions

Installed via Bun (`bun add -d`) with zero downgrades to Vite (`^8.3.0`), React (`^19.0.1`), TypeScript (`^7.0.2`), Dexie (`^4.4.7`), or any existing dependency. Only `bun.lock` exists — no `package-lock.json` or competing lockfile was created.

| Package (devDependency) | Range in `package.json` | Exact Installed Version | Verified Peer Compatibility |
|---|---|---|---|
| `vitest` | `^5.1.2` | `5.1.2` | Compatible with `vite: "^6.4.0 \|\| ^7.0.0 \|\| ^8.0.0"` and `@types/node: "^22.0.0 \|\| >=24.0.0"` |
| `fake-indexeddb` | `^6.2.9` | `6.2.9` | No peer dependencies |
| `jsdom` | `^31.3.0` | `31.3.0` | Optional `@napi-rs/canvas` peer (not required) |
| `@testing-library/jest-dom` | `^8.0.0` | `8.0.0` | Compatible with `vitest: ">=5 <6"`; declares `@testing-library/dom: ">=10 <11"` (not installed — not required by these two integration test files, verified passing at runtime and in `typecheck:tests`) |

**Frozen lockfile verification:** `bun install --frozen-lockfile` → **PASSED** (`Checked 344 installs across 455 packages (no changes) [28.00ms]`).

---

## 2. Package Scripts Added (`package.json`)

All existing scripts (`dev`, `build`, `preview`, `clean`, `lint`) were preserved unchanged. Added:

| Script | Command |
|---|---|
| `typecheck:tests` | `tsc --noEmit -p tsconfig.test.json` |
| `test` | `vitest run` |
| `test:integrity` | `vitest run tests/integration/m3m5IntegrityHardening.test.ts tests/integration/m3m5FinalConsistencyPatch.test.ts` |

---

## 3. Configuration Changes

- **`vitest.config.ts`:** Preserved unchanged (`environment: 'jsdom'`, `globals: true`, `setupFiles: ['./tests/setup.ts']`, `include: ['tests/**/*.test.{ts,tsx}']`, `clearMocks: true`). Confirmed working directly with Vitest `5.1.2`.
- **`tests/setup.ts`:** Preserved unchanged (`import 'fake-indexeddb/auto'; import '@testing-library/jest-dom/vitest';`).
- **`tsconfig.json`:** Preserved unchanged (production TypeScript settings untouched).
- **`tsconfig.test.json` (added):** Extends `./tsconfig.json`, adds `"types": ["vite/client", "vitest/globals", "@testing-library/jest-dom/vitest", "node"]`, and includes `vitest.config.ts`, `tests/setup.ts`, and `tests/integration/**/*.test.ts`.
  *(Note: `tests/unit/*.test.tsx` files are not included in `tsconfig.test.json` because `@testing-library/react` is outside this task's scope.)*
- **Test cleanup hardening:** Added `createdDbs: SmartSplitBillsDB[]` tracking in both `tests/integration/m3m5IntegrityHardening.test.ts` and `tests/integration/m3m5FinalConsistencyPatch.test.ts` so `afterEach` always calls `db.close()` on any still-open disposable database before calling `Dexie.delete(name)`, even if an assertion throws mid-test. Zero test intent or assertions changed.

---

## 4. Results of All 21 Integration Tests

**Command:** `bun run test:integrity -- --reporter=verbose`  
**Runner:** Vitest `v5.1.2`  
**Summary:** **2 passed (2 test files) | 21 passed (21 tests) | 0 failed | 0 skipped | Duration: 3.53s**

### `tests/integration/m3m5IntegrityHardening.test.ts` (12/12 PASSED)

| # | Test | Result | Time |
|---|---|---|---|
| 1 | `DEF-1 > 1. rejects changing currency on a trip with an active expense` | **PASSED** | 42 ms |
| 2 | `DEF-1 > 2. rejects changing currency on a trip with only a soft-deleted expense` | **PASSED** | 12 ms |
| 3 | `DEF-1 > 3. rejects changing currency on a trip with a settlement (active or soft-deleted)` | **PASSED** | 22 ms |
| 4 | `DEF-1 > 4. allows changing currency on an empty trip` | **PASSED** | 9 ms |
| 5 | `DEF-1 > 5. allows editing other trip fields when currency is locked` | **PASSED** | 14 ms |
| 6 | `DEF-2 > 6. invalid currency expense does not increase activeExpenseCount or distort averageExpenseMinor` | **PASSED** | 9 ms |
| 7 | `DEF-2 > 7. invalid settlements do not increase activeSettlementCount` | **PASSED** | 7 ms |
| 8 | `DEF-3 > 8. saveAtomic rejects cross-trip participants` | **PASSED** | 19 ms |
| 9 | `DEF-3 > 9. saveAtomic rejects currency mismatch` | **PASSED** | 10 ms |
| 10 | `DEF-3 > 10. saveAtomic rejects invalid dates and amounts exceeding approved limits` | **PASSED** | 11 ms |
| 11 | `DEF-3 > 11. save rejects archived friends for new settlements while preserving existing historical edits` | **PASSED** | 11 ms |
| 12 | `DEF-3 > 12. transaction rollback preserves prior expense and participant data after an invalid saveAtomic` | **PASSED** | 9 ms |

### `tests/integration/m3m5FinalConsistencyPatch.test.ts` (9/9 PASSED)

| # | Test | Result | Time |
|---|---|---|---|
| 1 | `Finding A > 1. Expense create rejects an archived trip` | **PASSED** | 46 ms |
| 2 | `Finding A > 2. Settlement create rejects an archived trip` | **PASSED** | 12 ms |
| 3 | `Finding A > 3. saveAtomic rejects a new expense on an archived trip` | **PASSED** | 19 ms |
| 4 | `Finding A > 4. save rejects a new settlement on an archived trip` | **PASSED** | 10 ms |
| 5 | `Finding A > 5. Existing historical records retain permitted edit/restore behaviour on an archived trip` | **PASSED** | 32 ms |
| 6 | `Finding B > 6. Equal split with two participants and an odd minor-unit total allocates remainder deterministically` | **PASSED** | 11 ms |
| 7 | `Finding B > 7. Equal split ignores caller-supplied uneven shares and persists correct derived shares` | **PASSED** | 8 ms |
| 8 | `Finding B > 8. Custom splits continue to preserve valid caller-supplied shares` | **PASSED** | 18 ms |
| 9 | `Finding B > 9. Invalid equal-split inputs do not partially persist expense or participant records` | **PASSED** | 13 ms |

---

## 5. Individual Failed Tests

**None (0 failures).**

---

## 6. Type-Check Results

| Check | Command | Result |
|---|---|---|
| Application TypeScript check | `bun run lint` (`tsc --noEmit`) | **PASSED** (0 errors) |
| Integration test TypeScript check | `bun run typecheck:tests` (`tsc --noEmit -p tsconfig.test.json`) | **PASSED** (0 errors) |
| ESLint / Prettier | — | **NOT AVAILABLE** (not installed in this environment; not claimed as passed) |

---

## 7. Production Build Results

- **Command:** Vite production build (`compile_applet` / `vite build`)
- **Result:** **PASSED** (`Build succeeded - the applet is compiled`)

---

## 8. Domain Isolation Results

- **Check:** `grep -rnIE "from ['\"](react|dexie|@capacitor|lucide-react|firebase)" src/domain`
- **Result:** **PASSED** (`CLEAN: zero forbidden imports in src/domain`)

---

## 9. GitHub Actions Status

- **Workspace check:** `/app/applet` contained no `.github/` directory. Its parent `/app` contains only runtime folders (`applet/`, `cloudsql/`, `control-plane-api/`).
- **Added:** `.github/workflows/ci.yml` using `actions/checkout@v4`, `oven-sh/setup-bun@v2`, `bun install --frozen-lockfile`, `bun run lint`, `bun run typecheck:tests`, `bun run build`, and `bun run test:integrity`.
- **Important monorepo note:** Because this container holds only the isolated AI Studio Web project (`/app/applet`) and not the full `palaniarul/Smart-bill-split` GitHub repository root, when pushing to the monorepo, place/merge this workflow at the GitHub repository root (with `working-directory: smart-split-bills-web` if the repo root is above `smart-split-bills-web/`). Do not overwrite any existing root CI workflow.

---

## 10. Exact Files Changed

| File | Change |
|---|---|
| `package.json` | Added `vitest`, `fake-indexeddb`, `jsdom`, `@testing-library/jest-dom` to `devDependencies`; added `typecheck:tests`, `test`, and `test:integrity` scripts |
| `bun.lock` | Updated via `bun add -d` and verified via `bun install --frozen-lockfile` |
| `tsconfig.test.json` | Added separate test TypeScript configuration (production `tsconfig.json` unchanged) |
| `.github/workflows/ci.yml` | Added minimal Bun-based CI workflow |
| `tests/integration/m3m5IntegrityHardening.test.ts` | Hardened `afterEach` to close tracked Dexie instances before `Dexie.delete()` |
| `tests/integration/m3m5FinalConsistencyPatch.test.ts` | Hardened `afterEach` to close tracked Dexie instances before `Dexie.delete()` |
| `docs/reports/M3_M5_INTEGRATION_TEST_EXECUTION_REPORT.md` | Added this final report |

**Git status / diff:** **NOT AVAILABLE** — `.git` directory is not present in `/app/applet`, so no `git status`, `git diff`, commit, or push could be performed here.

---

## 11. Schema Version Confirmation

- `src/data/database/schema.ts:15`: `export const CURRENT_SCHEMA_VERSION = 2;`
- Zero schema or migration changes.

---

## 12. M6 Scope Confirmation

- **M6 was NOT started.** No backup/restore implementation, no financial business logic edits, no settlement editing, and no Android workspace changes were made.

---

Task complete. Stopped as requested — awaiting independent review and owner acceptance before starting M6.

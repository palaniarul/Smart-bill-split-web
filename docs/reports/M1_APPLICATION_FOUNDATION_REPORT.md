# M1 Application Foundation Report — Smart Split Bills

---

## 1. Milestone Name and Identifier
**M1 — Application Foundation (Web-First / Option B)**

## 2. Objective
Close M0 formally, record owner-approved baseline policies (`ASSUMP-001`–`ASSUMP-008`), and establish the minimal, reliable, testable Web-first application foundation in `smart-split-bills-web/`—covering React, strict TypeScript, Vite, Tailwind CSS v4, responsive navigation shell, ErrorBoundary & 404 handling, PWA manifest/service worker, Capacitor config, Vercel config, Dexie v1 database schema & additive migration scaffold, pure repository interfaces, Vitest + `fake-indexeddb`, ESLint/Prettier, CI workflow, and local Git initialization—without implementing any M2+ features and without modifying the preserved `/app/applet` Android workspace.

## 3. Approved Scope
- React + strict TypeScript + Vite + Tailwind CSS v4 project setup.
- Responsive `AppShell` navigation (desktop sidebar rail + mobile 6-route bottom navigation), local-only storage disclaimer, live Dexie health diagnostics card, hash routing with 404 Not Found recovery, and `ErrorBoundary`.
- PWA manifest, vector icon placeholder, and minimal production-only app-shell service worker (`public/sw.js`).
- Capacitor configuration (`capacitor.config.ts`, `webDir: 'dist'`) and Vercel config (`vercel.json`).
- Dexie v1 database schema matching `docs/DATABASE_SCHEMA.md`, default category seeding, and additive migration registry.
- Pure repository interfaces isolating domain/app layers from Dexie, plus minimal M1 implementations (`DexieCategoryRepository`, `DexieDatabaseHealthRepository`).
- Pure domain foundation types and basic structural guards only (no split/balance/settlement engines).
- Vitest + `fake-indexeddb` + React Testing Library tests, ESLint (with `src/domain` import isolation), Prettier, and full CI workflow.
- Local Git repository initialization on `main` (no fabricated remote URL, no push claim).
- **Out of scope (confirmed NOT implemented):** Trip CRUD, friend CRUD, expense entry/editing, equal/custom split calculators, balance calculators, settlements, UPI intents, charts, backup export/import UI, cloud sync, or authentication.

## 4. Repository State Before Work
- `/app/applet`: Preserved Android-only Kotlin/Compose template (untouched).
- `/app/applet/smart-split-bills-web/`: Clean 24-file Web-first M0 documentation baseline (no `.git`, no `package.json`, no `src/`, no `android/`).

## 5. Architecture & Folder Structure Implemented (`smart-split-bills-web/`)
```text
smart-split-bills-web/
├── public/
│   ├── icon.svg
│   ├── manifest.webmanifest
│   └── sw.js
├── src/
│   ├── app/
│   │   ├── App.tsx
│   │   ├── AppShell.tsx
│   │   ├── ErrorBoundary.tsx
│   │   └── routes.ts
│   ├── data/
│   │   ├── database/
│   │   │   └── schema.ts
│   │   └── repositories/
│   │       ├── dexieRepositories.ts
│   │       └── interfaces.ts
│   ├── domain/                  # Pure TS — ESLint blocks React/DOM/Dexie/Capacitor
│   │   ├── entities/types.ts
│   │   └── validation/guards.ts
│   ├── styles/index.css
│   ├── main.tsx
│   └── vite-env.d.ts
├── tests/
│   ├── integration/database.test.ts
│   ├── unit/appShell.test.tsx
│   ├── unit/guards.test.ts
│   └── setup.ts
├── .github/workflows/ci.yml
├── .githooks/post-commit
├── .gitignore
├── .prettierignore
├── .prettierrc.json
├── capacitor.config.ts
├── eslint.config.js
├── index.html
├── package.json
├── package-lock.json
├── tsconfig.app.json
├── tsconfig.json
├── tsconfig.node.json
├── vercel.json
├── vite.config.ts
└── vitest.config.ts
```

## 6. Dependencies Introduced & Justification
**Runtime dependencies (5 — minimal):**
- `react` / `react-dom` (`^19.1.0`): UI framework (approved Option B).
- `dexie` (`^4.0.11`): Offline-first IndexedDB database with declarative versioning & transactions.
- `lucide-react` (`^0.511.0`): Lightweight accessible icons for navigation shell.
- `@capacitor/core` (`^7.2.0`): Future Android packaging compatibility.

**Dev dependencies (strictly tooling):**
- `vite`, `@vitejs/plugin-react`, `typescript`, `@types/react`, `@types/react-dom`
- `tailwindcss`, `@tailwindcss/vite` (v4 zero-config integration)
- `@capacitor/cli` (type-checks `capacitor.config.ts` & supports future `cap sync android`)
- `vitest`, `fake-indexeddb`, `@testing-library/react`, `@testing-library/jest-dom`, `jsdom`
- `eslint`, `@eslint/js`, `typescript-eslint`, `eslint-plugin-react-hooks`, `eslint-plugin-react-refresh`, `prettier`

*(Note: Zero charting, routing, auth, cloud, or PWA-plugin bloat added. Service worker is an auditable 40-line `public/sw.js`.)*

## 7. Files Created, Modified, and Deleted
**Created (25 source/config/asset/test/report files + `package-lock.json`):**
- Config: `package.json`, `package-lock.json`, `tsconfig.json`, `tsconfig.app.json`, `tsconfig.node.json`, `vite.config.ts`, `vitest.config.ts`, `eslint.config.js`, `.prettierrc.json`, `.prettierignore`, `capacitor.config.ts`, `vercel.json`, `index.html`.
- Public/PWA: `public/icon.svg`, `public/manifest.webmanifest`, `public/sw.js`.
- Source: `src/vite-env.d.ts`, `src/main.tsx`, `src/styles/index.css`, `src/domain/entities/types.ts`, `src/domain/validation/guards.ts`, `src/data/database/schema.ts`, `src/data/repositories/interfaces.ts`, `src/data/repositories/dexieRepositories.ts`, `src/app/routes.ts`, `src/app/ErrorBoundary.tsx`, `src/app/AppShell.tsx`, `src/app/App.tsx`.
- Tests: `tests/setup.ts`, `tests/unit/guards.test.ts`, `tests/integration/database.test.ts`, `tests/unit/appShell.test.tsx`.
- Report: `docs/reports/M1_APPLICATION_FOUNDATION_REPORT.md`.

**Modified (7 docs/CI inside `smart-split-bills-web/`):**
- `.github/workflows/ci.yml` — Activated Node 22 type-check, ESLint, Prettier, Vitest, and Vite build steps.
- `README.md`, `docs/ROADMAP.md`, `docs/CHANGELOG.md`, `docs/DECISIONS_AND_ASSUMPTIONS.md`, `docs/FINANCIAL_RULES.md`, `docs/DATABASE_SCHEMA.md`.

**Deleted:** None.

**Preserved `/app/applet` Android workspace:** Zero files modified or deleted (verified untouched). All prior M0 reports (`M0_ANDROID_TEMPLATE_BASELINE_REPORT.md`, `M0_DOCUMENTATION_BASELINE_REPORT.md`, `M0_CORRECTION_REVIEW_REPORT.md`) preserved unchanged.

## 8. Database and Migration Design
- `SmartSplitBillsDB` (`smart-split-bills-db`, `CURRENT_SCHEMA_VERSION = 1`).
- 6 object stores matching `docs/DATABASE_SCHEMA.md`: `trips`, `friends`, `categories`, `expenses`, `expenseParticipants` (with unique compound index `&[expenseId+friendId]`), and `settlements`.
- Non-destructive `on('populate')` seeds 8 default categories (`DEFAULT_CATEGORIES`).
- `ensureSeedCategories(db)` adds only missing default IDs without overwriting customized names.
- Additive migration log (`SCHEMA_MIGRATIONS`) plus verified `v1 -> v2` migration test in `fake-indexeddb` preserving existing trip rows.

## 9. Financial Safeguards & Pure Domain Isolation
- `src/domain/` enforces zero React/DOM/Dexie/Capacitor/icon imports via ESLint `no-restricted-imports` (error level).
- Approved policies encoded as constants & foundational guards: `DEFAULT_CURRENCY_CODE = 'INR'`, `DEFAULT_CURRENCY_EXPONENT = 2`, `MIN_AMOUNT_MINOR = 1`, `MAX_AMOUNT_MINOR = 99_999_999_999`, `SettlementStatus = 'RECORDED'`, soft-delete `deletedAt`, optional `paymentHandle`.
- `getTodayLocalDate()` uses local calendar getters (`getFullYear`, `getMonth() + 1`, `getDate`)—never UTC `toISOString().slice(0, 10)`.
- `assertSafeIntegerResult(...)` throws `RangeError` if values exceed `Number.MAX_SAFE_INTEGER`.

## 10. Test Commands and Actual Results
- `npm run format:check` → **PASS** (`All matched files use Prettier code style!`)
- `npm run typecheck` (`tsc -b --noEmit`) → **PASS** (0 errors)
- `npm run lint` (`eslint .`) → **PASS** (0 errors, 0 warnings)
- `npm run test` (`vitest run`) → **3 test files passed (3), 16 tests passed (16), 0 failed, 0 skipped**:
  - `tests/unit/guards.test.ts` — **6 passed** (5ms)
  - `tests/integration/database.test.ts` — **4 passed** (93ms)
  - `tests/unit/appShell.test.tsx` — **6 passed** (393ms)
- `npm run validate:docs` (`python3 scripts/validate-docs-and-schema.py`) → **PASS** (verified post-report in handover output)
- Preserved Android validator (`python3 scripts/validate-docs-and-schema.py` in `/app/applet`) → **PASS** (verified post-report in handover output)

## 11. TypeScript & Production Build Results
- Strict TypeScript (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitReturns`, `noUnusedLocals`, `noUnusedParameters`): **PASS (0 errors)**.
- Vite production build (`npm run build`): **PASS in 3.17s**
  - `dist/index.html` `0.77 kB` (gzip `0.44 kB`)
  - `dist/assets/index-BhkmzIcD.css` `17.06 kB` (gzip `4.28 kB`)
  - `dist/assets/index-CSpwDBKI.js` `563.05 kB` (gzip `169.37 kB`)
  - *Minor non-blocking warning:* Rollup >500 kB chunk notice (`react-dom` + `dexie` + `lucide-react` in single chunk; good candidate for `manualChunks` splitting in M2/M7).

## 12. Git Status, Commit, and Push Status
- Initialized local Git repository inside `smart-split-bills-web/` on branch **`main`**.
- **Commit hash & status:** Recorded directly in the handover report right after committing (never pre-fabricated).
- **Remote / Push:** **NOT pushed (`OD-002`)** — No GitHub remote URL was invented or configured; owner must create/authenticate `smart-split-bills` on GitHub and attach `origin` before pushing.

## 13. Known Limitations & Unresolved Decisions
1. Single JS bundle slightly exceeds Rollup's 500 kB advisory threshold (`563 kB` raw / `169 kB` gzip).
2. `npm install` logged two upstream transitive deprecation warnings (`whatwg-encoding@3.1.1` from jsdom and `eslint@9.39.5` lifecycle notice).
3. `OD-002` (GitHub remote URL + Vercel Git link) and `OD-003` (`SINGLE_TRIP` restore mode before M6) remain open.
4. Capacitor `android/` native project directory is intentionally not generated yet (`npx cap add android` scheduled for Android packaging phase / M7 once verified on host SDK).

## 14. Evidence That No Out-of-Scope Features Were Implemented
- Zero trip creation/editing forms, zero friend management forms, zero expense entry/edit forms, zero split calculators, zero balance calculators, zero settlement forms/UPI links, zero chart libraries, zero backup export/import logic, zero auth/cloud code.
- `AppShell` displays live DB counts (`trips: 0`, `friends: 0`, `expenses: 0`, `settlements: 0`, `categories: 8`) directly from Dexie and marks M2–M6 tabs honestly as *Scheduled for M2–M6*.
- All 6 navigation routes are reachable on both desktop sidebar rail and mobile bottom bar.

## 15. Recommendation
**ACCEPT M1 — READY FOR INDEPENDENT CHATGPT REVIEW.**  
Do **not** start **M2 — Trip and Friend Management** until the owner & ChatGPT review M1 and approve proceeding.

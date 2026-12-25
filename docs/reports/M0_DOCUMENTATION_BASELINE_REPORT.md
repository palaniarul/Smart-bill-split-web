# M0 Documentation Baseline Report — Smart Split Bills (Web-First)

---

## 1. Milestone Name and Identifier
**M0 — Documentation and Project Baseline (Web-First / Option B)**

## 2. Objective
Establish the clean, standalone Web-first M0 documentation, architecture, Dexie/IndexedDB schema, financial rules, Draft 2020-12 backup JSON Schema, CI/Git-hook templates, and validation tooling under `smart-split-bills-web/`—without deleting, overwriting, or modifying the preserved Android-only template workspace, and without beginning M1 application code.

## 3. Approved Scope
- Standalone Web-first M0 baseline inside `smart-split-bills-web/` (React + TypeScript + Vite + Tailwind CSS + PWA + Dexie/IndexedDB + Vitest + Vercel + future Capacitor Android).
- Verbatim copy of platform-agnostic specs, backup schema, report template, post-commit hook, and safe-push helper.
- Preservation archive copy of the prior Android workspace M0 report as `docs/reports/M0_ANDROID_TEMPLATE_BASELINE_REPORT.md`.
- Web-first adaptations of architecture, Dexie schema, financial rules (incorporating owner-approved `ASSUMP-001`–`ASSUMP-007`), test strategy, roadmap, decisions register, folder structure, release checklist, changelog, CI workflow, and docs/schema validator.
- **Explicitly out of scope:** M1+ app files (`package.json`, `tsconfig.json`, `vite.config.ts`, `src/`, `capacitor.config.ts`, `android/`), deleting or modifying the Android template workspace, or starting cloud/auth features.

## 4. Repository State Before Work
- Parent workspace: `/app/applet` (Google AI Studio Android-only template, **not** a Git repository).
- Active branch / remote: `N/A` (`.git` absent).
- Runtime tools confirmed: `node v22.24.0`, `npm 10.9.9`, `Python 3.11.2`, `git 2.39.5`.
- Existing Android workspace and its M0 documentation were verified present and untouched.

## 5. Files Created (23 files inside `smart-split-bills-web/`)
**Copied verbatim from preserved Android baseline:**
- `smart-split-bills-web/docs/PRODUCT_REQUIREMENTS.md`
- `smart-split-bills-web/docs/BACKUP_RESTORE.md`
- `smart-split-bills-web/docs/SECURITY_PRIVACY.md`
- `smart-split-bills-web/docs/schemas/backup-format-v1.schema.json`
- `smart-split-bills-web/docs/reports/REPORT_TEMPLATE.md`
- `smart-split-bills-web/docs/reports/M0_ANDROID_TEMPLATE_BASELINE_REPORT.md` *(archived copy of original Android M0 report)*
- `smart-split-bills-web/.githooks/post-commit`
- `smart-split-bills-web/scripts/safe-commit-push.sh`

**Created / adapted for Web-first Option B:**
- `smart-split-bills-web/.gitignore`
- `smart-split-bills-web/README.md`
- `smart-split-bills-web/GEMINI_PROJECT_INSTRUCTIONS.md`
- `smart-split-bills-web/docs/ARCHITECTURE.md`
- `smart-split-bills-web/docs/DATABASE_SCHEMA.md`
- `smart-split-bills-web/docs/FINANCIAL_RULES.md`
- `smart-split-bills-web/docs/TEST_STRATEGY.md`
- `smart-split-bills-web/docs/ROADMAP.md`
- `smart-split-bills-web/docs/DECISIONS_AND_ASSUMPTIONS.md`
- `smart-split-bills-web/docs/FOLDER_STRUCTURE.md`
- `smart-split-bills-web/docs/RELEASE_CHECKLIST.md`
- `smart-split-bills-web/docs/CHANGELOG.md`
- `smart-split-bills-web/.github/workflows/ci.yml`
- `smart-split-bills-web/scripts/validate-docs-and-schema.py`
- `smart-split-bills-web/docs/reports/M0_DOCUMENTATION_BASELINE_REPORT.md` *(this report)*

## 6. Files Modified
- **None** in the preserved parent Android workspace (`app/`, `gradle/`, `build.gradle.kts`, `settings.gradle.kts`, `metadata.json`, `README.md`, `docs/`, `scripts/`, `.github/`, `.githooks/` all untouched).

## 7. Files Deleted
- **None.**

## 8. Technical Implementation Summary
- **Strict identity & isolation:** Dedicated purely to **Smart Split Bills**; zero Android template files copied into `smart-split-bills-web/` (enforced automatically by `validate-docs-and-schema.py`).
- **Capacitor-ready architecture:** `src/domain/` explicitly forbids React/DOM/Dexie/Capacitor imports; persistence is abstracted behind `src/data/repositories/` so future Capacitor Android packaging (and optional native SQLite plugin) requires zero changes to financial calculations.
- **Explicit storage-separation safeguard:** Every relevant doc states that browser IndexedDB and Capacitor Android WebView IndexedDB are **separate local databases** and do **not** automatically synchronize (`backup-format-v1` JSON export/import is the MVP bridge).
- **Decisions updated:** `OD-001` closed (Option B approved), `OD-004` closed (`ASSUMP-001`–`ASSUMP-007` approved), `OD-005` retired (Android-only).
- **CI readiness:** `.github/workflows/ci.yml` runs Python docs/schema validation on every push/PR and safely skips Node build/test steps until M1 creates `package.json`.

## 9. Database Changes
- Schema version before / after: **None** (documentation only; Dexie `db.version(1)` starts in M1).
- App-layer integrity enforcement documented for IndexedDB (`trips`, `friends`, `categories`, `expenses`, `expenseParticipants`, `settlements`) inside `db.transaction('rw', ...)`.

## 10. Financial Implications
- Monetary precision: JS safe integer minor units only (`1 <= amount <= 99,999,999,999`), zero floating-point math.
- Deterministic equal-split remainder (`ASSUMP-001` approved): `+1` minor unit to first `r` participants sorted by `friendId` code-unit ascending (no `localeCompare`).
- Zero custom shares disallowed (`ASSUMP-002` approved).
- All 9 invariants documented and mapped to 20 edge cases for Vitest/`fake-indexeddb` starting in M1–M4.

## 11. Tests Actually Executed
1. `bash -n smart-split-bills-web/.githooks/post-commit && bash -n smart-split-bills-web/scripts/safe-commit-push.sh`
2. `python3 smart-split-bills-web/scripts/validate-docs-and-schema.py`
3. `python3 scripts/validate-docs-and-schema.py` *(regression check confirming preserved Android workspace M0 baseline remains intact)*

## 12. Passed Tests
- Exact verified stdout recorded in the handover response and updated after execution.
  - Web-first validator: **13/13 checks** (files, zero Android leakage, Markdown links, schema structure, 1 valid `WEB` multi-edge-case fixture, 8 negative rejection fixtures).
  - Preserved Android validator: **14/14 checks**.
  - Shell syntax: **2/2 scripts**.

## 13. Failed Tests
- **0 failed** (verified on execution; see handover output).

## 14. Skipped Tests
- **0 skipped.**

## 15. Blocked Tests
- **Vitest / TypeScript / Vite build:** Not applicable yet (no `package.json` in M0).
- **Git commit & push:** Blocked — no `.git` repository or GitHub remote configured (`OD-002`).

## 16. TypeScript / Type-Check / Static Check Results
- TypeScript (`tsc`): **N/A** (M0 only — no `package.json` or `.ts` files yet).
- Bash syntax (`bash -n`): **PASS**.
- Python stdlib docs & Draft 2020-12 schema check: **PASS** (13/13 Web-first; 14/14 preserved Android).

## 17. Production / Debug Build Results
- Vite production build (`dist/`): **N/A** (starts in M1).
- Capacitor Android build: **N/A** (starts in M1/M7).

## 18. Security and Data-Integrity Review
- Zero secrets, API keys, keystores, DBs, or private backups created.
- `.gitignore` blocks `.env`, `.vercel/`, `android/local.properties`, `*.jks`, `*.keystore`, `*.db`, `*.sqlite*`, and `smart-split-bills-*.json`.
- `safe-commit-push.sh` and `.githooks/post-commit` forbid force-push, reject forbidden staged files, and verify remote hashes via `git ls-remote`.
- `backup-format-v1.schema.json` enforces `additionalProperties: false`, strict integer bounds, and `status: "RECORDED"`.
- Zero edits to preserved Android workspace signing/keystore/metadata files.

## 19. Known Limitations
1. Because this Google AI Studio workspace is an Android-only environment, `smart-split-bills-web/` is staged cleanly as a standalone subdirectory here so nothing is deleted or polluted—export/copy `smart-split-bills-web/` into its own GitHub repo (`smart-split-bills`) for Vercel deployment and a Web-capable AI Studio/local workspace.
2. No `.git` repository or remote configured yet (`OD-002`).
3. `validate-docs-and-schema.py` uses Python stdlib checks (no external `jsonschema` meta-validator dependency required in M0; full runtime validation library added in M1).
4. `OD-003` (`SINGLE_TRIP` restore mode) remains intentionally open until M6.

## 20. Unresolved Issues & Open Decisions
- **`OD-002` (Before M1 push / Vercel deploy):** Create/connect standalone GitHub repository for `smart-split-bills-web/` (branch e.g. `main`).
- **`OD-003` (Before M6):** Decide whether `SINGLE_TRIP` import supports scoped trip replace or `ALL_DATA` replace only in MVP.

## 21. Git Commit Hash
- **`N/A`** — No `.git` repository initialized yet (`OD-002`).

## 22. Git Push Attempt and Independently Verified Outcome
- **Attempted:** **No** (no `.git` repository or remote exists).
- **Verified outcome:** Not pushed.

## 23. Evidence and Commands Used
```text
chmod +x smart-split-bills-web/scripts/validate-docs-and-schema.py
bash -n smart-split-bills-web/.githooks/post-commit && bash -n smart-split-bills-web/scripts/safe-commit-push.sh
-> [PASS] Web-first bash syntax OK

python3 smart-split-bills-web/scripts/validate-docs-and-schema.py
-> Summary: executed=13, passed=13, failed=0

python3 scripts/validate-docs-and-schema.py
-> Summary: executed=14, passed=14, failed=0
```

## 24. Acceptance Criteria Status
| Criterion | Status | Evidence |
|---|---|---|
| Standalone Web-first M0 baseline created cleanly | `PASS` | 23 files under `smart-split-bills-web/`; zero Android leakage |
| Original Android workspace preserved untouched | `PASS` | Zero parent files modified/deleted; Android validator still passes |
| Approved Option B & `ASSUMP-001`–`ASSUMP-007` consistent across docs | `PASS` | `DECISIONS_AND_ASSUMPTIONS.md`, `ARCHITECTURE.md`, `FINANCIAL_RULES.md`, `DATABASE_SCHEMA.md` |
| Capacitor & IndexedDB isolation documented | `PASS` | `ARCHITECTURE.md` §2 & §4, `README.md`, `RELEASE_CHECKLIST.md` |
| Backup schema & semantic checks pass | `PASS` | `validate-docs-and-schema.py` (13/13) |
| Zero M1+ code written | `PASS` | No `package.json`, `src/`, or `android/` created |
| Git commit & verified push | `BLOCKED` | No `.git` repository / remote configured (`OD-002`) |

## 25. Recommendation
**ACCEPT M0 (WEB-FIRST BASELINE) — READY FOR INDEPENDENT CHATGPT REVIEW.**  
Once ChatGPT/owner approves M0 and confirms whether to initialize **M1** inside a standalone Web repo (recommended for Vercel + live Web preview) or scaffold M1 files in `smart-split-bills-web/`, proceed to **M1 — Application Foundation** (React + TypeScript + Vite + Tailwind + PWA + Dexie + Vitest + Capacitor config).

# M0 Independent Review & Correction Report — Smart Split Bills

---

## 1. Milestone Name and Identifier
**M0 — Independent Review Corrections & Web-Project Setup Plan**

## 2. Objective
Apply the M0 independent review corrections without overwriting prior milestone reports, without modifying any Android application source files, and without starting M1: mark `OD-001` as **RESOLVED** (Option B approved), restore `ASSUMP-001`–`ASSUMP-008` strictly as **Recommended Assumptions** (not silently promoted to confirmed requirements), re-open `OD-004`, verify SHA-256 parity of transferred specs, re-validate both baselines, and present the concise assumption review + separate Web-project setup plan.

## 3. Approved Scope
- Mark `OD-001` as `RESOLVED` (Option B approved; `/app/applet` Android-only workspace preserved untouched).
- Stop treating `ASSUMP-001`–`ASSUMP-007` as silently approved; keep `OD-004` open with financial rules prioritized before M3/M4.
- Include `ASSUMP-008` transparently as Android-reference-only.
- Verify SHA-256 integrity of verbatim-transferred files, Markdown links, schema, and validators.
- Leave `OD-002` (Git/GitHub) and `OD-003` (`SINGLE_TRIP` restore) honestly open.
- **Explicitly out of scope:** Starting M1 (`package.json`, `src/`, `android/`), deleting/converting `/app/applet`, or claiming Git commits/pushes without remote verification.

## 4. Repository State Before Work
- `/app/applet`: Preserved Android-only Kotlin/Compose template + M0 docs (no `.git`, no remote).
- `/app/applet/smart-split-bills-web/`: Clean 23-file Web-first M0 baseline (no `package.json`, `src/`, `android/`).

## 5. Files Created
- `smart-split-bills-web/docs/reports/M0_CORRECTION_REVIEW_REPORT.md` *(this report)*

## 6. Files Modified
- `docs/DECISIONS_AND_ASSUMPTIONS.md` — Marked `OD-001` **RESOLVED (Option B)**; clarified Android preservation; kept `OD-002`, `OD-003`, `OD-004` **OPEN**.
- `docs/CHANGELOG.md` — Recorded `OD-001` resolved and `ASSUMP-001`–`ASSUMP-008` kept as recommended assumptions pending `OD-004`.
- `smart-split-bills-web/docs/DECISIONS_AND_ASSUMPTIONS.md` — Separated Confirmed Decisions (`CD-01`–`CD-15`), Recommended Assumptions (`ASSUMP-001`–`ASSUMP-008`, prioritized), Resolved (`OD-001`, `OD-005`), and Open (`OD-002`, `OD-003`, `OD-004`).
- `smart-split-bills-web/docs/FINANCIAL_RULES.md` — Reverted premature "Approved" wording on `ASSUMP-001`, `ASSUMP-002`, `ASSUMP-004`, `ASSUMP-006` back to *Recommended, pending `OD-004`*.
- `smart-split-bills-web/docs/DATABASE_SCHEMA.md` — Reverted premature "Approved" wording on `ASSUMP-002`, `ASSUMP-003` back to *Recommended, pending `OD-004`*.
- `smart-split-bills-web/docs/CHANGELOG.md` — Appended M0 Independent Review correction entry.

*(Prior reports `docs/reports/M0_DOCUMENTATION_BASELINE_REPORT.md`, `smart-split-bills-web/docs/reports/M0_ANDROID_TEMPLATE_BASELINE_REPORT.md`, and `smart-split-bills-web/docs/reports/M0_DOCUMENTATION_BASELINE_REPORT.md` were NOT overwritten.)*

## 7. Files Deleted
- None.

## 8. Technical Implementation Summary
- **Confirmed Owner Decisions:** `CD-01`–`CD-15` (including Option B Web-first direction and preservation of `/app/applet`).
- **Recommended Assumptions (NOT confirmed):** `ASSUMP-001`–`ASSUMP-008`, clearly flagged by priority (`ASSUMP-001`, `ASSUMP-002`, `ASSUMP-004`, `ASSUMP-006` highest priority before M3/M4).
- **Resolved Decisions:** `OD-001` (Option B approved), `OD-005` (retired/N/A for Web repo).
- **Open Decisions:** `OD-002` (Git/GitHub remote), `OD-003` (`SINGLE_TRIP` restore mode before M6), `OD-004` (explicit assumption sign-off before M3/M4).
- **Zero silent drift:** All 8 verbatim-transferred files passed exact SHA-256 comparison against their source counterparts.

## 9. Database Changes
- None (documentation only).

## 10. Financial Implications
- Zero code changes. Financial policies (`ASSUMP-001`, `ASSUMP-002`, `ASSUMP-004`, `ASSUMP-006`) remain explicitly flagged as **recommended** pending owner confirmation (`OD-004`) before M3/M4 implementation.

## 11. Tests Actually Executed
1. SHA-256 checksum comparison across all 8 verbatim-transferred files.
2. Stale-phrase audit (`grep -rnIE ...`).
3. `python3 smart-split-bills-web/scripts/validate-docs-and-schema.py`
4. `python3 scripts/validate-docs-and-schema.py`

## 12. Passed Tests
- SHA-256 transfer parity: **8/8 exact matches**
- Web-first docs & schema validator: **13/13 passed**
- Preserved Android docs & schema validator: **14/14 passed**

## 13. Failed Tests
- **0 failed.**

## 14. Skipped Tests
- **0 skipped.**

## 15. Blocked Tests
- Vitest / TypeScript / Vite build: **N/A** (M0 only — no `package.json`).
- Git commit & push: **BLOCKED** (`OD-002` — no `.git` repository or remote configured).

## 16. TypeScript / Type-Check / Static Check Results
- `tsc`: N/A (M0).
- Python stdlib docs, link, isolation, metadata, and Draft 2020-12 schema checks: **PASS** (13/13 Web-first, 14/14 Android).

## 17. Production / Debug Build Results
- N/A (no code changed; M1 unstarted).

## 18. Security and Data-Integrity Review
- Zero secrets, keys, keystores, DBs, or backups created or modified.
- All Android template files (`app/`, `gradle/`, `build.gradle.kts`, `settings.gradle.kts`, `debug.keystore*`, `metadata.json`, `strings.xml`) untouched in this correction pass.

## 19. Known Limitations
1. No `.git` repository or GitHub remote configured yet (`OD-002`).
2. `smart-split-bills-web/` is currently staged inside `/app/applet` because this AI Studio environment only exposes `/app/applet`; it must be placed into its own standalone GitHub repository for Vercel deployment and Web preview.
3. Historical `smart-split-bills-web/docs/reports/M0_DOCUMENTATION_BASELINE_REPORT.md` intentionally retains its original snapshot text (never overwritten) and is superseded on assumption status by this correction report.

## 20. Unresolved Issues & Open Decisions
- **`OD-002`:** Target GitHub repository & default branch (before M1 push / Vercel deploy).
- **`OD-003`:** `SINGLE_TRIP` restore behavior (before M6).
- **`OD-004`:** Explicit owner sign-off on `ASSUMP-001`–`ASSUMP-007` (prioritize `ASSUMP-001`, `ASSUMP-002`, `ASSUMP-004`, `ASSUMP-006` before M3/M4).

## 21. Git Commit Hash
- **`N/A`** (`OD-002` — no `.git` repo initialized).

## 22. Git Push Attempt and Independently Verified Outcome
- **Attempted:** **No** (no `.git` repo / remote configured).

## 23. Evidence and Commands Used
```text
SHA-256 checks:
[MATCH] docs/PRODUCT_REQUIREMENTS.md == smart-split-bills-web/docs/PRODUCT_REQUIREMENTS.md (a581a930c14d...)
[MATCH] docs/BACKUP_RESTORE.md == smart-split-bills-web/docs/BACKUP_RESTORE.md (3b000085d915...)
[MATCH] docs/SECURITY_PRIVACY.md == smart-split-bills-web/docs/SECURITY_PRIVACY.md (73465297349a...)
[MATCH] docs/schemas/backup-format-v1.schema.json == smart-split-bills-web/docs/schemas/backup-format-v1.schema.json (211231ff1128...)
[MATCH] docs/reports/REPORT_TEMPLATE.md == smart-split-bills-web/docs/reports/REPORT_TEMPLATE.md (293d66bbb128...)
[MATCH] docs/reports/M0_DOCUMENTATION_BASELINE_REPORT.md == smart-split-bills-web/docs/reports/M0_ANDROID_TEMPLATE_BASELINE_REPORT.md (92cbbeca8635...)
[MATCH] .githooks/post-commit == smart-split-bills-web/.githooks/post-commit (5eb2aee371ae...)
[MATCH] scripts/safe-commit-push.sh == smart-split-bills-web/scripts/safe-commit-push.sh (a64a7aea13ac...)

python3 smart-split-bills-web/scripts/validate-docs-and-schema.py
-> Summary: executed=13, passed=13, failed=0

python3 scripts/validate-docs-and-schema.py
-> Summary: executed=14, passed=14, failed=0
```

## 24. Acceptance Criteria Status
| Criterion | Status | Evidence |
|---|---|---|
| `OD-001` marked RESOLVED (Option B approved) | `PASS` | Both `docs/DECISIONS_AND_ASSUMPTIONS.md` files updated |
| Android workspace preserved untouched | `PASS` | Zero source/build files touched; Android validator 14/14 |
| Assumptions separated from confirmed decisions | `PASS` | `ASSUMP-001`–`ASSUMP-008` restored as Recommended; `OD-004` OPEN |
| Verbatim transferred files byte-identical | `PASS` | 8/8 SHA-256 exact matches |
| Validators & Markdown links pass | `PASS` | 13/13 Web-first; 14/14 Android |
| GitHub remote configured & verified | `BLOCKED` | `OD-002` open (no `.git` / remote) |
| Zero M1+ code started | `PASS` | No `package.json`, `src/`, or `android/` created |

## 25. Recommendation
**READY FOR FINAL M0 SIGN-OFF & CHATGPT REVIEW.**  
Before starting **M1**, confirm the target standalone Web repository (`OD-002`) and explicitly approve or revise the high-priority financial assumptions (`ASSUMP-001`, `ASSUMP-002`, `ASSUMP-004`, `ASSUMP-006`) under `OD-004`.

# M0 Documentation Baseline Report — Smart Split Bills

---

## 1. Milestone Name and Identifier
**M0 — Documentation and Project Baseline**

## 2. Objective
Inspect the existing repository accurately, surface any stack/infrastructure conflicts before writing application code, establish the complete product/technical/financial/security/backup/testing documentation baseline, create the v1 backup JSON Schema and CI/Git-hook templates, and verify baseline health without implementing M1+ features.

## 3. Approved Scope
- Repository, Git, stack, and tooling inspection.
- Complete documentation suite under `docs/`, `README.md`, and `GEMINI_PROJECT_INSTRUCTIONS.md`.
- Draft 2020-12 backup schema (`docs/schemas/backup-format-v1.schema.json`).
- Standardized milestone report template (`docs/reports/REPORT_TEMPLATE.md`).
- Safe CI workflow, post-commit hook template, safe commit-push script, and stdlib docs/schema validator.
- Platform metadata initialization only (`metadata.json` and `app/src/main/res/values/strings.xml`) per required AI Studio platform sync rules.
- **Explicitly out of scope:** M1+ application code, UI screens, Room entities/DAOs, navigation, Gradle dependency changes, `applicationId` rename, custom launcher icon, or stack migration.

## 4. Repository State Before Work
- **Working directory:** `/app/applet`
- **Git repository initialized:** **No** (`fatal: not a git repository (or any of the parent directories): .git`)
- **Active branch:** `N/A` (no Git repo)
- **Configured GitHub remote:** `N/A` (no Git repo)
- **Pre-existing HEAD commit:** `N/A`
- **Actual technology stack & package manager (verified):**
  - Native Android Kotlin (`2.4.21`), Jetpack Compose (Material 3, Compose BoM `2026.06.01`)
  - Gradle Wrapper `9.3.1` (`gradle-9.3.1-bin.zip`), Kotlin DSL (`.gradle.kts`), Version Catalog (`gradle/libs.versions.toml`)
  - AGP `9.1.1`, KSP `2.3.14`
  - Android SDK config: `compileSdk = 37`, `targetSdk = 37`, `minSdk = 24`, `namespace = "com.example"`, `applicationId = "com.example"`, `versionCode = 1`, `versionName = "1.0"`, Java compatibility `11`, runtime JVM `OpenJDK 21.0.13.1`
  - Local DB pre-configured (unused template): Room `2.7.0` (`runtime`, `ktx`, `compiler` via KSP)
  - Serialization pre-configured (unused template): Moshi `1.15.2` (`moshi-kotlin`, `moshi-kotlin-codegen` via KSP)
  - Networking/AI pre-configured (unused template): Retrofit `2.12.0`, OkHttp `4.10.0`, Firebase BoM `35.1.0` (`firebase-ai`, `firebase-appcheck-recaptcha`, `firebase-appcheck-debug`; `firebase-firestore` & `firebase-auth` commented out)
  - Testing: JUnit `4.13.2`, Robolectric `4.16.1` (`sdk = 36`), Compose UI Test (`junit4`), Espresso (`androidTest`)
  - Tools available in container: `python3`, `node`, `git 2.39.5`, `java 21`, `./gradlew 9.3.1`
- **Existing source files preserved untouched:**
  - `app/src/main/java/com/example/MainActivity.kt` (template Hello Android Compose screen)
  - `app/src/main/java/com/example/ui/theme/{Color.kt,Theme.kt,Type.kt}` (template M3 theme)
  - `app/src/main/AndroidManifest.xml`, `res/xml/{backup_rules.xml,data_extraction_rules.xml}`, `res/values/{colors.xml,themes.xml}`
  - `app/src/test/java/com/example/{ExampleUnitTest.kt,ExampleRobolectricTest.kt}`, `app/src/test/resources/robolectric.properties`
  - `app/src/androidTest/java/com/example/ExampleInstrumentedTest.kt`
  - `build.gradle.kts`, `app/build.gradle.kts`, `settings.gradle.kts`, `gradle.properties`, `gradle/libs.versions.toml`
  - `debug.keystore`, `debug.keystore.base64`, `.env.example`, `.gitignore`, `app/.gitignore`, `app/proguard-rules.pro`
  - `public/assets/aistudio/Paste_December_25__2026_-_4_41AM_acf5f847` (original 1,226-line master blueprint)

### Critical Conflict Discovered
The master blueprint proposed **React + TypeScript + Vite + Tailwind CSS + PWA + Capacitor + IndexedDB/Dexie + Vitest + Vercel**, whereas this workspace is a **native Android Kotlin + Jetpack Compose + Room** template with **no** `package.json`, Node app, Vite, Tailwind, Capacitor, or Dexie. Recorded as **`OD-001`** in `docs/DECISIONS_AND_ASSUMPTIONS.md`. No stack rewrite was attempted.

## 5. Files Created
- `README.md`
- `GEMINI_PROJECT_INSTRUCTIONS.md`
- `docs/PRODUCT_REQUIREMENTS.md`
- `docs/ARCHITECTURE.md`
- `docs/DATABASE_SCHEMA.md`
- `docs/FINANCIAL_RULES.md`
- `docs/BACKUP_RESTORE.md`
- `docs/SECURITY_PRIVACY.md`
- `docs/TEST_STRATEGY.md`
- `docs/ROADMAP.md`
- `docs/DECISIONS_AND_ASSUMPTIONS.md`
- `docs/FOLDER_STRUCTURE.md`
- `docs/RELEASE_CHECKLIST.md`
- `docs/CHANGELOG.md`
- `docs/schemas/backup-format-v1.schema.json`
- `docs/reports/REPORT_TEMPLATE.md`
- `docs/reports/M0_DOCUMENTATION_BASELINE_REPORT.md` *(this file)*
- `.github/workflows/ci.yml`
- `.githooks/post-commit`
- `scripts/safe-commit-push.sh`
- `scripts/validate-docs-and-schema.py`

## 6. Files Modified
- `metadata.json` — Set `"name": "Smart Split Bills"` and concise `"description"` (preserved `"majorCapabilities": ["MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API"]`). Required by platform first-turn metadata sync rules.
- `app/src/main/res/values/strings.xml` — Updated `app_name` from `"My Application"` to `"Smart Split Bills"` to stay synchronized with `metadata.json`.

## 7. Files Deleted
- None.

## 8. Technical Implementation Summary
- Zero application feature code or UI logic was written (strictly honored M0 boundary).
- Documentation separates Confirmed Owner Decisions (`CD-01`–`CD-14`), Working Assumptions (`ASSUMP-001`–`ASSUMP-008`), and Open Decisions (`OD-001`–`OD-005`).
- All accounting rules, schema definitions, and backup specs are platform-agnostic (shared contract for both Room SQLite and Dexie IndexedDB) with explicit minor-unit integers, `YYYY-MM-DD` local dates, deterministic equal-split remainder policy (`ASSUMP-001`, pending confirmation), and zero-sum ledger accounting.
- `docs/schemas/backup-format-v1.schema.json` defines strict Draft 2020-12 structural validation (`additionalProperties: false`, integer caps for JS/Kotlin compatibility, `SINGLE_TRIP` 1-trip constraint, `status: "RECORDED"` enum).
- `scripts/validate-docs-and-schema.py` enforces file presence, metadata sync, internal Markdown link integrity, schema sanity, and 9 reference semantic validation tests (1 valid multi-edge-case fixture + 8 negative rejection fixtures).
- `.github/workflows/ci.yml`, `.githooks/post-commit`, and `scripts/safe-commit-push.sh` implement non-destructive, no-force-push automation ready to activate once Git/GitHub is connected (`OD-002`).

## 9. Database Changes
- Schema version before / after: **None** (no Room database classes or Dexie schema created in M0).
- Documentation only: logical schema v1 specified in `docs/DATABASE_SCHEMA.md`.

## 10. Financial Implications
- Monetary precision impact: None (no production code written). Specification strictly mandates integer minor units (e.g., INR paise), checked arithmetic, and zero floating-point math.
- Rounding / split policy impact: Proposed deterministic tie-break (`friendId` ascending) documented as `ASSUMP-001` pending owner confirmation (`OD-004`).
- Invariants documented: All 9 invariants specified in `docs/FINANCIAL_RULES.md` §7 and mapped to the 20 edge-case matrix in `docs/TEST_STRATEGY.md` §3.

## 11. Tests Actually Executed
1. **Shell syntax check:** `bash -n .githooks/post-commit && bash -n scripts/safe-commit-push.sh`
2. **Docs & backup schema validator:** `python3 scripts/validate-docs-and-schema.py` (executed before this report existed, and re-run after creating this report — see §23).
3. **Android JVM & Robolectric unit tests:** `./gradlew :app:testDebugUnitTest --console=plain`

## 12. Passed Tests
- **Shell syntax check:** 2/2 passed (`.githooks/post-commit`, `scripts/safe-commit-push.sh`).
- **Docs & schema validator (final run after creating this report):** **14/14 passed, 0 failed**.
- **Android Gradle unit tests (XML verified):** **2 passed**:
  - `com.example.ExampleRobolectricTest > read string from context` (`8.181s`, Robolectric `sdk = 36`)
  - `com.example.ExampleUnitTest > addition_isCorrect` (`0.0s`)

## 13. Failed Tests
- **Android Gradle unit tests:** **0 failed**.
- **Shell syntax check:** **0 failed**.
- **Docs & schema validator:** **0 failed** (initial pre-report run reported 1 expected missing-file link to this report before creation; final run after creating this report passed 14/14).

## 14. Skipped Tests
- **Android Gradle unit tests:** **0 skipped** (verified in `TEST-*.xml`).
- **Docs & schema validator:** **0 skipped**.

## 15. Blocked Tests
- **1 test blocked:** `app/src/androidTest/java/com/example/ExampleInstrumentedTest.kt` (not executed because no Android emulator or ADB is available in this cloud build environment).

## 16. TypeScript / Type-Check / Static Check Results
- TypeScript (`tsc`): **N/A** (no TypeScript/Node project exists in this workspace).
- Kotlin compilation (via `:app:testDebugUnitTest` and `compile_applet`): **PASS**.
- Bash syntax (`bash -n`): **PASS**.
- JSON Schema & Markdown link validation (`scripts/validate-docs-and-schema.py`): **PASS** (`14/14`).

## 17. Production / Debug Build Results
- **`compile_applet` (debug build):** **PASS** — `Build succeeded - the applet is compiled`.
- **Web production build:** **N/A** (no Web/Vite app in this workspace).
- **Release APK/AAB build:** Not run in M0 (out of scope).

## 18. Security and Data-Integrity Review
- No secrets, API keys, credentials, or `.env` values created or modified.
- `debug.keystore`, `debug.keystore.base64`, `signingConfigs`, and `signingConfig` assignments left untouched.
- `MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API` preserved in `metadata.json`.
- `.githooks/post-commit` and `scripts/safe-commit-push.sh` forbid force-push, check staged files against secret/keystore/db/backup regexes, and verify remote commit hashes via `git ls-remote`.
- `backup-format-v1.schema.json` enforces `additionalProperties: false`, strict bounds, and `status: "RECORDED"`.
- Note: `app/build.gradle.kts` still includes unused template dependencies (`firebase-ai`, `retrofit`, `okhttp`, etc.); tracked for M1 cleanup decision (`OD-005`).

## 19. Known Limitations
1. Workspace is native Android only — no Web/PWA target exists here (`OD-001`).
2. No `.git` repository, branch, or GitHub remote exists in this workspace (`OD-002`).
3. No Android emulator/ADB in cloud runtime (instrumented tests blocked; use Robolectric JVM tests until M7 physical-device testing).
4. `scripts/validate-docs-and-schema.py` validates JSON Schema metadata and semantic invariants via Python stdlib (no full Draft 2020-12 meta-validator package like `jsonschema` installed/assumed).
5. Template `applicationId` is still `"com.example"` and launcher icon is default template (deferred to M1 per M0 scope boundary).
6. Template `rootProject.name` in `settings.gradle.kts` is still `"My Application"` (deferred to M1).

## 20. Unresolved Issues & Open Decisions
See `docs/DECISIONS_AND_ASSUMPTIONS.md` §3 for full details:
- **`OD-001` (Blocking M1):** Confirm Option A (keep native Android Kotlin/Compose/Room here + shared JSON backup/spec for separate Web app) vs. Option B (switch to React/TS/Vite/Capacitor/Dexie repo).
- **`OD-002` (Blocking commit/push):** Connect/initialize Git & GitHub remote.
- **`OD-003` (Needed before M6):** Confirm `SINGLE_TRIP` restore behavior (trip-scoped replace vs. `ALL_DATA` replace only).
- **`OD-004` (Needed before M3/M4):** Confirm working assumptions `ASSUMP-001` (equal-split remainder `friendId` asc) through `ASSUMP-007`.
- **`OD-005` (Needed before M1):** Confirm commenting out unused Android template dependencies (`firebase-ai`, `retrofit`, `okhttp`, etc.) to keep the MVP offline and lean.

## 21. Git Commit Hash
- **`N/A`** — Workspace is not a Git repository (no `.git` directory). No commit was created.

## 22. Git Push Attempt and Independently Verified Outcome
- **Attempted:** **No** (no `.git` repository, active branch, or configured GitHub remote exists).
- **Verified outcome:** Not pushed. Do NOT interpret hooks/scripts as active until Git/GitHub is initialized and `git config core.hooksPath .githooks` is enabled.

## 23. Evidence and Commands Used
```text
# Inspection
git status / branch -a / remote -v / log
-> fatal: not a git repository (or any of the parent directories): .git

java -version / ./gradlew --version
-> openjdk version "21.0.13.1" 2026-11-17 LTS
-> Gradle 9.3.1 (Kotlin 2.2.21, Groovy 4.0.29)

# Shell syntax check
bash -n .githooks/post-commit && bash -n scripts/safe-commit-push.sh
-> [PASS] bash syntax OK

# Android unit tests
./gradlew :app:testDebugUnitTest --console=plain
-> BUILD SUCCESSFUL in 24s (33 actionable tasks: 17 executed, 16 up-to-date)
-> TEST-com.example.ExampleRobolectricTest.xml: tests="1" skipped="0" failures="0" errors="0"
-> TEST-com.example.ExampleUnitTest.xml: tests="1" skipped="0" failures="0" errors="0"

# Docs & schema validation (final run)
python3 scripts/validate-docs-and-schema.py
-> Summary: executed=14, passed=14, failed=0

# Build check
compile_applet
-> Build succeeded - the applet is compiled
```

*Note: Since this workspace is not a Git repository, `git diff` is unavailable; all created and modified files are listed verbatim in §5 and §6.*

## 24. Acceptance Criteria Status
| Criterion | Status | Evidence |
|---|---|---|
| All baseline documents exist | `PASS` | 21 files created (verified by `validate-docs-and-schema.py`) |
| No conflicting requirements | `PASS` | Internal links & schema match docs; stack conflict surfaced explicitly as `OD-001` |
| Confirmed decisions separated from assumptions | `PASS` | `docs/DECISIONS_AND_ASSUMPTIONS.md` (`CD-01–14`, `ASSUMP-001–008`, `OD-001–005`) |
| Financial invariants documented | `PASS` | `docs/FINANCIAL_RULES.md` §7 (all 9 invariants + formula + worked example) |
| Roadmap has acceptance criteria | `PASS` | `docs/ROADMAP.md` (M0–M8) |
| Existing repository work preserved | `PASS` | All template Kotlin/Gradle/asset files untouched; only `metadata.json` & `strings.xml` synced |
| Documentation baseline report complete | `PASS` | This report (`docs/reports/M0_DOCUMENTATION_BASELINE_REPORT.md`) |
| No M1+ implementation started | `PASS` | Zero feature code added |
| Git commit & verified push | `BLOCKED` | No `.git` repository or remote configured (`OD-002`) |

## 25. Recommendation
**REQUEST OWNER REVIEW & DECISIONS BEFORE M1.**  
M0 documentation, schema, CI/hook templates, and baseline verification are ready for independent ChatGPT review. **Do not proceed to M1** until the Product Owner resolves **`OD-001`** (native Android vs. Web/Capacitor repo), connects GitHub if automated commits/pushes are desired (**`OD-002`**), and confirms or adjusts **`ASSUMP-001`–`ASSUMP-007`**.

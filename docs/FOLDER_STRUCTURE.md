# Folder Structure — Smart Split Bills (Web-First)

**Status:** M0 Baseline (Option B)

---

## 1. Current Verified M0 Structure (`smart-split-bills-web/`)

No M1+ application files (`package.json`, `src/`, `android/`) exist yet:

```text
smart-split-bills-web/
├── docs/
│   ├── PRODUCT_REQUIREMENTS.md
│   ├── ARCHITECTURE.md
│   ├── DATABASE_SCHEMA.md
│   ├── FINANCIAL_RULES.md
│   ├── BACKUP_RESTORE.md
│   ├── SECURITY_PRIVACY.md
│   ├── TEST_STRATEGY.md
│   ├── ROADMAP.md
│   ├── DECISIONS_AND_ASSUMPTIONS.md
│   ├── FOLDER_STRUCTURE.md
│   ├── RELEASE_CHECKLIST.md
│   ├── CHANGELOG.md
│   ├── schemas/
│   │   └── backup-format-v1.schema.json
│   └── reports/
│       ├── REPORT_TEMPLATE.md
│       ├── M0_ANDROID_TEMPLATE_BASELINE_REPORT.md   (archived copy from Android workspace)
│       └── M0_DOCUMENTATION_BASELINE_REPORT.md      (Web-first M0 baseline report)
├── scripts/
│   ├── safe-commit-push.sh
│   └── validate-docs-and-schema.py
├── .github/workflows/
│   └── ci.yml
├── .githooks/
│   └── post-commit
├── .gitignore
├── GEMINI_PROJECT_INSTRUCTIONS.md
└── README.md
```

---

## 2. Target M1+ Repository Structure

```text
smart-split-bills-web/
├── public/
│   ├── icons/                        # PWA icons (M1)
│   └── manifest.webmanifest          # PWA manifest (M1)
├── src/
│   ├── app/                          # App.tsx, routes/, providers/
│   ├── components/                   # common/, forms/, layout/, charts/
│   ├── features/
│   │   ├── trips/
│   │   ├── friends/
│   │   ├── expenses/
│   │   ├── balances/
│   │   ├── settlements/
│   │   ├── reports/
│   │   └── backup/
│   ├── domain/                       # PURE TS (zero React/DOM/Dexie/Capacitor imports)
│   │   ├── entities/
│   │   ├── calculations/
│   │   ├── validation/
│   │   └── rules/
│   ├── data/
│   │   ├── database/                 # Dexie schema & versioning
│   │   ├── repositories/             # Interfaces + Dexie implementations
│   │   ├── migrations/
│   │   └── backup/                   # v1 JSON serializer, schema & semantic validator
│   ├── services/                     # UPI handoff, share, clipboard, file export/import adapters
│   ├── hooks/
│   ├── utils/
│   ├── types/
│   └── styles/
├── tests/
│   ├── unit/
│   ├── financial/
│   ├── integration/
│   └── fixtures/
├── android/                          # Added via Capacitor during M1/M7 Android packaging
├── package.json                      # M1
├── tsconfig.json                     # M1 (strict)
├── vite.config.ts                    # M1
└── capacitor.config.ts               # M1 (webDir: 'dist')
```

---

## 3. Preserved Sibling Workspace Note
The parent AI Studio Android-only workspace (`/app/applet`: `app/`, `gradle/`, `build.gradle.kts`, `settings.gradle.kts`, `metadata.json`, original `docs/`, etc.) is preserved untouched as a separate archived baseline and should **not** be copied into this standalone Web-first repository when exporting/pushing to GitHub.

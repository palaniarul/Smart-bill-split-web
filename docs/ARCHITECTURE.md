# Technical Architecture — Smart Split Bills (Web-First)

**Status:** M0 Baseline — **Option B Approved by Owner (`OD-001`)**

---

## 1. Approved Technology Stack

| Layer | Technology | Role |
|---|---|---|
| Frontend | React | Component-based responsive UI |
| Language | TypeScript (strict mode) | Static type safety across domain & UI |
| Build tool | Vite | Fast dev server, production bundle (`dist/`), PWA integration |
| Styling | Tailwind CSS | Mobile-first responsive design system |
| Web delivery | Responsive Web App / PWA | Browser access, offline asset caching, installable on desktop/mobile |
| Web hosting | Vercel | Zero-config static/SPA hosting & preview deployments |
| Android delivery | Capacitor *(packaging from M1+)* | Wraps built `dist/` bundle for native Android install, UPI intents, Share Sheet, SAF export |
| Initial local database | IndexedDB via Dexie | Offline-first transactional client database |
| Runtime validation | Schema-based validator (e.g., Zod in M1) | Validates form inputs and untrusted backup JSON imports |
| Charts | Lightweight charting library (M5) | Ledger-derived category/friend spending charts |
| Testing | Vitest + `fake-indexeddb` + UI tools | Pure-domain invariant tests, DB transaction tests, UI flow tests |
| Source control | GitHub | Version control, CI checks (`.github/workflows/ci.yml`), safe push workflow |

---

## 2. Critical Platform Storage Isolation Warning

**Browser IndexedDB and Capacitor Android WebView IndexedDB are NOT the same database.**

- Data saved on the Vercel Web app (e.g., Chrome/Safari) does **not** automatically appear in the installed Capacitor Android app—and vice versa.
- The UI must **never** imply automatic cross-device or cross-platform synchronization in the MVP.
- **Versioned manual JSON backup/restore (`backup-format-v1`)** is the official MVP bridge between Web, Android, and secondary devices.
- Future cloud backup & sync are strictly deferred to **M8** after a dedicated security, auth, and conflict-resolution design.

---

## 3. Clean Layered Architecture

Dependencies point strictly inward toward `src/domain/`:

```text
┌──────────────────────────────────────────────────────────┐
│  Presentation Layer                                      │
│  src/app/, src/components/, src/features/*/ui/           │
│  Pages, Forms, Navigation, Charts, Hooks                 │
└────────────────────────────┬─────────────────────────────┘
                             │ invokes
┌────────────────────────────▼─────────────────────────────┐
│  Application Layer                                       │
│  src/features/*/useCases/                                │
│  Trip, Friend, Expense, Settlement, Reports, Backup      │
└────────────────────────────┬─────────────────────────────┘
                             │ orchestrates
┌────────────────────────────▼─────────────────────────────┐
│  Domain Layer  (PURE TypeScript — ZERO framework deps)   │
│  src/domain/                                             │
│  Entities, Minor-Unit Money, Equal/Custom Splits,        │
│  Balance Calculator, Settlement Suggester, Validators,   │
│  Local Date (YYYY-MM-DD) helpers, Currency Formatter     │
└────────────────────────────▲─────────────────────────────┘
                             │ implements interfaces
┌────────────────────────────┴─────────────────────────────┐
│  Data Layer                                              │
│  src/data/                                               │
│  Dexie Database, Repositories (interfaces + Dexie impl), │
│  Migrations, Transactions, Backup Serializers/Validators │
└──────────────────────────────────────────────────────────┘
```

### Mandatory Layer Rules
1. **`src/domain/`** MUST have zero imports from `react`, `react-dom`, `dexie`, `@capacitor/*`, or browser DOM globals (`window`, `document`). It must run identically in Node/Vitest, Browser, and Capacitor WebView.
2. **Repository abstraction (`src/data/repositories/`):** All persistence flows through typed interfaces (`TripRepository`, `FriendRepository`, `ExpenseRepository`, `SettlementRepository`, `CategoryRepository`, `BackupRepository`). This allows swapping Dexie for a native SQLite plugin (e.g., `@capacitor-community/sqlite`) or adding cloud sync later **without rewriting financial business logic**.
3. **Presentation layer** never runs authoritative accounting math inline inside JSX components; it renders derived models returned by the domain engine.

---

## 4. Capacitor Android Readiness Guidelines (M1+)

1. **Relative asset paths & client-side routing:** Configure Vite/router so Capacitor's local WebView origin (`https://localhost` / `capacitor://localhost`) serves deep routes cleanly.
2. **Platform service adapter (`src/services/`):** Wrap platform-sensitive capabilities behind small adapters so Web and Capacitor share one call site:
   - **UPI payment handoff:** Web uses `upi://pay?...` link + copy instructions; Android Capacitor opens external UPI intent gracefully with fallback message if no UPI app is installed.
   - **Share reminders:** `navigator.share` on Web / `@capacitor/share` on Android, with clipboard copy fallback.
   - **Backup file export/import:** File download / `<input type="file">` on Web; `@capacitor/filesystem` + `@capacitor/share` (or SAF picker) on Android.
3. **Offline persistence:** PWA Service Worker caches app shell assets for Web; Capacitor bundles `dist/` directly into the APK.
4. **No false confirmation:** External payment intent launches never modify settlement ledger state automatically.
5. **No WebView DB assumptions:** Request `navigator.storage.persist()` best-effort on Web where supported, and always encourage periodic manual JSON backup exports.

---

## 5. Cross-Cutting Engineering Standards

- **Monetary precision:** Integer minor units (`number` strictly validated as safe integer within `[-9007199254740991, 9007199254740991]`; single records capped at `99,999,999,999` minor units).
- **Local dates:** Date-only fields stored as `YYYY-MM-DD` strings constructed using **local** calendar getters (`getFullYear`, `getMonth() + 1`, `getDate`) — **never** `new Date().toISOString().slice(0, 10)` (UTC bug!). Audit timestamps use UTC ISO-8601 strings (`toISOString()`).
- **IDs:** Client-generated UUID v4 strings (`crypto.randomUUID()` with safe fallback) to keep records collision-free across exports/imports.
- **No authoritative cached totals:** Balances, totals, and charts are computed dynamically from the ledger.
- **Transactions:** Multi-table mutations (create/edit expense + participants, backup restore) run inside `db.transaction('rw', ...)`.
- **Archived Android Workspace Note:** The original AI Studio Android-only Kotlin/Compose template workspace is preserved untouched as a reference baseline (see `docs/reports/M0_ANDROID_TEMPLATE_BASELINE_REPORT.md`).

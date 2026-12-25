# Decisions and Assumptions Register — Smart Split Bills (Web-First)

**Status:** M0–M5 Formally Closed | M6.1 Formally Approved & Closed | **M6.2 Design Proposed — Awaiting Owner Review & Approval (M6.3 Not Started)**

---

## 1. Confirmed Owner Decisions

| ID | Area | Confirmed Decision | Source |
|---|---|---|---|
| CD-01 | Platform & Architecture (`OD-001`) | **Option B — Web-first:** React + TypeScript (strict) + Vite + Responsive Web App + Vercel deployment + Capacitor for future Android packaging + shared pure-TS financial logic + offline-first Dexie/IndexedDB + versioned manual JSON backup/restore. | Blueprint §3 + Explicit Owner Approval |
| CD-02 | Initial data protection | Local database (Dexie/IndexedDB) and manual JSON backup | Blueprint §3 |
| CD-03 | Future data protection | Automatic backup / cloud later | Blueprint §3 |
| CD-04 | User model | One trip manager; friends do not require accounts | Blueprint §3 |
| CD-05 | Trip model | Multiple independent trips | Blueprint §3 |
| CD-06 | Expenses | Payer and participants independently selectable | Blueprint §3 |
| CD-07 | Expense editing | Amount, payer, date, and participants editable | Blueprint §3 |
| CD-08 | Expense dates | Historical dates supported; default today's local date (`YYYY-MM-DD`) | Blueprint §3 |
| CD-09 | Settlements | Track explicit payments between friends | Blueprint §3 |
| CD-10 | Payment assistance | UPI / mobile-money payment handoff where available | Blueprint §3 |
| CD-11 | Reports | Balances, settlement summaries, expense charts | Blueprint §3 |
| CD-12 | Approach | Incremental milestone-based delivery | Blueprint §3 |
| CD-13 | Documentation | Markdown report after **every** milestone / prompt execution (shareable with ChatGPT) | Blueprint §3 + Owner Instruction |
| CD-14 | Source control | GitHub (`smart-split-bills`, default branch `main`); attempt safe automatic push after authorized commits (never force-push) | Blueprint §3 + M1 Authorisation |
| CD-15 | Project isolation & preservation | Strictly **Smart Split Bills** only. Existing Android-only workspace (`/app/applet`) is preserved completely untouched as a reference workspace. | Explicit Owner Direction |
| CD-16 | M0 closure | **M0 formally accepted and closed** on 2026-12-24; prior M0 reports preserved unchanged without retroactive edits. | M0 Formal Sign-Off |
| CD-17 | M6.1 backup scope | Complete application backup covering all 7 persisted Dexie v2 stores (`trips`, `friends` incl. archived, `tripFriends`, `categories`, `expenses` incl. soft-deleted, `expenseParticipants`, `settlements` incl. soft-deleted) preserving original IDs, relationships, timestamps, currency settings, split methods, individual shares, archived states, and historical records without recalculation or identity merging. | M6.1 Owner Approval (2026-12-24) |
| CD-18 | M6.1 backup format & versioning | Versioned JSON (`smart-split-bills-backup-YYYY-MM-DD.json`) containing format identifier, **independent backup schema version** (decoupled from Dexie schema version), app version, export timestamp, complete DB contents, declared record counts, and integrity metadata. | M6.1 Owner Approval (2026-12-24) |
| CD-19 | M6.1 restore strategy (`OD-003`) | **FULL REPLACEMENT ONLY** in M6 MVP: parse → validate → preview impact → explicit user confirmation → atomic replacement → verify restored data → refresh app. No merge, partial restore, selective restore, or automatic duplicate resolution. | M6.1 Owner Approval (2026-12-24) |
| CD-20 | M6.1 safety & offline boundary | Offline-only, zero external transmission, atomic all-or-nothing restore, reject malformed/unsupported versions without guesswork migration, no M3–M5 financial logic changes, and Dexie schema remains **v2** unless a separately justified migration is approved. | M6.1 Owner Approval (2026-12-24) |
| CD-21 | M6.1 closure & gate | **M6.1 formally closed (2026-12-24).** Out of scope: cloud backup/sync, scheduled backups, multi-device sync, merge/selective restore, friend accounts/login, automatic Google Drive uploads. **No implementation until M6.2 design is approved.** | M6.1 Owner Approval (2026-12-24) |

---

## 2. Owner-Approved Baseline Policies (`ASSUMP-001`–`ASSUMP-008`)

Formally approved by the Product Owner on **2026-12-24** during M0 formal sign-off (`OD-004` closed):

| ID | Approved Baseline Policy | Status |
|---|---|---|
| **ASSUMP-001** | Equal-split remainder allocation uses `friendId` code-unit ascending order (never `localeCompare`). The first `r` participants receive one additional minor unit. | **Owner-Approved (2026-12-24)** |
| **ASSUMP-002** | Custom participant shares must be strictly positive (`> 0`). Zero-value shares are disallowed. | **Owner-Approved (2026-12-24)** |
| **ASSUMP-003** | Settlement status uses the single MVP value `'RECORDED'`. | **Owner-Approved (2026-12-24)** |
| **ASSUMP-004** | Maximum individual expense/settlement amount is `99,999,999,999` minor units (`≈ ₹99.99 crore`). Independently validate all aggregate and intermediate arithmetic against JavaScript safe-integer limits (`Number.isSafeInteger`). | **Owner-Approved (2026-12-24)** |
| **ASSUMP-005** | Expenses and settlements use soft deletion (`deletedAt`). | **Owner-Approved (2026-12-24)** |
| **ASSUMP-006** | Default currency is `INR` (minor-unit exponent `2`, paise), configurable per trip. | **Owner-Approved (2026-12-24)** |
| **ASSUMP-007** | Friend payment handles are optional and must never store credentials, PINs, or sensitive payment authentication information. | **Owner-Approved (2026-12-24)** |
| **ASSUMP-008** | Android template branding (`metadata.json` / `strings.xml` in `/app/applet`) remains reference-only for the Web-first project. | **Owner-Approved (2026-12-24)** |

---

## 3. Resolved Decisions

| ID | Topic | Resolution | Date |
|---|---|---|---|
| **OD-001** | Technology stack (Android-only template vs. dual Android + Web) | **RESOLVED — Option B Approved.** Separate Web-first project (`smart-split-bills-web/`) using React + TypeScript + Vite + Responsive Web + Vercel + Capacitor + Dexie/IndexedDB. `/app/applet` Android template preserved untouched. | 2026-12-24 |
| **OD-004** | Baseline assumption policies (`ASSUMP-001`–`ASSUMP-008`) | **RESOLVED — Owner-Approved.** All eight baseline policies formally signed off on 2026-12-24. | 2026-12-24 |
| **OD-005** | Unused Android template dependencies | **RETIRED / N/A** for Web-first repository. | 2026-12-24 |
| **OD-003** | Backup restore strategy (partial/merge vs. full replacement) | **RESOLVED (M6.1) — Full replacement only in M6 MVP.** No merge, partial, or selective restore. | 2026-12-24 |

---

## 4. Remaining Open Decisions

| ID | Question | Current Status | Needed By |
|---|---|---|---|
| **OD-002** | **GitHub remote configuration:** Local Git repo initialized on branch `main` inside `smart-split-bills-web/`. Owner must create/authenticate the remote GitHub repository `smart-split-bills` and supply/configure the remote URL before pushing. | **OPEN** (no remote invented; no push claimed) | **Before remote push / Vercel Git deploy** |
| **OD-006** | **Concrete backup JSON Schema & integrity metadata spec:** M6.1 approved an independent backup schema version, record counts, integrity metadata, and full 7-store Dexie v2 coverage (preserving `backup-format-v1.schema.json` frozen as M0 baseline). Concrete JSON Schema artifact, checksum algorithm, and legacy v1 handling remain to be finalized. | **OPEN (M6.2 Design Scope)** | **M6.2 approval before implementation** |
| **OD-007** | **Trip archiving and deletion lifecycle:** M2 omits trip archive/delete UI because deletion rules (e.g., whether archived trips remain editable or purgeable) are not yet specified. `Trip.archivedAt` column is preserved for future use. | **OPEN** | **Before M7** |

---

## 5. M6.2 Pending Owner Decisions *(Technical Recommendations — NOT APPROVED / NOT IMPLEMENTED)*

Clearly separated from owner-approved **M6.1** decisions (`CD-17`–`CD-21`). Approval required before **M6.3** implementation begins.

| ID | Question | Recommended Option | Alternatives | Reasoning | Compatibility Impact | Security / Data-Loss Impact | Owner Approval Required |
|---|---|---|---|---|---|---|---|
| **M6.2-OD-01** | Missing or invalid SHA-256 integrity checksum behaviour | **Hard reject** before DB write | Allow restore with warning override | Prevents silent corruption from entering the ledger; matches M6.1 safety mandate | Strict — requires checksum on all v2 backups | High — protects against truncated/corrupted restores | **Yes** |
| **M6.2-OD-02** | Legacy `backup-format-v1` (M0 6-store) files | **Explicitly reject** with clear message; keep `backup-format-v1.schema.json` frozen | Build v1→v2 converter (requires inventing missing `tripFriends` & `currencyExponent`) | No v1 production exports exist; avoids guesswork migration | Clean v2 boundary; zero silent conversion | Prevents corrupting historical links/exponents | **Yes** |
| **M6.2-OD-03** | Backup `appVersion` source (`package.json` is currently `"0.0.0"`) | Define explicit build-time constant (e.g. `APP_VERSION` from `package.json`) and bump `package.json` to `"0.6.0"` in M6.3 | Keep `"0.0.0"` or hardcode separate string | Accurate diagnostics during support & restore previews | Informational metadata only | None | **Yes** |
| **M6.2-OD-04** | Unknown extra JSON fields during import | **Strict reject** (`additionalProperties: false`) | Ignore unknown fields | Catches typos/corrupted envelopes/newer format drift early | Strict within `backupSchemaVersion: 2` | Prevents silently dropping future fields | **Yes** |
| **M6.2-OD-05** | Max backup file size & record-count caps | **25 MB** / **100,000 total records** (50,000 per store) | 10 MB / 50k or 50 MB / 250k | Protects mobile WebView memory while covering decades of trip ledgers | Very high headroom for personal/group use | Reduces OOM crashes during restore | **Yes** |
| **M6.2-OD-06** | Destructive confirmation UI | Require typing **`REPLACE`** before enabling restore button | Single click checkbox or modal button only | Prevents accidental full-data wipe on mobile touchscreens | UI-only | High — prevents accidental data loss | **Yes** |
| **M6.2-OD-07** | Post-restore application refresh strategy | **Full page reload** (`window.location.reload()`) | Manual React state reset across views | Resets singleton repos & local view state cleanly with zero stale-cache bugs | Brief reload after restore completes | High — eliminates stale in-memory writes | **Yes** |
| **M6.2-OD-08** | Cross-tab notification after restore | Advisory warning before restore + optional `BroadcastChannel` reload notice in M6.3 | Advisory warning only | IndexedDB guarantees tx atomicity; channel notifies stale open tabs | Zero format impact (browser API only) | Medium — reduces stale-tab overwrite risk | **Yes** |


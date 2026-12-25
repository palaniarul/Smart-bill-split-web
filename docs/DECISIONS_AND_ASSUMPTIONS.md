# Decisions and Assumptions Register — Smart Split Bills (Web-First)

**Status:** M0 Formally Closed (2026-12-24) — M1 Application Foundation Authorised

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

---

## 4. Remaining Open Decisions

| ID | Question | Current Status | Needed By |
|---|---|---|---|
| **OD-002** | **GitHub remote configuration:** Local Git repo initialized on branch `main` inside `smart-split-bills-web/`. Owner must create/authenticate the remote GitHub repository `smart-split-bills` and supply/configure the remote URL before pushing. | **OPEN** (no remote invented; no push claimed) | **Before remote push / Vercel Git deploy** |
| **OD-003** | **Single-trip backup restore behavior:** Scoped replace/add for `SINGLE_TRIP` vs. `ALL_DATA` full replace only in MVP. | **OPEN** | **Before M6** |
| **OD-006** | **Backup format v2 alignment:** Dexie schema v2 added `tripFriends`, `Trip.description`, `Trip.currencyExponent`, nullable `Trip.startDate`, and global `friends` identities. `backup-format-v1.schema.json` remains frozen as the M0 baseline; formalize `backup-format-v2.schema.json` (with v1 import migration support) before implementing M6 export/import. | **OPEN** | **Before M6** |
| **OD-007** | **Trip archiving and deletion lifecycle:** M2 omits trip archive/delete UI because deletion rules (e.g., whether archived trips remain editable or purgeable) are not yet specified. `Trip.archivedAt` column is preserved for future use. | **OPEN** | **Before M3 or M7** |

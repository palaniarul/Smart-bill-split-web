# SplitCircle — Stage 3 Revision 3.1 Design Review Checklist

- **Date:** 2026-12-30
- **Design Report:** `docs/reports/upgrades/stage-3-design-report.md`
- **Task Type:** DESIGN-ONLY — No source code, schema, test, Backup/Recovery, or Firebase modifications performed
- **Final Verdict:** **`CONDITIONAL — OWNER DECISIONS REQUIRED`**

---

## Mandatory Revision 3.1 Requirements Checklist

| # | Mandatory Revision 3.1 Requirement | Status | Supporting Evidence (Source & Design Report) |
| --- | --- | --- | --- |
| 1 | Dexie v3 adds **exactly two stores**: `cashPoolContributions` and `expenseFundingAllocations` (**9 stores total**). | **PASS** | `V3_STORES` keeps frozen `V2_STORES` (7 stores) unchanged and adds only `cashPoolContributions` and `expenseFundingAllocations` (`stage-3-design-report.md` §3). Current source verified at 7 stores in `src/data/database/schema.ts:55–65`. |
| 2 | `Expense.paymentMode: ExpensePaymentMode \| null` is **required** (not optional `?`, never `undefined`). | **PASS** | Defined as required own property in `stage-3-design-report.md` §5.1; migration explicitly assigns `paymentMode = null` (§4); aligns with `src/domain/backup/canonicalJson.ts:79–81` which rejects `undefined`. |
| 3 | Personal funding identity (`contributorFriendId`) must be **nullable** where applicable. | **PASS** | `ExpenseFundingAllocation.contributorFriendId: EntityId \| null` — nullable for `PERSONAL`, required non-null for `FRIEND_POOL` (`stage-3-design-report.md` §5.1, §6.3). |
| 4 | Nullable fields must **NOT** be introduced into compound indexes. | **PASS** | `V3_STORES` compound indexes are `[tripId+friendId]`, `[tripId+contributionDate]`, `[tripId+sourceType]`, and `[expenseId+sourceType]` — zero nullable fields (`deletedAt`, `contributorFriendId`, `paymentMethod`, `paymentMode`) appear in any index (`stage-3-design-report.md` §3). |
| 5 | New funding requires **BOTH** `Friend.archivedAt === null` **AND** `TripFriend.archivedAt === null`. | **PASS** | Current source inspection caught that `DexieExpenseRepository` (`src/data/repositories/dexieRepositories.ts:545–549`) checks only `Friend.archivedAt`. Design mandates checking both flags on new contributions, `FRIEND_POOL`, and identified `PERSONAL` allocations while preserving historical records (`stage-3-design-report.md` §2, §6.3, §9). |
| 6 | Ordinary expenses must have **zero** `expenseFundingAllocations` rows. | **PASS** | Enforced by invariant I-5 and payment-mode rule: ordinary expenses use `Expense.paymentMode` with `0` allocation rows (`stage-3-design-report.md` §6.4, §7). |
| 7 | `src/domain/expenses/moneyAndSplits.ts` is protected and MUST remain completely untouched. | **PASS** | Companion `ExpenseFundingOptions` parameter in `src/data/repositories/interfaces.ts` avoids adding any fields to `ExpenseInput` in `moneyAndSplits.ts` (`stage-3-design-report.md` §2, §5.2, §14). |
| 8 | Existing expense splitting, balance calculation, and settlement semantics must remain unchanged. | **PASS** | `balanceEngine.ts`, `settlementEngine.ts`, and `moneyAndSplits.ts` are strictly untouched; funding allocations never feed `calculateTripBalances` or `suggestMinimumTransfers` (`stage-3-design-report.md` §2, §6.1, §7 I-10). |
| 9 | Cash Pool balances must be **derived from ledger records**, not independently mutable cached balances. | **PASS** | Zero balance columns stored in Dexie; `availableMinor` computed solely by `cashPoolEngine.ts` from active contributions minus `FRIEND_POOL` allocations on active expenses (`stage-3-design-report.md` §6.2, §7 I-2). |
| 10 | Pool balances must **never become negative**. | **PASS** | Checked inside atomic Dexie `'rw'` transaction on `expense.create`, `expense.update`, `expense.restore`, `expense.saveAtomic`, `cashPool.updateContribution`, and `cashPool.softDeleteContribution` (`stage-3-design-report.md` §7 I-3, §9). |
| 11 | Use existing Web Lock `ssb-ledger-mutation` together with Dexie `'rw'` transaction atomicity to prevent concurrent overspending and partial writes. | **PASS** | Current `src/data/coordination/ledgerCoordinator.ts:175` verified as `mode: 'shared'` for ordinary ops (blocking Restore/Replay only). Design combines `ssb-ledger-mutation` with overlapping Dexie `'rw'` store scopes (`[expenses, cashPoolContributions, expenseFundingAllocations]`) across all pool/expense writers and updates `coordinationCoverageAudit.test.ts` to 22 ops + store-scope assertions (`stage-3-design-report.md` §8). |

---

## Cross-Cutting Compatibility & Boundary Checks

| # | Check | Status | Notes / Evidence |
| --- | --- | --- | --- |
| C-1 | Backup v2 / Backup v3 & Recovery DB v1 compatibility contract defined without modifying Backup/Recovery in Stage 3 | **PASS** | Complete contract defined in `stage-3-design-report.md` §10. Stage 4 remains a mandatory hard gate before Stage 5 and before any v3 production release. |
| C-2 | Stage 3 ↔ Stage 4 interim Backup v2 / Recovery v1 test compatibility resolved | **BLOCKED** | **Owner Decision D1 required:** `backupV2Validator.ts:115–129, 537` rejects `Expense.paymentMode` as `UNKNOWN_FIELD`; `backupExporter.ts` exports raw Dexie `expenses` rows; `restoreService.ts:585` hardcodes 7 stores and `sourceDexieSchemaVersion: 2`. Owner must decide Stage 3 test/gating strategy before implementation. |
| C-3 | Contribution correction model confirmed (soft-delete + guarded edit vs. append-only reversal entries) | **BLOCKED** | **Owner Decision D2 required:** Design recommends soft-delete + guarded `updateContribution` (matches mandatory 2-store cap); owner confirmation requested before coding. |
| C-4 | Multi-allocation policy for same `FRIEND_POOL` contributor on one expense confirmed | **BLOCKED** | **Owner Decision D3 required:** Design defaults to Rev 3.1's max 1 `FRIEND_POOL` row per `(expenseId, contributorFriendId)`; owner confirmation requested if multiple payment-mode slices per single contributor are wanted. |
| C-5 | Firebase / cloud isolation preserved with zero Firestore/auth/rules/DTO leaks | **BLOCKED** | **Owner Decision D4 required:** All Firebase configs, auth, rules, and Firestore DTOs remain untouched and Cash Pool stays strictly local-only. However, `src/data/cloud/cloudMappers.ts:334` (`reconstructSharedLedger`) constructs local `Expense` objects and will fail `tsc --noEmit` once `Expense.paymentMode` is required — requires explicit owner approval for the single-line `paymentMode: null,` addition (zero cloud payload/rule change). |
| C-6 | Design-only scope respected (zero code/schema/test/dependency/Git/deployment modifications) | **PASS** | Only `docs/reports/upgrades/stage-3-design-report.md` and `docs/reports/upgrades/stage-3-design-review-checklist.md` were created. |
| C-7 | Git baseline / diff check available | **BLOCKED** | `/app/applet` contains no `.git` metadata (`fatal: not a git repository`). Cannot verify Git diffs in this workspace. |

---

## Summary Counts
- **Mandatory Revision 3.1 Requirements (1–11):** `11 PASS`, `0 FAIL`, `0 BLOCKED`
- **Cross-Cutting Checks (C-1–C-7):** `2 PASS`, `0 FAIL`, `5 BLOCKED` (4 owner decisions D1–D4 + 1 workspace `.git` limitation)
- **Overall Verdict:** **`CONDITIONAL — OWNER DECISIONS REQUIRED`**

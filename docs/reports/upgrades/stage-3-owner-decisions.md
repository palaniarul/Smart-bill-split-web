# SplitCircle — Stage 3 Owner Decision Record
## Dexie v3 & Cash Pool Domain Engine (Revision 3.1)

- **Date:** 2026-12-30
- **Authorization:** **APPROVED — Stage 3 implementation only**
- **Design Baseline:** `docs/reports/upgrades/stage-3-design-report.md`
- **Design Review Checklist:** `docs/reports/upgrades/stage-3-design-review-checklist.md`
- **Supersedes:** Any conflicting recommendations or unresolved-decision notes in `stage-3-design-report.md` and `stage-3-design-review-checklist.md`.

---

## 1. Final Owner Decisions (D1–D4)

| Decision | Approved Option | Binding Requirement & Implementation Implications |
| --- | --- | --- |
| **D1 — Backup / Recovery boundary** | **Option C** | Keep Backup v2 exporter, validator, canonical JSON/checksum, `restoreService.ts`, Recovery DB v1 schema/snapshots, recovery replay/coordination logic, and existing backup format/version identifiers **100% untouched** during Stage 3. No temporary compatibility shim and no stripping of `paymentMode`. Expected failures in existing Backup/Recovery tests (caused by Dexie v3 adding 2 stores and required `Expense.paymentMode`) are explicitly accepted as an interim Stage 3/Stage 4 boundary and must be individually identified and explained in `stage-3-test-report.md`. **Production release or deployment of Dexie v3 is NOT authorized before Stage 4 completes.** |
| **D2 — Contribution correction** | **Option A** | Use **soft-delete (`deletedAt`)** and **guarded in-place updates** (`updateContribution`). Do **not** introduce a reversal-entry store or any third new store. Reject edits/deletions that would make the contributor's available pool balance `< 0`. Restore validates referenced trip and friend. Preserve transaction atomicity and historical audit fields. Never silently alter existing expenses or allocations when a contribution changes. |
| **D3 — Duplicate `FRIEND_POOL` allocations** | **Option B** | Allow **multiple `FRIEND_POOL` allocation rows** for the same contributor on the same expense **when their `paymentMode` values differ** (e.g., Vijay ₹400 `CASH` + Vijay ₹300 `UPI`). **Reject** duplicate `FRIEND_POOL` allocation rows with the same `(expenseId, contributorFriendId, paymentMode)` tuple (treating `null` as a distinct mode value equal to `null`). Validate inside the domain/repository `'rw'` transaction boundary. Keep payment modes separately represented (never silently merged), preserve exact total allocation sum `=== expense.totalAmountMinor`, and keep the 2-new-store schema unchanged. |
| **D4 — TypeScript compatibility** | **Option A** | Authorize **exactly one** `paymentMode: null,` addition inside the in-memory reconstructed `Expense` object in `src/data/cloud/cloudMappers.ts` (`reconstructSharedLedger`). Zero changes to Firestore payloads/DTOs, Firebase Auth/config, Firestore security rules, cloud sync services, shared trip projections, environment variables, provisioning, or deployment. |

---

## 2. Explicit Scope Boundaries

- **Authorized:** Stage 3 Dexie v3 migration (9 stores), Cash Pool domain engine, repository layer, `App.tsx` composition-root instantiation, D4 single-line compatibility edit in `cloudMappers.ts`, required Stage 3 tests and existing `Expense` test fixture updates, and the three Stage 3 reports (`stage-3-owner-decisions.md`, `stage-3-implementation-report.md`, `stage-3-test-report.md`).
- **Protected / untouched:** `src/domain/expenses/moneyAndSplits.ts`, `src/domain/balances/balanceEngine.ts`, `src/domain/settlements/settlementEngine.ts`, historical Dexie `V1_STORES`/`V2_STORES`, Backup v2, Recovery DB v1, Firebase/cloud persistence & rules, `package.json`/`bun.lock`, `vercel.json`, and all UI screens (zero Cash Pool / payment-mode UI).
- **Not authorized:** Stage 4, Stage 5, Git commit/push/branch/PR, Vercel deployment, production release, or dependency installation.

# Smart Split Bills — M6.3.2 Final Audit Hardening Report

**Date:** 2026-12-25  
**Milestone:** M6.3.2 — Final Audit Hardening  
**Status:** Complete & Verified — Awaiting Owner Review  
**M6.3.3 Status:** NOT started  
**Destructive Restore Status:** NOT enabled / NOT implemented

---

## 1. Summary of Hardening

Extended `tests/unit/coordinationCoverageAudit.test.ts` to detect direct/implicit Dexie mutation APIs throughout all `.ts`/`.tsx` files under `src/`, in addition to explicit `.transaction('rw', ...)` calls.

### Mutation Patterns Detected (`findDexieMutations`)
Comments (`//...` and `/*...*/`) are stripped while preserving line numbers before scanning. Patterns checked:
1. Explicit read-write transactions: `.transaction('rw', ...)`
2. Direct store mutations on all 7 approved stores (`trips`, `friends`, `tripFriends`, `categories`, `expenses`, `expenseParticipants`, `settlements`): `.add(`, `.put(`, `.update(`, `.delete(`, `.bulkAdd(`, `.bulkPut(`, `.bulkDelete(`, `.clear(`, `.modify(`
3. Dynamic `.table('<store>').<mutationMethod>(` calls on all 7 approved stores
4. Receiver-agnostic Dexie bulk mutations: `.bulkAdd(`, `.bulkPut(`, `.bulkDelete(` (catches aliased table variables)
5. Collection mutations: `.toCollection().delete(` and `.toCollection().modify(`
6. Chained `.where(...)` mutations on all 7 approved stores ending in `.delete(` or `.modify(`

### Approved Production Mutation Boundaries
- `src/data/repositories/dexieRepositories.ts` (all 17 repository write methods wrapped in `runCoordinatedMutation`)
- `src/data/database/schema.ts` (`ensureSeedCategories` wrapped in `runCoordinatedMutation`, plus one-time `upgrade()` / `on('populate')` lifecycle hooks)
- `src/data/database/recoverySchema.ts` is explicitly asserted to contain **zero** mutations against any of the 7 production ledger stores.

### Negative Fixture & False-Positive Tests Added
Added 16 negative fixtures proving detection outside approved boundary files:
- `db.trips.add(...)`, `db.friends.put(...)`, `db.tripFriends.update(...)`, `db.expenses.delete(...)`, `db.expenseParticipants.bulkAdd(...)`, `db.expenseParticipants.bulkPut(...)`, `db.expenseParticipants.bulkDelete(...)`, `db.settlements.clear(...)`, `db.categories.put(...)`
- `tx.table('trips').put(...)`, `db.table('settlements').clear(...)`
- `db.expenses.where('tripId').equals('t1').delete()`, `db.trips.toCollection().modify(...)`
- Aliased `const t = db.expenses; await t.bulkPut(items);`
- Multiline `await db\n  .expenses\n  .delete('e1');`
- Explicit `db.transaction('rw', db.trips, ...)`

Verified zero false positives on commented-out mutations, `Set`/`Map` methods (`add`, `delete`, `clear`), `tripRepository.update(...)`, and read-only Dexie calls (`get`, `toArray`).

All existing 18-path static and behavioral tests were preserved untouched.

---

## 2. Exact Files Changed

### Modified
- `tests/unit/coordinationCoverageAudit.test.ts`

### Created
- `docs/reports/M6_3_2_AUDIT_HARDENING_REPORT.md` (this report)

### Confirmed Unchanged
- All production source files under `src/` (including M3–M5 financial logic, Dexie schema `v2`, `ledgerCoordinator.ts`, `recoverySchema.ts`, and `backupExporter.ts`/`backupImporter.ts`).
- `package.json`, `bun.lock`, dependencies, Android files, and CI config.

---

## 3. Commands Actually Executed & Results

Command executed (exit code **0**):
```bash
bun run lint && bun run typecheck:tests && bunx vitest run tests/unit/coordinationCoverageAudit.test.ts && bun run test:integrity && bun run build
```

- **`bun run lint` (`tsc --noEmit`):** PASS (0 errors)
- **`bun run typecheck:tests` (`tsc --noEmit -p tsconfig.test.json`):** PASS (0 errors)
- **`tests/unit/coordinationCoverageAudit.test.ts`:** PASS (**3/3 tests**, 104ms)
- **`bun run test:integrity`:** PASS (**2/2 files, 21/21 tests** — `m3m5IntegrityHardening.test.ts`: 12 passed, 215ms; `m3m5FinalConsistencyPatch.test.ts`: 9 passed, 167ms)
- **`bun run build` (`vite build`):** PASS (built in 682ms; `1695 modules transformed`; `dist/index.html` 1.00 kB, `dist/assets/index-rm-c8sJh.css` 32.96 kB, `dist/assets/index-Dry9zji1.js` 787.09 kB). Same pre-existing non-blocking Vite warnings (`__dirname` in `vite.config.ts` and chunk > 500 kB).

*(Note: `bun run test` was not re-run in this turn; pre-existing missing `@testing-library/react` still affects `tests/unit/appShell.test.tsx` and `tests/unit/tripsAndFriendsUi.test.tsx`.)*

---

## 4. Final Confirmations

- Destructive restore is **not** implemented or enabled.
- M6.3.3 has **not** started.
- Stopping here to await owner review.

# M6.2 Detailed Technical Design Report (Rev 3 — Final Refinement)

**Date:** 2026-12-25  
**Revision:** **Rev 3**  
**M6.1 Status:** CLOSED (2026-12-24).  
**M6.2 Status:** **OPEN (Ready for Final Owner Approval)**.  
**M6.3 Status:** **NOT STARTED — BLOCKED** *(no implementation authorized)*.  
**Task Type:** Documentation-only.

### Revision History
- **Rev 1 (2026-12-25):** Initial M6.2 design draft (`backupSchemaVersion: 2`, SHA-256 canonicalization, legacy v1 assessment, validation pipeline, atomic replacement, UX flow, test strategy, `M6.2-OD-01`–`08`).
- **Rev 2 (2026-12-25):** Owner approvals `OD-05` & `OD-09`; dedicated recovery DB; 3-phase atomic transaction; revised `APP_VERSION` policy; strengthened cross-tab detection.
- **Rev 3 (2026-12-25):** Cross-tab Web Locks shared/exclusive coordination + 18-path repository scope + dual-source `restoreGeneration` marker; consistent 7-store `'r'` capture & `READY` durability gate; complete independent recovery snapshot envelope (excluding mutable lifecycle fields from SHA-256); owner-approved `APP_VERSION = "0.0.0"` dev-version policy; explicit IndexedDB vs. application-safeguard boundary.

---

## 1. Cross-Tab Write Safety Assessment (`OD-08`)

- **Reassessment:** Warnings, `BroadcastChannel`, `localStorage` tokens, and `visibilitychange`/`focus`/`pageshow` listeners alone **cannot** prevent a stale tab from writing old application state after restore. **IndexedDB transaction serialization alone also does not prevent stale writes** — it prevents interleaving inside a single tx, not a stale tab writing inside a *new* tx after restore commits.
- **Proposed Web Locks design (`'ssb-ledger-mutation'`):**
  - Ordinary mutations: **`mode: 'shared'`** (preserves concurrency between normal reads/writes while IndexedDB serializes overlapping writes).
  - Restore & recovery: **`mode: 'exclusive'`** spanning **Phase 1 Step 12 → Phase 2 → Phase 3** (never held during user review / typing `REPLACE`). Concurrent restore requests use `ifAvailable: true` and fail immediately with *"Another tab is currently restoring a backup."*
  - **Stale-tab write guard *inside* the lock:** Compare tab's `mountedRestoreGeneration` against the latest authoritative marker *before* opening the IndexedDB write tx; on mismatch throw `StaleTabSessionError` and prompt/force reload with zero DB write.
- **Dual source of truth:** Store authoritative monotonic `{ restoreGeneration, lastRestoreId, lastCompletedAt }` in recovery DB **`meta`** store (key `'restoreState'`), keeping production Dexie **`v2`** untouched. Mirror to `localStorage` only as a fast cache — clearing `localStorage` cannot erase the authoritative marker.
- **Unsupported environments (no `navigator.locks`):** Fall back to close-other-tabs warning + pre-mutation generation check (`meta` + `localStorage`) + IndexedDB `rw` serialization + best-effort `BroadcastChannel` + `visibilitychange`/`focus`/`pageshow`. A narrow millisecond race window remains if Web Locks is absent.

---

## 2. Repository Coordination Requirements (M6.3 Scope — NOT Implemented Now)

Verified directly in `src/data/repositories/dexieRepositories.ts` and `src/data/database/schema.ts`. A **complete** stale-write guarantee requires wrapping all **18 existing mutation paths** inside a shared `runCoordinatedMutation()` helper during M6.3:
- **`DexieTripRepository` (2):** `create`, `update`
- **`DexieFriendRepository` (6):** `create`, `update`, `archive`, `restore`, `addToTrip`, `createAndAddToTrip`
- **`DexieExpenseRepository` (5):** `create`, `update`, `softDelete`, `restore`, `saveAtomic`
- **`DexieSettlementRepository` (4):** `create`, `softDelete`, `restore`, `save`
- **`src/data/database/schema.ts` (1):** `ensureSeedCategories` (invoked by `DexieDatabaseHealthRepository.getHealthSnapshot()`)
- Plus future `DexieBackupRepository` restore/recovery writes.

*Without integrating these ordinary write paths in M6.3, a complete cross-tab stale-write guarantee cannot be achieved.*

---

## 3. Recovery Snapshot Consistency (`smart-split-bills-recovery-db`)

1. Acquire **exclusive Web Lock** `'ssb-ledger-mutation'` (prevents concurrent ordinary writes/restores between capture and Phase 2).
2. Open **one read-only (`'r'`) Dexie transaction** across all 7 production stores (`[trips, friends, tripFriends, categories, expenses, expenseParticipants, settlements]`) and read all 7 via `toArray()`. IndexedDB guarantees a single consistent point-in-time snapshot.
3. Close the `'r'` tx *before* CPU work: build envelope, compute `recordCounts`, and compute canonical SHA-256.
4. Write snapshot with **`status: 'CREATING'`** in a separate `rw` tx on `smart-split-bills-recovery-db` (durable commit #1).
5. In a separate `'r'` tx on `smart-split-bills-recovery-db`, read back the snapshot, verify all 7 stores exist, all 7 declared counts match, and recomputed SHA-256 matches `integrity.sha256`.
6. **ONLY after steps 1–5 succeed AND step 4 durably committed:** update `status` → **`'READY'`** in a recovery DB `rw` tx (durable commit #2).

**Failures:** Capture error (1–2), `QuotaExceededError` (4), validation mismatch (5), or crash before `READY` all **cancel restore before Phase 2** and leave `smart-split-bills-db` completely untouched.

---

## 4. Recovery Snapshot Envelope *(PROPOSED / NOT APPROVED / NOT IMPLEMENTED)*

Completely independent of `backupSchemaVersion` (`2`), Dexie schema version (`2`), and `APP_VERSION` (`"0.0.0"`):

- `recoveryFormatId`: `"smart-split-bills-recovery-snapshot"`
- `recoverySchemaVersion`: `1`
- `snapshotId` (UUIDv4, primary key), `restoreId` (UUIDv4), `createdAt` (ISO UTC), `sourceAppVersion` (`"0.0.0"`), `sourceDexieSchemaVersion` (`2`)
- `status`: `'CREATING' | 'READY' | 'RESTORE_IN_PROGRESS' | 'POST_COMMIT_VERIFIED' | 'RESTORE_FAILED' | 'VALIDATION_FAILED'`
- `statusUpdatedAt`: ISO UTC
- `recordCounts` (7 stores), `data` (7 stores verbatim)
- `integrity`: `{ algorithm: "SHA-256", canonicalization: "sorted-keys-utf8-no-ws-v1", sha256: "<64 lowercase hex>" }`
- **Mutable-field exclusion:** Hash omits **`integrity`**, **`status`**, and **`statusUpdatedAt`** so lifecycle transitions never invalidate the snapshot checksum.

---

## 5. Recovery Lifecycle & Cleanup

- `CREATING` → `READY` *(only after durable commit + read-back verify)*
- `CREATING` → `VALIDATION_FAILED` *(safe to delete; Phase 2 never started)*
- `READY` → `RESTORE_IN_PROGRESS` *(immediately before Phase 2)*
- `RESTORE_IN_PROGRESS` → `POST_COMMIT_VERIFIED` *(only after Phase 3 verification succeeds)*
- `RESTORE_IN_PROGRESS` → `RESTORE_FAILED` *(on Phase 2 abort or Phase 3 failure)*
- **Abandoned snapshot detection:** Startup scan flags `RESTORE_IN_PROGRESS` / `RESTORE_FAILED` with a non-destructive recovery banner. `CREATING` / `VALIDATION_FAILED` entries are safe to clean.
- **Retention:** Never delete the only known-good snapshot before Phase 3 succeeds. Keep `POST_COMMIT_VERIFIED` temporarily through reload until user dismisses or next snapshot/export replaces it (exact grace window decided in M6.3).

---

## 6. `APP_VERSION` Policy (`OD-03` — Owner-Approved Clarification)

- Current `package.json` version is **`"0.0.0"`** — use `"0.0.0"` verbatim as the development build version until a genuine release version is assigned.
- **Do not invent `"0.6.0"`** or any arbitrary bump. No `package.json` modification authorized or performed.
- All four versions remain independent: **`APP_VERSION` (`"0.0.0"`)**, **`backupSchemaVersion` (`2`)**, **`recoverySchemaVersion` (`1`)**, and **Dexie schema version (`2`)**.

---

## 7. Final 3-Phase Atomic Transaction Sequence

- **Phase 1 (Pre-Transaction, 12 steps, zero production DB write):** Size check (≤ 25 MB, `OD-05`) & JSON parse → `formatId` & `backupSchemaVersion === 2` (reject `v1`, `OD-02`) → Draft 2020-12 strict schema (`OD-04`) → 7-store field/type/date/currency checks → duplicate IDs, composite uniqueness & referential integrity → financial invariants (`ASSUMP-001`–`004` + `calculateTripBalances`) → counts & independent caps (≤ 100k total, ≤ 50k per store) → SHA-256 verify (`OD-01`) → immutable `ValidatedRestorePlan` → preview + close-other-tabs warning + typed **`REPLACE`** confirmation (`OD-06`) → exclusive Web Lock + consistent 7-store `'r'` snapshot → durable `CREATING` → read-back verify → `READY` → `RESTORE_IN_PROGRESS`.
- **Phase 2 (Single 7-Store `rw` Transaction on `smart-split-bills-db`):** Clear child-to-parent → `bulkAdd` parent-to-child → verify all 7 `.count()` values inside same tx → lightweight sanity checks only (no hashing/serialization inside tx) → abort on any error → commit only if every mandatory check passes.
- **Phase 3 (Independent Post-Commit Verification):** Re-read all 7 stores → verify counts → run independent `calculateTripBalances` checks per trip → verify consistency → **only then** bump `restoreGeneration` in recovery DB `meta` (mirror to `localStorage`), mark snapshot `POST_COMMIT_VERIFIED`, release Web Lock, send best-effort `BroadcastChannel`, and execute `window.location.reload()` (`OD-07`).
- **If Phase 3 fails:** **No automatic post-commit rollback exists in IndexedDB.** Preserve snapshot (`RESTORE_FAILED`), show critical alert, replay snapshot through the exact same Phase 2 atomic transaction + independent Phase 3 verification.

**Guarantee Boundary:**
- *IndexedDB guarantees:* Single-tx atomicity & pre-commit rollback, unique index enforcement, overlapping `rw` tx serialization, consistent single `'r'` tx snapshot, durability post-commit (OS/device permitting).
- *Application safeguards:* Web Locks coordination, `restoreGeneration` stale-tab check, `BroadcastChannel` + visibility/focus detection, SHA-256 corruption check, separate recovery DB snapshot, Phase 3 verification.

---

## 8. Remaining Technical Limitations

- Shared browser origin quota between `smart-split-bills-db` and `smart-split-bills-recovery-db` (clearing site data or device loss wipes both).
- Unsupported Web Locks environments retain a narrow millisecond cross-tab race window.
- ~3–5× peak memory overhead on 25 MB backups in mobile WebViews.
- Unkeyed SHA-256 detects corruption only, **not** authenticity/origin.
- Plaintext JSON exports contain financial data (requires manager care).
- Post-commit anomalies cannot auto-rollback; recovery relies on the retained snapshot or external backup.
- Deferred M6.3 implementation details: `runCoordinatedMutation()` wrapping of 18 write paths, `POST_COMMIT_VERIFIED` cleanup grace window, Vite `APP_VERSION` define wiring, and updating legacy `BackupRepository` stub in `src/data/repositories/interfaces.ts`.

---

## 9. Exact Documentation Files Modified

- `docs/BACKUP_RESTORE.md` *(Rev 3)*
- `docs/DECISIONS_AND_ASSUMPTIONS.md` *(Rev 3)*
- `docs/ROADMAP.md` *(Rev 3)*
- `docs/CHANGELOG.md` *(Rev 3)*
- `docs/reports/M6_2_BACKUP_FORMAT_DESIGN_REPORT.md` *(Rev 3 — this report)*

*(No production `.schema.json` file created. Frozen `docs/schemas/backup-format-v1.schema.json` untouched.)*

---

## 10. Confirmation of No Implementation Changes

Confirmed: Zero application source code, React components, Dexie schema (`v2`), migrations, backup/restore code, recovery snapshot code, Web Locks, `BroadcastChannel`, `package.json`, `bun.lock`, dependencies, tests, M3–M5 financial logic, or Android workspace files were modified. No tests or builds were run.

---

## 11. Git Status

**NOT AVAILABLE** — `/app/applet` contains no `.git` directory. No commit or push was attempted or claimed.

---

## 12. Readiness for Final Owner Approval

**YES — M6.2 Rev 3 is ready for final owner approval.**  
**M6.2 remains OPEN. M6.3 remains NOT STARTED and BLOCKED.** No implementation is authorized. Stopping here for owner review.

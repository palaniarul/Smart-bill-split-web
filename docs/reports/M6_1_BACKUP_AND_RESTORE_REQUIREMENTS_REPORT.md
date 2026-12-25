# M6.1 Completion Report — Backup and Restore Requirements & Design

**Date:** 2026-12-24  
**Milestone:** **M6.1 — Formally Approved & Closed**  
**Next Milestone:** **M6.2 — Detailed Technical Design** *(no implementation until M6.2 design is approved)*  
**Task Type:** Documentation-only.

---

## 1. Files Inspected

- `README.md`
- `docs/` directory listing
- `docs/BACKUP_RESTORE.md`
- `docs/ROADMAP.md`
- `docs/DECISIONS_AND_ASSUMPTIONS.md`
- `docs/CHANGELOG.md`
- `docs/schemas/backup-format-v1.schema.json` *(inspected only; left frozen & unchanged)*

---

## 2. Documentation Files Modified / Created

| File | Action | Summary |
|---|---|---|
| `docs/BACKUP_RESTORE.md` | Modified | Replaced M0 baseline draft with the complete owner-approved M6.1 requirements, architectural constraints, 7-store scope, versioned JSON requirements, full-replacement restore workflow, validation requirements, safety guarantees, out-of-scope list, and deferred M6.2 design items. |
| `docs/ROADMAP.md` | Modified | Updated status banner (`M0–M5 Closed \| M6.1 Formally Approved & Closed \| Next Milestone: M6.2`) and expanded M6 section with M6.1 closure, M6.2 next-step gate, and Dexie v2 constraint. |
| `docs/DECISIONS_AND_ASSUMPTIONS.md` | Modified | Updated status banner; added `CD-17` through `CD-21` recording approved M6.1 decisions; moved `OD-003` to Resolved (`FULL REPLACEMENT ONLY`); scoped `OD-006` to M6.2 concrete JSON Schema & integrity metadata design; updated `OD-007` target milestone. |
| `docs/CHANGELOG.md` | Modified | Added M6.1 documentation-only closure entry under `[Unreleased]`. |
| `docs/reports/M6_1_BACKUP_AND_RESTORE_REQUIREMENTS_REPORT.md` | Created | This M6.1 completion report. |

---

## 3. Decisions Documented

1. **Backup scope (`CD-17`):** Complete application backup covering all 7 Dexie v2 stores — `trips`, `friends` (including archived), `tripFriends`, `categories`, `expenses` (including soft-deleted), `expenseParticipants`, and `settlements` (including soft-deleted) — preserving original IDs, relationships, timestamps, currency settings, split methods, individual shares, archived states, and historical records without recalculation or identity merging.
2. **Backup format (`CD-18`):** Versioned JSON (`smart-split-bills-backup-YYYY-MM-DD.json`) containing format identifier, **independent backup schema version** (decoupled from Dexie schema version), app version, export timestamp, complete database contents, declared record counts, and integrity metadata.
3. **Restore strategy (`CD-19` / `OD-003` resolved):** **FULL REPLACEMENT ONLY** in M6 MVP: accept file → parse & validate → display details & replacement impact → explicit user confirmation → atomic replacement → verify restored data → refresh app. No merge, partial restore, selective restore, or automatic duplicate resolution.
4. **Validation requirements:** File format, backup schema version, required fields/types, duplicate IDs, referential integrity, participant/share consistency, deterministic equal-split rules (`ASSUMP-001`), strictly positive custom shares summing exactly to total (`ASSUMP-002`), settlement amounts/references/status (`ASSUMP-003`), currency code & exponent, safe-integer limits (`ASSUMP-004`), and declared record counts vs. actual contents. Reject invalid/unsupported backups before touching the database.
5. **Mandatory safety requirements (`CD-20`):** Atomic all-or-nothing restore, no silent overwrites, zero mutation on failure, no unsupported-version migration by guesswork, no M3–M5 financial logic changes, offline-only operation, zero external transmission, and no destructive DB schema changes without separate approval.
6. **Out of scope (`CD-21`):** Cloud backup/sync, automatic scheduled backups, multi-device sync, merge restoration, selective restoration, friend accounts/login, and automatic Google Drive uploads.
7. **Architectural constraints:** Dexie schema remains **v2** unless a separately justified migration is approved; backup schema version is independent of Dexie schema version; full replacement restore only; **no implementation until M6.2 design is approved**.

---

## 4. Verification of Restrictions

- **No application code changed:** Confirmed — zero edits under `src/`, `public/`, `tests/`, or root config files.
- **No Dexie schema or migrations changed:** Confirmed — Dexie remains at `v2`; `docs/schemas/backup-format-v1.schema.json` remains frozen untouched.
- **No dependencies installed or updated:** Confirmed — `package.json` and `bun.lock` untouched.
- **No backup/restore or M6.2 implementation started:** Confirmed.
- **No M3–M5 financial logic modified:** Confirmed.
- **No Android workspace modified:** Confirmed.
- **No tests or builds run:** Confirmed — skipped intentionally because this was a documentation-only task.

---

## 5. Git Status & Commit Details

- **Git status / commit:** **NOT AVAILABLE** — this isolated AI Studio workspace (`/app/applet`) does not contain a `.git` directory, so Git status, diff, commit, and push cannot be verified here. No commit or push was attempted or claimed.

---

## 6. Unresolved Items (Deferred to M6.2 Design / Future Milestones)

- **`OD-006` (M6.2 design scope):** Finalize concrete backup JSON Schema file (Draft 2020-12), exact backup schema version number, format identifier constant, offline integrity checksum/metadata algorithm, legacy M0 `backup-format-v1` handling policy, and UI/refresh flow.
- **`OD-002` (GitHub remote):** External monorepo/remote configuration remains outside this workspace.
- **`OD-007` (Before M7):** Trip archive/delete lifecycle UI remains open.
- **Android auto-backup rules (Before M7):** Review `backup_rules.xml` and `data_extraction_rules.xml` prior to Android release.

---

**M6.1 is formally CLOSED. M6.2 (Detailed Technical Design) is ready to begin — stopped here awaiting owner go-ahead.**

# Smart Split Bills

**One manager. Multiple friends. One trustworthy trip ledger.**

Smart Split Bills is a trip-based, offline-first shared-expense manager where one trip manager tracks trips, friends, expenses, settlements, reports, and manual backups for a group. Friends do not require accounts or logins in the MVP.

> **Current Status:** `M0–M6 — Formally Closed` | `M7.1–M7.4 — Automated Release Hardening Complete (2026-12-25; Awaiting Review)`  
> **Approved Architecture (`OD-001`):** Option B — Web-first **React 19 + TypeScript (strict) + Vite 8 + Tailwind CSS v4 + PWA + Dexie 4 (IndexedDB v2) + Vitest**, deployed via **Vercel**, with **Capacitor** config for future Android packaging (`M7.5`).  
> **Package Manager:** **Bun** (`bun.lock`).

---

## Core Product Principles

1. **Integer minor-unit arithmetic only** — Never use floating-point math for money (`₹125.50` = `12550` paise).
2. **Independent payer and participants** — Payer does not need to be a participant.
3. **Historical integrity** — Date-only values stored as `YYYY-MM-DD`; friends with financial history are archived, never permanently deleted.
4. **Ledger-derived balances & reports** — Balances and charts are always computed from underlying expenses and settlements.
5. **Explicit settlements** — Opening a UPI payment link never automatically confirms or records a settlement.
6. **Offline-first & separate storage warning** — Browser IndexedDB and Capacitor Android WebView IndexedDB are **separate local databases** and do **not** automatically synchronize. Manual versioned JSON backup (**Backup Format v2**, all 7 Dexie v2 stores, canonical SHA-256 integrity, recovery snapshot protection via `smart-split-bills-recovery-db` v1) is the MVP bridge.
7. **Evidence-based milestones** — Every milestone produces a verifiable Markdown report under `docs/reports/`.

---

## Documentation Index

| Document | Purpose |
|---|---|
| [GEMINI_PROJECT_INSTRUCTIONS.md](GEMINI_PROJECT_INSTRUCTIONS.md) | Working rules, M0–M8 workflow, and Web/Capacitor guardrails |
| [docs/PRODUCT_REQUIREMENTS.md](docs/PRODUCT_REQUIREMENTS.md) | Confirmed owner decisions, MVP scope, and non-goals |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Web-first layered architecture, Dexie abstraction, and Capacitor readiness |
| [docs/DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md) | Dexie/IndexedDB v2 schema, app-level FK/CHECK enforcement, indexes, and migrations |
| [docs/FINANCIAL_RULES.md](docs/FINANCIAL_RULES.md) | Minor-unit rules, sign convention, remainder policy, and 9 invariants |
| [docs/BACKUP_RESTORE.md](docs/BACKUP_RESTORE.md) | Backup Format v2 export/import pipeline, recovery database, and atomic restore safeguards |
| [docs/SECURITY_PRIVACY.md](docs/SECURITY_PRIVACY.md) | Local-only privacy, UPI safety, and future cloud security gate |
| [docs/TEST_STRATEGY.md](docs/TEST_STRATEGY.md) | Vitest + `fake-indexeddb` + UI testing strategy and 20 edge cases |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Milestones M0–M8 with scopes and acceptance criteria |
| [docs/DECISIONS_AND_ASSUMPTIONS.md](docs/DECISIONS_AND_ASSUMPTIONS.md) | Confirmed decisions, working assumptions, and open decisions |
| [docs/FOLDER_STRUCTURE.md](docs/FOLDER_STRUCTURE.md) | Web-first M0 layout and M1+ repository layout |
| [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md) | Pre-release verification gates for Vercel Web/PWA and Capacitor Android |
| [docs/CHANGELOG.md](docs/CHANGELOG.md) | Milestone and baseline change history |
| [docs/schemas/backup-format-v1.schema.json](docs/schemas/backup-format-v1.schema.json) | Frozen Draft 2020-12 JSON Schema for legacy v1 manual backups |
| [docs/reports/REPORT_TEMPLATE.md](docs/reports/REPORT_TEMPLATE.md) | Standardized 25-section milestone report template |
| [docs/reports/M6_3_4_FINAL_ACCEPTANCE_REPORT.md](docs/reports/M6_3_4_FINAL_ACCEPTANCE_REPORT.md) | M6 final acceptance report (closed) |
| [docs/reports/M7_RELEASE_HARDENING_REPORT.md](docs/reports/M7_RELEASE_HARDENING_REPORT.md) | M7.1–M7.4 automated release hardening report |

---

## Verification Commands

```bash
# Strict TypeScript check (src/)
bun run lint

# Type-check test suite (including unit tests)
bun run typecheck:tests

# Full Vitest suite (21 files: unit, integration, UI, coordination audit, SW audit)
bun run test

# Focused M3-M5 financial integrity gate
bun run test:integrity

# Production Vite build (dist/)
bun run build
```

---

## Deployment & Next Steps

1. **Web / Vercel (`M7.6`):** Deploy `dist/` via Vercel using `vercel.json` (`bun run build`, SPA rewrite rules, security headers, and `no-cache` on `/sw.js`), then complete manual browser, multi-tab, offline PWA update, and real-trip acceptance testing.
2. **Android / Capacitor (`M7.5`):** Initialize the `android/` workspace, run `bunx cap sync android`, and verify persistence, UPI handoff, and backup export/import on a physical Android device.

# Smart Split Bills

**One manager. Multiple friends. One trustworthy trip ledger.**

Smart Split Bills is a trip-based, offline-first shared-expense manager where one trip manager tracks trips, friends, expenses, settlements, reports, and manual backups for a group. Friends do not require accounts or logins in the MVP.

> **Current Status:** `M0 — Closed (2026-12-24)` | `M1 — Application Foundation Complete (Awaiting Review)`  
> **Approved Architecture (`OD-001`):** Option B — Web-first **React + TypeScript (strict) + Vite + Tailwind CSS v4 + PWA + Dexie (IndexedDB) + Vitest + ESLint + Prettier**, deployed to **Vercel**, with **Capacitor** config for future Android packaging.  
> **Scope Gate:** Foundation only — no M2+ trip/friend/expense/settlement CRUD or financial calculation engines yet.

---

## Core Product Principles

1. **Integer minor-unit arithmetic only** — Never use floating-point math for money (`₹125.50` = `12550` paise).
2. **Independent payer and participants** — Payer does not need to be a participant.
3. **Historical integrity** — Date-only values stored as `YYYY-MM-DD`; friends with financial history are archived, never permanently deleted.
4. **Ledger-derived balances & reports** — Balances and charts are always computed from underlying expenses and settlements.
5. **Explicit settlements** — Opening a UPI payment link never automatically confirms or records a settlement.
6. **Offline-first & separate storage warning** — Browser IndexedDB and Capacitor Android WebView IndexedDB are **separate local databases** and do **not** automatically synchronize. Manual versioned JSON backup (`backup-format-v1`) is the MVP bridge.
7. **Evidence-based milestones** — Every milestone (and prompt execution) produces a verifiable Markdown report under `docs/reports/` suitable for independent ChatGPT review.

---

## Documentation Index

| Document | Purpose |
|---|---|
| [GEMINI_PROJECT_INSTRUCTIONS.md](GEMINI_PROJECT_INSTRUCTIONS.md) | Working rules, M0–M8 workflow, and Web/Capacitor guardrails |
| [docs/PRODUCT_REQUIREMENTS.md](docs/PRODUCT_REQUIREMENTS.md) | Confirmed owner decisions, MVP scope, and non-goals |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Web-first layered architecture, Dexie abstraction, and Capacitor readiness |
| [docs/DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md) | Dexie/IndexedDB schema, app-level FK/CHECK enforcement, indexes, and migrations |
| [docs/FINANCIAL_RULES.md](docs/FINANCIAL_RULES.md) | Minor-unit rules, sign convention, remainder policy, and 9 invariants |
| [docs/BACKUP_RESTORE.md](docs/BACKUP_RESTORE.md) | Versioned JSON export/import pipeline and atomic restore safeguards |
| [docs/SECURITY_PRIVACY.md](docs/SECURITY_PRIVACY.md) | Local-only privacy, UPI safety, and future cloud security gate |
| [docs/TEST_STRATEGY.md](docs/TEST_STRATEGY.md) | Vitest + `fake-indexeddb` + UI testing strategy and 20 edge cases |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Milestones M0–M8 with scopes and acceptance criteria |
| [docs/DECISIONS_AND_ASSUMPTIONS.md](docs/DECISIONS_AND_ASSUMPTIONS.md) | Confirmed decisions, working assumptions, and open decisions |
| [docs/FOLDER_STRUCTURE.md](docs/FOLDER_STRUCTURE.md) | Web-first M0 layout and M1+ repository layout |
| [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md) | Pre-release verification gates for Vercel Web/PWA and Capacitor Android |
| [docs/CHANGELOG.md](docs/CHANGELOG.md) | Milestone and baseline change history |
| [docs/schemas/backup-format-v1.schema.json](docs/schemas/backup-format-v1.schema.json) | Draft 2020-12 JSON Schema for v1 manual backups |
| [docs/reports/REPORT_TEMPLATE.md](docs/reports/REPORT_TEMPLATE.md) | Standardized 25-section milestone report template |
| [docs/reports/M0_ANDROID_TEMPLATE_BASELINE_REPORT.md](docs/reports/M0_ANDROID_TEMPLATE_BASELINE_REPORT.md) | Archived historical report from the preserved Android template workspace |
| [docs/reports/M0_DOCUMENTATION_BASELINE_REPORT.md](docs/reports/M0_DOCUMENTATION_BASELINE_REPORT.md) | Web-first M0 documentation baseline report (preserved) |
| [docs/reports/M0_CORRECTION_REVIEW_REPORT.md](docs/reports/M0_CORRECTION_REVIEW_REPORT.md) | M0 independent review correction report (preserved) |
| [docs/reports/M1_APPLICATION_FOUNDATION_REPORT.md](docs/reports/M1_APPLICATION_FOUNDATION_REPORT.md) | M1 application foundation report |

---

## Verification Commands (M1)

```bash
# Strict TypeScript check
npm run typecheck

# ESLint (incl. src/domain import isolation) & Prettier check
npm run lint
npm run format:check

# Vitest unit, fake-indexeddb integration & UI tests
npm test

# Production Vite build (dist/)
npm run build

# Validate docs, internal links & Draft 2020-12 backup schema
npm run validate:docs

# Validate shell hook and safe push script syntax
bash -n .githooks/post-commit && bash -n scripts/safe-commit-push.sh
```

---

## GitHub & Deployment Setup

This standalone Web-first baseline directory is staged cleanly alongside the preserved Android-only template workspace. When ready to publish as its own standalone repository:
1. Initialize Git inside `smart-split-bills-web/` (or copy its contents into a new GitHub repo named `smart-split-bills`).
2. Connect the remote branch (`OD-002`) and optionally enable `git config core.hooksPath .githooks`.
3. Connect the repository to **Vercel** during M1/M7 for responsive Web/PWA deployment.

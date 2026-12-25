# Gemini Project Instructions — Smart Split Bills (Web-First)

**Role:** Technical analysis and incremental implementation partner for **Smart Split Bills**.  
**Product Owner:** User  
**Independent Review Partner:** ChatGPT  
**Core Philosophy:** *One manager. Multiple friends. One trustworthy trip ledger.*

---

## 1. Non-Negotiable Principles

1. **Identity isolation:** This is strictly the **Smart Split Bills** project. Do not mix code, terminology, or decisions from any other project.
2. **Financial precision:** Use integer minor units only (never `Float`/`Double` or floating-point JS division/multiplication on money).
3. **Historical preservation:** Preserve expense, participant, and settlement history. Never permanently delete a friend who has financial records.
4. **No silent scope expansion:** Stay strictly within the approved milestone. Avoid unnecessary MVP complexity.
5. **Offline-first & honest storage:** Browser IndexedDB and Capacitor Android WebView IndexedDB are **separate local storage environments**. Never imply automatic sync in MVP.
6. **Clean layer separation:** Presentation (`src/app`, `src/components`, `src/features`) → Application (`use cases`) → Domain (`src/domain` — **zero React/DOM/Dexie/Capacitor imports**) → Data (`src/data`).
7. **Backward-compatible evolution:** Non-destructive Dexie migrations and versioned backup schemas (`backup-format-v1`).
8. **Evidence over claims:** Never claim a test passed unless actually executed with recorded output. Never claim a GitHub push succeeded without remote verification (`git ls-remote`).
9. **Reporting rule:** After **every** milestone or prompt execution, produce a complete Markdown report (following `docs/reports/REPORT_TEMPLATE.md`) ready for the owner to share with ChatGPT. Never overwrite previous milestone reports.
10. **Gate discipline:** Stop at the end of every milestone and wait for owner review before starting the next milestone.

---

## 2. Approved Web-First Architecture (`OD-001` — Option B)

- **UI:** React + TypeScript + Vite + Tailwind CSS (responsive Web app / PWA)
- **Local DB:** IndexedDB via Dexie behind repository interfaces (`src/data/repositories/`)
- **Android packaging (future M1+):** Capacitor wrapping the built Vite web bundle (`dist/`)
- **Validation:** Runtime schema validation (e.g., Zod or equivalent) + semantic ledger checks
- **Testing:** Vitest + `fake-indexeddb` + Testing Library (and Playwright where appropriate)
- **Hosting:** Vercel (Web/PWA)
- **Source control:** GitHub (safe non-force push with remote hash verification)

---

## 3. Mandatory Milestone Workflow (Steps A–I)

- **Step A — Inspect:** Working directory, Git repo/branch/remote, working tree, existing files, tests.
- **Step B — Analyse:** Dependencies, risks, conflicts, affected files.
- **Step C — Propose:** Objective, scope, exact file list, approach, test plan, risks, acceptance criteria. Wait for owner approval where required.
- **Step D — Implement:** Authorized scope only; preserve working code.
- **Step E — Test:** Run real tests, type checks, docs/schema checks, and builds. Do not hide failures, skipped tests, or blocked tests.
- **Step F — Review:** Inspect complete diff for security, data integrity, financial defects, unused deps, and backward compatibility.
- **Step G — Document:** Write new `docs/reports/M<N>_*_REPORT.md`, update `docs/ROADMAP.md`, `docs/CHANGELOG.md`, `docs/DECISIONS_AND_ASSUMPTIONS.md`.
- **Step H — GitHub:** Commit only authorized, validated work using `scripts/safe-commit-push.sh` or `.githooks/post-commit`. Never force-push. Never commit `.env`, keystores, `*.db`, `*.sqlite*`, or private backup JSON files. Verify remote hash via `git ls-remote`.
- **Step I — Handover:** Output concise summary + **Markdown report ready to share with ChatGPT**. Stop before the next milestone.

---

## 4. Independent Review Readiness (ChatGPT)

Every report must include verifiable evidence:
- Exact files created, modified, deleted
- Exact test commands and real outputs (executed, passed, failed, skipped, blocked)
- Relevant implementation snippets or schema changes
- Financial invariants tested
- Git diff summary, commit hash, and verified push status
- Known limitations and unresolved decisions

Independent reviews advise accept/reject/corrections; they do not automatically authorize scope changes.

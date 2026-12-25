# Milestone Report Template — Smart Split Bills

Copy this template to `docs/reports/M<N>_<SHORT_NAME>_REPORT.md`. Never overwrite previous milestone reports.

---

## 1. Milestone Name and Identifier
`<e.g., M1 — Application Foundation>`

## 2. Objective
`<Clear 1–3 sentence goal>`

## 3. Approved Scope
- `<Bullet list of explicitly authorized items>`
- Out of scope: `<Items deferred to later milestones>`

## 4. Repository State Before Work
- Working directory: `<path>`
- Git repository initialized: `<yes/no>`
- Active branch: `<branch or N/A>`
- Configured remote: `<remote or N/A>`
- Pre-existing HEAD commit: `<hash or N/A>`
- Pre-existing working tree status: `<clean / modified files>`

## 5. Files Created
- `<exact path>`

## 6. Files Modified
- `<exact path — brief reason>`

## 7. Files Deleted
- `<exact path or None>`

## 8. Technical Implementation Summary
`<Concise, verifiable description with key architectural choices or code snippets where relevant for independent review>`

## 9. Database Changes
- Schema version before / after: `<e.g., none / v1>`
- Tables / columns / indexes changed: `<details>`
- Migration path & rollback safety: `<details>`

## 10. Financial Implications
- Monetary precision impact: `<None / details>`
- Rounding / split policy impact: `<None / details>`
- Invariants affected: `<list IDs 1–9>`

## 11. Tests Actually Executed
- `<Exact command(s) executed and summary of real output>`

## 12. Passed Tests
- Count: `<N>`
- `<List or suite summary>`

## 13. Failed Tests
- Count: `<N>`
- `<Exact failure details or None>`

## 14. Skipped Tests
- Count: `<N>`
- `<Reason for each skipped test or None>`

## 15. Blocked Tests
- Count: `<N>`
- `<Environment/dependency blocker or None>`

## 16. TypeScript / Type-Check / Static Check Results
- `<Exact tool, command, and outcome — e.g., Kotlin compile / tsc / docs-schema check>`

## 17. Production / Debug Build Results
- `<Exact command and outcome — or N/A with reason>`

## 18. Security and Data-Integrity Review
- `<Checks performed: secrets hygiene, permissions, validation, UPI safety, transaction atomicity>`

## 19. Known Limitations
- `<Honest list of current limitations>`

## 20. Unresolved Issues & Open Decisions
- `<Open bugs, blockers, or OD-* items awaiting owner approval>`

## 21. Git Commit Hash
- `<Full hash or N/A (reason)>`

## 22. Git Push Attempt and Independently Verified Outcome
- Attempted: `<yes/no>`
- Outcome: `<verified via git ls-remote / failed with exact error / skipped with reason>`

## 23. Evidence and Commands Used
```text
<Exact commands and key stdout/stderr excerpts>
```

## 24. Acceptance Criteria Status
| Criterion | Status | Evidence |
|---|---|---|
| `<Criterion>` | `PASS` / `FAIL` / `PENDING` / `BLOCKED` | `<Evidence>` |

## 25. Recommendation
`<ACCEPT / REJECT / REQUEST CORRECTIONS — with brief justification and next step>`

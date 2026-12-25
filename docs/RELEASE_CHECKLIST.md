# Release Checklist — Smart Split Bills (Web-First + Capacitor)

**Status:** M0–M6 Closed | **M7.1–M7.4 Automated Hardening Complete (2026-12-25)** — Manual browser, Vercel live deploy, and Capacitor Android (`M7.5`–`M7.6`) pending.

---

## 1. Financial Integrity Gate
- [x] Zero floating-point arithmetic in `src/domain/` and input parsing (automated M3–M5 suites)
- [x] All 9 mandatory financial invariants pass in Vitest (`bun run test:integrity`: 21/21 passed)
- [x] Deterministic equal-split remainder (`friendId` code-unit asc) verified
- [x] Custom split ±1 paisa mismatch rejected with exact delta; zero shares rejected
- [x] Payer-excluded and payer-included scenarios verified
- [x] Atomic expense edit rollback verified under injected failure test (`fake-indexeddb`)
- [x] All balance views and charts derive from ledger and reconcile to `0`

## 2. Historical Data & Friend Rules Gate
- [x] Date-only `YYYY-MM-DD` values show zero UTC timezone shift (never `toISOString().slice(0, 10)`)
- [x] Historical dates before trip start date work cleanly
- [x] Archiving a friend preserves historical expense participation & balances
- [x] Permanent deletion blocked for friends with financial records
- [x] Multiple trips verified to have zero cross-trip data leakage (automated tests)

## 3. Settlements & Payment Handoff Gate
- [x] Opening a UPI link/intent does NOT auto-create or confirm a settlement (automated unit/integration checks)
- [ ] Copy instructions and share reminder verified manually on real Web & Android devices
- [x] Duplicate settlement warning & idempotency verified (automated tests)
- [x] No banking credentials or UPI PINs requested or stored anywhere

## 4. Backup & Recovery Gate (M6 Backup Format v2 + Recovery DB v1)
- [x] Full 7-store Backup Format v2 (`trips`, `friends`, `tripFriends`, `categories`, `expenses`, `expenseParticipants`, `settlements`) export → wipe → import round-trip verified
- [x] Full-replacement-only restore enforced (`OD-003` resolved in M6.1; no `SINGLE_TRIP` partial restore in MVP)
- [x] Invalid JSON, wrong `formatId`, unsupported `backupSchemaVersion`, broken FKs, cross-trip refs, bad dates, currency mismatches, tampered SHA-256, and wrong sums rejected cleanly with zero data corruption
- [x] Preview displays accurate 7-store counts, `"Export Current Data First"` reminder, close-other-tabs acknowledgment, and exact `REPLACE` confirmation
- [x] Web Locks (`ssb-ledger-mutation`) fail-closed coordination covers all 18 ordinary mutation paths + automated static direct-Dexie mutation audit
- [x] Recovery replay performs full `validateBackupV2Object()` and independent envelope SHA-256 verification before Phase 2
- [x] Phase 3 post-commit synthetic envelope computes canonical envelope SHA-256 (`computeBackupEnvelopeChecksum`)
- [x] UI explicitly states browser IndexedDB and Android WebView IndexedDB do NOT auto-sync
- [x] Advisory Browser Storage Status (`estimate` / `persisted` / `persist`) surfaced on `#/backup` without treating it as authoritative recovery metadata
- [ ] Cross-device round-trip verified manually (Browser Web ↔ Capacitor Android)
- [ ] Multi-tab stale-session / concurrent restore UX verified manually in a real browser

## 5. Web / PWA / Vercel Gate
- [x] Strict TypeScript (`"strict": true`), `typecheck:tests` (including unit tests), full Vitest (`21/21` files, `130/130` tests), `test:integrity` (`21/21`), and `vite build` pass cleanly
- [x] GitHub CI workflow updated to run full `bun run test` suite (`.github/workflows/ci.yml`)
- [x] Route-level lazy loading (`React.lazy` + `<Suspense>`) splits 5 secondary views into separate chunks
- [x] PNG PWA icons (`192x192`, `512x512`, maskable `512x512`, `180x180` `apple-touch-icon`), manifest `id`, and mobile meta tags configured
- [x] Service worker (`smart-split-bills-shell-v2`) defers `skipWaiting()` until explicit user-triggered `SKIP_WAITING` update prompt
- [x] Baseline HTTP security headers and `bun run build` configured in `vercel.json`
- [x] Mobile safe-area insets (`env(safe-area-inset-bottom)`) and `>= 48px` touch targets updated in shell and backup controls
- [ ] Responsive layout verified manually on real mobile, tablet, and desktop viewports
- [ ] Offline PWA shell install/update & browser-refresh persistence verified manually in real browser
- [ ] Vercel deployment live, HTTPS verified, headers and SPA routing confirmed in production

## 6. Capacitor Android Gate (`M7.5` — Pending)
- [ ] `android/` workspace initialized and `bunx cap sync android` succeeds cleanly with `webDir: 'dist'`
- [ ] App restart persistence verified on real Android device
- [ ] UPI external intent handoff & fallback verified on device
- [ ] Backup file export/import & share sheet verified without broad storage permissions
- [ ] Physical-device touch targets, contrast, and non-color sign indicators (`To receive` / `Owes` / `Settled`) verified

## 7. Security & Sign-Off Gate
- [x] No `.env`, secrets, keystores, `*.db`, `*.sqlite*`, or private backup JSON files present in workspace
- [ ] Real-trip acceptance test completed and signed off by Product Owner (`M7.6`)
- [x] `docs/reports/M7_RELEASE_HARDENING_REPORT.md` published for owner review
- [ ] Owner decisions finalized for unused template dependencies, ESLint packages, `OD-002` (Git remote), and `OD-007` (trip archive/delete lifecycle)

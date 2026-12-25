# Release Checklist — Smart Split Bills (Web-First + Capacitor)

**Status:** M0 Baseline (All items unchecked until M7 release hardening)

---

## 1. Financial Integrity Gate
- [ ] Zero floating-point arithmetic in `src/domain/` and input parsing
- [ ] All 9 mandatory financial invariants pass in Vitest
- [ ] Deterministic equal-split remainder (`friendId` code-unit asc) verified
- [ ] Custom split ±1 paisa mismatch rejected with exact delta; zero shares rejected
- [ ] Payer-excluded and payer-included scenarios verified
- [ ] Atomic expense edit rollback verified under injected failure test (`fake-indexeddb`)
- [ ] All balance views and charts derive from ledger and reconcile to `0`

## 2. Historical Data & Friend Rules Gate
- [ ] Date-only `YYYY-MM-DD` values show zero UTC timezone shift (never `toISOString().slice(0, 10)`)
- [ ] Historical dates before trip start date work cleanly
- [ ] Archiving a friend preserves historical expense participation & balances
- [ ] Permanent deletion blocked for friends with financial records
- [ ] Multiple trips verified to have zero cross-trip data leakage

## 3. Settlements & Payment Handoff Gate
- [ ] Opening a UPI link/intent does NOT auto-create or confirm a settlement
- [ ] Copy instructions and share reminder work with graceful fallbacks on Web & Android
- [ ] Duplicate settlement warning & idempotency verified
- [ ] No banking credentials or UPI PINs requested or stored anywhere

## 4. Backup & Recovery Gate
- [ ] `ALL_DATA` export → wipe → import round-trip verified
- [ ] `SINGLE_TRIP` behavior matches owner decision `OD-003`
- [ ] Invalid JSON, wrong `formatId`, unsupported `schemaVersion`, broken FKs, cross-trip refs, bad dates, currency mismatches, and wrong sums rejected cleanly with zero data corruption
- [ ] Preview displays accurate counts and explicit replacement warning
- [ ] Cross-device round-trip verified (Browser Web ↔ Capacitor Android)
- [ ] UI explicitly states browser IndexedDB and Android WebView IndexedDB do NOT auto-sync

## 5. Web / PWA / Vercel Gate
- [ ] Responsive layout verified on mobile, tablet, and desktop viewports
- [ ] Offline PWA shell loads and all core flows work offline
- [ ] Browser refresh preserves all IndexedDB data cleanly
- [ ] `tsc --noEmit`, Vitest, and `vite build` pass in GitHub CI
- [ ] Vercel deployment live, HTTPS verified, SPA routing configured

## 6. Capacitor Android Gate
- [ ] `npx cap sync android` succeeds cleanly with `webDir: 'dist'`
- [ ] App restart persistence verified on real Android device
- [ ] UPI external intent handoff & fallback verified on device
- [ ] Backup file export/import & share sheet verified without broad storage permissions
- [ ] Touch targets ≥ `48px`, readable contrast, non-color sign indicators (`To receive` / `Owes` / `Settled`)

## 7. Security & Sign-Off Gate
- [ ] No `.env`, secrets, keystores, `*.db`, `*.sqlite*`, or private backup JSON files tracked in Git
- [ ] Real-trip acceptance test completed and signed off by Product Owner
- [ ] `docs/reports/M7_RELEASE_HARDENING_REPORT.md` published and reviewed

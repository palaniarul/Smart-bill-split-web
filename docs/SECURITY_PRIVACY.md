# Security and Privacy — Smart Split Bills

**Status:** M0 Baseline

---

## 1. Privacy Principles (MVP)

1. **Data minimization:** Collect only data required to track shared trip expenses (trip name, dates, currency, friend display names, expenses, shares, settlements, optional payment handle/note).
2. **No friend accounts:** Friends do not register, authenticate, or submit personal contact details (email/phone not required).
3. **Offline-first & local-only:** All MVP trip records remain on the manager's device unless the manager explicitly exports or shares them. The UI must clearly state that **local data is not automatically backed up to the cloud** and can be lost if device storage is cleared or the device is lost.
4. **No third-party analytics/trackers in MVP:** Do not transmit financial ledgers to external servers.

---

## 2. Payment & UPI Safety Rules

1. **Never store banking credentials:** Never ask for, accept, or store bank account passwords, card numbers, CVVs, netbanking logins, or OTPs.
2. **Never request UPI PINs:** All UPI interactions happen strictly inside the user's external UPI app via standard `upi://pay` intent handoff.
3. **No false confirmation:** Opening a UPI link, copying instructions, or sharing a reminder is **never** proof of payment and must never automatically mark a settlement as completed.
4. **Handle privacy:** Optional friend `paymentHandle` (e.g., UPI VPA) is stored locally only for generating payment links/instructions, never logged, and can be omitted or cleared at any time.
5. **No unnecessary exposure:** Payment reminders generated for sharing should include only the relevant recipient, amount, and trip label — not full unrelated trip history or other friends' payment details.

---

## 3. Input Validation & Data Integrity Safeguards

1. **Validate at every boundary:** Form input, domain use cases, repository writes, and backup JSON imports.
2. **Strict JSON import checks:** Treat imported backup files as untrusted external input. Validate schema version, types, length caps, numeric ranges, dates, and cross-table references before touching local storage.
3. **Safe URI construction:** Properly URL-encode query parameters (`pa`, `pn`, `am`, `cu`, `tn`) when building `upi://pay` URIs; reject malformed handles or non-positive amounts.
4. **No dynamic code loading:** Never download or execute external code/scripts.
5. **No sensitive logging:** Never log expense notes, payment handles, backup JSON contents, or full ledger data to console/logcat in production builds.
6. **Least-privilege permissions (Android):**
   - Use Android Storage Access Framework / Photo Picker patterns (no broad `READ_EXTERNAL_STORAGE` / `WRITE_EXTERNAL_STORAGE` / `READ_MEDIA_*` permissions).
   - No `CAMERA`, `LOCATION`, or `CONTACTS` permissions in MVP.

---

## 4. Source Control & Secret Hygiene

1. Never commit `.env`, API keys, signing keystores (`debug.keystore`, `*.jks`), local database files (`*.db`, `*.sqlite*`), or private backup JSON files.
2. Keep `debug.keystore` and `signingConfigs` untouched in the AI Studio workspace (protected platform files).
3. Never force-push or rewrite shared Git history.
4. Clearly label exported backup files as financial records (`formatId: "smart-split-bills-backup"`).

---

## 5. Future Cloud Security Review Gate (M8+)

Before any cloud sync, authentication, or friend-access feature is built, a dedicated security review must cover:
- Threat model and data classification
- Manager authentication & session management (e.g., Credential Manager / OAuth)
- Per-user authorization rules (zero-trust server-side enforcement)
- Encryption in transit (TLS) and at rest
- Backup encryption options
- Data export, retention, and right-to-delete flows

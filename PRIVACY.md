# Form Filler Privacy Policy & Data Boundaries

Form Filler is a **100% local, offline-capable** browser extension designed around strict data minimization, explicit consent, and user control.

## Data Collection & Network Traffic

- **No backend or cloud sync.** Form Filler has no servers, accounts, databases, or remote APIs.
- **Zero extension-originated network requests.** The extension never makes HTTP/HTTPS requests, never downloads remote code, never uses remote AI/LLMs, and never sends analytics, telemetry, crash reports, or page content.
- **Host page behavior notice.** Once a field value is written into a website's input control, the **host website itself** can read that value immediately—even before you click Submit—and may send its own network requests in response to input/change events. Always pause Form Filler on sites you do not trust.

## Where Your Data Is Stored

- Your profile, learned answers, custom mappings, site rules, frame approvals, and bounded change history are stored locally in **IndexedDB** inside your browser's extension origin (`form-filler-db`).
- **Local storage security model.** Local records rely on your browser profile and operating-system account security. **Only exported backup files are encrypted.**
- Transient multi-step learning candidates and active tab counters live in session memory (`browser.storage.session`) and are cleared when you pause, disable, delete data, or close the browser.

## Permissions (Least Privilege)

Form Filler requests only the minimum required permissions:

- `scripting` — dynamically registers and unregisters the isolated content script only for origins you grant.
- `storage` — stores transient, non-durable session state (active tab counts and short-lived multi-step candidates).
- `activeTab` — lets the popup read the active tab's origin when you click the extension icon so you can see status or grant access.
- `optional_host_permissions: ["http://*/*", "https://*/*"]` — **no broad static host permissions** are granted at install. Access requires your explicit user gesture.
- **Not requested:** `tabs`, `history`, `cookies`, `clipboard`, `webRequest`, or broad static `content_scripts`.

## Protocol & Embedded Frame Protections

- **HTTPS by default.** Automatic filling and learning default to `https://` origins.
- **Plain HTTP opt-in.** Unencrypted `http://` origins (including `http://localhost` for local development) require an explicit per-origin opt-in.
- **Third-party iframes.** Same-origin frames run independently when permitted. Embedded third-party frames remain blocked until you explicitly approve the `{ topOrigin, frameOrigin }` pair.
- **Protected pages.** Browser-internal pages (`chrome://`, `brave://`, `edge://`, `about:`, web stores, extension pages) and opaque/sandboxed frames are never accessed.

## Sensitive Categories Excluded from Filling & Learning

The same sensitive-field and sensitive-value classifier runs before detection/matching, before reading user edits, before IndexedDB persistence, before reuse, and on backup export/restore:

- Passwords, passphrases, API keys, JWTs, bearer tokens, private keys
- One-time codes (OTP/2FA/MFA), PINs, recovery questions/codes
- Credit/debit card numbers (including Luhn-validated numeric values under generic labels), CVV/CVC, IBAN, routing/bank account numbers
- Government IDs (SSN, passport, driver's license, national ID, tax ID, Aadhaar, PAN)
- Health, medical, disability, and biometric information
- Demographics and protected attributes (gender, pronouns, race, ethnicity, veteran status, religion, nationality, citizenship, date of birth, marital status)
- Immigration, visa, work authorization, and sponsorship declarations
- Salary, compensation, bonus, and equity expectations
- Legal attestations, terms, privacy policy consents, background check questions, signatures
- File uploads (resume/document selection is always left to you)
- Long essays, cover letters, and free-form confidential text (> 200 characters or > 30 words)

## Learning Controls

- Learns **only** from trusted human `input`/`change` events (`event.isTrusted === true`) — never from extension writes, synthetic events, or untouched defaults.
- Requires valid, uncanceled native submission (or explicit user final action plus confirmation UI replacing the form for SPA/intercepted flows).
- Promoted global profile facts **only** populate empty slots; conflicts stay isolated to that origin for your review.
- Clearing a field protects it from refilling without deleting your saved profile data.
- **Forget** deletes the saved answer and purges matching undo history entries.
- **Delete all local data** wipes every IndexedDB store, session state, and dynamic script registration.

## Encrypted Backups

- Uses Web Crypto `PBKDF2-HMAC-SHA-256` (600,000 default iterations, fresh 16-byte salt) to derive a **non-extractable** `AES-256-GCM` 256-bit key with a fresh 12-byte IV and 128-bit tag.
- Version, KDF, salt, and timestamp metadata are bound as AES-GCM Additional Authenticated Data (`AAD`) so tampering fails authentication.
- Passphrases are never stored, logged, or transmitted. **Forgotten passphrases cannot be recovered.**
- Restore validates size and KDF bounds before key derivation, previews record counts, runs in one atomic IndexedDB transaction, and leaves autofill **paused** for review.
- History, pending edits, and browser permission grants are excluded from backup archives.

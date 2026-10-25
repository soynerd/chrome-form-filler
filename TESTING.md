# Testing & Verification Report

**Date:** 2026-12-26  
**Environment:** Linux • Node.js `v24.22.3` • npm `11.19.1` • WXT `0.21.5` • Playwright `1.66.1` • Vitest `5.1.2` • `web-ext` `10.10.0`

## Automated Verification Summary

| Check | Command | Result |
| --- | --- | --- |
| TypeScript (strict) | `npm run typecheck` | Pass — 0 errors |
| Static lint (ESLint + React Hooks) | `npm run lint` | Pass — 0 errors, 0 warnings |
| Unit tests (Vitest + jsdom + fake-indexeddb) | `npm test` | Pass — **7/7 files, 22/22 tests** (823 ms) |
| Chrome MV3 build | `npm run build:chrome` | Pass — `.output/chrome-mv3/` (723.72 kB total) |
| Firefox MV3 build | `npm run build:firefox` | Pass — `.output/firefox-mv3/` (723.84 kB total) |
| Chrome MV3 archive | `npm run zip:chrome` | Pass — `.output/form-filler-1.0.0-chrome.zip` (226.97 kB) |
| Firefox MV3 archive | `npm run zip:firefox` | Pass — `.output/form-filler-1.0.0-firefox.zip` (227.02 kB) + `sources.zip` (240.18 kB) |
| Firefox manifest & security audit | `npm run lint:firefox` | Pass — **0 errors**, 5 upstream/Android warnings (detailed below) |
| Real-browser E2E (Playwright) | `npm run test:e2e` | Pass — **4/4 tests** (9.6 s) on Brave Browser `158.1.100.59` |

## Unit Test Suites (`tests/unit/`)

- `sensitive.test.ts` — blocks passwords, OTPs, payment cards (Luhn), SSNs, IBANs, JWTs, API keys, private keys, health, demographics, pronouns, immigration/sponsorship, salary, legal/consent, signatures, file uploads, and essays (> 30 words / > 200 chars); verifies positive allowlist for ordinary custom categories (`preferred office location`, etc.).
- `matching.test.ts` — verifies exact scoring table (100 / 95 / 85 / 50 / 25 / +10 / +5, cap 100), threshold >= 85 & lead >= 15, Unicode & leading-zero preservation, clear portfolio URL fill vs ambiguous generic `Website` skip vs employer website skip, strict isolation of shipping/billing/home/reference sections, repeated employment pairing via clue text / explicit order, current-role blank end date, partial date precision (no fabricated month/day), conflicting signal rejection, origin-scoped learned answer isolation, user-approved mappings, yes/no polarity, and country/degree option matching.
- `detection.test.ts` — verifies label normalization, externally associated `<label for>` + `form="id"`, open shadow DOM traversal, closed shadow root non-access, exclusion of honeypot decoys, `autocomplete="off"`, hidden/file/consent/search/chat/login-form controls, `skippedUnsupportedCount` reporting, and scan performance on a 120-field + 400-node DOM.
- `filling.test.ts` — verifies native prototype setter + bubbling `input`/`change` events, prefilled & intentionally cleared field preservation, Undo skipping fields modified after autofill, and immediate stop when paused.
- `learning.test.ts` — verifies promotion of empty global `portfolioUrl`, origin-scoped custom answer storage, rejection of sensitive inputs (even under generic labels), deduplication by submission ID, conflict preservation as origin-local override, **Forget** purging matching history, and batch Undo reverting profile promotion.
- `storage_backup.test.ts` — verifies optimistic revision conflicts (`RevisionConflictError`), AES-256-GCM encrypted backup round-trip, plaintext absence, wrong-passphrase rejection preserving DB, tampered AAD/metadata rejection, out-of-bounds KDF rejection before key derivation, non-mutating count preview, atomic restore leaving `masterEnabled: false`, and sensitive answer rejection on persistence.
- `policy.test.ts` — verifies `onboarding-needed`, `blocked-url`, `permission-needed`, `http-opt-in-needed` (including `localhost`), `frame-approval-needed`, `paused-site`, and `enabled` states; verifies `senderGuard` rejects foreign extensions, content scripts calling `admin:*`, extension subframes (`frameId > 0`) calling `admin:*`, and spoofed `frameOrigin` claims, while allowing both dialog and tab-based `options.html` (`frameId: 0`).

## Real-Browser E2E Results (`tests/e2e/`)

**Browser tested:** Brave Browser `158.1.100.59` (Chromium engine, `--headless=new` with real MV3 service worker & persistent profile).

1. **`extension.spec.ts` — Full MV3 extension lifecycle:**
   - Popup rendered cleanly and reported initial protected/blocked status on blank page.
   - Options onboarding completed cleanly; full synthetic profile entered (Unicode `Aarav Nãir`, leading-zero postal `02138` & phone `0415 555 0199`, GitHub URL, employment, education) and saved.
   - Opening ungranted `http://127.0.0.1:4173/site-a.html` filled **0 fields** (zero profile data leaked).
   - Exported AES-256-GCM encrypted backup via extension RPC: ciphertext excluded plaintext (`Aarav`, email), wrong passphrase failed cleanly, valid passphrase returned accurate counts preview (`employmentCount: 1`, `educationCount: 1`).
   - Malformed admin command rejected safely.
   - **Browser restart test:** closed persistent Chromium context and reopened same userDataDir → profile persisted completely in IndexedDB.
   - `admin:clear-all-data` wiped IndexedDB and session state, returning Options to onboarding view.
   - **External network requests originated by extension:** `0`.
   - **Uncaught JS errors in extension UI:** `0`.
2. **`engine.spec.ts` — Synthetic fixtures across two origins (`127.0.0.1:4173` & `127.0.0.1:4174`):**
   - `site-a.html`: initial scan completed in **5.5 ms**; filled contact fields, country `<select>`, and **both repeated employment entries** cleanly paired (`Northstar Systems` current role end date left blank; `Brightleaf Labs` paired with its title & dates).
   - Preserved prefilled `City` (`Prefilled City`), skipped ambiguous generic `Website`, skipped `Employer website`, skipped `autocomplete="off"`, skipped honeypot decoy, left file upload & consent checkbox untouched, and skipped SSN / visa sponsorship / salary / cover letter.
   - Open shadow DOM (`#sh-email`) scrolled into view and filled; closed shadow DOM untouched.
   - Delayed modal opened after 200 ms → `MutationObserver` detected and filled newly visible First Name, Last Name, and GitHub URL automatically.
   - Manual edits tracked (`portfolioUrl` + `Preferred office location`); SSN edit ignored (`editCount === 2`); native form submitted cleanly without blocking.
   - `site-b.html`: learned global `portfolioUrl` filled `Personal portfolio website`, ambiguous `Website` stayed blank, and origin-scoped `Preferred office location` from Origin A did **not** leak to Origin B.
   - `mutation-heavy.html` (121 inputs + 40 rapid DOM mutation ticks): scan completed in **15.2 ms**; below-fold `#bf_name` stayed deferred until scrolled into view, then filled cleanly with **totalWrites === 1** (zero duplicate writes).

## Bugs Caught & Fixed During Testing

1. **Tab-based `options.html` rejected by `senderGuard`:** Chromium sets `sender.tab` when `options.html` opens in a tab; updated guard to verify `sender.url.startsWith(extensionBaseUrl)` and top-level frame (`frameId === undefined || frameId === 0`).
2. **Repeated employment/education `fieldId` collision:** `assignStableFieldId()` omitted `groupIndex` and shadow-root key, causing Employer 1 and Employer 2 fields to collide on the same ID; fixed by including `rootKey` and `groupIndex`.
3. **File upload unsupported count:** `input[type="file"]` exited before incrementing `skippedUnsupportedCount`; moved counter before `getControlKind()`.
4. **Employment vs. currentTitle ambiguity:** `currentTitle` (`professional`) competed with `employment.title` (`employment`) inside employment sections; strictly isolated `professional` entries out of `employment` sections.
5. **Unhandled `AbortError` on stale revision conflict:** attached `tx.done.catch(() => {})` before calling `tx.abort()`.
6. **Options hash timing on initial load:** waited for `state` before syncing `window.location.hash` so post-restart opens land on `Profile` when onboarding is complete.

## `web-ext lint` Warning Breakdown (0 Errors)

- `KEY_FIREFOX_ANDROID_UNSUPPORTED_BY_MIN_VERSION` — desktop-only extension target; `data_collection_permissions` requires Firefox 140+ (Android warning informational only).
- `DANGEROUS_EVAL` (`content-scripts/content.js`, `background.js`) — originates from Zod v4's internal CSP feature probe `try { return Function(''), true } catch { return false }`. Runtime probing is disabled via `z.config({ jitless: true })` in `lib/shared/schemas.ts`.
- `UNSAFE_VAR_ASSIGNMENT` (`chunks/origin-*.js`) — originates from `react-dom`'s internal `dangerouslySetInnerHTML` handler. Form Filler never uses `dangerouslySetInnerHTML` or `innerHTML`.

## Generated Manifest Check

- **Chrome MV3 (`.output/chrome-mv3/manifest.json`):** `manifest_version: 3`, `background.service_worker: "background.js"`, `permissions: ["scripting", "storage", "activeTab"]`, `optional_host_permissions: ["http://*/*", "https://*/*"]`, **no static `host_permissions`**, **no static `content_scripts`**, `options_ui.open_in_tab: true`.
- **Firefox MV3 (`.output/firefox-mv3/manifest.json`):** `manifest_version: 3`, `background.scripts: ["background.js"]`, `browser_specific_settings.gecko.id: "form-filler@local.extension"`, `strict_min_version: "140.0"`, `data_collection_permissions: { required: ["none"] }`, same least-privilege permissions and **no static `host_permissions` or `content_scripts`**.

## Unverified Coverage (Honest Gaps)

- **Snap Chromium (`/snap/bin/chromium` 159.0.8154.58):** Direct invocation of the inner snap binary failed due to host GLIBC mismatch (`2.42`/`2.43`); automated E2E ran on **Brave Browser `158.1.100.59`** (Chromium MV3 engine). Manual load test in Google Chrome, Microsoft Edge, and snap Chromium recommended.
- **Real Firefox runtime smoke test:** Firefox is not installed in this Linux environment. Firefox MV3 bundle was built cleanly, zipped with source archive, and audited with `web-ext lint` (0 errors). Real Firefox runtime verification (temporary load via `about:debugging`, `scripting.registerContentScripts`, IndexedDB restart, and Chromium→Firefox backup import) remains to be performed on a machine with Firefox 140+.
- **Automated browser-native permission bubble:** Playwright cannot click Chromium's native `permissions.request()` OS/toolbar dialog, so full end-to-end auto-injection on live sites via a granted build was tested via the two-layer approach above (`extension.spec.ts` verifying the real extension denies ungranted sites + persists/encrypts data, and `engine.spec.ts` running the real `lib/` engine directly inside Chromium against dual-origin fixtures). Manual smoke testing of granting, partial granting, and revoking host permissions is recommended.
- **Live third-party job sites (LinkedIn, Glassdoor, Wellfound):** Intentionally not accessed in automated tests; no real applications were submitted. Thin container hint entries exist in `lib/sites/registry.ts` ready for authorized test sessions.

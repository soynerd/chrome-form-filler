# Form Filler

A **local-first, privacy-respecting, self-learning universal form-filling browser extension** built with WXT, React, strict TypeScript, IndexedDB (`idb`), Zod, and Web Crypto AES-256-GCM.

- **Zero backend, zero cloud sync, zero analytics, zero remote AI, zero extension network requests.**
- **Explicit Manifest V3** builds for both Chromium browsers (Chrome, Edge, Brave) and Firefox.
- **User stays in control:** never submits forms, advances steps, uploads files, accepts terms, checks consent boxes, or solves challenges.

## Quick Architecture

```text
entrypoints/
  background.ts          MV3 service worker (Chromium) / background script (Firefox)
                         Permissions, policy enforcement, IndexedDB access, matching, learning, backups
  content.ts             Dynamically registered isolated content script (per permitted frame)
                         DOM scan/observe, guarded filling, trusted edit & submit observation
  popup/                 Quick status, master/site switches, HTTP opt-in, Fill now, Review, Undo, Save answers
  options/               Onboarding, Profile, Learned Answers, Custom Mappings, Rules, History, Backups
lib/
  shared/                Constants, canonical field keys, Zod schemas, Unicode normalizer,
                         origin parser, privacy-safe logger, shared sensitive-field/value classifier
  detection/             Visibility/honeypot/obscured checks, exclusions, label extraction,
                         section/group inference, open shadow DOM scanner, debounced MutationObserver
  matching/              Locale alias dictionary (en), deterministic scorer, option matcher, ranker
  filling/               Native prototype setters, pre-write safety guard, native/ARIA adapters, Undo
  learning/              Trusted edit tracker, passive native/SPA submission observer, learning policy
  storage/               IndexedDB schema/transactions (`idb`), migrations, AES-256-GCM backup/restore
  policy/                Dynamic content script registration, access policy, sender guard, session state
  sites/                 Optional thin compatibility hints (all policies shared with core engine)
  ui/                    Shared CSS theme tokens and typed extension RPC helpers
tests/
  fixtures/              Dual-origin synthetic HTML fixtures (static, React modal, shadow DOM,
                         embedded third-party frame, multi-step SPA, mutation-heavy benchmark)
  unit/                  Vitest unit test suites (sensitive, matching, detection, filling,
                         learning, storage/backup, policy/senderGuard)
  e2e/                   Playwright real-browser tests (extension lifecycle + engine fixtures)
```

## Prerequisites

- **Node.js** `>= 22` LTS (tested on Node `v24.22.3`)
- **npm** `>= 10` (committed `package-lock.json`)
- Desktop **Chrome, Edge, Brave**, and/or **Firefox 140+**

## Setup & Commands

```bash
npm install

# Development (hot reload)
npm run dev              # Chromium MV3 dev server
npm run dev:firefox      # Firefox MV3 dev server

# Quality checks
npm run typecheck        # wxt prepare + strict tsc --noEmit
npm run lint             # ESLint (TypeScript + React Hooks rules)
npm test                 # Vitest unit tests (jsdom + fake-indexeddb)
npm run test:e2e         # Playwright E2E tests against built extension & local fixtures

# Production MV3 builds (unpacked)
npm run build:chrome     # -> .output/chrome-mv3/
npm run build:firefox    # -> .output/firefox-mv3/

# Distribution ZIP archives (separate from source)
npm run zip:chrome       # -> .output/form-filler-1.0.0-chrome.zip
npm run zip:firefox      # -> .output/form-filler-1.0.0-firefox.zip (+ sources.zip)

# Firefox add-on manifest/security lint
npm run lint:firefox
```

To regenerate PNG icons from `scripts/generate-icons.mjs`:

```bash
npm run icons
```

## Installation Instructions

### Chrome / Edge / Brave (Unpacked MV3)

1. Build the extension: `npm run build:chrome`
2. Open:
   - Chrome: `chrome://extensions`
   - Edge: `edge://extensions`
   - Brave: `brave://extensions`
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select `.output/chrome-mv3/`.
5. Click the Form Filler toolbar icon → **Open setup** to review privacy boundaries, grant optional HTTP/HTTPS site access, add your profile, and enable autofill.

### Firefox (Temporary Loading — MV3)

1. Build the extension: `npm run build:firefox`
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on…**.
4. Select `.output/firefox-mv3/manifest.json`.
5. Note: Temporary add-ons remain loaded until Firefox closes. For persistent installation across restarts in standard Firefox Release, the `.zip` archive must be **signed by Mozilla Add-ons (AMO)** (listed or unlisted). Firefox Developer Edition / Nightly also allow unsigned testing when `xpinstall.signatures.required` is toggled in `about:config`.

## Troubleshooting

- **Popup shows "Access needed":** Click **Grant site access** in the popup (or in Options → Rules & Access). The extension declares **no static host permissions** at install.
- **Popup shows "HTTP opt-in":** Automatic filling defaults to `https://`. Plain `http://` sites (including `http://localhost` for development) require clicking **Allow this HTTP origin** in the popup or adding a rule in Options.
- **Embedded iframe fields stay blank:** Same-origin frames fill automatically. Third-party embedded frames require approving the `{ topOrigin, frameOrigin }` pair under Options → Rules & Access.
- **Content script not active on an already-open tab:** Reload the tab once after granting permissions or enabling autofill.
- **Ambiguous "Website" field stays blank:** Form Filler refuses to guess between LinkedIn, GitHub, portfolio, and personal URLs when multiple links are saved. Create a custom mapping under Options → Custom Mappings if a site uses an unclear label.
- **Repeated employment/education groups skipped:** Multiple jobs/degrees are only auto-filled when the form provides identifying clue text (e.g., employer name), explicit ordering (e.g., "most recent first"), or explicit numbered sections. Otherwise map them in Custom Mappings.
- **Forgotten backup passphrase:** Passphrases are never stored and **cannot be recovered**.

## Privacy & Security

See [PRIVACY.md](./PRIVACY.md) for the complete permission inventory, excluded sensitive categories, and AES-256-GCM encrypted backup design.

See [TESTING.md](./TESTING.md) for recorded unit, E2E, lint, browser compatibility results, and unverified coverage.

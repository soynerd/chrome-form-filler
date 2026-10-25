# Form Filler | Antigravity implementation guide

Build a desktop browser extension from an empty directory. A person creates one reusable profile, enables autofill once, and visits a job application or everyday form. The extension finds fields as they appear, fills confident matches, and learns eligible answers the person types and submits. The person always controls submission.

## What success looks like

1. Enter a name, email, education and two jobs once. Turn on autofill and grant site access. Open an unfamiliar application. Contact fields populate without clicking the extension.
2. Open a modal or move to another step. Newly visible fields fill. Each employer stays paired with its own title and dates. Existing values and manual edits survive.
3. Type a previously unknown portfolio URL and submit. On the next site, a clear “Personal portfolio website” field receives that URL. An ambiguous “Website” field stays blank if several URLs could fit.
4. Type an ordinary custom answer such as a preferred office location. After submission, reuse it for the same question and context on that origin. Review, edit, promote or forget it in settings.
5. Pause the extension on one site or everywhere. Both filling and learning stop immediately. Restore an encrypted backup into a fresh browser profile.

## Product boundaries

- Target current desktop Chrome, Edge, Brave and Firefox. Build a general engine first. LinkedIn, Glassdoor and Wellfound are compatibility targets. Treat external applicant tracking sites as separate origins.
- Offer access across regular HTTP and HTTPS websites during onboarding. Explain that a page can read values as soon as they are filled, even before submission. Default automatic actions to HTTPS. Require an explicit per-origin opt-in for plain HTTP. Support localhost for development.
- Browser-protected pages, closed shadow roots, inaccessible frames, canvas controls and some custom widgets will remain unsupported. Report skipped fields and reasons. Never guarantee universal coverage.
- Never submit, advance steps, upload files, accept terms, check consent, bypass a challenge or send messages. A resume may supply manually entered profile facts. Leave file selection to the person.
- No backend, cloud sync, remote AI, analytics, external code, scraping or network requests by the extension. The host page can make its own requests in response to edits. Use synthetic test data.

## Technical choices

| Layer | Choice and purpose |
| --- | --- |
| Build | Node.js LTS, npm with committed lockfile, WXT, strict TypeScript, explicit Manifest V3 for both builds |
| Interface | React and accessible CSS for popup, onboarding and options. Use plain DOM APIs inside pages |
| Browser APIs | WXT browser wrapper, isolated content scripts, Chromium service worker and Firefox background scripts |
| Persistence | IndexedDB in the extension origin via idb, Zod for versioned data and message validation |
| Matching | Local dictionaries, deterministic rules, contextual scoring and learned mappings. Keep decisions explainable |
| Backup | Web Crypto with passphrase-derived AES-GCM key |
| Verification | Vitest, DOM fixtures, Playwright with a persistent Chromium extension context, web-ext and real Firefox smoke tests |

Use stable compatible dependency versions and record them. Verify generated manifests against [WXT browser targeting](https://wxt.dev/guide/essentials/target-different-browsers) and [MDN background contexts](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/background). Explicitly select MV3 for Firefox. Keep listeners registered at module load and reload durable state after a background restart.

## Build steps

### 1. Scaffold and prove both builds

Initialize a WXT React TypeScript project in this workspace. Preserve this guide and any existing files. If the initializer requires an empty directory, scaffold in a temporary child directory and merge intentionally. Add these npm scripts and document prerequisites in README.md.

| Command | Expected result |
| --- | --- |
| npm run dev / npm run dev:firefox | Start the chosen browser with development extension |
| npm run typecheck / npm run lint / npm test | Type checks, static checks and unit tests |
| npm run test:e2e | Serve local fixtures and exercise the built Chromium extension |
| npm run build:chrome / npm run build:firefox | Produce separate unpacked MV3 builds |
| npm run zip:chrome / npm run zip:firefox | Produce separate extension ZIP archives for distribution review |

Suggested layout under the WXT source root

~~~
entrypoints/
  background.ts          permissions, policy, data access, learning
  content.ts             page lifecycle and orchestration
  popup/                 quick actions and status
  options/               onboarding, profile, history and backups
lib/
  shared/                schemas, canonical field keys, messages
  detection/             controls, labels, sections and observers
  matching/              aliases, scores and decision reasons
  filling/               native and custom control adapters
  learning/              trusted edits and submission evidence
  storage/               transactions, migrations and backups
  sites/                 optional small compatibility adapters
tests/
  fixtures/  unit/  e2e/
~~~

Start with optional HTTP and HTTPS host permissions and scripting for dynamic content script registration. Request access from a user gesture. Add storage only if using browser.storage, for example for transient session state. Avoid tabs, history, cookies, clipboard and webRequest permissions. Verify actual grants on startup, permission changes and each eligible navigation. Register once, handle already-open eligible tabs on enable, and clean up on disable. If a browser requires a reload, tell the user. Test denial, partial grants and revocation.

**Checkpoint** — Both builds load. The popup reports enabled, paused, blocked or permission needed accurately. No profile values are sent to pages yet.

### 2. Implement local data and controls

Keep the database in the extension background context. Content scripts request decisions for field descriptors. Return only the matched values needed for the permitted document. Validate sender identity, tab, frame, origin, document lifetime, message shape and size. Restrict profile administration and backups to trusted extension pages. Never accept page messages as commands. Avoid logging labels, answers, full URLs or page HTML.

| Record | Minimum information |
| --- | --- |
| Profile | Contact details, address, professional links, skills, languages, education[] and employment[] with stable IDs, partial dates and current-role flags |
| Answer | Canonical key or normalized question, section, control type, option context, scope, value, source and updated time |
| Mapping | Origin, stable label fingerprint, section and target profile key or answer ID |
| Settings | Schema version, master switch, learning switch, per-origin rules and frame approvals |
| Change history | Bounded previous versions for undo, source origin and time. Purge related history on forget |

Use one profile in v1. Allow ordinary short custom responses only for recognized low-risk question types such as preferred office location, even when the exact question is new. Separate personal, shipping, billing, employer and reference information. Preserve Unicode, leading zeros and date precision. Never derive a missing surname, date, nationality or country code by guessing. Use transactions, migrations and a revision counter to handle simultaneous edits in different tabs.

- Onboarding explains access and privacy, offers profile setup and enables automatic mode explicitly.
- Popup shows current origin, master and site switches, counts for filled and skipped fields, Fill now, Review, Save selected answers and Undo. Undo only writes back if the current value still equals the extension's last write.
- Options provides repeatable education and employment editors, custom mappings, searchable learned answers, provenance, edit, forget, undo, backup, restore and delete all. Confirm destructive changes. Make controls keyboard accessible with visible focus and readable contrast.
- Local records rely on browser profile and device security. Only backup files are encrypted in this design. Explain this before profile entry.

**Checkpoint** — Profile changes survive browser restarts. A denied site receives no values. Clearing data removes saved values, history, mappings and transient candidates.

### 3. Discover forms on unfamiliar sites

Run an initial scan at document idle and observe added or changed subtrees with a debounced MutationObserver. Include dialogs, form-less groups, open shadow roots with their own observers, conditional fields and single-page navigation. Rescan on visibility changes and new steps. Track controls in WeakMaps, bound work per batch, ignore self-triggered mutations and disconnect on pause.

Use [content script frame rules](https://developer.chrome.com/docs/extensions/reference/manifest/content-scripts). Process permitted same-origin frames independently. Require approval for each embedded third-party origin paired with its top origin. Skip opaque or unverifiable frames. Recheck top-level policy before every write.

Extract autocomplete tokens, associated labels, aria-labelledby, aria-label, legend, heading, name, id, placeholder, type, constraints and visible option text. Prefer direct labels over distant text. Include externally associated form controls. Preserve meaningful qualifiers such as “previous”, “current”, “end” and “employer”. Remove generated IDs and required markers.

Skip hidden, offscreen decoy, inert, disabled, read-only and obscured controls. Revisit legitimate below-fold controls when visible. Exclude search, chat, comments, unrelated editors and autocomplete=off fields. Only process a clearly identified form or meaningful group. Treat page content as untrusted.

### 4. Match conservatively

Start with English labels and standard autocomplete tokens. Organize aliases by locale and leave unsupported wording unresolved. For each eligible field, generate candidates, eliminate incompatible types and contexts, then rank distinct targets. Start with the following tunable scores. Treat these as heuristic scores.

| Evidence | Starting score |
| --- | --- |
| Exact user-approved mapping in matching context | 100 |
| Compatible specific autocomplete token | 95 |
| Exact canonical label, alias or eligible learned question | 85 |
| Partial phrase match | 50 |
| Name, ID or placeholder alone | 25 |
| Compatible section or option set | +10 once |
| Strong compatible input type | +5 once |

Use the strongest base signal per candidate. Cap at 100. Require at least 85 and a lead of 15 over the next candidate. Conflicting strong signals, uncertain record identity, sensitive fields and incompatible constraints always block automatic action. Provide a reason in Review. Tune against labeled fixtures and prioritize precision.

Keep LinkedIn, GitHub, portfolio and employer URLs distinct. Match repeated groups by explicit order or existing identifying information. Use newest-first only when the form clearly specifies it. Never combine records or create extra rows automatically. Let the person map ambiguous groups in Review.

### 5. Fill without disrupting the user

Support text, email, phone, URL, number, date, textarea, native select, radio and safe multi-choice groups. Add ARIA comboboxes and framework-controlled inputs using tested adapters. Match exact normalized option meanings, including yes/no polarity. Skip ambiguous options and unknown custom controls. Never toggle a checkbox merely because it is required.

Immediately before writing, recheck permissions, current document, visibility, emptiness, focus, edit history and constraints. Preserve prefilled values and intentional clears. Use native setters and appropriate bubbling input/change events. Verify the value after rerender and stop on rejection. Avoid focus theft, scrolling, click simulation on action buttons and retry loops. Track logical field identity across replacement nodes. Cancel queued work on pause or navigation.

**Checkpoint** — Demonstrate end-to-end autofill on a static form, a React modal and a multi-step application. Verify no duplicate writes, silent overwrites or submissions.

### 6. Learn only from submitted human edits

Apply the same sensitive-field policy before reading a value for learning, before persistence and before reuse. Use a positive list of ordinary categories and reject uncertain cases. Exclude passwords, recovery answers, one-time codes, payment and banking details, government IDs, health, demographics, disability, religion, immigration and sponsorship declarations, compensation, legal attestations, consent, signatures, uploads, long essays and confidential free text. Never store hidden metadata. Reject sensitive-looking values even under generic labels.

1. Track trusted user input/change events on eligible controls, including corrections to autofill. Ignore extension writes, synthetic events and untouched defaults. Keep only the latest eligible user edit in memory. A cleared field is protected from refilling and does not delete saved data.
2. Bind candidates to tab, document, frame, origin, form instance and step. Require the submitted value to match the last user edit. For multi-step flows keep eligible answers briefly in memory under the same verified flow. Discard on abandonment, unrelated navigation, disable or timeout. Prefer losing a candidate to saving an unrelated answer.
3. For native forms, observe submit without delaying it. Require user initiation, successful validation and an uncanceled final submit after event handlers finish. Send the eligible snapshot promptly before unload. This confirms a submission attempt only. Discard known errors. See [MDN submit event limitations](https://developer.mozilla.org/en-US/docs/Web/API/HTMLFormElement/submit_event).
4. For intercepted submissions and form-less applications, require a user final action plus a related success state such as an application confirmation replacing that form. A click, Next, URL change, disappearing dialog or generic toast alone is insufficient. On uncertain outcomes offer manual Save selected answers. Never intercept request bodies.
5. Deduplicate by submission and field. Automatically save ordinary new facts. Promote unambiguous reusable facts into empty profile slots. Save safe custom answers by origin, normalized question, section and compatible choices. Keep conflicting changes local to that origin and expose them for review. Never silently replace a manually maintained global fact. Allow explicit promotion to a reusable mapping.
6. Show a small saved count and an undo action in the popup. Keep history bounded. Forget removes every matching saved copy including undo history. Never learn from autofill alone.

**Checkpoint** — Submit a new portfolio on fixture A and reuse it on fixture B. A site-specific answer stays on A. Failed validation, canceled forms without success, untouched autofill, sensitive inputs and abandoned steps create zero records.

### 7. Encrypt backup and validate restore

Export a versioned JSON envelope containing KDF parameters, random salt, IV and authenticated ciphertext. Use [Web Crypto deriveKey](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/deriveKey) with PBKDF2-HMAC-SHA-256, a fresh 16-byte salt, an initial 600,000 iterations and a nonextractable AES-256-GCM key. Use a [fresh 12-byte IV](https://developer.mozilla.org/en-US/docs/Web/API/AesGcmParams) and 128-bit tag. Authenticate version metadata. Never store the passphrase or export plaintext. Explain that forgotten passphrases cannot be recovered.

Back up profile, learned answers, mappings and preferences. Exclude pending edits, history and browser grants. Bound file size and allowed KDF parameters before key derivation. Authenticate, decrypt, validate and migrate before showing a count preview. Require confirmation for replacement, use one atomic transaction and leave autofill paused for review. Wrong passwords, malformed data or tampering must leave the previous database intact.

### 8. Prove compatibility and package

Create synthetic local fixtures on two origins. Include native forms, React rerenders, delayed fields, open shadow DOM, embedded frames, repeated work and education, misleading labels, sensitive fields, hidden traps, duplicate submits, browser back, manual corrections and intentionally cleared inputs. Include a large mutation-heavy page and measure scan time and writes.

| Release check | Passing evidence |
| --- | --- |
| Correctness | Every expected fixture value matches, every expected skip remains untouched, no automatic submissions |
| Learning | New answer reused after restart, scope isolation, correction, deduplication, undo and forget verified |
| Privacy | Zero sensitive values in messages, database, logs and decrypted backup. No extension-originated external traffic in production |
| Lifecycle | Permission revocation, pause during delayed fill, background restart and two simultaneous tabs tested |
| Backup | Chromium to Firefox round trip, incorrect password, corruption and interrupted restore tested |
| Browsers | Load both builds and record tested browser versions. Smoke-test Chrome, Edge, Brave and Firefox separately |

After the generic suite passes, check LinkedIn, Glassdoor, Wellfound and an unrelated everyday form only in authorized test sessions with safe data. Never submit a real application for testing. Do not bypass login or site restrictions. Record page, browser, date, result, skipped controls and blockers without personal information. Add small origin-specific adapters only for reproduced failures, with regression fixtures. All adapters must use the shared safety and learning policies.

Deliver source, lockfile, scripts, tests, packaged builds, README with installation and troubleshooting, PRIVACY.md and TESTING.md with actual results and unverified coverage. Explain temporary Firefox loading and signing requirements for normal distribution. Keep build archives separate from source. Do not publish or upload anything.

## Prompt to start Antigravity

Read ANTIGRAVITY.md in the workspace root and implement the extension from scratch. Start by inspecting the directory and toolchain, preserve existing work, and write a short checklist. Then immediately scaffold the project and execute all eight steps in order. Build an end-to-end slice early so I can enter a profile, enable autofill, submit a synthetic form manually and see a new answer reused. Continue through both browser builds, encrypted restore, privacy checks and tests. Use the guide's defaults for routine decisions. Never submit real applications or upload personal data. Keep the checklist current and fix failures as you go. Finish with exact install commands, artifact paths, test results and any browser or website coverage you could not verify. Do not stop after planning.

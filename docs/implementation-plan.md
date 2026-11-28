# Implementation Plan

## Overview

This document defines the implementation phases for Episode Roulette. Work must follow this order. Do not skip phases.

---

## Phase 1: Project Scaffold

**Goal**: The shared WebExtension content script builds for Chrome and can be wrapped for macOS Safari.

**Deliverables**:
- `package.json` with dependencies (`vite`, `typescript`, `@crxjs/vite-plugin`)
- Committed package lockfile and matching `package.json#engines` pinned to Node 24 LTS; CI installs with `npm ci`
- `.gitignore` excludes `dist/`, `safari/Extension/Resources/`, `safari/GeneratedVersion.xcconfig`, Xcode user state, DerivedData, and local signing configuration
- `tsconfig.json` with strict mode, ES2020 target
- `vite.config.ts` configured to emit one universal Manifest V3 WebExtension build to `dist/webextension/`
- `src/manifest.ts` as the canonical manifest source, with version read from `package.json`, containing:
  - `content_scripts` matching `*://*.netflix.com/*`
  - `host_permissions` for `*://*.netflix.com/*`
- `src/content.ts` — minimal entry point, logs "Episode Roulette loaded"
- Build scripts in `package.json`:
  - `npm run build` → clean and emit `dist/webextension/`
  - `npm run safari:init` → guarded one-time creation of the Xcode wrapper with `safari-web-extension-converter`; fail if `safari/` contains any entry other than approved bootstrap documentation/placeholders
  - `npm run safari:sync` → run the production build, stage and verify a complete `dist/webextension/` mirror, then replace `safari/Extension/Resources/` and synchronize native marketing versions from `package.json`
  - `npm run safari:build` → sync resources, then perform an unsigned Xcode build
- `safari/EpisodeRoulette.xcodeproj` with shared scheme `EpisodeRoulette`, generated once and committed
- `safari/Extension/Resources/` as uncommitted generated WebExtension resources referenced by the Safari extension target
- Every non-generated app/extension source, plist, entitlement, icon, shared-scheme, and configuration file required for the unsigned Xcode build is committed; user-specific state, credentials, signing artifacts, DerivedData, and generated WebExtension resources are excluded
- The extension target has a committed `Sync WebExtension Resources` build phase that copies the contents of `safari/Extension/Resources/` into `${TARGET_BUILD_DIR}/${UNLOCALIZED_RESOURCES_FOLDER_PATH}/`; no per-generated-file references or project edits occur during synchronization
- A committed `safari/LocalSigning.xcconfig.example` documents local overrides; developers use ignored `safari/LocalSigning.xcconfig` for team and bundle-identifier overrides
- Every build configuration uses committed `safari/Base.xcconfig`, which includes ignored `GeneratedVersion.xcconfig` and optionally includes ignored `LocalSigning.xcconfig`; generated version values precede local signing overrides
- Phase 1 verifies full Xcode installation and records the tested `safari-web-extension-converter` invocation in `docs/safari.md` before creating the wrapper
- Safari wrapper configuration for the same Netflix host access and content script

No background service worker is registered in Chrome or Safari. All core behavior runs in the shared Netflix content script. A background runtime may be added only after a concrete browser-level or cross-tab responsibility is documented and approved.

**Superseded for onboarding only (2026-09-14)**: Phase 12 adds a single background service worker whose only responsibility is the install and uninstall onboarding redirects. See `docs/module-specs/background.ts.md`.

**Exit criteria**: `npm run build` emits the documented universal Chrome-compatible WebExtension contract, `npm run safari:sync` produces an exact byte-for-byte resource mirror and synchronized marketing versions, and `npm run safari:build` builds the committed Xcode wrapper. A failed sync leaves either the prior verified resource directory or no generated directory, never a partially copied destination. Tests verify generated resources are ignored/untracked and present at the extension bundle root. Manual Chrome loading is deferred to Phase 7 so shared feature implementation can proceed against the verified Safari development environment without creating browser-specific product code.

---

## Phase 2: Netflix SPA Navigation Detection

**Goal**: Track the active Netflix title context and confirm a series from its rendered episodic UI.

**Modules**:
- `src/netflix/observer.ts`
- `src/netflix/detector.ts`
- `src/netflix/selectors.ts`
- `src/netflix/season-controller.ts` (Phase 2 implements only the shared `getValidEpisodeRows()` structural-validation API; Phase 4 adds season interaction)

**Deliverables**:
- URL polling (500ms interval) that detects path and `jbv` changes
- Neutral route events; observer does not classify movies or series
- Temporary MutationObserver on `document.body` only while locating the active title-details root
- Scoped MutationObserver on the active title-details root after it is found
- `popstate` and `hashchange` event listeners
- Candidate title-details detection via `/title/<id>` or a numeric `jbv=<id>` query parameter
- Series confirmation via rendered episode rows; season controls are supporting but optional
- Single-season confirmation when episode rows exist without season controls
- `selectors.ts` as single source of truth for all DOM queries
- Series classification scoped to the active title-details root
- Phase-limited orchestration that records scoped episodic DOM confirmation but defers all UI injection to Phase 3

**Exit criteria**: Title overlay/path changes are detected, movie details do not activate the extension, episodic UI inside the active details root confirms a series, and unrelated browse-page mutations do not affect classification.

---

## Phase 3: UI Injection

**Goal**: Inject a styled "Random Episode" button on series pages.

**Modules**:
- `src/ui/button.ts`
- `src/ui/styles.ts`
- `src/ui/feedback.ts`
- `src/netflix/dom-utils.ts` (Phase 3 implements only `resilientQuery()` and abortable `waitForElement()`; Phase 4 adds the remaining DOM wait utilities)

**Deliverables**:
- Button creation and insertion next to Netflix's Play button
- While waiting up to five seconds for Netflix's Play button after series confirmation, show a disabled `Loading Episode Roulette...` indicator over the lower-left of the active title-details root; replace it with the ready button when placement becomes available, and remove it silently on timeout or cancellation
- CSS injection matching Netflix's design language (dark theme, red accent, Netflix font/spacing)
- Three button states: loading, ready, error
- Button is injected enabled in ready state; no episode discovery runs on injection
- Until the discovery/playback flow is wired in Phase 5, the ready button has no registered operation handler and remains ready when clicked
- Cleanup on navigation away from series page
- `button.ts` for state rendering and loading animation; `feedback.ts` for error-toast lifecycle
- `styles.ts` for all extension button, tooltip, animation, and toast CSS

**Exit criteria**: Confirmed series show immediate disabled spawn feedback while Play-button placement is pending; the ready button appears next to Play when available, matches Netflix style, and all extension UI disappears on timeout, cancellation, or navigation away.

---

## Phase 4: Episode Discovery

**Goal**: Collect all playable episodes from all seasons of the current series.

**Modules**:
- `src/discovery/season-traverser.ts`
- `src/discovery/episode-collector.ts`
- `src/netflix/dom-utils.ts`
- `src/netflix/season-controller.ts`
- `src/netflix/episode-identity.ts`

**Deliverables**:
- Strategy-based season enumeration with implicit-season and verified Netflix custom-dropdown strategies
- Shared abortable season controller used by discovery and playback
- Shared deterministic episode identity parser and resolver used by collector and navigator
- Programmatic custom-dropdown switching using toggle, menu, and menu-item selectors
- DOM update waiting (MutationObserver with timeout)
- Season transition validation using active toggle identity, with changed episode content required only when switching from a different active season
- Episode-section expansion and row-count stabilization
- Exact count validation when Netflix's season menu declares an episode count
- Episode element parsing per season
- Aggregation across all seasons
- One scoped retry for a season that fails to switch or collect
- DOM-driven season initialization, activation, expansion, and stabilization with a 10-second absolute safety deadline per attempt
- Atomic completeness policy: no partial randomization or partial cache entries
- `dom-utils.ts` with `resilientQuery()` helper (tries multiple selectors)

**Exit criteria**: For a given series, returns all episodes across all enumerated seasons, or fails after one retry of the failed season without exposing partial results. Traversal has no cache dependency.

---

## Phase 5: Random Selection + Playback

**Goal**: Select a random episode and trigger Netflix-native playback.

**Modules**:
- `src/engine/randomizer.ts`
- `src/engine/navigator.ts`

**Deliverables**:
- Uniform random selection from episode array
- Durable episode metadata with no cached DOM references
- Reactivate selected season, expand it, and uniquely re-resolve the current episode row
- Native click only after identity validation; no title-URL fallback
- Button click changes the button to loading and triggers the Phase 5 uncached flow: fresh complete discovery → select → play
- Phase 5 logs non-abort failures and returns the button to ready for explicit retry; cache ownership, typed user-facing error dispatch, stale-cache rediscovery, and `/watch/` confirmation remain Phase 6 responsibilities

**Exit criteria**: Clicking "Random Episode" re-resolves and clicks exactly the selected Netflix episode. Ambiguous or inconsistent matches fail without clicking another episode.

---

## Phase 6: Integration + Polish

**Goal**: Wire all modules together. Handle edge cases. Production quality.

**Deliverables**:
- Full flow in `content.ts`: observe → detect → inject ready button → user click → discover/cache → randomize → play
- Error handling for all failure modes (see `docs/error-handling.md`)
- Loading UX during discovery
- Persistent clickable error state with a five-second toast and explicit user retry
- Complete-catalog cache management per series until tab refresh/close
- `content.ts` is the sole cache owner and guards every cache write by active generation and title ID
- No selection history, playback history, repeat prevention, or probability weighting
- One invalidation and fresh discovery when live playback validation proves cached metadata stale
- Cleanup on navigation away
- AbortController cancellation plus monotonically increasing title-context generation
- Stale-side-effect guards before cache writes, UI updates, randomization, and final playback click
- Five-second `/watch/` confirmation after native episode click
- Idempotent content-script `start()`/`stop()` lifecycle with `pagehide` teardown
- Edge case handling:
  - Movies (no button injected)
  - Single-season series
  - Series with 30+ seasons
  - Netflix custom season dropdown
  - Initially truncated episode lists
  - Named season labels, including name-only entries, with durable normalized identity
  - Fast navigation between series
- Five-second selection status toast with season and episode information; exact later failures replace it

**Exit criteria**: Extension works end-to-end on real Netflix. Handles edge cases gracefully.

---

## Phase 7: Chrome Compatibility Validation

**Goal**: Validate the completed shared WebExtension implementation in desktop Chrome without forking browser behavior.

**Deliverables**:
- Load `dist/webextension/` as an unpacked extension in current stable desktop Chrome
- Confirm the emitted Manifest V3 extension installs without browser-specific rewriting
- Confirm Netflix-only host access and no background service worker (historical; superseded for onboarding only by Phase 12)
- Run the completed shared feature flow on live Netflix in a logged-in normal profile
- Validate route detection, series classification, UI injection, complete discovery, random playback, cancellation, cache behavior, and retryable errors
- Record any Chrome-specific incompatibility before introducing a browser adapter or runtime branch
- Keep all product logic shared; any required browser-specific runtime behavior needs a documented incompatibility, architecture update, and user approval

**Exit criteria**: The universal `dist/webextension/` build loads directly in desktop Chrome and passes the Chrome live smoke checklist with behavior equivalent to the Safari implementation. Any incompatibility is documented and resolved without an undocumented browser fork.

---

## Phase 8: Testing + Validation

**Goal**: Complete automated, packaging, CI, and cross-browser release validation.

**Approved sequencing exception**: Phase 8 automated tests, package assertions, and CI may be implemented while Phase 7 is blocked only on the user's authenticated Chrome smoke test. This does not waive or satisfy Phase 7. Phase 8 and release readiness remain incomplete until the pending live Chrome and final signed Safari checks are reported.

**Modules**:
- Vitest unit tests for selectors, detector, DOM utilities, parsing, normalization, randomization, and matching
- jsdom fixture integration tests for orchestration, custom-dropdown traversal, expansion, retries, cancellation, caching, feedback, and playback resolution
- Reusable Netflix desktop fixture builders for movie, implicit-season, and multi-season detail overlays
- Manual smoke testing on real Netflix in desktop Chrome and macOS Safari with logged-in normal profiles
- CI runs `npm test` and `npm run build` on all supported runners; a macOS job also runs `npm run safari:build`

**Exit criteria**: All unit and fixture integration tests pass, the universal build succeeds, the unsigned Safari Xcode wrapper build succeeds on macOS CI, and the live Netflix smoke checklist passes in desktop Chrome and macOS Safari. Kids profiles, iOS/iPadOS Safari, and automated live-Netflix E2E are out of scope.

---

## Phase 9: Multi-Provider Core Contract

**Goal**: Add provider identity and a single provider-runtime seam without changing Netflix behavior.

**Deliverables**:
- Provider-qualified `TitleContext`, `Episode`, `SeriesInfo`, and cache keys.
- Shared provider runtime contract selected by exact host.
- Netflix adapter delegating to the existing Netflix detector, observer, discovery, navigator, and `/watch/` confirmation.
- Shared orchestrator tests for provider selection, cache isolation, cancellation, complete catalogs, randomization, and provider playback confirmation.

**Exit criteria**: All existing Netflix tests pass unchanged in behavior; provider-qualified cache isolation and dispatch tests pass; no Prime DOM behavior is implemented in this phase.

---

## Phase 10: Prime Video Chrome Provider

**Status**: complete (2026-08-16)

**Goal**: Add random episode selection for authenticated Prime Video India desktop Brave/Chromium with English UI.

**Modules/specs**:
- Prime route/root detection and selectors.
- Prime complete eligible-catalog discovery.
- Prime episode identity and live matching.
- Prime native playback and URL-preserving player confirmation.
- Prime-specific placement through the shared button owner.

**Approved behavior**:
- Exact `www.primevideo.com` host scope only, with no broad Amazon permissions.
- Prime detail routes use opaque `/detail/<id>` identities.
- Season links navigate to season detail identities and replace the displayed catalog.
- Only rows with a native `episodes-playbutton` and no unavailable/`COMING SOON` marker are eligible.
- Discovery is complete-or-fail and never randomizes partial data.
- Playback waits for the matching `#dv-web-player` / `div[aria-label="Web Player"]` overlay and completed loading state; URL changes are not confirmation.
- Prime restart-from-beginning is excluded until separately observed and approved. **Update**: Prime restart was later observed and approved separately; the approved mechanism is `video.currentTime = 0` on the playing episode video, live-verified 2026-08-15. Netflix `M7375` does not apply to Prime. See `docs/module-specs/prime-video-playback.md`.

**Exit criteria**: Prime fixtures pass; manifest/package assertions pass; authenticated India/English live Brave smoke confirms movie exclusion, complete eligible discovery across supported seasons, repeated random rolls, safe native playback, player confirmation, cancellation, and teardown; the full Netflix suite remains green. Chrome stable validation follows the Brave smoke before release. **All exit criteria verified** (2026-08-16).

---

## Phase 11: Prime Cross-Browser and Release Validation

**Status**: complete (2026-08-16)

**Goal**: Validate Prime in Chrome and decide whether to expand Safari scope.

**Exit criteria**: Current desktop Chrome live smoke passes with behavior equivalent to Brave, Netflix regressions remain green, and Safari Prime is either separately validated against new approved evidence or remains explicitly deferred. **All exit criteria verified** (2026-08-16): Chrome stable smoke passed with behavior equivalent to Brave; Netflix regression green; Safari Prime remains explicitly deferred by user decision (2026-08-16) until enough requests or donations justify its cost.

---

## Phase 12: Install and Uninstall Onboarding Hooks

**Status**: complete (2026-09-14)

**Goal**: Send new users to a welcome page on install and offer a short exit survey on uninstall, without adding product logic to a background runtime.

**Deliverables**:
- `src/background.ts` as the only background runtime, registering `chrome.runtime.setUninstallURL` and handling `chrome.runtime.onInstalled`
- Install redirect to `https://episode-roulette.prakashsewani.com/thanks`, uninstall redirect to `https://episode-roulette.prakashsewani.com/uninstalled`
- No new extension permissions: `chrome.tabs.create` and `setUninstallURL` are both permission-free
- Feature detection for browsers without `setUninstallURL` (Safari) and non-fatal warning logging for either hook
- `scripts/assert-packaging.mjs` updated to require exactly the approved background declaration while keeping the zero-permission assertion
- Unit tests simulating the install and update events, the uninstall URL registration, the Safari path, and a rejected tab creation
- Both destinations hosted by the `episode-roulette-website` repository, whose SPA fallback and assets binding were repaired so the redirect targets load directly

**Exit criteria**: the emitted manifest declares exactly one background service worker and zero permissions; package assertions pass in both WebExtension and Safari modes; the install tab opens once on a fresh install; the uninstall URL is registered at worker startup and after install; onboarding failures never affect product behavior. **All exit criteria verified** (2026-09-14) except the live uninstall redirect, which only fires after a real uninstall of the published build.

---

## Phase 13: Failure Reporting

**Status**: complete (2026-09-20)

**Goal**: Turn every user-facing failure into an actionable, reportable event. When discovery, traversal, or episode selection fails, the extension shows an error snackbar that carries a **Report** link, and that link opens a pre-filled form on the product website so provider DOM changes can be diagnosed from real user reports.

**Deliverables**:
- Stored procedure/flow is unchanged: no new permissions, no background responsibility, no new host access
- `src/report.ts` as the only owner of the report URL contract (`REPORT_BASE_URL`, error classification, extension version lookup, query-param construction)
- Stable report error codes: `discovery`, `no-episodes`, `playback-resolution`, `playback-timeout`, `unknown`
- `reason` populated from the existing `SeasonControllerFailureReason` union when a season-controller failure caused the discovery failure
- `seasonLabel` carried structurally from the failed season, not parsed out of an error message
- `PlaybackTimeoutError` as a typed distinction for the playback-confirmation timeout, replacing message-string matching
- `feedback.ts` error toasts support an optional action link; an error toast with an action persists until dismissed, replaced, or navigation-cleaned, and never appears on abort
- `styles.ts` owns the snackbar action and close-button CSS
- `content.ts` attaches the report action in every user-facing error branch after its existing current-context guard
- Website `episode-roulette-website`: a `/report` route whose form options are preselected from `code`, `reason`, `provider`, and `season`, a hidden-by-default disclosure of exactly what will be submitted, and a worker that stores the extended submission payload
- `PRIVACY.md` documents the user-initiated report payload

**Out of scope**: popup report affordance, series-name scraping, background-worker involvement, any new extension permission, and Chrome Web Store API v2 migration.

**Exit criteria**: Every user-facing error toast offers a working report link; the link opens a form with the failed operation's options already selected; a report submitted from that form is stored by the website; abort, non-series, and cache-recovery paths still show no report affordance; the full automated gate passes; the website is deployed and verified live before the extension tag is pushed. **All exit criteria verified** (2026-09-20), including the `v1.6.0` publish (`uploadState: 'SUCCESS'`, `status: ['OK']`). One manual check remains open: clicking the snackbar Report link from a real provider failure in the shipped build, which cannot be forced on demand.

---

## Phase 14: Netflix Random Title from My List and Genre Pages

**Status**: in progress (specs approved 2026-11-28; implementation started)

**Source**: User suggestions collected through the Episode Roulette website: "Shuffle entire watchlist" (3 requests) and "Genre-based random picks" (3 requests), all for Netflix.

**Goal**: Add a random-title action to Netflix My List and Netflix genre/category browse pages.

**Approved behavior (user decisions, 2026-11-28)**:
- On Netflix My List, the action picks one title uniformly at random from the complete My List.
- On Netflix genre/category pages (`/browse/genre/<id>`), the same action picks one title at random from that page's titles. Prime category pages are out of scope for this phase.
- If the picked title is a series, the extension opens it and automatically runs the existing complete-catalog random episode roll and playback path.
- If the picked title is a movie, the extension starts the movie's native playback.
- The existing title-page Random Episode behavior, complete-catalog-only policy, Netflix playback contracts, and manifest host allowlist are unchanged.
- Normative details (collection, completeness, row eligibility, intent hand-off, movie detection, report codes) live in the Phase 14 module specs under `docs/module-specs/browse-*.md`, `pick-intent.ts.md`, and `movie-playback.ts.md`, approved by the user on 2026-11-28.

**Exit criteria**: Fixture tests for My List and genre collection, series auto-roll, and movie playback pass; full existing suite remains green; manifest host allowlist is unchanged; user-confirmed live Chrome/Brave smoke covers My List (series and movie picks), a genre page, cancellation on navigation, and regression of the title-page Random Episode flow.

---

## Phase 15: Prime Video Random Title from Watchlist

**Status**: not started (approved 2026-11-28; ordered after Phase 14 so it can reuse Phase 14's shared browse modules)

**Source**: User request on 2026-11-28 to extend the watchlist shuffle to Prime Video.

**Goal**: Add the same random-title action to the Prime Video India watchlist (`/mystuff/watchlist`, including the `all`, `movie`, and `tv` filter routes).

**Approved behavior (user decisions, 2026-11-28)**:
- Same product rule as Phase 14: pick one title uniformly at random from the complete watchlist; a picked series opens and runs the existing complete-catalog Prime random episode roll and playback; a picked movie starts native playback.
- The watchlist's own Movies / TV shows filter scopes the pick when the user has selected it.
- Eligibility follows the existing Prime policy: only titles the user can play are eligible.
- Prime genre/category pages remain out of scope.

**Required before code**: Normative specs reusing the Phase 14 browse modules where possible, Prime watchlist selectors confirmed against dated live evidence in `docs/selectors-reference.md`, and a decision on how a series card that links to a specific season detail page maps to the existing Prime discovery entry point.

**Exit criteria**: Fixture tests for watchlist collection, filter scoping, eligibility exclusion, series auto-roll, and movie playback pass; full Netflix and Prime suites remain green; manifest host allowlist is unchanged; user-confirmed live Brave/Chrome smoke on Prime Video India covers series and movie picks, an excluded non-entitled title, the filter tabs, and regression of the Prime title-page Random Episode flow.

---

## Phase 16: Quality-of-Life Improvements

**Status**: not started (approved 2026-11-28 by the user's "do all improvements / features, then release at once"; scope chosen by the coordinating session under delegated approval)

**Scope**:
- **Provider-aware popup text**: the popup names the provider the user is on (Netflix or Prime Video) and recognizes the Phase 14/15 browse pages, so it never says "Open a Netflix TV series" on Prime.
- **Keyboard shortcut**: a `chrome.commands` shortcut (suggested `Alt+Shift+R`, user-rebindable in `chrome://extensions/shortcuts`) that triggers the same action as the visible button on the current page (Random Episode on a series, Random Title on a browse page). The existing background worker relays the command to the active tab; no new permission.
- **Prime first-roll progress**: while Prime discovery visits seasons, the button's loading state shows progress (for example "Season 3 of 7") instead of an unchanging spinner.

**Exit criteria**: unit/fixture tests for each item; full suite, build, and package assertions pass; manifest permissions unchanged; user-confirmed live smoke of the shortcut on both providers, the popup text on both providers, and Prime progress on a multi-season title.

---

## Phase 17: Personalized Rolls with Local Storage

**Status**: not started (approved 2026-11-28, same approval as Phase 16)

**Policy change (user-approved 2026-11-28)**: the extension may keep small per-user data in `chrome.storage.local`, on the device only. This adds the `storage` permission (no install warning) and replaces the earlier "in-memory, history-free cache" rule for the features below. Nothing leaves the device. `PRIVACY.md`, the store listing, the permissions justification, and `scripts/assert-packaging.mjs` must be updated to match.

**Scope**:
- **No-repeat shuffle (default on, toggle in popup)**: per series, episodes already rolled are skipped until every eligible episode has been played once, then the cycle resets. Picks stay uniform over the not-yet-rolled set.
- **Season filter**: per series, the user can exclude seasons from rolls in the popup. The complete-catalog rule still applies to discovery; the filter only narrows the pick.
- **Recent rolls and re-roll in the popup**: the last 10 rolls (provider, series, season/episode label, time), plus a "Roll again" button for the current series.
- **Catalog cache across refresh**: a completed series catalog is cached in storage for 24 hours, keyed by provider and title, so re-rolls after a page refresh skip rediscovery. A failed play from a stale cache invalidates that entry and rediscovers.
- **Clear data**: a popup control to erase all stored data.

**Exit criteria**: unit/fixture tests for storage, no-repeat cycles, the season filter, history, cache expiry and invalidation, and clearing; full suite, build, and updated package assertions pass; `PRIVACY.md` and store copy updated; user-confirmed live smoke on Netflix and Prime.

**Deferred, with reasons (2026-11-28)**: weighting toward unwatched episodes (no reliable watched-state signal across providers); a Prime "fast mode" that samples one season first (breaks the uniform-pick promise; the cross-refresh cache solves the same pain); "mystery mode" (the provider's player shows the title anyway); non-English UI support (needs per-locale live validation); a dedicated layout-change health check (the v1.6.0 Report link already covers it).

---

## Release Pipeline: Chrome Web Store API v2 Migration

**Status**: not started (required before the next release, 2026-11-28)

**Reason**: `scripts/publish-chrome.mjs` still calls the Chrome Web Store API v1.1, whose support ended on 15 October 2026, and the OAuth consent screen in Testing makes the refresh token expire weekly. The next tag-triggered `Release` run cannot be expected to publish until this is fixed.

**Scope**: Migrate the publish script and `Release` workflow to the Chrome Web Store API v2 with a long-lived credential, update `docs/release.md` and `knowledge-transfer/build-testing-release.md`, and list the account-side steps the user must perform (credential creation and GitHub secrets). No extension source, manifest, or permission changes.

**Exit criteria**: The publish script targets only v2 endpoints; unit or dry-run checks of the request construction pass; the docs describe the new secrets; a real release run succeeds once the user has configured the credential.

---

## Plex Provider Research (docs only)

**Status**: complete as drafts (2026-11-28) merged to main at commit `a5a104e`; drafts are not approved for implementation

**Source**: One website request for Plex.

**Scope**: Research Plex Web (`app.plex.tv`) and draft provider specs following `docs/module-specs/provider-contract.md` and `knowledge-transfer/provider-expansion.md`. No source code, manifest, or permission changes. Implementation needs a future numbered phase approved by the user once demand justifies it.

---

## Notes

- **Stretch goals** (exclude-season controls, repeat prevention, keyboard shortcuts, or weighting) remain out of scope unless separately approved. **Prime restart-from-beginning is implemented and approved** (see `docs/module-specs/prime-video-playback.md`); it is no longer a stretch goal.
- **Approved dependencies/tools**: runtime/build dependencies listed in Phase 1, `vitest` and `jsdom` as development-only test dependencies, and Apple Xcode plus `safari-web-extension-converter` for Safari packaging.
- **Do not change architecture** without updating `docs/architecture.md` first.
- Prime phases are ordered after the completed Netflix phases; all implementation phases (1–12) are complete and Phase 13 (Failure Reporting) is in progress. Netflix regression remains mandatory for any future change.
- **Safari publishing is deferred by user decision (2026-08-16)** until enough requests or donations justify its cost. The Safari wrapper and `safari:sync`/`safari:build`/`safari:init` tooling remain intact and may be resumed when the user re-opens Safari scope; no Safari work is required for the Chrome Web Store release.
- **Mobile support is held with Safari (user decision, 2026-11-28).** Chrome and other browsers on Android/iOS do not run these extensions; the only mobile path is iOS/iPadOS Safari, which stays deferred with Safari publishing. One website request for mobile support is recorded.
- **Delegated approval (user instruction, 2026-11-28):** the user authorized the coordinating session to approve the Phase 14/15 spec plans and direct implementation. On 2026-11-28 the user also delegated the release decision: the coordinating session may bump the version and push the release tag for the Phase 14/15 release once every gate in the `AGENTS.md` deploy-readiness checklist passes, including the user's own confirmed live smoke. Account credentials and secret values stay with the user.

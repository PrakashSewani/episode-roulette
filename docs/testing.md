# Testing Strategy

## Overview

Episode Roulette uses unit tests, jsdom fixture integration tests, and focused manual validation on live Netflix. Automated tests cover the complete documented lifecycle without depending on a real Netflix account. Live authenticated Netflix is a manual smoke layer because production E2E would require session management and would be brittle against Netflix deployment changes.

---

## Testing Layers

### 1. Unit Tests

**Framework**: Vitest

**What to test**:
- `randomizer.ts` — Pure function, easy to test
- `selectors.ts` — Selector configuration (no DOM needed)
- `detector.ts` — Title identity extraction and scoped episodic-DOM classification
- `observer.ts` — Neutral route events and observer scope transitions
- `dom-utils.ts` — DOM query helpers (with jsdom)
- `season-controller.ts` — Enumeration, already-active activation, switching, expansion, and deadlines
- `episode-identity.ts` — Normalization, parsing conflicts, and deterministic matching
- `button.ts` — Scoped injection and retryable states
- `feedback.ts` — Toast replacement and stale-timer guards, along with actionable snackbar rendering and persistence
- `report.ts` — Error classification, structured failure-detail propagation, extension-version lookup, and report URL construction
- `background.ts` — Onboarding hook registration, install event handling, and browsers without `setUninstallURL`

**Setup**:
```bash
npm install -D vitest jsdom
```

**Run**:
```bash
npm test
```

### 2. Fixture Integration Tests

**Framework**: Vitest with jsdom and fake timers

**Purpose**: Exercise multiple modules together against reusable Netflix DOM fixtures. Fixtures reproduce only the structures and transitions observed and documented for Netflix desktop; they must not duplicate implementation logic.

**Required fixtures**:

- Browse page with no active title details
- Movie `jbv` detail modal without episodic UI
- Implicit single-season detail modal
- Multi-season custom-dropdown detail modal
- Open dropdown menu with season counts and `See All Episodes`
- Truncated 10-row season with `section-expand`
- Fully expanded season
- Replaced/removed title-details root
- Hidden, disconnected, and multiple simultaneous dialog candidates
- Ambiguous and missing episode identity rows

**Required integration scenarios**:

- Route identity plus scoped DOM confirmation
- Unique visible validated title-root resolution
- Movie overlay never injects the button
- Five-second detection expiry stops observation without an error
- Series overlay injects one ready button
- Confirmed series shows one disabled spawn indicator while scoped Play-button placement is pending
- Spawn indicator is replaced by the ready button, and timeout/cancellation leaves no indicator
- User click starts discovery; opening the overlay alone does not
- Custom-dropdown enumeration, switching, expansion, and exact count validation
- Switched multi-episode seasons ignore transient zero-row and one-row renders until at least two valid rows exist
- Continuous thumbnail/layout mutations inside unchanged episode rows do not prevent stable collection
- One season retry followed by success or atomic failure
- Implicit-season failure uses the same one retry
- Season/count parser supports numeric and named labels with or without counts; it ignores documented actions and fails duplicate keys safely
- A-to-B route cancellation and stale-generation suppression
- Liveness-observer direct/ancestor root-removal detection while route watching remains active
- Idempotent start/stop and pagehide teardown
- Stale generation rejected immediately before cache writes
- Complete catalog cache reuse and one mismatch-triggered rediscovery
- Independent random selection with no history
- Season reactivation, unique row resolution, and final guarded click
- Phase 5 uncached button flow performs fresh discovery per click and returns to ready after non-abort failure
- Five-second `/watch/` confirmation after final click
- Retryable error state and provider snackbar behavior, including the persistent report action
- Every user-facing failure shows a snackbar whose report action carries the matching `code`, `provider`, and `titleId`, and an aborted operation shows none
- Selection status includes named/numeric season and episode information and is replaced by later failure feedback
- Manifest/build contract contains the provider content script, exactly one onboarding service worker, and exactly the `["storage"]` permission (Phase 17)

Tests use fake timers for polling, debouncing, five-second waits, and toast dismissal. Every test restores timers, DOM, observers, and module state.

### Browse Random Title fixtures and scenarios (Phase 14) (approved 2026-11-28)

New builder module `tests/fixtures/browse-page.ts`. Every builder returns an isolated DOM and a scroll harness that stubs `document.scrollingElement` geometry (`scrollTop`, `scrollHeight`, `clientHeight`). It mounts or unmounts card windows on `scroll` events, because jsdom has no layout. Fixture markup uses the proposed selectors only after `docs/selectors-reference.md` records live evidence. Until then, fixtures are written against the proposals and are updated together with `selectors.ts`.

**Required fixtures**:

- My Netflix page with Continue Watching, My List, and other rows; the My List row is a wrapping carousel with a recycled slot window and a native right button
- My List row longer than its window (requires several pages and wrap-around), a one-card row, and an empty My List row
- Zero and two rows headed `My List`
- A duplicate title inside one row (successor conflict)
- A card without a parsable title ID
- A right button that stops changing the window
- Genre page with a billboard, a page header, a sentinel that appends rows in batches and is then removed, a Continue Watching (`progress-card`) row, and titles repeated across rows
- A sentinel that is never removed
- Details overlay (`jbv`) open above a browse page
- Header anchors present and missing

**Required unit scenarios**: `browse-routes` (route table, `jbv` precedence, root resolution, layout), `browse-collector` (each fixture above), `browse-opener` (re-resolve, virtualized scroll-to-card, conflicting IDs, synchronous `beforeClick` then click), `pick-intent` (arm, consume, mismatch, TTL, clear), `movie-playback` (unique Play, ambiguous Play), and `button` options (default call unchanged, browse label and attributes).

**Required integration scenarios** (`tests/integration/browse-lifecycle.test.ts`):

- My List route injects exactly one `Random Title` button. Opening an overlay removes it, and closing the overlay restores it ready.
- Click → complete collection → uniform pick (stubbed `pickRandom`) → status toast → native card click → `?jbv=<id>` route → series confirmed → Random Episode button auto-runs `runPlayback` → `/watch/` → restart armed.
- Picked movie: no episodic UI by the deadline → scoped Play clicked once → `/watch/` confirmed → restart not armed.
- A late-rendering series within the deadline is never treated as a movie.
- Every browse failure shows the matching toast, button state, and report `code`/`reason`/`titleId`.
- Open-confirmation timeout clears the intent and errors the browse button.
- Cancellation: navigation mid-collection, a different title opened before consumption, and the overlay closed before confirmation are all silent with no click.
- `stop()` clears the intent and aborts browse work.
- Prime provider exposes no browse capability. A Prime category route activates nothing.
- **Regression**: the full existing title-page suite passes unchanged, and the manifest assertion is unchanged.

### Prime watchlist fixtures and scenarios (Phase 15)

Builders in `tests/fixtures/prime-watchlist.ts` follow `docs/module-specs/prime-video-watchlist.md`: a watchlist root with heading and filter tabs; cards with `Entitled`, `Unentitled`, and absent entitlement, for both entity types; a lazily appended second page; a position gap; and an unparsable card. Unit tests cover routes, collection, and opening. Integration tests in `tests/integration/prime-watchlist-lifecycle.test.ts` drive `content.ts` with the Prime provider through series auto-roll, movie Play, and the `not-playable` toast.

Manual (user-confirmed only): open a watchlist with more items than fit on one screen, record its size, and confirm complete collection, filter scoping (Movies / TV shows), an Unentitled title never being picked, series auto-roll across seasons, and movie playback.


### Manual smoke evidence — Phases 14 and 15 (2026-11-28)

**Genre regression and fix (2026-11-29, v1.7.1):** after v1.7.0 the user reported that every Netflix genre roll failed (scrolling and paging many rows overloaded the page), while My List and the Prime watchlist worked. The genre path was rewritten to read only rendered cards (see `browse-collector.ts.md`, Genre Collection). Verified by injecting the compiled collector into live Netflix in the coordinating session's browser: genre 83 collected 170 titles from 22 rows in 3.1 s without scrolling and opened the picked title ("Better Call Saul"); genre 1365 (`?bc=34399`) collected 173 titles from 21 rows in 1.5 s and opened "Extraction". The full extension build was not loaded in a browser for this check.

Source: the user ran the live smoke test on the build from branch `claude/phase12-browse-random-7520b8` (commit `d889ff6`) in Chrome/Brave and reported "All passed". The result was relayed to the implementing session by the coordinating session. Covered:

- Netflix My List: a series pick (auto-rolled a random episode) and a movie pick (native playback)
- A Netflix genre page: **passed; collection timing not measured**
- Prime Video watchlist on the All, Movies, and TV shows tabs: the Unentitled title (IF) was never picked, and an unplayable pick re-picked
- Regression of the title-page Random Episode: a numbered-season Netflix series, JoJo (named seasons), and a Prime series

Still open (not covered by this smoke test):

- Genre-page collection time against the 30 s guidance (see `browse-collector.ts.md`)
- The Prime watchlist completeness rule on a watchlist of **20+ items** (the test watchlist had 5) (see `prime-video-watchlist.md`)
- Wait-time tuning (Netflix short rows about 4.5 s, Prime watchlist at least about 6 s)

### Phase 16 scenarios (approved 2026-11-28)

- Background relay unit tests and content shortcut fixture tests, as listed in `docs/module-specs/commands.md`.
- Button: `setProgress` shows the text only while loading, and `setState` clears it.
- Prime discovery: a four-season fixture reports `Season 1 of 4` on the first visit and `Season 3 of 4` from a pending marker at index 2. A title without season links reports nothing. A throwing callback does not fail discovery.
- Manual: the shortcut on Netflix and Prime series and browse pages, the shortcut while loading, and Prime progress on a multi-season title.

### Phase 17 storage and personalization tests

`chrome.storage.local` is mocked with an in-memory map in each test file that needs it. The shared `tests/setup.ts` leaves `chrome.storage` undefined, so existing suites exercise the "storage unavailable" fallback.

- `tests/unit/storage.test.ts`: defaults, invalid values, throwing or unavailable storage, schema reset, history cap and order, catalog TTL expiry and removal, catalog count cap, filter and rolled round-trips, and `clearAllData`
- `tests/unit/pick-episode.test.ts`: `pickEpisode` uniformity over the remaining set, full cycle then reset, the season filter, all-excluded, pruning, no-repeat off
- `tests/unit/roll-history.test.ts`: labels, series names from document titles, history entries
- `tests/unit/popup-personalization.test.ts`: provider and browse text, the no-repeat toggle, season checkboxes, the all-excluded message, recent rolls, Roll again, and Clear data
- `tests/integration/personalized-rolls.test.ts`: a stored catalog skips rediscovery after a "refresh", a stale stored catalog is invalidated and rediscovered once, no-repeat is recorded after the play, the season filter narrows the roll, all-excluded shows the message, `getStatus` returns seasons, and storage being unavailable still rolls; `tests/integration/browse-lifecycle.test.ts` covers the browse `getStatus` page and a popup roll on My List

Manual smoke (user-confirmed only): on Netflix and on Prime, roll twice and confirm the popup lists both rolls; refresh, roll, and confirm no rediscovery; exclude seasons and confirm rolls stay in the included seasons; exclude all and confirm the message; turn no-repeat off and on; clear data and confirm the popup resets.

### 3. Manual Netflix Validation

**What to test**:
- Button injection on real Netflix
- Episode discovery across seasons
- Random playback triggering
- SPA navigation detection
- Edge cases (movies, single-season series, etc.)

**How**:
1. Load `dist/webextension/` as an unpacked extension in Chrome.
2. Build and run the `safari/` wrapper from Xcode, then enable the extension in Safari Settings.
3. In each browser, navigate to Netflix and open the same supported TV series.
4. Verify button injection, complete discovery, and native playback in each browser.

Manual validation confirms that documented selectors and interaction assumptions still match Netflix. It does not replace automated lifecycle assertions.

The first complete Chrome live run is the dedicated Phase 7 compatibility gate. Phase 8 repeats the required Chrome and Safari smoke checks as part of final release validation after all automated and packaging gates pass.

Live automated browser E2E against Netflix is explicitly out of scope for the first release. Chrome and Safari both require manual authenticated smoke validation.

---

## Unit Test Cases

### randomizer.ts

```typescript
describe('pickRandom', () => {
  it('returns an element from the array', () => {
    const episodes = [{ id: 1 }, { id: 2 }, { id: 3 }]
    const result = pickRandom(episodes)
    expect(episodes).toContain(result)
  })

  it('throws on empty array', () => {
    expect(() => pickRandom([])).toThrow('empty array')
  })

  it('returns the only element for single-item array', () => {
    const episodes = [{ id: 1 }]
    expect(pickRandom(episodes)).toBe(episodes[0])
  })
})
```

---

## Test Organization

```text
tests/
├── setup.ts
├── fixtures/
│   ├── browse-page.ts        # Browse carousel and sentinel builders
│   ├── prime-video.ts
│   └── title-details.ts
├── unit/
│   ├── background.test.ts
│   ├── button.test.ts
│   ├── detector.test.ts
│   ├── dom-utils.test.ts
│   ├── episode-collector.test.ts
│   ├── episode-identity.test.ts
│   ├── feedback.test.ts
│   ├── navigator.test.ts
│   ├── observer.test.ts
│   ├── popup.test.ts
│   ├── prime-provider.test.ts
│   ├── providers.test.ts
│   ├── randomizer.test.ts
│   ├── report.test.ts
│   ├── restart.test.ts
│   ├── season-controller.test.ts
│   ├── selectors.test.ts
│   └── styles.test.ts
└── integration/
    ├── content-lifecycle.test.ts
    └── season-traversal.test.ts
```

The `tests/setup.ts` chrome mock supplies the runtime surface the content script touches, including `chrome.runtime.getManifest()` for the report version parameter.

Fixtures expose builders rather than static shared DOM nodes so each test receives an isolated document state. Netflix selector strings used by fixtures should describe the simulated external DOM; assertions must exercise production selectors and behavior.

### detector.ts

```typescript
describe('detect', () => {
  it('detects a title-page candidate from a title path', () => {
    const context = getTitleContext('https://www.netflix.com/title/80057281')
    expect(context?.titleId).toBe('80057281')
    expect(context?.source).toBe('title-path')
  })

  it('detects a title-details candidate from a browse overlay', () => {
    const context = getTitleContext('https://www.netflix.com/browse/genre/83?jbv=81598435')
    expect(context?.titleId).toBe('81598435')
    expect(context?.source).toBe('jbv')
  })

  it('rejects non-title URLs', () => {
    expect(getTitleContext('https://www.netflix.com/browse')).toBeNull()
  })

  it('confirms a series inside the supplied details root', () => {
    const root = document.createElement('div')
    root.innerHTML = '<div data-uia="episode-selector"><div data-uia="titleCard--container" role="button"></div></div>'
    const context = getTitleContext('https://www.netflix.com/title/80057281')!
    const result = detectSeries(context, root)
    expect(result.status).toBe('series')
  })

  it('ignores episode rows outside the supplied details root', () => {
    document.body.innerHTML = '<div data-uia="titleCard--container" role="button"></div><div id="details"></div>'
    const root = document.querySelector('#details')!
    const context = getTitleContext('https://www.netflix.com/title/80057281')!
    expect(detectSeries(context, root).status).toBe('unconfirmed')
  })
})
```

### dom-utils.ts

```typescript
describe('resilientQuery', () => {
  it('returns first matching element', () => {
    document.body.innerHTML = '<div id="test"></div>'
    const result = resilientQuery(['#test', '#missing'])
    expect(result?.id).toBe('test')
  })

  it('returns null when no match', () => {
    const result = resilientQuery(['#missing1', '#missing2'])
    expect(result).toBeNull()
  })
})
```

---

## Manual Test Checklist

### Series Detection
- [ ] Button appears on TV series page
- [ ] Button does NOT appear on movie page
- [ ] A `/title/<id>` or `?jbv=<id>` URL without episodic UI remains a candidate and does not inject the button
- [ ] Movie details opened through `?jbv=<id>` do not inject the button
- [ ] Series details opened through `?jbv=<id>` inject the button after episodic UI appears
- [ ] Episode-like elements in browse carousels do not confirm the open title as a series
- [ ] Detection queries are scoped to the active title-details container
- [ ] Closing or replacing a details overlay disconnects its scoped observer
- [ ] Episode rows confirm a series even when no season control exists
- [ ] Button does NOT appear on a browse page without an open series details overlay
- [ ] Button disappears when navigating away from series
- [ ] Button reappears when navigating to another series

### Button Injection
- [ ] Button is positioned next to Play button
- [ ] A confirmed series shows disabled `Loading Episode Roulette...` feedback while Play-button placement is pending
- [ ] The temporary indicator disappears on timeout, cancellation, or ready-button placement
- [ ] Button styling matches Netflix design
- [ ] Button is enabled and ready before discovery has run
- [ ] Opening a confirmed series does not switch seasons in the background
- [ ] First click immediately changes the button to loading
- [ ] Button shows loading state throughout discovery
- [ ] Button shows error state on failure
- [ ] Error-state button remains enabled and clickable
- [ ] Clicking error dismisses the toast and transitions immediately to loading
- [ ] Error snackbar shows a Report link and a close button
- [ ] The snackbar stays on screen until it is dismissed, replaced, or navigation cleanup removes it
- [ ] Clicking Report opens the pre-filled form in a new tab without navigating the provider page
- [ ] Clicking close removes the snackbar immediately
- [ ] Navigation cancellation does not show an error or toast

### Episode Discovery
- [ ] Discovers episodes in first season
- [ ] Discovers episodes in last season
- [ ] Discovers episodes across all seasons (10+ seasons)
- [ ] Handles single-season series
- [ ] Treats an episode list without season controls as one implicit season
- [ ] Handles series with many episodes per season
- [ ] Enumerates all seasons from Netflix's custom dropdown menu
- [ ] Ignores non-season dropdown entries such as "See All Episodes"
- [ ] Named-season series complete discovery and playback through the shared dropdown path
- [ ] Ignores only documented action labels and fails duplicate named identities safely
- [ ] Confirms the requested season from dropdown toggle text and changed episode content
- [ ] Expands an initially truncated 10-row episode section
- [ ] Matches the final row count to Netflix's declared season count when available
- [ ] Retries a failed season once after re-querying its Netflix control
- [ ] Continues when the one retry succeeds
- [ ] Fails the complete operation when the retry also fails
- [ ] Never randomizes or caches a partial episode set
- [ ] Reopening a previously discovered series reuses its complete in-memory catalog
- [ ] Closing a details overlay does not erase a valid catalog
- [ ] Refreshing or closing the Netflix tab clears the in-memory catalog naturally

### Random Playback
- [ ] Clicking button starts playback
- [ ] Before Phase 6 caching, each Phase 5 click performs fresh complete discovery
- [ ] Phase 5 non-abort failures log the terminal error and return the current button to ready
- [ ] Episode is truly random (test multiple times)
- [ ] Repeat selections are allowed
- [ ] Selection probability is not affected by prior clicks or playback
- [ ] No selected or played episode history is stored
- [ ] Live cached-metadata mismatch invalidates one series and triggers at most one fresh discovery
- [ ] Selected season is reactivated before playback
- [ ] Selected episode is re-resolved from durable metadata, not a cached DOM element
- [ ] Number and normalized title identify the correct live row
- [ ] Index fallback is allowed only when complete-season row counts match
- [ ] Ambiguous or missing matches do not click any episode
- [ ] No fallback navigates to the series details URL
- [ ] Playback behaves like native Netflix (resume, buffering, etc.)
- [ ] Button stays loading until Netflix enters `/watch/`
- [ ] Missing `/watch/` transition after 5 seconds becomes a retryable error
- [ ] Works after page has been open for a while

### Browse Random Title (manual, user-confirmed only)
- [ ] My List shows one `Random Title` button at the approved anchor
- [ ] A My List roll that picks a series opens it and auto-plays a random episode from the complete catalog
- [ ] A My List roll that picks a movie starts native movie playback
- [ ] A large My List (record its size) completes collection, or fails cleanly within the deadline
- [ ] A genre page picks from its rows (Continue Watching excluded) after loading every row
- [ ] A My List roll pages the whole My List row (record its size) and never picks from other My Netflix rows
- [ ] Continue Watching, billboard, and promo titles are never picked
- [ ] Navigating away mid-collection, or closing the overlay before the roll starts, cancels silently
- [ ] Repeated rolls are independent; repeats are allowed
- [ ] The title-page Random Episode flow regression passes on a numeric-season and a named-season series

### Edge Cases
- [ ] Fast navigation between series
- [ ] Direct title A to title B navigation aborts A before B starts
- [ ] Closing the `jbv` overlay aborts discovery without an error toast
- [ ] Entering `/watch/` invalidates title-details work
- [ ] Late results from an old generation cannot update current UI or cache
- [ ] Abort between playback resolution steps prevents the final episode click
- [ ] `pagehide` stops observers, aborts work, clears UI, feedback, and in-memory cache
- [ ] Slow Netflix season rendering is handled by identity, content-change, and stable-count waits
- [ ] Series with special episodes
- [ ] Series with missing episode data

---

## Test Environment

- Latest stable desktop Chrome
- Latest stable macOS Safari and current Xcode supported by the development machine
- Desktop Netflix (not TV app)
- Logged-in Netflix account
- Normal profile (not Kids)
- Netflix UI language set to English

Netflix Kids profiles are outside first-release scope. They require separate live DOM observation, selector evidence, fixture coverage, and manual validation before support is claimed.

Non-English Netflix UI is outside first-release scope because the verified custom dropdown exposes season and episode counts through localized text. Each additional language requires observed label/count formats and fixture coverage before support is claimed.

iOS and iPadOS Safari are outside first-release scope. Their Netflix layouts, extension lifecycle, and packaging require separate observation and testing.

---

## Reporting Issues

When a test fails, document:
1. What was tested
2. What was expected
3. What actually happened
4. Netflix URL where issue occurred
5. Browser console logs (if any)

---

## Prime Video Validation Scope

The approved initial Prime environment is authenticated desktop Brave/Chromium in India with English UI. Brave is the user validation browser; the implementation uses standard WebExtension APIs and remains portable to Chrome. macOS Safari Prime support is deferred. Prime is live-validated end-to-end (2026-08-16).

Automated Prime fixtures must be provider-specific and based on the captured Reacher structure:

- detail wrapper and main root detection;
- movie/non-episodic exclusion;
- season links that navigate to opaque `/detail/<id>` routes;
- season catalog replacement;
- episode rows with `data-testid="episode-list-item"`;
- playable rows with `data-testid="episodes-playbutton"`;
- `COMING SOON` rows without a native play control;
- delayed catalog rendering and root replacement;
- durable episode identity and ambiguous/missing identity failure;
- complete eligible catalog and atomic failure;
- in-page `#dv-web-player` confirmation with loading-state handling;
- cancellation and stale-generation suppression.

Prime manual smoke must verify:

- movie exclusion and live-validated series button placement;
- one- and multi-season discovery;
- season URL navigation and catalog replacement;
- exclusion of `COMING SOON` and non-entitled cards;
- complete eligible catalog before randomization;
- repeated independent random selection with repeats allowed;
- safe live episode resolution and native click;
- URL-preserving player overlay confirmation;
- cancellation, detail-root replacement, and teardown.

Prime restart-from-beginning is implemented and approved for Prime (see `docs/module-specs/prime-video-playback.md`); the Netflix scrubber restart and the Prime `video.currentTime = 0` restart are separate mechanisms. Prime support is complete: the Chrome/Brave live smoke has passed and the full Netflix regression suite remains green (2026-08-16).

---

## Continuous Integration

Automated unit and fixture integration tests must run non-interactively in CI on every pull request.

CI uses Node 24 LTS as pinned by `package.json#engines`, then installs from the committed lockfile with `npm ci`. The macOS job uses a runner with full Xcode selected and verifies `xcodebuild` availability before Safari packaging validation.

Required CI commands:

```bash
npm test
npm run build
```

The macOS CI job additionally runs:

```bash
npm run safari:build
```

Release readiness requires:

- All unit tests pass
- All fixture integration tests pass
- Production build succeeds
- Chrome loads the universal manifest/build without browser-specific rewriting
- `safari/Extension/Resources/` has identical relative regular-file paths and bytes to `dist/webextension/`, with no extra files and no nested `webextension/` directory
- Safari Xcode wrapper builds unsigned on macOS CI (**required only when Safari is being shipped; Safari is currently deferred (2026-08-16)**)
- Manual Netflix smoke checklist passes on latest desktop Chrome and a locally signed macOS Safari build using logged-in normal profiles (**Safari portion required only when Safari is shipped**)

Live Netflix credentials and sessions must never be stored in the repository or CI.

The manifest/build assertion requires:

- Exactly one `background.service_worker` declaration, with no other background key and no `service_worker` anywhere else in the manifest, resolving to a file that exists in the package
- Permissions exactly `["storage"]` (Phase 17) and no optional host permissions
- A content script matching the approved provider hosts
- Host permissions limited to the approved provider hosts

The Safari package assertion requires:

- The wrapper embeds `safari/Extension/Resources/`, which exactly mirrors `dist/webextension/`
- The Safari extension requests Netflix website access only
- No duplicated product source exists under `safari/`
- Generated `safari/Extension/Resources/` is reproducible, ignored, and contains no tracked files
- The `manifest.json` loaded by Chrome and its mirrored Safari copy are byte-identical and contain the product version sourced from `package.json`
- Native app and extension `MARKETING_VERSION` values equal the package version; `CURRENT_PROJECT_VERSION` equals the validated positive integer build number
- The built Safari extension bundle contains `manifest.json` and the generated content-script asset
- The built extension has resource-relative `manifest.json` under `${UNLOCALIZED_RESOURCES_FOLDER_PATH}` with no extra nested `Resources/manifest.json`
- `xcodebuild -project safari/EpisodeRoulette.xcodeproj -scheme EpisodeRoulette -configuration Debug CODE_SIGNING_ALLOWED=NO build` succeeds

# Architecture

## System Overview

Episode Roulette is a WebExtension for Chrome and macOS Safari that operates as a shared content script injected into supported provider pages. The implementation supports Netflix and Prime Video (India, English UI) on desktop Chrome/Brave; Safari wraps the same universal build, but Safari publishing is currently deferred by user decision (2026-08-16) until demand justifies its cost. The orchestrator identifies the active provider/title context, confirms series from rendered episodic DOM, injects one shared UI button, discovers a complete eligible catalog through provider-native DOM interactions, and triggers random playback using provider-native controls.

Prime Video is an implemented, live-validated provider. Safari Prime support remains out of scope until Safari scope is re-opened.

```
┌─────────────────────────────────────────────────┐
│                  Netflix Web Page                │
│                                                  │
│  ┌──────────────────────────────────────────┐   │
│  │         Episode Roulette Content Script   │   │
│  │                                           │   │
│  │  ┌─────────┐  ┌──────────────┐         │   │
│  │  │ Observer │──│ Orchestrator │         │   │
│  │  └─────────┘  └──────┬───────┘         │   │
│  │                       │                  │   │
│  │               ┌───────┴───────┐         │   │
│  │               │               │         │   │
│  │          ┌──────────┐     ┌────────┐    │   │
│  │          │ Detector │     │ Button │    │   │
│  │          └──────────┘     └────────┘    │   │
│  │       │                                  │   │
│  │       ▼                                  │   │
│  │  ┌────────────┐  ┌───────────────────┐  │   │
│  │  │  Traverser  │──│ Episode Collector │  │   │
│  │  └────────────┘  └───────────────────┘  │   │
│  │       │                                  │   │
│  │       ▼                                  │   │
│  │  ┌───────────┐  ┌───────────┐          │   │
│  │  │ Randomizer │──│ Navigator │          │   │
│  │  └───────────┘  └───────────┘          │   │
│  └──────────────────────────────────────────┘   │
└─────────────────────────────────────────────────┘
```

---

## Data Flow

```
1. Content script loads
       │
       ▼
2. observer.ts reports neutral Netflix route and DOM changes
       │
       ▼
3. content.ts extracts the active title identity (`jbv` first, `/title/<id>` second)
       │
       ▼
4. content.ts locates the active title-details container and scopes observation to it
       │
       ▼
5. detector.ts confirms a series only from episodic UI inside that container
       │
       ▼
6. button.ts injects enabled "Random Episode" button (ready state)
       │
       ▼
7. User clicks "Random Episode"
       │
       ▼
8. button.ts changes to loading state
       │
       ▼
9. content.ts checks its complete-catalog cache
    ├── Cache hit → uses complete durable metadata
    └── Cache miss → season-traverser.ts performs uncached discovery
        ├── No control → collects one implicit season
        ├── Custom dropdown → activates and validates each season
        └── Expands, collects, and repeats for all seasons
       │
       ▼
10. randomizer.ts selects one episode uniformly at random
        │
        ▼
11. navigator.ts triggers Netflix-native playback
        │
        ▼
12. content.ts confirms `/watch/` and starts restart.ts
        │
        ▼
13. restart.ts clicks the player scrubber at the start (no `currentTime`)
```

---

## Module Map

| Module | File | Responsibility | Dependencies |
|--------|------|---------------|--------------|
| Orchestrator | `src/content.ts` | Own active title context, scoped observation, detection lifecycle, and cleanup | All feature modules |
| SPA Observer | `src/netflix/observer.ts` | Report neutral URL and DOM changes without classifying content | None |
| Series Detector | `src/netflix/detector.ts` | Extract title identity and classify episodic DOM inside a supplied root | `selectors.ts`, `dom-utils.ts`, `season-controller.ts` |
| DOM Selectors | `src/netflix/selectors.ts` | Single source of truth for all DOM queries | None |
| DOM Utilities | `src/netflix/dom-utils.ts` | Generic resilient DOM query and abortable wait helpers | None |
| Season Controller | `src/netflix/season-controller.ts` | Shared dropdown enumeration, activation, transition, expansion, and validation | `selectors.ts`, `dom-utils.ts`, `types.ts` |
| Episode Identity | `src/netflix/episode-identity.ts` | Shared pure episode parsing, normalization, and live-row matching | `selectors.ts`, `dom-utils.ts`, `types.ts` |
| Season Traverser | `src/discovery/season-traverser.ts` | Sequence seasons, retry failures, and aggregate complete catalogs | `season-controller.ts`, `episode-collector.ts`, `types.ts` |
| Episode Collector | `src/discovery/episode-collector.ts` | Build durable episode metadata from supplied complete rows | `episode-identity.ts`, `types.ts` |
| Button | `src/ui/button.ts` | Create and inject UI button | `selectors.ts`, `dom-utils.ts`, `styles.ts`, `types.ts` |
| Popup | `src/popup/popup.ts` | Toolbar popup status and roll trigger | `types.ts` |
| Styles | `src/ui/styles.ts` | Inject CSS matching Netflix design | None |
| Feedback | `src/ui/feedback.ts` | Own error toast DOM, timers, replacement, and removal | None |
| Report | `src/report.ts` | Own the failure-report URL contract and error classification | `types.ts` |
| Randomizer | `src/engine/randomizer.ts` | Uniform random selection | `types.ts` |
| Navigator | `src/engine/navigator.ts` | Re-resolve durable metadata and trigger Netflix-native playback | `season-controller.ts`, `episode-identity.ts`, `selectors.ts`, `dom-utils.ts`, `types.ts` |
| Restart | `src/engine/restart.ts` | After `/watch/`, scrub timeline to start (never `currentTime`) | `selectors.ts`, `dom-utils.ts` |
| Prime Routes | `src/prime/routes.ts` | Prime URL identity and detail-root resolution | `dom-utils.ts`, `types.ts` |
| Prime Observer | `src/prime/observer.ts` | Prime neutral route/DOM observation | None |
| Prime Selectors | `src/prime/selectors.ts` | Sole implementation source for Prime selector strings | None |
| Prime Discovery | `src/prime/discovery.ts` | Prime complete eligible-catalog discovery via season navigation | `prime/identity.ts`, `prime/selectors.ts`, `dom-utils.ts`, `types.ts` |
| Prime Identity | `src/prime/identity.ts` | Prime durable episode parsing and live matching | `prime/selectors.ts`, `dom-utils.ts`, `types.ts` |
| Prime Pending | `src/prime/pending.ts` | Short-lived pending-playback marker across navigation | `types.ts` |
| Prime Provider | `src/providers/prime-video.ts` | Prime adapter: discovery, playback, confirmation, restart, placement | All `prime/*` modules |
| Browse Routes | `src/netflix/browse-routes.ts` | My List and genre route identity and page-root resolution | `selectors.ts`, `types.ts` |
| Browse Collector | `src/netflix/browse-collector.ts` | Complete distinct-title collection from wrapping, recycled carousel rows | `browse-routes.ts`, `selectors.ts`, `dom-utils.ts`, `types.ts` |
| Browse Opener | `src/netflix/browse-opener.ts` | Re-resolve the picked card and click its native open control | `browse-collector.ts`, `selectors.ts`, `dom-utils.ts`, `types.ts` |
| Movie Playback | `src/netflix/movie-playback.ts` | Click the picked movie's scoped native Play control | `selectors.ts`, `dom-utils.ts`, `types.ts` |
| Prime Watchlist (Phase 15) | `src/prime/watchlist.ts` | Prime watchlist route, root, placement anchor, complete-or-fail card collection, and card opening | `prime/routes.ts`, `prime/selectors.ts`, `types.ts` |
| Pick Intent | `src/engine/pick-intent.ts` | In-memory pending auto-action across the browse-to-title navigation | `types.ts` |
| Types | `src/types.ts` | Shared TypeScript interfaces | None |

---

## Separation of Concerns

Each module has a single responsibility. Modules communicate through:

1. **Events** — Observer reports neutral Netflix page changes to the orchestrator
2. **Function calls** — Direct imports for tightly coupled flows
3. **Shared types** — `types.ts` defines common interfaces

**`selectors.ts` is the only implementation source for Netflix selector strings.** Feature modules import named selector configurations from it. They must not define selector literals locally or import selector details from another feature module.

**`dom-utils.ts` is Netflix-agnostic.** It receives selector arrays and roots from callers and contains no Netflix selector imports, season semantics, episode parsing, or UI behavior.

**Netflix-owned elements must be located through `selectors.ts` and `dom-utils.ts`.** Feature modules may interact with an element after it has been resolved through those boundaries. Netflix-specific season actions belong in `season-controller.ts`; episode parsing and matching belong in `episode-identity.ts`, not in generic DOM utilities.

---

## Key Design Decisions

### 1. DOM Traversal Over API Interception

**Decision**: Discover episodes by traversing Netflix's UI, not by intercepting network requests.

**Rationale**: Netflix's internal APIs are undocumented and change frequently. DOM traversal is slower but more maintainable — when Netflix changes their UI, we update selectors in one file.

**Tradeoff**: Slower discovery (must click through seasons), but zero dependency on undocumented APIs.

### 2. Centralized Selectors

**Decision**: All DOM selectors live in `selectors.ts`, not scattered across modules.

**Rationale**: Netflix uses dynamic CSS class names (CSS Modules). When they update, only one file needs changing. Also makes it easy to add fallback selectors.

**Documentation authority**: `docs/module-specs/selectors.ts.md` is normative and defines what `src/netflix/selectors.ts` must export. `docs/selectors-reference.md` is a dated observation log and maintenance aid. If they disagree, implementation follows the module spec until live evidence is reviewed and the module spec is updated.

### 3. Route Identity, DOM Classification

**Decision**: A Netflix `/title/<id>` path or valid `jbv=<id>` query parameter identifies only the active title context. It never classifies that title as a movie or series. Netflix uses `jbv` for detail overlays for both content types. Only an episode list containing valid episode rows inside the active title-details container confirms a series.

**Rationale**: Netflix movie and series title pages can share the same URL shape. Requiring episodic UI prevents the extension from activating on movie pages while still supporting single-season series that do not render a season selector.

**Single-season rule**: If episode rows are present but no season control is present after the detection window, discovery treats the currently rendered episode list as one implicit season. A missing season control is not an error by itself.

**Detection deadline**: Each active title context receives one absolute five-second deadline covering root discovery, root replacements during initial rendering, and episodic confirmation. Ordinary DOM mutations and same-title root replacements do not extend or restart it. Only a new title identity starts a new deadline.

### 4. Scoped DOM Observation

**Decision**: Use history events and URL polling to detect title-identity changes. While waiting for Netflix to render the active title-details container, use a temporary debounced observer on `document.body`. Once found, disconnect that observer and attach a scoped `MutationObserver` to the title-details container.

**Rationale**: Route signals reliably identify which title is active but cannot classify it. Scoped DOM observation catches asynchronous Netflix rendering without repeatedly scanning unrelated carousels, previews, navigation, or playback controls.

**Lifecycle rule**: When the title ID changes or the details container is removed, disconnect the scoped observer, remove extension UI, abort the prior operation context, and increment the generation. A same-title replacement continues root discovery only until the original absolute deadline; it does not receive a fresh deadline.

**Root rule**: The active details root is the single connected, visible candidate that satisfies documented Netflix title-detail structure. Zero candidates means keep waiting; multiple candidates are ambiguous and remain unresolved. The extension never selects an arbitrary first dialog.

### 5. User-Triggered Discovery

**Decision**: Confirming a series injects an enabled `Random Episode` button, but does not traverse seasons. The first click changes the button to loading, discovers episodes, selects one, and starts playback. Later clicks may use a valid cache.

**Rationale**: Season traversal changes Netflix's visible UI and can be expensive for large series. It should occur only after explicit user intent rather than as background work whenever a series overlay opens.

### 6. In-Memory Caching

**Decision**: `content.ts` exclusively owns complete episode catalogs in content-script memory, keyed by provider-qualified `CatalogKey`, until the tab reloads or closes. Closing an overlay or opening another title does not clear a valid catalog. Provider discovery always performs uncached discovery and returns a complete catalog without retaining it.

**Rationale**: Avoids re-traversing every season on repeated clicks without tracking what the user watched or changing selection probability.

**Phase 17 update (user-approved 2026-11-28)**: the randomness boundary below described the first releases. Series episode rolls now apply an on-device no-repeat cycle (on by default) and a per-series season filter, and a completed catalog is also stored for 24 h in `chrome.storage.local`. See "Personalized Rolls and On-Device Storage" below. The rest of this section still applies to the in-memory cache and to browse picks.

**Randomness boundary (first releases; browse picks unchanged)**:

- The cache stores the available catalog, not selection history.
- Selected or played episodes are never recorded.
- Every click independently samples the complete catalog with uniform probability.
- Repeats are allowed and receive the same probability as every other episode.
- No catalog, selection, or playback data is persisted to `localStorage`, extension storage, or a backend.
- Cache writes and invalidation occur only in `content.ts`, where title and generation guards are available.

**Invalidation**: If live playback resolution detects that the selected season's complete row count or identity no longer matches cached metadata, invalidate only that series entry and run one fresh complete discovery. If the refreshed discovery or playback still fails, show the normal retryable error. Do not repeatedly rediscover in a loop.

### 7. Durable Metadata and Live Row Resolution

**Decision**: Discovery stores durable episode metadata only. After random selection, playback reactivates the episode's season, expands the complete list, uniquely re-resolves the current live row, and clicks it.

**Rationale**: Live inspection confirmed that Netflix episode rows are clickable but contain no anchor URL. Rows from earlier seasons become stale during traversal. Re-resolving combines durable selection with Netflix's native playback behavior.

**Safety rules**:

- Cached episodes contain no `HTMLElement` references.
- The current title-details URL is never treated as an episode URL.
- Number and normalized title are preferred matching signals.
- Complete-season position is used only when the live row count matches discovery and no stronger identity exists.
- Missing or ambiguous matches fail without clicking.

### 8. Complete Discovery Required

**Decision**: Random selection proceeds only after every enumerated Netflix season has been discovered successfully. If a season fails to load or parse, discovery re-queries the current Netflix controls and retries that season once. If the retry fails, the entire discovery operation fails.

**Rationale**: Selecting from a partial episode set would exclude episodes in failed seasons and violate the product promise of uniform random selection across the series.

**Rules**:

- Partial episode results are discarded.
- Partial results are never cached.
- No episode is randomized or played after an incomplete discovery.
- The button enters an error state and remains available for a new user-initiated retry.
- The retry is scoped to the failed season; previously successful seasons do not need to be traversed again during the same operation.

### 9. Netflix Season-Control Strategies

**Decision**: Core discovery supports only Netflix layouts verified against the live desktop web UI:

1. An episode selector without a season control, treated as one implicit season
2. Netflix's custom season dropdown using a toggle, menu, and menu items

Native `<select>`, tab bars, and accordions are not core-release requirements unless they are observed on Netflix and documented with stable selectors and transition behavior.

**Extensibility**: `season-controller.ts` owns the season-control strategy boundary. Adding a newly observed Netflix layout requires a new strategy implementation and selectors, without changing episode collection, traversal sequencing, playback orchestration, or randomization.

**Observed Netflix custom dropdown**:

- Episode section: `[data-uia="episode-selector"]`
- Toggle: `[data-uia="dropdown-toggle"][aria-haspopup="true"]`
- Menu: `[data-uia="dropdown-menu"][role="menu"]`
- Season item: `[data-uia="dropdown-menu-item"][role="menuitem"]`
- Current season identity: normalized toggle text, such as `Season 7` or `Phantom Blood`
- Menu item metadata may include an expected count on a separate line or as a trailing same-line suffix, such as `(24 Episodes)` or `Phantom Blood/Battle Tendency (26 Episodes)`

These selectors were verified on Netflix desktop in July 2026 and remain centralized fallbacks rather than permanent assumptions.

**Season identity scope**: Numeric labels retain canonical keys such as `season 7`. Non-numeric dropdown labels are parsed as named seasons with key `label:<normalized label>` and `seasonNumber: null`; trailing English `(N Episode(s))` suffixes are stripped from identity text. Named and numeric seasons share one discovery/playback path. Known actions such as `See All Episodes` are ignored through an explicit denylist; newly observed action labels must be documented before being added. Duplicate normalized season identities fail safely. Incomplete discovery still fails safely without caching a partial catalog.

**Language scope**: Season names are identity text and need not contain English numbering. Optional expected-count parsing and the documented action denylist remain English Netflix UI contracts; additional locales require separate validation.

### 10. Expand Truncated Episode Sections

**Decision**: A Netflix season is not complete while `[data-uia="section-expand"]` exists in its episode selector. Discovery clicks each expand appearance, waits until the control disappears, stabilizes on durable row identity (not full `textContent`), and when Netflix declares an episode count requires that exact count before accepting the season. If rows are still incomplete with no expand control, discovery scrolls only the nearest overflow container of the episode selector (never the document) to encourage lazy loading, then continues waiting within the season deadline for more rows or another expand appearance. Season dropdown readiness is also waited for within the deadline when Netflix remounts the details UI after `/watch/`.

**Rationale**: Netflix currently renders only the first 10 rows for a season in the detail modal. For an observed 17-episode season, clicking `section-expand` rendered all 17 rows and removed the control. Live JoJo Stardust Crusaders (2026-08-01) rendered 30 of 48 rows with no expand control; passive waiting timed out. Document-level scrolling thrashed the modal. Cached re-rolls after returning from playback failed when the dropdown was missing for a few hundred ms; waiting for the control avoids false cache invalidation.

### 11. Abortable, Generation-Guarded Lifecycle

**Decision**: `content.ts` owns one active operation context containing an `AbortController` and monotonically increasing generation number. Every title identity change, details-root replacement, overlay close, `/watch/` transition, and content-script stop aborts the previous context and increments the generation before starting any new work.

**Rationale**: Abort signals promptly stop cooperative timers, observers, traversal, and playback resolution. Generation checks prevent late promise callbacks or already-queued observer notifications from mutating a newer Netflix title even after cancellation raced with completion.

**Rules**:

- Direct title A to title B navigation invalidates A before detecting B.
- All async discovery and playback APIs require an `AbortSignal`.
- DOM wait utilities resolve cancellation through a typed abort error and always disconnect observers and timers.
- Aborted operations do not show errors and do not change the new title's UI.
- Before cache writes, UI changes, randomization, and the final episode click, the orchestrator verifies both the expected generation and active title ID.
- The final click is synchronous after the last generation and abort check; no asynchronous boundary may exist between that check and `.click()`.

### 12. Fixture-Based Integration Testing

**Decision**: The automated release gate includes Vitest unit tests and jsdom integration tests built from reusable Netflix desktop DOM fixtures. Live Netflix testing remains a manual smoke layer; authenticated browser E2E is not required for the first release.

**Rationale**: The highest-risk behavior is asynchronous coordination across route changes, DOM replacement, season switching, expansion, retries, caching, and playback matching. Unit tests alone cannot verify those contracts, while live Netflix E2E would require credentials and be too brittle for reliable CI.

**Scope**: First-release support is limited to logged-in desktop Netflix normal profiles in current Chrome and macOS Safari. Kids profiles require separate observation and architecture updates before support is claimed.

### 13. Shared Chrome and Safari WebExtension Runtime

**Decision**: Chrome and macOS Safari use one TypeScript content-script implementation, one Netflix module graph, one selector contract, and one WebExtension manifest source. No browser-specific Netflix behavior is forked.

**Chrome packaging**: Vite/CRXJS emits one universal Manifest V3 WebExtension directory that Chrome loads directly.

**Safari packaging**: The same universal WebExtension directory is wrapped as a Safari Web Extension using an Xcode macOS app/extension project initially created with Apple's `safari-web-extension-converter`. Xcode owns Safari signing, bundle identifiers, entitlements, and distribution metadata; it does not contain a second copy of product logic.

**Manifest and version authority**:

- `src/manifest.ts` is the single manifest source.
- `package.json` is the sole canonical product version source.
- The build injects the `package.json` version into the emitted manifest.
- Safari synchronization derives both native targets' `MARKETING_VERSION` from the same package version. `CURRENT_PROJECT_VERSION` is a separate integer build number supplied by CI or the release environment, defaulting to `1` for local unsigned builds.
- Chrome and Safari consume the exact same emitted `manifest.json`, scripts, styles, and product version.

**Runtime boundary**:

- Core code uses standard DOM APIs, `MutationObserver`, timers, `AbortController`, and content-script APIs supported by both target browsers.
- Browser-specific packaging files live outside `src/`.
- One minimal background service worker exists for the onboarding hooks (install and uninstall redirects) and the stateless keyboard-shortcut relay. It carries no product logic and requests no permissions — see `docs/module-specs/background.ts.md`.
- Browser-specific runtime branches require a documented incompatibility and approval; none are currently planned.
- Safari for iOS/iPadOS is outside first-release scope because mobile Netflix layouts and packaging have not been observed or tested.

**Build outputs**:

```text
dist/webextension/          # Universal build loaded by Chrome and synced to Safari
safari/                     # Committed Xcode wrapper; no duplicated src logic
safari/Extension/Resources/ # Generated mirror of dist/webextension/
```

The Xcode wrapper is generated once, normalized to the documented project/resource paths, and committed. Normal builds do not rerun the converter. `safari:sync` runs the universal build, stages and verifies resources before replacing `safari/Extension/Resources/`, and writes generated Safari version settings while preserving committed Xcode project, signing, icon, and app metadata.

### 14. Minimal Background Runtime for Onboarding Hooks

The extension ships exactly one background service worker (`src/background.ts`), and its only responsibility is onboarding:

- registering the uninstall survey URL through `chrome.runtime.setUninstallURL`;
- opening the install page once when `chrome.runtime.onInstalled` reports a fresh install.

Since Phase 16 it also relays the `random-roll` keyboard command (`chrome.commands`, suggested `Alt+Shift+R`) to the active tab as a stateless `{ type: 'shortcut' }` message; the content script runs what its visible button would run (`docs/module-specs/commands.md`).

The worker holds no product logic. It does not observe pages, discover episodes, cache catalogs, read storage, or issue network requests. It requests no extension permissions, because none of `setUninstallURL`, `tabs.create`, `tabs.query`, `tabs.sendMessage`, or `commands` requires one. The full contract is in `docs/module-specs/background.ts.md`.

This is a deliberate, narrow exception to the content-script-only architecture. Any further background responsibility needs the same treatment: a documented responsibility, an updated architecture section, and package assertions that fail on anything unapproved. `scripts/assert-packaging.mjs` enforces the exact background declaration and still rejects every extension permission.

**Prime discovery progress (Phase 16)**: `ProviderRuntime.discoverEpisodes` takes an optional `onProgress(progress: DiscoveryProgress)` callback. Prime discovery reports the season it is collecting; `content.ts` forwards it to `ButtonController.setProgress`, so the loading button reads `Season 3 of 7`. Netflix discovery never calls it.

---

### 15. Reportable Failures

**Decision**: Every user-facing failure carries a link to a pre-filled report form on the product website. `src/report.ts` owns the destination, the stable error-code vocabulary, and the mapping from a caught error to query parameters; `content.ts` supplies the active provider and title identity at the failure site; `feedback.ts` only renders the link it is handed.

**Rationale**: The extension depends entirely on provider DOM that both Netflix and Prime change without notice. Console diagnostics are invisible to users, and a vague "something went wrong" gives no way to know which selector class broke. A one-click report turns a silent failure into an actionable signal and identifies the affected provider, build, season, and failure class.

**Boundaries**:

- The report URL contains only local diagnostic identifiers: `code`, `provider`, `titleId`, plus `reason`, `season`, and `v` when known. Episode data, catalog contents, watch history, credentials, and browsing history are never included.
- Nothing is transmitted until the user clicks the link and submits the website form. The form discloses the exact payload before submission.
- The report host is not an extension host permission, and no permission is added. The link is an ordinary `target="_blank"` anchor, so the background worker stays product-logic-free.
- The snackbar carrying an action persists until dismissed or replaced; aborted operations never show it.
- Failure detail is carried structurally on the error types (`seasonLabel`, `reason`) and never parsed from an error message.

---

### 16. Browse Random Title (Phase 14, approved 2026-11-28)

**Decision**: On Netflix My List (`/browse/my-list`) and genre pages (`/browse/genre/<id>`), a `Random Title` button collects the **complete** set of distinct titles the page offers (the "My List" row on My List; every row except Continue Watching on a genre page), picks one uniformly at random, and opens it through Netflix's native card action. A pending pick intent then carries the user's request across the SPA navigation. A picked series automatically runs the unchanged Random Episode flow (complete-catalog discovery, uniform roll, playback, `/watch/` confirmation, restart). A picked movie starts native playback through its scoped Play control.

**Rationale**: These are the two most-requested features from the website ("Shuffle entire watchlist" and "Genre-based random picks"). Reusing the title-page flow for the series leg keeps one playback contract and one complete-catalog policy.

**Rules**:

- Browse collection is complete-or-fail, like episode discovery. A partial set is never randomized. Distinct titles are keyed by Netflix title ID.
- Netflix browse rows are wrapping carousels that recycle a window of slots (observed live 2026-11-28). A row is complete when its circular successor chain closes after paging with the native right button. Only the My List row is paged.
- Genre pages (revised 2026-11-29, v1.7.1) are never scrolled or paged: collection waits for Netflix's own row loading to settle and picks from the titles already rendered (see `docs/module-specs/browse-collector.ts.md`, Genre Collection). Decision 10's no-document-scroll rule applies to browse collection without exception.
- My List collects only the row headed `My List`. Genre pages collect every row except Continue Watching (`progress-card` rows); personalized rows are included (approved 2026-11-28). The billboard is never collected.
- Title and browse operation contexts are mutually exclusive and share one generation counter. An open details overlay (`jbv`) always takes precedence over the browse surface.
- The pick intent is in memory only, with a 15 s TTL. It is consumed once by the matching title context and dropped by any other navigation.
- No browse catalog is cached, and no pick or playback history is kept.
- Prime category pages are out of scope. The capability is optional on `ProviderRuntime`, and Prime does not implement it.
- The manifest host allowlist and permissions do not change.

Specs: `module-specs/browse-routes.ts.md`, `browse-collector.ts.md`, `browse-opener.ts.md`, `pick-intent.ts.md`, `movie-playback.ts.md`, `browse-button.md`, and the draft sections in `content.ts.md`, `button.ts.md`, and `provider-contract.md`.

---

### 17. Prime Watchlist Random Title (Phase 15)

**Decision**: The Prime provider implements the same optional browse capability as Netflix, for `/mystuff/watchlist` and its `all`, `movie`, and `tv` filter routes only. All orchestration, the pick intent, the button, and the error dispatch are the Phase 14 shared layer, unchanged. The watchlist is a real grid (observed live). Completeness is proven by contiguous absolute `data-card-position` values, accumulated across scroll positions. `Unentitled` cards are excluded. Cards without an entitlement attribute are provisional and fail with `not-playable` if the opened page has no native play control. A series card opens one season's detail page, where the existing Prime discovery already traverses every season.

**Rationale**: Reuse keeps one lifecycle, one intent hand-off, and one cache and playback contract across providers, with Prime-specific DOM rules isolated in `src/prime/watchlist.ts`. Spec: `module-specs/prime-video-watchlist.md`.

---



## Multi-Provider Contract — Approved Prime Scope

### Provider selection

`content.ts` remains the sole lifecycle orchestrator and selects one provider runtime from the exact current host and route. Unsupported hosts activate nothing. The first implementation may use one shared content-script entry with host dispatch; it must not create a second orchestrator.

The approved host scope is the India Prime Video web application at `www.primevideo.com`. Do not add broad Amazon retail hosts, `<all_urls>`, cookies, webRequest, history, native messaging, or any background runtime beyond the approved onboarding worker. The exact manifest match and permission patterns must be verified by package assertions before Prime implementation is complete.

### Shared ownership

The shared orchestrator owns:

- provider-qualified title context and operation generation;
- AbortController cancellation and stale-side-effect guards;
- one in-memory complete-catalog cache;
- uniform random selection with no history or weighting;
- shared button state, feedback, and cleanup;
- one stale-catalog refresh policy;
- provider playback-confirmation waiting through the selected runtime.

A provider runtime owns:

- URL identity and title-root discovery;
- scoped series detection and provider observation behavior;
- selectors and episode eligibility;
- complete catalog discovery and season navigation;
- durable episode identity and live episode matching;
- native episode action;
- playback confirmation predicate and optional restart capability.

Do not add provider conditionals throughout shared modules. Netflix is migrated behind this contract by delegation before Prime implementation; existing Netflix behavior and selectors remain unchanged during that migration.

### Prime Video observed contract

Prime detail pages use `/detail/<opaque-id>` routes. Season links point to separate detail IDs; selecting a season replaces the rendered catalog and changes the URL. Observed stable hooks are:

- `[data-testid="DVWebNode-detail-wrapper"]`;
- `main[data-testid="detailpage-main"]`;
- `[data-testid="dp-season-selector"]`;
- `button[data-testid="btf-episodes-tab"][role="tab"]`;
- `li[data-testid="episode-list-item"]`;
- `a[data-testid="episodes-playbutton"][role="button"]`;
- `#dv-web-player` and `div[aria-label="Web Player"]`.

A Prime episode is eligible only when its episode row exposes the native `episodes-playbutton` control and is not marked as unavailable or `COMING SOON`. The presence of an episode card alone is insufficient. The Prime provider must preserve complete-catalog atomicity and discard partial catalogs.

Prime playback preserves the detail URL and opens an in-page player. URL transition is not a confirmation signal. The initial confirmation predicate waits for the player root, episode metadata, and removal of the loading status overlay; this predicate must be validated against a live authenticated roll before release. Session-specific blob media URLs are never durable metadata.

### Cache identity

All cached catalogs use a provider-qualified key. Provider-local opaque IDs remain local to the provider; equal IDs across providers must never share cache entries. `Episode` and `SeriesInfo` carry the provider identity required to enforce this isolation.


```
src/
├── manifest.ts              # Canonical cross-browser WebExtension manifest
├── content.ts               # Content script entry point
├── types.ts                 # Shared TypeScript interfaces
├── report.ts                # Failure report URL contract and error classification
├── providers/
│   ├── index.ts             # Exact-host provider registry
│   ├── netflix.ts           # Netflix provider adapter
│   └── prime-video.ts       # Prime Video provider adapter
├── netflix/
│   ├── observer.ts          # SPA navigation detection
│   ├── detector.ts          # Title identity and scoped series detection
│   ├── selectors.ts         # DOM selector configuration
│   ├── dom-utils.ts         # Resilient DOM query helpers
│   ├── season-controller.ts # Shared Netflix season interaction
│   ├── episode-identity.ts  # Shared episode identity parsing
│   ├── browse-routes.ts     # My List / genre route and page root
│   ├── browse-collector.ts  # Complete carousel collection
│   ├── browse-opener.ts     # Open the picked title natively
│   └── movie-playback.ts    # Picked-movie native Play
├── prime/
│   ├── routes.ts            # Prime URL identity and detail-root resolution
│   ├── observer.ts          # Prime neutral observation
│   ├── selectors.ts         # Prime DOM selector configuration
│   ├── discovery.ts         # Prime complete eligible-catalog discovery
│   ├── identity.ts          # Prime durable episode identity
│   ├── watchlist.ts         # Phase 15 watchlist collection and opening
│   └── pending.ts           # Pending-playback marker
├── discovery/
│   ├── season-traverser.ts  # Season traversal and episode discovery
│   └── episode-collector.ts # Episode element parsing
├── ui/
│   ├── button.ts            # Button injection
│   ├── styles.ts            # CSS injection
│   └── feedback.ts          # Loading/error states
├── popup/
│   ├── index.html           # Toolbar popup entry
│   ├── popup.ts             # Popup status and roll trigger
│   └── popup.css            # Popup styling
└── engine/
    ├── randomizer.ts        # Random selection
    ├── navigator.ts         # Playback navigation
    ├── restart.ts           # Scrub-to-start after /watch/
    └── pick-intent.ts       # Pending browse-pick auto-action

icons/                        # Dice logo PNGs (generated from dice.svg)
safari/                      # macOS Safari Web Extension Xcode wrapper (publishing deferred)
```

---

## Personalized Rolls and On-Device Storage (Phase 17, user-approved 2026-11-28)

**Decision**: the extension requests the `storage` permission (it carries no install warning), and only `src/storage/store.ts` touches `chrome.storage.local` (`docs/module-specs/storage.ts.md`). The content script and the popup import it. The background worker does not use storage. Data stays on the device and is never synced or sent anywhere.

| Data | Writer | Reader | Lifetime |
|---|---|---|---|
| `settings.noRepeat` (default on) | popup | content | until cleared |
| season filter per series | popup | content, popup | until cleared |
| rolled set per series | content | content | until its cycle resets or is cleared |
| last 10 rolls | content | popup | rolling window of 10 |
| completed catalog per series | content | content (popup reads seasons through `getStatus`) | 24 h, at most 20 series |

**Flow**: a roll reads the in-memory catalog, then the stored catalog, then discovers. `pickEpisode` (`randomizer.ts.md`) applies the season filter and the no-repeat cycle, and every pick is uniform over the set it is drawn from. Discovery always stays complete. The roll is recorded after the provider accepts the episode. A stale stored catalog is invalidated and rediscovered once (`content.ts.md`).

**Failure policy**: storage is best-effort. If it is unavailable or fails, rolls behave exactly like the in-memory release.

**Modules added**: `src/storage/store.ts` (storage owner) and `src/engine/roll-history.ts` (pure history-entry, label, and series-name helpers). `src/engine/randomizer.ts` gains `pickEpisode` and `episodeKey`.

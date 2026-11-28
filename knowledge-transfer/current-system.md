# Current System

## System Shape

Episode Roulette is a content-script-only browser extension. `src/manifest.ts` registers `src/content.ts` on Netflix and Prime Video pages. The provider registry dispatches by exact host, and each provider adapter owns its route identity, root resolution, series detection, observation, discovery, playback, confirmation, and restart. The shared orchestrator owns lifecycle, generation, cancellation, UI, cache, and randomization. Safari Prime is deferred; Safari publishing overall is deferred by user decision (2026-08-16) until demand justifies its cost.

```text
Supported provider page
  -> content.ts orchestration
     -> providers/index.ts selects exact-host runtime
     -> provider adapter reports neutral route/DOM changes
     -> detector.ts extracts identity and confirms episodic DOM
     -> button.ts and feedback.ts own extension UI
     -> discovery (season-traverser.ts for Netflix; prime/discovery.ts for Prime)
        -> season-controller.ts interacts with Netflix seasons
        -> episode-collector.ts creates durable metadata
        -> episode-identity.ts parses row identity
        -> prime/identity.ts parses Prime row identity
     -> randomizer.ts selects one episode
     -> navigator.ts re-resolves and clicks the current live row
     -> provider restart: Netflix /watch/ scrubber; Prime video.currentTime = 0
     -> on failure: feedback.ts snackbar with a report.ts-built Report link
```

Chrome loads `dist/webextension/` directly. Safari wraps the byte-identical WebExtension output in the committed Xcode project under `safari/` (deferred publishing).

## Toolbar Popup

The manifest declares an `action` with `default_popup` pointing to `src/popup/index.html`. The popup communicates with the content script through `chrome.tabs.sendMessage` and does not use the background worker; the only background runtime is the permission-free onboarding service worker in `src/background.ts`.

## Keyboard Shortcut and Prime Progress (Phase 16)

`Alt+Shift+R` (suggested, rebindable at `chrome://extensions/shortcuts`) fires the `random-roll` command. `src/background.ts` sends `{ type: 'shortcut' }` to the active tab. `content.ts` handles it in the popup message listener and runs what the visible button would run: a series roll when the title button is live, otherwise a browse pick when the My List, genre, or watchlist button is live. It answers `roll-rejected` (`loading` or `no-button`) and starts nothing when a roll is in flight or no button exists.

During a Prime first roll, each season page's discovery reports `{ current, total }` before collecting. The total comes from the season list persisted in the sessionStorage pending-discovery marker, so it stays stable across the per-season navigations. `content.ts` shows it on the loading button as `Season N of M` through `ButtonController.setProgress`. Netflix discovery never reports progress, so its loading button is unchanged.

The popup shows four status states derived from `content.ts`:

| Status | Condition |
|---|---|
| `no-series` | No active context, no series confirmed, or not on Netflix |
| `ready` | Series confirmed and button in `ready` state |
| `loading` | Discovery or playback in progress |
| `error` | Last operation failed with a retryable error |

The popup's "Roll Random Episode" button sends a `roll` message that triggers the same `runPlayback()` flow as the in-page button. Both entry points share one playback contract with all existing generation, abort, and context guards.

The in-page button remains the primary entry point for discoverability. The popup provides toolbar access without scrolling to the button.

## Runtime Entry

`src/content.ts` exports `start()` and `stop()` and invokes `start()` when the module loads.

`start()`:

1. Returns immediately if already started.
2. Injects extension styles.
3. Registers `pagehide` teardown.
4. Starts the SPA observer.
5. Receives an immediate neutral event for the current URL.

`stop()`:

1. Aborts and invalidates active work.
2. Stops route and DOM observation.
3. Removes button, spawn indicator, toast, and styles.
4. Clears timers and playback confirmation.
5. Clears the in-memory catalog cache. Stored Phase 17 data stays until it expires or the user clears it in the popup.

Tests dynamically import `content.ts` after installing mocks because module evaluation starts the runtime.

## Title Lifecycle

### Route Recognition

The observer reports URL changes but does not interpret them. It detects changes through:

- Initial URL evaluation
- `popstate`
- `hashchange`
- A 500 ms `window.location.href` polling interval

Polling is required because Netflix can change `jbv` through SPA history updates without a native navigation event.

`detector.ts#getTitleContext()` interprets a Netflix URL:

1. Reject `/watch/` routes.
2. Use a numeric `jbv` value when present.
3. Otherwise use a numeric `/title/<id>` path.
4. Return no title context for other routes.

A title context is identity only. It does not classify the title as a movie or series.

### Context Replacement

For a new title identity, `content.ts`:

1. Aborts the prior operation context.
2. Increments the monotonically increasing generation.
3. Disconnects prior title observation.
4. Removes title-owned UI and feedback.
5. Creates a fresh `AbortController`.
6. Sets one absolute five-second detection deadline.
7. Begins active-root discovery.

The generation is a second stale-work defense after cancellation. An aborted promise can still have queued continuations, so every important side effect also verifies generation and title identity.

### Active Root Resolution

`content.ts` resolves the active title-details root itself because root selection is orchestration state, not a generic DOM query.

The algorithm:

1. Query every configured `TITLE_DETAILS_ROOT` fallback.
2. De-duplicate identical elements.
3. Keep connected candidates.
4. Keep visible candidates with non-zero layout boxes and visible computed style.
5. Require scoped Play-button or title-metadata structure.
6. Accept exactly one candidate.
7. Keep waiting when zero or multiple candidates remain.

The extension never chooses the first dialog when multiple title-like surfaces are visible.

While no root is resolved, `observer.ts` temporarily observes `document.body`. Once a root is accepted, it switches to scoped root observation and a narrow page-level liveness observer.

### Series Confirmation

`detector.ts#detectSeries()` queries only inside the supplied active root. It confirms a series when the root contains an episode selector with at least one valid episode row.

A valid episode row is:

- Matched through centralized selectors
- Connected
- Visible
- An `HTMLElement`
- Marked `role="button"`

A season control is not required. Episode rows without a supported dropdown are treated as one implicit season.

Movies simply remain unconfirmed until the detection deadline. This is expected behavior, not an error.

### Detection Deadline

One absolute five-second deadline covers root discovery, episodic rendering, and same-title root replacement. Mutations and root replacements do not reset it. Only a new title ID receives a new deadline.

On expiry, title observation stops without a button or user-facing error.

## Observation Boundaries

`observer.ts` owns observation mechanics, not product classification.

It uses:

- Route polling and history listeners for the full content-script lifetime
- Temporary body observation during root discovery
- Scoped title-root observation after resolution
- A page-level liveness observer that only checks connection and expected parent
- A 50 ms trailing debounce for DOM notifications
- Generation tags to suppress old DOM callbacks

`clearTitleObservation()` removes temporary and scoped observers but keeps route observation alive. `onStop()` removes everything.

## UI Lifecycle

After series confirmation:

1. `button.ts` immediately adds a disabled `Loading Episode Roulette...` spawn indicator to the active root.
2. It waits up to five seconds for the scoped Netflix Play button.
3. It removes the indicator.
4. It inserts one operational button immediately after Play.
5. The operational button starts in `ready` state.

Opening a series never traverses seasons. Discovery begins only on a valid user click.

Button states:

| State | Behavior |
|---|---|
| `ready` | Enabled and starts an operation |
| `loading` | Disabled for pointer, keyboard, and repeated activation |
| `error` | Enabled and starts a fresh retry |

`button.ts` owns button DOM and state. `feedback.ts` independently owns the single current toast and its timers. `styles.ts` owns all extension CSS.

## Click-to-Playback Flow

```text
ready/error click
  -> dismiss old toast
  -> set loading
  -> read complete catalog cache
     -> miss: discover all seasons, guard, then cache
     -> hit: use durable cached catalog
  -> guard current context
  -> select uniformly
  -> show five-second selection status
  -> re-resolve selected season and episode in live DOM
  -> guard current context
  -> synchronously click the row
  -> wait up to five seconds for /watch/
  -> if /watch/ confirmed and roll was pending, restart.ts scrubs timeline to start

  on any non-abort failure
  -> error button state
  -> persistent snackbar with message + Report link (report.ts builds the URL)
```

### Catalog Discovery

`season-traverser.ts` has no cache. It always performs uncached discovery and returns either a complete `SeriesInfo` or an error.

Initialization and each season are attempted sequentially. Each non-abort failure receives one retry with a new ten-second absolute attempt deadline. `AbortError` propagates immediately without retry.

For each season, the traversal:

1. Resolves the current episode selector.
2. Activates the requested season when explicit.
3. Uses the live selector returned after Netflix may replace the subtree.
4. Expands the episode section if needed.
5. Requires stable valid rows.
6. Requires exact declared count when available.
7. Converts rows into durable metadata.

If any season fails after retry, all accumulated results are discarded. Partial results are never randomized or cached.

### Season Strategies

The current Netflix implementation supports:

- An implicit season when valid rows exist without a supported dropdown
- Netflix's verified custom dropdown with toggle, menu, and menu items

Numeric season labels use keys such as `season 7`. Named labels use keys such as `label:phantom blood` or `label:phantom blood/battle tendency`. The implicit key is `implicit`.

Named labels and numeric `Season N` labels share one discovery/playback path (live-validated on JoJo and similar arcs). Same-line English `(N Episodes)` suffixes are stripped for identity and recorded as `expectedEpisodeCount`. Row stability uses durable episode identity (normalized title + episode number), not full row `textContent`. When a declared count is incomplete and `section-expand` is absent, the controller scrolls only the nearest episode-list overflow container (never document/body). Season dropdown readiness is waited for within the deadline after Netflix remounts the details UI post-`/watch/`. Known non-season actions are excluded only through the documented denylist. English count parsing remains a first-release constraint. Verbose `[Episode Roulette]` development logs via `src/debug.ts` remain until pre-publish cleanup.

### Durable Identity

Discovery never stores DOM elements. An `Episode` records provider-local series ID, durable season identity, complete-season index, optional episode number, title, and discovered complete row count.

Playback must reactivate the selected season and re-resolve the selected row because Netflix replaces or mutates episode DOM while seasons switch.

Resolution order is:

1. Unique non-conflicted episode number plus normalized title
2. Unique normalized title
3. Stored index only when no stronger identity is usable and live count equals discovered count

Ambiguity fails safely. There is no title-URL fallback.

### Random Selection

`randomizer.ts` is pure. It selects `Math.floor(Math.random() * episodes.length)`.

- Every complete-catalog episode has equal probability.
- Every click is independent.
- Repeats are allowed.
- No selection or playback history exists.

### Playback and Confirmation

`navigator.ts` resolves exactly one current visible episode selector, reactivates and validates the season, uniquely resolves the row, checks cancellation, invokes the orchestrator's current-context assertion, and synchronously calls `.click()`.

There must be no asynchronous boundary between the final context assertion and `.click()`.

`content.ts`, not `navigator.ts`, confirms success by waiting for a route whose path begins `/watch/`. A five-second timeout becomes a retryable playback error. Prime instead confirms through the in-page player (`#dv-web-player`) with matching episode metadata and a long playing episode `<video>`; Prime preserves the detail URL and never uses a route predicate.

After a successful episode-row click, `content.ts` arms a durable 15-second `pendingRestartUntil` flag. Netflix often removes the title root (aborting `playbackConfirmation`) before the `/watch/` route is reported, so restart must not depend on `playbackConfirmation` still being non-null. When `/watch/` arrives within the window, `content.ts` starts a separate `restart.ts` operation. Restart waits for settle, then performs **one** simulated scrubber click at the start of the player timeline. It must **never** assign `video.currentTime` (live M7375). The restart has its own abort signal because the title `OperationContext` is already invalidated by then. The operation is best-effort and silent.

**Prime restart is a different mechanism**: after confirmation, the Prime provider assigns `video.currentTime = 0` on the playing episode `<video>` (duration > 300 s, `readyState >= 3`, not paused). This is Prime-specific and live-verified; the Netflix `M7375` restriction does not apply to Prime. Never reuse Netflix timeline selectors on Prime.

## Browse Random Title Lifecycle (Phase 14)

Netflix My List (`/browse/my-list`) and genre pages (`/browse/genre/<id>`) get a `Random Title` button. This is a second, mutually exclusive context type in `content.ts`, next to the title context. Specs: `docs/module-specs/browse-*.md`, `pick-intent.ts.md`, `movie-playback.ts.md`, and the browse section of `content.ts.md`.

- **Route order**: `getTitleContext()` wins first, so any `jbv` overlay is a title context. Only when it returns `null` does `provider.browse?.getBrowseContext()` run. Starting either context type invalidates the other, and both share the one `generation` counter.
- **What Netflix actually renders** (live 2026-11-28): no grids. `/browse/my-list` is a "My Netflix" page of carousel rows, and My List is the one row headed `My List`. Genre pages are personalized carousel stacks that lazy-load more rows through `browse-page+sentinel`, which is removed at the end.
- **Carousels wrap and recycle**: each row shows a window of about 14 `[data-virtual-slot]` slots whose numbers are window positions, not indices. The right button advances the window, and the row wraps back to its first title. `browse-collector.ts` proves completeness by recording each title's successor and stopping when the circular chain closes. Rows that never move (short rows) complete after three unchanged clicks, about 4.5 s. Only the My List row is paged; genre pages (v1.7.1) read the already-rendered cards of every settled row with no scrolling or paging, because paging dozens of long genre rows failed in production.
- **Pick to playback**: `runBrowsePick` collects, picks uniformly with `pickRandom`, and clicks the card natively (an SPA link to `?jbv=<id>`). It arms the in-memory pick intent synchronously just before the click. The resulting route starts a title context, which consumes the intent into `OperationContext.autoAction`. A series then runs the unchanged `runPlayback` as soon as its button is ready. A non-series at the detection deadline is treated as a movie, and `playPickedMovie` clicks its Play control, with no restart armed.
- **Cancellation**: closing the overlay, opening another title, `/watch/`, and `stop()` all drop the intent and the `autoAction` silently. If the browse context is still current 5 s after the card click, the overlay never opened (`TitleOpenError('open-timeout')`).
- **No browse cache**: every click collects afresh. Nothing about picks is retained.
- **Bounded re-pick (both providers)**: if the opened title has no native play control (Netflix: no episode list and no Play; Prime: rent-only or "currently unavailable"), `runPickedMovie` catches `TitleOpenError('not-playable')`. `planRepick` drops the ID for that page's `browseKey` and stores a pending re-pick with this roll's remaining candidates, then `history.back()` returns to the browse page. That page's button resumes the re-pick without re-collecting. The cap is 3 re-picks, and exhaustion shows the `not-playable` toast. Dropped IDs live in `pick-intent.ts` memory until `stop()`, and later rolls on the same page skip them.

## Prime Watchlist Random Title (Phase 15)

The Prime provider implements the same optional `browse` capability for `/mystuff/watchlist` (and its `all`, `movie`, and `tv` filter routes). Everything above, including routing precedence, the pick intent, `autoAction`, error dispatch, and the button, runs unchanged. What differs:

- The watchlist is a **real grid** of `article[data-testid="card"]`. Completeness comes from absolute `data-card-position` values, which must be contiguous from 0, accumulated while scrolling the last card into view until three consecutive checks add nothing. Every watchlist roll therefore takes at least about 6 s, even for a short list.
- Eligibility: `data-card-entitlement="Unentitled"` is excluded. A missing attribute is provisional, and the opened page must offer native play, or the roll fails with `TitleOpenError('not-playable')`. The active `offer-filter-*-active` tab scopes the pick.
- Card clicks are SPA navigation to `/detail/<id>`. A series card opens one season's page, and existing Prime discovery traverses every season from there. A movie at the detection deadline gets `dp-atf-play-button` (after `closeOpenPlayer`), then the existing Prime player-ready confirmation.

## State Ownership

### `content.ts`

Owns:

- Started/stopped lifecycle
- Active title and root
- Generation and `AbortController`
- Detection deadline and timer
- Series-confirmed state
- Current button controller
- Complete-catalog cache
- Pending playback confirmation
- Durable `pendingRestartUntil` flag for post-click restart intent
- Independent restart seek controller for post-`/watch/` behavior

Only `content.ts` may read, write, invalidate, or clear catalog entries.

### `observer.ts`

Owns:

- Route callback and last URL
- Polling and history listeners
- Temporary body observer
- Scoped root observer
- Liveness observer
- Debounce timer
- Observation generation

### `button.ts`

Owns:

- At most one placed extension button
- At most one pending spawn/injection operation
- Current button state and click handler

### `feedback.ts`

Owns:

- Current toast
- Dismiss and exit timers
- Token that prevents stale timers from removing newer feedback

Discovery, randomizer, identity, and navigator modules retain no catalog or playback history.

## Cache Policy

The cache is `Map<CatalogKey, SeriesInfo>` keyed by provider-qualified title identity.

- Complete catalogs only
- No TTL in memory
- Retained across overlay close and title changes
- Cleared by `stop()`, reload, or tab close

Since Phase 17 (user-approved storage policy, 2026-11-28), a completed catalog is also saved to `chrome.storage.local` as `catalog:<CatalogKey>` for 24 h, at most 20 series, through `src/storage/store.ts`. The roll order is: in-memory catalog, then stored catalog (copied back into memory), then complete discovery, which is saved before the pick. Nothing is sent off the device.

If live playback proves a cached catalog stale (`CacheValidationMismatchError` from any cache, or a non-timeout `PlaybackResolutionError` from a stored catalog), `content.ts` removes that title's in-memory and stored entries, performs one fresh complete discovery, independently selects again, and retries playback once. A second failure becomes a normal retryable error. There is no rediscovery loop.

## Personalized Rolls (Phase 17)

- `pickEpisode` (`src/engine/randomizer.ts`) draws from the complete catalog narrowed by the per-series season filter (`filter:<key>`, written by the popup). When no-repeat is on (the default, `settings.noRepeat`), it also skips the per-series rolled set (`rolled:<key>`), and every eligible episode is played once before the cycle resets. Every pick is uniform over the set it draws from.
- After `provider.playEpisode` resolves, `content.ts` starts the writes for the rolled set and a history entry (`history`, newest first, 10 at most) without awaiting them. A pick that fails to resolve records nothing, and a Prime pending resume records nothing because the roll was already recorded.
- If every season is excluded, the roll throws `AllSeasonsExcludedError`, and the button shows the filter message with no Report link.
- Storage is best-effort: if it is unavailable or failing, the store returns defaults and rolls behave as in v1.6.0.
- Browse Random Title picks (Phases 14 and 15) stay history-free.
- Popup messaging: `getStatus` is answered asynchronously with `page` (provider, page kind, catalog key, series name, seasons from the memory or stored catalog). On a browse page, a popup `roll` runs `runBrowsePick`.

## Error Boundaries

| Error | Meaning | Orchestrator action |
|---|---|---|
| `AbortError` | Expected cancellation | Silent exit — no toast and no report link |
| `DiscoveryIncompleteError` | A complete catalog could not be built | Error button and season-loading message; carries `seasonLabel` and `reason` for the report |
| `NoEpisodesError` | Complete discovery produced no episodes | Error button and no-episodes message |
| `CacheValidationMismatchError` | Cached season identity/count is stale | Invalidate once and rediscover |
| `PlaybackResolutionError` | Current selected row cannot be safely opened | Error button and playback-resolution message |
| `PlaybackTimeoutError` | Row clicked but provider playback was not confirmed in time | Error button and playback-did-not-start message |
| Unknown error | Unexpected operational failure | Log and show general retryable error |

User-visible message wording is authoritative in `docs/error-handling.md`. Every non-abort branch above attaches the failure-report action; the report code vocabulary and URL contract are in `docs/error-handling.md` and `docs/module-specs/report.ts.md`.

## Non-Negotiable Invariants

1. Route identity never proves a series.
2. All Netflix selector strings remain centralized; Prime selectors are centralized in `src/prime/selectors.ts`.
3. Generic DOM utilities remain provider-agnostic.
4. Root, menu, Play, season, and episode queries remain scoped.
5. Discovery starts only after user intent.
6. Randomization requires a complete catalog.
7. Partial catalogs are never returned or cached.
8. Durable metadata contains no DOM references.
9. Playback uniquely re-resolves current live DOM.
10. Missing or ambiguous matches never click.
11. Cancellation and generation guard every side effect.
12. The final native click is synchronous after the last guard.
13. Cache ownership remains in the orchestrator.
14. Selection remains uniform over its eligible set. Series rolls apply only the on-device season filter and no-repeat cycle (Phase 17), and browse picks stay history-free.
15. Chrome and Safari consume one shared runtime and manifest output; Safari publishing is deferred (2026-08-16).
16. No background runtime beyond the approved onboarding worker, and none added without a documented responsibility. The only extension permission is `storage` (Phase 17), used only by `src/storage/store.ts` from the content script and the popup.
17. Netflix restart-from-beginning is a silent best-effort scrubber click after `/watch/`; never assign `video.currentTime` (M7375). Prime restart assigns `video.currentTime = 0` on the playing episode video (Prime-specific, live-verified).
18. Restart intent is armed at successful row click (`pendingRestartUntil`) and must survive title-root abort before `/watch/`.
19. Failure detail is carried structurally on the error types and never parsed from an error message; the report link adds no permission, involves no background work, and sends nothing until the user submits the website form.

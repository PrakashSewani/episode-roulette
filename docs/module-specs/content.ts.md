# content.ts — Integration Orchestrator

## Purpose

Own the active Netflix title context and coordinate route observation, scoped DOM detection, UI injection, and cleanup. This module is the only owner of the end-to-end page lifecycle.

---

## API

```typescript
export function start(): void
export function stop(): void
```

`start()` and `stop()` are idempotent. The module calls `start()` from the content-script entry point and registers a `pagehide` listener that calls `stop()`. Tests and development/HMR may invoke them directly.

---

## Detection Lifecycle

```text
route-changed
    |
    v
extract TitleContext from `jbv` or `/title/<id>`
    |
    +-- no context --> disconnect observers, remove UI, stop
    |
    v
invalidate prior title operation context
    |
    v
locate TITLE_DETAILS_ROOT
    |
    +-- not rendered --> temporarily observe document.body and retry
    |
    v
observe the details root only
    |
    v
run detectSeries(context, root)
    |
    +-- unconfirmed --> re-run on scoped DOM changes until detection window ends
    |
    +-- series --> record confirmation; Phase 3 immediately shows disabled spawn feedback, then places the ready Random Episode button beside Play
```

The URL supplies title identity only. `content.ts` must never activate series behavior because a `/title/<id>` or `jbv` value exists by itself.

**Phase boundary**: Phase 2 implements this lifecycle through scoped series confirmation and cleanup only. Phase 3 adds styles, feedback ownership, and ready-button injection after confirmation. Phase 5 registers an uncached click handler that performs fresh complete discovery, independent random selection, and guarded native playback. Phase 6 adds cache ownership, typed user-facing error dispatch, stale-cache rediscovery, and `/watch/` confirmation.

## Detection Deadline

One five-second deadline starts when a new `TitleContext` becomes current. The same deadline covers:

- Waiting for a unique active title-details root
- Waiting for episodic UI within that root
- Replacing the root during initial Netflix rendering

DOM mutations and same-title root replacements re-run root resolution or scoped classification within the existing absolute deadline; they do not restart or extend it. On expiry, call `clearTitleObservation()` and treat that title context as non-series with no user-facing error. Only a new title ID starts a new deadline.

## Title Root Resolution

Resolve the active title-details root through this deterministic algorithm:

1. Iterate every selector string in `TITLE_DETAILS_ROOT.selectors` and query all candidates for each selector. Do not use first-success `resilientQueryAll()` for this operation.
2. De-duplicate identical elements.
3. Keep only elements where `isConnected` is true.
4. Keep only visible elements. A candidate is visible when it has non-zero layout boxes and computed `display` is not `none` and `visibility` is not `hidden`.
5. Require title-detail structure: the candidate must contain a scoped `PLAY_BUTTON` match or `TITLE_DETAILS_METADATA` match. Episodic UI is not required because movies also need a valid root for negative classification.
6. If exactly one valid candidate remains, use it.
7. If zero remain, continue root discovery until the current detection deadline.
8. If multiple remain, treat the root as unresolved and continue waiting. Never choose the first or newest candidate.

If Netflix later exposes a stable title ID on the details root, that attribute may be added as an additional centralized validation signal after live observation and documentation. The first release associates route identity to the unique visible validated root.

---

## Ownership

`content.ts` owns:

1. The current `TitleContext`
2. The current title-details root
3. The bounded detection window
4. Switching from temporary body observation to scoped root observation
5. Button and toast lifecycle
6. Invalidating work when title identity or root identity changes
7. Creating and aborting the active operation context
8. Guarding every side effect against stale generations
9. Coordinating cache invalidation and one-time rediscovery after live metadata mismatch
10. Sole ownership of the in-memory complete-catalog cache, and the only writer of the stored catalog cache, rolled sets, and roll history (Phase 17, through `src/storage/store.ts`)

Discovery success is atomic. The orchestrator may randomize and navigate only after `season-traverser.ts` returns a complete result. A failed discovery leaves no partial cache entry and transitions the button to a retryable error state.

`observer.ts` reports changes but does not classify content. `detector.ts` classifies a supplied DOM snapshot but does not wait, observe, inject UI, or retain state.

---

## Operation Context

```typescript
interface OperationContext {
  title: TitleContext
  generation: number
  controller: AbortController
  detectionDeadline: number
}
```

`content.ts` maintains a monotonically increasing generation counter. Starting a new title context performs these steps in order:

1. Abort the current controller, if any.
2. Increment the generation.
3. Remove old UI and disconnect old title-root observation.
4. Create the new context with a fresh `AbortController` and `detectionDeadline = performance.now() + 5000`.
5. Begin root discovery and classification for the new title.

Direct navigation from title A to title B is one atomic transition: A is invalidated before any B-specific observer, detector, or UI work starts.

When the active root is removed or changes parent for the same title, `content.ts` aborts the current controller, increments the generation, removes old UI, and resumes root discovery with a new `OperationContext` carrying the same `TitleContext` and copied `detectionDeadline`. If that deadline has expired, observation stops and no replacement cycle starts.

```typescript
function isCurrent(context: OperationContext): boolean {
  return !context.controller.signal.aborted
    && activeContext?.generation === context.generation
    && activeContext.title.provider === context.title.provider
    && activeContext.title.titleId === context.title.titleId
}
```

Every async continuation returns without side effects when `isCurrent(context)` is false. Checks are mandatory immediately before:

- Injecting, removing, or changing button state
- Showing or dismissing feedback
- Writing discovery results to cache
- Random selection
- Calling playback resolution
- Clicking the final Netflix episode row

## Cache and Selection Flow

### Phase 5 Uncached Boundary

Before Phase 6 cache integration, each valid button click performs one fresh complete discovery, independently selects from the returned complete catalog, and calls playback resolution. The button changes to `loading` before discovery. Abort and stale-generation failures are silent. Any other failure is logged and returns the current button to `ready` so the user may explicitly retry. Phase 5 does not show an error toast, retain a catalog, invalidate stale metadata, or wait for `/watch/` confirmation.

### Phase 6 Complete Flow

`content.ts` owns:

```typescript
const catalogCache = new Map<CatalogKey, SeriesInfo>()
```

The active provider supplies the current root, placement, discovery, native playback, and playback-confirmation operations. `content.ts` passes the active root into provider discovery and playback so provider work remains scoped to the root already validated by the lifecycle.

No other module reads, writes, clears, or retains catalog entries.

On each valid button click:

1. Read the complete catalog for the active series ID, if present.
2. If absent, run complete discovery.
3. Verify the operation generation, active title ID, and abort state immediately before storing the complete returned catalog.
4. Call `pickRandom()` independently over the entire episode array.
5. Verify the operation is current and show a five-second selection status containing season label, episode number or one-based position, and title when available.
6. Attempt live playback resolution.
7. If playback reports a cache-validation mismatch, clear only this series entry, run one fresh complete discovery, generation-guard its cache write, independently select again from the refreshed complete catalog, replace the prior selection toast with the refreshed selection, and retry playback once.
8. If the refreshed attempt fails, replace the selection toast with the normal retryable error.

Error dispatch is exact:

- `CacheValidationMismatchError`: invalidate once and follow step 6
- `PlaybackResolutionError`: enter retryable error state without automatic rediscovery
- `PlaybackTimeoutError`: playback was not confirmed within the provider window; enter retryable error state
- `DiscoveryIncompleteError`: error state and `Could not load all seasons. Try again.`
- `NoEpisodesError`: error state and `No episodes found`
- `AbortError`: exit silently
- Any other error: log diagnostics and show the general retryable error

Every user-facing error branch attaches the failure-report action to its snackbar, after the same current-context guard that gates the button state. The URL is built by `report.ts` from the active provider, the active title identity, and the caught error:

```typescript
showErrorToast(message, {
  action: {
    label: 'Report',
    href: buildReportUrl({
      provider: context.title.provider,
      titleId: context.title.titleId,
      error,
    }),
  },
})
```

Aborted operations attach no action and show no toast. The report action never changes the button state, the cache, or the generation guards, and it adds no extension permission.

The selected episode from the stale catalog is not preserved across rediscovery because it may no longer exist. A fresh independent selection maintains uniform randomness over the refreshed catalog.

No selected episode, playback result, or repeat-prevention state is retained after the operation.

Selection feedback reports what was chosen, not that playback has succeeded. It appears immediately after the guarded random selection so the user can see the result while Netflix switches seasons. `/watch/` confirmation remains the success criterion for the operation lifecycle.

## Personalized Rolls and the Stored Catalog Cache (Phase 17, 2026-11-28)

These rules supersede the "no selected episode or repeat-prevention state is retained" rule above, under the user-approved storage policy. All storage goes through `src/storage/store.ts` (`docs/module-specs/storage.ts.md`), and every storage failure falls back to the in-memory behavior.

**Catalog source order** on each roll:

1. The in-memory `catalogCache` entry (origin `memory`).
2. Otherwise `getStoredCatalog(key)`, which honors the 24 h TTL. A hit is copied into `catalogCache` (origin `stored`).
3. Otherwise complete discovery. After the generation guard, the catalog goes into `catalogCache`, and `saveCatalog(key, catalog)` is awaited before the pick, so a provider navigation that follows cannot lose it.

**Pick**: read `getSettings().noRepeat`, `getSeasonFilter(key)`, and `getRolledKeys(key)`, then call `pickEpisode(catalog.episodes, options)` (`randomizer.ts.md`). The selection toast and the provider call are unchanged.

**Record**: once `provider.playEpisode` resolves (clicked, or navigated to the selected season), and without waiting for confirmation, start `setRolledKeys(key, pick.rolledKeys)` (only when no-repeat is on) and `addHistoryEntry(...)` in the same task. A failed `playEpisode` records nothing.

**Stale stored catalog**: `CacheValidationMismatchError` from any catalog origin, and `PlaybackResolutionError` other than `PlaybackTimeoutError` from a `stored` catalog, delete both the in-memory entry and the stored entry (`removeStoredCatalog`), run one fresh complete discovery (saved again), pick again, and retry once. A second failure shows the normal retryable error. There is never more than one rediscovery per roll.

**All seasons excluded**: `pickEpisode` throws `AllSeasonsExcludedError`. The button enters the error state with "All seasons are excluded. Change the season filter in the popup." The error toast carries no Report action, because this is a user setting, not a layout failure.

**History entry**: `{ provider, catalogKey, titleId, seriesName, label, rolledAt: Date.now() }`. `label` is the selection text without the "Selected " prefix, for example "Season 2, Episode 5: Pilot". `seriesName` is the consumed browse pick's `name` when the roll came from Random Title, otherwise `seriesNameFromDocumentTitle(provider, document.title)` (`src/engine/roll-history.ts`), otherwise `null`.

**Browse picks** (Phases 14 and 15) are unchanged. The Random Title pick stays uniform and history-free over its candidates, with its bounded re-pick. The series roll it hands off to uses the rules above.

**Pending Prime resume** (`resumePendingPlayback`) replays an episode that was already recorded, so it records nothing.

`stop()` still clears only the in-memory cache. Stored data survives until it expires or the user clears it.

## Playback Restart

Every random roll must start the selected episode from the beginning. After the route enters `/watch/` from a pending random-roll playback, the orchestrator starts a separate, best-effort seek-to-beginning operation that outlives the title-details `OperationContext`.

1. `navigator.ts` clicks the verified episode row and `content.ts` keeps the button `loading`.
2. Immediately after a successful row click, `content.ts` sets a durable `pendingRestartUntil` timestamp (absolute `performance.now()` deadline, 15 seconds). This flag must **not** depend on `playbackConfirmation`, because Netflix often removes the title root (aborting confirmation) before the `/watch/` route is reported.
3. `waitForPlaybackStart(context)` still resolves when `handleRouteChange` detects `/watch/` and calls `clearPlaybackConfirmation()`, or rejects on timeout/abort.
4. On `/watch/`, if `performance.now() < pendingRestartUntil`, consume the flag, create an independent `restartController`, and call `seekToBeginning(restartController.signal)` from `restart.ts`.
5. `restart.ts` waits for the player to settle, then performs a simulated scrubber click at the timeline start (never assigns `video.currentTime`; see `restart.ts.md` and M7375).
6. Clear `pendingRestartUntil` on successful consume, on confirmation timeout failure, and in `stop()`. Do not clear it solely because the title `OperationContext` was aborted on the way to `/watch/`.
7. The restart controller is aborted in `stop()` and when the route leaves `/watch/`.

This restart is **best-effort and silent**. If the seek fails, playback continues from wherever Netflix placed it; no toast or button error is shown.

## Button State Machine

```text
series confirmed -> disabled spawn indicator while Play placement is pending
Play resolved     -> ready operation button beside Play
spawn timeout     -> indicator removed, no user-facing error
ready click      -> loading
Phase 5 click success -> remain loading while Netflix handles native playback
Phase 5 non-abort failure -> ready for explicit retry
Phase 6 click success -> remain loading until /watch/
confirmation timeout  -> error + persistent report snackbar
loading failure  -> error + persistent report snackbar
error click      -> dismiss toast -> loading -> fresh attempt
any active state -> removed when title context is invalidated
```

`loading` is the only non-clickable state. `error` is persistent and retryable. An aborted operation performs no error transition and no toast update; cleanup or the new title context controls the visible UI.

After `navigator.ts` clicks the verified episode row, keep the button loading and wait up to 5 seconds for a route whose pathname begins `/watch/`. The route transition invalidates and removes the title UI through normal cleanup. If the same title-details context remains current after 5 seconds, enter the retryable error state with `Could not start playback. Try again.`

## Cleanup Rules

Cleanup occurs when:

- `jbv` changes or is removed
- The `/title/<id>` identity changes
- Netflix enters `/watch/`
- The active title-details root is removed or replaced
- The content script stops

Cleanup first aborts and increments the generation, then calls `observer.clearTitleObservation()` and removes extension UI and feedback. Route polling and history listeners remain active for the lifetime of the content script. Abort is expected control flow: it is logged only in debug mode and never produces an error toast.

`stop()` aborts the active context, increments the generation, calls `observer.onStop()`, removes the `pagehide` listener, removes all extension UI and feedback, calls `removeStyles()`, and clears the in-memory catalog cache. Normal tab close/reload also destroys the isolated world, but explicit shutdown is required for tests and HMR.

`start()` calls `injectStyles()` before starting observation. Repeated starts do not duplicate the style element.

---

## Detection Outcome

If episodic UI is confirmed, immediately show the disabled spawn indicator and begin scoped Play-button lookup. Replace it with the ready operation button when placement succeeds. If the five-second detection deadline ends without episodic UI, treat the title as non-series and do not show an error. Only a new title identity may begin a fresh cycle.

Button injection calls `injectButton(titleRoot, provider.waitForButtonPlacement(titleRoot, context.controller.signal), context.controller.signal)`. The function owns the temporary spawn indicator while the provider placement promise is pending. A `null` result means provider placement was unavailable and no UI is retained. An `AbortError` exits silently after indicator cleanup. Before storing the returned controller, `content.ts` calls `assertCurrent(context)`.

Discovery and playback receive the active context's `AbortSignal`. Their returned values are ignored unless the context is still current.

---

## Browse Random Title (approved 2026-11-28)

Approved 2026-11-28 for Phase 14. Specs: `browse-routes.ts.md`, `browse-collector.ts.md`, `browse-opener.ts.md`, `pick-intent.ts.md`, `movie-playback.ts.md`, `browse-button.md`. Nothing in this section changes the title-page flow above.

### Route dispatch

`handleRouteChange(url)` keeps its current order and adds one branch at the end:

1. `/watch/` handling, unchanged. A pending pick intent that has not been consumed is cleared here.
2. Title context from `provider.getTitleContext(url)`, unchanged except for consuming the pick intent (below).
3. **New:** when there is no title context, `provider.browse?.getBrowseContext(url)`. A browse context begins a browse operation. Anything else clears all work, as today.

Title and browse contexts are mutually exclusive. Starting either one invalidates the other through the same abort-and-generation step. The shared `generation` counter covers both.

### Browse operation context

```typescript
interface BrowseOperationContext {
  browse: BrowseContext
  generation: number
  controller: AbortController
  /** Absolute deadline for root resolution; 5 s, like title detection. */
  detectionDeadline: number
}
```

`content.ts` owns at most one `activeBrowse`. Its lifecycle mirrors the title lifecycle:

1. Resolve the page root through `resolveBrowseRoot()`. While it is missing, use `observeForTitleRoot(generation)`. The observer is neutral, and its event names refer to whichever scoped root is active.
2. Once the root resolves, call `observeTitleRoot(root, generation)` for liveness, then `injectButton(root, browse.waitForBrowsePlacement(context, root, signal), signal, { label: 'Random Title', surface: 'browse' })`. The spawn indicator for the browse surface is fixed-position, so appending it to the page root is safe.
3. If the five-second deadline expires without a root, stop observing silently. There is no button and no error.
4. Root removal or replacement aborts the browse context and re-resolves within the same deadline, using the title-root rules.
5. The same browse identity is retained across query-only changes, such as a genre sort parameter.

### Browse click flow

1. `dismissToast()`, `clearPickIntent()`, then `setState('loading')`.
2. `collectBrowseTitles(context, root, signal)`.
3. Guard, then `pickRandom(catalog.titles)`. The pick is uniform over distinct titles, and no history is kept.
4. `openBrowseTitle(title, context, root, signal, assertCurrent, () => armPickIntent({ provider, titleId, source, name }))`.
5. The `Picked <name>` status toast (or `Picked a title` when the name is unknown) is shown by `beginTitleContext` when it consumes the intent. Showing it on the browse page would be dismissed immediately by the title context's own invalidation. A picked series then replaces it with its normal episode selection toast.
6. Start a 5 s **open confirmation**. It resolves when a route produces a title context whose ID matches the intent. If the browse context is still current after 5 s, it rejects with `TitleOpenError('open-timeout')`, clears the intent, and puts the button in the error state.
7. The matching route invalidates the browse context, as expected. Abort is silent, and the intent survives because it is not owned by the context.

Error dispatch adds:

- `BrowseCollectionIncompleteError` → "Could not load the whole list. Try again."
- `NoTitlesError` → "No titles found"
- `TitleOpenError` → "Could not open the picked title. Try again."

Every branch attaches the report action. For browse-side failures, the report `titleId` is the browse identity: `my-list` or `genre-<id>`.

### Browse pick auto-action (title side)

In `beginTitleContext(title, …)`, call `consumePickIntent(title.provider, title.titleId)`. On a match, set `context.autoAction = 'browse-pick'`.

- **Series**: after `injectSeriesButton` stores a ready controller, if `context.autoAction === 'browse-pick'`, immediately call `runPlayback(context, root, controller)`. This is the same call path as an in-page click: complete-catalog discovery or cache, a uniform roll, guarded playback, `/watch/` confirmation, and restart. The title-page contracts are unchanged.
- **Movie**: in `expireDetection(context)`, if `autoAction === 'browse-pick'`, a unique root is active, and the series is not confirmed, call `playPickedMovie(root, signal, assertCurrent)`, then `waitForPlaybackConfirmation`. Do not arm restart (approved 2026-11-28).
- **Unresolved**: if the deadline expires with `autoAction` set and no usable root, show the `TitleOpenError('root-timeout')` toast with the report action.

A same-title root replacement copies `autoAction` onto the replacement context, along with `detectionDeadline`. Any other invalidation, such as closing the overlay, a different title, `/watch/`, or `stop()`, drops it silently.

`stop()` additionally calls `clearPickIntent()` and aborts `activeBrowse`.

---

## Popup Message Handling

`content.ts` registers a `chrome.runtime.onMessage` listener in `start()` and removes it in `stop()`. The listener handles two message types from the toolbar popup (`src/popup/popup.ts`):

### `getStatus`

Responds with `{ type: 'status', status: PopupStatus }` where `PopupStatus` is:

- `no-series` — no active context, no series confirmed, or no button controller
- `ready` — series confirmed and button controller is in `ready` state
- `loading` — button controller is in `loading` state
- `error` — button controller is in `error` state

The status is derived from the module-level `seriesConfirmed`, `activeContext`, `activeRoot`, and `buttonController` variables plus the button controller's `getState()` accessor.

### Phase 17 `getStatus` payload

`getStatus` is answered asynchronously (the listener returns `true`) with `{ type: 'status', status, page }`. `page` (`PopupPageInfo`, see `popup.ts.md`) is:

- on a confirmed series: `{ provider, kind: 'series', catalogKey, seriesName, seasons }`, where `seasons` are the distinct `{ key, label, episodeCount }` in catalog order, from the in-memory catalog or else the stored catalog, and `null` when neither exists;
- on a browse page with a browse button: `{ provider, kind: browse.kind }`, with `status` taken from the browse button's state;
- on a provider page with neither, `{ provider: activeProvider.id, kind: 'series' }` with `status: 'no-series'`; and `null` when no provider is active.

### `roll` on a browse page (Phase 17)

When no series is confirmed but a browse button exists and is not loading, `roll` is accepted and runs `clearPendingRepick(); runBrowsePick(activeBrowse, browseRoot, browseButton)`, which is the same flow as the in-page Random Title click.

### `roll`

Triggers the same `runPlayback()` flow as the in-page button click, using the current `activeContext`, `activeRoot`, and `buttonController`. Responds with:

- `{ type: 'roll-accepted' }` — playback started; all existing generation, abort, and context guards apply
- `{ type: 'roll-rejected', reason: string }` — no series, no context, or already loading

A rejected roll never starts discovery or playback. An accepted roll reuses the exact same `runPlayback(context, root, controller)` call as the in-page button's `onClick` handler, so both entry points share one playback contract.

The `ButtonController.getState()` accessor exposes the current `ButtonState` (`ready`, `loading`, or `error`) without changing any button behavior.

### `shortcut` (Phase 16)

Sent by the background relay for the `random-roll` keyboard command. It runs what a click on the page's visible button would run: a series roll (same steps as the popup `roll`) or a browse pick (same steps as the browse button click). It responds `roll-accepted`, `roll-rejected` with `loading`, or `roll-rejected` with `no-button`. The full table is in `docs/module-specs/commands.md`. A shortcut while either button is loading never starts a second operation.

### Discovery progress (Phase 16)

`discoverAndCache` passes `onProgress` to `provider.discoverEpisodes`. Each call, while the context and root are still current and the active button is the one that started the roll, calls `controller.setProgress(`Season ${current} of ${total}`)`. Progress is never shown for a cached catalog. Any later `setState` clears it.

---

## Testing

- Integration test: Movie `jbv` context never injects the button
- Integration test: Series `jbv` context injects after scoped episodic UI appears
- Integration test: Confirmed series shows disabled spawn feedback until the scoped Play button appears
- Integration test: Episode-like browse content outside the details root is ignored
- Integration test: Hidden and disconnected dialog candidates are ignored
- Integration test: Multiple visible validated roots remain unresolved
- Integration test: Changing `jbv` cleans up the previous root and UI
- Integration test: Replacing the details root increments generation but preserves the original absolute deadline
- Integration test: Direct A to B navigation aborts A before starting B
- Integration test: A late result cannot update B's button or cache
- Integration test: Aborted work shows no user-facing error
- Integration test: Each user-facing failure shows a snackbar whose action link carries the matching report `code`, `provider`, and `titleId`
- Integration test: An aborted operation shows no snackbar action and no report link
- Integration test: Final episode click is guarded by generation, title ID, and abort state
- Integration test: Reopening a cached series avoids season traversal
- Integration test: Live metadata mismatch invalidates only that series and performs one fresh discovery
- Integration test: No selection or playback history is retained
- Integration test: Final click remains loading until `/watch/` and errors after 5 seconds if playback does not start
- Integration test: `start()`/`stop()` are idempotent and `pagehide` performs full cleanup

# Prime Video Watchlist Random Title (Phase 15)

## Status

**Phase 15. Approved behavior from `docs/implementation-plan.md` (2026-11-28). Implementation defaults pre-approved by the coordinating session under the user's recorded delegation.** Evidence: `docs/selectors-reference.md`, "Prime Video Watchlist Observation — 2026-11-28". Pagination on large watchlists is **unobserved** and is a live-smoke gate.

**Live smoke (2026-11-28, user-reported via the coordinating session):** the All, Movies, and TV shows tabs passed. The Unentitled title was never picked, and the unplayable re-pick (including the Back navigation) worked. The 20+ item completeness check is still open. See `docs/testing.md`.

## Scope

- Prime Video India (`www.primevideo.com`) watchlist only: `/mystuff/watchlist` and the filter routes `/mystuff/watchlist/all/`, `/mystuff/watchlist/movie/`, and `/mystuff/watchlist/tv/` (any query string, including `?sort=`).
- Pick one title uniformly at random from the complete set of **eligible** titles in the watchlist, within the active filter.
- A picked series runs the existing Prime complete-catalog roll and playback. A picked movie starts native playback.
- Prime genre and category pages are out of scope. The Netflix Phase 14 behavior is unchanged.

## Reuse of Phase 14

Phase 15 adds **no** orchestration. It implements the optional `ProviderRuntime.browse` capability (`provider-contract.md`) for Prime and reuses, unchanged:

- the `content.ts` browse lifecycle (route dispatch, browse operation context, button, click flow, 5 s open confirmation, error dispatch with report action);
- `pick-intent.ts` (in memory). Live evidence shows that a watchlist card click is SPA navigation, so no `sessionStorage` variant is needed;
- the title-side `autoAction` hand-off (series auto-roll, movie at the detection deadline);
- `button.ts` options (`Random Title`, `surface: 'browse'`), `pickRandom`, and the report codes.

Prime-specific code lives in `src/prime/watchlist.ts` and the Prime provider adapter. Netflix modules are not imported.

---

## Route Identity

| URL | `BrowseContext` |
|---|---|
| `/mystuff/watchlist`, `/mystuff/watchlist/`, `/mystuff/watchlist/all/` | `{ kind: 'watchlist', browseId: 'all' }` |
| `/mystuff/watchlist/movie/` | `{ kind: 'watchlist', browseId: 'movie' }` |
| `/mystuff/watchlist/tv/` | `{ kind: 'watchlist', browseId: 'tv' }` |
| Anything else, or another host | `null` |

`BrowseKind` gains `'watchlist'`. The Prime title context (`/detail/<id>`, or an active pending marker) is still evaluated first.

## Page Root

The unique connected, visible `main[data-testid="my-stuff-watchlist"]` that contains `div[data-testid="grid-container"]`. If none or several match, the root is unresolved.

## Button Placement

Insert immediately after `h1[data-testid="page-title"]` inside the root. If the heading is missing within 5 s, no button is shown and nothing is guessed.

---

## Active Filter

The filter that scopes the pick is the active tab, `a[data-testid^="offer-filter-"][data-testid$="-active"]`: `offer-filter-all-active` → all, `-movie-active` → `Movie`, `-tv-active` → `TV Show`. If no active tab is found, the route's `browseId` is used. A card whose `data-card-entity-type` does not match a `movie` or `tv` filter is excluded (defensive; the grid should already be filtered).

## Eligibility (pre-approved defaults)

| Card | Eligible? |
|---|---|
| `data-card-entitlement="Entitled"` | Yes |
| `data-card-entitlement="Unentitled"` | **No.** Live evidence: an Unentitled movie had no native Play, only rent offers. |
| Attribute absent | **Provisionally** eligible. It is eligible only if the opened detail page passes the existing Prime rule: for a series, an eligible `episode-list-item` with a native `episodes-playbutton`; for a movie, a native `dp-atf-play-button`. Otherwise the pick fails with `TitleOpenError('not-playable')`. |

**Unplayable provisional picks re-pick (decision 2026-11-28)**: a provisional card that turns out to be unavailable (observed live: That '70s Show, "This video is currently unavailable") is dropped for the page, and the roll re-picks uniformly from the rest. There are at most 3 re-picks; then the `not-playable` error shows. See `pick-intent.ts.md`, "Bounded Re-Pick".

## Collection (complete-or-fail)

Large-watchlist pagination and lazy loading are unobserved. All-or-nothing by gap-free positions is **approved (2026-11-28)**, pending a live check on a watchlist of 20+ items. Collection proves completeness from the cards' own absolute `data-card-position` values:

1. Record the vertical scroll origin. Accumulate `position → card` from every rendered card. A union across scroll positions tolerates virtualization.
2. Loop: scroll the last rendered card (or `[data-testid="page-clearance"]`) into view (`block: 'end'`), then wait up to 2 s for new positions. Collection is complete when **three consecutive** checks add no position. The absolute deadline is 60 s.
3. Validate: positions must be exactly `0 … n−1` (no gap or duplicate with a different ID). Every card must carry a parsable `/detail/<id>` link. A gap fails with `position-gap`; an unparsable card fails with `unidentifiable-card`; a missed deadline fails with `deadline`; a disconnected root fails with `root-lost`.
4. Restore vertical scroll (except on abort).
5. Apply filter and eligibility, then de-duplicate by detail ID. Zero eligible titles reject with `NoTitlesError`.

`BrowseTitle.titleId` is the card's opaque detail ID; `rowLabel` is `Watchlist`.

## Opening

Re-resolve a rendered card whose `/detail/<id>` equals the pick (scrolling the grid through its positions if it is no longer rendered, within 15 s). Run `assertCurrent()`, then `beforeClick()` (which arms the intent), then click the card's `/detail/` anchor, synchronously. Live evidence: this is SPA navigation to `/detail/<id>?ref_=…`, which renders the existing Prime detail root. The resulting route starts a Prime title context, which consumes the intent.

**Series card → discovery entry point**: a series card links to one season's detail page, for example "That '70s Show Season 1". That detail page is a normal Prime title context, and the existing provider already enumerates and traverses every season from any season detail page (`dp-season-selector`), so the complete-catalog roll covers all seasons. The catalog key is the entry season's detail ID, as for a user opening that page directly.

## Movie Playback

At the picked title's detection deadline without a confirmed series, `playPickedMovie(root)`:

1. Resolve exactly one visible `a[data-testid="dp-atf-play-button"][role="button"]` inside the root. If none is found, throw `TitleOpenError('not-playable')`, because the title is not playable (rent-only, unavailable, or an unavailable series).
2. Close any open player first (the existing `closeOpenPlayer`, which avoids the observed trailer-preview behavior).
3. Run `assertCurrent()`, then click.
4. `content.ts` then awaits the existing Prime playback confirmation (player root plus a long playing `<video>`), with an identity-only marker episode. No restart is armed (the same decision as Netflix).

## Timing (accepted 2026-11-28, tune after smoke)

Every watchlist collection takes **at least about 6 s**: three consecutive stability checks (`WATCHLIST_STABLE_CHECKS = 3`), each waiting up to `WATCHLIST_STEP_WAIT_MS = 2 000` ms for new positions after scrolling the last card into view. Those two constants are the tunable knobs. Measure during the smoke test before changing them.

## Errors

| Condition | Error | Toast |
|---|---|---|
| Watchlist not fully collected | `BrowseCollectionIncompleteError(deadline / position-gap / unidentifiable-card / root-lost)` | "Could not load the whole list. Try again." |
| No eligible titles | `NoTitlesError` | "No titles found" |
| Picked card not opened | `TitleOpenError(card-missing / open-timeout)` | "Could not open the picked title. Try again." |
| Picked title not playable | `TitleOpenError('not-playable')` | "This title isn't available to play right now." |
| Movie did not start | `PlaybackTimeoutError` / `PlaybackResolutionError` | "Could not start playback. Try again." |

Report `titleId` for watchlist-side failures is `watchlist-<all|movie|tv>`.

## Testing

Fixtures (`tests/fixtures/prime-watchlist.ts`): a watchlist root with heading, filter tabs, and cards (entitled, unentitled, and no-attribute, both entity types), a lazily appended second page, a position gap, and an unparsable card.

- Routes: the table above, with other hosts and paths rejected
- Collection: eligibility, filter scoping, de-duplication, lazy page append, `position-gap`, `unidentifiable-card`, `deadline`, empty result → `NoTitlesError`
- Opening: clicks the anchor for the picked ID after arming; abort prevents both
- Integration (`content.ts` with the Prime provider): button after the page title; click → collection → card click → `/detail/<id>` route → series auto-roll, or a movie Play click at the deadline; a not-playable pick shows the `not-playable` toast; Netflix browse tests stay green

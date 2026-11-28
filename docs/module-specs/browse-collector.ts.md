# browse-collector.ts — Complete Carousel Collection

## Status

**Approved 2026-11-28 (Phase 14).** Revised the same day from live DOM evidence. The user approved the revised scope: page the "My List" row, and collect all genre-page rows except Continue Watching. Horizontal paging behavior was observed with the browser pane hidden (zero-size viewport). A visible-viewport live smoke is still required.

**Live smoke (2026-11-28, user-reported via the coordinating session):** My List and a genre page passed in Chrome/Brave. Genre collection timing was **not measured** and remains open. See `docs/testing.md`.

## Purpose

Collect the complete set of distinct titles that a Netflix browse surface offers, so the orchestrator can pick one uniformly at random. Collection is complete-or-fail, the same atomicity rule as episode discovery. A partial set is never returned, cached, or randomized.

---

## Scope by Surface

| Surface | Rows collected |
|---|---|
| My List (`/browse/my-list`, the "My Netflix" page) | Only the single row whose normalized `h2` heading is exactly `My List`. Every other row is ignored (Continue Watching, Trailers You Have Watched, Watch It Again, Liked). |
| Genre page | Every row in `BROWSE_PAGE_SECTIONS` after vertical loading finishes, **except** rows containing a `progress-card` (Continue Watching). Personalized rows (Because you watched, Top 10, a My List row, and so on) are included, as approved. |

The billboard is outside the row sections and is never collected. Zero or several "My List" rows fail with `row-missing`.

---

## Observed Netflix Carousel Model

- A row is `section[data-uia="carousel-row-section-<n>"]` with an `h2` heading and a `[data-uia="carousel-scroller"]`.
- Cards are anchors `a[data-uia="standard-card"]` (also `ranked-card`, and `progress-card` for Continue Watching) with `aria-label` set to the title name and `href="/browse?jbv=<numeric id>"`.
- The scroller renders a **recycled window** of slots (`[data-virtual-slot]`, about 14). Slot numbers are window positions, not absolute indices, and leading slots may be empty.
- `button[data-uia="carousel-hawkins-right-button"]` ("See more titles") advances the window. The row **wraps around**: after the last title, the first title follows again, in the same order. There is no end-of-row state.

---

## API

```typescript
/**
 * Collect every distinct eligible title on the active browse surface.
 * Rejects with BrowseCollectionIncompleteError, NoTitlesError, or AbortError.
 */
export function collectBrowseTitles(
  context: NetflixBrowseContext,
  root: HTMLElement,
  signal: AbortSignal,
): Promise<BrowseCatalog>
```

---

## Card Parsing

For each slot in a row's window, in ascending `data-virtual-slot` order:

- A slot with no card anchor is **empty** and is skipped.
- A card's **title ID** is the numeric `jbv` query value of its `href`, or else the `/title/(\d+)` or `/watch/(\d+)` path ID. A card with no parsable ID makes the row **unidentifiable**.
- Its **name** is the anchor's `aria-label`, normalized for whitespace (`null` if absent).

The window's **sequence** is its non-empty card IDs in slot order.

---

## Row Cycle Algorithm

Completeness of a wrapping carousel is proven by closing its cycle.

```text
next = Map<id, id>        // observed successor of each title in the row's circular order
order = []                // first-seen order

observe(window):
  for each adjacent pair (a, b) in window.sequence:
    if next has a and next[a] !== b → fail('sequence-conflict')
    next[a] = b
  append unseen IDs to order

cycleClosed():
  start from order[0], follow next until back at order[0]
  closed iff every step has a successor, every ID in order is visited exactly once,
  and the walk returns to order[0]
```

Per row:

1. `observe(current window)`.
2. Loop until `cycleClosed()`. Click the row's right button, wait until the window sequence changes (capped at 1,500 ms), then `observe`.
3. **Short-row rule**: if the window sequence is unchanged after three consecutive clicks with the full cap each, the row is fully rendered (for example a one-card row). It completes with its rendered set when that set has no conflicting successors.
4. A row's own deadline is 30 s. The whole collection has an absolute 60 s deadline. A row that has not closed by either deadline fails the collection with `deadline`.

A title that appears twice in one row's cycle would create conflicting successors. That fails with `sequence-conflict` rather than guessing.

**Concurrency (architect decision, 2026-11-28):** all eligible rows of one genre page are paged **concurrently**. Each row's carousel is independent and awaits only its own window changes, so total time tracks the longest row rather than the sum. Serial paging could not fit about 30 rows into the 60 s deadline (one 55-title row took about 16 s live). The 60 s absolute and 30 s per-row deadlines stay. The button stays `loading` for the whole collection. The live smoke must measure real genre collection time. If it exceeds 30 s, or Netflix misbehaves under parallel paging, report the numbers before adding any fallback.

---

## Genre Vertical Loading

Before paging rows on a genre page:

1. Record `origin = document.scrollingElement.scrollTop`.
2. While `BROWSE_PAGE_SENTINEL` exists inside `root`, scroll it into view (`block: 'end'`), then wait up to 2,500 ms for the row count to grow or the sentinel to disappear.
3. Vertical loading is complete when the sentinel is **removed** (observed live: 6 → 14 → 30 → 32 rows, then the sentinel disappeared). If the sentinel remains with no row growth for three consecutive waits, or the 60 s deadline passes, fail with `deadline`.
4. Restore `scrollTop = origin` after collection (after success or a non-abort failure). Leave scroll untouched on abort.

This scrolls the page document. It is an approved, browse-page-only exception to architecture Decision 10, which still governs the detail modal. Carousel positions are **not** restored, because paging is a native, user-visible carousel action.

---

## Result

- Union the IDs of every collected row. A title in several rows counts **once**: uniform randomness is over distinct titles.
- Each `BrowseTitle` records `rowLabel`, the heading of the first row it was seen in, which the opener uses to re-resolve it.
- Zero distinct titles rejects with `NoTitlesError`.
- If the page root disconnects during collection, fail with `root-lost`.

No caching: each click collects afresh. Nothing is persisted.

---

## Errors

| Reason | Condition |
|---|---|
| `row-missing` | My List: zero or several rows headed `My List`. Or a row lost its scroller or right button mid-paging. |
| `unidentifiable-card` | A card without a parsable title ID |
| `sequence-conflict` | Conflicting successors in a row's cycle |
| `deadline` | A row or vertical loading did not finish in time |
| `root-lost` | Page root disconnected |

All reject with `BrowseCollectionIncompleteError(reason)`. Cancellation rejects with `AbortError`.

---

## Testing

Fixtures (`tests/fixtures/browse-page.ts`) model a wrapping carousel: an ordered title list, a window size, and a right button whose click advances the window by a page and re-renders slots. Vertical loading is modeled by a sentinel that appends rows when scrolled into view and is removed after the last batch.

- My List: collects every distinct title in the "My List" row only, and closes the cycle after wrapping
- My List: zero or two "My List" rows → `row-missing`
- One-card and short rows complete through the short-row rule
- A duplicate title inside one row → `sequence-conflict`
- A card without an ID → `unidentifiable-card`
- Genre: the sentinel loads all rows; Continue Watching (progress cards) is excluded; duplicates across rows count once
- Genre: a sentinel that never disappears → `deadline`
- A right button that never changes the window on a long row → treated as short (rendered set); a window that never closes → `deadline`
- Root removal → `root-lost`; abort → `AbortError` with scroll untouched
- Vertical scroll is restored after success and after non-abort failure
- An empty My List row → `NoTitlesError`

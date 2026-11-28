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
| Genre page | Every row in `BROWSE_PAGE_SECTIONS` once the row count settles (no scrolling), **except** rows containing a `progress-card` (Continue Watching). Personalized rows (Because you watched, Top 10, a My List row, and so on) are included, as approved. |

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

Paging applies to the **My List row only**. Genre pages never page rows (see below).

---

## Genre Collection (revised 2026-11-29, v1.7.1)

**Why it changed:** in production the v1.7.0 rule (scroll the page until every row loaded, then page every row concurrently) failed on every genre roll. Live 2026-11-29 on genre 83: vertical loading reached **48 rows**, and paging even one row ("Only on Netflix") found **145+ titles without closing its cycle in 30 s**. Dozens of rows paging at once overloaded Netflix and the roll failed. A random-row-then-page fallback was measured and rejected for the same reason (single rows can exceed 30 s).

**Rule:** a genre roll reads only the titles Netflix has already rendered. No page scrolling and no carousel paging.

1. Wait until the row count inside `BROWSE_PAGE_SECTIONS` has been unchanged for `GENRE_SETTLE_MS` (1,500 ms) with at least one row. Netflix appends rows on its own at the top of the page (live: 7 → 15 → 23 rows in about 3 s, then stable). The wait is capped by `GENRE_SETTLE_DEADLINE_MS` (8,000 ms). At the cap, whatever rows exist are used. Zero rows at the cap fails with `row-missing`.
2. Eligible rows: every row except rows containing a `progress-card` (Continue Watching). Unchanged from v1.7.0.
3. For each eligible row, read every mounted `BROWSE_TITLE_CARD` in document order. Cards without a parsable title ID are skipped, not fatal. Each title counts once across the page (first row wins for `rowLabel`).
4. The pick is uniform over that de-duplicated set of rendered titles. This is a random title *from what the genre page shows*, not from the full genre catalog. Netflix exposes no complete genre catalog without paging, and paging it is not reliable.
5. Because nothing is paged, the picked card is still mounted when `browse-opener` looks for it, so opening needs no paging.

**Live verification (2026-11-29, real compiled collector injected into live Netflix):** genre 83: 170 titles from 22 rows in 3.1 s, no scroll, picked "Better Call Saul" and its details overlay opened. Genre 1365 (`?bc=34399`): 173 titles from 21 rows in 1.5 s, no scroll, picked "Extraction" and its overlay opened.

The v1.7.0 "Genre Vertical Loading" procedure and the browse-page scroll exception to architecture Decision 10 are **withdrawn**. The page document is never scrolled by collection.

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
| `deadline` | The My List row did not finish paging in time |
| `root-lost` | Page root disconnected |

All reject with `BrowseCollectionIncompleteError(reason)`. Cancellation rejects with `AbortError`.

---

## Testing

Fixtures (`tests/fixtures/browse-page.ts`) model a wrapping carousel: an ordered title list, a window size, and a right button whose click advances the window by a page and re-renders slots. Genre fixtures keep a sentinel that would append rows if scrolled into view, so tests can assert it is never scrolled.

- My List: collects every distinct title in the "My List" row only, and closes the cycle after wrapping
- My List: zero or two "My List" rows → `row-missing`
- One-card and short rows complete through the short-row rule
- A duplicate title inside one row → `sequence-conflict`
- A card without an ID → `unidentifiable-card`
- Genre: only mounted cards are collected; no row is paged and the sentinel is never scrolled; Continue Watching (progress cards) is excluded; duplicates across rows count once
- Genre: rows Netflix appends on its own before the settle window are included; no rows at all → `row-missing`
- A right button that never changes the window on a long row → treated as short (rendered set); a window that never closes → `deadline`
- Root removal → `root-lost`; abort → `AbortError` with scroll untouched
- Genre collection never changes the page's vertical scroll
- An empty My List row → `NoTitlesError`

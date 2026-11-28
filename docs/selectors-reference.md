# Selectors Reference

## Overview

This document records dated observations of Netflix's live desktop DOM and evidence used to maintain selector contracts. It is not the implementation source of truth.

The normative selector API and ordered fallback lists are defined in `docs/module-specs/selectors.ts.md` and implemented in `src/netflix/selectors.ts`. If this reference differs from that spec, update the spec through the documentation-first workflow before changing implementation.

Netflix uses dynamic CSS class names (CSS Modules/hashing), so class-based selectors are fragile. We prioritize `data-uia` and `data-testid` attributes as they're more stable.

---

## Selector Priority Order

1. **`data-uia` attributes** — Netflix uses these for testing/automation
2. **`data-testid` attributes** — Alternative test identifiers
3. **ARIA attributes** — `role`, `aria-label`, `aria-testid`
4. **Semantic HTML + structural position** — `button` inside specific parent
5. **Text content matching** — Last resort (fragile across languages)

---

## Selectors

### Active Title Details

| Name | Selectors | Notes |
|------|-----------|-------|
| Title Details Root | `[data-uia="modal-motion-container-DETAIL_MODAL"][role="dialog"]`, `[data-uia="title-details"]`, `[data-testid="title-details"]`, validated `[role="dialog"]` fallback | Root for scoped detection; first selector was verified on Netflix desktop |
| Title Details Metadata | `[data-uia="previewModal--detailsMetadata"]`, `[data-uia="preview-modal-synopsis"]` | Validates a generic dialog as a Netflix title-details surface |

Episode and season selectors used for detection must be queried within the active title-details root. Matches elsewhere on browse, genre, and search pages are ignored.

### Series Page Detection

| Name | Selectors | Notes |
|------|-----------|-------|
| Episode Selector | `[data-uia="episode-selector"]` | Contains the active season controls and episode rows |
| Episode Row | `[data-uia="titleCard--container"][role="button"]` within episode selector | Presence confirms episodic UI; row itself is clickable |
| Season Dropdown Toggle | `[data-uia="dropdown-toggle"][aria-haspopup="true"]` | Optional for confirmation; absent on an implicit single season |

### Play Button

| Name | Selectors | Notes |
|------|-----------|-------|
| Play Button | `[data-uia="play-button"]`, `[data-testid="play-button"]`, `button[data-testid="episodic-play-all"]` | Our button goes next to this |

### Season Navigation

| Name | Selectors | Notes |
|------|-----------|-------|
| Dropdown Toggle | `[data-uia="dropdown-toggle"][aria-haspopup="true"]` | Custom Netflix control; text identifies current season |
| Dropdown Menu | `[data-uia="dropdown-menu"][role="menu"]` | Appears after opening the toggle |
| Dropdown Item | `[data-uia="dropdown-menu-item"][role="menuitem"]` | Season label and optional expected episode count |
| Expand Section | `[data-uia="section-expand"]` | Loads rows beyond the initial truncated episode set |

### Episode Display

| Name | Selectors | Notes |
|------|-----------|-------|
| Episode List | `[data-uia="episode-selector"]` | Container for the active season's episode rows |
| Episode Row | `[data-uia="titleCard--container"][role="button"]` | Individual clickable episode element |
| Episode Title | `[data-uia="episode-title"]`, `[data-testid="episode-title"]`, `h4[class*="episodeTitle"]` | Episode name text |
| Episode Number | `[data-uia="episode-number"]`, `[data-testid="episode-number"]`, scoped `.titleCard-title_index` | Leading index observed in Netflix episode rows |
| Episode Link | No verified selector | The observed row contained no anchor; durable playback is a separate architecture decision |

### Video Player and Timeline

| Name | Selectors | Notes |
|------|-----------|-------|
| Video Player | `video` | Readiness / progress only; **do not** set `currentTime` (M7375) |
| Player Timeline | `[data-uia="timeline"]`, `[data-uia="timeline-bar"]`, `[data-uia="player-timeline"]`, `[data-uia="scrubber"]`, bottom-controls `[role="slider"]`, seek/scrubber aria labels | Target for one user-like click at bar start |

**Observation date:** 2026-07-26 — Live random-roll logs found `<video>` at resume position (~244s, `readyState: 4`, playing, blob src). Assigning `currentTime = 0` produced Netflix error M7375 ("Pardon the interruption") after a brief flash. Restart uses timeline UI interaction instead: absolute-left scrubber click moves playback near start (~2s) without M7375. A 1%-width click landed ~13s mid-episode. Live timeline match used `[data-uia="timeline"]` (width ~1566px).

---

## Maintaining Selectors

When Netflix updates their UI:

1. **Inspect the new DOM** in Chrome DevTools
2. **Look for `data-uia` attributes first** — these are the most stable
3. **Check `data-testid` attributes** as fallback
4. **Verify across multiple series** — don't use series-specific selectors
5. **Record the evidence here** — include date, page type, and observed structure
6. **Update the normative selector spec** — approve ordered fallbacks in `module-specs/selectors.ts.md`
7. **Update `selectors.ts` and test** — verify detection, button injection, discovery, and playback resolution

---

## Testing Selectors

Run in browser console to verify selectors work:

```javascript
// Check if episode selector exists
document.querySelector('[data-uia="episode-selector"]')

// Check all episode rows
document.querySelectorAll('[data-uia="episode-selector"] [data-uia="titleCard--container"][role="button"]')

// Check play button
document.querySelector('[data-uia="play-button"]')
```

---

## Known Netflix Selectors (as of July 2026)

These are documented based on observation. They may change without notice.

| Element | Selector | Notes |
|---------|----------|-------|
| Play button | `[data-uia="play-button"]` | Main play button on series page |
| Detail modal | `[data-uia="modal-motion-container-DETAIL_MODAL"][role="dialog"]` | Active title-details overlay |
| Episode selector | `[data-uia="episode-selector"]` | Season control and episode-list root |
| Season toggle | `[data-uia="dropdown-toggle"]` | Opens custom season menu |
| Season menu item | `[data-uia="dropdown-menu-item"][role="menuitem"]` | Selectable season |
| Episode row | `[data-uia="titleCard--container"][role="button"]` | Clickable row; no anchor observed |
| Expand section | `[data-uia="section-expand"]` | Reveals episodes after the initial 10 rows |
| Episode number | `[data-uia="episode-number"]` | "E1", "Ep. 2", etc. |

### Named Season Observation — July 24, 2026

Live Safari inspection of Netflix title `80179831` (JoJo's Bizarre Adventure) confirmed the custom dropdown uses the existing documented selectors and exposes named labels with optional count text, including `Phantom Blood/Battle Tendency (26 Episodes)`, `Stardust Crusaders (48 Episodes)`, `Diamond Is Unbreakable (39 Episodes)`, and `Golden Wind (39 Episodes)`. Menu items commonly place the count on the same line as the label; the closed toggle displays the selected named label without the count. Continuous episode-card rendering mutations were observed after the complete rows appeared, so row completeness/stability is based on the valid-row identity snapshot rather than arbitrary subtree quietness.

**Live status (validated 2026-08-01, title `80179831` JoJo):** Named-season dropdowns use the same selectors as numeric seasons. Menu items often put the English count on the same line as the arc label; the closed toggle omits the count. Stability uses durable episode identity (title/number), not full row `textContent`. Large arcs can load in batches without `section-expand` (Stardust Crusaders: 30 of 48, then 48 after scoped list scroll). After `/watch/` remount, the season dropdown may be absent briefly; activation/enumeration wait for the toggle within the season deadline. Document/body scrolling must not be used for lazy load (twitches the modal).

**Disclaimer**: These selectors are based on observation and may change. The extension is designed to handle this via fallback selectors and easy updates to `selectors.ts`.

---

## Netflix Browse Observation — India / built-in Chromium pane / English — 2026-11-28

Source: live DOM inspection of an authenticated adult profile in the Claude desktop browser pane. The pane was **hidden** during inspection (`innerWidth`/`innerHeight` reported 0), so horizontal carousel paging, virtualization, and lazy row loading were **not** exercised and remain unobserved. Account and profile identifiers are deliberately not recorded.

The earlier proposed selectors (`.gallery`, `.title-card`, `.aro-grid-toggle`, `.lolomo`, and so on) **do not exist** in the current UI and are withdrawn.

### `/browse/my-list` is a "My Netflix" page, not a grid

- Page marker: `[data-uia="my-netflix"]`, sections inside `[data-uia="browse-page-sections"]`.
- Rows are `section.carousel-row[data-uia="carousel-row-section-<n>"]` with `aria-labelledby` pointing at an `h2` heading. Observed rows, in order: "Continue Watching" (`progress-card`), **"My List"** (`standard-card`), "Trailers You Have Watched", "Watch It Again", "Shows & Movies You have Liked".
- My List is **one horizontal carousel row** identified only by its English heading text "My List". No "see all" link or grid route was found in the heading.
- Each row has `[data-uia="carousel-scroller"]` with `button[data-uia="carousel-hawkins-left-button"][aria-label="See previous titles"]` and `[data-uia="carousel-hawkins-right-button"]` paging controls.
- Five cards were rendered in the My List row with a zero-width viewport. Whether that is the full list or one page was not determined.

### Genre pages are personalized carousel stacks, not grids

- Page marker: `[data-uia="genre-page"]`. Header: `[data-uia="page-header"]` containing `h1[data-uia="page-header+title"]` (for example "TV Shows") and a sub-genre menu `button[data-uia="genre-menu-button+trigger"]` whose items `[data-uia="genre-menu-button+item"]` link to `/browse/genre/<id>?bc=<parent>`.
- Top-level genres (`/browse/genre/83`) start with `[data-uia="billboard"]`. Sub-genres (`/browse/genre/10673?bc=83`) observed no billboard.
- Rows mix genre rows ("US TV Shows", "Anime") with **personalized rows**: "Continue Watching for <profile>" (`progress-card`), "Because you watched <title>", "Gems for You", "We Think You'll Love These", and "Top 10 Shows in India Today" (`ranked-card`).
- `[data-uia="browse-page+sentinel"]` follows the rows and is presumably the vertical lazy-load trigger (unobserved).
- **No grid layout or grid/rows toggle exists** on either top-level or sub-genre pages.

### Cards (both surfaces)

| Name | Observed selector | Notes |
|---|---|---|
| Standard card | `a[data-uia="standard-card"]` | `aria-label` is the title name (for example "Fight Club"); `href="/browse?jbv=<numeric id>"` |
| Progress card | `[data-uia="progress-card"]` | Continue Watching rows; `href="/browse?jbv=<id>"` |
| Ranked card | `[data-uia="ranked-card"]` | Top 10 rows |
| Card image host | `[data-uia="card-image-focus-host"]` | Inside each card |

- The card `href` targets `/browse?jbv=<id>`, i.e. the **title-details overlay**, not `/watch/`. A native card click should therefore open details, which satisfies the browse-opener gate (still to be confirmed by a real click with the pane visible).
- Older `/title/<id>?trkid=` anchors also appear elsewhere on the My Netflix page.
- Title IDs repeat across rows (the same ID appeared in Continue Watching, Trailers, and Watch It Again), so de-duplication by ID is required.

### Corroborating observation by the coordinating session (same day, same pane, also hidden)

- The My List row's `h2` has an opaque base64 `id` ending in `-heading` and no `data-uia`, so heading text is the only stable identifier (English UI).
- Card internals: `[data-uia="card-image-focus-host"]` holds an `img alt=""`. Movie and series cards are indistinguishable (Fight Club, a movie, and Demon Slayer, a series, have identical markup). JoJo `80179831` appears as `jbv=80179831`, which confirms that the card ID is the title ID the details overlay uses.
- Nine cards are visible at load. Each right-button click advances about 4–6 cards after roughly 1 s of animation, and some clicks add nothing new. The button never hides or disables, and the row wraps (Trigger Warning → Fight Club). There is no title count in the DOM. A full 55-title My List walk took 16 clicks and about 16 s.
- Genre header: sub-genre pages add `[data-uia="page-header+accent"]`. Genre menu items (`genre-menu-button+item`, 23 for TV) link to `/browse/genre/<id>?bc=<parent>`. The billboard exposes `play-video-button` and `billboard-more-info`.
- The coordinating session saw no new rows after scrolling (the pane was hidden). This session's run scrolled the sentinel into view and saw rows grow 6 → 14 → 30 → 32 on `/browse/genre/10673?bc=83`, after which the sentinel was removed. Real-viewport row counts and timing remain a live-smoke item.

---

## Prime Video Watchlist Observation — India / built-in Chromium pane / English — 2026-11-28

Source: live DOM inspection by this session and the coordinating session on an authenticated profile. The watchlist had **5 items**, so pagination and lazy loading on large watchlists were **not observed**.

- Routes: `/mystuff/watchlist` plus the filter routes `/mystuff/watchlist/all/`, `/movie/`, and `/tv/` (`?ref_=atv_mys_wl_tab`). Sort links add `?sort=` (`[data-testid="sort-by-filter"]`, options `sort-by-filter-DATE_ADDED_DESC-active`, `-TITLE_ASC`, `-TITLE_DESC`).
- Grid: `[data-testid="DVWebNode-mystuff-wrapper"]` > `main[data-testid="my-stuff-watchlist"]` > `div[data-testid="grid-container"]` > `div[data-testid="grid-mini-details-controller"]` > `ul` > `article[data-testid="card"][role="listitem"]`. The heading is `h1[data-testid="page-title"]` ("Watchlist"). `[data-testid="page-clearance"]` follows the grid.
- Card attributes: `data-card-title`, `data-card-entity-type` (`TV Show` or `Movie`), `data-card-entitlement` (`Entitled` or `Unentitled`; **absent** on the TV Show card), `data-card-position` (0-based, contiguous 0–4 observed), `data-card-can-hover`, and `data-card-playback-behaviour="EXPANDED"` on one entitled movie.
- Card content: `section[data-testid="card-section"]` > `div[data-testid="packshot"]` with a hover `button[aria-label="<title>"][aria-expanded]`, an `a[href="/detail/<ID>?ref_=..."][tabindex="-1"]` titled link, an optional `[data-testid="metadata-badge"]`, and, on the Unentitled movie, `[data-testid="card-overlay"]` and `[data-testid="eoc-gradient"]`.
- Filters: `a[data-testid="offer-filter-all-active"]` (the active tab carries an `-active` suffix), `offer-filter-movie`, `offer-filter-tv`.
- **Navigation**: clicking a card's `/detail/` anchor navigated **within the SPA** (page state survived) to `/detail/<ID>?ref_=...`, which renders the existing `DVWebNode-detail-wrapper` / `detailpage-main` root.
- **Entitled movie** (Tumbbad): the detail page has `a[data-testid="dp-atf-play-button"][role="button"]` ("Play/Resume"), no `episode-list-item`, no `dp-season-selector`, and tabs `btf-related-tab` and `btf-details-tab` only (no `btf-episodes-tab`).
- **Unentitled movie** (IF): the detail page has **no** `dp-atf-play-button`. It shows rent offers (`buy-box-action-impression` "Rent UHD", `entitlement-message` "Available to rent"). This is consistent with the existing native-play-control eligibility rule.
- **Series card without an entitlement attribute** (That '70s Show Season 1, `/detail/0FFJSWO5UKIK2H559DVQTBNL3R`): the detail page says "This video is currently unavailable" and has no episode rows, no main Play, and no season selector. Under the approved rule this pick is not playable.
- **Needs live checking (approved rule pending evidence)**: completeness is proven by a gap-free `data-card-position` run from 0. That rule must be confirmed on a watchlist of **20+ items**, including whether Prime paginates, lazy-loads, or virtualizes the grid, and whether positions stay absolute across loads.

---

## Prime Video Observation — India / Brave / English — 2026-08-12

Source: sanitized user-provided captures of Prime Video's authenticated Reacher detail page and a season-selected detail page. The raw captures remain untracked and must not be committed because they contain account/profile and session telemetry.

Observed route behavior:

- Series detail uses an opaque path of the form `/detail/<content-id>`.
- Reacher Season 4 loaded at `/detail/0K16R3PLUFGC2JUE457C26O4OD`.
- Selecting Season 3 navigated to `/detail/0H1T1C23B07HLZPPHJSSPMYSL7` with a Prime season-selection referral query.
- Season selection replaces the displayed season catalog; the supplied capture contained four visible episode cards for the selected season.

Observed stable hooks:

| Name | Selector | Notes |
|---|---|---|
| Detail wrapper | `[data-testid="DVWebNode-detail-wrapper"]` | Prime title detail boundary observed in both captures |
| Main detail root | `main[data-testid="detailpage-main"]` | Candidate scoped title root |
| Season selector | `[data-testid="dp-season-selector"]` | Contains current season and season links |
| Season link | `[data-testid="dp-season-selector"] a[href*="/detail/"]` | Season navigation uses provider detail URLs; verify against authenticated live DOM before implementation |
| Episodes tab | `button[data-testid="btf-episodes-tab"][role="tab"]` | Selected tab had `aria-selected="true"` |
| Episode row | `li[data-testid="episode-list-item"]` | One row per rendered episode card |
| Episode play control | `a[data-testid="episodes-playbutton"][role="button"]` | Accessible label observed as `Play S1 E1`, `Play S4 E1`, etc. |
| Episode runtime | `[data-testid="episode-runtime"]` | Runtime text such as `56min` or `46min` |
| Episode release date | `[data-testid="episode-release-date"]` | Release date text |
| Main play control | `a[data-testid="dp-atf-play-button"][role="button"]` | Accessible label identifies the first/current episode, not necessarily a random-episode target |

Eligibility evidence:

- Reacher Season 4 rendered eight episode rows in the supplied full capture.
- Episodes 1–3 exposed `episodes-playbutton` controls.
- Episodes 4–8 were marked `COMING SOON` and had no episode play control in the capture.
- The public/detail content also exposed Prime subscription/trial messaging, so row presence alone is not sufficient proof of playability or entitlement.
- The initial evidence supports filtering to rows with a native episode play control and excluding `COMING SOON` rows, but authenticated entitlement behavior still requires live confirmation.

Playback evidence update — 2026-08-12:

- Selecting an episode does not change the Prime detail URL. The reported pre-click and post-click URL remained `/detail/0PW27PB7O60V7NZOIXFYF68ZG8` with the same query string.
- A URL transition cannot be used as Prime playback confirmation. Confirmation must use a stable player DOM signal or another observed playback-state predicate.

Playback capture update — 2026-08-12:

- Episode playback opens an in-page overlay without changing the `/detail/<opaque-id>` URL.
- Player root: `#dv-web-player` with `div[aria-label="Web Player"]`.
- Loading state: `.atvwebplayersdk-loading-overlay[role="status"]` inside the player container.
- Player metadata: `.atvwebplayersdk-title-text`, `.atvwebplayersdk-episode-info`, and `.atvwebplayersdk-episode-timing-container`.
- Stable native controls observed by ID: `#atvwebplayersdk-close-player-button`, `#atvwebplayersdk-captions-toggle-button`, `#atvwebplayersdk-mute-toggle-button`, `#atvwebplayersdk-volume-slider`, `#atvwebplayersdk-fullscreen-toggle-button`, and `#atvwebplayersdk-settings-button`.
- A `<video aria-hidden="true">` element exists inside the player surface. Its `blob:` source is session-specific and must never be stored or used as durable episode identity.
- The capture does not expose a stable Prime play/pause button or timeline/scrubber selector. Playback confirmation should wait for the player root and episode metadata to appear, then require the loading overlay to be absent or otherwise observe a stronger ready/playing predicate from a live capture.

Authenticated Brave evidence update — 2026-08-15:

- Re-run on the same authenticated India/Brave profile across Reacher Season 1–4 detail pages.
- Episode-row play controls are anchors `a[data-testid="episodes-playbutton"][role="button"]` whose `href` points to a **separate playback detail route** such as `/detail/<playId>?autoplay=1&t=<offset>&ref_=...`, while the visible URL remains the browse detail. The play-control label is `Play S<N> E<M>` (or `Resume S<N> E<M>` once watched); each row has its own playId. The label and the row heading (`1. Persuader`) are the durable identity signals; the playId is session/media-specific and is not durable identity.
- The main play action `a[data-testid="dp-atf-play-button"][role="button"]` (inside `div.dv-dp-node-playback`) points at the same kind of playback detail route and carries a `Play`/`Resume` label for the season's current/first episode. It is the approved button placement anchor, not a playback target.
- Manual native clicks on episode-row play controls started the **episode video directly**: player opened with matching `.atvwebplayersdk-episode-info` metadata and a `<video>` at `readyState: 4` with advancing `currentTime` (episode durations 2583–3341 s).
- The loading overlay `.atvwebplayersdk-loading-overlay[role="status"]` is a **permanent structural element**: `display:flex`, `visibility:visible`, `opacity:1`, `z-index:1000`, `pointer-events:none`, empty text, containing only an empty `<span>`. It never removes during or after playback and must not gate confirmation.
- Two extension rolls opened the player with matching metadata but autoplayed the **trailer** (30–122 s) while the real episode sat loaded (`readyState: 4`) and paused at 0 — the player was already open from the season-navigation transition, and Prime treated the episode-row click as a trailer preview into the open player. Closing the player first makes the same click start the episode.
- A player `<video>` with `readyState >= 3` (data available), not `ended`, together with the player root and matching metadata, is the confirmed ready-state predicate.

Not yet observed:

- Resume/start-over behavior and timeline selectors.
- Whether all Prime-native content uses the same detail/episode hooks.
- Root replacement timing and lazy loading beyond the supplied eight-row season.
- Behavior and stable markers for unavailable/rental/channel/bonus items beyond the observed `COMING SOON` rows.
- A completed player-ready predicate after native playback in a session where the player does not auto-resume.

These observations are evidence only. They become normative after the Prime provider contract and implementation phase are approved.

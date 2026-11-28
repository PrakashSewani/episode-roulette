# browse-routes.ts — Netflix Browse-Page Detection

## Status

**Approved 2026-11-28 (Phase 14).** Revised the same day from live DOM evidence (`docs/selectors-reference.md`, "Netflix Browse Observation — 2026-11-28"). Netflix no longer renders My List or genre pages as grids. Both are stacks of carousel rows.

## Purpose

Identify whether the current Netflix route is a supported browse surface (My List or a genre page), and resolve the single page root that collection, button placement, and title opening are scoped to.

This module classifies routes and resolves roots only. It does not wait, observe, collect titles, place UI, or click anything.

---

## Responsibilities

1. Extract a `BrowseContext` from a Netflix URL
2. Defer to the existing title-details flow whenever a title identity (`jbv` or `/title/<id>`) is present
3. Resolve the unique, connected, visible page root for the active browse context

---

## Route Rules

Parse with the platform `URL` API on Netflix hosts only (`netflix.com`, `www.netflix.com`).

| URL | Result |
|---|---|
| `/browse/my-list` (optionally with a trailing slash) | `{ kind: 'my-list', browseId: 'my-list' }` |
| `/browse/genre/83` | `{ kind: 'genre', browseId: '83' }` |
| `/browse/genre/10673?bc=83` (or another query parameter except `jbv`) | `{ kind: 'genre', browseId: '10673' }` |
| Any route carrying a numeric `jbv` | `null`. The title-details flow owns this route. |
| `/title/<id>`, `/watch/<id>` | `null` |
| `/browse`, `/browse/m/...`, `/search`, `/latest`, `/kids/...` | `null` (unsupported) |
| `/browse/genre/<non-numeric>` | `null` |

Precedence is strict. The orchestrator evaluates `getTitleContext(url)` from `detector.ts` first and consults `getBrowseContext(url)` only when that returns `null`. A card click on a browse page changes the URL to `<browse path>?…&jbv=<id>` (observed live), so the open overlay is a title context and the browse button is removed while it is open.

Genre identity is the numeric path segment only. The `bc` (breadcrumb parent) and any other query parameters never change the browse identity.

Kids profiles and non-English UI are out of scope, as for the title-page flow. My List row identification relies on the English heading text.

---

## API

```typescript
export type NetflixBrowseContext = Omit<BrowseContext, 'provider'>

/** Returns null for every route that is not a supported browse surface. */
export function getBrowseContext(url: string): NetflixBrowseContext | null

/**
 * Resolve the unique page root for the active browse context.
 * Returns null when zero or more than one valid candidate exists.
 */
export function resolveBrowseRoot(context: NetflixBrowseContext): HTMLElement | null
```

---

## Browse Root Resolution

| Kind | Root selector | Structural requirement |
|---|---|---|
| `my-list` | `BROWSE_MY_NETFLIX_PAGE` (`[data-uia="my-netflix"]`) | Contains `BROWSE_PAGE_SECTIONS` |
| `genre` | `BROWSE_GENRE_PAGE` (`[data-uia="genre-page"]`) | Contains `BROWSE_PAGE_SECTIONS` |

Algorithm:

1. Query every selector of the kind's root config on `document`, then de-duplicate.
2. Keep only connected, visible candidates (non-zero layout box, `display` not `none`, `visibility` not `hidden`) that are not inside a `TITLE_DETAILS_ROOT` match.
3. Require the structural element.
4. Exactly one candidate resolves the root. If none remain, keep waiting. If several remain, the root is unresolved.

My List is not the page root. It is one row inside it, resolved by the collector (`browse-collector.ts.md`). Rows outside `BROWSE_PAGE_SECTIONS`, including the billboard, are never part of the browse surface.

---

## Edge Cases

| Case | Behavior |
|---|---|
| Browse page with a details overlay open | Title context, so no browse context |
| Genre query parameters change | Same browse identity, so the context is retained |
| Genre A to genre B | New identity: invalidate A, then begin B |
| Page root not rendered yet | Orchestrator waits until the five-second browse deadline |
| Two visible page roots | Unresolved. No button. |

---

## Testing

- Unit test: route table above, including `jbv` precedence, `bc` ignored, and non-numeric genres
- Unit test: root resolution ignores hidden, disconnected, and overlay-contained candidates, and requires sections
- Unit test: ambiguous candidates resolve `null`

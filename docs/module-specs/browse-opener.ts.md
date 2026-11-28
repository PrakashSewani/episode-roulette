# browse-opener.ts — Open the Picked Title

## Status

**Approved 2026-11-28 (Phase 14):** native card click. Live evidence (2026-11-28): a card is `a[href="/browse?jbv=<id>"]`. A native click navigated **within the SPA** (page state survived) to `<browse path>?…&jbv=<id>` and opened the existing `DETAIL_MODAL` root, with Play and, for series, `episode-selector`. The card ID equals the overlay's `jbv` ID.

## Purpose

Given one randomly picked `BrowseTitle`, re-resolve a live card for it and click it natively, so Netflix opens the title's details overlay. The existing title flow then takes over, driven by the pick intent (`pick-intent.ts.md`).

This module ends at the native click, the same way `navigator.ts` ends at the episode-row click.

---

## API

```typescript
/**
 * Re-resolve a live card for `title` and click it. Rejects with TitleOpenError or AbortError.
 * `beforeClick` runs synchronously immediately before the click; the orchestrator
 * uses it to arm the pick intent.
 */
export function openBrowseTitle(
  title: BrowseTitle,
  root: HTMLElement,
  signal: AbortSignal,
  assertCurrent: () => void,
  beforeClick: () => void,
): Promise<void>
```

---

## Strategy

1. Search the eligible rows in `root` (the same row rules as the collector) for a mounted card whose parsed ID equals `title.titleId`. Any such card is equivalent, because all of them link to the same `jbv`.
2. If none is mounted (the windows are recycled), resolve the row headed `title.rowLabel` and page it with its native right button until the card mounts. The deadline is one full cycle or 15 s absolute, whichever comes first.
3. A mounted anchor whose `href` ID does not match is never clicked.
4. Scroll the card into view (`block: 'center'`).
5. `signal.throwIfAborted()`, then `assertCurrent()`, then `beforeClick()`, then `card.click()`. These run synchronously, with no async boundary between them.

URL navigation (`location.assign`) is never used.

---

## Errors

| Condition | Error |
|---|---|
| Card not mounted within the deadline, or its row is missing | `TitleOpenError('card-missing')` |
| Abort or stale generation | `AbortError` |

A missing route transition after the click is detected by the orchestrator (`open-timeout`).

---

## Testing

- Unit test: clicks a mounted card with the matching ID
- Unit test: pages the recorded row until a recycled-out card mounts, then clicks it
- Unit test: `card-missing` when the row is gone or the deadline passes
- Unit test: `beforeClick` runs synchronously before the click, and abort prevents both

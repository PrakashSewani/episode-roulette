# pick-intent.ts — Pending Auto-Action Across Navigation

## Status

**Approved 2026-11-28 (Phase 14).**

## Purpose

Carry the user's "play a random pick" intent across the SPA navigation from a browse page into the picked title's details surface. That navigation invalidates the browse operation context, the same way the episode click invalidates the title context before `/watch/`. The intent therefore lives outside any `OperationContext`. This is the same pattern as `pendingRestartUntil` in `content.ts` and, across full page loads, `src/prime/pending.ts`.

---

## Ownership

`content.ts` is the only caller. This module holds at most one intent in module memory. It never writes `localStorage`, `sessionStorage`, or extension storage, and it never records which title was picked once the intent is consumed or cleared.

URL navigation (which would need `sessionStorage`) was rejected on 2026-11-28, so the intent stays in memory.

---

## Data

```typescript
interface PickIntent {
  provider: 'netflix'
  /** Netflix title ID of the picked card. */
  titleId: string
  /** Where the pick came from; diagnostic and report context only. */
  source: BrowseKind
  /** Picked title name, shown in the status toast on consumption. */
  name: string | null
  /** `${provider}:${kind}:${browseId}` of the page the pick came from. */
  browseKey: string
  /** This roll's remaining candidates, including the pick (for re-picks). */
  candidates: BrowseTitle[]
  /** Re-picks already used by this roll (0–3). */
  repicks: number
  /** Absolute performance.now() deadline. */
  expiresAt: number
}
```

TTL: **15 s** from arming. That covers the 5 s open confirmation, the 5 s detection deadline, and slack.

---

## API

```typescript
export function armPickIntent(intent: Omit<PickIntent, 'expiresAt'>): void
/** Returns and clears the intent if it is unexpired and matches; else clears it and returns null. */
export function consumePickIntent(provider: ProviderId, titleId: string): PickIntent | null
export function peekPickIntent(): PickIntent | null
export function clearPickIntent(): void
```

---

## Lifecycle Rules

1. **Arm** synchronously in `openBrowseTitle`'s `beforeClick`, immediately before the native card click.
2. **Consume** in `content.ts` `beginTitleContext` when the new title context's provider and title ID match an unexpired intent. Consuming moves the intent onto the new `OperationContext` as `autoAction: 'browse-pick'` and clears the global.
3. **Clear** without consuming when:
   - a title context begins for a **different** title ID;
   - a route leaves Netflix's supported surfaces, or enters `/watch/` before consumption;
   - the TTL expires (checked lazily on consume and peek);
   - the user starts any other operation (an in-page button click or a popup roll);
   - `stop()` runs.
4. A route back to the same browse page before consumption (the user closed the overlay quickly) clears the intent. The browse context restarts normally with a ready button.

The intent is consumed at most once. A consumed `autoAction` lives only as long as its `OperationContext`. Any invalidation, such as the user closing the overlay or opening a different title, drops it silently. That is the required **cancellation on navigation** behavior.

---

## Bounded Re-Pick of Unplayable Titles (decision 2026-11-28, coordinating session under user delegation)

A pick can prove unplayable only after its title opens: Prime shows no native play control (rent-only, or "This video is currently unavailable"), and Netflix shows no episode list and no movie Play control. When the picked title's movie path finds no native play control, the result is `TitleOpenError('not-playable')`. If the title context carries a browse pick (`OperationContext.browsePick`), the roll re-picks instead of failing:

1. Add the title ID to the **dropped set** for its `browseKey` (`<provider>:<kind>:<browseId>`). The set is in memory only and lives for the content script's lifetime. Later rolls on the same browse page exclude these IDs before picking. `stop()` clears it. Nothing is stored.
2. Remove the ID from this roll's candidate list (the intent carries the remaining candidates). If candidates remain and the roll has used fewer than **3 re-picks**, store a single **pending re-pick** (`browseKey`, remaining candidates, re-pick count, 15 s TTL) and call `window.history.back()` to return to the browse page. The card click pushed that history entry: the Netflix overlay closes, and Prime returns to the watchlist.
3. When that browse context's button is placed, it consumes a matching, unexpired pending re-pick and immediately runs `runBrowsePick` with the carried candidates. It skips collection and picks uniformly from the remaining candidates with `pickRandom`. The new intent carries the incremented re-pick count.
4. If no candidates remain, or 3 re-picks were already used, show the existing `not-playable` error toast with its Report link. Do not navigate.

The final pick is uniform over the titles that are actually playable (rejection sampling). A fresh user click, a popup roll, `stop()`, or TTL expiry clears any pending re-pick. A pending re-pick whose browse page never returns expires silently.

**Live smoke (2026-11-28, user-reported via the coordinating session):** the re-pick after an unplayable Prime pick passed, so `history.back()` returning to the watchlist works live. A Netflix re-pick was not specifically reported.

## Testing

- Unit test: arm, then consume with a matching ID, returns the intent once
- Unit test: consume with a different ID returns null and clears
- Unit test: an expired intent returns null
- Unit test: `clearPickIntent` and `stop()` leave nothing pending
- Integration test: a browse pick routes to `?jbv=<id>`, the intent is consumed, and the auto-action runs
- Integration test: closing the overlay before series confirmation drops the auto-action with no toast

# movie-playback.ts — Picked Movie Playback and Picked-Title Classification

## Status

**Approved 2026-11-28 (Phase 14).** No movie restart, and deadline-based movie classification until a positive signal is observed, were approved.

## Purpose

When a browse pick opens a title whose details surface is **not** a series, start the movie's native Netflix playback. The series path reuses the existing Random Episode flow unchanged (see `content.ts.md`, Browse Pick Auto-Action). This module owns only the movie click.

---

## Classification of a Picked Title

Classification reuses the existing title lifecycle, with no new detector. Within the picked title's five-second detection deadline:

| Outcome at or before the deadline | Classification | Action |
|---|---|---|
| `detectSeries()` returns `series` | Series | Existing button injection, then an automatic `runPlayback()` (complete-catalog roll) |
| Deadline expires; a unique validated title root exists; no episode selector inside it; one scoped `PLAY_BUTTON` | Movie | `playPickedMovie()` |
| Deadline expires with no unique root, or no Play button | Unresolved | `TitleOpenError('root-timeout')` with an error toast |

**Known cost**: a movie is recognised only by the absence of episodic UI, so movie playback starts about 5 s after the overlay opens. A future change may add a positive movie signal from live observation, such as a runtime in `TITLE_DETAILS_METADATA` instead of a season count. That signal would let the movie path start as soon as the root renders. Until it is observed and approved, the deadline rule above is normative. A slow-rendering series must never be played as a movie before the deadline.

---

## API

```typescript
/**
 * Click the picked movie's native Play control inside the active title root.
 * Rejects with PlaybackResolutionError or AbortError.
 */
export function playPickedMovie(
  root: HTMLElement,
  signal: AbortSignal,
  assertCurrent: () => void,
): Promise<void>
```

---

## Strategy

1. Resolve `PLAY_BUTTON` scoped to `root`. Exactly one connected, visible match is required. **Zero matches** reject with `TitleOpenError('not-playable')` (the opened title has no episode list and no Play control), which triggers the bounded re-pick in `pick-intent.ts.md`. **Several matches** reject with `PlaybackResolutionError`.
2. `signal.throwIfAborted()`, then `assertCurrent()`, then `button.click()`, synchronously.
3. The orchestrator then awaits the existing Netflix `waitForPlaybackConfirmation` (`/watch/` within 5 s). A timeout rejects with `PlaybackTimeoutError`.

### Restart from beginning

Approved: **no restart for movies**. The native Play control resumes where Netflix chooses, which is ordinary movie behavior. `content.ts` does not arm `pendingRestartUntil` for the movie path.

---

## Errors and Feedback

| Condition | Toast | Report code |
|---|---|---|
| Play control missing | Re-pick (up to 3), then "This title isn't available to play right now." | `title-open` / `not-playable` |
| Play control ambiguous | "Could not start playback. Try again." | `playback-resolution` |
| No `/watch/` within 5 s | "Could not start playback. Try again." | `playback-timeout` |
| Root never resolved | "Could not open the picked title. Try again." | `title-open` |
| Abort (user closed the overlay or navigated) | none | none |

The movie path has no Random Episode button, so these errors are toast-only, with the report action. The report's `titleId` is the picked movie's ID.

---

## Testing

- Integration test: a picked movie (no episodic UI by the deadline) clicks the scoped Play exactly once, then confirms on `/watch/`
- Integration test: a picked series never takes the movie path, even when its rows render late within the deadline
- Integration test: a missing Play control shows the playback error toast with the report action
- Integration test: closing the overlay before the deadline aborts silently and clicks nothing
- Unit test: an ambiguous Play match does not click

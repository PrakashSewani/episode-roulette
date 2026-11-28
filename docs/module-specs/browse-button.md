# Browse Random Title Button — Placement and Appearance

## Status

**Approved 2026-11-28 (Phase 14):** label `Random Title`, heading anchors, and no fallback floating button. Anchors come from live evidence (`docs/selectors-reference.md`, 2026-11-28).

## Purpose

Define where and how the shared extension button appears on Netflix My List and genre pages. The button reuses `button.ts` and `styles.ts`. Only the label and the provider-supplied placement differ from the title-page Random Episode button.

---

## Appearance

```html
<button class="ep-roulette-btn ep-roulette-btn--browse" data-uia="random-episode-btn" data-surface="browse">
  <span class="ep-roulette-icon">🎲</span>
  <span class="ep-roulette-text">Random Title</span>
</button>
```

- Same Netflix-styled pill, states, tooltip, and ARIA rules as `button.ts.md`. `aria-label` is `Random Title`, and the error state reads `Random Title. Error: <message>`.
- `data-uia="random-episode-btn"` stays the single extension-ownership marker, so orphan cleanup keeps working. `data-surface="browse"` distinguishes the surfaces.
- `.ep-roulette-btn--browse` adds only margin and vertical alignment for a heading row.

### `button.ts` delta

`injectButton()` gains an optional fourth argument:

```typescript
interface ButtonOptions {
  /** Visible label and base aria-label. Default 'Random Episode'. */
  label?: string
  /** Default 'title'. */
  surface?: 'title' | 'browse'
}
```

When it is omitted, behavior and markup are unchanged.

---

## Placement

| Surface | Anchor | Placement |
|---|---|---|
| My List | The `h2` heading of the unique row headed `My List` | Insert immediately after the heading, as a sibling |
| Genre page | `h1[data-uia="page-header+title"]` inside `[data-uia="page-header"]` | Insert immediately after the title, as a sibling (before the Genres menu when present) |

- `spawnRoot` is the anchor's parent element (the My List row header, or `page-header`). The spawn indicator renders there while the anchor wait is pending.
- Wait up to **5 s** for the anchor, scoped to the resolved page root. A missing anchor returns `null`: no button, a warning log, and no user-facing error.
- The button is never inserted inside a card or a carousel scroller.

---

## Behavior

| State | Meaning |
|---|---|
| ready | A click starts collection |
| loading | Collection, opening, or open confirmation is in progress. Clicks are ignored. |
| error | A retryable failure; a click starts a fresh collection |

A successful pick ends the browse context as the details overlay opens. The browse button is removed by normal cleanup and reappears, ready, when the user returns to the browse page.

The toolbar popup keeps reporting `no-series` on browse pages (approved 2026-11-28).

---

## Testing

- Unit test: the default `injectButton()` call is unchanged (regression)
- Unit test: `label` and `surface` options render the browse label, ARIA, and attributes
- Integration test: one browse button after the My List heading, and one in the genre page header
- Integration test: a missing anchor leaves no indicator and no button
- Integration test: opening an overlay removes the browse button, and closing it restores one ready button

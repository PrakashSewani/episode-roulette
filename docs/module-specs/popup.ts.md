# popup.ts — Extension Toolbar Popup

## Purpose

Provide a toolbar button popup that shows the current series status and offers a second entry point to roll a random episode, alongside the in-page button.

---

## Responsibilities

1. Query the active Netflix tab for the current series status from the content script
2. Render one of four status states: `no-series`, `ready`, `loading`, or `error`
3. Send a `roll` message to the content script to trigger the same playback flow as the in-page button
4. Refresh status after a roll is accepted and after the popup reopens

This module does not own discovery, selection, playback, cache, or any content-script lifecycle. It is a stateless view that sends messages to `content.ts` and renders the response.

---

## API

```typescript
import type { PopupMessage, PopupMessageResponse, PopupStatus } from '../types'
```

The popup has no exported runtime API. It is an HTML entry point loaded by the browser when the user clicks the toolbar action button.

---

## Status States

| Status | Meaning | UI |
|--------|---------|-----|
| `no-series` | No series confirmed, no active context, or not on Netflix | Roll button disabled; status text: "Open a Netflix TV series to roll a random episode." |
| `ready` | Series confirmed, button in ready state | Roll button enabled; status text: "Series detected. Click to roll a random episode." |
| `loading` | Discovery or playback in progress | Roll button disabled; dice icon spins; status text: "Rolling... discovering all seasons." |
| `error` | Last operation failed with a retryable error | Roll button enabled; status text: "Last attempt failed. Click to try again." |

---

## Messaging

The popup communicates with the content script through the standard `chrome.tabs.sendMessage` API. No service worker is involved in this path; the only background runtime serves the onboarding redirects (`docs/module-specs/background.ts.md`).

### `getStatus`

```typescript
// popup sends:
{ type: 'getStatus' }

// content script responds:
{ type: 'status', status: PopupStatus }
```

The popup sends this on open and after a roll completes. If the content script does not respond (not on Netflix or content script not loaded), the popup shows `no-series`.

### `roll`

```typescript
// popup sends:
{ type: 'roll' }

// content script responds:
{ type: 'roll-accepted' }   // playback started
| { type: 'roll-rejected', reason: string }  // not ready or no series
```

When `roll-accepted` is received, the popup closes immediately via `window.close()` so the user can watch the episode selection and playback on Netflix. When `roll-rejected`, the popup shows `no-series`.

The content script applies all existing generation, abort, and context guards before accepting the roll. A rejected roll never starts discovery or playback.

---

## Popup HTML

```html
<div class="ep-roulette-popup">
  <header>
    <img src="../../icons/icon-48.png" alt="" class="ep-roulette-logo" />
    <h1>Episode Roulette</h1>
  </header>
  <p class="ep-roulette-status" id="status">Checking Netflix...</p>
  <button class="ep-roulette-roll" id="roll" disabled>
    <span class="ep-roulette-roll-icon">🎲</span>
    <span class="ep-roulette-roll-text">Roll Random Episode</span>
  </button>
</div>
```

The popup CSS uses Netflix-inspired dark styling with the red dice accent. The panel width is 280px. The dice icon spins during `loading` via CSS animation.

---

## Relationship to the In-Page Button

The popup is a **second entry point**, not a replacement for the in-page button injected by `button.ts`. Both trigger the same `runPlayback()` flow in `content.ts`. The in-page button remains for discoverability next to Netflix's Play button; the popup provides toolbar access without scrolling to the button.

The popup never injects DOM into the Netflix page, observes the page, or performs discovery directly.

---

## Manifest

`src/manifest.ts` declares:

```typescript
action: {
  default_popup: 'src/popup/index.html',
  default_title: 'Episode Roulette',
  default_icon: { ... },
},
icons: { ... },
```

Messaging needs no permission: the host permissions allow `chrome.tabs.sendMessage` to the content script. Since Phase 17 the popup uses `chrome.storage.local` through `src/storage/store.ts`, under the approved `storage` permission.

---

## Testing

- Unit test: popup renders `no-series` when content script does not respond
- Unit test: popup renders `ready` when content script responds with `status: 'ready'`
- Unit test: popup sends `roll` message and closes popup on `roll-accepted`
- Unit test: popup sends `roll` message and stays `no-series` on `roll-rejected`
- Unit test: roll button is disabled during `loading` and `no-series`
- Integration test: content script responds to `getStatus` with correct status for each lifecycle state
- Integration test: content script `roll` message triggers the same playback flow as the in-page button click

---

## Phase 16/17 Additions (2026-11-28)

### Provider-aware status (Phase 16 item, built in Phase 17)

`getStatus` responds with `{ type: 'status', status, page }`, where `page: PopupPageInfo | null` names the provider and the page kind:

```typescript
interface PopupPageInfo {
  provider: ProviderId
  kind: 'series' | BrowseKind
  /** Present for `kind: 'series'` with a confirmed series. */
  catalogKey?: CatalogKey
  seriesName?: string | null
  /** Seasons from the in-memory or stored catalog; null until a catalog is known. */
  seasons?: PopupSeason[] | null
}
```

Status text:

| Situation | Text |
|---|---|
| No response, or `page` is null | "Open a Netflix or Prime Video series to roll a random episode." |
| `no-series` on Netflix or Prime | "Open a {Netflix \| Prime Video} TV series to roll a random episode." |
| Series `ready` | "{Provider} series detected. Click to roll a random episode." |
| Series `loading` | "Rolling... discovering all seasons." |
| Series `error` | "Last attempt failed. Click to try again." |
| Browse `ready` on `my-list` | "Random Title from your Netflix My List." |
| Browse `ready` on `genre` | "Random Title from this Netflix genre." |
| Browse `ready` on `watchlist` | "Random Title from your Prime Video watchlist." |
| Browse `loading` / `error` | "Picking a title..." / "Last attempt failed. Click to try again." |

On a browse page the roll button reads **Roll Random Title**, and `roll` runs the same `runBrowsePick` flow as the in-page Random Title button. On a series page it reads **Roll Random Episode**, or **Roll again** once the current series appears in the recent rolls.

### Personalization panel (Phase 17)

Shown under the roll button. All reads and writes go through `src/storage/store.ts`. The popup writes only `settings` and `filter:*`.

1. **No-repeat toggle**: a checkbox labeled "No repeats until every episode has played", bound to `settings.noRepeat` (default on).
2. **Season filter**: on a series page, one checkbox per season from `page.seasons`, checked = included. Toggling writes `filter:<catalogKey>` with the unchecked season keys. When `page.seasons` is null, the panel shows "Roll once to load this series' seasons." When every season is unchecked, the status shows "All seasons are excluded. Check at least one season to roll." and the roll button is disabled.
3. **Recent rolls**: the 10 newest `history` entries, each showing the provider, the series name (or the title ID when the name is unknown), the season and episode label, and a relative time ("just now", "5 min ago", "3 h ago", "2 d ago"). The list is empty when there is no history: "No rolls yet."
4. **Clear data**: a button that calls `clearAllData()`, then re-renders the panel with defaults and shows "Stored data cleared."

The popup never reads the provider page directly. Season options come only from the content script's `page.seasons`.

### Testing additions

- Provider and browse-page status text for Netflix, Prime, My List, genre, and watchlist
- No-repeat toggle persists to `settings`
- Season checkboxes write `filter:*`, and an all-excluded filter disables the roll button with the message
- Recent rolls render newest first with labels, and "Roll again" appears for the current series
- Clear data empties storage and re-renders the defaults

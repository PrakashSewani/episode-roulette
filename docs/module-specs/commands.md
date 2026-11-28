# Keyboard Shortcut — `chrome.commands` Relay (Phase 16, approved 2026-11-28)

## Purpose

Let the user trigger the visible Episode Roulette button with a keyboard shortcut. The shortcut adds no behavior of its own: it runs exactly what a click on the current page's button would run.

---

## Manifest

`src/manifest.ts` declares one command:

```typescript
commands: {
  'random-roll': {
    suggested_key: { default: 'Alt+Shift+R' },
    description: 'Roll a random episode or title',
  },
},
```

- The key is a suggestion only. Chrome does not assign it if another extension already holds it, and the user can rebind or clear it at `chrome://extensions/shortcuts` (Brave: `brave://extensions/shortcuts`).
- `commands` requires no permission. The manifest `permissions` stay exactly as approved elsewhere; this phase adds none.
- `scripts/assert-packaging.mjs` asserts that `commands` contains exactly this one entry, with no `_execute_action` or other commands and with no `global` flag.

---

## Relay (`src/background.ts`)

1. At startup, when `chrome.commands?.onCommand` exists, register one listener.
2. Ignore every command name other than `random-roll`.
3. Resolve the target tab from the listener's `tab` argument. When that is missing, fall back to `chrome.tabs.query({ active: true, currentWindow: true })`. Tab ids need no `tabs` permission, and the worker never reads the tab `url` or `title`.
4. Send `{ type: 'shortcut' }` to that tab with `chrome.tabs.sendMessage`.
5. A rejection, which is expected on tabs without the content script ("Receiving end does not exist"), is caught and ignored without a warning. Any synchronous throw is caught and logged with `logWarning`.

The relay holds no state, never retries, and never opens tabs or injects scripts.

---

## Content handling (`src/content.ts`)

The `{ type: 'shortcut' }` runtime message is handled in the same listener as the popup messages:

| Page state | Action | Response |
|---|---|---|
| Series button present, state `ready` or `error` | Same as the button click: dismiss toast through the roll flow, clear pick intent and pending re-pick, reset provider pending operations, `runPlayback(...)` | `{ type: 'roll-accepted' }` |
| Browse button present (Netflix My List or genre page, Prime watchlist), state `ready` or `error` | Same as the browse button click: clear pending re-pick, `runBrowsePick(...)` | `{ type: 'roll-accepted' }` |
| Either button in `loading` | Nothing | `{ type: 'roll-rejected', reason: 'loading' }` |
| No button on the page | Nothing | `{ type: 'roll-rejected', reason: 'no-button' }` |

The series and browse buttons are never both live: `beginBrowseContext` invalidates the title context and vice versa. The series check runs first.

---

## Testing

- Background: `random-roll` with a `tab` sends `{ type: 'shortcut' }` to that tab id. Without a `tab` it queries the active tab. Other command names send nothing. A rejected `sendMessage` causes no unhandled rejection. A missing `chrome.commands` (older harness) does not throw.
- Content: the shortcut on a ready series starts one discovery. The shortcut while loading is rejected with no second discovery. The shortcut on a browse page starts one browse pick. The shortcut with no button is rejected.
- Packaging: `npm run assert:webextension` passes with the command and fails on extra commands.

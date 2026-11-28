# Episode Roulette 🎲

A Chrome / Brave WebExtension that adds a **Random Episode** button to supported TV series on logged-in desktop **Netflix** and **Prime Video** (India) normal profiles. A macOS Safari wrapper exists but Safari publishing is deferred until demand justifies its cost.

Stop spending 10 minutes choosing what to rewatch. Click a button, get a random episode, start watching.

---

## What It Does

- Detects when you open a TV series on Netflix or Prime Video
- Injects a **🎲 Random Episode** button next to the Play button
- Discovers all available episodes across every season
- Picks one at random with equal probability, skipping episodes it already played until the series is exhausted (on by default)
- Starts playback exactly as if you clicked it manually
- Adds a **Random Title** button to your Netflix **My List**, Netflix **genre pages**, and your **Prime Video watchlist**: it picks a show or movie at random, then rolls a random episode for shows or starts the movie
- Rolls from the keyboard with **Alt+Shift+R** (change it in `chrome://extensions/shortcuts`)
- Shows season-by-season progress (`Season 3 of 7`) while a first Prime roll discovers episodes
- Lets you exclude seasons, see your recent rolls, roll again, and clear stored data from the toolbar popup
- Turns any failure into a one-click **Report** link, so a broken provider layout gets found and fixed fast

## Design Principles

- **Native feel** — matches each provider's own UI, feels like an official feature
- **Zero config** — install and it just works
- **No external services** — no APIs, no databases, no accounts
- **Modular** — easy to maintain and adapt when Netflix or Prime changes their UI

First-release support targets Netflix's observed desktop title-detail layouts (implicit single-season lists and the custom English season dropdown) and Prime Video India's English desktop detail pages. Kids profiles and non-English UI require separate validation before support is claimed.

### Season support

**Netflix (live-validated on desktop Chrome, including JoJo `80179831`):** multi-season series with Netflix's custom dropdown, including numeric labels such as `Season 1` / `Season 2` and named labels (arcs, subtitles, combined labels such as `Phantom Blood/Battle Tendency`, `Part` / `Volume` / `Specials`, etc.), with optional English episode counts on a separate line or as a same-line trailing suffix. Implicit single-season lists without a dropdown are also supported. Large named seasons that load in batches without `section-expand` are completed by scoped list scrolling (episode list only, not the whole page). Season controls are waited for after returning from `/watch/` so cached re-rolls do not false-fail.

**Prime Video India (live-validated on desktop Brave/Chromium, English UI):** multi-season series with season detail links, including complete eligible-catalog discovery across all seasons. Only rows with a native play control are eligible; `COMING SOON`, unavailable, rental, purchase, and unapproved-channel items are excluded. Partially watched episodes resume from the beginning after a roll (seek-to-start), and the in-page player confirms playback.

Documented Netflix actions such as `See All Episodes` are ignored rather than treated as seasons. Duplicate or empty season identities fail safely. Incomplete discovery never randomizes a partial catalog.

### Known limitations

- **English Netflix UI only** for episode-count parsing and the action denylist; other locales need separate validation.
- **Prime Video is supported on desktop Chrome / Brave (India, English UI) only.** Safari Prime is not yet validated.
- **macOS Safari is not currently published.** The Safari wrapper exists, but publishing is deferred until enough requests or donations justify its cost.
- **Kids / restricted profiles** are not claimed.
- **First full discovery** on large multi-season titles can take several seconds and briefly scrolls the episode list while loading remaining rows. Later rolls reuse the catalog, which is kept on the device for 24 hours, so a page refresh doesn't rediscover.
- **No repeats by default**: each series plays every eligible episode once before repeating. You can turn this off, exclude seasons, see recent rolls, and clear all stored data in the toolbar popup. Everything stays on your device.
- **Prime discovery visits every season** on first roll, so the first Prime roll can take ~40–60 s on multi-season titles. Later rolls, including after a refresh within 24 hours, reuse the stored catalog.

## Tech Stack

- Manifest V3
- Safari Web Extensions (wrapper only; publishing deferred)
- TypeScript
- Vite
- Content Scripts
- MutationObserver
- Xcode for macOS Safari packaging (optional, deferred)

## Project Structure

```
src/
├── manifest.ts              # Canonical cross-browser manifest
├── content.ts               # Content script entry point
├── background.ts            # Onboarding hooks service worker (install/uninstall)
├── types.ts                 # TypeScript types
├── report.ts                # Failure report URL contract and error classification
├── providers/
│   ├── index.ts             # Exact-host provider registry
│   ├── netflix.ts           # Netflix provider adapter
│   └── prime-video.ts       # Prime Video provider adapter
├── netflix/
│   ├── observer.ts          # SPA navigation detection
│   ├── detector.ts          # Title identity and scoped series detection
│   ├── selectors.ts         # DOM selector config
│   ├── dom-utils.ts         # Resilient DOM queries
│   ├── season-controller.ts # Shared season interaction
│   └── episode-identity.ts  # Episode identity parsing
├── prime/
│   ├── routes.ts            # Prime route/root detection
│   ├── observer.ts          # Prime observation
│   ├── selectors.ts         # Prime DOM selector config
│   ├── discovery.ts         # Prime eligible-catalog discovery
│   ├── identity.ts          # Prime episode identity
│   └── pending.ts           # Pending-playback marker
├── discovery/
│   ├── season-traverser.ts  # Season traversal
│   └── episode-collector.ts # Episode parsing
├── ui/
│   ├── button.ts            # Button injection
│   ├── styles.ts            # CSS injection
│   └── feedback.ts          # Loading/error states
├── popup/
│   ├── index.html           # Toolbar popup entry
│   └── popup.ts             # Popup status and roll trigger
└── engine/
    ├── randomizer.ts        # Random selection
    ├── navigator.ts         # Playback navigation
    └── restart.ts           # Netflix seek-to-beginning after /watch/
safari/                      # macOS Safari Xcode wrapper (publishing deferred)
```

Chrome and Safari share the same content-script implementation. The Safari project only wraps generated WebExtension resources and does not duplicate product logic. The only background runtime is one service worker that opens the welcome page on install, registers the uninstall survey link, and relays the keyboard shortcut to the active tab. The extension's only permission is `storage`, used for on-device roll preferences, history, and a 24-hour catalog cache. Safari publishing is deferred until demand justifies its cost.

## Install

[Add to Chrome](https://chromewebstore.google.com/detail/episode-roulette/bdmfplkinmebmilgknedfgnpggmfhion) from the Chrome Web Store. It works in Chromium-based desktop browsers such as Chrome and Brave.

## Reporting a Problem

If a roll fails, the error snackbar offers a **Report** link. It opens a short form at [episode-roulette.prakashsewani.com/report](https://episode-roulette.prakashsewani.com/report) with the details of the failure already selected — which platform, which failure class, and which season failed. Nothing is sent until you submit the form, and the page lists exactly what will be sent before you do. You can also open that page directly from the site footer.

This is the fastest way to get a broken Netflix or Prime Video layout fixed, because the report names the exact failure class (for example "the season menu never appeared") rather than just "it didn't work".

## Development

```bash
npm install
npm run build
```

Load `dist/webextension/` as an unpacked extension in `chrome://extensions` (or Brave's `brave://extensions`).

Safari packaging (`npm run safari:sync` / `npm run safari:build`) remains available for maintainers but is not part of the current release path.

## Build

```bash
npm run build
npm run safari:sync   # optional; Safari publishing deferred
npm run safari:build  # optional; Safari publishing deferred
```

Maintainers use `npm run safari:init` only for the initial wrapper bootstrap or an explicitly approved regeneration. It fails rather than overwriting an existing canonical wrapper.

## Documentation

Full design docs live in `docs/`. Start with `docs/implementation-plan.md`.

Agent instructions are in `AGENTS.md`.

## License

MIT

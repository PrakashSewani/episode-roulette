# Plex Web Selectors

> **DRAFT — NOT APPROVED FOR IMPLEMENTATION.**
> Research-only draft, 2026-11-28. **No Plex Web selector has been observed live.** Everything in this file is a candidate to verify, not an approved selector. A future `src/plex/selectors.ts` would be the sole implementation source for Plex selector strings, just as `src/prime/selectors.ts` is for Prime.

## Selector priority

1. `data-testid` hooks **[LIVE: confirm Plex Web ships them in production builds]**
2. ARIA roles and accessible names (English UI only)
3. `href` shape: `a[href*="/details?key=%2Flibrary%2Fmetadata%2F"]` (hash route links). Must be scoped to the resolved root and the current `machineIdentifier`.
4. Text, only for bounded English labels (`Season N`, `Specials`, `Play`)

Build-hashed CSS-module classes (for example `AudioVideoFullPlayer-overlayButton-D2xSex`, seen in a public userscript) change between Plex Web releases. They must never be the only selector for any role. A class *prefix* such as `[class*="AudioVideoFullPlayer-"]` is a last-resort fallback that needs owner approval.

## Roles to observe

| Role | Candidate | Status |
|---|---|---|
| Details/preplay root | unknown | **[LIVE]** |
| Show title heading | heading inside root | **[LIVE]** |
| Show action bar (button placement anchor beside Play / Shuffle) | unknown | **[LIVE]** |
| Season card link | `a[href*="details?key="]` inside a "Seasons" hub | **[LIVE]** |
| Episode card / row | unknown | **[LIVE]** |
| Episode number / title text | unknown | **[LIVE]** |
| Episode play affordance | hover play button on card, or details Play button | **[LIVE]** |
| Unavailable marker | unknown | **[LIVE]** |
| Mini player bar and its stop/close control | unknown | **[LIVE]** |
| Full player root | `[class*="AudioVideoFullPlayer-"]` fallback only | **[LIVE]** |
| Player title / episode metadata | unknown | **[LIVE]** |
| Player `<video>` | `video` scoped to player root | **[LIVE]** |
| Timeline slider | `[role="slider"]` in player | **[LIVE]** |
| Resume / Play-from-beginning choice | unknown | **[LIVE]** |

## Capture procedure (when approved)

Record a dated entry in `docs/selectors-reference.md` from an authenticated desktop Chrome/Brave session on `app.plex.tv`, English UI, covering: one multi-season show, one single-season show with seasons shown, one with seasons hidden, a show with Specials, a partially watched episode, an unavailable episode, a large season (50+ episodes), playback on Direct Play and on a transcoded remote stream, and a mini player left open. Sanitize every snippet: remove tokens, media URLs, server names, IP and `plex.direct` hostnames, and account or Home-user names.

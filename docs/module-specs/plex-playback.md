# Plex Web Playback, Confirmation, and Restart

> **DRAFT — NOT APPROVED FOR IMPLEMENTATION.**
> Research-only draft, 2026-11-28. Every player detail below is **[LIVE]** unless stated otherwise. None of it has been observed.

## Native action

- Playback starts only through Plex Web's own play affordance for the uniquely re-resolved episode: the card's hover play button, or the Play button on the episode's details page. **[LIVE]** Choose one after observation. The hover control may need pointer hover to render, which could make it unreliable to script. The details-page Play button is likely more robust.
- Final current-generation and abort check immediately before the synchronous native click (shared invariant).
- **Existing player.** A public forum report says a per-episode play button stops working while the bottom mini player bar from a previous session is still open, until the user stops it. Prime had the same class of problem (trailer into an open player). Before clicking, the provider must detect an open mini or full player and stop or close it through its native control, then wait for dismissal. **[LIVE]**
- **Resume prompt.** Plex may resume partially watched episodes, or offer "Resume" or "Play from beginning". **[LIVE]** Observe which happens from each candidate control. If Plex offers a native "Play from beginning" action, the provider should use it. That is the preferred restart mechanism (see below).

## Play queue side effects

Starting an episode creates a Plex play queue on the user's server. After the episode, Plex may autoplay the next episode in order. That matches Netflix and Prime behavior and is acceptable. The extension must not build, edit, or shuffle play queues.

## Confirmation

Plex Web plays in-page (an `HTMLVideoElement` in the `app.plex.tv` document). Whether the hash route changes on playback is **[LIVE]**, so a route predicate must not be assumed. The proposed predicate, modeled on Prime:

1. A full player root is present and visible. **[LIVE selector]** Do not rely on hashed `AudioVideoFullPlayer-*` classes alone.
2. Rendered player metadata matches the selected episode title, or season/episode number.
3. A `<video>` in the player has `readyState >= 3`, is not paused, is not `ended`, and `currentTime` advances.

Remote/relay connections and server-side transcoding can start slowly, so the confirmation deadline must be set from live measurement on a transcoded remote stream. Never read `video.src`, `currentSrc`, or `<source>` URLs.

## Restart (seek to start)

Options, in order of preference:

1. **Native "Play from beginning"** chosen at the native action, if it exists. **[LIVE]** No seek needed.
2. **Native player seek control** (a timeline slider), if exposed with ARIA. **[LIVE]**
3. **`video.currentTime = 0`**. Plex Web uses Direct Play, Direct Stream, or server-side transcode. On transcoded streams, a raw `currentTime` assignment may break Plex's own timeline or progress reporting, because Plex restarts transcodes from an offset. Allowed only if live tests on Direct Play and transcoded playback both show a clean restart and correct reported progress.

Restart is armed only for provider `plex` after a successful native click. It runs after confirmation, is abortable, and is skipped when playback already starts at or near 0. It never reuses Netflix or Prime selectors.

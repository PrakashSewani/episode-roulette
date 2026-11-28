# Plex Web Discovery and Eligibility

> **DRAFT — NOT APPROVED FOR IMPLEMENTATION.**
> Research-only draft, 2026-11-28. Nothing here authorizes code. **[LIVE]** marks behavior not yet observed in an authenticated Plex Web session.

## Goal

Return every eligible episode of the confirmed Plex show, across all seasons, through Plex Web's rendered UI. Otherwise fail atomically. This mirrors `docs/module-specs/prime-video-discovery.md`. Discovery is provider-owned and owns no cache.

## Discovery source

- DOM only. Under `docs/architecture.md` decision 1 and the README principle "No external services", discovery must not call the PMS HTTP API, read `X-Plex-Token` from page storage, or intercept Plex Web network traffic. That holds even though Plex now publishes official PMS API docs (developer.plex.tv). Using the API would mean handling a user credential. See the Plex section of `knowledge-transfer/provider-expansion.md`. Changing this needs an explicit owner architecture decision.

## Proposed rules

1. From a confirmed show root, enumerate season cards whose links resolve to `details?key=/library/metadata/<seasonRatingKey>` on the same `machineIdentifier`. **[LIVE]** Plex may render seasons as a horizontally scrolling hub. Off-screen cards may be virtualized and need scoped scrolling, the same way Netflix list scrolling is scoped to the episode list and never the page.
2. If no season cards are present but episode cards are present on the show page (seasons hidden), treat the rendered list as one implicit season. **[LIVE]** Confirm that hidden-season shows render every episode, not a truncated hub.
3. For each season, navigate through Plex Web's own season link (a native click or the link's hash route). Wait for the hash route to carry the requested season `ratingKey` and for a new episode list bound to it. Never collect from the previous season's list.
4. Collect episode cards for the season. **[LIVE]** Episode lists may be virtualized or lazy-loaded for large seasons (for example long-running anime). Scroll the scoped list until the rendered count is stable and matches any rendered episode count. If no count is rendered, stable identity across two passes is required.
5. Return to the show root, or let the orchestrator re-resolve it, before playback.
6. Retry a failed season once after re-querying controls. If any season stays incomplete, discard everything.

## Eligibility (proposed defaults, owner must confirm)

| Item | Proposed treatment |
|---|---|
| Regular-season episodes with playable media | Eligible |
| Watched / unwatched / partially watched | Eligible. Watch state never filters. |
| "Specials" (season 0) | **Excluded by default**, pending owner decision. Specials often hold extras, not episodes. |
| Items marked unavailable (missing or offline media) **[LIVE marker]** | Excluded |
| Episodes with multiple media versions | One eligible item. Plex groups versions under one metadata item. **[LIVE]** confirm no duplicate cards. |
| Server offline or unreachable | Discovery failure, not an empty catalog |
| Extras, trailers, behind-the-scenes | Excluded. Never part of the episode catalog. |
| Missing-episode placeholders (if Plex renders any) **[LIVE]** | Excluded |
| Items with no play affordance or no parseable identity | Discovery failure, the same fail-closed rule as Prime |

Missing eligibility evidence fails discovery. It is never treated as playable.

## Timing

No timeout budget is proposed yet. Plex discovery speed depends on the user's server (local LAN or remote relay) as well as Plex Web, so budgets must be set from live measurement on both a local and a remote/relay connection. **[LIVE]**

## Out of scope

- Collections, playlists, multi-show random, and library-wide random. These would be a Phase 12-style browse-random feature and need their own spec.
- Using Plex's native Shuffle queue as a discovery shortcut.

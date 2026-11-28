# Plex Web Manual Validation

> **DRAFT — NOT APPROVED FOR IMPLEMENTATION.**
> Research-only draft, 2026-11-28. This is the proposed live checklist a future Plex phase would have to pass. Nothing has been run.

## Environment needed

- Desktop Chrome or Brave, English UI, signed in to `app.plex.tv` by the owner. Agents never sign in.
- A Plex Media Server the owner controls, with a TV library (Plex TV Series agent) containing:
  - a multi-season show (3+ seasons), including a Specials season;
  - a single-season show with seasons shown, and one with seasons hidden;
  - a season with 50+ episodes, to test virtualization;
  - at least one partially watched episode and one unavailable episode (media file moved away).
- Media the owner has the right to use. Short generated test clips are fine if playback-confirmation thresholds allow them. Unlike Prime's >300 s rule, Plex thresholds must not depend on episode length.
- Two connection modes: local LAN (Direct Play) and remote or relay with transcoding forced through a low quality setting.

## Checklist

- Movie, season, episode, music, and collection pages do not inject the button.
- A show page injects exactly one button at the live-validated anchor.
- Multi-season, single-season, and hidden-season shows discover complete eligible catalogs. Specials follow the approved rule.
- Season navigation changes the hash `ratingKey` and replaces the episode list. No stale list is collected.
- Unavailable items are excluded. A missing eligibility marker fails discovery.
- Repeated rolls are independent and repeats are allowed. The cache is keyed `plex:<machineIdentifier>/<showRatingKey>`.
- The selected episode is re-resolved uniquely before the native click.
- An open mini or full player is stopped before the click, and the selected episode (not the previous one) plays.
- Playback is confirmed by the player predicate on both Direct Play and transcoded remote.
- Restart starts partially watched episodes at 0 by the approved mechanism, and Plex's watched/progress state stays sane afterwards.
- Hash navigation, server switching, and tab teardown leave no stale UI or cache writes.
- No token, media URL, server name, IP, or `plex.direct` host appears in logs, errors, or report URLs.
- Netflix and Prime automated and live regression checks stay green.

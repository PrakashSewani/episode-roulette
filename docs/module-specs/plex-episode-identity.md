# Plex Web Episode Identity

> **DRAFT — NOT APPROVED FOR IMPLEMENTATION.**
> Research-only draft, 2026-11-28. **[LIVE]** marks sources not yet observed.

## Durable identity

A Plex episode record would contain:

- `provider: 'plex'`
- `seriesId`: `<machineIdentifier>/<showRatingKey>`
- the episode `ratingKey`, taken from the episode card's rendered `details?key=/library/metadata/<ratingKey>` link **[LIVE]**
- season label and number (`Season 2`, `Specials`) when rendered
- episode number when rendered (for example `S2 · E5` or `Episode 5`) **[LIVE format]**
- normalized title
- the complete eligible count observed for that season

Unlike Netflix and Prime, Plex exposes a stable per-episode `ratingKey` in ordinary rendered links. If live observation confirms that every eligible card carries it, `ratingKey` becomes the primary match key. Season/episode number plus title are secondary consistency checks: a conflict between them fails closed.

`ratingKey` is server-local and can change if the user re-adds the library or the episode is re-matched. That is acceptable because catalogs are in-memory only.

## Forbidden data

Never store or log media URLs (Plex media and transcode URLs can carry `X-Plex-Token`), `X-Plex-Token` or any token or JWT, `localStorage`/`sessionStorage` contents, account or Home-user names, server names, IP addresses, or `plex.direct` hostnames. `machineIdentifier` and `ratingKey` are the only Plex identifiers allowed in durable records. The `docs/error-handling.md` failure report payload would need an owner decision before a Plex title ID can be included, because it contains the server's machine identifier.

## Live matching

After selection the provider re-resolves the selected season view, queries the current episode cards, and clicks only one card whose `ratingKey` (and number/title when present) uniquely matches. Missing, conflicting, or ambiguous matches fail without clicking.

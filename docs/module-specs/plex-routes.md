# Plex Web Routes, Identity, and Root Detection

> **DRAFT — NOT APPROVED FOR IMPLEMENTATION.**
> Research-only draft written 2026-11-28 after the owner approved Plex as spec and research only. No implementation-plan phase exists, no manifest change is approved, and nothing here authorizes code. Items marked **[LIVE]** were not observed in a live, authenticated Plex Web session and must be confirmed before this spec can be approved. Sources are public Plex forum and support material, not live DOM.

## Proposed scope

- Plex Web served from `https://app.plex.tv` (path `/desktop`), desktop Chrome/Brave, English UI.
- Content from the user's own or shared Plex Media Server (PMS) TV libraries only.
- Out of scope unless separately approved: the server-hosted web app at `http://<host>:32400/web`, `*.plex.direct` web-app URLs, Plex's free ad-supported "Movies & TV on Plex" and Live TV, the Plex Desktop/HTPC apps (Electron), mobile, Safari, and non-English UI. See the Plex section of `knowledge-transfer/provider-expansion.md` for why.

## Proposed provider identity

```typescript
type ProviderId = 'netflix' | 'prime-video' | 'plex'   // 'plex' is a proposal
```

Adding `'plex'` changes `docs/data-model.md` and needs approval with the implementation phase.

## Route shape

Plex Web is a hash-routed single-page app. Publicly reported detail URLs look like:

```text
https://app.plex.tv/desktop/#!/server/<machineIdentifier>/details?key=%2Flibrary%2Fmetadata%2F<ratingKey>&context=<opaque>
https://app.plex.tv/desktop#!/server/<machineIdentifier>/details?key=%2Flibrary%2Fmetadata%2F<ratingKey>
```

- Both `/desktop/#!` and `/desktop#!` forms are reported. Both must be recognized.
- The route lives entirely in `location.hash`. The path never changes during in-app navigation, so the provider observer must watch `hashchange` and `popstate` in addition to DOM mutation. Manifest match patterns cannot see the fragment. The content script runs on the whole `/desktop` app and the route predicate decides activation.
- `<machineIdentifier>` is the 40-hex-character PMS machine identifier. It identifies the server, not the user, and is not a credential.
- `key` is the URL-encoded metadata path `/library/metadata/<ratingKey>`. `<ratingKey>` is a server-local integer.
- `context` and any other hash query parameters are navigation hints. They never form identity and are never cache keys.
- **[LIVE]** Confirm the current route shape. Newer Plex Web builds may use other prefixes (for example `#!/media/...` or `#!/provider/...` for non-PMS content). Unrecognized prefixes activate nothing.

## Route identity

A hash route is a Plex title candidate only when all of these hold:

1. Host is exactly `app.plex.tv` and path is `/desktop` or `/desktop/`.
2. The hash route is `#!/server/<40-hex>/details`.
3. `key` decodes to exactly `/library/metadata/<digits>`.

Provider-local title ID: `<machineIdentifier>/<ratingKey>`. Catalog key: `plex:<machineIdentifier>/<ratingKey>`. The same `ratingKey` on two servers must never share a cache entry.

**Show vs. season identity.** Show, season, and episode detail pages share one route shape. A route alone never says which one it is (the same principle as Netflix route identity, `docs/architecture.md` decision 3). Discovery begins only from a page the DOM confirms as a show. The catalog is cached under the show's key. A season details page is **[LIVE]** either unsupported in the first scope (recommended) or mapped back to its parent show through a rendered parent link. Never map it through an API call.

## Root detection

- Resolve a unique connected, visible details/preplay root for the current route. **[LIVE]** No stable root hook has been observed. Plex Web styles use build-hashed CSS-module classes (a public userscript targets `AudioVideoFullPlayer-overlayButton-D2xSex`), so class names must not be primary selectors. Prefer `data-testid`, ARIA roles and labels, and `href` shape.
- Ambiguous candidates stay unresolved. Plex Web keeps earlier views mounted during transitions **[LIVE]**, so the root must also be bound to the current route's `ratingKey`, for example through a rendered self-link or a heading matched at detection time.

## Series detection

A Plex details root is a series only when it renders episodic structure for that show:

- either season cards linking to `details?key=/library/metadata/<seasonRatingKey>` under the same server, **[LIVE]**
- or, for libraries with the "Hide for single-season series" or "Hide" seasons setting, episode cards rendered directly on the show page. **[LIVE]**

Movies, episodes, seasons, music, photos, collections, playlists, and non-PMS content do not activate the button. Library type is never inferred from the URL.

## Unsupported surfaces

- `http(s)://<host>:32400/web/...` and `https://*.plex.direct:32400/web/...` are the same Plex Web app served by the PMS. They are not covered by `app.plex.tv` host access. Supporting them needs broader hosts, which breaks the exact-allowlist rule. They are excluded by default.
- The mini player bar, full-screen player, settings, and library grids are not detail roots.

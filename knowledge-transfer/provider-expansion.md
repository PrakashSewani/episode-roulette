# Provider Expansion Playbook

## Status

Prime Video is now **implemented and release-validated** (Phases 9–11 complete, 2026-08-16). This document remains the planning and migration guide for any future provider (for example expanding Prime beyond the India/English desktop scope, or adding a new provider).

Approved initial scope (implemented): authenticated desktop Prime Video in India, English UI, Brave/Chromium validation. Safari Prime is deferred. Implementation followed Phases 9–11 in `docs/implementation-plan.md` and the provider specs under `docs/module-specs/`.

The goal of this playbook is to prevent a future agent from either duplicating the whole application or prematurely rewriting working Netflix/Prime code into speculative abstractions.

## Current Coupling Assessment

The repository has useful separation of concerns, but it is not currently a provider framework.

### Fully Provider-Specific Today

- Manifest hosts, description, and content-script matches (Netflix + Prime allowlist)
- Package assertions for the approved host allowlist
- Netflix URL identity through `jbv` and `/title/<id>`; Prime through `/detail/<id>`
- Netflix `/watch/` playback confirmation; Prime in-page player confirmation
- Active details-root structure (Netflix title-details root; Prime `DVWebNode-detail-wrapper`)
- All selectors (centralized per provider)
- Series confirmation DOM
- Season dropdown/label/action/count/expansion and transition behavior (Netflix); season detail navigation and catalog replacement (Prime)
- Episode title/number extraction sources
- Button placement beside Netflix Play / Prime main play action
- Native playback through a provider episode row
- Provider fixtures and manual checklists

### Genuinely Reusable Today

- Uniform independent random selection
- Generic DOM query/wait mechanics in `dom-utils.ts`
- Toast ownership and stale-timer protection
- AbortController plus generation-based stale-work protection as a design pattern
- Complete-catalog-only product policy
- In-memory, history-free cache policy
- Shared Chrome/Safari WebExtension packaging model
- Byte-identical Safari resource mirroring

### Reusable Concepts With Netflix-Coupled Implementations

- SPA observer
- Orchestrator lifecycle
- Durable episode metadata
- Season traversal and bounded retry
- Episode identity and unique re-resolution
- Button state machine
- Playback safety

Do not call these implementations provider-neutral until the code and approved contracts make that true.

## Required Decisions Before Code

### Product Scope

Decide and document:

- Whether current Netflix release validation must finish first
- Whether an explicit sequencing exception is approved
- Whether Amazon support is experimental or part of the next release
- Whether Amazon must work in both Chrome and macOS Safari
- Supported desktop profiles, languages, and regions

### Exact Host Scope

Observe and approve exact Prime Video hostnames and regional behavior. Do not guess broad patterns such as all Amazon domains.

Document:

- Required content-script match patterns
- Required host permissions
- Cross-domain navigation during detail and playback flows
- Why every host is necessary

Avoid `<all_urls>`, broad retail-domain access, optional hosts, cookies, web request, history, native messaging, and any background runtime beyond the approved onboarding worker, unless separately justified.

### Content-Script Topology

Choose one approved model:

1. One content-script entry that dispatches to a provider by host
2. Separate provider content-script entries that call a shared orchestrator factory

A strong future option is separate host-bound entries with one shared lifecycle factory. It reduces provider cross-talk while retaining shared behavior. This is a proposal, not a current decision; verify CRXJS output before approval.

### Provider Identity and Cache Keys

The approved Phase 9 contract uses provider-qualified identity:

```typescript
type ProviderId = 'netflix' | 'prime-video'
type CatalogKey = `${ProviderId}:${string}`
```

`TitleContext`, `Episode`, and `SeriesInfo` carry `provider`; `SeriesInfo.id` and `Episode.seriesId` remain provider-local; cache entries use `CatalogKey`; and provider-owned durable episode identity remains explicit without DOM, media, credential, or session data. Future providers must document the same decisions before implementation.

Do not add an unstructured bag of provider metadata without a documented reason.

### Provider Boundary

A provider will likely need to own:

- URL recognition and title identity
- Playback-context recognition
- Active-root discovery and validation
- Series confirmation
- Provider selectors
- Button anchor and placement
- Complete catalog discovery
- Season/list interaction
- Episode parsing and live matching
- Native playback action
- Provider-specific technical error mapping

Shared orchestration should continue to own:

- Start/stop/pagehide
- Generation and cancellation
- Detection timing policy where applicable
- Extension UI state and toast lifecycle
- Complete-catalog cache policy
- Uniform random selection
- One stale-catalog refresh policy
- User-facing error categories

The provider boundary may be one adapter initially or several capabilities. Avoid designing many interfaces before live Amazon evidence proves their need.

### Discovery Boundary

Two designs are possible:

1. Shared season traversal over a provider controller
2. Provider-owned complete discovery returning `SeriesInfo`

Start with provider-owned complete discovery unless Amazon is observed to share Netflix's mutable season-by-season interaction model. Preserve the existing Netflix traverser behind the Netflix provider. Extract common traversal only after two real implementations demonstrate the same policy and inputs.

### Playback Confirmation

Netflix success is `/watch/`. Amazon may use a different route or player DOM state.

Observe and document whether confirmation uses:

- Route predicate
- Player DOM predicate
- Both
- Another stable signal

Do not assume a `/watch/` equivalent exists.

### Eligible Episode Definition

Before randomization, define which Amazon items are eligible. Live observation must resolve treatment of:

- Unavailable episodes
- Purchase or rental requirements
- Add-on channel requirements
- Trailers and bonus content
- Duplicated versions
- Resume versus Play controls
- Content outside the user's entitlement

Uniform selection is only meaningful over a clearly defined complete eligible catalog.

### UI and Theme

The current button state logic is reusable, but placement and styling are Netflix-oriented.

Approve one approach:

- Provider-neutral visual style
- Provider-specific theme
- Shared structural CSS with provider theme variables

Keep ownership of button state centralized even if placement is provider-specific. Do not let each provider independently create unmanaged extension buttons.

### Locale Contract

Netflix's first release uses English-specific count and action parsing. Amazon requires its own observed language contract.

Document:

- Supported UI languages
- Season label formats
- Episode count formats
- Non-season actions
- Episode number/title formats

Do not reuse Netflix text parsers or denylist entries by assumption.

## Evidence Collection Before Amazon Implementation

Create a dated Amazon selector and behavior reference based on live desktop observation.

Capture:

1. Exact hostname and browser
2. Series detail URL forms
3. Movie detail URL forms
4. Playback URL or player-state transitions
5. Active title-root candidates and stable structure
6. Series-only episodic signals
7. Button placement anchor
8. Season controls and menu scope
9. Single-season behavior
10. Episode list rendering and pagination/expansion
11. Episode identity attributes and text
12. Playability or entitlement markers
13. Native episode playback action
14. Root replacement and SPA mutation behavior
15. Differences between Chrome and Safari
16. Language and region assumptions

Record screenshots and sanitized DOM snippets where useful. Never commit credentials, cookies, tokens, account details, or personal data.

## Recommended Migration Sequence

### Stage 0: Establish Baseline

Prefer completing current Netflix release gates first. If not, document an explicit sequencing exception and require Netflix revalidation after architecture migration.

Record passing:

- Type check
- All tests
- Universal build and assertions
- Safari build and assertions
- Current Chrome and Safari live behavior when available

### Stage 1: Approve Multi-Provider Docs

Update authoritative documents before code:

- `docs/architecture.md`
- `docs/implementation-plan.md`
- `docs/project-todos.md`
- `docs/data-model.md`
- `docs/error-handling.md`
- `docs/testing.md`
- `docs/safari.md`
- Relevant existing and new module specs

Likely new specs:

- Provider contract
- Shared orchestrator factory
- Prime Video routes/root detection
- Prime Video selectors
- Prime Video discovery
- Prime Video episode identity
- Prime Video playback
- Prime Video manual validation

### Stage 2: Characterize Netflix

Before moving code, make current Netflix behavior observable through tests at public boundaries. Preserve:

- Absolute detection deadline
- Root ambiguity handling
- User-triggered discovery
- Cache survival and clearing
- One stale refresh
- Independent reselection
- Final synchronous click guard
- `/watch/` confirmation

### Stage 3: Extract Only Proven-Neutral Utilities

Potential low-risk moves:

- Move or re-export generic DOM utilities to a neutral directory
- Move or re-export neutral observation mechanics if approved

Keep signatures and behavior unchanged. Run the full Netflix matrix after each move.

### Stage 4: Add Explicit Provider Identity

Introduce provider-qualified contexts and cache keys without adding Amazon behavior yet. Verify no Netflix behavior changes.

### Stage 5: Put Netflix Behind the Provider Contract

The first Netflix adapter should delegate to existing modules rather than rewrite them.

It should bind:

- Current detector
- Current root logic
- Current placement logic
- Current discovery pipeline
- Current navigator
- Current playback confirmation

Run all Netflix tests and manual smoke checks after this stage.

### Stage 6: Separate Shared UI Mechanics From Placement

Preserve one shared button owner and state machine. Let a provider resolve its placement anchor and theme only through the approved contract.

### Stage 7: Implement Amazon Fixtures and Provider Modules

Implement Amazon-specific routes, selectors, root detection, discovery, identity, placement, native action, and confirmation from observed evidence. Do not add branches inside Netflix modules.

### Stage 8: Expand Manifest and Package Assertions

After host approval:

1. Add exact provider hosts to `src/manifest.ts`.
2. Replace the Netflix-only assertion with an explicit approved host allowlist.
3. Assert content scripts map to the correct hosts.
4. Preserve the approved zero-permission manifest and the single onboarding background worker.
5. Verify Chrome and Safari consume the same manifest.

### Stage 9: Cross-Provider Validation

Run:

- Full Netflix suite
- Full Amazon suite
- Provider dispatch or content-script mapping tests
- Cache isolation tests
- Host permission assertions
- Chrome live tests for both providers
- Safari live tests for both providers when in scope

Netflix regression remains a release gate.

## Suggested Future Structure

This is illustrative and requires architecture approval:

```text
src/
├── entries/
│   ├── netflix.ts
│   └── prime-video.ts
├── core/
│   ├── orchestrator.ts
│   ├── observer.ts
│   ├── dom-utils.ts
│   └── provider.ts
├── providers/
│   ├── netflix/
│   └── prime-video/
├── ui/
├── engine/
└── types.ts
```

Do not move files into this structure merely because it looks cleaner. First approve contracts, then migrate incrementally with Netflix characterization tests.

## Required Test Matrix

### Shared Orchestrator Tests

Use a fake provider to test provider-neutral lifecycle:

- Context creation and invalidation
- Root discovery and ambiguity
- Absolute detection deadline
- Generation suppression
- User-triggered discovery
- Complete-catalog caching
- Provider-qualified cache keys
- One stale refresh
- Uniform selection
- Provider playback confirmation
- Stop/pagehide cleanup

### Provider Isolation Tests

- Netflix host selects only Netflix logic
- Amazon host selects only Amazon logic
- Unsupported host activates nothing
- Provider selectors never run on another provider
- Same local title ID does not share cache across providers

### Amazon Fixture Tests

Based on observed layouts:

- Movie exclusion
- Series confirmation
- Single-season catalog
- Multi-season catalog
- Delayed rendering
- Expansion, pagination, or lazy loading
- Complete eligible episode count
- Bounded retry and atomic failure
- Missing and ambiguous identity
- Native playback action
- Playback confirmation
- Cancellation and root replacement

### Package Tests

- Exact approved host allowlist
- No broad wildcard access
- Correct content-script mapping
- No new extension permissions
- No background runtime beyond the approved onboarding worker
- Chrome/Safari manifest equality
- No duplicated provider source in the Safari wrapper

## Fixture Organization

Keep external DOM fixtures provider-specific:

```text
tests/fixtures/
├── netflix/
├── prime-video/
└── core/
    └── fake-provider.ts
```

Do not create one giant fixture builder with provider conditionals. Fixtures should represent observed provider DOM, while core tests use a fake provider contract rather than real-site markup.

## Anti-Patterns

Do not:

- Add Amazon selectors to `src/netflix/selectors.ts`
- Add `if (provider === ...)` branches throughout shared modules
- Copy `content.ts` into an Amazon entry and maintain two orchestrators
- Force Amazon into Netflix's dropdown and `/watch/` assumptions
- Generalize every module before observing Amazon
- Add broad Amazon permissions for convenience
- Intercept private APIs without approved architecture
- Add a background service worker without a concrete responsibility
- Persist catalogs or playback history as part of provider work
- Allow partial Amazon catalogs to randomize
- Weaken unique episode resolution to increase apparent success
- Mark Amazon support complete from fixtures without live authenticated testing
- Change Netflix architecture and Amazon behavior in one unreviewable rewrite

## Definition of Done for a Future Provider

A provider is not complete until:

1. Authoritative provider contracts are approved.
2. Exact hosts and permissions are approved and asserted.
3. Provider-specific selectors and evidence are documented.
4. Complete eligible catalog discovery is proven by fixtures and live tests.
5. Durable identity uniquely re-resolves the selected episode.
6. Cancellation and stale-generation behavior match shared contracts.
7. Chrome live validation passes.
8. Safari live validation passes when in scope.
9. Netflix regression tests and live checks pass.
10. CI, package assertions, tracker, and KT are updated.

The current Netflix + Prime providers satisfy this definition; Safari remains out of scope by user decision (2026-08-16).

## Plex Web — Research Draft (2026-11-28)

**Status: research and draft specs only. Not approved for implementation.** One user asked for Plex on the feedback site. On 2026-11-28 the owner approved spec and research only, with any build to come later if demand justifies it. Draft specs are in `docs/module-specs/plex-{routes,discovery,episode-identity,playback,selectors,manual-validation}.md`. Each is marked DRAFT, and no implementation-plan phase exists. No Plex DOM has been observed live yet. Every selector and player behavior in those drafts is a hypothesis marked **[LIVE]**.

### What makes Plex different

| Concern | Netflix / Prime | Plex Web |
|---|---|---|
| Catalog owner | Provider's cloud | The user's own (or a friend's shared) Plex Media Server |
| Routing | Path routes (`/title/`, `/detail/`) | Hash routes (`/desktop/#!/server/<machineId>/details?key=/library/metadata/<ratingKey>`). `hashchange` must be observed. |
| Title identity | One opaque ID | Two parts: 40-hex `machineIdentifier` plus server-local `ratingKey`. Cache key `plex:<machineId>/<ratingKey>`. |
| Show/season/episode | Different layouts | One route shape for all. DOM must classify. |
| Episode IDs in DOM | Number + title only | Per-episode `ratingKey` in rendered links, likely the strongest match key so far |
| Eligibility | Entitlement, COMING SOON, rentals | Media availability, Specials, server reachability. Watch state is irrelevant. |
| Playback speed | Provider CDN | User's server and uplink, possibly a relay with transcoding. Deadlines must be measured. |
| Media URLs | Session blobs | Can embed `X-Plex-Token`. Never read `src`. |
| Native random | None | **Plex already has a Shuffle action** on shows (forum reports call it non-uniform or sticky) |
| CSS | Netflix hashed / Prime `data-testid` | Hashed CSS-module classes (`AudioVideoFullPlayer-…-D2xSex`). `data-testid` coverage unknown. |

### Host permissions: does `app.plex.tv` alone work?

Probably yes, for the hosted web app. Plex Web at `app.plex.tv` is one document: its DOM, its hash router, and its `<video>` element all live in the `app.plex.tv` page. The *page itself* fetches metadata and media from `https://<ip-dashed>.<cert-id>.plex.direct:32400`. The extension does not make those requests, so it needs no host access to `plex.direct` or to the server. One exact addition is enough: `https://app.plex.tv/*`, or more narrowly `https://app.plex.tv/desktop*`, which matches both `/desktop` and `/desktop/`. Manifest patterns cannot match the `#!` fragment, so the route predicate in code decides activation. **[LIVE]** Confirm that no part of the episode list or player renders in a cross-origin iframe.

Self-hosted `:32400/web` is the hard part. The same app is served by every PMS at `http://<LAN-IP>:32400/web` (HTTPS fails there because the certificate only covers `*.<cert-id>.plex.direct`), at `https://<ip>.<cert-id>.plex.direct:32400/web`, or behind user reverse proxies on arbitrary domains. Chrome match patterns ignore ports unless one is given, and Firefox does not support ports at all, so `:32400` cannot be targeted on its own. Covering these surfaces would need one of:

- `http://*/*` or `*://*/*`, which is effectively all-sites access and breaks the exact-allowlist rule and the store-listing privacy posture;
- `*://*.plex.direct/*`, which is exact in spirit and covers only the plex.direct form, not LAN-IP or reverse-proxy URLs, and adds a host most users never open directly;
- `optional_host_permissions` plus `scripting` and `chrome.scripting.registerContentScripts` per user-granted origin, which breaks the zero-permission manifest and the "avoid optional hosts" rule and adds a settings UI.

**Recommendation:** support `app.plex.tv` only. State in the README and store listing that the local `:32400/web` app is not supported, and tell users to use `app.plex.tv`, which reaches the same server.

### Local server vs. web app

- `app.plex.tv` aggregates every server the account can see. One tab can switch between a local server, a friend's shared server, and Plex's own online content. The provider must scope to `#!/server/<machineId>/` PMS routes and ignore Plex online/VOD/Live TV routes (`#!/provider/...` or other shapes; **[LIVE]**).
- Connection quality varies (LAN Direct Play, remote, relay at reduced quality, transcoding), and Prime/Netflix never had to deal with this. Discovery and confirmation timeouts need live measurement on the slowest supported path, and "server offline" must be a clear discovery failure.
- Library settings change the DOM. The TV agent's **Seasons** setting (Show / Hide for single-season series / Hide) can flatten a show to a bare episode list, much like Netflix's implicit single season.
- Starting playback creates a server-side play queue and updates watch state on the user's server. That is a user-visible side effect on their own data, though the same is true of Netflix and Prime progress.

### Does "no external services" rule out the Plex API?

Under current docs, yes. Three rules apply:

1. `docs/architecture.md` decision 1, **DOM Traversal Over API Interception**.
2. The README principle "**No external services** — no APIs, no databases, no accounts".
3. `PRIVACY.md`: the extension never asks for or stores a provider credential, makes no network requests of its own, and has exactly-listed host access.

Plex weakens the *rationale* for rule 1. Plex now publishes official PMS API docs (developer.plex.tv, announced September 2025), so the API is not "undocumented and changes frequently". But every PMS API call needs `X-Plex-Token` (or a JWT exchanged for one). Using the API would mean reading the token out of Plex Web's storage, or asking the user for one, and calling `*.plex.direct` or LAN hosts directly. That means handling a credential, adding network requests and broader hosts, and rewriting `PRIVACY.md`. It is not a small exception. **Recommendation:** keep DOM-only discovery. Treat API use as a separate, explicit architecture decision only if DOM discovery proves infeasible (for example, heavily virtualized lists that cannot be completed by scoped scrolling).

### What live testing needs

- The owner signs in to `app.plex.tv` in desktop Chrome/Brave. Agents never sign in or touch tokens.
- A PMS the owner controls (Plex Media Server runs free on Windows/macOS/Linux; no Plex Pass is needed for basic library playback) with a TV library containing: a multi-season show with Specials, a single-season show (seasons shown and hidden), a 50+ episode season, a partially watched episode, and an unavailable episode. Use media the owner has the right to use. Small generated clips in correctly named folders (`Show (Year)/Season 01/Show - s01e01.mkv`) are enough for metadata matching if confirmation thresholds do not depend on runtime.
- Testing on both a LAN Direct Play connection and a forced-transcode remote or relay connection.
- A test with a stale mini player left open (public reports say it blocks per-episode play buttons).
- Sanitized captures only: no tokens, media URLs, server names, IPs, `plex.direct` hostnames, or Home-user names.

### Decisions the owner must make before any Plex phase

1. **Demand and value.** Plex has a native Shuffle. Is uniform single-episode random plus seek-to-start enough of a difference to justify a third provider? Set a demand threshold (number of requests) to trigger a build.
2. **Host scope.** Is `app.plex.tv` only approved, with the local `:32400/web` and `plex.direct` web app explicitly unsupported? Or is a broader or optional host model accepted despite the exact-allowlist and zero-permission rules?
3. **API boundary.** Is DOM-only reconfirmed for Plex (recommended), or is token-based PMS API use open for consideration? That needs architecture, PRIVACY, and store-listing changes.
4. **Content scope.** Personal or shared PMS TV libraries only? Or also Plex's free VOD and Live TV? Is entry allowed from season details pages, or only show pages?
5. **Eligibility.** Are Specials (season 0) excluded or included? Are unavailable items excluded? Confirm that watch state never filters.
6. **Restart mechanism.** Prefer native "Play from beginning", then the player slider. Is `video.currentTime = 0` allowed on Plex only if it is safe on transcoded streams?
7. **Data model and reporting.** Add `ProviderId 'plex'`. Can failure reports include `machineIdentifier/ratingKey` (a server identifier), or should Plex reports omit the title ID?
8. **Browsers and locale.** Desktop Chrome/Brave, English UI only, Safari deferred, same as Prime?
9. **Test environment ownership.** Who provides and maintains the test PMS and media, and is a recurring live regression on Plex acceptable as a release gate?
10. **Sequencing.** Where does a Plex phase fall relative to Phase 12 (Netflix My List / genre random)? Must the provider registry and manifest-assertion changes wait for Phase 12 to land?

Only after these are answered, the drafts are promoted to approved specs with live evidence, and `docs/implementation-plan.md` gains a Plex phase, may code begin.

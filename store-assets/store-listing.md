# Episode Roulette — Chrome Web Store Listing

## Name

Episode Roulette

## Short description (132 characters max)

Play a random episode from any season of a Netflix or Prime Video series with one click.

## Full description

**Tired of deciding what to watch? Let the dice decide.**

Episode Roulette adds a **Random Episode** button to Netflix and Prime Video series pages. With one click it:

- **Discovers every season** of the series (including named seasons like "Phantom Blood")
- **Picks one episode uniformly at random** — every episode has an equal chance
- **Starts native playback** in your browser — no account login, no API, no redirects
- **Starts from the beginning** even for partially watched episodes (Prime Video)

**How it works**

1. Open a series on Netflix or Prime Video (desktop browser, logged in).
2. Click the **Random Episode** button next to the native Play button.
3. The extension scans all seasons, selects one episode at random, and plays it.

**Features**

- Works with multi-season series and named seasons
- Complete-catalog discovery — selection is always uniform across the full series
- No repeats until every episode has played (on by default, one toggle in the popup)
- Exclude seasons you don't want, per series, from the popup
- Recent rolls in the popup, with Roll again for the current series
- Refresh-proof: a rolled series' episode list is kept on your device for 24 hours, so the next roll is instant
- Clear data in one click. Everything stays on your device, with no account and no tracking
- If a roll fails, the error message offers a one-click **Report** link that opens a pre-filled form so the broken layout gets fixed fast
- A one-time welcome page on install, and a short exit survey link on uninstall
- Matches the look and feel of each site (Netflix dark theme, Prime white theme)

**Supported sites**

- Netflix (desktop, logged in)
- Prime Video (desktop, logged in)

## Category

Fun

## Single purpose (Privacy practices tab)

The Chrome Web Store requires one sentence describing the extension's single purpose. Paste this:

> Episode Roulette plays a randomly selected episode from a streaming series. On a supported series page it adds one button, reads the season and episode list the site has already rendered, picks one episode uniformly at random, and clicks that episode's native play control. Randomly choosing and starting an episode is the only thing the extension does.

## Permissions justification

| Permission | Why it is needed |
|---|---|
| `*://*.netflix.com/*` | Injects the Random Episode button and reads the episode list on Netflix series pages |
| `*://www.primevideo.com/*` | Injects the Random Episode button and reads the episode list on Prime Video series pages |
| `storage` | Keeps the user's no-repeat setting, season filters, last 10 rolls, and a 24-hour cache of rolled series' episode lists on the device |

### Justification text (Privacy practices tab)

Paste the matching block into each host permission's justification field:

**`*://*.netflix.com/*`**

> The content script must run on Netflix series pages to place the Random Episode button beside Netflix's own Play button and to read the season and episode list that Netflix has already rendered on the page. Choosing an episode at random requires reading that list, and starting playback requires clicking the chosen episode's own row on the user's behalf. Nothing runs in the background and no data leaves the browser.

**`*://www.primevideo.com/*`**

> The content script must run on Prime Video series pages to place the Random Episode button beside the native Play button, read the season and episode list Prime Video has already rendered so one episode can be chosen uniformly at random, and click the chosen episode's native play control. Nothing runs in the background and no data leaves the browser.

**`storage`**

> The extension uses chrome.storage.local to keep a few small items on the user's device: the no-repeat setting (on by default), which seasons the user excluded for a series, which episodes were already picked in the current no-repeat cycle, the last 10 rolls shown in the popup, and a copy of a rolled series' season and episode list for 24 hours, so a roll after a page refresh doesn't rescan every season. None of it is synced or transmitted, and the popup's Clear data button erases all of it.

## Remote code

The Privacy practices tab asks whether the extension uses remote code. It does not. Paste this:

> This extension does not use remote code. All JavaScript and CSS are bundled into the published package at build time. There are no external script tags, no CDN imports, no eval(), no new Function(), and no dynamically fetched or remotely executed code. The extension makes no network requests of its own. The only external URLs in the package are a GitHub Sponsors hyperlink in the toolbar popup, which the user may click to open in a new tab; the failure-report link that appears inside an error message after a failed roll, which opens a form on the project's own website in a new tab only when the user clicks it; and the two onboarding pages that the background worker opens or registers on install and uninstall. None of them loads anything into the extension.

The only browser permission it requests is `storage`, for its own on-device settings, season filters, recent rolls, and 24-hour episode-list cache. It requests no cookies, no browsing history, and no access to any other site. Its only background component is a small service worker that opens the welcome page once on install and registers the uninstall survey link; it cannot read page content. It reads only the series/episode metadata rendered on the page and clicks native play controls on your behalf.

## Privacy policy

Paste-ready text for the Chrome Web Store privacy policy URL field, a hosted `/privacy` page, or a reviewer request. It covers both supported providers.

**Episode Roulette — Privacy Policy**

Last updated: 28 November 2026

Episode Roulette is a browser extension for Chromium-based desktop browsers that adds a **Random Episode** button to TV series pages on Netflix and Prime Video. It does not collect, transmit, or share any personal data on its own, and the little it stores stays on your device. The only thing it can ever send is a problem report that you write and submit yourself.

**What the extension accesses**

On a supported series page, the extension reads the season and episode information the site has already rendered in your browser — season names, episode names, and episode numbers — so it can choose one episode at random. That reading happens locally within the page and is never sent anywhere.

The extension requests access to exactly two hosts, `*://*.netflix.com/*` and `*://www.primevideo.com/*`, plus the `storage` permission, which lets it keep its own small settings and roll history on your device (see "Data stored on your device" below). It has no cookies access, no browsing history, no bookmarks, and no downloads.

**What it does not do**

- **No automatic data collection.** Nothing is sent to us or to any server unless you click a report link and submit the form yourself. The extension has no backend of its own.
- **No account or login.** It never asks for or stores a Netflix or Prime Video credential.
- **No tracking or analytics.** No cookies, beacons, fingerprinting, or advertising identifiers.
- **No watch history leaves your device.** The extension remembers its own last 10 rolls and which episodes it already picked, only in your browser's local extension storage, so it can avoid repeats. It never reads your Netflix or Prime Video viewing history, and it never records what you browse.
- **No third parties.** No third-party code, SDK, analytics, or service is embedded.
- **No selling or sharing of data**, because no data is collected in the first place.

**Problem reports**

When an episode roll fails, the extension shows an error message with a **Report** link. Showing that message sends nothing. The link opens a form on the project website with the failed operation's details pre-selected, and those details are attached only if you press send:

- which platform you were on (Netflix or Prime Video);
- which failure was detected, for example "the season menu never appeared";
- the name of the season that failed, when a season was involved;
- the platform's internal title ID for the series you were watching;
- the extension version.

The form lists exactly what will be sent before you send it, and you can close it without sending anything. Episode lists, episode titles, what you have watched, and your browsing activity are never included.

**Install and uninstall links**

A small background service worker registers two links: a one-time welcome page on install, and an exit survey on uninstall. Both are optional to visit, neither receives data from the extension, and the worker cannot read page content.

**Local, temporary state**

The extension keeps a small amount of data in the browser's local extension storage (`chrome.storage.local`) on your device. It is never synced to your browser account, never sent to us or anyone else, and never shared with Netflix or Prime Video:

- your **no-repeat** setting (on by default);
- for each series you roll, the **seasons you excluded** and **which episodes were already picked** in the current no-repeat cycle;
- your **last 10 rolls**: the platform, series name, season and episode label, and time;
- the **season and episode list** of a series you rolled, kept for 24 hours so a roll after a page refresh doesn't have to scan every season again. At most 20 series are kept.

The **Clear data** button in the toolbar popup erases all of it immediately. Removing the extension erases it too. Your browser's own sync, history, and site data are untouched.

**Why each permission is needed**

| Permission | Purpose |
|---|---|
| `*://*.netflix.com/*` | Show the Random Episode button on Netflix series pages and read the episode list already on the page |
| `*://www.primevideo.com/*` | The same, on Prime Video series pages |
| `storage` | Keep the no-repeat setting, season filters, last 10 rolls, and a 24-hour copy of rolled series' episode lists on your device only |

**Children's privacy**

The extension collects no data from anyone, including children.

**Changes to this policy**

If a future version changes any of the above, this policy will be updated before that version is published.

**Contact**

Questions or issues: https://github.com/prakashsewani/episode-roulette/issues

Because the extension operates entirely on the page you are already viewing and stores nothing, no privacy policy page is strictly required, but this text is provided for transparency and for the store's policy URL field.

## Support

If a roll fails, the in-page error message offers a **Report** link that opens a pre-filled form at <https://episode-roulette.prakashsewani.com/report>. That is the fastest route, because the report arrives with the failing platform and failure class already attached.

Issues and feature requests can also go to the project repository (GitHub link in the developer section).

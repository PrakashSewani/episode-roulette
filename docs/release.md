# Release and Publishing

## Version

`package.json` is the sole canonical product version source. `src/manifest.ts` reads the version at build time and injects it into the emitted `manifest.json`. Safari synchronization derives both native targets' `MARKETING_VERSION` from the same package version.

To release a new version:

1. Update `version` in `package.json`.
2. Commit the change.
3. Tag the commit: `git tag v1.0.0 && git push origin v1.0.0`.

The `Release` GitHub Actions workflow triggers on `v*` tags and publishes to the Chrome Web Store.

### Release ordering

Pushing a `v*` tag publishes live, so everything the release depends on must already be deployed:

1. Deploy the `episode-roulette-website` worker first and confirm the routes the release uses respond with `200`.
2. Bump `version` in `package.json`, commit, and push `main`.
3. Run the full gate: `npx tsc --noEmit`, `npm test`, `npm run build`, `npm run assert:webextension`.
4. Tag and push the tag.

The onboarding hooks in `src/background.ts` open `https://episode-roulette.prakashsewani.com/thanks` on install and register `https://episode-roulette.prakashsewani.com/uninstalled` for uninstall. Both routes must be live before the tag is pushed, or new users land on an error page.

The failure-report snackbar opens `https://episode-roulette.prakashsewani.com/report`, and that page posts to `/api/submit`. Both must be live and accepting the extended error payload before the tag is pushed, or every report link in the shipped build dead-ends.

```bash
# Website first, from the episode-roulette-website repository
npm run deploy

# Verify the routes the release depends on
curl -s -o /dev/null -w '%{http_code}\n' 'https://episode-roulette.prakashsewani.com/report?code=discovery&provider=netflix'
```

### Credentials before tagging

Publishing uses the Chrome Web Store API v2. With a service account key (`CHROME_SERVICE_ACCOUNT_KEY`) nothing expires, so no pre-tag renewal is needed. Before the first release after setup, or after changing any secret, run the `Release` workflow manually with **check_only** ticked: it authenticates and fetches the item status without uploading or publishing.

Verification evidence (2026-11-28): the service account `cws-publisher@episode-roulette.iam.gserviceaccount.com` was created in Google Cloud project `episode-roulette` with no roles and linked in the Developer Dashboard. `CHROME_SERVICE_ACCOUNT_KEY` and `CHROME_PUBLISHER_ID` were added as repository secrets, next to `CHROME_EXTENSION_ID` and the legacy OAuth secrets. A manual `Release` run with `check_only=true` on branch `claude/cws-api-v2-63acc8` (run `46171303070`) succeeded. It ran `node scripts/publish-chrome.mjs --check`, logged `Obtained access token (service-account)`, and returned item status `publishedItemRevisionStatus.state: "PUBLISHED"`, `crxVersion: "1.6.0"`, `deployPercentage: 100`. No upload or publish has been made through API v2 yet. Keep the legacy OAuth secrets until the first real v2 publish succeeds.

If the service account is not set up yet, the script falls back to the legacy OAuth refresh token. That token comes from a consent screen in **Testing** and expires roughly seven days after it is issued, so regenerate it per the legacy OAuth section below when `gh secret list` shows it is older than about a week.

---

## Chrome Web Store Publishing

`scripts/publish-chrome.mjs` uses only the Chrome Web Store API v2 (`https://chromewebstore.googleapis.com`). The v1.1 API (`www.googleapis.com/chromewebstore/v1.1`) was supported only until 15 October 2026 and is no longer used. Reference: <https://developer.chrome.com/docs/webstore/using-api> and <https://developer.chrome.com/docs/webstore/service-accounts>.

### Required Repository Secrets

Add these in **Settings → Secrets and variables → Actions → Repository secrets**:

| Secret | Required | Description |
|--------|----------|-------------|
| `CHROME_PUBLISHER_ID` | yes | Publisher ID from the Developer Dashboard, **Publisher → Settings** |
| `CHROME_EXTENSION_ID` | yes | The 32-character item ID (the item's **Package** tab, or the dashboard URL) |
| `CHROME_SERVICE_ACCOUNT_KEY` | preferred | The full contents of a Google Cloud service account JSON key whose email is linked in the Developer Dashboard |
| `CHROME_CLIENT_ID`, `CHROME_CLIENT_SECRET`, `CHROME_REFRESH_TOKEN` | legacy fallback | OAuth user credentials; used only when `CHROME_SERVICE_ACCOUNT_KEY` is unset |

When `CHROME_SERVICE_ACCOUNT_KEY` is set, the script ignores the three legacy secrets. Once a service-account release has succeeded, the legacy secrets can be deleted.

Treat the service account key, `CHROME_CLIENT_SECRET`, and `CHROME_REFRESH_TOKEN` as secrets. Set them through the GitHub repository settings UI, or with `gh secret set NAME`, which prompts for the value. For the key file, use `gh secret set CHROME_SERVICE_ACCOUNT_KEY < path/to/key.json` so the value never appears on a command line, then delete the downloaded file.

### How to Obtain Each Secret

#### 1. `CHROME_EXTENSION_ID`

The API cannot create items, so the first version must be uploaded manually in the Developer Dashboard (`https://chrome.google.com/webstore/devconsole/`) with the Store listing and Privacy tabs filled in. The item ID appears on the item's **Package** tab and in the dashboard URL (`.../edit/<extension-id>`).

#### 2. `CHROME_PUBLISHER_ID`

In the Developer Dashboard, switch to the publisher that owns the item if the account has several, then open **Publisher → Settings** and copy the publisher ID.

#### 3. `CHROME_SERVICE_ACCOUNT_KEY` (preferred)

1. In the [Google Cloud Console](https://console.cloud.google.com/), select the project to use. The existing project that already has the Chrome Web Store API enabled is fine. Confirm the project selector shows it.
2. Under **APIs & Services → Library**, confirm the **Chrome Web Store API** is enabled.
3. Open **IAM & Admin → Service accounts** (`https://console.cloud.google.com/iam-admin/serviceaccounts`) and click **Create service account**. Give it a name such as `cws-publisher`. Grant no project roles; none are needed.
4. Open the new service account, go to **Keys → Add key → Create new key**, choose **JSON**, and download it.
5. Copy the service account's email (`...@<project>.iam.gserviceaccount.com`).
6. In the Chrome Web Store Developer Dashboard, open the **Account** section and add that email as the service account. Only one service account can be linked per publisher.
7. Store the key file's full JSON as the `CHROME_SERVICE_ACCOUNT_KEY` secret, then delete the local file.

The script signs a short-lived RS256 JWT with the key and exchanges it at `https://oauth2.googleapis.com/token` (JWT bearer grant, scope `https://www.googleapis.com/auth/chromewebstore`). It uses only `node:crypto`, with no extra dependency.

Google also requires 2-step verification on the Google account that owns the publisher in order to publish or update items.

#### 4. Legacy OAuth credentials (`CHROME_CLIENT_ID`, `CHROME_CLIENT_SECRET`, `CHROME_REFRESH_TOKEN`)

API v2 accepts the same `chromewebstore` scope, so the existing OAuth client and refresh token keep working as a fallback. To create them again:

1. In the Google Cloud Console project with the Chrome Web Store API enabled, configure **APIs & Services → OAuth consent screen** (**External**, with the item owner's Google account under **Test users**).
2. Under **APIs & Services → Credentials**, create an **OAuth client ID** of type **Web application** with `https://developers.google.com/oauthplayground` as an **Authorized redirect URI**, and copy the Client ID and Client Secret.
3. In the [OAuth 2.0 Playground](https://developers.google.com/oauthplayground/), open the gear icon, tick **Use your own OAuth credentials**, set **Access type** to **Offline**, and enter the client ID and secret.
4. In **Step 1**, under **Input your own scopes**, enter exactly `https://www.googleapis.com/auth/chromewebstore`. Do not pick an API from the list; a near-miss scope fails with "your input OAuth2 scope name is invalid".
5. Click **Authorize APIs** with the item owner's account (an "unverified app" warning is expected), then in **Step 2** click **Exchange authorization code for tokens** and copy the **Refresh token**.

Testing-mode caveat: a consent screen in **Testing** issues refresh tokens that expire after roughly seven days, which shows up as `Token exchange failed with HTTP 400: invalid_grant`. This is why the service account is preferred.

### Release Workflow

The `Release` workflow (`.github/workflows/release.yml`) runs on `v*` tag pushes and manual dispatch:

1. Checks out the repository.
2. Installs dependencies with `npm ci`.
3. Runs tests (`npm test`).
4. Builds the universal WebExtension (`npm run build`).
5. Asserts the package (`npm run assert:webextension`).
6. Publishes to Chrome Web Store (`npm run publish:chrome`). A manual run with **check_only** ticked runs `npm run publish:chrome -- --check` instead. A manual run with **cancel_pending** ticked adds `--cancel-pending`, which cancels a submission still in review before uploading. Cancelling discards that pending review; the previously published version stays live.

The `publish-chrome.mjs` script (requests are built in `scripts/lib/chrome-web-store.mjs`):

- Validates `CHROME_PUBLISHER_ID`, `CHROME_EXTENSION_ID`, and one complete credential set, naming anything missing.
- Zips `dist/webextension/` into `dist/episode-roulette-v<version>.zip`. This needs the `zip` command, which the Ubuntu runner has.
- Obtains an access token: the JWT bearer grant for a service account, otherwise the refresh-token grant.
- Uploads with `POST https://chromewebstore.googleapis.com/upload/v2/publishers/{publisherId}/items/{itemId}:upload`, with the zip as the body. If `uploadState` is `IN_PROGRESS`, it polls `GET .../v2/publishers/{publisherId}/items/{itemId}:fetchStatus` every 5 s, for up to 5 minutes, until `lastAsyncUploadState` is `SUCCEEDED`. Any other state fails the run, and so does an uploaded `crxVersion` that differs from `package.json`.
- Publishes with `POST .../v2/publishers/{publisherId}/items/{itemId}:publish` and body `{"publishType":"DEFAULT_PUBLISH"}`. This submits the version for review, and the store publishes it automatically once approved. A returned item state of `REJECTED` or `CANCELLED` fails the run; warnings are printed.
- On any HTTP error, prints the Google error status and message plus a hint. For example, 403 means the service account is not linked in the dashboard, and 404 means the publisher or item ID is wrong.

The item keeps its existing visibility, because the API cannot change visibility. If visibility was changed in the dashboard, publish once manually there before the API can publish again.

The publish step submits the new version for store review. Watch the workflow run, then confirm the version in the developer dashboard.

### Script Modes

| Command | Effect |
|---|---|
| `npm run publish:chrome` | Zip, upload, and submit with `DEFAULT_PUBLISH` |
| `npm run publish:chrome -- --dry-run` | Build and print every request with secrets and zip bytes redacted; sends nothing. Works without secrets by using placeholders |
| `npm run publish:chrome -- --check` | Authenticate and print `fetchStatus` only; no upload or publish |
| `npm run publish:chrome -- --cancel-pending` | If a submission is `PENDING_REVIEW`, cancel it with `:cancelSubmission` (POST, empty body), then upload and publish this build. The store refuses uploads while an item is in review (`FAILED_PRECONDITION` / `NOT_UPDATEABLE`), so use this to replace a pending build |
| `npm run publish:chrome -- --staged` | Submit with `STAGED_PUBLISH`: after approval, the version waits in the dashboard to be published by hand |

### Manual Publish

You can also publish locally with the environment variables set and `zip` on the `PATH`. Load the key from its file rather than typing it:

```bash
export CHROME_PUBLISHER_ID=... CHROME_EXTENSION_ID=...
export CHROME_SERVICE_ACCOUNT_KEY="$(cat path/to/key.json)"
npm run build && npm run publish:chrome -- --check && npm run publish:chrome
```

---

## Safari Publishing

Safari extension publishing requires an Apple Developer Program membership and is not automated in CI. The unsigned Safari wrapper build (`npm run safari:build`) produces a local Xcode project that must be opened, signed with your development team, archived, and submitted to the App Store via Xcode or `xcrun altool`.

**Safari publishing is deferred by user decision (2026-08-16)** until enough requests or donations justify its cost. Do not run Safari release gates for the current Chrome Web Store release. When Safari scope re-opens, follow `docs/safari.md` for the Safari packaging and signing workflow.

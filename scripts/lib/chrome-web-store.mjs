// Chrome Web Store API v2 request construction and response interpretation.
//
// Reference: https://developer.chrome.com/docs/webstore/using-api
//            https://developer.chrome.com/docs/webstore/service-accounts
//
// Everything in this module is side-effect free except `runPublish`, which
// takes its network (`fetch`) and timer (`sleep`) dependencies as arguments so
// tests and `--dry-run` never reach Google.

import { createSign } from 'node:crypto'

export const API_ORIGIN = 'https://chromewebstore.googleapis.com'
export const TOKEN_URL = 'https://oauth2.googleapis.com/token'
export const SCOPE = 'https://www.googleapis.com/auth/chromewebstore'
export const JWT_BEARER_GRANT = 'urn:ietf:params:oauth:grant-type:jwt-bearer'

export const PUBLISH_TYPES = ['DEFAULT_PUBLISH', 'STAGED_PUBLISH']

/** Item states after publish that mean the submission did not go through. */
const FAILED_ITEM_STATES = new Set(['REJECTED', 'CANCELLED'])

// ---------------------------------------------------------------------------
// CLI and configuration
// ---------------------------------------------------------------------------

export function parseArgs(argv) {
  const options = { dryRun: false, checkOnly: false, cancelPending: false, publishType: 'DEFAULT_PUBLISH' }
  for (const arg of argv) {
    if (arg === '--dry-run') options.dryRun = true
    else if (arg === '--check') options.checkOnly = true
    else if (arg === '--staged') options.publishType = 'STAGED_PUBLISH'
    else if (arg === '--cancel-pending') options.cancelPending = true
    else if (arg === '--help' || arg === '-h') options.help = true
    else throw new Error(`Unknown argument: ${arg}`)
  }
  return options
}

export const USAGE = `Usage: node scripts/publish-chrome.mjs [--dry-run] [--check] [--staged] [--cancel-pending]

  (no flags)  Zip dist/webextension, upload it, and submit it for review (DEFAULT_PUBLISH).
  --dry-run   Build and print every request without sending anything. Secrets are optional.
  --check     Authenticate and fetch the item's status only (read-only; no upload or publish).
  --staged    Submit with STAGED_PUBLISH: after approval, publish manually from the dashboard.
  --cancel-pending  If a submission is PENDING_REVIEW, cancel it (cancelSubmission) before uploading.

Environment (see docs/release.md):
  CHROME_PUBLISHER_ID         Publisher ID (Developer Dashboard > Publisher > Settings)
  CHROME_EXTENSION_ID         32-character item ID
  CHROME_SERVICE_ACCOUNT_KEY  Service account JSON key contents (preferred)
  or, legacy OAuth user flow:
  CHROME_CLIENT_ID, CHROME_CLIENT_SECRET, CHROME_REFRESH_TOKEN`

/**
 * Resolve credentials from the environment. A service account key wins; the
 * OAuth refresh-token flow is kept as a fallback because API v2 accepts the
 * same `chromewebstore` scope that v1.1 tokens carry.
 */
export function readConfig(env) {
  const missing = []
  const publisherId = env.CHROME_PUBLISHER_ID?.trim()
  const itemId = env.CHROME_EXTENSION_ID?.trim()
  if (!publisherId) missing.push('CHROME_PUBLISHER_ID')
  if (!itemId) missing.push('CHROME_EXTENSION_ID')

  let auth
  if (env.CHROME_SERVICE_ACCOUNT_KEY?.trim()) {
    auth = { kind: 'service-account', key: parseServiceAccountKey(env.CHROME_SERVICE_ACCOUNT_KEY) }
  } else if (env.CHROME_CLIENT_ID || env.CHROME_CLIENT_SECRET || env.CHROME_REFRESH_TOKEN) {
    for (const name of ['CHROME_CLIENT_ID', 'CHROME_CLIENT_SECRET', 'CHROME_REFRESH_TOKEN']) {
      if (!env[name]) missing.push(name)
    }
    auth = {
      kind: 'refresh-token',
      clientId: env.CHROME_CLIENT_ID,
      clientSecret: env.CHROME_CLIENT_SECRET,
      refreshToken: env.CHROME_REFRESH_TOKEN,
    }
  } else {
    missing.push('CHROME_SERVICE_ACCOUNT_KEY (or CHROME_CLIENT_ID + CHROME_CLIENT_SECRET + CHROME_REFRESH_TOKEN)')
  }

  if (itemId && !/^[a-p]{32}$/.test(itemId)) {
    throw new Error(`CHROME_EXTENSION_ID must be a 32-character item ID (letters a-p); got ${itemId.length} characters.`)
  }

  return { publisherId, itemId, auth, missing }
}

export function parseServiceAccountKey(raw) {
  let key
  try {
    key = JSON.parse(raw)
  } catch {
    throw new Error('CHROME_SERVICE_ACCOUNT_KEY is not valid JSON. Paste the whole downloaded key file as the secret value.')
  }
  if (key.type !== 'service_account' || !key.client_email || !key.private_key) {
    throw new Error('CHROME_SERVICE_ACCOUNT_KEY must be a service account JSON key with "type": "service_account", "client_email", and "private_key".')
  }
  return key
}

// ---------------------------------------------------------------------------
// Authentication requests
// ---------------------------------------------------------------------------

function base64url(input) {
  return Buffer.from(input).toString('base64url')
}

/** Signed RS256 JWT assertion for the OAuth 2.0 JWT bearer grant. */
export function buildServiceAccountAssertion(key, nowSeconds) {
  const header = { alg: 'RS256', typ: 'JWT', ...(key.private_key_id ? { kid: key.private_key_id } : {}) }
  const claims = {
    iss: key.client_email,
    scope: SCOPE,
    aud: key.token_uri || TOKEN_URL,
    iat: nowSeconds,
    exp: nowSeconds + 3600,
  }
  const unsigned = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claims))}`
  const signature = createSign('RSA-SHA256').update(unsigned).sign(key.private_key, 'base64url')
  return `${unsigned}.${signature}`
}

export function buildTokenRequest(auth, nowSeconds) {
  const params =
    auth.kind === 'service-account'
      ? { grant_type: JWT_BEARER_GRANT, assertion: buildServiceAccountAssertion(auth.key, nowSeconds) }
      : {
          client_id: auth.clientId,
          client_secret: auth.clientSecret,
          refresh_token: auth.refreshToken,
          grant_type: 'refresh_token',
        }
  const url = auth.kind === 'service-account' ? auth.key.token_uri || TOKEN_URL : TOKEN_URL
  return {
    url,
    init: {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params).toString(),
    },
  }
}

// ---------------------------------------------------------------------------
// Chrome Web Store API v2 requests
// ---------------------------------------------------------------------------

export function itemName(publisherId, itemId) {
  return `publishers/${encodeURIComponent(publisherId)}/items/${encodeURIComponent(itemId)}`
}

export function buildUploadRequest({ publisherId, itemId, token, zip }) {
  return {
    url: `${API_ORIGIN}/upload/v2/${itemName(publisherId, itemId)}:upload`,
    init: {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/zip' },
      body: zip,
    },
  }
}

export function buildPublishRequest({ publisherId, itemId, token, publishType = 'DEFAULT_PUBLISH' }) {
  if (!PUBLISH_TYPES.includes(publishType)) {
    throw new Error(`Unsupported publishType ${publishType}; expected one of ${PUBLISH_TYPES.join(', ')}`)
  }
  return {
    url: `${API_ORIGIN}/v2/${itemName(publisherId, itemId)}:publish`,
    init: {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ publishType }),
    },
  }
}

export function buildFetchStatusRequest({ publisherId, itemId, token }) {
  return {
    url: `${API_ORIGIN}/v2/${itemName(publisherId, itemId)}:fetchStatus`,
    init: { method: 'GET', headers: { Authorization: `Bearer ${token}` } },
  }
}

/** POST {item}:cancelSubmission with an empty body (Chrome Web Store API v2). */
export function buildCancelSubmissionRequest({ publisherId, itemId, token }) {
  return {
    url: `${API_ORIGIN}/v2/${itemName(publisherId, itemId)}:cancelSubmission`,
    init: { method: 'POST', headers: { Authorization: `Bearer ${token}` } },
  }
}

/** True when the item has a submission waiting for review. */
export function hasPendingSubmission(status) {
  return status?.submittedItemRevisionStatus?.state === 'PENDING_REVIEW'
}

/** Copy of a request that is safe to print: secrets and binary bodies are replaced. */
export function redactRequest({ url, init }) {
  const headers = { ...init.headers }
  if (headers.Authorization) headers.Authorization = 'Bearer <redacted>'
  let body = init.body
  if (ArrayBuffer.isView(body)) {
    body = `<${body.byteLength} bytes of application/zip>`
  } else if (typeof body === 'string' && headers['Content-Type'] === 'application/x-www-form-urlencoded') {
    const params = new URLSearchParams(body)
    for (const name of ['assertion', 'client_secret', 'refresh_token']) {
      if (params.has(name)) params.set(name, '<redacted>')
    }
    body = params.toString()
  }
  return { method: init.method, url, headers, ...(body === undefined ? {} : { body }) }
}

// ---------------------------------------------------------------------------
// Response interpretation
// ---------------------------------------------------------------------------

/** Turn a non-2xx Google API response into a readable message. */
export function describeHttpError(step, status, text) {
  let detail = text
  try {
    const parsed = JSON.parse(text)
    const error = parsed.error
    if (error && typeof error === 'object') {
      detail = [error.status, error.message].filter(Boolean).join(': ')
      if (Array.isArray(error.details) && error.details.length > 0) {
        detail += `\n  details: ${JSON.stringify(error.details)}`
      }
    } else if (parsed.error_description || typeof parsed.error === 'string') {
      // OAuth token endpoint shape: { error, error_description }
      detail = [parsed.error, parsed.error_description].filter(Boolean).join(': ')
    }
  } catch {
    // Not JSON; keep the raw text.
  }
  return `${step} failed with HTTP ${status}: ${detail}${hintFor(step, status, detail)}`
}

function hintFor(step, status, detail) {
  if (step === 'Token exchange' && /invalid_grant/.test(detail)) {
    return '\n  hint: the refresh token or service account key was rejected. Testing-mode refresh tokens expire after ~7 days; prefer CHROME_SERVICE_ACCOUNT_KEY (docs/release.md).'
  }
  if (status === 401) return '\n  hint: the access token was rejected; check the credential and the chromewebstore scope.'
  if (status === 403) {
    return '\n  hint: the caller lacks access. For a service account, add its email under Account in the Chrome Web Store Developer Dashboard, and check that the Chrome Web Store API is enabled in its Google Cloud project.'
  }
  if (status === 404) return '\n  hint: check CHROME_PUBLISHER_ID (Publisher > Settings) and CHROME_EXTENSION_ID.'
  return ''
}

/**
 * Classify an upload or fetchStatus response.
 * @returns {'succeeded' | 'in-progress' | 'failed'}
 */
export function classifyUploadState(state) {
  if (state === 'SUCCEEDED') return 'succeeded'
  if (state === 'IN_PROGRESS') return 'in-progress'
  return 'failed'
}

export function checkPublishResponse(data) {
  const warnings = data.warningInfo?.warnings ?? []
  if (FAILED_ITEM_STATES.has(data.state)) {
    throw new Error(`Publish returned item state ${data.state}${warnings.length ? `: ${JSON.stringify(warnings)}` : ''}`)
  }
  return { state: data.state, warnings }
}

// ---------------------------------------------------------------------------
// Orchestration
// ---------------------------------------------------------------------------

async function send(fetchImpl, step, request) {
  const response = await fetchImpl(request.url, request.init)
  const text = await response.text()
  if (!response.ok) throw new Error(describeHttpError(step, response.status, text))
  try {
    return text ? JSON.parse(text) : {}
  } catch {
    throw new Error(`${step} returned a non-JSON body: ${text.slice(0, 500)}`)
  }
}

/**
 * Upload and publish. `zip` is the package bytes; `expectedVersion` is the
 * package.json version the uploaded manifest must report.
 */
export async function runPublish({
  config,
  zip,
  expectedVersion,
  publishType = 'DEFAULT_PUBLISH',
  checkOnly = false,
  cancelPending = false,
  fetchImpl = fetch,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = () => Math.floor(Date.now() / 1000),
  log = console.log,
  pollIntervalMs = 5000,
  pollAttempts = 60,
}) {
  const { publisherId, itemId, auth } = config

  const tokenData = await send(fetchImpl, 'Token exchange', buildTokenRequest(auth, now()))
  if (!tokenData.access_token) throw new Error('Token exchange returned no access_token.')
  const token = tokenData.access_token
  log(`Obtained access token (${auth.kind})`)

  const ids = { publisherId, itemId, token }

  if (checkOnly) {
    const status = await send(fetchImpl, 'Fetch status', buildFetchStatusRequest(ids))
    log('Item status:', JSON.stringify(status, null, 2))
    return { status }
  }

  if (cancelPending) {
    const status = await send(fetchImpl, 'Fetch status', buildFetchStatusRequest(ids))
    if (hasPendingSubmission(status)) {
      const pendingVersion = status.submittedItemRevisionStatus?.distributionChannels?.[0]?.crxVersion
      log(`Cancelling pending submission${pendingVersion ? ` (v${pendingVersion})` : ''}`)
      await send(fetchImpl, 'Cancel submission', buildCancelSubmissionRequest(ids))
      log('Pending submission cancelled')
    } else {
      log('No pending submission to cancel')
    }
  }

  const upload = await send(fetchImpl, 'Upload', buildUploadRequest({ ...ids, zip }))
  log('Upload response:', JSON.stringify(upload))

  let uploadState = upload.uploadState
  let crxVersion = upload.crxVersion
  for (let attempt = 0; classifyUploadState(uploadState) === 'in-progress'; attempt += 1) {
    if (attempt >= pollAttempts) {
      throw new Error(`Upload still IN_PROGRESS after ${pollAttempts} status checks; check the Developer Dashboard.`)
    }
    await sleep(pollIntervalMs)
    const status = await send(fetchImpl, 'Fetch status', buildFetchStatusRequest(ids))
    uploadState = status.lastAsyncUploadState
    crxVersion = status.submittedItemRevisionStatus?.distributionChannels?.[0]?.crxVersion ?? crxVersion
    log(`Upload status: ${uploadState}`)
  }
  if (classifyUploadState(uploadState) === 'failed') {
    throw new Error(`Upload finished with uploadState ${uploadState}. Common causes: the manifest version was not increased, or the package failed validation. Response: ${JSON.stringify(upload)}`)
  }
  if (expectedVersion && crxVersion && crxVersion !== expectedVersion) {
    throw new Error(`Uploaded package reports version ${crxVersion}, expected ${expectedVersion}.`)
  }
  log('Package uploaded')

  const published = await send(fetchImpl, 'Publish', buildPublishRequest({ ...ids, publishType }))
  log('Publish response:', JSON.stringify(published))
  const result = checkPublishResponse(published)
  for (const warning of result.warnings) log(`Publish warning: ${warning.reason}: ${warning.description}`)
  log(`Submitted with ${publishType}; item state ${result.state}`)
  return { upload, published }
}

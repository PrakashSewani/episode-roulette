import { createVerify, generateKeyPairSync } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import {
  JWT_BEARER_GRANT,
  SCOPE,
  buildCancelSubmissionRequest,
  buildFetchStatusRequest,
  buildPublishRequest,
  buildServiceAccountAssertion,
  buildTokenRequest,
  buildUploadRequest,
  checkPublishResponse,
  describeHttpError,
  parseArgs,
  readConfig,
  redactRequest,
  runPublish,
} from '../../scripts/lib/chrome-web-store.mjs'

const ITEM = 'abcdefghijklmnopabcdefghijklmnop'
const PUBLISHER = 'publisher-123'
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const serviceAccountKey = {
  type: 'service_account',
  client_email: 'cws-publisher@example-project.iam.gserviceaccount.com',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  private_key_id: 'key-1',
  token_uri: 'https://oauth2.googleapis.com/token',
}
const saEnv = {
  CHROME_PUBLISHER_ID: PUBLISHER,
  CHROME_EXTENSION_ID: ITEM,
  CHROME_SERVICE_ACCOUNT_KEY: JSON.stringify(serviceAccountKey),
}

function decodeSegment(segment) {
  return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'))
}

describe('parseArgs', () => {
  it('defaults to a full DEFAULT_PUBLISH run', () => {
    expect(parseArgs([])).toEqual({ dryRun: false, checkOnly: false, cancelPending: false, publishType: 'DEFAULT_PUBLISH' })
  })

  it('accepts --dry-run, --check, and --staged', () => {
    expect(parseArgs(['--dry-run', '--check', '--staged'])).toEqual({
      dryRun: true,
      checkOnly: true,
      cancelPending: false,
      publishType: 'STAGED_PUBLISH',
    })
    expect(parseArgs(['--cancel-pending']).cancelPending).toBe(true)
  })

  it('rejects unknown flags', () => {
    expect(() => parseArgs(['--publish-now'])).toThrow('Unknown argument: --publish-now')
  })
})

describe('readConfig', () => {
  it('prefers the service account key', () => {
    const config = readConfig({ ...saEnv, CHROME_REFRESH_TOKEN: 'ignored' })
    expect(config.missing).toEqual([])
    expect(config.auth.kind).toBe('service-account')
    expect(config.auth.key.client_email).toBe(serviceAccountKey.client_email)
  })

  it('falls back to the OAuth refresh-token flow and names missing parts', () => {
    const config = readConfig({ CHROME_EXTENSION_ID: ITEM, CHROME_CLIENT_ID: 'id' })
    expect(config.auth.kind).toBe('refresh-token')
    expect(config.missing).toEqual(['CHROME_PUBLISHER_ID', 'CHROME_CLIENT_SECRET', 'CHROME_REFRESH_TOKEN'])
  })

  it('reports every missing variable when nothing is set', () => {
    const config = readConfig({})
    expect(config.auth).toBeUndefined()
    expect(config.missing).toHaveLength(3)
    expect(config.missing[2]).toContain('CHROME_SERVICE_ACCOUNT_KEY')
  })

  it('rejects malformed keys and item IDs with a clear message', () => {
    expect(() => readConfig({ ...saEnv, CHROME_SERVICE_ACCOUNT_KEY: '{nope' })).toThrow('not valid JSON')
    expect(() => readConfig({ ...saEnv, CHROME_SERVICE_ACCOUNT_KEY: '{"type":"authorized_user"}' })).toThrow(
      '"type": "service_account"',
    )
    expect(() => readConfig({ ...saEnv, CHROME_EXTENSION_ID: 'short' })).toThrow('32-character item ID')
  })
})

describe('service account token request', () => {
  it('signs an RS256 JWT bearer assertion for the chromewebstore scope', () => {
    const assertion = buildServiceAccountAssertion(serviceAccountKey, 1_000)
    const [header, claims, signature] = assertion.split('.')
    expect(decodeSegment(header)).toEqual({ alg: 'RS256', typ: 'JWT', kid: 'key-1' })
    expect(decodeSegment(claims)).toEqual({
      iss: serviceAccountKey.client_email,
      scope: SCOPE,
      aud: 'https://oauth2.googleapis.com/token',
      iat: 1_000,
      exp: 4_600,
    })
    const valid = createVerify('RSA-SHA256').update(`${header}.${claims}`).verify(publicKey, signature, 'base64url')
    expect(valid).toBe(true)
  })

  it('posts the assertion with the JWT bearer grant type', () => {
    const request = buildTokenRequest(readConfig(saEnv).auth, 1_000)
    expect(request.url).toBe('https://oauth2.googleapis.com/token')
    expect(request.init.method).toBe('POST')
    expect(request.init.headers).toEqual({ 'Content-Type': 'application/x-www-form-urlencoded' })
    const body = new URLSearchParams(request.init.body)
    expect(body.get('grant_type')).toBe(JWT_BEARER_GRANT)
    expect(body.get('assertion')?.split('.')).toHaveLength(3)
  })

  it('builds the legacy refresh-token exchange', () => {
    const request = buildTokenRequest({ kind: 'refresh-token', clientId: 'c', clientSecret: 's', refreshToken: 'r' }, 0)
    expect(Object.fromEntries(new URLSearchParams(request.init.body))).toEqual({
      client_id: 'c',
      client_secret: 's',
      refresh_token: 'r',
      grant_type: 'refresh_token',
    })
  })
})

describe('API v2 requests', () => {
  const ids = { publisherId: PUBLISHER, itemId: ITEM, token: 'tok' }

  it('uploads the zip with POST to the v2 media upload URL', () => {
    const zip = Buffer.from('PK\u0003\u0004')
    const request = buildUploadRequest({ ...ids, zip })
    expect(request.url).toBe(
      `https://chromewebstore.googleapis.com/upload/v2/publishers/${PUBLISHER}/items/${ITEM}:upload`,
    )
    expect(request.init).toEqual({
      method: 'POST',
      headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/zip' },
      body: zip,
    })
  })

  it('publishes with a JSON publishType body', () => {
    const request = buildPublishRequest(ids)
    expect(request.url).toBe(`https://chromewebstore.googleapis.com/v2/publishers/${PUBLISHER}/items/${ITEM}:publish`)
    expect(request.init.method).toBe('POST')
    expect(request.init.headers['Content-Type']).toBe('application/json')
    expect(JSON.parse(request.init.body)).toEqual({ publishType: 'DEFAULT_PUBLISH' })
    expect(JSON.parse(buildPublishRequest({ ...ids, publishType: 'STAGED_PUBLISH' }).init.body)).toEqual({
      publishType: 'STAGED_PUBLISH',
    })
    expect(() => buildPublishRequest({ ...ids, publishType: 'default' })).toThrow('Unsupported publishType')
  })

  it('fetches status with GET', () => {
    const request = buildFetchStatusRequest(ids)
    expect(request.url).toBe(
      `https://chromewebstore.googleapis.com/v2/publishers/${PUBLISHER}/items/${ITEM}:fetchStatus`,
    )
    expect(request.init).toEqual({ method: 'GET', headers: { Authorization: 'Bearer tok' } })
  })

  it('never uses the retired v1.1 API', () => {
    const urls = [buildUploadRequest({ ...ids, zip: Buffer.alloc(0) }), buildPublishRequest(ids), buildFetchStatusRequest(ids)]
      .map((request) => request.url)
    for (const url of urls) expect(url).not.toContain('v1.1')
  })

  it('path-encodes identifiers', () => {
    expect(buildFetchStatusRequest({ ...ids, publisherId: 'a/b' }).url).toContain('/publishers/a%2Fb/items/')
  })
})

describe('redactRequest', () => {
  it('hides the bearer token, the zip bytes, and token-exchange secrets', () => {
    const upload = redactRequest(buildUploadRequest({ publisherId: PUBLISHER, itemId: ITEM, token: 'secret', zip: Buffer.alloc(42) }))
    expect(upload.headers.Authorization).toBe('Bearer <redacted>')
    expect(upload.body).toBe('<42 bytes of application/zip>')

    const token = redactRequest(buildTokenRequest(readConfig(saEnv).auth, 0))
    expect(token.body).toContain('assertion=%3Credacted%3E')
    expect(JSON.stringify(token)).not.toContain('BEGIN')

    const legacy = redactRequest(buildTokenRequest({ kind: 'refresh-token', clientId: 'c', clientSecret: 's3', refreshToken: 'r3' }, 0))
    expect(legacy.body).not.toMatch(/s3|r3/)
  })
})

describe('response interpretation', () => {
  it('formats Google API errors with status, message, and a hint', () => {
    const message = describeHttpError(
      'Publish',
      403,
      JSON.stringify({ error: { code: 403, status: 'PERMISSION_DENIED', message: 'The caller does not have permission' } }),
    )
    expect(message).toContain('Publish failed with HTTP 403: PERMISSION_DENIED: The caller does not have permission')
    expect(message).toContain('Developer Dashboard')
  })

  it('formats OAuth token errors', () => {
    const message = describeHttpError('Token exchange', 400, JSON.stringify({ error: 'invalid_grant', error_description: 'Bad Request' }))
    expect(message).toContain('invalid_grant: Bad Request')
    expect(message).toContain('CHROME_SERVICE_ACCOUNT_KEY')
  })

  it('rejects REJECTED and CANCELLED publish states', () => {
    expect(checkPublishResponse({ state: 'PENDING_REVIEW' })).toEqual({ state: 'PENDING_REVIEW', warnings: [] })
    expect(() => checkPublishResponse({ state: 'REJECTED' })).toThrow('REJECTED')
  })
})

describe('runPublish', () => {
  function fakeFetch(responses) {
    const calls = []
    const fetchImpl = vi.fn(async (url, init) => {
      calls.push({ url, init })
      const [status, body] = responses.shift()
      return { ok: status < 400, status, text: async () => JSON.stringify(body) }
    })
    return { fetchImpl, calls }
  }
  const base = {
    config: readConfig(saEnv),
    zip: Buffer.from('zip'),
    expectedVersion: '1.7.0',
    sleep: async () => {},
    now: () => 0,
    log: () => {},
  }

  it('exchanges a token, uploads, then publishes', async () => {
    const { fetchImpl, calls } = fakeFetch([
      [200, { access_token: 'at' }],
      [200, { uploadState: 'SUCCEEDED', crxVersion: '1.7.0', itemId: ITEM }],
      [200, { state: 'PENDING_REVIEW', itemId: ITEM }],
    ])
    await runPublish({ ...base, fetchImpl })
    expect(calls.map((call) => call.url)).toEqual([
      'https://oauth2.googleapis.com/token',
      expect.stringMatching(/\/upload\/v2\/.*:upload$/),
      expect.stringMatching(/\/v2\/.*:publish$/),
    ])
    expect(calls[1].init.headers.Authorization).toBe('Bearer at')
  })

  it('with cancelPending, cancels a PENDING_REVIEW submission before uploading', async () => {
    const { fetchImpl, calls } = fakeFetch([
      [200, { access_token: 'at' }],
      [200, { submittedItemRevisionStatus: { state: 'PENDING_REVIEW', distributionChannels: [{ crxVersion: '1.6.9' }] } }],
      [200, {}],
      [200, { uploadState: 'SUCCEEDED', crxVersion: '1.7.0', itemId: ITEM }],
      [200, { state: 'PENDING_REVIEW', itemId: ITEM }],
    ])
    await runPublish({ ...base, fetchImpl, cancelPending: true })
    expect(calls.map((call) => call.url)).toEqual([
      'https://oauth2.googleapis.com/token',
      expect.stringMatching(/\/v2\/publishers\/.*:fetchStatus$/),
      `https://chromewebstore.googleapis.com/v2/publishers/${PUBLISHER}/items/${ITEM}:cancelSubmission`,
      expect.stringMatching(/\/upload\/v2\/.*:upload$/),
      expect.stringMatching(/\/v2\/.*:publish$/),
    ])
    expect(calls[2].init.method).toBe('POST')
    expect(calls[2].init.body).toBeUndefined()
  })

  it('with cancelPending, skips cancelling when nothing is pending', async () => {
    const { fetchImpl, calls } = fakeFetch([
      [200, { access_token: 'at' }],
      [200, { publishedItemRevisionStatus: { state: 'PUBLISHED' } }],
      [200, { uploadState: 'SUCCEEDED', crxVersion: '1.7.0', itemId: ITEM }],
      [200, { state: 'PENDING_REVIEW', itemId: ITEM }],
    ])
    await runPublish({ ...base, fetchImpl, cancelPending: true })
    expect(calls.some((call) => call.url.endsWith(':cancelSubmission'))).toBe(false)
    expect(calls).toHaveLength(4)
  })

  it('builds the cancelSubmission request against the v2 item name', () => {
    const request = buildCancelSubmissionRequest({ publisherId: PUBLISHER, itemId: ITEM, token: 't' })
    expect(request.url).toBe(`https://chromewebstore.googleapis.com/v2/publishers/${PUBLISHER}/items/${ITEM}:cancelSubmission`)
    expect(request.init).toEqual({ method: 'POST', headers: { Authorization: 'Bearer t' } })
  })

  it('polls fetchStatus while the upload is IN_PROGRESS', async () => {
    const { fetchImpl, calls } = fakeFetch([
      [200, { access_token: 'at' }],
      [200, { uploadState: 'IN_PROGRESS' }],
      [200, { lastAsyncUploadState: 'IN_PROGRESS' }],
      [200, { lastAsyncUploadState: 'SUCCEEDED' }],
      [200, { state: 'PENDING_REVIEW' }],
    ])
    await runPublish({ ...base, fetchImpl })
    expect(calls.filter((call) => call.url.endsWith(':fetchStatus'))).toHaveLength(2)
  })

  it('stops before publishing when the upload fails', async () => {
    const { fetchImpl, calls } = fakeFetch([
      [200, { access_token: 'at' }],
      [200, { uploadState: 'FAILED' }],
    ])
    await expect(runPublish({ ...base, fetchImpl })).rejects.toThrow('uploadState FAILED')
    expect(calls.some((call) => call.url.endsWith(':publish'))).toBe(false)
  })

  it('stops when the uploaded version does not match package.json', async () => {
    const { fetchImpl } = fakeFetch([
      [200, { access_token: 'at' }],
      [200, { uploadState: 'SUCCEEDED', crxVersion: '1.6.0' }],
    ])
    await expect(runPublish({ ...base, fetchImpl })).rejects.toThrow('expected 1.7.0')
  })

  it('surfaces HTTP errors from the API', async () => {
    const { fetchImpl } = fakeFetch([
      [200, { access_token: 'at' }],
      [404, { error: { code: 404, status: 'NOT_FOUND', message: 'Item not found' } }],
    ])
    await expect(runPublish({ ...base, fetchImpl })).rejects.toThrow(/Upload failed with HTTP 404: NOT_FOUND: Item not found[\s\S]*CHROME_PUBLISHER_ID/)
  })

  it('only fetches status in check mode', async () => {
    const { fetchImpl, calls } = fakeFetch([
      [200, { access_token: 'at' }],
      [200, { itemId: ITEM, publishedItemRevisionStatus: { state: 'PUBLISHED' } }],
    ])
    await runPublish({ ...base, fetchImpl, checkOnly: true })
    expect(calls).toHaveLength(2)
    expect(calls[1].init.method).toBe('GET')
  })
})

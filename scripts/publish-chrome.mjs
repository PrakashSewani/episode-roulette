// Publish dist/webextension to the Chrome Web Store with API v2.
// See docs/release.md for credentials and scripts/lib/chrome-web-store.mjs for the requests.

import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { execSync } from 'node:child_process'
import {
  USAGE,
  buildCancelSubmissionRequest,
  buildFetchStatusRequest,
  buildPublishRequest,
  buildTokenRequest,
  buildUploadRequest,
  parseArgs,
  readConfig,
  redactRequest,
  runPublish,
} from './lib/chrome-web-store.mjs'

const projectRoot = join(import.meta.dirname, '..')
const buildRoot = join(projectRoot, 'dist', 'webextension')
const packageJson = JSON.parse(readFileSync(join(projectRoot, 'package.json'), 'utf8'))
const zipPath = join(projectRoot, 'dist', `episode-roulette-v${packageJson.version}.zip`)

function zipDirectory(sourceDir, outFile) {
  if (!existsSync(join(sourceDir, 'manifest.json'))) {
    throw new Error(`${sourceDir} has no manifest.json; run npm run build first.`)
  }
  rmSync(outFile, { force: true })
  execSync(`cd "${sourceDir}" && zip -r -q "${outFile}" . -x ".*"`, { stdio: 'inherit' })
}

function fail(message) {
  console.error(`publish-chrome: ${message}`)
  console.error('See docs/release.md for setup instructions.')
  process.exit(1)
}

let options
try {
  options = parseArgs(process.argv.slice(2))
} catch (error) {
  console.error(error.message)
  console.error(USAGE)
  process.exit(2)
}
if (options.help) {
  console.log(USAGE)
  process.exit(0)
}

let config
try {
  config = readConfig(process.env)
} catch (error) {
  fail(error.message)
}

if (options.dryRun) {
  // Placeholders stand in for anything not configured, so the dry run works without secrets.
  const publisherId = config.publisherId ?? '<CHROME_PUBLISHER_ID>'
  const itemId = config.itemId ?? '<CHROME_EXTENSION_ID>'
  const token = '<access token>'
  if (config.missing.length > 0) console.log(`Dry run: not configured (placeholders used): ${config.missing.join(', ')}`)

  let zip = new Uint8Array(0)
  if (!options.checkOnly) {
    try {
      zipDirectory(buildRoot, zipPath)
      zip = readFileSync(zipPath)
      console.log(`Created ${zipPath} (${zip.byteLength} bytes)`)
    } catch (error) {
      console.log(`Dry run: package not zipped (${error.message.split('\n')[0]}); upload body shown as empty.`)
    }
  }

  const requests = []
  if (config.auth) requests.push(['Token exchange', buildTokenRequest(config.auth, Math.floor(Date.now() / 1000))])
  else requests.push(['Token exchange', { url: 'https://oauth2.googleapis.com/token', init: { method: 'POST', headers: {}, body: '<needs credentials>' } }])
  const ids = { publisherId, itemId, token }
  if (options.checkOnly) {
    requests.push(['Fetch status', buildFetchStatusRequest(ids)])
  } else {
    if (options.cancelPending) {
      requests.push(['Fetch status (to find a pending submission)', buildFetchStatusRequest(ids)])
      requests.push(['Cancel submission (only if PENDING_REVIEW)', buildCancelSubmissionRequest(ids)])
    }
    requests.push(['Upload', buildUploadRequest({ ...ids, zip })])
    requests.push(['Fetch status (only while upload is IN_PROGRESS)', buildFetchStatusRequest(ids)])
    requests.push(['Publish', buildPublishRequest({ ...ids, publishType: options.publishType })])
  }

  console.log(`Dry run for Episode Roulette v${packageJson.version}; nothing will be sent.`)
  for (const [step, request] of requests) {
    console.log(`\n${step}:`)
    console.log(JSON.stringify(redactRequest(request), null, 2))
  }
  process.exit(0)
}

if (config.missing.length > 0) fail(`Missing required environment variable(s): ${config.missing.join(', ')}`)

try {
  let zip
  if (options.checkOnly) {
    console.log(`Checking Chrome Web Store credentials for item ${config.itemId}...`)
  } else {
    console.log(`Publishing Episode Roulette v${packageJson.version} to Chrome Web Store (${config.itemId})...`)
    zipDirectory(buildRoot, zipPath)
    zip = readFileSync(zipPath)
    console.log(`Created ${zipPath}`)
  }

  await runPublish({
    config,
    zip,
    expectedVersion: packageJson.version,
    publishType: options.publishType,
    checkOnly: options.checkOnly,
    cancelPending: options.cancelPending,
  })
  if (!options.checkOnly) console.log('Package submitted to Chrome Web Store')
} catch (error) {
  fail(error.message)
}

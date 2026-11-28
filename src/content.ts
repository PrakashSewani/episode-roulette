import { logError, logInfo, logWarning } from './debug'
import { getProvider } from './providers'
import {
  AllSeasonsExcludedError,
  BrowseCollectionIncompleteError,
  CacheValidationMismatchError,
  DiscoveryIncompleteError,
  getCatalogKey,
  NoEpisodesError,
  NoTitlesError,
  PlaybackResolutionError,
  PlaybackTimeoutError,
  TitleOpenError,
  type BrowseContext,
  type BrowseTitle,
  type PendingRepick,
  type BrowseOperationContext,
  type CatalogKey,
  type Episode,
  type OperationContext,
  type PageChangeEvent,
  type PopupMessage,
  type PopupPageInfo,
  type PopupMessageResponse,
  type PopupStatus,
  type ProviderRuntime,
  type SeriesInfo,
  type TitleContext,
} from './types'
import type { ButtonController } from './types'
import { dismissToast, showErrorToast, showStatusToast, type ToastAction } from './ui/feedback'
import { injectButton } from './ui/button'
import { injectStyles, removeStyles } from './ui/styles'
import { buildReportUrl } from './report'
import { pickEpisode, pickRandom } from './engine/randomizer'
import { buildHistoryEntry, seasonsOf, seriesNameFromDocumentTitle } from './engine/roll-history'
import {
  addHistoryEntry,
  getRolledKeys,
  getSeasonFilter,
  getSettings,
  getStoredCatalog,
  removeStoredCatalog,
  saveCatalog,
  setRolledKeys,
} from './storage/store'
import { seekToBeginning } from './engine/restart'
import {
  armPickIntent,
  clearPendingRepick,
  clearPickIntent,
  consumePendingRepick,
  consumePickIntent,
  planRepick,
  resetPickState,
  withoutDropped,
} from './engine/pick-intent'

const DETECTION_TIMEOUT_MS = 5_000
const PENDING_RESTART_WINDOW_MS = 15_000
const BROWSE_OPEN_CONFIRMATION_MS = 5_000
const BROWSE_BUTTON_LABEL = 'Random Title'

let started = false
let generation = 0
let activeContext: OperationContext | null = null
let activeProvider: ProviderRuntime | null = null
let startedProvider: ProviderRuntime | null = null
let activeRoot: HTMLElement | null = null
let detectionTimer: number | null = null
let seriesConfirmed = false
let buttonController: ButtonController | null = null
let restartController: AbortController | null = null
let pendingRestartUntil = 0
const catalogCache = new Map<CatalogKey, SeriesInfo>()
let activeBrowse: BrowseOperationContext | null = null
let browseProvider: ProviderRuntime | null = null
let browseRoot: HTMLElement | null = null
let browseButton: ButtonController | null = null
let browseTimer: number | null = null

function isCurrent(context: OperationContext): boolean {
  return !context.controller.signal.aborted
    && activeContext?.generation === context.generation
    && activeContext.title.provider === context.title.provider
    && activeContext.title.titleId === context.title.titleId
}

function clearDetectionTimer(): void {
  if (detectionTimer !== null) {
    window.clearTimeout(detectionTimer)
    detectionTimer = null
  }
}

function expireDetection(context: OperationContext): void {
  if (!isCurrent(context) || seriesConfirmed) {
    return
  }

  if (context.autoAction === 'browse-pick') {
    // A browse pick opened a title that never showed episodic UI: a movie.
    context.autoAction = undefined
    activeProvider?.clearObservation()
    clearDetectionTimer()
    const root = activeRoot
    if (root !== null && root.isConnected) {
      void runPickedMovie(context, root)
    } else {
      showTitleSideError(
        context,
        new TitleOpenError('root-timeout', 'The picked title did not open'),
      )
    }
    return
  }

  logInfo('Detection deadline expired without series confirmation', {
    titleId: context.title.titleId,
    generation: context.generation,
  })
  activeProvider?.clearObservation()
  clearDetectionTimer()
}

function scheduleDetectionExpiry(context: OperationContext): void {
  clearDetectionTimer()
  const remaining = context.detectionDeadline - performance.now()

  if (remaining <= 0) {
    expireDetection(context)
    return
  }

  detectionTimer = window.setTimeout(() => expireDetection(context), remaining)
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}

function assertCurrent(context: OperationContext, root: HTMLElement): void {
  if (!isCurrent(context) || activeRoot !== root) {
    throw new DOMException('The operation was aborted.', 'AbortError')
  }
}

function formatSelection(episode: Episode): string {
  const episodeNumber = episode.episodeNumber ?? episode.episodeIndex + 1
  const title = episode.title === 'Unknown Episode' ? '' : `: ${episode.title}`
  return `Selected ${episode.seasonLabel}, Episode ${episodeNumber}${title}`
}

function showSelection(context: OperationContext, root: HTMLElement, episode: Episode): void {
  assertCurrent(context, root)
  showStatusToast(formatSelection(episode))
}

function armPendingRestart(): void {
  pendingRestartUntil = performance.now() + PENDING_RESTART_WINDOW_MS
  logInfo('Armed pending restart window', { windowMs: PENDING_RESTART_WINDOW_MS })
}

function consumePendingRestart(): boolean {
  const armed = performance.now() < pendingRestartUntil
  pendingRestartUntil = 0
  logInfo('Consume pending restart', { armed })
  return armed
}

function clearPendingRestart(): void {
  if (pendingRestartUntil !== 0) {
    logInfo('Cleared pending restart arm')
  }
  pendingRestartUntil = 0
}

function startRestartSeek(): void {
  logInfo('Starting seek-to-beginning after /watch/')
  restartController?.abort()
  const controller = new AbortController()
  restartController = controller
  void seekToBeginning(controller.signal).finally(() => {
    if (restartController === controller) {
      restartController = null
    }
    logInfo('Seek-to-beginning finished')
  })
}

function errorMessage(error: unknown): string {
  if (error instanceof AllSeasonsExcludedError) {
    return 'All seasons are excluded. Change the season filter in the popup.'
  }
  if (error instanceof BrowseCollectionIncompleteError) {
    return 'Could not load the whole list. Try again.'
  }
  if (error instanceof NoTitlesError) {
    return 'No titles found'
  }
  if (error instanceof TitleOpenError && error.reason === 'not-playable') {
    return "This title isn't available to play right now."
  }
  if (error instanceof TitleOpenError) {
    return 'Could not open the picked title. Try again.'
  }
  if (error instanceof DiscoveryIncompleteError) {
    return 'Could not load all seasons. Try again.'
  }
  if (error instanceof NoEpisodesError) {
    return 'No episodes found'
  }
  if (error instanceof PlaybackTimeoutError) {
    return 'Could not start playback. Try again.'
  }
  if (error instanceof CacheValidationMismatchError || error instanceof PlaybackResolutionError) {
    return 'Could not open the selected episode. Try again.'
  }
  return 'Something went wrong. Try again.'
}

function reportAction(context: OperationContext, error: unknown): ToastAction {
  return {
    label: 'Report',
    href: buildReportUrl({
      provider: context.title.provider,
      titleId: context.title.titleId,
      error,
    }),
  }
}

async function discoverAndCache(
  context: OperationContext,
  root: HTMLElement,
  controller?: ButtonController,
): Promise<SeriesInfo> {
  const provider = activeProvider
  if (provider === null) {
    throw new DiscoveryIncompleteError('No provider is active')
  }
  logInfo('Discovering complete catalog', {
    provider: provider.id,
    titleId: context.title.titleId,
    generation: context.generation,
  })
  const catalog = await provider.discoverEpisodes(
    context.title,
    root,
    context.controller.signal,
    (progress) => {
      if (
        controller !== undefined
        && isCurrent(context)
        && activeRoot === root
        && buttonController === controller
      ) {
        controller.setProgress(`Season ${progress.current} of ${progress.total}`)
      }
    },
  )
  assertCurrent(context, root)
  const key = getCatalogKey(context.title.provider, context.title.titleId)
  catalogCache.set(key, catalog)
  // Persist before the pick so a provider navigation cannot lose it (Phase 17).
  await saveCatalog(key, catalog)
  assertCurrent(context, root)
  logInfo('Catalog cached', {
    provider: catalog.provider,
    titleId: catalog.id,
    totalSeasons: catalog.totalSeasons,
    episodeCount: catalog.episodes.length,
  })
  return catalog
}

async function selectAndPlay(
  context: OperationContext,
  root: HTMLElement,
  catalog: SeriesInfo,
): Promise<void> {
  const provider = activeProvider
  if (provider === null) {
    throw new PlaybackResolutionError('No provider is active')
  }
  assertCurrent(context, root)
  const key = getCatalogKey(context.title.provider, context.title.titleId)
  const [settings, excludedSeasonKeys, rolledKeys] = await Promise.all([
    getSettings(),
    getSeasonFilter(key),
    getRolledKeys(key),
  ])
  assertCurrent(context, root)
  const pick = pickEpisode(catalog.episodes, {
    excludedSeasonKeys,
    rolledKeys,
    noRepeat: settings.noRepeat,
  })
  const episode = pick.episode
  logInfo('Selected random episode', {
    provider: provider.id,
    seasonKey: episode.seasonKey,
    seasonLabel: episode.seasonLabel,
    episodeNumber: episode.episodeNumber,
    episodeIndex: episode.episodeIndex,
    title: episode.title,
    poolSize: pick.poolSize,
    cycleReset: pick.cycleReset,
  })
  showSelection(context, root, episode)
  logInfo('Starting native playback resolution')
  const clicked = await provider.playEpisode(
    episode,
    root,
    context.controller.signal,
    () => assertCurrent(context, root),
  )
  recordRoll(context, key, episode, settings.noRepeat ? pick.rolledKeys : null)
  // When the provider navigated to a season instead of clicking the episode
  // (Prime multi-season), confirmation happens on the target page through the
  // pending-playback resume. Waiting here would start a confirmation waiter
  // that clears the pending marker when the navigation aborts this context.
  if (!clicked) return
  logInfo('Native episode click completed; waiting for provider confirmation')
  if (provider.id === 'netflix') {
    armPendingRestart()
  }
  await provider.waitForPlaybackConfirmation(episode, context.controller.signal)
  await provider.restartPlayback(episode, context.controller.signal)
}

/** Start the Phase 17 record writes in this task; never awaited by the roll. */
function recordRoll(
  context: OperationContext,
  key: CatalogKey,
  episode: Episode,
  rolledKeys: string[] | null,
): void {
  if (rolledKeys !== null) void setRolledKeys(key, rolledKeys)
  const seriesName = context.browsePick?.name
    ?? seriesNameFromDocumentTitle(context.title.provider, document.title)
  void addHistoryEntry(buildHistoryEntry(key, episode, context.title.titleId, seriesName, Date.now()))
}

/** A stored (cross-refresh) catalog that cannot resolve the pick is stale. */
function isStaleCatalogError(error: unknown, origin: 'memory' | 'stored' | 'fresh'): boolean {
  if (error instanceof CacheValidationMismatchError) return true
  return origin === 'stored'
    && error instanceof PlaybackResolutionError
    && !(error instanceof PlaybackTimeoutError)
}

async function runPlayback(
  context: OperationContext,
  root: HTMLElement,
  controller: ButtonController,
): Promise<void> {
  const cacheKey = getCatalogKey(context.title.provider, context.title.titleId)
  logInfo('Random roll started', {
    provider: context.title.provider,
    titleId: context.title.titleId,
    generation: context.generation,
    buttonState: controller.getState(),
    cacheHit: catalogCache.has(cacheKey),
  })
  dismissToast()
  controller.setState('loading')
  logInfo('Button state → loading')
  try {
    let catalog = catalogCache.get(cacheKey)
    let origin: 'memory' | 'stored' | 'fresh' = 'memory'
    if (catalog === undefined) {
      const stored = await getStoredCatalog(cacheKey)
      assertCurrent(context, root)
      if (stored !== null) {
        catalog = stored
        origin = 'stored'
        catalogCache.set(cacheKey, stored)
      }
    }
    if (catalog !== undefined) {
      logInfo('Using cached catalog', {
        origin,
        provider: catalog.provider,
        titleId: catalog.id,
        totalSeasons: catalog.totalSeasons,
        episodeCount: catalog.episodes.length,
      })
    } else {
      catalog = await discoverAndCache(context, root, controller)
      origin = 'fresh'
    }
    try {
      await selectAndPlay(context, root, catalog)
    } catch (error) {
      if (!isStaleCatalogError(error, origin)) throw error
      logWarning('Cached catalog is stale; rediscovering once', error)
      assertCurrent(context, root)
      catalogCache.delete(cacheKey)
      await removeStoredCatalog(cacheKey)
      assertCurrent(context, root)
      catalog = await discoverAndCache(context, root, controller)
      await selectAndPlay(context, root, catalog)
    }
    logInfo('Provider playback confirmed')
  } catch (error) {
    if (isAbortError(error)) {
      logInfo('Random roll aborted', {
        provider: context.title.provider,
        titleId: context.title.titleId,
        generation: context.generation,
      })
      return
    }
    clearPendingRestart()
    logError('Random playback failed', error)
    if (isCurrent(context) && activeRoot === root && buttonController === controller) {
      const message = errorMessage(error)
      controller.setState('error', message)
      logInfo('Button state → error', { message })
      // A user's own season filter is not a layout failure: no Report action.
      showErrorToast(
        message,
        error instanceof AllSeasonsExcludedError ? undefined : { action: reportAction(context, error) },
      )
    } else {
      logWarning('Suppressed error UI; context no longer current')
    }
  }
}

async function resumePendingPlayback(
  context: OperationContext,
  root: HTMLElement,
  controller: ButtonController,
  episode: Episode,
  provider: ProviderRuntime,
): Promise<void> {
  controller.setState('loading')
  try {
    const clicked = await provider.resumePendingPlayback(
      episode,
      root,
      context.controller.signal,
      () => assertCurrent(context, root),
    )
    if (!clicked) return
    await provider.waitForPlaybackConfirmation(episode, context.controller.signal)
    await provider.restartPlayback(episode, context.controller.signal)
    assertCurrent(context, root)
    controller.setState('ready')
  } catch (error) {
    if (isAbortError(error)) return
    if (isCurrent(context) && activeRoot === root && buttonController === controller) {
      const message = errorMessage(error)
      controller.setState('error', message)
      showErrorToast(message, { action: reportAction(context, error) })
    }
  }
}

async function injectSeriesButton(
  context: OperationContext,
  root: HTMLElement,
): Promise<void> {
  logInfo('Injecting Random Episode button', {
    titleId: context.title.titleId,
    generation: context.generation,
  })
  const provider = activeProvider
  if (provider === null) {
    return
  }
  try {
    const controller = await injectButton(
      root,
      provider.waitForButtonPlacement(root, context.controller.signal),
      context.controller.signal,
    )
    if (!isCurrent(context) || activeRoot !== root) {
      logInfo('Discarding button; context/root no longer current')
      controller?.remove()
      return
    }

    buttonController = controller
    if (controller !== null && provider.hasPendingOperation()) {
      controller.setState('loading')
    }
    if (controller === null) {
      logWarning('Button injection returned null (Play placement failed)')
      return
    }
    logInfo('Button ready; click handler attached', {
      state: controller.getState(),
    })
    controller.onClick(() => {
      clearPickIntent()
      clearPendingRepick()
      logInfo('In-page Random Episode clicked', {
        state: controller.getState(),
        titleId: context.title.titleId,
        generation: context.generation,
      })
      // Fresh user roll: discard any stale pending state from a previous
      // aborted or failed roll so discovery restarts cleanly.
      provider.resetPendingOperations()
      void runPlayback(context, root, controller)
    })
    const pendingEpisode = provider.getPendingPlayback()
    if (pendingEpisode !== null) {
      // Resume the exact pending episode; never re-randomize, which would
      // navigate to another season and restart the trailer autoplay.
      void resumePendingPlayback(context, root, controller, pendingEpisode, provider)
    } else if (provider.hasPendingOperation()) {
      void runPlayback(context, root, controller)
    } else if (context.autoAction === 'browse-pick') {
      // A browse pick opened this series: run the unchanged complete-catalog roll.
      context.autoAction = undefined
      logInfo('Browse pick auto-roll starting', { titleId: context.title.titleId })
      void runPlayback(context, root, controller)
    }
  } catch (error) {
    if (!isAbortError(error)) {
      logError('Failed to inject button', error)
    } else {
      logInfo('Button injection aborted')
    }
  }
}

function detectWithinRoot(context: OperationContext, root: HTMLElement): void {
  if (!isCurrent(context) || performance.now() >= context.detectionDeadline) {
    expireDetection(context)
    return
  }

  const provider = activeProvider
  if (provider === null) {
    return
  }
  const result = provider.detectSeries(context.title, root)
  logInfo('Series detection result', {
    titleId: context.title.titleId,
    status: result.status,
  })
  if (result.status === 'series') {
    seriesConfirmed = true
    clearDetectionTimer()
    logInfo('Series confirmed', { titleId: context.title.titleId })
    void injectSeriesButton(context, root)
  }
}

function locateAndObserveRoot(context: OperationContext): void {
  if (!isCurrent(context) || performance.now() >= context.detectionDeadline) {
    expireDetection(context)
    return
  }

  const provider = activeProvider
  if (provider === null) {
    return
  }
  const root = provider.resolveTitleRoot()
  if (root === null) {
    logInfo('Title root not found; watching document body', {
      titleId: context.title.titleId,
      generation: context.generation,
    })
    activeRoot = null
    provider.observeForTitleRoot(context.generation)
    return
  }

  logInfo('Title root resolved', {
    titleId: context.title.titleId,
    generation: context.generation,
  })
  activeRoot = root
  provider.observeTitleRoot(root, context.generation)
  detectWithinRoot(context, root)
}

function invalidateActiveContext(): void {
  if (activeContext !== null) {
    logInfo('Invalidating active context', {
      titleId: activeContext.title.titleId,
      generation: activeContext.generation,
      seriesConfirmed,
    })
  }
  activeContext?.controller.abort()
  activeProvider?.clearObservation()
  generation += 1
  buttonController?.remove()
  buttonController = null
  dismissToast()
  activeContext = null
  activeProvider = null
  activeRoot = null
  seriesConfirmed = false
  clearDetectionTimer()
}

function beginTitleContext(
  title: TitleContext,
  detectionDeadline: number,
  inherited?: Pick<OperationContext, 'autoAction' | 'browsePick'>,
): void {
  logInfo('Begin title context', {
    titleId: title.titleId,
    source: title.source,
    url: title.url,
    generation,
  })
  invalidateActiveContext()
  activeProvider = getProvider(title.url)
  const context: OperationContext = {
    title,
    generation,
    controller: new AbortController(),
    detectionDeadline,
  }

  activeContext = context
  if (inherited !== undefined) {
    context.autoAction = inherited.autoAction
    context.browsePick = inherited.browsePick
  } else {
    const intent = consumePickIntent(title.provider, title.titleId)
    if (intent !== null) {
      context.autoAction = 'browse-pick'
      context.browsePick = intent
      showStatusToast(intent.name === null ? 'Picked a title' : `Picked ${intent.name}`)
    }
  }
  scheduleDetectionExpiry(context)
  locateAndObserveRoot(context)
}

function replaceTitleRoot(context: OperationContext): void {
  if (!isCurrent(context)) {
    return
  }

  const { title, detectionDeadline } = context
  if (performance.now() >= detectionDeadline) {
    invalidateActiveContext()
    return
  }

  beginTitleContext(title, detectionDeadline, {
    autoAction: context.autoAction,
    browsePick: context.browsePick,
  })
}

function handleRouteChange(url: string): void {
  const pathname = new URL(url).pathname
  const provider = getProvider(url)
  logInfo('Route change', { url, pathname, provider: provider?.id ?? null })
  if (pathname.startsWith('/watch/')) {
    invalidateBrowse()
    clearPickIntent()
    const fromRandomRoll = consumePendingRestart()
    provider?.notifyRouteChange(url)
    if (fromRandomRoll) startRestartSeek()
    invalidateActiveContext()
    return
  }

  restartController?.abort()
  restartController = null

  const title = provider?.getTitleContext(url) ?? null
  if (title === null || provider === null) {
    const browse = provider?.browse?.getBrowseContext(url) ?? null
    if (browse !== null && provider !== null) {
      clearPendingRestart()
      clearPickIntent()
      handleBrowseRoute(provider, browse)
      return
    }
    logInfo('No supported provider title context on route; clearing active work')
    clearPendingRestart()
    clearPickIntent()
    invalidateBrowse()
    invalidateActiveContext()
    return
  }

  invalidateBrowse()

  if (
    activeContext !== null
    && activeProvider === provider
    && provider.isInternalNavigation(url)
  ) {
    activeProvider = provider
    activeContext.title = { ...activeContext.title, url }
    activeRoot = provider.resolveTitleRoot()
    if (activeRoot !== null) {
      provider.observeTitleRoot(activeRoot, activeContext.generation)
    } else {
      provider.observeForTitleRoot(activeContext.generation)
    }
    return
  }

  logInfo('Title context from URL', {
    provider: title.provider,
    titleId: title.titleId,
    source: title.source,
  })

  if (
    activeContext?.title.provider === title.provider
    && activeContext.title.titleId === title.titleId
  ) {
    logInfo('Same title identity retained', {
      provider: title.provider,
      titleId: title.titleId,
      seriesConfirmed,
      hasRoot: activeRoot !== null,
    })
    activeContext.title = title
    activeProvider = provider
    if (
      activeRoot !== null
      && activeRoot.isConnected
      && (seriesConfirmed || performance.now() < activeContext.detectionDeadline)
    ) {
      provider.observeTitleRoot(activeRoot, activeContext.generation)
    } else if (!seriesConfirmed && performance.now() < activeContext.detectionDeadline) {
      locateAndObserveRoot(activeContext)
    }
    return
  }

  clearPendingRestart()
  beginTitleContext(title, performance.now() + DETECTION_TIMEOUT_MS)
}

function handlePageChange(event: PageChangeEvent): void {
  if (event.type === 'route-changed') {
    handleRouteChange(event.url)
    return
  }

  if (activeBrowse !== null && event.generation === activeBrowse.generation) {
    handleBrowsePageEvent(activeBrowse, event.type)
    return
  }

  const context = activeContext
  if (context === null || event.generation !== context.generation) {
    logInfo('Ignoring stale page event', {
      type: event.type,
      eventGeneration: event.generation,
      activeGeneration: context?.generation ?? null,
    })
    return
  }

  if (event.type === 'title-root-removed') {
    if (activeProvider?.isInternalNavigation(event.url)) {
      logInfo('Provider-internal root replacement; refreshing root', {
        provider: context.title.provider,
        titleId: context.title.titleId,
        generation: context.generation,
      })
      activeRoot = activeProvider.resolveTitleRoot()
      if (activeRoot !== null) {
        activeProvider.observeTitleRoot(activeRoot, context.generation)
      } else {
        activeProvider.observeForTitleRoot(context.generation)
      }
      return
    }

    logInfo('Title root removed; replacing context', {
      titleId: context.title.titleId,
      generation: context.generation,
    })
    replaceTitleRoot(context)
    return
  }

  logInfo('Title DOM changed', {
    titleId: context.title.titleId,
    generation: context.generation,
    hasRoot: activeRoot !== null,
    seriesConfirmed,
  })
  if (activeRoot === null) {
    locateAndObserveRoot(context)
  } else if (!seriesConfirmed) {
    detectWithinRoot(context, activeRoot)
  }
}

// ---------------------------------------------------------------------------
// Browse Random Title (Netflix My List and genre pages)
// ---------------------------------------------------------------------------

function isBrowseCurrent(context: BrowseOperationContext): boolean {
  return !context.controller.signal.aborted
    && activeBrowse?.generation === context.generation
    && activeBrowse.browse.provider === context.browse.provider
    && activeBrowse.browse.kind === context.browse.kind
    && activeBrowse.browse.browseId === context.browse.browseId
}

function assertBrowseCurrent(context: BrowseOperationContext, root: HTMLElement): void {
  if (!isBrowseCurrent(context) || browseRoot !== root) {
    throw new DOMException('The operation was aborted.', 'AbortError')
  }
}

function browseReportId(browse: BrowseContext): string {
  return browse.kind === 'my-list' ? 'my-list' : `${browse.kind}-${browse.browseId}`
}

function clearBrowseTimer(): void {
  if (browseTimer !== null) {
    window.clearTimeout(browseTimer)
    browseTimer = null
  }
}

function invalidateBrowse(): void {
  if (activeBrowse === null && browseButton === null) {
    return
  }
  logInfo('Invalidating browse context', {
    kind: activeBrowse?.browse.kind ?? null,
    generation: activeBrowse?.generation ?? null,
  })
  activeBrowse?.controller.abort()
  browseProvider?.clearObservation()
  generation += 1
  browseButton?.remove()
  browseButton = null
  activeBrowse = null
  browseProvider = null
  browseRoot = null
  clearBrowseTimer()
}

function expireBrowse(context: BrowseOperationContext): void {
  if (!isBrowseCurrent(context) || browseRoot !== null) {
    return
  }
  logInfo('Browse root not found before deadline', { kind: context.browse.kind })
  browseProvider?.clearObservation()
  clearBrowseTimer()
}

function beginBrowseContext(provider: ProviderRuntime, browse: BrowseContext): void {
  invalidateActiveContext()
  invalidateBrowse()
  browseProvider = provider
  const context: BrowseOperationContext = {
    browse,
    generation,
    controller: new AbortController(),
    detectionDeadline: performance.now() + DETECTION_TIMEOUT_MS,
  }
  activeBrowse = context
  logInfo('Begin browse context', { kind: browse.kind, browseId: browse.browseId, generation })
  browseTimer = window.setTimeout(() => expireBrowse(context), DETECTION_TIMEOUT_MS)
  locateBrowseRoot(context)
}

function handleBrowseRoute(provider: ProviderRuntime, browse: BrowseContext): void {
  if (
    activeBrowse !== null
    && browseProvider === provider
    && activeBrowse.browse.kind === browse.kind
    && activeBrowse.browse.browseId === browse.browseId
  ) {
    // Query-only change (for example a genre breadcrumb): keep the context.
    activeBrowse.browse = { ...activeBrowse.browse, url: browse.url }
    if (browseRoot !== null && browseRoot.isConnected) {
      provider.observeTitleRoot(browseRoot, activeBrowse.generation)
    } else {
      locateBrowseRoot(activeBrowse)
    }
    return
  }
  beginBrowseContext(provider, browse)
}

function locateBrowseRoot(context: BrowseOperationContext): void {
  const provider = browseProvider
  const capability = provider?.browse
  if (!isBrowseCurrent(context) || provider === null || capability === undefined) {
    return
  }
  if (performance.now() >= context.detectionDeadline) {
    expireBrowse(context)
    return
  }

  const root = capability.resolveBrowseRoot(context.browse)
  if (root === null) {
    browseRoot = null
    provider.observeForTitleRoot(context.generation)
    return
  }

  browseRoot = root
  clearBrowseTimer()
  provider.observeTitleRoot(root, context.generation)
  void injectBrowseButton(context, root)
}

function handleBrowsePageEvent(
  context: BrowseOperationContext,
  type: 'title-dom-changed' | 'title-root-removed',
): void {
  if (type === 'title-root-removed') {
    const provider = browseProvider
    if (provider === null) return
    logInfo('Browse root removed; restarting browse context')
    beginBrowseContext(provider, context.browse)
    return
  }
  if (browseRoot === null) {
    locateBrowseRoot(context)
  }
}

async function injectBrowseButton(
  context: BrowseOperationContext,
  root: HTMLElement,
): Promise<void> {
  const capability = browseProvider?.browse
  if (capability === undefined) return
  try {
    const controller = await injectButton(
      root,
      capability.waitForBrowsePlacement(context.browse, root, context.controller.signal),
      context.controller.signal,
      { label: BROWSE_BUTTON_LABEL, surface: 'browse' },
    )
    if (!isBrowseCurrent(context) || browseRoot !== root) {
      controller?.remove()
      return
    }
    browseButton = controller
    if (controller === null) {
      logWarning('Browse button placement unavailable')
      return
    }
    controller.onClick(() => {
      clearPendingRepick()
      void runBrowsePick(context, root, controller)
    })
    const repick = consumePendingRepick(browseKeyOf(context.browse))
    if (repick !== null) {
      logInfo('Resuming bounded re-pick', { repicks: repick.repicks, remaining: repick.candidates.length })
      void runBrowsePick(context, root, controller, repick)
    }
  } catch (error) {
    if (!isAbortError(error)) {
      logError('Failed to inject browse button', error)
    }
  }
}

function waitForTitleOpen(context: BrowseOperationContext): Promise<void> {
  const signal = context.controller.signal
  if (signal.aborted) {
    return Promise.reject(new DOMException('The operation was aborted.', 'AbortError'))
  }
  return new Promise((_resolve, reject) => {
    const onAbort = (): void => {
      window.clearTimeout(timer)
      reject(new DOMException('The operation was aborted.', 'AbortError'))
    }
    // The matching title route invalidates this browse context (abort). If the
    // context is still current after the window, the overlay never opened.
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      reject(new TitleOpenError('open-timeout', 'The picked title did not open'))
    }, BROWSE_OPEN_CONFIRMATION_MS)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

async function runBrowsePick(
  context: BrowseOperationContext,
  root: HTMLElement,
  controller: ButtonController,
  repick?: PendingRepick,
): Promise<void> {
  const capability = browseProvider?.browse
  if (capability === undefined) return
  if (repick === undefined) dismissToast()
  clearPickIntent()
  controller.setState('loading')
  const signal = context.controller.signal
  const browseKey = browseKeyOf(context.browse)
  try {
    let candidates: BrowseTitle[]
    if (repick !== undefined) {
      // Re-pick after an unplayable title: skip collection, use this roll's rest.
      candidates = withoutDropped(browseKey, repick.candidates)
    } else {
      const catalog = await capability.collectBrowseTitles(context.browse, root, signal)
      candidates = withoutDropped(browseKey, catalog.titles)
    }
    assertBrowseCurrent(context, root)
    if (candidates.length === 0) {
      throw new NoTitlesError('No playable titles remain on this page')
    }
    const title = pickRandom(candidates)
    logInfo('Browse pick selected', {
      kind: context.browse.kind,
      titleId: title.titleId,
      poolSize: candidates.length,
      repicks: repick?.repicks ?? 0,
    })
    await capability.openBrowseTitle(
      title,
      context.browse,
      root,
      signal,
      () => assertBrowseCurrent(context, root),
      () => armPickIntent({
        provider: context.browse.provider,
        titleId: title.titleId,
        source: context.browse.kind,
        name: title.name,
        browseKey,
        candidates,
        repicks: repick?.repicks ?? 0,
      }),
    )
    await waitForTitleOpen(context)
  } catch (error) {
    if (isAbortError(error)) return
    clearPickIntent()
    logError('Browse pick failed', error)
    if (isBrowseCurrent(context) && browseRoot === root && browseButton === controller) {
      const message = errorMessage(error)
      controller.setState('error', message)
      showErrorToast(message, {
        action: {
          label: 'Report',
          href: buildReportUrl({
            provider: context.browse.provider,
            titleId: browseReportId(context.browse),
            error,
          }),
        },
      })
    }
  }
}

function showTitleSideError(context: OperationContext, error: unknown): void {
  if (!isCurrent(context)) return
  showErrorToast(errorMessage(error), { action: reportAction(context, error) })
}

/** Identity-only marker for the provider's /watch/ confirmation waiter; never cached. */
function movieConfirmationMarker(context: OperationContext): Episode {
  return {
    provider: context.title.provider,
    seriesId: context.title.titleId,
    seasonKey: 'browse-pick-movie',
    seasonLabel: '',
    seasonNumber: null,
    episodeIndex: 0,
    episodeNumber: null,
    title: '',
    normalizedTitle: null,
    discoveredSeasonEpisodeCount: 0,
  }
}

async function runPickedMovie(context: OperationContext, root: HTMLElement): Promise<void> {
  const provider = activeProvider
  const capability = provider?.browse
  if (provider === null || capability === undefined) return
  try {
    await capability.playPickedMovie(
      root,
      context.controller.signal,
      () => assertCurrent(context, root),
    )
    logInfo('Picked movie Play clicked; waiting for /watch/')
    await provider.waitForPlaybackConfirmation(
      movieConfirmationMarker(context),
      context.controller.signal,
    )
  } catch (error) {
    if (isAbortError(error)) return
    if (
      error instanceof TitleOpenError
      && error.reason === 'not-playable'
      && context.browsePick !== undefined
      && isCurrent(context)
    ) {
      const next = planRepick(context.browsePick)
      if (next !== null) {
        logInfo('Picked title unplayable; returning to re-pick', {
          titleId: context.title.titleId,
          repicks: next.repicks,
          remaining: next.candidates.length,
        })
        // The card click pushed this entry; Back returns to the browse page,
        // whose button then resumes the pending re-pick.
        window.history.back()
        return
      }
    }
    logError('Picked movie playback failed', error)
    showTitleSideError(context, error)
  }
}

function browseKeyOf(browse: BrowseContext): string {
  return `${browse.provider}:${browse.kind}:${browse.browseId}`
}

function getPopupStatus(): PopupStatus {
  if (!seriesConfirmed || activeContext === null || activeRoot === null) {
    return 'no-series'
  }
  if (buttonController === null) {
    return 'no-series'
  }
  const state = buttonController.getState()
  if (state === 'loading') return 'loading'
  if (state === 'error') return 'error'
  return 'ready'
}

function getBrowseStatus(): PopupStatus | null {
  if (seriesConfirmed || activeBrowse === null || browseRoot === null || browseButton === null) {
    return null
  }
  const state = browseButton.getState()
  return state === 'loading' ? 'loading' : state === 'error' ? 'error' : 'ready'
}

/** Phase 17 popup page info: provider, page kind, and known seasons. */
async function getPopupPage(status: PopupStatus): Promise<PopupPageInfo | null> {
  const browseStatus = getBrowseStatus()
  if (browseStatus !== null && activeBrowse !== null) {
    return { provider: activeBrowse.browse.provider, kind: activeBrowse.browse.kind }
  }
  const provider = activeProvider ?? startedProvider
  if (provider === null) return null
  if (status === 'no-series' || activeContext === null) {
    return { provider: provider.id, kind: 'series' }
  }
  const context = activeContext
  const key = getCatalogKey(context.title.provider, context.title.titleId)
  const catalog = catalogCache.get(key) ?? await getStoredCatalog(key)
  return {
    provider: context.title.provider,
    kind: 'series',
    catalogKey: key,
    seriesName: context.browsePick?.name
      ?? seriesNameFromDocumentTitle(context.title.provider, document.title),
    seasons: catalog === null || catalog === undefined ? null : seasonsOf(catalog),
  }
}

function handleMessage(
  message: PopupMessage,
  _sender: chrome.runtime.MessageSender,
  sendResponse: (response: PopupMessageResponse) => void,
): boolean {
  logInfo('Popup message received', { type: message.type })
  if (message.type === 'getStatus') {
    const status = getBrowseStatus() ?? getPopupStatus()
    logInfo('Popup status response', { status })
    void getPopupPage(status)
      .catch(() => null)
      .then((page) => sendResponse({ type: 'status', status, page }))
    return true
  }

  if (message.type === 'roll') {
    const browseStatus = getBrowseStatus()
    if (browseStatus !== null) {
      if (browseStatus === 'loading' || activeBrowse === null || browseRoot === null || browseButton === null) {
        sendResponse({ type: 'roll-rejected', reason: 'loading' })
        return false
      }
      sendResponse({ type: 'roll-accepted' })
      clearPendingRepick()
      void runBrowsePick(activeBrowse, browseRoot, browseButton)
      return false
    }
    const status = getPopupStatus()
    if (status === 'no-series' || status === 'loading') {
      logWarning('Popup roll rejected', { reason: status })
      sendResponse({ type: 'roll-rejected', reason: status })
      return false
    }

    const context = activeContext
    const root = activeRoot
    const controller = buttonController
    if (context === null || root === null || controller === null) {
      logWarning('Popup roll rejected: missing context/root/controller')
      sendResponse({ type: 'roll-rejected', reason: 'no-series' })
      return false
    }

    logInfo('Popup roll accepted')
    sendResponse({ type: 'roll-accepted' })
    clearPickIntent()
    clearPendingRepick()
    activeProvider?.resetPendingOperations()
    void runPlayback(context, root, controller)
    return false
  }

  if (message.type === 'shortcut') {
    sendResponse(runShortcut())
    return false
  }

  return false
}

/** Keyboard shortcut (Phase 16): run exactly what the visible button would run. */
function runShortcut(): PopupMessageResponse {
  const context = activeContext
  const root = activeRoot
  const controller = buttonController
  if (seriesConfirmed && context !== null && root !== null && controller !== null) {
    if (controller.getState() === 'loading') {
      return { type: 'roll-rejected', reason: 'loading' }
    }
    logInfo('Shortcut roll accepted (series)')
    clearPickIntent()
    clearPendingRepick()
    activeProvider?.resetPendingOperations()
    void runPlayback(context, root, controller)
    return { type: 'roll-accepted' }
  }

  const browse = activeBrowse
  const bRoot = browseRoot
  const bController = browseButton
  if (browse !== null && bRoot !== null && bController !== null) {
    if (bController.getState() === 'loading') {
      return { type: 'roll-rejected', reason: 'loading' }
    }
    logInfo('Shortcut pick accepted (browse)')
    clearPendingRepick()
    void runBrowsePick(browse, bRoot, bController)
    return { type: 'roll-accepted' }
  }

  return { type: 'roll-rejected', reason: 'no-button' }
}

let messageListenerRegistered = false

function registerMessageListener(): void {
  if (messageListenerRegistered) return
  chrome.runtime.onMessage.addListener(handleMessage)
  messageListenerRegistered = true
}

function unregisterMessageListener(): void {
  if (!messageListenerRegistered) return
  chrome.runtime.onMessage.removeListener(handleMessage)
  messageListenerRegistered = false
}

export function start(): void {
  if (started) {
    logInfo('start() ignored; already started')
    return
  }

  started = true
  logInfo('Episode Roulette loaded', {
    href: window.location.href,
    userAgent: navigator.userAgent,
  })
  injectStyles()
  window.addEventListener('pagehide', stop)
  registerMessageListener()
  const provider = getProvider(window.location.href)
  if (provider !== null) {
    startedProvider = provider
    provider.start(handlePageChange)
  }
}

export function stop(): void {
  if (!started) {
    return
  }

  logInfo('Episode Roulette stopping')
  started = false
  window.removeEventListener('pagehide', stop)
  unregisterMessageListener()
  clearPendingRestart()
  resetPickState()
  restartController?.abort()
  restartController = null
  invalidateBrowse()
  invalidateActiveContext()
  startedProvider?.stop()
  startedProvider = null
  removeStyles()
  catalogCache.clear()
  logInfo('Episode Roulette stopped')
}

start()

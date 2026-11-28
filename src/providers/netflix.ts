import { discoverEpisodes } from '../discovery/season-traverser'
import { playEpisode } from '../engine/navigator'
import {
  detectSeries,
  getTitleContext as getNetflixTitleContext,
  type NetflixTitleContext,
} from '../netflix/detector'
import {
  clearTitleObservation,
  observeForTitleRoot,
  observeTitleRoot,
  onStart,
  onStop,
} from '../netflix/observer'
import { waitForElement } from '../netflix/dom-utils'
import {
  getBrowseContext as getNetflixBrowseContext,
  resolveBrowseRoot as resolveNetflixBrowseRoot,
  type NetflixBrowseContext,
} from '../netflix/browse-routes'
import {
  collectBrowseTitles,
  getRowHeading,
  getRows,
  MY_LIST_HEADING,
  sleep,
} from '../netflix/browse-collector'
import { openBrowseTitle } from '../netflix/browse-opener'
import { playPickedMovie } from '../netflix/movie-playback'
import {
  BROWSE_ROW_HEADING,
  GENRE_PAGE_HEADER,
  GENRE_PAGE_TITLE,
  PLAY_BUTTON,
  TITLE_DETAILS_METADATA,
  TITLE_DETAILS_ROOT,
} from '../netflix/selectors'
import {
  PlaybackResolutionError,
  PlaybackTimeoutError,
  type BrowseCapability,
  type BrowseContext,
  type ButtonPlacement,
  type DetectionResult,
  type Episode,
  type PageChangeCallback,
  type ProviderRuntime,
  type SeriesInfo,
  type TitleContext,
} from '../types'

const NETFLIX_HOSTS = new Set(['netflix.com', 'www.netflix.com'])
const PLAYBACK_CONFIRMATION_TIMEOUT_MS = 5_000

interface PlaybackWaiter {
  episode: Episode
  signal: AbortSignal
  timer: number
  resolve: () => void
  reject: (error: Error) => void
  abort: () => void
}

let playbackWaiter: PlaybackWaiter | null = null

function isVisible(element: HTMLElement): boolean {
  const style = window.getComputedStyle(element)
  const hasLayoutBox = [...element.getClientRects()].some(
    (rect) => rect.width > 0 && rect.height > 0,
  )

  return hasLayoutBox
    && style.display !== 'none'
    && style.visibility !== 'hidden'
}

function containsAny(root: ParentNode, selectors: string[]): boolean {
  return selectors.some((selector) => root.querySelector(selector) !== null)
}

function resolveTitleRoot(): HTMLElement | null {
  const candidates = new Set<HTMLElement>()

  for (const selector of TITLE_DETAILS_ROOT.selectors) {
    for (const match of document.querySelectorAll<HTMLElement>(selector)) {
      candidates.add(match)
    }
  }

  const validCandidates = [...candidates].filter((candidate) => (
    candidate.isConnected
    && isVisible(candidate)
    && (
      containsAny(candidate, PLAY_BUTTON.selectors)
      || containsAny(candidate, TITLE_DETAILS_METADATA.selectors)
    )
  ))

  return validCandidates.length === 1 ? validCandidates[0] ?? null : null
}

function createNetflixTitleContext(url: string): TitleContext | null {
  const context = getNetflixTitleContext(url)
  return context === null ? null : { ...context, provider: 'netflix' }
}

function toNetflixTitleContext(context: TitleContext): NetflixTitleContext | null {
  if (context.provider !== 'netflix') {
    return null
  }
  if (context.source === 'prime-detail') {
    return null
  }
  return {
    titleId: context.titleId,
    source: context.source,
    url: context.url,
  }
}

function clearPlaybackWaiter(error?: Error): void {
  const waiter = playbackWaiter
  if (waiter === null) return
  playbackWaiter = null
  window.clearTimeout(waiter.timer)
  waiter.signal.removeEventListener('abort', waiter.abort)
  if (error === undefined) waiter.resolve()
  else waiter.reject(error)
}

const PLACEMENT_TIMEOUT_MS = 5_000
const PLACEMENT_POLL_MS = 100

function toNetflixBrowseContext(context: BrowseContext): NetflixBrowseContext {
  return { kind: context.kind, browseId: context.browseId, url: context.url }
}

function findMyListHeading(root: HTMLElement): HTMLElement | null {
  const rows = getRows(root).filter((row) => getRowHeading(row) === MY_LIST_HEADING)
  if (rows.length !== 1) return null
  for (const selector of BROWSE_ROW_HEADING.selectors) {
    const heading = rows[0]!.querySelector<HTMLElement>(selector)
    if (heading !== null) return heading
  }
  return null
}

async function waitForMyListHeading(
  root: HTMLElement,
  signal: AbortSignal,
): Promise<HTMLElement | null> {
  const until = performance.now() + PLACEMENT_TIMEOUT_MS
  for (;;) {
    const heading = findMyListHeading(root)
    if (heading !== null) return heading
    if (performance.now() >= until) return null
    await sleep(PLACEMENT_POLL_MS, signal)
  }
}

const browseCapability: BrowseCapability = {
  getBrowseContext(url) {
    const context = getNetflixBrowseContext(url)
    return context === null ? null : { ...context, provider: 'netflix' }
  },

  resolveBrowseRoot(context) {
    return resolveNetflixBrowseRoot(toNetflixBrowseContext(context))
  },

  async waitForBrowsePlacement(context, root, signal): Promise<ButtonPlacement | null> {
    if (context.kind === 'my-list') {
      const heading = await waitForMyListHeading(root, signal)
      if (heading === null || heading.parentElement === null) return null
      return {
        spawnRoot: heading.parentElement,
        place(button) {
          if (!heading.isConnected || heading.parentElement === null) {
            throw new PlaybackResolutionError('My List heading is no longer available')
          }
          button.dataset.provider = 'netflix'
          heading.parentElement.insertBefore(button, heading.nextSibling)
        },
      }
    }

    const header = await waitForElement<HTMLElement>(
      GENRE_PAGE_HEADER.selectors,
      PLACEMENT_TIMEOUT_MS,
      root,
      signal,
    )
    if (header === null) return null
    const title = await waitForElement<HTMLElement>(
      GENRE_PAGE_TITLE.selectors,
      PLACEMENT_TIMEOUT_MS,
      header,
      signal,
    )
    if (title === null || title.parentElement === null) return null
    return {
      spawnRoot: title.parentElement,
      place(button) {
        if (!title.isConnected || title.parentElement === null) {
          throw new PlaybackResolutionError('Genre page title is no longer available')
        }
        button.dataset.provider = 'netflix'
        title.parentElement.insertBefore(button, title.nextSibling)
      },
    }
  },

  collectBrowseTitles(context, root, signal) {
    return collectBrowseTitles(toNetflixBrowseContext(context), root, signal)
  },

  openBrowseTitle(title, context, root, signal, assertCurrent, beforeClick) {
    return openBrowseTitle(
      title,
      toNetflixBrowseContext(context),
      root,
      signal,
      assertCurrent,
      beforeClick,
    )
  },

  playPickedMovie,
}

const netflixRuntime: ProviderRuntime = {
  browse: browseCapability,

  id: 'netflix',

  matches(url) {
    return NETFLIX_HOSTS.has(new URL(url).hostname)
  },

  start(callback: PageChangeCallback) {
    onStart(callback)
  },

  stop() {
    clearPlaybackWaiter(new DOMException('The operation was aborted.', 'AbortError'))
    onStop()
  },

  getTitleContext(url) {
    return createNetflixTitleContext(url)
  },

  resolveTitleRoot,

  detectSeries(context, root): DetectionResult {
    const netflixContext = toNetflixTitleContext(context)
    if (netflixContext === null) {
      return { status: 'unconfirmed', titleId: context.titleId, signals: [] }
    }
    return detectSeries(netflixContext, root)
  },

  observeForTitleRoot,
  observeTitleRoot,
  clearObservation: clearTitleObservation,

  async waitForButtonPlacement(
    root: HTMLElement,
    signal: AbortSignal,
  ): Promise<ButtonPlacement | null> {
    const playButton = await waitForElement<HTMLElement>(
      PLAY_BUTTON.selectors,
      5_000,
      root,
      signal,
    )
    if (playButton === null || playButton.parentElement === null) {
      return null
    }

    return {
      spawnRoot: root,
      place(button) {
        const container = playButton.parentElement
        if (container === null || !playButton.isConnected || !root.contains(playButton)) {
          throw new PlaybackResolutionError('Netflix Play button is no longer available')
        }
        button.dataset.provider = 'netflix'
        container.insertBefore(button, playButton.nextSibling)
      },
    }
  },

  async discoverEpisodes(context, root, signal): Promise<SeriesInfo> {
    const catalog = await discoverEpisodes(context.titleId, root, signal)
    return { ...catalog, provider: 'netflix' }
  },

  playEpisode(episode, root, signal, assertCurrent) {
    return playEpisode(episode, root, signal, assertCurrent).then(() => true)
  },

  waitForPlaybackConfirmation(episode, signal): Promise<void> {
    if (playbackWaiter !== null) {
      clearPlaybackWaiter(new DOMException('The operation was aborted.', 'AbortError'))
    }

    if (signal.aborted) {
      return Promise.reject(new DOMException('The operation was aborted.', 'AbortError'))
    }
    return new Promise((resolve, reject) => {
      const abort = (): void => {
        if (playbackWaiter?.episode === episode) {
          clearPlaybackWaiter(new DOMException('The operation was aborted.', 'AbortError'))
        }
      }
      const timer = window.setTimeout(() => {
        if (playbackWaiter?.episode === episode) {
          clearPlaybackWaiter(new PlaybackTimeoutError('Playback did not start'))
        }
      }, PLAYBACK_CONFIRMATION_TIMEOUT_MS)
      playbackWaiter = { episode, signal, timer, resolve, reject, abort }
      signal.addEventListener('abort', abort, { once: true })
    })
  },

  isInternalNavigation() {
    return false
  },

  restartPlayback(_episode, _signal) {
    // Netflix restart is the /watch/-route seek-to-beginning flow.
    return Promise.resolve()
  },

  getPendingPlayback() {
    return null
  },

  resumePendingPlayback(_episode, _root, _signal, _assertCurrent) {
    return Promise.reject(new PlaybackResolutionError('No pending Netflix playback'))
  },
  hasPendingOperation() {
    return false
  },

  resetPendingOperations() {
    // Netflix has no pending markers.
  },

  notifyRouteChange(url) {
    if (new URL(url).pathname.startsWith('/watch/')) {
      clearPlaybackWaiter()
    }
  },
}

export default netflixRuntime

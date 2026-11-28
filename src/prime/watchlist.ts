import {
  BrowseCollectionIncompleteError,
  NoTitlesError,
  TitleOpenError,
  type BrowseCatalog,
  type BrowseContext,
  type BrowseTitle,
} from '../types'
import { getPrimeDetailId, PRIME_HOST } from './routes'
import {
  PRIME_WATCHLIST_ACTIVE_FILTER,
  PRIME_WATCHLIST_CARD,
  PRIME_WATCHLIST_CARD_LINK,
  PRIME_WATCHLIST_END,
  PRIME_WATCHLIST_GRID,
  PRIME_WATCHLIST_ROOT,
  PRIME_WATCHLIST_TITLE,
} from './selectors'

export const WATCHLIST_DEADLINE_MS = 60_000
export const WATCHLIST_STEP_WAIT_MS = 2_000
export const WATCHLIST_STABLE_CHECKS = 3
export const WATCHLIST_OPEN_DEADLINE_MS = 15_000
export const WATCHLIST_ROW_LABEL = 'Watchlist'
const POLL_MS = 100

type WatchlistFilter = 'all' | 'movie' | 'tv'

interface ParsedCard {
  position: number
  id: string
  name: string | null
  entityType: string | null
  entitlement: string | null
}

function abortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError')
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(abortError())
  return new Promise((resolve, reject) => {
    const onAbort = (): void => {
      window.clearTimeout(timer)
      reject(abortError())
    }
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

function isShown(element: HTMLElement): boolean {
  const style = window.getComputedStyle(element)
  const hasBox = [...element.getClientRects()].some((rect) => rect.width > 0 && rect.height > 0)
  return element.isConnected && hasBox && style.display !== 'none' && style.visibility !== 'hidden'
}

export function getWatchlistContext(url: string): BrowseContext | null {
  const parsed = new URL(url)
  if (parsed.hostname !== PRIME_HOST) return null
  const match = parsed.pathname.match(/^\/mystuff\/watchlist(?:\/(all|movie|tv))?\/?$/u)
  if (match === null) return null
  return {
    provider: 'prime-video',
    kind: 'watchlist',
    browseId: (match[1] as WatchlistFilter | undefined) ?? 'all',
    url,
  }
}

export function resolveWatchlistRoot(): HTMLElement | null {
  const roots = [...document.querySelectorAll<HTMLElement>(PRIME_WATCHLIST_ROOT)].filter((root) => (
    isShown(root) && root.querySelector(PRIME_WATCHLIST_GRID) !== null
  ))
  return roots.length === 1 ? roots[0] ?? null : null
}

export function findWatchlistHeading(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>(PRIME_WATCHLIST_TITLE)
}

/** The active filter tab wins; otherwise the route's filter. */
export function getActiveFilter(root: HTMLElement, context: BrowseContext): WatchlistFilter {
  const active = document.querySelector<HTMLElement>(PRIME_WATCHLIST_ACTIVE_FILTER)
    ?? root.querySelector<HTMLElement>(PRIME_WATCHLIST_ACTIVE_FILTER)
  const testId = active?.getAttribute('data-testid') ?? ''
  const match = testId.match(/^offer-filter-(all|movie|tv)-active$/u)
  if (match?.[1] !== undefined) return match[1] as WatchlistFilter
  return context.browseId === 'movie' || context.browseId === 'tv' ? context.browseId : 'all'
}

function cardDetailId(card: Element): string | null {
  const href = card.querySelector(PRIME_WATCHLIST_CARD_LINK)?.getAttribute('href')
  if (href === null || href === undefined) return null
  try {
    return getPrimeDetailId(new URL(href, `https://${PRIME_HOST}`).href)
  } catch {
    return null
  }
}

function parseCard(card: HTMLElement): ParsedCard {
  const position = Number(card.getAttribute('data-card-position'))
  const id = cardDetailId(card)
  if (!Number.isInteger(position) || position < 0 || id === null) {
    throw new BrowseCollectionIncompleteError(
      'unidentifiable-card',
      'A watchlist card has no position or detail ID',
    )
  }
  const name = (card.getAttribute('data-card-title') ?? '').replace(/\s+/gu, ' ').trim()
  return {
    position,
    id,
    name: name === '' ? null : name,
    entityType: card.getAttribute('data-card-entity-type'),
    entitlement: card.getAttribute('data-card-entitlement'),
  }
}

function renderedCards(root: HTMLElement): HTMLElement[] {
  const grid = root.querySelector<HTMLElement>(PRIME_WATCHLIST_GRID)
  return grid === null ? [] : [...grid.querySelectorAll<HTMLElement>(PRIME_WATCHLIST_CARD)]
}

function isEligible(card: ParsedCard, filter: WatchlistFilter): boolean {
  if (card.entitlement === 'Unentitled') return false
  if (filter === 'movie' && card.entityType !== 'Movie') return false
  if (filter === 'tv' && card.entityType !== 'TV Show') return false
  return true
}

function scroller(): Element {
  return document.scrollingElement ?? document.documentElement
}

export async function collectWatchlist(
  context: BrowseContext,
  root: HTMLElement,
  signal: AbortSignal,
): Promise<BrowseCatalog> {
  const deadline = performance.now() + WATCHLIST_DEADLINE_MS
  const origin = scroller().scrollTop
  const byPosition = new Map<number, ParsedCard>()

  const absorb = (): number => {
    let added = 0
    for (const element of renderedCards(root)) {
      const card = parseCard(element)
      const known = byPosition.get(card.position)
      if (known !== undefined && known.id !== card.id) {
        throw new BrowseCollectionIncompleteError(
          'position-gap',
          'Two watchlist cards claim the same position',
        )
      }
      if (known === undefined) {
        byPosition.set(card.position, card)
        added += 1
      }
    }
    return added
  }

  try {
    absorb()
    let stable = 0
    while (stable < WATCHLIST_STABLE_CHECKS) {
      signal.throwIfAborted()
      if (!root.isConnected) {
        throw new BrowseCollectionIncompleteError('root-lost', 'The watchlist was replaced')
      }
      if (performance.now() >= deadline) {
        throw new BrowseCollectionIncompleteError('deadline', 'The watchlist did not finish loading')
      }
      const cards = renderedCards(root)
      const target = cards[cards.length - 1]
        ?? root.querySelector<HTMLElement>(PRIME_WATCHLIST_END)
      target?.scrollIntoView?.({ block: 'end' })
      const until = performance.now() + WATCHLIST_STEP_WAIT_MS
      let added = 0
      while (added === 0 && performance.now() < until) {
        await sleep(POLL_MS, signal)
        added = absorb()
      }
      stable = added === 0 ? stable + 1 : 0
    }

    const count = byPosition.size
    for (let position = 0; position < count; position += 1) {
      if (!byPosition.has(position)) {
        throw new BrowseCollectionIncompleteError(
          'position-gap',
          `Watchlist position ${position} was never rendered`,
        )
      }
    }

    const filter = getActiveFilter(root, context)
    const titles: BrowseTitle[] = []
    const seen = new Set<string>()
    for (let position = 0; position < count; position += 1) {
      const card = byPosition.get(position)!
      if (!isEligible(card, filter) || seen.has(card.id)) continue
      seen.add(card.id)
      titles.push({
        provider: 'prime-video',
        titleId: card.id,
        name: card.name,
        rowLabel: WATCHLIST_ROW_LABEL,
        position: titles.length,
      })
    }
    if (titles.length === 0) {
      throw new NoTitlesError('No eligible titles in the watchlist')
    }
    return {
      provider: 'prime-video',
      browseKey: `prime-video:watchlist:${filter}`,
      titles,
      collectedAt: Date.now(),
    }
  } finally {
    if (!signal.aborted) scroller().scrollTop = origin
  }
}

function findCard(root: HTMLElement, titleId: string): HTMLElement | null {
  for (const card of renderedCards(root)) {
    if (cardDetailId(card) === titleId) {
      return card.querySelector<HTMLElement>(PRIME_WATCHLIST_CARD_LINK)
    }
  }
  return null
}

export async function openWatchlistTitle(
  title: BrowseTitle,
  root: HTMLElement,
  signal: AbortSignal,
  assertCurrent: () => void,
  beforeClick: () => void,
): Promise<void> {
  const deadline = performance.now() + WATCHLIST_OPEN_DEADLINE_MS
  let link = findCard(root, title.titleId)
  while (link === null) {
    signal.throwIfAborted()
    if (performance.now() >= deadline || !root.isConnected) {
      throw new TitleOpenError('card-missing', 'The picked watchlist title is no longer rendered')
    }
    const cards = renderedCards(root)
    cards[cards.length - 1]?.scrollIntoView?.({ block: 'end' })
    await sleep(POLL_MS * 5, signal)
    link = findCard(root, title.titleId)
  }

  link.scrollIntoView?.({ block: 'center' })
  signal.throwIfAborted()
  assertCurrent()
  beforeClick()
  link.click()
}

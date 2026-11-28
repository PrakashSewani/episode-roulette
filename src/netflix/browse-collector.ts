import { logInfo } from '../debug'
import {
  BrowseCollectionIncompleteError,
  NoTitlesError,
  type BrowseCatalog,
  type BrowseCollectionFailureReason,
  type BrowseTitle,
} from '../types'
import type { NetflixBrowseContext } from './browse-routes'
import { resilientQuery } from './dom-utils'
import {
  BROWSE_PAGE_SECTIONS,
  BROWSE_PROGRESS_CARD,
  BROWSE_ROW,
  BROWSE_ROW_HEADING,
  BROWSE_ROW_NEXT,
  BROWSE_ROW_SCROLLER,
  BROWSE_ROW_SLOT,
  BROWSE_TITLE_CARD,
} from './selectors'

export const MY_LIST_HEADING = 'My List'
export const COLLECTION_DEADLINE_MS = 60_000
export const ROW_DEADLINE_MS = 30_000
export const PAGE_WAIT_CAP_MS = 1_500
export const SHORT_ROW_UNCHANGED_CLICKS = 3
/** Genre rows must stop changing for this long before collection reads them. */
export const GENRE_SETTLE_MS = 1_500
/** Upper bound on waiting for genre rows; whatever rendered by then is used. */
export const GENRE_SETTLE_DEADLINE_MS = 8_000
const POLL_MS = 50

interface WindowCard {
  id: string
  name: string | null
}

/** One slot per window position; null marks an empty slot. */
type RowWindow = Array<WindowCard | null>

function abortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError')
}

function fail(reason: BrowseCollectionFailureReason, message: string): never {
  throw new BrowseCollectionIncompleteError(reason, message)
}

export function sleep(ms: number, signal: AbortSignal): Promise<void> {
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

export function normalizeText(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim()
}

function queryAllUnion<T extends Element>(selectors: string[], root: ParentNode): T[] {
  const seen = new Set<T>()
  for (const selector of selectors) {
    for (const match of root.querySelectorAll<T>(selector)) {
      seen.add(match)
    }
  }
  // Preserve document order across selectors.
  return [...seen].sort((a, b) => (
    a === b ? 0 : (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)
  ))
}

/** Parse the Netflix title ID from a card's href; null when absent or malformed. */
export function parseCardId(card: Element): string | null {
  const href = card.getAttribute('href')
  if (href === null || href === '') return null
  let url: URL
  try {
    url = new URL(href, 'https://www.netflix.com')
  } catch {
    return null
  }
  const jbv = url.searchParams.get('jbv')
  if (jbv !== null) {
    return /^\d+$/.test(jbv) ? jbv : null
  }
  const path = url.pathname.match(/^\/(?:title|watch)\/(\d+)(?:\/|$)/)
  return path?.[1] ?? null
}

export function getRows(root: HTMLElement): HTMLElement[] {
  const sections = resilientQuery<HTMLElement>(BROWSE_PAGE_SECTIONS.selectors, root)
  if (sections === null) return []
  return queryAllUnion<HTMLElement>(BROWSE_ROW.selectors, sections)
}

export function getRowHeading(row: HTMLElement): string {
  return normalizeText(resilientQuery(BROWSE_ROW_HEADING.selectors, row)?.textContent)
}

function isProgressRow(row: HTMLElement): boolean {
  return BROWSE_PROGRESS_CARD.selectors.some((selector) => row.querySelector(selector) !== null)
}

/**
 * The rows a surface collects: the unique "My List" row, or every genre row
 * except Continue Watching.
 */
export function getEligibleRows(
  context: NetflixBrowseContext,
  root: HTMLElement,
): HTMLElement[] {
  const rows = getRows(root)
  if (context.kind === 'my-list') {
    const myList = rows.filter((row) => getRowHeading(row) === MY_LIST_HEADING)
    if (myList.length !== 1) {
      fail('row-missing', `Expected one "${MY_LIST_HEADING}" row, found ${myList.length}`)
    }
    return myList
  }
  return rows.filter((row) => !isProgressRow(row))
}

/** Read the row's current slot window in slot order. Throws on an unidentifiable card. */
export function readWindow(row: HTMLElement): RowWindow {
  const scroller = resilientQuery<HTMLElement>(BROWSE_ROW_SCROLLER.selectors, row) ?? row
  const slots = queryAllUnion<HTMLElement>(BROWSE_ROW_SLOT.selectors, scroller)
  const containers: HTMLElement[] = slots.length > 0
    ? [...slots].sort((a, b) => (
      Number(a.getAttribute('data-virtual-slot')) - Number(b.getAttribute('data-virtual-slot'))
    ))
    : queryAllUnion<HTMLElement>(BROWSE_TITLE_CARD.selectors, scroller)

  return containers.map((container) => {
    const card = BROWSE_TITLE_CARD.selectors.some((selector) => container.matches(selector))
      ? container
      : queryAllUnion<HTMLElement>(BROWSE_TITLE_CARD.selectors, container)[0]
    if (card === undefined) return null
    const id = parseCardId(card)
    if (id === null) {
      fail('unidentifiable-card', 'A browse card has no parsable title ID')
    }
    const label = normalizeText(card.getAttribute('aria-label'))
    return { id, name: label === '' ? null : label }
  })
}

function windowSignature(window: RowWindow): string {
  return window.map((slot) => slot?.id ?? '-').join(',')
}

export function resolveNextButton(row: HTMLElement): HTMLButtonElement | null {
  return resilientQuery<HTMLButtonElement>(BROWSE_ROW_NEXT.selectors, row)
}

/** Wait until the row's window signature differs from `previous`, or the cap passes. */
export async function waitForWindowChange(
  row: HTMLElement,
  previous: string,
  capMs: number,
  signal: AbortSignal,
): Promise<RowWindow> {
  const until = performance.now() + capMs
  for (;;) {
    const current = readWindow(row)
    if (windowSignature(current) !== previous || performance.now() >= until) {
      return current
    }
    await sleep(POLL_MS, signal)
  }
}

export interface RowCycle {
  order: string[]
  names: Map<string, string | null>
}

class CycleTracker {
  readonly next = new Map<string, string>()
  readonly order: string[] = []
  readonly names = new Map<string, string | null>()

  observe(window: RowWindow): void {
    for (let index = 0; index < window.length; index += 1) {
      const card = window[index]
      if (card === null || card === undefined) continue
      if (!this.names.has(card.id)) {
        this.names.set(card.id, card.name)
        this.order.push(card.id)
      }
      const following = window[index + 1]
      if (following === null || following === undefined) continue
      const known = this.next.get(card.id)
      if (known !== undefined && known !== following.id) {
        fail('sequence-conflict', 'A browse row has conflicting title order')
      }
      this.next.set(card.id, following.id)
    }
  }

  isClosed(): boolean {
    const start = this.order[0]
    if (start === undefined) return false
    let current = start
    for (let visited = 1; visited <= this.order.length; visited += 1) {
      const following = this.next.get(current)
      if (following === undefined) return false
      if (following === start) return visited === this.order.length
      current = following
    }
    return false
  }
}

/** Page one wrapping carousel row until its circular order closes. */
export async function collectRow(
  row: HTMLElement,
  root: HTMLElement,
  deadline: number,
  signal: AbortSignal,
): Promise<RowCycle> {
  const rowDeadline = Math.min(deadline, performance.now() + ROW_DEADLINE_MS)
  const tracker = new CycleTracker()
  let current = readWindow(row)
  tracker.observe(current)
  let unchanged = 0
  let clicked = false

  while (!tracker.isClosed()) {
    signal.throwIfAborted()
    if (!root.isConnected || !row.isConnected) {
      fail('root-lost', 'The browse page was replaced during collection')
    }
    if (performance.now() >= rowDeadline) {
      fail('deadline', `Row "${getRowHeading(row)}" did not complete in time`)
    }
    const next = resolveNextButton(row)
    if (next === null) {
      if (clicked) fail('row-missing', `Row "${getRowHeading(row)}" lost its paging control`)
      // A row without paging renders everything it has.
      break
    }
    next.click()
    clicked = true
    const signature = windowSignature(current)
    current = await waitForWindowChange(row, signature, PAGE_WAIT_CAP_MS, signal)
    if (windowSignature(current) === signature) {
      unchanged += 1
      if (unchanged >= SHORT_ROW_UNCHANGED_CLICKS) break
      continue
    }
    unchanged = 0
    tracker.observe(current)
  }

  return { order: tracker.order, names: tracker.names }
}

/**
 * Genre pages: wait until Netflix stops adding rows on its own (no scrolling),
 * so the pick covers every row the page rendered. Live 2026-11-29: genre 83
 * grew 7 → 15 → 23 rows within ~3 s at the top of the page and then held.
 */
async function waitForGenreRowsToSettle(root: HTMLElement, signal: AbortSignal): Promise<void> {
  const deadline = performance.now() + GENRE_SETTLE_DEADLINE_MS
  let count = getRows(root).length
  let stableSince = performance.now()
  for (;;) {
    if (!root.isConnected) fail('root-lost', 'The browse page was replaced during collection')
    const now = performance.now()
    if (count > 0 && now - stableSince >= GENRE_SETTLE_MS) return
    if (now >= deadline) {
      if (count > 0) return
      fail('row-missing', 'No genre rows appeared')
    }
    await sleep(POLL_MS, signal)
    const next = getRows(root).length
    if (next !== count) {
      count = next
      stableSince = performance.now()
    }
  }
}

/** Every title card currently mounted in a row, in document order. */
export function readMountedTitles(row: HTMLElement): WindowCard[] {
  const cards: WindowCard[] = []
  for (const card of queryAllUnion<HTMLElement>(BROWSE_TITLE_CARD.selectors, row)) {
    const id = parseCardId(card)
    if (id === null) continue
    const name = normalizeText(card.getAttribute('aria-label'))
    cards.push({ id, name: name === '' ? null : name })
  }
  return cards
}

/**
 * Genre collection reads only what Netflix already rendered: no page
 * scrolling and no carousel paging. Paging every row (48 rows on genre 83,
 * some with 145+ titles) overloaded the page and failed in production.
 */
async function collectGenreRows(
  context: NetflixBrowseContext,
  root: HTMLElement,
  signal: AbortSignal,
): Promise<{ rows: HTMLElement[]; cycles: RowCycle[] }> {
  await waitForGenreRowsToSettle(root, signal)
  const rows = getEligibleRows(context, root)
  const cycles = rows.map((row): RowCycle => {
    const order: string[] = []
    const names = new Map<string, string>()
    for (const card of readMountedTitles(row)) {
      if (names.has(card.id) || order.includes(card.id)) continue
      order.push(card.id)
      if (card.name !== null) names.set(card.id, card.name)
    }
    return { order, names }
  })
  return { rows, cycles }
}

function linkedController(signal: AbortSignal): AbortController {
  const controller = new AbortController()
  if (signal.aborted) controller.abort()
  else signal.addEventListener('abort', () => controller.abort(), { once: true })
  return controller
}

export async function collectBrowseTitles(
  context: NetflixBrowseContext,
  root: HTMLElement,
  signal: AbortSignal,
): Promise<BrowseCatalog> {
  const deadline = performance.now() + COLLECTION_DEADLINE_MS

  let rows: HTMLElement[]
  let cycles: RowCycle[]
  if (context.kind === 'genre') {
    ({ rows, cycles } = await collectGenreRows(context, root, signal))
  } else {
    rows = getEligibleRows(context, root)
    const inner = linkedController(signal)
    try {
      cycles = await Promise.all(
        rows.map((row) => collectRow(row, root, deadline, inner.signal)),
      )
    } finally {
      inner.abort()
    }
  }
  {

    const titles: BrowseTitle[] = []
    const seen = new Set<string>()
    cycles.forEach((cycle, rowIndex) => {
      const rowLabel = getRowHeading(rows[rowIndex]!)
      for (const id of cycle.order) {
        if (seen.has(id)) continue
        seen.add(id)
        titles.push({
          provider: 'netflix',
          titleId: id,
          name: cycle.names.get(id) ?? null,
          rowLabel,
          position: titles.length,
        })
      }
    })

    if (titles.length === 0) {
      throw new NoTitlesError('No titles found on this page')
    }

    logInfo('Browse titles collected', {
      kind: context.kind,
      browseId: context.browseId,
      rows: rows.length,
      titles: titles.length,
    })
    return {
      provider: 'netflix',
      browseKey: `netflix:${context.kind}:${context.browseId}`,
      titles,
      collectedAt: Date.now(),
    }
  }
}

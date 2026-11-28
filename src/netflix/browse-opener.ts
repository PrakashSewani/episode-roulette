import { TitleOpenError, type BrowseTitle } from '../types'
import {
  getEligibleRows,
  getRowHeading,
  PAGE_WAIT_CAP_MS,
  parseCardId,
  readWindow,
  resolveNextButton,
  waitForWindowChange,
} from './browse-collector'
import type { NetflixBrowseContext } from './browse-routes'
import { BROWSE_TITLE_CARD } from './selectors'

export const OPEN_DEADLINE_MS = 15_000

function findMountedCard(rows: HTMLElement[], titleId: string): HTMLElement | null {
  for (const row of rows) {
    for (const selector of BROWSE_TITLE_CARD.selectors) {
      for (const card of row.querySelectorAll<HTMLElement>(selector)) {
        if (card.isConnected && parseCardId(card) === titleId) {
          return card
        }
      }
    }
  }
  return null
}

function signatureOf(row: HTMLElement): string {
  return readWindow(row).map((slot) => slot?.id ?? '-').join(',')
}

export async function openBrowseTitle(
  title: BrowseTitle,
  context: NetflixBrowseContext,
  root: HTMLElement,
  signal: AbortSignal,
  assertCurrent: () => void,
  beforeClick: () => void,
): Promise<void> {
  const deadline = performance.now() + OPEN_DEADLINE_MS
  let rows: HTMLElement[]
  try {
    rows = getEligibleRows(context, root)
  } catch {
    throw new TitleOpenError('card-missing', 'The picked title row is no longer available')
  }

  let card = findMountedCard(rows, title.titleId)
  if (card === null) {
    const row = rows.find((candidate) => getRowHeading(candidate) === title.rowLabel)
    if (row === undefined) {
      throw new TitleOpenError('card-missing', 'The picked title row is no longer available')
    }
    const firstSeen = new Set<string>()
    while (card === null) {
      signal.throwIfAborted()
      if (performance.now() >= deadline) {
        throw new TitleOpenError('card-missing', 'The picked title did not come into view')
      }
      const signature = signatureOf(row)
      // One full cycle without the title means it is gone.
      if (firstSeen.has(signature)) {
        throw new TitleOpenError('card-missing', 'The picked title is no longer in its row')
      }
      firstSeen.add(signature)
      const next = resolveNextButton(row)
      if (next === null) {
        throw new TitleOpenError('card-missing', 'The picked title row cannot be paged')
      }
      next.click()
      await waitForWindowChange(row, signature, PAGE_WAIT_CAP_MS, signal)
      card = findMountedCard([row], title.titleId)
    }
  }

  card.scrollIntoView?.({ block: 'center' })
  signal.throwIfAborted()
  assertCurrent()
  beforeClick()
  card.click()
}

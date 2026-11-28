/**
 * Netflix browse-page fixtures modelled on the live DOM observed 2026-11-28
 * (docs/selectors-reference.md, "Netflix Browse Observation").
 *
 * A row is a wrapping carousel: a recycled window of `[data-virtual-slot]`
 * slots shows a contiguous slice of a circular title list, and the native
 * right button advances the slice. Short rows (no more titles than the window)
 * render every title once and do not move.
 */

export interface FixtureTitle {
  id: string
  name?: string
  /** Render a card whose href has no parsable ID. */
  broken?: boolean
}

export interface CarouselOptions {
  heading: string
  titles: FixtureTitle[]
  cardType?: 'standard-card' | 'ranked-card' | 'progress-card'
  windowSize?: number
  pageSize?: number
  /** Empty slots before the first card on the initial render (observed live). */
  leadingEmpty?: number
  /** Delay before a right-button click re-renders; 0 re-renders synchronously. */
  renderDelayMs?: number
  /** Right button exists but never advances. */
  stuck?: boolean
  withNextButton?: boolean
}

export interface CarouselRow {
  section: HTMLElement
  nextButton: HTMLButtonElement | null
  clicks: () => number
}

let rowCounter = 0

function createCard(title: FixtureTitle, cardType: string): HTMLAnchorElement {
  const card = document.createElement('a')
  card.dataset.uia = cardType
  card.setAttribute('href', title.broken === true ? '/browse' : `/browse?jbv=${title.id}`)
  card.setAttribute('aria-label', title.name ?? `Title ${title.id}`)
  card.tabIndex = -1
  return card
}

export function createCarouselRow(options: CarouselOptions): CarouselRow {
  const {
    heading,
    titles,
    cardType = 'standard-card',
    windowSize = 14,
    pageSize = 4,
    leadingEmpty = 0,
    renderDelayMs = 0,
    stuck = false,
    withNextButton = true,
  } = options

  const section = document.createElement('section')
  section.className = 'carousel-row'
  section.dataset.uia = `carousel-row-section-${rowCounter}`
  rowCounter += 1

  const header = document.createElement('div')
  const h2 = document.createElement('h2')
  h2.textContent = heading
  header.append(h2)

  const scroller = document.createElement('div')
  scroller.dataset.uia = 'carousel-scroller'
  const strip = document.createElement('div')
  scroller.append(strip)

  let offset = 0
  let first = true
  let clickCount = 0
  const isShort = titles.length <= windowSize

  function render(): void {
    strip.replaceChildren()
    const slots = isShort ? titles.length + (first ? leadingEmpty : 0) : windowSize
    for (let index = 0; index < slots; index += 1) {
      const slot = document.createElement('div')
      slot.setAttribute('data-virtual-slot', String(index))
      const empty = first && index < leadingEmpty
      if (!empty && titles.length > 0) {
        const position = isShort
          ? index - (first ? leadingEmpty : 0)
          : (offset + index - (first ? leadingEmpty : 0)) % titles.length
        const title = titles[(position + titles.length) % titles.length]!
        const wrapper = document.createElement('div')
        wrapper.append(createCard(title, cardType))
        slot.append(wrapper)
      }
      strip.append(slot)
    }
  }
  render()

  let nextButton: HTMLButtonElement | null = null
  if (withNextButton) {
    nextButton = document.createElement('button')
    nextButton.type = 'button'
    nextButton.dataset.uia = 'carousel-hawkins-right-button'
    nextButton.setAttribute('aria-label', 'See more titles')
    nextButton.addEventListener('click', () => {
      clickCount += 1
      if (stuck || isShort) return
      const advance = (): void => {
        if (first) {
          first = false
          offset = Math.max(0, pageSize - leadingEmpty)
        } else {
          offset = (offset + pageSize) % titles.length
        }
        render()
      }
      if (renderDelayMs === 0) advance()
      else window.setTimeout(advance, renderDelayMs)
    })
    scroller.append(nextButton)
  }

  section.append(header, scroller)
  return { section, nextButton, clicks: () => clickCount }
}

export interface MyNetflixOptions {
  myList?: FixtureTitle[]
  /** Extra rows; defaults to a Continue Watching row and a Watch It Again row. */
  otherRows?: CarouselOptions[]
  myListRowOptions?: Partial<CarouselOptions>
  /** Number of rows headed "My List" (0 or 2 exercise row-missing). */
  myListRowCount?: number
}

export interface BrowsePage {
  page: HTMLElement
  sections: HTMLElement
  rows: CarouselRow[]
}

export function createMyNetflixPage(options: MyNetflixOptions = {}): BrowsePage {
  const {
    myList = defaultTitles('m', 20),
    otherRows = [
      { heading: 'Continue Watching', titles: defaultTitles('cw', 3), cardType: 'progress-card' },
      { heading: 'Watch It Again', titles: defaultTitles('wa', 6) },
    ],
    myListRowOptions = {},
    myListRowCount = 1,
  } = options

  const page = document.createElement('div')
  page.dataset.uia = 'my-netflix'
  const sections = document.createElement('div')
  sections.dataset.uia = 'browse-page-sections'
  page.append(sections)

  const rows: CarouselRow[] = []
  const [continueWatching, ...rest] = otherRows
  if (continueWatching !== undefined) rows.push(createCarouselRow(continueWatching))
  for (let index = 0; index < myListRowCount; index += 1) {
    rows.push(createCarouselRow({ heading: 'My List', titles: myList, ...myListRowOptions }))
  }
  for (const row of rest) rows.push(createCarouselRow(row))
  sections.append(...rows.map((row) => row.section))
  return { page, sections, rows }
}

export interface GenrePageOptions {
  title?: string
  withHeader?: boolean
  /** Rows rendered before any lazy loading. */
  initialRows: CarouselOptions[]
  /** Batches appended each time the sentinel is scrolled into view. */
  lazyBatches?: CarouselOptions[][]
  /** Sentinel stays forever and stops appending. */
  stuckSentinel?: boolean
  batchDelayMs?: number
}

export function createGenrePage(options: GenrePageOptions): BrowsePage & {
  sentinelScrolls: () => number
} {
  const {
    title = 'TV Shows',
    withHeader = true,
    initialRows,
    lazyBatches = [],
    stuckSentinel = false,
    batchDelayMs = 100,
  } = options

  const page = document.createElement('div')
  page.dataset.uia = 'genre-page'

  if (withHeader) {
    const header = document.createElement('div')
    header.dataset.uia = 'page-header'
    const h1 = document.createElement('h1')
    h1.dataset.uia = 'page-header+title'
    h1.textContent = title
    const menu = document.createElement('button')
    menu.dataset.uia = 'genre-menu-button+trigger'
    menu.textContent = 'Genres'
    header.append(h1, menu)
    page.append(header)
  }

  const billboard = document.createElement('div')
  billboard.dataset.uia = 'billboard'
  const sections = document.createElement('div')
  sections.dataset.uia = 'browse-page-sections'
  sections.append(billboard)
  page.append(sections)

  const rows: CarouselRow[] = initialRows.map((row) => createCarouselRow(row))
  sections.append(...rows.map((row) => row.section))

  let scrolls = 0
  let batchIndex = 0
  if (lazyBatches.length > 0 || stuckSentinel) {
    const sentinel = document.createElement('div')
    sentinel.dataset.uia = 'browse-page+sentinel'
    ;(sentinel as HTMLElement & { scrollIntoView: () => void }).scrollIntoView = () => {
      scrolls += 1
      if (stuckSentinel) return
      window.setTimeout(() => {
        const batch = lazyBatches[batchIndex]
        if (batch === undefined) return
        batchIndex += 1
        const added = batch.map((row) => createCarouselRow(row))
        rows.push(...added)
        for (const row of added) sections.insertBefore(row.section, sentinel)
        if (batchIndex >= lazyBatches.length) sentinel.remove()
      }, batchDelayMs)
    }
    sections.append(sentinel)
  }

  return { page, sections, rows, sentinelScrolls: () => scrolls }
}

export function defaultTitles(prefix: string, count: number): FixtureTitle[] {
  // Numeric IDs are required; the prefix only keeps fixtures distinct.
  const base = [...prefix].reduce((sum, char) => sum * 31 + char.charCodeAt(0), 7) % 9000 + 1000
  return Array.from({ length: count }, (_, index) => ({
    id: `${base}${String(index).padStart(3, '0')}`,
    name: `${prefix.toUpperCase()} ${index}`,
  }))
}

export function idsOf(titles: FixtureTitle[]): string[] {
  return titles.map((title) => title.id)
}

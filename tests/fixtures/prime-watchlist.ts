/**
 * Prime Video watchlist fixtures modelled on the live DOM observed 2026-11-28
 * (docs/selectors-reference.md, "Prime Video Watchlist Observation").
 */

export interface WatchlistCard {
  id: string
  title: string
  type: 'Movie' | 'TV Show'
  /** Omit to model the observed card without an entitlement attribute. */
  entitlement?: 'Entitled' | 'Unentitled'
  /** Override the absolute position (to model gaps). */
  position?: number
  broken?: boolean
}

export interface WatchlistOptions {
  cards: WatchlistCard[]
  /** Cards appended when the last card is scrolled into view. */
  lazyPages?: WatchlistCard[][]
  activeFilter?: 'all' | 'movie' | 'tv'
  withHeading?: boolean
  pageDelayMs?: number
}

export interface WatchlistPage {
  wrapper: HTMLElement
  root: HTMLElement
  list: HTMLElement
}

function createCard(card: WatchlistCard, position: number): HTMLElement {
  const article = document.createElement('article')
  article.dataset.testid = 'card'
  article.setAttribute('role', 'listitem')
  article.setAttribute('data-card-title', card.title)
  article.setAttribute('data-card-entity-type', card.type)
  article.setAttribute('data-card-position', String(card.position ?? position))
  if (card.entitlement !== undefined) {
    article.setAttribute('data-card-entitlement', card.entitlement)
  }
  const section = document.createElement('section')
  section.dataset.testid = 'card-section'
  const packshot = document.createElement('div')
  packshot.dataset.testid = 'packshot'
  const hover = document.createElement('button')
  hover.setAttribute('aria-label', card.title)
  const link = document.createElement('a')
  link.setAttribute('href', card.broken === true ? '/mystuff' : `/detail/${card.id}?ref_=atv_hm_wat_c_x`)
  link.tabIndex = -1
  link.textContent = card.title
  packshot.append(hover, link)
  section.append(packshot)
  article.append(section)
  return article
}

export function createWatchlistPage(options: WatchlistOptions): WatchlistPage {
  const { cards, lazyPages = [], activeFilter = 'all', withHeading = true, pageDelayMs = 300 } = options

  const wrapper = document.createElement('div')
  wrapper.dataset.testid = 'DVWebNode-mystuff-wrapper'
  const root = document.createElement('main')
  root.dataset.testid = 'my-stuff-watchlist'

  if (withHeading) {
    const header = document.createElement('div')
    const heading = document.createElement('h1')
    heading.dataset.testid = 'page-title'
    heading.textContent = 'Watchlist'
    header.append(heading)
    root.append(header)
  }

  const filters = document.createElement('nav')
  for (const filter of ['all', 'movie', 'tv'] as const) {
    const tab = document.createElement('a')
    tab.dataset.testid = filter === activeFilter ? `offer-filter-${filter}-active` : `offer-filter-${filter}`
    tab.setAttribute('href', `/mystuff/watchlist/${filter}/?ref_=atv_mys_wl_tab`)
    filters.append(tab)
  }
  root.append(filters)

  const grid = document.createElement('div')
  grid.dataset.testid = 'grid-container'
  const controller = document.createElement('div')
  controller.dataset.testid = 'grid-mini-details-controller'
  const list = document.createElement('ul')
  controller.append(list)
  grid.append(controller)
  root.append(grid)

  const clearance = document.createElement('div')
  clearance.dataset.testid = 'page-clearance'
  root.append(clearance)
  wrapper.append(root)

  let rendered = 0
  let pageIndex = 0
  const append = (page: WatchlistCard[]): void => {
    for (const card of page) {
      const element = createCard(card, rendered)
      rendered += 1
      ;(element as HTMLElement & { scrollIntoView: () => void }).scrollIntoView = () => {
        const next = lazyPages[pageIndex]
        if (next === undefined || element !== list.lastElementChild) return
        pageIndex += 1
        window.setTimeout(() => append(next), pageDelayMs)
      }
      list.append(element)
    }
  }
  append(cards)

  return { wrapper, root, list }
}

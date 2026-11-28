import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createWatchlistPage, type WatchlistCard } from '../fixtures/prime-watchlist'
import {
  collectWatchlist,
  getWatchlistContext,
  openWatchlistTitle,
  resolveWatchlistRoot,
} from '../../src/prime/watchlist'
import {
  BrowseCollectionIncompleteError,
  NoTitlesError,
  type BrowseContext,
} from '../../src/types'

const OBSERVED: WatchlistCard[] = [
  { id: '0FFJSWO5UKIK2H559DVQTBNL3R', title: "That '70s Show Season 1", type: 'TV Show' },
  { id: '0JP2YUWYYUI1Q2NN73XBXXXC2T', title: 'Tumbbad', type: 'Movie', entitlement: 'Entitled' },
  { id: '0JXD0AH6W6QG8UI6NH7MQHOZK7', title: 'IF', type: 'Movie', entitlement: 'Unentitled' },
  { id: '0N376V6Y5CZUAYUMX5ARI8JLVT', title: 'Spy', type: 'Movie', entitlement: 'Entitled' },
  { id: '0PM7SS35EDTB1GS8BK5PC87KIF', title: 'Mohalla Assi', type: 'Movie', entitlement: 'Entitled' },
]

function context(browseId = 'all'): BrowseContext {
  return { provider: 'prime-video', kind: 'watchlist', browseId, url: 'https://www.primevideo.com/mystuff/watchlist' }
}

async function settle<T>(promise: Promise<T>): Promise<T> {
  let done = false
  let value: T | undefined
  let failure: unknown
  promise.then((result) => { done = true; value = result }, (error: unknown) => { done = true; failure = error })
  for (let elapsed = 0; elapsed < 90_000 && !done; elapsed += 100) {
    await vi.advanceTimersByTimeAsync(100)
  }
  if (!done) throw new Error('Promise did not settle')
  if (failure !== undefined) throw failure
  return value as T
}

function generated(prefix: string, count: number): WatchlistCard[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `${prefix}${String(index).padStart(4, '0')}`,
    title: `${prefix} ${index}`,
    type: index % 2 === 0 ? 'Movie' : 'TV Show',
    entitlement: 'Entitled',
  }))
}

describe('Prime watchlist routes and root', () => {
  it.each([
    ['https://www.primevideo.com/mystuff/watchlist', 'all'],
    ['https://www.primevideo.com/mystuff/watchlist/', 'all'],
    ['https://www.primevideo.com/mystuff/watchlist/all/?ref_=atv_mys_wl_tab', 'all'],
    ['https://www.primevideo.com/mystuff/watchlist/movie/', 'movie'],
    ['https://www.primevideo.com/mystuff/watchlist/tv/?sort=TITLE_ASC', 'tv'],
  ])('recognises %s', (url, browseId) => {
    expect(getWatchlistContext(url)).toMatchObject({ provider: 'prime-video', kind: 'watchlist', browseId })
  })

  it.each([
    'https://www.primevideo.com/mystuff',
    'https://www.primevideo.com/detail/0JP2YUWYYUI1Q2NN73XBXXXC2T',
    'https://www.primevideo.com/collection/Movies',
    'https://www.netflix.com/mystuff/watchlist',
  ])('ignores %s', (url) => {
    expect(getWatchlistContext(url)).toBeNull()
  })

  it('resolves only a unique visible watchlist root with a grid', () => {
    const page = createWatchlistPage({ cards: OBSERVED })
    document.body.append(page.wrapper)
    expect(resolveWatchlistRoot()).toBe(page.root)

    document.body.append(createWatchlistPage({ cards: OBSERVED }).wrapper)
    expect(resolveWatchlistRoot()).toBeNull()
  })
})

describe('collectWatchlist', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('keeps entitled and unattributed cards and drops Unentitled ones', async () => {
    const page = createWatchlistPage({ cards: OBSERVED })
    document.body.append(page.wrapper)

    const catalog = await settle(collectWatchlist(context(), page.root, new AbortController().signal))
    expect(catalog.titles.map((title) => title.name)).toEqual([
      "That '70s Show Season 1", 'Tumbbad', 'Spy', 'Mohalla Assi',
    ])
    expect(catalog.titles.every((title) => title.provider === 'prime-video')).toBe(true)
  })

  it('scopes the pick to the active Movies or TV shows filter', async () => {
    const movies = createWatchlistPage({ cards: OBSERVED, activeFilter: 'movie' })
    document.body.append(movies.wrapper)
    const movieCatalog = await settle(collectWatchlist(context('all'), movies.root, new AbortController().signal))
    expect(movieCatalog.titles.map((title) => title.name)).toEqual(['Tumbbad', 'Spy', 'Mohalla Assi'])

    document.body.replaceChildren()
    const tv = createWatchlistPage({ cards: OBSERVED, activeFilter: 'tv' })
    document.body.append(tv.wrapper)
    const tvCatalog = await settle(collectWatchlist(context('tv'), tv.root, new AbortController().signal))
    expect(tvCatalog.titles.map((title) => title.name)).toEqual(["That '70s Show Season 1"])
  })

  it('loads lazily appended pages before declaring the watchlist complete', async () => {
    const first = generated('A', 20)
    const second = generated('B', 20)
    const page = createWatchlistPage({ cards: first, lazyPages: [second] })
    document.body.append(page.wrapper)

    const catalog = await settle(collectWatchlist(context(), page.root, new AbortController().signal))
    expect(catalog.titles).toHaveLength(40)
  })

  it('fails on a position gap instead of picking from a partial list', async () => {
    const cards = generated('G', 4)
    cards[3] = { ...cards[3]!, position: 7 }
    const page = createWatchlistPage({ cards })
    document.body.append(page.wrapper)

    const error = await settle(collectWatchlist(context(), page.root, new AbortController().signal))
      .catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(BrowseCollectionIncompleteError)
    expect((error as BrowseCollectionIncompleteError).reason).toBe('position-gap')
  })

  it('fails on a card without a detail link', async () => {
    const cards = generated('U', 3)
    cards[1] = { ...cards[1]!, broken: true }
    const page = createWatchlistPage({ cards })
    document.body.append(page.wrapper)

    const error = await settle(collectWatchlist(context(), page.root, new AbortController().signal))
      .catch((caught: unknown) => caught)
    expect((error as BrowseCollectionIncompleteError).reason).toBe('unidentifiable-card')
  })

  it('rejects a watchlist with no eligible titles', async () => {
    const page = createWatchlistPage({ cards: [OBSERVED[2]!] })
    document.body.append(page.wrapper)
    const error = await settle(collectWatchlist(context(), page.root, new AbortController().signal))
      .catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(NoTitlesError)
  })
})

describe('openWatchlistTitle', () => {
  it('arms the intent, then clicks the picked card link', async () => {
    const page = createWatchlistPage({ cards: OBSERVED })
    document.body.append(page.wrapper)
    const order: string[] = []
    page.root.addEventListener('click', (event) => {
      event.preventDefault()
      order.push(`click:${(event.target as Element).getAttribute('href')}`)
    })

    await openWatchlistTitle(
      { provider: 'prime-video', titleId: OBSERVED[1]!.id, name: 'Tumbbad', rowLabel: 'Watchlist', position: 1 },
      page.root,
      new AbortController().signal,
      () => order.push('assert'),
      () => order.push('arm'),
    )
    expect(order).toEqual(['assert', 'arm', `click:/detail/${OBSERVED[1]!.id}?ref_=atv_hm_wat_c_x`])
  })

  it('never arms or clicks when stale', async () => {
    const page = createWatchlistPage({ cards: OBSERVED })
    document.body.append(page.wrapper)
    const arm = vi.fn()
    const onClick = vi.fn((event: Event) => event.preventDefault())
    page.root.addEventListener('click', onClick)

    await expect(openWatchlistTitle(
      { provider: 'prime-video', titleId: OBSERVED[1]!.id, name: null, rowLabel: 'Watchlist', position: 1 },
      page.root,
      new AbortController().signal,
      () => { throw new DOMException('stale', 'AbortError') },
      arm,
    )).rejects.toMatchObject({ name: 'AbortError' })
    expect(arm).not.toHaveBeenCalled()
    expect(onClick).not.toHaveBeenCalled()
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  createCarouselRow,
  createGenrePage,
  createMyNetflixPage,
  defaultTitles,
  idsOf,
} from '../fixtures/browse-page'
import { collectBrowseTitles, collectRow } from '../../src/netflix/browse-collector'
import type { NetflixBrowseContext } from '../../src/netflix/browse-routes'
import { BrowseCollectionIncompleteError, NoTitlesError } from '../../src/types'

const MY_LIST: NetflixBrowseContext = {
  kind: 'my-list',
  browseId: 'my-list',
  url: 'https://www.netflix.com/browse/my-list',
}
const GENRE: NetflixBrowseContext = {
  kind: 'genre',
  browseId: '83',
  url: 'https://www.netflix.com/browse/genre/83',
}

async function settle<T>(promise: Promise<T>, maxMs = 120_000): Promise<T> {
  let done = false
  let value: T | undefined
  let failure: unknown
  promise.then(
    (result) => { done = true; value = result },
    (error: unknown) => { done = true; failure = error },
  )
  for (let elapsed = 0; elapsed < maxMs && !done; elapsed += 50) {
    await vi.advanceTimersByTimeAsync(50)
  }
  if (!done) throw new Error('Promise did not settle')
  if (failure !== undefined) throw failure
  return value as T
}

async function expectReason(promise: Promise<unknown>, reason: string): Promise<void> {
  const error = await settle(promise).then(() => null, (caught: unknown) => caught)
  expect(error).toBeInstanceOf(BrowseCollectionIncompleteError)
  expect((error as BrowseCollectionIncompleteError).reason).toBe(reason)
}

describe('browse collector', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('pages the wrapping My List row and collects every title exactly once', async () => {
    const titles = defaultTitles('m', 55)
    const { page, rows } = createMyNetflixPage({
      myList: titles,
      myListRowOptions: { leadingEmpty: 5 },
    })
    document.body.append(page)

    const catalog = await settle(
      collectBrowseTitles(MY_LIST, page, new AbortController().signal),
    )

    expect(catalog.titles.map((title) => title.titleId).sort()).toEqual(idsOf(titles).sort())
    expect(new Set(catalog.titles.map((title) => title.titleId)).size).toBe(55)
    expect(catalog.titles.every((title) => title.rowLabel === 'My List')).toBe(true)
    expect(catalog.titles[0]?.name).toBe('M 0')
    // Only the My List row was paged.
    expect(rows[0]?.clicks()).toBe(0)
    expect(rows[2]?.clicks()).toBe(0)
  })

  it('closes a row whose whole cycle fits inside one window plus wrap', async () => {
    const titles = defaultTitles('w', 16)
    const row = createCarouselRow({ heading: 'Row', titles, windowSize: 14, pageSize: 4 })
    const host = document.createElement('div')
    host.append(row.section)
    document.body.append(host)

    const cycle = await settle(collectRow(row.section, host, performance.now() + 60_000,
      new AbortController().signal))
    expect(cycle.order.sort()).toEqual(idsOf(titles).sort())
  })

  it('completes short rows through the unchanged-window rule', async () => {
    const titles = defaultTitles('s', 1)
    const { page } = createMyNetflixPage({ myList: titles })
    document.body.append(page)

    const catalog = await settle(
      collectBrowseTitles(MY_LIST, page, new AbortController().signal),
    )
    expect(catalog.titles.map((title) => title.titleId)).toEqual(idsOf(titles))
  })

  it('waits for delayed carousel renders between pages', async () => {
    const titles = defaultTitles('d', 30)
    const { page } = createMyNetflixPage({ myList: titles, myListRowOptions: { renderDelayMs: 400 } })
    document.body.append(page)

    const catalog = await settle(
      collectBrowseTitles(MY_LIST, page, new AbortController().signal),
    )
    expect(catalog.titles).toHaveLength(30)
  })

  it('fails with row-missing when there is no My List row or more than one', async () => {
    const none = createMyNetflixPage({ myListRowCount: 0 })
    document.body.append(none.page)
    await expectReason(collectBrowseTitles(MY_LIST, none.page, new AbortController().signal), 'row-missing')

    document.body.replaceChildren()
    const two = createMyNetflixPage({ myListRowCount: 2 })
    document.body.append(two.page)
    await expectReason(collectBrowseTitles(MY_LIST, two.page, new AbortController().signal), 'row-missing')
  })

  it('fails atomically on a card without a parsable title ID', async () => {
    const titles = defaultTitles('b', 20)
    titles[17] = { id: '0', broken: true }
    const { page } = createMyNetflixPage({ myList: titles })
    document.body.append(page)
    await expectReason(
      collectBrowseTitles(MY_LIST, page, new AbortController().signal),
      'unidentifiable-card',
    )
  })

  it('fails on a title repeated inside one row instead of guessing its order', async () => {
    const titles = defaultTitles('r', 20)
    titles[10] = { ...titles[2]! }
    const { page } = createMyNetflixPage({ myList: titles })
    document.body.append(page)
    await expectReason(
      collectBrowseTitles(MY_LIST, page, new AbortController().signal),
      'sequence-conflict',
    )
  })

  it('treats a long row whose button never advances as fully rendered (short-row rule)', async () => {
    const titles = defaultTitles('k', 40)
    const { page } = createMyNetflixPage({ myList: titles, myListRowOptions: { stuck: true } })
    document.body.append(page)

    const catalog = await settle(
      collectBrowseTitles(MY_LIST, page, new AbortController().signal),
    )
    expect(catalog.titles).toHaveLength(14)
  })

  it('rejects an empty My List row with NoTitlesError', async () => {
    const { page } = createMyNetflixPage({ myList: [] })
    document.body.append(page)
    const error = await settle(
      collectBrowseTitles(MY_LIST, page, new AbortController().signal),
    ).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(NoTitlesError)
  })

  it('collects only mounted genre cards without scrolling or paging, skips Continue Watching, and dedupes', async () => {
    const shared = defaultTitles('x', 20)
    const anime = defaultTitles('an', 18)
    const { page, rows, sentinelScrolls } = createGenrePage({
      initialRows: [
        { heading: 'US TV Shows', titles: shared },
        { heading: 'Continue Watching for Golu', titles: defaultTitles('cw', 4), cardType: 'progress-card' },
        { heading: 'Anime', titles: anime },
        { heading: 'Because you watched X', titles: shared.slice(0, 5) },
        { heading: 'Top 10 Shows', titles: defaultTitles('tt', 10), cardType: 'ranked-card' },
      ],
      lazyBatches: [[{ heading: 'Never loaded', titles: defaultTitles('nl', 5) }]],
    })
    document.body.append(page)

    const catalog = await settle(collectBrowseTitles(GENRE, page, new AbortController().signal))

    const ids = catalog.titles.map((title) => title.titleId)
    expect(new Set(ids).size).toBe(ids.length)
    // Rows longer than the 14-slot window contribute only their mounted cards.
    expect(ids.sort()).toEqual([
      ...idsOf(shared.slice(0, 14)),
      ...idsOf(anime.slice(0, 14)),
      ...idsOf(defaultTitles('tt', 10)),
    ].sort())
    expect(ids).not.toContain(defaultTitles('cw', 4)[0]!.id)
    expect(ids).not.toContain(defaultTitles('nl', 5)[0]!.id)
    expect(rows.map((row) => row.clicks())).toEqual([0, 0, 0, 0, 0])
    expect(sentinelScrolls()).toBe(0)
  })

  it('waits for genre rows Netflix appends on its own before reading them', async () => {
    const { page, sections } = createGenrePage({
      initialRows: [{ heading: 'US TV Shows', titles: defaultTitles('u', 5) }],
    })
    document.body.append(page)
    window.setTimeout(() => {
      sections.append(createCarouselRow({ heading: 'Anime', titles: defaultTitles('late', 3) }).section)
    }, 1_000)

    const catalog = await settle(collectBrowseTitles(GENRE, page, new AbortController().signal))
    const ids = catalog.titles.map((title) => title.titleId)
    expect(ids).toEqual(expect.arrayContaining(idsOf(defaultTitles('late', 3))))
    expect(ids).toHaveLength(8)
  })

  it('fails with row-missing when no genre rows ever appear', async () => {
    const { page } = createGenrePage({ initialRows: [] })
    document.body.append(page)
    await expectReason(collectBrowseTitles(GENRE, page, new AbortController().signal), 'row-missing')
  })

  it('never scrolls the page during a genre collection', async () => {
    const scroller = document.scrollingElement ?? document.documentElement
    scroller.scrollTop = 120
    const { page, sentinelScrolls } = createGenrePage({
      initialRows: [{ heading: 'US TV Shows', titles: defaultTitles('v', 5) }],
      lazyBatches: [[{ heading: 'More', titles: defaultTitles('mo', 3) }]],
    })
    document.body.append(page)

    await settle(collectBrowseTitles(GENRE, page, new AbortController().signal))
    expect(scroller.scrollTop).toBe(120)
    expect(sentinelScrolls()).toBe(0)
  })

  it('fails with root-lost when the page is replaced mid-collection', async () => {
    const { page } = createMyNetflixPage({
      myList: defaultTitles('l', 40),
      myListRowOptions: { renderDelayMs: 300 },
    })
    document.body.append(page)
    const promise = collectBrowseTitles(MY_LIST, page, new AbortController().signal)
    window.setTimeout(() => page.remove(), 400)
    await expectReason(promise, 'root-lost')
  })

  it('rejects with AbortError on cancellation', async () => {
    const { page } = createMyNetflixPage({
      myList: defaultTitles('a', 40),
      myListRowOptions: { renderDelayMs: 300 },
    })
    document.body.append(page)
    const controller = new AbortController()
    const promise = collectBrowseTitles(MY_LIST, page, controller.signal)
    window.setTimeout(() => controller.abort(), 350)
    const error = await settle(promise).catch((caught: unknown) => caught)
    expect((error as DOMException).name).toBe('AbortError')
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createMyNetflixPage, defaultTitles } from '../fixtures/browse-page'
import { openBrowseTitle } from '../../src/netflix/browse-opener'
import type { NetflixBrowseContext } from '../../src/netflix/browse-routes'
import { TitleOpenError, type BrowseTitle } from '../../src/types'

const MY_LIST: NetflixBrowseContext = {
  kind: 'my-list',
  browseId: 'my-list',
  url: 'https://www.netflix.com/browse/my-list',
}

function pick(id: string): BrowseTitle {
  return { provider: 'netflix', titleId: id, name: null, rowLabel: 'My List', position: 0 }
}

async function settle<T>(promise: Promise<T>): Promise<T> {
  let done = false
  let failure: unknown
  let value: T | undefined
  promise.then((result) => { done = true; value = result }, (error: unknown) => { done = true; failure = error })
  for (let elapsed = 0; elapsed < 60_000 && !done; elapsed += 50) {
    await vi.advanceTimersByTimeAsync(50)
  }
  if (failure !== undefined) throw failure
  return value as T
}

function recordCardClicks(page: HTMLElement): string[] {
  const clicked: string[] = []
  page.addEventListener('click', (event) => {
    const card = (event.target as Element).closest('a[data-uia$="-card"]')
    if (card !== null) {
      event.preventDefault()
      clicked.push(card.getAttribute('href') ?? '')
    }
  })
  return clicked
}

describe('openBrowseTitle', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('clicks a mounted card for the picked title after arming the intent', async () => {
    const titles = defaultTitles('o', 30)
    const { page } = createMyNetflixPage({ myList: titles })
    document.body.append(page)
    const clicked = recordCardClicks(page)
    const order: string[] = []

    await settle(openBrowseTitle(
      pick(titles[3]!.id), MY_LIST, page, new AbortController().signal,
      () => order.push('assert'), () => order.push('arm'),
    ))

    expect(order).toEqual(['assert', 'arm'])
    expect(clicked).toEqual([`/browse?jbv=${titles[3]!.id}`])
  })

  it('pages the recorded row until a recycled-out card mounts', async () => {
    const titles = defaultTitles('p', 40)
    const { page } = createMyNetflixPage({ myList: titles })
    document.body.append(page)
    const clicked = recordCardClicks(page)

    await settle(openBrowseTitle(
      pick(titles[33]!.id), MY_LIST, page, new AbortController().signal, () => {}, () => {},
    ))
    expect(clicked).toEqual([`/browse?jbv=${titles[33]!.id}`])
  })

  it('fails with card-missing when the title has left its row', async () => {
    const titles = defaultTitles('q', 30)
    const { page } = createMyNetflixPage({ myList: titles })
    document.body.append(page)
    const clicked = recordCardClicks(page)

    const error = await settle(openBrowseTitle(
      pick('99999999'), MY_LIST, page, new AbortController().signal, () => {}, () => {},
    )).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(TitleOpenError)
    expect((error as TitleOpenError).reason).toBe('card-missing')
    expect(clicked).toEqual([])
  })

  it('never clicks or arms when the operation is stale', async () => {
    const titles = defaultTitles('z', 10)
    const { page } = createMyNetflixPage({ myList: titles })
    document.body.append(page)
    const clicked = recordCardClicks(page)
    const arm = vi.fn()

    const error = await settle(openBrowseTitle(
      pick(titles[0]!.id), MY_LIST, page, new AbortController().signal,
      () => { throw new DOMException('stale', 'AbortError') }, arm,
    )).catch((caught: unknown) => caught)
    expect((error as DOMException).name).toBe('AbortError')
    expect(arm).not.toHaveBeenCalled()
    expect(clicked).toEqual([])
  })
})

/**
 * @vitest-environment-options {"url":"https://www.primevideo.com/mystuff/watchlist"}
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createWatchlistPage, type WatchlistCard } from '../fixtures/prime-watchlist'
import { createPrimeDetail } from '../fixtures/prime-video'

const observerHarness = vi.hoisted(() => ({
  callback: null as ((event: import('../../src/types').PageChangeEvent) => void) | null,
}))

const discoveryHarness = vi.hoisted(() => ({
  discoverPrimeEpisodes: vi.fn(),
  pickIndex: 0,
}))

vi.mock('../../src/prime/observer', () => ({
  start: (callback: typeof observerHarness.callback) => {
    observerHarness.callback = callback
    callback?.({ type: 'route-changed', url: window.location.href })
  },
  stop: () => { observerHarness.callback = null },
  observeForTitleRoot: vi.fn(),
  observeTitleRoot: vi.fn(),
  clearObservation: vi.fn(),
}))

vi.mock('../../src/prime/discovery', () => ({
  discoverPrimeEpisodes: discoveryHarness.discoverPrimeEpisodes,
}))

const pickQueue = vi.hoisted(() => ({ ids: [] as string[] }))

vi.mock('../../src/engine/randomizer', () => ({
  pickRandom: <T>(items: T[]): T => {
    const wanted = pickQueue.ids.shift()
    const match = wanted === undefined
      ? undefined
      : items.find((item) => (item as { titleId?: string }).titleId === wanted)
    return match ?? items[discoveryHarness.pickIndex % items.length]!
  },
}))

const CARDS: WatchlistCard[] = [
  { id: 'SERIES0001', title: 'Reacher Season 4', type: 'TV Show', entitlement: 'Entitled' },
  { id: 'MOVIE00001', title: 'Tumbbad', type: 'Movie', entitlement: 'Entitled' },
  { id: 'RENTAL0001', title: 'IF', type: 'Movie', entitlement: 'Unentitled' },
  { id: 'UNAVAIL001', title: "That '70s Show Season 1", type: 'TV Show' },
]

function route(path: string): void {
  window.history.replaceState({}, '', path)
  observerHarness.callback?.({ type: 'route-changed', url: window.location.href })
}

function browseButton(): HTMLButtonElement | null {
  return document.querySelector<HTMLButtonElement>('[data-surface="browse"]')
}

function toastParams(): URLSearchParams | null {
  const link = document.querySelector<HTMLAnchorElement>('.ep-roulette-toast-action')
  return link === null ? null : new URL(link.href).searchParams
}

/** Card clicks behave like Prime: SPA route to /detail/<id> and render that page. */
function simulatePrimeCardClicks(
  page: HTMLElement,
  render: (id: string) => HTMLElement,
): string[] {
  const opened: string[] = []
  page.addEventListener('click', (event) => {
    const link = (event.target as Element).closest('a[href*="/detail/"]')
    if (link === null) return
    event.preventDefault()
    const id = link.getAttribute('href')!.match(/\/detail\/([^/?]+)/u)![1]!
    opened.push(id)
    page.remove()
    document.body.append(render(id))
    route(`/detail/${id}?ref_=atv_hm_wat_c_x`)
  })
  return opened
}

describe('Prime watchlist random title lifecycle', () => {
  let content: typeof import('../../src/content') | null = null

  beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers()
    window.sessionStorage.clear()
    window.history.replaceState({}, '', '/mystuff/watchlist')
    discoveryHarness.pickIndex = 0
    pickQueue.ids = []
    discoveryHarness.discoverPrimeEpisodes.mockReset()
    discoveryHarness.discoverPrimeEpisodes.mockRejectedValue(new Error('stop after discovery'))
  })

  afterEach(() => {
    content?.stop()
    content = null
    vi.useRealTimers()
  })

  async function load(page: HTMLElement): Promise<void> {
    document.body.append(page)
    content = await import('../../src/content')
    await vi.advanceTimersByTimeAsync(0)
  }

  it('places one Random Title button after the Watchlist heading', async () => {
    const page = createWatchlistPage({ cards: CARDS })
    await load(page.wrapper)
    const button = browseButton()
    expect(button?.previousElementSibling?.getAttribute('data-testid')).toBe('page-title')
    expect(button?.dataset.provider).toBe('prime-video')
  })

  it('opens a picked series and auto-runs the Prime complete-catalog roll', async () => {
    discoveryHarness.pickIndex = 0
    const page = createWatchlistPage({ cards: CARDS })
    await load(page.wrapper)
    const opened = simulatePrimeCardClicks(page.wrapper, () => createPrimeDetail())

    browseButton()!.click()
    await vi.advanceTimersByTimeAsync(8_000)

    expect(opened).toEqual(['SERIES0001'])
    expect(discoveryHarness.discoverPrimeEpisodes).toHaveBeenCalledOnce()
    expect(discoveryHarness.discoverPrimeEpisodes.mock.calls[0]?.[0]).toMatchObject({
      provider: 'prime-video', titleId: 'SERIES0001',
    })
  })

  it('never picks an Unentitled title', async () => {
    const page = createWatchlistPage({ cards: CARDS })
    await load(page.wrapper)
    discoveryHarness.pickIndex = 2 // third eligible title: the unattributed series
    const opened = simulatePrimeCardClicks(page.wrapper, () => createPrimeDetail())

    browseButton()!.click()
    await vi.advanceTimersByTimeAsync(8_000)
    expect(opened).toEqual(['UNAVAIL001'])
  })

  it('clicks native Play for a picked movie at the detection deadline', async () => {
    discoveryHarness.pickIndex = 1
    const page = createWatchlistPage({ cards: CARDS })
    await load(page.wrapper)
    let movieRoot: HTMLElement | null = null
    simulatePrimeCardClicks(page.wrapper, () => {
      movieRoot = createPrimeDetail({ episodeCount: 0, includeSeasonLinks: false })
      return movieRoot
    })

    browseButton()!.click()
    await vi.advanceTimersByTimeAsync(7_000)
    const play = movieRoot!.querySelector<HTMLElement>('[data-testid="dp-atf-play-button"]')!
    const onPlay = vi.fn((event: Event) => event.preventDefault())
    play.addEventListener('click', onPlay)

    await vi.advanceTimersByTimeAsync(6_000)
    expect(onPlay).toHaveBeenCalledOnce()
    expect(discoveryHarness.discoverPrimeEpisodes).not.toHaveBeenCalled()
  })

  /**
   * A round trip like Prime's: card click → detail page; history.back() →
   * a fresh watchlist page. `playable` decides which detail pages offer Play.
   */
  function simulateRoundTrips(cards: WatchlistCard[], playable: (id: string) => boolean): {
    opened: string[]
    plays: () => number
  } {
    const opened: string[] = []
    let plays = 0
    const mount = (): void => {
      const page = createWatchlistPage({ cards })
      document.body.append(page.wrapper)
      page.wrapper.addEventListener('click', (event) => {
        const link = (event.target as Element).closest('a[href*="/detail/"]')
        if (link === null) return
        event.preventDefault()
        const id = link.getAttribute('href')!.match(/\/detail\/([^/?]+)/u)![1]!
        opened.push(id)
        page.wrapper.remove()
        const detail = createPrimeDetail({
          episodeCount: 0, includeSeasonLinks: false, includeMainPlay: playable(id),
        })
        detail.addEventListener('click', (clickEvent) => {
          if ((clickEvent.target as Element).closest('[data-testid="dp-atf-play-button"]') !== null) {
            clickEvent.preventDefault()
            plays += 1
          }
        })
        document.body.append(detail)
        route(`/detail/${id}?ref_=atv_hm_wat_c_x`)
      })
    }
    vi.spyOn(window.history, 'back').mockImplementation(() => {
      document.body.querySelectorAll('[data-testid="DVWebNode-detail-wrapper"]').forEach((node) => node.remove())
      mount()
      route('/mystuff/watchlist')
    })
    mount()
    return { opened, plays: () => plays }
  }

  async function startFromWatchlist(): Promise<void> {
    content = await import('../../src/content')
    await vi.advanceTimersByTimeAsync(0)
  }

  it('re-picks once after an unplayable title and plays the next pick', async () => {
    pickQueue.ids = ['UNAVAIL001', 'MOVIE00001']
    const trips = simulateRoundTrips(CARDS, (id) => id !== 'UNAVAIL001')
    await startFromWatchlist()

    browseButton()!.click()
    await vi.advanceTimersByTimeAsync(20_000)

    expect(trips.opened).toEqual(['UNAVAIL001', 'MOVIE00001'])
    expect(trips.plays()).toBe(1)
    expect(window.history.back).toHaveBeenCalledOnce()
    expect(document.querySelector('.ep-roulette-toast-action')).toBeNull()
  })

  it('gives up with not-playable after three re-picks', async () => {
    const unavailable: WatchlistCard[] = Array.from({ length: 6 }, (_, index) => ({
      id: `GONE${String(index).padStart(6, '0')}`, title: `Gone ${index}`, type: 'TV Show',
    }))
    const trips = simulateRoundTrips(unavailable, () => false)
    await startFromWatchlist()

    browseButton()!.click()
    await vi.advanceTimersByTimeAsync(60_000)

    expect(trips.opened).toHaveLength(4) // first pick + 3 re-picks
    expect(new Set(trips.opened).size).toBe(4)
    expect(window.history.back).toHaveBeenCalledTimes(3)
    const params = toastParams()
    expect(params?.get('code')).toBe('title-open')
    expect(params?.get('reason')).toBe('not-playable')
    expect(params?.get('provider')).toBe('prime-video')
    expect(document.querySelector('.ep-roulette-toast')?.textContent)
      .toContain("This title isn't available to play right now.")
  })

  it('gives up when every candidate has proven unplayable', async () => {
    const two: WatchlistCard[] = [
      { id: 'GONE000001', title: 'Gone 1', type: 'TV Show' },
      { id: 'GONE000002', title: 'Gone 2', type: 'Movie' },
      { id: 'RENTAL0001', title: 'IF', type: 'Movie', entitlement: 'Unentitled' },
    ]
    const trips = simulateRoundTrips(two, () => false)
    await startFromWatchlist()

    browseButton()!.click()
    await vi.advanceTimersByTimeAsync(40_000)

    expect(trips.opened.sort()).toEqual(['GONE000001', 'GONE000002'])
    expect(window.history.back).toHaveBeenCalledOnce()
    expect(toastParams()?.get('reason')).toBe('not-playable')
  })
})

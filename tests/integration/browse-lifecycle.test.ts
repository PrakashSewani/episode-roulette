import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  createGenrePage,
  createMyNetflixPage,
  defaultTitles,
  type FixtureTitle,
} from '../fixtures/browse-page'
import { createTitleDetails } from '../fixtures/title-details'

const observerHarness = vi.hoisted(() => ({
  callback: null as ((event: import('../../src/types').PageChangeEvent) => void) | null,
  clearTitleObservation: vi.fn(),
  observeForTitleRoot: vi.fn(),
  observeTitleRoot: vi.fn(),
  onStart: vi.fn(),
  onStop: vi.fn(),
}))

const playbackHarness = vi.hoisted(() => ({
  discoverEpisodes: vi.fn(),
  pickIndex: 0,
  playEpisode: vi.fn(),
  seekToBeginning: vi.fn(),
}))

vi.mock('../../src/netflix/observer', () => ({
  clearTitleObservation: observerHarness.clearTitleObservation,
  observeForTitleRoot: observerHarness.observeForTitleRoot,
  observeTitleRoot: observerHarness.observeTitleRoot,
  onStart: observerHarness.onStart.mockImplementation((callback: typeof observerHarness.callback) => {
    observerHarness.callback = callback
    callback?.({ type: 'route-changed', url: window.location.href })
  }),
  onStop: observerHarness.onStop,
}))

vi.mock('../../src/discovery/season-traverser', () => ({
  discoverEpisodes: playbackHarness.discoverEpisodes,
}))

vi.mock('../../src/engine/randomizer', () => ({
  pickRandom: <T>(items: T[]): T => items[playbackHarness.pickIndex % items.length]!,
  pickEpisode: <T>(episodes: T[]) => ({
    episode: episodes[playbackHarness.pickIndex % episodes.length]!,
    rolledKeys: [],
    cycleReset: false,
    poolSize: episodes.length,
  }),
}))

vi.mock('../../src/engine/navigator', () => ({
  playEpisode: playbackHarness.playEpisode,
}))

vi.mock('../../src/engine/restart', () => ({
  seekToBeginning: playbackHarness.seekToBeginning,
}))

const EPISODE = {
  provider: 'netflix', seriesId: '0', seasonKey: 'implicit', seasonLabel: 'Episodes',
  seasonNumber: null, episodeIndex: 0, episodeNumber: 1, title: 'Pilot',
  normalizedTitle: 'pilot', discoveredSeasonEpisodeCount: 1,
}

function route(path: string): void {
  window.history.replaceState({}, '', path)
  observerHarness.callback?.({ type: 'route-changed', url: window.location.href })
}

async function advance(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms)
}

function browseButton(): HTMLButtonElement | null {
  return document.querySelector<HTMLButtonElement>('[data-surface="browse"]')
}

function toastLink(): URLSearchParams | null {
  const link = document.querySelector<HTMLAnchorElement>('.ep-roulette-toast-action')
  return link === null ? null : new URL(link.href).searchParams
}

/**
 * Make native card clicks behave like Netflix: route to `<path>?jbv=<id>` and
 * render the title-details overlay.
 */
function simulateNetflixCardClicks(
  page: HTMLElement,
  path: string,
  overlay: (id: string) => HTMLElement | null,
): string[] {
  const opened: string[] = []
  page.addEventListener('click', (event) => {
    const card = (event.target as Element).closest('a[data-uia$="-card"]')
    if (card === null) return
    event.preventDefault()
    const id = new URL(card.getAttribute('href')!, 'https://www.netflix.com').searchParams.get('jbv')!
    opened.push(id)
    const root = overlay(id)
    if (root !== null) document.body.append(root)
    route(`${path}?jbv=${id}`)
  })
  return opened
}

describe('Browse Random Title lifecycle', () => {
  let content: typeof import('../../src/content') | null = null

  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    vi.useFakeTimers()
    observerHarness.callback = null
    playbackHarness.pickIndex = 0
    playbackHarness.discoverEpisodes.mockResolvedValue({
      id: '0', totalSeasons: 1, episodes: [EPISODE], discoveredAt: 1,
    })
    playbackHarness.playEpisode.mockResolvedValue(undefined)
    playbackHarness.seekToBeginning.mockResolvedValue(undefined)
  })

  afterEach(() => {
    content?.stop()
    content = null
    vi.useRealTimers()
  })

  async function load(path: string, page: HTMLElement): Promise<void> {
    window.history.replaceState({}, '', path)
    document.body.append(page)
    content = await import('../../src/content')
    await advance(0)
  }

  it('places one Random Title button after the My List heading', async () => {
    const { page } = createMyNetflixPage()
    await load('/browse/my-list', page)

    const button = browseButton()
    expect(button).not.toBeNull()
    expect(document.querySelectorAll('[data-surface="browse"]')).toHaveLength(1)
    expect(button?.previousElementSibling?.textContent).toBe('My List')
    expect(button?.dataset.state).toBe('ready')
    expect(button?.textContent).toContain('Random Title')
  })

  it('runs the browse pick from the keyboard shortcut', async () => {
    const titles = defaultTitles('k', 20)
    playbackHarness.pickIndex = 3
    const { page } = createMyNetflixPage({ myList: titles })
    await load('/browse/my-list', page)
    const opened = simulateNetflixCardClicks(page, '/browse/my-list',
      () => createTitleDetails({ episodic: true }))

    const listener = vi.mocked(chrome.runtime.onMessage.addListener).mock.calls[0]?.[0]
    const sendResponse = vi.fn()
    listener!({ type: 'shortcut' }, {}, sendResponse)
    expect(sendResponse).toHaveBeenCalledWith({ type: 'roll-accepted' })
    await advance(100)

    expect(opened).toEqual([titles[3]!.id])
    expect(playbackHarness.discoverEpisodes).toHaveBeenCalledOnce()
  })

  it('places the button in the genre page header', async () => {
    const { page } = createGenrePage({ initialRows: [{ heading: 'Anime', titles: defaultTitles('an', 5) }] })
    await load('/browse/genre/83', page)
    expect(browseButton()?.parentElement?.dataset.uia).toBe('page-header')
    expect(browseButton()?.previousElementSibling?.getAttribute('data-uia')).toBe('page-header+title')
  })

  it('opens a picked series and auto-rolls the complete-catalog random episode', async () => {
    const titles = defaultTitles('m', 20)
    playbackHarness.pickIndex = 7
    const { page } = createMyNetflixPage({ myList: titles })
    await load('/browse/my-list', page)
    const opened = simulateNetflixCardClicks(page, '/browse/my-list',
      () => createTitleDetails({ episodic: true }))

    browseButton()!.click()
    await advance(100)

    expect(opened).toEqual([titles[7]!.id])
    expect(browseButton()).toBeNull()
    expect(playbackHarness.discoverEpisodes).toHaveBeenCalledWith(
      titles[7]!.id, expect.any(HTMLElement), expect.any(AbortSignal),
    )
    expect(playbackHarness.playEpisode).toHaveBeenCalledOnce()

    route(`/watch/${titles[7]!.id}`)
    await advance(0)
    expect(playbackHarness.seekToBeginning).toHaveBeenCalledOnce()
  })

  it('reports the browse page to the popup and runs Random Title from a popup roll (Phase 17)', async () => {
    const titles = defaultTitles('m', 20)
    playbackHarness.pickIndex = 2
    const { page } = createMyNetflixPage({ myList: titles })
    await load('/browse/my-list', page)
    const opened = simulateNetflixCardClicks(page, '/browse/my-list',
      () => createTitleDetails({ episodic: true }))
    const listener = vi.mocked(chrome.runtime.onMessage.addListener).mock.calls.slice(-1)[0]![0]

    const statusResponse = vi.fn()
    expect(listener({ type: 'getStatus' }, {}, statusResponse)).toBe(true)
    await advance(0)
    expect(statusResponse).toHaveBeenCalledWith({
      type: 'status', status: 'ready', page: { provider: 'netflix', kind: 'my-list' },
    })

    const rollResponse = vi.fn()
    listener({ type: 'roll' }, {}, rollResponse)
    expect(rollResponse).toHaveBeenCalledWith({ type: 'roll-accepted' })
    expect(browseButton()?.dataset.state).toBe('loading')
    await advance(1000)
    expect(opened).toEqual([titles[2]!.id])
  })

  it('starts native playback for a picked movie without arming restart', async () => {
    const titles = defaultTitles('f', 20)
    const { page } = createMyNetflixPage({ myList: titles })
    await load('/browse/my-list', page)
    let movieRoot: HTMLElement | null = null
    simulateNetflixCardClicks(page, '/browse/my-list', () => {
      movieRoot = createTitleDetails()
      return movieRoot
    })

    browseButton()!.click()
    await advance(100)
    const play = movieRoot!.querySelector<HTMLElement>('[data-uia="play-button"]')!
    const onPlay = vi.fn()
    play.addEventListener('click', onPlay)

    await advance(4_000)
    expect(onPlay).not.toHaveBeenCalled()
    await advance(1_100)
    expect(onPlay).toHaveBeenCalledOnce()
    expect(playbackHarness.discoverEpisodes).not.toHaveBeenCalled()
    expect(document.querySelector('.ep-roulette-toast')?.textContent).toContain('Picked F 0')

    route(`/watch/${titles[0]!.id}`)
    await advance(0)
    expect(playbackHarness.seekToBeginning).not.toHaveBeenCalled()
    expect(document.querySelector('.ep-roulette-toast-action')).toBeNull()
  })

  it('shows a playback error when the picked movie never reaches /watch/', async () => {
    const { page } = createMyNetflixPage({ myList: defaultTitles('g', 20) })
    await load('/browse/my-list', page)
    simulateNetflixCardClicks(page, '/browse/my-list', () => createTitleDetails())

    browseButton()!.click()
    await advance(100)
    await advance(5_100)
    await advance(5_100)

    expect(toastLink()?.get('code')).toBe('playback-timeout')
  })

  it('cancels silently when the overlay closes before the picked movie starts', async () => {
    const { page } = createMyNetflixPage({ myList: defaultTitles('c', 20) })
    await load('/browse/my-list', page)
    let movieRoot: HTMLElement | null = null
    simulateNetflixCardClicks(page, '/browse/my-list', () => {
      movieRoot = createTitleDetails()
      return movieRoot
    })

    browseButton()!.click()
    await advance(100)
    const onPlay = vi.fn()
    movieRoot!.querySelector('[data-uia="play-button"]')!.addEventListener('click', onPlay)

    movieRoot!.remove()
    route('/browse/my-list')
    await advance(6_000)

    expect(onPlay).not.toHaveBeenCalled()
    expect(document.querySelector('.ep-roulette-toast-action')).toBeNull()
    expect(browseButton()?.dataset.state).toBe('ready')
  })

  it('errors the browse button when the card click never opens the title', async () => {
    const { page } = createMyNetflixPage({ myList: defaultTitles('t', 20) })
    await load('/browse/my-list', page)
    page.addEventListener('click', (event) => {
      if ((event.target as Element).closest('a[data-uia$="-card"]') !== null) event.preventDefault()
    })

    browseButton()!.click()
    await advance(5_200)

    expect(browseButton()?.dataset.state).toBe('error')
    const params = toastLink()
    expect(params?.get('code')).toBe('title-open')
    expect(params?.get('reason')).toBe('open-timeout')
    expect(params?.get('titleId')).toBe('my-list')
  })

  it('reports a collection failure without opening anything', async () => {
    const titles: FixtureTitle[] = defaultTitles('e', 20)
    titles[16] = { id: '0', broken: true }
    const { page } = createMyNetflixPage({ myList: titles })
    await load('/browse/my-list', page)
    const opened = simulateNetflixCardClicks(page, '/browse/my-list', () => null)

    browseButton()!.click()
    await advance(500)

    expect(opened).toEqual([])
    expect(browseButton()?.dataset.state).toBe('error')
    expect(toastLink()?.get('code')).toBe('browse-collection')
    expect(toastLink()?.get('reason')).toBe('unidentifiable-card')
  })

  it('cancels a collection silently when the user opens another title', async () => {
    const { page } = createMyNetflixPage({
      myList: defaultTitles('n', 40),
      myListRowOptions: { renderDelayMs: 300 },
    })
    await load('/browse/my-list', page)
    const opened = simulateNetflixCardClicks(page, '/browse/my-list', () => null)

    browseButton()!.click()
    await advance(400)
    document.body.append(createTitleDetails())
    route('/browse/my-list?jbv=123')
    await advance(10_000)

    expect(opened).toEqual([])
    expect(document.querySelector('.ep-roulette-toast-action')).toBeNull()
  })

  it('picks from a short My List after the unchanged-window rule settles', async () => {
    const titles = defaultTitles('h', 3)
    playbackHarness.pickIndex = 2
    const { page } = createMyNetflixPage({ myList: titles })
    await load('/browse/my-list', page)
    const opened = simulateNetflixCardClicks(page, '/browse/my-list', () => null)

    browseButton()!.click()
    await advance(4_000)
    expect(opened).toEqual([])
    await advance(1_000)
    expect(opened).toEqual([titles[2]!.id])
  })

  it('re-picks once when the opened Netflix title has no episode list and no Play', async () => {
    const titles = defaultTitles('rp', 20)
    playbackHarness.pickIndex = 0
    const { page } = createMyNetflixPage({ myList: titles })
    await load('/browse/my-list', page)
    let lastRoot: HTMLElement | null = null
    const opened = simulateNetflixCardClicks(page, '/browse/my-list', (id) => {
      lastRoot = id === titles[0]!.id
        ? createTitleDetails({ metadata: true }) // unplayable: no Play, no episodes
        : createTitleDetails({ episodic: true })
      return lastRoot
    })
    vi.spyOn(window.history, 'back').mockImplementation(() => {
      lastRoot?.remove()
      route('/browse/my-list')
    })

    browseButton()!.click()
    await advance(100)
    await advance(5_200) // detection deadline proves the first pick unplayable
    await advance(500)

    expect(window.history.back).toHaveBeenCalledOnce()
    expect(opened[0]).toBe(titles[0]!.id)
    expect(opened).toHaveLength(2)
    expect(opened[1]).not.toBe(titles[0]!.id)
    expect(playbackHarness.discoverEpisodes).toHaveBeenCalledWith(
      opened[1], expect.any(HTMLElement), expect.any(AbortSignal),
    )
    expect(document.querySelector('.ep-roulette-toast-action')).toBeNull()
  })

  it('leaves the title-page Random Episode flow unchanged', async () => {
    const root = createTitleDetails({ episodic: true })
    await load('/browse?jbv=555', root)

    const button = root.querySelector<HTMLButtonElement>('[data-uia="random-episode-btn"]')
    expect(button?.dataset.surface).toBeUndefined()
    expect(button?.textContent).toContain('Random Episode')
    expect(playbackHarness.discoverEpisodes).not.toHaveBeenCalled()
  })
})

describe('Prime Video browse scope', () => {
  it('supports only the watchlist, never category or genre pages', async () => {
    const prime = (await import('../../src/providers/prime-video')).default
    expect(prime.browse?.getBrowseContext('https://www.primevideo.com/mystuff/watchlist'))
      .toMatchObject({ kind: 'watchlist', browseId: 'all' })
    for (const url of [
      'https://www.primevideo.com/collection/Movies',
      'https://www.primevideo.com/browse/genre/action',
      'https://www.primevideo.com/storefront/tv',
    ]) {
      expect(prime.browse?.getBrowseContext(url)).toBeNull()
    }
  })
})

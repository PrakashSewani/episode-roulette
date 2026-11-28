import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createTitleDetails } from '../fixtures/title-details'
import { installStorageMock, removeStorageMock } from '../helpers/storage-mock'
import type { Episode, SeriesInfo } from '../../src/types'

async function flushPromises(): Promise<void> {
  for (let i = 0; i < 30; i += 1) await Promise.resolve()
}

const observerHarness = vi.hoisted(() => ({
  callback: null as ((event: import('../../src/types').PageChangeEvent) => void) | null,
}))

const playbackHarness = vi.hoisted(() => ({
  discoverEpisodes: vi.fn(),
  playEpisode: vi.fn(),
}))

vi.mock('../../src/netflix/observer', () => ({
  clearTitleObservation: vi.fn(),
  observeForTitleRoot: vi.fn(),
  observeTitleRoot: vi.fn(),
  onStart: vi.fn((callback: typeof observerHarness.callback) => {
    observerHarness.callback = callback
    callback?.({ type: 'route-changed', url: window.location.href })
  }),
  onStop: vi.fn(),
}))

vi.mock('../../src/discovery/season-traverser', () => ({
  discoverEpisodes: playbackHarness.discoverEpisodes,
}))

vi.mock('../../src/engine/navigator', () => ({
  playEpisode: playbackHarness.playEpisode,
}))

vi.mock('../../src/engine/restart', () => ({
  seekToBeginning: vi.fn().mockResolvedValue(undefined),
}))

const TITLE = '300'
const KEY = `netflix:${TITLE}`

function ep(season: number, index: number): Episode {
  return {
    provider: 'netflix', seriesId: TITLE, seasonKey: `season ${season}`, seasonLabel: `Season ${season}`,
    seasonNumber: season, episodeIndex: index, episodeNumber: index + 1, title: `S${season}E${index + 1}`,
    normalizedTitle: null, discoveredSeasonEpisodeCount: 2,
  }
}

const EPISODES = [ep(1, 0), ep(1, 1), ep(2, 0), ep(2, 1)]

function catalog(): SeriesInfo {
  return { provider: 'netflix', id: TITLE, totalSeasons: 2, episodes: EPISODES, discoveredAt: 1 }
}

/** Load the content script on the series overlay, as after a page refresh. */
async function loadPage(): Promise<{ stop: () => void; root: HTMLElement }> {
  vi.resetModules()
  document.body.innerHTML = ''
  window.history.replaceState({}, '', `/browse?jbv=${TITLE}`)
  const root = createTitleDetails({ episodic: true })
  document.body.append(root)
  const content = await import('../../src/content')
  await flushPromises()
  return { stop: content.stop, root }
}

async function rollOnce(): Promise<Episode> {
  const { stop, root } = await loadPage()
  const before = playbackHarness.playEpisode.mock.calls.length
  root.querySelector<HTMLButtonElement>('[data-uia="random-episode-btn"]')!.click()
  await vi.waitFor(() => expect(playbackHarness.playEpisode.mock.calls.length).toBe(before + 1))
  await flushPromises()
  const episode = playbackHarness.playEpisode.mock.calls.slice(-1)[0]![0] as Episode
  stop()
  return episode
}

describe('Phase 17 personalized rolls', () => {
  let data: Map<string, unknown>
  beforeEach(() => {
    vi.clearAllMocks()
    data = installStorageMock()
    playbackHarness.discoverEpisodes.mockResolvedValue({
      id: TITLE, totalSeasons: 2, episodes: EPISODES, discoveredAt: 1,
    })
    playbackHarness.playEpisode.mockResolvedValue(undefined)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => removeStorageMock())

  it('stores a discovered catalog and reuses it after a refresh without rediscovery', async () => {
    await rollOnce()
    expect(playbackHarness.discoverEpisodes).toHaveBeenCalledOnce()
    expect(data.get(`catalog:${KEY}`)).toMatchObject({ catalog: { id: TITLE, provider: 'netflix' } })

    await rollOnce()
    expect(playbackHarness.discoverEpisodes).toHaveBeenCalledOnce()
    expect(playbackHarness.playEpisode).toHaveBeenCalledTimes(2)
  })

  it('rediscovers once when the stored catalog has expired', async () => {
    data.set(`catalog:${KEY}`, { savedAt: Date.now() - 25 * 3_600_000, catalog: catalog() })
    await rollOnce()
    expect(playbackHarness.discoverEpisodes).toHaveBeenCalledOnce()
  })

  it('invalidates a stale stored catalog and rediscovers exactly once', async () => {
    data.set(`catalog:${KEY}`, { savedAt: Date.now(), catalog: catalog() })
    const { stop, root } = await loadPage()
    const { PlaybackResolutionError } = await import('../../src/types')
    playbackHarness.playEpisode
      .mockRejectedValueOnce(new PlaybackResolutionError('row gone'))
      .mockResolvedValueOnce(undefined)
    root.querySelector<HTMLButtonElement>('[data-uia="random-episode-btn"]')!.click()
    await vi.waitFor(() => expect(playbackHarness.playEpisode).toHaveBeenCalledTimes(2))
    expect(playbackHarness.discoverEpisodes).toHaveBeenCalledOnce()
    await flushPromises()
    expect((data.get('history') as unknown[])).toHaveLength(1)
    stop()
  })

  it('shows the normal error after a second failure from a stale stored catalog', async () => {
    data.set(`catalog:${KEY}`, { savedAt: Date.now(), catalog: catalog() })
    const { stop, root } = await loadPage()
    const { PlaybackResolutionError } = await import('../../src/types')
    playbackHarness.playEpisode.mockRejectedValue(new PlaybackResolutionError('row gone'))
    const button = root.querySelector<HTMLButtonElement>('[data-uia="random-episode-btn"]')!
    button.click()
    await vi.waitFor(() => expect(button.dataset.state).toBe('error'))
    expect(playbackHarness.playEpisode).toHaveBeenCalledTimes(2)
    expect(playbackHarness.discoverEpisodes).toHaveBeenCalledOnce()
    expect(data.has('history')).toBe(false)
    stop()
  })

  it('plays every episode once before repeating, across refreshes', async () => {
    const seen: string[] = []
    for (let i = 0; i < EPISODES.length; i += 1) {
      const episode = await rollOnce()
      seen.push(`${episode.seasonKey}#${episode.episodeIndex}`)
    }
    expect(new Set(seen).size).toBe(EPISODES.length)
    expect((data.get(`rolled:${KEY}`) as { episodeKeys: string[] }).episodeKeys).toHaveLength(4)

    await rollOnce()
    expect((data.get(`rolled:${KEY}`) as { episodeKeys: string[] }).episodeKeys).toHaveLength(1)
    const history = data.get('history') as Array<{ label: string; catalogKey: string }>
    expect(history).toHaveLength(5)
    expect(history[0]!.catalogKey).toBe(KEY)
  })

  it('does not record rolls when no-repeat is off', async () => {
    data.set('settings', { noRepeat: false })
    await rollOnce()
    expect(data.has(`rolled:${KEY}`)).toBe(false)
    expect(data.get('history')).toHaveLength(1)
  })

  it('narrows rolls to the included seasons', async () => {
    data.set(`filter:${KEY}`, { excludedSeasonKeys: ['season 1'], updatedAt: 1 })
    for (let i = 0; i < 3; i += 1) {
      expect((await rollOnce()).seasonKey).toBe('season 2')
    }
  })

  it('shows a clear message without a Report link when every season is excluded', async () => {
    data.set(`catalog:${KEY}`, { savedAt: Date.now(), catalog: catalog() })
    data.set(`filter:${KEY}`, { excludedSeasonKeys: ['season 1', 'season 2'], updatedAt: 1 })
    const { stop, root } = await loadPage()
    const button = root.querySelector<HTMLButtonElement>('[data-uia="random-episode-btn"]')!
    button.click()
    await vi.waitFor(() => expect(button.dataset.state).toBe('error'))
    expect(button.dataset.error).toBe('All seasons are excluded. Change the season filter in the popup.')
    expect(document.querySelector('.ep-roulette-toast-action')).toBeNull()
    expect(playbackHarness.playEpisode).not.toHaveBeenCalled()
    stop()
  })

  it('answers getStatus with the provider, catalog key, and stored seasons', async () => {
    data.set(`catalog:${KEY}`, { savedAt: Date.now(), catalog: catalog() })
    const { stop } = await loadPage()
    const listener = vi.mocked(chrome.runtime.onMessage.addListener).mock.calls.slice(-1)[0]![0]
    const sendResponse = vi.fn()
    expect(listener({ type: 'getStatus' }, {}, sendResponse)).toBe(true)
    await vi.waitFor(() => expect(sendResponse).toHaveBeenCalled())
    expect(sendResponse).toHaveBeenCalledWith({
      type: 'status',
      status: 'ready',
      page: expect.objectContaining({
        provider: 'netflix',
        kind: 'series',
        catalogKey: KEY,
        seasons: [
          { key: 'season 1', label: 'Season 1', episodeCount: 2 },
          { key: 'season 2', label: 'Season 2', episodeCount: 2 },
        ],
      }),
    })
    stop()
  })

  it('still rolls when storage is unavailable', async () => {
    removeStorageMock()
    await rollOnce()
    expect(playbackHarness.discoverEpisodes).toHaveBeenCalledOnce()
    expect(playbackHarness.playEpisode).toHaveBeenCalledOnce()
  })
})

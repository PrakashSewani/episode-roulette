import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createTitleDetails } from '../fixtures/title-details'

async function flushPromises(): Promise<void> {
  // Phase 17 storage reads add a few awaited hops before discovery and the pick.
  for (let i = 0; i < 20; i += 1) await Promise.resolve()
}

function reportLink(): HTMLAnchorElement {
  const link = document.querySelector<HTMLAnchorElement>('.ep-roulette-toast-action')
  if (link === null) throw new Error('Expected a snackbar report link')
  return link
}

function reportParams(): URLSearchParams {
  return new URL(reportLink().href).searchParams
}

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
  pickRandom: vi.fn(),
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
  pickRandom: playbackHarness.pickRandom,
  pickEpisode: (episodes: unknown[]) => ({
    episode: playbackHarness.pickRandom(episodes),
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

describe('Phase 2 content lifecycle', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    observerHarness.callback = null
    window.history.replaceState({}, '', '/browse')
    const selectedEpisode = {
      seriesId: '12', seasonKey: 'implicit', seasonLabel: 'Episodes',
      seasonNumber: null, episodeIndex: 0, episodeNumber: 1,
      title: 'Pilot', discoveredSeasonEpisodeCount: 1,
    }
    playbackHarness.discoverEpisodes.mockResolvedValue({
      id: '12', totalSeasons: 1, episodes: [selectedEpisode], discoveredAt: 1,
    })
    playbackHarness.pickRandom.mockReturnValue(selectedEpisode)
    playbackHarness.playEpisode.mockResolvedValue(undefined)
    playbackHarness.seekToBeginning.mockResolvedValue(undefined)
  })

  it('waits for a unique visible validated title root', async () => {
    window.history.replaceState({}, '', '/browse?jbv=10')
    document.body.append(createTitleDetails({ hidden: true }))
    const content = await import('../../src/content')

    expect(observerHarness.observeForTitleRoot).toHaveBeenCalledTimes(1)
    expect(observerHarness.observeTitleRoot).not.toHaveBeenCalled()
    content.stop()
  })

  it('does not choose between multiple visible validated roots', async () => {
    window.history.replaceState({}, '', '/browse?jbv=11')
    document.body.append(createTitleDetails(), createTitleDetails({ metadata: true }))
    const content = await import('../../src/content')

    expect(observerHarness.observeForTitleRoot).toHaveBeenCalledTimes(1)
    expect(observerHarness.observeTitleRoot).not.toHaveBeenCalled()
    content.stop()
  })

  it('scopes observation to one valid root and injects one ready button', async () => {
    window.history.replaceState({}, '', '/browse?jbv=12')
    const root = createTitleDetails({ episodic: true })
    document.body.append(root)
    const content = await import('../../src/content')
    await flushPromises()

    expect(observerHarness.observeTitleRoot).toHaveBeenCalledWith(root, 1)
    const buttons = root.querySelectorAll<HTMLButtonElement>(
      '[data-uia="random-episode-btn"]',
    )
    expect(buttons).toHaveLength(1)
    expect(buttons[0]?.dataset.state).toBe('ready')
    expect(playbackHarness.discoverEpisodes).not.toHaveBeenCalled()
    buttons[0]?.click()
    expect(buttons[0]?.dataset.state).toBe('loading')
    content.stop()
  })

  it('runs fresh discovery, selection, and guarded playback on click', async () => {
    window.history.replaceState({}, '', '/browse?jbv=122')
    const root = createTitleDetails({ episodic: true })
    document.body.append(root)
    const content = await import('../../src/content')
    await flushPromises()
    const button = root.querySelector<HTMLButtonElement>('[data-uia="random-episode-btn"]')!

    button.click()
    await flushPromises()

    expect(playbackHarness.discoverEpisodes).toHaveBeenCalledWith(
      '122', root, expect.any(AbortSignal),
    )
    expect(playbackHarness.pickRandom).toHaveBeenCalledOnce()
    expect(playbackHarness.playEpisode).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Pilot' }),
      root,
      expect.any(AbortSignal),
      expect.any(Function),
    )

    content.stop()
  })

  it('shows a retryable error and toast after a non-abort failure', async () => {
    window.history.replaceState({}, '', '/browse?jbv=123')
    const root = createTitleDetails({ episodic: true })
    document.body.append(root)
    playbackHarness.discoverEpisodes.mockRejectedValueOnce(new Error('failure'))
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const content = await import('../../src/content')
    await flushPromises()
    const button = root.querySelector<HTMLButtonElement>('[data-uia="random-episode-btn"]')!

    button.click()
    await flushPromises()

    expect(button.dataset.state).toBe('error')
    expect(button.dataset.error).toBe('Something went wrong. Try again.')
    expect(document.querySelector('.ep-roulette-toast-text')?.textContent)
      .toBe('Something went wrong. Try again.')
    expect(errorSpy).toHaveBeenCalled()

    button.click()
    await flushPromises()
    expect(playbackHarness.discoverEpisodes).toHaveBeenCalledTimes(2)
    expect(playbackHarness.playEpisode).toHaveBeenCalledOnce()
    content.stop()
  })

  it('shows the selected season, episode number, and title', async () => {
    window.history.replaceState({}, '', '/browse?jbv=124')
    const root = createTitleDetails({ episodic: true })
    document.body.append(root)
    playbackHarness.pickRandom.mockReturnValueOnce({
      seriesId: '124',
      seasonKey: 'label:phantom blood',
      seasonLabel: 'Phantom Blood',
      seasonNumber: null,
      episodeIndex: 2,
      episodeNumber: 3,
      title: 'Youth with Dio',
      discoveredSeasonEpisodeCount: 9,
    })
    const content = await import('../../src/content')
    await flushPromises()

    root.querySelector<HTMLButtonElement>('[data-uia="random-episode-btn"]')?.click()
    await flushPromises()

    const toast = document.querySelector<HTMLElement>('.ep-roulette-toast')
    expect(toast?.dataset.kind).toBe('status')
    expect(toast?.textContent)
      .toBe('Selected Phantom Blood, Episode 3: Youth with Dio')
    content.stop()
  })

  it('reuses a complete catalog on retry instead of rediscovering', async () => {
    window.history.replaceState({}, '', '/browse?jbv=125')
    const root = createTitleDetails({ episodic: true })
    document.body.append(root)
    playbackHarness.playEpisode
      .mockRejectedValueOnce(new Error('first playback failure'))
      .mockResolvedValueOnce(undefined)
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const content = await import('../../src/content')
    await flushPromises()
    const button = root.querySelector<HTMLButtonElement>('[data-uia="random-episode-btn"]')!

    button.click()
    await vi.waitFor(() => expect(button.dataset.state).toBe('error'))
    button.click()
    await vi.waitFor(() => expect(playbackHarness.pickRandom).toHaveBeenCalledTimes(2))

    expect(playbackHarness.discoverEpisodes).toHaveBeenCalledOnce()
    expect(playbackHarness.pickRandom).toHaveBeenCalledTimes(2)
    expect(errorSpy).toHaveBeenCalled()
    content.stop()
  })

  it('invalidates a stale catalog once and announces the refreshed selection', async () => {
    window.history.replaceState({}, '', '/browse?jbv=126')
    const root = createTitleDetails({ episodic: true })
    document.body.append(root)
    const staleEpisode = {
      seriesId: '126', seasonKey: 'season 1', seasonLabel: 'Season 1',
      seasonNumber: 1, episodeIndex: 0, episodeNumber: 1,
      title: 'Stale', discoveredSeasonEpisodeCount: 1,
    }
    const refreshedEpisode = {
      seriesId: '126', seasonKey: 'season 2', seasonLabel: 'Season 2',
      seasonNumber: 2, episodeIndex: 4, episodeNumber: 5,
      title: 'Refreshed', discoveredSeasonEpisodeCount: 8,
    }
    playbackHarness.discoverEpisodes
      .mockResolvedValueOnce({
        id: '126', totalSeasons: 1, episodes: [staleEpisode],
        discoveredAt: 1,
      })
      .mockResolvedValueOnce({
        id: '126', totalSeasons: 2, episodes: [refreshedEpisode], discoveredAt: 2,
      })
    playbackHarness.pickRandom
      .mockReturnValueOnce(staleEpisode)
      .mockReturnValueOnce(refreshedEpisode)
    const content = await import('../../src/content')
    const { CacheValidationMismatchError } = await import('../../src/types')
    playbackHarness.playEpisode
      .mockRejectedValueOnce(new CacheValidationMismatchError('stale'))
      .mockResolvedValueOnce(undefined)
    await flushPromises()

    root.querySelector<HTMLButtonElement>('[data-uia="random-episode-btn"]')?.click()
    await vi.waitFor(() => expect(playbackHarness.playEpisode).toHaveBeenCalledTimes(2))

    expect(playbackHarness.discoverEpisodes).toHaveBeenCalledTimes(2)
    expect(document.querySelector('.ep-roulette-toast-text')?.textContent)
      .toBe('Selected Season 2, Episode 5: Refreshed')
    content.stop()
  })

  it('stops after one stale-catalog refresh', async () => {
    window.history.replaceState({}, '', '/browse?jbv=1261')
    const root = createTitleDetails({ episodic: true })
    document.body.append(root)
    const content = await import('../../src/content')
    const { CacheValidationMismatchError } = await import('../../src/types')
    playbackHarness.playEpisode
      .mockRejectedValueOnce(new CacheValidationMismatchError('stale once'))
      .mockRejectedValueOnce(new CacheValidationMismatchError('stale twice'))
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    await flushPromises()

    root.querySelector<HTMLButtonElement>('[data-uia="random-episode-btn"]')?.click()
    await vi.waitFor(() => {
      expect(root.querySelector<HTMLButtonElement>(
        '[data-uia="random-episode-btn"]',
      )?.dataset.state).toBe('error')
    })

    expect(playbackHarness.discoverEpisodes).toHaveBeenCalledTimes(2)
    expect(playbackHarness.playEpisode).toHaveBeenCalledTimes(2)
    expect(document.querySelector('.ep-roulette-toast-text')?.textContent)
      .toBe('Could not open the selected episode. Try again.')
    expect(reportParams().get('code')).toBe('playback-resolution')
    expect(reportParams().get('provider')).toBe('netflix')
    expect(reportParams().get('titleId')).toBe('1261')
    expect(reportParams().get('v')).toBe('0.0.0-test')
    expect(errorSpy).toHaveBeenCalled()
    content.stop()
  })

  it('reports a failed season with its structured reason and title identity', async () => {
    window.history.replaceState({}, '', '/browse?jbv=1263')
    const root = createTitleDetails({ episodic: true })
    document.body.append(root)
    const { DiscoveryIncompleteError } = await import('../../src/types')
    playbackHarness.discoverEpisodes.mockRejectedValue(new DiscoveryIncompleteError(
      'Could not collect Season 4',
      { seasonLabel: 'Season 4', reason: 'render-timeout' },
    ))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const content = await import('../../src/content')
    await flushPromises()

    root.querySelector<HTMLButtonElement>('[data-uia="random-episode-btn"]')?.click()
    await vi.waitFor(() => {
      expect(root.querySelector<HTMLButtonElement>(
        '[data-uia="random-episode-btn"]',
      )?.dataset.state).toBe('error')
    })

    expect(document.querySelector('.ep-roulette-toast-text')?.textContent)
      .toBe('Could not load all seasons. Try again.')
    const params = reportParams()
    expect(params.get('code')).toBe('discovery')
    expect(params.get('reason')).toBe('render-timeout')
    expect(params.get('season')).toBe('Season 4')
    expect(params.get('provider')).toBe('netflix')
    expect(params.get('titleId')).toBe('1263')
    content.stop()
  })

  it('preserves a complete catalog when an overlay closes and reopens', async () => {
    window.history.replaceState({}, '', '/browse?jbv=1262')
    let root = createTitleDetails({ episodic: true })
    document.body.append(root)
    playbackHarness.playEpisode.mockRejectedValue(new Error('keep overlay open'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const content = await import('../../src/content')
    await flushPromises()

    root.querySelector<HTMLButtonElement>('[data-uia="random-episode-btn"]')?.click()
    await vi.waitFor(() => expect(playbackHarness.pickRandom).toHaveBeenCalledOnce())
    window.history.replaceState({}, '', '/browse')
    observerHarness.callback?.({ type: 'route-changed', url: window.location.href })
    root.remove()

    window.history.replaceState({}, '', '/browse?jbv=1262')
    root = createTitleDetails({ episodic: true })
    document.body.append(root)
    observerHarness.callback?.({ type: 'route-changed', url: window.location.href })
    await vi.waitFor(() => {
      expect(root.querySelector<HTMLElement>(
        '[data-uia="random-episode-btn"]',
      )?.dataset.state).toBe('ready')
    })
    root.querySelector<HTMLButtonElement>('[data-uia="random-episode-btn"]')!.click()
    await vi.waitFor(() => expect(playbackHarness.pickRandom).toHaveBeenCalledTimes(2))

    expect(playbackHarness.discoverEpisodes).toHaveBeenCalledOnce()
    content.stop()
  })

  it('turns a missing watch transition into a playback error toast', async () => {
    vi.useFakeTimers()
    window.history.replaceState({}, '', '/browse?jbv=127')
    const root = createTitleDetails({ episodic: true })
    document.body.append(root)
    const content = await import('../../src/content')
    await flushPromises()
    const button = root.querySelector<HTMLButtonElement>('[data-uia="random-episode-btn"]')!

    button.click()
    await flushPromises()
    await vi.advanceTimersByTimeAsync(5_000)

    expect(button.dataset.state).toBe('error')
    expect(document.querySelector('.ep-roulette-toast-text')?.textContent)
      .toBe('Could not start playback. Try again.')
    expect(reportParams().get('code')).toBe('playback-timeout')
    expect(reportParams().get('titleId')).toBe('127')
    content.stop()
  })

  async function completeRollUntilPlaybackPending(
    root: HTMLElement,
  ): Promise<void> {
    root.querySelector<HTMLButtonElement>('[data-uia="random-episode-btn"]')?.click()
    await vi.waitFor(() => expect(playbackHarness.playEpisode).toHaveBeenCalled())
    await playbackHarness.playEpisode.mock.results[0]?.value
    await flushPromises()
    await flushPromises()
  }

  it('accepts a watch route as playback confirmation', async () => {
    window.history.replaceState({}, '', '/browse?jbv=128')
    const root = createTitleDetails({ episodic: true })
    document.body.append(root)
    const content = await import('../../src/content')
    await flushPromises()
    await completeRollUntilPlaybackPending(root)

    window.history.replaceState({}, '', '/watch/999')
    observerHarness.callback?.({ type: 'route-changed', url: window.location.href })
    await flushPromises()

    expect(document.querySelector('[data-uia="random-episode-btn"]')).toBeNull()
    expect(document.querySelector('.ep-roulette-toast')).toBeNull()
    expect(playbackHarness.seekToBeginning).toHaveBeenCalledOnce()
    expect(playbackHarness.seekToBeginning).toHaveBeenCalledWith(expect.any(AbortSignal))
    content.stop()
  })

  it('does not seek when /watch/ is reached without a pending random roll', async () => {
    window.history.replaceState({}, '', '/browse?jbv=1281')
    document.body.append(createTitleDetails({ episodic: true }))
    const content = await import('../../src/content')
    await flushPromises()

    window.history.replaceState({}, '', '/watch/999')
    observerHarness.callback?.({ type: 'route-changed', url: window.location.href })
    await flushPromises()

    expect(playbackHarness.seekToBeginning).not.toHaveBeenCalled()
    content.stop()
  })

  it('still restarts after title-root abort before /watch/ is reported', async () => {
    window.history.replaceState({}, '', '/browse?jbv=1284')
    const root = createTitleDetails({ episodic: true })
    document.body.append(root)
    const content = await import('../../src/content')
    await flushPromises()
    await completeRollUntilPlaybackPending(root)

    // Netflix often removes the title root before the /watch/ route lands.
    // That aborts playbackConfirmation; restart must still arm from the click.
    root.remove()
    observerHarness.callback?.({
      type: 'title-root-removed',
      url: window.location.href,
      generation: observerHarness.observeTitleRoot.mock.calls[0]?.[1] as number,
    })
    await flushPromises()

    window.history.replaceState({}, '', '/watch/999')
    observerHarness.callback?.({ type: 'route-changed', url: window.location.href })
    await flushPromises()

    expect(playbackHarness.seekToBeginning).toHaveBeenCalledOnce()
    content.stop()
  })

  it('aborts the restart seek on stop', async () => {
    playbackHarness.seekToBeginning.mockImplementation(() => new Promise(() => {}))
    window.history.replaceState({}, '', '/browse?jbv=1282')
    const root = createTitleDetails({ episodic: true })
    document.body.append(root)
    const content = await import('../../src/content')
    await flushPromises()
    await completeRollUntilPlaybackPending(root)

    window.history.replaceState({}, '', '/watch/999')
    observerHarness.callback?.({ type: 'route-changed', url: window.location.href })
    await flushPromises()

    const signal = playbackHarness.seekToBeginning.mock.calls[0]?.[0] as AbortSignal
    expect(signal.aborted).toBe(false)
    content.stop()
    expect(signal.aborted).toBe(true)
  })

  it('aborts the restart seek when leaving /watch/', async () => {
    playbackHarness.seekToBeginning.mockImplementation(() => new Promise(() => {}))
    window.history.replaceState({}, '', '/browse?jbv=1283')
    const root = createTitleDetails({ episodic: true })
    document.body.append(root)
    const content = await import('../../src/content')
    await flushPromises()
    await completeRollUntilPlaybackPending(root)

    window.history.replaceState({}, '', '/watch/999')
    observerHarness.callback?.({ type: 'route-changed', url: window.location.href })
    await flushPromises()

    const signal = playbackHarness.seekToBeginning.mock.calls[0]?.[0] as AbortSignal
    expect(signal.aborted).toBe(false)

    window.history.replaceState({}, '', '/browse?jbv=1283')
    observerHarness.callback?.({ type: 'route-changed', url: window.location.href })
    await flushPromises()

    expect(signal.aborted).toBe(true)
    content.stop()
  })

  it('shows spawn feedback while the scoped Play button is pending', async () => {
    window.history.replaceState({}, '', '/browse?jbv=120')
    const root = createTitleDetails({ episodic: true, metadata: true })
    document.body.append(root)
    const content = await import('../../src/content')

    const indicator = root.querySelector<HTMLButtonElement>(
      '[data-uia="random-episode-btn"]',
    )
    expect(indicator?.dataset.phase).toBe('spawn')
    expect(indicator?.dataset.state).toBe('loading')
    expect(indicator?.disabled).toBe(true)

    const container = document.createElement('div')
    const playButton = document.createElement('button')
    playButton.dataset.uia = 'play-button'
    container.append(playButton)
    root.append(container)
    await flushPromises()

    const readyButton = root.querySelector<HTMLButtonElement>(
      '[data-uia="random-episode-btn"]',
    )
    expect(playButton.nextElementSibling).toBe(readyButton)
    expect(readyButton?.dataset.phase).toBeUndefined()
    expect(readyButton?.dataset.state).toBe('ready')
    content.stop()
  })

  it('does not inject a button for an unconfirmed movie root', async () => {
    window.history.replaceState({}, '', '/browse?jbv=121')
    document.body.append(createTitleDetails())
    const content = await import('../../src/content')
    await flushPromises()

    expect(document.querySelector('[data-uia="random-episode-btn"]')).toBeNull()
    content.stop()
  })

  it('uses one absolute deadline when the same title root is replaced', async () => {
    vi.useFakeTimers()
    window.history.replaceState({}, '', '/browse?jbv=13')
    const root = createTitleDetails()
    document.body.append(root)
    const content = await import('../../src/content')
    const firstGeneration = observerHarness.observeTitleRoot.mock.calls[0]?.[1] as number

    vi.advanceTimersByTime(4_900)
    root.remove()
    const replacement = createTitleDetails()
    document.body.append(replacement)
    observerHarness.callback?.({
      type: 'title-root-removed',
      url: window.location.href,
      generation: firstGeneration,
    })

    expect(observerHarness.observeTitleRoot).toHaveBeenLastCalledWith(
      replacement,
      firstGeneration + 1,
    )
    vi.advanceTimersByTime(100)
    expect(observerHarness.clearTitleObservation).toHaveBeenCalled()
    content.stop()
  })

  it('invalidates a confirmed context when its root is removed after the deadline', async () => {
    vi.useFakeTimers()
    window.history.replaceState({}, '', '/browse?jbv=131')
    const root = createTitleDetails({ episodic: true })
    document.body.append(root)
    const content = await import('../../src/content')
    const generation = observerHarness.observeTitleRoot.mock.calls[0]?.[1] as number

    vi.advanceTimersByTime(5_100)
    root.remove()
    observerHarness.callback?.({
      type: 'title-root-removed',
      url: window.location.href,
      generation,
    })

    expect(observerHarness.clearTitleObservation).toHaveBeenCalled()
    expect(observerHarness.observeForTitleRoot).not.toHaveBeenCalled()
    content.stop()
  })

  it('ignores stale generation DOM events after direct title navigation', async () => {
    window.history.replaceState({}, '', '/browse?jbv=14')
    document.body.append(createTitleDetails())
    const content = await import('../../src/content')
    const oldGeneration = observerHarness.observeTitleRoot.mock.calls[0]?.[1] as number

    window.history.replaceState({}, '', '/browse?jbv=15')
    observerHarness.callback?.({ type: 'route-changed', url: window.location.href })
    const callsAfterNavigation = observerHarness.observeTitleRoot.mock.calls.length
    observerHarness.callback?.({
      type: 'title-dom-changed',
      url: window.location.href,
      generation: oldGeneration,
    })

    expect(observerHarness.observeTitleRoot).toHaveBeenCalledTimes(callsAfterNavigation)
    content.stop()
  })

  it('aborts title A and suppresses its late discovery result after navigating to B', async () => {
    window.history.replaceState({}, '', '/browse?jbv=141')
    const rootA = createTitleDetails({ episodic: true })
    document.body.append(rootA)
    let resolveA!: (value: Awaited<ReturnType<typeof playbackHarness.discoverEpisodes>>) => void
    const delayedA = new Promise((resolve) => { resolveA = resolve })
    playbackHarness.discoverEpisodes.mockReturnValueOnce(delayedA)
    const content = await import('../../src/content')
    await flushPromises()
    rootA.querySelector<HTMLButtonElement>('[data-uia="random-episode-btn"]')?.click()
    await flushPromises()
    const signalA = playbackHarness.discoverEpisodes.mock.calls[0]?.[2] as AbortSignal

    rootA.remove()
    const rootB = createTitleDetails({ episodic: true })
    document.body.append(rootB)
    window.history.replaceState({}, '', '/browse?jbv=142')
    observerHarness.callback?.({ type: 'route-changed', url: window.location.href })
    await flushPromises()
    expect(signalA.aborted).toBe(true)

    resolveA({
      id: '141', totalSeasons: 1,
      episodes: [{
        seriesId: '141', seasonKey: 'implicit', seasonLabel: 'Episodes',
        seasonNumber: null, episodeIndex: 0, episodeNumber: 1,
        title: 'Late A', discoveredSeasonEpisodeCount: 1,
      }],
      discoveredAt: 1,
    })
    await flushPromises()

    expect(playbackHarness.pickRandom).not.toHaveBeenCalled()
    expect(playbackHarness.playEpisode).not.toHaveBeenCalled()
    expect(rootB.querySelector('[data-uia="random-episode-btn"]')).not.toBeNull()
    expect(document.querySelector('.ep-roulette-toast')).toBeNull()
    expect(document.querySelector('.ep-roulette-toast-action')).toBeNull()
    content.stop()
  })

  it('reattaches scoped observation for a same-title URL change', async () => {
    window.history.replaceState({}, '', '/browse?jbv=16')
    const root = createTitleDetails({ episodic: true })
    document.body.append(root)
    const content = await import('../../src/content')
    const generation = observerHarness.observeTitleRoot.mock.calls[0]?.[1] as number

    window.history.replaceState({}, '', '/genre/83?jbv=16#details')
    observerHarness.callback?.({ type: 'route-changed', url: window.location.href })

    expect(observerHarness.observeTitleRoot).toHaveBeenLastCalledWith(root, generation)
    content.stop()
  })

  it('removes button and feedback when the title context closes', async () => {
    window.history.replaceState({}, '', '/browse?jbv=17')
    document.body.append(createTitleDetails({ episodic: true }))
    const content = await import('../../src/content')
    const { showErrorToast } = await import('../../src/ui/feedback')
    await flushPromises()
    showErrorToast('Something went wrong. Try again.')

    expect(document.querySelector('[data-uia="random-episode-btn"]')).not.toBeNull()
    expect(document.querySelector('.ep-roulette-toast')).not.toBeNull()
    window.history.replaceState({}, '', '/browse')
    observerHarness.callback?.({ type: 'route-changed', url: window.location.href })

    expect(document.querySelector('[data-uia="random-episode-btn"]')).toBeNull()
    expect(document.querySelector('.ep-roulette-toast')).toBeNull()
    content.stop()
  })

  it('injects styles once and removes them on stop', async () => {
    const content = await import('../../src/content')

    content.start()
    expect(document.querySelectorAll('#ep-roulette-styles')).toHaveLength(1)
    content.stop()
    expect(document.getElementById('ep-roulette-styles')).toBeNull()
  })

  it('handles repeated start/stop and pagehide teardown while clearing cache', async () => {
    window.history.replaceState({}, '', '/browse?jbv=18')
    let root = createTitleDetails({ episodic: true })
    document.body.append(root)
    playbackHarness.playEpisode.mockRejectedValue(new Error('retain cache'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const content = await import('../../src/content')
    await flushPromises()
    content.start()
    expect(observerHarness.onStart).toHaveBeenCalledOnce()

    root.querySelector<HTMLButtonElement>('[data-uia="random-episode-btn"]')?.click()
    await vi.waitFor(() => expect(playbackHarness.discoverEpisodes).toHaveBeenCalledOnce())
    window.dispatchEvent(new PageTransitionEvent('pagehide'))
    expect(observerHarness.onStop).toHaveBeenCalled()
    expect(document.getElementById('ep-roulette-styles')).toBeNull()
    expect(document.querySelector('[data-uia="random-episode-btn"]')).toBeNull()
    expect(document.querySelector('.ep-roulette-toast')).toBeNull()
    content.stop()

    root.remove()
    root = createTitleDetails({ episodic: true })
    document.body.append(root)
    content.start()
    await flushPromises()
    root.querySelector<HTMLButtonElement>('[data-uia="random-episode-btn"]')?.click()
    await vi.waitFor(() => expect(playbackHarness.discoverEpisodes).toHaveBeenCalledTimes(2))
    content.stop()
  })

  it('responds to popup getStatus with no-series before series confirmation', async () => {
    window.history.replaceState({}, '', '/browse?jbv=19')
    document.body.append(createTitleDetails({ episodic: false }))
    const content = await import('../../src/content')
    await flushPromises()

    const listener = vi.mocked(chrome.runtime.onMessage.addListener).mock.calls[0]?.[0]
    expect(listener).toBeDefined()

    const sendResponse = vi.fn()
    expect(listener!({ type: 'getStatus' }, {}, sendResponse)).toBe(true)
    await vi.waitFor(() => expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'status', status: 'no-series' }),
    ))

    content.stop()
  })

  it('responds to popup getStatus with ready after series confirmation and button injection', async () => {
    window.history.replaceState({}, '', '/browse?jbv=20')
    const root = createTitleDetails({ episodic: true })
    document.body.append(root)
    const content = await import('../../src/content')
    await flushPromises()

    const listener = vi.mocked(chrome.runtime.onMessage.addListener).mock.calls[0]?.[0]
    const sendResponse = vi.fn()
    expect(listener!({ type: 'getStatus' }, {}, sendResponse)).toBe(true)
    await vi.waitFor(() => expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'status', status: 'ready' }),
    ))

    content.stop()
  })

  it('triggers playback via popup roll message', async () => {
    window.history.replaceState({}, '', '/browse?jbv=21')
    const root = createTitleDetails({ episodic: true })
    document.body.append(root)
    playbackHarness.discoverEpisodes.mockResolvedValue({
      id: '21', totalSeasons: 1, episodes: [], discoveredAt: Date.now(),
    })
    playbackHarness.playEpisode.mockResolvedValue(undefined)
    const content = await import('../../src/content')
    await flushPromises()

    const listener = vi.mocked(chrome.runtime.onMessage.addListener).mock.calls[0]?.[0]
    const sendResponse = vi.fn()
    listener!({ type: 'roll' }, {}, sendResponse)
    expect(sendResponse).toHaveBeenCalledWith({ type: 'roll-accepted' })

    await vi.waitFor(() => expect(playbackHarness.discoverEpisodes).toHaveBeenCalledOnce())

    content.stop()
  })

  it('rejects popup roll when no series is confirmed', async () => {
    window.history.replaceState({}, '', '/browse')
    const content = await import('../../src/content')
    await flushPromises()

    const listener = vi.mocked(chrome.runtime.onMessage.addListener).mock.calls[0]?.[0]
    const sendResponse = vi.fn()
    listener!({ type: 'roll' }, {}, sendResponse)
    expect(sendResponse).toHaveBeenCalledWith({ type: 'roll-rejected', reason: 'no-series' })

    content.stop()
  })

  it('runs the series roll from the keyboard shortcut and ignores it while loading', async () => {
    window.history.replaceState({}, '', '/browse?jbv=22')
    const root = createTitleDetails({ episodic: true })
    document.body.append(root)
    playbackHarness.discoverEpisodes.mockReturnValue(new Promise(() => undefined))
    const content = await import('../../src/content')
    await flushPromises()

    const listener = vi.mocked(chrome.runtime.onMessage.addListener).mock.calls[0]?.[0]
    const first = vi.fn()
    listener!({ type: 'shortcut' }, {}, first)
    expect(first).toHaveBeenCalledWith({ type: 'roll-accepted' })
    await vi.waitFor(() => expect(playbackHarness.discoverEpisodes).toHaveBeenCalledOnce())

    const second = vi.fn()
    listener!({ type: 'shortcut' }, {}, second)
    expect(second).toHaveBeenCalledWith({ type: 'roll-rejected', reason: 'loading' })
    await flushPromises()
    expect(playbackHarness.discoverEpisodes).toHaveBeenCalledOnce()

    content.stop()
  })

  it('ignores the keyboard shortcut when no button is on the page', async () => {
    window.history.replaceState({}, '', '/browse')
    const content = await import('../../src/content')
    await flushPromises()

    const listener = vi.mocked(chrome.runtime.onMessage.addListener).mock.calls[0]?.[0]
    const sendResponse = vi.fn()
    listener!({ type: 'shortcut' }, {}, sendResponse)
    expect(sendResponse).toHaveBeenCalledWith({ type: 'roll-rejected', reason: 'no-button' })
    expect(playbackHarness.discoverEpisodes).not.toHaveBeenCalled()

    content.stop()
  })
})

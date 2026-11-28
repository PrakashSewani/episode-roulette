import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { PopupMessageResponse, PopupPageInfo, PopupStatus } from '../../src/types'
import { installStorageMock, removeStorageMock } from '../helpers/storage-mock'

function setupDom(): void {
  document.body.innerHTML = `
    <p class="ep-roulette-status" id="status">Checking this page...</p>
    <button class="ep-roulette-roll" id="roll" disabled>
      <span class="ep-roulette-roll-icon">dice</span>
      <span class="ep-roulette-roll-text">Roll Random Episode</span>
    </button>
    <input type="checkbox" id="no-repeat" checked />
    <div id="seasons-section" hidden>
      <p id="seasons-empty" hidden></p>
      <ul id="seasons"></ul>
    </div>
    <ul id="history"></ul>
    <button type="button" id="clear-data">Clear data</button>
    <p id="data-status"></p>
  `
}

function mockTabsResponse(response: PopupMessageResponse | null): void {
  vi.mocked(chrome.tabs.query).mockResolvedValue([{ id: 1 }] as never)
  vi.mocked(chrome.tabs.sendMessage).mockResolvedValue(response as never)
}

async function settle(): Promise<void> {
  for (let i = 0; i < 30; i += 1) await Promise.resolve()
}

async function openPopup(status: PopupStatus, page: PopupPageInfo | null): Promise<void> {
  mockTabsResponse({ type: 'status', status, page })
  await import('../../src/popup/popup')
  await settle()
}

const text = (id: string): string => document.getElementById(id)!.textContent ?? ''
const rollButton = (): HTMLButtonElement => document.getElementById('roll') as HTMLButtonElement
const rollLabel = (): string => document.querySelector('.ep-roulette-roll-text')!.textContent ?? ''
const seasonBoxes = (): HTMLInputElement[] => [...document.querySelectorAll<HTMLInputElement>('#seasons input')]

const seriesPage: PopupPageInfo = {
  provider: 'prime-video',
  kind: 'series',
  catalogKey: 'prime-video:B0',
  seriesName: 'The Boys',
  seasons: [
    { key: 'detail:1', label: 'Season 1', episodeCount: 8 },
    { key: 'detail:2', label: 'Season 2', episodeCount: 8 },
  ],
}

describe('popup provider text and personalization (Phases 16-17)', () => {
  let data: Map<string, unknown>
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    setupDom()
    data = installStorageMock()
  })
  afterEach(() => removeStorageMock())

  it.each([
    [{ provider: 'netflix', kind: 'series' }, 'no-series', 'Open a Netflix TV series'],
    [{ provider: 'prime-video', kind: 'series' }, 'no-series', 'Open a Prime Video TV series'],
    [{ provider: 'prime-video', kind: 'series', catalogKey: 'prime-video:B0', seasons: null }, 'ready', 'Prime Video series detected'],
    [{ provider: 'netflix', kind: 'series', catalogKey: 'netflix:1', seasons: null }, 'ready', 'Netflix series detected'],
    [{ provider: 'netflix', kind: 'my-list' }, 'ready', 'Random Title from your Netflix My List.'],
    [{ provider: 'netflix', kind: 'genre' }, 'ready', 'Random Title from this Netflix genre.'],
    [{ provider: 'prime-video', kind: 'watchlist' }, 'ready', 'Random Title from your Prime Video watchlist.'],
    [{ provider: 'prime-video', kind: 'watchlist' }, 'loading', 'Picking a title...'],
  ] as const)('names the provider and page (%o, %s)', async (page, status, expected) => {
    await openPopup(status, page as PopupPageInfo)
    expect(text('status')).toContain(expected)
  })

  it('uses provider-neutral text off provider pages', async () => {
    vi.mocked(chrome.tabs.query).mockResolvedValue([{ id: 1 }] as never)
    vi.mocked(chrome.tabs.sendMessage).mockRejectedValue(new Error('no content script'))
    await import('../../src/popup/popup')
    await settle()
    expect(text('status')).toBe('Open a Netflix or Prime Video series to roll a random episode.')
    expect(rollButton().disabled).toBe(true)
  })

  it('labels the roll button Roll Random Title on browse pages', async () => {
    await openPopup('ready', { provider: 'prime-video', kind: 'watchlist' })
    expect(rollLabel()).toBe('Roll Random Title')
    expect(rollButton().disabled).toBe(false)
  })

  it('persists the no-repeat toggle', async () => {
    await openPopup('ready', seriesPage)
    const toggle = document.getElementById('no-repeat') as HTMLInputElement
    expect(toggle.checked).toBe(true)
    toggle.checked = false
    toggle.dispatchEvent(new Event('change'))
    await settle()
    expect(data.get('settings')).toEqual({ noRepeat: false })
  })

  it('renders season checkboxes, writes the filter, and blocks an all-excluded roll', async () => {
    data.set('filter:prime-video:B0', { excludedSeasonKeys: ['detail:1'], updatedAt: 1 })
    await openPopup('ready', seriesPage)
    expect(document.getElementById('seasons-section')!.hidden).toBe(false)
    expect(seasonBoxes().map((box) => [box.value, box.checked]))
      .toEqual([['detail:1', false], ['detail:2', true]])

    seasonBoxes()[1]!.checked = false
    seasonBoxes()[1]!.dispatchEvent(new Event('change'))
    await settle()
    expect(data.get('filter:prime-video:B0')).toMatchObject({ excludedSeasonKeys: ['detail:1', 'detail:2'] })
    expect(text('status')).toBe('All seasons are excluded. Check at least one season to roll.')
    expect(rollButton().disabled).toBe(true)

    seasonBoxes()[0]!.checked = true
    seasonBoxes()[0]!.dispatchEvent(new Event('change'))
    await settle()
    expect(data.get('filter:prime-video:B0')).toMatchObject({ excludedSeasonKeys: ['detail:2'] })
    expect(rollButton().disabled).toBe(false)
  })

  it('asks for a first roll when seasons are unknown', async () => {
    await openPopup('ready', { ...seriesPage, seasons: null })
    expect(document.getElementById('seasons-empty')!.hidden).toBe(false)
    expect(seasonBoxes()).toHaveLength(0)
  })

  it('hides the season filter on browse pages', async () => {
    await openPopup('ready', { provider: 'netflix', kind: 'genre' })
    expect(document.getElementById('seasons-section')!.hidden).toBe(true)
  })

  it('shows recent rolls newest first and offers Roll again for the current series', async () => {
    const now = Date.now()
    data.set('history', [
      { provider: 'prime-video', catalogKey: 'prime-video:B0', titleId: 'B0', seriesName: 'The Boys', label: 'Season 2, Episode 3: X', rolledAt: now - 120_000 },
      { provider: 'netflix', catalogKey: 'netflix:7', titleId: '7', seriesName: null, label: 'Season 1, Episode 1', rolledAt: now - 7_200_000 },
    ])
    await openPopup('ready', seriesPage)
    const items = [...document.querySelectorAll('#history li')].map((item) => item.textContent)
    expect(items).toEqual([
      'Prime Video · The BoysSeason 2, Episode 3: X · 2 min ago',
      'Netflix · 7Season 1, Episode 1 · 2 h ago',
    ])
    expect(rollLabel()).toBe('Roll again')
  })

  it('Roll again sends the same roll message', async () => {
    data.set('history', [
      { provider: 'prime-video', catalogKey: 'prime-video:B0', titleId: 'B0', seriesName: null, label: 'L', rolledAt: Date.now() },
    ])
    await openPopup('ready', seriesPage)
    vi.mocked(chrome.tabs.sendMessage).mockResolvedValue({ type: 'roll-accepted' } as never)
    const close = vi.spyOn(window, 'close').mockImplementation(() => {})
    rollButton().click()
    await settle()
    expect(vi.mocked(chrome.tabs.sendMessage).mock.calls.map((call) => call[1])).toContainEqual({ type: 'roll' })
    expect(close).toHaveBeenCalledOnce()
  })

  it('shows an empty history message', async () => {
    await openPopup('ready', seriesPage)
    expect(text('history')).toBe('No rolls yet.')
    expect(rollLabel()).toBe('Roll Random Episode')
  })

  it('clears all stored data and re-renders defaults', async () => {
    data.set('settings', { noRepeat: false })
    data.set('history', [
      { provider: 'netflix', catalogKey: 'netflix:7', titleId: '7', seriesName: null, label: 'L', rolledAt: Date.now() },
    ])
    data.set('filter:prime-video:B0', { excludedSeasonKeys: ['detail:1'], updatedAt: 1 })
    await openPopup('ready', seriesPage)
    expect((document.getElementById('no-repeat') as HTMLInputElement).checked).toBe(false)

    ;(document.getElementById('clear-data') as HTMLButtonElement).click()
    await settle()
    expect(data.size).toBe(0)
    expect((document.getElementById('no-repeat') as HTMLInputElement).checked).toBe(true)
    expect(text('history')).toBe('No rolls yet.')
    expect(seasonBoxes().every((box) => box.checked)).toBe(true)
    expect(text('data-status')).toBe('Stored data cleared.')
  })

  it('still renders defaults when storage is unavailable', async () => {
    removeStorageMock()
    await openPopup('ready', seriesPage)
    expect((document.getElementById('no-repeat') as HTMLInputElement).checked).toBe(true)
    expect(text('history')).toBe('No rolls yet.')
    expect(seasonBoxes()).toHaveLength(2)
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  addHistoryEntry,
  CATALOG_TTL_MS,
  clearAllData,
  getHistory,
  getRolledKeys,
  getSeasonFilter,
  getSettings,
  getStoredCatalog,
  HISTORY_LIMIT,
  isStorageAvailable,
  MAX_STORED_CATALOGS,
  removeStoredCatalog,
  saveCatalog,
  setRolledKeys,
  setSeasonFilter,
  setSettings,
} from '../../src/storage/store'
import type { RollHistoryEntry, SeriesInfo } from '../../src/types'
import { installStorageMock, removeStorageMock } from '../helpers/storage-mock'

function catalog(id: string, provider: 'netflix' | 'prime-video' = 'netflix'): SeriesInfo {
  return {
    provider,
    id,
    totalSeasons: 1,
    discoveredAt: 1,
    episodes: [{
      provider, seriesId: id, seasonKey: 's1', seasonLabel: 'Season 1', seasonNumber: 1,
      episodeIndex: 0, episodeNumber: 1, title: 'Pilot', normalizedTitle: 'pilot',
      discoveredSeasonEpisodeCount: 1,
    }],
  }
}

function entry(n: number): RollHistoryEntry {
  return {
    provider: 'netflix', catalogKey: `netflix:${n}`, titleId: String(n),
    seriesName: null, label: `Season 1, Episode ${n}`, rolledAt: n,
  }
}

describe('storage store', () => {
  let data: Map<string, unknown>
  beforeEach(() => {
    data = installStorageMock()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => removeStorageMock())

  it('returns defaults when empty', async () => {
    expect(await getSettings()).toEqual({ noRepeat: true })
    expect(await getHistory()).toEqual([])
    expect(await getRolledKeys('netflix:1')).toEqual([])
    expect(await getSeasonFilter('netflix:1')).toEqual([])
    expect(await getStoredCatalog('netflix:1')).toBeNull()
  })

  it('returns defaults when storage is unavailable and never throws on writes', async () => {
    removeStorageMock()
    expect(isStorageAvailable()).toBe(false)
    expect(await getSettings()).toEqual({ noRepeat: true })
    await expect(setSettings({ noRepeat: false })).resolves.toBeUndefined()
    await expect(saveCatalog('netflix:1', catalog('1'))).resolves.toBeUndefined()
    await expect(clearAllData()).resolves.toBeUndefined()
  })

  it('returns defaults when storage throws', async () => {
    const local = chrome.storage.local as unknown as Record<string, ReturnType<typeof vi.fn>>
    local.get!.mockRejectedValue(new Error('boom'))
    local.set!.mockRejectedValue(new Error('boom'))
    expect(await getSettings()).toEqual({ noRepeat: true })
    await expect(setRolledKeys('netflix:1', ['a'])).resolves.toBeUndefined()
  })

  it('treats invalid values as missing', async () => {
    data.set('settings', { noRepeat: 'yes' })
    data.set('history', [{ bogus: true }, entry(1)])
    data.set('rolled:netflix:1', { episodeKeys: [1, 2] })
    data.set('filter:netflix:1', 'nope')
    expect(await getSettings()).toEqual({ noRepeat: true })
    expect(await getHistory()).toEqual([entry(1)])
    expect(await getRolledKeys('netflix:1')).toEqual([])
    expect(await getSeasonFilter('netflix:1')).toEqual([])
  })

  it('writes the schema version and resets unknown versions', async () => {
    await setSettings({ noRepeat: false })
    expect(data.get('schemaVersion')).toBe(1)
    expect(await getSettings()).toEqual({ noRepeat: false })

    data.set('schemaVersion', 99)
    data.set('history', [entry(1)])
    await setRolledKeys('netflix:1', ['s1#0'])
    expect(data.get('schemaVersion')).toBe(1)
    expect(data.has('history')).toBe(false)
    expect(await getRolledKeys('netflix:1')).toEqual(['s1#0'])
  })

  it('keeps the newest history entries first, capped at 10', async () => {
    for (let n = 1; n <= HISTORY_LIMIT + 3; n += 1) await addHistoryEntry(entry(n))
    const history = await getHistory()
    expect(history).toHaveLength(HISTORY_LIMIT)
    expect(history[0]!.rolledAt).toBe(HISTORY_LIMIT + 3)
    expect(history[history.length - 1]!.rolledAt).toBe(4)
  })

  it('round-trips rolled keys and season filters, removing an empty filter', async () => {
    await setRolledKeys('prime-video:x', ['a', 'b'])
    await setSeasonFilter('prime-video:x', ['detail:2'])
    expect(await getRolledKeys('prime-video:x')).toEqual(['a', 'b'])
    expect(await getSeasonFilter('prime-video:x')).toEqual(['detail:2'])
    await setSeasonFilter('prime-video:x', [])
    expect(data.has('filter:prime-video:x')).toBe(false)
  })

  it('returns a fresh catalog and expires it after 24 h', async () => {
    await saveCatalog('netflix:1', catalog('1'), 1_000)
    expect(await getStoredCatalog('netflix:1', 1_000 + CATALOG_TTL_MS - 1)).toEqual(catalog('1'))
    expect(await getStoredCatalog('netflix:1', 1_000 + CATALOG_TTL_MS)).toBeNull()
    expect(data.has('catalog:netflix:1')).toBe(false)
  })

  it('rejects a catalog stored under the wrong key or with no episodes', async () => {
    data.set('catalog:netflix:1', { savedAt: Date.now(), catalog: catalog('2') })
    expect(await getStoredCatalog('netflix:1')).toBeNull()
    data.set('catalog:netflix:3', { savedAt: Date.now(), catalog: { ...catalog('3'), episodes: [] } })
    expect(await getStoredCatalog('netflix:3')).toBeNull()
  })

  it('removes a catalog on invalidation', async () => {
    await saveCatalog('netflix:1', catalog('1'))
    await removeStoredCatalog('netflix:1')
    expect(await getStoredCatalog('netflix:1')).toBeNull()
  })

  it('prunes expired catalogs and keeps at most 20', async () => {
    const now = CATALOG_TTL_MS * 2
    data.set('catalog:netflix:old', { savedAt: now - CATALOG_TTL_MS - 1, catalog: catalog('old') })
    for (let n = 0; n < MAX_STORED_CATALOGS; n += 1) {
      data.set(`catalog:netflix:${n}`, { savedAt: now - 1000 + n, catalog: catalog(String(n)) })
    }
    await saveCatalog('netflix:new', catalog('new'), now)
    const catalogKeys = [...data.keys()].filter((key) => key.startsWith('catalog:'))
    expect(catalogKeys).toHaveLength(MAX_STORED_CATALOGS)
    expect(data.has('catalog:netflix:old')).toBe(false)
    expect(data.has('catalog:netflix:0')).toBe(false)
    expect(data.has('catalog:netflix:new')).toBe(true)
  })

  it('clears all data', async () => {
    await setSettings({ noRepeat: false })
    await addHistoryEntry(entry(1))
    await clearAllData()
    expect(data.size).toBe(0)
    expect(await getSettings()).toEqual({ noRepeat: true })
  })
})

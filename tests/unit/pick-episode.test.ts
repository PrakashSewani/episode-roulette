import { describe, expect, it } from 'vitest'

import { episodeKey, pickEpisode } from '../../src/engine/randomizer'
import { AllSeasonsExcludedError, NoEpisodesError, type Episode } from '../../src/types'

function ep(season: number, index: number): Episode {
  return {
    provider: 'netflix', seriesId: '1', seasonKey: `s${season}`, seasonLabel: `Season ${season}`,
    seasonNumber: season, episodeIndex: index, episodeNumber: index + 1, title: `E${index + 1}`,
    normalizedTitle: null, discoveredSeasonEpisodeCount: 3,
  }
}

const catalog = [ep(1, 0), ep(1, 1), ep(1, 2), ep(2, 0), ep(2, 1)]
const on = { excludedSeasonKeys: [], rolledKeys: [], noRepeat: true }

describe('pickEpisode', () => {
  it('keys episodes by season and index', () => {
    expect(episodeKey(ep(2, 1))).toBe('s2#1')
  })

  it('draws every eligible episode exactly once per cycle, then resets', () => {
    let rolled: string[] = []
    const seen = new Set<string>()
    for (let i = 0; i < catalog.length; i += 1) {
      const pick = pickEpisode(catalog, { ...on, rolledKeys: rolled })
      expect(pick.cycleReset).toBe(false)
      expect(pick.poolSize).toBe(catalog.length - i)
      seen.add(episodeKey(pick.episode))
      rolled = pick.rolledKeys
    }
    expect(seen.size).toBe(catalog.length)
    const next = pickEpisode(catalog, { ...on, rolledKeys: rolled })
    expect(next.cycleReset).toBe(true)
    expect(next.poolSize).toBe(catalog.length)
    expect(next.rolledKeys).toEqual([episodeKey(next.episode)])
  })

  it('is uniform over the remaining set', () => {
    const counts = new Map<string, number>()
    const rolledKeys = ['s1#0', 's1#1']
    const runs = 6000
    for (let i = 0; i < runs; i += 1) {
      const key = episodeKey(pickEpisode(catalog, { ...on, rolledKeys }).episode)
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    expect([...counts.keys()].sort()).toEqual(['s1#2', 's2#0', 's2#1'])
    for (const count of counts.values()) {
      expect(count).toBeGreaterThan(runs / 3 * 0.85)
      expect(count).toBeLessThan(runs / 3 * 1.15)
    }
  })

  it('narrows to included seasons and resets only the eligible keys', () => {
    for (let i = 0; i < 50; i += 1) {
      expect(pickEpisode(catalog, { ...on, excludedSeasonKeys: ['s1'] }).episode.seasonKey).toBe('s2')
    }
    const pick = pickEpisode(catalog, {
      ...on, excludedSeasonKeys: ['s1'], rolledKeys: ['s1#0', 's2#0', 's2#1'],
    })
    expect(pick.cycleReset).toBe(true)
    expect(pick.rolledKeys).toEqual(['s1#0', episodeKey(pick.episode)])
  })

  it('ignores excluded keys absent from the catalog', () => {
    expect(pickEpisode(catalog, { ...on, excludedSeasonKeys: ['gone'] }).poolSize).toBe(5)
  })

  it('throws when every season is excluded or the catalog is empty', () => {
    expect(() => pickEpisode(catalog, { ...on, excludedSeasonKeys: ['s1', 's2'] }))
      .toThrow(AllSeasonsExcludedError)
    expect(() => pickEpisode([], on)).toThrow(NoEpisodesError)
  })

  it('prunes rolled keys that are no longer in the catalog', () => {
    const pick = pickEpisode(catalog, { ...on, rolledKeys: ['s9#9', 's1#0'] })
    expect(pick.rolledKeys).not.toContain('s9#9')
    expect(pick.rolledKeys[0]).toBe('s1#0')
  })

  it('ignores and preserves the rolled set when no-repeat is off', () => {
    const rolledKeys = catalog.map(episodeKey)
    const pick = pickEpisode(catalog, { ...on, noRepeat: false, rolledKeys })
    expect(pick.poolSize).toBe(5)
    expect(pick.cycleReset).toBe(false)
    expect(pick.rolledKeys).toEqual(rolledKeys)
  })
})

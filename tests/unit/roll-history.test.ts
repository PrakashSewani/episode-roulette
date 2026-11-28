import { describe, expect, it } from 'vitest'

import {
  buildHistoryEntry,
  formatEpisodeLabel,
  formatRelativeTime,
  seasonsOf,
  seriesNameFromDocumentTitle,
} from '../../src/engine/roll-history'
import type { Episode, SeriesInfo } from '../../src/types'

function ep(season: number, index: number, title = 'Pilot'): Episode {
  return {
    provider: 'prime-video', seriesId: 'B0', seasonKey: `detail:${season}`, seasonLabel: `Season ${season}`,
    seasonNumber: season, episodeIndex: index, episodeNumber: null, title,
    normalizedTitle: null, discoveredSeasonEpisodeCount: 2,
  }
}

describe('roll history helpers', () => {
  it('formats labels like the selection toast', () => {
    expect(formatEpisodeLabel(ep(2, 4))).toBe('Season 2, Episode 5: Pilot')
    expect(formatEpisodeLabel(ep(1, 0, 'Unknown Episode'))).toBe('Season 1, Episode 1')
  })

  it('reads series names from tab titles and rejects generic pages', () => {
    expect(seriesNameFromDocumentTitle('netflix', 'Stranger Things | Netflix Official Site')).toBe('Stranger Things')
    expect(seriesNameFromDocumentTitle('netflix', 'Watch Dark | Netflix Official Site')).toBe('Dark')
    expect(seriesNameFromDocumentTitle('netflix', 'Home - Netflix')).toBeNull()
    expect(seriesNameFromDocumentTitle('netflix', 'Netflix')).toBeNull()
    expect(seriesNameFromDocumentTitle('netflix', 'My List | Netflix')).toBeNull()
    expect(seriesNameFromDocumentTitle('prime-video', 'Prime Video: The Boys - Season 1')).toBe('The Boys')
    expect(seriesNameFromDocumentTitle('prime-video', 'Watch The Boys - Season 2 | Prime Video')).toBe('The Boys')
    expect(seriesNameFromDocumentTitle('prime-video', 'Prime Video')).toBeNull()
    expect(seriesNameFromDocumentTitle('prime-video', 'Something else')).toBeNull()
  })

  it('builds history entries', () => {
    expect(buildHistoryEntry('prime-video:B0', ep(1, 0), 'B0', 'The Boys', 5)).toEqual({
      provider: 'prime-video', catalogKey: 'prime-video:B0', titleId: 'B0',
      seriesName: 'The Boys', label: 'Season 1, Episode 1: Pilot', rolledAt: 5,
    })
  })

  it('lists distinct seasons in catalog order with counts', () => {
    const catalog: SeriesInfo = {
      provider: 'prime-video', id: 'B0', totalSeasons: 2, discoveredAt: 1,
      episodes: [ep(1, 0), ep(1, 1), ep(2, 0)],
    }
    expect(seasonsOf(catalog)).toEqual([
      { key: 'detail:1', label: 'Season 1', episodeCount: 2 },
      { key: 'detail:2', label: 'Season 2', episodeCount: 1 },
    ])
  })

  it('formats relative times', () => {
    const now = 10 * 86_400_000
    expect(formatRelativeTime(now - 10_000, now)).toBe('just now')
    expect(formatRelativeTime(now - 5 * 60_000, now)).toBe('5 min ago')
    expect(formatRelativeTime(now - 3 * 3_600_000, now)).toBe('3 h ago')
    expect(formatRelativeTime(now - 2 * 86_400_000, now)).toBe('2 d ago')
  })
})

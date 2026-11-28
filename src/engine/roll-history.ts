import type {
  CatalogKey,
  Episode,
  PopupSeason,
  ProviderId,
  RollHistoryEntry,
  SeriesInfo,
} from '../types'

/** Pure helpers for Phase 17 roll history and popup season options. */

export function formatEpisodeLabel(episode: Episode): string {
  const episodeNumber = episode.episodeNumber ?? episode.episodeIndex + 1
  const title = episode.title === 'Unknown Episode' ? '' : `: ${episode.title}`
  return `${episode.seasonLabel}, Episode ${episodeNumber}${title}`
}

const NETFLIX_GENERIC = new Set(['home', 'netflix', 'my list', 'tv shows', 'movies', 'new & popular', 'browse', 'games'])

/** Best-effort series name from the tab title; null when it is generic or unrecognized. */
export function seriesNameFromDocumentTitle(provider: ProviderId, title: string): string | null {
  let name = title.trim()
  if (provider === 'netflix') {
    const match = /^(?:Watch\s+)?(.+?)\s*\|\s*Netflix/u.exec(name)
    if (match === null) return null
    name = match[1]!.trim()
    if (NETFLIX_GENERIC.has(name.toLowerCase()) || / - Netflix$/u.test(name)) return null
    return name.length > 0 ? name : null
  }
  if (!/Prime Video/u.test(name)) return null
  name = name
    .replace(/^Prime Video:\s*/u, '')
    .replace(/\s*[|-]\s*Prime Video\s*$/u, '')
    .replace(/^Watch\s+/u, '')
    .replace(/\s*[-,–]\s*Season\s+\d+\s*$/u, '')
    .trim()
  if (name.length === 0 || name === 'Prime Video') return null
  return name
}

export function buildHistoryEntry(
  catalogKey: CatalogKey,
  episode: Episode,
  titleId: string,
  seriesName: string | null,
  rolledAt: number,
): RollHistoryEntry {
  return {
    provider: episode.provider,
    catalogKey,
    titleId,
    seriesName,
    label: formatEpisodeLabel(episode),
    rolledAt,
  }
}

/** Distinct seasons in catalog order. */
export function seasonsOf(catalog: SeriesInfo): PopupSeason[] {
  const seasons = new Map<string, PopupSeason>()
  for (const episode of catalog.episodes) {
    const existing = seasons.get(episode.seasonKey)
    if (existing === undefined) {
      seasons.set(episode.seasonKey, { key: episode.seasonKey, label: episode.seasonLabel, episodeCount: 1 })
    } else {
      existing.episodeCount += 1
    }
  }
  return [...seasons.values()]
}

export function formatRelativeTime(then: number, now: number): string {
  const minutes = Math.floor(Math.max(0, now - then) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  return `${Math.floor(hours / 24)} d ago`
}

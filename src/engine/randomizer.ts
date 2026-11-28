import { AllSeasonsExcludedError, NoEpisodesError, type Episode } from '../types'

export function pickRandom<T>(items: T[]): T {
  if (items.length === 0) {
    throw new Error('Cannot pick random episode from empty array')
  }

  return items[Math.floor(Math.random() * items.length)]!
}

/** Stable per-catalog episode identity used by no-repeat (Phase 17). */
export function episodeKey(episode: Episode): string {
  return `${episode.seasonKey}#${episode.episodeIndex}`
}

export interface EpisodePickOptions {
  /** Season keys the user excluded; keys absent from the catalog are ignored. */
  excludedSeasonKeys: readonly string[]
  /** Episode keys already rolled in the current no-repeat cycle. */
  rolledKeys: readonly string[]
  noRepeat: boolean
}

export interface EpisodePick {
  episode: Episode
  /** The rolled set to store after this pick is played. */
  rolledKeys: string[]
  /** True when every eligible episode had been rolled and the cycle restarted. */
  cycleReset: boolean
  /** Size of the set the pick was drawn from. */
  poolSize: number
}

/**
 * Pick from the complete catalog, narrowed by the season filter and, when
 * enabled, the no-repeat cycle. Uniform over the set it draws from.
 */
export function pickEpisode(episodes: Episode[], options: EpisodePickOptions): EpisodePick {
  if (episodes.length === 0) {
    throw new NoEpisodesError('No episodes found')
  }
  const excluded = new Set(options.excludedSeasonKeys)
  const eligible = episodes.filter((episode) => !excluded.has(episode.seasonKey))
  if (eligible.length === 0) {
    throw new AllSeasonsExcludedError('Every season is excluded by the season filter')
  }
  const catalogKeys = new Set(episodes.map(episodeKey))
  const rolled = options.rolledKeys.filter((key) => catalogKeys.has(key))

  if (!options.noRepeat) {
    return { episode: pickRandom(eligible), rolledKeys: rolled, cycleReset: false, poolSize: eligible.length }
  }

  const rolledSet = new Set(rolled)
  let remaining = eligible.filter((episode) => !rolledSet.has(episodeKey(episode)))
  let cycleReset = false
  let base = rolled
  if (remaining.length === 0) {
    const eligibleKeys = new Set(eligible.map(episodeKey))
    base = rolled.filter((key) => !eligibleKeys.has(key))
    remaining = eligible
    cycleReset = true
  }
  const episode = pickRandom(remaining)
  return {
    episode,
    rolledKeys: [...base, episodeKey(episode)],
    cycleReset,
    poolSize: remaining.length,
  }
}

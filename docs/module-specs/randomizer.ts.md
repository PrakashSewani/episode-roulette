# randomizer.ts — Random Selection

## Purpose

Select one episode uniformly at random from an array of episodes.

---

## Responsibilities

1. Accept an array of episodes
2. Return one episode with equal probability
3. Pure function — no side effects

---

## API

```typescript
import { Episode } from '../types'

/**
 * Pick one episode at random with uniform probability.
 * @param episodes - Array of available episodes
 * @returns One randomly selected episode
 * @throws Error if episodes array is empty
 */
export function pickRandom<T>(items: T[]): T
```

---

## Implementation

```typescript
export function pickRandom<T>(items: T[]): T {
  if (items.length === 0) {
    throw new Error('Cannot pick random episode from empty array')
  }
  const index = Math.floor(Math.random() * items.length)
  return items[index]
}
```

---

## Randomness

- Uses `Math.random()` which is sufficient for this use case
- Not cryptographically secure (not needed)
- Uniform distribution across all episodes
- Each invocation is independent of all previous invocations
- The module never reads or writes selection history
- Repeated selection of the same episode is valid pure-random behavior

---

## Edge Cases

| Case | Behavior |
|------|----------|
| Empty array | Throw error |
| Single episode | Return that episode |
| 1000+ episodes | Works fine (linear scan not needed, O(1)) |

---

## Testing

- Unit test: Returns element from array
- Unit test: Throws on empty array
- Unit test: Distribution is roughly uniform (statistical test over many calls)

## Generic Use (Phase 14, 2026-11-28)

`pickRandom` is generic over the item type. Phase 14 reuses it unchanged for uniform selection over distinct `BrowseTitle` records. Behavior, the empty-array error, and the no-history rule are identical for episodes and titles.

## Personalized Episode Pick (Phase 17, 2026-11-28)

Phase 17 replaces the history-free rule for **series episode rolls only**, under the user-approved storage policy (`docs/implementation-plan.md`, Phase 17). `pickRandom` itself stays generic and history-free. The browse Random Title pick (Phases 14 and 15) still calls `pickRandom` over the browse candidates without changes.

```typescript
/** Stable per-catalog identity of an episode: `${seasonKey}#${episodeIndex}`. */
export function episodeKey(episode: Episode): string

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

export function pickEpisode(episodes: Episode[], options: EpisodePickOptions): EpisodePick
```

Rules (pure, no storage access):

1. `episodes` must be the complete catalog. Discovery stays complete, and the season filter and no-repeat only narrow the pick. An empty catalog throws `NoEpisodesError`.
2. **Eligible** = the episodes whose `seasonKey` is not excluded. If no episode is eligible while the catalog has episodes, throw `AllSeasonsExcludedError`.
3. `rolledKeys` is first pruned to keys that exist in the catalog.
4. **No-repeat off**: pick uniformly from the eligible set. `rolledKeys` is returned unchanged (pruned).
5. **No-repeat on**: remaining = eligible minus rolled. If remaining is empty, the cycle resets: the eligible keys are removed from the rolled set, remaining = eligible, and `cycleReset = true`. Pick uniformly from remaining with `pickRandom`, then return the rolled set plus the pick.
6. Every pick is uniform over the set it is drawn from. Rolled keys of excluded seasons are kept, so re-including a season resumes its cycle.

`content.ts` stores the returned `rolledKeys` only after the provider's `playEpisode` resolves. A pick that fails to resolve, and a stale-cache retry, are never recorded.

### Testing

- Uniformity over the remaining set (statistical)
- Each eligible episode is drawn exactly once per cycle, then the cycle resets
- Season exclusion narrows the pool, excluded keys absent from the catalog are ignored, and an all-excluded filter throws `AllSeasonsExcludedError`
- Rolled keys that are no longer in the catalog are pruned
- No-repeat off ignores the rolled set and returns it unchanged

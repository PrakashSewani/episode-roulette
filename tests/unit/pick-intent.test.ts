import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  armPickIntent,
  clearPendingRepick,
  clearPickIntent,
  consumePendingRepick,
  consumePickIntent,
  MAX_REPICKS,
  peekPickIntent,
  PICK_INTENT_TTL_MS,
  planRepick,
  resetPickState,
  withoutDropped,
} from '../../src/engine/pick-intent'
import type { BrowseTitle, PickIntent } from '../../src/types'

const KEY = 'prime-video:watchlist:all'

function title(id: string): BrowseTitle {
  return { provider: 'prime-video', titleId: id, name: id, rowLabel: 'Watchlist', position: 0 }
}

const CANDIDATES = ['A', 'B', 'C'].map(title)

const intent = {
  provider: 'netflix' as const,
  titleId: '81091393',
  source: 'my-list' as const,
  name: 'Fight Club',
  browseKey: 'netflix:my-list:my-list',
  candidates: [] as BrowseTitle[],
  repicks: 0,
}

function pick(titleId: string, candidates: BrowseTitle[], repicks = 0): PickIntent {
  return {
    provider: 'prime-video', titleId, source: 'watchlist', name: titleId,
    browseKey: KEY, candidates, repicks, expiresAt: 0,
  }
}

describe('pick intent', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    resetPickState()
  })
  afterEach(() => { vi.useRealTimers() })

  it('is consumed exactly once by the matching title', () => {
    armPickIntent(intent)
    expect(consumePickIntent('netflix', '81091393')).toMatchObject(intent)
    expect(consumePickIntent('netflix', '81091393')).toBeNull()
  })

  it('is dropped by a different title or provider', () => {
    armPickIntent(intent)
    expect(consumePickIntent('netflix', '1')).toBeNull()
    expect(peekPickIntent()).toBeNull()

    armPickIntent(intent)
    expect(consumePickIntent('prime-video', '81091393')).toBeNull()
  })

  it('expires after its TTL', () => {
    armPickIntent(intent)
    vi.advanceTimersByTime(PICK_INTENT_TTL_MS)
    expect(consumePickIntent('netflix', '81091393')).toBeNull()
  })

  it('clears without consuming', () => {
    armPickIntent(intent)
    clearPickIntent()
    expect(peekPickIntent()).toBeNull()
  })
})

describe('bounded re-pick', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    resetPickState()
  })
  afterEach(() => { vi.useRealTimers() })

  it('plans one re-pick from the remaining candidates and drops the title for the page', () => {
    const next = planRepick(pick('B', CANDIDATES))
    expect(next?.candidates.map((candidate) => candidate.titleId)).toEqual(['A', 'C'])
    expect(next?.repicks).toBe(1)
    expect(withoutDropped(KEY, CANDIDATES).map((candidate) => candidate.titleId)).toEqual(['A', 'C'])
    // Another page is unaffected.
    expect(withoutDropped('netflix:my-list:my-list', CANDIDATES)).toHaveLength(3)

    expect(consumePendingRepick('netflix:my-list:my-list')).toBeNull()
    expect(consumePendingRepick(KEY)).toEqual(next)
    expect(consumePendingRepick(KEY)).toBeNull()
  })

  it(`stops after ${MAX_REPICKS} re-picks`, () => {
    const many = ['A', 'B', 'C', 'D', 'E', 'F'].map(title)
    expect(planRepick(pick('A', many, MAX_REPICKS - 1))?.repicks).toBe(MAX_REPICKS)
    clearPendingRepick()
    expect(planRepick(pick('B', many, MAX_REPICKS))).toBeNull()
    expect(consumePendingRepick(KEY)).toBeNull()
  })

  it('stops when every candidate has proven unplayable', () => {
    expect(planRepick(pick('A', [title('A')]))).toBeNull()
  })

  it('expires a pending re-pick whose page never returns', () => {
    planRepick(pick('A', CANDIDATES))
    vi.advanceTimersByTime(15_000)
    expect(consumePendingRepick(KEY)).toBeNull()
  })

  it('forgets dropped titles on reset', () => {
    planRepick(pick('A', CANDIDATES))
    resetPickState()
    expect(withoutDropped(KEY, CANDIDATES)).toHaveLength(3)
  })
})

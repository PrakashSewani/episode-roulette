import type { BrowseTitle, PendingRepick, PickIntent, ProviderId } from '../types'

export const PICK_INTENT_TTL_MS = 15_000
export const PENDING_REPICK_TTL_MS = 15_000
export const MAX_REPICKS = 3

let intent: PickIntent | null = null
let pendingRepick: PendingRepick | null = null
/** Unplayable title IDs per browse page, for this content-script lifetime only. */
const droppedByPage = new Map<string, Set<string>>()

export function armPickIntent(next: Omit<PickIntent, 'expiresAt'>): void {
  intent = { ...next, expiresAt: performance.now() + PICK_INTENT_TTL_MS }
}

export function peekPickIntent(): PickIntent | null {
  if (intent !== null && performance.now() >= intent.expiresAt) {
    intent = null
  }
  return intent
}

/** Returns and clears a matching, unexpired intent; otherwise clears it and returns null. */
export function consumePickIntent(provider: ProviderId, titleId: string): PickIntent | null {
  const current = peekPickIntent()
  intent = null
  if (current === null || current.provider !== provider || current.titleId !== titleId) {
    return null
  }
  return current
}

export function clearPickIntent(): void {
  intent = null
}

export function dropTitle(browseKey: string, titleId: string): void {
  let dropped = droppedByPage.get(browseKey)
  if (dropped === undefined) {
    dropped = new Set()
    droppedByPage.set(browseKey, dropped)
  }
  dropped.add(titleId)
}

/** Remove titles already proven unplayable on this page. */
export function withoutDropped(browseKey: string, titles: BrowseTitle[]): BrowseTitle[] {
  const dropped = droppedByPage.get(browseKey)
  return dropped === undefined ? titles : titles.filter((title) => !dropped.has(title.titleId))
}

/**
 * Record an unplayable pick and decide whether the roll may re-pick.
 * Returns the pending re-pick to resume on the browse page, or null when the
 * candidates are exhausted or the re-pick cap is reached.
 */
export function planRepick(pick: PickIntent): PendingRepick | null {
  dropTitle(pick.browseKey, pick.titleId)
  const candidates = withoutDropped(pick.browseKey, pick.candidates)
  if (candidates.length === 0 || pick.repicks >= MAX_REPICKS) {
    pendingRepick = null
    return null
  }
  pendingRepick = {
    browseKey: pick.browseKey,
    candidates,
    repicks: pick.repicks + 1,
    expiresAt: performance.now() + PENDING_REPICK_TTL_MS,
  }
  return pendingRepick
}

export function consumePendingRepick(browseKey: string): PendingRepick | null {
  const current = pendingRepick
  if (current === null) return null
  if (performance.now() >= current.expiresAt) {
    pendingRepick = null
    return null
  }
  if (current.browseKey !== browseKey) return null
  pendingRepick = null
  return current
}

export function clearPendingRepick(): void {
  pendingRepick = null
}

/** Full reset for content-script stop. */
export function resetPickState(): void {
  intent = null
  pendingRepick = null
  droppedByPage.clear()
}

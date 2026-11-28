export interface SelectorConfig {
  name: string
  selectors: string[]
}

export type PageChangeEvent =
  | { type: 'route-changed'; url: string }
  | { type: 'title-dom-changed'; url: string; generation: number }
  | { type: 'title-root-removed'; url: string; generation: number }

export type PageChangeCallback = (event: PageChangeEvent) => void

export type ProviderId = 'netflix' | 'prime-video'

export type CatalogKey = `${ProviderId}:${string}`

export function getCatalogKey(provider: ProviderId, titleId: string): CatalogKey {
  return `${provider}:${titleId}`
}

export interface DetectionResult {
  status: 'unconfirmed' | 'series'
  titleId: string
  signals: string[]
}

export interface ButtonPlacement {
  readonly spawnRoot: HTMLElement
  place(button: HTMLButtonElement): void
}

export interface TitleContext {
  provider: ProviderId
  titleId: string
  source: 'jbv' | 'title-path' | 'prime-detail'
  url: string
}

export interface OperationContext {
  title: TitleContext
  generation: number
  controller: AbortController
  detectionDeadline: number
  /** Set only when a browse pick intent was consumed for this title. */
  autoAction?: 'browse-pick'
  /** The consumed pick, kept for the bounded re-pick of unplayable titles. */
  browsePick?: PickIntent
}

export type BrowseKind = 'my-list' | 'genre' | 'watchlist'

export interface BrowseContext {
  provider: ProviderId
  kind: BrowseKind
  /** 'my-list', or the numeric genre ID as a string. */
  browseId: string
  url: string
}

export interface BrowseTitle {
  provider: ProviderId
  titleId: string
  name: string | null
  /** Heading of the first row the title was seen in. */
  rowLabel: string
  /** Zero-based first-seen position; diagnostic only. */
  position: number
}

export interface BrowseCatalog {
  provider: ProviderId
  browseKey: string
  titles: BrowseTitle[]
  collectedAt: number
}

export interface BrowseOperationContext {
  browse: BrowseContext
  generation: number
  controller: AbortController
  detectionDeadline: number
}

export interface PickIntent {
  provider: ProviderId
  titleId: string
  source: BrowseKind
  /** Picked title name for the status toast; null when unknown. */
  name: string | null
  /** `${provider}:${kind}:${browseId}` of the page the pick came from. */
  browseKey: string
  /** This roll's remaining candidates, including the pick. */
  candidates: BrowseTitle[]
  /** Re-picks already used by this roll (0-3). */
  repicks: number
  /** Absolute performance.now() deadline. */
  expiresAt: number
}

export type BrowseCollectionFailureReason =
  | 'deadline'
  | 'unidentifiable-card'
  | 'root-lost'
  | 'row-missing'
  | 'sequence-conflict'
  | 'position-gap'

export class BrowseCollectionIncompleteError extends Error {
  readonly name = 'BrowseCollectionIncompleteError'

  constructor(
    readonly reason: BrowseCollectionFailureReason,
    message: string,
  ) {
    super(message)
  }
}

export class NoTitlesError extends Error {
  readonly name = 'NoTitlesError'
}

export type TitleOpenFailureReason =
  | 'card-missing'
  | 'card-ambiguous'
  | 'open-control-missing'
  | 'open-timeout'
  | 'root-timeout'
  | 'not-playable'

export class TitleOpenError extends Error {
  readonly name = 'TitleOpenError'

  constructor(
    readonly reason: TitleOpenFailureReason,
    message: string,
  ) {
    super(message)
  }
}

export interface PendingRepick {
  browseKey: string
  candidates: BrowseTitle[]
  repicks: number
  /** Absolute performance.now() deadline. */
  expiresAt: number
}

export interface BrowseCapability {
  getBrowseContext(url: string): BrowseContext | null
  resolveBrowseRoot(context: BrowseContext): HTMLElement | null
  waitForBrowsePlacement(
    context: BrowseContext,
    root: HTMLElement,
    signal: AbortSignal,
  ): Promise<ButtonPlacement | null>
  collectBrowseTitles(
    context: BrowseContext,
    root: HTMLElement,
    signal: AbortSignal,
  ): Promise<BrowseCatalog>
  openBrowseTitle(
    title: BrowseTitle,
    context: BrowseContext,
    root: HTMLElement,
    signal: AbortSignal,
    assertCurrent: () => void,
    beforeClick: () => void,
  ): Promise<void>
  playPickedMovie(
    root: HTMLElement,
    signal: AbortSignal,
    assertCurrent: () => void,
  ): Promise<void>
}

export interface Episode {
  provider: ProviderId
  seriesId: string
  seasonKey: string
  seasonLabel: string
  seasonNumber: number | null
  episodeIndex: number
  episodeNumber: number | null
  title: string
  normalizedTitle: string | null
  discoveredSeasonEpisodeCount: number
}

export interface SeriesInfo {
  provider: ProviderId
  id: string
  totalSeasons: number
  episodes: Episode[]
  discoveredAt: number
}

export interface SeasonDescriptor {
  key: string
  label: string
  seasonNumber: number | null
  expectedEpisodeCount: number | null
}

export interface EpisodeRowIdentity {
  title: string
  normalizedTitle: string | null
  episodeNumber: number | null
  episodeNumberConflict: boolean
  episodeIndex: number
}

export type SeasonControllerFailureReason =
  | 'unsupported-layout'
  | 'season-missing'
  | 'strategy-mismatch'
  | 'active-season-mismatch'
  | 'count-mismatch'
  | 'render-timeout'
  | 'transition-timeout'
  | 'expansion-failed'

export class SeasonControllerError extends Error {
  readonly name = 'SeasonControllerError'

  constructor(
    readonly reason: SeasonControllerFailureReason,
    message: string,
  ) {
    super(message)
  }
}

export class CacheValidationMismatchError extends Error {
  readonly name = 'CacheValidationMismatchError'
}

export class PlaybackResolutionError extends Error {
  readonly name: string = 'PlaybackResolutionError'
}

export class PlaybackTimeoutError extends PlaybackResolutionError {
  readonly name = 'PlaybackTimeoutError'
}

export interface DiscoveryFailureDetail {
  seasonLabel?: string
  reason?: SeasonControllerFailureReason
}

export class DiscoveryIncompleteError extends Error {
  readonly name = 'DiscoveryIncompleteError'
  readonly seasonLabel: string | null
  readonly reason: SeasonControllerFailureReason | null

  constructor(message: string, detail: DiscoveryFailureDetail = {}) {
    super(message)
    this.seasonLabel = detail.seasonLabel ?? null
    this.reason = detail.reason ?? null
  }
}

export class NoEpisodesError extends Error {
  readonly name = 'NoEpisodesError'
}

export type ButtonState = 'loading' | 'ready' | 'error'

export interface ButtonController {
  setState(state: ButtonState, errorMessage?: string): void
  /** Loading-only progress text (Phase 16); null restores the default loading text. */
  setProgress(text: string | null): void
  getState(): ButtonState
  onClick(handler: () => void): void
  remove(): void
}

export interface ProviderRuntime {
  readonly id: ProviderId
  matches(url: string): boolean
  start(callback: PageChangeCallback): void
  stop(): void
  getTitleContext(url: string): TitleContext | null
  resolveTitleRoot(): HTMLElement | null
  detectSeries(context: TitleContext, root: HTMLElement): DetectionResult
  observeForTitleRoot(generation: number): void
  observeTitleRoot(root: HTMLElement, generation: number): void
  clearObservation(): void
  waitForButtonPlacement(root: HTMLElement, signal: AbortSignal): Promise<ButtonPlacement | null>
  discoverEpisodes(
    context: TitleContext,
    root: HTMLElement,
    signal: AbortSignal,
    onProgress?: (progress: DiscoveryProgress) => void,
  ): Promise<SeriesInfo>
  playEpisode(episode: Episode, root: HTMLElement, signal: AbortSignal, assertCurrent: () => void): Promise<boolean>
  waitForPlaybackConfirmation(episode: Episode, signal: AbortSignal): Promise<void>
  restartPlayback(episode: Episode, signal: AbortSignal): Promise<void>
  isInternalNavigation(url: string): boolean
  getPendingPlayback(): Episode | null
  resumePendingPlayback(episode: Episode, root: HTMLElement, signal: AbortSignal, assertCurrent: () => void): Promise<boolean>
  hasPendingOperation(): boolean
  resetPendingOperations(): void
  notifyRouteChange(url: string): void
  /** Optional browse-page random-title support (Netflix only). */
  readonly browse?: BrowseCapability
}

export type PopupStatus = 'no-series' | 'ready' | 'loading' | 'error'

export type PopupMessage =
  | { type: 'getStatus' }
  | { type: 'roll' }
  | { type: 'shortcut' }

/** Prime discovery progress (Phase 16). */
export interface DiscoveryProgress {
  current: number
  total: number
}

export type PopupMessageResponse =
  | { type: 'status'; status: PopupStatus; page?: PopupPageInfo | null }
  | { type: 'roll-accepted' }
  | { type: 'roll-rejected'; reason: string }

/** Every catalog season is excluded by the user's season filter (Phase 17). */
export class AllSeasonsExcludedError extends Error {
  readonly name = 'AllSeasonsExcludedError'
}

export interface StoredSettings {
  /** No-repeat shuffle; default true. */
  noRepeat: boolean
}

export interface RollHistoryEntry {
  provider: ProviderId
  catalogKey: CatalogKey
  titleId: string
  seriesName: string | null
  /** e.g. "Season 2, Episode 5: Pilot" */
  label: string
  /** Date.now() at record time. */
  rolledAt: number
}

export interface PopupSeason {
  key: string
  label: string
  episodeCount: number
}

export interface PopupPageInfo {
  provider: ProviderId
  kind: 'series' | BrowseKind
  catalogKey?: CatalogKey
  seriesName?: string | null
  /** Seasons from the in-memory or stored catalog; null until a catalog is known. */
  seasons?: PopupSeason[] | null
}

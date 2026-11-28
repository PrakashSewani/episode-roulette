import { formatRelativeTime } from '../engine/roll-history'
import {
  clearAllData,
  getHistory,
  getSeasonFilter,
  getSettings,
  setSeasonFilter,
  setSettings,
} from '../storage/store'
import type {
  PopupMessage,
  PopupMessageResponse,
  PopupPageInfo,
  PopupStatus,
  ProviderId,
  RollHistoryEntry,
} from '../types'

function log(_message: string, _details?: unknown): void {
  // Silenced in production builds.
}

const statusEl = document.getElementById('status') as HTMLParagraphElement | null
const rollEl = document.getElementById('roll') as HTMLButtonElement | null
const rollTextEl = rollEl?.querySelector<HTMLElement>('.ep-roulette-roll-text') ?? null
const noRepeatEl = document.getElementById('no-repeat') as HTMLInputElement | null
const seasonsSectionEl = document.getElementById('seasons-section') as HTMLElement | null
const seasonsEl = document.getElementById('seasons') as HTMLUListElement | null
const seasonsEmptyEl = document.getElementById('seasons-empty') as HTMLParagraphElement | null
const historyEl = document.getElementById('history') as HTMLUListElement | null
const clearEl = document.getElementById('clear-data') as HTMLButtonElement | null
const dataStatusEl = document.getElementById('data-status') as HTMLParagraphElement | null

const PROVIDER_NAMES: Record<ProviderId, string> = {
  'netflix': 'Netflix',
  'prime-video': 'Prime Video',
}

const ALL_EXCLUDED_TEXT = 'All seasons are excluded. Check at least one season to roll.'

let currentStatus: PopupStatus = 'no-series'
let currentPage: PopupPageInfo | null = null
let excludedSeasons: string[] = []
let history: RollHistoryEntry[] = []

export function statusText(status: PopupStatus, page: PopupPageInfo | null): string {
  if (page === null) {
    if (status === 'ready') return 'Series detected. Click to roll a random episode.'
    if (status === 'no-series') return 'Open a Netflix or Prime Video series to roll a random episode.'
  }
  if (page === null || status === 'loading' || status === 'error') {
    if (page !== null && page.kind !== 'series') {
      return status === 'loading' ? 'Picking a title...' : 'Last attempt failed. Click to try again.'
    }
    return status === 'loading' ? 'Rolling... discovering all seasons.' : 'Last attempt failed. Click to try again.'
  }
  const provider = PROVIDER_NAMES[page.provider]
  if (page.kind !== 'series') {
    if (page.kind === 'my-list') return `Random Title from your ${provider} My List.`
    if (page.kind === 'genre') return `Random Title from this ${provider} genre.`
    return `Random Title from your ${provider} watchlist.`
  }
  return status === 'ready'
    ? `${provider} series detected. Click to roll a random episode.`
    : `Open a ${provider} TV series to roll a random episode.`
}

function isSeries(page: PopupPageInfo | null): page is PopupPageInfo & { kind: 'series' } {
  return page !== null && page.kind === 'series' && page.catalogKey !== undefined
}

function allSeasonsExcluded(): boolean {
  const seasons = currentPage?.seasons
  if (!isSeries(currentPage) || seasons === null || seasons === undefined || seasons.length === 0) {
    return false
  }
  return seasons.every((season) => excludedSeasons.includes(season.key))
}

function rollLabel(): string {
  if (currentPage !== null && currentPage.kind !== 'series') return 'Roll Random Title'
  if (isSeries(currentPage) && history.some((entry) => entry.catalogKey === currentPage?.catalogKey)) {
    return 'Roll again'
  }
  return 'Roll Random Episode'
}

function renderStatus(): void {
  const blocked = allSeasonsExcluded()
  const status = currentStatus
  log('render status', { status, blocked })
  if (statusEl !== null) {
    statusEl.textContent = blocked && status !== 'loading'
      ? ALL_EXCLUDED_TEXT
      : statusText(status, currentPage)
  }
  if (rollEl !== null) {
    rollEl.disabled = status === 'no-series' || status === 'loading' || blocked
    rollEl.classList.toggle('rolling', status === 'loading')
  }
  if (rollTextEl !== null) rollTextEl.textContent = rollLabel()
}

function setStatus(status: PopupStatus, page: PopupPageInfo | null = currentPage): void {
  currentStatus = status
  currentPage = page
  renderStatus()
}

function renderSeasons(): void {
  if (seasonsSectionEl === null || seasonsEl === null) return
  if (!isSeries(currentPage)) {
    seasonsSectionEl.hidden = true
    return
  }
  seasonsSectionEl.hidden = false
  seasonsEl.replaceChildren()
  const seasons = currentPage.seasons ?? null
  if (seasonsEmptyEl !== null) seasonsEmptyEl.hidden = seasons !== null && seasons.length > 0
  if (seasons === null) return
  const catalogKey = currentPage.catalogKey!
  for (const season of seasons) {
    const item = document.createElement('li')
    const label = document.createElement('label')
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.value = season.key
    box.checked = !excludedSeasons.includes(season.key)
    box.addEventListener('change', () => {
      excludedSeasons = box.checked
        ? excludedSeasons.filter((key) => key !== season.key)
        : [...excludedSeasons.filter((key) => key !== season.key), season.key]
      void setSeasonFilter(catalogKey, excludedSeasons)
      renderStatus()
    })
    label.append(box, ` ${season.label} (${season.episodeCount})`)
    item.append(label)
    seasonsEl.append(item)
  }
}

function renderHistory(now = Date.now()): void {
  if (historyEl === null) return
  historyEl.replaceChildren()
  if (history.length === 0) {
    const empty = document.createElement('li')
    empty.className = 'ep-roulette-history-empty'
    empty.textContent = 'No rolls yet.'
    historyEl.append(empty)
    return
  }
  for (const entry of history) {
    const item = document.createElement('li')
    const title = document.createElement('span')
    title.className = 'ep-roulette-history-series'
    title.textContent = `${PROVIDER_NAMES[entry.provider]} · ${entry.seriesName ?? entry.titleId}`
    const detail = document.createElement('span')
    detail.className = 'ep-roulette-history-detail'
    detail.textContent = `${entry.label} · ${formatRelativeTime(entry.rolledAt, now)}`
    item.append(title, detail)
    historyEl.append(item)
  }
}

async function loadStoredState(): Promise<void> {
  const [settings, storedHistory, filter] = await Promise.all([
    getSettings(),
    getHistory(),
    isSeries(currentPage) ? getSeasonFilter(currentPage.catalogKey!) : Promise.resolve([]),
  ])
  history = storedHistory
  excludedSeasons = filter
  if (noRepeatEl !== null) noRepeatEl.checked = settings.noRepeat
  renderSeasons()
  renderHistory()
  renderStatus()
}

async function sendMessage(message: PopupMessage): Promise<PopupMessageResponse | null> {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true })
  const tab = tabs[0]
  if (tab?.id === undefined) {
    log('sendMessage: no active tab')
    return null
  }
  try {
    const response = await chrome.tabs.sendMessage(tab.id, message) as PopupMessageResponse
    return response ?? null
  } catch (error) {
    log('sendMessage failed', error)
    return null
  }
}

async function refreshStatus(): Promise<void> {
  setStatus('no-series', null)
  const response = await sendMessage({ type: 'getStatus' })
  if (response?.type === 'status') {
    setStatus(response.status, response.page ?? null)
  }
  await loadStoredState()
}

async function handleRoll(): Promise<void> {
  if (rollEl === null || rollEl.disabled) {
    return
  }
  setStatus('loading')
  const response = await sendMessage({ type: 'roll' })
  if (response?.type === 'roll-accepted') {
    window.close()
    return
  }
  if (response?.type === 'roll-rejected') {
    setStatus('no-series')
  }
  setTimeout(() => void refreshStatus(), 500)
}

async function handleClear(): Promise<void> {
  await clearAllData()
  if (dataStatusEl !== null) dataStatusEl.textContent = 'Stored data cleared.'
  await loadStoredState()
}

if (rollEl !== null) {
  rollEl.addEventListener('click', () => void handleRoll())
}
if (noRepeatEl !== null) {
  noRepeatEl.addEventListener('change', () => void setSettings({ noRepeat: noRepeatEl.checked }))
}
if (clearEl !== null) {
  clearEl.addEventListener('click', () => void handleClear())
}

void refreshStatus()

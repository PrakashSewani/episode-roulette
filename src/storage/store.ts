import { logWarning } from '../debug'
import type {
  CatalogKey,
  Episode,
  RollHistoryEntry,
  SeriesInfo,
  StoredSettings,
} from '../types'

/**
 * Single owner of chrome.storage.local (Phase 17, user-approved 2026-11-28).
 * Everything stays on the device. Reads fall back to safe defaults and writes
 * never throw; see docs/module-specs/storage.ts.md.
 */

export const STORAGE_SCHEMA_VERSION = 1
export const HISTORY_LIMIT = 10
export const CATALOG_TTL_MS = 24 * 60 * 60 * 1000
export const MAX_STORED_CATALOGS = 20

const SCHEMA_KEY = 'schemaVersion'
const SETTINGS_KEY = 'settings'
const HISTORY_KEY = 'history'
const ROLLED_PREFIX = 'rolled:'
const FILTER_PREFIX = 'filter:'
const CATALOG_PREFIX = 'catalog:'

export const DEFAULT_SETTINGS: StoredSettings = { noRepeat: true }

type Area = chrome.storage.LocalStorageArea

function area(): Area | null {
  try {
    const local = (globalThis as { chrome?: typeof chrome }).chrome?.storage?.local
    return local ?? null
  } catch {
    return null
  }
}

export function isStorageAvailable(): boolean {
  return area() !== null
}

async function read(keys: string | string[] | null): Promise<Record<string, unknown>> {
  const local = area()
  if (local === null) return {}
  try {
    const result = await local.get(keys)
    return (result ?? {}) as Record<string, unknown>
  } catch (error) {
    logWarning('Storage read failed; using defaults', error)
    return {}
  }
}

/** Ensures the schema version, resetting unknown versions. Returns false when storage is unusable. */
async function ensureSchema(local: Area): Promise<boolean> {
  try {
    const stored = (await local.get(SCHEMA_KEY))?.[SCHEMA_KEY]
    if (stored === STORAGE_SCHEMA_VERSION) return true
    if (stored !== undefined) {
      logWarning('Unknown storage schema; clearing stored data', { stored })
      await local.clear()
    }
    await local.set({ [SCHEMA_KEY]: STORAGE_SCHEMA_VERSION })
    return true
  } catch (error) {
    logWarning('Storage schema check failed', error)
    return false
  }
}

async function write(items: Record<string, unknown>, removeKeys: string[] = []): Promise<void> {
  const local = area()
  if (local === null) return
  if (!(await ensureSchema(local))) return
  try {
    if (removeKeys.length > 0) await local.remove(removeKeys)
    if (Object.keys(items).length > 0) await local.set(items)
  } catch (error) {
    logWarning('Storage write failed; ignoring', error)
  }
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// ---- settings ----

export async function getSettings(): Promise<StoredSettings> {
  const value = (await read(SETTINGS_KEY))[SETTINGS_KEY]
  if (isRecord(value) && typeof value.noRepeat === 'boolean') {
    return { noRepeat: value.noRepeat }
  }
  return { ...DEFAULT_SETTINGS }
}

export async function setSettings(settings: StoredSettings): Promise<void> {
  await write({ [SETTINGS_KEY]: { noRepeat: settings.noRepeat } })
}

// ---- history ----

function isHistoryEntry(value: unknown): value is RollHistoryEntry {
  return isRecord(value)
    && (value.provider === 'netflix' || value.provider === 'prime-video')
    && typeof value.catalogKey === 'string'
    && typeof value.titleId === 'string'
    && (value.seriesName === null || typeof value.seriesName === 'string')
    && typeof value.label === 'string'
    && typeof value.rolledAt === 'number'
}

export async function getHistory(): Promise<RollHistoryEntry[]> {
  const value = (await read(HISTORY_KEY))[HISTORY_KEY]
  if (!Array.isArray(value)) return []
  return value.filter(isHistoryEntry).slice(0, HISTORY_LIMIT)
}

export async function addHistoryEntry(entry: RollHistoryEntry): Promise<void> {
  const history = await getHistory()
  await write({ [HISTORY_KEY]: [entry, ...history].slice(0, HISTORY_LIMIT) })
}

// ---- rolled (no-repeat) ----

export async function getRolledKeys(key: CatalogKey): Promise<string[]> {
  const storageKey = ROLLED_PREFIX + key
  const value = (await read(storageKey))[storageKey]
  return isRecord(value) && isStringArray(value.episodeKeys) ? value.episodeKeys : []
}

export async function setRolledKeys(key: CatalogKey, episodeKeys: string[]): Promise<void> {
  await write({ [ROLLED_PREFIX + key]: { episodeKeys, updatedAt: Date.now() } })
}

// ---- season filter ----

export async function getSeasonFilter(key: CatalogKey): Promise<string[]> {
  const storageKey = FILTER_PREFIX + key
  const value = (await read(storageKey))[storageKey]
  return isRecord(value) && isStringArray(value.excludedSeasonKeys) ? value.excludedSeasonKeys : []
}

export async function setSeasonFilter(key: CatalogKey, excludedSeasonKeys: string[]): Promise<void> {
  const storageKey = FILTER_PREFIX + key
  if (excludedSeasonKeys.length === 0) {
    await write({}, [storageKey])
    return
  }
  await write({ [storageKey]: { excludedSeasonKeys, updatedAt: Date.now() } })
}

// ---- catalog cache ----

function isEpisode(value: unknown): value is Episode {
  return isRecord(value)
    && typeof value.seasonKey === 'string'
    && typeof value.seasonLabel === 'string'
    && typeof value.episodeIndex === 'number'
    && typeof value.title === 'string'
}

function validCatalog(key: CatalogKey, value: unknown): { savedAt: number; catalog: SeriesInfo } | null {
  if (!isRecord(value) || typeof value.savedAt !== 'number' || !isRecord(value.catalog)) return null
  const catalog = value.catalog
  if (`${String(catalog.provider)}:${String(catalog.id)}` !== key) return null
  if (!Array.isArray(catalog.episodes) || catalog.episodes.length === 0) return null
  if (!catalog.episodes.every(isEpisode)) return null
  return { savedAt: value.savedAt, catalog: catalog as unknown as SeriesInfo }
}

export async function getStoredCatalog(key: CatalogKey, now = Date.now()): Promise<SeriesInfo | null> {
  const storageKey = CATALOG_PREFIX + key
  const raw = (await read(storageKey))[storageKey]
  if (raw === undefined) return null
  const entry = validCatalog(key, raw)
  if (entry === null || now - entry.savedAt >= CATALOG_TTL_MS || entry.savedAt > now) {
    await write({}, [storageKey])
    return null
  }
  return entry.catalog
}

export async function saveCatalog(key: CatalogKey, catalog: SeriesInfo, now = Date.now()): Promise<void> {
  const all = await read(null)
  const kept: Array<{ key: string; savedAt: number }> = []
  const remove: string[] = []
  for (const [storageKey, value] of Object.entries(all)) {
    if (!storageKey.startsWith(CATALOG_PREFIX) || storageKey === CATALOG_PREFIX + key) continue
    const savedAt = isRecord(value) && typeof value.savedAt === 'number' ? value.savedAt : null
    if (savedAt === null || now - savedAt >= CATALOG_TTL_MS) remove.push(storageKey)
    else kept.push({ key: storageKey, savedAt })
  }
  kept.sort((a, b) => b.savedAt - a.savedAt)
  for (const stale of kept.slice(MAX_STORED_CATALOGS - 1)) remove.push(stale.key)
  await write({ [CATALOG_PREFIX + key]: { savedAt: now, catalog } }, remove)
}

export async function removeStoredCatalog(key: CatalogKey): Promise<void> {
  await write({}, [CATALOG_PREFIX + key])
}

// ---- clear ----

export async function clearAllData(): Promise<void> {
  const local = area()
  if (local === null) return
  try {
    await local.clear()
  } catch (error) {
    logWarning('Storage clear failed', error)
  }
}

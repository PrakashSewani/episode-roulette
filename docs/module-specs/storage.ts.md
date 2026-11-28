# storage.ts — On-Device Extension Storage (Phase 17)

## Purpose

`src/storage/store.ts` is the single owner of `chrome.storage.local`. No other module calls `chrome.storage` directly. It keeps small per-user data on the device only, under the policy the user approved on 2026-11-28 (`docs/implementation-plan.md`, Phase 17). Nothing is synced, and nothing leaves the device.

Both the content script (`content.ts`) and the popup (`popup.ts`) import it. The background worker does not.

---

## Schema (version 1)

All keys sit in `chrome.storage.local`. Each value is plain JSON.

| Key | Value | Writer |
|---|---|---|
| `schemaVersion` | `1` | store (on first write) |
| `settings` | `StoredSettings` `{ noRepeat: boolean }` | popup |
| `history` | `RollHistoryEntry[]`, newest first, at most 10 | content |
| `rolled:<CatalogKey>` | `RolledState` `{ episodeKeys: string[], updatedAt }` | content |
| `filter:<CatalogKey>` | `SeasonFilter` `{ excludedSeasonKeys: string[], updatedAt }` | popup |
| `catalog:<CatalogKey>` | `StoredCatalog` `{ savedAt, catalog: SeriesInfo }` | content |

`CatalogKey` is `${provider}:${titleId}` (`getCatalogKey`). Each feature uses its own key, so the popup (filter, settings) and the content script (rolled, history, catalog) never overwrite each other's data.

### Defaults

When a key is missing, fails validation, or storage throws:

- `settings` → `{ noRepeat: true }` (no-repeat is on by default)
- `history` → `[]`
- `rolled:*` → no episodes rolled
- `filter:*` → no seasons excluded
- `catalog:*` → no cached catalog

### Versioning

On any write, the store reads `schemaVersion`. If it is missing and no other key exists, the store writes `1`. If it holds any other value than `1`, the store clears all of its data and writes `1` before continuing. A future schema change must bump the version and document a migration here.

### Bounds

- `history` keeps the 10 newest entries.
- `catalog:*`: each catalog write first removes expired entries (older than `CATALOG_TTL_MS` = 24 h), then keeps at most `MAX_STORED_CATALOGS` = 20, removing the oldest by `savedAt`.
- `rolled:*` and `filter:*` stay small, with at most one entry per series the user has rolled or filtered, so they are not capped. **Clear data** removes them.

---

## API

```typescript
export const STORAGE_SCHEMA_VERSION = 1
export const HISTORY_LIMIT = 10
export const CATALOG_TTL_MS = 24 * 60 * 60 * 1000
export const MAX_STORED_CATALOGS = 20

export function isStorageAvailable(): boolean
export function getSettings(): Promise<StoredSettings>
export function setSettings(settings: StoredSettings): Promise<void>
export function getHistory(): Promise<RollHistoryEntry[]>
export function addHistoryEntry(entry: RollHistoryEntry): Promise<void>
export function getRolledKeys(key: CatalogKey): Promise<string[]>
export function setRolledKeys(key: CatalogKey, episodeKeys: string[]): Promise<void>
export function getSeasonFilter(key: CatalogKey): Promise<string[]>
export function setSeasonFilter(key: CatalogKey, excludedSeasonKeys: string[]): Promise<void>
export function getStoredCatalog(key: CatalogKey, now?: number): Promise<SeriesInfo | null>
export function saveCatalog(key: CatalogKey, catalog: SeriesInfo, now?: number): Promise<void>
export function removeStoredCatalog(key: CatalogKey): Promise<void>
export function clearAllData(): Promise<void>
```

- `getStoredCatalog` returns `null` for an entry older than 24 h, and removes it.
- `clearAllData` calls `chrome.storage.local.clear()`. The extension's storage area holds only this store's keys.

---

## Failure Policy

- Storage never blocks or fails a roll. Every read resolves to the documented default when `chrome.storage.local` is unavailable, throws, or holds invalid data. Every write swallows its error and logs it once with `logWarning`.
- Values are validated structurally on read: wrong types count as missing. A stored catalog must have the same provider and title ID as its key and a non-empty `episodes` array.
- The store never stores page HTML, account data, or anything beyond the fields above.

---

## Testing

The unit tests mock `chrome.storage.local` with an in-memory `get`/`set`/`remove`/`clear`. They cover the defaults, invalid data, an unavailable or throwing storage, schema reset, the history cap and order, catalog TTL expiry, the catalog count cap, filter and rolled round-trips, and clearing.

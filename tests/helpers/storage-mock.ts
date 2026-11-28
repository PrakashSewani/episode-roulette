import { vi } from 'vitest'

/** In-memory chrome.storage.local for Phase 17 tests. */
export function installStorageMock(initial: Record<string, unknown> = {}): Map<string, unknown> {
  const data = new Map<string, unknown>(Object.entries(structuredClone(initial)))
  const pick = (keys: string | string[] | null): Record<string, unknown> => {
    if (keys === null) return Object.fromEntries([...data].map(([k, v]) => [k, structuredClone(v)]))
    const list = typeof keys === 'string' ? [keys] : keys
    const out: Record<string, unknown> = {}
    for (const key of list) if (data.has(key)) out[key] = structuredClone(data.get(key))
    return out
  }
  const local = {
    get: vi.fn(async (keys: string | string[] | null) => pick(keys)),
    set: vi.fn(async (items: Record<string, unknown>) => {
      for (const [key, value] of Object.entries(items)) data.set(key, structuredClone(value))
    }),
    remove: vi.fn(async (keys: string | string[]) => {
      for (const key of typeof keys === 'string' ? [keys] : keys) data.delete(key)
    }),
    clear: vi.fn(async () => { data.clear() }),
  }
  ;(globalThis.chrome as unknown as { storage?: unknown }).storage = { local }
  return data
}

export function removeStorageMock(): void {
  delete (globalThis.chrome as unknown as { storage?: unknown }).storage
}

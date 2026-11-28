import { beforeEach, describe, expect, it, vi } from 'vitest'

type CommandListener = (command: string, tab?: { id?: number }) => void

function createHarness(options: { sendRejects?: boolean; activeTabId?: number; withCommands?: boolean } = {}) {
  const commandListeners: CommandListener[] = []
  const sendMessage = options.sendRejects
    ? vi.fn(() => Promise.reject(new Error('Could not establish connection. Receiving end does not exist.')))
    : vi.fn(() => Promise.resolve(undefined))
  const query = vi.fn(() => Promise.resolve(
    options.activeTabId === undefined ? [] : [{ id: options.activeTabId }],
  ))
  const chromeMock: Record<string, unknown> = {
    runtime: { onInstalled: { addListener: vi.fn() }, setUninstallURL: vi.fn() },
    tabs: { create: vi.fn(() => Promise.resolve({ id: 1 })), sendMessage, query },
  }
  if (options.withCommands !== false) {
    chromeMock.commands = { onCommand: { addListener: (listener: CommandListener) => commandListeners.push(listener) } }
  }
  globalThis.chrome = chromeMock as unknown as typeof chrome
  return { commandListeners, sendMessage, query }
}

async function load(): Promise<void> {
  vi.resetModules()
  await import('../../src/background')
}

async function flush(): Promise<void> {
  for (let index = 0; index < 5; index += 1) await Promise.resolve()
}

describe('background keyboard shortcut relay (Phase 16)', () => {
  beforeEach(() => vi.resetModules())

  it('relays random-roll to the command tab', async () => {
    const harness = createHarness()
    await load()
    expect(harness.commandListeners).toHaveLength(1)
    harness.commandListeners[0]!('random-roll', { id: 42 })
    expect(harness.sendMessage).toHaveBeenCalledExactlyOnceWith(42, { type: 'shortcut' })
    expect(harness.query).not.toHaveBeenCalled()
  })

  it('falls back to the active tab when the command carries no tab', async () => {
    const harness = createHarness({ activeTabId: 7 })
    await load()
    harness.commandListeners[0]!('random-roll')
    await flush()
    expect(harness.query).toHaveBeenCalledWith({ active: true, currentWindow: true })
    expect(harness.sendMessage).toHaveBeenCalledExactlyOnceWith(7, { type: 'shortcut' })
  })

  it('ignores other command names', async () => {
    const harness = createHarness()
    await load()
    harness.commandListeners[0]!('something-else', { id: 42 })
    await flush()
    expect(harness.sendMessage).not.toHaveBeenCalled()
  })

  it('swallows the rejection from tabs without the content script', async () => {
    const harness = createHarness({ sendRejects: true })
    await load()
    harness.commandListeners[0]!('random-roll', { id: 3 })
    await flush()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(harness.sendMessage).toHaveBeenCalledOnce()
    // An uncaught rejection here would fail the run as an unhandled error.
  })

  it('does not throw when chrome.commands is unavailable', async () => {
    createHarness({ withCommands: false })
    await expect(load()).resolves.toBeUndefined()
  })
})

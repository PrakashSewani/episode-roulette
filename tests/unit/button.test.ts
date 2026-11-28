import { afterEach, describe, expect, it, vi } from 'vitest'

import { injectButton } from '../../src/ui/button'
import type { ButtonPlacement } from '../../src/types'
import { createTitleDetails } from '../fixtures/title-details'

function getButton(root: ParentNode): HTMLButtonElement {
  return root.querySelector<HTMLButtonElement>('[data-uia="random-episode-btn"]')!
}

function placementFor(root: HTMLElement): ButtonPlacement {
  const playButton = root.querySelector<HTMLElement>('[data-uia="play-button"]')!
  return {
    spawnRoot: root,
    place(button) {
      playButton.parentElement!.insertBefore(button, playButton.nextSibling)
    },
  }
}

function deferredPlacement(): {
  promise: Promise<ButtonPlacement | null>
  resolve: (placement: ButtonPlacement | null) => void
} {
  let resolve!: (placement: ButtonPlacement | null) => void
  const promise = new Promise<ButtonPlacement | null>((nextResolve) => {
    resolve = nextResolve
  })
  return { promise, resolve }
}

async function flushMutations(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}

describe('button UI', () => {
  afterEach(() => {
    document.querySelector<HTMLButtonElement>('[data-uia="random-episode-btn"]')?.remove()
  })

  it('injects ready immediately after the scoped Netflix Play button', async () => {
    const outsidePlay = document.createElement('button')
    outsidePlay.dataset.uia = 'play-button'
    document.body.append(outsidePlay)
    const root = createTitleDetails()
    document.body.append(root)
    const playButton = root.querySelector('[data-uia="play-button"]')!

    const controller = await injectButton(root, Promise.resolve(placementFor(root)), new AbortController().signal)
    const button = getButton(root)

    expect(controller).not.toBeNull()
    expect(playButton.nextElementSibling).toBe(button)
    expect(button.dataset.state).toBe('ready')
    expect(button.disabled).toBe(false)
    expect(button.getAttribute('aria-disabled')).toBe('false')
    expect(button.getAttribute('aria-label')).toBe('Random Episode')
    controller?.remove()
  })

  it('returns the existing controller for the same connected root', async () => {
    const root = createTitleDetails()
    document.body.append(root)
    const signal = new AbortController().signal

    const first = await injectButton(root, Promise.resolve(placementFor(root)), signal)
    const second = await injectButton(root, Promise.resolve(placementFor(root)), signal)

    expect(second).toBe(first)
    expect(root.querySelectorAll('[data-uia="random-episode-btn"]')).toHaveLength(1)
    first?.remove()
  })

  it('shows disabled spawn feedback until the scoped Play button appears', async () => {
    const root = createTitleDetails({ metadata: true })
    document.body.append(root)
    const deferred = deferredPlacement()
    const pending = injectButton(root, deferred.promise, new AbortController().signal)
    const indicator = getButton(root)

    expect(indicator.dataset.phase).toBe('spawn')
    expect(indicator.dataset.state).toBe('loading')
    expect(indicator.disabled).toBe(true)
    expect(indicator.getAttribute('aria-label')).toBe('Loading Episode Roulette')
    expect(indicator.textContent).toContain('Loading Episode Roulette')

    const container = document.createElement('div')
    const playButton = document.createElement('button')
    playButton.dataset.uia = 'play-button'
    container.append(playButton)
    root.append(container)
    deferred.resolve(placementFor(root))
    await flushMutations()

    const controller = await pending
    const readyButton = getButton(root)
    expect(controller).not.toBeNull()
    expect(playButton.nextElementSibling).toBe(readyButton)
    expect(readyButton).not.toBe(indicator)
    expect(readyButton.dataset.phase).toBeUndefined()
    expect(readyButton.dataset.state).toBe('ready')
    controller?.remove()
  })

  it('ignores clicks without a handler and while loading', async () => {
    const root = createTitleDetails()
    document.body.append(root)
    const controller = await injectButton(root, Promise.resolve(placementFor(root)), new AbortController().signal)
    const button = getButton(root)
    const handler = vi.fn()

    button.click()
    expect(button.dataset.state).toBe('ready')
    controller?.onClick(handler)
    controller?.setState('loading')
    button.click()

    expect(handler).not.toHaveBeenCalled()
    expect(button.disabled).toBe(true)
    expect(button.getAttribute('aria-busy')).toBe('true')
    controller?.remove()
  })

  it('keeps error enabled and transitions to loading before retry', async () => {
    const root = createTitleDetails()
    document.body.append(root)
    const controller = await injectButton(root, Promise.resolve(placementFor(root)), new AbortController().signal)
    const button = getButton(root)
    const handler = vi.fn(() => {
      expect(button.dataset.state).toBe('loading')
    })
    controller?.onClick(handler)
    controller?.setState('error', 'Could not load all seasons. Try again.')

    expect(button.disabled).toBe(false)
    expect(button.dataset.error).toBe('Could not load all seasons. Try again.')
    expect(button.getAttribute('aria-label')).toContain('Error:')
    button.click()

    expect(handler).toHaveBeenCalledOnce()
    expect(button.dataset.state).toBe('loading')
    expect(button.dataset.error).toBeUndefined()
    controller?.remove()
  })

  it('resolves null after timeout and propagates abort', async () => {
    vi.useFakeTimers()
    const root = document.createElement('div')
    document.body.append(root)
    const missing = injectButton(
      root,
      new Promise<ButtonPlacement | null>((resolve) => {
        window.setTimeout(() => resolve(null), 5_000)
      }),
      new AbortController().signal,
    )
    expect(getButton(root).dataset.phase).toBe('spawn')
    vi.advanceTimersByTime(5_000)
    await expect(missing).resolves.toBeNull()
    expect(root.querySelector('[data-uia="random-episode-btn"]')).toBeNull()

    const abortController = new AbortController()
    const aborted = injectButton(root, new Promise<ButtonPlacement | null>(() => {}), abortController.signal)
    expect(getButton(root).dataset.phase).toBe('spawn')
    abortController.abort()
    await expect(aborted).rejects.toMatchObject({ name: 'AbortError' })
    expect(root.querySelector('[data-uia="random-episode-btn"]')).toBeNull()
  })

  it('does not let an older pending root replace a newer owned button', async () => {
    const oldRoot = document.createElement('div')
    const newRoot = createTitleDetails()
    document.body.append(oldRoot, newRoot)
    const oldController = new AbortController()
    const pendingOld = injectButton(oldRoot, Promise.resolve(null), oldController.signal)
    const current = await injectButton(
      newRoot,
      Promise.resolve(placementFor(newRoot)),
      new AbortController().signal,
    )

    oldRoot.innerHTML = '<div><button data-uia="play-button"></button></div>'
    await Promise.resolve()
    await Promise.resolve()

    await expect(pendingOld).resolves.toBeNull()
    expect(newRoot.querySelectorAll('[data-uia="random-episode-btn"]')).toHaveLength(1)
    expect(oldRoot.querySelector('[data-uia="random-episode-btn"]')).toBeNull()
    current?.remove()
  })
})

describe('button browse options', () => {
  it('keeps the default markup when no options are passed', async () => {
    const root = createTitleDetails()
    document.body.append(root)
    const controller = await injectButton(root, Promise.resolve(placementFor(root)), new AbortController().signal)
    const button = getButton(root)

    expect(button.className).toBe('ep-roulette-btn')
    expect(button.dataset.surface).toBeUndefined()
    expect(button.querySelector('.ep-roulette-text')?.textContent).toBe('Random Episode')
    controller?.remove()
  })

  it('renders the browse label, surface marker, and labelled error state', async () => {
    const root = document.createElement('div')
    const heading = document.createElement('h2')
    heading.textContent = 'My List'
    root.append(heading)
    document.body.append(root)
    const placement: ButtonPlacement = {
      spawnRoot: root,
      place(button) { root.insertBefore(button, heading.nextSibling) },
    }

    const controller = await injectButton(
      root,
      Promise.resolve(placement),
      new AbortController().signal,
      { label: 'Random Title', surface: 'browse' },
    )
    const button = getButton(root)
    expect(heading.nextElementSibling).toBe(button)
    expect(button.classList.contains('ep-roulette-btn--browse')).toBe(true)
    expect(button.dataset.surface).toBe('browse')
    expect(button.getAttribute('aria-label')).toBe('Random Title')
    expect(button.querySelector('.ep-roulette-text')?.textContent).toBe('Random Title')

    controller?.setState('error', 'No titles found')
    expect(button.getAttribute('aria-label')).toBe('Random Title. Error: No titles found')
    controller?.setState('ready')
    expect(button.querySelector('.ep-roulette-text')?.textContent).toBe('Random Title')
    controller?.remove()
  })

  it('shows progress text only while loading and clears it on the next state', async () => {
    const root = createTitleDetails()
    document.body.append(root)
    const controller = (await injectButton(root, Promise.resolve(placementFor(root)), new AbortController().signal))!
    const button = getButton(root)
    const text = (): string | null | undefined => button.querySelector('.ep-roulette-text')?.textContent

    controller.setProgress('Season 3 of 7')
    expect(text()).toBe('Random Episode')

    controller.setState('loading')
    controller.setProgress('Season 3 of 7')
    expect(text()).toBe('Season 3 of 7')
    expect(button.getAttribute('aria-label')).toBe('Season 3 of 7')
    expect(button.disabled).toBe(true)

    controller.setProgress(null)
    expect(text()).toBe('Loading Episode Roulette')

    controller.setProgress('Season 4 of 7')
    controller.setState('ready')
    expect(text()).toBe('Random Episode')
    controller.remove()
    root.remove()
  })
})

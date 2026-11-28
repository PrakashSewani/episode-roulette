import { describe, expect, it, vi } from 'vitest'

import { createTitleDetails } from '../fixtures/title-details'
import { playPickedMovie } from '../../src/netflix/movie-playback'
import { PlaybackResolutionError } from '../../src/types'

describe('playPickedMovie', () => {
  it('clicks the unique visible Play control after the current check', async () => {
    const root = createTitleDetails()
    document.body.append(root)
    const play = root.querySelector<HTMLElement>('[data-uia="play-button"]')!
    const onClick = vi.fn()
    play.addEventListener('click', onClick)
    const assertCurrent = vi.fn()

    await playPickedMovie(root, new AbortController().signal, assertCurrent)
    expect(assertCurrent).toHaveBeenCalledOnce()
    expect(onClick).toHaveBeenCalledOnce()
  })

  it('does not click when Play is missing or ambiguous', async () => {
    const root = createTitleDetails({ metadata: true })
    document.body.append(root)
    await expect(playPickedMovie(root, new AbortController().signal, () => {}))
      .rejects.toMatchObject({ name: 'TitleOpenError', reason: 'not-playable' })

    const twoPlays = createTitleDetails()
    const extra = document.createElement('button')
    extra.dataset.uia = 'play-button'
    const onClick = vi.fn()
    extra.addEventListener('click', onClick)
    twoPlays.append(extra)
    document.body.append(twoPlays)
    await expect(playPickedMovie(twoPlays, new AbortController().signal, () => {}))
      .rejects.toBeInstanceOf(PlaybackResolutionError)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('does not click when the operation is stale', async () => {
    const root = createTitleDetails()
    document.body.append(root)
    const onClick = vi.fn()
    root.querySelector('[data-uia="play-button"]')!.addEventListener('click', onClick)

    await expect(playPickedMovie(root, new AbortController().signal, () => {
      throw new DOMException('stale', 'AbortError')
    })).rejects.toMatchObject({ name: 'AbortError' })
    expect(onClick).not.toHaveBeenCalled()
  })
})

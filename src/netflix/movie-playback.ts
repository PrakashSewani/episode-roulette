import { PlaybackResolutionError, TitleOpenError } from '../types'
import { isVisible } from './dom-utils'
import { PLAY_BUTTON } from './selectors'

/** Click the picked movie's unique, visible native Play control inside `root`. */
export function playPickedMovie(
  root: HTMLElement,
  signal: AbortSignal,
  assertCurrent: () => void,
): Promise<void> {
  try {
    signal.throwIfAborted()
    const matches = new Set<HTMLElement>()
    for (const selector of PLAY_BUTTON.selectors) {
      for (const match of root.querySelectorAll<HTMLElement>(selector)) {
        if (match.isConnected && isVisible(match)) matches.add(match)
      }
    }
    if (matches.size === 0) {
      // No episode list and no Play control: the opened title is not playable.
      throw new TitleOpenError('not-playable', 'The picked title has no native Play control')
    }
    if (matches.size > 1) {
      throw new PlaybackResolutionError(
        `Expected one movie Play control, found ${matches.size}`,
      )
    }
    const [play] = matches
    signal.throwIfAborted()
    assertCurrent()
    play!.click()
    return Promise.resolve()
  } catch (error) {
    return Promise.reject(error)
  }
}

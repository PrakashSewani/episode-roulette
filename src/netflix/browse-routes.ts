import type { BrowseContext } from '../types'
import { isVisible } from './dom-utils'
import {
  BROWSE_GENRE_PAGE,
  BROWSE_MY_NETFLIX_PAGE,
  BROWSE_PAGE_SECTIONS,
  TITLE_DETAILS_ROOT,
} from './selectors'

export type NetflixBrowseContext = Omit<BrowseContext, 'provider'>

const NETFLIX_HOSTS = new Set(['netflix.com', 'www.netflix.com'])

export function getBrowseContext(url: string): NetflixBrowseContext | null {
  const parsed = new URL(url)
  if (!NETFLIX_HOSTS.has(parsed.hostname)) {
    return null
  }

  const jbv = parsed.searchParams.get('jbv')
  if (jbv !== null && /^\d+$/.test(jbv)) {
    return null
  }

  if (/^\/browse\/my-list\/?$/.test(parsed.pathname)) {
    return { kind: 'my-list', browseId: 'my-list', url }
  }

  const genre = parsed.pathname.match(/^\/browse\/genre\/(\d+)\/?$/)
  if (genre?.[1] !== undefined) {
    return { kind: 'genre', browseId: genre[1], url }
  }

  return null
}

function isInsideTitleDetails(element: HTMLElement): boolean {
  return TITLE_DETAILS_ROOT.selectors.some((selector) => {
    const container = element.parentElement?.closest(selector)
    return container !== null && container !== undefined
  })
}

export function resolveBrowseRoot(context: NetflixBrowseContext): HTMLElement | null {
  const config = context.kind === 'my-list' ? BROWSE_MY_NETFLIX_PAGE : BROWSE_GENRE_PAGE
  const candidates = new Set<HTMLElement>()
  for (const selector of config.selectors) {
    for (const match of document.querySelectorAll<HTMLElement>(selector)) {
      candidates.add(match)
    }
  }

  const valid = [...candidates].filter((candidate) => (
    candidate.isConnected
    && isVisible(candidate)
    && !isInsideTitleDetails(candidate)
    && BROWSE_PAGE_SECTIONS.selectors.some((selector) => candidate.querySelector(selector) !== null)
  ))

  return valid.length === 1 ? valid[0] ?? null : null
}

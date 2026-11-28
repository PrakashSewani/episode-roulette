import { describe, expect, it } from 'vitest'

import { createGenrePage, createMyNetflixPage, defaultTitles } from '../fixtures/browse-page'
import { getBrowseContext, resolveBrowseRoot } from '../../src/netflix/browse-routes'

describe('getBrowseContext', () => {
  it.each([
    ['https://www.netflix.com/browse/my-list', { kind: 'my-list', browseId: 'my-list' }],
    ['https://www.netflix.com/browse/my-list/', { kind: 'my-list', browseId: 'my-list' }],
    ['https://www.netflix.com/browse/genre/83', { kind: 'genre', browseId: '83' }],
    ['https://www.netflix.com/browse/genre/10673?bc=83', { kind: 'genre', browseId: '10673' }],
    ['https://netflix.com/browse/genre/83?so=su', { kind: 'genre', browseId: '83' }],
  ])('recognises %s', (url, expected) => {
    expect(getBrowseContext(url)).toEqual({ ...expected, url })
  })

  it.each([
    'https://www.netflix.com/browse/my-list?jbv=81091393',
    'https://www.netflix.com/browse/genre/10673?bc=83&jbv=81666165',
    'https://www.netflix.com/title/80057281',
    'https://www.netflix.com/watch/80057281',
    'https://www.netflix.com/browse',
    'https://www.netflix.com/browse/genre/action',
    'https://www.netflix.com/search?q=x',
    'https://www.primevideo.com/browse/genre/83',
  ])('ignores %s', (url) => {
    expect(getBrowseContext(url)).toBeNull()
  })
})

describe('resolveBrowseRoot', () => {
  const myList = { kind: 'my-list' as const, browseId: 'my-list', url: 'https://www.netflix.com/browse/my-list' }
  const genre = { kind: 'genre' as const, browseId: '83', url: 'https://www.netflix.com/browse/genre/83' }

  it('resolves the unique visible page root for each surface', () => {
    const mine = createMyNetflixPage()
    document.body.append(mine.page)
    expect(resolveBrowseRoot(myList)).toBe(mine.page)
    expect(resolveBrowseRoot(genre)).toBeNull()

    document.body.replaceChildren()
    const genrePage = createGenrePage({ initialRows: [{ heading: 'A', titles: defaultTitles('a', 3) }] })
    document.body.append(genrePage.page)
    expect(resolveBrowseRoot(genre)).toBe(genrePage.page)
  })

  it('ignores hidden roots, roots without sections, and roots inside a details overlay', () => {
    const hidden = createMyNetflixPage()
    hidden.page.dataset.testHidden = 'true'
    const bare = document.createElement('div')
    bare.dataset.uia = 'my-netflix'
    const dialog = document.createElement('div')
    dialog.dataset.uia = 'modal-motion-container-DETAIL_MODAL'
    dialog.setAttribute('role', 'dialog')
    dialog.append(createMyNetflixPage().page)
    document.body.append(hidden.page, bare, dialog)

    expect(resolveBrowseRoot(myList)).toBeNull()
  })

  it('does not choose between two valid roots', () => {
    document.body.append(createMyNetflixPage().page, createMyNetflixPage().page)
    expect(resolveBrowseRoot(myList)).toBeNull()
  })
})

import type { SelectorConfig } from '../types'

export const TITLE_DETAILS_ROOT: SelectorConfig = {
  name: 'Active Title Details Root',
  selectors: [
    '[data-uia="modal-motion-container-DETAIL_MODAL"][role="dialog"]',
    '[data-uia="title-details"]',
    '[data-testid="title-details"]',
    '[role="dialog"]',
  ],
}

export const EPISODE_SELECTOR: SelectorConfig = {
  name: 'Episode Selector',
  selectors: ['[data-uia="episode-selector"]'],
}

export const TITLE_DETAILS_METADATA: SelectorConfig = {
  name: 'Title Details Metadata',
  selectors: [
    '[data-uia="previewModal--detailsMetadata"]',
    '[data-uia="preview-modal-synopsis"]',
  ],
}

export const SEASON_DROPDOWN_TOGGLE: SelectorConfig = {
  name: 'Season Dropdown Toggle',
  selectors: ['[data-uia="dropdown-toggle"][aria-haspopup="true"]'],
}

export const SEASON_DROPDOWN_MENU: SelectorConfig = {
  name: 'Season Dropdown Menu',
  selectors: ['[data-uia="dropdown-menu"][role="menu"]'],
}

export const SEASON_DROPDOWN_ITEM: SelectorConfig = {
  name: 'Season Dropdown Item',
  selectors: ['[data-uia="dropdown-menu-item"][role="menuitem"]'],
}

export const PLAY_BUTTON: SelectorConfig = {
  name: 'Play Button',
  selectors: [
    '[data-uia="play-button"]',
    '[data-testid="play-button"]',
    'button[data-testid="episodic-play-all"]',
  ],
}

export const SECTION_EXPAND: SelectorConfig = {
  name: 'Expand Episode Section',
  selectors: ['[data-uia="section-expand"]'],
}

export const EPISODE_ROW: SelectorConfig = {
  name: 'Episode Row',
  selectors: ['[data-uia="titleCard--container"][role="button"]'],
}

export const EPISODE_TITLE: SelectorConfig = {
  name: 'Episode Title',
  selectors: [
    '[data-uia="episode-title"]',
    '[data-testid="episode-title"]',
    'h4[class*="episodeTitle"]',
  ],
}

export const EPISODE_NUMBER: SelectorConfig = {
  name: 'Episode Number',
  selectors: [
    '[data-uia="episode-number"]',
    '[data-testid="episode-number"]',
    '.titleCard-title_index',
  ],
}

export const VIDEO_PLAYER: SelectorConfig = {
  name: 'Video Player',
  selectors: ['video'],
}

export const PLAYER_TIMELINE: SelectorConfig = {
  name: 'Player Timeline',
  selectors: [
    '[data-uia="timeline"]',
    '[data-uia="timeline-bar"]',
    '[data-uia="player-timeline"]',
    '[data-uia="scrubber"]',
    '.watch-video--bottom-controls-container [role="slider"]',
    '[aria-label*="Seek" i]',
    '[aria-label*="scrubber" i]',
  ],
}

export const BROWSE_MY_NETFLIX_PAGE: SelectorConfig = {
  name: 'My Netflix Page Root',
  selectors: ['[data-uia="my-netflix"]'],
}

export const BROWSE_GENRE_PAGE: SelectorConfig = {
  name: 'Genre Page Root',
  selectors: ['[data-uia="genre-page"]'],
}

export const BROWSE_PAGE_SECTIONS: SelectorConfig = {
  name: 'Browse Page Sections',
  selectors: ['[data-uia="browse-page-sections"]'],
}

export const BROWSE_PAGE_SENTINEL: SelectorConfig = {
  name: 'Browse Page Lazy-Load Sentinel',
  selectors: ['[data-uia="browse-page+sentinel"]'],
}

export const BROWSE_ROW: SelectorConfig = {
  name: 'Browse Carousel Row',
  selectors: ['section[data-uia^="carousel-row-section-"]'],
}

export const BROWSE_ROW_HEADING: SelectorConfig = {
  name: 'Browse Row Heading',
  selectors: ['h2'],
}

export const BROWSE_ROW_SCROLLER: SelectorConfig = {
  name: 'Browse Row Scroller',
  selectors: ['[data-uia="carousel-scroller"]'],
}

export const BROWSE_ROW_SLOT: SelectorConfig = {
  name: 'Browse Row Virtual Slot',
  selectors: ['[data-virtual-slot]'],
}

export const BROWSE_ROW_NEXT: SelectorConfig = {
  name: 'Browse Row Next Button',
  selectors: ['button[data-uia="carousel-hawkins-right-button"]'],
}

export const BROWSE_TITLE_CARD: SelectorConfig = {
  name: 'Browse Title Card',
  selectors: [
    'a[data-uia="standard-card"]',
    'a[data-uia="ranked-card"]',
    'a[data-uia="progress-card"]',
  ],
}

export const BROWSE_PROGRESS_CARD: SelectorConfig = {
  name: 'Continue Watching Card',
  selectors: ['[data-uia="progress-card"]'],
}

export const GENRE_PAGE_HEADER: SelectorConfig = {
  name: 'Genre Page Header',
  selectors: ['[data-uia="page-header"]'],
}

export const GENRE_PAGE_TITLE: SelectorConfig = {
  name: 'Genre Page Title',
  selectors: ['h1[data-uia="page-header+title"]'],
}

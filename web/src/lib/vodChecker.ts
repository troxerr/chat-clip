export type VodCtaPlacement = 'home' | 'clip' | 'nav'

/** Untagged so crawlers see one checker URL. The app_vodchecker_click event records the placement. */
export const VOD_CHECKER_HREF = '/vod-checker/'

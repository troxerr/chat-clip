export type VodCtaPlacement = 'home' | 'clip' | 'nav'

/** Free VOD checker link tagged so the traffic plan can attribute visits to the webapp. */
export const vodCheckerHref = (placement: VodCtaPlacement) =>
  `/vod-checker/?utm_source=webapp&utm_medium=cta&utm_campaign=${placement}`

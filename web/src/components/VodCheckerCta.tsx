import { track } from '../monetization/analytics'

import { VOD_CHECKER_HREF, type VodCtaPlacement } from '../lib/vodChecker'

/** Funnel entry: sends browsers of other people's clips to the free scan of their own VOD. */
export default function VodCheckerCta({ placement, heading, body }: { placement: Exclude<VodCtaPlacement, 'nav'>; heading: string; body: string }) {
  return (
    <aside className="vod-cta" aria-label="Free VOD checker">
      <div>
        <h2>{heading}</h2>
        <p>{body}</p>
      </div>
      <a className="btn" href={VOD_CHECKER_HREF} onClick={() => track('app_vodchecker_click', { placement })}>
        Scan a VOD free
      </a>
    </aside>
  )
}

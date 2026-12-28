import { Link, NavLink, Outlet } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { track, trackFollowCohort } from '../monetization/analytics'
import { VOD_CHECKER_HREF } from '../lib/vodChecker'
import { useConsent } from '../monetization/consent'
import { useFollowStore } from '../store/useFollowStore'
import { useClipStore } from '../store/useClipStore'
import { ErrorBanner, StaleDataWarning, UpdatedAt } from './DataStatus'
import LiveNotifier from './LiveNotifier'
import StreamerStatus from './StreamerStatus'
import SponsorSlot from '../monetization/SponsorSlot'
import SupportLink from '../monetization/SupportLink'
import { monetization } from '../monetization'
import { SITE_LINKS } from '../lib/seo'
import { hasSponsoredContent } from '../monetization/config'
import ConsentBanner, { CookieSettingsButton } from '../monetization/ConsentBanner'

const links = [
  { to: '/', label: 'Home', end: true },
  { to: '/clips', label: 'Clips' },
  { to: '/streamers', label: 'Streamers' },
  { to: '/pro', label: 'Pro' },
  { to: '/about', label: 'About' },
]

const REFRESH_MS = 60_000

export default function Layout() {
  const advance = useClipStore((s) => s.advanceMockStatus)
  const refresh = useClipStore((s) => s.refreshData)
  useEffect(() => {
    void refresh()
    const id = setInterval(() => void refresh(), REFRESH_MS)
    return () => clearInterval(id)
  }, [refresh])
  useEffect(() => {
    const id = setInterval(advance, 8000)
    return () => clearInterval(id)
  }, [advance])
  const hasFollows = useFollowStore((s) => s.follows.length > 0)
  const { analytics } = useConsent()
  useEffect(() => trackFollowCohort(hasFollows, analytics), [hasFollows, analytics])
  const [open, setOpen] = useState(false)
  const [privacyOpen, setPrivacyOpen] = useState(false)
  return (
    <div className="layout">
      <LiveNotifier />
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="topbar">
        <div className="wrap topbar-row">
          <Link to="/" className="brand-link">
            <img src={`${import.meta.env.BASE_URL}icon.png`} alt="" width={26} height={26} />
            <span className="brand">Clip<b>Spike</b></span>
          </Link>
          <button
            type="button"
            className="menu-btn"
            aria-expanded={open}
            aria-controls="site-nav"
            onClick={() => setOpen((o) => !o)}
          >
            {open ? 'Close' : 'Menu'}
          </button>
          <div id="site-nav" className={`site-nav${open ? ' open' : ''}`} onClick={() => setOpen(false)}>
            <nav className="nav" aria-label="Main">
              {links.map((l) => (
                <NavLink key={l.to} to={l.to} end={l.end}>
                  {l.label}
                </NavLink>
              ))}
            </nav>
            <nav className="product-nav" aria-label="Product">
              <a href={VOD_CHECKER_HREF} onClick={() => track('app_vodchecker_click', { placement: 'nav' })}>VOD checker</a>
              <a className="btn btn-small" href="/capture.html">Capture your stream</a>
            </nav>
          </div>
        </div>
      </header>
      <div className="statusbar">
        <div className="wrap statusbar-row">
          <StreamerStatus />
          <UpdatedAt />
          <SupportLink placement="sidebar" className="support-link" />
        </div>
      </div>
      <main className="main wrap" id="main" tabIndex={-1}>
        <ErrorBanner />
        <StaleDataWarning />
        <Outlet />
        <SponsorSlot placement="sidebar" />
      </main>
      <footer className="site-footer">
        <div className="wrap">
          <ConsentBanner editing={privacyOpen} onClose={() => setPrivacyOpen(false)} />
          <div className="footer-row">
            <p className="meta">
              {hasSponsoredContent(monetization) && 'Some links on ClipSpike are sponsored or affiliate links; we may earn a commission. '}
              Not affiliated with or endorsed by Twitch.
            </p>
            <nav aria-label="Footer" className="footer-links">
              {SITE_LINKS.map(([href, label]) => <a key={href} href={href}>{label}</a>)}
              <Link to="/privacy">Privacy</Link>
              <Link to="/terms">Terms</Link>
              <Link to="/pro">Pro</Link>
              <a href="mailto:support@clipspike.com?subject=ClipSpike%20feedback">Send feedback</a>
              <SupportLink placement="footer" />
              <CookieSettingsButton open={privacyOpen} onOpen={() => setPrivacyOpen((value) => !value)} />
            </nav>
          </div>
        </div>
      </footer>
    </div>
  )
}

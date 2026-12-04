import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { consentRequired, type MonetizationConfig } from './config'
import { monetization } from './index'
import { CONSENT_KEY, getConsent, reloadConsent, setConsent, useConsent } from './consent'
import { initAnalytics } from './analytics'

export function CookieSettingsButton({ config = monetization, open, onOpen }: { config?: MonetizationConfig; open: boolean; onOpen: () => void }) {
  const consent = useConsent()
  if (!consentRequired(config)) return null
  return (
    <button type="button" className="linklike" onClick={onOpen} aria-controls="privacy-settings" aria-expanded={open || !consent.decided}>
      Privacy settings
    </button>
  )
}

export default function ConsentBanner({ config = monetization, editing = false, onClose }: {
  config?: MonetizationConfig
  editing?: boolean
  onClose?: () => void
}) {
  const consent = useConsent()
  const [custom, setCustom] = useState(false)
  const [ads, setAds] = useState(false)
  const [analytics, setAnalytics] = useState(false)

  useEffect(() => {
    if (consent.analytics) initAnalytics(config)
  }, [consent.analytics, config])

  useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.key !== CONSENT_KEY && event.key !== null) return
      const previouslyAllowed = getConsent().analytics
      reloadConsent()
      if (previouslyAllowed && !getConsent().analytics) window.location.reload()
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  function save(choice: { ads: boolean; analytics: boolean }) {
    const withdrawsAnalytics = consent.analytics && !choice.analytics
    setConsent(choice)
    setCustom(false)
    onClose?.()
    // Reload to remove listeners installed by legacy Plausible scripts.
    if (withdrawsAnalytics) window.location.reload()
  }

  if (!consentRequired(config) || (consent.decided && !editing)) return null
  return (
    <section className="consent" id="privacy-settings" role="region" aria-labelledby="consent-h">
      <h2 id="consent-h">Your privacy choices</h2>
      <p>
        Advertising and analytics load only if you allow them. Twitch players follow Twitch&apos;s own policies. They load when you press play or when you open a featured watch page.{' '}
        <Link to="/privacy">Privacy Policy</Link>
      </p>
      {custom && (
        <div className="consent-options">
          <label><input type="checkbox" checked={ads} onChange={(e) => setAds(e.target.checked)} /> Advertising (Google AdSense)</label>
          <label><input type="checkbox" checked={analytics} onChange={(e) => setAnalytics(e.target.checked)} /> Analytics (privacy-friendly, aggregated)</label>
        </div>
      )}
      <div className="row consent-actions">
        <button type="button" className="btn" onClick={() => save({ ads: true, analytics: true })}>Accept all</button>
        <button type="button" className="btn btn-ghost" onClick={() => save({ ads: false, analytics: false })}>Reject all</button>
        {custom ? (
          <button type="button" className="btn btn-ghost" onClick={() => save({ ads, analytics })}>Save choices</button>
        ) : (
          <button type="button" className="btn btn-ghost" onClick={() => { setAds(consent.ads); setAnalytics(consent.analytics); setCustom(true) }}>Customize</button>
        )}
      </div>
    </section>
  )
}

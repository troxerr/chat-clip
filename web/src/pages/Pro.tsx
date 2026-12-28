import { useEffect, useState, type FormEvent } from 'react'
import LiveAlertsSignup from '../components/LiveAlertsSignup'
import { monetization } from '../monetization'
import { track } from '../monetization/analytics'
import { publicOffer } from '../monetization/offer'
import type { MonetizationConfig } from '../monetization/config'
import { isEmail, joinWaitlist, mailtoHref, type WaitlistResult } from '../monetization/waitlist'

export default function Pro({ config = monetization, mac = false }: { config?: MonetizationConfig; mac?: boolean }) {
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<WaitlistResult | null>(null)
  const fallbackAddress = config.waitlist.email || (mac ? 'support@clipspike.com' : '')
  const canSubmit = !!(config.waitlist.endpoint || fallbackAddress)
  const signupMail = mailtoHref(fallbackAddress, email.trim(), [], 'ClipSpike for macOS waitlist')

  useEffect(() => {
    if (canSubmit) track('pro_waitlist_view', undefined, config)
  }, [canSubmit, config])

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    if (busy || data.get('_gotcha')) return
    if (!isEmail(email)) {
      setError('Enter a valid email address.')
      return
    }
    setError('')
    setBusy(true)
    const r = await joinWaitlist(email.trim(), {
      ...config,
      waitlist: { ...config.waitlist, email: fallbackAddress },
    }, fetch, { source: 'clipspike-macos' })
    setBusy(false)
    setResult(r)
    if (r !== 'unavailable') track('pro_waitlist_submit', { via: r }, config)
    if (r === 'mailto' && !mac) window.location.href = signupMail
  }

  const signup = (
    <div>
      {canSubmit ? (
        <section className="waitlist" aria-label={mac ? 'macOS signup form' : undefined} aria-labelledby={mac ? undefined : 'waitlist-h'}>
          {!mac && <h2 id="waitlist-h">Join the macOS waitlist</h2>}
          {result === 'sent' ? (
            <p role="status" className="ok">Thanks! You&apos;re on the list.</p>
          ) : result === 'mailto' ? (
            <p role="status" className="ok">
              {mac ? 'To finish joining, ' : 'If your email app did not open, '}
              <a href={signupMail}>{mac ? 'send your request by email' : 'send the email manually'}</a>.
            </p>
          ) : (
            <form onSubmit={onSubmit} noValidate>
              <label className="field">
                <span>Email address</span>
                <input
                  type="email"
                  name="email"
                  autoComplete="email"
                  required
                  value={email}
                  aria-invalid={!!error}
                  aria-describedby={error ? 'waitlist-err' : undefined}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              <input type="text" name="_gotcha" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hp" />
              {error && <p id="waitlist-err" role="alert" className="field-error">{error}</p>}
              {result === 'unavailable' && (
                <p role="alert" className="field-error">Could not join right now. Please try again later.</p>
              )}
              <button type="submit" className={mac ? 'btn' : 'btn btn-ghost'} disabled={busy} onClick={() => track('pro_cta_click', undefined, config)}>
                {busy ? 'Joining…' : mac && !config.waitlist.endpoint ? 'Continue by email' : 'Notify me'}
              </button>
              <p className="meta">We only use your email to tell you about macOS availability. <a href="/privacy.html">Privacy Policy</a></p>
            </form>
          )}
        </section>
      ) : null}
      {!mac && <LiveAlertsSignup config={config} />}
    </div>
  )

  if (mac) {
    return (
      <div className="narrow">
        <div className="page-head">
          <h1>ClipSpike for macOS waitlist</h1>
          <p className="lede">Get an email when ClipSpike is available for macOS.</p>
        </div>
        {signup}
      </div>
    )
  }

  return (
    <>
      <div className="page-head">
        <h1>{publicOffer.priceLabel} Twitch clipping software for Windows</h1>
        <p className="lede">
          {publicOffer.priceLabel} {publicOffer.billing}, no subscription, {publicOffer.trialDays}-day free trial, local 9:16 clips.
          After the trial, you need a ClipSpike Pro license to keep capturing. One license covers {publicOffer.computers} computers.
          Browsing clips on the web stays free.
        </p>
      </div>
      <div className="pro-layout">
        <div>
          <h2>{publicOffer.trialDays}-day free trial, no card</h2>
          <p className="price">{publicOffer.priceLabel}<small>{publicOffer.billing}</small></p>
          <div className="row">
            <a className="btn" href="/windows.html" onClick={() => track('windows_trial_click', { entry: 'pro' }, config)}>
              Download free Windows trial
            </a>
            {config.checkoutUrl && (
              <a
                className="btn btn-ghost"
                href={config.checkoutUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => track('pro_checkout_click', { entry: 'pro' }, config)}
              >
                Buy Windows license · {publicOffer.priceLabel}
              </a>
            )}
          </div>
          <h2>Local 9:16 clips when Twitch chat spikes</h2>
          <p>ClipSpike watches live Twitch chat and saves a vertical MP4 to your PC when it spikes.</p>
          <table className="pro-compare">
            <caption>Free vs. ClipSpike Pro</caption>
            <thead><tr><th scope="col">Feature</th><th scope="col">Free</th><th scope="col">Pro</th></tr></thead>
            <tbody>
              <tr><th scope="row">Browse Twitch clips</th><td>Web, no license</td><td>Same free access</td></tr>
              <tr><th scope="row">Save vertical clips from live chat spikes</th><td>Windows trial for {publicOffer.trialDays} days, no card</td><td>Keep capturing on Windows after the trial</td></tr>
              <tr><th scope="row">Cost</th><td>$0</td><td>{publicOffer.priceLabel} once for {publicOffer.computers} computers</td></tr>
            </tbody>
          </table>
          <p>
            <a href="/twitch-to-tiktok-auto-clipper/">See a vertical clip example</a> and learn how to review a capture before posting.
          </p>
          {config.checkoutUrl && (
            <a href={config.checkoutUrl} target="_blank" rel="noopener noreferrer"
              onClick={() => track('pro_checkout_click', { entry: 'pro_comparison' }, config)}>
              Continue to Windows license checkout
            </a>
          )}
          <p className="meta">
            After checkout, paste the key from your Polar email into Settings → License.
            {' '}<a href="/windows.html#activate">Get activation help</a>.
          </p>
        </div>
        {signup}
      </div>
    </>
  )
}

import { Link } from 'react-router-dom'

export default function Terms() {
  return (
    <article className="legal">
      <h1>Terms of Service</h1>
      <p className="meta">Last updated: 2026-12-16 · Operator: Austin Taylor, doing business as AST Labs, 4466 Elvis Presley Blvd, Ste 103 #3173, Memphis, TN 38116 (ast.labs@outlook.com).</p>
      <h2>Use of the service</h2>
      <p>ClipSpike is provided &quot;as is&quot; for personal, non-commercial browsing of Twitch highlights. Don&apos;t abuse, scrape or overload it. You must be at least 13 to use ClipSpike or give us your email address.</p>
      <h2>Third-party content</h2>
      <p>
        Clips and channel data come from Twitch and belong to their creators. ClipSpike links to and embeds them and does not host them.
        ClipSpike is not affiliated with or endorsed by Twitch Interactive, Inc.
      </p>
      <h2>Copyright complaints</h2>
      <p>
        If you believe something we host or link to infringes your copyright, email <a href="mailto:support@clipspike.com">support@clipspike.com</a> with:
        the work you own; the address (URL) of the material; your name, postal address, phone number and email; a statement that you believe in good
        faith the use is not authorized by the owner, its agent, or the law; a statement that your notice is accurate and, under penalty of perjury,
        that you are the owner or authorized to act for the owner; and your physical or electronic signature. We will review complete notices and
        remove or disable access where appropriate. You can also send notices by post to: Austin Taylor, 4466 Elvis Presley Blvd, Ste 103 #3173, Memphis, TN 38116.
      </p>
      <h2>Advertising, sponsorship and affiliate disclosure</h2>
      <p>
        The app may show ads, sponsored placements and affiliate links, always labeled. We may earn revenue from them; this does not influence which
        highlights are ranked. We are not responsible for third-party products or sites.
      </p>
      <h2>ClipSpike Pro</h2>
      <p>
        ClipSpike Pro is a paid one-time license for the Windows capture app, sold through Polar as merchant of record.
        The price is listed on the <Link to="/pro">Pro</Link> page. The web clip browser stays free. The app includes a 7-day trial;
        after that, a license is required to start a new capture. Joining the waitlist is not a purchase.
      </p>
      <h2>Liability</h2>
      <p>To the extent permitted by law, we are not liable for indirect or consequential damages arising from use of the service.</p>
      <p><Link to="/privacy">Privacy Policy</Link></p>
    </article>
  )
}

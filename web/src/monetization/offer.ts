// Public price for ClipSpike for Windows. Polar is the merchant of record.
// The checkout URL matches win/build-config.json. A valid https VITE_CHECKOUT_URL overrides it.
export const publicOffer = {
  priceLabel: '$39',
  billing: 'one-time',
  trialDays: 7,
  computers: 2,
  checkoutUrl: 'https://buy.polar.sh/polar_cl_per43WQXkviGSWYLBkNSb86XNDIVkW3ZcDc7z0WOJ7G',
} as const

/** Free vs. Pro rows, shared by the Pro page and its prerendered HTML. */
export const proComparison = [
  ['Browse Twitch clips', 'Web, no license', 'Same free access'],
  ['Save vertical clips from live chat spikes', `Windows trial for ${publicOffer.trialDays} days, no card`, 'Keep capturing on Windows after the trial'],
  ['Cost', '$0', `${publicOffer.priceLabel} once for ${publicOffer.computers} computers`],
] as const

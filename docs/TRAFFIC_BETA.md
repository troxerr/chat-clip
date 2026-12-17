# ClipSpike creator beta

Start with 20 Twitch creators, editors, or moderators who publish VODs and regularly make clips. Aim for five conversations and 25 successful external scans in the first month. Use a free trial of the workflow with a public replay and avoid repeated follow-ups.

## Creator invitation draft

I’m testing ClipSpike, a free Twitch VOD checker that jumps to moments where chat reacted. If you have a recent public VOD, would you try it and tell me whether the first three timestamps are moments you’d clip? It takes a Twitch replay link and works without a login.

https://clipspike.com/vod-checker/?utm_source=creator_outreach&utm_medium=direct&utm_campaign=vod_beta

## Community post draft

I’m testing a free checker for finding Twitch highlights in long replays. Paste a public VOD and it shows three chat spikes with links back to Twitch. I’d like feedback on whether those timestamps save editing time. There’s a simulated sample if you want to see what it does first.

https://clipspike.com/vod-checker/?utm_source=creator_community&utm_medium=community&utm_campaign=vod_beta

Use community posts only where tool promotion is allowed. Replace the source with the specific community slug for each approved placement.

## Two demo briefs

- **Find a timestamp**. With the creator’s permission, record a real VOD scan from paste through the first Watch on Twitch click. Show a short portion of the replay only if permission covers reuse. Link to the checker using source `creator_demo_1`, medium `social`, and campaign `vod_beta`.
- **Send an editor a shortlist**. With permission, record a different real scan, copy its result link, and open it in a second browser. Show how an editor can preview each timestamp. Use source `creator_demo_2`, medium `social`, and campaign `vod_beta`.

## Weekly review

Check Search Console for the checker, finder landing page, and walkthrough guide. Inspect each canonical URL in the verified domain property and submit the existing sitemap if it is missing.

In Plausible, add event goals for `vod_scan_complete`, `vod_scan_failed`, and `vod_timestamp_opened` if needed. Count live completions against the target and review cached opens separately. Compare live completions per 100 checker visits and timestamp clicks per completed scan. Group failures by reason, and keep zero-highlight scans separate from scans that found highlights. Review tagged channels weekly and repeat the ones bringing people who complete scans.

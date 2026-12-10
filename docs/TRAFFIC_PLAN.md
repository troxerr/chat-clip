# ClipSpike traffic plan (9 Dec 2026)

## The bet

**Lead with the free VOD checker, not the $39 app.** A streamer can try it in 30 seconds with no install and no login, and the result is about their own stream. That makes it the thing to rank, post and send. The app is the next step for people who want the moments saved live.

Funnel: **visit → VOD scan → Windows download → $39 checkout.**

## Where things stand

| Fact (checked 9 Dec) | What it means |
|---|---|
| The live homepage's search metadata (JSON-LD) still names 0.1.7. The download button leads to `windows.html`, which offers 0.1.11. | A small fix. Search engines read this field. |
| Installer downloads across GitHub releases total a few dozen, including any of your own tests and update checks. | Small baseline. Early wins will come from direct outreach, not search. |
| A web search for "ClipSpike" did not return clipspike.com. | Check indexing in Google Search Console. This was not a Google rank check. |
| GitHub repo has no topics and no stars. | Free listing not being used. |
| Another repo, `jaiwebsitebuilder-byte/clipspike`, ships a Windows installer under the same name. | If it isn't yours, it can confuse searchers. Find out whose it is. |
| Landing pages, sitemap, Plausible and click events already exist. | The gap is distribution more than page building. |

## Week 1: fix the leaks

1. Update the homepage JSON-LD `downloadUrl` and `softwareVersion` to 0.1.11.
2. Add clipspike.com to Google Search Console and Bing Webmaster Tools. Submit `sitemap.xml`. Request indexing for `/`, `/vod-checker/` and the four search pages.
3. In Plausible, set goals for `vod_scan_click`, `vod_copy_timestamps_click`, `windows_download` and `pro_checkout_click`. Analytics only counts visitors who accept the banner, so treat the numbers as a floor.
4. Tag every link you share: `?utm_source=reddit&utm_medium=post&utm_campaign=vodchecker`.
5. Add GitHub topics (`twitch`, `clips`, `vod`, `highlights`, `tiktok`, `streaming-tools`), a social preview image, and a website link at the top of the README.
6. Run the whole path once on a clean Windows PC: scan, download, SmartScreen, first clip.

## Personal outreach (the main channel for the first 60 days)

**Who:** English-speaking Twitch streamers averaging about 50 to 1,000 viewers who already post, or try to post, TikToks or Shorts. Smaller chats give weak spikes. Bigger channels already have editors. Also approach freelance clip editors: one editor serves many streamers.

**How:** scan their latest VOD first, then send the result. Use only contact routes they invite (business email, a "business inquiries" form, open DMs on X, a creator-promo channel in their Discord). Never pitch in their Twitch chat.

The web checker allows 2 new scans per day per IP. For outreach, run it locally:

```bash
node vod.cjs <vod link> --scan-only
```

A local scan gives timestamps but no web share link. Send timestamp links from it.

**Message:**

> Hi [name], I made a tool that finds where chat spiked in a Twitch replay. I ran it on your [day] stream. These three stood out:
> [timestamp link] [one line on what happens]
> [timestamp link] [one line]
> [timestamp link] [one line]
> No signup if you want to try it on another VOD: https://clipspike.com/vod-checker/
> I'm the developer. If any of these were wrong, I'd like to hear it.

Watch each moment before sending. One wrong timestamp loses the reader.

**Volume:** 5 a day, 5 days a week. One follow-up after a week, then stop.

**Offer:** a free license to the first 20 who agree to give feedback. Ask separately for permission to quote them or show their clip.

## Social posting

Accounts on TikTok, YouTube Shorts and X. Post 4 to 5 vertical videos a week, the same cut on each. Only use footage you have permission to use.

| Format | Example |
|---|---|
| Spike reveal | Chat graph climbs, then the moment plays |
| Guess the moment | "Chat went 10x here. Why?" |
| Streamer spotlight | A participating streamer's best three, tagging them |
| Build in public | "My detector missed this. Here's the fix." |
| Before and after | 4-hour VOD to three vertical clips |

Put the product in the end card and bio, not the first three seconds. After two weeks, keep the two formats with the best watch time and drop the rest.

## Communities

- **Reddit:** read each sidebar before posting; rules differ and some ban promotion. Candidates: r/Twitch (promo threads or comments only if allowed), r/TwitchStreaming, r/SmallStreamers, r/NewTubers, r/VideoEditing, r/SideProject. Spend most of the time answering "how do I find clips in my VODs" questions, and disclose that you built the tool.
- **Discord:** streamer-growth and editor servers with a self-promo channel.
- **Post draft:** "I built a free Twitch VOD scanner that shows where chat spiked. No login. What does it miss on your stream?"

## SEO

**Existing pages:** after two weeks of Search Console data, rewrite titles and openings around the queries that actually get impressions.

**New pages, one a week**, each with a real example scan and a screenshot:

- How to find highlights in a Twitch VOD
- How to clip a Twitch stream while you're live
- Twitch clips to TikTok: sizes, captions, layout
- Eklipse alternative (honest comparison, like the OpusClip page)
- How editors can shortlist a streamer's VOD

**Competition:** Eklipse, StreamLadder, OpusClip and StoryCut already cover "AI Twitch clip" searches, and StoryCut also advertises chat spikes. Avoid the broad head terms. Your angle is **runs on your PC, pay once, triggered by chat**.

**Streamer pages** (`/app/streamer/...`): add something unique to each, such as top games and this week's most-viewed clips, or search engines may treat them as thin.

## Backlinks and listings

- Weeks 2 to 3: AlternativeTo, SaaSHub, Uneed and similar directories.
- Week 3: submit to `winget`, which also gives Windows users a trusted install command.
- January, after outreach has produced quotes and a demo video: Product Hunt and Show HN, on different weeks. Avoid the late-December holidays.
- Send the VOD checker to people who write "best Twitch tools" lists.

## Not yet

- **Paid ads:** wait until you know how many visitors download and buy. At $39 once, there is little room per customer.
- **Mac push:** there is no public Mac build. Keep collecting the waitlist.
- **More features for traffic's sake:** ship what outreach feedback asks for.

## Weekly rhythm (about 8 hours)

| Day | Task |
|---|---|
| Monday | Review numbers, pick next week's one change |
| Mon to Fri | 5 outreach messages (30 min), replies |
| Tuesday | Cut and schedule the week's videos |
| Thursday | One SEO page or listing |
| Daily | 10 min answering community questions |

## Targets

These are goals to steer by, not forecasts. Reset them after day 30 using real data.

| By | Outreach sent | VOD scans | Downloads | Sales |
|---|---|---|---|---|
| Day 30 | 100 | 150 | 40 | 2 |
| Day 60 | 200 | 500 | 120 | 8 |
| Day 90 | 300 | 1,500 | 300 | 20 |

**Decision rules at day 30:**

- Under 10% reply rate: change who you contact or the first two lines.
- Scans but few downloads: improve the step from result to app.
- Downloads but no sales: ask trial users why, and check the SmartScreen and first-clip experience.

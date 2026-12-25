# ClipSpike Hub

Open [the local review queue](http://127.0.0.1:4387). Your Mac runs the batch at 7 AM local time while logged in. The dashboard starts at login. A sleeping Mac normally catches up on wake. Explicit video approval activates public scheduling through the Codex task.

## Everyday workflow

Open [Studio](http://127.0.0.1:4387/studio) to watch the two recommended previews. **Approve both & schedule** queues public distribution on all three accounts in one transaction. A stale review rejects the entire pair. Each platform confirms independently. Undo in [Launch](http://127.0.0.1:4387/launch) while all three jobs for that video are still queued. Check the calendar for individual receipts and held jobs.

In **Create new**, use the automatic refill or pick a sample and edit four spoken lines. Advanced headings are optional. Rendering creates a review draft. Importing a VOD queues timestamp analysis only. In **Review queue**, Space plays or pauses, arrows browse, E edits, S skips, and A twice within two seconds approves all three destinations. Recover skipped drafts in Library.

[Pulse](http://127.0.0.1:4387/pulse) groups site performance, search data and creator messages. Copy your draft and send it manually through an invited contact channel before marking it contacted. No message is sent by the dashboard. [Settings](http://127.0.0.1:4387/settings) saves workspace defaults per browser and shows local activity. The old hash links still work.

## First run

- Paste a public Twitch replay URL under **Studio → Import replay**, choose **Queue replay**, then **Run now** in Settings & activity. For a batch, put one URL or numeric ID per line in `growth/data/vods.txt`.
- Review each timestamp before using the draft. Use invited contact channels only. Edit and save, copy, then mark Contacted or Published after sending yourself. For non-video drafts, Approved is local bookkeeping. The daily run keeps edits and suppresses repeat creator drafts by login.
- Put short, rights-cleared videos in [approved](data/approved/). Only do this for footage you want processed. Each distinct MP4, MOV, MKV or WebM becomes three 720×1280 MP4 variants of the first 30 seconds under `growth/data/exports/`. Each folder includes platform copy in posts.json. Review captions and crops. Whisper defaults to English. For an animated graph supply matching measured counts in e.g. `match.mp4.json` as `{"chatters":[1,2,4,8,3]}` with up to 90 equally spaced bins spanning the exported interval. Without counts the graph is omitted.
- Community posts cite public clip links. They do not grant media reuse rights. The daily job selects up to three different games from ClipSpike's clip catalog and deduplicates by URL. Four rotating SEO templates create at most four distinct starter drafts. Check existing pages for overlap before publishing.
- The default RSS source is Bing News. Set one permitted HTTPS RSS or Atom URL per line in `growth/data/feeds.txt` to replace it. An empty file disables feeds. Check source context and relevance before using any suggested reply.

## Optional integrations

Store only the values you need in `growth/data/.env`, one KEY=value per line. This folder is Git ignored. Keep credentials local, outside any site deployment. The scheduled batch reads this file on startup. No paid API is required for the core workflow.

| Variables | Enables |
| --- | --- |
| TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET | Twitch app credentials for discovery. Samples English streams with 10–100 current viewers in selected games, queues up to 30 recent public replays per run. This is a snapshot of live viewers. |
| REDDIT_USER and REDDIT_TOKEN | Approved Reddit API account and valid OAuth read token for weekly search. Replace expired tokens. |
| OLLAMA_MODEL | Optional local draft rewrite, e.g. llama3.1:8b, with Ollama running locally. Leave unset for templates. |
| CLIPSPIKE_WHISPER_MODEL | Local whisper.cpp model path if different from ClipSpike's default. Set CAPTIONS=off to skip transcription. |
| PLAUSIBLE_API_KEY | Optional existing Stats API access for seven-day highlights campaign events and visitors. No subscription is created. |
| GSC_TOKEN and optional GSC_SITE | Search Console OAuth read token and property, default sc-domain:clipspike.com. Refresh expired tokens. |

Scans call the repository's local scanner on up to 30 jobs per run and cover the first five hours. They generate Twitch timestamp links. Jobs stop after three failed attempts. See the dashboard report and replay queue. Reports use UTC dates, overwrite the same day's text file and retain history in SQLite. A successful process can still report individual source failures. Analytics depend on consent, configured events and campaign links. Download and checkout clicks do not establish sales.

## Operations

Use Node 24 with FFmpeg including drawtext and subtitles, ffprobe and whisper-cli on PATH. Run from the repo root.

- `npm run growth` starts the dashboard and runs a batch. If the local port is busy it runs the batch alone.
- `npm run growth -- daily` runs once. `npm run growth -- offline` skips online sources and queued scans.
- `node growth/schedule.mjs status` checks both LaunchAgents. Use `install` after moving the repo or changing Node paths. Use `remove` to unload both jobs and remove their plists while retaining local data.
- `node --test growth/test.mjs test/vod-checker.test.js` runs offline checks.
- Logs, local media and SQLite accumulate under growth/data. Keep private, and monitor disk usage. Only videos explicitly approved for scheduling can auto-publish.
- The separate site/vod-checker changes add a downloadable chart, campaign link and analytics events when deployed through the existing site release process.

## Reddit monitoring

The 7 AM batch reads a private Google Alerts Atom URL from growth/data/reddit-alert.txt when Reddit credentials are absent. Run `npm run growth -- reddit` for a standalone check. Results appear under Discussion. The alert monitors indexed Reddit threads for Twitch clipper, Twitch highlights, editing VODs, OpusClip alternative and ClipSpike. Google may omit or delay results. Manage the query at https://www.google.com/alerts and keep the feed URL private. Direct Reddit API access requires written commercial approval and approved credentials. No replies are sent.

## Website traffic

The daily job uses the private Cloudflare counter deployed from growth/counter. Run `npm run growth -- traffic` to sync independently. The dashboard reads growth/data/traffic.txt. Snapshots in growth/data/traffic/ contain rolling 30-day UTC totals. Never commit growth/data/counts.key. It matches the Worker secret REPORT_KEY. The separate authenticated /test dataset is excluded. The public endpoint limits event names, source categories and browser origins, but automated clients can still fabricate requests.

Coverage begins December 14 UTC (December 13 in Chicago) on pages loading site/analytics.js. Only consenting page loads count. Each stage counts once per document. Live completions exclude cached and sample opens. Rates use checker page loads for completions and all measured page loads for download clicks. They do not measure unique users, successful installs, or purchases. Attribution uses the current page's UTM source or referrer group and does not follow people between pages. The separate /app dashboard uses its own analytics. See growth/data/plausible-baseline.txt for the previous visitor-based baseline.

## Search Console

Run `npm run growth -- seo` to sync Google web search totals, queries and pages independently. The 7 AM job does this automatically when credentials are configured. It queries two adjacent weeks with a three-day reporting lag in Pacific time. The dashboard shows the top 15 rows by impressions from each current dimension. Daily snapshots in growth/data/seo contain up to 25,000 rows per dimension and week. A failed sync leaves the last successful snapshot in place. Check its date and the latest report. Google omits some queries.

Use a restricted Search Console service account with its key in growth/data/gsc.json or a Google desktop OAuth client for the ClipSpike SEO project in growth/data/gsc-client.json. For the latter run `node growth/connect-google.mjs` and open the printed loopback URL. Only the read-only webmasters scope is requested. Saved offline access in growth/data/gsc-oauth.json takes precedence. Keep all of these files private. The manual baseline is stored separately in growth/data/seo-baseline.txt.

## Video studio

[Review drafts](http://127.0.0.1:4387/#videos). The Earlier videos filter shows the previous motion graphics. The original approval and publisher workflow still applies. **Regenerate preview** applies the four narration lines to the local render, updates matching hook text in captions and saves the new draft. Check the product data, fixed supporting headlines, subtitle timing and platform copy before approving. Regeneration never approves. Approved or claimed files are protected against replacement.

The daily job fills up to two open slots in a six-draft queue, using the daily script inbox, 24 original scripts and offline editing exercises. Today recommends the first two drafts and counts Central time approvals. Series with at least three visited videos and 100 tracked checker views are ranked by scan completions per view. **Run now** also runs that job. To fill all six slots manually, run `node growth/main.mjs studio`. The older `tutorials` command is available only for legacy drafts. The studio uses browser captures from the local VOD checker with simulated ranked, tournament and speedrun data. It never downloads Twitch footage. Separate rights-cleared footage placed in the approved input folder still follows the existing import process.

The five series target a 35/25/20/10/10 mix subject to script availability. Each script has three hook options. The quality score checks format, timing coverage and copy length. It does not predict views. Whisper supplies matching word offsets. Unmatched words are spaced within the synthesized line. The 9:16 JPEG cover is also the opening frame design. Platform-specific cover selection may differ.

### Local setup and verification

To install or repair the local narrator, run `bash growth/setup-narrator.sh` with uv installed. The installer checks the model and voice files against pinned SHA-256 hashes. Rendering uses Kokoro Michael in US English at 0.94 speed with no pitch shifting. The renderer measures median pitch per scene and flags a spread above 25% for review. The 24 kHz narration is mixed separately from the 16 kHz transcription copy. Missing model files stop rendering instead of silently changing voices.

This Mac uses Node 24, Arial Black, Python 3 with Pillow, FFmpeg, whisper-cli and ClipSpike's local base.en model. To restore isolated browser dependencies, run `npm install --prefix growth/data/renderer --no-audit --no-fund playwright-core@1.65.2` and `growth/data/renderer/node_modules/.bin/playwright-core install chromium`. Only local site files are served inside the isolated capture session. Render outputs, browser dependencies and analytics stay in ignored growth/data. Keep the Mac signed in.

- `node --test growth/*.test.mjs growth/test.mjs` checks the catalog, tracking and queue.
- `node growth/studio-smoke.mjs` tests a real voiceover regeneration in a disposable database after the first batch.
- `node growth/studio-browser-check.mjs` exercises desktop and mobile views and approval on an isolated database copy.
- `node growth/insights.mjs` lists applicable placements for the daily 9:30 AM local Codex insights task. Only observed, attributable post metrics are imported. A missing value means unavailable. The task requires signed-in accounts and uses existing Codex allowance.

Dashboard traffic comes from the latest consented counter report. Clean studio videos display clipspike.com. Unique links in the captions carry attribution. Typing the main domain or following a generic bio link cannot identify a particular post. Series selection uses completed scans per checker visit once a series has at least three videos with attributed visits and 100 such visits in total. Extend the editorial bank when it runs out. The generator never resets skipped topics.

## Video scheduling

Choose **Approve & schedule** on a reviewed, rights-cleared general audience video. This authorizes public posting of the tracked video and captions on YouTube Shorts and TikTok @clipspikeapp and Instagram Reels @clipspike. Each variant needs its own approval. Putting files in the input folder only creates drafts.

The Codex task checks every four hours, using signed-in Chrome, YouTube Studio, TikTok Studio and Buffer Free. Keep the Mac online and Codex open. It consumes Codex usage. Each platform takes the next noon or 6 pm Chicago slot with two hours of lead time. The queue looks ahead 36 hours. Check **Calendar** for status. The page refreshes automatically while idle. Scheduled means the platform confirmed scheduling. Undo is available until the first upload starts. Check and cancel submitted uploads on the platform itself.

For troubleshooting, run `node growth/publish.mjs list` to see eligible jobs. Claims are durable. Held or interrupted uploads need reconciliation with the platform before retrying. Never delete a claim or assume a timeout means the post failed. A matching confirmed post can be recorded with `done TOKEN RECEIPT`. Only use `retry TOKEN` after confirming no matching draft, scheduled or live post and no active uploader.

Daily traffic reports list the placement codes, checker visits and measured actions. The Analytics table compares tracked traffic across videos. The link works when opened directly or via a placement-specific profile link. A generic profile link cannot attribute a visit to a particular video.

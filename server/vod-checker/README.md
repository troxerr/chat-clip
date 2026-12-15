# Twitch VOD Spike Finder

GitHub Pages serves `site/vod-checker/`. Vercel runs the Node function in
`api/vod.js` from the repository root. The page links to the Windows trial for live capture and the repository’s CLI for VOD exports.

## Local preview

Run `node server/vod-checker/dev.js` with Node 22+ and open
`http://localhost:8080/vod-checker/`. The three built-in samples work offline and
represent simulated chat activity. Live scans require Twitch connectivity.
Development uses a JSON file in the OS temp directory by default. Set
`VOD_CACHE_FILE` to choose a different backing file for a single server process.

Set `CLIPSPIKE_VOD_RANK_PREVIEW=1` when starting the local server to test
viewer-nominated clips with Ollama, Qwen3 4B, Streamlink, FFmpeg, and Whisper.
When both transcript comparisons prefer the nominee, the API returns its
Twitch clip slug and time range in `aiSuggestion`. The preview uses a separate
local cache. Set `VOD_RANK_PREVIEW_CACHE_FILE` to override its path. The API
streams the three spike picks before ranking starts. The suggestion updates
separately so edits to spike ranges remain in place. The API returns the spike
results if the ranking pass times out.
The [ranking evaluation](../../docs/VOD_RANKING_EVALUATION.md) records the
matched experiments and their coverage limits.

## Viewer nominations beta

Enable **Add one viewer-nominated clip (Beta)** in the checker. The three
ranked chat spikes stay in place. ClipSpike looks up one non-overlapping
viewer clip in the same VOD window and routes it to Twitch for review.
Keep and Skip are stored in the current browser.

Pass `"viewer": true` in a POST or `viewer=1` on a cached GET to request
`viewerSuggestion` or `viewerStatus`. The response can fall back to the
three spikes when Twitch has no eligible clip or the lookup reaches its
four-second deadline. The beta uses Twitch metadata and bypasses AI review.

## Production setup

1. Connect the repository root to a Vercel project using the Other framework preset.
2. Add `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` to the Vercel project.
   Existing `KV_REST_API_URL` and `KV_REST_API_TOKEN` credentials also work.
3. Attach `api.clipspike.com` to that project and configure DNS as directed by Vercel.
4. Deploy the API and publish the GitHub Pages site. Verify a live scan, then open
   its shared URL in a second browser and confirm the saved result loads.

Set `OPENAI_API_KEY` and `VOD_AI_MODEL` in the Vercel project to enable AI review
notes. Choose a Responses API text model that supports a small output budget.
Each fresh scan with spikes sends up to three sets of aggregate chat metrics to
OpenAI. The request omits chat messages, usernames, video titles, and VOD IDs.
The four-second timeout keeps the scan usable during provider outages. Cached
scans reuse their saved note, if present. For release verification, use a fresh
VOD scan and confirm the note also appears at the shared URL.

`GET /api/vod?v=12345` only reads the cache. Successful GET responses can be
served by the CDN for 60 seconds. `POST /api/vod` accepts
`{"vod":"12345"}` and checks the cache before claiming a scan. Redis stores
results for seven days and atomically claims a 75-second VOD lease and one of two daily IP
scan slots. Starting a new chat scan counts toward the limit. Checking the VOD length does not. Slots reset at
midnight UTC. The public response includes the waveform, total count, and top
three ranked peaks. Locked cards use generic labels.

For a VOD longer than five hours, the first POST returns a window-selection
response with `windowRequired`, `duration`, and `maxStart`. The next POST includes
`start`, the start of the selected five-hour window in whole seconds. Include
`start` when reading or sharing that saved scan, even when the chosen start is zero.
Spikes and clip bounds use absolute VOD timestamps, and the result includes
`scanStart` and `scanEnd` for the waveform range.

The Twitch adapter
uses the desktop application's anonymous GraphQL replay fetcher, whose persisted
query and pagination behavior depend on Twitch's web API. Dense chat may hit the
scan deadline or exceed an offset page's capacity. Synthetic samples never call
Twitch. Fresh scans, cache misses, and Redis operations count toward provider usage.

Scans count unique chatters and reacting viewers in five-second windows. Adjacent
qualifying windows merge within 40 seconds of the first qualifying window. The
result cache is versioned so older rankings are refreshed on the next scan. Cancelling a request stops in-flight Twitch work
when the runtime delivers the disconnect. POST clients that send
`Accept: application/x-ndjson` receive progress events and a final result with a
`status` field for a fresh scan. The lease expires on its own if the
runtime terminates before cleanup.

Each result card offers an editable range and a copyable CLI command. To export
one range, without fetching chat again, run this from the repository:

```sh
npm run vod -- https://www.twitch.tv/videos/12345 --clip-range --start 120 --end 150
```

Install Node 22+, Streamlink, and an FFmpeg distribution that includes FFprobe.
The CLI uses the configured layout and free-plan behavior. Add `--mute auto` to
silence recognized English profanity, or `--mute manual` to choose individual
words in an interactive terminal. Muting requires `whisper-cli` and the English
model, which ClipSpike downloads on first use if needed. Any burned captions mask
the selected words. VOD clip filenames use a nearby transcript excerpt when local
transcription is available and fall back to VOD context and the clip timestamp.

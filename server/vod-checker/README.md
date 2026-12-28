# Twitch VOD Spike Finder

GitHub Pages serves `site/vod-checker/`. Vercel runs the Node function in
`api/vod.js` from the repository root. The page links to the Windows trial for live capture and the repository’s CLI for VOD exports.

## Local preview

Run `node server/vod-checker/dev.js` with Node 22+ and open
`http://localhost:8080/vod-checker/`. The three built-in samples work offline and
represent simulated chat activity. Live scans require Twitch connectivity.
Development uses a JSON file in the OS temp directory by default. Set
`VOD_CACHE_FILE` to choose a different backing file for a single server process.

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

Set `GEMINI_API_KEY` in Vercel using a Google AI Studio project on the free
tier. The checker uses Gemini 3.1 Flash-Lite and silently skips the note if
Google's quota is exhausted.
Each fresh scan with spikes sends up to three sets of aggregate chat metrics to
Google's Gemini API. The request omits chat messages, usernames, video titles,
and VOD IDs. Google may use free-tier requests to improve its products.
The four-second timeout keeps the scan usable during provider outages. Cached
scans reuse their saved note, if present. For release verification, use a fresh
VOD scan and confirm the note also appears at the shared URL.

`GET /api/vod?v=12345` only reads the cache. Successful GET responses can be
served by the CDN for 60 seconds. `POST /api/vod` accepts
`{"vod":"12345"}` and checks the cache before claiming a scan. Redis stores
complete results for seven days (incomplete results for five minutes) and atomically claims a 75-second VOD lease and one of two daily IP
scan slots. Starting a new chat scan counts toward the limit. Checking the VOD length does not.
A scan that fails gives its slot back, up to three times a day; a scan the visitor
cancels still counts. Slots reset at
midnight UTC. Authenticated QA requests share a separate five-scan daily
allowance. `VOD_QA_TOKEN` and `VOD_QA_SECONDARY_TOKEN` accept 64 lowercase
hexadecimal characters and use the same allowance. The public response includes the waveform, total count, and top
three ranked peaks. Locked cards use generic labels.
Shared GET links can still read older results. POST scans use the new replay cache.
Dense pages require a shared comment ID across a stalled second to confirm continuity.
If a second burst extends past the cut, the checker can offer a separate editable
follow-up range of up to 65 seconds. These ranges estimate timing from chat.

For production QA, set `VOD_QA_TOKEN` to a secret 64-character lowercase hex
token. A POST with its bearer credential uses a shared pool of five fresh scans
per UTC day. The pool is independent of the public IP quota. Inject the header
only on the scan POST in the QA client. Keep the token out of page scripts and
URLs. Requests with invalid bearer credentials receive HTTP 401.

For a VOD longer than five hours, the first POST returns a window-selection
response with `windowRequired`, `duration`, and `maxStart`. The next POST includes
`start`, the start of the selected five-hour window in whole seconds. Include
`start` when reading or sharing that saved scan, even when the chosen start is zero.
Spikes and clip bounds use absolute VOD timestamps, and the result includes
`scanStart` and `scanEnd` for the waveform range.

The Twitch adapter
uses the desktop application's anonymous GraphQL replay fetcher, whose persisted
query and pagination behavior depend on Twitch's web API. The web scanner queues
short replay slices across up to eight workers. It preserves offset pagination
and deduplication across the full selected window. If chat stalls, the API can rank the longest
contiguous range with verified coverage. The page labels that range, and its
saved result lasts five minutes so a later scan can retry the full window. Dense chat may hit the
scan deadline or exceed an offset page's capacity. Synthetic samples never call
Twitch. Fresh scans, cache misses, and Redis operations count toward provider usage.

Scans count unique chatters and reacting viewers in five-second windows. Adjacent
qualifying windows merge within 40 seconds of the first qualifying window. Window scans use separate cache keys. Existing full-VOD share links continue to
load their saved results until they expire. Cancelling a request stops in-flight Twitch work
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

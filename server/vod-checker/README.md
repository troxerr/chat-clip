# Twitch VOD Spike Finder

GitHub Pages serves `site/vod-checker/`. Vercel runs the Node function in
`api/vod.js` from the repository root. The page uses the existing Windows
download page for conversion links.

## Local preview

Run `node server/vod-checker/dev.js` with Node 22+ and open
`http://localhost:8080/vod-checker/`. The two built-in samples work offline and
represent simulated chat activity. Live scans require Twitch connectivity.
Development uses a JSON file in the OS temp directory by default. Set
`VOD_CACHE_FILE` to choose a different backing file for a single server process.

## Production setup

1. Connect the repository root to a Vercel project using the Other framework preset.
2. Add `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` to the Vercel project.
   Existing `KV_REST_API_URL` and `KV_REST_API_TOKEN` credentials also work.
3. Attach `api.clipspike.com` to that project and configure DNS as directed by Vercel.
4. Deploy the API and publish the GitHub Pages site. Verify a live scan, then open
   its shared URL in a second browser and confirm the saved result loads.

`GET /api/vod?v=12345` only reads the cache. Successful GET responses can be
served by the CDN for 60 seconds. `POST /api/vod` accepts
`{"vod":"12345"}` and checks the cache before claiming a scan. Redis stores
results for seven days and atomically claims a VOD lease and one of two daily IP
scan slots. Attempts that contact Twitch count toward the limit. Slots reset at
midnight UTC. The public response includes the waveform, total count, and top
three ranked peaks. Locked cards use generic labels.

The five-hour duration cap is checked before downloading chat. The Twitch adapter
uses the desktop application's anonymous GraphQL replay fetcher, whose persisted
query and pagination behavior depend on Twitch's web API. Dense chat may hit the
scan deadline or exceed an offset page's capacity. Synthetic samples never call
Twitch. Fresh scans, cache misses, and Redis operations count toward provider usage.

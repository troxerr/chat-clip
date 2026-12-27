// Starts the "pages" GitHub workflow on a dependable clock. GitHub delays its own cron by hours.
// GITHUB_TOKEN is a Worker secret. See README.md. Never log it.
const DISPATCH = 'https://api.github.com/repos/troxerr/chat-clip/actions/workflows/pages.yml/dispatches'
const ATTEMPTS = 3

export async function startRefresh(env, { fetchImpl = fetch, wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  if (!env.GITHUB_TOKEN) throw new Error('GITHUB_TOKEN secret is not set')
  for (let attempt = 1; ; attempt++) {
    let failure
    let retry = true
    try {
      const response = await fetchImpl(DISPATCH, {
        method: 'POST',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${env.GITHUB_TOKEN}`,
          'Content-Type': 'application/json',
          'User-Agent': 'cloudflare-worker',
          'X-GitHub-Api-Version': '2022-11-28',
        },
        body: JSON.stringify({ ref: 'main', inputs: { refresh: 'true' } }),
        signal: AbortSignal.timeout(15_000),
      })
      await response.body?.cancel()
      if (response.ok) return
      failure = `HTTP ${response.status}`
      // A bad token or missing input will not fix itself within seconds.
      retry = response.status >= 500
    } catch (error) {
      failure = error.name
    }
    // Throwing marks the cron run as failed in the Cloudflare dashboard.
    if (!retry || attempt === ATTEMPTS) throw new Error(`GitHub did not start the refresh: ${failure}`)
    await wait(2000 * attempt)
  }
}

export default {
  async scheduled(controller, env) {
    await startRefresh(env)
  },
}

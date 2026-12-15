import { createServer } from 'node:http'
import { randomBytes, createHash } from 'node:crypto'
import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

process.umask(0o077)
const dir = fileURLToPath(new URL('./data/', import.meta.url))
const { installed: app } = JSON.parse(readFileSync(dir + 'gsc-client.json', 'utf8'))
if (app.project_id !== 'clipspike-seo') throw Error('Wrong OAuth project')
const random = () => randomBytes(48).toString('base64url')
const state = random(),
  verifier = random()
const scope = 'https://www.googleapis.com/auth/webmasters.readonly'
const origin = 'http://127.0.0.1:4391'
const redirect_uri = origin + '/'
const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Referrer-Policy', 'no-referrer')
  const url = new URL(req.url, origin)
  if (req.headers.host !== '127.0.0.1:4391' || req.method !== 'GET') return res.writeHead(403).end()
  if (url.pathname === '/connect') {
    const params = new URLSearchParams({
      client_id: app.client_id,
      scope,
      state,
      redirect_uri,
      response_type: 'code',
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      access_type: 'offline',
      prompt: 'consent',
    })
    return res.writeHead(302, { Location: 'https://accounts.google.com/o/oauth2/v2/auth?' + params }).end()
  }
  if (url.pathname !== '/' || url.searchParams.get('state') !== state || !url.searchParams.has('code'))
    return res.writeHead(400).end('Authorization incomplete.')
  try {
    const auth = { client_id: app.client_id, client_secret: app.client_secret }
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
      body: new URLSearchParams({
        ...auth,
        redirect_uri,
        grant_type: 'authorization_code',
        code_verifier: verifier,
        code: url.searchParams.get('code'),
      }),
    })
    const token = await r.json()
    if (!r.ok || !token.refresh_token || token.scope !== scope) throw Error('Invalid authorization')
    writeFileSync(dir + 'gsc-oauth.tmp', JSON.stringify({ ...auth, refresh_token: token.refresh_token }))
    renameSync(dir + 'gsc-oauth.tmp', dir + 'gsc-oauth.json')
    res.end('ClipSpike SEO connected. You can close this window.')
    server.close()
  } catch {
    res.writeHead(500).end('Authorization could not be saved. Retry the connection.')
  }
})
server.listen(4391, '127.0.0.1', () => console.log(origin + '/connect'))
setTimeout(() => server.close(), 900000).unref()

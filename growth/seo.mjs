import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { sign } from 'node:crypto'

export async function authorize(root) {
  const oauth = resolve(root, 'gsc-oauth.json')
  if (existsSync(oauth)) {
    const credentials = JSON.parse(readFileSync(oauth, 'utf8'))
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
      body: new URLSearchParams({ ...credentials, grant_type: 'refresh_token' }),
    })
    const token = await response.json()
    if (!response.ok || !token.access_token)
      throw Error('Google authorization needs renewal (' + response.status + ')')
    return token.access_token
  }
  const file = resolve(root, 'gsc.json')
  if (!existsSync(file) && process.env.GSC_TOKEN) return process.env.GSC_TOKEN
  const key = JSON.parse(readFileSync(file, 'utf8'))
  const now = Math.floor(Date.now() / 1000)
  const encode = (data) => Buffer.from(JSON.stringify(data)).toString('base64url')
  const endpoint = 'https://oauth2.googleapis.com/token'
  const payload =
    encode({ alg: 'RS256', typ: 'JWT', kid: key.private_key_id }) +
    '.' +
    encode({
      iss: key.client_email,
      scope: 'https://www.googleapis.com/auth/webmasters.readonly',
      aud: endpoint,
      iat: now,
      exp: now + 1800,
    })
  const assertion =
    payload + '.' + sign('RSA-SHA256', Buffer.from(payload), key.private_key).toString('base64url')
  const res = await fetch(endpoint, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
    body: new URLSearchParams({ assertion, grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer' }),
  })
  const data = await res.json()
  if (!res.ok || !data.access_token) throw Error('Google sign-in failed ' + res.status + ' ' + data.error)
  return data.access_token
}

export function formatSEO(data) {
  const metrics = (r) =>
    r
      ? [
          r.clicks + ' clicks',
          r.impressions + ' impressions',
          (r.ctr * 100).toFixed(1) + '% CTR',
          'avg. position ' + r.position.toFixed(1),
        ].join(' · ')
      : 'No data returned'
  const result = ['Google Search · ' + data.site + ' · Pacific dates · synced ' + data.synced]
  for (const week of [data.current, data.previous])
    result.push(week.startDate + ' to ' + week.endDate + ' · ' + metrics(week.total))
  for (const [field, label] of [
    ['query', 'Keywords'],
    ['page', 'Pages'],
  ]) {
    const previous = new Map(data.previous[field].map((row) => [row.keys[0], row]))
    const rows = data.current[field].slice().sort((a, b) => b.impressions - a.impressions)
    result.push('\n' + label + ' by impressions · current week')
    if (!rows.length) result.push('No ' + field + ' rows reported.')
    for (const row of rows.slice(0, 15)) {
      const prior = previous.get(row.keys[0])
      result.push(
        row.keys[0] +
          ' · ' +
          metrics(row) +
          (prior
            ? ' · prior ' +
              prior.clicks +
              ' clicks, ' +
              prior.impressions +
              ' impressions, position ' +
              prior.position.toFixed(1)
            : ''),
      )
    }
  }
  result.push('\nGoogle may omit low-volume queries. Property totals are queried separately.')
  return result.join('\n')
}

export async function seo(root) {
  const token = await authorize(root)
  const site = process.env.GSC_SITE || 'sc-domain:clipspike.com'
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Los_Angeles' }).format(new Date())
  const date = (n) => new Date(Date.parse(today) - n * 86400000).toISOString().slice(0, 10)
  const url =
    'https://www.googleapis.com/webmasters/v3/sites/' + encodeURIComponent(site) + '/searchAnalytics/query'
  async function week(offset) {
    const startDate = date(9 + offset),
      endDate = date(3 + offset)
    async function query(dimensions) {
      const response = await fetch(url, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(25000),
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          startDate,
          endDate,
          type: 'web',
          dataState: 'final',
          dimensions,
          rowLimit: 25000,
        }),
      })
      const data = await response.json()
      if (!response.ok)
        throw Error('Search Console ' + response.status + ' ' + data.error?.message?.slice(0, 160))
      return data.rows || []
    }
    const [totals, keywords, pages] = await Promise.all([query([]), query(['query']), query(['page'])])
    return { startDate, endDate, total: totals[0], query: keywords, page: pages }
  }
  const current = await week(0)
  const previous = await week(7)
  const data = { site, synced: new Date().toISOString(), current, previous }
  const report = formatSEO(data)
  const folder = resolve(root, 'seo')
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  writeFileSync(resolve(folder, today + '.json'), JSON.stringify(data, null, 2), { mode: 0o600 })
  const tmp = resolve(root, 'seo-' + process.pid + '.tmp')
  writeFileSync(tmp, report, { mode: 0o600 })
  renameSync(tmp, resolve(root, 'seo.txt'))
  return report
}

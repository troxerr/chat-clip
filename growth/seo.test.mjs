import test from 'node:test'
import assert from 'node:assert/strict'
import { seo, formatSEO } from './seo.mjs'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('separate totals, weekly comparisons and private refresh', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'seo-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'gsc-oauth.json'), JSON.stringify({ refresh_token: 'fixture' }))
  const dates = new Set()
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.includes('oauth2.')) {
      assert.equal(options.body.get('grant_type'), 'refresh_token')
      return Response.json({ access_token: 'private-token' })
    }
    const body = JSON.parse(options.body)
    assert.equal(options.headers.Authorization, 'Bearer private-token')
    assert.equal(body.dataState, 'final')
    assert.equal(Date.parse(body.endDate) - Date.parse(body.startDate), 6 * 86400000)
    dates.add(body.startDate)
    const key = body.dimensions[0]
    return Response.json({
      rows: [
        {
          keys: [key === 'page' ? 'https://clipspike.com/' : 'twitch clips'],
          clicks: key ? 1 : 3,
          impressions: 10,
          position: 7.3,
          ctr: key ? 0.1 : 0.3,
        },
      ],
    })
  })
  const report = await seo(dir)
  assert.equal(dates.size, 2)
  assert.match(report, /3 clicks · 10 impressions · 30.0% CTR/)
  assert.match(report, /twitch clips · 1 clicks/)
  assert.match(report, /prior 1 clicks/)
  assert.doesNotMatch(readFileSync(join(dir, 'seo.txt'), 'utf8'), /private-token/)
})
test('empty weeks preserve missing data', () => {
  const week = { query: [], page: [], startDate: '2026-12-01', endDate: '2026-12-07' }
  assert.match(formatSEO({ current: week, previous: week }), /No query rows reported/)
})

test('revoked Google access preserves the last successful report', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'seo-'))
  t.after(() => rmSync(dir, {recursive:true,force:true}))
  writeFileSync(join(dir,'gsc-oauth.json'),JSON.stringify({refresh_token:'fixture'}))
  writeFileSync(join(dir,'seo.txt'),'Last successful report')
  t.mock.method(globalThis,'fetch',async()=> Response.json({error:'invalid_grant'},{status:400}))
  await assert.rejects(seo(dir),/authorization needs renewal/)
  assert.equal(readFileSync(join(dir,'seo.txt'),'utf8'),'Last successful report')
})

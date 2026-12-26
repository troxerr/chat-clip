import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import worker, { startRefresh } from './worker.mjs'

const env = { GITHUB_TOKEN: 'test-token' }
const wait = async () => {}
function stub(...results) {
  const calls = []
  const fetchImpl = async (url, options) => {
    calls.push({ url, options })
    const result = results.shift()
    if (result instanceof Error) throw result
    return new Response(null, { status: result })
  }
  return { calls, fetchImpl, wait }
}

test('starts pages.yml on main as a refresh', async () => {
  const s = stub(204)
  await startRefresh(env, s)
  assert.equal(s.calls.length, 1)
  assert.equal(s.calls[0].url, 'https://api.github.com/repos/troxerr/chat-clip/actions/workflows/pages.yml/dispatches')
  assert.equal(s.calls[0].options.method, 'POST')
  assert.equal(s.calls[0].options.headers.Authorization, 'Bearer test-token')
  assert.deepEqual(JSON.parse(s.calls[0].options.body), { ref: 'main', inputs: { refresh: 'true' } })
})

test('accepts the newer 200 reply', () => startRefresh(env, stub(200)))

test('retries network and server errors', async () => {
  const s = stub(new Error('offline'), 502, 204)
  await startRefresh(env, s)
  assert.equal(s.calls.length, 3)
})

test('gives up after three attempts', async () => {
  const s = stub(500, 500, 500, 204)
  await assert.rejects(startRefresh(env, s), /HTTP 500/)
  assert.equal(s.calls.length, 3)
})

test('fails at once on a rejected token, without revealing it', async () => {
  const s = stub(401, 204)
  await assert.rejects(startRefresh(env, s), (e) => /HTTP 401/.test(e.message) && !e.message.includes('test-token'))
  assert.equal(s.calls.length, 1)
})

test('requires the secret', () => assert.rejects(startRefresh({}, stub()), /not set/))

test('has no public endpoint', () => {
  assert.deepEqual(Object.keys(worker), ['scheduled'])
})

test('pages.yml declares the input the Worker sends', () => {
  const pages = readFileSync(new URL('../../.github/workflows/pages.yml', import.meta.url), 'utf8')
  assert.match(pages, /workflow_dispatch:\n    inputs:\n      refresh:/)
})

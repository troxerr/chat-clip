import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'

import {checkpoints,results,shortlist,recommendations} from './sprint.mjs'

const day = 86400000
const date = (t) => new Date(t).toISOString().slice(0, 10)
export function trafficHistory(root) {
  const folder = resolve(root, 'traffic')
  if (!existsSync(folder)) return { days: [], rows: [] }
  const files = readdirSync(folder)
    .filter((f) => /^\d{4}-\d\d-\d\d\.json$/.test(f))
    .sort()
    .slice(-181)
  if (existsSync(resolve(folder, 'latest.json'))) files.push('latest.json')
  const days = new Map()
  // Each counter export replaces the entire overlapping 30-day window.
  for (const f of files) {
    const report = JSON.parse(readFileSync(resolve(folder, f), 'utf8'))
    const end = Date.parse(report.day)
    for (let n = 0; n < 30; n++) {
      const key = date(end - n * day)
      if (key >= '2026-12-14') days.set(key, [])
    }
    for (const row of report.rows)
      if (row.day <= report.day && Date.parse(row.day) > end - 30 * day) days.get(row.day)?.push(row)
  }
  return { days: [...days.keys()].sort(), rows: [...days.values()].flat() }
}
export function dashboard(store, root, busy) {
  const data = store.snapshot()
  const history = trafficHistory(root)
  const file = resolve(root, 'traffic/latest.json')
  const synced = existsSync(file) ? statSync(file).mtime.toISOString() : null
  const run = store.latestRun()
  const now = Date.now()
  const elapsed = data.items
    .flatMap((item) => item.posts || [])
    .filter((post) => post.scheduled && Date.parse(post.due) <= now).length
  const today = new Date(now).toLocaleDateString('sv-SE', { timeZone: 'America/Chicago' })
  for(const item of data.items){
    if(item.kind==='Video')item.footage=/\/cut-\d+(-captioned)?\.mp4$/.test(item.code)
    for(const p of item.posts||[]){
      const {history:prior=[],...current}=p.insights||{}
      p.insights=current
      p.checkpoints=checkpoints(p,[...prior,current])
    }
  }
  const ranked=results(data.items,now)
  const sprint={ranked,creators:shortlist(data.items,today),videos:recommendations(data.items,ranked)}
  const payload = { ...data, sprint, busy, history, synced, run, elapsed, today }
  return { ...payload, version: createHash('sha256').update(JSON.stringify(payload)).digest('hex') }
}

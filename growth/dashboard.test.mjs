import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { engine } from './engine.mjs'
import { trafficHistory, dashboard } from './dashboard.mjs'
import { DatabaseSync } from 'node:sqlite'

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'growth-ui-'))
  const store = engine(root)
  const db = new DatabaseSync(join(root, 'growth.sqlite'))
  t.after(() => {
    store.close()
    db.close()
    rmSync(root, { recursive: true, force: true })
  })
  mkdirSync(join(root, 'exports'))
  for (const id of [1, 2]) {
    const code = join(root, 'exports', id + '.mp4')
    writeFileSync(code, 'test')
    db.prepare("INSERT INTO items(id,kind,code,title,draft) VALUES(?,'Video',?,'Example','Copy')").run(
      id,
      code,
    )
  }
  return { root, store, db }
}
test('rolling windows count days once, preserve older history and replace corrected counts', (t) => {
  const { root } = fixture(t)
  const dir = join(root, 'traffic')
  mkdirSync(dir)
  const add = (file, day, n) =>
    writeFileSync(
      join(dir, file + '.json'),
      JSON.stringify({ day, rows: [{ day: '2027-01-04', event: 'page', source: 'tiktok', n }] }),
    )
  add('2026-12-31', '2026-12-31', 4)
  add('2027-01-04', '2027-01-04', 6)
  add('latest', '2027-01-10', 8)
  const stats = trafficHistory(root)
  assert.equal(stats.days[0], '2026-12-14')
  assert.equal(stats.days.at(-1), '2027-01-10')
  assert.deepEqual(
    stats.rows.map((x) => x.n),
    [8],
  )
  add('latest', '2027-02-28', 0)
  assert.deepEqual(
    trafficHistory(root).rows.map((x) => x.n),
    [6],
  )
})
test('estimates match scheduler order and undo only works before any upload starts', (t) => {
  const { root, db, store } = fixture(t)
  const item = (id) => dashboard(store, root, false).items.find((r) => r.id === id)
  const first = item(1)
  store.review(1, 'Approved', 'Copy', true, first.code, first)
  assert.throws(() => store.review(1, 'Skipped', 'Copy', false, first.code, first), /changed/)
  assert.equal(store.uploads.list()[0].due, first.posts[0].estimate)
  assert.ok(item(2).posts[0].estimate > first.posts[0].estimate)
  store.undo(1, first.code)
  assert.equal(item(1).status, 'Review')
  assert.equal(store.uploads.list().length, 0)
  store.review(1, 'Approved', 'Copy', true, first.code, first)
  db.prepare("UPDATE uploads SET state='uploading' WHERE platform='youtube'").run()
  assert.throws(() => store.undo(1, first.code), /Calendar/)
  assert.equal(store.uploads.rows(1).length, 3)
  assert.equal(item(1).status, 'Approved')
})

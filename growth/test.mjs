import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { engine } from './engine.mjs'
import { feedItems, readScan, discover, metrics } from './sources.mjs'

test('queue survives restart, deduplicates IDs and keeps edits on repeated runs', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'growth-'))
  let app = engine(root)
  t.after(() => {
    app.close()
    rmSync(root, { recursive: true, force: true })
  })
  assert.equal(app.queue('https://www.twitch.tv/videos/123?t=10s'), 1)
  assert.equal(app.queue('123'), 0)
  assert.throws(() => app.queue('https://other.site/123'))
  await app.daily(true)
  const item = app.snapshot().items[0]
  assert.throws(() => app.review(item.id, 'Send', 'edited'))
  assert.equal(app.review(item.id, 'Approved', 'edited'), 1)
  app.close()
  app = engine(root)
  await app.daily(true)
  const snapshot = app.snapshot()
  assert.equal(snapshot.jobs.length, 1)
  assert.equal(snapshot.items.length, 1)
  assert.equal(snapshot.items[0].status, 'Approved')
  assert.equal(snapshot.items[0].draft, 'edited')
})
test('parse scan events and clamp replay links', () => {
  const result = readScan(
    [
      { type: 'vod-info', channel: 'test', channelName: 'Test', title: 'Replay' },
      {
        type: 'vod-moments',
        moments: [
          { at: 5, score: 10 },
          { at: 45, score: 50 },
        ],
      },
    ]
      .map((x) => JSON.stringify(x))
      .join('\n'),
    '123',
  )
  assert.equal(result.owner, 'test')
  assert.equal(result.score, 50)
  assert.match(result.draft, /123\?t=0s/)
  assert.match(result.draft, /123\?t=35s/)
  assert.throws(() => readScan('{}', '123'))
})
test('Atom and RSS filtering rejects unsafe links, stale and irrelevant items', () => {
  const xml =
    '<feed><entry><title>How to clip Twitch?</title><link href="https://example.org/1"/></entry></feed>'
  assert.equal(feedItems(xml)[0].score, 90)
  assert.equal(feedItems(xml.replace('https:', 'javascript:')).length, 0)
  assert.equal(feedItems(xml.replace('How to clip Twitch?', 'Hello')).length, 0)
  const rss = '<rss><item><title>VOD editor</title><link>https://example.org/2</link></item></rss>'
  assert.equal(feedItems(rss).length, 1)
  assert.equal(feedItems(rss.replace('<item>', '<item><pubDate>2000-01-01</pubDate>')).length, 0)
})
test('mock Twitch selects a public completed replay in range and analytics maps rows', async (t) => {
  const responses = [
    { access_token: 'test' },
    { data: Array(6).fill({ id: 'game' }) },
    { data: [
      { viewer_count: 10 },
      { viewer_count: 120, user_login: 'large', user_id: '41' },
      { viewer_count: 10, user_login: 'test', id: 'live', user_id: '42' },
      { viewer_count: 100, user_login: 'overflow', id: 'extra', user_id: '43' },
    ] },
    {
      data: ['live', 'old'].map((stream_id) => ({
        stream_id,
        id: '88',
        viewable: 'public',
        created_at: new Date().toISOString(),
      })),
    },
    { results: [{ dimensions: ['share', 'pageview'], metrics: [5, 3] }] },
  ]
  t.mock.method(globalThis, 'fetch', async () => Response.json(responses.shift()))
  const queued = []
  await discover(
    () => false,
    (...args) => queued.push(args),
    1, // Existing retries leave one slot in the batch.
  )
  assert.deepEqual(queued, [['88', 'test', 10]])
  assert.deepEqual(await metrics(), [['share', 'pageview', 5, 3]])
})

test('Google Alerts keeps only Reddit threads and deduplicates across runs', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'growth-alert-'))
  const app = engine(root)
  t.after(() => { app.close(); rmSync(root, { recursive: true, force: true }) })
  writeFileSync(join(root, 'reddit-alert.txt'), 'https://www.google.com/alerts/feeds/1/2')
  const xml = '<feed><entry><title>Best &lt;b&gt;clipper&lt;/b&gt;?</title>' +
    '<link href="https://www.google.com/url?sa=t&amp;url=https%3A%2F%2Fwww.reddit.com%2Fr%2FTwitch%2Fcomments%2Fabc%2Fslug"/></entry>' +
    '<entry><title>Clip</title><link href="https://reddit.com.example/r/twitch/comments/abc/"/></entry></feed>'
  t.mock.method(globalThis, 'fetch', async () => new Response(xml))
  assert.match(await app.monitorReddit(), /1 new discussions/)
  assert.match(await app.monitorReddit(), /0 new discussions/)
  const { items } = app.snapshot()
  assert.equal(items.length, 1)
  assert.equal(items[0].url, 'https://www.reddit.com/r/twitch/comments/abc/')
  assert.equal(items[0].title, 'Best clipper?')
})

test('only approved videos can be scheduled and checker visits stay with their placement', t => {
  const root = mkdtempSync(join(tmpdir(), 'growth-video-'))
  const app = engine(root)
  t.after(() => {
    app.close()
    rmSync(root, { recursive: true, force: true })
  })
  const db = new DatabaseSync(join(root, 'growth.sqlite'))
  const id = Number(db.prepare("INSERT INTO items(code,kind,title,url,draft) VALUES('/test.mp4','Video','Test','','Test')").run().lastInsertRowid)
  db.close()
  const due = '2027-01-01T01:00:00.000Z'
  assert.throws(() => app.schedule(id, 'youtube', due, true), /approved/)
  assert.throws(() => app.exportPlacement(id, 'youtube'), /Approve/)
  assert.throws(() => app.review(id, 'Approved', 'Test'), /approve for all/)
  const legacy = new DatabaseSync(join(root,'growth.sqlite'))
  legacy.prepare("UPDATE items SET status='Approved' WHERE id=?").run(id)
  legacy.close()
  assert.deepEqual(app.uploads.list(),[])
  app.schedule(id, 'youtube', due, true)
  app.schedule(id, 'tiktok', due, false)
  const posts = () => app.snapshot().items[0].posts
  assert.equal(new Set(posts().map(p => p.link)).size, 3)
  const youtube = posts().find(p => p.platform === 'youtube')
  assert.equal(youtube.scheduled, 1)
  assert.equal(posts().find(p => p.platform === 'tiktok').scheduled, 0)
  mkdirSync(join(root, 'traffic'), { recursive: true })
  const rows = [{ source: 'youtube:' + youtube.code, event: 'checker', n: 5 }]
  writeFileSync(join(root, 'traffic/latest.json'), JSON.stringify({ rows }))
  for (const post of posts()) assert.equal(post.visits, post.platform === 'youtube' ? 5 : 0)
})

test('public upload queue renders once per platform and stops on revoked approval or changed media', async t => {
  const { execFileSync } = await import('node:child_process')
  const root=mkdtempSync(join(tmpdir(),'growth-publish-'))
  const app=engine(root)
  t.after(()=>{ app.close(); rmSync(root,{recursive:true,force:true}) })
  mkdirSync(join(root,'exports'))
  const code=join(root,'exports','example.mp4')
  execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=size=720x1280:duration=0.25',code])
  const db=new DatabaseSync(join(root,'growth.sqlite'))
  const id=Number(db.prepare("INSERT INTO items(code,kind,title,url,draft) VALUES(?,'Video','Test','','Test')").run(code).lastInsertRowid)
  db.close()
  const q=app.uploads
  assert.deepEqual(q.list(),[])
  app.review(id,'Approved','Test',true)
  assert.equal(q.list().length,3)
  const jobs=[]
  for (const {platform} of q.list()) {
    const job=await q.claim(platform)
    jobs.push(job)
    assert.equal(q.check(job.token).file,job.file)
    assert.ok(job.caption.includes(job.link))
    assert.equal(await q.claim(platform),null)
  }
  assert.equal(new Set(jobs.map(j=>j.link)).size,3)
  q.done(jobs[0].token,'Mock schedule confirmation')
  q.hold(jobs[1].token,'Uncertain')
  app.review(id,'Approved','Test',true)
  assert.deepEqual(q.list(),[])
  writeFileSync(code,'changed')
  assert.throws(()=>q.check(jobs[2].token))
  app.review(id,'Review','Test')
  assert.throws(()=>q.check(jobs[2].token))
  assert.deepEqual(q.rows(id).map(r=>r.state).sort(),['held','held','scheduled'])
})

test('tutorial drafts refill only open review slots and never authorize uploads', async t=>{
  const root=mkdtempSync(join(tmpdir(),'growth-tips-'))
  const app=engine(root)
  t.after(()=>{app.close();rmSync(root,{recursive:true,force:true})})
  const folder=join(root,'exports','tutorials')
  mkdirSync(folder,{recursive:true})
  for(let i=1;i<=9;i++)writeFileSync(join(folder,'tip-'+i+'.mp4'),'fixture')
  assert.equal((await app.tutorials()).length,3)
  assert.deepEqual(await app.tutorials(),[])
  const first=app.snapshot().items[0]
  assert.equal(first.status,'Review')
  assert.equal(app.preview(first.id),first.code)
  assert.equal(first.posts.length,3)
  app.review(first.id,'Skipped',first.draft)
  assert.equal((await app.tutorials()).length,1)
  assert.deepEqual(app.uploads.list(),[])
  assert.equal(app.snapshot().items.length,4)
})

test('discussion drafts match editing intent and preserve affiliation and tracking',async()=>{
  const {discussionDraft}=await import('./sources.mjs')
  const vertical=discussionDraft('How do I make Twitch shorts?')
  const long=discussionDraft('How to edit long streams?')
  assert.match(vertical,/phone/)
  assert.match(long,/ten seconds/)
  for(const text of [vertical,long,discussionDraft('Best free clipper?')]){
    assert.match(text,/I built ClipSpike/)
    assert.match(text,/utm_source=reddit/)
  }
})

test('researched community replies are link-free, deduplicated and review only', async t=>{
  const {DatabaseSync}=await import('node:sqlite')
  const {saveReplies}=await import('./community.mjs')
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec('CREATE TABLE items(kind,code UNIQUE,title,url,draft,score,status)')
  const row={url:'https://www.reddit.com/r/Twitch/comments/abc/one/',title:'VOD tips',draft:'Try watching the ten seconds before the chat spike.'}
  assert.equal(saveReplies(db,[row]),1)
  assert.equal(saveReplies(db,[{...row,url:row.url+'other/'}]),0)
  assert.equal(db.prepare('SELECT status FROM items').get().status,'Review')
  assert.throws(()=>saveReplies(db,[{...row,draft:row.draft+' https://example.org'}]))
})

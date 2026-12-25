import {contactStore} from './contacts.mjs'
import {bank,plan} from './ideas.mjs'
import {details,selectTopics,renderStudio} from './studio.mjs'
import { tutorial } from './tutorials.mjs'
import { publisher } from './publisher.mjs'
import { platforms, socialPost, trackedVideo } from './scheduling.mjs'
import { seo } from './seo.mjs'
import { traffic } from './traffic.mjs'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, readdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  checker,
  discover,
  scan,
  improve,
  metrics,
  listen,
  trends,
  reddit,
  redditThread,
} from './sources.mjs'
import { render } from './media.mjs'

export function engine(root) {
  mkdirSync(resolve(root, 'approved'), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(resolve(root, 'growth.sqlite'))
  db.exec(`PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,owner TEXT, viewers INTEGER, attempts INTEGER DEFAULT 0, state TEXT DEFAULT 'pending');
    CREATE TABLE IF NOT EXISTS items(id INTEGER PRIMARY KEY,code TEXT UNIQUE,kind TEXT,title TEXT,url TEXT,draft TEXT,score INTEGER,status TEXT DEFAULT 'Review',created TEXT DEFAULT CURRENT_TIMESTAMP, updated TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS social_schedule(item_id INTEGER, platform TEXT, due TEXT, scheduled INTEGER, PRIMARY KEY(item_id,platform));
    CREATE TABLE IF NOT EXISTS runs(id INTEGER PRIMARY KEY,started TEXT DEFAULT CURRENT_TIMESTAMP,report TEXT);`)
  const sql = (s) => db.prepare(s)
  const seen = (owner) =>
    !!owner && !!sql("SELECT 1 FROM jobs WHERE owner=? AND state IN ('pending','done')").get(owner)
  function queue(input, owner = '', viewers = 0) {
    const id = String(input)
      .trim()
      .match(/^(?:https:\/\/(?:www\.)?twitch\.tv\/videos\/)?(\d{1,15})(?:\?.*)?$/)?.[1]
    if (!id) throw Error('Expected a numeric Twitch video ID or VOD URL')
    return sql('INSERT OR IGNORE INTO jobs(id,owner,viewers) VALUES(?,?,?)').run(id, owner, viewers).changes
  }
  async function add(kind, code, { title, url = '', draft, score = 0 }, notes) {
    if (sql('SELECT 1 FROM items WHERE code=?').get(code)) return
    if (process.env.OLLAMA_MODEL && ['Creator', 'Discussion'].includes(kind)) {
      try {
        draft = await improve(draft)
      } catch {
        notes.add('Ollama unavailable. Used templates.')
      }
    }
    sql('INSERT OR IGNORE INTO items(kind,code,title,url,draft,score) VALUES(?,?,?,?,?,?)').run(
      kind,
      code,
      title,
      url,
      draft,
      score,
    )
  }
  const uploads = publisher(db, root)
  const contacts=contactStore(db)
  function review(...args) {
    return uploads.atomic(()=>applyReview(...args))
  }
  function approvePair(rows) {
    if(!Array.isArray(rows)||rows.length!==2||new Set(rows.map(r=>r.id)).size!==2)
      throw Error('Choose two different videos.')
    return uploads.atomic(()=>{
      for(const r of rows){
        const item=sql("SELECT * FROM items WHERE id=? AND kind='Video' AND status='Review'").get(r.id)
        if(!item || !details(item.code) || item.code!==r.code || item.draft!==r.draft ||
          r.publishVideo!==true || r.status!=='Approved' || uploads.rows(r.id).length ||
          sql('SELECT 1 FROM social_schedule WHERE item_id=? AND scheduled=1').get(r.id))
          throw Error('These previews changed. Refresh and review both again.')
        applyReview(r.id,'Approved',item.draft,true,item.code,r.previous)
      }
      return true
    })
  }
  function applyReview(id, status, draft, authorize = false, expectedCode, previous) {
    if (
      !['Review', 'Approved', 'Contacted', 'Published', 'Skipped'].includes(status) ||
      typeof draft !== 'string'
    )
      throw Error('Invalid edit')
      const current=sql('SELECT * FROM items WHERE id=?').get(id)
      if(previous && (!current||current.status!==previous.status||current.code!==previous.code||current.draft!==previous.draft))throw Error('This item changed. Reload to review the latest version.')
      if(current?.kind==='Video' && details(current.code)){
        if(expectedCode!==current.code)throw Error('Video changed. Reload before reviewing.')
        if(status==='Approved' && !Object.keys(platforms).every(p=>draft.split('\n\n').filter(l=>l.startsWith(p+' — ')&&l.slice(p.length+3).trim()).length===1))throw Error('Provide one caption for every platform')
      }
      uploads.review(current,status,draft,authorize === true)
      return sql('UPDATE items SET status=?,draft=?,updated=CURRENT_TIMESTAMP WHERE id=?').run(status,draft,id).changes
  }
  function undo(id,code) {
    return uploads.atomic(()=>{
      const row=sql("SELECT * FROM items WHERE id=? AND kind='Video' AND status='Approved' AND code=?").get(id,code)
      const jobs=uploads.rows(id)
      if(!row||jobs.length!==Object.keys(platforms).length||jobs.some(j=>j.state!=='queued'))
        throw Error('An upload has already started. Check Calendar before making changes.')
      uploads.review(row,'Review',row.draft,false)
      return sql("UPDATE items SET status='Review',updated=CURRENT_TIMESTAMP WHERE id=?").run(id).changes
    })
  }
  function latestRun(){return sql('SELECT started,report IS NOT NULL AS finished FROM runs ORDER BY id DESC LIMIT 1').get()||null}
  function schedule(id, platform, due, scheduled) {
    const item = sql("SELECT * FROM items WHERE id=? AND kind='Video' AND status='Approved'").get(id)
    if (!item || !Object.hasOwn(platforms,platform)) throw Error('Save an approved video before scheduling')
    if (typeof due !== 'string' || !Number.isFinite(Date.parse(due)) || typeof scheduled !== 'boolean') throw Error('Set a valid publishing time')
    if (uploads.rows(id).some(r=>r.platform===platform)) throw Error('Managed by automatic scheduling')
    return sql(`INSERT INTO social_schedule VALUES(?,?,?,?) ON CONFLICT(item_id,platform)
      DO UPDATE SET due=excluded.due, scheduled=excluded.scheduled`).run(id,platform,due,Number(scheduled)).changes
  }
  function exportPlacement(id, platform) {
    const item = sql("SELECT * FROM items WHERE id=? AND kind='Video' AND status='Approved'").get(id)
    if (!item) throw Error('Approve the video first')
    return trackedVideo(root,item,platform)
  }
  function snapshot() {
    const latest = resolve(root, 'traffic', 'latest.json')
    const visits = new Map()
    let engagement={}
    try { engagement=JSON.parse(readFileSync(resolve(root,'engagement.json'),'utf8'))||{} } catch {}

    if (existsSync(latest)) {
      for (const {source,event,n} of JSON.parse(readFileSync(latest,'utf8')).rows) {
        if (source.includes(':')) visits.set(source+'/'+event,(visits.get(source+'/'+event)||0)+n)
      }
    }
    return {
      destinations: Object.values(platforms),
      seo: existsSync(resolve(root,'seo.txt')) ? readFileSync(resolve(root,'seo.txt'),'utf8') : '',
      traffic: existsSync(resolve(root,'traffic.txt')) ? readFileSync(resolve(root,'traffic.txt'),'utf8') : '',
      items: sql('SELECT * FROM items ORDER BY score DESC,id DESC').all().map(item=>{
        if(item.kind==='Creator')return {...item,...contacts.get(item.id)}
        if (item.kind !== 'Video') return item
        const schedule = sql('SELECT * FROM social_schedule WHERE item_id=?').all(item.id)
        const publishing = uploads.rows(item.id)
        return {...item, studio:details(item.code), posts:Object.keys(platforms).map(platform=>{
          const post=socialPost(item,platform)
          const metric=event=>existsSync(latest)?visits.get(platform+':'+post.code+'/'+event)||0:null
          const insights=engagement[post.code]||{}
          const estimate=(item.status==='Review'||publishing.some(p=>p.platform===platform&&p.state==='queued'))?uploads.estimate(platform,item.id):null
          return {...post, platform, estimate, visits:metric('checker'), scans:metric('scan'), completions:metric('complete'), downloads:metric('download'),insights,
            ...schedule.find(row=>row.platform===platform), ...publishing.find(row=>row.platform===platform)}
        })}
      }),
      jobs: sql('SELECT * FROM jobs ORDER BY rowid DESC LIMIT 30').all(),
      report: sql('SELECT report FROM runs WHERE report IS NOT NULL ORDER BY id DESC LIMIT 1').get()?.report,
    }
  }
  async function monitorReddit(notes = new Set()) {
    const feed = resolve(root, 'reddit-alert.txt')
    const api = process.env.REDDIT_TOKEN && process.env.REDDIT_USER
    const source = api ? 'Reddit API' : 'Reddit via Google Alerts'
    try {
      if (!api && !existsSync(feed)) throw Error('No feed or approved API configured')
      const url = api ? '' : readFileSync(feed, 'utf8').trim()
      if (!api && !url.startsWith('https://www.google.com/alerts/feeds/')) throw Error('Invalid alert URL')
      const matches = api ? await reddit() : await listen(url, true)
      let added = 0
      for (const item of matches) {
        const thread = redditThread(item.url)
        if (!thread || sql('SELECT 1 FROM items WHERE code=?').get(thread)) continue
        await add('Discussion', thread, { ...item, url: thread }, notes)
        added++
      }
      notes.add(source + ' · ' + matches.length + ' matches, ' + added + ' new discussions')
    } catch (error) {
      notes.add(source + ' · check failed — ' + error.message)
    }
    return [...notes].join('\n')
  }
  function preview(id) {
    return sql("SELECT code FROM items WHERE id=? AND kind='Video'").get(id)?.code
  }
  async function tutorials() {
    const folder=resolve(root,'exports','tutorials')
    const existing=sql("SELECT code,status FROM items WHERE kind='Video'").all().filter(row=>row.code.startsWith(folder+'/'))
    let room=3-existing.filter(row=>row.status==='Review').length
    const created=[]
    for(let i=0;room>0;i++){
      if(existing.some(row=>row.code===resolve(folder,'tip-'+(i+1)+'.mp4'))) continue
      const tip=tutorial(root,i)
      if(!tip) break
      await add('Video',tip.code,tip,new Set())
      created.push(tip.title)
      room--
    }
    return created
  }
  let rendering=false
  async function exclusive(fn) {
    if(rendering) throw Error('Rendering in progress')
    rendering=true
    try {return await fn()} finally {rendering=false}
  }
  const studioBatch=(limit=2)=>exclusive(async()=>{
    const rows=snapshot().items.filter(i=>i.studio)
    const room=Math.min(limit,6-rows.filter(i=>i.status==='Review').length)
    if(room<=0)return []
    const history=rows.map(i=>({...i.studio,
      views:i.posts.reduce((s,p)=>s+(p.visits||0),0),
      wins:i.posts.reduce((s,p)=>s+(p.completions||0),0)}))
    const created=[]
    const ideas=bank(root)
    // Prefer proven series only with enough traffic. Preserve FIFO on ties.
    const weight=id=>{
      const group=history.filter(h=>h.seriesId===id && h.views>0)
      const visits=group.reduce((total,h)=>total+h.views,0)
      return group.length>=3 && visits>=100 ? group.reduce((total,h)=>total+h.wins,0)/visits : 0
    }
    ideas.sort((a,b)=>weight(b.seriesId)-weight(a.seriesId))
    for(const idea of plan(history,room,ideas,selectTopics)){
      const {number}=idea
      const path=resolve(root,'exports','studio',number+'-0','video.mp4')
      const existing=details(path)
      const tip=existing&&existsSync(path)?{title:existing.series+' · '+existing.lines[0],code:path,draft:existing.draft}:await renderStudio(root,number,undefined,0,idea)
      await add('Video',tip.code,tip,new Set())
      created.push(tip.title)
    }
    return created
  })
  const createVideo=({sample,seriesId,lines,headings=[]})=>exclusive(async()=>{
    if(!['ranked','speedrun','tournament'].includes(sample)||![0,1,2,3,4].includes(seriesId)||
       !Array.isArray(lines)||lines.length!==4||lines.some(l=>typeof l!=='string'||l.trim().length<8||l.length>90||/[\r\n]|https?:/i.test(l))||lines[0].length>48)
      throw Error('Use a short hook and four lines of narration.')
    const words=lines.join(' ').trim().split(/\s+/).length
    if(words<32||words>41)throw Error('Use 32 to 41 words across the four lines.')
    const scripts=sql("SELECT code FROM items WHERE kind='Video'").all().map(r=>details(r.code)).filter(Boolean)
    if(scripts.some(m=>m.lines.join(' ').toLowerCase()===lines.join(' ').toLowerCase()))throw Error('That script is already in your library. Change the wording first.')
    const number=5000000+sql('SELECT max(id) AS n FROM items').get().n
    if(!Array.isArray(headings)||headings.length>4||headings.some(h=>typeof h!=='string'||h.length>40||/[\r\n|]/.test(h)))throw Error('Keep each heading within 40 characters.')
    const heads=[lines[0],'Chat reaction','Find the setup','Choose your cut'].map((label,i)=>{
      const words=(headings[i]?.trim()||label).split(/\s+/)
      const split=Math.ceil(words.length/2)
      return [words.slice(0,split).join(' '),words.slice(split).join(' ')].filter(Boolean).join('|')
    })
    const tip=await renderStudio(root,number,undefined,Date.now(),{sample,seriesId,rank:0,number,lines,heads})
    await add('Video',tip.code,tip,new Set())
    return sql('SELECT id FROM items WHERE code=?').get(tip.code).id
  })
  const regenerate=(id,lines,draft,previous)=>exclusive(async()=>{
    const row=sql("SELECT * FROM items WHERE id=? AND kind='Video' AND status='Review'").get(id)
    if(previous&&(!row||row.code!==previous.code||row.draft!==previous.draft))throw Error('Draft changed. Refresh Studio.')
    const meta=row&&details(row.code)
    if(!meta||uploads.rows(id).length||typeof draft!=='string')throw Error('Only untouched studio drafts can be regenerated')
    const tip=await renderStudio(root,meta.number,lines,Date.now(),meta)
    if(!sql("UPDATE items SET code=?,title=?,draft=?,updated=CURRENT_TIMESTAMP WHERE id=? AND status='Review' AND code=? AND draft=?").run(tip.code,meta.series+' · '+lines[0],draft,id,row.code,row.draft).changes)
      throw Error('Draft changed during render. Refresh Growth.')
    return true
  })
  async function daily(offline = false) {
    const notes = new Set()
    const start = new Date().toISOString()
    const run = sql('INSERT INTO runs DEFAULT VALUES').run().lastInsertRowid
    async function attempt(label, fn) {
      try {
        await fn()
      } catch (e) {
        notes.add(label + ' — ' + e.message.split('\n')[0].slice(0, 160))
      }
    }
    const lines = (name) =>
      existsSync(resolve(root, name))
        ? readFileSync(resolve(root, name), 'utf8')
            .split(/\r?\n/)
            .map((s) => s.trim())
            .filter((s) => s && !s.startsWith('#'))
        : []
    for (const url of lines('vods.txt')) await attempt('VOD import', () => queue(url))
    if (!offline) {
      await attempt('Video tutorials',async()=>{
        const created=await studioBatch()
        if(created.length) notes.add('Ready for review — '+created.join(', '))
      })
      if (existsSync(resolve(root, 'counts.key')))
        await attempt('Site traffic', async () => notes.add(await traffic(root)))
      if (process.env.GSC_TOKEN || existsSync(resolve(root,'gsc.json')) || existsSync(resolve(root,'gsc-oauth.json')))
        await attempt('Search Console', async () => notes.add(await seo(root)))
      const slots = 30 - sql("SELECT count(*) AS n FROM jobs WHERE state='pending'").get().n
      if (slots <= 0) notes.add('Twitch discovery paused while queued replays are processed.')
      else if (process.env.TWITCH_CLIENT_ID && process.env.TWITCH_CLIENT_SECRET)
        await attempt('Discovery', async () => {
          const added = []
          await discover(seen, (id, owner, viewers) => {
            if (!queue(id, owner, viewers)) return false
            added.push(owner + ' (' + viewers + ' live viewers)')
            return true
          }, slots)
          notes.add('Twitch discovery · ' + added.length + ' new replays queued' +
            (added.length ? '\n' + added.join('\n') : ''))
        })
      else notes.add('Twitch discovery needs credentials. Manual VOD queue available.')
      await attempt('Community clips', async () => {
        for (const item of await trends()) await add('Social', item.url, item, notes)
      })
      await monitorReddit(notes)

      const feeds = lines('feeds.txt')
      if (!existsSync(resolve(root, 'feeds.txt')))
        feeds.push('https://www.bing.com/news/search?q=twitch+clips&format=rss')
      for (const feed of feeds)
        await attempt('Feed ' + (URL.canParse(feed) ? new URL(feed).hostname : 'invalid'), async () => {
          if (!feed.startsWith('https://')) throw Error('Expected HTTPS')
          const results = await listen(feed)
          for (const item of results.sort((a, b) => b.score - a.score).slice(0, 10))
            await add('Discussion', item.url, item, notes)
          notes.add(new URL(feed).hostname + ' returned ' + results.length + ' matches')
        })
      for (const job of sql(
        "SELECT * FROM jobs WHERE state='pending' ORDER BY rowid LIMIT 30",
      ).all()) {
        await attempt('VOD ' + job.id, async () => {
          try {
            const item = await scan(job.id)
            if (item.times.length && (!job.owner || item.owner === job.owner.toLowerCase()))
              await add(
                'Creator',
                'creator:' + item.owner,
                { ...item, url: 'https://www.twitch.tv/videos/' + job.id },
                notes,
              )
            sql('UPDATE jobs SET owner=?,state=? WHERE id=?').run(
              item.owner,
              item.times.length ? 'done' : 'quiet',
              job.id,
            )
          } catch (error) {
            sql(
              "UPDATE jobs SET attempts=attempts+1,state=CASE WHEN attempts>=2 THEN 'failed' ELSE 'pending' END WHERE id=?",
            ).run(job.id)
            throw error
          }
        })
      }
      await attempt('Creator links',async()=>{
        const {refreshed,failed}=await contacts.sync()
        notes.add('Creator links · '+refreshed+' updated · '+failed+' failed checks')
      })
      if (process.env.PLAUSIBLE_API_KEY)
        await attempt('Analytics', async () => {
          notes.add(
            '7 days · source / event / events / visitors\n' +
              (await metrics()).map((row) => row.join(' / ')).join('\n'),
          )
        })

    }
    for (const name of readdirSync(resolve(root, 'approved')).filter((s) =>
      /\.(mp4|mov|mkv|webm)$/i.test(s),
    )) {
      await attempt(name, async () => {
        for (const post of render(resolve(root, 'approved', name), resolve(root, 'exports')))
          await add(
            'Video',
            post.path,
            { ...post, title: name + ' · ' + post.title, draft: post.draft },
            notes,
          )
      })
    }
    const guides = [
      [
        'How do I find highlights in a long Twitch VOD?',
        'For a replay over five hours, choose a starting point and check one section at a time. Start with the section containing the match or event you remember.',
      ],
      [
        'How do I pick Twitch moments for vertical clips?',
        'Replay ten seconds before the chat reaction. Keep enough setup to explain the payoff, then preview your crop on a phone. Check that the score and any captions are still readable.',
      ],
      [
        'Why does my Twitch replay have no chat spikes?',
        'Check that chat replay is public. If the audience rarely types, watch around your stream markers instead. A quiet chart alone cannot tell you whether a moment was worth saving.',
      ],
      [
        'How can I share Twitch timestamps with my editor?',
        'Copy the timestamp list into your editing notes. Add one line explaining the setup at each link. Save the timestamps separately because checker result links expire after seven days.',
      ],
    ]
    const [title, tip] = guides[Math.floor(Date.now() / 86400000) % guides.length]
    await add(
      'SEO',
      title,
      {
        title,
        draft:
          '# ' +
          title +
          '\n\n' +
          tip +
          '\n\n## Checking the replay\n\nPaste a public Twitch replay into the [free VOD checker](' +
          checker('guide') +
          '). Jump to each peak and check what happened immediately before chat reacted. Skip reactions to raids or unrelated conversations.\n\nKeep the best timestamp and a short description of what viewers should watch for.',
      },
      notes,
    )
    const counts = sql('SELECT kind,status,count(*) AS n FROM items GROUP BY kind,status').all()
    const report = [start, ...counts.map((c) => c.kind + ' · ' + c.status + ' ' + c.n), ...notes].join('\n')
    sql('UPDATE runs SET report=? WHERE id=?').run(report, run)
    writeFileSync(resolve(root, start.slice(0, 10) + '.txt'), report)
    return report
  }
  return { contacts, approvePair, createVideo, undo, latestRun, studioBatch, regenerate, tutorials, preview, uploads, queue, review, schedule, exportPlacement, snapshot, monitorReddit, daily, close: () => db.close() }
}

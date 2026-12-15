import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, realpathSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import { platforms, socialPost, trackedVideo } from './scheduling.mjs'

function digest(root, file, folder) {
  if (!realpathSync(file).startsWith(realpathSync(resolve(root,folder)) + sep)) throw Error('Invalid video path')
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

export function publisher(db, root) {
  const sql = s => db.prepare(s)
  db.exec(`CREATE TABLE IF NOT EXISTS uploads(
    item_id INTEGER, platform TEXT, state TEXT, source TEXT, draft TEXT,
    token TEXT UNIQUE, due TEXT, file TEXT, hash TEXT, note TEXT,
    PRIMARY KEY(item_id,platform))`)
  function atomic(fn) {
    db.exec('BEGIN IMMEDIATE')
    try { const value = fn(); db.exec('COMMIT'); return value }
    catch (e) { db.exec('ROLLBACK'); throw e }
  }
  function review(item, status, draft, authorize) {
    if (item?.kind !== 'Video') return
    if (status !== 'Approved') {
      sql("DELETE FROM uploads WHERE item_id=? AND state='queued'").run(item.id)
      sql("UPDATE uploads SET state='held',note='Approval withdrawn during upload. Check platform.' WHERE item_id=? AND state='uploading'").run(item.id)
      return
    }
    if (!authorize) throw Error('Refresh Growth and approve for all three platforms')
    if (!draft.trim()) throw Error('A caption is required')
    const source = digest(root,item.code,'exports')
    for (const platform of Object.keys(platforms)) {
      const old = sql('SELECT * FROM uploads WHERE item_id=? AND platform=?').get(item.id,platform)
      if (old && old.state !== 'queued') continue
      if (sql('SELECT 1 FROM social_schedule WHERE item_id=? AND platform=? AND scheduled=1').get(item.id,platform)) continue
      sql("INSERT OR REPLACE INTO uploads(item_id,platform,state,source,draft) VALUES(?,?,'queued',?,?)").run(item.id,platform,source,draft)
    }
  }
  const rows = id => sql('SELECT platform,state,note,due FROM uploads WHERE item_id=?').all(id)
  const join = `SELECT u.*,i.code FROM uploads u JOIN items i ON u.item_id=i.id
    WHERE i.status='Approved' AND i.kind='Video' AND u.draft=i.draft`
  function estimate(platform,item,now=Date.now()) {
    const waiting=sql(join+" AND u.platform=? AND u.state='queued' AND u.item_id<?").all(platform,item).length
    const last = sql("SELECT MAX(due) AS due FROM uploads WHERE platform=? AND state IN ('uploading','scheduled','held')").get(platform).due
    const date = new Date(Math.max(now+2*3600000, Date.parse(last || 0)+60000))
    const fmt = new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',hourCycle:'h23',hour:'2-digit'})
    date.setUTCMinutes(0,0,0)
    while (+date <= Date.parse(last || 0) || +date < now+2*3600000 || ![12,18].includes(Number(fmt.format(date)))) date.setUTCHours(date.getUTCHours()+1)
    for(let i=0;i<waiting;i++){
      do {date.setUTCHours(date.getUTCHours()+1)} while(![12,18].includes(Number(fmt.format(date))))
    }
    return date.toISOString()
  }
  function next(platform, now) {
    const row = sql(join+" AND u.platform=? AND u.state='queued' ORDER BY u.item_id LIMIT 1").get(platform)
    if (!row) return
    const date=new Date(estimate(platform,row.item_id,now))
    if (+date > now+36*3600000) return
    return {item:row.item_id,platform,due:date.toISOString()}
  }
  function list() { return Object.keys(platforms).map(p=>next(p,Date.now())).filter(Boolean) }
  function check(token) {
    const row = sql(join+" AND token=? AND state='uploading'").get(token)
    if (!row || !row.file || Date.parse(row.due)<Date.now()+15*60000 ||
        digest(root,row.file,'placements')!==row.hash || digest(root,row.code,'exports')!==row.source)
      throw Error('Stop upload. Approval, time or file changed.')
    return {item:row.item_id,platform:row.platform,due:row.due,file:row.file,token,...socialPost(row,row.platform)}
  }
  function hold(token,note) {
    if (!note || !sql("UPDATE uploads SET state='held',note=? WHERE token=? AND state='uploading'").run(note.slice(0,250),token).changes) throw Error('No active upload')
  }
  async function claim(platform) {
    const token = randomUUID()
    const row = atomic(()=>{
      const job = next(platform,Date.now())
      if (!job) return
      sql("UPDATE uploads SET state='uploading',token=?,due=? WHERE item_id=? AND platform=?").run(token,job.due,job.item,platform)
      return sql(join+' AND token=?').get(token)
    })
    if (!row) return null
    try {
      if (digest(root,row.code,'exports')!==row.source) throw Error('Approved video changed')
      const file = await trackedVideo(root,row,platform,true)
      sql('UPDATE uploads SET file=?,hash=? WHERE token=?').run(file,digest(root,file,'placements'),token)
      return check(token)
    } catch(e) { hold(token,e.message); throw e }
  }
  function done(token,receipt) {
    if (!receipt?.trim()) throw Error('Platform confirmation required')
    atomic(()=>{
      const row = sql("SELECT * FROM uploads WHERE token=? AND state IN ('uploading','held')").get(token)
      if (!row) throw Error('Unknown or completed upload')
      sql("UPDATE uploads SET state='scheduled',note=? WHERE token=?").run(receipt.slice(0,250),token)
      sql('INSERT OR REPLACE INTO social_schedule VALUES(?,?,?,1)').run(row.item_id,row.platform,row.due)
    })
  }
  function pending() {
    return sql("SELECT item_id,platform,state,token,due,note FROM uploads WHERE state IN ('held','uploading')").all()
  }
  function retry(token) {
    atomic(()=>{
      const row=sql(join+" AND token=? AND state='held'").get(token)
      if (!row || digest(root,row.code,'exports')!==row.source) throw Error('No matching approved held upload')
      sql("UPDATE uploads SET state='queued',token=NULL,note=NULL,due=NULL,file=NULL,hash=NULL WHERE token=?").run(token)
    })
  }
  return {atomic,review,rows,estimate,list,claim,check,hold,done,pending,retry}
}

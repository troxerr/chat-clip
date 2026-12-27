import twitch from '../lib/twitch-vod.js'

const priority=['TikTok','X','Instagram','Bluesky','Threads','Facebook','Telegram','Email']
const emailPattern=/^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,24}$/i
const reserved=/^(intent|explore|share|sharer|support|home|settings|messages|login|accounts|signup|search|discover|reels?|stories|p|tv|groups|watch|help|hashtag|about|i|post|direct|oauth|download|privacy|posts|status|notifications|compose|ads|videos|pages|web|marketplace|addstickers|joinchat)$/i

function profile(raw){
  if(typeof raw!=='string')return
  const value=raw.trim()
  if(/^mailto:/i.test(value)){
    const address=value.slice(7).split('?')[0]
    if(emailPattern.test(address))return {name:'Email',url:'mailto:'+address,handle:address}
    return
  }
  let u
  try{u=new URL(/^https?:\/\//i.test(value)?value:'https://'+value)}catch{return}
  if(u.username||u.password||u.port||/[\\\s]/.test(value))return
  const host=u.hostname.replace(/^(www|m|mobile)\./,'')
  const handle=u.pathname.replace(/^\//,'').replace(/\/$/,'')
  if(reserved.test(handle.replace(/^@/,'')))return
  const make=(name,domain)=>({name,url:'https://'+domain+'/'+handle,handle:'@'+handle.replace(/^(@|profile\/)/,'')})
  if(host==='tiktok.com'&&/^@[a-z0-9_.]{1,24}$/i.test(handle))return make('TikTok','www.tiktok.com')
  if(['twitter.com','x.com'].includes(host)&&/^[a-z0-9_]{1,15}$/i.test(handle))return make('X','x.com')
  if(host==='instagram.com'&&/^[a-z0-9_.]{1,30}$/i.test(handle))return make('Instagram','www.instagram.com')
  if(host==='bsky.app'&&/^profile\/[a-z0-9.-]+\.[a-z]{2,}$/i.test(handle))return make('Bluesky',host)
  if(['threads.com','threads.net'].includes(host)&&/^@[a-z0-9_.]{1,30}$/i.test(handle))return make('Threads','www.threads.com')
  if(host==='facebook.com'&&/^[a-z0-9.]{3,60}$/i.test(handle))return make('Facebook','www.facebook.com')
  if(host==='t.me'&&/^[a-z0-9_]{5,32}$/i.test(handle))return make('Telegram',host)
}

export function extractContacts(user){
  const found=new Map()
  const add=raw=>{
    const p=profile(raw)
    if(p&&!found.has(p.url.toLowerCase()))found.set(p.url.toLowerCase(),p)
  }
  for(const social of user.channel?.socialMedias||[])add(social.url)
  for(const panel of user.panels||[]){
    add(panel.linkURL)
    const body=panel.description||''
    for(const match of body.matchAll(/\[(?:my |follow me on )?(?:twitter|x|instagram|insta|ig|tik ?tok|bluesky|threads|telegram|facebook|contact|email)\]\(([^)]+)\)/gi))add(match[1])
    if(/business|contact|inquir|email|e-mail|booking|partnershi|sponsor|collab|enquir/i.test((panel.title||'')+' '+body)){
      for(const line of body.split(/\r?\n/)){
        if(/personal|private|do not (?:email|contact)/i.test(line))continue
        for(const m of line.matchAll(/[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,24}\b/gi))add('mailto:'+m[0])
      }
    }
  }
  return [...found.values()].sort((a,b)=>priority.indexOf(a.name)-priority.indexOf(b.name))
}

export function contactStore(db,request=fetch){
  db.exec(`CREATE TABLE IF NOT EXISTS creator_links(
    item INTEGER PRIMARY KEY, links TEXT NOT NULL, checked INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS closed_links(item INTEGER,url TEXT,PRIMARY KEY(item,url))`)
  db.exec('CREATE TABLE IF NOT EXISTS dm_checks(item INTEGER,url TEXT,signal TEXT,checked INTEGER,PRIMARY KEY(item,url))')
  const signals=db.prepare('SELECT url,signal,checked FROM dm_checks WHERE item=?')
  const forget=db.prepare('DELETE FROM dm_checks WHERE item=? AND url=?')
  const ttl={composer:48,request:48,button:24,restricted:48,unavailable:48,unknown:12,login:12}
  function observe(id,url,signal){
    if(!Number.isSafeInteger(id)||!Object.hasOwn(ttl,signal)||typeof signal!=='string'||
      !db.prepare("SELECT 1 FROM items WHERE id=? AND kind='Creator' AND status='Review'").get(id)||
      !get(id).contacts.some(p=>p.url===url&&!p.manualClosed&&p.name!=='Email'))
      throw Error('Invalid or outdated DM check')
    db.prepare('INSERT OR REPLACE INTO dm_checks VALUES(?,?,?,?)').run(id,url,signal,Date.now())
  }
  const read=db.prepare('SELECT * FROM creator_links WHERE item=?')
  const closed=db.prepare('SELECT url FROM closed_links WHERE item=?')
  function get(id){
    const row=read.get(id)
    const hidden=new Set(closed.all(id).map(r=>r.url))
    const checks=new Map(signals.all(id).map(c=>[c.url,c]))
    const contacts=(row?JSON.parse(row.links):[]).map(p=>{
      const check=checks.get(p.url)
      const signal=check&&Date.now()-check.checked<ttl[check.signal]*3600000?check.signal:null
      const manualClosed=hidden.has(p.url)
      return {...p,manualClosed,signal,checkedAt:signal?check.checked:null,
        closed:manualClosed||signal==='restricted'||signal==='unavailable'}
    })
    // Keep the creator's original priority within each evidence level.
    const rank=p=>p.closed?4:['composer','request'].includes(p.signal)?0:p.signal==='button'?1:
      p.name==='Email'?3:p.signal==='unknown'?4:p.signal==='login'?5:2
    const best=contacts.filter(p=>!p.closed).sort((a,b)=>rank(a)-rank(b))[0]
    if(best)best.preferred=true
    return {contacts,contactsChecked:row?.checked||null}
  }
  function toggle(id,url,blocked){
    if(typeof blocked!=='boolean'||!get(id).contacts.some(p=>p.url===url))throw Error('Contact changed. Refresh Pulse.')
    db.prepare(blocked?'INSERT OR IGNORE INTO closed_links VALUES(?,?)':'DELETE FROM closed_links WHERE item=? AND url=?').run(id,url)
    if(!blocked)forget.run(id,url)
    return get(id)
  }
  async function sync(force=false){
    let refreshed=0,failed=0
    const rows=db.prepare(`SELECT id,code FROM items LEFT JOIN creator_links ON item=id
      WHERE kind='Creator' AND status='Review' AND (checked IS NULL OR checked<?)
      ORDER BY checked ASC,id DESC LIMIT 60`).all(force?Date.now()+1:Date.now()-7*86400000)
    for(const row of rows){
      const login=row.code.match(/^creator:([a-z0-9_]{1,25})$/i)?.[1]
      if(!login)continue
      try{
        const response=await request(twitch.GQL_URL,{method:'POST',signal:AbortSignal.timeout(8000),
          headers:{'Client-ID':twitch.PUBLIC_CLIENT_ID,'Content-Type':'application/json'},
          body:JSON.stringify({query:'query CreatorLinks($login:String!){user(login:$login){login channel{socialMedias{url}} panels{... on DefaultPanel {title linkURL description}}}}',variables:{login}})})
        if(response.status===429){failed++;break}
        if(!response.ok)throw Error('Lookup failed')
        const {data,errors}=await response.json()
        if(errors?.length||data?.user?.login?.toLowerCase()!==login.toLowerCase())throw Error('Unverified profile')
        const links=extractContacts(data.user)
        db.prepare('INSERT OR REPLACE INTO creator_links VALUES(?,?,?)').run(row.id,JSON.stringify(links),Date.now())
        refreshed++
      }catch{if(++failed>=3)break}
    }
    return {refreshed,failed}
  }
  return {get,toggle,sync,observe}
}

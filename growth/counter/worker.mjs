const events = new Set(['submitted_result','qualified','activation','page','checker','scan','complete','cached','failed','timestamp','copy','share','chart_download','download','checkout'])
const sources = new Set(['direct','internal','google','bing','reddit','whop','email','creator','community','youtube','instagram','tiktok','discord','twitch','x','share','guide','other'])

export class Counter {
  constructor(ctx) {
    this.sql = ctx.storage.sql
    this.sql.exec('CREATE TABLE IF NOT EXISTS counts(day TEXT, source TEXT, event TEXT, n INTEGER, PRIMARY KEY(day,source,event))')
  }
  async fetch(req) {
    const day = new Date().toISOString().slice(0,10)
    this.sql.exec("DELETE FROM counts WHERE day < date(?, '-29 days')",day)
    if (req.method === 'GET') {
      return Response.json({day, rows:this.sql.exec('SELECT * FROM counts ORDER BY day,source,event').toArray()},
        {headers:{'cache-control':'no-store'}})
    }
    const {source,event} = await req.json()
    this.sql.exec('INSERT INTO counts VALUES(?,?,?,1) ON CONFLICT(day,source,event) DO UPDATE SET n=n+1',day,source,event)
    return new Response(null,{status:204})
  }
}
export default {
  async fetch(req,env) {
    const path = new URL(req.url).pathname
    const counter = name => env.COUNTS.get(env.COUNTS.idFromName(name))
    if (path === '/report' || path === '/test') {
      if (!env.REPORT_KEY || req.headers.get('Authorization') !== 'Bearer '+env.REPORT_KEY)
        return new Response(null,{status:401})
      if (req.method === 'GET') return counter(path === '/report' ? 'production':'test').fetch('https://internal/')
      if (path !== '/test') return new Response(null,{status:405})
    } else if (path !== '/count' || !['https://clipspike.com','https://www.clipspike.com'].includes(req.headers.get('Origin'))) {
      return new Response(null,{status:403})
    }
    if (req.method !== 'POST' || !req.headers.get('Content-Type')?.startsWith('text/plain') ||
        Number(req.headers.get('Content-Length') ?? Infinity)>100) return new Response(null,{status:400})
    const [source,event,...rest] = (await req.text()).split('|')
    const post = /^(youtube:y|tiktok:t|instagram:i)[a-f0-9]{10}$/.test(source)
    if ((!sources.has(source) && !post) || !events.has(event) || rest.length) return new Response(null,{status:400})
    return counter(path === '/test' ? 'test':'production').fetch('https://internal/',{
      method:'POST',body:JSON.stringify({source,event})
    })
  }
}

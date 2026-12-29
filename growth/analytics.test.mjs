import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { socialPost } from './scheduling.mjs'

for (const [utm, category] of [['creator', 'creator'], ['clipspike_share', 'share'], ['clipspike_chart', 'share'], ['email', 'email'], ['EMAIL', 'email'], ['email.example.com', 'other'], ['myemail', 'other']]) {
test('only consenting pages send one anonymous count per stage for '+utm, async () => {
  const sent = []
  let analytics = false
  const window = {}
  const page = {
    window, URL, URLSearchParams,
    document: {addEventListener(){}, querySelector(){return null}},
    localStorage: {getItem: () => JSON.stringify({v:1,analytics})},
    location: {hostname:'clipspike.com',pathname:'/vod-checker/',search:'?v=123&utm_source='+utm},
    fetch: async (url,opts) => { if(opts) sent.push(opts); return {ok:false} }
  }
  vm.runInNewContext(readFileSync('site/analytics.js','utf8'),page)
  window.clipSpikeTrack('vod_scan_click')
  assert.equal(sent.length,0)
  analytics=true
  window.clipSpikeTrack('vod_scan_click')
  window.clipSpikeTrack('vod_scan_click')
  window.clipSpikeTrack('vod_scan_complete',{source:'cached'})
  window.clipSpikeTrack('vod_scan_complete',{source:'live'})
  window.clipSpikeTrack('vod_copy_timestamps_click',{source:'sample'})
  window.clipSpikeTrack('vod_result_link_copied',{source:'scan'})
  window.clipSpikeTrack('vod_chart_download')
  analytics=false
  window.clipSpikeTrack('windows_download')
  assert.deepEqual(sent.map(x=>x.body),['checker','scan','cached','complete','share','chart_download'].map(event=>category+'|'+event))
  assert.ok(sent.every(x=>x.credentials==='omit' && x.referrerPolicy==='no-referrer'))
})

}

import {formatTraffic} from './traffic.mjs'
test('report separates cached views, live completions and prior weeks',()=>{
  const row=(day,event,n)=>({day,source:'creator',event,n})
  const report=formatTraffic({day:'2027-01-03',rows:[
    row('2027-01-02','checker',4),row('2027-01-02','complete',1),row('2027-01-02','cached',2),
    row('2026-12-26','page',10),row('2027-01-03','page',20),{...row('2027-01-03','checker',1),source:'share'},row('2027-01-03','chart_download',2)
  ]})
  assert.match(report,/Yesterday\n4 views.*1 live completions \(25.0%.*2 cached/)
  assert.match(report,/Prior 7 full days\n10 views/)
  assert.match(report,/Today so far\n21 views/)
  assert.match(report,/Share referrals · last 7 days plus today\n1 views/)
  assert.match(report,/2 chart downloads/)
  assert.doesNotMatch(report,/NaN|Infinity/)
})

test('generated video links carry a distinct placement to the consented counter and report',()=>{
  const item={code:'/example.mp4',draft:'https://clipspike.com/vod-checker/?utm_source=youtube'}
  const post=socialPost(item,'youtube')
  assert.notEqual(post.code,socialPost(item,'tiktok').code)
  assert.match(post.caption,new RegExp(post.code+'$'))
  const landing=new URL(post.link)
  const markup=readFileSync('site/go/index.html','utf8')
  let target
  vm.runInNewContext(markup.split('<script>')[1].split('</script>')[0],{
    URL,URLSearchParams,location:{origin:landing.origin,hash:landing.hash,replace:value=>{target=value}}
  })
  const calls=[]
  const window={}
  vm.runInNewContext(readFileSync('site/analytics.js','utf8'),{
    URL,URLSearchParams,window,location:target,document:{addEventListener(){},querySelector(){return null}},
    localStorage:{getItem:()=>JSON.stringify({v:1,analytics:true})},
    fetch:async (url,opts)=>{if(opts)calls.push(opts.body);return {ok:false}}
  })
  window.clipSpikeTrack('vod_scan_click')
  assert.deepEqual(calls,['checker','scan'].map(event=>'youtube:'+post.code+'|'+event))
  assert.match(formatTraffic({day:'2026-12-14',rows:[{day:'2026-12-14',source:'youtube:'+post.code,event:'checker',n:1}]}),
    new RegExp('youtube:'+post.code+' · 1 views'))
})

test('first 100 deduplicates returning browsers and respects consent and QA', () => {
  const storage = new Map()
  const counts = []
  function visit(search = '') {
    const window = {}
    vm.runInNewContext(readFileSync('site/analytics.js','utf8'), {
      window, URLSearchParams, document:{addEventListener(){},querySelector(){return null}},
      location:{hostname:'clipspike.com',pathname:'/vod-checker/',search},
      localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
      fetch:async (_,opts)=>{ if(opts) counts.push(opts.body); return {ok:false} }
    })
    return window
  }
  assert.equal(visit().clipSpikeScanFinished(),undefined)
  storage.set('clipspike:consent','{"v":1,"analytics":true}')
  assert.equal(visit('?qa=1').clipSpikeScanFinished(),undefined)
  visit().clipSpikeTrack('vod_timestamp_opened',{source:'cached'})
  const open = visit().clipSpikeScanFinished()
  assert.ok(!counts.includes('direct|activation'))
  open()
  open()
  visit().clipSpikeScanFinished()()
  assert.equal(counts.filter(x=>x==='direct|activation').length,1)
  assert.equal(counts.filter(x=>x==='direct|qualified').length,2)
  storage.set('clipspike:first-open:v1',String(Date.now()-31*86400000))
  const revoked = visit().clipSpikeScanFinished()
  storage.delete('clipspike:consent')
  revoked()
  assert.equal(counts.filter(x=>x==='direct|activation').length,1)
  storage.set('clipspike:consent','{"v":1,"analytics":true}')
  visit().clipSpikeScanFinished()()
  assert.equal(counts.filter(x=>x==='direct|activation').length,2)
})

import worker from './counter/worker.mjs'
test('counter accepts anonymous activation stages for approved sources only', async () => {
  const calls=[]
  const env={COUNTS:{idFromName:x=>x,get:()=>({fetch:async (_,opts)=>{
    calls.push(JSON.parse(opts.body))
    return new Response(null,{status:204})
  }})}}
  async function send(body){
    const req=new Request('https://example.test/count',{method:'POST',body,
      headers:{Origin:'https://clipspike.com','Content-Length':String(body.length)}})
    return (await worker.fetch(req,env)).status
  }
  for(const stage of ['activation','qualified','submitted_result'])
    assert.equal(await send('whop|'+stage),204)
  assert.equal(await send('email|activation'),204)
  assert.equal(await send('email.example.com|activation'),400)
  assert.equal(await send('whop|activation|id'),400)
  assert.equal(await send('unknown-user|activation'),400)
  assert.equal(calls.length,4)
})

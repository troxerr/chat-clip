import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { socialPost } from './scheduling.mjs'

for (const [utm, category] of [['creator', 'creator'], ['clipspike_share', 'share'], ['clipspike_chart', 'share']]) {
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

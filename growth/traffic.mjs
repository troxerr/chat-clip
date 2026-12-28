import {readFileSync, writeFileSync, renameSync, mkdirSync} from 'node:fs'
import {resolve} from 'node:path'

function summary(rows) {
  const n = (event) => rows.filter(r=>r.event===event).reduce((sum,r)=>sum+r.n,0)
  const views = n('page') + n('checker')
  const rate = (count,total) => total ? (100*count/total).toFixed(1)+'%' : '—'
  return [
    views+' views',n('checker')+' checker views',n('scan')+' scan clicks',
    n('complete')+' live completions ('+rate(n('complete'),n('checker'))+' of checker views)',
    n('cached')+' cached opens',n('failed')+' errors',n('timestamp')+' timestamp opens',
    n('copy')+' timestamp copies',n('share')+' result link copies',n('chart_download')+' chart downloads',
    n('download')+' download clicks ('+rate(n('download'),views)+' of views)',
    n('submitted_result')+' pages with completed submissions',n('qualified')+' pages with qualifying opens',
    n('activation')+' first browser activations',
    n('checkout')+' checkout clicks'
  ].join(' · ')
}

export function formatTraffic({day,rows}) {
  const ago = n => new Date(Date.parse(day)-n*86400000).toISOString().slice(0,10)
  const range = (start,end) => rows.filter(r=>r.day>=ago(start) && r.day<=ago(end))
  const launch='2026-12-14'
  function period(start,end) {
    if (ago(end)<launch) return 'Unavailable before launch'
    return (ago(start)<=launch ? 'Partial coverage · ' : '') + summary(range(start,end))
  }
  const report = [
    'ClipSpike.com · consented page loads · UTC through '+day,
    'Counting since 2026-12-14 UTC. Earlier dates unavailable. Each stage counts once per page load.',
    'First 100 · last 30 UTC days · estimated browsers: '+range(29,0).filter(r=>r.event==='activation').reduce((total,r)=>total+r.n,0),
    'Today so far\n'+summary(range(0,0)),
    'Yesterday\n'+period(1,1),
    'Last 7 full days\n'+period(7,1),
    'Prior 7 full days\n'+period(14,8),
    'Share referrals · last 7 days plus today\n'+summary(range(7,0).filter(row=>row.source==='share')),
    'Sources · last 7 days plus today'
  ]
  const current = range(7,0)
  for(const source of new Set(current.map(r=>r.source.split(':')[0]))) {
    report.push(source+' · '+summary(current.filter(r=>r.source.split(':')[0]===source)))
  }
  const postSources = [...new Set(current.map(r=>r.source).filter(source=>source.includes(':')))]
  if (postSources.length) {
    report.push('Video posts · last 7 days plus today')
    for (const source of postSources) report.push(source+' · '+summary(current.filter(row=>row.source===source)))
  }
  if(!current.length) report.push('No events recorded for this period yet.')
  report.push('Source is per page. Clicks do not verify installs or purchases.')
  return report.join('\n')
}

export async function traffic(root) {
  const token=readFileSync(resolve(root,'counts.key'),'utf8').trim()
  const result=await fetch('https://clipspike-counts.austintaylor0216.workers.dev/report',{
    headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(20000)
  })
  if(!result.ok) throw Error('Counter HTTP '+result.status)
  const data=await result.json()
  if(!/^\d{4}-\d{2}-\d{2}$/.test(data.day)||!Array.isArray(data.rows)) throw Error('Invalid counter response')
  const report=formatTraffic(data)
  const folder=resolve(root,'traffic')
  mkdirSync(folder,{recursive:true,mode:0o700})
  const file=resolve(folder,data.day+'.json')
  writeFileSync(file,JSON.stringify(data,null,2))
  const latest = resolve(folder,'latest-'+process.pid+'.tmp')
  writeFileSync(latest,JSON.stringify(data))
  renameSync(latest,resolve(folder,'latest.json'))
  const tmp=resolve(root,'traffic-'+process.pid+'.tmp')
  writeFileSync(tmp,new Date().toISOString()+'\n'+report)
  renameSync(tmp,resolve(root,'traffic.txt'))
  return report
}

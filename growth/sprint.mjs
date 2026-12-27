const hour=3600000
const sum=(rows,key)=>rows.reduce((n,p)=>n+(p[key]??0),0)
const mean=values=>values.length?sum(values.map(n=>({n})),'n')/values.length:null
const hook=r=>r.studio?.lines[0] || r.draft?.match(/youtube — (.*?[?.!])(?: |$)/)?.[1] || r.title
export function checkpoints(p,history){
  const due=Date.parse(p.due)
  return [24,72,168].map(h=>history.find(x=>{
    const age=(Date.parse(x.observedAt)-due)/hour
    return age>=h && age<h+24 && x.views!=null
  })??null)
}
export function results(items,now=Date.now()){
  return items.flatMap(r=>{
    const posts=(r.posts||[]).filter(p=>p.scheduled && Date.parse(p.due)<=now)
    const metrics=posts.map(p=>p.insights||{}).filter(m=>m.views!=null)
    if(!metrics.length&&!posts.some(p=>p.visits||p.completions))return []
    const views=metrics.length?sum(metrics,'views'):null
    const watch=mean(metrics.map(m=>m.watchSeconds).filter(Number.isFinite))
    const retention=mean(metrics.map(m=>m.retention3sPercent??m.completionPercent).filter(Number.isFinite))
    const reactions=metrics.filter(m=>m.views>0 && ['likes','comments','shares','saves'].some(k=>m[k]!=null))
    const engagement=mean(reactions.map(m=>100*['likes','comments','shares','saves'].reduce((n,k)=>n+(m[k]??0),0)/m.views))
    return [{id:r.id,seriesId:r.studio?.seriesId,hook:hook(r),views,watch,retention,engagement,
      visits:posts.some(p=>p.visits!=null)?sum(posts,'visits'):null,
      completions:posts.some(p=>p.completions!=null)?sum(posts,'completions'):null}]
  }).sort((a,b)=>['completions','visits','retention','watch','engagement','views'].reduce((d,k)=>d||((b[k]??-1)-(a[k]??-1)),0))
}
export function shortlist(items,today){
  const eligible=items.filter(r=>r.kind==='Creator'&&r.status==='Review'&&!r.title.includes('(partial scan)')&&
    new Set(r.draft.match(/https:\/\/www\.twitch\.tv\/videos\/\d+\?t=\d+s/g)).size>=3)
  // Rotate the previous backlog while putting newly discovered creators first.
  const seed=Date.parse(today)/86400000
  const reach=r=>r.contacts?.some(p=>!p.closed&&['composer','request'].includes(p.signal))?3:
    r.contacts?.some(p=>!p.closed&&!['login','unknown'].includes(p.signal))?2:
    r.contacts?.some(p=>!p.closed)?1:0
  const rank=r=>reach(r)*1e7+(r.created?.startsWith(today)?1e6:0)+r.score+15*Math.sin((r.id+seed)*17)
  return eligible.sort((a,b)=>rank(b)-rank(a)).slice(0,5).map(r=>r.id)
}
// Keep the two daily previews visually distinct, even after an inventory refresh.
function treatment(r){
  const m=r.studio
  if(!m)return r.footage?'gameplay':'legacy'
  if(m.visualVersion>=3){
    if(m.sample==='tournament'&&m.panels?.slice(1).join(',')==='0,1,2')return 'vote'
    if(m.sample==='ranked'&&/\bscore\b/i.test(m.lines.join(' ')))return 'arcade'
    if(m.seriesId===2||m.sample==='ranked'&&m.seriesId===1)return 'chat'
  }
  return m.sample
}
export function recommendations(items,ranked){
  const published=items.filter(r=>r.posts?.some(p=>p.scheduled))
  const pool=items.filter(r=>r.kind==='Video'&&r.status==='Review'&&!r.posts.some(p=>p.state))
  const mode=r=>r.studio?.seriesId===4?'demo':r.studio?'challenge':r.footage?'highlight':'other'
  const picks=[]
  if(published.length<=2&&pool.every(r=>!r.footage)){
    // Before enough posts have shipped, pair recent edits from distinct samples and series.
    const variety=r=>['vote','arcade'].includes(treatment(r))&&!published.some(x=>treatment(x)===treatment(r))?1:0
    const ready=pool.filter(r=>r.studio?.revision&&!r.studio.tips?.length)
      .sort((a,b)=>variety(b)-variety(a)||b.studio.revision-a.studio.revision)
    const first=ready[0]
    const second=ready.find(r=>r.studio.sample!==first.studio.sample&&r.studio.seriesId!==first.studio.seriesId)
    for(const r of [first,second].filter(Boolean))picks.push(...pool.splice(pool.indexOf(r),1))
  }
  const past=published.sort((a,b)=>b.updated.localeCompare(a.updated)).slice(0,8)
  const target={challenge:.5,highlight:.3,demo:.2,other:0}
  if(!pool.some(r=>r.footage)){target.challenge+=target.highlight;target.highlight=0}
  const score=r=>{
    const group=mode(r)
    const recent=[...past,...picks]
    const performance=ranked.filter(x=>x.seriesId!=null&&x.seriesId===r.studio?.seriesId)
    const evidence=performance.length>=3&&sum(performance,'visits')>=20
    const bonus=evidence?(sum(performance,'completions')?1:-1):0
    const opening=hook(r).toLowerCase().split(/\s+/).slice(0,4).join(' ')
    const repeated=recent.some(x=>hook(x).toLowerCase().startsWith(opening))
    return -(picks.some(x=>treatment(x)===treatment(r))?2:0)+(target[group]*(recent.length+1)-recent.filter(x=>mode(x)===group).length)+bonus-
      (repeated?4:0)-(picks.some(x=>x.studio&&x.studio.seriesId===r.studio?.seriesId)?1:0)-(r.studio?.tips?.length?2:0)-(group==='other'?5:0)
  }
  while(picks.length<2&&pool.length){
    pool.sort((a,b)=>score(b)-score(a)||a.id-b.id)
    picks.push(pool.shift())
  }
  return picks.map(r=>r.id)
}

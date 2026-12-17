import {readFileSync,existsSync,writeFileSync,renameSync,mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {samples} from '../site/vod-checker/samples.js'

const file=root=>resolve(root,'ideas.json')
export const bank=root=>existsSync(file(root))?JSON.parse(readFileSync(file(root))):[]
const key=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'')
export function submit(root,batch,previous=[]){
  const all=bank(root)
  const seen=[...previous,...all]
  if(!Array.isArray(batch)||!batch.length||batch.length>2)throw Error('Supply one or two ideas')
  for(const {sample,rank,seriesId,lines,heads} of batch){
    if(!Object.hasOwn(samples,sample)||![0,1,2].includes(rank)||![0,1,2,3,4].includes(seriesId))throw Error('Unknown scene')
    if(!Array.isArray(lines)||lines.length!==4||lines.some(x=>typeof x!=='string'||x.trim().length<8||x.length>90||x.trim().split(/\s+/).length>12||/^\s*-|\[\[|[\r\n]|https?:/i.test(x))||lines[0].length>48)throw Error('Invalid script')
    const words=lines.join(' ').trim().split(/\s+/).length
    if(words<32||words>41)throw Error('Keep narration between 32 and 41 words')
    if(!Array.isArray(heads)||heads.length!==4||heads.some(h=>typeof h!=='string'||!/^([^|\n]{1,16})\|([^|\n]{1,16})$/.test(h)))throw Error('Invalid scene titles')
    if(seen.some(s=>key(s.lines[0])===key(lines[0])||key(s.lines.slice(1).join(' '))===key(lines.slice(1).join(' '))))throw Error('Repeated hook or script')
    const idea={number:1000000+all.length,sample,rank,seriesId,lines,heads}
    all.push(idea)
    seen.push(idea)
  }
  mkdirSync(root,{recursive:true})
  const tmp=file(root)+'.'+process.pid
  writeFileSync(tmp,JSON.stringify(all,null,2),{mode:0o600})
  renameSync(tmp,file(root))
  return all.slice(-batch.length)
}

// Offline editing exercises rotate through nine sample peaks and different cut lengths.
export function exercise(i){
  const sample=['ranked','speedrun','tournament'][i%3],rank=Math.floor(i/3)%3
  const seconds=samples[sample].spikes[rank].seconds
  const lead=5+((Math.floor(i/9)+i%3*3)%11)
  const time=n=>Math.floor(n/60)+':'+String(n%60).padStart(2,'0')
  const [hook,tip,end]=[
    ['Can you cut this clip without sound?','Mute the replay and watch for the first visible change.','Does it still make sense without the commentary?'],
    ['Would you keep the reaction or the setup?','Make two cuts and give one a longer ending.','Keep the version where the reaction feels earned.'],
    ['Where would you freeze the frame?','Pause just before the action and hide the outcome.','Ask viewers to predict what happens before you press play.'],
    ['Does your clip open with dead air?','Listen for the first word that explains the stakes.','Trim the silence and keep that whole sentence.'],
    ['Will this Twitch moment fit a phone screen?','Preview a vertical crop and watch the edges closely.','Zoom out if the action disappears behind your captions.']
  ][i%5]
  return {number:10000000+i,sample,rank,seriesId:i%5,
    lines:[hook,'In this '+sample+' sample, rewind '+lead+' seconds from the spike.',tip,end],
    heads:[['Try it|on mute','Setup or|reaction?','Pause before|the reveal','Trim the|silence','Check your|phone crop'][i%5],'Chat peak|'+time(seconds),'Preview from|'+time(seconds-lead),['Watch without|sound','Compare|both cuts','Guess what|happens next','Keep the|first word','Check the|edges'][i%5]]}
}
export function plan(history,limit,ideas,select){
  const used=new Set(history.map(h=>h.number))
  const next=ideas.filter(x=>!used.has(x.number)).slice(0,limit)
  for(const number of select(history,limit-next.length))next.push({number})
  let i=Math.max(-1,...history.filter(h=>h.number>=10000000).map(h=>h.number-10000000))+1
  while(next.length<limit)next.push(exercise(i++))
  return next
}
if(process.argv[1]===fileURLToPath(import.meta.url))main()
async function main(){
  const {results}=await import('./sprint.mjs')
  const root=fileURLToPath(new URL('./data/',import.meta.url))
  const {concept,count}=await import('./studio.mjs')
  const prior=Array.from({length:count},(_,i)=>concept(i))
  if(process.argv[2]==='add')console.log(submit(root,JSON.parse(readFileSync(0,'utf8')),prior))
  else {
    const {engine}=await import('./engine.mjs')
    const store=engine(root)
    const items=store.snapshot().items
    const history=items.filter(x=>x.studio)
    store.close()
    const ideas=bank(root)
    console.log(JSON.stringify({pending:ideas.filter(a=>!history.some(x=>x.studio.number===a.number)).length,
      performance:results(items).slice(0,5),
      samples:Object.fromEntries(Object.entries(samples).map(([k,v])=>[k,v.spikes])),
      recent:[...prior,...ideas].slice(-30).map(x=>x.lines[0]),rules:'Target 50% challenges, 30% rights-cleared footage and 20% demos. Replace unavailable footage with challenges. Vary the strongest measured hook with a different scenario. Avoid generic introductions and repeated opening phrases. Treat small samples as experiments. Prioritize completions, avoid copying, and close with a specific next step. add accepts a JSON array of 1-2 objects {sample,rank (0-2),seriesId (0 discovery,1 tips,2 detective,3 comparison,4 tutorial),lines,heads}. Four spoken lines 8-90 characters each, max 12 words each, 32-41 words total, opening <=48 characters. Four heads each two short parts separated by |, max 16 characters per part. Panels show chart, selected peak, chart, selected peak.'}))
  }
}

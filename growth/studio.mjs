import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {existsSync,readFileSync,writeFileSync,mkdirSync,mkdtempSync,renameSync,rmSync} from 'node:fs'
import captions from '../lib/captions.js'
import {capture} from './capture.mjs'
import {checker} from './sources.mjs'
import {samples} from '../site/vod-checker/samples.js'
const run=promisify(execFile)
const series=['Finding Hidden Clips','Streamer Hacks','Chat Detective','Before vs. After','ClipSpike Tutorials']
const weights=[35,25,20,10,10]
const topics=[
 [2,'speedrun',0,'Can you guess what made chat explode?','What made|chat explode?','One big peak|at 54:20','Look for|repeated words','Check the|finish line','This speedrun sample has a huge spike at fifty four twenty.','Chat says world record. That’s a clue, not proof.','Replay the finish before you call it a record.',['plot','plot',0,0]],
 [0,'ranked',0,'Stop scrubbing through hours of Twitch footage.','Lost a clip|in a long VOD?','Start with|your VOD link','Follow the|tallest peak','Rewind|ten seconds','Paste a public Twitch replay into ClipSpike and find chat spikes.','In this sample, chat peaks at forty minutes and forty seconds.','Try starting at forty thirty, just before chat reacts.',['plot','input','plot',0]],
 [1,'tournament',1,'Your Twitch clips might be starting too late.','Did you miss|the setup?','Chat reacts|at 34:00','Start here|33:50','Listen for a|clean opening','Look at the second spike. Chat says clutch at thirty four minutes.','Rewind ten seconds. Now you have room for the setup.','Play it back and trim to the start of the sentence.',[1,1,'plot',1]],
 [1,'ranked',1,'Your chat is already helping you edit.','Let chat|help you edit','Skip the|obvious peak','Clue number 2|CLUTCH','Compare both|moments','Try checking the second busiest moment in this ranked match sample.','See the word clutch? Watch what happened around fifteen forty.','Compare that play with the top spike before you choose.',['plot',0,1,'plot']],
 [3,'speedrun',1,'Watch what ten seconds of context changes.','Same reaction.|Two openings.','BEFORE|28:20','AFTER|28:10','Keep the|setup','Start at twenty eight twenty and chat is already saying save.','Start at twenty eight ten and you get ten extra seconds.','Listen to both openings. Which one explains the reaction?',['plot',1,1,'plot']],
 [4,'tournament',0,'Which of these three moments would you clip?','Three peaks.|Pick one.','01   /   49:40|Champions','02   /   34:00|Clutch','03   /   19:00|Overtime','First, the crowd celebrates the champions at forty nine forty.','Second, people are calling out a clutch play at thirty four minutes.','Third, overtime at nineteen minutes. Which would you replay?',['plot',0,1,2]]
]
const stamp=s=>Math.floor(s/60)+':'+String(s%60).padStart(2,'0')
for(const [name,sample] of Object.entries(samples))for(const [rank,peak] of sample.spikes.entries()){
  const time=stamp(peak.seconds),word=peak.keywords[0],before=stamp(peak.seconds-10)
  const tag=sample.title.toLowerCase()
  topics.push([0,name,rank,'Where would you start the '+tag+' clip at '+time+'?',sample.title+'|Find the setup','Peak #'+(rank+1)+'|'+time,'Reaction|'+word,'Start here|'+before,
    'In this '+tag+' example, look at chat spike number '+(rank+1)+'.',
    'The first clue is '+word+'. Read the other reactions too.',
    'Try the earlier time on screen, ten seconds before the peak.',['plot',rank,rank,'plot']])
  topics.push([rank===2?2:1,name,rank,'What does '+peak.messagesPerMinute+' messages a minute sound like?',sample.title+'|Read the peak',peak.messagesPerMinute+' messages|per minute','Look closer|'+peak.keywords[1],'Check the VOD|'+time,
    'That’s the estimated pace at peak number '+(rank+1)+' in this '+tag+' sample.',
    'Look at the words too. Someone said '+peak.keywords[1]+'.',
    'You still need the replay to tell what happened. Try ClipSpike free.',[rank,'plot',rank,rank]])
}
export const count=topics.length
export function concept(number) {
  const [seriesId,sample,rank,hook,...rest]=topics[number]
  const heads=rest.slice(0,4),panels=rest[7],peak=samples[sample].spikes[rank]
  const hooks=[hook,'Why did chat spike at '+stamp(peak.seconds)+'?', 'Would you clip the '+samples[sample].title.toLowerCase()+' at '+stamp(peak.seconds)+'?']
  const score=h=>Number(h.length<=52)*2+Number(/\?|^Stop|^Watch/.test(h))*2+Number(/chat|twitch|clip|context|messages/i.test(h))*3+Number(h===hook)*4
  hooks.sort((a,b)=>score(b)-score(a))
  const lines=[hooks[0],...rest.slice(4,7)]
  return compose({number,seriesId,sample,rank,heads,panels,lines,hooks})
}
export function compose({number,seriesId,sample,rank,heads,panels=['plot',rank,'plot',rank],lines,hooks=[lines[0],'What would you clip here?','Where would you start the replay?']}){
  const peak=samples[sample].spikes[rank]
  const link=p=>' '+checker(p)
  const context=samples[sample].title+' sample · '+stamp(peak.seconds)
  const draft=['youtube — '+lines[0]+' '+context+'. Find Twitch highlights with the free ClipSpike VOD checker.'+link('youtube')+' #Shorts #Twitch',
    'tiktok — '+lines[0]+' '+context+'. Where would you start the cut?'+link('tiktok')+' #StreamerTips #TwitchClips',
    'instagram — Save this for your next edit. '+lines[0]+' '+context+'. Try ClipSpike free.'+link('instagram')+' #TwitchStreamer #VideoEditing'].join('\n\n')
  return {number,seriesId,series:series[seriesId],sample,rank,heads,panels,lines,hooks,draft,point:.055+.89*peak.seconds/3600}
}
export function selectTopics(history,limit) {
  const left=Array.from({length:count},(_,i)=>i).filter(i=>!history.some(h=>h.number===i))
  if(!history.length)return left.slice(0,limit)
  const chosen=[]
  while(left.length&&chosen.length<limit){
    const score=i=>{
      const t=concept(i),group=history.filter(h=>h.seriesId===t.seriesId)
      const views=group.reduce((n,h)=>n+h.views,0),wins=group.reduce((n,h)=>n+h.wins,0)
      const bonus=views>=100&&group.filter(h=>h.views>0).length>=3?Math.min(.15,wins/views):0
      return weights[t.seriesId]/100+bonus-(group.length+chosen.filter(j=>concept(j).seriesId===t.seriesId).length)/(history.length+chosen.length+1)
    }
    left.sort((a,b)=>score(b)-score(a))
    chosen.push(left.shift())
  }
  return chosen
}
export async function renderStudio(root,number,lines,revision=0,idea) {
  const spec=idea?.lines?compose(idea):concept(number)
  const opening=spec.lines[0]
  if(lines)spec.lines=lines
  if(!Array.isArray(spec.lines)||spec.lines.length!==4||spec.lines.some(x=>typeof x!=='string'||x.trim().length<8||x.length>100||/^\s*-|\[\[|[\r\n]/.test(x)))throw Error('Use four narration lines of 8–100 characters each')
  if(lines && lines[0]!==opening){
    const words=lines[0].trim().split(/\s+/)
    if(words.length<2||lines[0].length>56)throw Error('Use a short opening with 2 or more words, up to 56 characters.')
    const mid=Math.ceil(words.length/2)
    spec.heads[0]=words.slice(0,mid).join(' ')+'|'+words.slice(mid).join(' ')
  }
  const base=resolve(root,'exports','studio')
  mkdirSync(base,{recursive:true})
  const folder=resolve(base,number+'-'+revision)
  const tmp=mkdtempSync(base+'/.render-')
  try {
    const input=JSON.stringify({...spec,chart:samples[spec.sample],screens:await capture(root),model:captions.modelPath()})
    const job=run('python3',[fileURLToPath(new URL('./studio.py',import.meta.url))],{cwd:tmp,timeout:360000})
    job.child.stdin.on('error',()=>{})
    job.child.stdin.end(input)
    await job
    const timing=JSON.parse(readFileSync(tmp+'/timings.json'))
    const report=JSON.parse((await run('ffprobe',['-v','error','-show_streams','-of','json',tmp+'/video.mp4'])).stdout)
    if(!report.streams.some(x=>x.width===1080&&x.height===1920&&x.avg_frame_rate==='30/1'&&x.duration>=15&&x.duration<=30)||!report.streams.some(x=>x.codec_name==='aac'&&x.channels===2))throw Error('Invalid output')
    const tips=[]
    const pitch=timing.narration.medianHz
    if(Math.max(...pitch)/Math.min(...pitch)>1.25)tips.push('Check the shift in voice pitch between scenes.')
    if(timing.alignment<65)tips.push('Review subtitle timing where speech recognition missed words.')
    if(spec.lines[0].length>48)tips.push('Shorten the opening question.')
    if(spec.lines.some(x=>x.split(' ').length>12))tips.push('Shorten longer sentences for easier listening.')
    const meta={...spec,visualVersion:3,revision,narration:timing.narration,duration:timing.duration,alignment:timing.alignment,score:Math.round(75+timing.alignment*.25)-tips.length*10,tips}
    writeFileSync(tmp+'/details.json',JSON.stringify(meta))
    for(const f of ['mix.wav','scene.wav','voice.wav','words.json','narration.wav'])rmSync(tmp+'/'+f,{force:true})
    if(existsSync(folder))throw Error('Render already exists')
    renameSync(tmp,folder)
    return {title:spec.series+' · '+spec.lines[0],draft:spec.draft,code:folder+'/video.mp4'}
  } finally {rmSync(tmp,{recursive:true,force:true})}
}
export function details(code){
  const file=dirname(code)+'/details.json'
  if(!code.endsWith('/video.mp4')||!existsSync(file))return null
  const meta=JSON.parse(readFileSync(file))
  meta.score=Math.round(75+meta.alignment*.25)-meta.tips.length*10
  if(meta.alignment<80&&!meta.tips.some(s=>s.includes('timing')))meta.tips.push('Check timing around timestamps and chat terms.')
  if(meta.number<count)meta.hooks=concept(meta.number).hooks
  return meta
}

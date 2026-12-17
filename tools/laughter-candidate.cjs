"use strict";
const fs=require("node:fs/promises");
const path=require("node:path");
const {isScorableChat}=require("../dist/reactions");
const laugh=/\b(?:lmf?a+o+|rofl\w*|lol(?:ol)*|(?:ha){2,}\w*|kekw\w*|omegalul\w*|lulw?|xdd+|icant|laughing|imdead)\b/i;

function findMoment(messages,start,end,blocked,minViewers=4,minScore=3){
  const reactions=[];
  for(const {offset,text,user,emotes} of messages){
    if(offset<start||offset>=end||!isScorableChat(user,text))continue;
    if(laugh.test(text)||emotes?.some(x=>laugh.test(x)))reactions.push({offset,user:user.toLowerCase()});
  }
  reactions.sort((a,b)=>a.offset-b.offset);
  let best=null;
  for(let t=start+20;t<=end-15;t+=2){
    if(blocked.some(s=>s.start<t+15&&s.end>t-20))continue;
    const recent=new Set(),prior=new Set();
    for(const r of reactions){
      if(r.offset<t-30)continue;
      if(r.offset>=t+10)break;
      (r.offset>=t?recent:prior).add(r.user);
    }
    const score=(recent.size-prior.size/3)/Math.sqrt(1+prior.size/3);
    if(recent.size>=minViewers&&score>=minScore&&(!best||score>best.score))
      best={start:t-20,end:t+15,score,viewers:recent.size};
  }
  return best;
}

async function main(web,out,...sources){
 const {prepareScan}=require(path.resolve(web,'server/vod-checker/fetcher'));
 const {fetchChat}=require(path.resolve(web,'lib/twitch-vod'));
 const {fetchEmoteNames}=require(path.resolve(web,'lib/emotes'));
 const {detect,publicResult}=require(path.resolve(web,'server/vod-checker/detect'));
 const relaxed=sources[0]==='--relaxed';
 if(relaxed)sources.shift();
 const jobs=[];
 for(const source of sources){
  const rows=(await fs.readFile(path.join(source,'timings.jsonl'),'utf8')).trim().split('\n').map(JSON.parse);
  for(const r of rows.filter(x=>x.status==='scored'))jobs.push({id:r.id,start:r.start??1800,source});
 }
 await fs.mkdir(out);
 const fd=await fs.open(path.join(out,'audit.jsonl'),'wx',0o600);
 async function worker(){
  while(jobs.length){
   const {id,start,source}=jobs.shift(),end=start+900;
   const t=performance.now(),signal=AbortSignal.timeout(50000);
   const result={id,start,status:'error'};
   try{
    const {vod}=await prepareScan(id,start,{short:true,signal});
    let gap=false;
    const names=fetchEmoteNames(vod.channelId,{timeoutMs:4000,signal}).catch(()=>[]);
    const messages=await fetchChat(id,{start,end,signal,retries:1,timeoutMs:5000,workers:8,sliceSeconds:900,maxComments:250000,
      emptyRetryDelaysMs:[500,1250,2500],onDensePage:()=>{gap=true;},onMissingChat:()=>{gap=true;}});
    if(gap||!messages.length){result.status='incomplete';continue;}
    const raw=detect(vod,messages,{start,end,emotes:new Set(await names)});
    const [previous]=JSON.parse(await fs.readFile(path.join(source,id,'pairs.json'),'utf8'));
    const fourth=raw.spikes[3];
    if(fourth?.start!==previous.fourth.start||fourth.end!==previous.fourth.end){result.status='changed';continue;}
    const fixed=publicResult(raw).spikes;
    if(JSON.stringify(fixed)!==JSON.stringify(raw.spikes.slice(0,3)))throw Error('fixed');
    const blocked=[...raw.spikes,previous.alt1];
    result.bestUnrestrictedViewers=findMoment(messages,start,end,[],1,0)?.viewers??0;
    result.bestOutsideViewers=findMoment(messages,start,end,blocked,1,0)?.viewers??0;
    result.relaxed=relaxed;
    const candidate=findMoment(messages,start,end,blocked,...(relaxed?[2,2]:[4,3]));
    result.status=candidate?'candidate':'none';
    if(candidate)result.pair={id,fourth,alt1:candidate};
   }catch(e){result.error=e.name;}
   finally{result.ms=Math.ceil(performance.now()-t);await fd.writeFile(JSON.stringify(result)+'\n');}
  }
 }
 try{await Promise.all([worker(),worker()]);}finally{await fd.close();}
}
module.exports={findMoment};
if(require.main===module)main(...process.argv.slice(2));

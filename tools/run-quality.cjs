"use strict";
const fs=require("node:fs/promises"),path=require("node:path");
const assert=require("node:assert/strict");
const exec=require("node:util").promisify(require("node:child_process").execFile);
const {fetchViewerNomination}=require("../lib/twitch-vod");
const {shortlist}=require("./benchmark-vod-slate.cjs");
const review=require("./vod-slate-review.cjs");

function coverage(clip,fixed){
 const {start,end,seconds}=clip;
 const spans=fixed.map(t=>[Math.max(start,t.start),Math.min(end,t.end)])
   .filter(([a,b])=>b>a).sort((a,b)=>a[0]-b[0]);
 let cursor=start,novel=0,longest=0;
 for(const [a,b] of [...spans,[end,end]]){
   const gap=Math.max(0,a-cursor);
   novel+=gap;
   longest=Math.max(longest,gap);
   cursor=Math.max(cursor,b);
 }
 return {novel,longest,peakCovered:spans.some(([a,b])=>a<=seconds&&seconds<b)};
}
function distinct(spikes,start=1800){
 const fourth={...spikes[3],rank:4};
 const overlap=Math.max(0,...spikes.slice(0,3).map(s=>Math.min(s.end,fourth.end)-Math.max(s.start,fourth.start)));
 const i=spikes.findIndex((c,i)=>i>=4 && c.start>=start && c.end<=start+900 && c.end>c.start &&
   c.end-c.start<=75 && spikes.slice(0,4).every(s=>s.end<=c.start||s.start>=c.end));
 return {fourth,overlap,next:i<0?null:{...spikes[i],rank:i+1}};
}
function viewerWindow(clips,length){
 if(length<900)return null;
 const valid=clips.filter(c=>c.start>=0&&c.end<=length&&c.end-c.start>=10&&c.end-c.start<=75);
 const windows=valid.map(c=>{
   const start=Math.max(0,Math.min(length-900,Math.floor((c.start+c.end)/2)-450));
   const inside=valid.filter(x=>x.start>=start&&x.end<=start+900).sort((a,b)=>a.end-b.end);
   let last=start,count=0;
   for(const x of inside)if(x.start>=last){count++;last=x.end;}
   return {start,count};
 });
 return windows.sort((a,b)=>b.count-a.count||a.start-b.start)[0]??null;
}
module.exports={distinct,coverage,viewerWindow};
async function main(root,web,mode){
 // Attach a benchmark-only candidate during detection, without fetching chat twice.
 if(mode==="laughter"){
   const detector=require(path.resolve(web,"server/vod-checker/detect"));
   const original=detector.detect;
   detector.detect=(vod,messages,opts)=>{
     const raw=original(vod,messages,opts);
     raw.laughter=require("./laughter-candidate.cjs").findMoment(messages,opts.start,opts.end,raw.spikes,2,2);
     return raw;
   };
 }
 const {prepareScan,scan}=require(path.resolve(web,"server/vod-checker/fetcher"));
 const {publicResult}=require(path.resolve(web,"server/vod-checker/detect"));
 const pool=JSON.parse(await fs.readFile(path.join(root,"pool.json")));
 const fd=await fs.open(path.join(root,"timings.jsonl"),"wx",0o600);
 async function worker(){
  while(pool.length){
   const {id,login,lengthSeconds}=pool.shift();
   const t=performance.now(),signal=AbortSignal.timeout(68000);
   const r={id,login,status:"scan",pick:"fourth"};
   try{
    let start=1800;
    if(mode==="viewer-test"){
      r.status="lookup";
      const data=await require("./benchmark-viewer-coverage.cjs").collect(id);
      if(data.error)continue;
      const selected=viewerWindow(data.clips,lengthSeconds);
      if(!selected){r.status="no viewer window";continue;}
      start=selected.start;
      r.start=start;
      r.count=selected.count;
      r.status="scan";
    }
    const window=await prepareScan(id,start,{short:true,signal});
    const raw=await scan(id,{window,signal});
    r.scanMs=Math.ceil(performance.now()-t);
    r.complete=raw.incomplete===false&&!raw.throttled&&!raw.replayFallback&&raw.scanStart===start&&raw.scanEnd===start+900;
    const fixed=publicResult(raw).spikes;
    assert.deepEqual(fixed,raw.spikes.slice(0,3));
    r.fixed=true;
    if(!r.complete){r.status="incomplete";continue;}
    if(raw.spikes.length<4){r.status="no fourth";continue;}
    const selection=distinct(raw.spikes,start);
    const editorial=["editorial","viewer-test","laughter"].includes(mode);
    const [fourth,next]=mode==="distinct"||editorial?[selection.fourth,selection.next]:shortlist(raw.spikes);
    r.overlap=selection.overlap;
    Object.assign(r,coverage(selection.fourth,fixed));
    r.nextRank=next?.rank;
    if(mode==="editorial")await fs.writeFile(path.join(root,id+".intervals.json"),JSON.stringify({fixed,fourth}));
    if(fourth && fourth.end-fourth.start>75){r.status="duration";continue;}
    if(!fourth){r.status="overlap";continue;}
    const viewer=mode==="distinct"||mode==="laughter"?null:await fetchViewerNomination(id,{start,end:start+900,fixed:[...fixed,fourth],signal})
      .catch(()=>{r.lookupFailed=true;return null;});
    r.viewerMs=Math.ceil(performance.now()-t);
    const alt1=mode==="laughter"?raw.laughter:viewer??(mode==="viewer-test"?null:next);
    if(!alt1){r.status="no alternative";continue;}
    r.source=mode==="laughter"?"laughter":viewer?"viewer":"spike";
    const d=path.resolve(root,id);
    r.status="media";
    await fs.mkdir(d);
    if(mode==="editorial"){
      assert([...fixed,fourth].every(s=>alt1.end<=s.start||alt1.start>=s.end));
      await fs.writeFile(path.join(d,"fixed.json"),JSON.stringify(fixed));
    }
    await fs.writeFile(path.join(d,"pairs.json"),JSON.stringify([{id,fourth,alt1}]));
    await review(d,{signal,quality:true});
    r.status="scoring";
    const args=editorial ? [path.join(__dirname,"editorial-score.py"),"--packets",d]
      : [path.join(__dirname,"score-quality.py"),login,root,d];
    const {stdout}=await exec("python3",args,{signal});
    const scores=JSON.parse(stdout);
    const keys=JSON.parse(await fs.readFile(path.join(d,"key.json")));
    for(const k of keys) {
      assert(Number.isFinite(scores[k.label]));
      r[k.method]=scores[k.label];
    }
    r.status="scored";
    if(editorial ? r.alt1>=3 && r.alt1>r.fourth : r.alt1-r.fourth>=.10) r.pick="alt1";
   }catch(e){r.error=e.name;if(e.code==="ERR_ASSERTION")throw e;}
   finally{
    r.ms=Math.ceil(performance.now()-t);
    if(r.ms>=68000||signal.aborted){r.status="deadline";r.pick="fourth";}
    await fd.writeFile(JSON.stringify(r)+"\n");
   }
  }
 }
 try {await Promise.all([worker(),worker()]);}finally{await fd.close();}
}
if(require.main===module)main(...process.argv.slice(2));

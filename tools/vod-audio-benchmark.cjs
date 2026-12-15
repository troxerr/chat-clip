"use strict";
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");
const exec = require("node:util").promisify(require("node:child_process").execFile);
const {loadVodPlaylist,localVodRangeFromSegments} = require("../lib/vod-playlist");
const {shortlist} = require("./benchmark-vod-slate.cjs");

function acoustic(pcm, duration, event) {
  if (pcm.length < (duration-.3)*16000 || event<0 || event>=duration) throw Error("short audio");
  const db=[];
  for(let i=0;i+4000<=pcm.length;i+=4000){
    let energy=0;
    for(let j=i;j<i+4000;j+=2) energy+=(pcm.readInt16LE(j)/32768)**2;
    db.push(10*Math.log10(Math.max(1e-8,energy/2000)));
  }
  const sorted=[...db].sort((a,b)=>a-b);
  const q=p=>sorted[Math.floor(p*sorted.length)];
  if(q(.95)<-55) throw Error("quiet");
  const local=db.filter((_,i)=>Math.abs(i/4-event)<=5);
  if(!local.length) throw Error("missing event");
  const peak=Math.max(...local);
  return {rise:peak-q(.5),range:q(.95)-q(.1),near:peak-Math.max(...db),
    sustained:local.filter(x=>x>=q(.5)+6).length/local.length,
    variability:db.slice(1).reduce((s,x,i)=>s+Math.abs(x-db[i]),0)/(db.length-1)};
}

function reaction(frames,event,duration) {
  if(!frames.length || frames.at(-1).time < Math.min(event+7,duration-2)) throw Error("partial audio");
  const local=frames.filter(f=>Math.abs(f.time-event)<=7);
  if(local.length<2) throw Error("missing reaction window");
  const values=local.map(f=>Math.max(...["laughter","giggling","belly_laugh","cheering"].map(k=>f[k]??0)));
  return Math.max(...values.slice(1).map((x,i)=>(x+values[i])/2));
}

function chooseReaction(clips) {
  const [base,...rest]=clips;
  if(base?.rank!==4) return 4;
  const best=rest.sort((a,b)=>b.reaction-a.reaction)[0];
  return best?.reaction>=.45 && best.reaction>=base.reaction+.25 ? best.rank : 4;
}

async function extract(row, clips, signal, classifier) {
  const {stdout}=await exec("streamlink",["--stream-url","https://www.twitch.tv/videos/"+row.id,"audio_only,360p,480p,best"],{signal,timeout:12000});
  const playlist=await loadVodPlaylist(stdout.trim().split("\n").at(-1),signal);
  const tmp=await fs.mkdtemp(path.join(os.tmpdir(),"cs-audio-"));
  try {
    const results=await Promise.allSettled(clips.map(async c=>{
      const folder=await fs.mkdtemp(path.join(tmp,"sample-"));
      const duration=c.end-c.start;
      const {input,seek}=await localVodRangeFromSegments(playlist,{start:c.start,duration,folder,signal});
      if(classifier){
        const wav=path.join(folder,"sample.wav");
        await exec("ffmpeg",["-v","error","-nostdin","-allowed_extensions","ALL","-ss",String(seek),"-i",input,"-t",String(duration),"-vn","-ac","1","-ar","44100",wav],{signal});
        if((await fs.stat(wav)).size < (duration-.3)*88200) throw Error("short WAV");
        const {stdout}=await exec(classifier,[wav],{signal});
        return {...c,reaction:reaction(JSON.parse(stdout),row.spikes[c.rank-1].seconds-c.start,duration)};
      }
      const {stdout:pcm}=await exec("ffmpeg",["-v","error","-nostdin","-allowed_extensions","ALL","-ss",String(seek),"-i",input,"-t",String(duration),"-vn","-ac","1","-ar","8000","-f","s16le","pipe:1"],{signal,encoding:"buffer",maxBuffer:2000000});
      return {...c,...acoustic(pcm,duration,row.spikes[c.rank-1].seconds-c.start)};
    }));
    const failed=results.find(r=>r.status==="rejected");
    if(failed) throw failed.reason;
    return results.map(r=>r.value);
  } finally {await fs.rm(tmp,{recursive:true,force:true});}
}

async function main(input,output,classifier) {
  const rows=(await fs.readFile(input,"utf8")).trim().split("\n").map(JSON.parse)
    .filter(r=>r.complete && r.spikes.length>=4);
  const fd=await fs.open(output,"wx",0o600);
  async function worker(){
    while(rows.length){
      const row=rows.shift();
      assert.deepEqual(row.fixed,row.spikes.slice(0,3));
      const clips=shortlist(row.spikes);
      const t=Date.now(), data={id:row.id,login:row.login,start:row.start??1800,clips:[],status:"hold"};
      if(clips.length>1 && row.ms<68000){
        try {
          data.clips=await extract(row,clips,AbortSignal.timeout(68000-row.ms),classifier);
          data.status="ready";
        } catch (err) {
          data.status="failed";
          data.cause=["short WAV","partial audio","missing reaction window","fetch failed"].includes(err.message)
            ? err.message : err.cmd?.startsWith("ffmpeg") ? "decode" :
              classifier && err.cmd?.startsWith(classifier) ? "classifier" : "media";
        }
      }
      data.ms=row.ms+Date.now()-t;
      if(data.ms>=68000){data.status="timeout";data.clips=[];}
      data.pick=classifier ? chooseReaction(data.clips) : choose(data.clips);
      await fd.writeFile(JSON.stringify(data)+"\n");
      console.log(row.login,data.status,data.ms);
    }
  }
  try {await Promise.all([worker(),worker()]);} finally {await fd.close();}
}
function choose(clips) {
  const [base,...others]=clips;
  if(base?.rank!==4) return 4;
  const options=others.filter(c=>c.rise>=base.rise+3 && c.near>=-3 &&
    c.sustained>=.1 && c.sustained>base.sustained);
  return options.sort((a,b)=>b.sustained-a.sustained || b.rise-a.rise)[0]?.rank ?? 4;
}
module.exports={acoustic,choose,reaction,chooseReaction};
if(require.main===module) main(...process.argv.slice(2));

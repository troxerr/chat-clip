"use strict";
const fs = require("node:fs");
const path = require("node:path");
async function main(root, pool, viewers, output) {
  const {scan,prepareScan}=require(path.resolve(root,"server/vod-checker/fetcher"));
  const {publicResult}=require(path.resolve(root,"server/vod-checker/detect"));
  const vods=JSON.parse(fs.readFileSync(pool,"utf8"));
  const queue=[];
  for(const {id,clips} of fs.readFileSync(viewers,"utf8").trim().split("\n").map(JSON.parse)){
    const {login,lengthSeconds}=vods.find(v=>v.id===id);
    const starts=[];
    for(const c of clips){
      const start=Math.floor((c.start+c.end)/2)-450;
      if(start<2700 || start+900>lengthSeconds || starts.some(x=>Math.abs(x-start)<900)) continue;
      starts.push(start);
      queue.push({id,login,start});
      if(starts.length===2) break;
    }
  }
  console.log("planned",queue.length);
  const fd=fs.openSync(output,"wx",0o600);
  async function worker(){
    while(queue.length){
      const row=queue.shift();
      const t=Date.now(),signal=AbortSignal.timeout(65000);
      try {
        const window=await prepareScan(row.id,row.start,{short:true,signal});
        const raw=await scan(row.id,{window,signal});
        row.complete=raw.incomplete===false && !raw.throttled && !raw.replayFallback &&
          raw.scanStart===row.start && raw.scanEnd===row.start+900;
        row.spikes=raw.spikes;
        row.fixed=publicResult(raw).spikes;
      }catch(e){row.error=e.name;}
      row.ms=Date.now()-t;
      fs.writeSync(fd,JSON.stringify(row)+"\n");
    }
  }
  try{await Promise.all([worker(),worker()]);}finally{fs.closeSync(fd);}
}
if(require.main===module) main(...process.argv.slice(2));

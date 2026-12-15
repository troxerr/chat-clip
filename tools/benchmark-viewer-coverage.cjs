"use strict";
const {fetchViewerNomination} = require("../lib/twitch-vod");
const fs = require("node:fs");
async function collect(id) {
  let nodes;
  await fetchViewerNomination(id,{start:0,end:Infinity,fixed:[],fetchImpl:async (...args)=>{
    const response=await fetch(...args);
    if(response.ok) nodes=(await response.clone().json()).data?.video?.clips?.edges;
    return response;
  }});
  if(!nodes) return {error:"unavailable",clips:[]};
  const clips=nodes.map(e=>e.node).filter(c=>c?.video?.id===id &&
    Number.isFinite(c.videoOffsetSeconds) && c.durationSeconds>=10)
    .map(c=>({slug:c.slug,start:c.videoOffsetSeconds-c.durationSeconds,end:c.videoOffsetSeconds,views:c.viewCount}));
  return {atLimit:nodes.length===50,clips};
}
function candidates(row, clips, lo, hi) {
  return clips.filter(c=>c.start>=lo && c.end<=hi &&
    row.fixed.every(s=>s.start>=c.end || s.end<=c.start));
}
async function main(input,output) {
  const fd=fs.openSync(output,"wx",0o600);
  try {
    for (const row of fs.readFileSync(input,"utf8").trim().split("\n").map(JSON.parse)) {
      if (!row.complete) continue;
      const t=Date.now();
      const data=await collect(row.id).catch(()=>({error:"lookup",clips:[]}));
      fs.writeSync(fd,JSON.stringify({id:row.id,ms:Date.now()-t,...data})+"\n");
      console.log(row.login,data.clips.length,data.error || candidates(row,data.clips,1800,2700).length);
    }
  } finally {fs.closeSync(fd);}
}
module.exports={candidates,collect};
if(require.main===module) main(...process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1});

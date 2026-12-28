"use strict";
// Compares the top pick of two detector versions without showing the reviewer which is which.
//   node tools/blind-vod-review.cjs PREVIOUS_ROOT CURRENT_ROOT inputs.json categories.json NEW_PRIVATE_DIR
//   node tools/blind-vod-review.cjs score NEW_PRIVATE_DIR/key.json votes.json
// Each root is a full checkout. inputs.json maps a Twitch VOD ID to {file}, a local chat log
// ({vod, comments, start, end}); categories.json maps the same IDs to a Twitch category.
// Send reviewers only review.html. key.json says which version made each pick, so keep it private.
const fs = require("node:fs");
const path = require("node:path");
const {randomInt, randomUUID} = require("node:crypto");
const read = file => JSON.parse(fs.readFileSync(file,"utf8"));
function shuffle(a) {
  for (let i=a.length-1;i>0;i--) {
    const j=randomInt(i+1);
    [a[i],a[j]]=[a[j],a[i]];
  }
  return a;
}
function build([oldRoot,newRoot,manifest,categories,out]) {
  const cats=read(categories), selected=[], cards=[], cache=new Map();
  const detectors=[oldRoot,newRoot].map(root=>require(path.resolve(root,"server/vod-checker/detect.js")).detect);
  const groups={reaction:[],chat:[],gaming:[]};
  for(const [id,{file}] of Object.entries(read(manifest)).sort()) {
    const d=read(file);
    if(d.incomplete || d.vod.id!==id || !cats[id] || cats[id]==="unknown") continue;
    const group=/\b(?:reactions?|reacting|watch\s*part(?:y|ies))\b/i.test(d.vod.title) ? "reaction"
      : cats[id]==="Just Chatting" ? "chat" : "gaming";
    if(group==="gaming" && /only sleeping|music|art$|asmr|special events|irl|talk shows|sports$|makers/i.test(cats[id])) continue;
    groups[group].push({group,id,file});
  }
  // Select before scoring. No-result replays remain in the denominator for coverage.
  const cohort=[...groups.reaction.slice(0,10),...groups.chat.slice(0,12),...groups.gaming].slice(0,50);
  if(cohort.length!==50) throw Error("Need 50 unique eligible VODs");
  for(const {group,id,file} of cohort) {
    const d=read(file), row={id,channel:d.vod.channel,group,category:cats[id],start:d.start,end:d.end};
    detectors.forEach((detect,i)=>{
      const spike=detect(d.vod,d.comments,{start:d.start,end:d.end}).spikes[0];
      const arm=i?"current":"previous";
      row[arm]=null;
      if(!spike)return;
      const key=[id,spike.start,spike.end].join("/");
      if(!cache.has(key)){
        const card={code:randomUUID(),id,start:spike.start,end:spike.end};
        cards.push(card); cache.set(key,card.code);
      }
      row[arm]=cache.get(key);
    });
    selected.push(row);
  }
  fs.mkdirSync(out,{mode:0o700});
  fs.writeFileSync(path.join(out,"key.json"),JSON.stringify(selected,null,2));
  fs.writeFileSync(path.join(out,"review.html"),fs.readFileSync(path.join(__dirname,"blind-vod-review.html"),"utf8")
    .replace("/*CARDS*/[]",JSON.stringify(shuffle(cards))));
  console.log({cards:cards.length,previous:selected.filter(r=>r.previous).length,current:selected.filter(r=>r.current).length,
    same:selected.filter(r=>r.current && r.current===r.previous).length,groups:cohort.reduce((m,r)=>(m[r.group]=(m[r.group]||0)+1,m),{})});
}
function score(rows,votes) {
  const valid=k=>k && ["publish","skip"].includes(votes[k]);
  const paired=rows.filter(r=>valid(r.previous)&&valid(r.current));
  return ["previous","current"].map(arm=>{
    const rated=rows.filter(r=>valid(r[arm]));
    const rate=list=>list.length?list.filter(r=>votes[r[arm]]==="publish").length/list.length:null;
    return {arm,scans:rows.length,picks:rows.filter(r=>r[arm]).length,rated:rated.length,publishRate:rate(rated),
      paired:paired.length,pairedRate:rate(paired)};
  });
}
if(require.main===module){
  const args=process.argv.slice(2);
  if(args[0]==="score" && args.length===3) console.table(score(read(args[1]),read(args[2])));
  else if(args[0]!=="score" && args.length===5) build(args);
  else {
    console.error("Usage: blind-vod-review.cjs PREVIOUS_ROOT CURRENT_ROOT inputs.json categories.json NEW_PRIVATE_DIR\n       blind-vod-review.cjs score key.json votes.json");
    process.exitCode=1;
  }
}
module.exports={build,score};

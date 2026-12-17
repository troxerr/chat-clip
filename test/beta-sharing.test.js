const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const clips=require('../site/beta/moments.json');
async function setup(media,search="?qa=1"){
 const events=[];
 const data=new Map(), calls=[], nodes={}, nav=[];
 const element=()=>({setAttribute(){},replaceChildren(){},append(){}});
 let fail=true;
 const ctx=vm.createContext({matchMedia:()=>media,clearInterval,URLSearchParams,location:{search},crypto:require('node:crypto'),AbortSignal,
 document:{getElementById:id=>nodes[id]??=element(),createElement:element,querySelector:()=>({append:b=>nav.push(b)}),querySelectorAll:()=>nav},
 localStorage:{getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)},
 fetch:async (url,opt)=>{
 if(!opt)return Response.json(clips);
 const body=JSON.parse(opt.body);
 if(url.endsWith('fourth-funnel')){events.push(body);return new Response(null,{status:204});}
 if(url.endsWith('beta-review')){
 assert.equal(body.decision,undefined);
 return Response.json({complete:true,pass:'2000000000.pass'});
 }
 calls.push(body);
 if(fail&&body.vod===clips[2].vod){fail=false;throw Error();}
 return new Response(null,{status:204});
 }});
 vm.runInContext(fs.readFileSync('site/beta/review.js','utf8'),ctx);
 const tick=()=>new Promise(r=>setImmediate(r));
 await tick();
 return {nodes,calls,tick,events};
}
test('private completion earns pass without sharing',async()=>{
 const {nodes:n,calls,tick,events}=await setup();
 for(let i=0;i<4;i++){n.skip.onclick();if(i<3)n.next.onclick();}
 await tick();
 assert.equal(n.reward.hidden,false);
 assert.equal(n.summary.hidden,false);
 n.private.onclick();
 assert.equal(n.summary.hidden,true);
 assert.equal(n.reopen.hidden,false);
 n.reopen.onclick();
 assert.equal(n.summary.hidden,false);
 n.keep.onclick();
 assert.match(n.breakdown.textContent,/1 Keep · 3 Skip/);
 assert.equal(calls.length,0);
 assert.equal(events.length,0);
});
test('explicit batch skips shared votes and retries only failures',async()=>{
 const {nodes:n,calls,tick}=await setup();
 n.keep.onclick();await n.share.onclick();
 for(let i=1;i<4;i++){n.next.onclick();n.skip.onclick();}
 await tick();
 assert.equal(calls.length,1);
 assert.equal(n.batch.textContent,'Share 3 ratings');
 await n.batch.onclick();
 assert.equal(n.batch.textContent,'Share 1 rating');
 await n.batch.onclick();
 assert.deepEqual(calls.map(c=>c.vod),[...clips.map(c=>c.vod),clips[2].vod]);
 assert.equal(calls[2].token,calls[4].token);
 assert.equal(n.summary.hidden,true);
});

test('analytics sends only opted-in stages and counts only accepted shares',async()=>{
 const {nodes:n,tick,events}=await setup();
 n.metrics.checked=true;
 n.metrics.onchange();
 for(let i=0;i<4;i++){n.skip.onclick();if(i<3)n.next.onclick();}
 await tick();
 assert.deepEqual(events.map(e=>e.stage),['beta_visit','beta_started','beta_review1','beta_review2','beta_review3','beta_complete']);
 await n.batch.onclick();
 assert.equal(events.filter(e=>e.stage==='beta_shared').length,3);
 await n.batch.onclick();
 assert.equal(events.length,11);
 assert.equal(events.filter(e=>e.stage==='beta_converted').length,1);
 for(const e of events){
   assert.match(e.token,/^qa-/);
   assert.deepEqual(Object.keys(e),['consent','stage','token']);
 }
});
test('reason stays private until shared and clears on vote change',async()=>{
 const {nodes:n,calls}=await setup();
 n.keep.onclick();
 n.reason.value='story';
 n.reason.onchange();
 assert.equal(calls.length,0);
 await n.share.onclick();
 assert.equal(calls[0].reason,'story');
 n.skip.onclick();
 assert.equal(n.reason.value,'');
 n.reason.value='context';
 n.reason.onchange();
 assert.equal(calls.length,1);
 await n.share.onclick();
 assert.equal(calls[1].reason,'context');
 assert.equal(calls[1].token,calls[0].token);
});
test('narrow screens link to the current moment and remount after rotation',async()=>{
 const media={matches:true};
 const {nodes:n,calls}=await setup(media);
 const link=m=>'https://www.twitch.tv/videos/'+m.vod+'?t='+Math.floor(m.start)+'s';
 assert.equal(n.watch.href,link(clips[0]));
 n.skip.onclick();n.next.onclick();
 assert.equal(n.watch.href,link(clips[1]));
 let frame;
 n.screen.replaceChildren=f=>frame=f;
 media.matches=false;
 media.onchange();
 assert.ok(frame.src.includes(clips[1].vod));
 media.matches=true;
 media.onchange();
 assert.equal(frame,undefined);
 assert.equal(calls.length,0);
});
test('each recognized source counts once after consent and unknown sources stay private',async()=>{
 for(const src of ['checker','results','home','youtube','x','tiktok','direct','community','unknown']){
  const {nodes:n,events}=await setup(undefined,'?qa=1&src='+src);
  assert.equal(events.length,0);
  n.metrics.checked=true;
  n.metrics.onchange();
  n.metrics.onchange();
  assert.deepEqual(events.map(e=>e.stage).sort(),src==='unknown'?['beta_visit']:['beta_via_'+src,'beta_visit']);
 }
});
test('completion offers an optional invitation without sending decisions or analytics',async()=>{
 const {nodes:n,calls,events,tick}=await setup();
 assert.match(n.estimate.textContent,/About \d+ minutes/);
 assert.equal(n.after.hidden,true);
 for(let i=0;i<4;i++){n.skip.onclick();if(i<3)n.next.onclick();}
 await tick();
 n.private.onclick();
 assert.equal(n.after.hidden,false);
 await n.invite.onclick();
 assert.match(n.copied.textContent,/https:\/\/clipspike.com\/beta\/\?src=direct$/);
 assert.doesNotMatch(n.copied.textContent,/qa-|decision|token|skip/i);
 assert.deepEqual([calls.length,events.length],[0,0]);
});

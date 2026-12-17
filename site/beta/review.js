'use strict';
const el = id => document.getElementById(id);
const api = 'https://api.clipspike.com/api/';
const qa = new URLSearchParams(location.search).get('qa') === '1';
const prefix = qa ? 'qa.' : '';
const key = m => prefix + 'clipspike.fourth-rating.' + [m.vod,m.start,m.end].join('.');
const progress = m => prefix + 'clipspike.review.v1.' + m.vod;
const passKey = prefix + 'clipspike.pro.beta';
let clips, index = 0, busy = false;
const clock = s => Math.floor(s/60) + ':' + String(Math.floor(s%60)).padStart(2,'0');
const reviewed = m => localStorage.getItem(progress(m));
const selected = () => reviewed(clips[index]);
const statusLine = el('status');
el('offer').textContent = 'Finish all four to get 30 days of ClipSpike Web Pro here, with 5 fresh scans per day per IP instead of 2.';
async function post(route, body) {
  const r = await fetch(api + route, {method:'POST',headers:{'Content-Type':'application/json'},
    credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000),body:JSON.stringify(body)});
  if (!r.ok) throw Error();
  if (r.status !== 204) return r.json();
}
function render() {
  const done = clips.filter(reviewed).length;
  const remaining = pending();
  displayedVotes=clips.map(reviewed);
  el('summary').hidden = done !== 4 || !remaining.length || dismissed;
  el('batch').disabled = el('private').disabled = busy;
  el('batch').textContent = 'Share '+remaining.length+' rating'+(remaining.length===1?'':'s');
  const keeps = remaining.filter(m=>reviewed(m)==='keep').length;
  el('breakdown').textContent = 'Ready to share with ClipSpike · '+keeps+' Keep, '+(remaining.length-keeps)+' Skip. Sharing is optional and does not affect Web Pro.';
  el('count').textContent = done + ' / 4 reviewed';
  document.querySelectorAll('nav button').forEach((b,i)=>{
    b.textContent = (reviewed(clips[i]) ? '✓ ' : '') + '0' + (i+1);
    b.setAttribute('aria-current', String(i===index));
    b.disabled = busy;
  });
  for (const vote of ['keep','skip']) {
    el(vote).setAttribute('aria-pressed',String(vote===selected()));
    el(vote).disabled = busy;
  }
  const vote = selected();
  const shared = vote && localStorage.getItem(progress(clips[index])+'.shared') === vote;
  el('share').textContent = shared ? 'Shared ✓' : vote ? 'Share ' + (vote==='keep'?'Keep':'Skip') : 'Share rating';
  el('share').disabled = busy || !vote || shared;
  el('next').disabled = busy || !vote;
  el('next').textContent = done===4 ? 'Get Web Pro →' : 'Next moment →';
  el('next').hidden = done===4 && !!localStorage.getItem(passKey);
  if (done===4 && localStorage.getItem(passKey)) {
    const end = new Date(Number(localStorage.getItem(passKey).split('.')[0])*1000);
    el('reward').hidden = false;
    el('reward').textContent = '4 of 4 complete · Web Pro ' + (end>Date.now()?'active until ':'ended ') + end.toLocaleString() + '. ';
    const link = document.createElement('a');
    link.href='/vod-checker/';
    link.textContent='Scan a VOD →';
    el('reward').append(link);
  }
}
function show(i) {
  index=i;
  const m=clips[i], time=Math.floor(m.start)+'s';
  el('channel').textContent=m.channel+' · '+Math.round(m.end-m.start)+' sec';
  el('range').textContent=clock(m.start)+' – '+clock(m.end);
  el('watch').href='https://www.twitch.tv/videos/'+m.vod+'?t='+time;
  const frame=document.createElement('iframe');
  frame.title=m.channel+' on Twitch';
  frame.allowFullscreen=true;
  frame.src='https://player.twitch.tv/?video=v'+m.vod+'&parent='+location.hostname+'&time='+time+'&autoplay=false';
  el('screen').replaceChildren(frame);
  statusLine.textContent=selected()?'Review saved here.':'Play the segment above, then choose Keep or Skip.';
  render();
}
async function claim() {
  if (localStorage.getItem(passKey) || busy || !clips.every(reviewed)) return;
  busy=true;
  render();
  statusLine.textContent='Activating Web Pro…';
  try {
    const idKey=prefix+'clipspike.review.id';
    const id=localStorage.getItem(idKey)||crypto.randomUUID();
    localStorage.setItem(idKey,id);
    let result;
    for (const {vod} of clips) result=await post('beta-review',{id,vod});
    if (!result?.complete || !result.pass) throw Error();
    localStorage.setItem(passKey,result.pass);
    statusLine.textContent='All reviews saved. Thanks for testing!';
  } catch {
    statusLine.textContent='Reviews saved. Select Get Web Pro to retry activation.';
  } finally {busy=false;render();}
}
let dismissed=false, displayedVotes=[];
function pending() {
  return clips.filter(m=>reviewed(m) && localStorage.getItem(progress(m)+'.shared')!==reviewed(m));
}
async function submitRating(m,decision) {
    const receipt=key(m)+'.receipt';
    const previous=JSON.parse(localStorage.getItem(receipt)||'null');
    const token=previous?.token || (qa?'qa-':'')+crypto.randomUUID();
    if (qa!==token.startsWith('qa-')) throw Error();
    const revision=Math.max(Date.now(),(previous?.revision||0)+1);
    localStorage.setItem(receipt,JSON.stringify({token,revision}));
    await post('fourth-feedback',{share:true,beta:true,vod:m.vod,start:1800,short:true,
      from:m.start,to:m.end,token,revision,decision});
    localStorage.setItem(progress(m)+'.shared',decision);
}
async function share(items) {
  if (busy || !items.length) return;
  if (clips.some((m,i)=>reviewed(m)!==displayedVotes[i])) {
    render();
    statusLine.textContent='Ratings changed in another tab. Check your choices before sharing.';
    return;
  }
  const votes=items.map(m=>[m,reviewed(m)]);
  busy=true;
  render();
  try {
    const results=await Promise.allSettled(votes.map(([m,v])=>submitRating(m,v)));
    const failed=results.filter(r=>r.status==='rejected').length;
    statusLine.textContent=failed ? failed+' unconfirmed. Retry or continue privately.' :
      (items.length===1?'Rating shared.':'Ratings shared.')+' Thank you!';
  } finally {busy=false;render();}
}
async function init() {
  clips=await (await fetch('./moments.json')).json();
  if (clips.length!==4) throw Error();
  localStorage.setItem(prefix+'clipspike.review.storage','1');
  clips.forEach((m,i)=>{
    const button=document.createElement('button');
    button.onclick=()=>show(i);
    document.querySelector('nav').append(button);
  });
  for (const vote of ['keep','skip']) el(vote).onclick=()=>{
    localStorage.setItem(progress(clips[index]),vote);
    localStorage.setItem(key(clips[index]),vote);
    statusLine.textContent='Saved in this browser. Sharing is optional.';
    render();
    claim();
  };
  el('share').onclick=()=>share([clips[index]]);
  el('batch').onclick=()=>share(pending());
  el('private').onclick=()=>{
    dismissed=true;
    statusLine.textContent='Finished. No additional ratings shared.';
    render();
  };
  el('next').onclick=()=>{
    const next=clips.findIndex((m,i)=>i>index&&!reviewed(m));
    if (clips.every(reviewed)) return claim();
    show(next<0?clips.findIndex(m=>!reviewed(m)):next);
  };
  el('review').hidden=false;
  show(Math.max(0,clips.findIndex(m=>!reviewed(m))));
  await claim();
}
init().catch(()=>{statusLine.textContent='Unable to start. Enable browser storage and reload, or try again later.';});

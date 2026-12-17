'use strict';
const el = id => document.getElementById(id);
const api = 'https://api.clipspike.com/api/';
const qa = new URLSearchParams(location.search).get('qa') === '1';
const prefix = qa ? (new URLSearchParams(location.search).has('fresh') ? 'qa.'+crypto.randomUUID()+'.' : 'qa.') : '';
const metrics=el('metrics');
const counted=new Set();

function trackConversion(){
  if (counted.has('complete:') && clips.some(m=>counted.has('shared:'+m.vod))) track('converted');
}
const preference=prefix+'clipspike.beta.analytics';
function track(stage,clip) {
  const key=stage+':'+(clip?.vod || '');
  if (!metrics.checked || counted.has(key)) return;
  try {
    const token=(qa?'qa-':'')+crypto.randomUUID();
    counted.add(key);
    if (stage==='visit') {
      const src=new URLSearchParams(location.search).get('src');
      if (['home','checker','results','social','youtube','tiktok','x','community','direct'].includes(src)) track('via_'+src);
    }
    fetch(api+'fourth-funnel',{method:'POST',credentials:'omit',keepalive:true,
      referrerPolicy:'no-referrer',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({consent:true,stage:'beta_'+stage,token})})
      .then(r=>{if(!r.ok) counted.delete(key);}).catch(()=>counted.delete(key));
  } catch { counted.delete(key); }
}
metrics.onchange=()=>{
  try { localStorage.setItem(preference,String(metrics.checked)); } catch {}
  track('visit');
};
try { metrics.checked=localStorage.getItem(preference)==='true'; } catch {}
track('visit');
let timer;
function embed(m,time) {
  if (timer) clearInterval(timer);
  const screen=el('screen');
  if (globalThis.Twitch?.Player) {
    const mount=document.createElement('div');
    mount.id='twitch-'+m.vod;
    screen.replaceChildren(mount);
    try {
      const player=new Twitch.Player(mount.id,{video:'v'+m.vod,parent:[location.hostname],
        time,autoplay:false,width:'100%',height:'100%'});
      let last,seconds=0;
      timer=setInterval(()=>{
        if (!metrics.checked || document.hidden || player.isPaused()) { last=undefined; return; }
        const now=player.getCurrentTime();
        if (now<m.start || now>=m.end) { last=undefined; return; }
        track('started');
        const delta=now-last;
        last=now;
        if (delta>0 && delta<=1.2) seconds+=delta;
        if (seconds>=5) { track('watched',m); clearInterval(timer); }
      },500);
      return;
    } catch { /* Keep the plain Twitch player available. */ }
  }
  const frame=document.createElement('iframe');
  frame.title=m.channel+' on Twitch';
  frame.allowFullscreen=true;
  frame.src='https://player.twitch.tv/?video=v'+m.vod+'&parent='+location.hostname+'&time='+time+'&autoplay=false';
  el('screen').replaceChildren(frame);
}

const key = m => prefix + 'clipspike.fourth-rating.' + [m.vod,m.start,m.end].join('.');
const progress = m => prefix + 'clipspike.review.v1.' + m.vod;
const passKey = prefix + 'clipspike.pro.beta';
let clips, index = 0, busy = false;
const clock = s => Math.floor(s/60) + ':' + String(Math.floor(s%60)).padStart(2,'0');
const reviewed = m => localStorage.getItem(progress(m));
const selected = () => reviewed(clips[index]);
const statusLine = el('status');
async function post(route, body) {
  const r = await fetch(api + route, {method:'POST',headers:{'Content-Type':'application/json'},
    credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000),body:JSON.stringify(body)});
  if (!r.ok) throw Error();
  if (r.status !== 204) return r.json();
}
const options={
  keep:{story:'Clear story or payoff',humor:'Funny moment',skill:'Impressive skill',other:'Other'},
  skip:{context:'Missing context',payoff:'No payoff',routine:'Routine gameplay',timing:'Starts or ends too soon',other:'Other'}
};
const reasonFor=m=>localStorage.getItem(progress(m)+'.reason')||'';
const signature=m=>[reviewed(m),reasonFor(m)].filter(Boolean).join('/');
function render() {
  const done = clips.filter(reviewed).length;
  el('after').hidden = done !== 4;
  const remaining = pending();
  displayedVotes=clips.map(signature);
  el('summary').hidden = done !== 4 || !remaining.length || dismissed;
  el('reopen').hidden = !dismissed || !remaining.length;
  el('reopen').disabled = busy;
  el('recap').replaceChildren(...remaining.map(m=>{
    const edit=document.createElement('button');
    edit.textContent=m.channel+' · '+(reviewed(m)==='keep'?'Keep':'Skip')+(reasonFor(m)?' · '+options[reviewed(m)][reasonFor(m)]:'')+' · Edit';
    edit.disabled=busy;
    edit.onclick=()=>{
      show(clips.indexOf(m));
      el('choices').scrollIntoView({block:'center'});
      el(reviewed(m)).focus();
    };
    return edit;
  }));
  el('batch').disabled = el('private').disabled = busy;
  el('batch').textContent = 'Share '+remaining.length+' rating'+(remaining.length===1?'':'s');
  const keeps = remaining.filter(m=>reviewed(m)==='keep').length;
  el('breakdown').textContent = keeps+' Keep · '+(remaining.length-keeps)+' Skip · '+(done-remaining.length)+' already shared';
  el('private').textContent = done===remaining.length ? 'Finish privately' : 'Keep remaining choices private';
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
  el('why').hidden=!vote;
  const picker=el('reason');
  picker.disabled=busy;
  if (vote) {
    picker.replaceChildren(...Object.entries({'':'No reason selected',...options[vote]}).map(([value,text])=>{
      const option=document.createElement('option');option.value=value;option.textContent=text;return option;
    }));
    picker.value=reasonFor(clips[index]);
  }
  const shared = vote && localStorage.getItem(progress(clips[index])+'.shared') === signature(clips[index]);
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
const narrow=globalThis.matchMedia?.('(max-width: 399px)');
function show(i) {
  index=i;
  const m=clips[i], time=Math.floor(m.start)+'s';
  el('channel').textContent=m.channel+' · '+Math.round(m.end-m.start)+' sec';
  el('range').textContent=clock(m.start)+' – '+clock(m.end);
  el('watch').href='https://www.twitch.tv/videos/'+m.vod+'?t='+time;

  const mount=()=>{
    if (narrow?.matches) {
      clearInterval(timer);
      el('screen').replaceChildren();
    } else embed(m,time);
  };
  if (narrow) narrow.onchange=()=>{ if (clips[index]===m) mount(); };
  mount();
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
  return clips.filter(m=>reviewed(m) && localStorage.getItem(progress(m)+'.shared')!==signature(m));
}
async function submitRating(m,decision,reason) {
    const receipt=key(m)+'.receipt';
    const previous=JSON.parse(localStorage.getItem(receipt)||'null');
    const token=previous?.token || (qa?'qa-':'')+crypto.randomUUID();
    if (qa!==token.startsWith('qa-')) throw Error();
    const revision=Math.max(Date.now(),(previous?.revision||0)+1);
    localStorage.setItem(receipt,JSON.stringify({token,revision}));
    await post('fourth-feedback',{share:true,beta:true,vod:m.vod,start:1800,short:true,
      from:m.start,to:m.end,token,revision,decision,reason:reason||undefined});
    track('shared',m);
    trackConversion();
    localStorage.setItem(progress(m)+'.shared',[decision,reason].filter(Boolean).join('/'));
}
async function share(items) {
  if (busy || !items.length) return;
  if (clips.some((m,i)=>signature(m)!==displayedVotes[i])) {
    render();
    statusLine.textContent='Ratings changed in another tab. Check your choices before sharing.';
    return;
  }
  const votes=items.map(m=>[m,reviewed(m),reasonFor(m)]);
  busy=true;
  render();
  try {
    const results=await Promise.allSettled(votes.map(([m,v,r])=>submitRating(m,v,r)));
    const failed=results.filter(r=>r.status==='rejected').length;
    statusLine.textContent=failed ? failed+' unconfirmed. Retry or continue privately.' :
      (items.length===1?'Rating shared.':'Ratings shared.')+' Thank you!';
  } finally {busy=false;render();}
}
async function init() {
  clips=await (await fetch('./moments.json')).json();
  if (clips.length!==4) throw Error();
  const footage=clips.reduce((total,m)=>total+m.end-m.start,0);
  // Allow ten seconds per choice. Twitch ads and loading time vary.
  if (Number.isFinite(footage) && footage>0) {
    el('estimate').textContent='About '+Math.round((footage+40)/60)+' minutes, plus any Twitch ads or loading.';
  }
  el('invite').onclick=async()=>{
    if (!clips.every(reviewed)) return;
    const text='Would you keep these four Twitch moments? Review all four for 30 days of ClipSpike Web Pro. No signup. Sharing is optional. https://clipspike.com/beta/?src=direct';
    try {
      await navigator.clipboard.writeText(text);
      el('copied').textContent='Invitation copied. Your ratings stay out of the message.';
    } catch {
      el('copied').textContent='Select and copy the text below. '+text;
    }
  };
  localStorage.setItem(prefix+'clipspike.review.storage','1');
  clips.forEach((m,i)=>{
    const button=document.createElement('button');
    button.onclick=()=>show(i);
    document.querySelector('nav').append(button);
  });
  for (const vote of ['keep','skip']) el(vote).onclick=()=>{
    track('started');
    const wasComplete=clips.every(reviewed);
    const isNew=!selected();
    if (selected()!==vote) localStorage.setItem(progress(clips[index])+'.reason','');
    localStorage.setItem(progress(clips[index]),vote);
    if (isNew && !clips.every(reviewed)) track('review'+clips.filter(reviewed).length);
    if (!wasComplete && clips.every(reviewed)) { track('complete'); trackConversion(); }
    localStorage.setItem(key(clips[index]),vote);
    statusLine.textContent=dismissed?'Choice saved privately. Reopen sharing options to share it.':clips.every(reviewed)?'Choice updated. Review your sharing options below.':'Saved privately. You can share all four together at the end.';
    render();
    claim();
  };
  el('reason').onchange=()=>{
    if (busy || !selected()) return;
    localStorage.setItem(progress(clips[index])+'.reason',el('reason').value);
    statusLine.textContent='Saved here. Use Share to send your updated choice.';
    render();
  };
  el('share').onclick=()=>share([clips[index]]);
  el('batch').onclick=()=>share(pending());
  el('reopen').onclick=()=>{ dismissed=false; render(); };
  el('private').onclick=()=>{
    dismissed=true;
    statusLine.textContent='Finished. No additional ratings shared.';
    render();
  };
  el('next').onclick=()=>{
    const next=clips.findIndex((m,i)=>i>index&&!reviewed(m));
    if (clips.every(reviewed)) return claim();
    show(next<0?clips.findIndex(m=>!reviewed(m)):next);
    el('review').scrollIntoView?.({block:'start'});
  };
  el('review').hidden=false;
  show(Math.max(0,clips.findIndex(m=>!reviewed(m))));
  await claim();
}
init().catch(()=>{statusLine.textContent='Unable to start. Enable browser storage and reload, or try again later.';});

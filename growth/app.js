const $ = (s) => document.querySelector(s)
const main = $('main'),
  error = $('#error'),
  toast = $('#toast')
const esc = (x) =>
  String(x ?? '').replace(
    /[&<>"']/g,
    (k) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[k],
  )
const btn = (id, label, style = '', disabled = false) =>
  `<button data-do="${id}" class="${style}" ${disabled ? 'disabled' : ''}>${label}</button>`
const external = (url, label) =>
  /^https:\/\//.test(url)
    ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${label} ↗</a>`
    : ''
const head = (name, sub = '', actions = '') =>
  `<div class="row heading"><div><h1>${name}</h1><p>${sub}</p></div>${actions}</div>`
const panel = (title, body, action = '') =>
  `<section class="panel"><div class="row"><h2>${title}</h2>${action}</div>${body}</section>`
const details = (label, body) => `<details class="panel"><summary>${label}</summary>${body}</details>`
const raw = (label, value) =>
  details(label, '<pre>' + esc(value || 'Waiting for the first report.') + '</pre>')
const badge = (state, text) => `<span class="badge ${state}">${text}</span>`
const empty = (t) => `<p>${t}</p>`
const zone = 'America/Chicago',
  day = 86400000
const dateKey = (d) => new Date(d).toISOString().slice(0, 10)
const localDay = (d) => new Date(d).toLocaleDateString('sv-SE', { timeZone: zone })
const when = (v, opts = { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) =>
  v ? new Date(v).toLocaleString('en-US', { timeZone: zone, ...opts }) : 'Waiting for a slot'
const full = (d) => when(d, { weekday: 'long', month: 'long', day: 'numeric' })
const names = { youtube: 'YouTube', instagram: 'Instagram', tiktok: 'TikTok' }
const logos = {
  youtube:
    '<rect x="1" y="4" width="22" height="16" rx="5" fill="#ff4545"/><path d="M10 8v8l6-4z" fill="white"/>',
  instagram:
    '<g fill="none" stroke="#ff91be" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/></g><circle cx="17.5" cy="6.5" r="1.25" fill="#ff91be"/>',
  tiktok: '<path fill="white" d="M13 2h4q0 5 5 5v4q-3 0-5-2v7a7 7 0 1 1-8-7v4a3 3 0 1 0 4 3z"/>',
}
const icon = (k) =>
  `<span class="icon" title="${names[k]}"><svg role="img" aria-label="${names[k]}" viewBox="0 0 24 24">${logos[k]}</svg></span>`
const title = (r) => esc(r.studio?.lines[0] || r.title.replace(/^ClipSpike · /, ''))
const thumb = (r) => `<img loading="lazy" class="thumb" alt="" src="/cover/${r.id}">`
const defaults={
  sample:['Studio sample',{ranked:'Ranked match',speedrun:'Speedrun',tournament:'Tournament'}],
  series:['Studio format',{0:'Finding Hidden Clips',1:'Streamer Hacks',2:'Chat Detective',3:'Before vs. After',4:'ClipSpike Tutorials'}],
  channel:['Launch view',{all:'All accounts',...names}],
  period:['Pulse analytics',{7:'7 days',30:'30 days',90:'90 days'}]
}
function preference(key){
  const choices=defaults[key][1]
  let value
  try{value=localStorage.getItem('hub.'+key)}catch{}
  return Object.hasOwn(choices,value)?value:Object.keys(choices)[0]
}
function preferences(){
  return panel('Workspace defaults','<p>Saved in this browser. Publishing accounts and times stay unchanged.</p><div class="prefs">'+
    Object.entries(defaults).map(([key,[label,choices]])=>'<label>'+label+'<select data-pref="'+key+'">'+
      Object.entries(choices).map(([k,v])=>'<option value="'+k+'" '+(preference(key)===k?'selected':'')+'>'+v+'</option>').join('')+'</select></label>').join('')+'</div>')
}
let data,
  route = 'today',
  filter = 'All',
  idx = 0,
  editing = false,
  dirty = false,
  locked = false,
  days = Number(preference('period')),
  week = null,
  chosen = '',
  sort = 4,
  desc = true,
  timer,
  changed = false,
  serial = 0,
  armed = 0
const other = {
  community: ['Community', 'Discussion'],
  social: ['Social drafts', 'Social'],
  outreach: ['Outreach', 'Creator'],
  seo: ['SEO drafts', 'SEO'],
}
const videos = () => data.items.filter((r) => r.kind === 'Video')
const launchOrder = [
  'Your Twitch clips might be starting too late.',
  'Watch what ten seconds of context changes.',
  'Would a stranger understand your Twitch clip?',
  'Which of these three moments would you clip?',
]
function priority(r) {
  const pick = data.sprint?.videos.indexOf(r.id) ?? -1
  if(pick>=0)return pick-2
  const index = launchOrder.indexOf(r.studio?.lines[0])
  return index < 0 ? launchOrder.length : index
}
const remaining = () => Math.max(0, 2 - videos().filter(r => r.status === 'Approved' &&
  r.updated && localDay(r.updated.replace(' ', 'T') + 'Z') === data.today).length)
const review = () =>
  videos()
    .filter((r) => r.status === 'Review' && !r.posts.some((p) => p.state))
    .sort((a, b) => priority(a) - priority(b) || Number(!!b.studio) - Number(!!a.studio) || a.id - b.id)
const queue = () =>
  review().filter((r) => filter === 'All' || (filter === 'Earlier' ? !r.studio : r.studio?.series === filter))
const current = () => queue()[idx]
const state = (p) =>
  p.insights?.observed
    ? 'published'
    : p.state === 'scheduled' || p.scheduled
      ? Date.parse(p.due) < Date.now()
        ? 'pending'
        : 'scheduled'
      : p.state || 'review'
const status = (p) =>
  badge(
    state(p),
    {
      scheduled: 'Scheduled',
      held: 'Needs attention',
      pending: 'Awaiting confirmation',
      published: 'Published',
      review: 'Awaiting approval',
      queued: 'Queued',
      uploading: 'Uploading',
    }[state(p)],
  )
const placements = () =>
  videos()
    .flatMap((r) =>
      r.posts.filter((p) => p.state || p.scheduled).map((p) => ({ r, p, due: p.due || p.estimate })),
    )
    .sort((a, b) => Date.parse(a.due) - Date.parse(b.due))
const group = (rows) => {
  const map = new Map()
  for (const { r, p, due } of rows) {
    const k = r.id + '-' + due
    if (!map.has(k)) map.set(k, { r, due, posts: [] })
    map.get(k).posts.push(p)
  }
  return [...map.values()]
}
function notify(text, action = '') {
  clearTimeout(timer)
  toast.innerHTML = esc(text) + action
  timer = setTimeout(() => toast.replaceChildren(), 9000)
}
async function api(path, body) {
  const res = await fetch(
    '/' + path,
    body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : {},
  )
  const value = await res.json()
  if (!res.ok) throw Error(value)
  return value
}
function fail(e) {
  error.textContent = e.message || 'Growth could not connect. Please retry.'
  error.scrollIntoView({ block: 'nearest' })
}
async function refresh(force = false) {
  const n = ++serial,
    next = await api('dashboard')
  if (n !== serial) return
  if (
    !force &&
    (locked ||
      dirty ||
      editing ||
      [...main.querySelectorAll('video')].some(v=>!v.paused) ||
      $('main details[open]') ||
      (main.contains(document.activeElement) &&
        ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)))
  ) {
    if (next.version !== data.version) changed = true
    return
  }
  if (!force && !changed && data.version === next.version) return
  const id = route === 'videos' && data && current()?.id
  const initial=!data
  data = next
  if(initial&&route==='videos')idx=Math.max(0,queue().findIndex(r=>r.id===Number(lastHash.split('/')[1])))
  changed = false
  if (id && queue().some((r) => r.id === id)) idx = queue().findIndex((r) => r.id === id)
  paint()
}
function period(n, offset = 0) {
  const { days: available, rows } = data.history
  const end = Date.parse(available.at(-1) || dateKey(Date.now())) - offset * day
  const keys = Array.from({ length: n }, (_, i) => dateKey(end - (n - i - 1) * day))
  const valid = keys.filter((k) => available.includes(k))
  const list = rows.filter((r) => r.day >= keys[0] && r.day <= keys.at(-1))
  const sum = (...events) =>
    valid.length ? list.reduce((a, r) => a + (events.includes(r.event) ? r.n : 0), 0) : null
  const series = (...events) =>
    keys.map((k) =>
      valid.includes(k)
        ? list.reduce((a, r) => a + (r.day === k && events.includes(r.event) ? r.n : 0), 0)
        : null,
    )
  const views = sum('checker', 'page'),
    scans = sum('complete'),
    checker = sum('checker')
  return {
    keys,
    list,
    valid,
    sum,
    views,
    scans,
    checker,
    downloads: sum('download'),
    rate: checker ? +((100 * scans) / checker).toFixed(1) : null,
    series,
  }
}
const val = (x) => (x == null ? '—' : x.toLocaleString())
function spark(seq) {
  const max = Math.max(...seq)
  if (!max || seq.filter((v) => v != null).length < 2) return ''
  return (
    '<svg class="spark" viewBox="0 0 120 40" preserveAspectRatio="none"><polyline fill="none" stroke="currentColor" stroke-width="2" points="' +
    seq
      .map((v, i) => (v == null ? '' : (i * 118) / (seq.length - 1) + ',' + (38 - (v / max) * 34)))
      .join(' ') +
    '"/></svg>'
  )
}
function metrics(n) {
  const now = period(n),
    prev = period(n, n)
  return (
    '<div class="metrics">' +
    [
      ['Page views', 'views', 'page', 'checker'],
      ['Completed scans', 'scans', 'complete'],
      ['Download clicks', 'downloads', 'download'],
    ]
      .map(([label, key, ...events]) => {
        const delta = now[key] - prev[key],
          compare = prev.valid.length === n && now.valid.length === n
        return `<div class="metric"><small>${label}</small><div class="number">${val(now[key])}</div>${spark(now.series(...events))}<small>${compare ? (delta > 0 ? '+' : '') + delta + ' vs prior ' + n + ' days' : now.valid.length ? 'Since ' + when(Date.parse(now.valid[0]) + day / 2, { month: 'short', day: 'numeric' }) : 'Awaiting data'}</small></div>`
      })
      .join('') +
    '</div>'
  )
}
function usersPanel() {
  // Activation deduplicates each browser for 30 days, so only show that window.
  const now = period(30),
    users = now.sum('activation'),
    from = '2026-12-28',
    sources = new Map()
  for (const r of now.list)
    if (r.event === 'activation') {
      const name = r.source.split(':')[0]
      sources.set(name, (sources.get(name) || 0) + r.n)
    }
  return panel(
    'Users · last 30 days',
    '<div class="number">' + val(users) + ' of 100</div>' +
      '<div class="bar"><span style="width:' + Math.min(100, users || 0) + '%"></span></div>' +
      [...sources]
        .sort((a, b) => b[1] - a[1])
        .map(([name, n]) => '<div class="row">' + esc(name) + '<strong>' + n + '</strong></div>')
        .join('') +
      '<p>Browsers that scanned a replay and opened a highlight, with analytics allowed. An estimate, not a count of people.' +
      (now.keys[0] < from ? ' Measured since Dec 28, 2026 UTC.' : '') + '</p>',
  )
}
function summaryRow({ r, posts, due }) {
  return `<a class="item" href="#calendar/${r.id}">${thumb(r)}<div class="grow"><h3>${title(r)}</h3><small>${when(due)} CT · ${posts.length === 3 ? 'All channels' : posts.map((p) => names[p.platform]).join(', ')}</small></div><div class="platforms">${posts.map((p) => icon(p.platform)).join('')}</div></a>`
}
function sprintSummary() {
  const week = period(7)
  const picks = review().slice(0,remaining()).map(r=>title(r)).join(' · ')
  const threads = data.items.filter(r => r.kind === 'Discussion' && r.status === 'Review' && r.url.includes('reddit.com/r/'))
  const [best] = placements().filter(({p})=>p.visits>0)
    .sort((a,b)=>b.p.completions-a.p.completions || b.p.visits-a.p.visits)
  const signal = best ? 'Most tracked activity · ' + esc(best.p.platform) + ' · ' + title(best.r) + ' · ' + best.p.visits + ' checker views · ' + best.p.completions + ' completions' : 'Waiting for tracked post visits.'
  const issue = week.checker >= 20 && week.scans / week.checker < .16 ? '<p>Check the scan form and errors. Fewer than 16% of checker views led to a completed scan.</p>' : ''
  const recent = placements().filter(({p}) => p.scheduled && Date.parse(p.due) <= Date.now() &&
    Date.parse(p.due) >= Date.now() - 7 * day)
  const measured = recent.filter(({p}) => p.insights?.views != null)
  const views = measured.length ? measured.reduce((sum,{p}) => sum + p.insights.views,0) : null
  const alerts = measured.filter(({p}) => p.insights.views === 0 &&
    Date.parse(p.insights.observedAt || p.insights.observed) - Date.parse(p.due) >= 2 * day)
    .map(({r,p}) => '<p>Zero views after 48 hours · ' + esc(p.platform) + ' · ' + title(r) + ' · Check visibility and restrictions.</p>').join('')
  const progress = '<p>Posts due in the past week · ' + new Set(recent.map(({r}) => r.id)).size +
    ' / 14 videos · ' + recent.length + ' / 42 placements · ' + val(views) + ' / 5,000 reported views (' +
    measured.length + ' measured)</p><p>' + val(week.sum('share')) + ' / 5 share actions</p>'
  return (picks ? '<p><a href="#videos">Recommended today</a> · '+picks+'</p>' : '') + details('7-day goals · ' + val(week.views) + ' / 100 page views · ' + val(week.scans) + ' / 20 scans',
    progress + alerts + '<p>' + signal + '</p>' + issue + '<a href="#outreach">Review up to ' + data.sprint.creators.length + ' creators</a> · <a href="#community">' + threads.length + ' Reddit drafts</a><p>Check timestamps and community rules before sharing. No automatic messages.</p>')
}
function learningReport(){
  const week=period(7)
  const sources=new Map()
  for(const row of week.list){
    if(!['checker','complete'].includes(row.event))continue
    const [channel,code]=row.source.split(':')
    const key=channel+(code?' · post links':' · no post ID')
    const counts=sources.get(key)||{checker:0,complete:0}
    counts[row.event]+=row.n
    sources.set(key,counts)
  }
  const channels=[...sources].sort((a,b)=>b[1].complete-a[1].complete||b[1].checker-a[1].checker)
    .map(([name,c])=>'<p>'+esc(name)+' · '+c.checker+' checker views · '+c.complete+' scans</p>').join('')
  const ranking=data.sprint.ranked.map(r=>'<p>'+esc(r.hook)+' · '+val(r.completions)+' scans · '+val(r.visits)+
    ' visits · '+val(r.views)+' social views · '+val(r.watch)+'s average watch · '+val(r.engagement)+'% reported engagement</p>').join('')
  const rows=placements().filter(({p})=>p.scheduled&&Date.parse(p.due)<=Date.now()).map(({r,p})=>
    '<tr><td>'+title(r)+' · '+esc(p.platform)+'</td>'+p.checkpoints.map(x=>'<td>'+val(x?.views)+'</td>').join('')+'</tr>').join('')
  return details('Weekly acquisition and video performance',
    '<h3>Last seven days · tracked sources</h3>'+(channels||'No recorded visits yet.')+
    '<h3>Video ranking · latest available measurements</h3>'+(ranking||'Waiting for post metrics.')+
    '<small>Scans and visits take priority. Watch time and interactions per view average reporting platforms only.</small>'+
    '<div class="scroll"><table><thead><tr><th>Views by post</th><th>24h</th><th>72h</th><th>7d</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+
    '<small>First observation within 24 hours after each milestone. A dash means no measurement.</small>')
}
const areas = {
  Studio: {studio:'Today',create:'Create new',videos:'Review queue',library:'Library',import:'Import replay'},
  Launch: {launch:'Queue',calendar:'Calendar',published:'Published'},
  Pulse: {pulse:'Overview',creators:'Creators',community:'Community',analytics:'Analytics',seo:'Search',social:'Social drafts',outreach:'All leads'}
}
const workspace = () => Object.keys(areas).find(k=>Object.hasOwn(areas[k],route))
const glyph = (name) => {
  const paths={
    Studio:'M3 5h18v14H3z M10 9l5 3-5 3z M6 2v3m12-3v3M6 19v3m12-3v3',
    Launch:'M3 10 21 3l-7 18-3-8-8-3z M11 13 21 3',
    Pulse:'M2 12h5l3-9 4 18 3-9h5'
  }
  return '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.7" aria-hidden="true"><path d="'+paths[name]+'"/></svg>'
}
function workspaceBar(name){
  const links=Object.entries(areas[name]).map(([key,label])=>`<a href="#${key}" ${route===key?'aria-current="page"':''}>${label}</a>`).join('')
  return `<div class="subnav ${name}"><strong>${glyph(name)}${name}</strong><div>${links}</div></div>`
}
const picksToday=()=>review().slice(0,remaining())
const issues=()=>placements().filter(({p})=>state(p)==='held'||(state(p)==='pending'&&Date.now()-Date.parse(p.due)>day))
function home(){
  const picks=picksToday(),jobs=placements(),attention=issues().length
  const waiting=jobs.filter(({p})=>['queued','scheduled','uploading'].includes(state(p))).length
  const next=attention?'launch':picks.length?'studio':review().length?'launch':'create'
  const headline=attention?attention+' posts need attention':picks.length===2?'Two videos to review':picks.length?'One video to review':remaining()?'Prepare your next video':'Today’s approvals are done'
  const action=attention?'Check queue':picks.length?'Review in Studio':remaining()?'Create in Studio':'View Launch'
  const wave=Array.from({length:85},(_,i)=>{
    const h=6+Math.abs(Math.sin(i*13))*34+150*Math.exp(-((i-37)**2)/34)+88*Math.exp(-((i-67)**2)/30)
    return '<path d="M'+(i*8)+' '+(115-h/2)+'v'+h+'"/>'
  }).join('')
  const cards=[
    ['Studio','Create and approve',review().length+' drafts ready','studio'],
    ['Launch','Schedule and distribute',waiting+' upcoming posts','launch'],
    ['Pulse','Analyze and grow',leadsLeft()+' creator drafts','pulse']
  ]
  return `<section class="spot"><svg class="wave" viewBox="0 0 680 230" aria-hidden="true">${wave}</svg>
    <div><time>${full(Date.now())}</time><h1>${headline}</h1>
    <p>${attention?'Check the affected accounts before scheduling more posts.':picks.length?'Preview, then queue for YouTube, TikTok and Instagram.':'Your publishing history is in Launch.'}</p>
    <a class="button primary" href="#${next}">${action} &nbsp; →</a></div>
    <div class="sleeves">${picks.map(r=>`<img alt="${title(r)}" src="/cover/${r.id}">`).join('')}</div></section>
    <div class="spaces">${cards.map(([name,caption,count,key])=>`<a class="space ${name}" href="#${key}"><div>${glyph(name)}<span>↗</span></div><h2>${name}</h2><p>${caption}</p><small>${count}</small></a>`).join('')}</div>
    <div class="row"><h2>Last 7 days</h2><a href="#pulse">View Pulse →</a></div>${metrics(7)}
    <div class="row"><small>${data.busy?'Daily update running':data.synced?'Traffic synced '+when(data.synced)+' CT':'Traffic sync pending'}</small><a href="#settings">Settings & activity</a></div>`
}
function studio(){
  const picks=picksToday()
  if(!picks.length)return head(remaining()?'No drafts waiting':'Daily goal reached','Your approvals and their status are in Launch.')+
    panel('Next steps','<div class="tabs"><a href="#launch">Check queue →</a><a href="#create">Create a video</a><a href="#videos">Review more</a></div>')
  return head('Today’s videos','Watch each preview. Approve the ones you want to publish.')+
    '<div class="pair">'+picks.map((r,i)=>`<section class="reel">
    <video preload="metadata" controls playsinline poster="/cover/${r.id}" src="/video/${r.id}" aria-label="${title(r)}"></video>
    <div><small>${esc(r.studio?.series||'Video')} ${r.studio?' · '+Math.ceil(r.studio.duration)+'s':''}</small>
    <h2>${title(r)}</h2><p>${r.studio?.tips.length?esc(r.studio.tips.join(' ')):r.studio?'Automatic checks passed':'Check footage and audio'}</p>
    <div class="tabs">${btn('single-'+r.id,'Approve','primary')}<a href="#videos/${r.id}">Review & edit</a></div>
    ${r.studio?btn('redo-'+r.id,'Try another hook'):''}</div></section>`).join('')+'</div>'+
    panel('Next available slots','<p>Public posts on YouTube Shorts and TikTok @clipspikeapp, and Instagram Reels @clipspike. Noon or 6 PM Central. Launch confirms each placement separately.</p>'+
    (picks.length===2&&picks.every(r=>r.studio)?btn('pair','Approve both & schedule →','primary'):'')+
    details('Preview captions and tracking links',picks.map(r=>'<h3>'+title(r)+'</h3>'+r.posts.map(p=>'<p><b>'+names[p.platform]+'</b> · '+esc(p.caption)+'</p>').join('')).join('')))
}
const examples={
    ranked:['Can you spot the surprise?','In this ranked sample, chat suddenly says no way.','Go back ten seconds and look for the first clue.','Where would you start the clip to keep the surprise?'],
    speedrun:['Where did the record run change?','In this speedrun sample, chat celebrates a world record.','Back up until you can see the timer.','Leave those last few seconds on screen in your final clip.'],
    tournament:['Would you show the ending first?','In this tournament sample, chat celebrates the champions.','Rewind until both teams still have a chance.','Start there and let your viewers guess who wins the match.']
  }
function createScreen(){
  return head('Create a draft','Choose a starting point. New videos always go to review.')+
    panel('Fill the review queue','<p>Generate up to two videos with the saved voice and purple theme. Studio keeps six automatic drafts ready.</p>'+btn('refill','Generate automatically','primary',review().filter(r=>r.studio).length>=6)+
    ' &nbsp; <a href="#videos">Browse drafts →</a>')+
    panel('Write a short video',`<form id="script"><label>1. Choose a sample <select name="sample">${Object.keys(examples).map(k=>'<option value="'+k+'">'+k+'</option>').join('')}</select></label>
    <label>2. Format <select name="series">${['Finding Hidden Clips','Streamer Hacks','Chat Detective','Before vs. After','ClipSpike Tutorials'].map((s,i)=>'<option value="'+i+'">'+s+'</option>').join('')}</select></label>
    <p>3. Edit the four spoken lines. Aim for 32–41 words total.</p>
    ${examples.ranked.map((line,i)=>`<label>${['Opening','Context','Action','Payoff'][i]}<input name="scriptLine" required minlength="8" maxlength="${i?90:48}" value="${esc(line)}"></label>`).join('')}
    <details class="panel"><summary>Advanced · on-screen headings</summary><p>Leave blank for automatic titles.</p>
    ${['Opening line','Chat reaction','Find the setup','Choose your cut'].map((h,i)=>'<label>Scene '+(i+1)+'<input name="sceneHead" maxlength="40" placeholder="'+h+'"></label>').join('')}</details>
    <p id="wordcount"></p><button class="primary">Render preview →</button></form>`)+
    details('Advanced sources','<p><a href="#import">Queue a Twitch replay</a> for timestamp analysis. This does not grant permission to reuse footage.</p><p>For footage you have permission to use, place MP4, MOV, MKV or WebM files in growth/data/approved. The next daily run prepares drafts.</p><a href="#settings">Manage daily run →</a>')
}
function library(){
  return head('Library','Review drafts, recover skipped videos or check distribution.')+videos().map(r=>
    `<section class="item">${thumb(r)}<div class="grow"><h3>${title(r)}</h3><small>${esc(r.status)}</small></div><a href="/video/${r.id}" download>Download</a>
    ${r.status==='Skipped'?btn('restore-'+r.id,'Restore'):review().includes(r)?'<a href="#videos/'+r.id+'">Review →</a>':'<a href="#calendar/'+r.id+'">Details →</a>'}</section>`).join('')
}
let channelFilter=preference('channel')==='all'?'':preference('channel')
function launch(){
  const history=route==='published'
  const rows=placements().filter(({p})=>(state(p)==='published')===history&&(!channelFilter||p.platform===channelFilter))
  if(history)rows.reverse()
  const list=group(rows).map(g=>panel(title(g.r),'<p>'+when(g.due)+' CT</p>'+
    g.posts.map(p=>'<div class="row job"><span>'+names[p.platform]+'</span>'+status(p)+'</div>').join('')+
    '<div class="tabs"><a href="#calendar/'+g.r.id+'">Details →</a>'+
    (g.r.posts.every(p=>p.state==='queued')?btn('undo-'+g.r.id,'Undo approval'):'')+'</div>')).join('')
  return head(history?'Published':'Publishing queue',history?'Confirmed through platform metrics. Other posts stay in Queue.':'Approve in Studio. The publisher reserves available slots and records confirmations.', '<a class="button primary" href="#studio">Review videos →</a>')+
    '<div class="tabs">'+[['','All accounts'],...Object.entries(names)].map(([k,n])=>btn('channel-'+k,n,k===channelFilter?'active':'')).join('')+'</div>'+
    (issues().length&&!history?'<div class="notice">Check held or overdue posts in <a href="#calendar">Calendar</a> before retrying.</div>':'')+
    (list||panel(history?'No verified posts yet':'Queue clear',history?'Check the queue for pending confirmations.':'Your next approved video will appear here.'))+
    details('Account destinations & scheduling','<p>Automatic slots at noon and 6 PM Central. These links open the configured accounts. Sign-in is checked at upload.</p>'+data.destinations.map(p=>'<p>'+external(p.url,esc(p.name))+'</p>').join(''))
}
function pulse(){
  const week=period(7),leads=leadsLeft()
  const counts={}
  for(const {p} of placements())if(p.insights?.views!=null)counts[p.platform]=(counts[p.platform]||0)+p.insights.views
  const top=Object.entries(counts).sort((a,b)=>b[1]-a[1])[0]
  return head('Growth overview','Last 7 days · consented site activity','<a class="button" href="#analytics">Detailed analytics →</a>')+usersPanel()+metrics(7)+
    panel('What to try next','<p>'+(top?.[1]?names[top[0]]+' leads with '+val(top[1])+' reported views across tracked posts. ':'')+
    (week.scans==null?'Wait for the next traffic sync.':week.scans?'Check which sources led to completed scans.':'Try a direct invitation to scan a replay, then check completions.')+'</p><div class="tabs"><a class="button primary" href="#creators">'+(leads?'Review '+leads+' creators':'Creator reviews')+' →</a><a href="#community">Community drafts</a><a href="#seo">Search ideas</a></div>')+
    learningReport()+sprintSummary()+raw('Search Console',data.seo)
}
function creatorReviews(){
  return data.items.filter(x=>x.kind==='Creator'&&['Skipped','Contacted'].includes(x.status)&&localDay(x.updated.replace(' ','T')+'Z')===data.today).length
}
function leadsLeft(){return Math.min(data.sprint.creators.length,Math.max(0,5-creatorReviews()))}
function contactOptions(r){
  const options=r.contacts||[]
  const best=options.find(p=>p.preferred)||options.find(p=>!p.closed)
  const evidence=p=>p.manualClosed?'Skipped manually':p.name==='Email'?'Listed email':({
    composer:'Message box available',request:'Message requests available',button:'Message button visible',
    restricted:'DMs restricted',unavailable:'Account unavailable',unknown:'Could not verify',login:'Account access required'
  }[p.signal]||'Check pending')
  const open=(p,primary=false)=>{
    const mail=p.name==='Email'
    const label=(mail?'Email':'Open '+esc(p.name))+' ↗'
    const href=esc(p.url)
    if(!(mail?/^mailto:[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,24}$/i.test(p.url):p.url.startsWith('https://')))return ''
    return `<a class="button ${primary?'primary':''}" href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`
  }
  const row=(p,primary=false)=>`<div class="contactline">${p.closed?'<b>'+esc(p.name)+'</b>':open(p,primary)}<span>${esc(p.handle)}<br><small>${evidence(p)}${p.checkedAt&&!p.manualClosed?' · '+when(p.checkedAt)+' CT':''}</small></span>
    ${btn('availability-'+r.id+'-'+options.indexOf(p),p.closed?'Restore':p.name==='Email'?'Unavailable':'DMs closed')}</div>`
  const rest=options.filter(p=>p!==best)
  const hint=best?(best.signal==='login'?'This platform needs account access before Pulse can check messages.':best.name==='Email'?'Use the listed contact address only for relevant inquiries.':['composer','request'].includes(best.signal)?'Messaging was available at the last check. Nothing has been sent.':'Pulse skips confirmed restrictions. Access for this profile is unverified.'):
    options.length?'All listed contacts are marked unavailable. Restore one below or skip this creator.':
    r.contactsChecked?'No direct contact listed. Skip this creator or check again later.':'Contact lookup pending. The next daily run will check public links.'
  return (best?row(best,true):'')+'<small>'+hint+'</small>'+
    (rest.length?'<details><summary>Other contacts ('+rest.length+')</summary>'+rest.map(p=>row(p)).join('')+'</details>':'')
}
const contactPanel=r=>'<div class="contacts" id="contacts-'+r.id+'">'+contactOptions(r)+'</div>'
function creators(){
  const reviewed=creatorReviews()
  const ids=data.sprint.creators,r=reviewed>=5?null:data.items.find(x=>ids.includes(x.id))
  if(reviewed>=5)return head('Daily reviews complete','You reviewed five creators today. More are available in All leads.')+'<a href="#outreach">All leads →</a>'
  if(!r)return head('Creator reviews','No suggested messages left. The next discovery run will check for more.')+'<a href="#outreach">All leads →</a>'
  const times=[...new Set(r.draft.match(/https:\/\/www\.twitch\.tv\/videos\/\d+\?t=\d+s/g))]
  return head('Creator '+(reviewed+1)+' of '+Math.min(5,reviewed+ids.length),'Check the moments, edit your message, then contact the creator yourself. Nothing is sent automatically.')+
    panel(esc(r.title),'<div class="tabs">'+times.map(u=>external(u,new Date(Number(u.split('=')[1].slice(0,-1))*1000).toISOString().slice(11,19))).join('')+'</div>'+
    `<label>Message<textarea rows="7" id="draft-${r.id}">${esc(r.draft)}</textarea></label>
    <div class="tabs">${btn('copy-'+r.id,'Copy message')}</div>
    ${contactPanel(r)}
    <div class="tabs">
    ${btn('contact-'+r.id,'Mark contacted')}${btn('pass-'+r.id,'Skip')}</div>`)+
    '<a href="#outreach">All leads & saved drafts →</a>'
}
function editor(r) {
  const m = r.studio
  const script = m
    ? `<div class="divider"></div><h3>Voiceover</h3><p>Regenerate after changing narration. Check that the scene headings and captions still match.</p>
 <select id="hook" aria-label="Opening suggestions">${[...new Set([m.lines[0], ...m.hooks])].map((h) => '<option>' + esc(h) + '</option>').join('')}</select>
 ${m.lines.map((line, j) => `<label>${j ? 'Scene ' + (j + 1) : 'Opening line'}<textarea class="line" maxlength="${j ? 100 : 56}">${esc(line)}</textarea></label>`).join('')}${btn('render', 'Regenerate preview')}`
    : ''
  const split = r.posts.every((p) => r.draft.includes(p.platform + ' — '))
  return (
    script +
    '<div class="divider"></div><h3>Captions</h3><p>Unique tracking links are added when uploading.</p>' +
    (split
      ? r.posts
          .map(
            (p) =>
              `<label>${names[p.platform]}<textarea class="caption" data-platform="${p.platform}">${esc(
                r.draft
                  .split('\n\n')
                  .find((l) => l.startsWith(p.platform + ' — '))
                  ?.slice(p.platform.length + 3),
              )}</textarea></label>`,
          )
          .join('')
      : `<label>Post text<textarea class="caption">${esc(r.draft)}</textarea></label>`) +
    '<div class="actions">' +
    btn('cancel', 'Cancel') +
    btn('save', 'Save captions', 'primary') +
    '</div>'
  )
}
function content() {
  const items = queue()
  idx = Math.max(0, Math.min(idx, items.length - 1))
  const r = items[idx],
    m = r?.studio
  const filters = [
    'All',
    ...new Set(
      review()
        .filter((x) => x.studio)
        .map((x) => x.studio.series),
    ),
    'Earlier',
  ]
  const top = head(
    'Review queue',
    remaining() ? remaining() + ' more for today · All drafts remain available.' : 'Daily goal met. Additional approvals fill future slots.',
    `<select id="filter" aria-label="Filter videos">${filters.map((f) => `<option ${filter === f ? 'selected' : ''} value="${esc(f)}">${esc(f === 'All' ? 'All videos' : f === 'Earlier' ? 'Earlier videos' : f)}</option>`).join('')}</select>`,
  )
  if (!r)
    return (
      top +
      panel(
        'Nothing left in this queue',
        '<p>Choose another filter or check the calendar.</p><a href="#calendar">View calendar →</a>',
      )
    )
  return (
    top +
    `<article class="panel studio" id="video-${r.id}">
 <div class="row heading"><div class="eyebrow">${esc(m?.series || 'Earlier video')}</div>
 <div class="tabs">${btn('prev', '←', '', idx === 0)}<span>${idx + 1} of ${items.length}</span>${btn('next', '→', '', idx === items.length - 1)}</div></div>
 <div class="stage"><div class="player"><video playsinline controls preload="metadata" aria-label="${title(r)}" ${m ? 'poster="/cover/' + r.id + '"' : ''} src="/video/${r.id}"></video></div>
 <div class="info"><h2>${title(r)}</h2>${m ? `<p>${m.duration.toFixed(1)} s · 1080p · Quality checks ${m.score}/100</p>` : ''}
 ${
   editing
     ? editor(r)
     : `
 <div class="divider"></div><h3>Estimated posting times</h3><p class="fine">Central time · Confirmed times appear in Calendar.</p>
 ${r.posts.map((p) => `<div class="channel">${icon(p.platform)}${esc(p.name)}<time>${when(p.estimate)}</time></div>`).join('')}
 <div class="divider"></div>
 ${m?.tips.length ? `<p>${esc(m.tips.join(' '))}</p>` : ''}
 <p>Approval queues public posts on all three accounts. Only approve footage you can share.</p>
 <small class="hide-small">Space to play · ← → to browse · E to edit · S to skip · A twice to approve</small>`
 }
 </div></div>${editing ? '' : `<footer class="actions">${btn('skip', 'Skip')}${btn('edit', 'Edit')}${btn('approve', 'Approve & schedule', 'primary')}</footer>`}
 ${m ? '<a class="fine" download="clipspike-' + r.id + '.jpg" href="/cover/' + r.id + '">Download cover ↓</a>' : ''}</article>`
  )
}
function postDetails({ r, posts, due }) {
  const allQueued = r.posts.every((p) => p.state === 'queued')
  return (
    `<section class="panel"><div class="item">${thumb(r)}<div class="grow"><h3>${title(r)}</h3><p>${posts.some((p) => state(p) === 'queued') ? 'Estimated · ' : ''}${when(due)} CT</p></div>${allQueued ? btn('undo-' + r.id, 'Undo approval') : ''}</div>` +
    posts
      .map((p) => {
        const receipt = p.note?.match(/https:\/\/[^\s]+/)?.[0]
        return `<div class="post"><div class="row"><div class="platforms">${icon(p.platform)}${esc(p.name)}</div>${status(p)}</div>
 ${p.state === 'held' ? '<p class="danger">' + esc(p.note) + '</p>' : ''}
 <details><summary>Post details</summary><p>${esc(p.caption)}</p>
 <p>${esc(p.note)}</p><p>${esc(
   Object.entries(p.insights || {})
     .map(([k, v]) => k + ' ' + v)
     .join(' · ') || 'Engagement unavailable',
 )}</p>
 ${external(receipt, 'View post')} &nbsp; ${external(p.url, 'Open scheduler')}</details></div>`
      })
      .join('') +
    '</section>'
  )
}
function calendar() {
  const jobs = placements(),
    focus = Number(location.hash.split('/')[1]),
    list = week === null
  const groups = group(
    jobs.filter(({ r, due }) => (!focus || r.id === focus) && (list || chosen === localDay(due))),
  )
  const weekTabs = list
    ? ''
    : `<div class="row heading">${btn('weekBack', '← Previous')}<strong>${when(week + day / 2, { month: 'short', day: 'numeric' })} – ${when(week + 6.5 * day, { month: 'short', day: 'numeric' })}</strong>${btn('weekNext', 'Next →')}</div><div class="week">` +
      Array.from({ length: 7 }, (_, j) => {
        const stamp = week + j * day,
          k = dateKey(stamp),
          n = group(jobs.filter((x) => localDay(x.due) === k)).length
        return btn(
          'day-' + k,
          when(stamp + day / 2, { weekday: 'short' }) +
            '<b>' +
            Number(k.slice(-2)) +
            '</b><small>' +
            n +
            ' post' +
            (n === 1 ? '' : 's') +
            '</small>',
          chosen === k ? 'active' : '',
        )
      }).join('') +
      '</div>'
  return (
    head(
      'Calendar',
      'Central time · Publication is confirmed when platform insights arrive.',
      `<div class="tabs">${btn('list', 'List', list ? 'active' : '')}${btn('week', 'Week', list ? '' : 'active')}</div>`,
    ) +
    (focus ? '<p><a href="#calendar">← All posts</a></p>' : '') +
    weekTabs +
    (groups.map(postDetails).join('') || empty('No posts scheduled here.'))
  )
}
function analytics() {
  const a = period(days),
    series = a.series('page', 'checker'),
    max = Math.max(...series, 1)
  const bySource = new Map()
  for (const r of a.list)
    if (['page', 'checker'].includes(r.event)) {
      const k = r.source.split(':')[0]
      bySource.set(k, (bySource.get(k) || 0) + r.n)
    }
  const releases = placements().filter(
    ({ p }) => p.scheduled && Date.parse(p.due) <= Date.now() && Date.parse(p.due) >= Date.now() - days * day,
  )
  const grouped = new Map()
  for (const { r, p } of releases) {
    const row = grouped.get(r.id) || [title(r), null, null, null, null, null]
    if (p.insights?.views != null) row[1] = (row[1] || 0) + p.insights.views
    if (a.valid.length && dateKey(p.due) <= a.valid.at(-1)) {
      const match = a.list.filter((x) => x.source === p.platform + ':' + p.code)
      for (const [j, k] of ['checker', 'scan', 'complete', 'download'].entries())
        row[j + 2] = (row[j + 2] || 0) + match.filter((x) => x.event === k).reduce((sum, x) => sum + x.n, 0)
    }
    grouped.set(r.id, row)
  }
  for (const { r, p } of placements()) {
    if (p.scheduled && Date.parse(p.due) > Date.now() && !grouped.has(r.id)) {
      grouped.set(r.id, [
        title(r) + '<br><small>Scheduled · ' + when(p.due) + ' CT</small>',
        null,
        null,
        null,
        null,
        null,
      ])
    }
  }
  const rows = [...grouped.values()].sort(
    (a, b) => (desc ? -1 : 1) * (sort ? (a[sort] ?? -1) - (b[sort] ?? -1) : a[0].localeCompare(b[0])),
  )
  const table =
    '<div class="scroll"><table><thead><tr>' +
    ['Video', 'Social views', 'Visits', 'Scan clicks', 'Completed', 'Downloads']
      .map(
        (label, j) => '<th>' + btn('sort-' + j, label + (sort === j ? (desc ? ' ↓' : ' ↑') : '')) + '</th>',
      )
      .join('') +
    '</tr></thead><tbody>' +
    rows
      .map((r) => '<tr>' + r.map((v, j) => '<td>' + (j ? val(v) : v) + '</td>').join('') + '</tr>')
      .join('') +
    '</tbody></table></div>'
  const winners = (field) => {
    const scores = new Map()
    for (const { r, p } of releases) {
      const k = field(r, p)
      if (!scores.has(k)) scores.set(k, { videos: new Set(), wins: 0, visits: 0 })
      const group = scores.get(k)
      group.videos.add(r.id)
      for (const x of a.list.filter((x) => x.source === p.platform + ':' + p.code)) {
        if (x.event === 'complete') group.wins += x.n
        if (x.event === 'checker') group.visits += x.n
      }
    }
    const eligible = [...scores].filter(([, v]) => v.visits >= 20).sort((a, b) => b[1].wins - a[1].wins)
    return eligible.length >= 2 && eligible[0][1].wins > eligible[1][1].wins
      ? eligible[0][0] + ' · ' + eligible[0][1].wins + ' completions'
      : 'Waiting for more data'
  }
  return (
    head(
      'Analytics',
      `Consented activity · ${a.valid.length} of ${days} days available · UTC through ${a.valid.at(-1) || '—'}`,
      '<div class="tabs">' +
        [7, 30, 90].map((n) => btn('range-' + n, n + ' days', days === n ? 'active' : '')).join('') +
        '</div>',
    ) +
    usersPanel() +
    metrics(days) +
    `<div class="columns">` +
    panel(
      'Daily page views',
      '<p>Checker visits to completed scans · ' +
        (a.rate == null ? '—' : a.rate + '%') +
        '</p><div class="chart">' +
        (!a.views
          ? empty(a.valid.length ? 'No page views recorded in this period.' : 'Waiting for analytics.')
          : series
              .map(
                (v, i) =>
                  `<div title="${a.keys[i]} · ${val(v)}" style="height:${v == null ? 0 : Math.max(1, (v / max) * 100)}%"></div>`,
              )
              .join('')) +
        '</div><div class="row"><small>' +
        a.keys[0] +
        '</small><small>' +
        a.keys.at(-1) +
        '</small></div>',
    ) +
    panel(
      'Traffic sources',
      '<p>Page views</p>' +
        ([...bySource]
          .sort((a, b) => b[1] - a[1])
          .map(
            ([k, n]) =>
              `<div class="row">${esc(k)}<strong>${n}</strong></div><div class="bar"><span style="width:${(100 * n) / a.views}%"></span></div>`,
          )
          .join('') || empty('No recorded traffic.')),
    ) +
    '</div>' +
    panel(
      'Video comparison',
      '<p>Recent and upcoming posts. Dashes indicate unavailable results. Social views are the latest reported totals across available channels. Site actions use tracked links. Downloads count clicks.</p>' +
        (rows.length ? table : empty('Results appear after your first scheduled time.')),
    ) +
    panel(
      'Leaders by completed scans',
      '<p>Requires two entries with at least 20 checker visits each and a clear lead.</p>' +
        [
          ['Video', (r) => title(r)],
          ['Platform', (r, p) => names[p.platform]],
          ['Series', (r) => esc(r.studio?.series || 'Earlier videos')],
        ]
          .map(([k, fn]) => '<div class="item"><b>' + k + '</b> ' + winners(fn) + '</div>')
          .join(''),
    ) +
    raw('Search · Google Search Console', data.seo) +
    raw('Detailed traffic report', data.traffic)
  )
}
function secondary() {
  if (route === 'settings')
    return (
      head('Settings & activity', 'Jobs run locally while your Mac is online.') + preferences() +
      panel(
        'Automations',
        '<p>Draft generation runs at 7 a.m. Scheduling checks run every four hours for noon and 6 p.m. Central slots. Keep Codex open and Chrome signed in. Engagement sync runs at 9:30 a.m.</p>' +
          btn('run', data.busy ? 'Running…' : 'Run now', 'primary', data.busy),
      ) +
      panel(
        'Publishing accounts',
        data.destinations.map((p) => '<p>' + external(p.url, esc(p.name)) + '</p>').join(''),
      ) +
      raw('Latest report', data.report) +
      raw(
        'Replay queue',
        data.jobs
          .map((j) => j.id + ' · ' + j.owner + ' · ' + j.state + ' · ' + j.attempts + ' attempts')
          .join('\n') || 'No jobs',
      ) +
      details(
        'Activity log',
        data.items
          .filter((i) => i.status !== 'Review')
          .map(
            (r) =>
              '<p>' +
              esc(r.kind + ' · ' + r.status + ' · ' + r.title) +
              (r.posts ? ' <a href="#calendar/' + r.id + '">Calendar</a>' : '') +
              (r.status === 'Skipped' ? btn('restore-' + r.id, 'Restore') : '') +
              '</p>',
          )
          .join('') || 'No changes yet.',
      )
    )
  if (route === 'import')
    return (
      head('Create', 'Import a public Twitch replay for the next run.') +
      panel(
        'Import VOD',
        '<form id="import"><label>Twitch VOD link or ID<input name="vod" required placeholder="https://www.twitch.tv/videos/…"></label><button class="primary">Queue replay</button></form><p>Review timestamps before using a clip. Only share footage you have permission to use.</p><a href="#settings">Replay queue & run now →</a>',
      )
    )
  const [label, kind] = other[route]
  return (
    head(
      label,
      'Saving drafts here never sends or publishes them.',
      route === 'community'
        ? external('https://www.reddit.com/search/?q=twitch%20clipper%20OR%20%22edit%20vods%22%20OR%20%22twitch%20highlights%22%20OR%20%22free%20AI%20clipping%22&sort=new&t=week', 'Search Reddit')
        : '',
    ) +
    (data.items
      .filter((r) => r.kind === kind)
      .sort((a,b)=>Number(b.status==='Review')-Number(a.status==='Review') || (route==='outreach' ? Number(data.sprint.creators.includes(b.id))-Number(data.sprint.creators.includes(a.id)) : 0) || (route==='community' ? Number(b.url.includes('reddit.com/r/'))-Number(a.url.includes('reddit.com/r/')) : 0) || b.score-a.score || b.id-a.id)
      .map((r,i) =>
        panel(
          (r.status==='Review' && (route==='outreach' && data.sprint.creators.includes(r.id) || route==='community' && i<3 && r.url.includes('reddit.com/r/')) ? 'Suggested · ' : '') + esc(r.title),
          `${r.kind==='Creator'?contactPanel(r):'<p>'+external(r.url,'Open source')+'</p>'}<textarea id="draft-${r.id}" aria-label="Draft">${esc(r.draft)}</textarea><div class="tabs">
 <select id="status-${r.id}" aria-label="Status">${['Review', 'Approved', 'Contacted', 'Published', 'Skipped'].map((k) => '<option ' + (k === r.status ? 'selected' : '') + '>' + k + '</option>').join('')}</select>
 ${btn('write-' + r.id, 'Save', 'primary')}${btn('copy-' + r.id, 'Copy draft')}</div>`,
        ),
      )
      .join('') || empty('Nothing here yet.'))
  )
}
function paint() {
  armed = 0
  const area=workspace()
  document.title=(area|| (route==='settings'?'Settings':'Home'))+' · ClipSpike Hub'
  document.querySelectorAll('nav a').forEach(a=>{
    const active=a.hash==='#'+(area?.toLowerCase()||route)
    a.classList.toggle('active',active)
    if(active)a.setAttribute('aria-current','page')
    else a.removeAttribute('aria-current')
  })
  const screens={today:home,studio,library,create:createScreen,launch,published:launch,pulse,creators,videos:content,calendar,analytics}
  main.innerHTML=(area?workspaceBar(area):'')+(screens[route]||secondary)()
  if(route==='create'){
    const f=$('#script').elements
    f.sample.value=f.sample.dataset.last=preference('sample')
    f.series.value=preference('series')
    ;[...f.scriptLine].forEach((x,i)=>x.value=examples[f.sample.value][i])
    wordCount()
  }
}
function wordCount(){
  const count=[...main.querySelectorAll('[name=scriptLine]')].map(x=>x.value).join(' ').trim().split(/\s+/).filter(Boolean).length
  $('#wordcount').textContent=count+' words · '+(count>=32&&count<=41?'Ready to render':'Aim for 32–41')
}
main.addEventListener('play',e=>{
  for(const v of main.querySelectorAll('video'))if(v!==e.target)v.pause()
},true)
let lastHash = ''
function go() {
  if (locked) {
    history.replaceState(null, '', lastHash || '#today')
    return
  }
  if (dirty && !confirm('Discard your unsaved edits?')) {
    history.replaceState(null, '', lastHash || '#today')
    return
  }
  lastHash = location.hash || '#'+(location.pathname.slice(1)||'today')
  const key = lastHash.slice(1).split('/')[0]
  route = ['settings', ...Object.values(areas).flatMap(Object.keys)].includes(key)
    ? key
    : 'today'
  dirty = editing = false
  week = null
  chosen = ''
  filter = 'All'
  idx = 0
  $('#more').open = false
  if(data&&route==='videos')idx=Math.max(0,queue().findIndex(r=>r.id===Number(lastHash.split('/')[1])))
  if (data) paint()
  window.scrollTo(0, 0)
}
window.addEventListener('hashchange', go)
function leave() {
  if (dirty && !confirm('Discard your unsaved edits?')) return false
  editing = dirty = false
  return true
}
function reviewBody(r, status, draft = r.draft) {
  return {
    id: r.id,
    code: r.code,
    status,
    draft,
    publishVideo: !!r.posts && status === 'Approved',
    previous: { status: r.status, draft: r.draft, code: r.code },
  }
}
function copyText() {
  return [...main.querySelectorAll('.caption')]
    .map(
      (el) => (el.dataset.platform ? el.dataset.platform + ' — ' : '') + el.value.trim().replace(/\n+/g, ' '),
    )
    .join('\n\n')
}
async function perform(action) {
  const r = current(),
    [cmd, key] = action.split('-'),
    id = Number(key),
    record = data.items.find((row) => row.id === id)
  if(cmd==='availability'&&record?.kind==='Creator'){
    const p=record.contacts[Number(action.split('-')[2])]
    if(!p)return
    const next=await api('contact-state',{id,url:p.url,closed:!p.closed})
    Object.assign(record,next)
    // Do not re-render the editor or advance the review queue when switching networks.
    $('#contacts-'+id).innerHTML=contactOptions(record)
    notify(p.closed?'Contact restored.':'Contact skipped for this creator.')
    return
  }
  if(cmd==='channel'){channelFilter=key;paint();return}
  if(action==='pair'||cmd==='single'){
    if(route!=='studio')return
    const selected=picksToday().filter(x=>action==='pair'||x.id===id)
    if(selected.length!==(action==='pair'?2:1))throw Error('Reload to see the current previews.')
    const bodies=selected.map(x=>reviewBody(x,'Approved'))
    if(cmd==='channel'){channelFilter=key;paint();return}
  if(action==='pair')await api('approve-pair',{rows:bodies})
    else await api('review',bodies[0])
    await refresh(true)
    notify('Queued for all three accounts. Undo in Launch before uploading starts.')
    channelFilter=''
    location.hash='launch'
    return
  }
  if(cmd==='redo'&&route==='studio'&&record?.studio){
    const lines=record.studio.lines.slice()
    const before=lines[0]
    lines[0]=record.studio.hooks.find(h=>h!==before)||'Where would you start this clip?'
    await api('regenerate',{id,lines,draft:record.draft.replaceAll(before,()=>lines[0]),previous:reviewBody(record,'Review').previous})
    await refresh(true)
    notify('New opening ready for review.')
    return
  }
  if(action==='refill'){
    const added=await api('refill',{})
    await refresh(true)
    notify(added.length+' new drafts in Studio.')
    return
  }
  if(['contact','pass'].includes(cmd)&&route==='creators'){
    await api('review',reviewBody(record,cmd==='contact'?'Contacted':'Skipped',$('#draft-'+id).value))
    dirty=false
    await refresh(true)
    notify('Saved locally. No message sent.')
    return
  }
  if (['prev', 'next', 'cancel'].includes(action)) {
    if (!leave()) return
    if (action !== 'cancel')
      idx = Math.max(0, Math.min(queue().length - 1, idx + (action === 'next' ? 1 : -1)))
  } else if (action === 'edit') editing = true
  else if (['approve', 'skip', 'save', 'render'].includes(action)) {
    if (!r || route !== 'videos') return
    if (action === 'save' || action === 'render') {
      const lines = [...main.querySelectorAll('.line')].map((x) => x.value.trim())
      let draft = copyText()
      if (action === 'render') {
        if (lines[0] !== r.studio.lines[0]) draft = draft.replaceAll(r.studio.lines[0], () => lines[0])
        await api('regenerate', { id: r.id, lines, draft, previous:reviewBody(r,'Review').previous })
      } else {
        if (lines.some((l, i) => l !== r.studio.lines[i]))
          throw Error('Regenerate the video before saving a changed script.')
        await api('review', reviewBody(r, 'Review', draft))
      }
      dirty = editing = false
      notify(action === 'render' ? 'Preview regenerated. Still in review.' : 'Captions saved.')
    } else {
      if (editing) return
      await api('review', reviewBody(r, action === 'approve' ? 'Approved' : 'Skipped'))
      notify(
        action === 'approve' ? 'Queued for three accounts.' : 'Video skipped.',
        btn((action === 'approve' ? 'undo-' : 'restore-') + r.id, 'Undo'),
      )
    }
    await refresh(true)
    window.scrollTo(0, 0)
    return
  } else if (cmd === 'undo' || cmd === 'restore') {
    if (!record || !leave()) return
    if (cmd === 'undo') await api('undo', { id, code: record.code })
    else await api('review', reviewBody(record, 'Review'))
    notify('Returned to review.')
    await refresh(true)
    return
  } else if (cmd === 'range') days = id
  else if (cmd === 'sort') {
    desc = sort === id ? !desc : true
    sort = id
  } else if (action === 'list' || action === 'week') {
    if (location.hash.includes('/')) {
      history.replaceState(null, '', '#calendar')
      lastHash = '#calendar'
    }
    const d = Date.parse(localDay(Date.now()))
    week = action === 'list' ? null : d - ((new Date(d).getUTCDay() + 6) % 7) * day
    chosen = dateKey(d)
  } else if (action === 'weekBack' || action === 'weekNext') {
    week += (action === 'weekNext' ? 7 : -7) * day
    chosen = dateKey(week)
  } else if (cmd === 'day') chosen = action.slice(4)
  else if (cmd === 'write') {
    const status = $('#status-' + id).value,
      draft = $('#draft-' + id).value
    await api('review', reviewBody(record, status, draft))
    Object.assign(record, { status, draft })
    dirty = data.items.some(
      (item) =>
        $('#draft-' + item.id) &&
        ($('#draft-' + item.id).value !== item.draft || $('#status-' + item.id).value !== item.status),
    )
    notify('Draft saved locally.')
    return
  } else if (cmd === 'copy') {
    await navigator.clipboard.writeText($('#draft-' + id).value)
    notify('Draft copied.')
    return
  } else if (cmd === 'run') {
    await api('run', {})
    notify('Daily run started.')
    await refresh(true)
    return
  }
  paint()
}
async function act(action, button) {
  if (locked || !data) return
  locked = true
  error.textContent = ''
  const label = button?.textContent
  main.inert = true
  if (button) {
    button.disabled = true
    button.textContent = ['render','refill'].includes(action)||action.startsWith('redo-') ? 'Rendering…' : 'Working…'
  }
  try {
    await perform(action)
  } catch (e) {
    fail(e)
  } finally {
    locked = false
    main.inert = false
    if (button?.isConnected) {
      button.disabled = false
      button.textContent = label
    }
  }
}
document.addEventListener('click', (e) => {
  armed = 0
  if (!$('#more').contains(e.target)) $('#more').open = false
  const b = e.target.closest('[data-do]')
  if (b) act(b.dataset.do, b)
})
main.addEventListener('input', (e) => {
  if (e.target.id !== 'filter'&&!e.target.dataset.pref) dirty = true
  if(route==='create' && e.target.name==='scriptLine') wordCount()
})
main.addEventListener('change', (e) => {
  if(e.target.dataset.pref){
    const key=e.target.dataset.pref
    try{localStorage.setItem('hub.'+key,e.target.value)}catch{fail(Error('Allow local storage to save workspace defaults.'));return}
    if(key==='channel')channelFilter=e.target.value==='all'?'':e.target.value
    if(key==='period')days=Number(e.target.value)
    notify('Default saved on this device.')
    return
  }
  if(e.target.name==='sample'&&route==='create'){
    const select=e.target
    const inputs=[...main.querySelectorAll('[name=scriptLine]')]
    const old=select.dataset.last||'ranked'
    if(inputs.some((x,i)=>x.value!==examples[old][i])&&!confirm('Replace the four lines with the new sample script?')){
      select.value=old
      return
    }
    select.dataset.last=select.value
    inputs.forEach((x,i)=>x.value=examples[select.value][i])
    wordCount()
  }
  if (e.target.id === 'filter') {
    if (!leave()) {
      e.target.value = filter
      return
    }
    filter = e.target.value
    idx = 0
    paint()
  }
  if (e.target.id === 'hook') {
    $('.line').value = e.target.value
    dirty = true
  }
})
main.addEventListener('submit', async (e) => {
  e.preventDefault()
  if (locked) return
  locked = true
  try {
    if(e.target.id==='script'){
      const f=e.target.elements
      e.target.inert=true
      const submit=e.target.querySelector('button')
      submit.textContent='Rendering preview…'
      try{
        const id=await api('create-video',{sample:f.sample.value,seriesId:Number(f.series.value),headings:[...f.sceneHead].map(x=>x.value.trim()),lines:[...f.scriptLine].map(x=>x.value.trim())})
        dirty=false
        await refresh(true)
        location.hash='videos/'+id
        notify('Preview ready. Review before approving.')
      }finally{e.target.inert=false;submit.textContent='Render preview →'}
      return
    }
    const inserted = await api('add', { url: e.target.elements.vod.value.trim() })
    dirty = false
    e.target.reset()
    notify(inserted ? 'Replay queued.' : 'Replay already queued.')
  } catch (err) {
    fail(err)
  } finally {
    locked = false
  }
})
window.addEventListener('beforeunload', (e) => {
  if (dirty || locked) {
    e.preventDefault()
    e.returnValue = ''
  }
})
document.addEventListener('keydown', (e) => {
  if (
    !data ||
    route !== 'videos' ||
    editing ||
    locked ||
    e.repeat ||
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    e.isComposing ||
    $('#more').open ||
    e.target.closest('input,select,textarea,button,a,summary,video,[contenteditable]') ||
    !current()
  )
    return
  const key = e.key.toLowerCase(),
    action = { arrowleft: 'prev', arrowright: 'next', s: 'skip', e: 'edit', a: 'approve', ' ': 'play' }[key]
  if (!action) return
  e.preventDefault()
  if (action !== 'approve') armed = 0
  if (action === 'play') {
    const video = $('video')
    video.paused ? video.play().catch(fail) : video.pause()
    return
  }
  if (action === 'approve' && armed < Date.now()) {
    armed = Date.now() + 2200
    notify('Press A again within two seconds to approve all three accounts.')
    setTimeout(() => {
      if (armed && armed <= Date.now()) {
        armed = 0
        toast.replaceChildren()
      }
    }, 2250)
    return
  }
  armed = 0
  act(action)
})
go()
refresh(true).catch(fail)
setInterval(() => {
  if (!document.hidden && !locked) refresh(!data).catch(fail)
}, 10000)

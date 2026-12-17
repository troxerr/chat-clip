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
let data,
  route = 'today',
  filter = 'All',
  idx = 0,
  editing = false,
  dirty = false,
  locked = false,
  days = 7,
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
  const index = launchOrder.indexOf(r.studio?.lines[0])
  return index < 0 ? launchOrder.length : index
}
const remaining = () => Math.max(0, 2 - videos().filter(r => r.status === 'Approved' &&
  r.updated && localDay(r.updated.replace(' ', 'T') + 'Z') === data.today).length)
const review = () =>
  videos()
    .filter((r) => r.status === 'Review' && !r.posts.some((p) => p.state))
    .sort((a, b) => Number(!!b.studio) - Number(!!a.studio) || priority(a) - priority(b) || a.id - b.id)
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
      $('main video')?.paused === false ||
      $('main details[open]') ||
      (main.contains(document.activeElement) &&
        ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)))
  ) {
    if (next.version !== data.version) changed = true
    return
  }
  if (!force && !changed && data.version === next.version) return
  const id = route === 'videos' && data && current()?.id
  data = next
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
function summaryRow({ r, posts, due }) {
  return `<a class="item" href="#calendar/${r.id}">${thumb(r)}<div class="grow"><h3>${title(r)}</h3><small>${when(due)} CT · ${posts.length === 3 ? 'All channels' : posts.map((p) => names[p.platform]).join(', ')}</small></div><div class="platforms">${posts.map((p) => icon(p.platform)).join('')}</div></a>`
}
function sprintSummary() {
  const week = period(7)
  const leads = data.items.filter(r => r.kind === 'Creator' && r.status === 'Review')
  const threads = data.items.filter(r => r.kind === 'Discussion' && r.status === 'Review' && r.url.includes('reddit.com/r/'))
  const [best] = placements().filter(({p})=>p.visits>0)
    .sort((a,b)=>b.p.completions-a.p.completions || b.p.visits-a.p.visits)
  const signal = best ? 'Most tracked activity · ' + esc(best.p.platform) + ' · ' + title(best.r) + ' · ' + best.p.visits + ' checker views · ' + best.p.completions + ' completions' : 'Waiting for tracked post visits.'
  const issue = week.checker >= 20 && week.scans / week.checker < .16 ? '<p>Check the scan form and errors. Fewer than 16% of checker views led to a completed scan.</p>' : ''
  return details('7-day goals · ' + val(week.views) + ' / 250 page views · ' + val(week.scans) + ' / 40 scans',
    '<p>' + signal + '</p>' + issue + '<a href="#outreach">Review up to ' + Math.min(5,leads.length) + ' creators</a> · <a href="#community">' + threads.length + ' Reddit drafts</a><p>Check timestamps and community rules before sharing. No automatic messages.</p>')
}
function today() {
  const rows = review(),
    jobs = placements(),
    problems = jobs.filter(
      ({ p }) => state(p) === 'held' || (state(p) === 'pending' && Date.now() - Date.parse(p.due) > day),
    )
  const upcoming = group(
    jobs.filter(({ p }) => ['queued', 'scheduled', 'uploading'].includes(state(p))),
  ).slice(0, 4)
  const activity = (name, note) => `<div class="item"><div class="grow"><h3>${name}</h3>${note}</div></div>`
  const stale = data.synced && Date.now() - Date.parse(data.synced) > day * 1.5
  return (
    head('Today', full(Date.now()), '<a href="#analytics">Last 7 days ↗</a>') +
    metrics(7) + sprintSummary() +
    (problems.length
      ? `<div class="notice">${problems.length} placements need attention. <a href="#calendar">Check schedules →</a></div>`
      : '') +
    `<section class="callout">${
      rows.some((r) => r.studio)
        ? '<div class="stack">' +
          rows
            .filter((r) => r.studio)
            .slice(0, remaining() || 1)
            .reverse()
            .map(thumb)
            .join('') +
          '</div>'
        : ''
    }
 <div><div class="eyebrow">Daily approvals · ${2 - remaining()} of 2</div><h2>${rows.length ? remaining() ? 'Review ' + Math.min(rows.length, remaining()) + ' today' : 'Daily goal met' : 'You’re caught up'}</h2><p>${rows.length ? rows.length + ' available · ' + title(rows[0]) : 'New drafts appear here after generation.'}</p></div>
 ${rows.length ? '<a class="button primary" href="#videos">Review videos →</a>' : ''}</section>
 <div class="columns">${panel('Upcoming posts', upcoming.map(summaryRow).join('') || empty('No upcoming posts.'), '<a href="#calendar">Calendar →</a>')}
 ${panel(
   'Automation',
   activity(
     'Daily run',
     data.busy
       ? badge('uploading', 'Running')
       : data.run
         ? badge(
             data.run.finished ? 'published' : 'held',
             (data.run.finished ? 'Last run ' : 'Check run ') +
               when(data.run.started.replace(' ', 'T') + 'Z'),
           )
         : badge('review', 'No runs yet'),
   ) +
     activity(
       'Publishing',
       badge(
         problems.length ? 'held' : 'scheduled',
         jobs.filter((j) => state(j.p) === 'scheduled').length +
           ' scheduled · ' +
           jobs.filter((j) => state(j.p) === 'queued').length +
           ' queued',
       ),
     ) +
     activity(
       'Site analytics',
       badge(
         stale ? 'held' : data.synced ? 'published' : 'review',
         data.synced ? (stale ? 'Stale · ' : 'Synced ') + when(data.synced) : 'Waiting for sync',
       ),
     ),
   '<a href="#settings">Activity →</a>',
 )}</div>`
  )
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
    'Content',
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
      head('Settings & activity', 'Jobs run locally while your Mac is online.') +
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
      .sort((a,b)=>Number(b.status==='Review')-Number(a.status==='Review') || (route==='community' ? Number(b.url.includes('reddit.com/r/'))-Number(a.url.includes('reddit.com/r/')) : 0) || b.score-a.score || b.id-a.id)
      .map((r,i) =>
        panel(
          (r.status==='Review' && (route==='outreach' && i<5 || route==='community' && i<3 && r.url.includes('reddit.com/r/')) ? 'Suggested · ' : '') + esc(r.title),
          `<p>${external(r.url, 'Open source')}</p><textarea id="draft-${r.id}" aria-label="Draft">${esc(r.draft)}</textarea><div class="tabs">
 <select id="status-${r.id}" aria-label="Status">${['Review', 'Approved', 'Contacted', 'Published', 'Skipped'].map((k) => '<option ' + (k === r.status ? 'selected' : '') + '>' + k + '</option>').join('')}</select>
 ${btn('write-' + r.id, 'Save', 'primary')}${btn('copy-' + r.id, 'Copy draft')}</div>`,
        ),
      )
      .join('') || empty('Nothing here yet.'))
  )
}
function paint() {
  armed = 0
  document.querySelectorAll('nav a').forEach((a) => a.classList.toggle('active', a.hash === '#' + route))
  main.innerHTML = ({ today, videos: content, calendar, analytics }[route] || secondary)()
}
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
  lastHash = location.hash
  const key = lastHash.slice(1).split('/')[0]
  route = ['videos', 'calendar', 'analytics', 'settings', 'import', ...Object.keys(other)].includes(key)
    ? key
    : 'today'
  dirty = editing = false
  week = null
  chosen = ''
  filter = 'All'
  idx = 0
  $('#more').open = false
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
        await api('regenerate', { id: r.id, lines, draft })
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
    button.textContent = action === 'render' ? 'Rendering…' : 'Working…'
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
  if (e.target.id !== 'filter') dirty = true
})
main.addEventListener('change', (e) => {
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
  if (dirty) {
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

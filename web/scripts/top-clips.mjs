#!/usr/bin/env node
// Builds a one-page review sheet of the most-viewed clips so a human can spot ones to block.
// Usage: node scripts/top-clips.mjs [count] [out.html]   (defaults: 30, top-clips-review.html)
// Add the ids you want hidden to BLOCKED_CLIP_IDS in src/lib/matureFilter.ts.
import { writeFileSync } from 'node:fs'

const SOURCE = process.env.CLIPS_URL || 'https://clipspike.com/app/data/clips.json'
const SITE = 'https://clipspike.com/app/clips/'

/** The `count` most-viewed clips from a clips.json payload ({ clips: [...] } or a bare array). */
export function topClips(data, count = 30) {
  const list = Array.isArray(data) ? data : Array.isArray(data?.clips) ? data.clips : []
  return list
    .filter((c) => c && typeof c.id === 'string' && typeof c.title === 'string')
    .sort((a, b) => (Number(b.views) || 0) - (Number(a.views) || 0))
    .slice(0, Math.max(0, count))
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch])
const safeUrl = (u) => (/^https:\/\//.test(String(u)) ? esc(u) : '')

/** Self-contained HTML table: thumbnail, title, streamer, game, labels, views and the id to copy. */
export function renderReview(clips) {
  const rows = clips
    .map((c, i) => {
      const labels = Array.isArray(c.matureLabels) ? c.matureLabels.join(', ') : ''
      return `<tr><td>${i + 1}</td><td><a href="${safeUrl(c.url)}"><img src="${safeUrl(c.thumbnailUrl)}" width="240" alt=""></a></td>` +
        `<td><b>${esc(c.title)}</b><br>${esc(c.streamer)} · ${esc(c.game)}<br>${esc(Number(c.views) || 0)} views · ${esc(c.duration)}s</td>` +
        `<td>${esc(labels)}</td><td><code>${esc(c.id)}</code><br><a href="${SITE}${encodeURIComponent(c.id)}">on ClipSpike</a></td></tr>`
    })
    .join('\n')
  return `<!doctype html><meta charset="utf-8"><title>Top clips review</title>
<style>body{font:14px system-ui;margin:1rem}td{vertical-align:top;padding:.4rem;border-bottom:1px solid #ccc}code{user-select:all}</style>
<h1>Top ${clips.length} clips by views</h1><p>Open the Twitch link, watch anything doubtful, and note the ids to block.</p>
<table>${rows}</table>`
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const count = Number(process.argv[2]) || 30
  const out = process.argv[3] || 'top-clips-review.html'
  const res = await fetch(SOURCE)
  if (!res.ok) throw new Error(`Could not fetch ${SOURCE}: ${res.status}`)
  const clips = topClips(await res.json(), count)
  writeFileSync(out, renderReview(clips))
  console.log(`Wrote ${clips.length} clips to ${out}`)
}

import { execFileSync } from 'node:child_process'
import { mkdirSync, existsSync, writeFileSync, renameSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { openSync, readSync, closeSync } from 'node:fs'
import { resolve } from 'node:path'
import captions from '../lib/captions.js'
import { checker } from './sources.mjs'

export function render(file, root) {
  const digest = createHash('sha256')
  const fd = openSync(file, 'r')
  const buf = Buffer.alloc(1024 * 1024)
  try {
    for (let n; (n = readSync(fd, buf)) > 0; ) digest.update(buf.subarray(0, n))
  } finally {
    closeSync(fd)
  }
  const chart = existsSync(file + '.json') ? JSON.parse(readFileSync(file + '.json', 'utf8')).chatters : null
  if (
    chart &&
    (!Array.isArray(chart) ||
      !chart.length ||
      chart.length > 90 ||
      !chart.every((x) => Number.isFinite(x) && x >= 0))
  )
    throw Error('Invalid chatters series')
  const hash = digest
    .update(JSON.stringify(chart ?? null))
    .digest('hex')
    .slice(0, 16)
  const cwd = resolve(root, hash)
  mkdirSync(cwd, { recursive: true })
  const run = (binary, args) =>
    execFileSync(binary, args, { cwd, timeout: 300000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  const ff = (...args) => run('ffmpeg', ['-v', 'error', '-y', '-nostdin', ...args])
  const probe = JSON.parse(
    run('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', file]),
  )
  const duration = Math.min(30, Number(probe.format.duration))
  if (!Number.isFinite(duration) || duration < 1) throw Error('Expected a video of at least one second')
  const audio = probe.streams.some((s) => s.codec_type === 'audio')
  let subs = ''
  if (audio && process.env.CAPTIONS !== 'off') {
    const model = captions.modelPath()
    if (!existsSync(model))
      throw Error('Missing local Whisper model. Set CLIPSPIKE_WHISPER_MODEL or CAPTIONS=off.')
    if (!existsSync(resolve(cwd, 'words.srt'))) {
      ff('-i', file, '-t', String(duration), '-vn', '-ar', '16000', '-ac', '1', 'voice.wav')
      run('whisper-cli', [
        '-m',
        model,
        '-f',
        'voice.wav',
        '-ng',
        '-osrt',
        '-of',
        'words',
        '-ml',
        '28',
        '-sow',
      ])
    }
    if (readFileSync(resolve(cwd, 'words.srt'), 'utf8').trim())
      subs = ",subtitles=words.srt:force_style='FontName=Arial,FontSize=13,Outline=1,MarginV=75'"
  }
  const hooks = ['Would you clip this?', 'What did chat notice?', 'Watch the next few seconds']
  const posts = []
  for (const [i, hook] of hooks.entries()) {
    const name = 'cut-' + (i + 1) + (subs ? '-captioned' : '') + '.mp4'
    const path = resolve(cwd, name)
    if (!existsSync(path)) {
      const text = (s, y, size, color = 'white') =>
        "drawtext=font=Arial:text='" +
        s +
        "':fontsize=" +
        size +
        ':fontcolor=' +
        color +
        ':x=(w-tw)/2:y=' +
        y +
        ':borderw=3'
      const bars = (chart || [])
        .map((count, index) => {
          const h = Math.round((72 * count) / Math.max(1, ...chart))
          const w = 600 / chart.length
          return h
            ? ',drawbox=x=' +
                Math.floor(60 + w * index) +
                ':y=' +
                (1020 - h) +
                ':w=' +
                Math.floor(w - 2) +
                ':h=' +
                h +
                ":color=0xBF94FF:t=fill:enable='gte(t," +
                (duration * index) / chart.length +
                ")'"
            : ''
        })
        .join('')
      const graph =
        '[0:v]split[bg][fg];[bg]scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,gblur=sigma=28,eq=brightness=-0.22[b];' +
        '[fg]scale=720:1080:force_original_aspect_ratio=decrease:force_divisible_by=2[f];[b][f]overlay=(W-w)/2:(H-h)/2' +
        subs +
        bars +
        ',' +
        text(hook, 135, 42, '0xBF94FF') +
        ":enable='lt(t,4)'," +
        text('ClipSpike', 1130, 32, '0xBF94FF') +
        ',' +
        text('Free VOD checker at clipspike.com', 1040, 32, '0xA970FF') +
        ":enable='gte(t," +
        Math.max(0, duration - 3) +
        ")'[v]"
      ff(
        '-i',
        file,
        '-filter_complex',
        graph,
        '-map',
        '[v]',
        '-map',
        '0:a?',
        '-t',
        String(duration),
        '-r',
        '30',
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-movflags',
        '+faststart',
        'tmp.mp4',
      )
      renameSync(resolve(cwd, 'tmp.mp4'), path)
    }
    posts.push({
      path,
      title: hook,
      draft: ['youtube', 'tiktok', 'instagram']
        .map(
          (platform) =>
            platform +
            ' — ' +
            hook +
            ' Find Twitch highlights using chat reactions. ' +
            checker(platform) +
            ' #Twitch #StreamerTips #ClipSpike',
        )
        .join('\n\n'),
    })
  }
  writeFileSync(resolve(cwd, 'posts.json'), JSON.stringify(posts, null, 2))
  return posts
}

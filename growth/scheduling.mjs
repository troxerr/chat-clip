import { execFile } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import { createHash } from 'node:crypto'

export const platforms = {
  youtube: { prefix: 'y', name: 'YouTube Shorts · @clipspikeapp', url: 'https://studio.youtube.com/channel/UCrXRYGUTek03fqNb1h0gJtg' },
  tiktok: { prefix: 't', name: 'TikTok · @clipspikeapp', url: 'https://www.tiktok.com/tiktokstudio/upload' },
  instagram: { prefix: 'i', name: 'Instagram Reels · @clipspike', url: 'https://publish.buffer.com/channels/6b0f01c78541f09ecb0c60be/schedule' },
}

export function socialPost(item, platform) {
  const target = Object.hasOwn(platforms, platform) && platforms[platform]
  if (!target) throw Error('Choose a publishing platform')
  const code = target.prefix + createHash('sha256').update(item.code).digest('hex').slice(0, 10)
  const link = 'https://clipspike.com/go/#' + code
  const prefix = platform + ' — '
  const caption = item.draft.split('\n\n').find(line => line.startsWith(prefix))?.slice(prefix.length) ?? item.draft
  return { ...target, code, link, caption: caption.replace(/https:\/\/clipspike\.com\/vod-checker\/[^\s]*/, link) +
    (caption.includes('https://clipspike.com/vod-checker/') ? '' : '\n\n' + link) }
}

export async function trackedVideo(root, item, platform, fresh = false) {
  const exports = resolve(root, 'exports')
  const input = resolve(item.code)
  if (!input.startsWith(exports + sep) || !existsSync(input)) throw Error('Video export is missing')
  const post = socialPost(item, platform)
  const folder = resolve(root, 'placements')
  mkdirSync(folder, { recursive: true })
  const output = join(folder, post.code + '.mp4')
  if (!fresh && existsSync(output)) return output
  const temporary = mkdtempSync(join(folder, '.render-'))
  const rendered = join(temporary, 'tracked.mp4')
  try {
    if(input.startsWith(join(exports,'studio')+sep)){
      copyFileSync(input,rendered)
      renameSync(rendered,output)
      return output
    }
    const overlay = "drawtext=font=Arial:text='clipspike.com/go/#" + post.code + "':fontsize=30:fontcolor=white:box=1:boxcolor=black@0.85:boxborderw=14:x=(w-tw)/2:y=h*0.13"
    await promisify(execFile)('ffmpeg', [
      '-v', 'error', '-nostdin', '-i', input, '-vf', overlay, '-c:v', 'libx264', '-preset', 'veryfast',
      '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart', rendered,
    ], { timeout: 120000 })
    renameSync(rendered, output)
    return output
  } finally {
    rmSync(temporary, { recursive: true, force: true })
  }
}

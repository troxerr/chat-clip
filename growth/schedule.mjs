import { execFileSync } from 'node:child_process'
import { mkdirSync, existsSync, writeFileSync, readFileSync, unlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

if (process.platform !== 'darwin') throw Error('LaunchAgents require macOS')
const dir = dirname(fileURLToPath(import.meta.url))
const folder = join(homedir(), 'Library', 'LaunchAgents')
const domain = 'gui/' + process.getuid()
const escape = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const ctl = (...args) =>
  execFileSync('/bin/launchctl', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const action = process.argv[2]
if (!['install', 'remove', 'status'].includes(action)) throw Error('Choose install, remove or status')
for (const mode of ['daily', 'serve']) {
  const label = 'com.clipspike.growth.' + mode
  const target = domain + '/' + label
  const path = join(folder, label + '.plist')
  const script = join(dir, 'main.mjs')
  const log = join(dir, 'data', mode + '.log')
  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array><string>${escape(process.execPath)}</string><string>${escape(script)}</string><string>${mode}</string></array>
<key>WorkingDirectory</key><string>${escape(dirname(dir))}</string>
<key>EnvironmentVariables</key><dict><key>PATH</key><string>${escape(dirname(process.execPath))}:/opt/homebrew/opt/ffmpeg-full/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string></dict>
<key>StandardOutPath</key><string>${escape(log)}</string>
<key>StandardErrorPath</key><string>${escape(log)}</string>
${mode === 'daily' ? '<key>StartCalendarInterval</key><dict><key>Hour</key><integer>7</integer><key>Minute</key><integer>0</integer></dict>' : '<key>RunAtLoad</key><true/>'}
</dict></plist>`
  let active = false
  try {
    active = ctl('print', target)
  } catch {}
  if (action === 'status') {
    console.log(label, active ? active.match(/state = .+/)?.[0] : 'not loaded')
    continue
  }
  if (existsSync(path) && !readFileSync(path, 'utf8').includes(escape(script)))
    throw Error('Unrelated agent: ' + path)
  if (active && !existsSync(path)) throw Error('Unmanaged agent: ' + label)
  if (active) ctl('bootout', target)
  if (action === 'remove') {
    if (existsSync(path)) unlinkSync(path)
    continue
  }
  mkdirSync(folder, { recursive: true })
  mkdirSync(join(dir, 'data'), { recursive: true, mode: 0o700 })
  writeFileSync(path, plist, { mode: 0o600 })
  execFileSync('/usr/bin/plutil', ['-lint', path])
  ctl('bootstrap', domain, path)
  ctl('print', target)
  console.log('Loaded ' + label)
}

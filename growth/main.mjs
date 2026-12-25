import {dashboard} from './dashboard.mjs'
import { createReadStream, realpathSync, statSync } from 'node:fs'
import { seo } from './seo.mjs'
import { traffic } from './traffic.mjs'
import { execFile, spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { existsSync, readFileSync, mkdirSync, writeFileSync, unlinkSync } from 'node:fs'
import { resolve } from 'node:path'
import { engine } from './engine.mjs'

process.umask(0o077)
const root = fileURLToPath(new URL('./data/', import.meta.url))
mkdirSync(root, { recursive: true })
if (existsSync(root + '.env')) process.loadEnvFile(root + '.env')
const store = engine(root)
const [command = 'start', arg] = process.argv.slice(2)
const host = '127.0.0.1:4387'
const lock = resolve(root, 'running')
function busy() {
  if (!existsSync(lock)) return false
  try {
    const pid = Number(readFileSync(lock, 'utf8'))
    if (pid > 0) {
      process.kill(pid, 0)
      return true
    }
  } catch (e) {
    if (e.code !== 'ESRCH') throw e
  }
  unlinkSync(lock)
  return false
}
async function run() {
  if (busy()) return
  writeFileSync(lock, String(process.pid), { flag: 'wx' })
  try {
    console.log(await store.daily(command === 'offline'))
  } finally {
    unlinkSync(lock)
  }
}
if(command==='contacts')console.log(await store.contacts.sync(arg==='refresh'))
else if (command === 'studio') console.log(await store.studioBatch(6))
else if (command === 'tutorials') console.log(await store.tutorials())
else if (command === 'seo') console.log(await seo(root))
else if (command === 'traffic') console.log(await traffic(root))
else if (command === 'reddit') console.log(await store.monitorReddit())
else if (command === 'add') console.log(store.queue(arg) ? 'Queued' : 'Already queued')
else if (command === 'daily' || command === 'offline') await run()
else if (command === 'start' || command === 'serve') {
  const page = readFileSync(new URL('./index.html', import.meta.url))
  createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'",
    )
    res.setHeader('Content-Type', 'application/json')
    const reply = (data, status = 200) => {
      res.statusCode = status
      res.end(JSON.stringify(data))
    }
    try {
      if (req.headers.host !== host) return reply('Invalid host', 403)
      if(req.method==='GET' && ['/hub.png','/hub.webmanifest'].includes(req.url)){
        res.setHeader('Content-Type',req.url==='/hub.png'?'image/png':'application/manifest+json')
        return res.end(readFileSync(new URL(req.url==='/hub.png'?'./clipspike-purple.png':'./hub.webmanifest',import.meta.url)))
      }
      if(req.method==='GET' && ['/app.js','/style.css'].includes(req.url)){
        res.setHeader('Content-Type',req.url==='/app.js'?'text/javascript':'text/css')
        return res.end(readFileSync(new URL('.'+req.url,import.meta.url)))
      }
      if(req.method==='GET' && req.url==='/dashboard')return reply(dashboard(store,root,busy()))
      if (req.method === 'GET' && ['/','/studio','/launch','/pulse','/settings'].includes(req.url)) {
        res.setHeader('Content-Type', 'text/html;charset=utf-8')
        return res.end(page)
      }
      const preview = req.url.match(/^\/(video|cover)\/(\d+)$/)
      if (preview && ['GET','HEAD'].includes(req.method)) {
        const cover=preview[1]==='cover'
        const file=store.preview(Number(preview[2]))
        if(cover && file?.startsWith(resolve(root,'exports','studio')+'/')){
          const jpg=resolve(file,'..','cover.jpg')
          if(!existsSync(jpg)||!realpathSync(jpg).startsWith(resolve(root,'exports')+'/'))return reply('Missing cover',404)
          res.setHeader('Content-Type','image/jpeg')
          res.setHeader('Cross-Origin-Resource-Policy','same-origin')
          return res.end(readFileSync(jpg))
        }

        if (!file || !file.endsWith('.mp4') || !existsSync(file) ||
            !realpathSync(file).startsWith(resolve(root,'exports')+'/')) return reply('Missing video',404)
        if(cover){
          const jpg=file+'.preview.jpg'
          if(!existsSync(jpg))await new Promise((ok,fail)=>execFile('ffmpeg',['-nostdin','-v','error','-ss','1','-i',file,'-frames:v','1','-vf','scale=216:-2','-f','image2pipe','-vcodec','mjpeg','-'],{encoding:'buffer',timeout:10000},(err,bytes)=>{
            if(err)return fail(err)
            try {writeFileSync(jpg,bytes,{flag:'wx'});ok()}catch(e){if(e.code==='EEXIST')ok();else fail(e)}
          }))
          if(!realpathSync(jpg).startsWith(resolve(root,'exports')+'/'))return reply('Missing cover',404)
          res.setHeader('Content-Type','image/jpeg')
          res.setHeader('Cross-Origin-Resource-Policy','same-origin')
          return res.end(readFileSync(jpg))
        }
        const size=statSync(file).size
        const range=req.headers.range
        const match=range?.match(/^bytes=(\d+)-(\d*)$/)
        const start=Number(match?.[1]||0)
        const end=Math.min(size-1,Number(match?.[2]||size-1))
        res.setHeader('Cross-Origin-Resource-Policy','same-origin')
        res.setHeader('Accept-Ranges','bytes')
        if(range && (!match || start>end)){
          res.setHeader('Content-Range','bytes */'+size)
          return reply('Invalid range',416)
        }
        res.setHeader('Content-Type','video/mp4')
        res.setHeader('Content-Length',end-start+1)
        if(range){
          res.statusCode=206
          res.setHeader('Content-Range', 'bytes '+start+'-'+end+'/'+size)
        }
        if(req.method==='HEAD') return res.end()
        const stream=createReadStream(file,{start,end})
        res.on('close',()=>stream.destroy())
        stream.on('error',()=>res.destroy()).pipe(res)
        return
      }
      if (req.method === 'GET' && req.url === '/data') return reply({ ...store.snapshot(), busy: busy() })
      if (
        req.method !== 'POST' ||
        req.headers.origin !== 'http://' + host ||
        req.headers['content-type'] !== 'application/json'
      )
        return reply('Forbidden', 403)
      let raw = ''
      for await (const part of req) {
        raw += part
        if (raw.length > 50000) return reply('Too large', 413)
      }
      const data = JSON.parse(raw)
      if(req.url==='/contact-state')return reply(store.contacts.toggle(data.id,data.url,data.closed))
      if(req.url==='/approve-pair')return reply(store.approvePair(data.rows))
      if(req.url==='/create-video')return reply(await store.createVideo(data))
      if(req.url==='/refill')return reply(await store.studioBatch(2))
      if (req.url === '/placement') return reply(await store.exportPlacement(data.id, data.platform))
      if (req.url === '/schedule') return reply(store.schedule(data.id, data.platform, data.due, data.scheduled))
      if (req.url === '/regenerate') return reply(await store.regenerate(data.id,data.lines,data.draft,data.previous))
      if (req.url === '/undo') return reply(store.undo(data.id,data.code))
      if (req.url === '/review') return reply(store.review(data.id, data.status, data.draft, data.publishVideo, data.code, data.previous))
      if (req.url === '/add') return reply(store.queue(data.url))
      if (req.url === '/run') {
        if (!busy()) spawn(process.execPath, [fileURLToPath(import.meta.url), 'daily'], { stdio: 'inherit' })
        return reply(true)
      }
      reply('Missing', 404)
    } catch (error) {
      reply(error.message, 400)
    }
  })
    .listen(4387, '127.0.0.1', () => {
      console.log('ClipSpike Growth • http://' + host)
      if (command === 'start') run().catch(console.error)
    })
    .on('error', async (error) => {
      if (error.code !== 'EADDRINUSE') throw error
      console.log('Port already in use. Check http://' + host)
      if (command === 'start') await run()
    })
} else throw Error('Use start, serve, daily, offline or add <VOD URL>')

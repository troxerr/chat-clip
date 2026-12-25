import { chromium } from './data/renderer/node_modules/playwright-core/index.mjs'
import assert from 'node:assert/strict'
import { mkdtempSync, cpSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync, backup } from 'node:sqlite'
import { dashboard } from './dashboard.mjs'
import { engine } from './engine.mjs'
const folder = dirname(fileURLToPath(import.meta.url))
const live = join(folder, 'data')
const temp = mkdtempSync(join(tmpdir(), 'growth-browser-'))
const source = new DatabaseSync(join(live, 'growth.sqlite'), { readOnly: true })
await backup(source, join(temp, 'growth.sqlite'))
source.close()
const db = new DatabaseSync(join(temp, 'growth.sqlite'))
const videos = db.prepare("SELECT * FROM items WHERE kind='Video'").all()
const studio = videos.filter((r) => r.code.startsWith(live + '/exports/studio/'))
assert.ok(studio.length >= 2, 'Generate studio previews first')
for (const r of studio.filter((v) => v.status === 'Review' || studio.slice(-2).includes(v))) {
  const dest = join(temp, 'exports', 'studio', String(r.id))
  cpSync(dirname(r.code), dest, { recursive: true })
  db.prepare('DELETE FROM uploads WHERE item_id=?').run(r.id)
  db.prepare('DELETE FROM social_schedule WHERE item_id=?').run(r.id)
  db.prepare("UPDATE items SET code=?,status='Review' WHERE id=?").run(join(dest, 'video.mp4'), r.id)
}
db.close()
for (const file of ['traffic', 'engagement.json'])
  if (existsSync(join(live, file))) cpSync(join(live, file), join(temp, file), { recursive: true })
const store = engine(temp)
const browser = await chromium.launch({channel:'chrome'})
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 920 } })
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  const base = 'http://local.test/'
  await page.route('**/*', async (route) => {
    const req = route.request(),
      path = req.url().slice(base.length)
    if (!req.url().startsWith(base)) return route.abort()
    if (['', 'app.js', 'style.css'].includes(path))
      return route.fulfill({ path: join(folder, path || 'index.html') })
    if(path==='hub.png')return route.fulfill({path:join(folder,'clipspike-purple.png')})
    if(path==='hub.webmanifest')return route.fulfill({path:join(folder,path)})
    if (path === 'dashboard') return route.fulfill({ json: dashboard(store, temp, false) })
    const match = path.match(/^(cover|video)\/(\d+)$/)
    if (match) {
      const file = store.preview(+match[2])
      if (match[1] === 'cover' && !existsSync(join(dirname(file), 'cover.jpg')))
        return route.fulfill({ path: join(live, 'exports/studio/0-0/cover.jpg') })
      return route.fulfill({ path: match[1] === 'video' ? file : join(dirname(file), 'cover.jpg') })
    }
    const d = req.postDataJSON()
    if(path==='contact-state')return route.fulfill({json:store.contacts.toggle(d.id,d.url,d.closed)})
    if(path==='create-video')return route.fulfill({json:await store.createVideo(d)})
    if (path === 'approve-pair')return route.fulfill({json:store.approvePair(d.rows)})
    if (path === 'review')
      return route.fulfill({
        json: store.review(d.id, d.status, d.draft, d.publishVideo, d.code, d.previous),
      })
    if (path === 'undo') return route.fulfill({ json: store.undo(d.id, d.code) })
    return route.abort()
  })
  const click = (k) => page.locator('[data-do="' + k + '"]').click()
  const shot = async (name) => {
    if (process.env.GROWTH_SHOTS)
      await page.screenshot({ path: join('/private/tmp', 'growth-' + name + '.jpg') })
  }
  await page.goto(base)
  await page.waitForSelector('.spot')
  await shot('today')
  await page.locator('.spot a').click()
  await page.waitForSelector('.reel video')
  await shot('studio')
  await page.locator('.reel a').first().click()
  await page.waitForSelector('article video')
  await shot('content')
  const initial = await page.locator('article').getAttribute('id')
  await click('edit')
  assert.equal(await page.locator('textarea').count(), 7)
  await page.locator('.caption').first().press('s')
  await page.locator('.caption').first().press('a')
  assert.equal(await page.locator('article').getAttribute('id'), initial)
  page.on('dialog', (d) => d.accept())
  await click('cancel')
  await page.keyboard.press('a')
  assert.equal(store.uploads.rows(+initial.split('-')[1]).length, 0)
  await page.keyboard.press('a')
  await page.waitForSelector('#toast button')
  assert.equal(store.uploads.rows(+initial.split('-')[1]).length, 3)
  await page.locator('#toast button').click()
  await page.waitForFunction(() => document.querySelector('#toast').innerText.includes('Returned'))
  assert.deepEqual(store.uploads.rows(+initial.split('-')[1]), [])
  await click('skip')
  await page.waitForSelector('#toast button')
  await page.locator('#toast button').click()
  await page.waitForFunction(() => document.querySelector('#toast').innerText.includes('Returned'))
  for (const width of [1360, 390]) {
    await page.setViewportSize({ width, height: 840 })
    for (const key of [
      'today','studio','create','library','launch','published','pulse','creators',
      'videos',
      'calendar',
      'analytics',
      'settings',
      'import',
      'community',
      'social',
      'seo',
      'outreach',
    ]) {
      await page.goto(base + '#' + key)
      await page.waitForFunction((k) => location.hash === '#' + k && !!document.querySelector('h1'), key)
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
      if (key === 'calendar') await click('week')
      if (key === 'analytics') await click('range-90')
      if (width === 390 && ['today','studio','launch','pulse','videos', 'calendar', 'analytics'].includes(key))
        await shot('mobile-' + key)
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        key + ' overflow at ' + width,
      )
    }
  }
  await page.goto(base+'#outreach')
  await page.waitForSelector('h1')
  const lead=store.snapshot().items.find(r=>r.contacts?.length>1&&r.contacts.every(c=>!c.closed))
  if(lead){
    const scope=page.locator('#contacts-'+lead.id)
    const textarea=page.locator('#draft-'+lead.id)
    const original=await textarea.inputValue()
    await textarea.fill('Unsaved personal edit')
    await click('availability-'+lead.id+'-0')
    await scope.getByText('Restore',{exact:true}).waitFor({state:'attached'})
    assert.equal(await scope.locator('.primary').getAttribute('href'),lead.contacts[1].url)
    assert.equal(await textarea.inputValue(),'Unsaved personal edit')
    await scope.locator('summary').click()
    await click('availability-'+lead.id+'-0')
    await page.waitForFunction(({id,url})=>document.querySelector('#contacts-'+id+' .primary').href===url,{id:lead.id,url:lead.contacts[0].url})
    await textarea.fill(original)
  }
  await page.goto(base+'#studio')
  await page.waitForSelector('[data-do="pair"]')
  const picks=await page.locator('.reel video').evaluateAll(v=>v.map(x=>Number(x.getAttribute('src').split('/')[2])))
  const rows=picks.map(id=>({...store.snapshot().items.find(x=>x.id===id),status:'Approved',publishVideo:true}))
  assert.throws(()=>store.approvePair([rows[0],{...rows[1],draft:'stale'}]),/changed/)
  assert.throws(()=>store.approvePair([rows[0],rows[0]]),/different/)
  assert.equal(store.uploads.rows(picks[0]).length,0)
  await click('pair')
  await page.waitForSelector('[data-do="undo-'+picks[0]+'"]')
  for(const id of picks){
    assert.equal(store.uploads.rows(id).length,3)
    await click('undo-'+id)
    await page.waitForSelector('[data-do="undo-'+id+'"]',{state:'detached'})
    assert.deepEqual(store.uploads.rows(id),[])
  }
  await page.goto(base+'#create')
  await page.waitForSelector('#script')
  for(const value of ['ranked','speedrun','tournament']){
    await page.selectOption('[name="sample"]',value)
    assert.equal(await page.inputValue('[name="sample"]'),value)
    assert.match(await page.innerText('#wordcount'),/Ready to render/)
  }
  const opening=page.locator('[name="scriptLine"]').first()
  assert.equal(await opening.inputValue(),'Would you show the ending first?')
  await opening.fill('Would you reveal the ending first?')
  await page.selectOption('[name="series"]','1')
  assert.equal(await opening.inputValue(),'Would you reveal the ending first?')
  assert.equal(await page.inputValue('[name="series"]'),'1')
  if(process.env.HUB_RENDER){
    page.setDefaultTimeout(240000)
    await page.click('#script button')
    await page.waitForSelector('article video')
    const id=Number((await page.locator('article').getAttribute('id')).split('-')[1])
    const x=store.snapshot().items.find(x=>x.id===id)
    assert.equal(x.studio.lines[0],'Would you reveal the ending first?')
    assert.equal(x.status,'Review')
    assert.equal(store.uploads.rows(id).length,0)
    console.log('Test creation',x.studio.duration,x.studio.alignment)
  }
  assert.deepEqual(errors, [])
  console.log('Isolated dashboard checks passed at desktop and mobile widths')
} finally {
  await browser.close()
  store.close()
  rmSync(temp, { recursive: true, force: true })
}


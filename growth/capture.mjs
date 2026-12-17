import {createRequire} from 'node:module'
import {resolve,sep,extname} from 'node:path'
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
const site=fileURLToPath(new URL('../site/',import.meta.url))
export async function capture(root) {
  const hash=createHash('sha256')
  for(const path of ['index.html','checker.js','samples.js','checker.css','../home.css','../icon.png']) hash.update(readFileSync(site+'vod-checker/'+path))
  const dir=resolve(root,'screens',hash.digest('hex').slice(0,12))
  mkdirSync(dir,{recursive:true})
  if(existsSync(dir+'/ready'))return dir
  const {chromium}=createRequire(import.meta.url)('./data/renderer/node_modules/playwright-core')
  const browser=await chromium.launch({channel:'chrome'})
  try {
    const page=await browser.newPage({viewport:{width:400,height:850},deviceScaleFactor:2.5,serviceWorkers:'block'})
    await page.route('**/*',route=>{
      const u=new URL(route.request().url())
      const path=resolve(site,'.'+u.pathname+(u.pathname.endsWith('/')?'index.html':''))
      if(u.origin!=='https://demo.invalid'||!path.startsWith(site)||!['.js','.html','.css','.svg','.png','.woff2'].includes(extname(path))||!existsSync(path)||path.endsWith('/analytics.js'))return route.abort()
      return route.fulfill({path})
    })
    for(const key of ['ranked','speedrun','tournament']){
      await page.goto('https://demo.invalid/vod-checker/')
      const sample=page.locator('[data-sample="'+key+'"]').filter({visible:true})
      const shot=async(name,locator)=>{
        const y=await locator.evaluate(el=>el.getBoundingClientRect().top+scrollY)
        await page.evaluate(v=>window.scrollTo({top:v,behavior:'instant'}),Math.max(0,y-18))
        await page.screenshot({path:dir+'/'+key+name+'.png',clip:{x:0,y:0,width:400,height:342},animations:'disabled'})
      }
      await shot('input',page.locator('#scan'))
      await sample.click()
      await page.locator('#spikes > *').first().waitFor({timeout:5000})
      await shot('plot',page.locator('#vod-title'))
      for(let n=0;n<3;n++) await shot(n,page.locator('#spikes > *').nth(n))
      if(!await page.locator('#top-moment').isVisible() || await page.locator('#share-card').isVisible())throw Error('Sample result labeling failed')
      await page.locator('#own-replay').click()
      if(await page.locator('#results').isVisible() || new URL(page.url()).searchParams.has('sample'))throw Error('Replay reset failed')
    }
    writeFileSync(dir+'/ready','ok')
    return dir
  } finally {await browser.close()}
}

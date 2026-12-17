// Render the channel header locally with the same offline renderer as the studio.
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
const {chromium}=createRequire(import.meta.url)('./data/renderer/node_modules/playwright-core')
const browser=await chromium.launch({channel:'chrome'})
try{
 const page=await browser.newPage({viewport:{width:2560,height:1440}})
 const waves=Array.from({length:121},(_,i)=>{
   const x=i-60, height=28+Math.round((60+260*Math.exp(-((Math.abs(x)-42)**2)/40))*(1+Math.sin(i*2.3)*.6))
   return '<i style="height:'+height+'px"></i>'
 }).join('')
 await page.setContent(`<style>
 body{margin:0;background:radial-gradient(ellipse at center,#30104a,#100617 64%);color:white;font-family:Arial;display:grid;place-items:center}
 div{position:absolute;display:flex;align-items:center;gap:9px;mask-image:linear-gradient(90deg,black,transparent 32%,transparent 68%,black)}
 i{width:12px;border-radius:10px;background:linear-gradient(#d894ff,#8612ff)}
 main{text-align:center;z-index:1;font-size:54px;letter-spacing:-1px;color:#f3e5ff}
 h1{font-size:144px;letter-spacing:-8px;margin:0 0 12px;color:white}span{color:#cd80ff}
 </style><div>${waves}</div><main><h1>Clip<span>Spike</span></h1>Find the moments Twitch chat went wild.</main>`)
 await page.screenshot({path:fileURLToPath(new URL('clipspike-banner.png',import.meta.url))})
}finally{await browser.close()}

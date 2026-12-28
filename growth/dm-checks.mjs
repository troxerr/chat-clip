import {engine} from './engine.mjs'
import {shortlist} from './sprint.mjs'
import {fileURLToPath} from 'node:url'
import {readFileSync} from 'node:fs'
const store=engine(fileURLToPath(new URL('./data/',import.meta.url)))
try{
  const action=process.argv[2]
  if(action==='record'){
    const rows=JSON.parse(readFileSync(0,'utf8'))
    if(!Array.isArray(rows)||rows.length>60)throw Error('Expected up to 60 checks')
    store.uploads.atomic(()=>{for(const {id,url,signal} of rows)store.contacts.observe(id,url,signal)})
    console.log(rows.length+' DM checks saved')
  }else if(action==='list'){
    const items=store.snapshot().items
    const today=new Date().toLocaleDateString('sv-SE',{timeZone:'America/Chicago'})
    const top=shortlist(items,today)
    const plans=[]
    for(const r of items.filter(r=>r.kind==='Creator'&&r.status==='Review').sort((a,b)=>Number(top.includes(b.id))-Number(top.includes(a.id)))){
      const links=[]
      for(const p of r.contacts){
        if(p.name==='Email'||p.manualClosed)continue
        if(['composer','request'].includes(p.signal))break
        if(!p.signal)links.push(p.url)
      }
      if(links.length)plans.push({id:r.id,links})
    }
    console.log(JSON.stringify(plans))
  }else throw Error('Use list or record')
}finally{store.close()}

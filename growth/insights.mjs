import {engine} from './engine.mjs'
import {fileURLToPath} from 'node:url'
import {readFileSync,writeFileSync,renameSync,existsSync} from 'node:fs'
const root=fileURLToPath(new URL('./data/',import.meta.url))
const app=engine(root)
const file=root+'engagement.json'
const now=Date.now()
const due=app.snapshot().items.flatMap(row=>(row.posts||[]).filter(p=>p.scheduled&&Date.parse(p.due)<now&&Date.parse(p.due)>now-30*86400000)
  .map(p=>({code:p.code,channel:p.name,scheduled:p.due,receipt:p.note,hook:row.studio?.lines[0]||row.title})))
app.close()
const [code,values]=process.argv.slice(2)
if(!code) console.log(JSON.stringify(due))
else{
  if(!due.some(post=>post.code===code))throw Error('Unknown or future placement')
  const metrics=JSON.parse(values)
  const fields=['views','likes','shares','saves','comments','watchSeconds','retention3sPercent','completionPercent']
  if(!metrics||!Object.keys(metrics).length||Object.entries(metrics).some(([k,v])=>!fields.includes(k)||!Number.isFinite(v)||v<0||k.endsWith('Percent')&&v>100))throw Error('Only observed numeric metrics allowed')
  const data=existsSync(file)?JSON.parse(readFileSync(file)):{}
  const prior=data[code]
  const history=prior?.history||[]
  if(prior?.observedAt && history.at(-1)?.observedAt!==prior.observedAt){
    const {history:ignored,...snapshot}=prior
    history.push(snapshot)
  }
  data[code]={history:history.slice(-90),...metrics,observedAt:new Date(now).toISOString(),observed:new Date().toISOString().slice(0,10)}
  writeFileSync(file+'.tmp',JSON.stringify(data),{mode:0o600})
  renameSync(file+'.tmp',file)
  console.log(code,'recorded')
}

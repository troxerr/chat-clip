// Save researched replies for local review. Never send messages or replace existing drafts.
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {redditThread} from './sources.mjs'
export function saveReplies(db,rows){
  if(!Array.isArray(rows)||rows.length>3)throw Error('Supply up to three replies')
  const safe=rows.map(({url,title,draft})=>{
    const thread=redditThread(url)
    if(!thread||typeof title!=='string'||!title.trim()||title.length>350||
       typeof draft!=='string'||draft.length<30||draft.length>1800||/https?:|www\.|clipspike\.com/i.test(draft))throw Error('Expected a Reddit thread, title and link-free reply')
    return [thread,title,thread,draft]
  })
  const insert=db.prepare("INSERT OR IGNORE INTO items(kind,code,title,url,draft,score,status) VALUES('Discussion',?,?,?,?,95,'Review')")
  return safe.reduce((count,row)=>count+insert.run(...row).changes,0)
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const db=new DatabaseSync(fileURLToPath(new URL('./data/growth.sqlite',import.meta.url)))
  try{console.log(saveReplies(db,JSON.parse(readFileSync(0,'utf8'))),'new review drafts')}finally{db.close()}
}

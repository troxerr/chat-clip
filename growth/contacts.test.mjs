import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import {contactStore,extractContacts} from './contacts.mjs'

const user={login:'sample',channel:{socialMedias:[
  'https://instagram.com/one/?igsh=123','https://twitter.com/other',
  'https://x.com/Other','https://tiktok.com/@a.different.name?lang=en',
  'https://tiktok.com.evil.test/@wrong','https://x.com/intent/tweet','https://discord.gg/server',
  'javascript:alert(1)','https://www.instagram.com/p/xyz/','https://t.me/someone'
].map(url=>({url}))},panels:[{title:'Business inquiries',description:'team@example.org\nPersonal email me@example.org'}]}
test('prioritizes listed accounts, strips tracking, drops duplicate and unrelated links',()=>{
  const links=extractContacts(user)
  assert.deepEqual(links.map(p=>p.name),['TikTok','X','Instagram','Telegram','Email'])
  assert.equal(links[0].url,'https://www.tiktok.com/@a.different.name')
  assert.equal(links[1].url,'https://x.com/other')
  assert.equal(links.at(-1).url,'mailto:team@example.org')
  assert.deepEqual(extractContacts({login:'nohandle'}),[])
})
test('creator-specific fallback persists across refresh and can be reversed',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec("CREATE TABLE items(id INTEGER PRIMARY KEY,code,kind,status); INSERT INTO items VALUES(1,'creator:sample','Creator','Review')")
  const contacts=contactStore(db,async()=>({ok:true,json:async()=>({data:{user}})}))
  assert.equal((await contacts.sync()).refreshed,1)
  assert.equal((await contacts.sync()).refreshed,0)
  const url=contacts.get(1).contacts[0].url
  assert.throws(()=>contacts.toggle(2,url,true))
  contacts.toggle(1,url,true)
  await contacts.sync(true)
  assert.equal(contacts.get(1).contacts.find(x=>!x.closed).name,'X')
  assert.equal(contacts.toggle(1,url,false).contacts[0].closed,false)
  const broken=contactStore(db,async()=>({ok:false,status:503}))
  assert.equal((await broken.sync(true)).failed,1)
  assert.equal(broken.get(1).contacts[0].url,url)
})

test('verified messaging beats uncertainty and respects social order, manual skips and expiry',t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec("CREATE TABLE items(id INTEGER PRIMARY KEY,kind,status); INSERT INTO items VALUES(7,'Creator','Review')")
  const store=contactStore(db)
  const links=extractContacts(user)
  db.prepare('INSERT INTO creator_links VALUES(?,?,?)').run(7,JSON.stringify(links),Date.now())
  const [tik,x,ig]=links.map(p=>p.url)
  const best=()=>store.get(7).contacts.find(p=>p.preferred)?.name
  assert.equal(best(),'TikTok')
  store.observe(7,tik,'restricted')
  assert.equal(best(),'X')
  store.observe(7,x,'login')
  assert.equal(best(),'Instagram')
  store.observe(7,ig,'request')
  assert.equal(best(),'Instagram')
  store.observe(7,x,'composer')
  assert.equal(best(),'X')
  store.toggle(7,x,true)
  assert.throws(()=>store.observe(7,x,'composer'))
  assert.equal(best(),'Instagram')
  db.exec('UPDATE dm_checks SET checked=0')
  assert.equal(best(),'TikTok')
  assert.equal(store.get(7).contacts[1].manualClosed,true)
  assert.throws(()=>store.observe(7,tik,'guessed'))
  assert.throws(()=>store.observe(7,links.at(-1).url,'composer'))
  db.exec("UPDATE items SET status='Contacted'")
  assert.throws(()=>store.observe(7,tik,'composer'))
})

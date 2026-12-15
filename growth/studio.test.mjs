import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,rmSync,writeFileSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {concept,selectTopics,count} from './studio.mjs'
import {engine} from './engine.mjs'
import {socialPost} from './scheduling.mjs'

test('editorial bank has complete scenes, unique scripts and platform-specific tracked copy',()=>{
  const scripts=new Set()
  for(let i=0;i<count;i++){
    const spec=concept(i)
    assert.equal(spec.lines.length,4)
    assert.equal(spec.hooks.length,3)
    assert.equal(spec.heads.length,4)
    assert.equal(spec.panels.length,4)
    assert.ok(spec.lines.every(x=>x.length>=8&&x.length<=100))
    scripts.add(spec.lines.join(' '))
    for(const p of ['youtube','tiktok','instagram']){
      const post=socialPost({...spec,code:String(i)},p)
      assert.ok(post.caption.includes(post.link))
      assert.ok(!post.caption.includes('utm_source='))
    }
  }
  assert.equal(scripts.size,count)
  assert.deepEqual(selectTopics([],6),[0,1,2,3,4,5])
})
test('review cap, regeneration validation, approval version guard, metrics and placement media',async t=>{
  const root=mkdtempSync(join(tmpdir(),'studio-test-'))
  const store=engine(root)
  t.after(()=>{store.close();rmSync(root,{recursive:true,force:true})})
  for(let i=0;i<count;i++){
    const dir=join(root,'exports','studio',i+'-0')
    mkdirSync(dir,{recursive:true})
    writeFileSync(dir+'/details.json',JSON.stringify({...concept(i),alignment:85,tips:[]}))
    writeFileSync(dir+'/video.mp4','clean')
  }
  assert.equal((await store.studioBatch(6)).length,6)
  assert.deepEqual(await store.studioBatch(),[])
  assert.deepEqual(store.uploads.list(),[])
  const [a,b,c]=store.snapshot().items
  await assert.rejects(store.regenerate(a.id,['oops'],a.draft),/four narration/)
  assert.throws(()=>store.review(a.id,'Approved',a.draft,true,'older'),/changed/)
  assert.throws(()=>store.review(a.id,'Approved','',true,a.code),/caption/)
  store.review(a.id,'Approved',a.draft,true,a.code)
  assert.equal(store.uploads.list().length,3)
  assert.equal(readFileSync(await store.exportPlacement(a.id,'instagram'),'utf8'),'clean')
  await assert.rejects(store.regenerate(a.id,a.studio.lines,a.draft),/untouched/)
  const first=await store.uploads.claim('youtube')
  store.uploads.done(first.token,'Test receipt')
  store.review(b.id,'Approved',b.draft,true,b.code)
  const next=store.uploads.list().find(job=>job.platform==='youtube')
  assert.ok(Date.parse(next.due)>Date.parse(first.due))
  for(const row of [b,c])store.review(row.id,'Skipped',row.draft,false,row.code)
  assert.equal((await store.studioBatch()).length,2)
  assert.equal((await store.studioBatch()).length,1)
  const source='youtube:'+a.posts[0].code
  mkdirSync(join(root,'traffic'),{recursive:true})
  writeFileSync(join(root,'traffic','latest.json'),JSON.stringify({rows:['checker','complete','scan','download'].map(event=>({source,event,n:3}))}))
  const [post,other]=store.snapshot().items.find(i=>i.id===a.id).posts
  assert.deepEqual([post.visits,post.completions,post.scans,post.downloads,other.visits],[3,3,3,3,0])
})

import {bank,submit,plan,exercise} from './ideas.mjs'
import {compose} from './studio.mjs'
test('fresh scripts survive reload, reject repeats and continue past the catalog',t=>{
  const root=mkdtempSync(join(tmpdir(),'ideas-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const history=Array.from({length:count},(_,i)=>concept(i))
  const idea=exercise(2)
  submit(root,[idea])
  assert.throws(()=>submit(root,[idea]),/Repeated/)
  assert.throws(()=>submit(root,[{...idea,rank:9}]),/scene/)
  const picks=plan(history,2,bank(root),selectTopics)
  assert.equal(picks[0].number,1000000)
  assert.equal(picks[1].number,10000000)
  assert.deepEqual(compose(picks[0]).lines,idea.lines)
  assert.equal(plan([...history,...picks],2,bank(root),selectTopics)[0].number,10000001)
})

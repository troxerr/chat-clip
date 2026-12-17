import {engine} from './engine.mjs'
import {mkdtempSync,rmSync,cpSync,mkdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
const root=mkdtempSync(join(tmpdir(),'clipspike-smoke-'))
const app=engine(root)
try {
  const dest=join(root,'exports','studio','0-0')
  mkdirSync(dest,{recursive:true})
  cpSync(fileURLToPath(new URL('./data/exports/studio/0-0',import.meta.url)),dest,{recursive:true})
  await app.studioBatch(1)
  const [row]=app.snapshot().items
  const lines=[row.studio.hooks[1],...row.studio.lines.slice(1)]
  const draft=row.draft.replaceAll(row.studio.lines[0],lines[0])
  await app.regenerate(row.id,lines,draft)
  const [updated]=app.snapshot().items
  assert.notEqual(updated.code,row.code)
  assert.deepEqual(updated.studio.lines,lines)
  assert.equal(updated.studio.narration.voice,'am_michael')
  assert.equal(updated.studio.narration.speed,0.94)
  assert.equal(updated.studio.narration.medianHz.length,4)
  assert.ok(updated.studio.narration.medianHz.every(hz=>hz>0 && Number.isFinite(hz)))
  assert.equal(updated.status,'Review')
  assert.equal(updated.draft,draft)
  assert.deepEqual(app.uploads.list(),[])
  assert.throws(()=>app.review(row.id,'Approved',row.draft,true,row.code),/changed/)
  console.log('Isolated regeneration and stale approval guard passed',updated.studio.duration,updated.studio.alignment)
}finally{app.close();rmSync(root,{recursive:true,force:true})}

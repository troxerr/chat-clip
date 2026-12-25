import test from 'node:test'
import assert from 'node:assert/strict'
import {checkpoints,results,shortlist,recommendations} from './sprint.mjs'
test('uses first actual measurement after milestones and keeps zero distinct from missing',()=>{
  const observations=[23,25,33,168].map((h,i)=>({observedAt:new Date(h*3600000).toISOString(),views:i-1}))
  assert.deepEqual(checkpoints({due:new Date(0).toISOString()},observations),[observations[1],null,observations[3]])
})
test('rank conversions over views and ignore future posts',()=>{
  const item=(id,views,completions,due='2026-01-01')=>({id,title:'Sample',posts:[{scheduled:true,due,insights:{views},completions}]})
  const ranked=results([item(1,500,0),item(2,10,1),item(3,20,5,'2030-01-01')],Date.parse('2026-02-01'))
  assert.deepEqual(ranked.map(r=>r.id),[2,1])
  assert.equal(ranked[0].watch,null)
  assert.equal(ranked[0].engagement,null)
})
test('only suggest review drafts with three distinct timestamp links',()=>{
  const draft=[10,20,30].map(t=>'https://www.twitch.tv/videos/123?t='+t+'s').join('\n')
  const r={kind:'Creator',status:'Review',id:1,title:'Stream',draft,score:3}
  assert.deepEqual(shortlist([r,{...r,id:2,status:'Contacted'},{...r,id:3,draft:draft.replace('30s','20s')}],'2026-12-17'),[1])
})
test('exclude claimed and approved items from daily recommendations',()=>{
  const item={id:1,kind:'Video',status:'Review',posts:[],title:'Test',studio:{number:2,lines:['A question?']}}
  assert.deepEqual(recommendations([item,{...item,id:2,status:'Approved'},{...item,id:3,posts:[{state:'held'}]}],[]),[1])
})
test('pair recent edits with distinct samples and series during launch',()=>{
  const draft=(id,sample,seriesId)=>({id,kind:'Video',status:'Review',posts:[],studio:{revision:id,sample,seriesId,lines:['Clip']}})
  assert.deepEqual(recommendations([draft(1,'ranked',1),draft(2,'tournament',1),draft(3,'tournament',4)],[]),[3,1])
})
test('a batch refresh preserves visually distinct launch picks',()=>{
  const draft=(id,sample,seriesId,words,panels)=>({id,kind:'Video',status:'Review',posts:[],studio:{revision:id,visualVersion:3,sample,seriesId,lines:[words],panels}})
  assert.deepEqual(recommendations([draft(1,'tournament',4,'Choose',['plot',0,1,2]),draft(2,'ranked',1,'Reveal the score.'),draft(3,'speedrun',3,'Fast replay')],[]),[2,1])
})

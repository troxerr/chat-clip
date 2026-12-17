const {match}=require('../tools/check-viewer-offset.cjs');
const assert=require('node:assert/strict');
const test=require('node:test');
const vod=Array.from({length:1500},(_,i)=>Math.sin(i*i*.3)+Math.cos(i*i*i*.11));
test("match a scaled event with a constant background offset",()=>{
  for(const start of [160,560]){
    const result=match(vod.slice(start,start+400).map(x=>2*x+5),vod);
    assert.equal(result.lag,start/20);
    assert.ok(result.peak>.99 && result.margin>.15);
  }
});
test("ignore ambiguous repeating audio and reject silence",()=>{
  const a=vod.slice(0,400);
  assert.ok(match(a,[...a,...a]).margin<.01);
  assert.throws(()=>match(a.map(()=>0),vod),/silent/);
});

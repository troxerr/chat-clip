const test = require('node:test');
const assert = require('node:assert/strict');
const {distinct} = require('../tools/run-quality.cjs');
const clip = start=>Object.freeze({start,end:start+35});
const fixed = [clip(1810),clip(1880),clip(2010)];
test("measure overlap with each fixed clip and skip repeated alternatives",()=>{
  const spikes=Object.freeze([...fixed,clip(1830),clip(1820),clip(1860),clip(2000),clip(2050)]);
  const {overlap,next,fourth}=distinct(spikes);
  assert.equal(overlap,15);
  assert.equal(next.rank,8);
  assert.equal(fourth.rank,4);
  assert.deepEqual(spikes.slice(0,3),fixed);
});
test("boundary touch does not count as overlap",()=>{
  const {overlap,next}=distinct([...fixed,clip(2045),clip(2080)]);
  assert.equal(overlap,0);
  assert.equal(next.rank,5);
});
test("never force a replacement outside scan bounds",()=>{
  const {next}=distinct([...fixed,clip(2045),clip(1790),clip(2680),clip(2055),{start:2400,end:2500}]);
  assert.equal(next,null);
});

const {coverage}=require('../tools/run-quality.cjs');
test("combine fixed intervals without double counting or mutating",()=>{
  const fixed=Object.freeze([{start:15,end:30},{start:5,end:22},{start:30,end:45}]);
  assert.deepEqual(coverage({start:10,end:40,seconds:20},fixed),{novel:0,longest:0,peakCovered:true});
});
test("separate new pieces and half-open boundaries",()=>{
  assert.deepEqual(coverage({start:10,end:40,seconds:30},[{start:15,end:30}]),
     {novel:15,longest:10,peakCovered:false});
  assert.deepEqual(coverage({start:10,end:40,seconds:15},[{start:40,end:80}]),
     {novel:30,longest:30,peakCovered:false});
});

const {viewerWindow}=require("../tools/run-quality.cjs");
test("choose a window by distinct intervals not repeated nominations",()=>{
  const repeated=Array.from({length:6},()=>clip(200));
  assert.deepEqual(viewerWindow([...repeated,clip(3010),clip(3080)],5000),{start:2577,count:2});
});
test("keep a viewer-centered scan inside the replay",()=>{
  assert.equal(viewerWindow([clip(500)],850),null);
  assert.equal(viewerWindow([clip(5000)],3000),null);
  assert.equal(viewerWindow([clip(2920)],3000).start,2100);
  assert.equal(viewerWindow([clip(10)],3000).start,0);
});

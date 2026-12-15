const test = require("node:test");
const assert = require("node:assert/strict");
const {context} = require("../tools/vod-cut.cjs");
const {trim} = require("../tools/judge-vod-cut.cjs");
const row = {complete:true,spikes:[{start:0,end:12},{start:58,end:90},{start:93,end:99},{start:20,end:55,seconds:34}]};
test("context stays within the window and clear of fixed clips",()=>{
  assert.deepEqual(context(row,0,100),{start:12,end:58,seconds:34});
  assert.deepEqual(context(row,15,56),{start:15,end:56,seconds:34});
  assert.equal(context({...row,complete:false},0,100),null);
  assert.equal(context({...row,spikes:[{start:42,end:60},...row.spikes.slice(1)]},0,100),null);
});
test("cuts use one-based timestamps, include the spike and reject implausible spans",()=>{
  const clip = {...context(row,0,100),lines:[{start:0,end:4},{start:10,end:15},{start:20,end:25},{start:32,end:46}]};
  const pick = (setup,payoff)=>trim(clip,{setup,payoff});
  assert.deepEqual(pick(2,3),{start:21,end:39});
  for (const pair of [[0,0],[1,2],[1,4],[2,2],[2,5],[3,2],[1.5,3]]) assert.equal(pick(...pair),null);
});
test("reject a transcript loop even when the timestamps fit",()=>{
  const clip = {start:0,end:40,seconds:20,lines:[
    {start:0,end:30,text:"oh, ".repeat(50)}, {start:30,end:36,text:"next"}]};
  assert.equal(trim(clip,{setup:1,payoff:2}),null);
});

const {test}=require("node:test");
const assert=require("node:assert/strict");
const {acoustic,choose}=require("../tools/vod-audio-benchmark.cjs");

function audio(start,seconds) {
  const data=Buffer.alloc(20*16000);
  for(let i=0;i<160000;i++){
    const loud=i>=start*8000 && i<(start+seconds)*8000;
    data.writeInt16LE(Math.round(Math.sin(i*.3)*(loud?10000:1000)),i*2);
  }
  return acoustic(data,20,10);
}
test("reject silence and incomplete audio",()=>{
  assert.throws(()=>acoustic(Buffer.alloc(160000),10,5),/quiet/);
  assert.throws(()=>acoustic(Buffer.alloc(100),10,5),/short/);
});
test("isolated spike or loud intro cannot replace a fourth clip",()=>{
  const base={rank:4,...audio(0,0)};
  assert.equal(choose([]),4);
  assert.equal(choose([base,{rank:5,...audio(10,.25)},{rank:7,...audio(1,2)}]),4);
  assert.equal(choose([base,{rank:8,...audio(9,2)}]),8);
});
test("similar reactions keep original",()=>{
  assert.equal(choose([{rank:4,...audio(9,2)},{rank:5,...audio(9,3)}]),4);
});

const {reaction,chooseReaction}=require("../tools/vod-audio-benchmark.cjs");
test("sound score uses adjacent windows near event and ignores unrelated sounds",()=>{
  const samples=Array.from({length:35},(_,time)=>({time,baby_laughter:1,music:1,
    laughter: time<3 ? 1 : time===15 ? .8 : 0,cheering:time===16 ? .6 : 0}));
  assert.equal(reaction(samples,15,35),.7);
  assert.throws(()=>reaction(samples.slice(0,20),15,35),/partial/);
});
test("classifier needs absolute evidence and a clear increase",()=>{
  const compare=(a,b)=>chooseReaction([{rank:4,reaction:a},{rank:8,reaction:b}]);
  assert.equal(compare(0,.4),4);
  assert.equal(compare(.5,.65),4);
  assert.equal(compare(.2,.65),8);
  assert.equal(chooseReaction([]),4);
});

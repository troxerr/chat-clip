const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {build,score}=require('../tools/blind-vod-review.cjs');
test('shared picks count once per arm, with missing picks and unavailable clips excluded from ratings',()=>{
  const rows=[{previous:'a',current:'a'},{previous:'b',current:'c'},{previous:null,current:'d'},{previous:'e',current:null}];
  const [old,now]=score(rows,{a:'publish',b:'skip',c:'publish',d:'skip',e:'unavailable'});
  assert.deepEqual([old.scans,old.picks,old.rated,old.publishRate],[4,3,2,.5]);
  assert.deepEqual([now.picks,now.rated,now.publishRate],[3,3,2/3]);
  assert.deepEqual([old.paired,now.paired,old.pairedRate,now.pairedRate],[2,2,.5,1]);
});
test('no human votes means unknown quality',()=>{
  assert.equal(score([{current:'a',previous:null}],{})[1].publishRate,null);
});
test('the review page lists each distinct pick once and never says which version made it',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'blind-review-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  t.mock.method(console,'log',()=>{});
  const write=(name,value)=>{
    const file=path.join(dir,name);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,typeof value==='string'?value:JSON.stringify(value));
    return file;
  };
  // The versions agree on even VOD IDs and differ on odd ones. VOD 1000 has no pick in either.
  for(const [name,shift] of [['previous-root',0],['current-root',60]]) write(name+'/server/vod-checker/detect.js',
    `exports.detect=vod=>({spikes:vod.id==='1000'?[]:[{start:100+(vod.id%2)*${shift},end:130+(vod.id%2)*${shift}}]});`);
  const inputs={},categories={};
  for(let i=0;i<50;i++){
    const id=String(1000+i);
    inputs[id]={file:write(id+'.json',{vod:{id,title:'Stream',channel:'secret-channel'},comments:[],start:0,end:900})};
    categories[id]='Minecraft';
  }
  const out=path.join(dir,'out');
  build([path.join(dir,'previous-root'),path.join(dir,'current-root'),write('inputs.json',inputs),write('categories.json',categories),out]);
  const page=fs.readFileSync(path.join(out,'review.html'),'utf8');
  const cards=JSON.parse(page.match(/const cards=(\[.*?\]), votes=/)[1]);
  const key=JSON.parse(fs.readFileSync(path.join(out,'key.json'),'utf8'));
  assert.equal(cards.length,24+25*2);
  assert.ok(cards.every(card=>Object.keys(card).join()==='code,id,start,end'));
  assert.doesNotMatch(page,/previous-root|current-root|secret-channel/);
  assert.equal(key.length,50);
  assert.deepEqual([key[0].previous,key[0].current],[null,null]);
  assert.equal(key[2].previous,key[2].current);
  assert.notEqual(key[1].previous,key[1].current);
  assert.deepEqual(new Set(key.flatMap(row=>[row.previous,row.current]).filter(Boolean)),new Set(cards.map(card=>card.code)));
});

const test=require("node:test");
const assert=require("node:assert/strict");
const {findMoment}=require("../tools/laughter-candidate.cjs");
const group=Array.from({length:5},(_,i)=>({offset:130+i,user:"User"+i,text:"KEKW"}));

test("requires different viewers and excludes bot commands",()=>{
 assert.equal(findMoment(group.map(x=>({...x,user:"same"})),100,200,[]),null);
 assert.equal(findMoment(group.map(x=>({...x,text:"!lol"})),100,200,[]),null);
});
test("requires a new clip outside previously ranked intervals",()=>{
 const pick=findMoment(group,100,200,[]);
 assert.equal(pick.viewers,5);
 assert.ok(pick.start>=100 && pick.end<=200 && pick.end-pick.start===35);
 assert.equal(findMoment(group,100,200,[{start:130,end:140}]),null);
});
test("discount continuous laughter",()=>{
 const ambient=Array.from({length:20},(_,i)=>({offset:110+i/2,user:"prior"+i,text:"LUL"}));
 assert.equal(findMoment([...ambient,...group],100,200,[]),null);
});

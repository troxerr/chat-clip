"use strict";
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const exec=require('node:util').promisify(require('node:child_process').execFile);
const {localVodRange}=require('../lib/vod-playlist');

function envelope(buf){
 const levels=[];
 for(let i=0;i+800<=buf.length;i+=800){
  let power=0;
  for(let j=i;j<i+800;j+=2) power+=buf.readInt16LE(j)**2;
  levels.push(Math.log(1+power/400));
 }
 return levels;
}
function match(clip,vod){
 if(clip.length<160 || vod.length<clip.length)throw Error("short audio");
 const mean=clip.reduce((a,b)=>a+b,0)/clip.length;
 const centered=clip.map(x=>x-mean);
 const power=centered.reduce((a,b)=>a+b*b,0);
 if(power<1)throw Error("silent");
 const scores=[];
 for(let i=0;i<=vod.length-clip.length;i++){
  let xy=0,y=0,yy=0;
  for(let j=0;j<clip.length;j++){
   const v=vod[i+j];
   xy+=centered[j]*v;y+=v;yy+=v*v;
  }
  scores.push(xy/Math.sqrt(power*Math.max(.001,yy-y*y/clip.length)));
 }
 const peak=Math.max(...scores), index=scores.indexOf(peak);
 const other=Math.max(-1,...scores.filter((_,i)=>Math.abs(i-index)>20));
 return {lag:index/20,peak,margin:peak-other};
}
async function measure(id,c){
 const signal=AbortSignal.timeout(45000);
 const folder=await fs.mkdtemp(path.join(os.tmpdir(),"cs-offset-"));
 const duration=c.end-c.start, start=c.start-8;
 async function url(link,quality){
  const {stdout}=await exec('streamlink',['--stream-url',link,quality],{signal,timeout:12000});
  const u=stdout.trim().split('\n').at(-1);
  if(!u.startsWith('https://'))throw Error('playlist');
  return u;
 }
 async function audio(input,seek,len){
  const opts=input.startsWith('https://')?[]:['-allowed_extensions','ALL'];
  const {stdout}=await exec('ffmpeg',['-v','error','-nostdin',...opts,'-ss',String(seek),'-i',input,'-t',String(len),'-vn','-ac','1','-ar','8000','-f','s16le','pipe:1'],{signal,encoding:'buffer',maxBuffer:4000000});
  return envelope(stdout);
 }
 try{
  const [playlist,mp4]=await Promise.all([url('https://www.twitch.tv/videos/'+id,'audio_only,360p,best'),url('https://clips.twitch.tv/'+c.slug,'worst')]);
  const {input,seek}=await localVodRange({playlist,start,duration:duration*2+16,folder,signal});
  const [a,b]=await Promise.all([audio(mp4,0,duration),audio(input,seek,duration*2+16)]);
  const {lag,peak,margin}=match(a,b);
  return {id,duration,delta:lag-8,peak,margin,usable:peak>=.65&&margin>=.15};
 }finally{await fs.rm(folder,{recursive:true,force:true});}
}
async function main(file,out,count){
 const rows=(await fs.readFile(file,'utf8')).trim().split('\n').map(JSON.parse)
  .map(r=>[r.id,r.clips.find(c=>c.start>=60&&c.end-c.start>=15&&c.end-c.start<=60&&/^[\w-]+$/.test(c.slug))])
  .filter(x=>x[1]).slice(0,Number(count));
 const fd=await fs.open(out,'wx',0o600);
 async function worker(){
  while(rows.length){
   const [id,c]=rows.shift();
   const result=await measure(id,c).catch(e=>({id,error:e.name,code:e.code}));
   console.log(result);
   await fd.writeFile(JSON.stringify(result)+'\n');
  }
 }
 try{await Promise.all([worker(),worker()]);}finally{await fd.close();}
}
module.exports={match,envelope};
if(require.main===module)main(...process.argv.slice(2));

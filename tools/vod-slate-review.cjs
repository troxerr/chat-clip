const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const execFile=require('node:util').promisify(require('node:child_process').execFile);

const {loadVodPlaylist,localVodRangeFromSegments}=require('../lib/vod-playlist');
const captions=require('../lib/captions');
module.exports = async function review(root, options={}) {
const layout=options.quality ? 'fps=12/D,scale=256:-2,tile=4x3' : 'fps=8/D,scale=224:-2,tile=4x2';
const directory=path.join(root,'blind');
const salt=crypto.randomBytes(24);
const methods=['fourth','alt1','alt2','alt3'];
const rank=(key)=>crypto.createHash('sha256').update(salt).update(key).digest('hex');
const redact=(err)=>String(err.message).split('\n')[0].replace(/https?:\/\/\S+/g,'[URL]');
async function convert(row){
 const working=await fs.mkdtemp(path.join(root,'packet-'));
 const shuffled=methods.filter(method=>row[method]).sort((a,b)=>rank(row.id+a).localeCompare(rank(row.id+b)));
 const signal=options.signal ?? AbortSignal.timeout(100_000);
 let segments,playlistError;
 try{
   const {stdout}=await execFile('streamlink',['--stream-url','https://www.twitch.tv/videos/'+row.id,'360p,480p,best'],{signal,timeout:12000});
   segments=await loadVodPlaylist(stdout.trim().split('\n').at(-1),signal);
 }catch(e){playlistError=redact(e)}
 const entries=[];
 try{
   for(const [j,method] of shuffled.entries()){
     const label=rank(row.id+":"+row.fourth.start+":"+method).slice(0,16);
     const {start,end}=row[method],duration=end-start;
     const output=path.join(directory,label+'.jpg');
     const packet={label,duration,frame:null,transcript:null};
     const key={label,id:row.id,method,start,end};
     try{
       if(playlistError)throw Error(playlistError);
       const clipFolder=await fs.mkdtemp(path.join(working,'clip-'));
       const {input,seek}=await localVodRangeFromSegments(segments,{start,duration,folder:clipFolder,signal});
       const tasks=await Promise.allSettled([
         execFile('ffmpeg',['-hide_banner','-loglevel','error','-nostdin','-y','-allowed_extensions','ALL','-ss',String(seek),'-i',input,'-an','-t',String(duration),'-vf',layout.replace('D',String(duration)),'-frames:v','1',output],{signal,timeout:30000}),
         captions.transcribeClip({
           run:async(command,args)=>{try{return {code:0,...await execFile(command,args,{signal,timeout:23000})}}catch(e){return {code:1,stderr:e.stderr||e.message}}},
           whisperPath:captions.findWhisper(),model:captions.modelPath(),language:'en',input,workDir:clipFolder,
           start:seek,duration,wordTimings:false,inputArgs:['-allowed_extensions','ALL']
         })
       ]);
       if(tasks[0].status==='fulfilled'){
         await fs.access(output);
         packet.frame=output;
       }
       if(tasks[1].status==='fulfilled'&&tasks[1].value.ok)
         packet.transcript=(tasks[1].value.json?.transcription??[]).map(line=>line.text).join(' ').trim();
     }catch(e){key.error=redact(e)}
     entries.push({packet,key});
   }
 }finally{await fs.rm(working,{recursive:true,force:true})}
 return entries;
}
async function write(name,value){
 const target=path.join(root,name);
 await fs.writeFile(target+'.tmp',JSON.stringify(value,null,2));
 await fs.rename(target+'.tmp',target);
}

 const rows=JSON.parse(await fs.readFile(path.join(root,'pairs.json'),'utf8'));
 await fs.mkdir(directory,{recursive:true});
 const complete=rows.filter(row=>row.fourth).sort((a,b)=>rank(a.id).localeCompare(rank(b.id)));
 console.log(JSON.stringify({pool:rows.length,suggestionsToReview:complete.length}));
 const entries=[];
 for(let i=0;i<complete.length;i+=3){
   entries.push(...(await Promise.all(complete.slice(i,i+3).map(row=>convert(row)))).flat());
   
   await write('key.json',entries.map(x=>x.key));
   console.log(JSON.stringify({casesReady:Math.min(i+3,complete.length),total:complete.length,withFrames:entries.filter(x=>x.packet.frame).length,withTranscript:entries.filter(x=>x.packet.transcript!==null).length}));
 }
  const packets=entries.map(x=>x.packet).sort((a,b)=>a.label.localeCompare(b.label));
  await write('blind/packets.json',packets);
};

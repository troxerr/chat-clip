// Separate from automatic syndication, which also targets Instagram.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const data=fileURLToPath(new URL('./data/',import.meta.url));
const dir=data+'exports/studio/beta-week/';
const db=new DatabaseSync(data+'growth.sqlite');
const [op='list',day,platform,url]=process.argv.slice(2);
const hosts={x:'x.com',youtube:'www.youtube.com',tiktok:'www.tiktok.com'};
const digest=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
db.exec(`PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS beta_dec17(day INTEGER,platform TEXT,due TEXT,file TEXT,sha TEXT,caption TEXT,
state TEXT DEFAULT 'queued',receipt TEXT UNIQUE,published TEXT,PRIMARY KEY(day,platform));
BEGIN IMMEDIATE`);
if(op==='init'||op==='captions'){
 const stories=JSON.parse(readFileSync(dir+'stories.json'));
 assert.equal(stories.length,7);
 stories.forEach(([title,,,,,question],i)=>{
  const file=dir+'challenge-'+(i+1)+'.mp4';
  for(const p of Object.keys(hosts)){
   const due=new Date(Date.UTC(2026,11,18+i)).toISOString();
   const caption=question+' Review 4 Twitch moments for 30 days of Web Pro. No signup. Sharing optional. https://clipspike.com/beta/?src='+p;
   if(op==='captions'){
    const row=db.prepare('SELECT * FROM beta_dec17 WHERE day=? AND platform=?').get(i+1,p);
    if(row?.state==='queued'){
     assert(row.file===file && row.sha===digest(file) && row.due===due);
     db.prepare("UPDATE beta_dec17 SET caption=? WHERE day=? AND platform=? AND state='queued'").run(caption,i+1,p);
    }
    continue;
   }
   db.prepare('INSERT OR IGNORE INTO beta_dec17(day,platform,due,file,sha,caption) VALUES(?,?,?,?,?,?)').run(i+1,p,due,file,digest(file),caption);
  }
 });
}else if(op==='claim'||op==='done'){
 const row=db.prepare('SELECT * FROM beta_dec17 WHERE day=? AND platform=?').get(day,platform);
 assert(row && digest(row.file)===row.sha);
 if(op==='claim'){
  const age=Date.now()-Date.parse(row.due);
  assert(row.state==='queued'&& age>=0 && age<6*3600000);
  assert(!db.prepare('SELECT 1 FROM social_schedule WHERE platform=? AND due=?').get(platform,row.due));
  db.prepare("UPDATE beta_dec17 SET state='claimed' WHERE day=? AND platform=?").run(day,platform);
  console.log(row.file,row.caption);
 }else{
  const link=new URL(url);
  assert(row.state==='claimed' && link.origin==='https://'+hosts[platform]);
  assert(({x:/^\/clipspikeapp\/status\/\d+$/i,tiktok:/^\/@clipspikeapp\/video\/\d+$/,youtube:/^\/shorts\/[\w-]{11}$/})[platform].test(link.pathname));
  db.prepare("UPDATE beta_dec17 SET state='published',receipt=?,published=? WHERE day=? AND platform=?").run(link.origin+link.pathname,new Date().toISOString(),day,platform);
 }
}else assert.equal(op,'list');
db.exec('COMMIT');
console.table(db.prepare('SELECT day,platform,due,state,receipt,published FROM beta_dec17 ORDER BY day,platform').all());
db.close();

// Use the production read-only Redis credentials. No public reporting endpoint.
const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_READ_ONLY_TOKEN || process.env.UPSTASH_REDIS_REST_READ_ONLY_TOKEN;
async function run(...command) {
  const response = await fetch(url, {method:'POST', headers:{Authorization:'Bearer '+token,
    'Content-Type':'application/json'}, body:JSON.stringify(command), signal:AbortSignal.timeout(10000)});
  const data = await response.json();
  if (!response.ok || data.error) throw Error('Cannot read feedback');
  return data.result;
}
async function report() {
  if (!token || !url?.startsWith('https://')) throw Error('Set KV_REST_API_URL and KV_REST_API_READ_ONLY_TOKEN');
  if (process.argv.includes('--funnel')) {
    const stages = ['seen','opened','rated','shared'];
    const days = Number(process.argv.find(a => a.startsWith('--days='))?.slice(7) ?? 1);
    if (!Number.isInteger(days) || days < 1 || days > 30) throw Error('Choose 1–30 days');
    console.log('utc_day,seen,opened,rated,shared');
    for (let i=0; i<days; i++) {
      const day = new Date(Date.now()-i*86400000).toISOString().slice(0,10);
      const counts = await Promise.all(stages.map(stage => run('SCARD','clipspike:funnel:v1:'+day+':'+stage)));
      console.log([day,...counts].join(','));
    }
    return;
  }
  const keys = new Set();
  let cursor = '0';
  do {
    const [next, batch] = await run('SCAN',cursor,'MATCH','clipspike:fourth:v1:*','COUNT',500);
    for (const key of batch) keys.add(key);
    cursor = String(next);
  } while (cursor !== '0');
  const all = [...keys], ratings = [];
  for (let i=0;i<all.length;i+=100) {
    for (const item of await run('MGET',...all.slice(i,i+100))) if (item) ratings.push(JSON.parse(item));
  }
  if (process.argv.includes('--json')) return console.log(JSON.stringify(ratings));
  const counts = new Map([['All',{keep:0,skip:0}]]);
  for (const r of ratings) {
    for (const group of ['All',r.scan,r.clipRequests ? 'Clip request' : 'No clip request',
      'Score '+(r.score<5?'<5':r.score<10?'5–<10':'10+'),
      'Chatters/min '+(r.chattersPerMinute<100?'<100':r.chattersPerMinute<500?'100–499':'500+')]) {
      if (!counts.has(group)) counts.set(group,{keep:0,skip:0});
      counts.get(group)[r.decision]++;
    }
  }
  const reasons = new Map();
  for (const r of ratings) if (r.decision === 'skip') {
    const reason = r.reason || 'unspecified';
    reasons.set(reason, (reasons.get(reason) || 0) + 1);
  }
  if (reasons.size) console.table([...reasons].map(([reason, skips]) => ({reason, skips})));
  console.table([...counts].map(([group,{keep,skip}])=>({group,keep,skip,
    rate:keep+skip?(100*keep/(keep+skip)).toFixed(1)+'%':'—'})));
}
report().catch(e=>{ console.error(e.message);process.exitCode=1; });

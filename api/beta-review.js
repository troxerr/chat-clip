const {isIP} = require('node:net');
const {accepted, moments, duration, campaign, sign} = require('../server/vod-checker/beta');

// Store only the reviewed moment IDs, never the decisions. A retry keeps the
// original expiration. The daily scan cap still applies per IP across passes.
const record = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('EXPIRE',KEYS[1],86400) end
if count > 200 then return -1 end
redis.call('SADD',KEYS[2],ARGV[1])
if redis.call('TTL',KEYS[2]) < 0 then redis.call('EXPIRE',KEYS[2],7776000) end
if redis.call('SCARD',KEYS[2]) < tonumber(ARGV[2]) then return 0 end
redis.call('SET',KEYS[3],ARGV[3],'EX',7776000,'NX')
return tonumber(redis.call('GET',KEYS[3]))`;

module.exports = async (req,res) => {
  const origin = req.headers.origin;
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Vary','Origin');
  const end = (status, data) => {
    res.statusCode = status;
    res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify(data));
  };
  if (!['https://clipspike.com','https://www.clipspike.com'].includes(origin)) return end(403);
  res.setHeader('Access-Control-Allow-Origin',origin);
  res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers','Content-Type');
  if (req.method === 'OPTIONS') return end(204);
  if (req.method !== 'POST') return end(405);
  const {id,vod} = req.body || {};
  if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id) ||
      !accepted.some(m=>m.vod===vod) || Object.keys(req.body).length!==2) return end(400);
  const ip = process.env.VERCEL ? req.headers['x-vercel-forwarded-for']?.split(',')[0].trim() : req.socket?.remoteAddress;
  if (!isIP(ip)) return end(503);
  try {
    const key = 'clipspike:' + campaign + ':' + sign(id);
    const now = Math.floor(Date.now()/1000);
    const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
    const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
    const response = await fetch(url, {
      method:'POST', headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify(['EVAL',record,3,'clipspike:beta-limit:'+sign(ip+':'+Math.floor(now/86400)),
        key,key+':expiry',vod,moments.length,now+duration]),signal:AbortSignal.timeout(5000)
    });
    const {result} = await response.json();
    if (!response.ok || !Number.isInteger(result)) return end(503);
    if (result===-1) return end(429);
    if (!result) return end(200,{complete:false});
    return end(200,{complete:true,pass:result+'.'+id+'.'+sign(result+'.'+id)});
  } catch {return end(503);}
};

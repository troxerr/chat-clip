const { createHmac } = require('node:crypto');
const { isIP } = require('node:net');
const { createStore } = require('../server/vod-checker/store');

// One expiring record per random browser/clip token. A slow earlier request
// cannot overwrite a newer decision. This code is never imported by /api/vod.
const write = `
local previous = redis.call('GET', KEYS[1])
if previous and cjson.decode(previous).revision >= tonumber(ARGV[1]) then return 0 end
redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
return 1`;

function createHandler(env = process.env, store = createStore, analytics = false) {
  return async (req, res) => {
    const done = code => { res.statusCode = code; res.end(); };
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Vary', 'Origin');
    const origin = req.headers.origin;
    if (!['https://clipspike.com', 'https://www.clipspike.com'].includes(origin)) return done(403);
    res.setHeader('Access-Control-Allow-Origin', origin);
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'POST');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      return done(204);
    }
    if (req.method !== 'POST') return done(405);
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) return done(415);
    const { vod, start, short, from, to, token, revision, decision, share, reason } = req.body || {};
    const qa = typeof token === 'string' && token.startsWith('qa-');
    const { stage } = req.body || {};
    if (analytics) {
      if (req.body?.consent !== true || !['seen','opened','rated','shared','beta_visit','beta_started','beta_watched','beta_shared','beta_complete','beta_review1','beta_review2','beta_review3','beta_converted','beta_via_home','beta_via_checker','beta_via_results','beta_via_social','beta_via_x','beta_via_youtube','beta_via_tiktok','beta_via_community','beta_via_direct'].includes(stage) ||
          typeof token !== 'string' || !/^(qa-)?[a-f0-9-]{36}$/.test(token) ||
          Object.keys(req.body).some(k => !['consent','stage','token'].includes(k))) return done(400);
    } else {
      if (reason !== undefined) {
        const allowed = decision === 'skip'
          ? ['routine','menu','uneventful','timing','duplicate','other']
          : [];
        if (req.body.beta === true) allowed.push(...(decision === 'keep'
          ? ['story','humor','skill','other'] : ['context','payoff']));
        if (!allowed.includes(reason)) return done(400);
      }
      if (share !== true || typeof vod !== 'string' || !/^[1-9]\d{4,17}$/.test(vod) ||
          typeof short !== 'boolean' || (start !== null && (!Number.isSafeInteger(start) || start < 0)) ||
          !Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to <= from ||
          typeof token !== 'string' || !/^(qa-)?[a-f0-9-]{36}$/.test(token) ||
          !Number.isSafeInteger(revision) || revision < 1 || !['keep','skip'].includes(decision)) return done(400);
    }
    const url = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL;
    const secret = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN;
    const ip = env.VERCEL ? req.headers['x-vercel-forwarded-for']?.split(',')[0].trim() : req.socket?.remoteAddress;
    if (!url || !secret || !ip || !isIP(ip)) return done(503);
    const hash = value => createHmac('sha256', secret).update(value).digest('hex');
    async function run(...args) {
      const response = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(4000),
        headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
        body: JSON.stringify(args) });
      const data = await response.json();
      if (!response.ok || data.error) throw Error('Feedback unavailable');
      return data.result;
    }
    try {
      const day = new Date().toISOString().slice(0, 10);
      if (analytics) {
        const namespace = stage.startsWith('beta_') ? (qa ? 'clipspike:qa-beta-events:' : 'clipspike:beta-events:v1:') : qa ? 'clipspike:qa-funnel:' : 'clipspike:funnel:v1:';
        const counter = namespace + day + ':' + stage;
        const limit = 'clipspike:funnel-limit:' + hash(day + ':' + ip);
        const ok = await run('EVAL', `
local n = redis.call('INCR',KEYS[1])
if n == 1 then redis.call('EXPIRE',KEYS[1],86400) end
if n > 1000 then return 0 end
redis.call('SADD',KEYS[2],ARGV[1])
redis.call('EXPIRE',KEYS[2],ARGV[2])
return 1`, 2, limit, counter, hash(day + ':' + stage + ':' + token), qa ? 1800 : 2592000);
        return done(ok ? 204 : 429);
      }
      const limit = 'clipspike:feedback-limit:' + hash(day + ':' + ip);
      if (await run('EVAL', "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],86400) end; return n", 1, limit) > 100) return done(429);
      const scan = short ? vod + ':' + (start ?? 0) + ':15' : start === null ? vod : vod + ':' + start;
      // Frozen fourth picks from complete 15-minute scans outlive the seven-day cache.
      const savedPick = req.body.beta === true && short && start === 1800 &&
        require('../server/vod-checker/beta').accepted.find(m => m.vod === vod && m.start === from && m.end === to);
      const result = savedPick ? {incomplete:false, spikes:[null,null,{score:savedPick.thirdScore},savedPick]}
        : await store(env).get(scan);
      const clip = result?.spikes?.[3];
      if (!clip || result.incomplete !== false || result.throttled || result.replayFallback ||
          clip.start !== from || clip.end !== to) return done(409);
      const record = { ...(savedPick && {source:"review-beta",vod}), day, revision, decision, reason, scan: short ? '15m' : 'standard',
        score: clip.score, chattersPerMinute: clip.chattersPerMinute,
        clipRequests: clip.clipRequests, duration: to - from,
        thirdScore: result.spikes[2].score };
      const key = (qa ? 'clipspike:qa-fourth:' : 'clipspike:fourth:v1:') + hash([token, vod, from, to].join(':'));
      const saved = await run('EVAL', write, 1, key, revision, JSON.stringify(record), qa ? 1800 : 7776000);
      if (!saved) return done(409);
      return done(204);
    } catch { return done(503); }
  };
}

module.exports = createHandler();
module.exports.createHandler = createHandler;
